// roster heavy …: CPU負荷が高い試し（前の名「重い試し」）の許しを、鍵の中で読み書きする（protocol.md の「roster を動かす環境の負荷」。中身は heavy.ts）。
// CPU負荷が高い試しが問題になるか（load の線・一覧）を判じるのは DevOps Engineer メンバーで、命令は「同時に 1 人」だけを守る。
// 答えの字（許す・順番待ち・環境が混んでいる）は命令が作り、DevOps Engineer メンバーはその「答え:」の行を写す（t-9eh8）。
import { loadavg } from 'node:os';
import { basename, join } from 'node:path';
import type { Context } from '../context.ts';
import { clipBadLine, type Held, permitBusy, permitEnd, permitHeldOver, permitStarted, HOLDS_PUSHES_MARK, RAW_MARK, LIGHT_KINDS, LIGHT_LOAD, LIGHT_RUN_SECONDS, LIGHT_STOP_LOAD, LOAD_LIMIT, MAX_RUNS, PAIR_RUN_MINUTES, PER30_MINUTES, PERMIT_KINDS, permitKind, SHORT_COUNT, SHORT_WINDOW_MINUTES, MAX_MINUTES, type Permit, permitRow, PERMITS_FILE, permitsDir, type Removal, retryTime, utcTime } from '../heavy.ts';
import { permitShape, recordAnswer } from '../heavy-asks.ts';
import { ASKS_FLUSH_MS, type AsksSend, asksSend, flushAsks } from '../heavy-asks-mirror.ts';
import { type HoldProcs, holdOf, overCap, overCapRow, runningIn } from '../heavy-hold.ts';
import { FLUSH_MS, flushMirror, MIRROR_REFUSED, type MirrorSend, mirrorSend, outboxNames, refusedCount } from '../heavy-mirror.ts';
import { MIRROR_MARK, readMark, removeMark, writeMark } from '../heavy-outbox.ts';
import { endText, type RunProcs, shortCount, slotUse } from '../heavy-runs.ts';
import { groupMembers } from '../heavy-group.ts';
import { HEAVY_NO_HUMAN, HEAVY_TRIAL } from '../protocol.ts';
import { DEFAULT_RESOURCE_SCHEDULER_URL, LOCAL_SCHEDULER_URL } from '../resource-scheduler.ts';
import { assertKey } from '../roster.ts';
import { shellQuote } from '../shell.ts';
import { TpmError } from '../skill-sets.ts';
import { keyOf, roleOf } from '../self.ts';
import { type HeavyQueue, queueFor } from '../heavy-queue.ts';
import { recordsFor } from '../heavy-records.ts';
import { ServiceRefused, ServiceSilent } from '../heavy-service.ts';

/** 待たせた時（時刻の重なる許しが在って、書かなかった）の終了コード。 */
export const HEAVY_BUSY = 10;

/** 今の 1 分の load average を読む（試験で替える）。 */
export type Load = () => number;

const realLoad: Load = () => loadavg()[0] ?? 0;

/** 今の load の 1 行。許すかの線（protocol.md）は DevOps Engineer メンバーが判じるので、数だけを出す。 */
const loadLine = (load: Load): string => `今の load（1 分）: ${load().toFixed(2)}`;

/**
 * 割り当ての記録の読めない行を飛ばして読んだ時の 1 行（無ければ空）。permit・end・cancel の出力の終わりに足す（local-35。push の待ちの local-32 の 1 行にそろえる。
 * 前は読めない行が在る間は書かずに止まり、直されるまで割り当てを書けなかった）。「答え:」の行は頭のまま（DevOps Engineer メンバーが写す）。
 */
function badNote(dir: string, bad: string[]): string[] {
  if (bad.length === 0) return [];
  return [`割り当ての記録（${join(dir, PERMITS_FILE)}）の読めない行 ${bad.length} つを飛ばして読んだ（初めの行: ${clipBadLine(bad[0] ?? '')}）。行は記録に残した。空きは読めた行だけで見たので、読めない行の割り当てとは重なりうる。roster heavy list の「読めない行」が本物の割り当てか（重なっていないか）を確かめ、片付けるなら roster heavy drop-bad --line '<行>' で消す（file を手で書かない）`];
}

/** 流れている回を見る口（ctx の process の口に、process group の照会を足す。試験は ctx の口を作り物にすれば、本物の ps を読まない）。 */
const hostProcs = (ctx: Context): HoldProcs => ({ ...ctx.procs, group: groupMembers });

/** 秒までの UTC の字（秒に切り上げる）。 */
const upTo = (ms: number): string => `${new Date(Math.ceil(ms / 1000) * 1000).toISOString().slice(0, 19)}Z`;

/** いつまでを過ぎても空いていない割り当ての添え字（無ければ空）。空く時刻は、内の回の 1 回の上限から出した、いちばん遅い時刻（回が終われば、その時に空く）。 */
const heldNote = (p: Permit, now: Date, held: Held): string => permitHeldOver(p, now, held)
  ? `（いつまでは過ぎたが、内の回が流れているので空けていない。回が終われば空く。遅くても ${upTo(permitEnd(p, held))} に空ける）`
  : '';

/**
 * 上限を越えて流れ続けている回の行（無ければ空）。roster heavy permit・list の出力に足す（AI-130 の段 7。割り当てはもう空けてある）。
 * 記録が読めない時は出さない（割り当ての命令を、回の記録の傷みで止めない）。
 */
function overCapNote(ctx: Context, now: Date, procs: HoldProcs): string[] {
  try {
    // 添えなので、host の記録（サービスの道では、命令が今しがた書き直した控え）で出す。サービスをもう 1 度呼ばない（応えない時に、添えのために待たせない）。
    const host = recordsFor(ctx).host;
    const over = overCap(host.readPermits().permits, host.readRuns(), now, procs);
    return over.length === 0 ? [] : ['1 回の上限を越えて流れ続けている回（割り当ては空けた。固まっていないかを確かめ、止めるなら流したメンバーに頼む）:', ...over.map(overCapRow)];
  }
  catch {
    return [];
  }
}

