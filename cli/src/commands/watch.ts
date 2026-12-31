// roster watch: PR の CI・merge の後の main の workflow・tag の push で動いた workflow・名指した回 1 つ・GitHub の戻りを、model を使わずに見張る。
// メンバーは、この命令を裏で起こして手を止める（Claude Code の Bash の「裏で動かす」。命令が終わると、Claude Code がメンバーを起こし、終了コードを渡す）。
// 出す字は短くする（結果の 1〜数行だけ。途中の様子は出さない）。通ったかは、終了コードで分かる。
import type { Context } from '../context.ts';
import { assertOwnPr } from '../own-pr.ts';
import { TpmError } from '../skill-sets.ts';
import { badTag, lookChecks, lookGithub, lookHead, lookMain, lookRun, lookTag, markCut, namedList, parsePr, span, type Look, type PrRef } from '../watch.ts';
import { rerunning } from '../flaky.ts';
import { EPISODE_GAP_MS, lookStranded, RESCUE_LIMIT, rerunStranded, type Stranded, type StrandKind } from '../rescue.ts';
import { findFlaky, findsFlaky, readsOnly, recordFound } from './flaky.ts';
import { keyOf, selfOf } from '../self.ts';

/**
 * 見張りの終了コード。使い方の誤りは commander が 2、決まりの誤り（TpmError）は 1 で終わるので、結果はそれと重ならない数にする。
 * 「check が付いていない」（none）は、「通った」（passed）にしない。
 */
export const WATCH_EXIT = { passed: 0, error: 1, failed: 10, timeout: 20, none: 30 } as const;

/** 見張りの種類（ship は roster ship。PR の CI と main の workflow を続けて見張る）。 */
export type WatchKind = 'pr' | 'main' | 'tag' | 'run' | 'github' | 'ship';

/** 見張りの結果（出す行と終了コード）。 */
export interface WatchResult {
  code: number
  lines: string[]
}

/** 見張りの旗。 */
export interface WatchOptions {
  /** 見張る長さ（分）。0 なら、今の様子を 1 回見て、待たずに終わる。 */
  timeout?: number
  /** 自分の課題の物でない PR を見張る訳（pr・main だけ。付ければ、PR がメンバーの物かを確かめない。own-pr.ts）。 */
  notMine?: string
  /** 長さを過ぎた・付いていない時の行に書く、もう 1 度打つ命令（pr・main だけ。無ければ roster watch pr|main <URL>。roster ship が自分の命令を書く）。 */
  again?: string
}

/** 既定の長さ（分）。run は、手で起こした長い回（lightboard の docs-shots は job の上限が 40 分）と runner の待ちが収まる長さ。 */
export const WATCH_MINUTES: Readonly<Record<WatchKind, number>> = { pr: 30, main: 30, tag: 30, run: 60, github: 120, ship: 50 };

/** 聞く間（ミリ秒）: 初めの間・延ばす倍率・長くてもこの間。 */
const FIRST_MS = 20_000;
const GROW = 1.5;
const MAX_MS = 60_000;
/**
 * merge の後の main の workflow の聞く間（local-28）。メンバーは、この見張りが終わるまで【merged】を送れずに手を止めているので、終わったのに早く気づく:
 * 始めの MAIN_STEADY_MS の間は間を延ばさず FIRST_MS おきに聞き、「通った」を 1 度見たら MAIN_CONFIRM_MS の後に 2 度目を見る。
 * 2 度目をすぐ見てよいのは、遅れて作られる回を、merge から 2 分の待ち（cli/src/watch.ts の RUN_GRACE_MS。その間は「通った」を返さない）が受けるため。
 * ほかの見張り（PR・tag・回・GitHub）の間は変えない（PR の CI を待つ間はレビューが並んで進み、早く気づいても縮まない）。
 */
const MAIN_STEADY_MS = 10 * 60_000;
const MAIN_CONFIRM_MS = 5_000;
/** check が付くのを待つ長さ（ミリ秒）。過ぎても付かなければ、「付いていない」で終わる。 */
export const NONE_GRACE_MS = 5 * 60_000;
/**
 * 「通った」「戻った」とみなすのに要る、間を空けて続けて見た回数。1 度見ただけでは終えない:
 * 遅れて付く check・遅れて作られる回（PR を出してすぐ見張ると、作られた所までしか見えないことがある）と、GitHub の戻りかけの揺れのため。
 */
