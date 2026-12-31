// roster heavy path（AI-130 の段 9b-4）: CPU の割り当てと流した回を、誰が判じるか（道）を見る・切り替える。
// 道は 2 つ: 「手の道」（host の file の仕組み。印が無い）と「サービスの道」（resource-scheduler が判じる。印 resource-scheduler-path.jsonc が在る）。
// 切り替えるのは DevOps Engineer メンバーだけ。切り替えの間は、host の 2 つの鍵（割り当ての鍵 → 流した回の鍵）を持ったまま進める
// （持っている間、ほかの命令は記録を書けない）。途中で落ちたら、何も替えないか、同じ命令を打ち直せば続きから済む順にしてある。
import type * as ResourceScheduler from '../../gen/resource-scheduler-client/dist-types/index.js';
import { resourceSchedulerApi, sendOnce } from '../clients.ts';
import type { Context } from '../context.ts';
import { holdDirLock, PERMITS_LOCK, permitsDir, replacePermitsHeld } from '../heavy.ts';
import { FLUSH_MS, flushMirror, type MirrorSend, mirrorSend, outboxNames, permitInput } from '../heavy-mirror.ts';
import { permitCopy, readMark } from '../heavy-outbox.ts';
import { readPath, removePath, writePath } from '../heavy-path.ts';
import { recordsOf } from '../heavy-records.ts';
import { running, RUNS_LOCK } from '../heavy-runs.ts';
import { permitOf, SERVICE_NAME } from '../heavy-service.ts';
import { RESOURCE_SCHEDULER_TIMEOUT_MS } from '../resource-scheduler.ts';
import { keyOf, roleOf } from '../self.ts';
import { TpmError } from '../skill-sets.ts';

/**
 * 鍵を持っている間の、サービスの呼び 1 度の待ち。鍵の中の呼びは 3 度まで（入れる・外す・読み直す）なので、合わせて 4.5 秒までで、
 * ほかの命令が鍵を待つ長さ（LOCK_WAIT_MS の 5 秒）より短い（待つ命令が、切り替えの間に記録を書けずに諦めない）。
 */
const IN_LOCK_MS = 1500;

/** 鍵の外で控えを送り切ってから鍵を取るのを、何度まで試すか（鍵を取るまでの間に、ほかの命令が控えを足しうる）。 */
const FLUSH_TRIES = 3;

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
async function once<O>(make: (url: string) => ResourceScheduler.ResourceSchedulerClient, url: string, what: string, send: (client: ResourceScheduler.ResourceSchedulerClient, options: { abortSignal: AbortSignal }) => Promise<O>, wait = RESOURCE_SCHEDULER_TIMEOUT_MS): Promise<O> {
  const sent = await sendOnce(() => make(url), send, { server: 'resource-scheduler', wait, outdated: `resource-scheduler がこの操作（${what}）を持たない（版が古い）` });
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
  if ((mark !== undefined) === (manual === true)) lines.push(`⚠ 食い違い: host の印は${mark === undefined ? '手の道' : 'サービスの道'}なのに、サービスは${manual === true ? '「手の道の間」' : '判じている'}（切り替えの途中で止まった。DevOps Engineer メンバーが、${mark === undefined ? 'roster heavy path manual でサービスを「手の道の間」に戻す' : 'サービスの道へ進めるなら roster heavy path service、手の道へ戻すなら roster heavy path manual を打つ'}）`);
  return lines;
}

/**
 * 手の道 → サービスの道。サービスが「手の道の間」で、写しの控えが送り切れている時だけ進む:
 * 控えを送り切ってから 2 つの鍵を取り、今の割り当ての全部を「これが全て」として入れ（消えた物は、サービスの側でも消える）、
 * 数が合えば印を置き、最後にサービスの「手の道の間」を外す。合わない時は、手の道のまま。
 * 印を置いた後に止まった時（印は在るのに、サービスは「手の道の間」）は、打ち直すと、外す所だけを済ませる。
 */
