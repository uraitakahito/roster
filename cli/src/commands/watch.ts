// roster watch: PR の CI・merge の後の main の workflow・tag の push で動いた workflow・GitHub の戻りを、model を使わずに見張る。
// 担当は、この命令を裏で起こして手を止める（Claude Code の Bash の「裏で動かす」。命令が終わると、Claude Code が担当を起こし、終了コードを渡す）。
// 出す字は短くする（結果の 1〜数行だけ。途中の様子は出さない）。通ったかは、終了コードで分かる。
import type { Context } from '../context.ts';
import { envOf } from '../env.ts';
import { assertOwnPr } from '../own-pr.ts';
import { TpmError } from '../skill-sets.ts';
import { badTag, lookChecks, lookGithub, lookHead, lookMain, lookTag, namedList, parsePr, span, type Look, type PrRef } from '../watch.ts';
import { rerunning } from '../flaky.ts';
import { findFlaky } from './flaky.ts';

/**
 * 見張りの終了コード。使い方の誤りは commander が 2、決まりの誤り（TpmError）は 1 で終わるので、結果はそれと重ならない数にする。
 * 「check が付いていない」（none）は、「通った」（passed）にしない。
 */
export const WATCH_EXIT = { passed: 0, error: 1, failed: 10, timeout: 20, none: 30 } as const;

/** 見張りの種類（ship は roster ship。PR の CI と main の workflow を続けて見張る）。 */
export type WatchKind = 'pr' | 'main' | 'tag' | 'github' | 'ship';

/** 見張りの結果（出す行と終了コード）。 */
export interface WatchResult {
  code: number
  lines: string[]
}

/** 見張りの旗。 */
export interface WatchOptions {
  /** 見張る長さ（分）。0 なら、今の様子を 1 回見て、待たずに終わる。 */
  timeout?: number
  /** 自分の課題の物でない PR を見張る訳（pr・main だけ。付ければ、PR が担当の物かを確かめない。own-pr.ts）。 */
  notMine?: string
  /** 長さを過ぎた・付いていない時の行に書く、もう 1 度打つ命令（pr・main だけ。無ければ roster watch pr|main <URL>。roster ship が自分の命令を書く）。 */
  again?: string
}

/** 既定の長さ（分）。 */
export const WATCH_MINUTES: Readonly<Record<WatchKind, number>> = { pr: 30, main: 30, tag: 30, github: 120, ship: 50 };

/** 聞く間（ミリ秒）: 初めの間・延ばす倍率・長くてもこの間。 */
const FIRST_MS = 20_000;
const GROW = 1.5;
const MAX_MS = 60_000;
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
  /** 見張った物（PR の URL・repo・`<owner/repo>@<tag>`）。 */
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
  /** 落ちた物が分かっても、ほかがみな終わるまで待つか（main の workflow。roster report merged が、みな終わるまで送らないため）。 */
  settle: boolean
  /** 結果の行に書く、見た物の呼び名（check・workflow）。 */
  noun: string
  /** もう 1 度見張る時に打つ命令（長さを過ぎた時の行に書く）。 */
  again: string
  /** 回が作られきるのを待っている間の、待つ訳（main は「merge から 2 分の内」）。 */
  grace?: string
}

function minutes(kind: WatchKind, options: WatchOptions): number {
  const m = options.timeout ?? WATCH_MINUTES[kind];
  if (!Number.isFinite(m) || m < 0) throw new TpmError('--timeout は、0 以上の分にしてください（0 は、今の様子を 1 回見て終わる）');
  return m;
}

