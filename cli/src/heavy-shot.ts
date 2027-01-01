// 撮りの数え（t-mjns の段 1 の PR 2）: 共有の口（設定の heavy.shared-ports）を開く roster chrome run・start を、手で流す重い命令の短い物の
// 30 分の数に入れ、撮りの前の load を当てる（自分の Key の始まった枠の内なら LOAD_LIMIT 未満、枠の外なら SHORT_LOAD 未満）。長さの線と本数は当てない。
// 数えるのは名簿の Key を持つメンバーの撮りだけ（TPM メンバー・HUMAN の terminal は Key で数えられない）。file:// と一覧に無い口は数えない。
import { randomUUID } from 'node:crypto';
import { basename } from 'node:path';
import type { Context } from './context.ts';
import { sharedPorts } from './heavy-config.ts';
import { type Held, joinable, permitHeldOver, LIGHT_LOAD, lightPairUntil, lightPartner, LOAD_LIMIT, type Permit, permitOpen, permitsDir, permitStarted, SHORT_COUNT, SHORT_LOAD, SHORT_WINDOW_MINUTES } from './heavy.ts';
import { heldUntil, unshapedIn } from './heavy-hold.ts';
import { goneRuns, type RunEnd, type RunProcs, running, type RunStart, shortCount, snapProcs } from './heavy-runs.ts';
import { keyOf, roleOf } from './self.ts';
import { shellQuote } from './shell.ts';
import { TpmError } from './skill-sets.ts';
import { recordsFor, recordsOf } from './heavy-records.ts';
import { schedulerLines } from './heavy-lines.ts';
import { permitOf, SERVICE_LIST, SERVICE_NAME, SERVICE_WAIT_MS, type ServiceDeps, type ServiceWay } from './heavy-service.ts';
import { resourceSchedulerApi } from './clients.ts';

/** 撮りの数えに要る物（試験で替える）。 */
export interface ShotDeps {
  /** 1 分の load。 */
  load: () => number
  /** この process の pid と、pid の始まった時刻。 */
  procs: RunProcs & { self: number }
  /** 撮りを数える共有の口（ふつうは組織の project の設定）。 */
  ports: (project: string) => number[]
  /** 待つ（軽い割り当ての内で、ほかの撮り・load を待つ間。無ければ本物の眠り。local-5）。 */
  sleep?: (ms: number) => void
  /** サービスの裏の、聞き直しの待ちと時計（無ければ本物。試験で替える）。 */
  service?: Pick<ServiceDeps, 'sleep' | 'clock'>
  /** GPU の使用率（%）。撮りの始まりと終わりの行に残す（無いか読めなければ書かない。local-91 の B-2）。 */
  gpu?: () => number | undefined
  /** roster chrome start で起こして、まだ動いている Chrome の字（1 つ 1 行。except の Key の物は除く。無ければ数えない）。裏の Chrome は記録の流れている回に出ないので、host で数える。 */
  chromes?: (ctx: Context, except?: string) => string[]
}

/** 動いている roster chrome start の Chrome を待つ時の字（止め忘れなら止める道も出す。共通の DevOps の添え）。 */
export const startedChromeWait = (lines: string[]): string => [
  `  roster chrome start の Chrome が動いている（Chrome は撮りと playwright を通じて同時に 1 つ）:`,
  ...lines.map(l => `    ${l}`),
  '  止め忘れなら、roster chrome list で見て roster chrome stop <pid> で止める',
].join('\n');

/** 軽い割り当ての内の撮りが、ほかの撮り・load を見直す間（ms）と、待つ上限（ms）。heavy run と同じ 30 秒・10 分。 */
export const SHOT_RECHECK_MS = 30_000;
/** 軽い割り当ての内の撮りが、ほかの撮り・load を待つ上限（ms）。 */
export const SHOT_WAIT_MS = 10 * 60_000;

/** 本物の眠り（撮りの命令は同期で判じるので、同期で待つ）。 */
const sleepSync = (ms: number): void => {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
};

