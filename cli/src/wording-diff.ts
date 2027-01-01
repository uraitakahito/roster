// 文言の確認に渡す差分（AI-141 の段 4）。GitHub の compare の答えの file ごとの patch（JSON が字を返さない file は、同じ範囲の diff の形を分けた patch。local-112）から、見る file を選び、差分の file の字と、足した行の数と指紋を作る。
// 対象外は足した行で決める: lock・画像などの型と、足した行がバージョンの字だけの file（バージョンを上げる変更）を外す。CHANGELOG は字なので対象に残す（計画 plan-2 の 4 の表）。
import { createHash } from 'node:crypto';

/** compare の答えの file 1 つ（patch は、GitHub が大きすぎて付けない file・binary には無い）。 */
export interface CompareFile {
  filename: string
  status: string
  /** file の中身の hash（GitHub の blob の sha。patch の無い file の替わりを指紋で拾う）。 */
  sha?: string
  patch?: string
}

/** compare の答えから持ち帰る欄の jq（patch の字も持ち帰る）。 */
export const WORDING_COMPARE_JQ = '{status, files: [.files[]? | {filename, status, sha, patch}]}';

/** GitHub の compare が 1 度に返す file の上限（越えた分は返らない）。 */
export const COMPARE_FILE_LIMIT = 300;

/** 型で外す file（lock・画像・字形・まとめた script・source map）。 */
const SKIP_PATH = /(?:^|\/)(?:pnpm-lock\.yaml|package-lock\.json|yarn\.lock|Cargo\.lock|go\.sum|poetry\.lock|uv\.lock|composer\.lock|Gemfile\.lock)$|\.(?:png|jpe?g|gif|webp|ico|bmp|pdf|woff2?|ttf|otf|eot|zip|gz|min\.js|min\.css|map)$/i;

