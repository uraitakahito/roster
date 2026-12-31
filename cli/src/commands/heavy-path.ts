// roster heavy path（AI-130 の段 9b-4）: CPU の割り当てと流した回を、誰が判じるか（道）を見る・切り替える。
// 道は 2 つ: 「手の道」（host の file の仕組み。印が無い）と「サービスの道」（resource-scheduler が判じる。印 resource-scheduler-path.jsonc が在る）。
// 切り替えるのは DevOps Engineer メンバーだけ。切り替えの間は、host の 2 つの鍵（割り当ての鍵 → 流した回の鍵）を持ったまま進める
// （持っている間、ほかの命令は記録を書けない）。途中で落ちたら、何も替えないか、同じ命令を打ち直せば続きから済む順にしてある。
import type * as ResourceScheduler from '../../gen/resource-scheduler-client/dist-types/index.js';
import { resourceSchedulerApi, sendOnce } from '../clients.ts';
import type { Context } from '../context.ts';
import { holdDirLock, PERMITS_LOCK, permitsDir, replacePermitsHeld } from '../heavy.ts';
import { FLUSH_MS, flushMirror, type MirrorSend, mirrorSend, permitInput } from '../heavy-mirror.ts';
import { permitCopy, readMark } from '../heavy-outbox.ts';
import { readPath, removePath, writePath } from '../heavy-path.ts';
import { recordsOf } from '../heavy-records.ts';
import { running, RUNS_LOCK } from '../heavy-runs.ts';
import { permitOf, SERVICE_NAME } from '../heavy-service.ts';
import { RESOURCE_SCHEDULER_TIMEOUT_MS } from '../resource-scheduler.ts';
import { keyOf, roleOf } from '../self.ts';
import { TpmError } from '../skill-sets.ts';

/** 1 度に入れられる割り当ての数（サービスの定義の上限）。 */
const IMPORT_MAX = 2000;

/** 切り替えの命令が使う物（試験で替える）。 */
export interface HeavyPathDeps {
  /** URL から、生成した client を作る（無ければ ctx.clients）。 */
  make?: (url: string) => ResourceScheduler.ResourceSchedulerClient
  /** 写しの控えを送る口（無ければ本物）。 */
  send?: MirrorSend
}

/** サービスを 1 度呼ぶ。通らなければ、何をしていた時かを添えて投げる（down は、応えない）。 */
async function once<O>(make: (url: string) => ResourceScheduler.ResourceSchedulerClient, url: string, what: string, send: (client: ResourceScheduler.ResourceSchedulerClient, options: { abortSignal: AbortSignal }) => Promise<O>): Promise<O> {
  const sent = await sendOnce(() => make(url), send, { server: 'resource-scheduler', wait: RESOURCE_SCHEDULER_TIMEOUT_MS, outdated: `resource-scheduler がこの操作（${what}）を持たない（版が古い）` });
  if (sent.kind === 'ok') return sent.out;
  if (sent.kind === 'down') throw new TpmError(`${what}ができません: resource-scheduler（${url}）が応えません`);
  throw new TpmError(`${what}ができません: resource-scheduler が断りました（${String(sent.code)} ${sent.message}）`);
}

/** 割り当ての鍵 → 流した回の鍵の順で取り、両方を持ったまま run を動かす。 */
const holdBoth = <T>(dir: string, run: () => Promise<T>): Promise<T> =>
  holdDirLock(dir, PERMITS_LOCK, '割り当ての記録', () => holdDirLock(dir, RUNS_LOCK, '流した重い命令の記録', run));

function requireDevops(ctx: Context, command: string): void {
  if (roleOf(ctx.env) !== 'devops-engineer') throw new TpmError(`${command} は DevOps Engineer メンバーの命令です（道を切り替えると、全てのメンバーの割り当てと回の判じる所が替わる）。今の道は roster heavy path で見られます`);
}