/** 結果の行。 */
function report(loop: Loop, look: Look, timedOut: boolean, seconds: number): WatchResult {
  const waited = span(seconds);
  const retry = `もう 1 度見張るなら ${loop.again}。2 度続けて過ぎたら roster ask tpm`;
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

/** 終わるまで（長さを過ぎるまで）聞き続ける。聞く間は、初めは短く、長く待つほど空ける。GitHub が応えない間も、止まらずに聞き直す。 */
async function watch(ctx: Context, loop: Loop, options: WatchOptions): Promise<WatchResult> {
  const limit = minutes(loop.kind, options) * 60_000;
  const start = ctx.now().getTime();
  let polls = 0;
  let streak = 0;
  let gap = FIRST_MS;
  const finish = (look: Look, timedOut: boolean): WatchResult => {
    const seconds = (ctx.now().getTime() - start) / 1000;
    const result = report(loop, look, timedOut, seconds);
    const key = envOf(ctx.env, 'KEY');
    const role = envOf(ctx.env, 'ROLE');
    const record: WatchRecord = {
      at: new Date(start).toISOString(),
      kind: loop.kind,
      target: loop.target,
      result: result.code === WATCH_EXIT.timeout ? 'timeout' : look.state,
      code: result.code,
      polls,
      seconds: Math.round(seconds),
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
    // 落ちた物: PR の check は、1 つ分かった所で終える。main の workflow は、ほかがまだ動いている・merge から 2 分の内なら、みな終わるまで待つ。
    const settled = look.state === 'failed' && !(loop.settle && (look.pending > 0 || look.fresh === true));
    if (settled || look.state === 'invalid') return finish(look, false);
    if (look.state === 'passed' && (streak >= loop.streak || limit === 0)) return finish(look, false);
    if (look.state === 'none' && (limit === 0 || elapsed >= Math.min(NONE_GRACE_MS, limit))) return finish(look, false);
    // 長さに達したら終える。残りが聞く間より短ければ、残りだけ眠って、長さの所で最後に 1 度見る。
    if (elapsed >= limit) return finish(look, true);
    await ctx.sleep(Math.min(gap, limit - elapsed));
    gap = Math.min(Math.round(gap * GROW), MAX_MS);
  }
}

function prOf(url: string): PrRef {
  const pr = parsePr(url);
  if (pr === undefined) throw new TpmError(`PR の URL（https://github.com/<owner>/<repo>/pull/<番号>）を書いてください: ${url}`);
  return pr;
}

/**
 * PR の今の head の commit の check が、みな終わるまで見張る（みな終わったのを、間を空けて 2 度見たら「通った」）。
 * 毎回、先に PR の head が branch の先に追いついているかを見る（push の直後に、前の commit の落ちた check で 10 にしない。台帳 #340）。
 */
export function watchPr(ctx: Context, url: string, options: WatchOptions = {}): Promise<WatchResult> {
  const pr = prOf(url);
  const note = ownPr(ctx, pr.url, 'OPEN', 'roster watch pr', options);
  return watch(ctx, { kind: 'pr', target: pr.url, look: () => lookPr(ctx, pr), streak: STREAK, settle: false, noun: 'check', again: options.again ?? `roster watch pr ${pr.url}` }, options)
    .then(result => withFlaky(ctx, result, pr, 'pr', options))
    .then(result => withNote(note, result));
}

/**
 * PR を 1 回見る。落ちた check の回に新しい試みが動いていれば（流し直した直後）、「落ちた」でなく「まだ」と見る
 * （前の試みの落ちた check を見て 10 で終え、担当が「また落ちた」と読み違えないため。t-q49q の review-1 の指摘 4）。
 */
function lookPr(ctx: Context, pr: PrRef): Look {
  const look = lookHead(ctx.exec, pr) ?? lookChecks(ctx.exec, pr);
  if (look.state !== 'failed' || !rerunning(ctx.exec, pr.repo, look.failed.map(f => f.url))) return look;
  return { state: 'pending', done: look.passed, total: look.passed + look.pending + look.failed.length };
}

/**
 * 見張りが「通った」で終わったら、たまに落ちる試験を探し、見つけた行を結果に足す（終了コードは変えない）。
 * 1 度だけ見る見張り（--timeout 0。レビューの担当が CI を読む時など）では探さない。
 */
async function withFlaky(ctx: Context, result: WatchResult, pr: PrRef, where: 'pr' | 'main', options: WatchOptions): Promise<WatchResult> {
  if (result.code !== WATCH_EXIT.passed || options.timeout === 0) return result;
  return { ...result, lines: [...result.lines, ...await findFlaky(ctx, pr, where)] };
}

/** merge した PR の、merge の commit で main に動いた workflow が、みな終わるまで見張る（落ちた物が分かっても、ほかが終わるまで待つ。長さを過ぎたら、分かっている所で 10）。 */
export function watchMain(ctx: Context, url: string, options: WatchOptions = {}): Promise<WatchResult> {
  const pr = prOf(url);
  const note = ownPr(ctx, pr.url, 'MERGED', 'roster watch main', options);
  return watch(ctx, { kind: 'main', target: pr.url, look: () => lookMain(ctx.exec, pr, ctx.now()), streak: STREAK, settle: true, noun: 'main の workflow', again: options.again ?? `roster watch main ${pr.url}` }, options)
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
 * tag の push で動いた workflow（release・docs など）が、みな終わるまで見張る。判じ方は main と同じ（workflow ごとに、いちばん新しい回。落ちた物が分かっても、みな終わるまで待つ）。
 * 回が作られきるのを待つ間は、回が無い間は見張りを始めてから 2 分、回が在る間はいちばん古い回が作られてから 2 分。
 */
export function watchTag(ctx: Context, tag: string, options: WatchOptions & { repo: string }): Promise<WatchResult> {
  const repo = repoOf(options.repo);
  const bad = badTag(tag);
  if (bad !== undefined) throw new TpmError(bad);
  const since = ctx.now();
  return watch(ctx, { kind: 'tag', target: `${repo}@${tag}`, look: () => lookTag(ctx.exec, repo, tag, since, ctx.now()), streak: STREAK, settle: true, noun: 'tag の workflow', again: `roster watch tag ${tag} --repo ${repo}`, grace: '回が作られてから 2 分の内' }, options);
}

/** GitHub が応えるようになるまで見張る（続けて 2 度応えたら「戻った」）。 */
export function watchGithub(ctx: Context, options: WatchOptions & { repo?: string } = {}): Promise<WatchResult> {
  const { repo } = options;
  if (repo !== undefined) repoOf(repo);
  return watch(ctx, { kind: 'github', target: repo ?? 'github', look: () => lookGithub(ctx.exec, repo), streak: STREAK, settle: false, noun: 'GitHub', again: `roster watch github${repo === undefined ? '' : ` --repo ${repo}`}` }, options);
}