/** 数えた撮り（終わりの行を書く時に使う）。light は、撮りを流した軽い割り当て（chrome run が見張りに使う。local-5）。 */
export interface Shot {
  id: string
  dir: string
  began: number
  light?: Permit
  /** 始まりの行の load（1 分）。終わりの行の loadMax に含める（local-102）。 */
  load: number
}

/** beginShot の求め（roster chrome shot。local-102）。 */
export interface ShotAsk {
  /** 共有の口でない頁（file://・手元の dev server・外の URL）の撮りも数える（Chrome を数える回として記す）。 */
  every?: boolean
  /** 始まりの行の pages の欄に残す、撮る頁の種。 */
  pages?: string[]
}

/** 撮りが開く頁の字（断りの字。共有の口の撮りは口、roster chrome shot のそのほかの頁は「開く頁」）。 */
const shotLabel = (hits: number[]): string => hits.length > 0 ? `共有の口 ${hits.join('・')}` : '開く頁';

/** roster chrome shot が口に依らず数える訳（短い物の断りに添える。DevOps の添え 1）。 */
const EVERY_PAGE = 'roster chrome run は共有の口だけを数え、roster chrome shot はどの頁も数える（shot は描き続ける頁を開いて待つ命令で、重さは口でなく開く頁で決まるから）';

/** 待ち直しの時刻の目安（分）。 */
const RETRY_MINUTES = 10;

/** 軽い割り当ての内で roster chrome start を起こさない訳（サービスにも、この字を渡す）。 */
const START_IN_LIGHT = `裏の Chrome は roster が戻った後も動き続け、2 つの割り当てを通じた「Chrome は同時に 1 つ」と、load ${LIGHT_LOAD * 2} で後の割り当てを止める線を守れない`;

/** host が手元（loopback: localhost・127.0.0.0/8・0.0.0.0・::1・IPv4 を写した ::ffff:127.x）か。URL の hostname の形（IPv6 は [] 付き）で受ける。 */
function loopback(host: string): boolean {
  const h = host.toLowerCase().replace(/\.$/, '');
  if (h === 'localhost' || h.endsWith('.localhost') || h === '0.0.0.0' || h === '[::1]' || h === '[::]') return true;
  if (/^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h)) return true;
  // new URL は [::ffff:127.0.0.1] を [::ffff:7f00:1] に書き替える（7f00:0〜7fff:ffff が 127.0.0.0/8）。
  return /^\[::ffff:7f[0-9a-f]{2}:[0-9a-f]{1,4}\]$/.test(h);
}

/**
 * Chrome の引数の、手元の URL の口（書かなければ http は 80・https は 443）。引数そのものと、旗の値（`--app=<URL>` の = の後ろ）の URL を
 * new URL で読む（userinfo の在る URL・ほかの loopback も。`127.0.0.1.evil` は手元でない。review-7 の指摘 2）。
 */
export function localPorts(args: string[]): number[] {
  const ports = args.flatMap((arg) => {
    const eq = arg.startsWith('-') ? arg.indexOf('=') : -1;
    const text = eq === -1 ? arg : arg.slice(eq + 1);
    let url: URL;
    try {
      url = new URL(text);
    }
    catch {
      return [];
    }
    if ((url.protocol !== 'http:' && url.protocol !== 'https:') || !loopback(url.hostname)) return [];
    return [url.port === '' ? (url.protocol === 'https:' ? 443 : 80) : Number(url.port)];
  });
  return [...new Set(ports)];
}

/**
 * 撮りを数える: 共有の口を開くなら、鍵の中で 30 分の数と load を見て、通すなら始めの行を書く。数えない撮りは undefined。
 * 断る時は TpmError（訳と、待つか頼むかの 1 行）。設定が読めない時も断る（通す向きに判じない）。
 */
