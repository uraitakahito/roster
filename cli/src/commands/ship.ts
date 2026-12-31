// roster ship: レビューの後の「PR の CI を待つ → 全て通った時だけ merge → main の workflow を待つ」を 1 つの命令にまとめる（t-pb7b）。
// メンバーは判定を読んだ回に、この命令を裏で起こして手を止める。終わると 1 度だけ起こされ、終了コードで merge したかと結果が分かる。
// 見張りは roster watch pr・roster watch main と同じ物を使い、merge は roster pr merge と同じ確かめ（prepareMerge）を、待つ前と merge の直前の 2 度通す。
// roster pr merge は CI を見ない（judgeMerge は判定と head だけ）ので、「CI が全て通った」をここで確かめてから merge する。
// merge したかは、gh pr merge の終了コードでなく、PR の state（MERGED）で決める（5xx で落ちても merge 済みのことがあり、merge queue では 0 でも OPEN のまま）。
import type { Context } from '../context.ts';
import { TpmError } from '../skill-sets.ts';
import { githubDown, span } from '../watch.ts';
import { mergedLines, prepareMerge, runMerge, type MergeMethod, type MergePlan } from './pr.ts';
import { assertNotTooLong, LATER_LINE, SPENT_LINE, SPENT_UNFETCHED_LINE, WATCH_EXIT, WATCH_LOG, WATCH_MINUTES, watchMain, watchPr, type WatchOptions, type WatchRecord, type WatchResult } from './watch.ts';
import { keyOf, selfOf } from '../self.ts';

/**
 * roster ship の終了コード。merge した後の終わり方は 0・11・12・21・31 だけ、merge していない終わり方は 1・10・20・30 だけ、
 * merge したか分からない時は 13 にする（メンバーがコードだけで merge したかを読めるように）。
 */
export const SHIP_EXIT = {
  /** CI が通り、merge し、main の workflow も通った。 */
  passed: 0,
  /** merge していない: 始める前の確かめで断った（方法の旗が要るのに無い時も）・merge を断られた・積んだだけ（merge queue）・PR の CI を見張れない。 */
  error: 1,
  /** merge していない: PR の CI が落ちた（取り消しも含む）。 */
  failed: 10,
  /** merge した: main の workflow が落ちた。 */
  mainFailed: 11,
  /** merge した: main の workflow を見張れなかった。 */
  mainError: 12,
  /** merge したか分からない: merge を打った後に、PR の state を読めなかった。 */
  unknown: 13,
  /** merge していない: PR の CI が長さの内に終わらなかった。 */
  timeout: 20,
  /** merge した: main の workflow が長さの内に終わらなかった。 */
  mainTimeout: 21,
  /** merge していない: PR に check が付いていない（通ったのではない）。 */
  none: 30,
  /** merge した: main で動いた workflow が無い。 */
  mainNone: 31,
} as const;

/** 終了コードから、記録（watch.jsonl の ship の行）の結果の字へ（無い物は invalid）。 */
const RESULT_OF: Readonly<Partial<Record<number, WatchRecord['result']>>> = {
  [SHIP_EXIT.passed]: 'passed',
  [SHIP_EXIT.failed]: 'failed',
  [SHIP_EXIT.mainFailed]: 'failed',
  [SHIP_EXIT.timeout]: 'timeout',
  [SHIP_EXIT.mainTimeout]: 'timeout',
  [SHIP_EXIT.none]: 'none',
  [SHIP_EXIT.mainNone]: 'none',
};

/** PR の CI を見張る長さの上限（分）。全体の残りがこれより短ければ、残りだけ。 */
const PR_MINUTES = WATCH_MINUTES.pr;
/** merge を打った後に PR の state を読む回数と間（GitHub の 5xx・merge の直後の古い state を待つ）。 */
export const STATE_TRIES = 4;
const STATE_GAP_MS = 5_000;

/** roster ship の旗。 */
export interface ShipOptions {
  /** 全体の長さ（分。既定 50。メンバーの session のキャッシュが 1 時間で切れる前に起こすため）。 */
  timeout?: number
  method?: MergeMethod
  notMine?: string
}

/** PR の見張りの終了コードを、roster ship の merge していない終わり方に移す。 */
function beforeMerge(code: number): number {
  switch (code) {
    case WATCH_EXIT.failed: return SHIP_EXIT.failed;
    case WATCH_EXIT.timeout: return SHIP_EXIT.timeout;
    case WATCH_EXIT.none: return SHIP_EXIT.none;
    default: return SHIP_EXIT.error;
  }
}