const STREAK = 2;

/** 見張りの記録（watch.jsonl の 1 行）。命令の字やメッセージは入れない。 */
export interface WatchRecord {
  /** 始めた時刻。 */
  at: string
  kind: WatchKind
  /** 見張った物（PR の URL・repo・`<owner/repo>@<tag>`・`<owner/repo>#<回の id>`）。 */
  target: string
  /** 結果（Look の state。長さを過ぎた時は timeout）。 */
  result: Look['state'] | 'timeout'
  /** roster ship が merge したか（ship の行だけ）。 */
  merged?: boolean
  code: number
  /** 聞いた回数。 */
  polls: number
  /** 始めから終わりまでの秒。 */
  seconds: number
  /** 1 度だけ見た見張り（長さが 0。--timeout 0 と、roster ship の中で残りの長さが 0 になった main の見張り）。待つ見張りと分けて数えるため（t-rx6q）。待つ見張りには付けない。 */
  once?: true
  key?: string
  role?: string
}

/** 見張りの記録の file。 */
export const WATCH_LOG = 'watch.jsonl';

interface Loop {
  kind: WatchKind
  target: string
  /** 1 回見る。 */
  look: () => Look
  /** 「通った」とみなすのに要る、続けて通った回数。 */
  streak: number
  /** 落ちた物が分かっても、ほかが全て終わるまで待つか（main の workflow。roster report merged が、全て終わるまで送らないため）。 */
  settle: boolean
  /** 結果の行に書く、見た物の呼び名（check・workflow）。 */
  noun: string
  /** もう 1 度見張る時に打つ命令（長さを過ぎた時の行に書く）。 */
  again: string
  /** 「まだ」の行の終わりに書く、次の手（無ければ「もう 1 度見張るなら <again>。2 度続けて過ぎたら roster ask tpm」）。 */
  retry?: string
  /** 回が作られきるのを待っている間の、待つ訳（main は「merge から 2 分の内」）。 */
  grace?: string
  /** 落ちたと分かった時に、runner の付かない取り消しを見分けて流し直す手（AI-79。rescuer が作る）。 */
  rescue?: Rescue
  /** 聞く間を替える（main だけ）。steadyMs の間は間を延ばさず（GitHub が応えない時は延ばす）、「通った」を見た後は confirmMs だけ待って次を見る。無ければ、見るたびに間を延ばす。 */
  pace?: { steadyMs: number, confirmMs: number }
}

/** 落ちた時の、流し直しの手の答え。wait なら終えずに見張り続ける。lines は結果に足す行。 */
interface RescueStep {
  wait: boolean
  lines: string[]
}

type Rescue = (look: Extract<Look, { state: 'failed' }>) => Promise<RescueStep>;

/**
 * --timeout の上限（分）。これを越える長さは断る（t-bpkw）。単位を秒と取り違えた `--timeout 560` が、9 時間余りの見張りになったため（台帳 #1570）。
 * 知らせて続けるのでなく断る: 見張りは裏で起こすので、始めに出した知らせは、終わるまで読まれない。
 * 線は、いちばん長い既定（github の 120 分）と、それを少し延ばした値が通る所に置く。
 */
export const MAX_MINUTES = 180;

/** 分を「9 時間 20 分」の形にする。 */
function hours(minutes: number): string {
  const m = Math.round(minutes);
  return `${Math.floor(m / 60)} 時間${m % 60 === 0 ? '' : ` ${m % 60} 分`}`;
}

/** --timeout が長すぎれば断る（roster watch と roster ship）。 */
export function assertNotTooLong(minutes: number): void {
  if (minutes <= MAX_MINUTES) return;
  throw new TpmError(`--timeout の単位は分です。${minutes} は ${hours(minutes)}に当たり、上限の ${MAX_MINUTES} 分（${hours(MAX_MINUTES)}）を越えるので、見張りを始めていません。${minutes} 秒のつもりなら --timeout ${Math.ceil(minutes / 60)}、既定の長さでよければ --timeout を外して打ち直してください`);
}

