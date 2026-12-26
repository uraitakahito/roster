// 外へ出す字の当て（AI-119 段 5）。ローカルの課題（local-issues）の番号と題を、会社の GitHub の repo と gist へ写さないための、うっかり止め。
// 当てる中身（課題の番号と題・会社の owner の一覧）は local-issues の CheckOutbound が持ち、roster は「どの命令が・どの repo へ・どの字を出すか」を読む。
// - guard（outboundGuard）: 字を外へ出す gh の命令（OUT_SENDS）・gh api の書く method・gist・git commit の、命令の字の全部（here-document の本文と引用した引数も）と、
//   名指した file の中身を送る。役割の無い session（TPM メンバー）の素の git push も、的が会社の owner なら止める（メンバーの素の push は guard.ts が止める）。
// - roster push（outboundPush・outboundTag）: push する branch の名と、commit の文と、差分の足した行を送る。tag は名と注釈の文。
// local-issues が応えない時は、控え（company-owners.json。owner の名を字のままでなく SHA-256 で 600 で持つ）の owner の repo と gist だけを止め、ほかは通す
// （local-issues が落ちても、会社の外の repo の仕事を止めない）。控えは local-issues が応えた時に取り直す。
// 止められない物: 言い替えて写した物・browser や curl で直に書く物・roster のメンバーでない Claude Code。
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import type { Context } from './context.ts';
import { originRepo } from './doc-mismatch.ts';
import { ghApiMethod, ghWords, GIT_VALUE_FLAGS, gitCommand, TEXT_TOOLS, type Verdict } from './guard.ts';
import { checkOutbound, companyOwners, type Outbound } from './local-issues.ts';
import { splitCommands } from './shell.ts';

/** 外へ出す命令 1 つ。 */
export interface OutboundCall {
  /**
   * send: 的の repo へ字を出す gh の命令・gh api の書く method。gist: gist へ出す（owner に依らず当てる）。
   * anywhere: 的を字で読めない書く命令（gh api graphql。gist と同じく、いつも当てる）。commit: git commit。push: 素の git push。
   */
  kind: 'send' | 'gist' | 'anywhere' | 'commit' | 'push'
  /** 名指した repo（`-R`・`gh api repos/<owner>/<repo>/…`・push の URL）。無ければ remote か作業 folder の origin。 */
  repo?: string
  /** push の remote の名（URL でない時。無ければ branch の upstream の remote、それも無ければ origin）。 */
  remote?: string
  /** 命令を動かす folder（前の `cd` と git の `-C` を当てた物）。 */
  cwd: string
  /** 中身を送る file（--body-file・-F・--input・gist の file・標準入力に渡した file）。 */
  files: string[]
}

/** 送る 1 回の字の上限（local-issues の本文の上限 4 MiB の内。題が切れ目に掛かっても当たるよう、重ねて切る）。 */
export const CHUNK = 1024 * 1024;
const OVERLAP = 256;

/** 読む file の大きさの上限（これより大きい file は、頭から上限までを送る）。 */
const FILE_LIMIT = 8 * CHUNK;

/**
 * 字を外へ出す gh の命令（`gh <語> <語>`。本文・--comment・--body・--subject・--description・--notes を持つ物）。
 * guard.ts の GH_SENDS（通す側の表）とは目当てが違うので、別に持つ。gist の命令は gist として当てる。
 */
const OUT_SENDS = /^gh (?:pr (?:create|comment|edit|review|close|merge)|issue (?:create|comment|edit|close)|release (?:create|edit)|repo (?:create|edit))$/;
const GIST_SENDS = /^gh gist (?:create|edit)$/;