/** main の見張りの終了コードを、roster ship の merge した終わり方に移す。 */
function afterMerge(code: number): number {
  switch (code) {
    case WATCH_EXIT.passed: return SHIP_EXIT.passed;
    case WATCH_EXIT.failed: return SHIP_EXIT.mainFailed;
    case WATCH_EXIT.timeout: return SHIP_EXIT.mainTimeout;
    case WATCH_EXIT.none: return SHIP_EXIT.mainNone;
    default: return SHIP_EXIT.mainError;
  }
}

/**
 * 次の手を替える訳（t-9kat）。
 * - spent: 見張りが runner の付かない取り消しを流し直しきった（10・11。AI-79。手で流し直させない）。
 * - spent-unfetched: 見張りが action の取り落としを流し直しきった（10・11。AI-124。手で流し直させない）。
 * - later: 外の障害で落ちた回に、同じ workflow・branch の後の回が在るので、見張りが流し直さなかった（10・11。AI-124。手でも流し直させない）。
 * - conflict: check が付かない（30）のは、PR が main とぶつかっている（mergeable が CONFLICTING）から。もう 1 度見張っても CI は動かない（roster #473）。
 * - down: 断った（1）訳が、GitHub が一時に応えない誤り（5xx・GraphQL の「Something went wrong」など。glossary #24・roster #451）。
 */
type Cause = 'spent' | 'spent-unfetched' | 'later' | 'conflict' | 'down';

/** 見張りが外の障害を流し直しきった・後の回が在るので流し直さなかった行が在れば、その訳。 */
const spentOf = (lines: string[]): Cause | undefined =>
  lines.some(line => line.startsWith(SPENT_LINE)) ? 'spent' : lines.some(line => line.startsWith(SPENT_UNFETCHED_LINE)) ? 'spent-unfetched' : lines.some(line => line.startsWith(LATER_LINE)) ? 'later' : undefined;

/** GitHub が応えない時の次の手（1 で終わった時と、始める前の確かめで断った時）。 */
const downStep = (url: string): string => `次: merge していない。GitHub が一時に応えない（5xx・GraphQL の誤り）。roster watch github を裏で起こして戻りを待ち、0 で終わったら roster ship ${url} を打ち直す（戻った後も同じ誤りで落ちるなら、続けて打ち直さず roster ask tpm）`;

/** 終わった時の次の手（最後の 1 行）。 */
function nextStep(code: number, url: string, cause?: Cause): string {
  const spent = cause === 'spent' || cause === 'spent-unfetched';
  // 流し直しきった外の障害（AI-79 の字はそのまま。AI-124 の action の取り落としは「取れなかった」）。
  const gave = (where: string): string => cause === 'spent-unfetched' ? `${where}action の取り落としを、見張りが 2 度流し直しても取れなかった（外の障害）` : `${where}runner が付かない取り消しを、見張りが 2 度流し直しても付かなかった（外の障害）`;
  // 落ちた所は、subagent（agent type ship-reader。skill ship-read・Haiku・読むだけ）に読ませ、長い log をメンバーの会話に入れない。
  const read = (side: string) => `落ちた所は skill ship-read を ${side === 'main' ? `${url} main` : url} で呼んで読み、protocol.md の「たまに落ちる試験」のとおり、揺れなら 1 度だけ流し直す`;
  switch (code) {
    case SHIP_EXIT.passed: return `次: roster report merged --pr ${url} --note "<一言>"`;
    case SHIP_EXIT.mainNone: return `次: roster report merged --pr ${url} --note "<一言>"（main で動く workflow が無いのが正しいかも一言に書く）`;
    case SHIP_EXIT.failed: return cause === 'later' ? '次: merge していない。落ちた回は外の障害で、後の回が在るので流し直さない（上の行）。後の回の CI を roster watch pr で見てから roster ship を打ち直す' : spent ? `次: merge していない。${gave('')}。手では流し直さず、roster ask tpm で知らせる。TPM メンバーが打ち直すと決めるまで、roster ship も見張りも打ち直さない` : `次: merge していない。${read('pr')}。直したら見直しを頼み、roster ship を打ち直す`;
    case SHIP_EXIT.mainFailed: return cause === 'later' ? `次: merge した。落ちた main の回は外の障害で、後の回が在るので流し直さない（上の行）。手でも流し直さず、後の回の URL と結果を一言に書いて roster report merged --pr ${url}` : spent ? `次: merge した。${gave('main の ')}。手では流し直さず、roster ask tpm で知らせてから roster report merged。TPM メンバーが打ち直すと決めるまで、見張りを打ち直さない` : `次: merge した。${read('main')}。済んだら roster report merged`;
    case SHIP_EXIT.mainError: return `次: merge した。roster watch main ${url} を打ち直し、見張れなければ roster ask tpm`;
    case SHIP_EXIT.unknown: return `次: merge したか分からない。gh pr view ${url} --json state で state を見て、MERGED なら roster watch main ${url}、OPEN なら roster ship ${url} を打ち直す`;
    case SHIP_EXIT.timeout: return `次: merge していない。roster ship ${url} をもう 1 度。2 度続けて過ぎたら roster ask tpm`;
    case SHIP_EXIT.mainTimeout: return `次: merge した。roster watch main ${url} を裏で起こして待つ`;
    case SHIP_EXIT.none: return cause === 'conflict' ? `次: merge していない。PR が main とぶつかっていて、CI が動かない（もう 1 度見張っても付かない）。origin/main を取り込み（merge か rebase）、ぶつかりを直して roster push で push し、見直しを頼んでから roster ship ${url} を打ち直す` : `次: merge していない。repo に PR で動く workflow が在るはずなら、roster ship ${url} をもう 1 度`;
    default: return cause === 'down' ? downStep(url) : '次: merge していない。上の訳を直してから打ち直す';
  }
}