function minutes(kind: WatchKind, options: WatchOptions): number {
  const m = options.timeout ?? WATCH_MINUTES[kind];
  if (!Number.isFinite(m) || m < 0) throw new TpmError('--timeout は、0 以上の分にしてください（0 は、今の様子を 1 回見て終わる）');
  assertNotTooLong(m);
  return m;
}

/** 結果の行。 */
function report(loop: Loop, look: Look, timedOut: boolean, seconds: number): WatchResult {
  const waited = span(seconds);
  const retry = loop.retry ?? `もう 1 度見張るなら ${loop.again}。2 度続けて過ぎたら roster ask tpm`;
  switch (look.state) {
    case 'passed':
      if (timedOut) return { code: WATCH_EXIT.timeout, lines: [`まだ: ${loop.kind === 'github' ? 'GitHub は 1 度応えた' : `${loop.noun} ${look.total} つは終わっていた`}が、続けてもう 1 度は見ていない（${waited}）。${retry}`] };
      if (loop.kind === 'github') return { code: WATCH_EXIT.passed, lines: [`戻った: GitHub が応えた（${waited}）`] };
      return { code: WATCH_EXIT.passed, lines: [`通った: ${loop.noun} ${look.total} つ${look.cancelled === undefined ? '' : `・取り消し ${look.cancelled} つ（後の回が済ませたかは見ていない）`}（${waited}）`] };
    case 'failed':
      return { code: WATCH_EXIT.failed, lines: [`落ちた: ${namedList(look.failed)}`, `ほかの ${loop.noun}: 通った ${look.passed}・まだ ${look.pending}（${waited}）`] };
    case 'pending':
      return { code: WATCH_EXIT.timeout, lines: [look.behind === true ? `まだ: PR の head が、branch の先（push した commit）に追いついていない（${waited}）。${retry}` : look.total === 0 ? `まだ: ${loop.noun} の回がまだ作られていない（${waited}）。${retry}` : look.done === look.total ? `まだ: ${loop.noun} ${look.total} つは終わっているが、${loop.grace ?? 'merge から 2 分の内'}なので、回が作られきるのを待っている（${waited}）。${retry}` : `まだ: ${loop.noun} ${look.total} つのうち ${look.total - look.done} つが終わっていない（${waited}）。${retry}`] };
    case 'none':
      return { code: WATCH_EXIT.none, lines: [`${loop.noun} が付いていない（${waited}）。通ったのではない。repo に、ここで動く workflow が在るはずなら、${loop.again} でもう 1 度見張る`] };
    case 'unreachable':
      return { code: WATCH_EXIT.timeout, lines: [`まだ: GitHub が応えない（${waited}。最後の誤り: ${look.message}）。${retry}`] };
    case 'invalid':
      return { code: WATCH_EXIT.error, lines: [`見張れない: ${look.message}`] };
  }
}