/** gh の、本文を file で渡す旗（値を次の語に取る形）と、つないだ形。 */
const GH_BODY_FILE = /^(?:-F|--body-file|--notes-file)$/;
const GH_BODY_FILE_JOINED = /^(?:--body-file=|--notes-file=|-F(?!-))(.+)$/;
/** gh api の、欄の値に `@file` を取る旗（`-F k=@f`・`--field k=@f`・`--field=k=@f`・`-Fk=@f`）と、本文を file で渡す旗。 */
const GH_API_FIELD = /^(?:-F|--field)$/;
const GH_API_FIELD_JOINED = /^(?:--field=|-F)([^=]+=@.+)$/;
const GH_API_INPUT = /^--input$/;
const GH_API_INPUT_JOINED = /^--input=(.+)$/;
/** gh gist の、値を取る旗（値は file でない）。 */
const GIST_VALUE_FLAGS = /^(?:-d|--desc|-f|--filename)$/;
/** gh api の path の頭の host（`https://api.github.com/`・GHES の `https://<host>/api/v3/`）。 */
const API_HOST = /^https?:\/\/[^/]+\/(?:api\/v3\/)?/;
/** git push の、値を次の語に取る旗。 */
const PUSH_VALUE_FLAGS = new Set(['-o', '--push-option', '--repo', '--receive-pack', '--exec']);
/** URL の形の remote（`https://…`・`ssh://…`・`git@host:owner/repo`・`host:owner/repo`）。refspec（`HEAD:refs/heads/x`）とは分ける。 */
const REMOTE_URL = /^(?:[a-z][a-z0-9+.-]*:\/\/|[^/:\s]+@[^/:\s]+:|[A-Za-z0-9.-]+\.[A-Za-z]{2,}:[^/])/;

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
 * 命令の字が標準入力へ渡す file（`< f` と、前の `cat f |`）。単純な命令に分けると redirect の的は落ちるので、命令の字から読む。
 * 本文を標準入力から読む形（`-F -`・`--body-file -`・`--input -`・`gist create -`）の時だけ使う。
 */