/** mergeable を読む回数（GitHub は遅れて計算し、初めは UNKNOWN を返すことがある）。 */
const MERGEABLE_TRIES = 3;

/**
 * PR が main とぶつかっているか（mergeable が CONFLICTING）。UNKNOWN・読めない時は、間を空けて MERGEABLE_TRIES 回まで読み直す。
 * 決まらなければ false（今までどおりの次の手）。
 */
async function conflicting(ctx: Context, url: string): Promise<boolean> {
  for (let i = 0; i < MERGEABLE_TRIES; i++) {
    if (i > 0) await ctx.sleep(STATE_GAP_MS);
    const r = ctx.exec('gh', ['pr', 'view', url, '--json', 'mergeable', '-q', '.mergeable']);
    const mergeable = r.status === 0 ? r.stdout.trim() : '';
    if (mergeable === 'CONFLICTING') return true;
    if (mergeable === 'MERGEABLE') return false;
  }
  return false;
}

/** 1 で終わった訳の字が GitHub の一時の誤りなら down（出力のほかの行は見ない。見張りの揺れの探しの行などで取りすぎないため）。 */
const downOf = (reason: string): Cause | undefined => (githubDown(reason) ? 'down' : undefined);

/** PR の state を読む（読めなければ、間を空けて STATE_TRIES 回まで読み直す。読めなければ undefined）。MERGED が見えたらすぐ返す。 */
async function readState(ctx: Context, url: string): Promise<string | undefined> {
  let last: string | undefined;
  for (let i = 0; i < STATE_TRIES; i++) {
    if (i > 0) await ctx.sleep(STATE_GAP_MS);
    const r = ctx.exec('gh', ['pr', 'view', url, '--json', 'state', '-q', '.state']);
    const state = r.status === 0 ? r.stdout.trim() : '';
    if (state === 'MERGED') return state;
    if (state !== '') last = state;
  }
  return last;
}

/**
 * レビューの後の CI を待ち、全て通った時だけ merge し、main の workflow を待つ。
 * 始める前の確かめ（役・自分の PR か・判定・head・方法）で断る時は、待たずに TpmError（終了コード 1）。
 */
