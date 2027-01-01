// 文言の確かめに渡す差分（AI-141 の段 4）。GitHub の compare の答えの file ごとの patch から、見る file を選び、差分の file の字と、足した行の数と指紋を作る。
// 対象外は足した行で決める: lock・画像などの型と、足した行が版の字だけの file（版上げ）を外す。CHANGELOG は字なので対象に残す（計画 plan-2 の 4 の表）。
import { createHash } from 'node:crypto';

/** compare の答えの file 1 つ（patch は、GitHub が大きすぎて付けない file・binary には無い）。 */
export interface CompareFile {
  filename: string
  status: string
  patch?: string
}

/** compare の答えから持ち帰る欄の jq（patch の字も持ち帰る）。 */
export const WORDING_COMPARE_JQ = '{status, files: [.files[]? | {filename, status, patch}]}';

/** GitHub の compare が 1 度に返す file の上限（越えた分は返らない）。 */
export const COMPARE_FILE_LIMIT = 300;

/** 型で外す file（lock・画像・字形・まとめた script・source map）。 */
const SKIP_PATH = /(?:^|\/)(?:pnpm-lock\.yaml|package-lock\.json|yarn\.lock|Cargo\.lock|go\.sum|poetry\.lock|uv\.lock|composer\.lock|Gemfile\.lock)$|\.(?:png|jpe?g|gif|webp|ico|bmp|pdf|woff2?|ttf|otf|eot|zip|gz|min\.js|min\.css|map)$/i;

/** 版の字だけの行（"version": "1.2.3"、version = "1.2.3" など）。 */
const VERSION_LINE = /^\s*"?version"?\s*[:=]\s*["']?v?\d+(?:\.\d+)*(?:[-+][\w.]+)?["']?,?\s*$/i;

/** patch の足した行（`+` で始まり、`+++` の見出しでない行）の字（頭の `+` を除く）。 */
export const addedLines = (patch: string): string[] => patch.split('\n').filter(l => l.startsWith('+') && !l.startsWith('+++')).map(l => l.slice(1));

/** 見る file と、外した file（訳つき）に分ける。 */
export function pickFiles(files: CompareFile[]): { kept: (CompareFile & { patch: string })[], skipped: { filename: string, why: string }[] } {
  const kept: (CompareFile & { patch: string })[] = [];
  const skipped: { filename: string, why: string }[] = [];
  for (const f of files) {
    if (f.status === 'removed') continue;
    if (SKIP_PATH.test(f.filename)) {
      skipped.push({ filename: f.filename, why: 'lock・画像などの型' });
      continue;
    }
    if (f.patch === undefined || f.patch === '') {
      skipped.push({ filename: f.filename, why: 'GitHub が差分の字を返さない（binary か大きすぎる）' });
      continue;
    }
    const added = addedLines(f.patch).filter(l => l.trim() !== '');
    if (added.length === 0) continue;
    if (added.every(l => VERSION_LINE.test(l))) {
      skipped.push({ filename: f.filename, why: '足した行が版の字だけ' });
      continue;
    }
    kept.push({ ...f, patch: f.patch });
  }
  return { kept, skipped };
}

/** 差分の file の字と、足した行の数。PR の本文は、頭に足した行として載せる（確かめる物に入れるが、merge の門では見ない）。 */
export function diffText(options: { url: string, head: string, from: string, files: (CompareFile & { patch: string })[], skipped: { filename: string, why: string }[], body?: string, truncated: boolean }): { text: string, lines: number } {
  const bodyLines = (options.body ?? '').split('\n').filter(l => l.trim() !== '');
  const out = [
    `# 文言の確かめの差分: ${options.url}`,
    `# 見る head: ${options.head}（元: ${options.from}）`,
    '# 見るのは、頭に + の付いた行の字だけ。',
    ...options.skipped.map(s => `# 見ない file: ${s.filename}（${s.why}）`),
    ...(options.truncated ? [`# GitHub の compare が返す file の上限（${COMPARE_FILE_LIMIT}）に達した。後ろの file は載っていない`] : []),
    '',
  ];
  if (bodyLines.length > 0) out.push('=== PR の本文', ...bodyLines.map(l => `+${l}`), '');
  for (const f of options.files) out.push(`=== ${f.filename}`, f.patch, '');
  const lines = bodyLines.length + options.files.reduce((sum, f) => sum + addedLines(f.patch).length, 0);
  return { text: `${out.join('\n')}\n`, lines };
}

/** 見る足した行の指紋（file の名と足した行の字。rebase だけで字が前と同じなら、同じ指紋になる）。PR の本文は入れない（門で見ない）。 */
export function addedPrint(files: (CompareFile & { patch: string })[]): string {
  const hash = createHash('sha256');
  for (const f of [...files].sort((a, b) => a.filename.localeCompare(b.filename))) {
    hash.update(`${f.filename}\n`);
    for (const l of addedLines(f.patch)) hash.update(`${l}\n`);
  }
  return hash.digest('hex').slice(0, 16);
}