/** サービスの裏で、答えの届かなかった呼びの後に聞き直して「消していない」と返った時の 1 行（前の呼びが消したかは分からない）。 */
const UNSURE_REMOVE = '消したかは分からない: resource-scheduler の答えが 1 度届かず、聞き直すと「合う割り当ては無い」と返った（届かなかった呼びが消したか、初めから無かった）。この Key の今の割り当ては次のとおり（無ければ、消えている）:';

/** 許しを書く・消すのは DevOps Engineer メンバーだけ（判じるのがそのメンバーなので）。 */
export function requireDevops(ctx: Context, command: string): void {
  if (roleOf(ctx.env) !== 'devops-engineer') throw new TpmError(`${command} は DevOps Engineer メンバーの命令です（${HEAVY_TRIAL}が問題になるかを判じるのは、そのメンバー）。CPU の割り当ては roster ask devops --heavy で頼んでください。今の割り当ては roster heavy list で見られます`);
}

/**
 * CPU負荷が高い試しを許す行を書く（`roster heavy permit <Key> --what "<何を>" --minutes <分> [--start <始まり>]`）。DevOps Engineer メンバーだけが打てる。
 * 枠（--start から --minutes 分。--start が無ければ今から）と時刻の重なる許しが無ければ書いて code 0、在れば書かずに code 10（待たせる）。
 * 先の枠も約束できる。同じ時に何人が打っても、重なる枠を書けるのは 1 人。
 * 出力の頭は「答え:」の 1 行（DevOps Engineer メンバーが【done】の要点に写す。何が・いつまで・HUMAN の手の 3 つの欄。t-9eh8）。
 */