/** 終わるまで（長さを過ぎるまで）聞き続ける。聞く間は、初めは短く、長く待つほど空ける（main は loop.pace で替える）。GitHub が応えない間も、止まらずに聞き直す。 */
async function watch(ctx: Context, loop: Loop, options: WatchOptions): Promise<WatchResult> {
  const limit = minutes(loop.kind, options) * 60_000;
  const start = ctx.now().getTime();
  let polls = 0;
  let streak = 0;
  let gap = FIRST_MS;
  /** 流し直しの手が出した行（結果の後ろに足す）。 */
  const notes: string[] = [];
  const finish = (look: Look, timedOut: boolean): WatchResult => {
    const seconds = (ctx.now().getTime() - start) / 1000;
    const base = report(loop, look, timedOut, seconds);
    const result = { ...base, lines: [...base.lines, ...notes] };
    const key = keyOf(ctx.env);
    const role = selfOf(ctx.env).roleText;
    const record: WatchRecord = {
      at: new Date(start).toISOString(),
      kind: loop.kind,
      target: loop.target,
      result: result.code === WATCH_EXIT.timeout ? 'timeout' : look.state,
      code: result.code,
      polls,
      seconds: Math.round(seconds),
      ...(limit === 0 ? { once: true as const } : {}),
      ...(key === undefined ? {} : { key }),
      ...(role === undefined ? {} : { role }),
    };
    ctx.state.append(WATCH_LOG, record);
    return result;
  };
  for (;;) {
    const look = loop.look();
    polls++;
    const elapsed = ctx.now().getTime() - start;
    streak = look.state === 'passed' ? streak + 1 : 0;
    // 落ちた物: PR の check は、1 つ分かった所で終える。main の workflow は、ほかがまだ動いている・merge から 2 分の内なら、全て終わるまで待つ。
    const settled = look.state === 'failed' && !(loop.settle && (look.pending > 0 || look.fresh === true));
    if (look.state === 'invalid') return finish(look, false);
    if (settled) {
      // runner の付かない取り消しだけなら、流し直して見張り続ける（AI-79）。
      const step = loop.rescue === undefined ? { wait: false, lines: [] } : await loop.rescue(look);
      notes.push(...step.lines);
      if (!step.wait) return finish(look, false);
    }
    // 落ちた物を、流し直しの手が「待つ」とした（命令が流し直した・流し直しを待っている）。
    const rescuing = settled;
    if (look.state === 'passed' && (streak >= loop.streak || limit === 0)) return finish(look, false);
    if (look.state === 'none' && (limit === 0 || elapsed >= Math.min(NONE_GRACE_MS, limit))) return finish(look, false);
    // 長さに達したら終える。残りが聞く間より短ければ、残りだけ眠って、長さの所で最後に 1 度見る。
    // 流し直した回を待っている所で長さに達したら、落ちた（10）でなく、まだ（20）で終える（メンバーが、動いている回を手で流し直さないため。review-2 の指摘 1）。
    if (elapsed >= limit && rescuing && look.state === 'failed') {
      notes.push(RESCUE_WAITING);
      return finish({ state: 'pending', done: look.passed, total: look.passed + look.pending + look.failed.length }, true);
    }
    if (elapsed >= limit) return finish(look, true);
    const wait = loop.pace !== undefined && look.state === 'passed' ? loop.pace.confirmMs : gap;
    await ctx.sleep(Math.min(wait, limit - elapsed));
    // GitHub が応えない間（上限に当たった時も）は、pace が在っても間を延ばす（詰めて聞いて戻りを遅らせない）。
    if (loop.pace === undefined || elapsed >= loop.pace.steadyMs || look.state === 'unreachable') gap = Math.min(Math.round(gap * GROW), MAX_MS);
  }
}

function prOf(url: string): PrRef {
  const pr = parsePr(url);
  if (pr === undefined) throw new TpmError(`PR の URL（https://github.com/<owner>/<repo>/pull/<番号>）を書いてください: ${url}`);
  return pr;
}

/**
 * PR の今の head の commit の check が、全て終わるまで見張る（全て終わったのを、間を空けて 2 度見たら「通った」）。
 * 読むだけのメンバー（Staff Engineer メンバー・Auditor）が長さを書かずに打った時は、1 度だけ見て終わる（ONCE_LINE）。
 * 毎回、先に PR の head が branch の先に追いついているかを見る（push の直後に、前の commit の落ちた check で 10 にしない。台帳 #340）。
 */
export function watchPr(ctx: Context, url: string, given: WatchOptions = {}): Promise<WatchResult> {
  const pr = prOf(url);
  // 読むだけのメンバーは PR の CI を待たない（待つのは課題のメンバーと roster ship）。長さを書かずに打ったら、--timeout 0 と同じ道を通す（local-28）。
  const once = given.timeout === undefined && readsOnly(ctx);
  const options: WatchOptions = once ? { ...given, timeout: 0 } : given;
  const note = [...ownPr(ctx, pr.url, 'OPEN', 'roster watch pr', options), ...(once ? [ONCE_LINE] : [])];
  return watch(ctx, { kind: 'pr', target: pr.url, look: () => lookPr(ctx, pr), streak: STREAK, settle: false, noun: 'check', again: options.again ?? `roster watch pr ${pr.url}`, ...(once ? { retry: ONCE_RETRY } : {}), rescue: rescuer(ctx, pr.repo, options) }, options)
    .then(result => withFlaky(ctx, result, pr, 'pr', options))
    .then(result => withNote(note, result));
}

