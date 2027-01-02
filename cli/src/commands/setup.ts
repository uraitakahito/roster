// roster setup: 新しい環境で、HUMAN が 1 度打つ準備の命令（t-85wv の plan-4）。
// container system・DNS の domain box・castlist・NATS・artifact-shelf・message-records・画面のサーバー（lightboard。board.ts）・ローカルの課題（local-issues。local-27）の、無い物だけを順に作り、最後に画面のサーバーの入口で名でつながるかを確かめる。
// 管理者の権限で動く道を狭くする決め（plan-4 の要 #0〜#6）:
//   #0 打つのは roster start を打つ project の folder（組織があれば組織の folder。config.jsonc と castlist の設定が無ければ、何も作らずに断る）。
//   #1 打てるのは HUMAN の端末だけ（Claude Code の中・メンバー・端末でない時は、ここで断る。guard も止める: guard.ts の setupCall）。
//   #2 sudo は `sudo container system dns create box` の固定の 1 行だけ。box が無い時だけ、shell を通さず端末をそのまま渡して打つ（パスワードは sudo が聞く）。
//   #3 作る・起こすだけ。止める・消す・作り直す・バージョンを上げるはしない。前の名の container も「在る」と読む。
//   #4 先に一覧を見せ、[y/N]（既定は N）で聞く。container system を起こした後は、起こすだけ（container start）なら聞き直さない（t-8xwt）。
//   #5 image はバージョンの file のバージョンと digest で名指す（images.ts）。
//   #6 NATS・artifact-shelf・message-records・画面のサーバー・local-issues を作る手と、設定が宣言した container（infra.<環境>.start。段 9。t-cqm7）を起こす手は、
//      手続き（roster infra run）の外の道。打った 1 行を infra.jsonl に、via: setup を付けて残す。
// 段 9 は、project の設定が集めた infra の宣言のうち start を持つ環境（heptascope・authzdesk・four-keys など）を、止まっていれば起こすだけ（作らない・バージョンを上げない）。
//   起こすのは、guard の守りの内の名だけ（touched で見る）で、段 3〜8 と前の環境の名は除く。version を宣言した環境は、repo の release の tag と比べた注だけを出す。
// --check は見るだけ（読むだけの命令しか打たない）。メンバーからも打てる。打つ 1 行（roster setup）を先頭に出し、段は名と状態だけを並べる（個々の命令は、roster setup が y の前に見せる。t-8xwt）。
import { spawnSync } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { connect, isIPv4 } from 'node:net';
import { createInterface } from 'node:readline';
import { BOARD, SIGN_MOUNT, SKINS_MOUNT, type Board } from '../board.ts';
import { CASTLIST_CONTAINER, CASTLIST_VOLUME, callboardUrl, castlistFrameEnv, castlistRunArgs, castlistUrl, envName, LEGACY_CASTLIST_CONTAINER } from '../castlist.ts';
import { messagesUrl, pagesUrl } from './store.ts';
import { localIssuesUrl } from '../local-issues.ts';
import { envLabel, type DeclaredVersion, type InfraEnv, type ReadyProbe } from '../config.ts';
import { DEFAULT_NATS_URL, type Context } from '../context.ts';
import { envOf } from '../env.ts';
import type { ExecOptions } from '../exec.ts';
import { fourKeysUrl, sendStarted, startedOf } from '../four-keys.ts';
import { touched } from '../guard.ts';
import { isPinnedName, pinnedImage, readPinned, sameImage, type PinnedName } from '../images.ts';
import { tagDigest } from './image.ts';
import { CARRY_ENV, declaredRun, mountFlag, type ImageDefaults } from '../declared-run.ts';
import type { Probe, Read } from '../probe.ts';
import { cloneGaps, missingScreenInfra, missingSharedInfra, runGaps, screenLayer, writeCloneGuards, writeScreenInfra, writeSharedInfra, type CloneGap } from '../org-adopt.ts';
import { SCREEN_INFRA, SETUP_INFRA } from '../shared-config.ts';
import { ROLES } from '../protocol.ts';
import { CLI_NAMES, insideCli } from '../session.ts';
import { shellQuote } from '../shell.ts';
import { TpmError } from '../skill-sets.ts';
import { compare, declaredRecipe, handRecipe, tagVersion, upgradeSteps, versionNote as upgradeNote, type Running, type Target } from '../upgrade-steps.ts';
import { hasMemberRole, keyOf } from '../self.ts';
import { permitsDir } from '../heavy.ts';
import { readPath } from '../heavy-path.ts';
import { RESOURCE_SCHEDULER_CONTAINER } from '../resource-scheduler.ts';

/** 外の物とのつなぎ（試験で替える）。 */
export interface SetupDeps {
  /** 端末をそのまま渡して打つ（sudo・container system start）。終了コードを返す。 */
  tty: (cmd: string, args: string[]) => number
  /** 標準入力が端末か。 */
  isTty: () => boolean
  /** 問いを出して 1 行を読む。 */
  ask: (question: string) => Promise<string>
  /** GET して、状態の数と本文を返す（つながらなければ undefined）。 */
  get: (url: string) => Promise<{ status: number, body: string } | undefined>
  /** TCP でつながるか（つないですぐ切る。t-gc23）。 */
  reach: (host: string, port: number) => Promise<boolean>
  /** NATS に繋ぎ、JetStream に聞く（読むだけ）。答えれば undefined、答えなければ訳。 */
  nats: (url: string) => Promise<string | undefined>
}

/**
 * 問いを出して 1 行を読む。Ctrl-C（SIGINT）と Ctrl-D（入力の終わり）は、'' を返して N と読ませる（何も打たずに 1 で終わる。
 * readline は SIGINT の受け手が無いと入力を止めるだけで、問いが解けずに process が 0 で終わりうるため。t-85wv の review-5 の指摘 5）。
 */
export function askFrom(input: NodeJS.ReadableStream, output: NodeJS.WritableStream, question: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = createInterface({ input, output });
    let done = false;
    const finish = (answer: string): void => {
      if (done) return;
      done = true;
      rl.close();
      resolve(answer);
    };
    rl.on('SIGINT', () => {
      output.write('\n');
      finish('');
    });
    rl.on('close', () => finish(''));
    rl.question(question, finish);
  });
}

/** 本物のつなぎ（端末・標準入力・fetch）。 */
export const realDeps: SetupDeps = {
  tty: (cmd, args) => {
    const r = spawnSync(cmd, args, { stdio: 'inherit' });
    return r.error ? 127 : r.status ?? 1;
  },
  isTty: () => process.stdin.isTTY === true,
  ask: question => askFrom(process.stdin, process.stdout, question),
  get: async (url) => {
    try {
      const r = await fetch(url, { headers: { 'Accept-Language': 'ja' }, signal: AbortSignal.timeout(5000) });
      return { status: r.status, body: await r.text() };
    }
    catch {
      return undefined;
    }
  },
  reach: (host, port) => new Promise((resolve) => {
    const socket = connect({ host, port, timeout: 2000 });
    const finish = (ok: boolean): void => {
      socket.destroy();
      resolve(ok);
    };
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
  }),
  // NATS の client は、確かめる時に初めて読む（context.ts の openMailroom と同じ）。
  nats: async url => (await import('../mailroom/nats.ts')).natsAnswers(url),
};

/** 打つ前に待つ物（同じ環境の start で前の container と、宣言した見方。t-gc23）。 */
interface Wait extends ReadyProbe {
  name: string
}

/** 打つ 1 手。 */
interface Action {
  argv: string[]
  /** この手の前に、受け付けるのを待つ物。 */
  after?: Wait[]
  /** 端末をそのまま渡して打つ。 */
  tty?: boolean
  /** infra.jsonl に残す環境の名（#6）。 */
  env?: string
}

/** 一覧の 1 行。 */
interface Row {
  title: string
  /** 今の様子（在る・無い（作る）・止まっている（起こす）…）。 */
  state: string
  actions: Action[]
  notes: string[]
  /** 先へ進めない訳（読めない・入っていない）。 */
  blocked?: string
  /** 前の名で動かしている時の、その名。 */
  legacy?: string
  /** 止めた記録があり、「注: … が止めた」を付けた（t-5x4n）。 */
  held?: boolean
  /** 段 9 で、宣言した container に無い物がある（setup は作らない。t-cqm7）。 */
  absent?: boolean
  /** 段 9 の行の環境の名（終わりの文で、無い物のある環境を名指す。local-113）。 */
  env?: string
  /** 段 9 の環境に守りの外の名があり、起こさない（終わりの文に注を添える。review-10 の指摘 1）。 */
  outside?: boolean
  /** バージョンが違う時の、上げる物と、注を差し込む位置（番号は上げる順が決まってから付ける）。 */
  upgrade?: { target: Target, at: number }
  /** 組織の設定に書く、基盤の container の守りの宣言の名（y で、作る手の前に書く。local-13 の段 4）。 */
  declare?: string[]
  /** 組織の設定に書く画面の宣言の名（守りの欄と起動の設定の欄。y で、基盤の宣言の後・作る手の前に書く。local-113）。 */
  screens?: string[]
  /** 組織の設定に守りの欄だけを足す clone（clean な既定の branch の物。y で、基盤の宣言の後に書く。local-27）。 */
  cloneGuards?: CloneGap[]
  /** 書かない clone の、足りない項の数（⚠ のまま。終わりの文に出す）。 */
  cloneLeft?: number
}

/** clone の守りの行の題（local-27）。 */
const CLONE_TITLE = '⚠ 守りが効いていない宣言';

/** 画面の宣言の行の題（local-113）。 */
const SCREEN_TITLE = '宣言. 画面の宣言（組織の設定）';

/** メッセージの記録の container の名（AI-110 で pagetray.box から替えた）。 */
export const MESSAGE_RECORDS_CONTAINER = 'message-records.box';
/** メッセージの記録の volume の名（AI-110 で pagetray-data-v2 から替えた。中の DB は /data/message-records.db）。 */
export const MESSAGE_RECORDS_VOLUME = 'message-records-data-v1';
/** 4.x までの名（段 7 の片付けで外す）。在れば段 6 は「在る」と読み、バージョンを上げる手順は運用の頁の入れ替えを指す。 */
export const LEGACY_MESSAGE_RECORDS_CONTAINER = 'pagetray.box';

/** 唯一の sudo の手（#2）。 */
export const DNS_CREATE: readonly string[] = ['sudo', 'container', 'system', 'dns', 'create', 'box'];
/** ページの置き場（artifact-shelf）・メッセージの記録（message-records。前の名 pagetray）の口。運用の docs の「起こす」と同じ。画面のサーバーの口は board.ts の BOARD。 */
const SHELF_PORTS = ['8801', '8800'];
const MESSAGE_RECORDS_PORT = '8806';
/** --check の無い一覧の「打つ」の頭。y で、この命令が打つ物で、HUMAN が 1 つずつ写して打つ物ではない（t-5x4n・t-8xwt）。 */
const ACTION_HEAD = 'y で打つ';
/** 途中で止まった時の、終わりの 1 行。 */
const REST_UNDONE = '後の手は実行していない。直してから、もう 1 度 roster setup を実行する（済んだ手は在るので飛ばす）';

/** 起こすだけの手か（container start・container system start）。作る手・sudo の手でない（container system を起こした後に聞き直すかを決める。t-8xwt）。 */
const startsOnly = (a: Action): boolean => a.argv[0] === 'container' && (a.argv[1] === 'start' || (a.argv[1] === 'system' && a.argv[2] === 'start'));

/** infra.jsonl の 1 行のうち、止めた手を見分けるのに読む所（infra run と setup が書く。command は前のバージョンで字のこともある）。 */
interface InfraRecord {
  at: string
  role?: string
  command: readonly string[] | string
  status: number
}

