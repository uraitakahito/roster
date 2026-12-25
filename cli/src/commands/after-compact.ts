// roster after-compact: 文脈を圧縮した後に、読み直す物と受け持ちを出す（SessionStart の hook。matcher は compact。guard.ts の guardSettings と codexHooks）。
// hook の標準出力は、圧縮の後の文脈に入る。skill の本文は 5,000 トークンまでしか戻らず、Read で読んだ protocol.md は要約に消えるため（t-ytmq の result-1・plan-6 の PR 2）。
// 読むだけ: 送らない・状態を書かない・名乗らない（roster hello は使わない）。読めない物があっても 0 で終わる（hook が圧縮の後の続きを止めないため）。
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { codexSkillPath } from '../codex.ts';
import { tpmSkill } from '../command.ts';
import type { PaneTitle } from '../config.ts';
import { createContext, type Context } from '../context.ts';
import { envOf } from '../env.ts';
import { branchPrefixes } from '../own-pr.ts';
import { ROLES, type RoleName } from '../protocol.ts';
import { isStaffKey, readRole, subjectOfStaffKey, type RoleRecord } from '../roster.ts';
import { skillSetDir } from '../skill-sets.ts';
import { ownOpenBriefs } from './messages.ts';
import { roleOf } from './infra.ts';
import { openReviewLines } from './review.ts';

/** 開いた PR を探す gh を待つ上限（ミリ秒）。hook が圧縮の後の続きを長く待たせないため（review-12 の提案 3）。 */
export const PR_TIMEOUT_MS = 5000;

/** この file は <repo>/cli/src/commands/after-compact.ts にある。 */
const ROOT = join(import.meta.dirname, '..', '..', '..');

/**
 * 役割の skill の名（Auditor は audit）。TPM メンバーは `/tpm` で、設定の欄 title が director なら `/director` と `/tpm` の 2 つ
 * （`/director` は `/tpm` を読んで従う。roster start が起こす skill と同じ判じ: command.ts の tpmSkill。t-pdu8 の C2）。
 */
const skillNames = (role: RoleName | undefined, title: PaneTitle | undefined): string[] => {
  if (role !== undefined) return [ROLES[role].prompt.slice(1).split(' ')[0] ?? role];
  return tpmSkill(title) === 'director' ? ['director', 'tpm'] : ['tpm'];
};

/** 読み直す file（役割の SKILL.md と _shared/protocol.md）。SKILL.md は core と足した skill セットから探し、無ければ core の path を出す。 */
function rereadPaths(root: string, skillSets: string[], role: RoleName | undefined, title?: PaneTitle): string[] {
  const core = join(skillSetDir(root, 'core'), '.claude', 'skills');
  const skills = skillNames(role, title).map(name => ['core', ...skillSets].map(s => join(skillSetDir(root, s), '.claude', 'skills', name, 'SKILL.md')).find(p => existsSync(p)) ?? join(core, name, 'SKILL.md'));
  return [...skills, join(core, '_shared', 'protocol.md')];
}

/** 頭の行（どのメンバーでも、TPM メンバーでも出す）。tool は、読む道具の名（Claude Code は Read。Codex CLI は shell の cat）。 */
const header = (paths: string[], tool = 'Read'): string[] => [`文脈を圧縮した。続ける前に、次を ${tool} で読み直す:`, ...paths.map(p => `- ${p}`)];

/** Codex CLI のメンバーが読み直す file: 手順書は、自分の場所に置いた読み替えの後の物（roster run-role が起こす時に書く）。決まりは同じ file。 */
const codexHeader = (record: RoleRecord, paths: string[]): string[] => header([codexSkillPath(record.cwd, record.role), ...paths.slice(1)], 'shell の `cat`');

/** 開いた PR を探す gh の引数（答えない時は、同じ検索をメンバーが自分で打つ）。 */
const searchArgs = (prefix: string): string[] => ['search', 'prs', '--author', '@me', '--state', 'open', '--json', 'url,title', '--', `head:${prefix}/`];

/**
 * 自分の開いた PR（own-pr.ts と同じ branch の頭: 課題の Key の小文字と `/`。repo のメンバーは親の課題の Key も）。
 * own-pr.ts は名指した PR の repo で gh pr list を打つが、ここでは repo が分からない（メンバーの居場所の folder は repo でないことが多い）ので、GitHub の検索の head: で repo をまたいで探す。
 * gh には PR_TIMEOUT_MS の上限を付け、越えた・読めない時は、引き直しの 1 行だけを出す。
 */
