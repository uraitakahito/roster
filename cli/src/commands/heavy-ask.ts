// `roster ask devops --heavy …`: CPU の割り当てを頼む（AI-130 の段 11）。
// 手の道（道の印が無い）では、今までどおり【ask-devops】を送る。サービスの道の間は、先に resource-scheduler の頼みの列に聞く:
//   置かれた（自動の範囲の内で、空いていた）→ 割り当てを host の控えに写し、答えの 1 行を出して 0。メッセージは送らない
//   列で待つ → 同じ id で聞き直し続け（サービスは、聞きに来ない頼みを列から外す）、置かれたら 0。上限を過ぎたら取り下げて 20
//   判じ待ち（範囲の外・自動を止めている）→ 今までどおり【ask-devops】を送る（本文に頼みの id と訳を添える）
// `roster heavy withdraw` は、自分の待っている頼みを取り下げる。
import { randomUUID } from 'node:crypto';
import { basename } from 'node:path';
import type * as ResourceScheduler from '../../gen/resource-scheduler-client/dist-types/index.js';
import type { Context } from '../context.ts';
import { copyPermits, MAX_RUNS, permitsDir } from '../heavy.ts';
import { askShape } from '../heavy-ask-shape.ts';
import { realLightFs } from '../heavy-light.ts';
import { type HeavyQueue, type QueueAsk, queueFor, requireQueue } from '../heavy-queue.ts';
import { RUN_BUSY } from '../heavy-run-told.ts';
import { permitOf, ServiceSilent } from '../heavy-service.ts';
import { HEAVY_NO_HUMAN, HEAVY_TRIAL } from '../protocol.ts';
import { keyOf } from '../self.ts';
import { TpmError } from '../skill-sets.ts';
import { askWhy } from './heavy-queue.ts';
import { splitAssigns } from './heavy-run.ts';
import { askDevops, type AskDevopsOptions, heavyFields, wait, waitHeavy } from './messages.ts';

/** 列で待ったが、割り当てが置かれなかった（上限を過ぎて取り下げた・頼みが列から外れた）。頼み直す。 */
export const ASK_NOT_PLACED = 20;
/**
 * 聞き直す間隔の上限。サービスは、範囲の pollSeconds（初めの値 30 秒。DevOps Engineer メンバーが替えられる）の内に聞きに来ない頼みを列から外すので、
 * 命令は頼む前に範囲を読み、pollSeconds の半分とこの値の小さい方で聞き直す（範囲を読めなければ、この値）。
 */
export const ASK_POLL_MS = 10_000;
/** 列で待つ長さの既定（分）。 */
export const ASK_WAIT_MINUTES = 30;
/** 列で待つ長さの上限（分）。 */
export const ASK_WAIT_MAX = 60;

/** `roster ask devops --heavy` の旗のうち、列に通すための物。 */
export interface HeavyAskOptions extends AskDevopsOptions {
  /** 流す命令の字（roster heavy run -- の後ろに書く字）。種と、軽い割り当てで流せる形かを、ここから読む。 */
  run?: string
  runs?: string
  per30?: string
  /** 列で待つ上限（分）。 */
  wait?: string
}

/** 命令が使う物（試験で替える）。 */
export interface HeavyAskDeps {
  /** 1 行出す。 */
  print: (line: string) => void
  /** 聞き直す前に待つ。 */
  sleep: (ms: number) => Promise<void>
  /** 打った folder（軽い形の読みに使う）。 */
  cwd: string
  /** 今の env（軽い形の読みに使う）。 */
  env: NodeJS.ProcessEnv
  /** 止められた時（SIGTERM・SIGINT）に呼ぶ物を置く。返す関数で外す。 */
  onStop: (stop: () => Promise<void>) => () => void
  /** 頼みの id を作る（既定は UUID）。 */
  newId?: () => string
  /** 聞き直す間隔（既定は、範囲の pollSeconds の半分と ASK_POLL_MS の小さい方）。 */
  pollMs?: number
  /** 列で待つのを終えた時に、状態を作業中に戻す（既定は roster wait work と同じ）。 */
  working?: (ctx: Context, what: string) => string[]
  /** 列で待つ間の状態を出す（既定は roster wait heavy と同じ、割り当て待ち（順番待ち））。 */
  waiting?: (ctx: Context, what: string, until: string) => string[]
  /** 頼みの列の口（既定は、道の印から作る本物）。 */
  queueFor?: (ctx: Context) => HeavyQueue | undefined
}

