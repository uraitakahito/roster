// 撮りの数え（t-mjns の段 1 の PR 2）: 共有の口（設定の heavy.shared-ports）を開く roster chrome run・start を、手で流す重い命令の短い物の
// 30 分の数に入れ、撮りの前の load を当てる（自分の Key の始まった枠の内なら LOAD_LIMIT 未満、枠の外なら SHORT_LOAD 未満）。長さの線と本数は当てない。
// 数えるのは名簿の Key を持つメンバーの撮りだけ（TPM メンバー・CEO の terminal は Key で数えられない）。file:// と一覧に無い口は数えない。
import { randomUUID } from 'node:crypto';
import { basename } from 'node:path';
import type { Context } from './context.ts';
import { sharedPorts } from './heavy-config.ts';
import { LOAD_LIMIT, permitOpen, permitsDir, permitStarted, readPermits, SHORT_COUNT, SHORT_LOAD, SHORT_WINDOW_MINUTES } from './heavy.ts';
import { appendRun, type RunEnd, type RunProcs, type RunStart, shortCount, withRuns } from './heavy-runs.ts';
import { keyOf, roleOf } from './self.ts';
import { shellQuote } from './shell.ts';
import { TpmError } from './skill-sets.ts';

/** 撮りの数えに要る物（試験で替える）。 */
export interface ShotDeps {
  /** 1 分の load。 */
  load: () => number
  /** この process の pid と、pid の始まった時刻。 */
  procs: RunProcs & { self: number }
  /** 撮りを数える共有の口（ふつうは組織の project の設定）。 */
  ports: (project: string) => number[]
}

/** 数えた撮り（終わりの行を書く時に使う）。 */
export interface Shot {
  id: string
  dir: string
  began: number
}

/** 待ち直しの時刻の目安（分）。 */
const RETRY_MINUTES = 10;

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
export function beginShot(ctx: Context, what: string, args: string[], deps: ShotDeps): Shot | undefined {
  const key = keyOf(ctx.env);
  if (key === undefined) return undefined;
  const asked = localPorts(args);
  if (asked.length === 0) return undefined;
  let shared: number[];
  try {
    shared = deps.ports(ctx.project);
  }
  catch (e) {
    throw new TpmError(`撮りを数える共有の口の設定（組織の project の heavy.shared-ports）を読めません（${e instanceof Error ? e.message : String(e)}）。手元の URL の撮りは、共有の口かを決められないので起こしません。設定の持ち主（DevOps Engineer メンバー）に roster ask devops で直しを頼んでください（docs-site の設定のページの「heavy」）`);
  }
  const hits = asked.filter(p => shared.includes(p));
  if (hits.length === 0) return undefined;
  const dir = permitsDir(ctx);
  const id = randomUUID();
  const command = `${what} ${args.map(shellQuote).join(' ')}`.slice(0, 300);
  const refusal = withRuns<string[] | undefined>(dir, ctx.now, (runs) => {
    const now = ctx.now();
    const load = deps.load();
    const retry = `${new Date(now.getTime() + RETRY_MINUTES * 60_000).toISOString().slice(0, 19)}Z`;
    const slot = readPermits(dir).permits.find(p => p.key === key && permitStarted(p, now) && permitOpen(p, now));
    if (slot !== undefined && load >= LOAD_LIMIT) {
      return { rows: [], answer: [
        `撮り（共有の口 ${hits.join('・')}）の前の load（1 分）が ${load.toFixed(2)} で、線（${LOAD_LIMIT}）以上です。許しの枠（${slot.from} から）の内でも始めません`,
        `下がってから打ち直してください。待つ間の状態: roster wait heavy ${shellQuote(command)} --load --until ${retry}`,
      ] };
    }
    if (slot === undefined) {
      const count = shortCount(runs, key, now);
      if (count >= SHORT_COUNT) {
        return { rows: [], answer: [
          `撮り（共有の口 ${hits.join('・')}）は短い物に数えます。${SHORT_WINDOW_MINUTES} 分の内に、枠の外で ${count} 回流しています（種を合わせて ${SHORT_COUNT} 回まで）`,
          `許しを頼んでください: roster ask devops --heavy ${shellQuote(command)} --minutes <分> --why "<なぜ>"（回数も書く）`,
        ] };
      }
      if (load >= SHORT_LOAD) {
        return { rows: [], answer: [
          `撮り（共有の口 ${hits.join('・')}）の前の load（1 分）が ${load.toFixed(2)} で、短い物の線（${SHORT_LOAD}）以上です`,
          `下がってから打ち直してください。待つ間の状態: roster wait heavy ${shellQuote(command)} --load --until ${retry}`,
        ] };
      }
    }
    const started = deps.procs.startedAt(deps.procs.self);
    const role = roleOf(ctx.env);
    const start: RunStart = {
      type: 'start',
      id,
      at: now.toISOString(),
      pid: deps.procs.self,
      ...(started === undefined ? {} : { started }),
      project: basename(ctx.project),
      key,
      ...(role === undefined ? {} : { role }),
      kind: 'shot',
      command,
      worktree: ctx.project,
      dir: '.',
      shape: `chrome ${hits.join(',')}`,
      print: '',
      load: Number(load.toFixed(2)),
      mode: slot === undefined ? 'short' : 'permit',
      ...(slot === undefined ? {} : { slot: slot.from }),
    };
    return { rows: [start], answer: undefined };
  });
  if (refusal !== undefined) throw new TpmError(['roster chrome が断った（Chrome を起こしていない）:', ...refusal.map(l => `  ${l}`)].join('\n'));
  return { id, dir, began: Date.now() };
}

/** 撮りの終わりの行を書く（書けなくても撮りの結果は返す。その時は undefined でなく訳の字を返す）。 */
export function endShot(ctx: Context, shot: Shot, status: number): string | undefined {
  const end: RunEnd = { type: 'end', id: shot.id, end: ctx.now().toISOString(), seconds: Math.round((Date.now() - shot.began) / 100) / 10, status };
  try {
    appendRun(shot.dir, ctx.now, end);
    return undefined;
  }
  catch (e) {
    return `roster chrome: 撮りの終わりの行を書けなかった（${e instanceof Error ? e.message : String(e)}）`;
  }
}

/** 本物の口の一覧（組織の project の設定）。 */
export const realShotPorts = sharedPorts;
