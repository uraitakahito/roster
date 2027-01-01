// 公開の repo へ出す字の署名の当て（local-36。HUMAN の決め・台帳 #2921・#2922）。公開の repo（gh の visibility が PUBLIC）の commit の文と PR の本文に、
// session の link の行（`Claude-Session:`）と『Generated with [Claude Code]』の署名の行を書かせない（Co-Authored-By の行はよい）。
// Claude Code の署名の決まりの知らせが足すよう求め、依頼書に書いても防げなかった（machine-metrics-view#12・commit 1475231）ので、出す前に止める。
// - guard（signatureGuard）: git commit の文と、字を repo へ出す gh の命令（gh pr create・gh pr edit ほか。outbound.ts の send）。命令ごとに、
//   その命令の語（引用を外した形）・名指した file・標準入力に渡す here-document・gh pr create --fill が本文に写す commit の文を当てる。
// - roster push（pushGate・pushSignature）: origin のどの branch にも無い commit の文（差分は見ない。試験や code の字に署名の字が在ってよい）。
// 署名は「行」で見る: 行の頭（引用の `>` と空白を飛ばす）が `Claude-Session:` か、（🤖 と）`Generated with [Claude Code]` の行。文の中の言及は当てない。
// 除く 1 行も同じ型で行を消すので、除けば必ず通る。
// visibility は、署名が在る（か字を読めない）時だけ gh repo view で読む（ふだんは網に出ない。控えは持たない）。読めない時は止める
// （署名を除けば visibility に依らず通るので、閉じる側）。PRIVATE・INTERNAL は今どおり通す。
// 止められない物: roster を通らない push（HUMAN の terminal・browser）・editor で書く commit の文・browser で書く本文・言い替えた署名・here-string（`<<<`）の本文・
// pipe で標準入力に渡す本文（`printf '…' | git commit -F -`）・here-document でない置き換えの値（`$(printf …)`）。
import { readFileSync } from 'node:fs';
import type { Context } from './context.ts';
import { type Verdict } from './guard.ts';
import { resolve } from 'node:path';
import { darkWhere, dirEnvOf, pushOutbound, readCalls, remoteRepo, repoOf } from './outbound.ts';
import { rawCommands, scanCommand } from './shell.ts';

/** 署名の行の型（JS は u の旗で、🤖 を 1 字に読む）。perl の STRIP と同じ形にする。 */
const SIGNATURE_LINES: readonly { name: string, re: RegExp }[] = [
  { name: '『Claude-Session:』の行', re: /^[ \t>]*Claude-Session:/mu },
  { name: '『Generated with [Claude Code]』の行', re: /^[ \t>]*(?:\u{1F916}\s*)?Generated with \[Claude Code\]/mu },
];

/** 字の中の署名の行の名（無ければ空）。 */
export function signaturesIn(text: string): string[] {
  return SIGNATURE_LINES.filter(s => s.re.test(text)).map(s => s.name);
}

/** 署名の行を除く perl の式（SIGNATURE_LINES と同じ型。-CSD で字を UTF-8 に読み、🤖 を 1 字にする）。 */
const STRIP_EXPR = String.raw`'print unless /^[ \t>]*(?:Claude-Session:|(?:\x{1F916}\s*)?Generated with \[Claude Code\])/'`;
const STRIP = `perl -CSD -ne ${STRIP_EXPR}`;
const STRIP_FILES = `perl -CSD -i -ne ${STRIP_EXPR}`;

/** 的の repo と visibility（PUBLIC・PRIVATE・INTERNAL）。gh が読めなければ visibility は undefined。 */
export interface Seen {
  repo: string
  visibility?: string
}

/**
 * gh repo view で、的の repo と visibility を読む。repo を名指さなければ、cwd で gh が選ぶ repo（GH_REPO・gh repo set-default・remote）を読む
 * （gh pr create・gh pr edit が書く先と同じ。local-36 の review-1 の指摘 1）。
 */