function openPrLines(ctx: Context, record: RoleRecord, timeout: number): string[] {
  if (record.role === 'sustaining-engineer') return [`受け持ちの PR: ${record.key}`];
  const prefixes = branchPrefixes(isStaffKey(record.key) ? subjectOfStaffKey(record.key) : record.key);
  const found: { url: string, title: string }[] = [];
  for (const prefix of prefixes) {
    const r = ctx.exec('gh', searchArgs(prefix), { timeout });
    let list: unknown;
    try {
      list = r.status === 0 ? JSON.parse(r.stdout) : undefined;
    }
    catch {
      list = undefined;
    }
    if (!Array.isArray(list)) return [`開いた PR は gh search prs --author @me --state open -- "head:${prefix}/" で引き直す`];
    for (const p of list as { url?: unknown, title?: unknown }[]) {
      if (typeof p.url === 'string' && !found.some(f => f.url === p.url)) found.push({ url: p.url, title: typeof p.title === 'string' ? p.title : '' });
    }
  }
  return found.length === 0 ? ['開いた PR: 無し'] : ['開いた PR:', ...found.map(p => `- ${p.url}  ${p.title}`)];
}

/** 受け持ちの行（名簿から引く。名乗りは送らない）。 */
function memberLines(ctx: Context, record: RoleRecord, timeout: number): string[] {
  const reviewKey = isStaffKey(record.key) ? subjectOfStaffKey(record.key) : record.key;
  // 依頼書の数えは、自分の宛先が名簿にある時だけ（無い時に道具へ宛先を聞きに行かない）。
  const open = record.address === undefined ? undefined : ownOpenBriefs(ctx, record).map(b => b.url);
  const reviews = openReviewLines(ctx, reviewKey);
  return [
    `受け持ち: ${record.key}（${ROLES[record.role].label}）`,
    `- 今の依頼書: ${record.brief ?? '無し'}`,
    `- まだ済ませていない依頼書: ${open === undefined ? '分からない（名乗っていない）' : open.length === 0 ? '無し' : open.join('・')}`,
    reviews.length === 0 ? '返していないレビューの頼み: 無し' : `返していないレビューの頼み（roster review list --key ${reviewKey} と同じ行）:`,
    ...reviews.map(l => `- ${l}`),
    ...openPrLines(ctx, record, timeout),
    `引き直し: worktree は git worktree list、ページは roster page list --key ${record.key}`,
  ];
}

/**
 * 圧縮の後に出す行。$ROSTER_KEY が無い（TPM メンバー・メンバーでない Claude Code の session）なら頭の行だけ。名簿に無い Key は、その 1 行を足す。
 * 周りを組めない（設定の誤りなど）時も、頭の行（core の path）と、読めなかった訳の 1 行を出す。
 */
export function afterCompact(make: () => Context = () => createContext(), options: { prTimeoutMs?: number } = {}): string[] {
  const env = process.env;
  let ctx: Context;
  try {
    ctx = make();
  }
  catch (e) {
    return [...header(rereadPaths(ROOT, [], roleOf(env))), `名簿を読めなかった: ${(e as Error).message}`];
  }
  const paths = (role: RoleName | undefined): string[] => header(rereadPaths(ctx.root, ctx.skillSets, role, ctx.config.paneTitle));
  const key = envOf(ctx.env, 'KEY');
  if (key === undefined) return paths(roleOf(ctx.env));
  try {
    // 役割は名簿の行で決める（無ければ $ROSTER_ROLE）。
    const record = readRole(ctx, key);
    if (record === undefined) return [...paths(roleOf(ctx.env)), `受け持ち: ${key}（名簿に居ない）`];
    const head = record.cli === 'codex' ? codexHeader(record, rereadPaths(ctx.root, ctx.skillSets, record.role)) : paths(record.role);
    return [...head, ...memberLines(ctx, record, options.prTimeoutMs ?? PR_TIMEOUT_MS)];
  }
  catch (e) {
    return [...paths(roleOf(ctx.env)), `受け持ちを読めなかった: ${(e as Error).message}`];
  }
}