export async function heavyPermit(ctx: Context, key: string, options: { what: string, minutes: number, start?: string, holdsPushes?: boolean, raw?: boolean, light?: boolean, pair?: boolean, kind?: string[], runs?: string, per30?: string, ask?: string | false }, load: Load = realLoad, procs: HoldProcs = hostProcs(ctx)): Promise<{ lines: string[], code: number }> {
  requireDevops(ctx, 'roster heavy permit');
  assertKey(key);
  const what = oneLine(options.what);
  if (!Number.isInteger(options.minutes) || options.minutes < 1 || options.minutes > MAX_MINUTES) throw new TpmError(`--minutes は 1〜${MAX_MINUTES} の整数にしてください（割り当ては長くても ${MAX_MINUTES} 分。越えるなら分けて頼んでもらう）`);
  const start = options.start === undefined ? undefined : utcTime(options.start);
  if (options.start !== undefined && start === undefined) throw new TpmError(`--start に、割り当ての始まりを UTC の形（例 2026-12-23T14:00:00Z）で書いてください: ${JSON.stringify(options.start)}`);
  const dir = permitsDir(ctx);
  const holds = options.holdsPushes === true;
  const raw = options.raw === true;
  const limits = limitsOf(options);
  // いつまでを過ぎても内の回が流れている割り当ては、空けていない物として重なりを見る（AI-130 の段 7）。
  const held = holdOf(dir, ctx.now, procs);
  const row = (p: Permit): string => `${permitRow(p)}${heldNote(p, ctx.now(), held)}`;
  const words = (p: Permit): string => holdingText(p, ctx.now(), held);
  const light = options.light === true;
  const pair = options.pair === true;
  if (pair) {
    // 名指しの割り当て（local-91 の C）: 種の決まりは軽い割り当てと同じ。軽い印・素で打つ印・push を待たせる印とは並べない。
    if (light) throw new TpmError('--pair は --light と並べられません（名指しの割り当ては、重ならない間は名指しの無い割り当てと同じに流せる割り当て。軽い割り当ては --light だけで頼む）');
    if (limits.kinds === undefined) throw new TpmError(`--pair には --kind が要ります（${LIGHT_KINDS.join('・')} のどれか）`);
    const heavy = limits.kinds.filter(k => !(LIGHT_KINDS as readonly string[]).includes(k));
    if (heavy.length > 0) throw new TpmError(`--pair の種は ${LIGHT_KINDS.join('・')} だけです（${heavy.join('・')} は重ねない割り当てで頼む）`);
    if (raw || holds) throw new TpmError('--pair は --raw・--holds-pushes と並べられません（素で打つ割り当て・push を待たせる割り当ては重ねない割り当て）');
  }
  if (light) {
    // 軽い割り当ては、種を書いた割り当てに限り、種は LIGHT_KINDS だけ（共通の DevOps の線 (1)。撮りだけの割り当ては種 shot: local-91 の B-2）。素で打つ印・push を待たせる印とは並べない。
    if (limits.kinds === undefined) throw new TpmError(`--light には --kind が要ります（${LIGHT_KINDS.join('・')} のどれか。種を書かない割り当ては重い割り当てで、ほかの割り当てと重ねない）`);
    const heavy = limits.kinds.filter(k => !(LIGHT_KINDS as readonly string[]).includes(k));
    if (heavy.length > 0) throw new TpmError(`--light の種は ${LIGHT_KINDS.join('・')} だけです（${heavy.join('・')} は重い割り当てで頼む）`);
    if (raw || holds) throw new TpmError('--light は --raw・--holds-pushes と並べられません（素で打つ割り当て・push を待たせる割り当ては重い割り当て）');
  }
  const chosen = await nameAsk(ctx, key, options.ask, { minutes: options.minutes, light, kinds: limits.kinds ?? [] });
  const { r, notes } = await placeNamed(ctx, key, chosen, askId => recordsFor(ctx).place({ project: basename(ctx.project), key, what, minutes: options.minutes, ...limits, ...(start === undefined ? {} : { start }), ...(holds ? { holdsPushes: true } : {}), ...(raw ? { raw: true } : {}), ...(light ? { light: true } : {}), ...(pair ? { pair: true } : {}) }, ctx.now, load, held, askId));
  const named = { notes };
  // 答えを、頼みと答えの記録に残す（後の測りに使う。判じには使わない。AI-130 の段 6）。
  const answered = { key, project: basename(ctx.project), what, minutes: options.minutes };
  if (r.kind === 'load') {
    const retry = `${new Date(ctx.now().getTime() + 10 * 60_000).toISOString().slice(0, 19)}Z`;
    recordAnswer(dir, { ...answered, how: 'load', load1: r.load, retry, holding: r.holding.length }, ctx.now());
    return {
      lines: [
        `答え: 環境が混んでいる（load ${r.load.toFixed(2)}）: 軽い割り当てを重ねるのは load ${LIGHT_LOAD} 未満の時だけ。${key} の ${HEAVY_TRIAL}（${what}）は ${retry} の後に頼み直す。${HEAVY_NO_HUMAN}`,
        `待たせる: 重なる軽い割り当て（${r.holding.map(words).join('・')}）が在り、load（1 分）が ${r.load.toFixed(2)} で、重ねる線（${LIGHT_LOAD}）以上（何も書いていない）`,
        ...r.holding.map(row),
        loadLine(load),
        ...named.notes,
        ...overCapNote(ctx, ctx.now(), procs),
        ...badNote(dir, r.bad),
      ],
      code: HEAVY_BUSY,
    };
  }
  if (r.kind === 'busy') {
    recordAnswer(dir, { ...answered, how: 'busy', load1: load(), retry: r.free, holding: r.holding.length }, ctx.now());
    return {
      lines: [
        `答え（約束しない時に写す）: 順番待ち（前の割り当てと重なる）: 前に ${r.holding.length} 件（${r.holding.map(words).join('・')}）。${key} の ${HEAVY_TRIAL}（${what}）は ${r.free} の後に頼み直す。${HEAVY_NO_HUMAN}`,
        r.running === true
          ? `待たせる: 重なる名指しの割り当てで、軽い形の外の回が流れている（その回の上限の終わり ${r.free} まで、2 つ目は重ねない。何も書いていない）`
          : '待たせる: 時刻の重なる割り当てが在る（何も書いていない）',
        ...r.holding.map(row),
        `${options.minutes} 分の割り当てが入る、いちばん早い始まり: ${r.free}（約束するなら --start ${r.free} で打ち直し、出た「答え:」の行を写す。しないなら上の「答え」の行を写す）`,
        loadLine(load),
        ...named.notes,
        ...overCapNote(ctx, ctx.now(), procs),
        ...badNote(dir, r.bad),
      ],
      code: HEAVY_BUSY,
    };
  }
  const ahead = Date.parse(r.permit.from) > ctx.now().getTime();
  recordAnswer(dir, { ...answered, how: ahead ? 'ahead' : 'permit', load1: load(), permit: permitShape(r.permit) }, ctx.now());
  // 印の付いた割り当ては、答えにもそう書く（流すメンバーが、早く終えたら返す割り当てだと分かるように）。
  const bounds = limitsWords(r.permit);
  const lightText = light ? `。軽い割り当て（別の Key の軽い割り当て 1 つと重ねてよい。重なる間は各回の前に load ${LIGHT_LOAD} 未満を見て、${LIGHT_STOP_LOAD} を越えたら後から始まった割り当ての回を止める。1 回 ${LIGHT_RUN_SECONDS / 60} 分まで）` : '';
  const pairText = pair ? `。名指しの割り当て（重なる間の回は軽い形で流す条件で、軽い割り当てか別の名指しの割り当て 1 つと重ねてよい。重なる間は軽い形の回だけを、1 回 ${PAIR_RUN_MINUTES} 分まで流す。重ならない間の軽い形の外の回は、後に重なる割り当ての始まりまでに止まる）` : '';
  const mark = `${lightText}${pairText}${bounds === '' ? '' : `。${bounds}`}${raw ? '。素で打つ割り当て（割り当ての間は roster heavy run が落ちても素で打てる。流した物は記録に残る）' : ''}${holds ? '。push を待たせる割り当て（早く終えたら roster heavy return で返す）' : ''}`;
  const answer = ahead
    ? `答え: 割り当てる（先の割り当て）: ${key} の ${HEAVY_TRIAL}（${what}）、${r.permit.from} から ${r.permit.until} まで（${options.minutes} 分）${mark}。始まりの時刻に roster heavy list で自分の割り当てと load（${LOAD_LIMIT} 未満）を見てから始める。${HEAVY_NO_HUMAN}`
    : `答え: 割り当てる: ${key} の ${HEAVY_TRIAL}（${what}）、${r.permit.from} から ${r.permit.until} まで（${options.minutes} 分）${mark}。${HEAVY_NO_HUMAN}`;
  return { lines: [answer, `割り当てた: ${key} の ${what}、${r.permit.from} から ${r.permit.until} まで（${options.minutes} 分）${raw ? '。素で打つ印を付けた（割り当ての間、guard はこのメンバーが素で打った重い命令を止めない）' : ''}${holds ? `。push を待たせる印を付けた（割り当ての間、ほかのメンバーの roster push は確かめを流さずに待つ）` : ''}`, `割り当ての始まり: ${r.permit.from}（答えに添える。早く止めた時に消す 1 行: roster heavy end ${shellQuote(key)} --from ${r.permit.from}）`, `記録: ${join(dir, PERMITS_FILE)}`, loadLine(load), ...named.notes, ...overCapNote(ctx, ctx.now(), procs), ...badNote(dir, r.bad)], code: 0 };
}

type Placed = Awaited<ReturnType<ReturnType<typeof recordsFor>['place']>>;
type QueueAsk = Awaited<ReturnType<HeavyQueue['asks']>>[number];

/** 名指す頼みを選んだ結果。id は名指す頼み、notes は出す行。 */
interface Named { id?: string, notes: string[] }