function stdinFiles(command: string, cwd: string): string[] {
  const out: string[] = [];
  for (const m of command.matchAll(/(?:^|[\s;|&])<\s*(?![<(&])("[^"]+"|'[^']+'|[^\s;|&]+)/g)) out.push(m[1] ?? '');
  for (const m of command.matchAll(/(?:^|[\s;&(])cat\s+((?:("[^"]+"|'[^']+'|[^\s;|&<>-][^\s;|&<>]*)\s+)+)\|/g)) {
    for (const f of (m[1] ?? '').trim().split(/\s+/)) out.push(f);
  }
  return out.map(f => f.replace(/^["']|["']$/g, '')).filter(f => f !== '').map(f => (isAbsolute(f) ? f : join(cwd, f)));
}

/**
 * 命令の字から、外へ出す命令を読む（網に出ない。試験はここを当てる）。
 * 語の並びの中の gh・git を読む（`timeout 60 gh …`・`env X=1 git commit …` も。字を出す・読むだけの道具の引数は見ない）。
 * withPush は、素の git push も読むか（役割の無い session だけ。メンバーの素の push は guard.ts が先に止める）。
 */
export function outboundCalls(command: string, cwd: string, withPush: boolean): OutboundCall[] {
  const calls: OutboundCall[] = [];
  let here = cwd;
  for (const words of splitCommands(command)) {
    const head = (words[0] ?? '').split('/').at(-1) ?? '';
    if (head === 'cd') {
      const to = words[1];
      if (to !== undefined && !to.startsWith('-')) here = resolve(here, to);
      continue;
    }
    if (TEXT_TOOLS.has(head)) continue;
    const j = words.findIndex(w => ['gh', 'git'].includes(w.split('/').at(-1) ?? ''));
    if (j === -1) continue;
    const rest = words.slice(j);
    const call = (rest[0] ?? '').split('/').at(-1) === 'gh' ? ghCall(['gh', ...rest.slice(1)], here, command) : gitCall(['git', ...rest.slice(1)], here, withPush);
    if (call !== undefined) calls.push(call);
  }
  return calls;
}

function ghCall(words: string[], cwd: string, command: string): OutboundCall | undefined {
  const gh = ghWords(words);
  const repo = ghRepo(words);
  const at = (f: string): string => (isAbsolute(f) ? f : join(cwd, f));
  const verb = gh.slice(0, 3).join(' ');
  if (GIST_SENDS.test(verb)) {
    const files: string[] = [];
    let stdin = false;
    // create は引数の file を、edit は --add・-a の file を送る（edit の引数は gist の id と、gist の中の file の名）。edit は本文を標準入力からも読む。
    for (let i = 3; i < gh.length; i++) {
      const a = gh[i] ?? '';
      if (GIST_VALUE_FLAGS.test(a)) i += 1;
      else if (a === '-a' || a === '--add') files.push(at(gh[++i] ?? ''));
      else if (a === '-') stdin = true;
      else if (!a.startsWith('-') && a !== '' && verb === 'gh gist create') files.push(at(a));
    }
    return { kind: 'gist', cwd, files: [...files, ...(stdin || verb === 'gh gist edit' ? stdinFiles(command, cwd) : [])] };
  }
  if (OUT_SENDS.test(verb)) {
    const files: string[] = [];
    let stdin = false;
    for (let i = 3; i < gh.length; i++) {
      const w = gh[i] ?? '';
      if (GH_BODY_FILE.test(w) && gh[i + 1] !== undefined) {
        const f = gh[++i] ?? '';
        if (f === '-') stdin = true;
        else files.push(at(f));
        continue;
      }
      const joined = GH_BODY_FILE_JOINED.exec(w);
      if (joined?.[1] !== undefined) {
        if (joined[1] === '-') stdin = true;
        else files.push(at(joined[1]));
      }
    }
    return { kind: 'send', cwd, files: [...files, ...(stdin ? stdinFiles(command, cwd) : [])], ...(repo === undefined ? {} : { repo }) };
  }
  if (gh[1] === 'api' && apiWrites(gh.slice(2))) {
    const args = gh.slice(2);
    const files: string[] = [];
    let stdin = false;
    for (let i = 0; i < args.length; i++) {
      const w = args[i] ?? '';
      const value = args[i + 1];
      const field = GH_API_FIELD.test(w) ? value : GH_API_FIELD_JOINED.exec(w)?.[1];
      const file = field === undefined ? undefined : /^[^=]+=@(.+)$/.exec(field)?.[1];
      if (file !== undefined) {
        if (file === '-') stdin = true;
        else files.push(at(file));
      }
      const input = GH_API_INPUT.test(w) ? value : GH_API_INPUT_JOINED.exec(w)?.[1];
      if (input !== undefined) {
        if (input === '-') stdin = true;
        else files.push(at(input));
      }
    }
    const all = [...files, ...(stdin ? stdinFiles(command, cwd) : [])];
    const path = apiPath(args)?.replace(API_HOST, '').replace(/^\//, '');
    if (path === 'graphql') return { kind: 'anywhere', cwd, files: all };
    if (path !== undefined && /^gists(?:\/|$)/.test(path)) return { kind: 'gist', cwd, files: all };
    const named = path === undefined ? undefined : /^repos\/([^/]+\/[^/?]+)/.exec(path)?.[1];
    const target = named ?? repo;
    return { kind: 'send', cwd, files: all, ...(target === undefined ? {} : { repo: target }) };
  }
  return undefined;
}

/** gh api の、値を次の語に取る旗（path と読まない）。 */
const API_VALUE_FLAGS = new Set(['-X', '--method', '-H', '--header', '-f', '--raw-field', '-F', '--field', '--input', '-q', '--jq', '-t', '--template', '--hostname', '--cache', '-p', '--preview']);

/** gh api の引数の path（旗と、その値を飛ばした、始めの語）。 */
function apiPath(args: readonly string[]): string | undefined {
  for (let i = 0; i < args.length; i++) {
    const a = args[i] ?? '';
    if (API_VALUE_FLAGS.has(a)) i += 1;
    else if (!a.startsWith('-')) return a;
  }
  return undefined;
}

/** gh api が書くか（guard.ts の ghApiMethod に、つないだ形の欄の旗（`--field=…`・`-Fk=…`・`--input=…`）を足す）。 */
function apiWrites(args: readonly string[]): boolean {
  if (ghApiMethod([...args]) !== 'GET') return true;
  // method を名指した（-X GET）なら、それに従う。名指さず、つないだ形の欄の旗があれば、gh は POST で送る。
  const named = args.some(a => a === '-X' || a === '--method' || /^(?:-X|--method=)./.test(a));
  return !named && args.some(a => /^(?:--field=|--raw-field=|--input=|-F.|-f.)/.test(a));
}

function gitCall(words: string[], cwd: string, withPush: boolean): OutboundCall | undefined {
  // git の前の旗（値を取る物は値も）を飛ばしながら、-C <dir> をみな当てる（git -c k=v -C dir commit も）。
  let dir = cwd;
  for (let i = 1; i < words.length && (words[i] ?? '').startsWith('-'); i++) {
    const w = words[i] ?? '';
    if (w === '-C' && words[i + 1] !== undefined) dir = resolve(dir, words[i + 1] ?? '');
    if (GIT_VALUE_FLAGS.has(w)) i += 1;
  }
  const sub = gitCommand(words);
  if (sub?.name === 'commit') {
    const files: string[] = [];
    let stdin = false;
    for (let i = 0; i < sub.args.length; i++) {
      const w = sub.args[i] ?? '';
      const named = (f: string): void => {
        if (f === '-') stdin = true;
        else if (f !== '') files.push(resolve(dir, f));
      };
      if (w === '--file' || w === '-F') named(sub.args[++i] ?? '');
      else if (w.startsWith('--file=')) named(w.slice('--file='.length));
      else if (/^-[A-Za-z]*F/.test(w)) {
        // 短い旗をつないだ形（-aF f・-aFf）。F の後ろに字があればそれが file、無ければ次の語。
        const after = w.slice(w.indexOf('F') + 1);
        named(after === '' ? (sub.args[++i] ?? '') : after);
      }
    }
    return { kind: 'commit', cwd: dir, files: [...files, ...(stdin ? stdinFiles(words.join(' '), dir) : [])] };
  }
  if (withPush && sub?.name === 'push') {
    // 始めの旗でない語が remote（名か URL）。URL なら、その repo を的にする。名なら、その remote の URL を引く（outboundGuard）。
    let remote: string | undefined;
    for (let i = 0; i < sub.args.length; i++) {
      const a = sub.args[i] ?? '';
      if (PUSH_VALUE_FLAGS.has(a)) {
        i += 1;
        continue;
      }
      if (a.startsWith('-')) continue;
      remote = a;
      break;
    }
    if (remote !== undefined && REMOTE_URL.test(remote)) {
      const repo = repoOf(remote);
      return { kind: 'push', cwd: dir, files: [], ...(repo === undefined ? {} : { repo }) };
    }
    return { kind: 'push', cwd: dir, files: [], ...(remote === undefined ? {} : { remote }) };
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

// ---- 控え（会社の owner の名を字のままでなく SHA-256 で持つ） ----

/** 控えの file（状態の folder の中。600）。 */
export const OWNERS_CACHE = 'company-owners.json';

/** 控えの中身。 */
export interface OwnersCache {
  /** 取った時刻。 */
  at: string
  /** owner の名（小文字）の SHA-256。 */
  hashes: string[]
  /** 取り直した時に、前の控えより減っていた時刻（CEO の roster task set-owners で書いた時に消す）。 */
  shrunkAt?: string
}

/** owner の名の SHA-256（小文字にしてから）。 */
export const ownerHash = (owner: string): string => createHash('sha256').update(`roster-company-owner:${owner.toLowerCase()}`).digest('hex');

/** 控えを読む（無い・読めなければ undefined）。 */
export function readOwnersCache(ctx: Pick<Context, 'state'>): OwnersCache | undefined {
  try {
    const parsed = JSON.parse(readFileSync(join(ctx.state.dir, OWNERS_CACHE), 'utf8')) as Partial<OwnersCache>;
    if (typeof parsed.at !== 'string' || !Array.isArray(parsed.hashes)) return undefined;
    return { at: parsed.at, hashes: parsed.hashes.filter((h): h is string => typeof h === 'string'), ...(typeof parsed.shrunkAt === 'string' ? { shrunkAt: parsed.shrunkAt } : {}) };
  }
  catch {
    return undefined;
  }
}

/**
 * 控えを書く（600。tmp に書いて置き換える）。byCeo（CEO の roster task set-owners）でない取り直しで、前の控えに在った名が無くなっていれば、減った時刻を残す
 * （減らすのは CEO の set-owners だけのはずなので、そうでなければ口を直に書かれた。ownersNotice が 1 行で出す）。
 */
export function writeOwnersCache(ctx: Pick<Context, 'state' | 'now'>, owners: readonly string[], byCeo = false): void {
  const hashes = [...new Set(owners.map(ownerHash))].sort();
  const had = readOwnersCache(ctx);
  const at = ctx.now().toISOString();
  const shrunk = !byCeo && had !== undefined && had.hashes.some(h => !hashes.includes(h));
  const shrunkAt = byCeo ? undefined : (shrunk ? at : had?.shrunkAt);
  const body: OwnersCache = { at, hashes, ...(shrunkAt === undefined ? {} : { shrunkAt }) };
  mkdirSync(ctx.state.dir, { recursive: true });
  const path = join(ctx.state.dir, OWNERS_CACHE);
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(body)}\n`, { mode: 0o600 });
  renameSync(tmp, path);
}

/** guard と roster task の道で控えを書く（書けなくても、当ての答えは出ているので止めにしない）。 */
export function keepOwners(ctx: Pick<Context, 'state' | 'now'>, owners: readonly string[]): void {
  try {
    writeOwnersCache(ctx, owners);
  }
  catch {
    // 状態の folder に書けない時は、前の控えのまま。
  }
}

/** 守りの様子の 1 行（roster task の命令が出す。何も無ければ空）。 */
export function ownersNotice(ctx: Pick<Context, 'state'>): string[] {
  const cache = readOwnersCache(ctx);
  const lines: string[] = [];
  if (cache === undefined || cache.hashes.length === 0) lines.push('注意: 会社の owner が未設定で、漏れの守りが効いていない（CEO が自分の terminal で roster task set-owners を打つ）');
  if (cache?.shrunkAt !== undefined) lines.push(`注意: 会社の owner の一覧が、前の控えより減った（${cache.shrunkAt} に見た）。CEO の roster task set-owners でなければ、local-issues の口を直に書かれた。TPM メンバーに知らせる`);
  return lines;
}

/** 控えを取り直す間（応えた時でも、これより新しければ取り直さない）。 */
const REFRESH_MS = 10 * 60 * 1000;

/** local-issues が応えた後に、控えが古ければ取り直す（読めなければ前の控えのまま）。 */
async function refreshOwners(ctx: Pick<Context, 'env' | 'clients' | 'state' | 'now'>): Promise<void> {
  const had = readOwnersCache(ctx);
  if (had !== undefined && ctx.now().getTime() - Date.parse(had.at) < REFRESH_MS) return;
  const owners = await companyOwners(ctx);
  if (owners !== undefined) keepOwners(ctx, owners);
}

/** 控えで、repo の owner が会社の owner か。 */
function companyByCache(ctx: Pick<Context, 'state'>, repo: string | undefined): boolean {
  if (repo === undefined) return false;
  const owner = repo.split('/')[0] ?? '';
  return readOwnersCache(ctx)?.hashes.includes(ownerHash(owner)) === true;
}

/** 控えに owner が 1 つでも在るか（守りを入れた後か）。 */
const fencedAnywhere = (ctx: Pick<Context, 'state'>): boolean => (readOwnersCache(ctx)?.hashes.length ?? 0) > 0;

// ---- 当てる ----

/** 当てる 1 件（字・的）。 */
export interface Target {
  text: string
  repo?: string
  /** owner に依らず当てる（gist・的の分からない命令）。 */
  gist?: boolean
}

/** 当てた結果。checked は、local-issues が当てたか（的が会社の owner か gist）。 */
export type Judged =
  | { kind: 'clear', checked: boolean }
  | { kind: 'matched', keys: string[] }
  /** local-issues が応えず、的が控えの owner か gist。 */
  | { kind: 'unknown', reason: string };

/** 1 件を当てる（長い字は切って送る。どれか 1 つでも当たれば当たり。後ろの切れが応えなくても、前の当たりは捨てない）。 */
export async function judgeTarget(ctx: Pick<Context, 'env' | 'clients' | 'state' | 'now'>, target: Target): Promise<Judged> {
  const keys = new Set<string>();
  let answered = false;
  let checked = false;
  for (const text of chunks(target.text)) {
    const got: Outbound = await checkOutbound(ctx, { text, ...(target.repo === undefined ? {} : { repo: target.repo }), ...(target.gist === true ? { gist: true } : {}) });
    if (got.kind === 'unknown') {
      if (keys.size > 0) return { kind: 'matched', keys: [...keys] };
      // 控えが無い（一度も応えていない・owner を入れていない）なら、守りが無いのと同じなので通す。
      const fenced = target.gist === true ? fencedAnywhere(ctx) : companyByCache(ctx, target.repo);
      return fenced ? { kind: 'unknown', reason: got.reason } : { kind: 'clear', checked: false };
    }
    answered = true;
    checked ||= got.checked;
    for (const m of got.matches) keys.add(`${m.key}（${m.by === 'title' ? '題' : '番号'}）`);
  }
  if (answered) await refreshOwners(ctx);
  return keys.size === 0 ? { kind: 'clear', checked } : { kind: 'matched', keys: [...keys] };
}

/** file の中身（読めなければ undefined。大きすぎる file は頭から上限まで）。 */
function fileText(path: string): string | undefined {
  try {
    const size = statSync(path).size;
    const body = readFileSync(path, 'utf8');
    return size > FILE_LIMIT ? body.slice(0, FILE_LIMIT) : body;
  }
  catch {
    return undefined;
  }
}

/** folder の、remote の URL の owner/repo（小文字）。 */
function remoteRepo(ctx: Pick<Context, 'exec'>, cwd: string, remote = 'origin'): string | undefined {
  const r = ctx.exec('git', ['remote', 'get-url', remote], { cwd });
  return r.status === 0 ? repoOf(r.stdout.trim()) : undefined;
}

/** 今の branch の upstream の remote の名（無ければ origin）。 */
function upstreamRemote(ctx: Pick<Context, 'exec'>, cwd: string): string {
  const branch = ctx.exec('git', ['symbolic-ref', '--quiet', '--short', 'HEAD'], { cwd });
  if (branch.status !== 0) return 'origin';
  const r = ctx.exec('git', ['config', `branch.${branch.stdout.trim()}.remote`], { cwd });
  return r.status === 0 && r.stdout.trim() !== '' ? r.stdout.trim() : 'origin';
}

/** 止める訳。 */
const MATCHED = (keys: string[], where: string): string =>
  `外へ出す字に、ローカルの課題（local-issues）の ${keys.join('・')} が在ります（的: ${where}）。ローカルの課題の番号・題・中身を、会社の repo と gist へ写さないでください。字を除いてから打ち直します（protocol.md の「ローカルの課題」）。`;
const UNKNOWN = (reason: string, where: string): string =>
  `${reason}ので、${where}へ出す字を当てられません。local-issues が戻ってから打ち直します（戻らなければ roster ask tpm）。`;
const UNREADABLE = (files: string[], where: string): string =>
  `${where}へ出す file（${files.join('・')}）を、命令の前に読めないので当てられません（同じ命令の中で作る・写す file など）。file を作ってから、別の命令で打ちます。`;

/**
 * guard の外へ出す字の分（infra.ts の guard が、judge と castlist の後に呼ぶ）。外へ出す命令が無ければ、網に出ずに通す。
 * role が undefined（役割の無い session）の時だけ、素の git push の的も見る。
 */
export async function outboundGuard(ctx: Pick<Context, 'env' | 'clients' | 'state' | 'now' | 'exec'>, command: string, cwd: string, role: string | undefined): Promise<Verdict> {
  for (const call of outboundCalls(command, cwd, role === undefined)) {
    if (call.kind === 'push') {
      const repo = repoOf(call.repo) ?? remoteRepo(ctx, call.cwd, call.remote ?? upstreamRemote(ctx, call.cwd));
      if (repo !== undefined && await companyOwner(ctx, repo)) {
        return { allow: false, reason: `会社の GitHub の repo（${repo}）へは、素の git push で送りません。roster push で打ちます（push する branch の名・commit の文・差分を、ローカルの課題に照らすため）。` };
      }
      continue;
    }
    const always = call.kind === 'gist' || call.kind === 'anywhere';
    const repo = always ? undefined : (repoOf(call.repo) ?? remoteRepo(ctx, call.cwd));
    const where = call.kind === 'gist' ? 'gist ' : call.kind === 'anywhere' ? '的の分からない書く命令（gh api graphql）' : `会社の repo（${repo ?? '作業 folder の repo'}）`;
    const bodies = call.files.map(f => ({ f, text: fileText(f) }));
    const text = [command, ...bodies.map(b => b.text ?? '')].join('\n');
    const judged = await judgeTarget(ctx, { text, ...(repo === undefined ? {} : { repo }), ...(always ? { gist: true } : {}) });
    if (judged.kind === 'matched') return { allow: false, reason: MATCHED(judged.keys, call.kind === 'gist' ? 'gist' : (repo ?? where)) };
    if (judged.kind === 'unknown') return { allow: false, reason: UNKNOWN(judged.reason, where) };
    // 名指した file を読めない時は、的が当てる物（会社の owner・gist）なら止める（空と読んで通さない）。
    const unreadable = bodies.filter(b => b.text === undefined).map(b => b.f);
    if (unreadable.length > 0 && judged.checked) return { allow: false, reason: UNREADABLE(unreadable, where) };
  }
  return { allow: true };
}

/** repo の owner が会社の owner か（local-issues に聞き、応えなければ控え）。 */
async function companyOwner(ctx: Pick<Context, 'env' | 'clients' | 'state' | 'now'>, repo: string): Promise<boolean> {
  const owners = await companyOwners(ctx);
  if (owners === undefined) return companyByCache(ctx, repo);
  keepOwners(ctx, owners);
  const owner = repo.split('/')[0] ?? '';
  return owners.some(o => o.toLowerCase() === owner);
}

/** roster push の分の字（push する branch の名と、origin のどの branch にも無い commit の文と、差分の足した行）。読めなければ undefined。 */
export function pushText(ctx: Pick<Context, 'exec'>, root: string, sha: string): string | undefined {
  const branch = ctx.exec('git', ['symbolic-ref', '--quiet', '--short', 'HEAD'], { cwd: root });
  const log = ctx.exec('git', ['log', '--format=%B', sha, '--not', '--remotes=origin'], { cwd: root });
  const patch = ctx.exec('git', ['log', '-p', '--format=', '--no-color', '--no-ext-diff', sha, '--not', '--remotes=origin'], { cwd: root });
  if (log.status !== 0 || patch.status !== 0) return undefined;
  const added = patch.stdout.split('\n').filter(l => l.startsWith('+') && !l.startsWith('+++ ')).map(l => l.slice(1));
  return [branch.status === 0 ? branch.stdout.trim() : '', log.stdout, ...added].join('\n');
}

/** 当てた結果を、roster push の断る訳にする（通すなら undefined）。 */
async function refusalOf(ctx: Pick<Context, 'env' | 'clients' | 'state' | 'now'>, text: string, repo: string, what: string): Promise<string | undefined> {
  if (text.trim() === '') return undefined;
  const judged = await judgeTarget(ctx, { text, repo });
  if (judged.kind === 'matched') return `${what}に、ローカルの課題（local-issues）の ${judged.keys.join('・')} が在ります（的: ${repo}）。字を除いて作り直してから打ち直します（protocol.md の「ローカルの課題」）`;
  if (judged.kind === 'unknown') return UNKNOWN(judged.reason, `会社の repo（${repo}）`).replace(/。$/, '');
  return undefined;
}

/**
 * roster push の分: push する branch の名・commit の文・差分の足した行を当てる。止めるなら訳を返す（通すなら undefined）。
 * 字を読めない（git log が落ちた）時は、的が控えの owner なら止める。
 */
export async function outboundPush(ctx: Pick<Context, 'env' | 'clients' | 'state' | 'now' | 'exec'>, root: string, sha: string): Promise<string | undefined> {
  const repo = remoteRepo(ctx, root);
  if (repo === undefined) return undefined;
  const text = pushText(ctx, root, sha);
  if (text === undefined) {
    return companyByCache(ctx, repo) ? `push する commit の字を読めない（git log が落ちた。origin の ref が古く、読む範囲が大きすぎる時など。git fetch origin の後に打ち直す）ので、会社の repo（${repo}）へ出す字を当てられません` : undefined;
  }
  return refusalOf(ctx, text, repo, 'push する branch の名か、commit の文か、差分');
}

/** roster push --tag の分: tag の名と注釈の文を当てる（commit は main に在る物なので当てない）。 */
export async function outboundTag(ctx: Pick<Context, 'env' | 'clients' | 'state' | 'now' | 'exec'>, cwd: string, tag: string): Promise<string | undefined> {
  const repo = remoteRepo(ctx, cwd);
  if (repo === undefined) return undefined;
  const note = ctx.exec('git', ['for-each-ref', `refs/tags/${tag}`, '--format=%(contents)'], { cwd });
  return refusalOf(ctx, [tag, note.status === 0 ? note.stdout : ''].join('\n'), repo, 'tag の名か注釈の文');
}

/** roster push --tag の入口の分（push の tag の道が、refusal があれば断る）。 */
export async function outboundTagGate(ctx: Pick<Context, 'env' | 'clients' | 'state' | 'now' | 'exec'>, cwd: string, tag: string): Promise<{ refusal?: string }> {
  const refusal = await outboundTag(ctx, cwd, tag);
  return refusal === undefined ? {} : { refusal };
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