/** 今の道と、サービスの側の状態を出す（誰でも打てる。何も替えない）。 */
async function show(ctx: Context, dir: string, make: NonNullable<HeavyPathDeps['make']>): Promise<string[]> {
  const mark = readPath(dir);
  const mirror = readMark(dir);
  const url = mark?.url ?? mirror?.url;
  const lines = [mark === undefined
    ? '道: 手の道（host の file の仕組みが判じる。印が無い）'
    : `道: サービスの道（resource-scheduler ${mark.url} が判じる。${mark.since} に ${mark.by === '' ? '?' : mark.by} が切り替えた）`];
  if (url === undefined) return [...lines, 'サービス: 見ていない（道の印も、写しの印も無い）'];
  let manual: boolean | undefined;
  try {
    manual = (await once(make, url, 'サービスの状態の読み', (client, options) => client.send(new (resourceSchedulerApi().GetManualCommand)({}), options))).manual;
  }
  catch (e) {
    return [...lines, `サービス: 読めない（${e instanceof Error ? e.message : String(e)}）`];
  }
  lines.push(`サービス（${url}）: ${manual === true ? '「手の道の間」（何も判じない）' : '判じている'}`);
  if ((mark !== undefined) === (manual === true)) lines.push(`⚠ 食い違い: host の印は${mark === undefined ? '手の道' : 'サービスの道'}なのに、サービスは${manual === true ? '「手の道の間」' : '判じている'}（切り替えの途中で止まった。DevOps Engineer メンバーが、同じ切り替えの命令を打ち直す）`);
  return lines;
}

/**
 * 手の道 → サービスの道。サービスが「手の道の間」で、写しの控えが送り切れている時だけ進む:
 * 2 つの鍵を持ったまま、控えを送り切り、今の割り当ての全部を「これが全て」として入れ（消えた物は、サービスの側でも消える）、
 * 数が合えば印を置き、最後にサービスの「手の道の間」を外す。合わない・外せない時は、手の道のまま。
 */
async function toService(ctx: Context, dir: string, deps: Required<HeavyPathDeps>): Promise<string[]> {
  requireDevops(ctx, 'roster heavy path service');
  const by = keyOf(ctx.env) ?? 'devops';
  const now = readPath(dir);
  if (now !== undefined) return [`もうサービスの道です（${now.since} に ${now.by === '' ? '?' : now.by} が切り替えた。何も替えていない）`];
  const mirror = readMark(dir);
  if (mirror === undefined) throw new TpmError('切り替えていません: 写しの印が無い（手の道の間の割り当てと回は、写しでサービスへ入れる。先に roster heavy mirror on を打ち、roster heavy mirror で残りが 0 になるのを見てから）');
  const { url } = mirror;
  const api = resourceSchedulerApi();
  const state = await once(deps.make, url, 'サービスの状態の読み', (client, options) => client.send(new api.GetManualCommand({}), options));
  if (state.manual !== true) throw new TpmError(`切り替えていません: resource-scheduler（${url}）が「手の道の間」でない（host の印は手の道。食い違っている。サービスが割り当てを出していないかを見て、「手の道の間」にしてから）`);
  return holdBoth(dir, async () => {
    const { permits, bad } = recordsOf(dir).host.readPermits();
    if (bad.length > 0) throw new TpmError(`切り替えていません: 割り当ての記録に、読めない行が ${bad.length} つ在る（roster heavy list で見て、roster heavy drop-bad で消してから）`);
    if (permits.length > IMPORT_MAX) throw new TpmError(`切り替えていません: 割り当ての行が ${permits.length} つ在り、1 度に入れられる数（${IMPORT_MAX}）を越える`);
    // 手の道の間に書いた回と割り当ての写しを、送り切る（鍵を持っているので、この後に控えは増えない）。
    const flushed = await flushMirror(dir, deps.send, FLUSH_MS, ctx.now);
    if (flushed.state !== 'done' || flushed.left > 0) throw new TpmError(`切り替えていません: 写しの控えを送り切れない（残り ${flushed.left} 件${flushed.reason === undefined ? '' : `。${flushed.reason}`}。roster heavy mirror で見る）`);
    // 今の割り当ての全部を「これが全て」として入れる（file に無い割り当ては、サービスの側でも消した事になる）。
    const out = await once(deps.make, url, '割り当ての記録の入れ', (client, options) => client.send(new api.ImportRecordsCommand({ by: SERVICE_NAME, permits: permits.map(p => permitInput(permitCopy(p))), replacePermits: true, runs: [] }), options));
    const got = (out.permitsAdded ?? 0) + (out.permitsKnown ?? 0);
    if (got !== permits.length) throw new TpmError(`切り替えていません: 入れた割り当ての数（${got}）が、host の記録の数（${permits.length}）と合わない（手の道のまま）`);
    // 印を置いてから、サービスの「手の道の間」を外す（外せなければ、印を戻す。外した後に落ちても、印は在るので、命令はサービスに頼む）。
    writePath(dir, { url, since: ctx.now().toISOString(), by });
    try {
      await once(deps.make, url, '「手の道の間」を外す', (client, options) => client.send(new api.SetManualCommand({ on: false, by }), options));
    }
    catch (e) {
      removePath(dir);
      throw new TpmError(`切り替えていません（手の道のまま）: ${e instanceof Error ? e.message : String(e)}`);
    }
    return [
      `サービスの道に切り替えた: これから、割り当てと回は resource-scheduler（${url}）が判じる（印を置き、「手の道の間」を外した）`,
      `入れた割り当て: ${permits.length} つ（新しく ${out.permitsAdded ?? 0}・前から ${out.permitsKnown ?? 0}・サービスの側で消した ${out.permitsRemoved ?? 0}）。写しの控え: 送った ${flushed.sent} 件・断られた ${flushed.refused} 件`,
      '手の道へ戻すのは roster heavy path manual',
    ];
  });
}