/** 割り当ての形（頼みと照らす欄）。 */
interface PermitShape { minutes: number, light: boolean, kinds: readonly string[] }

/** 頼みの形が、置く割り当ての形と合うか: 軽い形か・種の組が同じで、割り当ての長さが頼みの長さ以下（DevOps は短く割り当てる事が在る）。 */
function sameShape(ask: QueueAsk, permit: PermitShape): boolean {
  const kinds = [...(ask.kinds ?? [])].sort().join(',');
  return (ask.light === true) === permit.light && kinds === [...permit.kinds].sort().join(',') && permit.minutes <= (ask.minutes ?? 0);
}

const askWords = (a: QueueAsk): string => `${a.id ?? '?'}（${a.what ?? '?'}・${a.minutes ?? '?'} 分${a.light === true ? '・軽い' : ''}${(a.kinds ?? []).length === 0 ? '' : `・${(a.kinds ?? []).join(',')}`}）`;

/** その Key の、判じを待つ頼み（読めなければ undefined）。応えない時は投げる（置く呼びも応えないので、先に断る）。 */
async function keeperAsks(queue: HeavyQueue, key: string, must: boolean): Promise<QueueAsk[] | undefined> {
  try {
    return (await queue.asks()).filter(a => a.key === key && a.keeper === true && a.state === 'waiting');
  }
  catch (e) {
    if (must || e instanceof ServiceSilent) throw e;
    return undefined;
  }
}

/**
 * 割り当てを置く時に名指す頼み（サービスの道の間だけ。AI-130 の段 11）。ask は --ask の id（false は --no-ask: 名指さない）。
 * --ask が在れば、その Key の判じを待つ頼みに在る時だけ名指す（無ければ、名指さずに置いて 1 行出す）。
 * --ask が無ければ、判じを待つ頼みが 1 つだけで、形（軽い形か・種・長さ）が置く割り当てと合う時だけ、命令が名指す
 * （同じ Key に、列の頼みと別の中身の割り当てを置く時に、頼みを「置いた」にしないため。共通の DevOps Engineer メンバーの判じ）。
 * 合わない・2 つ以上なら、名指さずに並べる。頼みの操作を持たない古いサービス（列を読めない）では、--ask が無ければ何もしない。
 */
async function nameAsk(ctx: Context, key: string, ask: string | false | undefined, permit: PermitShape): Promise<Named> {
  const queue = queueFor(ctx);
  if (queue === undefined) {
    if (typeof ask === 'string') throw new TpmError('--ask（頼みを名指して割り当てる）は、サービスの道の間だけ使えます（手の道には、頼みの列が無い。今の道は roster heavy path で見られます）');
    return { notes: [] };
  }
  if (ask === false) return { notes: [] };
  const waiting = await keeperAsks(queue, key, ask !== undefined);
  if (waiting === undefined) return { notes: [] };
  if (ask !== undefined) {
    const named = waiting.find(a => a.id === ask);
    if (named !== undefined) return { id: ask, notes: [`頼みを名指した: ${askWords(named)}。置けたら、この頼みは列から外れる`] };
    return { notes: [`名指した頼み ${ask} は、${key} の判じを待つ頼みに無い（長さで列から外れたか、取り下げられた）。名指さずに置く`] };
  }
  const [only] = waiting;
  if (only === undefined) return { notes: [] };
  if (waiting.length > 1) return { notes: [`${key} の判じを待つ頼みが ${waiting.length} つ在るので、名指していない（名指すなら --ask <id>。列は roster heavy asks）: ${waiting.map(askWords).join('・')}`] };
  if (only.id !== undefined && sameShape(only, permit)) return { id: only.id, notes: [`頼みを名指した: ${askWords(only)}。${key} の判じを待つ頼みが 1 つだけで、形（軽い形か・種・長さ）が合うので、命令が名指した（置けたら、この頼みは列から外れる。別の中身の割り当てなら、roster heavy cancel か end で消し、--no-ask で置き直す）`] };
  return { notes: [`${key} の判じを待つ頼みが 1 つ在るが、形（軽い形か・種・長さ）が置く割り当てと合わないので、名指していない（この頼みへの割り当てなら --ask ${only.id ?? '<id>'} で置き直す）: ${askWords(only)}`] };
}

/**
 * 割り当てを置く。名指した頼みが、列を読んでから置くまでの間に列から外れて断られた時（400）は、名指さずにもう 1 度置く
 * （名指さなければ置けた割り当てを、名指したために落とさない）。
 */
async function placeNamed(ctx: Context, key: string, named: Named, place: (askId: string | undefined) => Promise<Placed>): Promise<{ r: Placed, notes: string[] }> {
  try {
    return { r: await place(named.id), notes: named.notes };
  }
  catch (e) {
    const queue = queueFor(ctx);
    if (named.id === undefined || queue === undefined || !(e instanceof ServiceRefused) || e.code !== 400) throw e;
    const still = await keeperAsks(queue, key, true);
    if (still?.some(a => a.id === named.id) === true) throw e;
    return { r: await place(undefined), notes: [`名指した頼み ${named.id} は、置く前に列から外れた（長さで外れたか、取り下げられた）。名指さずに置いた`] };
  }
}