/** 月-日 時:分（host の時刻）。読めない時刻は、記録の字のまま。 */
function shortTime(at: string): string {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return at;
  const two = (n: number): string => String(n).padStart(2, '0');
  return `${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
}

/** 起こす・止める手（container の動詞）。読むだけの手（logs・inspect・exec など）は、止めた後に打っても、止めた記録を隠さない（review-1 の指摘 3）。 */
const LIFECYCLE = new Set(['start', 'run', 'restart', 'stop', 'kill', 'delete', 'rm']);
const STOPS = new Set(['stop', 'kill']);

/** infra.jsonl を読む（崩れた記録で、立て直しの命令を落とさない。読めなければ空。review-1 の指摘 5）。 */
function infraRecords(ctx: Pick<Context, 'state'>): Array<InfraRecord & { words: string[] }> {
  let lines: unknown[];
  try {
    lines = ctx.state.lines<unknown>('infra.jsonl');
  }
  catch {
    return [];
  }
  return lines.flatMap((l) => {
    if (typeof l !== 'object' || l === null) return [];
    const r = l as Partial<InfraRecord>;
    if (typeof r.at !== 'string' || typeof r.status !== 'number' || (typeof r.command !== 'string' && !Array.isArray(r.command))) return [];
    const words = typeof r.command === 'string' ? r.command.trim().split(/\s+/) : r.command.map(String);
    return [{ ...(r as InfraRecord), words }];
  });
}

/**
 * 止まっている container の注（t-5x4n）: この project の infra.jsonl で、その container を名指した最後の起こす・止める手が止める手（container stop・kill）なら、止めた時刻とメンバーを添える。
 * 記録が無い・最後が起こす手なら、手入れで止めた物ではないので注を出さない（PC の再起動の後などに、全てに注が付いて、まとめて起こすのをためらわせないため）。
 * 読むのはこの project の状態の folder の記録だけ（ほかの project のメンバーが止めた物には付かない。docs の運用に書いた。review-1 の指摘 4）。
 */
export function stoppedNote(ctx: Pick<Context, 'state'>, name: string): string | undefined {
  const last = infraRecords(ctx)
    .filter(l => l.status === 0 && basename(l.words[0] ?? '') === 'container' && LIFECYCLE.has(l.words[1] ?? '') && l.words.slice(2).includes(name))
    .at(-1);
  if (last === undefined || !STOPS.has(last.words[1] ?? '')) return undefined;
  const who = last.role !== undefined && Object.hasOwn(ROLES, last.role) ? `${ROLES[last.role as keyof typeof ROLES].label} メンバー` : 'HUMAN か TPM メンバー';
  return `${shortTime(last.at)} に ${who}が止めた（手入れかもしれない。TPM メンバーに聞いてから起こすのがよい）`;
}

const exec = (ctx: Pick<Context, 'exec'>, args: string[], options?: ExecOptions) => ctx.exec('container', args, options);
const notFound = (stderr: string): boolean => /not found/i.test(stderr);

/** container を見る（読むだけ）。address は host から見える番地（動いていなければ無い）。timeout（ミリ秒）を渡せば、答えない inspect を切って「読めない」にする。 */
export function inspectContainer(ctx: Pick<Context, 'exec'>, name: string, timeout?: number): Probe<{ running: boolean, state: string, reference: string, env: string[], mounts?: NonNullable<Running['mounts']>, address?: string }> {
  const r = exec(ctx, ['inspect', name], timeout === undefined ? undefined : { timeout });
  if (r.status !== 0) return notFound(r.stderr) ? { kind: 'missing' } : { kind: 'unreadable', why: `container inspect ${name}: ${(r.stderr || r.stdout).trim()}` };
  try {
    const [first] = JSON.parse(r.stdout) as Array<{ status?: { state?: string, networks?: Array<{ ipv4Address?: string }> }, configuration?: { image?: { reference?: string }, initProcess?: { environment?: unknown }, mounts?: unknown } }>;
    const state = first?.status?.state;
    if (typeof state !== 'string') return { kind: 'unreadable', why: `container inspect ${name} の出力に status.state が無い` };
    const env = first?.configuration?.initProcess?.environment;
    // 番地は `192.168.66.18/24` の形で出る。
    const address = first?.status?.networks?.[0]?.ipv4Address?.split('/')[0];
    // mount はバージョンを上げる 1 行が写す（local-62）。欄が配列でなければ読めないとして出さない（mount が無いとは読まない）。
    const mounts = first?.configuration?.mounts;
    return {
      kind: 'ok',
      value: {
        running: state === 'running',
        state,
        reference: first?.configuration?.image?.reference ?? '',
        env: Array.isArray(env) ? env.filter((e): e is string => typeof e === 'string') : [],
        ...(Array.isArray(mounts) ? { mounts: mounts.map(mountOf) } : {}),
        ...(address === undefined ? {} : { address }),
      },
    };
  }
  catch {
    return { kind: 'unreadable', why: `container inspect ${name} の出力が JSON でない` };
  }
}

/** inspect の mount 1 つ（行き先と `-v` の値。写せなければ値は無い）。 */
function mountOf(m: unknown): NonNullable<Running['mounts']>[number] {
  const flag = mountFlag(m);
  if (flag.kind === 'ok') return { destination: flag.destination, value: flag.value };
  return flag.destination === undefined ? {} : { destination: flag.destination };
}

/**
 * container の名（.box）を引く DNS の番地（Apple Container の既定の network の gateway）を見る（読むだけ）。
 * container system を起こし直すと替わるので、決め打ちせず、使う時に引く（t-6kws）。
 */
export function dnsAddress(ctx: Pick<Context, 'exec'>): Read<string> {
  const r = exec(ctx, ['network', 'inspect', 'default']);
  if (r.status !== 0) return { kind: 'unreadable', why: `container network inspect default: ${(r.stderr || r.stdout).trim()}` };
  try {
    const [first] = JSON.parse(r.stdout) as Array<{ status?: { ipv4Gateway?: unknown } }>;
    const gateway = first?.status?.ipv4Gateway;
    if (typeof gateway === 'string' && isIPv4(gateway)) return { kind: 'ok', value: gateway };
    return { kind: 'unreadable', why: 'container network inspect default の出力に status.ipv4Gateway（IPv4 の番地）が無い' };
  }
  catch {
    return { kind: 'unreadable', why: 'container network inspect default の出力が JSON の配列でない' };
  }
}

/** image のバージョン（label の org.opencontainers.image.version）と既定の環境変数を見る（読むだけ。読めなければ undefined）。 */
export function inspectImage(ctx: Pick<Context, 'exec'>, reference: string): { version?: string, env?: string[], defaults?: ImageDefaults } {
  if (reference === '') return {};
  const r = exec(ctx, ['image', 'inspect', reference]);
  if (r.status !== 0) return {};
  try {
    const [first] = JSON.parse(r.stdout) as Array<{ variants?: Array<{ config?: { architecture?: string, config?: { Env?: unknown, Labels?: Record<string, unknown>, Entrypoint?: unknown, Cmd?: unknown, User?: unknown, WorkingDir?: unknown } } }> }>;
    // variants は platform ごとに並ぶ。この platform の物を選び、無ければ config の有る最初の物（review-1 の指摘 6）。
    const variants = (first?.variants ?? []).filter(v => v.config?.config !== undefined);
    const arch = process.arch === 'x64' ? 'amd64' : process.arch;
    const config = (variants.find(v => v.config?.architecture === arch) ?? variants[0])?.config?.config;
    const label = config?.Labels?.['org.opencontainers.image.version'];
    const strings = (v: unknown): string[] | undefined => v === undefined || v === null ? [] : Array.isArray(v) && v.every(x => typeof x === 'string') ? v : undefined;
    const env = Array.isArray(config?.Env) ? config.Env.filter((e): e is string => typeof e === 'string') : undefined;
    // 段 9 の 1 行（t-vrwz）が、起こす手と env を image の既定と比べる。どれかの形が読めなければ出さない（1 行を組まない）。
    const entrypoint = strings(config?.Entrypoint);
    const cmd = strings(config?.Cmd);
    const user = config?.User ?? '';
    const workingDir = config?.WorkingDir ?? '';
    const defaults = env !== undefined && entrypoint !== undefined && cmd !== undefined && typeof user === 'string' && typeof workingDir === 'string' ? { env, entrypoint, cmd, user, workingDir } : undefined;
    return {
      ...(typeof label === 'string' && label !== '' ? { version: label.startsWith('v') ? label : `v${label}` } : {}),
      ...(env === undefined ? {} : { env }),
      ...(defaults === undefined ? {} : { defaults }),
    };
  }
  catch {
    return {};
  }
}

/** volume を見る（読むだけ）。 */
function inspectVolume(ctx: Pick<Context, 'exec'>, name: string): Probe<true> {
  const r = exec(ctx, ['volume', 'inspect', name]);
  if (r.status === 0) return { kind: 'ok', value: true };
  return notFound(r.stderr) ? { kind: 'missing' } : { kind: 'unreadable', why: `container volume inspect ${name}: ${(r.stderr || r.stdout).trim()}` };
}

/** 段 2〜8 の物（段 10 の確かめが、どれが動いているかを見るのに使う名。dns は DNS の domain box）。 */
type CoreKey = 'dns' | 'castlist' | 'nats' | 'artifact-shelf' | 'message-records' | typeof BOARD.name | 'local-issues';
const CORE_LABEL: Record<CoreKey, string> = { 'dns': 'DNS の domain box', 'castlist': 'castlist', 'nats': 'NATS', 'artifact-shelf': 'artifact-shelf', 'message-records': 'message-records', [BOARD.name]: BOARD.name, 'local-issues': 'local-issues' };

/** container 1 つの作り方。 */
interface Service {
  key: CoreKey
  title: string
  name: string
  /** 前の名（在れば「在る」と読む。#3）。 */
  legacy?: string
  volume?: string
  pinned: PinnedName
  /** infra.jsonl に残す環境の名（castlist は HUMAN の物なので残さない）。 */
  env?: string
  /** 作る前に見ること（NATS の設定の在り処）。 */
  precheck?: () => string | undefined
  run: () => string[]
  /** roster が設定から値を決めて渡す -e の名（castlist の castlist-frame）。バージョンを上げる手順は、この -e を今の container の値に替えない。 */
  given?: string[]
  /** 写しを取る口の頭（/api/backup を持つ物）。 */
  base?: string
}

function serviceRow(ctx: Context, s: Service): Row {
  const row: Row = { title: s.title, state: '', actions: [], notes: [] };
  // バージョンが違えば、上げる物を控える（注の字は、上げる順が決まってから survey が差し込む。t-q6sq）。
  const versionNote = (name: string, reference: string, env: string[], mounts: Running['mounts'], stopped: boolean): void => {
    if (sameImage(ctx.root, s.pinned, reference)) return;
    const image = inspectImage(ctx, reference);
    const version = tagVersion(reference) ?? image.version;
    const pinned = readPinned(ctx.root, s.pinned).version;
    // バージョンの file より新しいバージョンで動いている時は、下げる手順を出さない（移行の当たった volume を古いバージョンで開くと起きない。review-1 の指摘 2）。
    if (version !== undefined && compare(version, pinned) > 0) {
      row.notes.push(`今のバージョン ${version} が、roster のバージョンの file（${pinned}）より新しい。roster の checkout が古い（roster を pull して、もう 1 度 roster setup --check）。下げる手順は出さない`);
      return;
    }
    const running: Running = { name, reference, env, stopped, ...(version === undefined ? {} : { version }), ...(image.env === undefined ? {} : { imageEnv: image.env }), ...(mounts === undefined ? {} : { mounts }) };
    row.upgrade = { target: { pinned: s.pinned, name: s.name, running, run: s.run(), ...(s.given === undefined ? {} : { given: s.given }), ...(s.base === undefined ? {} : { base: s.base }) }, at: row.notes.length };
  };
  const started = (name: string, running: boolean, reference: string, env: string[], mounts: Running['mounts'], legacy: boolean): Row => {
    if (legacy) {
      row.legacy = name;
      row.notes.push(`前の名 ${name} で動かしている。次にバージョンを上げる時に、名を ${s.name} にして起こし直す`);
    }
    versionNote(name, reference, env, mounts, !running);
    if (running) {
      row.state = '在る（動いている）';
      return row;
    }
    row.state = '止まっている（起こす）';
    row.actions.push({ argv: ['container', 'start', name], env: s.env });
    const stopped = s.env === undefined ? undefined : stoppedNote(ctx, name);
    if (stopped !== undefined) {
      row.notes.push(stopped);
      row.held = true;
    }
    return row;
  };
  const main = inspectContainer(ctx, s.name);
  if (main.kind === 'unreadable') return { ...row, state: '読めない', blocked: main.why };
  if (main.kind === 'ok') return started(s.name, main.value.running, main.value.reference, main.value.env, main.value.mounts, false);
  if (s.legacy !== undefined) {
    const old = inspectContainer(ctx, s.legacy);
    if (old.kind === 'unreadable') return { ...row, state: '読めない', blocked: old.why };
    if (old.kind === 'ok') return started(s.legacy, old.value.running, old.value.reference, old.value.env, old.value.mounts, true);
  }
  row.state = '無い（作る）';
  const why = s.precheck?.();
  if (why !== undefined) return { ...row, blocked: why };
  if (s.volume !== undefined) {
    const v = inspectVolume(ctx, s.volume);
    if (v.kind === 'unreadable') return { ...row, state: '読めない', blocked: v.why };
    if (v.kind === 'missing') row.actions.push({ argv: ['container', 'volume', 'create', s.volume], env: s.env });
  }
  row.actions.push({ argv: s.run(), env: s.env });
  return row;
}

/** roster の repo が git の worktree か（.git が file）。 */
const isWorktree = (root: string): boolean => {
  try {
    return statSync(join(root, '.git')).isFile();
  }
  catch {
    return false;
  }
};

/**
 * 段 3〜8 の container を作って起こす命令の語。運用の docs の「起こす」と同じ形（docs の 1 行と同じかは、試験 setup.test.ts が docs の字を読んで当てる）。
 * castlist は castlist.ts の castlistRunArgs（roster castlist upgrade と同じ在り処）。
 */
export function serviceRuns(ctx: Pick<Context, 'root' | 'now' | 'config' | 'project'>, url: string): Record<'castlist' | 'nats' | 'artifact-shelf' | 'message-records' | typeof BOARD.name | 'local-issues', string[]> {
  return {
    'castlist': castlistRunArgs(ctx, url),
    'nats': ['container', 'run', '-d', '--name', 'roster-nats', '-p', '127.0.0.1:4222:4222', '-v', 'roster-nats-data:/data', '-v', `${join(ctx.root, 'nats')}:/etc/nats:ro`, pinnedImage(ctx.root, 'nats'), '-c', '/etc/nats/nats-server.conf'],
    'artifact-shelf': ['container', 'run', '-d', '--name', 'artifact-shelf.box', ...SHELF_PORTS.flatMap(p => ['-p', `127.0.0.1:${p}:8080`]), '-v', 'artifact-shelf-data-v1:/data', '-m', '200M', '-c', '1', '-e', `ARTIFACT_SHELF_CASTLIST_URL=http://${CASTLIST_CONTAINER}:8080`, pinnedImage(ctx.root, 'artifact-shelf')],
    'message-records': ['container', 'run', '-d', '--name', MESSAGE_RECORDS_CONTAINER, '-p', `127.0.0.1:${MESSAGE_RECORDS_PORT}:8080`, '-v', `${MESSAGE_RECORDS_VOLUME}:/data`, '-m', '200M', '-c', '1', '-e', `MESSAGE_RECORDS_CASTLIST_URL=http://${CASTLIST_CONTAINER}:8080`, pinnedImage(ctx.root, 'message-records')],
    [BOARD.name]: boardRun(ctx, BOARD),
    // ローカルの課題（local-27）。-e LOCAL_ISSUES_ALLOWED_OWNERS は付けない: 一覧の行がまだ無い時に、その名が初めの値として入り、HUMAN の
    // roster task allow-owners を通らずに、当てずに出す owner になる（別の機械で見つかった。一覧は HUMAN が後で allow-owners で入れる。空なら、どの repo へ出す字も当てる）。
    'local-issues': ['container', 'run', '-d', '--name', LOCAL_ISSUES_CONTAINER, '-p', `127.0.0.1:${LOCAL_ISSUES_PORT}:8080`, '-v', `${LOCAL_ISSUES_VOLUME}:/data`, '-m', '200M', '-c', '1', pinnedImage(ctx.root, 'local-issues')],
  };
}