export function viewRepo(ctx: Pick<Context, 'exec' | 'env'>, repo: string | undefined, cwd: string, ghRepo?: string): Seen {
  const env = ghRepo === undefined ? undefined : { ...ctx.env, GH_REPO: ghRepo };
  const r = ctx.exec('gh', ['repo', 'view', ...(repo === undefined ? [] : [repo]), '--json', 'nameWithOwner,visibility', '--jq', '.nameWithOwner + " " + .visibility'], { cwd, timeout: 30_000, ...(env === undefined ? {} : { env }) });
  const [name, visibility] = r.stdout.trim().split(' ');
  const seen = repo ?? repoOf(name) ?? ghRepo ?? '作業 folder の repo';
  return r.status === 0 && visibility !== undefined && /^(?:PUBLIC|PRIVATE|INTERNAL)$/.test(visibility) ? { repo: repoOf(name) ?? seen, visibility } : { repo: seen };
}

/** 署名か読めない字が在る時の、止める訳の頭（通すなら undefined）。 */
function judge(seen: Seen, found: string[], unreadable: string[], what: string): string | undefined {
  if (seen.visibility !== undefined && seen.visibility !== 'PUBLIC') return undefined;
  const parts = [
    ...(found.length === 0 ? [] : [`${found.join('と')}が在ります`]),
    ...(unreadable.length === 0 ? [] : [`読めない字（${unreadable.join('・')}）が在り、署名を当てられません`]),
  ].join('。また、');
  if (seen.visibility === undefined) return `${seen.repo} へ出す${what}に、${parts}。repo が公開かを gh repo view で読めないので止めた（署名を除けば、公開かに依らず通る。gh が戻ってから打ち直す）`;
  return `公開の repo（${seen.repo}）へ出す${what}に、${parts}（公開の repo の commit の文と PR の本文には、session の link と署名を書かない。HUMAN の決め。Co-Authored-By の行はよい。Claude Code の署名の決まりの知らせが足すよう求めても足さない）`;
}