/** 種と回数の旗を読む（種は型の表の名と別の名・回数は 1〜MAX_RUNS の整数・per30 は runs 以下）。違えば断る。 */
function limitsOf(options: { kind?: string[], runs?: string, per30?: string }): Pick<Permit, 'kinds' | 'runs' | 'per30'> {
  const kinds = options.kind?.flatMap(k => k.split(',')).map(k => k.trim()).filter(k => k !== '');
  if (options.kind !== undefined && (kinds === undefined || kinds.length === 0)) throw new TpmError(`--kind に種を書いてください（${PERMIT_KINDS.join('・')}）`);
  const read = kinds?.map(k => permitKind(k) ?? k);
  const unknown = read?.filter(k => !(PERMIT_KINDS as readonly string[]).includes(k)) ?? [];
  if (unknown.length > 0) throw new TpmError(`--kind の種 ${unknown.join('・')} を知りません。${PERMIT_KINDS.join('・')} のどれかを書いてください（container は image と読む）`);
  const count = (flag: string, text: string | undefined): number | undefined => {
    if (text === undefined) return undefined;
    if (!/^[1-9]\d*$/.test(text) || Number(text) > MAX_RUNS) throw new TpmError(`${flag} は 1〜${MAX_RUNS} の整数にしてください: ${JSON.stringify(text)}`);
    return Number(text);
  };
  const runs = count('--runs', options.runs);
  const per30 = count('--per30', options.per30);
  if (runs !== undefined && per30 !== undefined && per30 > runs) throw new TpmError(`--per30（${per30}）を --runs（${runs}）より多くしないでください`);
  return { ...(read === undefined ? {} : { kinds: [...new Set(read)] as Permit['kinds'] }), ...(runs === undefined ? {} : { runs }), ...(per30 === undefined ? {} : { per30 }) };
}

/** 種と回数を答えの字にする（`種 cargo・15 度まで・30 分に 8 度まで`。無ければ空）。 */
export function limitsWords(p: Pick<Permit, 'kinds' | 'runs' | 'per30'>): string {
  return [
    ...(p.kinds === undefined ? [] : [`種 ${p.kinds.join('・')}`]),
    ...(p.runs === undefined ? [] : [`${p.runs} 度まで`]),
    ...(p.per30 === undefined ? [] : [`${PER30_MINUTES} 分に ${p.per30} 度まで`]),
  ].join('・');
}

/** 「何を」を 1 行にする（空・改行入りは断る）。 */
function oneLine(text: string): string {
  const what = text.trim();
  if (what === '' || /[\r\n]/.test(what)) throw new TpmError('--what に、何を流すかを 1 行で書いてください');
  // 記録の行は ` | ` で欄を分け、終わりの `${HOLDS_PUSHES_MARK}` を push を待たせる印と読むので、字の中に ` | ` を入れない（うっかりの印・欄の読み違えを防ぐ。t-7pju の review-2）。
  if (what.includes(' | ')) throw new TpmError(`--what に「 | 」（前後に空白の縦棒）を入れないでください（記録の行の欄の区切りと、印「${RAW_MARK.trim()}」「${HOLDS_PUSHES_MARK.trim()}」の区切りに使う）。「・」か「/」に替えてください`);
  return what;
}

/** 重なる許しを、答えの字の 1 つにする（`<Key> の <何を>、<いつまで> まで`。いつまでを過ぎても空いていない割り当ては、遅くても空く時刻）。 */
const holdingText = (p: Permit, now: Date, held: Held): string => permitHeldOver(p, now, held)
  ? `${p.key} の ${p.what}、内の回が流れている間（遅くても ${upTo(permitEnd(p, held))} まで）`
  : `${p.key} の ${p.what}、${p.until} まで`;

/**
 * load が高くて待たせる時の答えの行を作る（`roster heavy hold <Key> --what "<何を>" --until <頼み直す時刻>`）。DevOps Engineer メンバーだけが打てる。
 * 記録は書かない（待たせた頼みは積まない。メンバーが頼み直す）。待たせるかを判じるのは DevOps Engineer メンバーで、命令は今の load を添えるだけ:
 * load が線の下でも断らず、そう 1 行添える（t-9eh8）。
 */
export function heavyHold(ctx: Context, key: string, options: { what: string, until: string }, load: Load = realLoad): string[] {
  requireDevops(ctx, 'roster heavy hold');
  assertKey(key);
  const what = oneLine(options.what);
  const until = retryTime(options.until, ctx.now());
  const now = load();
  // 待たせた答えを、頼みと答えの記録に残す（割り当ての記録には、今までどおり書かない。AI-130 の段 6）。
  recordAnswer(permitsDir(ctx), { key, project: basename(ctx.project), what, how: 'hold', load1: now, retry: `${new Date(until).toISOString().slice(0, 19)}Z` }, ctx.now());
  return [
    `答え: 環境が混んでいる（load ${now.toFixed(2)}）: ${key} の ${HEAVY_TRIAL}（${what}）は ${new Date(until).toISOString().slice(0, 19)}Z の後に頼み直す。${HEAVY_NO_HUMAN}`,
    ...(now < LOAD_LIMIT ? [`今の load は線（${LOAD_LIMIT}）の下（命令は判じない。待たせるかは DevOps Engineer メンバーが決める）`] : []),
    '記録: 書いていない（待たせた頼みは積まない。メンバーが頼み直す）',
  ];
}

/**
 * 読めない行を 1 つ、鍵の中で消す（`roster heavy drop-bad --line "<行>"`。DevOps Engineer メンバーだけが打てる。local-35 の review-1 の指摘 1）。
 * 字は roster heavy list の「読めない行」から写す（行の終わりの空白は見ない）。合う行が無ければ何も書かない。流している最中の割り当てだった行は消さずに残し、始まる前の約束だった行は、消した後に同じ始まりで permit を打ち直す（local-35 の review-2）。
 */
export async function heavyDropBad(ctx: Context, options: { line: string }): Promise<string[]> {
  requireDevops(ctx, 'roster heavy drop-bad');
  const { dropped, bad } = await recordsFor(ctx).dropBad(options.line);
  const left = bad.length === 0 ? '読めない行は、もう無い' : `残りの読めない行 ${bad.length} つ（roster heavy list で見る）`;
  return dropped
    ? [`消した（読めない行）: ${options.line.trimEnd()}`, left]
    : [`何も消していない: 読めない行に、この字の行は無い（もう消してあるか、字が違う。roster heavy list の「読めない行」から行の字をそのまま写す）`, left];
}