const stamp = (date: Date | undefined): string => date === undefined ? '?' : `${date.toISOString().slice(0, 19)}Z`;

function count(flag: string, text: string | undefined, max: number): number | undefined {
  if (text === undefined) return undefined;
  if (!/^[1-9]\d*$/.test(text) || Number(text) > max) throw new TpmError(`${flag} は 1〜${max} の整数にしてください: ${JSON.stringify(text)}`);
  return Number(text);
}

/** 置かれた割り当てを、host の控えに写して、答えの行を作る。 */
function placedLines(ctx: Context, out: ResourceScheduler.AskPermitCommandOutput, what: string): string[] {
  if (out.permit === undefined) throw new TpmError('resource-scheduler の答え（割り当ての頼み）に、置いた割り当てがありません');
  const permit = permitOf(out.permit);
  copyPermits(permitsDir(ctx), { placed: permit }, ctx.now);
  const shape = [permit.light === true ? '軽い割り当て' : '', permit.kinds === undefined ? '' : `種 ${permit.kinds.join('・')}`, permit.runs === undefined ? '' : `${permit.runs} 度まで`, permit.per30 === undefined ? '' : `30 分に ${permit.per30} 度まで`].filter(s => s !== '').join('・');
  return [
    `答え: 割り当てる: ${permit.key} の ${HEAVY_TRIAL}（${what}）、${permit.from} から ${permit.until} まで${shape === '' ? '' : `（${shape}）`}。resource-scheduler が、自動の範囲の内の頼みとして置いた（メッセージは送っていない）。${HEAVY_NO_HUMAN}`,
    `流す: roster heavy run -- <命令>（${permit.until} を過ぎて新しい回を始めない。早く終えたら roster heavy return で返す。流した数は【done】か結果のページに書く）`,
  ];
}

/** 列で待つ訳の 1 行（替わった時だけ出す）。 */
function waitingLine(out: ResourceScheduler.AskPermitCommandOutput): string {
  const ahead = out.ahead === undefined || out.ahead === 0 ? '' : `・前に ${out.ahead} 件`;
  const holding = (out.holding ?? []).length === 0 ? '' : `・重なる割り当て ${(out.holding ?? []).map(p => `${p.key ?? '?'}（${stamp(p.until)} まで）`).join('・')}`;
  const free = out.free === undefined ? '' : `・空く見込み ${stamp(out.free)}`;
  return `${askWhy({ hold: out.ask?.hold, outside: out.ask?.outside, keeper: false })}${ahead}${holding}${free}`;
}

/** 頼み直す 1 行。 */
const again = (options: HeavyAskOptions): string => `頼み直す: roster ask devops --heavy ${JSON.stringify(options.heavy ?? '')} --minutes ${options.minutes ?? '<分>'}${options.run === undefined ? '' : ` --run ${JSON.stringify(options.run)}`} --why "<なぜ>"`;