/**
 * サービスの道 → 手の道（サービスが応える時）。2 つの鍵を持ったまま、サービスを「手の道の間」にし（その後は何も出さない）、
 * 今の割り当てを出して host の記録に置き、印を外す。流した回は、host の控えにもう在る。
 */
async function toManual(ctx: Context, dir: string, deps: Required<HeavyPathDeps>): Promise<string[]> {
  requireDevops(ctx, 'roster heavy path manual');
  const by = keyOf(ctx.env) ?? 'devops';
  const mark = readPath(dir);
  if (mark === undefined) return ['もう手の道です（印が無い。何も替えていない）'];
  const { url } = mark;
  const api = resourceSchedulerApi();
  return holdBoth(dir, async () => {
    await once(deps.make, url, '「手の道の間」にする', (client, options) => client.send(new api.SetManualCommand({ on: true, by }), options));
    // この後、サービスは何も書かない。記録を出して、host の記録を置き換える。
    const out = await once(deps.make, url, '記録の出し', (client, options) => client.send(new api.ExportRecordsCommand({}), options));
    const permits = (out.permits ?? []).map(permitOf);
    replacePermitsHeld(dir, permits, ctx.now);
    removePath(dir);
    // サービスが流れていると見る回のうち、host の控えで流れていない物（host では、もう終わった・process が居ない）を数える。
    const runs = recordsOf(dir).host.readRuns();
    const flowing = new Set(runs.starts.filter(s => running(s, runs, ctx.now(), ctx.procs)).map(s => s.id));
    const unseen = (out.runs ?? []).filter(r => r.id !== undefined && !flowing.has(r.id));
    return [
      `手の道に切り替えた: これから、割り当てと回は host の file の仕組みが判じる（resource-scheduler ${url} を「手の道の間」にし、印を外した）`,
      `置いた割り当て: ${permits.length} つ（サービスが出した、今効いている・先の割り当て）。流した回は、host の控えのまま`,
      ...(unseen.length === 0 ? [] : [`注意: サービスが流れていると見ている回のうち ${unseen.length} つは、host では流れていない（${unseen.map(r => `${r.key ?? '?'} の ${r.id ?? '?'}`).slice(0, 5).join('・')}。host の ps で確かめる）`]),
      'サービスの道へ戻すのは roster heavy path service',
    ];
  });
}

/** roster heavy path [service|manual]。何も書かなければ、今を見る。 */
export async function heavyPath(ctx: Context, action: string | undefined, deps: HeavyPathDeps = {}): Promise<string[]> {
  const dir = permitsDir(ctx);
  const make = deps.make ?? ((url: string) => ctx.clients.resourceScheduler(url));
  const all = { make, send: deps.send ?? mirrorSend(make) };
  if (action === undefined) return show(ctx, dir, make);
  if (action === 'service') return toService(ctx, dir, all);
  if (action === 'manual') return toManual(ctx, dir, all);
  throw new TpmError(`roster heavy path の後ろに書けるのは service か manual です（何も書かなければ、今を見る）: ${JSON.stringify(action)}`);
}