/** 今の送りの結果の字。 */
const FLUSH_WORDS = {
  off: '印が無い',
  done: '控えを送り切った',
  down: 'サービスが応えない（控えは残した。次に送る時に、先に送る）',
  held: 'サービスの DB が「手の道の間」でないので受けない（控えは残した）',
  busy: 'ほかの命令が送っている',
  time: '長さの上限で残した（もう 1 度打つと続きを送る）',
  error: '送れない（控えは残した）',
} as const;

/** 頼みと答えの写しの送りの結果の字。 */
const ASKS_WORDS = {
  off: '止まっている',
  done: '終わりまで送った',
  down: 'サービスが応えない（次に送る）',
  time: '長さの上限で残した（次に送る）',
  error: '送れない（次に送る）',
} as const;

/**
 * 写しの送り（割り当てと流した回の記録の写しを、resource-scheduler へ送る。AI-130 の段 6）の印を置く・外す・今を見る
 * （`roster heavy mirror [on|off] [--url <URL>]`）。on・off は DevOps Engineer メンバーだけが打てる（判じる道を持つのがそのメンバーなので）。
 * 後ろに何も書かなければ、誰でも打てる: 控えを送ってから、送りの今（送った数・断られた数・残り）を出す。
 * 正は今の file のままで、写しを送っても割り当ての判じは変わらない。
 */
export async function heavyMirror(ctx: Context, action: string | undefined, options: { url?: string }, send?: MirrorSend, sendAsks?: AsksSend): Promise<string[]> {
  const dir = permitsDir(ctx);
  if (action === 'on') {
    requireDevops(ctx, 'roster heavy mirror on');
    const url = options.url ?? DEFAULT_RESOURCE_SCHEDULER_URL;
    if (!LOCAL_SCHEDULER_URL.test(url)) throw new TpmError(`--url は http://127.0.0.1:<port> か http://localhost:<port> の形にしてください: ${url}`);
    const mark = { url: url.replace(/\/+$/, ''), since: ctx.now().toISOString(), by: keyOf(ctx.env) ?? 'devops' };
    writeMark(dir, mark);
    return [
      `写しの送りを始めた: これから書く割り当てと流した回の写しを ${mark.url} へ送る（正は今の file のまま。印: ${join(dir, MIRROR_MARK)}）`,
      'サービスが応えない間と、サービスの DB が「手の道の間」でない間は、写しは控えに残る（roster heavy mirror で数を見る）',
    ];
  }
  if (action === 'off') {
    requireDevops(ctx, 'roster heavy mirror off');
    const had = readMark(dir) !== undefined;
    removeMark(dir);
    const left = outboxNames(dir).length;
    return [
      had ? '写しの送りを止めた（印を外した。これから書く記録は控えない）' : '写しの送りは、もう止まっている（印が無い）',
      ...(left === 0 ? [] : [`控えに ${left} 件残っている（印を置き直すと、次に送る時に先に送る）`]),
    ];
  }
  if (action !== undefined) throw new TpmError(`roster heavy mirror の後ろに書けるのは on か off です（何も書かなければ、今を見る）: ${JSON.stringify(action)}`);
  if (options.url !== undefined) throw new TpmError('--url は on と一緒に書いてください');
  const mark = readMark(dir);
  if (mark === undefined) {
    const left = outboxNames(dir).length;
    return ['写しの送り: 止まっている（印が無い。始めるのは DevOps Engineer メンバーの roster heavy mirror on）', ...(left === 0 ? [] : [`控えに ${left} 件残っている`])];
  }
  const f = await flushMirror(dir, send ?? mirrorSend(url => ctx.clients.resourceScheduler(url)), FLUSH_MS, ctx.now);
  // 頼みと答えの記録（heavy-asks.jsonl）の、まだ送っていない行も送る（控えは使わず、どこまで送ったかを覚える。heavy-asks-mirror.ts）。
  const a = await flushAsks(dir, sendAsks ?? asksSend(url => ctx.clients.resourceScheduler(url)), ASKS_FLUSH_MS, ctx.now);
  const oldest = outboxNames(dir)[0];
  const refused = refusedCount(dir);
  return [
    `写しの送り: 動いている（${mark.url} へ。${mark.since} から。印を置いた者: ${mark.by === '' ? '?' : mark.by}）`,
    `今の送り: ${FLUSH_WORDS[f.state]}${f.reason === undefined ? '' : `（${f.reason}）`}。送った ${f.sent} 件・断られた ${f.refused} 件・残り ${f.left} 件`,
    ...(oldest === undefined ? [] : [`いちばん古い控え: ${new Date(Number(oldest.slice(0, 13))).toISOString()}`]),
    `頼みと答えの写し: ${ASKS_WORDS[a.state]}${a.reason === undefined ? '' : `（${a.reason}）`}。送った ${a.sent} 行・断られた ${a.refused} 行・残り ${a.left} byte`,
    `断られた物（サービスが形で断り、控えから外した物）: ${refused} 件${refused === 0 ? '' : `（${join(dir, MIRROR_REFUSED)}）`}`,
  ];
}

/** 過ぎていない許しと、今の load を出す（`roster heavy list`）。読むだけで、誰でも打てる。 */
export async function heavyList(ctx: Context, load: Load = realLoad, procs: HoldProcs = hostProcs(ctx)): Promise<string[]> {
  const dir = permitsDir(ctx);
  const { permits, bad } = await recordsFor(ctx).permits();
  const at = ctx.now();
  const held = holdOf(dir, ctx.now, procs);
  // いつまでを過ぎても内の回が流れている割り当ては、空いていない物として出す（記録の行は、次に割り当てを書く命令まで残る）。
  const live = permits.filter(p => permitBusy(p, at, held));
  return [
    ...(live.length === 0 ? ['過ぎていない割り当て: 無し'] : ['過ぎていない割り当て:', ...live.map(p => `${permitRow(p)}${heldNote(p, at, held)}`)]),
    ...overCapNote(ctx, at, procs),
    ...(bad.length === 0 ? [] : ['読めない行（roster heavy permit・end・cancel は飛ばして読み、記録に残す。片付けるなら roster heavy drop-bad --line \'<行>\'。file を手で書かない）:', ...bad]),
    loadLine(load),
  ];
}

