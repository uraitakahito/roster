// 字の中の、秘密の決まった形（token・鍵の頭）。artifact-shelf の ci/strings-deny.txt と揃える。
// 字の file を置き場に上げる前の走査（commands/file.ts。後の段で、起動時に読んだ物の写しを置く前の走査も）と、castlist に送る待ちの字を伏せる所（wait-send.ts）が使う。
// 見つけるのは決まった形だけで、人が打った任意のパスワードや、形の決まっていない秘密は見つけない。

/** 秘密の形。 */
export const SECRETS: readonly RegExp[] = [
  /\bgh[pousr]_[A-Za-z0-9]{30,}/,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/,
  /\bsk-[A-Za-z0-9_-]{20,}/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bxox[bp]-[A-Za-z0-9-]{10,}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\bATATT[A-Za-z0-9_=-]{20,}/,
];

/** 伏せた所に置く字。 */
export const MASK = '[伏せた]';

/**
 * 秘密の形に当たる所を MASK に替える。秘密の鍵の頭（BEGIN … PRIVATE KEY）は、そこから後ろを全て伏せる（鍵の本体が続くため）。
 */
export function maskSecrets(text: string): string {
  let out = text;
  for (const re of SECRETS) {
    const global = new RegExp(re.source.startsWith('-----BEGIN') ? `${re.source}[\\s\\S]*` : re.source, 'g');
    out = out.replace(global, MASK);
  }
  return out;
}

/** 字の中で、秘密の形に当たる行の番号（1 から）。 */
export function secretLines(text: string): number[] {
  return text.split('\n').flatMap((line, i) => SECRETS.some(re => re.test(line)) ? [i + 1] : []);
}
