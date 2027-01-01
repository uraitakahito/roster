// setup の段 9（設定が宣言した container）の、バージョンを上げる 1 行を、今の container の inspect から組む（t-vrwz）。
// 1 行は画面と log に残るので、写す欄を許す一覧で決める: 1 行が写す下の欄（名・口・mount・resources・env・image）のほかは、
// 既定の値と同じ時だけ通し、違う欄・知らない欄（Apple Container のバージョンが上がって増えた欄も）が在れば組まずに訳を返す。
// env は、許す名（CARRY_ENV。roster が 1 か所で持ち、足すには roster の PR と Staff のレビューが要る。Director の決め）の物だけを写す。
// 許す名に無い env が在れば、値を出さずに名だけを訳に書き、組まない（黙って落とすと、作り直しで env が消える）。
// 秘密らしい物（名の終わり・userinfo の在る URL・query の鍵の名・長い乱数らしい値・token や鍵の頭）は、許す名でも組まない。
// 読むだけの純な関数（container も docker も打たない）。
import { SECRETS } from './secrets.ts';

/** image の既定（container image inspect の config）。 */
export interface ImageDefaults {
  env: string[]
  entrypoint: string[]
  cmd: string[]
  /** 空なら root（uid 0・gid 0）。 */
  user: string
  /** 空なら /。 */
  workingDir: string
}

/** 組んだ 1 行か、組めない訳（どれも値を含まない）。 */
export type DeclaredRun = { kind: 'ok', argv: string[] } | { kind: 'refused', why: string[] };

/**
 * image の名（tag と digest を除いた物）ごとの、1 行に写してよい env の名（2026-12-27 に、段 9 の 8 つの container の inspect で読んだ名と、
 * 各 repo の run.md が書く設定の名。秘密を持たない物だけ）。ここに無い image・名は写さない（その環境は 1 行を出さない）。
 */
export const CARRY_ENV: Readonly<Record<string, readonly string[]>> = {
  'ghcr.io/uraitakahito/four-keys-view': ['FOUR_KEYS_VIEW_LISTEN', 'FOUR_KEYS_VIEW_FOUR_KEYS_URL', 'FOUR_KEYS_VIEW_CASTLIST_URL'],
  'ghcr.io/uraitakahito/stopwatch-view': ['STOPWATCH_VIEW_LISTEN', 'STOPWATCH_VIEW_UPSTREAM'],
  'ghcr.io/uraitakahito/token-usage-view': ['TOKEN_USAGE_VIEW_LISTEN', 'TOKEN_USAGE_VIEW_CASTLIST_URL', 'TOKEN_USAGE_VIEW_PROMETHEUS_URL'],
  'ghcr.io/uraitakahito/local-issues-view': ['LOCAL_ISSUES_VIEW_LISTEN', 'LOCAL_ISSUES_VIEW_UPSTREAM_URL'],
  'ghcr.io/uraitakahito/local-issues': ['LOCAL_ISSUES_LISTEN', 'LOCAL_ISSUES_ALLOWED_OWNERS'],
  'ghcr.io/uraitakahito/four-keys': ['FOUR_KEYS_LISTEN'],
  // App の id は数で、鍵は mount した folder の中（env は鍵の file の path だけ）。
  'ghcr.io/uraitakahito/actions-stopwatch': ['ACTIONS_STOPWATCH_LISTEN', 'ACTIONS_STOPWATCH_APP_ID', 'ACTIONS_STOPWATCH_APP_KEY_FILE'],
  // 聞く先は glossary-server の口（鍵も token も持たない）。
  'ghcr.io/uraitakahito/glossary-view': ['GLOSSARY_VIEW_LISTEN', 'GLOSSARY_VIEW_UPSTREAM_URL'],
  'ghcr.io/uraitakahito/heptascope': ['HEPTASCOPE_LISTEN', 'HEPTASCOPE_SOURCES', 'HEPTASCOPE_SOURCE_HOSTS', 'HEPTASCOPE_SOURCE_ALIASES', 'HEPTASCOPE_DEFAULT_SOURCE'],
};