/**
 * Key と始まりの両方が合う、始まった枠の行を消す（`roster heavy end <Key> --from <始まり>`。流すメンバーが早く止めた時）。DevOps Engineer メンバーだけが打てる。
 * 合う行が無ければ何も書き替えず、その Key の今の行を出す（遅れて届いた知らせ・打ち直した end で、後の許しを消さない）。
 */
export const heavyEnd = (ctx: Context, key: string, options: { from: string }, procs: HoldProcs = hostProcs(ctx)): Promise<string[]> => remove(ctx, 'end', key, options.from, procs);

/**
 * Key と始まりの両方が合う、始まる前の枠の行を消す（`roster heavy cancel <Key> --from <始まり>`。約束の取り消し）。DevOps Engineer メンバーだけが打てる。
 * 始まった枠は消さない（遅れた取り消しで、約束し直して流している最中の枠を消さない。heavy.ts の removePermit）。
 */
export const heavyCancel = (ctx: Context, key: string, options: { from: string }, procs: HoldProcs = hostProcs(ctx)): Promise<string[]> => remove(ctx, 'cancel', key, options.from, procs);

/**
 * 流す側が、自分の割り当てを返す（`roster heavy return [--from <始まり>]`。AI-130 の段 7）。名簿の Key を持つメンバーが、自分の Key の割り当てだけを返せる。
 * 始まった割り当ては終えた物（end）、始まる前の割り当ては取り消した物（cancel）として行を消す（DevOps Engineer メンバーの end・cancel と同じ消し方。写しも同じ）。
 * --from が無ければ、始まった割り当てが 1 つの時だけ、それを返す（先の割り当てを誤って返さない）。
 * 内で始めた回がまだ流れている割り当ては返さない（返すと、流れている回を残したまま次の割り当てが置かれる）。返す物が無い時は、何も書かずに訳を出す。
 */
export async function heavyReturn(ctx: Context, options: { from?: string }, procs: HoldProcs = hostProcs(ctx)): Promise<string[]> {
  const key = keyOf(ctx.env);
  if (key === undefined) throw new TpmError('roster heavy return は、名簿の Key を持つメンバーが、自分の CPU の割り当てを返す命令です（ほかのメンバーの割り当てを消すのは、DevOps Engineer メンバーの roster heavy end・cancel）');
  const from = options.from === undefined ? undefined : utcTime(options.from);
  if (options.from !== undefined && from === undefined) throw new TpmError(`--from に、返す割り当ての始まりを、UTC の形（例 2026-12-23T14:00:00Z）で書いてください（答えに在った時刻。roster heavy list でも見られる）: ${JSON.stringify(options.from)}`);
  const dir = permitsDir(ctx);
  const held = holdOf(dir, ctx.now, procs);
  const at = ctx.now();
  const { permits, bad } = await recordsFor(ctx).permits();
  const mine = permits.filter(p => p.key === key && permitBusy(p, at, held));
  const picked = from === undefined ? mine.filter(p => permitStarted(p, at)) : mine.filter(p => utcTime(p.from) === from);
  const [slot] = picked;
  if (slot === undefined) {
    return [
      from === undefined
        ? `返す割り当てが無い（${key} の、始まって過ぎていない割り当ては無い。何も消していない）`
        : `返す割り当てが無い（${key} の過ぎていない割り当てに、${options.from ?? ''} に始まる物は無い。何も消していない）`,
      ...(mine.length === 0 ? [] : [`${key} の今の行（返すなら --from <始まり> で名指す）:`, ...mine.map(permitRow)]),
      ...badNote(dir, bad),
    ];
  }
  if (picked.length > 1) throw new TpmError(['返していない: 始まった割り当てが 2 つ以上在る。返す物を --from <始まり> で名指してください:', ...picked.map(permitRow)].join('\n'));
  const live = runningIn(slot, await recordsFor(ctx).runs(), at, procs);
  if (live.length > 0) {
    throw new TpmError([
      '返していない: この割り当ての内で始めた回が、まだ流れている。終わるのを待つか、止めてから打ち直してください:',
      ...live.map(s => `- ${s.command}（${s.at.slice(0, 19)}Z から${s.pid === undefined ? '' : `・heavy run の pid ${s.pid}`}）`),
    ].join('\n'));
  }
  const started = permitStarted(slot, at);
  const { removed, bad: left, unsure } = await recordsFor(ctx).remove(started ? 'end' : 'cancel', { key, from: utcTime(slot.from) ?? Date.parse(slot.from) }, ctx.now, held);
  if (removed.length === 0 && unsure === true) return [UNSURE_REMOVE, ...(await recordsFor(ctx).permits()).permits.filter(p => p.key === key).map(permitRow)];
  if (removed.length === 0) return ['返していない: 読んだ後に、その割り当ての行が変わった（何も消していない）。roster heavy list で見て、要るなら打ち直す', ...badNote(dir, left)];
  return [
    started ? '返した（割り当てを終えた。この後の回は、割り当ての内として流れない）:' : '返した（始まる前の割り当てを取り消した）:',
    ...removed.map(permitRow),
    ...(removed.some(p => p.holdsPushes === true) ? ['push を待たせる印も外れた（DevOps Engineer メンバーへの「止めた」の知らせは要らない）'] : []),
    ...badNote(dir, left),
  ];
}

