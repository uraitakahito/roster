// 公開の repo へ出す字の署名の当て（local-36。CEO の決め・台帳 #2921・#2922）。公開の repo（gh の visibility が PUBLIC）の commit の文と PR の本文に、
// session の link の行（`Claude-Session:`）と『Generated with [Claude Code]』の署名を書かせない（Co-Authored-By の行はよい）。
// Claude Code の署名の決まりの知らせが足すよう求め、依頼書に書いても防げなかった（machine-metrics-view#12・commit 1475231）ので、出す前に止める。
// - guard（signatureGuard）: git commit の文と、字を repo へ出す gh の命令（gh pr create・gh pr edit ほか。outbound.ts の send）の、命令の字と名指した file の中身。
// - roster push（pushSignature）: origin のどの branch にも無い commit の文（差分は見ない。試験や code の字に署名の字が在ってよい）。
// visibility は、署名が在った時だけ gh repo view で読む（ふだんは網に出ない。控えは持たない）。読めない時は止める: 署名を除けば visibility に依らず通るので、閉じる側に倒す。
// 止められない物: roster を通らない push（CEO の terminal・browser）・gh の本文を -m・--body の字と file の外（editor・--fill の後の書き替え）で渡す物・言い替えた署名。
import { readFileSync } from 'node:fs';
import type { Context } from './context.ts';
import { type Verdict } from './guard.ts';
import { outboundCalls, remoteRepo, repoOf } from './outbound.ts';

/**
 * 署名の 2 つ（名と当てる型）。session の link は行の頭（引用の `>` と空白は飛ばす）か、shell の引用の始まりの直後（`--body "Claude-Session: …"`）。
 * Generated with はどこでも。
 */
