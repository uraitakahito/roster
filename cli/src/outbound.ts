// 外へ出す字の当て（AI-119 段 5）。ローカルの課題（local-issues）の番号と題を、会社の GitHub の repo と gist へ写さないための、うっかり止め。
// 当てる中身（課題の番号と題・出してよい owner の一覧）は local-issues の CheckOutbound が持ち、roster は「どの命令が・どの repo へ・どの字を出すか」を読む。
// 当てるかは local-issues が決める（出してよい owner の repo だけ当てず、ほかの repo・gist・的の分からない命令は当てる）。
// - guard（outboundGuard）: 字を外へ出す gh の命令（OUT_SENDS）・gh api の書く method・gist・git commit の、命令の字の全部（here-document の本文と引用した引数も）と、
//   名指した file の中身を送る。役割の無い session（TPM メンバー）の素の git push も、的が出してよい owner の repo でなければ止める（メンバーの素の push は guard.ts が止める）。
// - roster push（outboundPush・outboundTag）: push する branch の名と、commit の文と、差分の足した行を送る。tag は名と注釈の文。
// local-issues が応えない時は、外へ出る命令を全て止める（出してよい owner の repo へも。HUMAN の決め。roster は一覧の控えを持たない）。止める訳に、
// 応えないことと直し方（roster ask tpm。DevOps が local-issues.box を起こす）を出す。git commit は止めない（手元に書くだけで、外へ出るのは push の時）。
// 止められない物: 言い替えて写した物・browser や curl で直に書く物・roster のメンバーでない Claude Code。
import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import type { Context } from './context.ts';
import { originRepo } from './doc-mismatch.ts';
import { ghApiMethod, ghWords, gitCommand, TEXT_TOOLS, type Verdict } from './guard.ts';
import { dirCommands, type DirEnv } from './outbound-dirs.ts';
import { allowedOwners, type AllowedOwners, checkOutbound, localIssuesUrl, type Outbound } from './local-issues.ts';
import { externalHead, outNameOf } from './out-name.ts';
import { readRole } from './roster.ts';
import { keyOf } from './self.ts';
import { SUBSTITUTED } from './shell.ts';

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
  /** 命令を動かす folder（前の `cd` と git の `-C` を当てた物。folderDark なら打った時の作業 folder で、的に使わない）。 */
  cwd: string
  /** 動かす folder を読めない（cd・git -C の先に読めない変数・置き換えが在る、など。outbound-dirs.ts）。的は名指した repo だけで読む。 */
  folderDark?: true
  /** folderDark の時の、読めなかった字（訳に出す）。 */
  folderText?: string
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

/** gh の引数の、GitHub の PR・Issue・release の URL の `owner/repo`（URL でなければ undefined）。 */
function urlRepo(word: string): string | undefined {
  const m = /^https?:\/\/github\.com\/([A-Za-z0-9_-]{1,39}\/[A-Za-z0-9._-]{1,100})\/(?:pull|issues|releases)(?:\/|$)/.exec(word);
  return m?.[1];
}

/**
 * gh の、値に本文・題などの字を取る旗（この値の URL は的にしない）。数え上げは字の旗の側にする: 値を取らない旗を数え上げると、一覧に無い旗の後ろの
 * URL を値と読み飛ばし、的を作業 folder の repo と読み違える（gh のバージョンが上がるたびに穴になる。local-36 の review-3 の気になる 1）。
 */
const GH_TEXT_FLAGS = new Set(['-b', '--body', '-t', '--title', '-c', '--comment', '--subject', '-m', '--message', '-n', '--notes', '--description']);

/**
 * gh の引数の、PR・Issue・release の URL の `owner/repo`（`gh pr edit https://github.com/o/r/pull/12`）。
 * `--body <URL>` のような字の旗の値の URL は的にしない（review-2 の気になる 3）。ほかの旗の後ろの URL は的にする（閉じる側）。
 */