export async function beginShot(ctx: Context, what: string, args: string[], deps: ShotDeps, ask: ShotAsk = {}): Promise<Shot | undefined> {
  const key = keyOf(ctx.env);
  if (key === undefined) return undefined;
  const asked = localPorts(args);
  if (asked.length === 0 && ask.every !== true) return undefined;
  let shared: number[];
  try {
    shared = deps.ports(ctx.project);
  }
  catch (e) {
    throw new TpmError(`撮りを数える共有の口の設定（組織の project の heavy.shared-ports）を読めません（${e instanceof Error ? e.message : String(e)}）。手元の URL の撮りは、共有の口かを決められないので起こしません。設定の持ち主（DevOps Engineer メンバー）に roster ask devops で直しを頼んでください（docs-site の設定のページの「heavy」）`);
  }
  const hits = asked.filter(p => shared.includes(p));
  if (hits.length === 0 && ask.every !== true) return undefined;
  const label = shotLabel(hits);
  const why = hits.length === 0 ? [EVERY_PAGE] : [];
  const dir = permitsDir(ctx);
  const id = randomUUID();
  const command = `${what} ${args.map(shellQuote).join(' ')}`.slice(0, 300);
  type Answer = { refuse: string[] } | { wait: string } | { slot: Permit | undefined, load: number };
  // process の照会（ps）と GPU の使用率の読み（ioreg）は、記録の鍵を取る前に済ませて控える（heavy run と同じ。AI-130 の段 7・review-8 の 1）。
  // roster chrome start の裏の Chrome は、道に依らず host で数える（サービスは知らない）。鍵の外で読み、下の流れている回の待ちと同じ所で見る。
  // start 自身は、自分の Key の start の Chrome を数えない（重い割り当ての内で、押す操作の要る撮りを続けて起こす。別の Key の物は数える）。
  const decide = (): Promise<Answer> => decideWith(snapProcs(deps.procs, recordsOf(dir).host.peekRuns(), ctx.now(), [deps.procs.self]), gpuField(deps), deps.chromes?.(ctx, what === 'roster chrome start' ? key : undefined) ?? []);
  const decideWith = (procs: ShotDeps['procs'], gpu: { gpu?: number }, chromes: string[]): Promise<Answer> => recordsOf(dir, { make: url => ctx.clients.resourceScheduler(url), ...deps.service }).begin<Answer>(ctx.now, (runs) => {
    const now = ctx.now();
    const load = deps.load();
    const retry = `${new Date(now.getTime() + RETRY_MINUTES * 60_000).toISOString().slice(0, 19)}Z`;
    const permits = recordsOf(dir).host.readPermits().permits;
    // いつまでを過ぎても内の回が流れている割り当ては、空いていない物として見る（重なる相手。AI-130 の段 7）。
    const hold: Held = p => heldUntil(p, runs, now, procs);
    const slot = permits.find(p => p.key === key && permitStarted(p, now) && permitOpen(p, now));
    // 軽い割り当ての内の撮り（local-5。Director の答え A）: start は断る（roster の外で Chrome が動き続け、同時に 1 つと 40 の止めを守れない）。
    // 2 つの枠を通じて Chrome は同時に 1 つ、重なる間は起こす前に load LIGHT_LOAD 未満（どちらも待つ）。
    // 名指しの割り当ての内の撮りも、軽い割り当ての内の撮りと同じに縛る（resource-scheduler の decide_shot と同じ。local-91 の C）。
    if (slot?.light === true || slot?.pair === true) {
      if (what === 'roster chrome start') {
        return { rows: [], answer: { refuse: [
          `${slot.light === true ? '軽い' : '名指しの'}割り当て（${slot.from} から）の内では roster chrome start を起こしません（${START_IN_LIGHT}）`,
          'roster chrome run で撮るか、CDP に繋ぐ撮りが要るなら、ふつうの（重い）割り当てを roster ask devops --heavy で頼んでください',
        ] } };
      }
    }
    // Chrome を起こす回（撮りと playwright）と roster chrome start の Chrome は、種と割り当てをまたいで同時に 1 つ（割り当ての内・外とも）。
    // 見る所は resource-scheduler の decide_shot と同じ: 軽い・名指しの割り当ての内は重なる間の load の前、割り当ての外は短い物の断りの後、
    // 重い割り当ての内は前の割り当ての待ちと load の断りの後（待っても通らない頼みを、Chrome の待ちの後で断らない）。
    const chromeWait = (): { rows: [], answer: Answer } | undefined => {
      const other = runs.starts.find(s => (s.kind === 'shot' || s.kind === 'playwright') && !(s.pid === procs.self && !runs.ends.has(s.id)) && running(s, runs, now, procs));
      if (other !== undefined) return { rows: [], answer: { wait: chromeBusyWait({ ...other, at: `${other.at.slice(0, 19)}Z` }) } };
      return chromes.length > 0 ? { rows: [], answer: { wait: startedChromeWait(chromes) } } : undefined;
    };
    if (slot?.light === true || slot?.pair === true) {
      const chrome = chromeWait();
      if (chrome !== undefined) return chrome;
      const partner = lightPartner(permits, slot, now, hold);
      if (partner !== undefined && load >= LIGHT_LOAD) return { rows: [], answer: { wait: `  load（1 分）${load.toFixed(2)} が、軽い割り当てを重ねる間の線（${LIGHT_LOAD}）以上（重なる割り当て: ${partner.key} の ${partner.from} から）` } };
    }
    if (slot === undefined) {
      // 軽い割り当てが 2 つ重なっている間は、割り当ての外の撮りも起こさない（共通の DevOps の線 (2)）。
      const pair = lightPairUntil(permits, now, hold);
      if (pair !== undefined) {
        return { rows: [], answer: { refuse: [
          `軽い割り当てが 2 つ重なっている間（${pair} まで）は、割り当ての外の撮り（${label}）を起こしません`,
          `${pair} の後に打ち直してください。待つ間の状態: roster wait heavy ${shellQuote(command)} --queue --until ${pair}`,
        ] } };
      }
    }
    // 別の Key の前の割り当てが、いつまでを過ぎても空いていない間（内の回が流れている）は、自分の割り当ての内の撮りも起こさずに待つ（heavy run と同じ。軽い割り当てどうしは除く）。
    const before = slot === undefined ? [] : permits.filter(p => p.key !== key && permitHeldOver(p, now, hold) && (!(joinable(slot) && joinable(p)) || unshapedIn(runs, p, now, procs)));
    if (before.length > 0) return { rows: [], answer: { wait: `  前の割り当てが、いつまでを過ぎても空いていない（内の回が流れている）: ${before.map(p => `${p.key} の「${p.what}」${p.from} 〜 ${p.until}`).join('・')}` } };
    const refusal = ((): string[] | undefined => {
      if (slot !== undefined && load >= LOAD_LIMIT) {
        return [
          `撮り（${label}）の前の load（1 分）が ${load.toFixed(2)} で、線（${LOAD_LIMIT}）以上です。CPU の割り当て（${slot.from} から）の内でも始めません`,
          `下がってから打ち直してください。待つ間の状態: roster wait heavy ${shellQuote(command)} --load --until ${retry}`,
        ];
      }
      if (slot === undefined) {
        const count = shortCount(runs, key, now);
        if (count >= SHORT_COUNT) {
          return [
            `撮り（${label}）は短い物に数えます。${SHORT_WINDOW_MINUTES} 分の内に、割り当ての外で ${count} 回流しています（種を合わせて ${SHORT_COUNT} 回まで）`,
            ...why,
            `CPU の割り当てを頼んでください: roster ask devops --heavy ${shellQuote(command)} --minutes <分> --why "<なぜ>"（回数も書く）`,
          ];
        }
        if (load >= SHORT_LOAD) {
          return [
            `撮り（${label}）の前の load（1 分）が ${load.toFixed(2)} で、短い物の線（${SHORT_LOAD}）以上です`,
            `下がってから打ち直してください。待つ間の状態: roster wait heavy ${shellQuote(command)} --load --until ${retry}`,
          ];
        }
      }
      return undefined;
    })();
    if (refusal !== undefined) return { rows: [], answer: { refuse: refusal } };
    if (slot?.light !== true && slot?.pair !== true) {
      const chrome = chromeWait();
      if (chrome !== undefined) return chrome;
    }
    const began = procs.startedAt(procs.self);
    const role = roleOf(ctx.env);
    const start: RunStart = {
      type: 'start',
      id,
      at: now.toISOString(),
      pid: procs.self,
      ...(began === undefined ? {} : { started: began }),
      project: basename(ctx.project),
      key,
      ...(role === undefined ? {} : { role }),
      kind: 'shot',
      command,
      worktree: ctx.project,
      dir: '.',
      shape: `chrome ${hits.length > 0 ? hits.join(',') : 'page'}`,
      print: '',
      load: Number(load.toFixed(2)),
      mode: slot === undefined ? 'short' : 'permit',
      ...(slot === undefined ? {} : { slot: slot.from }),
      // 名指しの割り当ての内の撮りは、重なるかに依らず軽い撮りと記す（resource-scheduler の review-11 の 2）。
      ...(slot?.light === true || slot?.pair === true ? { light: true as const } : {}),
      ...gpu,
      ...(ask.pages === undefined ? {} : { pages: ask.pages }),
    };
    return { rows: [start], answer: { slot, load } };
  }, way => viaService(way, procs, gpu, chromes));
  // サービスの道の頼み方（AI-130 の段 9b）: host で読んだ load と居なくなった回を BeginShot に渡し、答えを手の道と同じ形（断り・待ち・通す）に直す。
  // 始めてよいと答えた撮りの始めの行は、host の控えに書く。
  const viaService = async (way: ServiceWay, procs: ShotDeps['procs'], gpu: { gpu?: number }, chromes: string[]): Promise<Answer> => {
    // roster chrome start の Chrome はサービスが知らないので、頼む前に見る（通ると、サービスが撮りの始まりを記すため。サービスの断りより前になる）。
    if (chromes.length > 0) return { wait: startedChromeWait(chromes) };
    const now = ctx.now();
    const load = deps.load();
    const host = recordsOf(dir).host;
    const runs = host.peekRuns();
    const started = procs.startedAt(procs.self);
    const role = roleOf(ctx.env);
    const stamp = (d: Date | undefined): string => d === undefined ? '?' : `${d.toISOString().slice(0, 19)}Z`;
    const retry = stamp(new Date(now.getTime() + RETRY_MINUTES * 60_000));
    const shape = `chrome ${hits.length > 0 ? hits.join(',') : 'page'}`;
    const out = await way.ask('撮りを始める判じ', (client, options) => client.send(new (resourceSchedulerApi().BeginShotCommand)({
      id,
      key,
      project: basename(ctx.project),
      ...(role === undefined ? {} : { role }),
      command,
      worktree: ctx.project,
      shape,
      load1: Number(load.toFixed(2)),
      ...(what === 'roster chrome start' ? { lightProblem: START_IN_LIGHT } : {}),
      gone: runs === undefined ? [] : goneRuns(runs, now, procs).slice(0, SERVICE_LIST),
      pid: procs.self,
      ...(started === undefined ? {} : { pidStarted: started }),
      lines: schedulerLines(),
      by: SERVICE_NAME,
    }), options));
    if (out === undefined) {
      // 答えが届かなかった: 起こさずに断る。呼びが届いていた時のために、この id の「始めなかった」を控える。
      way.giveUp(id, ctx.now());
      return { refuse: [`resource-scheduler（${way.url}）が ${SERVICE_WAIT_MS / 1000} 秒応えないので、撮りを始めていません`, '少し待って打ち直してください'] };
    }
    const slot = out.permit === undefined ? undefined : permitOf(out.permit);
    if (out.outcome === 'go' && out.run !== undefined) {
      const inPermit = out.run.mode === 'permit' && slot !== undefined;
      const start: RunStart = {
        type: 'start',
        id,
        at: (out.run.at ?? now).toISOString(),
        pid: procs.self,
        ...(started === undefined ? {} : { started }),
        project: basename(ctx.project),
        key,
        ...(role === undefined ? {} : { role }),
        kind: 'shot',
        command,
        worktree: ctx.project,
        dir: '.',
        shape,
        print: '',
        load: Number(load.toFixed(2)),
        mode: inPermit ? 'permit' : 'short',
        ...(inPermit ? { slot: slot.from } : {}),
        ...(out.run.light === true ? { light: true as const } : {}),
        ...gpu,
        ...(ask.pages === undefined ? {} : { pages: ask.pages }),
      };
      if (out.replayed !== true || host.peekRuns()?.starts.some(s => s.id === id) !== true) {
        try {
          host.appendRun(ctx.now, start);
        }
        catch (e) {
          // host の控えに書けなければ起こさない。サービスに、流れている回として残さない。
          way.giveUp(id, now);
          throw e;
        }
      }
      return { slot: inPermit ? slot : undefined, load };
    }
    const r = out.refusal;
    const partner = r?.partner === undefined ? undefined : permitOf(r.partner);
    switch (r?.reason) {
      case 'lightShape':
        return { refuse: [
          `軽い割り当て（${slot?.from ?? '?'} から）の内では roster chrome start を起こしません（${r.problem ?? START_IN_LIGHT}）`,
          'roster chrome run で撮るか、CDP に繋ぐ撮りが要るなら、ふつうの（重い）割り当てを roster ask devops --heavy で頼んでください',
        ] };
      case 'busyKind': {
        const other = r.busyRuns?.[0];
        return { wait: chromeBusyWait({ key: other?.key ?? '?', kind: other?.kind ?? '?', command: other?.command ?? '?', at: stamp(other?.at) }) };
      }
      case 'lightLoad':
        return { wait: `  load（1 分）${load.toFixed(2)} が、軽い割り当てを重ねる間の線（${LIGHT_LOAD}）以上（重なる割り当て: ${partner?.key ?? '?'} の ${partner?.from ?? '?'} から）` };
      case 'heldOver':
        return { wait: `  前の割り当てが、いつまでを過ぎても空いていない（内の回が流れている）: ${partner === undefined ? '?' : `${partner.key} の「${partner.what}」${partner.from} 〜 ${partner.until}`}` };
      case 'loadLimit':
        return { refuse: [
          `撮り（${label}）の前の load（1 分）が ${load.toFixed(2)} で、線（${LOAD_LIMIT}）以上です。CPU の割り当て（${slot?.from ?? '?'} から）の内でも始めません`,
          `下がってから打ち直してください。待つ間の状態: roster wait heavy ${shellQuote(command)} --load --until ${retry}`,
        ] };
      case 'lightPair': {
        const pair = stamp(r.until);
        return { refuse: [
          `軽い割り当てが 2 つ重なっている間（${pair} まで）は、割り当ての外の撮り（${label}）を起こしません`,
          `${pair} の後に打ち直してください。待つ間の状態: roster wait heavy ${shellQuote(command)} --queue --until ${pair}`,
        ] };
      }
      case 'notShort':
        if ((r.short ?? []).includes('count')) {
          return { refuse: [
            `撮り（${label}）は短い物に数えます。${SHORT_WINDOW_MINUTES} 分の内に、割り当ての外で ${r.shortCount ?? SHORT_COUNT} 回流しています（種を合わせて ${SHORT_COUNT} 回まで）`,
            ...why,
            `CPU の割り当てを頼んでください: roster ask devops --heavy ${shellQuote(command)} --minutes <分> --why "<なぜ>"（回数も書く）`,
          ] };
        }
        if ((r.short ?? []).includes('load')) {
          return { refuse: [
            `撮り（${label}）の前の load（1 分）が ${load.toFixed(2)} で、短い物の線（${SHORT_LOAD}）以上です`,
            `下がってから打ち直してください。待つ間の状態: roster wait heavy ${shellQuote(command)} --load --until ${retry}`,
          ] };
        }
        break;
      default:
    }
    // 始めてよい答えなのに読めない形（バージョンのずれ）: サービスはもう回を記しているので、「始めなかった」を控える。
    if (out.outcome === 'go') way.giveUp(id, ctx.now());
    throw new TpmError(`resource-scheduler の答え（outcome ${String(out.outcome)}・reason ${String(r?.reason)}）を読めません。撮りを始めていません`);
  };
  // 軽い割り当ての内で、ほかの撮りか load を待つ間は、SHOT_RECHECK_MS おきに見直して SHOT_WAIT_MS まで待つ（heavy run と同じ形）。
  const waitFrom = ctx.now().getTime();
  let answer = await decide();
  let shown: string | undefined;
  while ('wait' in answer && ctx.now().getTime() - waitFrom < SHOT_WAIT_MS) {
    if (answer.wait !== shown) {
      process.stderr.write(`roster chrome: 撮りを、${SHOT_RECHECK_MS / 1000} 秒おきに見直して待つ（${SHOT_WAIT_MS / 60_000} 分まで。2 分を越えうるので、前で打っていれば run_in_background で打ち直してよい）:\n${answer.wait}\n`);
      shown = answer.wait;
    }
    (deps.sleep ?? sleepSync)(SHOT_RECHECK_MS);
    answer = await decide();
  }
  if ('wait' in answer) throw new TpmError(['roster chrome が断った（Chrome を起こしていない）:', `  ${SHOT_WAIT_MS / 60_000} 分待っても空きませんでした:`, answer.wait, `  空いてから打ち直してください`].join('\n'));
  if ('refuse' in answer) throw new TpmError(['roster chrome が断った（Chrome を起こしていない）:', ...answer.refuse.map(l => `  ${l}`)].join('\n'));
  // 名指しの割り当ての内の撮りも、軽い撮りの止め（1 回の長さ・load の止め）をかける（始めの行の light と揃える。review-13 の 1）。
  return { id, dir, began: Date.now(), load: answer.load, ...(answer.slot?.light === true || answer.slot?.pair === true ? { light: answer.slot } : {}) };
}

