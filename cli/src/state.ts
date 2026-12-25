// roster が持つ状態（TPM メンバーの宛先・メンバーの名簿・承認・送ったメッセージ）の置き場。
// project（TPM メンバーを起こした folder）ごとに folder を分け、1 件 1 ファイルで書く（メンバーが同時に書いてもぶつからない）。
// 1 件 1 ファイルは .jsonc（config.jsonc と同じ parseJsonc で読む）、足していく記録は 1 行 1 件の .jsonl。
import { appendFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { parseJsonc } from './jsonc.ts';
import { spaceToken } from './mailroom/types.ts';
import { TpmError } from './skill-sets.ts';
import { envName, envOf } from './env.ts';
import { shellQuote } from './shell.ts';

/**
 * project の状態の folder。$XDG_STATE_HOME（無ければ ~/.local/state）の `roster/<project の path の / を - に替えた名>`。
 * $ROSTER_STATE があればそれ（起こされたメンバーは、起こした側と同じ folder をこれで受け取る。shell の環境変数が違っても取り違えない）。
 * 渡された folder が無ければ、作らずに止める（古い居場所が、消えた在り処の path のまま復元された時。空の状態を作らない）。
 */
export function stateDir(project: string, env: NodeJS.ProcessEnv = process.env): string {
  const given = envOf(env, 'STATE');
  if (given) {
    if (!existsSync(given)) throw new TpmError(`$${envName('STATE')} で渡された状態の folder ${given} がありません（空の状態は作りません）。試すときは、先に作った folder を渡してください。よくある訳は、居場所が古い在り処の path のまま復元されたこと: その居場所を閉じ、TPM メンバーが起こし直してください`);
    return given;
  }
  return join(stateBase(env), project.replaceAll(/[^A-Za-z0-9._-]/g, '-'));
}

/** project ごとの状態の folder を並べる folder。$XDG_STATE_HOME（無ければ ~/.local/state）の `roster`（{@link rosterHome}）。 */
export function stateBase(env: NodeJS.ProcessEnv = process.env): string {
  return rosterHome(env.XDG_STATE_HOME || join(homedir(), '.local', 'state'), hasProjectState);
}

/** 道具の名を roster に替える前の folder の名（t-6ydg）。 */
const LEGACY_HOME = 'tpm';

/**
 * parent の下の roster の folder（状態は ~/.local/state/roster、控えは ~/.local/share/roster）。
 * 古い在り処（.local/state/tpm・.local/share/tpm）を、symlink を解いた先で見る:
 * 古い在り処が無い・新しい在り処と同じ所（移した後の symlink。逆向きの symlink も）・roster の印が無い（marked が false。別の道具の folder）なら、新しい在り処を使う。
 * そうでなく、新しい在り処が無ければ、空の状態を作らずに止めて移す 1 行を出す。新しい在り処が別の所に在れば、割れていると止める。
 */
export function rosterHome(parent: string, marked: (dir: string) => boolean): string {
  const home = join(parent, 'roster');
  const legacy = join(parent, LEGACY_HOME);
  const old = realOf(legacy);
  const now = realOf(home);
  if (old === undefined || old === now || !marked(old)) return home;
  if (now === undefined) {
    const move = isLink(legacy) ? `ln -s ${shellQuote(old)} ${shellQuote(home)}` : `mv ${shellQuote(legacy)} ${shellQuote(home)} && ln -s roster ${shellQuote(legacy)}`;
    throw new TpmError(`${legacy} は古い在り処です（道具の名を roster に替えた）。roster は読まないので、移してください: ${move}`);
  }
  throw new TpmError(`${legacy}（${old}）と ${home}（${now}）が別の folder です（割れている）。どちらにも roster の記録があります。古い方の file を新しい方へ写し（名が同じ物は新しい方を残す）、${legacy} を ${home} への symlink にしてください`);
}

/** symlink を解いた path。無ければ（解けない symlink も）undefined。 */
function realOf(path: string): string | undefined {
  try {
    return realpathSync(path);
  }
  catch {
    return undefined;
  }
}

/** path が symlink か。 */
function isLink(path: string): boolean {
  try {
    return lstatSync(path).isSymbolicLink();
  }
  catch {
    return false;
  }
}

/**
 * 状態の base の印: project の状態の folder（roles/ を持つ子の folder）か、前の版の TPM メンバーの記録（tpm.jsonc）を持つ子の folder が 1 つでも在る。
 * 道具の名を替える前の在り処を知らせる判じに使う（前の版の在り処には roles/ の無い folder もある。review-5 の指摘 8）。
 */
const hasProjectState = (base: string): boolean => projectStateDirsIn(base).length > 0
  || (existsSync(base) && readdirSync(base, { withFileTypes: true }).some(e => e.isDirectory() && existsSync(join(base, e.name, 'tpm.jsonc'))));

/** 状態の base の下にある project の状態の folder（roles/ がある物）。無ければ空。 */
export function projectStateDirs(env: NodeJS.ProcessEnv = process.env): string[] {
  return projectStateDirsIn(stateBase(env));
}

/** base の下の project の状態の folder（roles/ がある物）。base が無ければ空。 */
export function projectStateDirsIn(base: string): string[] {
  if (!existsSync(base)) return [];
  return readdirSync(base, { withFileTypes: true })
    .filter(e => e.isDirectory())
    .map(e => join(base, e.name))
    .filter(d => existsSync(join(d, 'roles')))
    .sort();
}

/** ほかの project を名指す名の形（project の folder の名か、状態の folder の名）。 */
const PROJECT_NAME = /^[A-Za-z0-9._-]{1,128}$/;

/**
 * 名で名指したほかの project の状態の folder（TPM メンバーどうしの送り: roster other-tpm）。own は自分の状態の folder で、その隣の folder から探す。
 * 名は project の folder の名（`web-capture`）か、状態の folder の名そのもの（`-Users-me-projects-web-capture`）。
 * 状態の folder の名が名と同じか `-<名>` で終わり、TPM 側の行（名簿の tpm・director）を持つ物が 1 つだけの時に返す。
 * 当たる物が無い・2 つ以上・自分の project の時は、送らずに止める（取り違えて別の TPM メンバーへ送らない）。
 */
export function otherProjectState(name: string, own: string): string {
  if (!PROJECT_NAME.test(name)) throw new TpmError(`project の名に使えない字があります（英数字と . _ - を 128 字まで）: ${name}`);
  const base = dirname(own);
  const found = projectStateDirsIn(base)
    .filter(d => existsSync(join(d, 'roles', 'tpm.jsonc')) || existsSync(join(d, 'roles', 'director.jsonc')))
    .filter((d) => {
      const folder = d.slice(base.length + 1);
      return folder === name || folder.endsWith(`-${name}`);
    });
  const exact = found.filter(d => d.slice(base.length + 1) === name);
  const hits = exact.length === 1 ? exact : found;
  const [hit] = hits;
  if (hit === undefined) throw new TpmError(`project「${name}」が見つかりません（${base} の下に、名が ${name} か -${name} で終わり、TPM メンバーが名乗った状態の folder がありません）。送っていません`);
  if (hits.length > 1) throw new TpmError(`project「${name}」に当たる状態の folder が ${String(hits.length)} つあります。状態の folder の名をそのまま書いてください: ${hits.map(d => d.slice(base.length + 1)).join('・')}。送っていません`);
  if (realOf(hit) === realOf(own)) throw new TpmError(`project「${name}」は自分の project です。自分の project のメンバーへは、今までの命令で送ってください。送っていません`);
  // 箱の名は space の字を直して作るので、直した字が自分と同じ folder は、自分の箱に置くことになる（名が . と _ だけ違う 2 つの folder）。
  if (spaceToken(basename(hit)) === spaceToken(basename(own))) throw new TpmError(`project「${name}」の状態の folder（${basename(hit)}）は、配りの口の名が自分の project と同じになります（名が . と _ だけ違う）。送っていません`);
  return hit;
}

/** 状態の folder の中のファイルを、folder からの相対の名前で読み書きする。 */
export class State {
  readonly dir: string;

  constructor(dir: string) {
    this.dir = dir;
  }

  /** JSONC を読む。無ければ undefined。読めなければ TpmError。 */
  read<T>(name: string): T | undefined {
    const file = join(this.dir, name);
    if (!existsSync(file)) return undefined;
    try {
      return parseJsonc(readFileSync(file, 'utf8')) as T;
    }
    catch (e) {
      throw new TpmError(`${file} を JSONC として読めません: ${(e as Error).message}`);
    }
  }

  /** JSON（そのまま正しい JSONC）を書く。コメントは書かない（手で足したコメントは、書き直すと消える）。書きかけを読ませないように、隣に書いてから名前を替える。 */
  write(name: string, value: unknown): void {
    const file = join(this.dir, name);
    mkdirSync(dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`);
    renameSync(tmp, file);
  }

  /** 無い file を作って JSON を書く。もう在れば書かずに false（同時に書くメンバーのうち、1 人だけが作れる）。 */
  create(name: string, value: unknown): boolean {
    const file = join(this.dir, name);
    mkdirSync(dirname(file), { recursive: true });
    try {
      writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, { flag: 'wx' });
      return true;
    }
    catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'EEXIST') return false;
      throw e;
    }
  }

  /** ファイルを消す。無くても誤りにしない。 */
  remove(name: string): void {
    rmSync(join(this.dir, name), { force: true });
  }

  /** folder の中の .jsonc の名前（拡張子なし）を名前順に返す。folder が無ければ空。 */
  list(folder: string): string[] {
    const d = join(this.dir, folder);
    if (!existsSync(d)) return [];
    return readdirSync(d).filter(f => f.endsWith('.jsonc')).map(f => f.slice(0, -'.jsonc'.length)).sort();
  }

  /** 1 行 1 件の記録（.jsonl）の末尾に足す。 */
  append(name: string, value: unknown): void {
    const file = join(this.dir, name);
    mkdirSync(dirname(file), { recursive: true });
    appendFileSync(file, `${JSON.stringify(value)}\n`);
  }

  /** .jsonl を読む。無ければ空。 */
  lines<T>(name: string): T[] {
    const file = join(this.dir, name);
    if (!existsSync(file)) return [];
    return readFileSync(file, 'utf8').split('\n').filter(l => l !== '').map(l => JSON.parse(l) as T);
  }
}

/**
 * 古い名の状態（*.json）を *.jsonc に移す。folder の下まで見る。.jsonl と書きかけ（*.tmp）には触らない。
 * 両方あれば（古いコードの命令が移した後に書いた）新しい方を .jsonc に残す。
 * メンバーが同時に移して先を越された物（ENOENT）は無視する。命令はみな createContext でこれを通る。
 * 古い .json を書く版はもう無いので、使う project のどれでも 1 度 roster を打った後は消してよい。
 */
export function migrateLegacyJson(dir: string): void {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
    const legacy = join(entry.parentPath, entry.name);
    const file = `${legacy}c`;
    try {
      if (existsSync(file) && statSync(file).mtimeMs >= statSync(legacy).mtimeMs) rmSync(legacy);
      else renameSync(legacy, file);
    }
    catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    }
  }
}
