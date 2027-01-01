// レビューのメンバーが、試験・build・動かして試す手を、使い捨ての container の中だけで流す（t-n4j9 の段 3。監査 audit-2 の R14）。
// container に見せるのは、課題の場所の作業の木（/work）と、課題ごとの cache（/cache・cargo の取り込み物）と、流す repo の git の folder（読むだけ。t-y8ps）だけ。
// 課題のメンバーの worktree・本体・home・--main の clone は見えない。git の folder は、作業の木の .git の file が指す host と同じ path に readonly で
// 付け、CAP_SYS_ADMIN を外す（container の中の root が remount で書ける形に戻せない）。container から書けないので、手元の git が読む config・hook は
// 変わらない。代わりに、container の中のコードが clone の歴史を読め、network で外へ送りうる（作業の木の今の中身は、前から送りうる）。network は専用の roster-review（段 0 の 5: default の container（置き場・NATS・builder）と手元の口に届かず、
// npm・crates.io・GitHub には届く）。cache は課題ごとのレビューのメンバーどうしで共有しない（段 0 の 7: Apple の container の volume は同時に 2 つに付かず、
// host の folder の共有は cargo の lock が効かずに落ちた）。
// container の命令は、名を字で書いて打つ（roster-review- の頭。共有の環境の決まり）。prune・system は使わない。
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { join } from 'node:path';
import type { Context } from './context.ts';
import { alive, dropLock, lockHolder, newLockOwner, tryTakeLock } from './owned-lock.ts';
import { clonedRepos, gitDir, placeDir, prunePlaces, workTree } from './review-place.ts';
import { shellQuote } from './shell.ts';
import { TpmError } from './skill-sets.ts';

/** レビューの container が使う network の名。 */
export const REVIEW_NETWORK = 'roster-review';
/** container の label（課題の Key と、run か serve か）。 */
export const LABEL_KEY = 'roster.review.key';
/** container の label の種類の名。 */
export const LABEL_KIND = 'roster.review.kind';
/** container の名の頭（共有の環境の宣言 review の match と同じ）。 */
export const REVIEW_PREFIX = 'roster-review-';
/** 既定のメモリ（段 0 の 4: castlist の clippy と試験は 4 GB で足り、8 GB と差が小さい）。 */
export const REVIEW_MEMORY = '4G';
/** 画面に出す出力の末の行の数（全部は場所の logs/ に置く）。 */
const TAIL = 40;

/** image の種類と Containerfile の名。 */
export const REVIEW_IMAGES = { node: 'node.Containerfile', rust: 'rust.Containerfile' } as const;
/** image の種類。 */
export type ReviewImage = keyof typeof REVIEW_IMAGES;

/** image の名（Containerfile の中身の hash をバージョンにする。中身が替われば、次に流す時に作り直す）。 */
export function imageName(ctx: Context, kind: ReviewImage): string {
  const file = join(ctx.root, 'review', 'images', REVIEW_IMAGES[kind]);
  const hash = createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 12);
  return `roster-review-${kind}:${hash}`;
}

/**
 * 作業の木の file から、image の種類を決める。一番上に Cargo.toml があれば rust、package.json があれば node。
 * 一番上に無ければ、1 つ下の folder を見る（roster の cli/・docs-site/ のように、一番上に package.json を置かない repo）。rust の image は node も持つので、rust を先に見る。
 */
export function imageFor(tree: string): ReviewImage | undefined {
  const dirs = [tree, ...readdirSync(tree, { withFileTypes: true }).filter(d => d.isDirectory() && !d.name.startsWith('.') && d.name !== 'node_modules' && d.name !== 'target').map(d => join(tree, d.name))];
  for (const [file, kind] of [['Cargo.toml', 'rust'], ['package.json', 'node']] as const) {
    if (existsSync(join(tree, file))) return kind;
  }
  for (const [file, kind] of [['Cargo.toml', 'rust'], ['package.json', 'node']] as const) {
    if (dirs.slice(1).some(d => existsSync(join(d, file)))) return kind;
  }
  return undefined;
}

/** container の命令を打つ。しくじれば訳を出して止まる。 */
function container(ctx: Context, args: string[], what: string): string {
  const r = ctx.exec('container', args);
  if (r.status !== 0) throw new TpmError(`${what}に失敗しました: ${r.stderr.trim() || r.stdout.trim()}`);
  return r.stdout;
}