/** `roster ask devops --heavy`。返すのは終了コード。 */
export async function askHeavy(ctx: Context, options: HeavyAskOptions, deps: HeavyAskDeps): Promise<number> {
  const { heavy, minutes } = heavyFields(options);
  const runs = count('--runs', options.runs, MAX_RUNS);
  const per30 = count('--per30', options.per30, MAX_RUNS);
  if (runs !== undefined && per30 !== undefined && per30 > runs) throw new TpmError(`--per30（${per30}）を --runs（${runs}）より多くしないでください`);
  const waitMinutes = count('--wait', options.wait, ASK_WAIT_MAX) ?? ASK_WAIT_MINUTES;
  const message: AskDevopsOptions = { heavy, minutes, why: options.why, urgent: options.urgent, ...(options.stops === undefined ? {} : { stops: options.stops }), ...(options.needsReply === undefined ? {} : { needsReply: options.needsReply }) };
  const send = async (queued?: AskDevopsOptions['queued']): Promise<number> => {
    for (const line of await askDevops(ctx, { ...message, ...(queued === undefined ? {} : { queued }) })) deps.print(line);
    return 0;
  };
  const key = keyOf(ctx.env);
  const queue = key === undefined ? undefined : (deps.queueFor ?? queueFor)(ctx);
  // 手の道・Key の無い session（TPM メンバーなど）は、今までどおり送る。
  if (key === undefined || queue === undefined) return send();
  const shape = options.run === undefined ? { light: false as const, problem: '--run（流す命令の字）が無い' } : askShape(options.run, { cwd: deps.cwd, env: deps.env, fs: realLightFs, splitAssigns });
  const ask: QueueAsk = { id: (deps.newId ?? randomUUID)(), key, project: basename(ctx.project), what: heavy, minutes, ...(shape.light ? { light: true } : {}), ...(shape.kind === undefined ? {} : { kinds: [shape.kind] }), ...(runs === undefined ? {} : { runs }), ...(per30 === undefined ? {} : { per30 }) };
  let out: ResourceScheduler.AskPermitCommandOutput;
  let pollMs = deps.pollMs ?? ASK_POLL_MS;
  try {
    // 同じ Key の、列で待つ前の頼みは先に取り下げる（頼み直し・止まった前の命令の残り）。DevOps の判じを待つ頼みは、もう【ask-devops】を送った物なので、
    // 取り下げない（答えようとしている頼みを、黙って列から消さない）。在る事を 1 行出して、新しい頼みを出す。
    const mine = (await queue.asks()).filter(a => a.key === key && a.state === 'waiting' && a.id !== undefined);
    for (const old of mine.filter(a => a.keeper !== true)) {
      await queue.withdraw(old.id ?? '');
      deps.print(`前の頼みを取り下げた: ${old.id}（${old.what ?? '?'}・${old.minutes ?? '?'} 分。列で待っていた）`);
    }
    for (const kept of mine.filter(a => a.keeper === true)) deps.print(`DevOps の判じを待つ前の頼みが在る: ${kept.id}（${kept.what ?? '?'}・${kept.minutes ?? '?'} 分）。取り下げていない。同じ頼みなら、この頼みは要らない（roster heavy withdraw で両方を取り下げ、答えを待つ頼みだけを出し直すか、そのまま答えを待つ）。もう要らない頼みなら、roster heavy withdraw の後に roster report note で知らせる`);
    if (deps.pollMs === undefined) {
      const seconds = (await queue.scope()).scope.pollSeconds;
      if (seconds !== undefined) pollMs = Math.max(1000, Math.min(ASK_POLL_MS, Math.floor(seconds * 1000 / 2)));
    }
    out = await queue.ask(ask);
  }
  catch (e) {
    if (!(e instanceof ServiceSilent)) throw e;
    deps.print(e.message);
    deps.print('頼んでいません（メッセージも送っていない）');
    return RUN_BUSY;
  }
  if (shape.problem !== undefined && options.run !== undefined) deps.print(`--run の字は、軽い割り当てで流せる形でない（${shape.problem}）。DevOps の判じに回る`);
  return settle(ctx, queue, ask, out, { options, heavy, waitMinutes, send, pollMs }, deps);
}