async function toService(ctx: Context, dir: string, deps: Required<HeavyPathDeps>): Promise<string[]> {
  requireDevops(ctx, 'roster heavy path service');
  const by = keyOf(ctx.env) ?? 'devops';
  const api = resourceSchedulerApi();
  const now = readPath(dir);
  if (now !== undefined) {
    // 印は在る。サービスがまだ「手の道の間」なら、前の切り替えが外す前に止まっているので、続きを済ませる。
    const state = await once(deps.make, now.url, 'サービスの状態の読み', (client, options) => client.send(new api.GetManualCommand({}), options));
    if (state.manual !== true) return [`もうサービスの道です（${now.since} に ${now.by === '' ? '?' : now.by} が切り替えた。何も替えていない）`];
    await once(deps.make, now.url, '「手の道の間」を外す', (client, options) => client.send(new api.SetManualCommand({ on: false, by }), options));
    return [`サービスの道への切り替えの続きを済ませた: 印は在り（${now.since}）、resource-scheduler（${now.url}）が「手の道の間」のままだったので、外した`];
  }
  const mirror = readMark(dir);
  if (mirror === undefined) throw new TpmError('切り替えていません: 写しの印が無い（手の道の間の割り当てと回は、写しでサービスへ入れる。先に roster heavy mirror on を打ち、roster heavy mirror で残りが 0 になるのを見てから）');
  const { url } = mirror;
  const state = await once(deps.make, url, 'サービスの状態の読み', (client, options) => client.send(new api.GetManualCommand({}), options));
  if (state.manual !== true) throw new TpmError(`切り替えていません: resource-scheduler（${url}）が「手の道の間」でない（host の印は手の道。食い違っている。roster heavy path manual でサービスを「手の道の間」に戻してから）`);
  let sent = 0;
  let refused = 0;
  for (let tries = 1; ; tries++) {
    // 手の道の間に書いた回と割り当ての写しを、鍵を取る前に送り切る（送りは 5 秒までかかりうるので、鍵の中では待たない）。
    const flushed = await flushMirror(dir, deps.send, FLUSH_MS, ctx.now);
    sent += flushed.sent;
    refused += flushed.refused;
    if (flushed.state !== 'done' || flushed.left > 0) throw new TpmError(`切り替えていません: 写しの控えを送り切れない（残り ${flushed.left} 件${flushed.reason === undefined ? '' : `。${flushed.reason}`}。roster heavy mirror で見る）`);
    const done = await holdBoth(dir, async () => {
      // 鍵を取るまでの間に、ほかの命令が控えを足していたら、鍵を手放して送り直す（鍵を持っている間は、控えは増えない）。
      if (outboxNames(dir).length > 0) return undefined;
      const { permits, bad } = recordsOf(dir).host.readPermits();
      if (bad.length > 0) throw new TpmError(`切り替えていません: 割り当ての記録に、読めない行が ${bad.length} つ在る（roster heavy list で見て、roster heavy drop-bad で消してから）`);
      if (permits.length > IMPORT_MAX) throw new TpmError(`切り替えていません: 割り当ての行が ${permits.length} つ在り、1 度に入れられる数（${IMPORT_MAX}）を越える`);
      // 今の割り当ての全部を「これが全て」として入れる（file に無い割り当ては、サービスの側でも消した事になる）。
      const out = await once(deps.make, url, '割り当ての記録の入れ', (client, options) => client.send(new api.ImportRecordsCommand({ by: SERVICE_NAME, permits: permits.map(p => permitInput(permitCopy(p))), replacePermits: true, runs: [] }), options), IN_LOCK_MS);
      const got = (out.permitsAdded ?? 0) + (out.permitsKnown ?? 0);
      if (got !== permits.length) throw new TpmError(`切り替えていません: 入れた割り当ての数（${got}）が、host の記録の数（${permits.length}）と合わない（手の道のまま）`);
      // 印を置いてから、サービスの「手の道の間」を外す。
      writePath(dir, { url, since: ctx.now().toISOString(), by });
      try {
        await once(deps.make, url, '「手の道の間」を外す', (client, options) => client.send(new api.SetManualCommand({ on: false, by }), options), IN_LOCK_MS);
      }
      catch (e) {
        // 呼びは届いて通ったのに、答えだけが届かなかった事がある。サービスの今を読み直して決める:
        // 外れていれば済んでいる。「手の道の間」のままなら印を戻す（手の道のまま）。読めなければ印を残す
        // （命令は断られる向き。打ち直せば、頭の「続きを済ませる」で外す。印を戻すと、サービスだけが判じている形になりうる）。
        const why = e instanceof Error ? e.message : String(e);
        let after: boolean | undefined;
        try {
          after = (await once(deps.make, url, 'サービスの状態の読み', (client, options) => client.send(new api.GetManualCommand({}), options), IN_LOCK_MS)).manual === true;
        }
        catch {
          after = undefined;
        }
        if (after === true) {
          removePath(dir);
          throw new TpmError(`切り替えていません（手の道のまま）: ${why}`);
        }
        if (after === undefined) throw new TpmError(`切り替えの途中で止まりました: 印は置いたが、「手の道の間」を外せたかを読めない（${why}）。その間、割り当てと回の命令は断られる。roster heavy path service を打ち直す（続きを済ませる）か、roster heavy path manual で手の道へ戻す`);
      }
      return [
        `サービスの道に切り替えた: これから、割り当てと回は resource-scheduler（${url}）が判じる（印を置き、「手の道の間」を外した）`,
        `入れた割り当て: ${permits.length} つ（新しく ${out.permitsAdded ?? 0}・前から ${out.permitsKnown ?? 0}・サービスの側で消した ${out.permitsRemoved ?? 0}）。写しの控え: 送った ${sent} 件・断られた ${refused} 件`,
        '手の道へ戻すのは roster heavy path manual',
      ];
    });
    if (done !== undefined) return done;
    if (tries >= FLUSH_TRIES) throw new TpmError(`切り替えていません: 写しの控えが、送り切るたびに足された（${FLUSH_TRIES} 度）。流れている命令が静まってから打ち直す`);
  }
}