/** image が無ければ作る（builder は container build がそのまま使う。-c・-m・--ssh・--dns は付けない。共有の環境の決まり）。作った時は出す行。 */
export function ensureImage(ctx: Context, kind: ReviewImage): string[] {
  const name = imageName(ctx, kind);
  const listed = ctx.exec('container', ['image', 'inspect', name]);
  if (listed.status === 0) return [];
  const dir = join(ctx.root, 'review', 'images');
  container(ctx, ['build', '--tag', name, '--file', join(dir, REVIEW_IMAGES[kind]), dir], `image ${name} を作るの`);
  return [`image を作った: ${name}`];
}

/** 専用の network が無ければ作る（宣言 review の手続きは自由。消すのは名を書いた container network delete roster-review）。 */
export function ensureNetwork(ctx: Context): string[] {
  if (ctx.exec('container', ['network', 'inspect', REVIEW_NETWORK]).status === 0) return [];
  container(ctx, ['network', 'create', '--label', 'roster=review', REVIEW_NETWORK], `network ${REVIEW_NETWORK} を作るの`);
  return [`network を作った: ${REVIEW_NETWORK}`];
}

/** 流す物の選び。 */
export interface RunOptions {
  repo?: string
  image?: ReviewImage
  memory?: string
}

/** 課題の場所の clone から、流す repo の作業の木を選ぶ。 */
function chooseTree(ctx: Context, key: string, repo: string | undefined): { repo: string, tree: string } {
  const repos = clonedRepos(ctx, key);
  const name = repo ?? (repos.length === 1 ? repos[0] : undefined);
  if (name === undefined) throw new TpmError(repos.length === 0 ? 'この課題の場所に clone がありません（roster review checkout <PR の URL> で作る）' : `clone が ${repos.length} つあります。--repo <名> で選んでください: ${repos.join('・')}`);
  if (!repos.includes(name)) throw new TpmError(`この課題の場所に ${name} の clone がありません: ${repos.join('・') || '（無し）'}`);
  return { repo: name, tree: workTree(ctx, key, name) };
}

/** 引数を、container の中の sh -c の字にする（1 つなら、そのまま shell の字として読む）。 */
const script = (command: string[]): string => command.length === 1 ? command[0] ?? '' : command.map(shellQuote).join(' ');

/** 命令の名（Key の字は名に使える字だけ。placeDir が確かめた物）。 */
const nameOf = (key: string, kind: string, ctx: Context): string => `${REVIEW_PREFIX}${key.toLowerCase().replace(/[^a-z0-9-]/g, '-')}-${kind}-${ctx.now().getTime().toString(36)}`;

/**
 * container run の引数。mount は流す repo の作業の木（/work）と、課題ごとの cache（/cache と cargo の取り込み物）と、その repo の git の folder
 * （作業の木の .git の file が指す host と同じ path に readonly。ほかの repo の物・--main の物は付けない。t-y8ps）だけ。CAP_SYS_ADMIN を外し、
 * container の中の root が readonly の mount を remount で外せないようにする（既定の組にも無いが、既定が替わっても外れないよう字で書く）。
 * --network は専用の network、-m はその container だけに効く（共有の環境の決まりが止めるのは build の -c・-m）。
 */
export function runArgs(ctx: Context, key: string, repo: string, image: string, options: { name: string, kind: 'run' | 'serve', memory: string, detach: boolean, command: string[] }): string[] {
  const cache = join(placeDir(ctx, key), 'cache');
  const git = gitDir(ctx, key, repo);
  return [
    'run',
    '--rm',
    ...(options.detach ? ['--detach'] : []),
    '--name',
    options.name,
    // 課題と種類は label で持つ（名の頭で選ぶと、repo のメンバーの Key（t-x7k2#roster）の container が親の課題の頭に当たる。review-10 の指摘 2）。
    '--label',
    `${LABEL_KEY}=${key}`,
    '--label',
    `${LABEL_KIND}=${options.kind}`,
    '--network',
    REVIEW_NETWORK,
    '--memory',
    options.memory,
    '--cap-drop',
    'CAP_SYS_ADMIN',
    '--volume',
    `${workTree(ctx, key, repo)}:/work`,
    '--mount',
    `type=bind,source=${git},target=${git},readonly`,
    '--volume',
    `${cache}:/cache`,
    '--volume',
    `${join(cache, 'cargo', 'cache')}:/usr/local/cargo/registry/cache`,
    '--volume',
    `${join(cache, 'cargo', 'index')}:/usr/local/cargo/registry/index`,
    '--workdir',
    '/work',
    image,
    'sh',
    '-c',
    script(options.command),
  ];
}