/** ローカルの課題の container・volume・host の口（local-issues の docs の「初めて起こす」と同じ）。 */
const LOCAL_ISSUES_CONTAINER = 'local-issues.box';
const LOCAL_ISSUES_VOLUME = 'local-issues-data-v1';
const LOCAL_ISSUES_PORT = 8811;
const LOCAL_ISSUES_TITLE = '8. local-issues（ローカルの課題）';

/**
 * 上の帯から stopwatch-view（CI の待ちと長さの画面）を開く link の頭（lightboard 1.10.0 の `<頭>_STOPWATCH_VIEW_LINK_URL`。t-qfuc）。
 * heptascope（8804）・authzdesk（8805）の link は lightboard が既定の口を持ち、入れていない環境でもいつも出る。stopwatch-view だけは
 * lightboard が既定を持たず、渡さないと link が出ないので、ほかの link に揃えて、いつも stopwatch-view の口（8820）を渡す。
 * 作る 1 行に在るので、バージョンを上げる手順（upgrade-steps.ts の carryRun）も、今の container に無くてもこの値を足す。
 */
export const STOPWATCH_VIEW_LINK = 'http://127.0.0.1:8820';

/**
 * 上の帯から four-keys-view（開発の Four Keys の画面）を開く link の頭（lightboard 1.16.1 の `<頭>_FOUR_KEYS_VIEW_LINK_URL`。AI-114）。
 * stopwatch-view と同じく lightboard が既定を持たないので、いつも four-keys-view の口（8821）を渡す（STOPWATCH_VIEW_LINK と同じ訳）。
 * lightboard は知らない設定の名を読まないので、前のバージョンに渡しても害は無い。
 */
export const FOUR_KEYS_VIEW_LINK = 'http://127.0.0.1:8821';

/**
 * 上の帯と時系列の画面のセッションのパネルから token-usage-view（使用量の画面）を開く link の頭（lightboard 1.19.0 の `<頭>_TOKEN_USAGE_VIEW_LINK_URL`。AI-118）。
 * stopwatch-view・four-keys-view と同じく lightboard が既定を持たないので、いつも token-usage-view の口（8822）を渡す。
 * lightboard は知らない設定の名を読まないので、前のバージョンに渡しても害は無い。
 */
export const TOKEN_USAGE_VIEW_LINK = 'http://127.0.0.1:8822';

/**
 * 上の帯から local-issues-view（課題の結びを見る画面）を開く link の頭（lightboard 1.24.0 の `<頭>_LOCAL_ISSUES_VIEW_LINK_URL`。AI-121）。
 * token-usage-view と同じく lightboard が既定を持たないので、いつも local-issues-view の口（8823）を渡す。
 * lightboard は知らない設定の名を読まないので、前のバージョンに渡しても害は無い。
 */
export const LOCAL_ISSUES_VIEW_LINK = 'http://127.0.0.1:8823';

/**
 * 上の帯から machine-metrics-view（計算機の負荷の数の画面）を開く link の頭（lightboard 1.31.1 の `<頭>_MACHINE_METRICS_VIEW_LINK_URL`。t-ga44）。
 * local-issues-view と同じく lightboard が既定を持たないので、いつも machine-metrics-view の口（8824）を渡す。
 * lightboard は知らない設定の名を読まないので、前のバージョンに渡しても害は無い。
 */
export const MACHINE_METRICS_VIEW_LINK = 'http://127.0.0.1:8824';

/**
 * 上の帯から resource-scheduler-view（CPU の割り当ての画面）を開く link の頭（lightboard 1.38.0 の `<頭>_RESOURCE_SCHEDULER_VIEW_LINK_URL`。AI-138）。
 * machine-metrics-view と同じく lightboard が既定を持たないので、いつも resource-scheduler-view の口（8825）を渡す。
 * lightboard は知らない設定の名を読まないので、前のバージョンに渡しても害は無い。
 */
export const RESOURCE_SCHEDULER_VIEW_LINK = 'http://127.0.0.1:8825';

/**
 * 上の帯から glossary-view（用語集の画面）を開く link の頭（lightboard 1.40.0 の `<頭>_GLOSSARY_VIEW_LINK_URL`。GLOSSARY-3）。
 * resource-scheduler-view と同じく lightboard が既定を持たないので、いつも glossary-view の口（8826）を渡す。
 * lightboard は知らない設定の名を読まないので、前のバージョンに渡しても害は無い。
 */
export const GLOSSARY_VIEW_LINK = 'http://127.0.0.1:8826';

/**
 * 画面の組織の段の上に立つ project の folder の名（lightboard の `<頭>_DIRECTOR_PROJECT`）。組織の名（設定の欄 org が真の project の folder の名。
 * roster setup は HUMAN の terminal で打つので、周りの project は組織の project になる。t-wr54）。班の設定から打った時は、その欄 director（組織の名）。
 * どちらも無ければ undefined（渡さない。lightboard は組織の段を描かないだけ）。lightboard は folder の最後の段で project を名指すので、folder の名をそのまま渡す。
 */
export function directorProject(ctx: Pick<Context, 'config' | 'project'>): string | undefined {
  if (ctx.config.director !== undefined) return ctx.config.director;
  return ctx.config.org === true ? basename(ctx.project) : undefined;
}

/**
 * 画面のサーバー（段 7）を作る 1 行。名・口・環境変数の頭は board.ts の表の行（段 7 は BOARD）、渡す値は設定の board（t-5f7p）。
 * 返事の先を付け始めた時刻は、設定に無ければ作る時刻（新しい環境には前の頼みが無いので、作る時刻でよい。plan-4 の気になる所）。
 * 任意の聞く先（actions-stopwatch）は、設定に書いた物だけを渡す。four-keys の聞く先（設定の board の four-keys-url）は渡さない
 * （lightboard 1.17.0 で Four Keys の画面を four-keys-view に移し、設定を読まなくなった。AI-114。欄が在る時の注は boardNotes）。
 * 上の帯の stopwatch-view・four-keys-view・token-usage-view・local-issues-view・machine-metrics-view・resource-scheduler-view・glossary-view の link の頭は、いつも渡す（STOPWATCH_VIEW_LINK・FOUR_KEYS_VIEW_LINK・TOKEN_USAGE_VIEW_LINK・LOCAL_ISSUES_VIEW_LINK・MACHINE_METRICS_VIEW_LINK・RESOURCE_SCHEDULER_VIEW_LINK・GLOSSARY_VIEW_LINK）。
 * 組織の段の上に立つ project（lightboard 1.13.0 の `<頭>_DIRECTOR_PROJECT`。t-pdu8）は、引ける時だけ渡す（directorProject）。
 * 看板のモデル（設定の board の sign-model-file。lightboard 1.36.0 から）は、作る時に file が在る時だけ、file の在る folder を読むだけで mount し、
 * 中の file の path を `<頭>_SIGN_MODEL_FILE` で渡す（無い folder の -v では container ごと起きないため。無い時の注は boardNotes。folder を見せるのは
 * 前の GitHub の mark と同じ形で、file 1 つの mount は確かめていないため）。バージョンを上げる時も、この 1 行で作り直すので mount は落ちず（carryRun は、1 行に同じ
 * 行き先が在る今の mount を写さない）、-e は設定の値のまま（段 7 の given）。渡さなくなった時に今の container の -e と mount が写らないよう、
 * LIGHTBOARD_RETIRED と LIGHTBOARD_RETIRED_MOUNTS に入れてある。前の GitHub の mark の folder（github-mark-dir。t-c53r）は、lightboard 1.36.0 で
 * 紋の看板を外したので渡さない（欄が在る時の注は boardNotes）。
 * スキンの folder（設定の board の skins-dir。lightboard 1.36.0 から）も同じ形: 作る時に folder が在る時だけ、読むだけで mount し、中の path を
 * `<頭>_SKINS_DIR` で渡す。無い時の注・バージョンを上げる時の given・写さない -e と mount も、看板のモデルと同じ。
 */
export function boardRun(ctx: Pick<Context, 'root' | 'now' | 'config' | 'project'>, board: Board): string[] {
  const env = (name: string, value: string): string[] => ['-e', `${board.envPrefix}_${name}=${value}`];
  const set = ctx.config.board ?? {};
  const director = directorProject(ctx);
  const upstream = [
    ...env('CASTLIST_URL', `http://${CASTLIST_CONTAINER}:8080`),
    ...env('ARTIFACT_SHELF_URL', 'http://artifact-shelf.box:8080'),
    ...env('MESSAGE_RECORDS_URL', `http://${MESSAGE_RECORDS_CONTAINER}:8080`),
    ...(set.actionsStopwatchUrl === undefined ? [] : env('ACTIONS_STOPWATCH_URL', set.actionsStopwatchUrl)),
    ...env('STOPWATCH_VIEW_LINK_URL', STOPWATCH_VIEW_LINK),
    ...env('FOUR_KEYS_VIEW_LINK_URL', FOUR_KEYS_VIEW_LINK),
    ...env('TOKEN_USAGE_VIEW_LINK_URL', TOKEN_USAGE_VIEW_LINK),
    ...env('LOCAL_ISSUES_VIEW_LINK_URL', LOCAL_ISSUES_VIEW_LINK),
    ...env('MACHINE_METRICS_VIEW_LINK_URL', MACHINE_METRICS_VIEW_LINK),
    ...env('RESOURCE_SCHEDULER_VIEW_LINK_URL', RESOURCE_SCHEDULER_VIEW_LINK),
    ...env('GLOSSARY_VIEW_LINK_URL', GLOSSARY_VIEW_LINK),
    ...env('EXCHANGES_SINCE', set.exchangesSince ?? ctx.now().toISOString().replace(/\.\d+Z$/, 'Z')),
    ...(director === undefined ? [] : env('DIRECTOR_PROJECT', director)),
  ];
  const file = set.signModelFile;
  const sign = file === undefined || !signModelReady(file) ? [] : ['-v', `${dirname(file)}:${SIGN_MOUNT}:ro`, ...env('SIGN_MODEL_FILE', `${SIGN_MOUNT}/${basename(file)}`)];
  const dir = set.skinsDir;
  const skins = dir === undefined || !skinsReady(dir) ? [] : ['-v', `${dir}:${SKINS_MOUNT}:ro`, ...env('SKINS_DIR', SKINS_MOUNT)];
  return ['container', 'run', '-d', '--name', board.name, '-p', `127.0.0.1:${board.port}:8080`, '-m', '200M', '-c', '1', ...upstream, ...sign, ...skins, pinnedImage(ctx.root, board.name)];
}