/** 読むだけのメンバーの roster watch pr を、1 度だけ見る形に替えた時の行。 */
export const ONCE_LINE = '読むだけのメンバーの見張りなので、待たずに 1 度だけ見た（--timeout 0 と同じ。PR の CI を待つのは課題のメンバーと roster ship。待つ訳があれば --timeout <分> を付ける）';

/** 読むだけのメンバーの 1 度だけ見た見張りが「まだ」だった時の、次の手（待つ見張りの「2 度続けて過ぎたら roster ask tpm」は当たらない）。 */
const ONCE_RETRY = 'CI を待たずに、ほかを先に読む（もう 1 度見るなら、同じ命令を打つ）';

/**
 * PR を 1 回見る。落ちた check の回に新しい試みが動いていれば（流し直した直後）、「落ちた」でなく「まだ」と見る
 * （前の試みの落ちた check を見て 10 で終え、メンバーが「また落ちた」と読み違えないため。t-q49q の review-1 の指摘 4）。
 * 取り消された check は、時間の上限で切れた物に印を付ける（AI-91）。
 */
function lookPr(ctx: Context, pr: PrRef): Look {
  const look = lookHead(ctx.exec, pr) ?? lookChecks(ctx.exec, pr);
  if (look.state !== 'failed') return look;
  if (!rerunning(ctx.exec, pr.repo, look.failed.map(f => f.url))) return { ...look, failed: markCut(ctx.exec, pr.repo, look.failed) };
  return { state: 'pending', done: look.passed, total: look.passed + look.pending + look.failed.length };
}

/**
 * 見張りが「通った」で終わったら、たまに落ちる試験を探し、見つけた行を結果に足す（終了コードは変えない）。
 * 1 度だけ見る見張り（--timeout 0。レビューのメンバーが CI を読む時など）では探さない。
 */
async function withFlaky(ctx: Context, result: WatchResult, pr: PrRef, where: 'pr' | 'main', options: WatchOptions): Promise<WatchResult> {
  if (result.code !== WATCH_EXIT.passed || options.timeout === 0) return result;
  return { ...result, lines: [...result.lines, ...await findFlaky(ctx, pr, where)] };
}

const strandedName = (s: Stranded): string => `${s.workflow} / ${s.name}（${s.url}）`;

/** 後の回が在るので流し直さなかった行の頭（roster ship が、次の手を替えるのに見る。AI-124）。 */
export const LATER_LINE = '外の障害で落ちたが、流し直さない: ';

/** 外の障害の形の名。 */
const NOUN: Readonly<Record<StrandKind, string>> = { stranded: 'runner が付かない取り消し', unfetched: 'action の取り落とし' };

/** 流し直しきった時の行の頭（roster ship が、次の手を替えるのに見る）。runner が付かない取り消し（AI-79）。 */
export const SPENT_LINE = `${NOUN.stranded}が `;
/** 流し直しきった時の行の頭。action の取り落とし（AI-124）。 */
export const SPENT_UNFETCHED_LINE = `${NOUN.unfetched}が `;

/** 外の障害の形ごとの字。 */
const KIND_TEXT: Readonly<Record<StrandKind, { noun: string, label: string, spent: string, cause: string, failed: string }>> = {
  stranded: {
    noun: NOUN.stranded,
    label: 'runner が付かない取り消し（GitHub の容量）',
    spent: SPENT_LINE,
    cause: '外の障害: GitHub の macOS などの runner の容量。annotation「The job was not acquired by Runner」',
    failed: 'runner が付かずに取り消された',
  },
  unfetched: {
    noun: NOUN.unfetched,
    label: 'action の取り落とし（runner が action を取れなかった）',
    spent: SPENT_UNFETCHED_LINE,
    cause: '外の障害: runner が codeload.github.com から action を取れなかった。annotation「Failed to download archive … after N attempts」・使い手の step は動いていない',
    failed: '「Set up job」で action を取れずに落ちた',
  },
};