/** 用意（作業の木・image・network・cache の folder）をそろえ、run の材料を返す。 */
function prepare(ctx: Context, key: string, options: RunOptions): { repo: string, image: string, lines: string[] } {
  const { repo, tree } = chooseTree(ctx, key, options.repo);
  const kind = options.image ?? imageFor(tree);
  if (kind === undefined) throw new TpmError(`${tree} の言語が分かりません（Cargo.toml も package.json も無い）。--image node か --image rust で名指してください`);
  const cache = join(placeDir(ctx, key), 'cache');
  for (const dir of [join(cache, 'pnpm'), join(cache, 'cargo', 'cache'), join(cache, 'cargo', 'index'), join(placeDir(ctx, key), 'logs')]) mkdirSync(dir, { recursive: true });
  const lines = [...ensureNetwork(ctx), ...ensureImage(ctx, kind)];
  return { repo, image: imageName(ctx, kind), lines };
}

/** lock の印に書く物（取った roster の pid と、流している container の名）。 */
interface LockNote {
  pid: number
  name: string
}

/** 印の中身を読む。読めなければ（前のバージョンの、中身を書く前に切られた lock など）undefined。 */
function readNote(text: string): LockNote | undefined {
  try {
    const note = JSON.parse(text) as Partial<LockNote>;
    return typeof note.pid === 'number' && typeof note.name === 'string' ? { pid: note.pid, name: note.name } : undefined;
  }
  catch {
    return undefined;
  }
}

/**
 * 古い lock の持ち主が残した container を止める。止めたら true。2 者が同時に同じ古い lock を見ると、先の者が止めた後に後の者の stop が
 * 落ちうるので、落ちても container がもう居なければ止まった物とみなす（AI-65）。先の者の stop が終わる前に後の者の stop が落ちると、
 * container がまだ数えられるので、後の者は「止めるのに失敗しました」で止まる（2 つの run は重ならない）。
 */
function stopLeft(ctx: Context, key: string, name: string): boolean {
  if (!reviewContainers(ctx, key).includes(name)) return false;
  try {
    container(ctx, ['stop', name], `残った ${name} を止めるの`);
    return true;
  }
  catch (e) {
    if (reviewContainers(ctx, key).includes(name)) throw e;
    return false;
  }
}

/**
 * 課題ごとの lock（同じ課題の中で 2 つの run を同時に流さない。cache の lock は VM をまたいで効かないため）。
 * lock の印に、取った roster の pid と container の名を書く（owned-lock.ts）。ほかが持っていれば待たずに止まる。取った roster が居なければ
 * （Bash の時間切れなどで切られた）、古い lock とみなし、残った container を止めてから、見た印だけを消して取り直す
 * （切られても、container run の子は命令が終わるまで動き続ける。review-10 の指摘 1）。2 者が同時に同じ古い lock を「古い」と見ても、
 * 後の者は先の者が取り直した lock を消さない（AI-65）。
 */
function withLock<T>(ctx: Context, key: string, name: string, run: () => T): { value: T, recovered: string[] } {
  const lock = join(placeDir(ctx, key), 'run.lock');
  const owner = newLockOwner();
  const recovered: string[] = [];
  const take = (): boolean => {
    try {
      return tryTakeLock(lock, owner, JSON.stringify({ pid: process.pid, name } satisfies LockNote));
    }
    catch (e) {
      throw new TpmError(`lock を取れませんでした: ${lock}（${(e as Error).message}）`);
    }
  };
  while (!take()) {
    const held = lockHolder(lock);
    // 今消えた・空（持ち主が手放す途中）なら、すぐ取り直す。
    if (held === undefined) continue;
    const note = readNote(held.text);
    if (note !== undefined && alive(note.pid)) throw new TpmError(`この課題の container がもう流れています（pid ${note.pid}・${note.name}）。終わってから打ち直してください`);
    if (note !== undefined && stopLeft(ctx, key, note.name)) recovered.push(`前に切られた run の container を止めた: ${note.name}`);
    if (dropLock(lock, held.owner)) recovered.push(`古い lock を取り直した: ${lock}`);
  }
  try {
    return { value: run(), recovered };
  }
  finally {
    dropLock(lock, owner);
  }
}

/**
 * 命令を、使い捨ての container の中で流す。出力の全部を場所の logs/ に置き、画面には末の行と置き場所を出す。終了コードは命令の物。
 */