/** バージョンの字だけの行（"version": "1.2.3"、version = "1.2.3" など）。 */
const VERSION_LINE = /^\s*"?version"?\s*[:=]\s*["']?v?\d+(?:\.\d+)*(?:[-+][\w.]+)?["']?,?\s*$/i;

/**
 * patch の足した行（`+` で始まる行）の字（頭の `+` を除く）。GitHub の compare の file ごとの patch は `@@` の hunk から始まり、`+++` の見出しを持たないので、
 * `++` で始まる字の行（`+++i;` など）も足した行に数える（review-7 の指摘 4）。
 */
export const addedLines = (patch: string): string[] => patch.split('\n').filter(l => l.startsWith('+')).map(l => l.slice(1));

/** patch の消した行の字（指紋にだけ入れる。消しただけで文の意味が替わる直しを、引き継がないため。review-7 の提案 7）。 */
const removedLines = (patch: string): string[] => patch.split('\n').filter(l => l.startsWith('-')).map(l => l.slice(1));

/** 見ない file 1 つ。unseen は、字が在りうるのに見られない（GitHub が差分の字を返さない）物（対象外にしない。review-9 の指摘 1）。 */
export interface SkippedFile { filename: string, why: string, unseen: boolean }

/** compare が差分の字（patch）を返さず、字が在りうる file（消した file と、型で外す file は除く）。diff の形で取り直す対象（local-112）。 */
export const lacksPatch = (f: CompareFile): boolean => f.status !== 'removed' && !SKIP_PATH.test(f.filename) && (f.patch === undefined || f.patch === '');

/** git の引用した path（`"b/\343\201\202.md"`）を解く。引用していなければそのまま。 */
function unquotePath(raw: string): string {
  if (!raw.startsWith('"') || !raw.endsWith('"') || raw.length < 2) return raw;
  const bytes: number[] = [];
  const body = raw.slice(1, -1);
  const escapes: Record<string, number> = { 'a': 7, 'b': 8, 't': 9, 'n': 10, 'v': 11, 'f': 12, 'r': 13, '"': 34, '\\': 92 };
  for (let i = 0; i < body.length; i++) {
    const c = body[i]!;
    if (c !== '\\') {
      bytes.push(...Buffer.from(c, 'utf8'));
      continue;
    }
    const octal = /^[0-7]{3}/.exec(body.slice(i + 1));
    if (octal !== null) {
      bytes.push(Number.parseInt(octal[0], 8));
      i += 3;
      continue;
    }
    const next = body[i + 1] ?? '';
    bytes.push(escapes[next] ?? next.charCodeAt(0));
    i += 1;
  }
  return Buffer.from(bytes).toString('utf8');
}

/**
 * git の diff の形（compare の `Accept: application/vnd.github.diff`。gh pr diff と同じ字）を、file の名ごとの patch（最初の `@@` から file の終わりまで。compare の patch と同じ形）に分ける（local-112）。
 * 名は `+++ b/<path>` の行で読む（空白を含む名の後ろに git が付けるタブを落とし、git が引用した名を解く）。hunk の切り方は JSON の patch と違うことがあるが、足した行・消した行は同じなので、指紋（addedPrint）は替わらない。消した file（`+++ /dev/null`）と hunk の無い file（binary・名の替えだけ）は入れない。
 * `+++` の行は最初の `@@` より前（見出し）だけで読む（hunk の中の `+++` で始まる字の行は、足した行）。
 */
export function splitDiff(text: string): Map<string, string> {
  const out = new Map<string, string>();
  let name: string | undefined;
  let hunk: string[] | undefined;
  const flush = (): void => {
    if (name !== undefined && hunk !== undefined) {
      while (hunk.length > 0 && hunk.at(-1) === '') hunk.pop();
      out.set(name, hunk.join('\n'));
    }
    name = undefined;
    hunk = undefined;
  };
  for (const line of text.split('\n')) {
    if (line.startsWith('diff --git ')) {
      flush();
      continue;
    }
    if (hunk !== undefined) {
      hunk.push(line);
      continue;
    }
    if (line.startsWith('+++ ')) {
      const path = unquotePath(line.slice(4).replace(/\t$/, ''));
      name = path.startsWith('b/') ? path.slice(2) : undefined;
      continue;
    }
    if (line.startsWith('@@')) hunk = [line];
  }
  flush();
  return out;
}

/** hunk の見出し（`@@ -a,b +c,d @@`）の行の数と、続く行の数が合う patch か（途中で切れた答えを「見た」にしない。review-2 の提案 1）。 */
export function wholePatch(patch: string): boolean {
  let old = 0;
  let neu = 0;
  let seen = false;
  const done = (): boolean => old === 0 && neu === 0;
  for (const line of patch.split('\n')) {
    const head = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/.exec(line);
    if (head !== null) {
      if (!done()) return false;
      old = Number(head[1] ?? '1');
      neu = Number(head[2] ?? '1');
      seen = true;
      continue;
    }
    if (line.startsWith('\\')) continue;
    if (line.startsWith('+')) neu -= 1;
    else if (line.startsWith('-')) old -= 1;
    else if (line.startsWith(' ')) {
      old -= 1;
      neu -= 1;
    }
    else if (line !== '') return false;
    if (old < 0 || neu < 0) return false;
  }
  return seen && done();
}

/** compare が patch を返さなかった file に、diff の形の patch を埋める（取れた file の名も返す）。行の数が hunk の見出しと合わない（途中で切れた）patch は埋めない。 */
export function fillPatches(files: CompareFile[], patches: Map<string, string>): { files: CompareFile[], filled: string[] } {
  const filled: string[] = [];
  const out = files.map((f) => {
    const patch = lacksPatch(f) ? patches.get(f.filename) : undefined;
    if (patch === undefined || patch === '' || !wholePatch(patch)) return f;
    filled.push(f.filename);
    return { ...f, patch };
  });
  return { files: out, filled };
}

/** 行の数え（同じ字の行がいくつ在るか）。引くたびに 1 減らす。 */
class LineBag {
  private readonly counts = new Map<string, number>();
  constructor(lines: string[] = []) {
    for (const l of lines) this.counts.set(l, (this.counts.get(l) ?? 0) + 1);
  }

  /** 在れば 1 つ引いて true。 */
  take(line: string): boolean {
    const n = this.counts.get(line) ?? 0;
    if (n === 0) return false;
    this.counts.set(line, n - 1);
    return true;
  }
}

/** 見直しの差分から除いた file 1 つ（file ごと除いたなら lines は無い）。 */
export interface DroppedFromReview { filename: string, lines?: number }

/**
 * 見直しの差分（前の head...今の head）から、main を取り込んで入ったほかの PR の字を除く（Managing Editor の【edit-request】。local-112）。
 * - 足した行は、今の PR の全ての差分（base...今の head）の足した行に在る物だけを残す。main から入った行は、base と今の head の merge-base に入っているので、今の全ての差分に出ない。衝突を解いて書いた字は、main と違うので今の全ての差分に出て、残る。
 * - 消した行は、今の全ての差分で消した行（base に在った字を消した）か、前の全ての差分（base...前の head）で足した行（前に足した字を取り消した）に在る物だけを残す。main が消した行は、どちらにも無いので除く。
 * - 同じ字の行は数で突き合わせる。行が全て除かれた file と、今の全ての差分に無い file は除く。ただし、前の全ての差分に在って今の全ての差分に無い file は、変更を取り消した file として返す（この file をどう扱うかは呼び手が決める）。
 * - 除く足した行は、消さずに前後の行（頭が空白）に替える（今の head に在る字なので、差分の字の並びが今の head と同じに読める。review-4 の提案 1）。除く消した行は消す。
 * - 字の無い file（patch が無い）と、今か前の全ての差分の patch が無い file は、突き合わせられないので、そのまま残す（見落とすより、多めに見せる方を選ぶ）。
 */
export function ownLines(since: CompareFile[], now: CompareFile[], before: CompareFile[]): { files: CompareFile[], dropped: DroppedFromReview[], withdrawn?: string[] } {
  const nowOf = new Map(now.map(f => [f.filename, f]));
  const beforeOf = new Map(before.map(f => [f.filename, f]));
  const files: CompareFile[] = [];
  const dropped: DroppedFromReview[] = [];
  const withdrawn: string[] = [];
  for (const f of since) {
    const mine = nowOf.get(f.filename);
    if (mine === undefined) {
      if (beforeOf.has(f.filename)) withdrawn.push(f.filename);
      else dropped.push({ filename: f.filename });
      continue;
    }
    const prior = beforeOf.get(f.filename);
    if (f.patch === undefined || f.patch === '' || mine.patch === undefined || mine.patch === '' || (prior !== undefined && (prior.patch === undefined || prior.patch === ''))) {
      files.push(f);
      continue;
    }
    const added = new LineBag(addedLines(mine.patch));
    const removed = new LineBag(removedLines(mine.patch));
    const priorAdded = new LineBag(prior === undefined ? [] : addedLines(prior.patch!));
    let cut = 0;
    const kept = f.patch.split('\n').flatMap((l) => {
      const keep = l.startsWith('+') ? added.take(l.slice(1)) : l.startsWith('-') ? removed.take(l.slice(1)) || priorAdded.take(l.slice(1)) : true;
      if (keep) return [l];
      cut += 1;
      return l.startsWith('+') ? [` ${l.slice(1)}`] : [];
    });
    const left = kept.some(l => l.startsWith('+') || l.startsWith('-'));
    if (!left) {
      dropped.push({ filename: f.filename, lines: cut });
      continue;
    }
    if (cut > 0) dropped.push({ filename: f.filename, lines: cut });
    files.push(cut > 0 ? { ...f, patch: kept.join('\n') } : f);
  }
  return { files, dropped, withdrawn };
}

/** 見る file と、外した file（訳つき）に分ける。refetched は、patch の無い file を diff の形でも取れなかった時（訳の字を替える）。 */
export function pickFiles(files: CompareFile[], options: { refetched?: boolean } = {}): { kept: (CompareFile & { patch: string })[], skipped: SkippedFile[] } {
  const kept: (CompareFile & { patch: string })[] = [];
  const skipped: SkippedFile[] = [];
  for (const f of files) {
    if (f.status === 'removed') continue;
    if (SKIP_PATH.test(f.filename)) {
      skipped.push({ filename: f.filename, why: 'lock・画像などの型', unseen: false });
      continue;
    }
    if (f.patch === undefined || f.patch === '') {
      skipped.push({ filename: f.filename, why: options.refetched === true ? 'GitHub が差分の字を返さない（compare の JSON も diff の形も。binary か大きすぎる）' : 'GitHub が差分の字を返さない（binary か大きすぎる）', unseen: true });
      continue;
    }
    const added = addedLines(f.patch).filter(l => l.trim() !== '');
    if (added.length === 0) continue;
    if (added.every(l => VERSION_LINE.test(l))) {
      skipped.push({ filename: f.filename, why: '足した行がバージョンの字だけ', unseen: false });
      continue;
    }
    kept.push({ ...f, patch: f.patch });
  }
  return { kept, skipped };
}

/** PR の本文のうち、見る行（行の終わりの空白と CR を落とし、空の行を除く。GitHub の画面で保存し直して行の終わりだけが替わっても、指紋が替わらない。review-17 の提案 2）。 */
export function bodyOf(body: string | undefined): string[] {
  return (body ?? '').split('\n').map(l => l.trimEnd()).filter(l => l !== '');
}

/** 差分の file の字と、足した行の数。PR の本文は、頭に足した行として載せる。 */
export function diffText(options: { url: string, head: string, from: string, files: (CompareFile & { patch: string })[], skipped: { filename: string, why: string }[], body?: string, truncated: boolean, notes?: string[] }): { text: string, lines: number } {
  const bodyLines = bodyOf(options.body);
  const out = [
    `# 文言の確認の差分: ${options.url}`,
    `# 見る head: ${options.head}（元: ${options.from}）`,
    '# 見るのは、頭に + の付いた行の字だけ。',
    ...options.skipped.map(s => `# 見ない file: ${s.filename}（${s.why}）`),
    ...(options.notes ?? []),
    // file の字が前の依頼から替わらず、本文だけが替わった見直し（lightboard#205。Managing Editor の相談 #2）。
    ...(options.files.length === 0 && options.skipped.length === 0 && bodyLines.length > 0 ? ['# file の字は前の依頼から替わっていない。見るのは PR の本文だけ。'] : []),
    ...(options.truncated ? [`# GitHub の compare が返す file の上限（${COMPARE_FILE_LIMIT}）に達した。後ろの file は載っていない`] : []),
    '',
  ];
  if (bodyLines.length > 0) out.push('=== PR の本文', ...bodyLines.map(l => `+${l}`), '');
  for (const f of options.files) out.push(`=== ${f.filename}`, f.patch, '');
  const lines = bodyLines.length + options.files.reduce((sum, f) => sum + addedLines(f.patch).length, 0);
  return { text: `${out.join('\n')}\n`, lines };
}

/**
 * 字の指紋（rebase だけで字が前と同じなら、同じ指紋になる）。見る file は、名と足した行と消した行の字。外した file（lock・画像・patch の無い file・バージョンの字だけ）は、名と中身の hash（sha）。
 * 外した file も入れるのは、GitHub が patch を返さない大きな文書の字を替えた時に、前の判定を引き継がないため（review-7 の指摘 2）。
 * PR の本文（空の行を除いた字）も入れる。本文も文言の確認で見るので、本文だけを直した見直しで前の判定を引き継がないため（lightboard#205。Managing Editor の相談 #2）。
 */
export function addedPrint(files: CompareFile[], body = ''): string {
  const hash = createHash('sha256');
  const bodyLines = bodyOf(body);
  if (bodyLines.length > 0) hash.update(`body\n${bodyLines.join('\n')}\n`);
  for (const f of [...files].filter(f => f.status !== 'removed').sort((a, b) => a.filename.localeCompare(b.filename))) {
    hash.update(`${f.filename}\n`);
    const picked = pickFiles([f]).kept[0];
    if (picked === undefined) {
      hash.update(`sha ${f.sha ?? '?'}\n`);
      continue;
    }
    for (const l of addedLines(picked.patch)) hash.update(`+${l}\n`);
    for (const l of removedLines(picked.patch)) hash.update(`-${l}\n`);
  }
  return hash.digest('hex').slice(0, 16);
}