/** end と cancel の中身。 */
async function remove(ctx: Context, removal: Removal, key: string, fromText: string, procs: HoldProcs): Promise<string[]> {
  requireDevops(ctx, `roster heavy ${removal}`);
  assertKey(key);
  const from = utcTime(fromText);
  if (from === undefined) throw new TpmError(`--from に、消す割り当ての始まりを、UTC の形（例 2026-12-23T14:00:00Z）で書いてください（割り当てた時に命令が出し、答えと「止めた」の知らせに添えられた時刻）: ${JSON.stringify(fromText)}`);
  const dir = permitsDir(ctx);
  const held = holdOf(dir, ctx.now, procs);
  const { removed, bad, unsure } = await recordsFor(ctx).remove(removal, { key, from }, ctx.now, held);
  if (removed.length > 0) return ['消した:', ...removed.map(permitRow), ...badNote(dir, bad)];
  if (unsure === true) return [UNSURE_REMOVE, ...(await recordsFor(ctx).permits()).permits.filter(p => p.key === key).map(permitRow)];
  const at = ctx.now();
  const same = (await recordsFor(ctx).permits()).permits.filter(p => p.key === key && permitBusy(p, at, held));
  const slot = same.find(p => utcTime(p.from) === from);
  if (slot !== undefined) {
    return [
      removal === 'end'
        ? '何も消していない: この割り当てはまだ始まっていない。流して止めた割り当てではない（前の割り当てを約束し直した物のことがある）。約束を取り消す時だけ roster heavy cancel を打つ'
        : '何も消していない: この割り当てはもう始まっている（流している最中のことがある）。流すメンバーが止めたと知らせてきた時だけ roster heavy end を打つ',
      permitRow(slot),
      ...badNote(dir, bad),
    ];
  }
  return [
    bad.length === 0
      ? `過ぎていない割り当てに、${key} の ${fromText} に始まる割り当ては無い（何も消していない。その割り当てはもう過ぎたか、消してある）`
      : `読めた行の過ぎていない割り当てに、${key} の ${fromText} に始まる割り当ては無い（何も消していない。読めない行の中に在るかは確かめていない。下の 1 行と roster heavy list の「読めない行」を見る）`,
    ...(same.length === 0 ? [] : [`${key} の今の行は、始まりが違う別の割り当てなので消さない。この行の時刻で打ち直さない:`, ...same.map(permitRow)]),
    ...badNote(dir, bad),
  ];
}

/**
 * 流した重い命令の記録を読む（`roster heavy runs [--key <Key>] [--since <分>] [--slot <始まり>] [--json]`。t-mjns）。読むだけで、誰でも打てる。
 * DevOps Engineer メンバーが割り当ての内かを判じる時と、メンバーが【done】・結果のページに流した数を書く時に読む（人の手の数えを道具へ移す。roster#758）。
 * 既定は今から 60 分前より後の回。--slot は、その始まりの枠の内の回だけ（--since は見ない）。
 */
export async function heavyRuns(ctx: Context, options: { key?: string, since?: number, slot?: string, json?: boolean }, procs: RunProcs = hostProcs(ctx)): Promise<string[]> {
  const at = ctx.now();
  const runs = await recordsFor(ctx).runs();
  const since = options.since ?? 60;
  if (!Number.isFinite(since) || since <= 0) throw new TpmError('--since は、何分前からを正の数で書いてください');
  if (options.slot !== undefined && utcTime(options.slot) === undefined) throw new TpmError(`--slot に、割り当ての始まりを UTC の形（例 2026-12-23T14:00:00Z）で書いてください: ${JSON.stringify(options.slot)}`);
  const edge = at.getTime() - since * 60_000;
  const picked = runs.starts.filter(s => (options.key === undefined || s.key === options.key)
    && (options.slot === undefined ? Date.parse(s.at) >= edge : s.slot === options.slot));
  if (options.json === true) return picked.map(s => JSON.stringify({ ...s, ...(runs.ends.has(s.id) ? { ended: runs.ends.get(s.id) } : {}) }));
  if (picked.length === 0) return [`流した記録: 無し（${options.slot === undefined ? `${since} 分の内` : `割り当て ${options.slot}`}${options.key === undefined ? '' : `・${options.key}`}）`];
  const keys = [...new Set(picked.map(s => s.key))];
  // 割り当ては、Key ごとに読み直さず、1 度だけ読む。
  const { permits } = await recordsFor(ctx).permits();
  return keys.flatMap((key) => {
    const mine = picked.filter(s => s.key === key);
    // roster push の確かめの回（local-11）は頭の数に分けて出す（【done】に写す流した数に混ぜないため。review-1 の提案 2）。
    const pushes = mine.filter(s => s.mode === 'push').length;
    const counts = new Map<string, number>();
    for (const s of mine) {
      const label = `${s.mode === 'permit' ? `割り当て ${s.slot ?? '?'}` : s.mode === 'raw' ? `素で打つ割り当て ${s.slot ?? '?'}` : s.mode === 'push' ? 'push の確かめ' : '短い物'}・${s.kind}`;
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }
    // 回数の欄の在る枠は、使った数を出す（`枠 <始まり>: 15 度の内 14・30 分の内 8/8`。撮りは数えない。t-mjns 段 2）。
    const slots = permits.filter(p => p.key === key && (p.runs !== undefined || p.per30 !== undefined) && mine.some(s => s.slot === p.from));
    return [
      `${key}（${mine.length} 回${pushes === 0 ? '' : `（うち push の確かめ ${pushes} 回。流した数に写すのは残りの ${mine.length - pushes} 回）`}。${SHORT_WINDOW_MINUTES} 分の内の短い物: ${shortCount(runs, key, at)} 回／${SHORT_COUNT} 回まで）`,
      `  数: ${[...counts].map(([k, n]) => `${k} ${n} 回`).join('・')}`,
      ...slots.map((p) => {
        const use = slotUse(runs, p, at);
        return `  割り当て ${p.from}: ${[...(p.runs === undefined ? [] : [`${p.runs} 度の内 ${use.total}`]), ...(p.per30 === undefined ? [] : [`${PER30_MINUTES} 分の内 ${use.window}/${p.per30}`])].join('・')}`;
      }),
      ...mine.map(s => `  ${s.at.slice(0, 19)}Z ${s.mode}${s.slot === undefined ? '' : `（${s.slot}）`} ${s.kind} load ${s.load} ${endText(s, runs, at, procs)}: ${s.command}`),
    ];
  });
}