/** 名の終わりが、秘密らしい物（_FILE で終わる path の名は除く）。 */
const SECRET_NAME = /(?:PASSWORD|PASS|PASSWD|PWD|SECRET|TOKEN|KEY|KEYS|CREDENTIAL|CREDENTIALS|DSN)$/i;
/** 値が userinfo の在る URL（user と password も、token を user の欄に置く形も）。 */
const USERINFO_URL = /:\/\/[^/@\s]+@/;
/** 値の URL の query か fragment に、鍵らしい名が在る（?token=…・&api_key=…・#access_token=… など）。 */
const SECRET_QUERY = /[?&#][^=&#\s]*(?:token|key|secret|password|passwd|pass|pwd|session|jwt|signature|sig|auth|credential)[^=&#\s]*=/i;
/** 長い乱数らしい値: 区切り（/ - _ . など）を含まない、英字と数字の両方が在る 24 字以上の続き（16 進・base32・base64 の鍵、URL の path の鍵など）。 */
const RANDOM_RUN = /[A-Za-z0-9]{24,}/g;

/** env の 1 つが秘密らしいか（名と値の両方で見る）。 */
export function secretLike(name: string, value: string): boolean {
  if (SECRET_NAME.test(name) && !/_FILE$/i.test(name)) return true;
  if (USERINFO_URL.test(value) || SECRET_QUERY.test(value) || SECRETS.some(re => re.test(value))) return true;
  return (value.match(RANDOM_RUN) ?? []).some(run => /[A-Za-z]/.test(run) && /\d/.test(run));
}

/** JSON の値を比べる（欄の順に依らない）。 */
function same(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => same(x, b[i]));
  if (a !== null && b !== null && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) {
    const ka = Object.keys(a).sort();
    const kb = Object.keys(b).sort();
    return same(ka, kb) && ka.every(k => same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
  }
  return a === b;
}

const record = (v: unknown): Record<string, unknown> | undefined => v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : undefined;

/** 欄ごとの既定の値（1 行が写さない欄。2026-12-27 に、run の 1 行で作った four-keys-view の inspect から決めた）。 */
const DEFAULTS: Record<string, unknown> = {
  capAdd: [],
  capDrop: [],
  dns: { nameservers: [], options: [], searchDomains: [] },
  labels: {},
  publishedSockets: [],
  readOnly: false,
  rosetta: false,
  runtimeHandler: 'container-runtime-linux',
  ssh: false,
  sysctls: {},
  useInit: false,
  virtualization: false,
};
/** 1 行に写す欄と、値を見ない欄（id は名、creationDate は作った時刻）。ほかの欄は、DEFAULTS に無ければ知らない欄。 */
const COPIED = new Set(['id', 'creationDate', 'image', 'initProcess', 'mounts', 'networks', 'platform', 'publishedPorts', 'resources']);
const INIT_DEFAULTS: Record<string, unknown> = { rlimits: [], supplementalGroups: [], terminal: false };
const INIT_COMPARED = new Set(['arguments', 'environment', 'executable', 'user', 'workingDirectory']);
const MIB = 1024 * 1024;

/** inspect の mount 1 つを写した `-v` の値か、写せない訳（行き先が読めれば、それも返す）。 */
export type MountFlag = { kind: 'ok', destination: string, value: string } | { kind: 'refused', why: string, destination?: string };

/**
 * inspect の configuration.mounts の 1 つを、`-v` の値にする（段 9 の declaredRun と、段 3〜8 のバージョンを上げる 1 行（upgrade-steps.ts の carryRun）が使う。local-62）。
 * volume は名、bind（virtiofs）は source。options は ro だけ。volume の format・cache・sync は既定の値の時だけ。
 */
export function mountFlag(m: unknown): MountFlag {
  const r = record(m);
  const type = record(r?.type);
  const options = r?.options;
  const ro = Array.isArray(options) && options.length === 1 && options[0] === 'ro';
  const optionsOk = Array.isArray(options) && (options.length === 0 || ro);
  const keysOk = r !== undefined && Object.keys(r).every(k => ['destination', 'options', 'source', 'type'].includes(k));
  const volume = record(type?.volume);
  const dest = r?.destination;
  const at = typeof dest === 'string' ? { destination: dest } : {};
  if (!keysOk || !optionsOk || typeof dest !== 'string' || type === undefined || Object.keys(type).length !== 1) return { kind: 'refused', why: '写せない mount', ...at };
  if (volume !== undefined) {
    const plain = typeof volume.name === 'string' && same({ ...volume, name: undefined }, { name: undefined, format: 'ext4', cache: { on: {} }, sync: { fsync: {} } });
    if (!plain) return { kind: 'refused', why: '写せない mount（volume の format・cache・sync が既定でない）', ...at };
    return { kind: 'ok', destination: dest, value: `${String(volume.name)}:${dest}${ro ? ':ro' : ''}` };
  }
  if (same(type, { virtiofs: {} }) && typeof r?.source === 'string') return { kind: 'ok', destination: dest, value: `${r.source}:${dest}${ro ? ':ro' : ''}` };
  return { kind: 'refused', why: '写せない mount（volume でも bind でもない）', ...at };
}

/**
 * inspect の configuration（container inspect の [0].configuration）から、image を新しい参照に替えた 1 行を組む。
 * allow は写してよい env の名。arch は roster を動かす host の platform の architecture（arm64 など）。
 */
export function declaredRun(configuration: unknown, image: ImageDefaults, allow: ReadonlySet<string>, reference: string, arch: string): DeclaredRun {
  const c = record(configuration);
  if (c === undefined) return { kind: 'refused', why: ['inspect の configuration が読めない'] };
  const why: string[] = [];
  const name = c.id;
  if (typeof name !== 'string' || name === '') why.push('名（id）が読めない');

  for (const [key, value] of Object.entries(c)) {
    if (COPIED.has(key)) continue;
    if (!(key in DEFAULTS)) why.push(`知らない欄 ${key}`);
    else if (!same(value, DEFAULTS[key])) why.push(`既定でない欄 ${key}`);
  }
  const platform = record(c.platform);
  if (platform?.os !== 'linux' || platform.architecture !== arch || Object.keys(platform).some(k => k !== 'os' && k !== 'architecture')) why.push('既定でない欄 platform');
  // networks: default の network 1 つで、下の欄は network・options（hostname は名か名に . を足した物・mtu は 1280）だけ。
  const networks = c.networks;
  const network = Array.isArray(networks) && networks.length === 1 ? record(networks[0]) : undefined;
  const netOptions = record(network?.options);
  const plainNetwork = network !== undefined && network.network === 'default' && Object.keys(network).every(k => k === 'network' || k === 'options')
    && netOptions !== undefined && Object.keys(netOptions).every(k => k === 'hostname' || k === 'mtu')
    && (netOptions.hostname === undefined || netOptions.hostname === name || netOptions.hostname === `${String(name)}.`)
    && (netOptions.mtu === undefined || netOptions.mtu === 1280);
  if (!plainNetwork) why.push('既定でない欄 networks（default の network 1 つで、hostname が名・mtu が 1280 でない）');

  // 口: hostAddress・hostPort・containerPort・proto を写す。count が 1 でない（口の幅）・ほかの下の欄は組まない。
  const ports: string[] = [];
  for (const p of Array.isArray(c.publishedPorts) ? c.publishedPorts : [undefined]) {
    const r = record(p);
    const ok = r !== undefined && typeof r.hostAddress === 'string' && Number.isInteger(r.hostPort) && Number.isInteger(r.containerPort)
      && (r.proto === 'tcp' || r.proto === 'udp') && r.count === 1 && Object.keys(r).every(k => ['hostAddress', 'hostPort', 'containerPort', 'proto', 'count'].includes(k));
    if (!ok) {
      why.push('写せない口（publishedPorts）');
      continue;
    }
    ports.push('-p', `${String(r.hostAddress)}:${String(r.hostPort)}:${String(r.containerPort)}${r.proto === 'udp' ? '/udp' : ''}`);
  }

  const mounts: string[] = [];
  for (const m of Array.isArray(c.mounts) ? c.mounts : [undefined]) {
    const flag = mountFlag(m);
    if (flag.kind === 'ok') mounts.push('-v', flag.value);
    else why.push(flag.why);
  }

  // resources: memoryInBytes（1 MiB で割り切れる）と cpus を写す。cpuOverhead は既定（1）の時だけ。
  const res = record(c.resources);
  const memory = res?.memoryInBytes;
  const cpus = res?.cpus;
  if (res === undefined || typeof memory !== 'number' || memory % MIB !== 0 || !Number.isInteger(cpus) || res.cpuOverhead !== 1 || Object.keys(res).some(k => !['memoryInBytes', 'cpus', 'cpuOverhead'].includes(k))) why.push('写せない resources');

  // 起こす手: image の既定（Entrypoint・Cmd・User・WorkingDir）と同じ時だけ。env は許す名だけ。
  const init = record(c.initProcess);
  const env: string[] = [];
  if (init === undefined) why.push('initProcess が読めない');
  else {
    for (const [key, value] of Object.entries(init)) {
      if (INIT_COMPARED.has(key)) continue;
      if (!(key in INIT_DEFAULTS)) why.push(`知らない欄 initProcess.${key}`);
      else if (!same(value, INIT_DEFAULTS[key])) why.push(`既定でない欄 initProcess.${key}`);
    }
    const command = [...image.entrypoint, ...image.cmd];
    const args: unknown[] = Array.isArray(init.arguments) ? init.arguments : [null];
    if (!same([init.executable, ...args], command)) why.push('起こす引数（executable・arguments）が image の既定と違う');
    const root = { id: { gid: 0, uid: 0 } };
    if (image.user !== '' || !same(init.user, root)) why.push('user が image の既定と違う（か、image が user を決めている）');
    if (init.workingDirectory !== (image.workingDir === '' ? '/' : image.workingDir)) why.push('workingDirectory が image の既定と違う');
    const environment = Array.isArray(init.environment) ? init.environment.filter((e): e is string => typeof e === 'string') : [];
    const defaults = new Set(image.env);
    const notAllowed: string[] = [];
    const secret: string[] = [];
    let unnamed = 0;
    for (const e of environment) {
      // image の既定と同じ物（PATH も）は飛ばす。既定と違う PATH は、許す名に無い env として名だけを書く。
      if (defaults.has(e)) continue;
      const at = e.indexOf('=');
      // 名の読めない env（= で始まる・= が無い）は、字を訳に書かない（値かもしれない）。
      if (at <= 0) {
        unnamed++;
        continue;
      }
      const key = e.slice(0, at);
      if (!allow.has(key)) notAllowed.push(key);
      else if (secretLike(key, e.slice(at + 1))) secret.push(key);
      else env.push('-e', e);
    }
    if (unnamed > 0) why.push(`名の読めない env（${String(unnamed)} つ）`);
    if (notAllowed.length > 0) why.push(`写してよい名の一覧に無い env（${notAllowed.join('・')}）`);
    if (secret.length > 0) why.push(`秘密らしい env（${secret.join('・')}）`);
  }

  if (why.length > 0) return { kind: 'refused', why };
  return { kind: 'ok', argv: ['container', 'run', '-d', '--name', String(name), ...ports, ...mounts, '-m', `${String((memory as number) / MIB)}M`, '-c', String(cpus), ...env, reference] };
}