export function reviewRun(ctx: Context, key: string, options: RunOptions, command: string[]): { lines: string[], status: number } {
  if (command.length === 0) throw new TpmError('-- の後に、container の中で流す命令を書いてください（roster review run -- pnpm test）');
  // clone を先に確かめる（場所が無い課題で、lock の folder を作れない誤りを「流れています」と読み違えない）。
  chooseTree(ctx, key, options.repo);
  // serve が動いている間は流さない（同じ作業の木の target/・node_modules と cache を、2 つの VM が書くため。review-10 の指摘 3）。
  const serving = reviewContainers(ctx, key, 'serve');
  if (serving.length > 0) throw new TpmError(`この課題の serve の container が動いています（${serving.join('・')}）。roster review stop で止めてから打ってください`);
  const name = nameOf(key, 'run', ctx);
  const { value, recovered } = withLock(ctx, key, name, () => {
    const { repo, image, lines } = prepare(ctx, key, options);
    const r = ctx.exec('container', runArgs(ctx, key, repo, image, { name, kind: 'run', memory: options.memory ?? REVIEW_MEMORY, detach: false, command }));
    const log = join(placeDir(ctx, key), 'logs', `${name}.log`);
    const all = `${r.stdout}${r.stderr}`;
    writeFileSync(log, all);
    const tail = all.split('\n').filter(l => !/^\[\d\/\d\] /.test(l)).slice(-TAIL);
    return { lines: [...lines, ...tail, `終了コード ${r.status}・全部の出力: ${log}`], status: r.status };
  });
  return { lines: [...recovered, ...value.lines], status: value.status };
}

/** 動かして試す: container を起こしたままにし、名と IP を出す（手元から container の IP で届く。段 0 の 8）。 */
export function reviewServe(ctx: Context, key: string, options: RunOptions, command: string[]): string[] {
  if (command.length === 0) throw new TpmError('-- の後に、container の中で起こす命令を書いてください（roster review serve -- pnpm start）');
  // serve は課題ごとに 1 つまで。run が流れている間も起こさない（review-10 の指摘 3・5）。
  const running = reviewContainers(ctx, key);
  if (running.length > 0) throw new TpmError(`この課題の container が動いています（${running.join('・')}）。roster review stop で止めてから打ってください（serve は課題ごとに 1 つまで）`);
  const { repo, image, lines } = prepare(ctx, key, options);
  const name = nameOf(key, 'serve', ctx);
  container(ctx, runArgs(ctx, key, repo, image, { name, kind: 'serve', memory: options.memory ?? REVIEW_MEMORY, detach: true, command }), `${name} を起こすの`);
  return [...lines, `起こした: ${name}（IP: ${ipOf(ctx, name) ?? '読めない'}）。止めるのは roster review stop ${name}`];
}

/** container ls の JSON の 1 行（使う欄だけ）。 */
interface Listed {
  configuration?: { id?: string, labels?: Record<string, string> }
  status?: { networks?: { ipv4Address?: string }[] }
}

/** 動いている container（container ls --format json）。読めなければ空。 */
function listed(ctx: Context): Listed[] {
  const r = ctx.exec('container', ['ls', '--format', 'json']);
  if (r.status !== 0) return [];
  try {
    const rows = JSON.parse(r.stdout) as unknown;
    return Array.isArray(rows) ? rows as Listed[] : [];
  }
  catch {
    return [];
  }
}

/** container の IP。読めなければ undefined。 */
function ipOf(ctx: Context, name: string): string | undefined {
  return listed(ctx).find(c => c.configuration?.id === name)?.status?.networks?.[0]?.ipv4Address?.split('/')[0];
}

/** 課題の container の名（動いている物。label の Key が丸ごと同じ物だけ。kind で run・serve に絞る）。 */
export function reviewContainers(ctx: Context, key: string, kind?: 'run' | 'serve'): string[] {
  return listed(ctx)
    .filter(c => c.configuration?.labels?.[LABEL_KEY] === key && (kind === undefined || c.configuration.labels[LABEL_KIND] === kind))
    .map(c => c.configuration?.id ?? '')
    .filter(id => id.startsWith(REVIEW_PREFIX));
}

/**
 * 名簿に居ない古い課題の場所を消し、その課題の container も止める（review-10 の指摘 4）。消した場所の path と、止めた container の行。
 */
export function pruneReview(ctx: Context, isAlive: (key: string) => boolean): string[] {
  const removed = prunePlaces(ctx, isAlive);
  const out: string[] = [];
  for (const path of removed) {
    out.push(`名簿に居ない課題のレビューの場所を消した: ${path}`);
    try {
      out.push(...reviewStop(ctx, basename(path), undefined).map(n => `その課題の container を止めた: ${n}`));
    }
    catch (e) {
      out.push(`その課題の container を止められなかった: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return out;
}

/** 課題の container を止める（名を名指すか、その課題の物を全て）。止めた名。 */
export function reviewStop(ctx: Context, key: string, name: string | undefined): string[] {
  const mine = reviewContainers(ctx, key);
  const targets = name === undefined ? mine : [name];
  if (name !== undefined && !mine.includes(name)) throw new TpmError(`この課題の container ではありません（動いている物: ${mine.join('・') || '無し'}）: ${name}`);
  for (const target of targets) container(ctx, ['stop', target], `${target} を止めるの`);
  return targets;
}