/** job の形を並べた字（同じ回に 2 つの形が混ざれば、両方を・で並べる）。 */
const kindsOf = (jobs: Stranded[], pick: (t: (typeof KIND_TEXT)[StrandKind]) => string): string => [...new Set(jobs.map(j => j.kind))].map(k => pick(KIND_TEXT[k])).join('・');

/** 流し直した回を待っている所で、見張りの長さに達した時の行。 */
const RESCUE_WAITING = `命令が外の障害（runner の付かない取り消し・action の取り落とし）を流し直し、その回がまだ終わっていない。見張りを打ち直せば（${EPISODE_GAP_MS / 60_000} 分の内なら）、流し直した数を GitHub の試みから続けて数える（手では流し直さない）`;

/**
 * 外の障害（runner の付かない取り消し・action の取り落とし）を見分けて流し直す手を作る（AI-79・AI-124。protocol.md の「たまに落ちる試験」）。
 * - 落ちた物が、全て外の障害の時だけ、その job を流し直して見張り続ける。本当の落ちが 1 つでもあれば、今までどおり終える。
 * - 流し直しは、job ごとに、外の障害の 1 続きの中で RESCUE_LIMIT 度まで（2 つの形を合わせて数える）。数は命令の中で覚えず、GitHub の回の試みの時刻から数える（見張りを打ち直しても、2 つの見張りが同じ PR を見ても合う。時間を空けて打ち直せば数え直す。rescue.ts の EPISODE_GAP_MS）。
 * - 回が動いている（ほかが流し直した）時は、流し直さずに待つ。流し直した直後は、GitHub が新しい試みを見せるまで、同じ試みから 2 度流し直さない。
 * - 流し直したら、回ごとに 1 件だけ台帳に書き、TPM メンバーに送る（tag「たまに落ちる試験」。2 度目は同じ件に寄せる）。
 * - 読むだけのメンバー（レビューのメンバー・Auditor）・メンバーでない Claude Code の session・1 度だけ見る見張り（--timeout 0）では、流し直さず台帳にも書かず、見分けた事を 1 行出すだけ。
 */
