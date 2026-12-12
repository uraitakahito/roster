// 文書やコメントの食い違いを見つけた時、repo ごとに直すか挙げるだけかを決める（設定の欄 on-doc-mismatch。t-z82k）。
// 決め方: その repo の設定（集めた folder の設定）→ project の folder の設定 → 既定 report（挙げるだけ）。先に値がある物を使う。
// infra のような「厳しい方を取る」合わせ方にしない（repo ごとに分けるのが目的なので、近い方の宣言が勝つ）。
// メンバーの roster hello・TPM メンバーの roster hello・roster ask review の依頼書・roster report doc-fix は、みなここで決める。
import { OWN_LABEL, sourceLabel, type ConfigSource, type DocMismatch, type RolesConfig } from './config.ts';
import type { Context } from './context.ts';

/** 設定が無い所の扱い。 */
export const DOC_MISMATCH_DEFAULT: DocMismatch = 'report';

/** 扱いの呼び名（出力に書く字）。 */
export const DOC_MISMATCH_LABEL: Record<DocMismatch, string> = { fix: '直す', report: '挙げるだけ' };

/** 決めた扱いと、その出所。 */
export interface DocMismatchRule {
  value: DocMismatch
  /** 出所の字（「roster の設定」「この folder の設定」「既定」）。 */
  from: string
  /** repo の設定の fix が、project の folder にはっきり書いた report を覆う時 true（hello で ⚠ を出す）。 */
  overrides: boolean
}

/** 集めた設定 1 つ（folder 1 つ）の扱い。自分の値 → project の folder の値 → 既定。 */
export function sourceRule(config: Pick<RolesConfig, 'sources'>, source: ConfigSource): DocMismatchRule {
  const project = config.sources[0]?.config.onDocMismatch;
  const own = source.config.onDocMismatch;
  if (own !== undefined) return { value: own, from: `${sourceLabel(source)} の設定`, overrides: source.name !== '' && own === 'fix' && project === 'report' };
  if (project !== undefined) return { value: project, from: `${OWN_LABEL} の設定`, overrides: false };
  return { value: DOC_MISMATCH_DEFAULT, from: '既定', overrides: false };
}

/** 集めた folder のどれにも当たらない repo の扱い（project の folder の値 → 既定）。 */
export function projectRule(config: Pick<RolesConfig, 'sources'>): DocMismatchRule {
  const [own] = config.sources;
  return own === undefined ? { value: DOC_MISMATCH_DEFAULT, from: '既定', overrides: false } : sourceRule(config, own);
}

/** origin の URL から owner/name（`git@github.com:o/r.git`・`https://github.com/o/r` を同じ形に）。読めなければ undefined。 */
export function originRepo(url: string): string | undefined {
  return /[:/]([^/:]+\/[^/]+?)(?:\.git)?\/?$/.exec(url.trim())?.[1];
}

/** folder の origin の owner/name（小文字）。git の repo でない・origin が無ければ undefined。 */
function originOf(ctx: Pick<Context, 'exec'>, dir: string): string | undefined {
  const r = ctx.exec('git', ['remote', 'get-url', 'origin'], { cwd: dir });
  return r.status === 0 ? originRepo(r.stdout)?.toLowerCase() : undefined;
}

/**
 * repo（owner/name。大文字小文字は見ない）の扱い。集めた folder のうち origin がその repo の物（先に集めた方）の扱いを使い、
 * 当たらなければ（集めていない repo・fork で origin が自分の fork・repo が分からない）project の folder の値 → 既定。
 */
export function docMismatchFor(ctx: Pick<Context, 'config' | 'exec'>, repo: string | undefined): DocMismatchRule & { source?: ConfigSource } {
  const want = repo?.toLowerCase();
  const source = want === undefined ? undefined : ctx.config.sources.find(s => originOf(ctx, s.dir) === want);
  return source === undefined ? projectRule(ctx.config) : { ...sourceRule(ctx.config, source), source };
}

/** 扱いの 1 行の字（「挙げるだけ（既定）」）。 */
export const ruleText = (rule: DocMismatchRule): string => `${DOC_MISMATCH_LABEL[rule.value]}（${rule.from}）`;

/**
 * roster hello に出す行。project の folder の扱い（集めていない repo もこれ）を「ほかの repo」とし、それと違う folder だけを扱いと出所でまとめて並べ、覆う時の ⚠ を足す。
 * 例「文書の食い違い: みな直す（この folder の設定）」「文書の食い違い: 直す＝roster（roster の設定）。ほかの repo（この folder を含む）は挙げるだけ（既定）」。
 */
export function docMismatchLines(config: Pick<RolesConfig, 'sources'>): string[] {
  const rest = projectRule(config);
  // 扱いと出所が同じ folder を 1 つにまとめる（集めた順）。
  const groups = new Map<string, { rule: DocMismatchRule, names: string[] }>();
  for (const s of config.sources) {
    const rule = sourceRule(config, s);
    if (rule.value === rest.value && rule.from === rest.from) continue;
    const key = `${rule.value} ${rule.from}`;
    groups.set(key, { rule, names: [...groups.get(key)?.names ?? [], sourceLabel(s)] });
  }
  const parts = [...groups.values()].map(({ rule, names }) => `${DOC_MISMATCH_LABEL[rule.value]}＝${names.join('・')}（${rule.from}）`);
  const warn = config.sources.filter(s => sourceRule(config, s).overrides)
    .map(s => `⚠ ${sourceLabel(s)} は repo の設定で直す（${OWN_LABEL} の設定の report を覆う）`);
  const line = parts.length === 0
    ? `文書の食い違い: みな${ruleText(rest)}`
    : `文書の食い違い: ${parts.join('／')}。ほかの repo（${OWN_LABEL} を含む）は${ruleText(rest)}`;
  return [line, ...warn];
}