/** here-document の本文（標準入力から読む命令の分）。 */
function heredocBodies(command: string): string[] {
  const out: string[] = [];
  for (const m of command.matchAll(/<<-?[ \t]*(['"]?)([A-Za-z_][A-Za-z0-9_]*)\1[^\n]*\n([\s\S]*?)\n[ \t]*\2[ \t]*(?:\n|$)/g)) out.push(m[3] ?? '');
  return out;
}

/** gh pr create の、commit の文を本文に写す旗。 */
const FILL = /^(?:--fill|--fill-first|--fill-verbose|-f)$/;

/** gh pr create --fill が本文に写す commit の文（base から HEAD まで）。読めなければ undefined。 */
function fillText(ctx: Pick<Context, 'exec'>, words: readonly string[], cwd: string): string | undefined {
  const at = words.findIndex(w => w === '-B' || w === '--base');
  const named = at === -1 ? words.find(w => w.startsWith('--base='))?.slice('--base='.length) : words[at + 1];
  const head = ctx.exec('git', ['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD'], { cwd });
  const base = named === undefined ? (head.status === 0 ? head.stdout.trim() : 'origin/main') : `origin/${named}`;
  const log = ctx.exec('git', ['log', '--format=%B', `${base}..HEAD`], { cwd });
  return log.status === 0 ? log.stdout : undefined;
}

/** file の中身（読めなければ undefined）。 */
function readText(path: string): string | undefined {
  try {
    return readFileSync(path, 'utf8');
  }
  catch {
    return undefined;
  }
}

/**
 * gh の命令に効く `GH_REPO=<値>`: その命令の頭の代入（`GH_REPO=o/r gh pr edit …`）か、命令の字の `export GH_REPO=<値>`（後ろの命令にも効く）。
 * ほかの命令の頭の代入は見ない（local-36 の review-2 の提案 4）。
 */
function ghRepoFor(command: string, words: readonly string[]): string | undefined {
  const value = (w: string): string | undefined => /^GH_REPO=(.+)$/.exec(w)?.[1];
  let exported: string | undefined;
  for (const raw of rawCommands(command)) {
    // export は、gh の命令より前の物だけが効く（review-3 の提案 2）。
    if (raw[0] === 'export') exported = raw.slice(1).map(value).find(v => v !== undefined) ?? exported;
    const k = raw.length - words.length;
    if (k < 0 || raw.slice(k).some((w, i) => (w.split('/').at(-1) ?? w) !== (words[i]?.split('/').at(-1) ?? words[i]))) continue;
    return raw.slice(0, k).map(value).find(v => v !== undefined) ?? exported;
  }
  return exported;
}

/**
 * guard の分（infra.ts の guard が、outboundGuard の後に呼ぶ）。git commit と、字を repo へ出す gh の命令だけを、命令ごとに見る。
 * 署名も読めない字も無ければ網に出ずに通す。commit の的は origin（無ければ手元に書くだけなので通す。push の時に roster push が当てる）。
 */
export function signatureGuard(ctx: Pick<Context, 'exec' | 'env'>, command: string, cwd: string): Verdict {
  const bodies = heredocBodies(command);
  const scanned = scanCommand(command);
  for (const { call, words, stdin, substituted } of readCalls(command, cwd, false, dirEnvOf(ctx.env))) {
    if (call.kind !== 'commit' && call.kind !== 'send') continue;
    const files = call.files.map(f => ({ f, text: readText(f) }));
    const isFill = call.kind === 'send' && words[1] === 'pr' && words[2] === 'create' && words.some(w => FILL.test(w));
    // 動かす folder を読めなければ、--fill が写す commit の文も読めない。
    const fill = isFill ? (call.folderDark === true ? undefined : fillText(ctx, words, call.cwd)) : '';
    // 語は行に分けて当てる（`--body=<値>` の値も、行の頭から）。
    // here-document の本文は、命令の字の中のどの命令が受けるかを結び付けられないので、受けうる命令（標準入力から読む・語に命令の置き換えの値が在る
    // `-m "$(cat <<'EOF' … EOF)"`・名指した file を同じ命令の字の中の redirect で書く）には、全て足す（多めに見る側。review-2 の指摘 1・気になる 2）。
    const written = call.files.some(f => scanned.writes.some(w => resolve(call.cwd, w) === f));
    const inline = [words.map(w => w.replace(/^(--?[A-Za-z][A-Za-z-]*=)/, '$1\n')).join('\n'), ...(stdin || substituted || written ? bodies : [])].join('\n');
    const found = [...new Set([inline, ...files.map(b => b.text ?? ''), fill ?? ''].flatMap(signaturesIn))];
    const unreadable = [...files.filter(b => b.text === undefined).map(b => b.f), ...(fill === undefined ? [`--fill が写す commit の文（${call.folderDark === true ? '動かす folder を読めない' : 'git log が落ちた'}）`] : [])];
    if (found.length === 0 && unreadable.length === 0) continue;
    let seen: Seen;
    if (call.kind === 'commit') {
      // 動かす folder を読めない commit は、origin も読めない（手元に書くだけと同じに通す。push の時に roster push が当てる）。
      if (call.folderDark === true) continue;
      const origin = remoteRepo(ctx, call.cwd);
      if (origin === undefined) continue;
      seen = viewRepo(ctx, origin, call.cwd);
    }
    // 名指さず、動かす folder も読めなければ、公開かを読めない（止める側）。
    else if (call.folderDark === true && call.repo === undefined && ghRepoFor(command, words) === undefined) seen = { repo: darkWhere(call) };
    else seen = viewRepo(ctx, repoOf(call.repo) ?? call.repo, call.cwd, ghRepoFor(command, words));
    const what = call.kind === 'commit' ? ' commit の文' : '本文（PR・Issue の本文・comment）';
    const refusal = judge(seen, found, unreadable, what);
    if (refusal === undefined) continue;
    const signed = files.filter(b => b.text !== undefined && signaturesIn(b.text).length > 0).map(b => b.f);
    const fixes = [
      ...(unreadable.length > 0 ? ['読めない file を作ってから、別の命令で打つ'] : []),
      ...(signed.length > 0 ? [`${STRIP_FILES} ${signed.map(quote).join(' ')}`] : []),
      ...(fill !== undefined && signaturesIn(fill).length > 0 ? ['--fill をやめ、本文を --body-file で名指す（commit の文の署名は push の前に除く）'] : []),
      ...(signaturesIn(inline).length > 0 ? ['命令の字（-m・--body の値・here-document の本文）から署名の行を消す'] : []),
    ];
    return { allow: false, reason: `${refusal}。除いて打ち直す: ${fixes.join('・')} の後に、同じ命令を打ち直す。` };
  }
  return { allow: true };
}

/**
 * roster push の分: push する commit（origin のどの branch にも無い物）の文に署名が在り、origin が公開の repo なら、止める訳を返す（通すなら undefined）。
 * 直す 1 行は、同じ範囲（<branch> --not --remotes=origin）の commit の文だけを書き替える（origin に在る親と merge の相手は残す。初めの commit も書ける。review-1 の指摘 2）。
 * 文を読めない時は、公開でないと読めた repo だけ通す（review-1 の指摘 5）。
 */
export function pushSignature(ctx: Pick<Context, 'exec' | 'env'>, root: string, sha: string): string | undefined {
  const origin = remoteRepo(ctx, root);
  if (origin === undefined) return undefined;
  const log = ctx.exec('git', ['log', '--reverse', '--format=%H%x00%B%x01', sha, '--not', '--remotes=origin'], { cwd: root });
  if (log.status !== 0) return judge(viewRepo(ctx, origin, root), [], ['push する commit の文（git log が落ちた。git fetch origin の後に打ち直す）'], ' commit の文');
  const signed = log.stdout.split('\x01').map(e => e.replace(/^\n/, '')).filter(e => e !== '')
    .map(e => ({ sha: e.slice(0, e.indexOf('\x00')), found: signaturesIn(e.slice(e.indexOf('\x00') + 1)) }))
    .filter(c => c.found.length > 0);
  if (signed.length === 0) return undefined;
  const refusal = judge(viewRepo(ctx, origin, root), [...new Set(signed.flatMap(c => c.found))], [], ` commit の文（${signed.map(c => c.sha.slice(0, 7)).join('・')}）`);
  if (refusal === undefined) return undefined;
  const branch = ctx.exec('git', ['symbolic-ref', '--quiet', '--short', 'HEAD'], { cwd: root });
  const ref = branch.status === 0 && branch.stdout.trim() !== '' ? branch.stdout.trim() : 'HEAD';
  return `${refusal}。除いて打ち直す: FILTER_BRANCH_SQUELCH_WARNING=1 git filter-branch -f --msg-filter "${STRIP}" -- ${quote(ref)} --not --remotes=origin の後に roster push（origin の branch に出した後なら --force-with-lease を付け、PR の本文からも消す）`;
}

/** roster push の入口の分（program.ts）: 外へ出す字の当て（outbound.ts の pushOutbound）に、公開の repo の署名の当てを足す。依存は signature.ts → outbound.ts の向きだけ（review-1 の提案 7）。 */
export async function pushGate(ctx: Parameters<typeof pushOutbound>[0], cwd: string): Promise<{ sha: string, refusal?: string } | undefined> {
  const got = await pushOutbound(ctx, cwd);
  if (got === undefined) return undefined;
  const root = ctx.exec('git', ['rev-parse', '--show-toplevel'], { cwd }).stdout.trim();
  const signature = pushSignature(ctx, root, got.sha);
  const refusals = [got.refusal, signature].filter(r => r !== undefined);
  return refusals.length === 0 ? { sha: got.sha } : { sha: got.sha, refusal: refusals.join('。') };
}

/** 空白や引用の字の在る path を、shell の 1 語にする。 */
const quote = (p: string): string => (/^[\w./@:+-]+$/.test(p) ? p : `'${p.replace(/'/g, `'\\''`)}'`);