function rescuer(ctx: Context, repo: string, options: WatchOptions): Rescue {
  const acts = findsFlaky(ctx) && options.timeout !== 0;
  /** この見張りが流し直した、回と試み（`<回>:<試み>`）。 */
  const reran = new Set<string>();
  /** 後の commit の回が在るので流し直さないと出した回（行を見回りごとに重ねない）。 */
  const left = new Set<number>();
  return async (look) => {
    const found = lookStranded(ctx.exec, repo, look.failed, ctx.now());
    if (found.state === 'none') return { wait: false, lines: [] };
    if (!acts) return { wait: false, lines: [`${kindsOf(found.jobs, t => t.label)}: ${found.jobs.map(strandedName).join('・')}。この見張りは流し直さない（読むだけのメンバーか、1 度だけ見る見張り）`] };
    const spent = found.jobs.find(s => s.stranded > RESCUE_LIMIT);
    if (spent !== undefined) {
      return { wait: false, lines: [`${KIND_TEXT[spent.kind].spent}${spent.stranded} 度続いた: ${strandedName(spent)}。命令の流し直しは ${RESCUE_LIMIT} 度まで。手では流し直さず、外の障害として roster ask tpm で知らせる。TPM メンバーが打ち直すと決めるまで、roster ship も見張りも打ち直さない（protocol.md の「たまに落ちる試験」）`] };
    }
    const lines: string[] = [];
    // 流し直した（か、流し直した回・ほかが流し直した回を待つ）回が在れば、見張り続ける。後の commit の回が在る回だけなら終える（PR の review-2 の指摘 2）。
    let waiting = false;
    // 回ごとに 1 度だけ流す（同じ回の取り消しは、同じ試みにまとめて流す）。
    const byRun = new Map<number, Stranded[]>();
    for (const s of found.jobs) byRun.set(s.run, [...(byRun.get(s.run) ?? []), s]);
    for (const [run, jobs] of byRun) {
      const head = jobs[0] as Stranded;
      const attempt = Math.max(...jobs.map(j => j.attempt));
      if (reran.has(`${run}:${attempt}`)) {
        waiting = true;
        continue;
      }
      const r = rerunStranded(ctx.exec, head);
      const names = jobs.map(strandedName).join('・');
      if (r.state === 'refused') return { wait: false, lines: [...lines, `${kindsOf(jobs, t => t.noun)}を流し直せなかった: ${names}（${r.message}）`] };
      if (r.state === 'busy') {
        waiting = true;
        continue;
      }
      if (r.state === 'later') {
        if (!left.has(run)) lines.push(`${LATER_LINE}${kindsOf(jobs, t => t.noun)}: ${names}。後の commit の回（${r.url}）が在るので流し直さない（その回が同じ workflow を流す。古い回を流し直すと、後の回の公開を前の commit で上書きしうる）。手でも流し直さない`);
        left.add(run);
        continue;
      }
      waiting = true;
      reran.add(`${run}:${attempt}`);
      lines.push(`${kindsOf(jobs, t => t.label)}: ${names} を流し直した（命令の流し直し ${Math.max(...jobs.map(j => j.stranded))} 度目・${RESCUE_LIMIT} 度まで）`);
      lines.push(...await recordFound(ctx, [{
        mark: { where: 'ci', repo: head.repo, workflow: head.workflow, jobs: jobs.map(j => j.name), sha: head.sha, runIds: [run] },
        text: `${head.repo} の ${head.workflow} / ${jobs.map(j => j.name).join('・')} が、${kindsOf(jobs, t => t.failed)}（${kindsOf(jobs, t => t.cause)}）。命令が流し直した（命令が見つけた）。${jobs.every(j => j.kind === 'stranded') ? '取り消された' : '落ちた'}回 ${head.url}`,
      }]).catch((e: unknown) => [`${kindsOf(jobs, t => t.noun)}を台帳に書けなかった: ${e instanceof Error ? e.message : String(e)}`]));
    }
    return { wait: waiting, lines };
  };
}

/** merge した PR の、merge の commit で main に動いた workflow が、全て終わるまで見張る（落ちた物が分かっても、ほかが終わるまで待つ。長さを過ぎたら、分かっている所で 10）。 */
export function watchMain(ctx: Context, url: string, options: WatchOptions = {}): Promise<WatchResult> {
  const pr = prOf(url);
  const note = ownPr(ctx, pr.url, 'MERGED', 'roster watch main', options);
  return watch(ctx, { kind: 'main', target: pr.url, look: () => lookMain(ctx.exec, pr, ctx.now()), streak: STREAK, settle: true, noun: 'main の workflow', again: options.again ?? `roster watch main ${pr.url}`, rescue: rescuer(ctx, pr.repo, options), pace: { steadyMs: MAIN_STEADY_MS, confirmMs: MAIN_CONFIRM_MS } }, options)
    .then(result => withFlaky(ctx, result, pr, 'main', options))
    .then(result => withNote(note, result));
}

/**
 * 見張る前に、名指した PR が自分の課題の物で、命令に合う状態かを確かめる（own-pr.ts。台帳 #759・#808・#848・#849・#868）。
 * 違えば見張らずに止める（TpmError なので 1 で終わる）。通れば、結果の前に足す行（--not-mine を付けた時の 1 行）。
 */
const ownPr = (ctx: Context, url: string, want: 'OPEN' | 'MERGED', command: string, options: WatchOptions): string[] =>
  assertOwnPr(ctx, url, { want, command, ...(options.notMine === undefined ? {} : { notMine: options.notMine }) });

/** 結果の行の前に、確かめの行を足す。 */
const withNote = (note: string[], result: WatchResult): WatchResult => ({ ...result, lines: [...note, ...result.lines] });

/** `--repo` の形を見る。 */
function repoOf(repo: string): string {
  if (!/^[^/\s]+\/[^/\s]+$/.test(repo)) throw new TpmError(`--repo は <owner>/<repo> の形にしてください: ${repo}`);
  return repo;
}