function argUrlRepo(verb: string, args: readonly string[]): string | undefined {
  for (let i = 0; i < args.length; i++) {
    const a = args[i] ?? '';
    // gh pr review の -c・--comment は値を取らない（本文は -b）。
    if (GH_TEXT_FLAGS.has(a) && !(verb === 'gh pr review' && (a === '-c' || a === '--comment'))) {
      i += 1;
      continue;
    }
    const found = urlRepo(a);
    if (found !== undefined) return found;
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

/** 環境から、folder の追いの設定（`~`・`$HOME`・CDPATH・GIT_DIR）を読む。 */
export function dirEnvOf(env: Readonly<Record<string, string | undefined>>): DirEnv {
  return { home: env.HOME ?? homedir(), cdpath: env.CDPATH, gitDir: (env.GIT_DIR ?? '') !== '' || (env.GIT_WORK_TREE ?? '') !== '' };
}

/**
 * 命令の字から、外へ出す命令を読む（網に出ない。試験はここを当てる）。
 * 語の並びの中の gh・git を読む（`timeout 60 gh …`・`env X=1 git commit …` も。字を出す・読むだけの道具の引数は見ない）。
 * withPush は、素の git push も読むか（役割の無い session だけ。メンバーの素の push は guard.ts が先に止める）。
 * 動かす folder は、同じ字の中の cd・git -C を追って読み（outbound-dirs.ts）、ありうる folder がいくつもあれば、folder ごとに 1 つずつ返す。
 */
export function outboundCalls(command: string, cwd: string, withPush: boolean, env: DirEnv = dirEnvOf(process.env)): OutboundCall[] {
  return readCalls(command, cwd, withPush, env).map(r => r.call);
}

/** 外へ出す命令 1 つと、その命令の語（引用を外した形）と、本文を標準入力から読むか・語に命令の置き換え（`$(…)`・backtick）の値が在るか（signature.ts が、命令ごとの字を当てるのに使う）。 */
export interface ReadCall {
  call: OutboundCall
  words: string[]
  stdin: boolean
  /** 語に命令の置き換えの値が在る（`-m "$(cat <<'EOF' … EOF)"`。値の字は語に残らない）。 */
  substituted: boolean
}

/** outboundCalls の、命令ごとの語と標準入力の読みも返す形。 */
export function readCalls(command: string, cwd: string, withPush: boolean, env: DirEnv = dirEnvOf(process.env)): ReadCall[] {
  const calls: ReadCall[] = [];
  for (const { words: marked, dirs, literal } of dirCommands(command, cwd, env)) {
    const words = marked.map(w => w.replaceAll(SUBSTITUTED, ''));
    const head = (words[0] ?? '').split('/').at(-1) ?? '';
    if (TEXT_TOOLS.has(head)) continue;
    const j = words.findIndex(w => ['gh', 'git'].includes(w.split('/').at(-1) ?? ''));
    if (j === -1) continue;
    const rest = words.slice(j);
    const substituted = marked.slice(j).some(w => w.includes(SUBSTITUTED));
    // 読めない folder は、打った時の作業 folder を置き、印を付ける（的に使わない）。
    for (const here of dirs ?? [cwd]) {
      const read = (rest[0] ?? '').split('/').at(-1) === 'gh' ? ghCall(['gh', ...rest.slice(1)], here, command) : gitCall(['git', ...rest.slice(1)], here, withPush);
      if (read === undefined) continue;
      const call: OutboundCall = dirs === undefined ? { ...read.call, folderDark: true, folderText: literal } : read.call;
      calls.push({ ...read, call, words: rest, substituted });
    }
  }
  return calls;
}

function ghCall(words: string[], cwd: string, command: string): { call: OutboundCall, stdin: boolean } | undefined {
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
    const fromStdin = stdin || verb === 'gh gist edit';
    return { call: { kind: 'gist', cwd, files: [...files, ...(fromStdin ? stdinFiles(command, cwd) : [])] }, stdin: fromStdin };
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
    // 的は -R、無ければ引数の PR・Issue・release の URL の repo（`gh pr edit https://github.com/o/r/pull/12`。local-36 の review-1 の指摘 1）。
    const target = repo ?? argUrlRepo(verb, gh.slice(3));
    return { call: { kind: 'send', cwd, files: [...files, ...(stdin ? stdinFiles(command, cwd) : [])], ...(target === undefined ? {} : { repo: target }) }, stdin };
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
    if (path === 'graphql') return { call: { kind: 'anywhere', cwd, files: all }, stdin };
    if (path !== undefined && /^gists(?:\/|$)/.test(path)) return { call: { kind: 'gist', cwd, files: all }, stdin };
    const named = path === undefined ? undefined : /^repos\/([^/]+\/[^/?]+)/.exec(path)?.[1];
    const target = named ?? repo;
    return { call: { kind: 'send', cwd, files: all, ...(target === undefined ? {} : { repo: target }) }, stdin };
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

/** git の命令 1 つ。dir は -C を当てた後の folder（outbound-dirs.ts が当てる）。 */
function gitCall(words: string[], dir: string, withPush: boolean): { call: OutboundCall, stdin: boolean } | undefined {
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
    return { call: { kind: 'commit', cwd: dir, files: [...files, ...(stdin ? stdinFiles(words.join(' '), dir) : [])] }, stdin };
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
      return { call: { kind: 'push', cwd: dir, files: [], ...(repo === undefined ? {} : { repo }) }, stdin: false };
    }
    return { call: { kind: 'push', cwd: dir, files: [], ...(remote === undefined ? {} : { remote }) }, stdin: false };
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

// ---- HUMAN が一覧を変えた時刻（roster task allow-owners が残す。名は残さない） ----

/**
 * HUMAN の roster task allow-owners が書けた時刻の file（600）。置き場は組織の状態の folder の親（台帳と同じく、組織に依らない所）: HUMAN が組織の外の
 * folder で打っても、メンバーの roster task が同じ file を読むため（review-32 の提案 6）。session からも書けるので、守りではなく確かめの印。
 */
export const ALLOW_STAMP = 'allowed-owners-ceo.json';

/** 時刻の file の path。 */
const stampPath = (ctx: Pick<Context, 'state'>): string => join(dirname(ctx.state.dir), ALLOW_STAMP);

/** HUMAN が書けた時刻（local-issues が返した updatedAt）を読む（無い・読めなければ undefined）。 */
export function readAllowStamp(ctx: Pick<Context, 'state'>): string | undefined {
  try {
    const parsed = JSON.parse(readFileSync(stampPath(ctx), 'utf8')) as { at?: unknown };
    return typeof parsed.at === 'string' ? parsed.at : undefined;
  }
  catch {
    return undefined;
  }
}

/** HUMAN が書けた時刻を残す（600。tmp に書いて置き換える）。 */
export function writeAllowStamp(ctx: Pick<Context, 'state'>, at: string): void {
  const path = stampPath(ctx);
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify({ at })}\n`, { mode: 0o600 });
  renameSync(tmp, path);
}

/** 起こす時の初めの値で入った行の道（local-issues の updatedBy）。 */
const SEED_ACTOR = 'LOCAL_ISSUES_ALLOWED_OWNERS';

/** 同じ時刻か（ミリ秒で比べる。字の形の違いは見ない）。 */
const sameTime = (a: string, b: string): boolean => Date.parse(a) === Date.parse(b);

/**
 * 守りの様子の 1 行（roster task の命令が出す。何も無ければ空）。一覧が空の時と、一覧が HUMAN の roster task allow-owners でない道で
 * 変わった時に出す: 最後に変えた時刻が HUMAN の書けた時刻と合わない socket の変えと、HUMAN が一度書いた後に現れた初めの値の行
 * （初めの値は行が無い時だけ入るので、DB が作り直された時。review-32 の提案 3）。
 */
export function ownersNotice(ctx: Pick<Context, 'state'>, got: AllowedOwners | undefined): string[] {
  if (got === undefined) return [];
  const lines: string[] = [];
  if (got.owners.length === 0) lines.push('注意: 出してよい owner の一覧が空で、どの repo へ出す字も当てる（HUMAN が自分の terminal で roster task allow-owners を打つ）');
  const at = got.updatedAt;
  const stamp = readAllowStamp(ctx);
  if (at !== undefined && got.updatedBy !== SEED_ACTOR && (stamp === undefined || !sameTime(stamp, at))) {
    lines.push(`注意: 出してよい owner の一覧が、HUMAN の roster task allow-owners でない道で ${at} に変わった。TPM メンバーに知らせる`);
  }
  if (at !== undefined && got.updatedBy === SEED_ACTOR && stamp !== undefined) {
    lines.push(`注意: HUMAN が一覧を書いた後に、出してよい owner の一覧が起こす時の初めの値（${SEED_ACTOR}）で ${at} に入り直した（DB が作り直された見込み）。TPM メンバーに知らせる`);
  }
  return lines;
}

// ---- 当てる ----

/** 当てる 1 件（字・的）。 */
export interface Target {
  text: string
  repo?: string
  /** owner に依らず当てる（gist・的の分からない命令）。 */
  gist?: boolean
}

/** 当てた結果。checked は、local-issues が当てたか（的が出してよい owner の repo でない・gist）。 */
export type Judged =
  | { kind: 'clear', checked: boolean }
  | { kind: 'matched', keys: string[] }
  /** local-issues が応えない・断った（的に依らず、外へ出る命令は止める）。 */
  | { kind: 'unknown', reason: string };

/** 1 件を当てる（長い字は切って送る。どれか 1 つでも当たれば当たり。後ろの切れが応えなくても、前の当たりは捨てない）。 */
export async function judgeTarget(ctx: Pick<Context, 'env' | 'clients'>, target: Target): Promise<Judged> {
  const keys = new Set<string>();
  let checked = false;
  for (const text of chunks(target.text)) {
    const got: Outbound = await checkOutbound(ctx, { text, ...(target.repo === undefined ? {} : { repo: target.repo }), ...(target.gist === true ? { gist: true } : {}) });
    if (got.kind === 'unknown') return keys.size > 0 ? { kind: 'matched', keys: [...keys] } : { kind: 'unknown', reason: got.reason };
    checked ||= got.checked;
    for (const m of got.matches) keys.add(`${m.key}（${m.by === 'title' ? '題' : '番号'}）`);
  }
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

/**
 * 手元の path・file の remote（`/srv/git/r.git`・`../r`・`file:///…`）。git と同じく、`://` の無い字で、初めの `/` より前に `:` があれば
 * scp の形（`host:o/r.git`。user の無い ssh の別名の host も）なので網と読む（review-34 の提案）。
 */
const LOCAL_REMOTE = (url: string): boolean => {
  if (/^file:\/\//i.test(url)) return true;
  if (REMOTE_URL.test(url)) return false;
  const colon = url.indexOf(':');
  const slash = url.indexOf('/');
  return colon === -1 || (slash !== -1 && slash < colon);
};

/** folder の、remote の URL（無ければ undefined）。 */
function remoteUrl(ctx: Pick<Context, 'exec'>, cwd: string, remote: string): string | undefined {
  const r = ctx.exec('git', ['remote', 'get-url', remote], { cwd });
  return r.status === 0 && r.stdout.trim() !== '' ? r.stdout.trim() : undefined;
}

/** folder の、remote の URL の owner/repo（小文字）。 */
export function remoteRepo(ctx: Pick<Context, 'exec'>, cwd: string, remote = 'origin'): string | undefined {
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

/** 動かす folder を読めない時の、的の字（訳に出す）。 */
export const darkWhere = (call: Pick<OutboundCall, 'folderText'>): string =>
  `動かす folder を読めない。${call.folderText === undefined ? '' : `「${call.folderText}」の後。`}cd・git -C の先は、字で書いた path・~・同じ命令で代入した変数・for の値だけを読む`;

/** 止める訳。 */
const MATCHED = (keys: string[], where: string): string =>
  `外へ出す字に、ローカルの課題（local-issues）の ${keys.join('・')} が在ります（的: ${where}）。ローカルの課題の番号・題・中身を、会社の repo と gist へ写さないでください。字を除いてから打ち直します（protocol.md の「ローカルの課題」）。`;
/** local-issues が応えない時の訳（直し方まで。protocol.md の「ローカルの課題の字を外へ写さない」）。 */
export const DOWN_HOW = 'roster ask tpm で知らせる（DevOps Engineer メンバーが local-issues の本の「止める・起こし直す」で local-issues.box を起こす。local-issues の不具合で落ちた時は、まず前のバージョンの image で起こし直す）。git commit と読むだけの命令は止めない';
/** local-issues が応えない・答えを読めない時の止める訳（where は的の字。後ろに「へ出す字を当てられない」が続く。道具の入力の分も使う。outbound-tools.ts）。 */
export const unknownReason = (ctx: Pick<Context, 'env'>, reason: string, where: string): string =>
  `${reason.replace('local-issues が', `local-issues（${localIssuesHost(ctx)}）が`)}ので止めた（${where}へ出す字を当てられない。local-issues が応えない間は、外へ出る命令を全て止める）。直し方: ${DOWN_HOW}。`;

/** 訳に出す local-issues の口（127.0.0.1:8811 の形）。 */
function localIssuesHost(ctx: Pick<Context, 'env'>): string {
  try {
    return localIssuesUrl(ctx).replace(/^https?:\/\//, '');
  }
  catch {
    return '127.0.0.1:8811';
  }
}
const UNREADABLE = (files: string[], where: string): string =>
  `${where}へ出す file（${files.join('・')}）を、命令の前に読めないので当てられません（同じ命令の中で作る・写す file など）。file を作ってから、別の命令で打ちます。`;

/**
 * guard の外へ出す字の分（infra.ts の guard が、judge と castlist の後に呼ぶ）。外へ出す命令が無ければ、網に出ずに通す。
 * role が undefined（役割の無い session）の時だけ、素の git push の的も見る。
 */
export async function outboundGuard(ctx: Pick<Context, 'env' | 'clients' | 'exec'>, command: string, cwd: string, role: string | undefined): Promise<Verdict> {
  for (const call of outboundCalls(command, cwd, role === undefined, dirEnvOf(ctx.env))) {
    if (call.kind === 'push') {
      // 動かす folder を読めなければ、remote の名から URL を引けない（的の分からない remote として当てる）。
      if (call.folderDark === true && call.repo === undefined) {
        return { allow: false, reason: `出してよい owner の repo でない（${darkWhere(call)}）へは、素の git push で送りません。roster push で打ちます（push する branch の名・commit の文・差分を、ローカルの課題に照らすため）。` };
      }
      // remote の名の URL が手元の path・file の remote なら、網へ出ないので当てない（review-32 の提案 5 の b）。ほかの host は、GitHub Enterprise
      // （*.ghe.com・自前の host）かを字で見分けられないので、全て当てる（閉じる側。review-33）。
      const url = call.repo === undefined ? remoteUrl(ctx, call.cwd, call.remote ?? upstreamRemote(ctx, call.cwd)) : undefined;
      if (url !== undefined && LOCAL_REMOTE(url)) continue;
      const repo = call.repo ?? repoOf(url);
      const allowed = await allowedOwners(ctx);
      if (allowed === undefined) return { allow: false, reason: unknownReason(ctx, 'local-issues が応えない', `素の git push で ${repo ?? 'remote'} `) };
      const owner = repo?.split('/')[0];
      if (owner === undefined || !allowed.owners.some(o => o.toLowerCase() === owner)) {
        return { allow: false, reason: `出してよい owner の repo でない（${repo ?? '的の分からない remote'}）へは、素の git push で送りません。roster push で打ちます（push する branch の名・commit の文・差分を、ローカルの課題に照らすため）。` };
      }
      continue;
    }
    const always = call.kind === 'gist' || call.kind === 'anywhere';
    const repo = always ? undefined : (repoOf(call.repo) ?? (call.folderDark === true ? undefined : remoteRepo(ctx, call.cwd)));
    const where = call.kind === 'gist'
      ? 'gist '
      : call.kind === 'anywhere'
        ? '的の分からない書く命令（gh api graphql）'
        : `会社の repo（${repo ?? (call.folderDark === true ? darkWhere(call) : `${call.cwd} の repo`)}）`;
    const bodies = call.files.map(f => ({ f, text: fileText(f) }));
    const text = [command, ...bodies.map(b => b.text ?? '')].join('\n');
    const judged = await judgeTarget(ctx, { text, ...(repo === undefined ? {} : { repo }), ...(always ? { gist: true } : {}) });
    if (judged.kind === 'matched') return { allow: false, reason: MATCHED(judged.keys, call.kind === 'gist' ? 'gist' : (repo ?? where)) };
    // 応えない時も、git commit は止めない（手元に書くだけ。外へ出るのは push の時で、その時に roster push が当てる）。
    if (judged.kind === 'unknown') {
      if (call.kind === 'commit') continue;
      return { allow: false, reason: unknownReason(ctx, judged.reason, where) };
    }
    // 名指した file を読めない時は、的が当てる物（出してよい owner の repo でない・gist）なら止める（空と読んで通さない）。
    const unreadable = bodies.filter(b => b.text === undefined).map(b => b.f);
    if (unreadable.length > 0 && judged.checked) return { allow: false, reason: UNREADABLE(unreadable, where) };
  }
  return { allow: true };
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
async function refusalOf(ctx: Pick<Context, 'env' | 'clients'>, text: string, repo: string, what: string): Promise<string | undefined> {
  if (text.trim() === '') return undefined;
  const judged = await judgeTarget(ctx, { text, repo });
  if (judged.kind === 'matched') return `${what}に、ローカルの課題（local-issues）の ${judged.keys.join('・')} が在ります（的: ${repo}）。字を除いて作り直してから打ち直します（protocol.md の「ローカルの課題」）`;
  if (judged.kind === 'unknown') return unknownReason(ctx, judged.reason, `${repo} `).replace(/。$/, '');
  return undefined;
}

/**
 * roster push の分: push する branch の名・commit の文・差分の足した行を当てる。止めるなら訳を返す（通すなら undefined）。
 * 字を読めない（git log が落ちた）時は止める（当てられないので）。
 */
export async function outboundPush(ctx: Pick<Context, 'env' | 'clients' | 'exec'>, root: string, sha: string): Promise<string | undefined> {
  const repo = remoteRepo(ctx, root);
  if (repo === undefined) return undefined;
  const text = pushText(ctx, root, sha);
  if (text === undefined) {
    // 出してよい owner の repo は local-issues が当てないので、字を読めなくても止めない（review-32 の提案 5 の a）。
    const owner = repo.split('/')[0] ?? '';
    if ((await allowedOwners(ctx))?.owners.some(o => o.toLowerCase() === owner) === true) return undefined;
    return `push する commit の字を読めない（git log が落ちた。origin の ref が古く、読む範囲が大きすぎる時など。git fetch origin の後に打ち直す）ので、${repo} へ出す字を当てられません`;
  }
  return refusalOf(ctx, text, repo, 'push する branch の名か、commit の文か、差分');
}

/**
 * roster の命令が GitHub の Issue へ書く記録の分（commands/messages.ts の record。roster の中の gh は guard を通らない。AI-119 の段 8・t-24xf）。
 * repo は書く先（tracker の githubRepo。comment も同じ repo へ -R で書く）。止めるなら訳を返す（通すなら undefined）。
 */
export async function outboundRecord(ctx: Pick<Context, 'env' | 'clients'>, repo: string, text: string): Promise<string | undefined> {
  if (text.trim() === '') return undefined;
  const judged = await judgeTarget(ctx, { text, repo });
  if (judged.kind === 'matched') return `GitHub の Issue へ書く記録に、ローカルの課題（local-issues）の ${judged.keys.join('・')} が在ります（的: ${repo}）。字を除いてから打ち直します（protocol.md の「ローカルの課題」）`;
  if (judged.kind === 'unknown') return unknownReason(ctx, judged.reason, `${repo} の Issue `).replace(/。$/, '');
  return undefined;
}

/** roster push --tag の分: tag の名と注釈の文を当てる（commit は main に在る物なので当てない）。 */
export async function outboundTag(ctx: Pick<Context, 'env' | 'clients' | 'exec'>, cwd: string, tag: string): Promise<string | undefined> {
  const repo = remoteRepo(ctx, cwd);
  if (repo === undefined) return undefined;
  const note = ctx.exec('git', ['for-each-ref', `refs/tags/${tag}`, '--format=%(contents)'], { cwd });
  return refusalOf(ctx, [tag, note.status === 0 ? note.stdout : ''].join('\n'), repo, 'tag の名か注釈の文');
}

/** roster push --tag の入口の分（push の tag の道が、refusal があれば断る）。 */
export async function outboundTagGate(ctx: Pick<Context, 'env' | 'clients' | 'exec'>, cwd: string, tag: string): Promise<{ refusal?: string }> {
  const refusal = await outboundTag(ctx, cwd, tag);
  return refusal === undefined ? {} : { refusal };
}

/**
 * 社の repo へ、ローカルの課題の番号の branch（`local-12/…`）を出そうとして止まった時に、頭に足す手（t-ga44 の plan-7 の選び A）: 外へ書く名で branch を作り直す。
 * 名簿の行の外へ書く名から、作り直す名（対は `<対の頭>/<段>`、子は `<対の頭>/sub-<印>-<段>`）を出す。外へ書く名が無ければ、TPM メンバーに聞く手。番号の branch でなければ undefined。
 */
export function localBranchHint(ctx: Pick<Context, 'env' | 'exec' | 'state'>, root: string): string | undefined {
  const r = ctx.exec('git', ['symbolic-ref', '--quiet', '--short', 'HEAD'], { cwd: root });
  const branch = r.status === 0 ? r.stdout.trim() : '';
  const m = /^local-[1-9][0-9]*\/(.+)$/i.exec(branch);
  if (m === null) return undefined;
  const key = keyOf(ctx.env);
  const row = key === undefined ? undefined : readRole(ctx, key);
  const out = row === undefined ? {} : outNameOf(ctx, row);
  if (out.externalKey === undefined) return `branch の名 ${branch} にローカルの課題の番号が在る。外へ書く名が無い（対の Jira・GitHub の課題が無い）ので、社の repo には出せない。社の repo を触るなら roster ask tpm で頼む（対の子にするか、共有の課題に替える）`;
  const head = externalHead(out.externalKey);
  const step = m[1] ?? '';
  const name = out.subMark === undefined ? `${head}/${step}` : `${head}/sub-${out.subMark}-${step}`;
  return `branch の名 ${branch} にローカルの課題の番号が在る。外へ書く名（${out.externalKey}）で作り直す: git branch -m ${name}（commit の題の頭も ${out.externalKey} に書き直す。外へ書く名は roster hello が出す）`;
}

/** roster push の入口の分: 作業 folder の HEAD を当てる（worktree でない・commit が無ければ undefined。その時は push が断る）。 */
export async function pushOutbound(ctx: Pick<Context, 'env' | 'clients' | 'exec' | 'state'>, cwd: string): Promise<{ sha: string, refusal?: string } | undefined> {
  const line = (args: string[], at: string): string | undefined => {
    const r = ctx.exec('git', args, { cwd: at });
    return r.status === 0 && r.stdout.trim() !== '' ? r.stdout.trim() : undefined;
  };
  const root = line(['rev-parse', '--show-toplevel'], cwd);
  const sha = root === undefined ? undefined : line(['rev-parse', '--verify', '--quiet', 'HEAD'], root);
  if (root === undefined || sha === undefined) return undefined;
  const refusal = await outboundPush(ctx, root, sha);
  if (refusal === undefined) return { sha };
  // ローカルの課題の番号の branch なら、守りの訳の前に、外へ書く名で作り直す手を出す（t-ga44）。
  const hint = localBranchHint(ctx, root);
  return { sha, refusal: hint === undefined ? refusal : `${hint}。${refusal}` };
}
