// roster ship: レビューの後の「PR の CI を待つ → みな通った時だけ merge → main の workflow を待つ」を 1 つの命令にまとめる（t-pb7b）。
// 担当は判定を読んだ回に、この命令を裏で起こして手を止める。終わると 1 度だけ起こされ、終了コードで merge したかと結果が分かる。
// 見張りは roster watch pr・roster watch main と同じ物を使い、merge は roster pr merge と同じ確かめ（prepareMerge）を、待つ前と merge の直前の 2 度通す。
// roster pr merge は CI を見ない（judgeMerge は判定と head だけ）ので、「CI がみな通った」をここで確かめてから merge する。
import type { Context } from '../context.ts';
import { envOf } from '../env.ts';
import { TpmError } from '../skill-sets.ts';
import { span } from '../watch.ts';
import { mergedLines, prepareMerge, runMerge, type MergeMethod, type MergePlan } from './pr.ts';
import { WATCH_EXIT, WATCH_LOG, WATCH_MINUTES, watchMain, watchPr, type WatchRecord, type WatchResult } from './watch.ts';

/**
 * roster ship の終了コード。merge した後の終わり方は 0・11・12・21・31 だけ、merge していない終わり方は 1・10・20・30 だけにする
 * （担当がコードだけで merge したかを読めるように）。
 */
export const SHIP_EXIT = {
  /** CI が通り、merge し、main の workflow も通った。 */
  passed: 0,
  /** merge していない: 始める前の確かめで断った・merge を断られた・PR の CI を見張れない。 */
  error: 1,
  /** merge していない: PR の CI が落ちた（取り消しも含む）。 */
  failed: 10,
  /** merge した: main の workflow が落ちた。 */
  mainFailed: 11,
  /** merge した: main の workflow を見張れなかった。 */
  mainError: 12,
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

/** roster ship の旗。 */
export interface ShipOptions {
  /** 全体の長さ（分。既定 50。担当の session のキャッシュが 1 時間で切れる前に起こすため）。 */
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

/** 終わった時の次の手（最後の 1 行）。 */
function nextStep(code: number, url: string): string {
  switch (code) {
    case SHIP_EXIT.passed: return `次: roster report merged --pr ${url} --note "<一言>"`;
    case SHIP_EXIT.mainNone: return `次: roster report merged --pr ${url} --note "<一言>"（main で動く workflow が無いのが正しいかも一言に書く）`;
    case SHIP_EXIT.failed: return `次: merge していない。落ちた所を読むなら skill ship-read を ${url} で呼ぶ。直すか、揺れなら 1 度流し直してから roster ship を打ち直す`;
    case SHIP_EXIT.mainFailed: return `次: merge した。落ちた所を読むなら skill ship-read を ${url} main で呼ぶ。流し直すか直してから roster report merged`;
    case SHIP_EXIT.mainError: return `次: merge した。roster watch main ${url} を打ち直し、見張れなければ roster ask tpm`;
    case SHIP_EXIT.timeout: return `次: merge していない。roster ship ${url} をもう 1 度。2 度続けて過ぎたら roster ask tpm`;
    case SHIP_EXIT.mainTimeout: return `次: merge した。roster watch main ${url} を裏で起こして待つ`;
    case SHIP_EXIT.none: return `次: merge していない。repo に PR で動く workflow が在るはずなら、roster ship ${url} をもう 1 度`;
    default: return '次: merge していない。上の訳を直してから打ち直す';
  }
}

/** merge の命令が落ちた時: PR の state を読み直し、merge 済みなら true（GitHub の 5xx でも、merge は済んでいることがある）。 */
function mergedAnyway(ctx: Context, url: string): boolean {
  const r = ctx.exec('gh', ['pr', 'view', url, '--json', 'state', '-q', '.state']);
  return r.status === 0 && r.stdout.trim() === 'MERGED';
}

/**
 * レビューの後の CI を待ち、みな通った時だけ merge し、main の workflow を待つ。
 * 始める前の確かめ（役・自分の PR か・判定・head・方法）で断る時は、待たずに TpmError（終了コード 1）。
 */
export async function ship(ctx: Context, url: string, options: ShipOptions = {}): Promise<WatchResult> {
  const total = options.timeout ?? WATCH_MINUTES.ship;
  if (!Number.isFinite(total) || total <= 0) throw new TpmError('--timeout は、0 より大きい分にしてください');
  const pass = { ...(options.method === undefined ? {} : { method: options.method }), ...(options.notMine === undefined ? {} : { notMine: options.notMine }) };
  const first = prepareMerge(ctx, url, pass, 'roster ship');
  const start = ctx.now().getTime();
  const elapsed = (): number => (ctx.now().getTime() - start) / 60_000;
  const watchOptions = (minutes: number) => ({ timeout: Math.max(0, minutes), ...(options.notMine === undefined ? {} : { notMine: options.notMine }) });
  const finish = (code: number, lines: string[], merged: boolean): WatchResult => {
    const key = envOf(ctx.env, 'KEY');
    const role = envOf(ctx.env, 'ROLE');
    const record: WatchRecord = {
      at: new Date(start).toISOString(),
      kind: 'ship',
      target: first.url,
      result: RESULT_OF[code] ?? 'invalid',
      code,
      polls: 0,
      seconds: Math.round((ctx.now().getTime() - start) / 1000),
      merged,
      ...(key === undefined ? {} : { key }),
      ...(role === undefined ? {} : { role }),
    };
    ctx.state.append(WATCH_LOG, record);
    return { code, lines: [...lines, `（roster ship: ${span(record.seconds)}）`, nextStep(code, first.url)] };
  };

  // 1. PR の CI を待つ。みな通った（passed）時だけ先へ進む。
  const pr = await watchPr(ctx, first.url, watchOptions(Math.min(PR_MINUTES, total)));
  if (pr.code !== WATCH_EXIT.passed) return finish(beforeMerge(pr.code), [...pr.lines, 'merge していない'], false);

  // 2. merge の直前に、もう 1 度確かめる（CI を待つ間に push・判定の見直しがあった時に止める）。
  let plan: MergePlan;
  try {
    plan = prepareMerge(ctx, first.url, pass, 'roster ship');
  }
  catch (e) {
    if (!(e instanceof TpmError)) throw e;
    return finish(SHIP_EXIT.error, [...pr.lines, e.message], false);
  }
  const merged: string[] = [];
  try {
    runMerge(ctx, plan);
  }
  catch (e) {
    if (!(e instanceof TpmError)) throw e;
    if (!mergedAnyway(ctx, plan.url)) return finish(SHIP_EXIT.error, [...pr.lines, e.message], false);
    merged.push(`gh pr merge は落ちたが、PR は merge 済みだった（${e.message}）`);
  }
  merged.push(...mergedLines(plan));

  // 3. main の workflow を、全体の残りの長さで待つ。
  let main: WatchResult;
  try {
    main = await watchMain(ctx, plan.url, watchOptions(total - elapsed()));
  }
  catch (e) {
    if (!(e instanceof TpmError)) throw e;
    return finish(SHIP_EXIT.mainError, [...pr.lines, ...merged, `main の workflow を見張れない: ${e.message}`], true);
  }
  return finish(afterMerge(main.code), [...pr.lines, ...merged, ...main.lines], true);
}