export async function ship(ctx: Context, url: string, options: ShipOptions = {}): Promise<WatchResult> {
  const total = options.timeout ?? WATCH_MINUTES.ship;
  if (!Number.isFinite(total) || total <= 0) throw new TpmError('--timeout は、0 より大きい分にしてください');
  assertNotTooLong(total);
  const notMine = options.notMine === undefined ? {} : { notMine: options.notMine };
  let first: MergePlan;
  try {
    first = prepareMerge(ctx, url, { ...notMine, ...(options.method === undefined ? {} : { method: options.method }) }, 'roster ship');
  }
  catch (e) {
    // 始める前の確かめで、GitHub が応えずに読めなかった時だけ、次の手を足す（ほかの断りの字は変えない）。
    if (e instanceof TpmError && githubDown(e.message)) throw new TpmError(`${e.message}\n${downStep(url)}`);
    throw e;
  }
  const start = ctx.now().getTime();
  const elapsed = (): number => (ctx.now().getTime() - start) / 60_000;
  // 長さを過ぎた・付いていない時の行の「もう 1 度」は、merge の前（PR の見張り）だけ roster ship を書く。merge の後（main）は roster watch main のまま。
  const watchOptions = (minutes: number, again?: string): WatchOptions => ({ timeout: Math.max(0, minutes), ...(again === undefined ? {} : { again }), ...notMine });
  const finish = (code: number, lines: string[], merged: boolean | undefined, cause?: Cause): WatchResult => {
    const seconds = Math.round((ctx.now().getTime() - start) / 1000);
    const key = keyOf(ctx.env);
    const role = selfOf(ctx.env).roleText;
    const record: WatchRecord = {
      at: new Date(start).toISOString(),
      kind: 'ship',
      target: first.url,
      result: RESULT_OF[code] ?? 'invalid',
      code,
      polls: 0,
      seconds,
      ...(merged === undefined ? {} : { merged }),
      ...(key === undefined ? {} : { key }),
      ...(role === undefined ? {} : { role }),
    };
    try {
      ctx.state.append(WATCH_LOG, record);
    }
    catch {
      // 記録を書けなくても、終了コード（merge したか）は変えない。
    }
    return { code, lines: [...lines, `（roster ship: ${span(seconds)}）`, nextStep(code, first.url, cause ?? spentOf(lines))] };
  };
  const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

  // 1. PR の CI を待つ。全て通った（passed）時だけ先へ進む。
  let pr: WatchResult;
  try {
    pr = await watchPr(ctx, first.url, watchOptions(Math.min(PR_MINUTES, total), `roster ship ${first.url}`));
  }
  catch (e) {
    if (!(e instanceof TpmError)) throw e;
    return finish(SHIP_EXIT.error, [e.message, 'merge していない'], false, downOf(e.message));
  }
  if (pr.code !== WATCH_EXIT.passed) {
    const conflict = pr.code === WATCH_EXIT.none && await conflicting(ctx, first.url);
    return finish(beforeMerge(pr.code), [...pr.lines, 'merge していない'], false, conflict ? 'conflict' : undefined);
  }

  // 2. merge の直前に、もう 1 度確かめる（CI を待つ間の push・判定の見直しを止める）。gh の読み誤りに備えて 1 度だけやり直す。方法は始めに決めた物。
  let plan: MergePlan | undefined;
  let refused = '';
  for (let i = 0; i < 2 && plan === undefined; i++) {
    try {
      plan = prepareMerge(ctx, first.url, { ...notMine, method: first.method }, 'roster ship');
    }
    catch (e) {
      if (!(e instanceof TpmError)) throw e;
      // GitHub の誤りでない断りを見たら、それを残す（2 度目の 5xx で本当の訳を消さない）。
      if (refused === '' || githubDown(refused)) refused = e.message;
      if (i === 0) await ctx.sleep(STATE_GAP_MS);
    }
  }
  if (plan === undefined) return finish(SHIP_EXIT.error, [...pr.lines, refused, 'merge していない'], false, downOf(refused));

  // 3. merge を打ち、PR の state で merge したかを決める。
  const merged: string[] = [];
  let mergeError: string | undefined;
  try {
    runMerge(ctx, plan);
  }
  catch (e) {
    if (!(e instanceof TpmError)) throw e;
    mergeError = e.message;
  }
  const state = await readState(ctx, plan.url);
  if (state === undefined) return finish(SHIP_EXIT.unknown, [...pr.lines, ...(mergeError === undefined ? [] : [mergeError]), `merge を打ったが、PR の state を ${STATE_TRIES} 度読めなかった（merge したか分からない）`], undefined);
  if (state !== 'MERGED') {
    const why = mergeError ?? `gh pr merge は通ったが、PR は ${state} のまま（merge queue に積んだだけか、まだ merge されていない）`;
    return finish(SHIP_EXIT.error, [...pr.lines, why, 'merge していない'], false, downOf(why));
  }
  if (mergeError !== undefined) merged.push(`gh pr merge は落ちたが、PR は merge 済みだった（${mergeError}）`);
  merged.push(...mergedLines(plan));

  // 4. main の workflow を、全体の残りの長さで待つ。ここからは merge 済みなので、どの誤りも merge した終わり方（12）にする。
  try {
    const main = await watchMain(ctx, plan.url, watchOptions(total - elapsed()));
    return finish(afterMerge(main.code), [...pr.lines, ...merged, ...main.lines], true);
  }
  catch (e) {
    return finish(SHIP_EXIT.mainError, [...pr.lines, ...merged, `main の workflow を見張れない: ${message(e)}`], true);
  }
}