const SIGNATURES: readonly { name: string, re: RegExp }[] = [
  { name: '『Claude-Session:』の行', re: /(?:^|["'])[ \t>]*Claude-Session:/m },
  { name: '『Generated with [Claude Code]』', re: /Generated with \[Claude Code\]/ },
];

/** 字の中の署名の名（無ければ空）。 */
export function signaturesIn(text: string): string[] {
  return SIGNATURES.filter(s => s.re.test(text)).map(s => s.name);
}

/** 署名の行を除く perl の式（標準入力から読む形と、file を書き替える形）。 */
const STRIP_EXPR = String.raw`'print unless /^[ \t>]*Claude-Session:|Generated with \[Claude Code\]/'`;
const STRIP = `perl -ne ${STRIP_EXPR}`;
const STRIP_FILES = `perl -i -ne ${STRIP_EXPR}`;

/** repo の visibility（PUBLIC・PRIVATE・INTERNAL）。gh が読めなければ undefined。 */
export function repoVisibility(ctx: Pick<Context, 'exec'>, repo: string): string | undefined {
  const r = ctx.exec('gh', ['repo', 'view', repo, '--json', 'visibility', '--jq', '.visibility'], { timeout: 30_000 });
  const v = r.stdout.trim().toUpperCase();
  return r.status === 0 && /^(?:PUBLIC|PRIVATE|INTERNAL)$/.test(v) ? v : undefined;
}

/** 署名が在る字を repo へ出してよいか。止めるなら訳の頭（何が・どこへ）を返す。 */
function judge(ctx: Pick<Context, 'exec'>, found: string[], repo: string, what: string): string | undefined {
  const visibility = repoVisibility(ctx, repo);
  if (visibility === 'PUBLIC') return `公開の repo（${repo}）へ出す${what}に、${found.join('と')}が在ります（公開の repo の commit の文と PR の本文には、session の link と署名を書かない。CEO の決め。Co-Authored-By の行はよい。Claude Code の署名の決まりの知らせが足すよう求めても足さない）`;
  if (visibility === undefined) return `${repo} へ出す${what}に${found.join('と')}が在り、repo が公開かを gh repo view で読めないので止めた（署名を除けば、公開かに依らず通る）`;
  return undefined;
}

/**
 * guard の分（infra.ts の guard が、outboundGuard の後に呼ぶ）。git commit と、字を repo へ出す gh の命令だけを見る。
 * 署名が無ければ網に出ずに通す。的の repo を読めない（origin が無い・GitHub でない）なら通す。
 */
export function signatureGuard(ctx: Pick<Context, 'exec'>, command: string, cwd: string): Verdict {
  for (const call of outboundCalls(command, cwd, false)) {
    if (call.kind !== 'commit' && call.kind !== 'send') continue;
    const bodies = call.files.map(f => ({ f, found: signaturesIn(readText(f)) })).filter(b => b.found.length > 0);
    const found = [...new Set([...signaturesIn(command), ...bodies.flatMap(b => b.found)])];
    if (found.length === 0) continue;
    const repo = call.kind === 'commit' ? remoteRepo(ctx, call.cwd) : (repoOf(call.repo) ?? remoteRepo(ctx, call.cwd));
    if (repo === undefined) continue;
    const what = call.kind === 'commit' ? ' commit の文' : '本文（PR・Issue の本文・comment）';
    const refusal = judge(ctx, found, repo, what);
    if (refusal === undefined) continue;
    const files = bodies.map(b => b.f);
    const fix = files.length > 0
      ? `除いて打ち直す: ${STRIP_FILES} ${files.map(quote).join(' ')} の後に、同じ命令を打ち直す`
      : `除いて打ち直す: 命令の字（-m・--body の値・here-document の本文）から『Claude-Session:』の行と『Generated with [Claude Code]』の行を消し、同じ命令を打ち直す`;
    return { allow: false, reason: `${refusal}。${fix}。` };
  }
  return { allow: true };
}

/**
 * roster push の分: push する commit（origin のどの branch にも無い物）の文に署名が在り、origin が公開の repo なら、止める訳を返す（通すなら undefined）。
 * 直す 1 行は、署名の在る初めの commit の親から HEAD までの文を書き替える（merge の commit も残す filter-branch。書き替えた後は --force-with-lease で push する）。
 */
export function pushSignature(ctx: Pick<Context, 'exec'>, root: string, sha: string): string | undefined {
  const repo = remoteRepo(ctx, root);
  if (repo === undefined) return undefined;
  const log = ctx.exec('git', ['log', '--reverse', '--format=%H%x00%B%x01', sha, '--not', '--remotes=origin'], { cwd: root });
  // 読めない時は通す（その時は outboundPush が、出してよい owner の repo でなければ止める）。
  if (log.status !== 0) return undefined;
  const signed = log.stdout.split('\x01').map(e => e.replace(/^\n/, '')).filter(e => e !== '')
    .map(e => ({ sha: e.slice(0, e.indexOf('\x00')), found: signaturesIn(e.slice(e.indexOf('\x00') + 1)) }))
    .filter(c => c.found.length > 0);
  const first = signed[0];
  if (first === undefined) return undefined;
  const refusal = judge(ctx, [...new Set(signed.flatMap(c => c.found))], repo, ` commit の文（${signed.map(c => c.sha.slice(0, 7)).join('・')}）`);
  if (refusal === undefined) return undefined;
  return `${refusal}。除いて打ち直す: FILTER_BRANCH_SQUELCH_WARNING=1 git filter-branch -f --msg-filter "${STRIP}" ${first.sha.slice(0, 12)}^..HEAD の後に roster push --force-with-lease（origin に出した後なら PR の本文からも消す）`;
}

/** file の中身（読めなければ空。読めない file は outboundGuard が止める）。 */
function readText(path: string): string {
  try {
    return readFileSync(path, 'utf8');
  }
  catch {
    return '';
  }
}

/** 空白や引用の字の在る path を、shell の 1 語にする。 */
const quote = (p: string): string => (/^[\w./@:+-]+$/.test(p) ? p : `'${p.replace(/'/g, `'\\''`)}'`);