/**
 * tag の push で動いた workflow（release・docs など）が、全て終わるまで見張る。判じ方は main と同じ（workflow ごとに、いちばん新しい回。落ちた物が分かっても、全て終わるまで待つ）。
 * 回が作られきるのを待つ間は、回が無い間は見張りを始めてから 2 分、回が在る間はいちばん古い回が作られてから 2 分。
 */
export function watchTag(ctx: Context, tag: string, options: WatchOptions & { repo: string }): Promise<WatchResult> {
  const repo = repoOf(options.repo);
  const bad = badTag(tag);
  if (bad !== undefined) throw new TpmError(bad);
  const since = ctx.now();
  return watch(ctx, { kind: 'tag', target: `${repo}@${tag}`, look: () => lookTag(ctx.exec, repo, tag, since, ctx.now()), streak: STREAK, settle: true, noun: 'tag の workflow', again: `roster watch tag ${tag} --repo ${repo}`, grace: '回が作られてから 2 分の内', rescue: rescuer(ctx, repo, options) }, options);
}

/** 回の URL（`https://github.com/<owner>/<repo>/actions/runs/<id>`。後ろに `/job/…`・`/attempts/…` などが続いてもよい）。 */
const RUN_URL = /^https:\/\/github\.com\/([^/\s]+\/[^/\s]+)\/actions\/runs\/(\d+)(?:[/?#].*)?$/;

/** 回の id か URL と --repo から、見張る repo と回の id を決める。URL と --repo の repo が違えば断る。 */
function runOf(given: string, repo: string | undefined): { repo: string, id: number } {
  const run = given.trim();
  const m = RUN_URL.exec(run);
  if (m !== null) {
    const fromUrl = m[1] as string;
    // GitHub の owner・repo の名は、大文字と小文字を分けない。
    if (repo !== undefined && repoOf(repo).toLowerCase() !== fromUrl.toLowerCase()) throw new TpmError(`回の URL の repo（${fromUrl}）と --repo（${repo}）が違います。どちらかに揃えてください`);
    return { repo: fromUrl, id: Number(m[2]) };
  }
  if (!/^\d+$/.test(run)) throw new TpmError(`回の id（数）か回の URL（https://github.com/<owner>/<repo>/actions/runs/<id>）を書いてください: ${run}`);
  if (repo === undefined) throw new TpmError('回の id で名指す時は --repo <owner/repo> も書いてください（回の URL なら要りません）');
  return { repo: repoOf(repo), id: Number(run) };
}

/**
 * 名指した回 1 つが終わるまで見張る（branch を ref に `gh workflow run` で起こした回など、PR・main・tag に付かない回。t-wwfw）。
 * 判じ方は main・tag と同じ（取り消しは訳で分け、runner の付かない取り消し・action の取り落としは流し直す）。後の回に替わった取り消しも落ちた（10）。
 * 通ったと見るのは、終わったのを間を空けて 2 度見た時（ほかの見張りと同じ。終わった回は変わらないが、流し直しの直後の揺れを拾わないため）。
 */
export function watchRun(ctx: Context, run: string, options: WatchOptions & { repo?: string } = {}): Promise<WatchResult> {
  const { repo, id } = runOf(run, options.repo);
  return watch(ctx, { kind: 'run', target: `${repo}#${id}`, look: () => lookRun(ctx.exec, repo, id), streak: STREAK, settle: true, noun: '回', again: `roster watch run ${id} --repo ${repo}`, rescue: rescuer(ctx, repo, options) }, options);
}

/** GitHub が応えるようになるまで見張る（続けて 2 度応えたら「戻った」）。 */
export function watchGithub(ctx: Context, options: WatchOptions & { repo?: string } = {}): Promise<WatchResult> {
  const { repo } = options;
  if (repo !== undefined) repoOf(repo);
  return watch(ctx, { kind: 'github', target: repo ?? 'github', look: () => lookGithub(ctx.exec, repo), streak: STREAK, settle: false, noun: 'GitHub', again: `roster watch github${repo === undefined ? '' : ` --repo ${repo}`}` }, options);
}
