// 外へ出す字の当て（AI-119 段 5）。ローカルの課題（local-issues）の番号と題を、会社の GitHub の repo と gist へ写さないための、うっかり止め。
// 当てる中身（課題の番号と題・会社の owner の一覧）は local-issues の CheckOutbound が持ち、roster は「どの命令が・どの repo へ・どの字を出すか」を読む。
// - guard（outboundGuard）: gh の本文を送る命令・gh api の書く method・gh gist create・git commit の、命令の字の全部（here-document の本文と引用した引数も）と、
//   --body-file・-F などで名指した file の中身を送る。役割の無い session（TPM メンバー）の素の git push も、的が会社の owner なら止める（メンバーの素の push は guard.ts が止める）。
// - roster push（outboundPush）: push する commit の文と、差分の足した行を送る。
// local-issues が応えない時は、控え（company-owners.json。owner の名の SHA-256 だけを 600 で持つ）の owner の repo と gist だけを止め、ほかは通す
// （local-issues が落ちても、会社の外の repo の仕事を止めない）。控えは local-issues が応えた時に取り直す。
// 止められない物: 言い替えて写した物・browser や curl で直に書く物・roster のメンバーでない Claude Code。
import { createHash } from 'node:crypto';
import { readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import type { Context } from './context.ts';
import { originRepo } from './doc-mismatch.ts';
import { GH_SENDS, ghApiMethod, ghWords, gitCommand, TEXT_TOOLS, type Verdict } from './guard.ts';
import { checkOutbound, companyOwners, type Outbound } from './local-issues.ts';
import { splitCommands } from './shell.ts';

/** 外へ出す命令 1 つ。 */
export interface OutboundCall {
  /** gh の本文・gh api の書く method（send）・gist・commit・素の git push（push）。 */
  kind: 'send' | 'gist' | 'commit' | 'push'
  /** 名指した repo（`-R`・`gh api repos/<owner>/<repo>/…`・push の URL）。無ければ作業 folder の origin。 */
  repo?: string
  /** 命令を動かす folder（前の `cd` と git の `-C` を当てた物）。 */
  cwd: string
  /** 中身を送る file（--body-file・-F・--input・gist の file）。 */
  files: string[]
}

/** 送る 1 回の字の上限（local-issues の本文の上限 4 MiB の内。題が切れ目に掛かっても当たるよう、重ねて切る）。 */
export const CHUNK = 1024 * 1024;
const OVERLAP = 256;

/** 読む file の大きさの上限（これより大きい file は、頭から上限までを送る）。 */
const FILE_LIMIT = 8 * CHUNK;

/** gh の、本文を file で渡す旗（値を次の語に取る形と `--body-file=x` の形）。 */
const GH_BODY_FILE = /^(?:-F|--body-file|--notes-file)$/;
const GH_BODY_FILE_JOINED = /^(?:--body-file=|--notes-file=)(.+)$/;
/** gh api の、欄の値に `@file` を取る旗と、本文を file で渡す旗。 */
const GH_API_FIELD = /^(?:-F|--field)$/;
const GH_API_INPUT = /^--input$/;
/** git commit の、文を file で渡す旗。 */
const GIT_MESSAGE_FILE = /^(?:-F|--file)$/;
const GIT_MESSAGE_FILE_JOINED = /^(?:--file=|-F(.+))/;

/** gh の `-R`・`--repo` の値（無ければ undefined）。 */
function ghRepo(words: readonly string[]): string | undefined {
  for (let i = 1; i < words.length; i++) {
    const w = words[i] ?? '';
    if (w === '-R' || w === '--repo') return words[i + 1];
    const joined = /^(?:-R|--repo=)(.+)$/.exec(w);
    if (joined !== null) return joined[1];
  }
  return undefined;
}

/** `owner/repo`（GitHub の URL・`HOST/owner/repo` の形も）を小文字の `owner/repo` にする。読めなければ undefined。 */
export function repoOf(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const plain = /^([A-Za-z0-9_-]{1,39})\/([A-Za-z0-9._-]{1,100})$/.exec(value);
  const found = plain === null ? originRepo(value) : `${plain[1]}/${plain[2]}`;
  return found !== undefined && /^[A-Za-z0-9_-]{1,39}\/[A-Za-z0-9._-]{1,100}$/.test(found) ? found.toLowerCase() : undefined;
}

/**
 * 命令の字から、外へ出す命令を読む（網に出ない。試験はここを当てる）。
 * withPush は、素の git push も読むか（役割の無い session だけ。メンバーの素の push は guard.ts が先に止める）。
 */
export function outboundCalls(command: string, cwd: string, withPush: boolean): OutboundCall[] {
  const calls: OutboundCall[] = [];
  let here = cwd;
  for (const words of splitCommands(command)) {
    const name = (words[0] ?? '').split('/').at(-1) ?? '';
    if (name === 'cd') {
      const to = words[1];
      if (to !== undefined && !to.startsWith('-')) here = resolve(here, to);
      continue;
    }
    if (TEXT_TOOLS.has(name)) continue;
    if (name === 'gh') {
      const call = ghCall(words, here);
      if (call !== undefined) calls.push(call);
      continue;
    }
    if (name === 'git') {
      const call = gitCall(words, here, withPush);
      if (call !== undefined) calls.push(call);
    }
  }
  return calls;
}

function ghCall(words: string[], cwd: string): OutboundCall | undefined {
  const gh = ghWords(words);
  const repo = ghRepo(words);
  const at = (f: string): string => (isAbsolute(f) ? f : join(cwd, f));
  if (gh[1] === 'gist' && gh[2] === 'create') {
    // 値を取る旗（-d・--desc・-f・--filename）の値は file でない。
    const files: string[] = [];
    for (let i = 3; i < gh.length; i++) {
      const a = gh[i] ?? '';
      if (/^(?:-d|--desc|-f|--filename)$/.test(a)) i += 1;
      else if (!a.startsWith('-') && a !== '') files.push(a);
    }
    return { kind: 'gist', cwd, files: files.map(at) };
  }
  if (GH_SENDS.test(gh.slice(0, 3).join(' '))) {
    const files: string[] = [];
    for (let i = 3; i < gh.length; i++) {
      const w = gh[i] ?? '';
      if (GH_BODY_FILE.test(w) && gh[i + 1] !== undefined && gh[i + 1] !== '-') files.push(at(gh[++i] ?? ''));
      const joined = GH_BODY_FILE_JOINED.exec(w);
      if (joined?.[1] !== undefined && joined[1] !== '-') files.push(at(joined[1]));
    }
    return { kind: 'send', cwd, files, ...(repo === undefined ? {} : { repo }) };
  }
  if (gh[1] === 'api' && ghApiMethod(gh.slice(2)) !== 'GET') {
    const args = gh.slice(2);
    const path = args.find(a => !a.startsWith('-') && /^\/?repos\//.test(a));
    const named = path === undefined ? undefined : /^\/?repos\/([^/]+\/[^/?]+)/.exec(path)?.[1];
    const files: string[] = [];
    for (let i = 0; i < args.length; i++) {
      const w = args[i] ?? '';
      const value = args[i + 1];
      if (GH_API_FIELD.test(w) && value !== undefined) {
        const file = /^[^=]+=@(.+)$/.exec(value)?.[1];
        if (file !== undefined && file !== '-') files.push(at(file));
      }
      if (GH_API_INPUT.test(w) && value !== undefined && value !== '-') files.push(at(value));
    }
    const target = named ?? repo;
    return { kind: 'send', cwd, files, ...(target === undefined ? {} : { repo: target }) };
  }
  return undefined;
}

function gitCall(words: string[], cwd: string, withPush: boolean): OutboundCall | undefined {
  // git -C <dir> は、その folder で動く。
  let dir = cwd;
  for (let i = 1; i < words.length && (words[i] ?? '').startsWith('-'); i++) {
    if (words[i] === '-C' && words[i + 1] !== undefined) dir = resolve(dir, words[i + 1] ?? '');
  }
  const sub = gitCommand(words);
  if (sub?.name === 'commit') {
    const files: string[] = [];
    for (let i = 0; i < sub.args.length; i++) {
      const w = sub.args[i] ?? '';
      if (GIT_MESSAGE_FILE.test(w) && sub.args[i + 1] !== undefined && sub.args[i + 1] !== '-') files.push(resolve(dir, sub.args[++i] ?? ''));
      else if (GIT_MESSAGE_FILE_JOINED.test(w)) {
        const f = w.startsWith('--file=') ? w.slice('--file='.length) : w.slice(2);
        if (f !== '-') files.push(resolve(dir, f));
      }
    }
    return { kind: 'commit', cwd: dir, files };
  }
  if (withPush && sub?.name === 'push') {
    // 名の付いた remote でない URL（`git push https://github.com/o/r.git …`）は、その repo を的にする。
    const url = sub.args.find(a => !a.startsWith('-') && /[:/].+\/.+/.test(a));
    const repo = repoOf(url);
    return { kind: 'push', cwd: dir, files: [], ...(repo === undefined ? {} : { repo }) };
  }
  return undefined;
}

/** 長い字を、重ねて切る（題が切れ目に掛かっても当たるように）。 */
export function chunks(text: string): string[] {
  if (text.length <= CHUNK) return [text];
  const out: string[] = [];
  for (let i = 0; i < text.length; i += CHUNK - OVERLAP) out.push(text.slice(i, i + CHUNK));
  return out;
}

// ---- 控え（会社の owner の名の SHA-256。名そのものは持たない） ----

/** 控えの file（状態の folder の中。600）。 */
export const OWNERS_CACHE = 'company-owners.json';

/** 控えの中身。 */
export interface OwnersCache {
  /** 取った時刻。 */
  at: string
  /** owner の名（小文字）の SHA-256。 */
  hashes: string[]
}

/** owner の名の SHA-256（小文字にしてから）。 */
export const ownerHash = (owner: string): string => createHash('sha256').update(`roster-company-owner:${owner.toLowerCase()}`).digest('hex');

/** 控えを読む（無い・読めなければ undefined）。 */
export function readOwnersCache(ctx: Pick<Context, 'state'>): OwnersCache | undefined {
  try {
    const parsed = JSON.parse(readFileSync(join(ctx.state.dir, OWNERS_CACHE), 'utf8')) as Partial<OwnersCache>;
    if (typeof parsed.at !== 'string' || !Array.isArray(parsed.hashes)) return undefined;
    return { at: parsed.at, hashes: parsed.hashes.filter((h): h is string => typeof h === 'string') };
  }
  catch {
    return undefined;
  }
}

/** 控えを書く（600。tmp に書いて置き換える）。 */
export function writeOwnersCache(ctx: Pick<Context, 'state' | 'now'>, owners: readonly string[]): void {
  const path = join(ctx.state.dir, OWNERS_CACHE);
  const tmp = `${path}.${process.pid}.tmp`;
  const body: OwnersCache = { at: ctx.now().toISOString(), hashes: [...new Set(owners.map(ownerHash))].sort() };
  writeFileSync(tmp, `${JSON.stringify(body)}\n`, { mode: 0o600 });
  renameSync(tmp, path);
}

/** 控えを取り直す間（応えた時でも、これより新しければ取り直さない）。 */
const REFRESH_MS = 10 * 60 * 1000;

/** local-issues が応えた後に、控えが古ければ取り直す（読めなければ前の控えのまま）。 */
async function refreshOwners(ctx: Pick<Context, 'env' | 'clients' | 'state' | 'now'>): Promise<void> {
  const had = readOwnersCache(ctx);
  if (had !== undefined && ctx.now().getTime() - Date.parse(had.at) < REFRESH_MS) return;
  const owners = await companyOwners(ctx);
  if (owners !== undefined) writeOwnersCache(ctx, owners);
}

/** 控えで、repo の owner が会社の owner か。 */
function companyByCache(ctx: Pick<Context, 'state'>, repo: string | undefined): boolean {
  if (repo === undefined) return false;
  const owner = repo.split('/')[0] ?? '';
  return readOwnersCache(ctx)?.hashes.includes(ownerHash(owner)) === true;
}

// ---- 当てる ----

/** 当てる 1 件（字・的）。 */
export interface Target {
  text: string
  repo?: string
  gist?: boolean
}

/** 当てた結果。 */
export type Judged =
  | { kind: 'clear' }
  | { kind: 'matched', keys: string[] }
  /** local-issues が応えず、的が控えの owner か gist。 */
  | { kind: 'unknown', reason: string };

/** 1 件を当てる（長い字は切って送る。どれか 1 つでも当たれば当たり）。 */
export async function judgeTarget(ctx: Pick<Context, 'env' | 'clients' | 'state' | 'now'>, target: Target): Promise<Judged> {
  const keys = new Set<string>();
  let answered = false;
  for (const text of chunks(target.text)) {
    const got: Outbound = await checkOutbound(ctx, { text, ...(target.repo === undefined ? {} : { repo: target.repo }), ...(target.gist === true ? { gist: true } : {}) });
    if (got.kind === 'unknown') {
      // 控えが無い（一度も応えていない・owner を入れていない）なら、守りが無いのと同じなので通す。
      const cache = readOwnersCache(ctx);
      const fenced = target.gist === true ? (cache?.hashes.length ?? 0) > 0 : companyByCache(ctx, target.repo);
      return fenced ? { kind: 'unknown', reason: got.reason } : { kind: 'clear' };
    }
    answered = true;
    for (const m of got.matches) keys.add(`${m.key}（${m.by === 'title' ? '題' : '番号'}）`);
  }
  if (answered) await refreshOwners(ctx);
  return keys.size === 0 ? { kind: 'clear' } : { kind: 'matched', keys: [...keys] };
}

/** file の中身（読めなければ空。大きすぎる file は頭から上限まで）。 */
function fileText(path: string): string {
  try {
    const size = statSync(path).size;
    const body = readFileSync(path, 'utf8');
    return size > FILE_LIMIT ? body.slice(0, FILE_LIMIT) : body;
  }
  catch {
    return '';
  }
}

/** 作業 folder の origin の owner/repo（小文字）。 */
function originAt(ctx: Pick<Context, 'exec'>, cwd: string): string | undefined {
  const r = ctx.exec('git', ['remote', 'get-url', 'origin'], { cwd });
  return r.status === 0 ? repoOf(r.stdout.trim()) : undefined;
}

/** 止める訳。 */
const MATCHED = (keys: string[], where: string): string =>
  `外へ出す字に、ローカルの課題（local-issues）の ${keys.join('・')} が在ります（的: ${where}）。ローカルの課題の番号・題・中身を、会社の repo と gist へ写さないでください。字を除いてから打ち直します（protocol.md の「ローカルの課題」）。`;
const UNKNOWN = (reason: string, where: string): string =>
  `${reason}ので、${where}へ出す字を当てられません。local-issues が戻ってから打ち直します（戻らなければ roster ask tpm）。`;

/**
 * guard の外へ出す字の分（infra.ts の guard が、judge と castlist の後に呼ぶ）。外へ出す命令が無ければ、網に出ずに通す。
 * role が undefined（役割の無い session）の時だけ、素の git push の的も見る。
 */
export async function outboundGuard(ctx: Pick<Context, 'env' | 'clients' | 'state' | 'now' | 'exec'>, command: string, cwd: string, role: string | undefined): Promise<Verdict> {
  const calls = outboundCalls(command, cwd, role === undefined);
  for (const call of calls) {
    const repo = call.kind === 'gist' ? undefined : (repoOf(call.repo) ?? originAt(ctx, call.cwd));
    if (call.kind === 'push') {
      if (repo !== undefined && await companyOwner(ctx, repo)) {
        return { allow: false, reason: `会社の GitHub の repo（${repo}）へは、素の git push で送りません。roster push で打ちます（push する commit の文と差分を、ローカルの課題に照らすため）。` };
      }
      continue;
    }
    const text = [command, ...call.files.map(fileText)].join('\n');
    const judged = await judgeTarget(ctx, { text, ...(repo === undefined ? {} : { repo }), ...(call.kind === 'gist' ? { gist: true } : {}) });
    const where = call.kind === 'gist' ? 'gist' : (repo ?? '作業 folder の repo');
    if (judged.kind === 'matched') return { allow: false, reason: MATCHED(judged.keys, where) };
    if (judged.kind === 'unknown') return { allow: false, reason: UNKNOWN(judged.reason, call.kind === 'gist' ? 'gist ' : '会社の repo ') };
  }
  return { allow: true };
}

/** repo の owner が会社の owner か（local-issues に聞き、応えなければ控え）。 */
async function companyOwner(ctx: Pick<Context, 'env' | 'clients' | 'state' | 'now'>, repo: string): Promise<boolean> {
  const owners = await companyOwners(ctx);
  if (owners === undefined) return companyByCache(ctx, repo);
  writeOwnersCache(ctx, owners);
  const owner = repo.split('/')[0] ?? '';
  return owners.some(o => o.toLowerCase() === owner);
}

/** roster push の分の字（push する commit の文と、差分の足した行。origin のどの branch にも無い commit だけ）。 */
export function pushText(ctx: Pick<Context, 'exec'>, root: string, sha: string): string | undefined {
  const log = ctx.exec('git', ['log', '--format=%B', sha, '--not', '--remotes=origin'], { cwd: root });
  const patch = ctx.exec('git', ['log', '-p', '--format=', '--no-color', '--no-ext-diff', sha, '--not', '--remotes=origin'], { cwd: root });
  if (log.status !== 0 || patch.status !== 0) return undefined;
  const added = patch.stdout.split('\n').filter(l => l.startsWith('+') && !l.startsWith('+++ ')).map(l => l.slice(1));
  return [log.stdout, ...added].join('\n');
}

/**
 * roster push の分: push する commit の文と差分の足した行を当てる。止めるなら訳を返す（通すなら undefined）。
 * 字を読めない（git log が落ちた）時は、的が控えの owner なら止める。
 */
export async function outboundPush(ctx: Pick<Context, 'env' | 'clients' | 'state' | 'now' | 'exec'>, root: string, sha: string): Promise<string | undefined> {
  const repo = originAt(ctx, root);
  if (repo === undefined) return undefined;
  const text = pushText(ctx, root, sha);
  if (text === undefined) return companyByCache(ctx, repo) ? `push する commit の字を読めない（git log が落ちた）ので、会社の repo（${repo}）へ出す字を当てられません` : undefined;
  if (text.trim() === '') return undefined;
  const judged = await judgeTarget(ctx, { text, repo });
  if (judged.kind === 'matched') return `push する commit の文か差分に、ローカルの課題（local-issues）の ${judged.keys.join('・')} が在ります（的: ${repo}）。字を除いて commit を作り直してから打ち直します（protocol.md の「ローカルの課題」）`;
  if (judged.kind === 'unknown') return UNKNOWN(judged.reason, `会社の repo（${repo}）`).replace(/。$/, '');
  return undefined;
}

/** roster push の入口の分: 作業 folder の HEAD を当てる（worktree でない・commit が無ければ undefined。その時は push が断る）。 */
export async function pushOutbound(ctx: Pick<Context, 'env' | 'clients' | 'state' | 'now' | 'exec'>, cwd: string): Promise<{ sha: string, refusal?: string } | undefined> {
  const line = (args: string[], at: string): string | undefined => {
    const r = ctx.exec('git', args, { cwd: at });
    return r.status === 0 && r.stdout.trim() !== '' ? r.stdout.trim() : undefined;
  };
  const root = line(['rev-parse', '--show-toplevel'], cwd);
  const sha = root === undefined ? undefined : line(['rev-parse', '--verify', '--quiet', 'HEAD'], root);
  if (root === undefined || sha === undefined) return undefined;
  const refusal = await outboundPush(ctx, root, sha);
  return { sha, ...(refusal === undefined ? {} : { refusal }) };
}