/** Chrome を起こす回が流れている時の待ちの字（撮りの判じ・playwright の heavy run が使う）。at は時刻の字（秒まで・UTC）。 */
export const chromeBusyWait = (other: { key: string, kind: string, command: string, at: string }): string =>
  `  Chrome を起こす回が流れている（${other.key} の${other.kind === 'playwright' ? ' playwright' : '撮り'} ${other.command}、${other.at} から。Chrome は撮りと playwright を通じて同時に 1 つ）`;

/** 撮りの終わりの行を書く（書けなくても撮りの結果は返す。その時は undefined でなく訳の字を返す）。 */
export async function endShot(ctx: Context, shot: Shot, status: number, kept: Pick<RunEnd, 'stopped' | 'stuck' | 'loadMax' | 'gpuMax'> = {}, gpu?: ShotDeps['gpu']): Promise<string | undefined> {
  const end: RunEnd = { type: 'end', id: shot.id, end: ctx.now().toISOString(), seconds: Math.round((Date.now() - shot.began) / 100) / 10, status, ...kept, ...gpuField({ gpu }) };
  try {
    await recordsFor(ctx).end(ctx.now, end);
    return undefined;
  }
  catch (e) {
    return `roster chrome: 撮りの終わりの行を書けなかった（${e instanceof Error ? e.message : String(e)}）`;
  }
}

/** 始まり・終わりの行に足す GPU の使用率の欄（読めた時だけ）。 */
function gpuField(deps: Pick<ShotDeps, 'gpu'>): { gpu?: number } {
  const value = deps.gpu?.();
  return value === undefined ? {} : { gpu: value };
}

/** 本物の口の一覧（組織の project の設定）。 */
export const realShotPorts = sharedPorts;