/**
 * サービスの道 → 手の道（サービスが応える時）。2 つの鍵を持ったまま、サービスを「手の道の間」にし（その後は何も出さない）、
 * 今の割り当てを出して host の記録に置き、印を外す。流した回は、host の控えにもう在る。
 */
async function toManual(ctx: Context, dir: string, deps: Required<HeavyPathDeps>): Promise<string[]> {
  requireDevops(ctx, 'roster heavy path manual');
  const by = keyOf(ctx.env) ?? 'devops';
  const mark = readPath(dir);
  const api = resourceSchedulerApi();
  if (mark === undefined) {
    // 印は無い。サービスが判じていたら（サービスの道への切り替えが、答えの届かないまま戻った形）、「手の道の間」に戻すだけをする
    // （host の記録は替えない: 手の道の命令が、もう書いているかもしれない。サービスへは、写しの控えが入れる）。
    const mirror = readMark(dir);
    if (mirror === undefined) return ['もう手の道です（印が無い。何も替えていない）'];
    let judging: boolean;
    try {
      judging = (await once(deps.make, mirror.url, 'サービスの状態の読み', (client, options) => client.send(new api.GetManualCommand({}), options))).manual !== true;
    }
    catch (e) {
      return [`もう手の道です（印が無い。何も替えていない。サービスの状態は読めない: ${e instanceof Error ? e.message : String(e)}）`];
    }
    if (!judging) return ['もう手の道です（印が無く、サービスも「手の道の間」。何も替えていない）'];
    await once(deps.make, mirror.url, '「手の道の間」にする', (client, options) => client.send(new api.SetManualCommand({ on: true, by }), options));
    return [`resource-scheduler（${mirror.url}）を「手の道の間」に戻した: host の印は手の道なのに、サービスが判じていた（host の記録は替えていない。その間の記録は、写しの控えが送る。roster heavy mirror で残りを見る）`];
  }
  const { url } = mark;
  return holdBoth(dir, async () => {
    await once(deps.make, url, '「手の道の間」にする', (client, options) => client.send(new api.SetManualCommand({ on: true, by }), options), IN_LOCK_MS);
    // この後、サービスは何も書かない。記録を出して、host の記録を置き換える。
    const out = await once(deps.make, url, '記録の出し', (client, options) => client.send(new api.ExportRecordsCommand({}), options), IN_LOCK_MS);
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