/** 頼みの答えごとに進める（列で待つなら、聞き直し続ける）。 */
async function settle(ctx: Context, queue: HeavyQueue, ask: QueueAsk, first: ResourceScheduler.AskPermitCommandOutput, given: { options: HeavyAskOptions, heavy: string, waitMinutes: number, pollMs: number, send: (queued?: AskDevopsOptions['queued']) => Promise<number> }, deps: HeavyAskDeps): Promise<number> {
  const { heavy, waitMinutes, options, pollMs } = given;
  const deadline = ctx.now().getTime() + waitMinutes * 60_000;
  let out = first;
  let told = '';
  let stopped = false;
  // 列で待つ状態（割り当て待ち（順番待ち））を書いた後で終わる時は、状態を作業中に戻す（判じ待ちへ替わった時は、送る命令が状態を書く）。
  const back = (what: string): void => {
    if (told === '') return;
    for (const l of (deps.working ?? ((c, w) => wait(c, 'work', w)))(ctx, what)) deps.print(l);
  };
  const withdraw = async (): Promise<void> => {
    try {
      await queue.withdraw(ask.id);
    }
    catch { /* 取り下げられなくても、聞きに来ない頼みはサービスが列から外す。 */ }
  };
  const off = deps.onStop(async () => {
    stopped = true;
    await withdraw();
    back(`割り当てを頼み直す（${heavy}。待つ命令を止めた）`);
  });
  try {
    for (;;) {
      if (out.outcome === 'placed') {
        // 受け取りの印（同じ id でもう 1 度聞く。サービスは、聞きに来ない「置いた」頼みの割り当てを消す）。届かなくても、次の roster heavy run が聞く。
        try {
          await queue.ask(ask);
        }
        catch (e) {
          if (!(e instanceof ServiceSilent)) throw e;
        }
        for (const line of placedLines(ctx, out, heavy)) deps.print(line);
        back(`割り当てを受けた（${heavy}。${stamp(out.permit?.until)} まで）`);
        return 0;
      }
      if (out.outcome === 'keeper') {
        const why = out.ask === undefined ? '?' : askWhy(out.ask).replace(/^DevOps の判じ待ち（?|）$/g, '') || '?';
        try {
          return await given.send({ id: ask.id, why });
        }
        catch (e) {
          // 送れなかった頼みを、列に残さない（打ち直しは、新しい id で頼む）。
          await withdraw();
          throw e;
        }
      }
      if (out.outcome !== 'waiting') {
        deps.print(`頼みが列から外れた（聞き直しが間に合わなかったか、取り下げられた。割り当ては置かれていない）`);
        deps.print(again(options));
        back(`割り当てを頼み直す（${heavy}）`);
        return ASK_NOT_PLACED;
      }
      const line = waitingLine(out);
      if (line !== told) {
        if (told === '') for (const l of (deps.waiting ?? ((c, what, until) => waitHeavy(c, what, { reason: 'queue', until })))(ctx, heavy, new Date(deadline).toISOString())) deps.print(l);
        deps.print(`${line}（${pollMs / 1000} 秒おきに聞き直す。${stamp(new Date(deadline))} まで待ち、置かれたら 0 で終わる。止めるなら roster heavy withdraw）`);
        told = line;
      }
      if (ctx.now().getTime() + pollMs > deadline) {
        await withdraw();
        deps.print(`${waitMinutes} 分待ったが、割り当てが置かれなかったので、頼みを取り下げた`);
        deps.print(again(options));
        back(`割り当てを頼み直す（${heavy}）`);
        return ASK_NOT_PLACED;
      }
      await deps.sleep(pollMs);
      if (stopped) return ASK_NOT_PLACED;
      try {
        out = await queue.ask(ask);
      }
      catch (e) {
        if (!(e instanceof ServiceSilent)) throw e;
        // 応えない間に、サービスは頼みを列から外す。待ち続けずに断る。
        deps.print(e.message);
        deps.print(again(options));
        back(`割り当てを頼み直す（${heavy}）`);
        return RUN_BUSY;
      }
    }
  }
  finally {
    off();
  }
}

/** `roster heavy withdraw`: 自分の Key の、待っている頼み（列で待つ・判じ待ち）を取り下げる。 */
export async function heavyWithdraw(ctx: Context): Promise<string[]> {
  const key = keyOf(ctx.env);
  if (key === undefined) throw new TpmError('roster heavy withdraw は、名簿の Key を持つメンバーの命令です（自分の頼みを取り下げる）');
  const queue = requireQueue(ctx, 'roster heavy withdraw');
  const mine = (await queue.asks()).filter(a => a.key === key && a.state === 'waiting' && a.id !== undefined);
  if (mine.length === 0) return [`取り下げる頼みが無い（${key} の待っている頼みは、列に無い）`];
  const lines: string[] = [];
  for (const a of mine) lines.push(`${await queue.withdraw(a.id ?? '') ? '取り下げた' : 'もう待っていなかった'}: ${a.id}（${a.what ?? '?'}・${a.minutes ?? '?'} 分）`);
  return [...lines, 'DevOps の判じを待っていた頼みを取り下げた時は、もう割り当てが要らない事を roster report note で知らせる（答えが行き違う）'];
}

/** 本物の物。 */
export const realHeavyAskDeps = (): HeavyAskDeps => ({
  print: line => console.log(line),
  sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
  cwd: process.cwd(),
  env: process.env,
  onStop: (stop) => {
    const handler = (): void => {
      void stop().finally(() => process.exit(130));
    };
    process.once('SIGTERM', handler);
    process.once('SIGINT', handler);
    return () => {
      process.off('SIGTERM', handler);
      process.off('SIGINT', handler);
    };
  },
});