/** 作る 1 行が設定から渡す -e の名（段 7 の given。バージョンを上げる時に今の container の値に替えない。file の名を替えた後も、-v と -e が同じ file を指すように）。 */
export const boardGiven = (board: Board): string[] => [`${board.envPrefix}_SIGN_MODEL_FILE`, `${board.envPrefix}_SKINS_DIR`];

/** 設定の sign-model-file が、在る普通の file か（まだ置いていない file の folder も渡さない）。 */
function signModelReady(file: string): boolean {
  return statSync(file, { throwIfNoEntry: false })?.isFile() === true;
}

/** 設定の skins-dir が、在る folder か（無い folder の -v では container ごと起きない）。 */
function skinsReady(dir: string): boolean {
  return statSync(dir, { throwIfNoEntry: false })?.isDirectory() === true;
}

/**
 * 段 7 の行に足す、設定の board の注。four-keys-url（lightboard 1.17.0 から。AI-114）と github-mark-dir（lightboard 1.36.0 から）は、読んで受けるが渡さない
 * 古い欄。欄を誤りにしないのは、設定と roster のバージョンを揃えて替える順の縛りを作らず、戻しも易しくするため。sign-model-file は file が、skins-dir は folder が
 * 無い時に注を出す。
 */
export function boardNotes(config: Pick<Context['config'], 'board'>): string[] {
  const file = config.board?.signModelFile;
  const skins = config.board?.skinsDir;
  return [
    ...(config.board?.fourKeysUrl === undefined ? [] : ['設定の board の four-keys-url は古い欄（lightboard 1.17.0 から渡さない。Four Keys の画面は four-keys-view に移した）。設定から消してよい']),
    ...(config.board?.githubMarkDir === undefined ? [] : ['設定の board の github-mark-dir は古い欄（lightboard 1.36.0 から渡さない。紋の看板を外し、看板の所には sign-model-file のモデルを出す）。設定から消してよい']),
    ...(file === undefined || signModelReady(file) ? [] : [`設定の board の sign-model-file の file（${file}）が無いので、看板のモデルを渡さない（現況の図に看板のモデルを描かない）。file を置き、画面のサーバーを作り直すと渡す`]),
    ...(skins === undefined || skinsReady(skins) ? [] : [`設定の board の skins-dir の folder（${skins}）が無いので、スキンを渡さない（設定の画面のスキンは「標準」だけ）。folder を置き、画面のサーバーを作り直すと渡す`]),
  ];
}

/** 設定が宣言した、起こし直す container の環境 1 つ（段 9。t-cqm7）。 */
interface Declared {
  /** 環境の名と、宣言した設定（envLabel の字）。 */
  env: string
  label: string
  /** 起こす順の container の名。 */
  names: string[]
  healthz?: string
  healthzSeconds?: number
  /** 受け付けるのを待つ物（container の名 → 見方）。 */
  ready: Record<string, ReadyProbe>
  version?: DeclaredVersion
  /** 段 9 で起こさない名の注（ほかの段か前の環境が見る名・守りの外の名）。 */
  skipped: string[]
  /** 守りの外の名がある（無い物と同じく、その環境は起こさない。review-10 の指摘 1）。 */
  outside: boolean
  /** 無い container がある（setup は作らず、起こさず、確かめもしない）。 */
  absent: boolean
  /** 止まっている物がある（--check は起こさないので、段 10 で確かめない。t-53kq）。 */
  waiting?: boolean
}

/**
 * project の設定が集めた infra の宣言のうち、start を持つ環境（環境の名の順）。
 * 段 3〜8 と前の環境が見る名は除く（2 度起こさない。review-2 の提案 4）。
 * 起こす手が guard でその環境に当たらない名（守りの外）も除く。当て方は guard が止める時と同じ touched で見る（review-2 の提案 3・review-6 の指摘 2）。
 */
function declaredEnvs(infra: Record<string, InfraEnv>, taken: Map<string, string>): Array<Omit<Declared, 'absent'>> {
  const seen = new Map(taken);
  return Object.entries(infra)
    .filter(([, e]) => e.start !== undefined && e.start.length > 0)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([env, e]) => {
      const label = envLabel(env, e);
      const names: string[] = [];
      const skipped: string[] = [];
      let outside = false;
      for (const name of e.start ?? []) {
        const where = seen.get(name);
        // 照らす字は、打つ argv を shellQuote でつないだ物（打つ物と照らす物をずらさない。review-7 の指摘 3）。
        if (where !== undefined) skipped.push(`${name} は ${where} で見るので、ここでは起こさない`);
        else if (!touched(['container', 'start', name].map(shellQuote).join(' '), { [env]: e }).includes(env)) {
          skipped.push(`${name} は宣言の match の守りの外。match に起こす項を書く（宣言: ${label}）`);
          outside = true;
        }
        else {
          names.push(name);
          seen.set(name, `環境 ${env}`);
        }
      }
      return { env, label, names, skipped, outside, ready: e.ready ?? {}, ...(e.healthz === undefined ? {} : { healthz: e.healthz }), ...(e.healthzSeconds === undefined ? {} : { healthzSeconds: e.healthzSeconds }), ...(e.version === undefined ? {} : { version: e.version }) };
    });
}

/**
 * 宣言の行（一覧の頭）:
 * - clone の守り（local-27）: 集めた clone の宣言のうち、組織の守りに足りない物を「⚠ 守りが効いていない宣言」の行に、clone と環境ごとに出す。
 *   clean な既定の branch の clone の物は、y で守りの欄だけを足す（運びの欄は書かない）。そうでない clone の物は書かずに ⚠ だけ。
 * - 基盤の守りの宣言（local-13 の段 4）: setup が作る container（SETUP_INFRA）の守りの宣言が、組織の設定（1 班の形なら project の設定）に
 *   無ければ、y で作る手の前に書く（足すだけ。roster infra adopt と同じ道で、記録の行と書く前の控えが残る）。
 */
function declarationRow(ctx: Context): Row[] {
  const missing = missingSharedInfra(ctx);
  // 組織を決められない時（状態の folder が組織・project の物でない）は、行を出さない（書かない側に倒す。--check を打つメンバーの $ROSTER_STATE など）。
  if (missing === undefined) return [];
  const rows: Row[] = [];
  // 画面の宣言の行で書く名（無い名と start の無い名。local-113）。
  const screens = missingScreenInfra(ctx)?.names ?? [];
  // 基盤の名と画面の名のうち、同梱の元から書く物は、clone の差に数えない（2 度書かない。local-113 の review-1 の指摘 3）。
  const gaps = cloneGaps(ctx, [...missing.names, ...screens]);
  if (gaps.length > 0) {
    const writable = gaps.filter(g => g.unclean === undefined);
    const left = gaps.filter(g => g.unclean !== undefined).reduce((n, g) => n + g.count, 0);
    const count = gaps.reduce((n, g) => n + g.count, 0);
    const notes = gaps.map((g) => {
      const what = [...g.envs.map(e => `${e.name}（match ${e.match} 項${e.guard === undefined ? '' : `・手続き ${e.guard}`}）`), ...g.mcp.map(m => `mcp.${m.name}（deny・protect ${m.count} 項）`)].join('・');
      return `${g.dir}: ${what}${g.unclean === undefined ? '' : `。書かない: ${g.unclean}（clone を既定の branch の clean な形にしてから、もう 1 度 roster setup）`}`;
    });
    if (writable.length > 0) notes.push('書くのは守りの欄だけ（match・手続き・持ち主と mcp の deny・protect。足すだけで、手続きは厳しい方）。運びの欄（start・healthz・ready・version）は書かない。clone ごとに、roster infra adopt と同じ記録の行と書く前の控えが残る');
    rows.push({ title: CLONE_TITLE, state: `${count} 件（clone の設定にだけ在り、${missing.files.config} に無い。roster は clone の infra を守りに読まない）`, actions: [], notes, ...(writable.length === 0 ? {} : { cloneGuards: writable }), ...(left === 0 ? {} : { cloneLeft: left }) });
  }
  if (missing.names.length > 0) rows.push({ title: '宣言. 基盤の container の守り（組織の設定）', state: `無い名を書く（${missing.files.config}）: ${missing.names.join('・')}`, actions: [], notes: ['書くのは無い名だけ（roster infra adopt と同じ道で、記録の行と書く前の控えが残る。元は roster の repo の設定と cli/shared-infra.jsonc）'], declare: missing.names });
  if (screens.length > 0) rows.push({ title: SCREEN_TITLE, state: `無い名と start の無い名を書く（${missing.files.config}）: ${screens.join('・')}`, actions: [], notes: ['書くのは、組織の設定に無い名と、名は在るが start の無い名だけ（start の在る名は替えない）。守りの欄は足すだけで、起動の設定の欄（start・healthz・version）は同梱の物。roster infra adopt と同じ道で、記録の行と書く前の控えが残る。元は cli/screen-infra.jsonc', 'setup は画面を作らない。無い画面は段 9 に作る手順の URL と一緒に出る', 'clone の宣言が同梱の物より多く持つ守りは、書いた後の一覧に「⚠ 守りが効いていない宣言」で出る'], screens });
  return rows;
}

/**
 * four-keys の URL があるのに、送る環境を名指していない時の注（--check の終わりの文。止めない。local-27 の段 B）。
 */
function fourKeysNote(ctx: Pick<Context, 'env' | 'config'>): string[] {
  if (fourKeysUrl(ctx) === undefined || (ctx.config.fourKeysEnvs ?? []).length > 0) return [];
  return [`注: four-keys の URL はあるが、送る環境を名指していないので、起こし直しを送らない（${ctx.config.sources[0]?.file ?? '.claude/roles/config.jsonc'} の four-keys を { "url": …, "envs": [ … ] } の形にする）`];
}

/**
 * 宣言の行の終わりの文（local-27）: 書かなかった（N・--check・書けない clone）守りの ⚠ と、運びの欄を取り込んでいない環境。
 * wrote は、この回で clone の守りを書いたか。
 */
function cloneNote(ctx: Context, rows: Row[], wrote: boolean): string[] {
  const r = rows.find(r => r.title === CLONE_TITLE);
  const pending = r === undefined || wrote ? 0 : (r.cloneGuards ?? []).reduce((n, g) => n + g.count, 0);
  const left = pending + (r?.cloneLeft ?? 0);
  // 組織を決められない時（宣言の行を出さない時）は出さない（declarationRow と同じ）。setup が作る名は除く。
  const run = missingSharedInfra(ctx) === undefined ? [] : runGaps(ctx, [...SETUP_INFRA, ...SCREEN_INFRA]);
  return [
    ...(left === 0 ? [] : [`⚠ 守りが効いていない宣言: ${left} 件（上の「⚠ 守りが効いていない宣言」の注。${pending === 0 ? '' : 'y で書く。'}${(r?.cloneLeft ?? 0) === 0 ? '' : '書かない clone の物は、clone を直してから roster setup か、持ち主の DevOps Engineer メンバーが roster infra adopt で取り込む'}）`]),
    ...(run.length === 0 ? [] : [`起動の設定（start・healthz・ready・version）をまだ取り込んでいない環境: ${run.join('・')}（段 9 では起動しない。roster が起きた後に、持ち主の DevOps Engineer メンバーが roster infra adopt で取り込む）`]),
  ];
}

/** 段 3〜8 の container の名（前の名も）→ 見る段（2 度起こさない。review-2 の提案 4）。 */
function coreNames(services: Service[]): Map<string, string> {
  const taken = new Map<string, string>();
  for (const s of services) {
    const stage = `段 ${s.title.split('.')[0] ?? ''}`;
    taken.set(s.name, stage);
    if (s.legacy !== undefined) taken.set(s.legacy, stage);
  }
  return taken;
}

/** 新しいバージョンの tag の形（rc などを除く。review-6 の指摘 6）。 */
const RELEASE_TAG = /^v\d+\.\d+\.\d+$/;

/** 最も新しい release の tag と、読んだ元（clone の folder か GitHub の owner/repo）。 */
interface LatestTag {
  tag: string
  /** clone なら folder の path、GitHub なら owner/repo。 */
  from: string
  github: boolean
}

/** tag の名の並びから、最も新しい release の tag。 */
const newestRelease = (names: string[]): string | undefined => names.filter(t => RELEASE_TAG.test(t)).sort(compare).at(-1);

/** GitHub の tag を読む上限（ミリ秒。setup --check を長く止めない）。 */
const GITHUB_TAGS_TIMEOUT_MS = 15_000;

/**
 * 最も新しい release の tag（local-13 の段 4）: 宣言した repo の clone（本体の checkout）が在ればその tag、読めなければ version.repo の GitHub の repo の tag
 * （git ls-remote。公開の repo なら認証は要らない）。どちらも読めなければ undefined（バージョンの注を出さずに飛ばす）。
 */
function latestTag(ctx: Context, v: DeclaredVersion): LatestTag | undefined {
  // 1 回の setup の中で、同じ元は 1 度だけ読む（declaredUpgrade と versionNoteOf が同じ環境で続けて呼ぶ。読めなかった答えも覚える。review-11 の提案 2）。
  const key = `${v.repo ?? ''}\u0000${v.github ?? ''}`;
  if (tagCache.has(key)) return tagCache.get(key);
  const found = readLatestTag(ctx, v);
  tagCache.set(key, found);
  return found;
}

/** latestTag の覚え（setup の始めに空にする）。 */
const tagCache = new Map<string, LatestTag | undefined>();

/** 元を読んで、最も新しい release の tag（latestTag の覚えの裏）。 */
function readLatestTag(ctx: Context, v: DeclaredVersion): LatestTag | undefined {
  if (v.repo !== undefined) {
    const tags = ctx.exec('git', ['-C', v.repo, 'tag', '--list', 'v*']);
    const tag = tags.status === 0 ? newestRelease(tags.stdout.split('\n').map(t => t.trim())) : undefined;
    if (tag !== undefined) return { tag, from: v.repo, github: false };
  }
  if (v.github === undefined) return undefined;
  const remote = ctx.exec('git', ['ls-remote', '--tags', '--refs', `https://github.com/${v.github}.git`, 'refs/tags/v*'], { timeout: GITHUB_TAGS_TIMEOUT_MS, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
  if (remote.status !== 0) return undefined;
  const tag = newestRelease(remote.stdout.split('\n').map(l => l.split('\t')[1]?.replace(/^refs\/tags\//, '') ?? ''));
  return tag === undefined ? undefined : { tag, from: v.github, github: true };
}

/** 動いているバージョンが、読んだ tag より新しい時の注（clone なら pull を勧め、GitHub なら repo の名を確かめる）。 */
const aheadNote = (name: string, running: string, latest: LatestTag): string => latest.github
  ? `${name}: 動いている ${running} が、GitHub（${latest.from}）の tag の最も新しいバージョン ${latest.tag} より新しい（宣言の version.repo が違う repo を指していないか見る）`
  : `${name}: 動いている ${running} が、repo（${latest.from}）の tag の最も新しいバージョン ${latest.tag} より新しい。repo の checkout が古い（git pull して、もう 1 度 roster setup --check）`;

/**
 * バージョンの注（t-cqm7）: 動いているバージョン（tag か image の label）と、宣言した repo の本体の checkout の最も新しい release の tag を比べる。
 * 注だけを出す（打つ手と終了コードは変えない。バージョンは上げない #3）。どちらかが読めなければ何も出さない。
 */
function versionNoteOf(ctx: Context, v: DeclaredVersion, reference: string): string | undefined {
  const running = tagVersion(reference) ?? inspectImage(ctx, reference).version;
  const found = latestTag(ctx, v);
  if (running === undefined || found === undefined) return undefined;
  const order = compare(running, found.tag);
  // tag は image より先に在る（release は tag の push で起きる）ので「通ってから」を添える（review-6 の指摘 4）。
  if (order < 0) return `${v.container}: 動いている ${running}、repo の新しいバージョン ${found.tag}（release の workflow が通ってから）。バージョンを上げる: ${v.docs}`;
  if (order > 0) return aheadNote(v.container, running, found);
  return undefined;
}

/** roster を動かす host の platform の architecture（container の platform の字）。 */
const hostArch = (): string => process.arch === 'x64' ? 'amd64' : process.arch;

/**
 * 段 9 の、名が 1 つの環境のバージョンを上げる 1 行（t-vrwz）。目当てのバージョン:
 * - container の名がバージョンの file を持つ名（PinnedName。heptascope・glossary-view）なら、その file のバージョンと digest（registry は読まない）。
 *   動いているバージョンが file より新しければ、1 行を出さず注だけ（下げる手順は出さない）。repo の tag が file より新しければ、file を先に上げる注。
 * - ほかは、宣言した repo の最も新しい release の tag と、registry のその tag の digest。バージョンの注が出る時だけ registry を読む。
 * 1 行は今の container の inspect から組み（declared-run.ts）、組めなければ訳（値は含まない）と頁の注を出す。
 * undefined は、上げる物が無い時（注も無い）。
 */
function declaredUpgrade(ctx: Context, d: Omit<Declared, 'absent'>, v: DeclaredVersion, reference: string): { notes: string[], target?: Target } | undefined {
  const name = v.container;
  const image = inspectImage(ctx, reference);
  const running = tagVersion(reference) ?? image.version;
  const found = latestTag(ctx, v);
  const latest = found?.tag;
  const notes: string[] = [];
  let target: { version: string, image: string } | undefined;
  if (isPinnedName(name)) {
    const pinned = readPinned(ctx.root, name);
    if (latest !== undefined && compare(latest, pinned.version) > 0) notes.push(`${name}: repo の新しいバージョン ${latest}。roster の留めはまだ ${pinned.version}（開発の docs の「${name} を上げる時」で roster の .${name}-version を上げてから）`);
    if (sameImage(ctx.root, name, reference)) return notes.length === 0 ? undefined : { notes };
    if (running !== undefined && compare(running, pinned.version) > 0) {
      notes.push(`${name}: roster の留め（${pinned.version}）より新しいバージョン ${running} で動いている。roster の留めを上げるのが先か見る。下げるなら運用の docs の ${name} の「戻す」を読む（下げる手順は出さない）`);
      return { notes };
    }
    target = { version: pinned.version, image: pinnedImage(ctx.root, name) };
  }
  else {
    if (running === undefined || found === undefined || latest === undefined) return undefined;
    const order = compare(running, latest);
    if (order > 0) return { notes: [aheadNote(name, running, found)] };
    if (order === 0) return undefined;
    const repo = imageRepo(reference);
    const read = tagDigest(repo, latest, ctx.exec, ctx.env);
    if (read.kind !== 'ok') {
      const why = read.kind === 'index' ? 'index（multi-arch）の digest は読めない' : read.kind === 'missing' ? 'registry にまだ無い（release の workflow が通ってから）' : `registry を読めない（${read.why}）`;
      return { notes: [`${name}: 動いている ${running}、repo の新しいバージョン ${latest}。バージョンを上げる 1 行は出さない（${repo}:${latest} の digest: ${why}）。バージョンを上げる: ${v.docs}`] };
    }
    target = { version: latest, image: `${repo}:${latest}@${read.digest}` };
  }
  const refused = (why: string[]): { notes: string[] } => ({ notes: [...notes, `${name}: 新しいバージョン ${target?.version ?? ''} が在るが、バージョンを上げる 1 行は出さない（${why.join('・')}）。バージョンを上げる: ${v.docs}`] });
  if (image.defaults === undefined) return refused(['image の既定（env・Entrypoint・Cmd・User・WorkingDir）が読めない']);
  const config = inspectConfiguration(ctx, name);
  if (config === undefined) return refused(['container の inspect が読めない']);
  const built = declaredRun(config.value, image.defaults, new Set(CARRY_ENV[imageRepo(reference)] ?? []), target.image, hostArch());
  if (built.kind === 'refused') return refused(built.why);
  const pinnedRecipe = isPinnedName(name) ? handRecipe(name) : undefined;
  const recipe = pinnedRecipe ?? declaredRecipe({ env: d.env, docs: v.docs, data: config.data, dns: name.endsWith('.box') });
  const runningState: Running = { name, reference, env: [], stopped: !config.running, ...(running === undefined ? {} : { version: running }) };
  return { notes, target: { name, running: runningState, run: built.argv, declared: { label: d.env, version: target.version, image: target.image, recipe } } };
}

/** 参照から tag と digest を除いた image の名。 */
function imageRepo(reference: string): string {
  const name = reference.split('@')[0] ?? '';
  const slash = name.lastIndexOf('/');
  const colon = name.lastIndexOf(':');
  return colon > slash ? name.slice(0, colon) : name;
}

/** container の inspect の configuration（1 行を組むため。読むだけ）と、動いているか・mount を持つか。 */
function inspectConfiguration(ctx: Pick<Context, 'exec'>, name: string): { value: unknown, running: boolean, data: boolean } | undefined {
  const r = exec(ctx, ['inspect', name]);
  if (r.status !== 0) return undefined;
  try {
    const [first] = JSON.parse(r.stdout) as Array<{ status?: { state?: unknown }, configuration?: { mounts?: unknown } }>;
    if (first?.configuration === undefined) return undefined;
    const mounts = first.configuration.mounts;
    // data は volume を持つ物（写しを取る）。bind（鍵の folder など）は host に在るので数えない。
    const volume = (m: unknown): boolean => typeof m === 'object' && m !== null && typeof (m as { type?: { volume?: unknown } }).type?.volume === 'object';
    return { value: first.configuration, running: first.status?.state === 'running', data: Array.isArray(mounts) && mounts.some(volume) };
  }
  catch {
    return undefined;
  }
}

/**
 * 段 9 の 1 行（環境 1 つ）: 止まっている物だけを、宣言の順に起こす。無い物があれば、その環境は起こさない（順に依る物を、欠けたまま起こさない）。
 * 作らない・バージョンを上げない（#3）。ready を書いた物は、受け付けるのを待ってから後ろの物を起こす（もう動いている物も待つ。t-gc23）。
 * ready を書かない物は待たない（落ちたら段 10 が知らせ、もう 1 度 setup。t-cqm7 の confirm-3 の項目 3）。
 */
function declaredRow(ctx: Context, d: Omit<Declared, 'absent'>): { row: Row, declared: Declared } {
  const row: Row = { title: `9. 設定が宣言した container（${d.env}）`, env: d.env, state: '', actions: [], notes: [...d.skipped] };
  // 守りの外の名が 1 つでもあれば、その環境は起こさない（順に依る物を、欠けたまま起こさない。無い物と同じ扱い。review-10 の指摘 1）。
  if (d.outside) {
    row.notes.push('守りの外の名があるので、この環境は起こさない');
    return { row: { ...row, state: '起こさない（守りの外の名がある）', outside: true }, declared: { ...d, absent: true } };
  }
  if (d.names.length === 0) return { row: { ...row, state: '起こす物が無い（上の注）' }, declared: { ...d, absent: true } };
  const seen: Array<{ name: string, running: boolean, reference: string }> = [];
  const missing: string[] = [];
  for (const name of d.names) {
    const p = inspectContainer(ctx, name);
    if (p.kind === 'unreadable') return { row: { ...row, state: '読めない', blocked: p.why }, declared: { ...d, absent: true } };
    if (p.kind === 'missing') missing.push(name);
    else seen.push({ name, running: p.value.running, reference: p.value.reference });
  }
  // バージョンの注（止まっている物も、inspect で image が分かるので比べる）。
  const versioned = d.version === undefined ? undefined : seen.find(x => x.name === d.version?.container);
  // 名が 1 つの環境は、バージョンを上げる 1 行を組む（t-vrwz）。組めなければ、訳と頁の注。名がいくつもある環境は、今までどおり注だけ。
  const up = versioned === undefined || d.version === undefined || d.names.length !== 1 ? undefined : declaredUpgrade(ctx, d, d.version, versioned.reference);
  if (up !== undefined) {
    row.notes.push(...up.notes);
    if (up.target !== undefined) row.upgrade = { target: up.target, at: row.notes.length };
  }
  else {
    const note = versioned === undefined || d.version === undefined ? undefined : versionNoteOf(ctx, d.version, versioned.reference);
    if (note !== undefined) row.notes.push(note);
  }
  if (missing.length > 0) {
    row.state = '無い（setup は作らない）';
    row.notes.push(d.version === undefined
      ? `無い: ${missing.join('・')}。宣言した repo の docs の「動かす」で作る（宣言: ${d.label}）。この環境は起こさない`
      : `無い: ${missing.join('・')}。作る手順: ${d.version.docs.replace(/#.*$/, '')}（宣言: ${d.label}）。この環境は起こさない`);
    row.notes.push('roster start の後に、DevOps Engineer メンバーが作る');
    row.absent = true;
    return { row, declared: { ...d, absent: true } };
  }
  const stopped = seen.filter(s => !s.running).map(s => s.name);
  if (stopped.length === 0) {
    row.state = '在る（動いている）';
    return { row, declared: { ...d, absent: false } };
  }
  // 名がいくつもある環境は、起こす名を状態に添える（--check は打つ行を出さないので、何が止まっているかをここで見せる。t-8xwt）。
  row.state = d.names.length > 1 ? `止まっている（起こす: ${stopped.join('・')}）` : '止まっている（起こす）';
  /** 前の物のうち、まだ待っていない物（1 度待った物は、後ろの手で繰り返さない）。 */
  let waits: Wait[] = [];
  for (const { name, running } of seen) {
    const probe = d.ready[name];
    const own = probe === undefined ? [] : [{ name, ...probe }];
    if (running) {
      waits.push(...own);
      continue;
    }
    row.actions.push({ argv: ['container', 'start', name], env: d.env, ...(waits.length === 0 ? {} : { after: waits }) });
    waits = own;
    const stoppedBy = stoppedNote(ctx, name);
    if (stoppedBy !== undefined) {
      row.notes.push(`${name}: ${stoppedBy}`);
      row.held = true;
    }
  }
  return { row, declared: { ...d, absent: false, waiting: true } };
}

/** 段の一覧を作る（読むだけ）。container system が止まっていれば、その先は起こしてから見る。 */
function survey(ctx: Context, url: string): { rows: Row[], deferred: boolean, legacy?: string[], steps?: string[], declared?: Declared[], waiting?: Map<CoreKey, string> } {
  const rows: Row[] = declarationRow(ctx);
  const version = exec(ctx, ['--version']);
  if (version.status !== 0) {
    rows.push({ title: '0. Apple Container', state: '無い', actions: [], notes: [], blocked: 'container の命令がない。Apple Container を入れてから（https://github.com/apple/container/releases の installer。管理者のパスワードを聞かれる）、もう 1 度 roster setup を実行する' });
    return { rows, deferred: false };
  }
  rows.push({ title: '0. Apple Container', state: `在る（${version.stdout.trim()}）`, actions: [], notes: [] });
  const status = exec(ctx, ['system', 'status']);
  if (!/^\s*status\s+running\s*$/m.test(status.stdout)) {
    rows.push({ title: '1. container system', state: '止まっている（起こす）', actions: [{ argv: ['container', 'system', 'start'], tty: true }], notes: ['初めての時は、kernel を入れるかを端末で聞かれることがある'] });
    return { rows, deferred: true };
  }
  rows.push({ title: '1. container system', state: '在る（動いている）', actions: [], notes: [] });
  const dns = exec(ctx, ['system', 'dns', 'list']);
  if (dns.status !== 0) {
    rows.push({ title: '2. DNS の domain box', state: '読めない', actions: [], notes: [], blocked: `container system dns list: ${(dns.stderr || dns.stdout).trim()}` });
    return { rows, deferred: false };
  }
  const domains = dns.stdout.split('\n').map(l => l.trim()).filter(l => l !== '' && l !== 'DOMAIN');
  /** 作る・起こす物（--check は打たないので、段 10 で確かめない。t-53kq）→ 今の様子。 */
  const waiting = new Map<CoreKey, string>();
  // box が無ければ、画面のサーバーの入口は container の名を引けない（入口を確かめない。review-1 の指摘 3）。
  if (!domains.includes('box')) waiting.set('dns', '無い');
  rows.push(domains.includes('box')
    ? { title: '2. DNS の domain box', state: '在る', actions: [], notes: [] }
    : { title: '2. DNS の domain box', state: '無い（作る）', actions: [{ argv: [...DNS_CREATE], tty: true }], notes: ['管理者のパスワードを聞く（この命令が sudo で打つのは、この 1 行だけ）'] });
  const runs = serviceRuns(ctx, url);
  // 前の名で動かしている container（新しい名 → 前の名）。前の名は DNS で引けないので、それに名でつなぐ物を作っても、つながらない（review-5 の指摘 2）。
  const legacy = new Map<string, string>();
  // 前の名のせいで後の段を作れない（roster が起きない）。バージョンを上げる手順の実行する人を HUMAN の素の手にする（local-27。ほかの止まりでは立てない）。
  let beforeRoster = false;
  const reaches = (...names: string[]) => (): string | undefined => {
    const found = names.find(n => legacy.has(n));
    if (found === undefined) return undefined;
    beforeRoster = true;
    return `この container は ${found} の名でつなぐが、今は前の名 ${legacy.get(found)} で動かしている（前の名は DNS で引けない）ので、作ってもつながらない。先に下の「バージョンを上げる手順」で ${legacy.get(found)} を ${found} の名で起動し直してから（roster がまだ起きないので、実行するのは HUMAN。Claude Code の外の terminal で）、もう 1 度 roster setup を実行する`;
  };
  const services: Service[] = [
    { key: 'castlist', title: '3. castlist（セッションの台帳）', name: CASTLIST_CONTAINER, legacy: LEGACY_CASTLIST_CONTAINER, volume: CASTLIST_VOLUME, pinned: 'castlist', run: () => runs.castlist, given: castlistFrameEnv(ctx.config).map(envName), base: url },
    {
      key: 'nats',
      title: '4. NATS（メンバーどうしのメッセージ）',
      name: 'roster-nats',
      volume: 'roster-nats-data',
      pinned: 'nats',
      env: 'nats',
      precheck: () => isWorktree(ctx.root) ? `roster を worktree（${ctx.root}）から動かしている。NATS は roster の nats/ の設定を mount するので、worktree を消すと設定を失う。roster の本体の checkout の cli/bin/roster で実行し直す` : undefined,
      run: () => runs.nats,
    },
    { key: 'artifact-shelf', title: '5. artifact-shelf（ページの置き場）', name: 'artifact-shelf.box', volume: 'artifact-shelf-data-v1', pinned: 'artifact-shelf', env: 'artifact-shelf', precheck: reaches(CASTLIST_CONTAINER), run: () => runs['artifact-shelf'], base: pagesUrl(ctx.env) },
    // message-records（4.x までの名 pagetray）は 3.0.0 からメッセージの記録だけを持つ（AI-59）。4.x の pagetray.box は前の名として「在る」と読む（入れ替えは運用の頁。AI-110）。
    { key: 'message-records', title: '6. message-records（メッセージの記録）', name: MESSAGE_RECORDS_CONTAINER, legacy: LEGACY_MESSAGE_RECORDS_CONTAINER, volume: MESSAGE_RECORDS_VOLUME, pinned: 'message-records', env: 'pagetray', precheck: reaches(CASTLIST_CONTAINER), run: () => runs['message-records'], base: messagesUrl(ctx.env) },
    { key: BOARD.name, title: `7. ${BOARD.name}（画面）`, name: BOARD.name, pinned: BOARD.name, env: BOARD.name, precheck: reaches(CASTLIST_CONTAINER, MESSAGE_RECORDS_CONTAINER), run: () => runs[BOARD.name], given: boardGiven(BOARD) },
    // ローカルの課題（local-27）。無いと roster key で Key を作れず、外へ出す命令（roster push など）も止まる。ほかの container に名でつながない。
    { key: 'local-issues', title: LOCAL_ISSUES_TITLE, name: LOCAL_ISSUES_CONTAINER, volume: LOCAL_ISSUES_VOLUME, pinned: 'local-issues', env: 'local-issues', run: () => runs['local-issues'], base: localIssuesUrl(ctx) },
  ];
  let blocked = false;
  const taken = coreNames(services);
  for (const s of services) {
    const row = serviceRow(ctx, s);
    if (s.key === BOARD.name) row.notes.push(...boardNotes(ctx.config));
    rows.push(row);
    if (row.legacy !== undefined) legacy.set(s.name, row.legacy);
    if (row.actions.length > 0) waiting.set(s.key, row.state.startsWith('無い') ? '無い' : '止まっている');
    if (row.blocked !== undefined) {
      blocked = true;
      break;
    }
  }
  // 段 9: 前の段が「止まる」時は見ない（castlist が読めないのに、段 9 だけを打たないため。review-1 の指摘 9）。
  const declared: Declared[] = [];
  if (!blocked) {
    // 起こす名を全て段 3〜8 に譲った環境（組織の設定が local-issues の運びの欄を持つ時など）は、行も確かめも出さない（その段が作り、確かめる。
    // local-27 の plan-3 の review-2 の提案 3）。前の環境に譲った名がある環境は、今までどおり行に注を出す。
    // 段 9 で infra を読む所（declaredEnvs・core・守りの照らし）は全て、画面の宣言を重ねた infra で読む（書く前の --check と、
    // container system を起こした後の 2 回目の一覧のため。local-113 の review-1 の指摘 1・2）。
    const infra = screenLayer(ctx);
    const core = (env: string): boolean => (infra[env]?.start ?? []).every(name => taken.has(name));
    for (const d of declaredEnvs(infra, taken).filter(d => !core(d.env))) {
      const { row, declared: one } = declaredRow(ctx, d);
      rows.push(row);
      declared.push(one);
      if (row.blocked !== undefined) break;
    }
  }
  // バージョンが違う物は、上げる順に番号を付け、注をその行の控えた位置に差し込む（t-q6sq）。
  const { order, lines } = upgradeSteps(ctx.root, rows.flatMap(r => r.upgrade === undefined ? [] : [r.upgrade.target]), () => dnsAddress(ctx), beforeRoster);
  for (const r of rows) {
    if (r.upgrade === undefined) continue;
    r.notes.splice(r.upgrade.at, 0, upgradeNote(ctx.root, r.upgrade.target, order.indexOf(r.upgrade.target)));
  }
  return { rows, deferred: false, legacy: [...legacy.values()], steps: lines, declared, waiting };
}

/** container system を起こした後に見つかると、もう 1 度聞く物（作る手・sudo の手・止めた注の物・「止まる」。起こすだけなら聞き直さない。t-8xwt）。 */
const ASK_AGAIN = '作る物・管理者のパスワードの要る物・「止めた」の注の物・「止まる」';

/** 一覧。--check（check）は打つ行を出さない（打つのは先頭の roster setup の 1 行。t-8xwt）。 */
function render(rows: Row[], deferred: boolean, steps: string[], check: boolean): string[] {
  const out: string[] = [];
  for (const r of rows) {
    out.push(`${r.title}: ${r.state}`);
    if (!check) {
      if (r.declare !== undefined) out.push(`    書く: 組織の設定に ${r.declare.join('・')} の守りの宣言`);
      if (r.screens !== undefined) out.push(`    書く: 組織の設定に ${r.screens.join('・')} の画面の宣言`);
      for (const g of r.cloneGuards ?? []) out.push(`    書く: 組織の設定に ${g.dir} の ${[...g.envs.map(e => e.name), ...g.mcp.map(m => `mcp.${m.name}`)].join('・')} の守りの欄`);
      for (const a of r.actions) {
        for (const w of a.after ?? []) out.push(`    待つ: ${waitLabel(w)}`);
        out.push(`    ${ACTION_HEAD}: ${a.argv.map(shellQuote).join(' ')}`);
      }
    }
    for (const n of r.notes) out.push(`    注: ${n}`);
    if (r.blocked !== undefined) out.push(`    止まる: ${r.blocked}`);
  }
  if (deferred) out.push(`2〜9: container system が止まっている間は見られない。${check ? '上の 1 行が' : 'y なら'}、container system を起こしてから見て、止まっている物を続けて起こす（${ASK_AGAIN}が見つかった時だけ、もう 1 度聞く）`);
  out.push(...steps);
  return out;
}

/** 待つ物の字（何を、どう見て、どれだけ待つか）。 */
const waitLabel = (w: Wait): string => `${w.name} が受け付けるまで（${w.port} 番${w.path === undefined ? 'につながる' : `の ${w.path} が 200`}。${w.seconds} 秒まで）`;

/** 待つ間の inspect を切る長さ（ミリ秒）。container の仕組みが固まっても、待ちの上限を見に戻れるようにする（t-gc23 の review-1 の指摘 5）。 */
const INSPECT_TIMEOUT = 10_000;

/**
 * 宣言した container が受け付けるのを待つ（1 秒おき。t-gc23）。受け付ければ undefined、受け付けなければ訳。
 * 番地は起こすたびに変わるので、毎回 inspect し直す。止まっていたら、待っても受け付けないので、すぐ返す。
 * 上限は時刻と回数の両方で見る（1 回の見方に何秒かかかっても、時計が戻っても、必ず終わる）。
 */
async function waitReady(ctx: Context, deps: SetupDeps, w: Wait): Promise<string | undefined> {
  const until = ctx.now().getTime() + w.seconds * 1000;
  let last = '';
  for (let i = 0; i <= w.seconds; i++) {
    if (i > 0) await ctx.sleep(1000);
    const p = inspectContainer(ctx, w.name, INSPECT_TIMEOUT);
    if (p.kind === 'missing') return '無くなった';
    if (p.kind === 'ok' && !p.value.running) return `止まっている（訳は container logs ${w.name}）`;
    if (p.kind === 'unreadable') last = p.why;
    else if (p.value.address === undefined) last = '番地がまだ無い';
    else if (w.path === undefined) {
      if (await deps.reach(p.value.address, w.port)) return undefined;
      last = 'つながらない';
    }
    else {
      const r = await deps.get(`http://${p.value.address}:${w.port}${w.path}`);
      if (r?.status === 200) return undefined;
      last = r === undefined ? 'つながらない' : `状態 ${r.status}`;
    }
    if (ctx.now().getTime() >= until) break;
  }
  return `${w.seconds} 秒の内に受け付けなかった（最後の様子: ${last}）`;
}

/** healthz を待ち直す回数（1 秒おき）。healthzSeconds を書いた環境の物を、この回で起こした時だけ、その秒数まで待つ。 */
const HEALTHZ_RETRIES = 10;

/**
 * 段 9 の確かめ（環境ごと。読むだけ。t-cqm7）: healthz を書いた環境は 200 を待ち、その後に start の名を全て inspect し直して running かを見る
 * （container start は起きた所で返り、後ろの物が前の物を待たずに落ちても、healthz は通りうるため。review-1 の指摘 3）。
 * seconds は healthz を待つ上限（t-gc23）。起こした物が止まっていたら、待っても答えないので、そこでやめる。無ければ HEALTHZ_RETRIES 回だけ見直す。
 */
async function verifyDeclared(ctx: Context, deps: SetupDeps, d: Declared, seconds?: number): Promise<{ line: string, ok: boolean }> {
  let health = '';
  let ok = true;
  if (d.healthz !== undefined) {
    // 秒数で待つ時は、時刻でも切る（答えない healthz は 1 回に 5 秒かかるため）。
    const until = seconds === undefined ? Infinity : ctx.now().getTime() + seconds * 1000;
    const fell = (): boolean => seconds !== undefined && d.names.some((name) => {
      const p = inspectContainer(ctx, name, INSPECT_TIMEOUT);
      return p.kind === 'missing' || (p.kind === 'ok' && !p.value.running);
    });
    let r = await deps.get(d.healthz);
    if (r?.status !== 200 && seconds !== undefined) ctx.print([`${d.env} が答えるのを待っている（${d.healthz}。${seconds} 秒まで）`]);
    for (let i = 0; i < (seconds ?? HEALTHZ_RETRIES) && r?.status !== 200 && ctx.now().getTime() < until && !fell(); i++) {
      await ctx.sleep(1000);
      r = await deps.get(d.healthz);
    }
    ok = r?.status === 200;
    health = `・${d.healthz}・${r === undefined ? 'つながらない' : `状態 ${r.status}`}`;
  }
  const down = d.names.filter((name) => {
    const p = inspectContainer(ctx, name);
    return p.kind !== 'ok' || !p.value.running;
  });
  ok &&= down.length === 0;
  const why = down.length === 0 ? '' : `・動いていない: ${down.join('・')}`;
  return { line: `    ${ok ? '通った' : '通らない'}: ${d.env}（${d.names.join('・')}${health}${why}）`, ok };
}

/** 確かめ 1 つを見た結果（now は行に出す今の様子）。 */
interface Look {
  pass: boolean
  now: string
  /** HTTP の答え（画面のサーバーの入口を読み分ける）。 */
  res?: { status: number, body: string }
}

/** 止まっている・無い物を確かめずに出す時の、行の頭（--check の見出しと揃える）。 */
const AFTER_SETUP = 'roster setup が起こした後に確かめる';

/**
 * 確かめ（段 10。読むだけ）。起こしたばかりの物は、少し待つ。
 * raised は、この回で物を起こした環境の名: healthzSeconds の長い待ちは、その環境だけにする（--check と、全て在る時は長く待たない。t-gc23 の review-1 の指摘 1）。
 * waiting は --check で作る・起こす物（t-53kq）: その物と、それに依る確かめは「確かめていない」と出して、通る・通らないに数えない。動いている物は今までどおり確かめる。
 */
async function verify(ctx: Context, deps: SetupDeps, url: string, legacy: string[], declared: Declared[] = [], raised: ReadonlySet<string> = new Set(), waiting?: Map<CoreKey, string>): Promise<{ lines: string[], ok: boolean, checked: number, skipped: number }> {
  const http = (target: string, test: (r: { status: number, body: string }) => boolean, detail?: (r: { status: number, body: string }) => string | undefined) => async (): Promise<Look> => {
    const r = await deps.get(target);
    if (r === undefined) return { pass: false, now: 'つながらない' };
    const pass = test(r);
    const more = pass ? undefined : detail?.(r);
    return { pass, now: `状態 ${r.status}${more === undefined ? '' : `・${more}`}`, res: r };
  };
  /** 画面のサーバーの行（任意の detail・hint を読むため、表の行の型で見る）。 */
  const board: Board = BOARD;
  const status200 = (r: { status: number }): boolean => r.status === 200;
  // 見る URL は、roster が使う URL（$ROSTER_PAGES_URL・$ROSTER_MESSAGES_URL・$ROSTER_CALLBOARD_URL・$ROSTER_NATS_URL で URL を替えた、roster を動かす環境でも合う。review-5 の指摘 3）。
  const nats = envOf(ctx.env, 'NATS_URL') || DEFAULT_NATS_URL;
  // 行に出す URL からは、利用者名とパスワードを消す（つなぐのは元の URL。review-1 の指摘 5）。
  const natsShown = nats.replace(/\/\/[^/@]*@/g, '//');
  const castlist = new URL('/healthz', url).toString();
  const shelf = `${pagesUrl(ctx.env)}/healthz`;
  const records = `${messagesUrl(ctx.env)}/healthz`;
  const issues = `${localIssuesUrl(ctx)}/healthz`;
  const entranceUrl = `${callboardUrl(ctx)}${BOARD.entrance.path}`;
  const checks: Array<{ key: CoreKey, name: string, label?: string, url: string, needs: CoreKey[], look: () => Promise<Look>, want: string }> = [
    { key: 'castlist', name: 'castlist の /healthz', url: castlist, needs: ['castlist'], look: http(castlist, status200), want: '200' },
    // NATS は、roster がメッセージを預ける JetStream が答えるか（繋ぐだけでなく、箱を作る API に聞く。箱は作らない。t-53kq）。
    {
      key: 'nats',
      name: 'NATS の JetStream',
      url: natsShown,
      needs: ['nats'],
      look: async () => {
        const why = await deps.nats(nats);
        return { pass: why === undefined, now: why ?? '答えた' };
      },
      want: 'JetStream が答える',
    },
    { key: 'artifact-shelf', name: 'artifact-shelf の /healthz', url: shelf, needs: ['artifact-shelf'], look: http(shelf, status200), want: '200' },
    { key: 'message-records', name: 'message-records の /healthz', url: records, needs: ['message-records'], look: http(records, status200), want: '200' },
    { key: 'local-issues', name: 'local-issues の /healthz', url: issues, needs: ['local-issues'], look: http(issues, status200), want: '200' },
    {
      key: BOARD.name,
      name: `${BOARD.name} の入口（castlist・artifact-shelf・message-records（前の名 pagetray）に、container の名でつながるか）`,
      label: `${BOARD.name} の入口`,
      url: entranceUrl,
      // 入口は 3 つに名でつなぐので、どれかが止まっている・DNS の domain box が無ければ確かめない（そのせいで「通らない」と出さない）。
      needs: ['dns', 'castlist', 'artifact-shelf', 'message-records', BOARD.name],
      look: http(entranceUrl, board.entrance.pass, board.entrance.detail),
      want: BOARD.entrance.want,
    },
  ];
  const lines: string[] = [];
  let ok = true;
  /** 確かめた数（--check で全て止まっていれば 0）と、確かめていない数。 */
  let checked = 0;
  let skipped = 0;
  const failedCore = new Set<CoreKey>();
  /** 画面のサーバーの入口の答え（通らない時の案内を、表の行の hint で読み分ける）。 */
  let entrance: { status: number, body: string } | undefined;
  for (const c of checks) {
    const held = c.needs.filter(k => waiting?.has(k));
    if (held.length > 0) {
      lines.push(`    確かめていない: ${c.label ?? c.name}（${held.map(k => `${CORE_LABEL[k]} が${waiting?.get(k) ?? ''}`).join('・')}。${AFTER_SETUP}）`);
      skipped++;
      continue;
    }
    checked++;
    let r = await c.look();
    for (let i = 0; i < 10 && !r.pass; i++) {
      await ctx.sleep(1000);
      r = await c.look();
    }
    if (!r.pass) failedCore.add(c.key);
    ok &&= r.pass;
    if (c.key === BOARD.name) entrance = r.res;
    lines.push(`    ${r.pass ? '通った' : '通らない'}: ${c.name}（${c.url}・${r.now}${r.pass ? '' : `・見たい物: ${c.want}`}）`);
  }
  // 段 9 の環境（無い物のある環境は、起こしていないので見ない）。roster の物と案内を分ける（review-1 の指摘 2）。
  const failed: Declared[] = [];
  for (const d of declared) {
    if (d.absent) {
      // --check の段 10 では、見ない環境も 1 行出す（heptascope を確かめたかを段 10 で読めるように。t-53kq の review-1 の指摘 4）。
      if (waiting !== undefined) {
        lines.push(`    確かめていない: ${d.env}（setup が起こさない環境。上の段 9 の注）`);
        skipped++;
      }
      continue;
    }
    if (waiting !== undefined && d.waiting === true) {
      lines.push(`    確かめていない: ${d.env}（止まっている。${AFTER_SETUP}）`);
      skipped++;
      continue;
    }
    checked++;
    const v = await verifyDeclared(ctx, deps, d, raised.has(d.env) ? d.healthzSeconds : undefined);
    lines.push(v.line);
    if (!v.ok) failed.push(d);
  }
  lines.unshift(skipped === 0 ? '10. 確かめ:' : `10. 確かめ（動いている物だけ。止まっている・無い物は、${AFTER_SETUP}）:`);
  if (ok && failed.length > 0) {
    lines.push(...failed.map(d => `    ${d.env} の確かめが通らない。宣言した repo の docs の「確かめる」を見る（宣言: ${d.label}）`));
    return { lines, ok: false, checked, skipped };
  }
  if (failedCore.has('nats')) lines.push('    NATS の確かめが通らない時は、container logs roster-nats に Server is ready の行と JetStream の行があるかを見る（運用の「メッセージキュー（NATS）」）');
  // ここからの案内は、画面のサーバーの入口を確かめて通らない時（入口の答えについての物。入口を確かめていない・NATS だけが通らない時は出さない。review-1 の指摘 1）。
  const entranceFailed = failedCore.has(BOARD.name);
  // 表の行が答えから案内を決めれば、それを出す（lightboard の /api/home が 404 の時など）。
  const hint = entrance === undefined ? undefined : board.entrance.hint?.(entrance);
  if (entranceFailed && hint !== undefined) lines.push(`    ${hint}`);
  else if (entranceFailed && legacy.length > 0) lines.push(`    前の名（${legacy.join('・')}）で動かしている container がある。前の名は DNS で引けないので、${BOARD.name} からは届かない。運用の「バージョンを上げる」で新しい名にして起こし直す`);
  else if (entranceFailed) lines.push(`    ${BOARD.name} の入口だけが通らない時は、container の間で名が引けていない（DNS の domain box）見込みが高い。container system dns list を見る`);
  if (failed.length > 0) lines.push(...failed.map(d => `    ${d.env} の確かめも通らない。宣言した repo の docs の「確かめる」を見る（宣言: ${d.label}）`));
  return { lines, ok: ok && failed.length === 0, checked, skipped };
}

/** 段 9 に無い物がある時の、終わりの文に添える 1 行（review-1 の指摘 8）。 */
const absentNote = (rows: Row[]): string[] => [
  ...rows.some(r => r.absent === true) ? [`宣言した container で無い物がある（setup は作らない。上の注）: ${rows.filter(r => r.absent === true).map(r => r.env).join('・')}。roster start の後に、TPM メンバー（組織なら Director）に「無い container を作る」と頼む`] : [],
  ...rows.some(r => r.outside === true) ? ['宣言の match の守りの外の名がある環境は、起動していない（上の注）'] : [],
];

/**
 * この回で local-issues を作った時の、終わりの文の 1 行（local-27）。作る 1 行は出してよい owner の一覧を入れないので、一覧は空のまま
 * （どの repo へ出す字も当てる。安全の側）。入れるのは HUMAN の roster task allow-owners だけ。
 */
const ownersNote = (rows: Row[]): string[] => rows.some(r => r.title === LOCAL_ISSUES_TITLE && r.state.startsWith('無い')) ? ['local-issues を作った。出してよい owner の一覧は空（どの repo へ出す字も、ローカルの課題に照らす。課題の字があれば止まる）。ローカルの課題の字を出してよい個人の repo の owner があれば、HUMAN が Claude Code の外の terminal で roster task allow-owners <owner> を実行する（PATH に roster が無ければ <roster の clone>/cli/bin/roster の道で）'] : [];

/** #0: project の folder か。 */
function requireProject(ctx: Context): string {
  const config = join(ctx.project, '.claude', 'roles', 'config.jsonc');
  const url = castlistUrl(ctx);
  if (!existsSync(config) || url === undefined) {
    throw new TpmError(`roster setup は、roster start を打つ project の folder（組織があれば組織の folder。.claude/roles/config.jsonc に castlist の設定がある folder）で実行する。今の folder（${ctx.project}）は、${existsSync(config) ? 'castlist の設定が無い' : '.claude/roles/config.jsonc が無い'}。何も作っていない（組織の無い folder なら、HUMAN の端末で roster setup を打つと、組織を組む案を出して [y/N] を聞く）`);
  }
  return url;
}

/**
 * --check の先頭の文（t-5x4n・t-8xwt）: 打つのは roster setup の 1 行だけ。そのまま写せる形で 1 行に置き、一覧（名と状態）より前に出す。
 * [y/N] を 1 度で済むと言えるのは、container system が動いている時だけ（止まっていれば、起こした後に ASK_AGAIN の物が見つかると、もう 1 度聞く）。
 */
function setupHint(ctx: Pick<Context, 'root' | 'project'>, seen: { creates: boolean, deferred: boolean, held: boolean, upgrades: boolean }): string[] {
  return [
    `${seen.creates ? '作る・起動する' : '起動する'}物がある。この folder（${ctx.project}）で次の 1 行を写して実行する。一覧を見せて [y/N] を${seen.deferred ? '' : ' 1 度'}聞き、y で順に${seen.creates ? '作り・起動する' : '起動する'}（下の物を 1 つずつ実行しなくてよい）:`,
    `    ${shellQuote(join(ctx.root, 'cli', 'bin', 'roster'))} setup`,
    // y は注の付いた物も一緒に起こす（選んで残す道は無い。review-1 の指摘 2）。
    ...(seen.held ? ['「注: … が止めた」の付いた物も、y で一緒に起動する。先に TPM メンバーに聞いてから実行する'] : []),
    // setup はバージョンを上げない（review-1 の指摘 1）。
    ...(seen.upgrades ? ['下の「バージョンを上げる手順」は、この命令では実行しない（手順の「実行する人」が実行する）'] : []),
    '',
  ];
}

/**
 * --check の頭の 1 行（AI-130 の段 9b-4）: CPU の割り当てをサービス（resource-scheduler）が判じる道の間に、その container が動いていない時。
 * その間、割り当てと回の命令は始まらない（roster push の確かめだけは流れる）ので、一覧より前に目立たせる。
 * 手の道の間（印が無い）と、container system ごと止まっている時（inspect が読めない）は、何も出さない（一覧が出す）。
 */
export function schedulerDownNote(ctx: Pick<Context, 'exec' | 'state'>): string[] {
  let mark: ReturnType<typeof readPath>;
  try {
    mark = readPath(permitsDir(ctx));
  }
  catch (e) {
    return [`⚠ CPU の割り当ての道の印が読めない（${e instanceof Error ? e.message : String(e)}）。割り当てと回の命令は断られる。DevOps Engineer メンバーが roster heavy path で見る`, ''];
  }
  if (mark === undefined) return [];
  const seen = inspectContainer(ctx, RESOURCE_SCHEDULER_CONTAINER, 5000);
  if (seen.kind === 'unreadable' || (seen.kind === 'ok' && seen.value.running)) return [];
  return [
    `⚠ resource-scheduler（CPU の割り当てのサービス。${RESOURCE_SCHEDULER_CONTAINER}）が${seen.kind === 'missing' ? '無い' : '止まっている'}: 今はサービスの道（${mark.since} から）なので、CPU の割り当てと、手で流す cargo・vitest などの命令が始まらない（roster push の確かめは流れる）。DevOps Engineer メンバーが起こすか、長引くなら roster heavy path manual --stopped で手の道へ切り替える`,
    '',
  ];
}

/**
 * #1: HUMAN の端末か（そうでなければ TpmError）。roster setup の入口が組織を組む案を出して [y/N] を聞く前にも呼ぶ（program.ts。AI-148 の review-2 の提案 2）。
 */
export function requireSetupTerminal(env: NodeJS.ProcessEnv, isTty: () => boolean): void {
  const tail = '。roster setup は、HUMAN が自分の terminal で実行する（見るだけなら roster setup --check）。何も作っていない';
  const inside = insideCli(env);
  if (inside !== undefined) throw new TpmError(`${CLI_NAMES[inside]} の中からは実行できない（TPM メンバーもメンバーも）${tail}`);
  if (keyOf(env) !== undefined || hasMemberRole(env)) throw new TpmError(`メンバーからは実行できない${tail}`);
  if (!isTty()) throw new TpmError(`標準入力が端末でない時は実行できない${tail}`);
}

function requirePmTerminal(ctx: Context, deps: SetupDeps): void {
  requireSetupTerminal(ctx.env, deps.isTty);
}

/**
 * 準備の命令。--check なら見るだけ。終了コード: 0 = 全て在る（作ったなら確かめも通った）・1 = 止まった・断った・打たなかった・確かめが通らない・
 * 10 = --check で作る・起こす物がある。
 */
export async function setup(ctx: Context, options: { check: boolean }, deps: SetupDeps = realDeps): Promise<{ lines: string[], status: number }> {
  const url = requireProject(ctx);
  if (!options.check) requirePmTerminal(ctx, deps);
  tagCache.clear();
  if (options.check) {
    const down = schedulerDownNote(ctx);
    if (down.length > 0) ctx.print(down);
  }
  /** container system を起こす時の y で、続けて起こすだけの手も許された（t-8xwt）。 */
  let startsAllowed = false;
  const raised = new Set<string>();
  for (let round = 0; round < 2; round++) {
    const { rows, deferred, legacy = [], steps = [], declared = [], waiting = new Map<CoreKey, string>() } = survey(ctx, url);
    const blocked = rows.find(r => r.blocked !== undefined);
    const todo = rows.flatMap(r => r.actions);
    const writes = rows.flatMap(r => r.declare ?? []);
    const screenWrites = rows.flatMap(r => r.screens ?? []);
    const cloneWrites = rows.flatMap(r => r.cloneGuards ?? []);
    /** 組織の設定に書く物（基盤の宣言・画面の宣言・clone の守りの欄）がある。 */
    const writing = writes.length > 0 || screenWrites.length > 0 || cloneWrites.length > 0;
    const held = rows.some(r => r.held === true);
    if (options.check && blocked === undefined && (todo.length > 0 || writing)) {
      ctx.print([...setupHint(ctx, { creates: writing || !todo.every(startsOnly), deferred, held, upgrades: steps.length > 0 }), ...render(rows, deferred, steps, true)]);
      // container system が止まっている間は、どれも見られない。
      if (deferred) return { lines: [...absentNote(rows), ...cloneNote(ctx, rows, false), ...fourKeysNote(ctx)], status: 10 };
      // 作る・起こす物があっても、動いている物は確かめて出す（終了コードは 10 のまま。t-53kq の案 A）。
      const v = await verify(ctx, deps, url, legacy, declared, raised, waiting);
      return {
        lines: [...v.lines, !v.ok ? '動いている物の確かめが通らない（上の「通らない」）。何も実行していない' : v.checked === 0 ? `動いている物が無い。${AFTER_SETUP}` : v.skipped === 0 ? '動いている物の確かめは通った' : `動いている物の確かめは通った。止まっている・無い物は、${AFTER_SETUP}`, ...absentNote(rows), ...cloneNote(ctx, rows, false), ...fourKeysNote(ctx)],
        status: 10,
      };
    }
    ctx.print(render(rows, deferred, steps, options.check));
    if (todo.length === 0 && !writing && blocked === undefined) {
      const v = await verify(ctx, deps, url, legacy, declared);
      return { lines: [...v.lines, v.ok ? '全て在る。何も実行していない' : '確かめが通らない（何も実行していない）', ...absentNote(rows), ...cloneNote(ctx, rows, false), ...(options.check ? fourKeysNote(ctx) : [])], status: v.ok ? 0 : 1 };
    }
    if (options.check) return { lines: ['止まる所がある（上の「止まる」）'], status: 1 };
    if (blocked !== undefined && todo.length === 0 && !writing) return { lines: ['何も実行していない。上の「止まる」を直してから、もう 1 度 roster setup を実行する'], status: 1 };
    if (startsAllowed && blocked === undefined && !held && !writing && todo.every(startsOnly)) ctx.print(['起動するだけなので、聞き直さずに続ける']);
    else {
      if (startsAllowed) ctx.print([`${ASK_AGAIN}のどれかが見つかったので、もう 1 度聞く`]);
      // 宣言を書く物があれば、打つ前に書く（local-13 の段 4）。
      const writeHead = writing ? '上の「書く」を書き、' : '';
      const question = deferred
        ? `${writeHead}上の「${ACTION_HEAD}」を打ち、続けて 2〜9 の止まっている物も起こしますか（${ASK_AGAIN}が見つかった時だけ、もう 1 度聞く） [y/N] `
        : todo.length === 0
          ? `上の「書く」を書きますか [y/N] `
          : `${writeHead}上の「${ACTION_HEAD}」を順に打ちますか${blocked !== undefined ? '（「止まる」の行より前まで）' : ''}${held ? '（「注: … が止めた」の付いた物も起こす）' : ''} [y/N] `;
      const answer = await deps.ask(question);
      if (!/^y(es)?$/i.test(answer.trim())) return { lines: ['何も実行していない', ...cloneNote(ctx, rows, false)], status: 1 };
    }
    startsAllowed = deferred;
    if (writes.length > 0) {
      try {
        ctx.print(writeSharedInfra(ctx, writes));
      }
      catch (e) {
        return { lines: [`書けなかった: 組織の設定の基盤の守りの宣言: ${(e as Error).message}`, REST_UNDONE], status: 1 };
      }
    }
    if (screenWrites.length > 0) {
      try {
        ctx.print(writeScreenInfra(ctx, screenWrites));
      }
      catch (e) {
        return { lines: [`書けなかった: 組織の設定の画面の宣言: ${(e as Error).message}`, REST_UNDONE], status: 1 };
      }
    }
    if (cloneWrites.length > 0) {
      try {
        ctx.print(writeCloneGuards(ctx, cloneWrites));
      }
      catch (e) {
        return { lines: [`書けなかった: 組織の設定の clone の守りの欄: ${(e as Error).message}`, REST_UNDONE], status: 1 };
      }
    }
    for (const a of todo) {
      for (const w of a.after ?? []) {
        ctx.print([`待っている: ${waitLabel(w)}`]);
        const why = await waitReady(ctx, deps, w);
        if (why !== undefined) return { lines: [`受け付けない: ${w.name}: ${why}`, `    次に起こすはずだった物: ${a.argv.map(shellQuote).join(' ')}`, REST_UNDONE], status: 1 };
      }
      ctx.print([`$ ${a.argv.map(shellQuote).join(' ')}`]);
      const [cmd = '', ...args] = a.argv;
      let status: number;
      let output = '';
      if (a.tty === true) status = deps.tty(cmd, args);
      else {
        const r = ctx.exec(cmd, args);
        status = r.status;
        output = [r.stdout.trimEnd(), r.stderr.trimEnd()].filter(l => l !== '').join('\n');
      }
      if (a.env !== undefined) {
        raised.add(a.env);
        const at = ctx.now().toISOString();
        ctx.state.append('infra.jsonl', { at, env: a.env, role: undefined, key: undefined, via: 'setup', command: a.argv, status });
        // 起こした container の image を four-keys に送る（infra run と同じ。送れなければ溜める。setup は止めない）。
        // 送るのは container run -d の ghcr の image だけで、止まっていた物の container start（段 3〜8）はデプロイでないので送らない（four-keys.ts の startedImage）。
        const started = startedOf({ at, env: a.env, command: a.argv, status });
        if (started !== undefined) {
          const sent = await sendStarted(ctx, started);
          if (sent.note !== undefined) ctx.print([`  ${sent.note}`]);
        }
      }
      if (status !== 0) {
        return {
          lines: [
            `落ちた（終了コード ${status}）: ${a.argv.map(shellQuote).join(' ')}`,
            ...(output === '' ? [] : output.split('\n').slice(-20).map(l => `    ${l}`)),
            REST_UNDONE,
          ],
          status: 1,
        };
      }
    }
    if (blocked !== undefined) return { lines: ['上の「止まる」の行の前まで実行した。「止まる」を直してから、もう 1 度 roster setup を実行する'], status: 1 };
    if (!deferred) {
      const v = await verify(ctx, deps, url, legacy, declared, raised);
      return { lines: [...v.lines, v.ok ? '準備ができた。roster start で起動できる（組織があれば Director、無ければ TPM メンバー）' : '確かめが通らない。上の「通らない」を見る', ...absentNote(rows), ...ownersNote(rows), ...cloneNote(ctx, rows, true)], status: v.ok ? 0 : 1 };
    }
    // container system を起こした: 2〜9 を見て、起こすだけなら続けて打つ（ほかは、もう 1 度聞く）。
  }
  return { lines: ['container system を起動しても、一覧が進まない。container system status を見る'], status: 1 };
}
