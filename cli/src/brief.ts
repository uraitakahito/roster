// 依頼書の「課題の概要」の節を確かめる（roster assign が新しいメンバーを起こす前）。
// 節は `<section id="summary">`（tpm/brief-template.md）。字の一致で見て、HTML の parser は使わない。中身の良し悪しは見ない。
import { readFileSync } from 'node:fs';
import type { Context } from './context.ts';
import { pagePath } from './commands/page.ts';
import { prNow } from './pr-now.ts';
import { isPageUrl } from './commands/store.ts';
import { TpmError } from './skill-sets.ts';

/**
 * 依頼書（置き場のページ）の本文と、添える字（--note）の中の PR の今の状態の 1 行（pr-now.ts）。PR の URL が無ければ undefined。
 * 置き場のページでない・読めない依頼書は、添える字だけを見る（ここでは止めない。止めるかは、依頼書を確かめる側が決める）。
 */
export async function briefPrNow(ctx: Context, url: string, note?: string): Promise<string | undefined> {
  // 置き場の外の URL は読まない。置き場のページを読めなくても、送りは止めず、一言の中の PR だけを読む（読めないページは URL の誤りか
  // 置き場の落ちで、メンバーが依頼書を開く時に気づく。読めなかったと書くと、PR と関わらない【brief】にも行が付く）。
  if (!isPageUrl(ctx.env, url)) return prNow(ctx, note);
  let page: string | undefined;
  try {
    const [path = ''] = await pagePath(ctx, url);
    page = readFileSync(path, 'utf8');
  }
  catch {
    page = undefined;
  }
  return prNow(ctx, note, page);
}

/** 概要の節に要る字の数（見出しを除く）。見出しだけの空の節を止めるため。 */
export const SUMMARY_MIN = 40;

const SECTION = /<section\b[^>]*\bid\s*=\s*(["'])summary\1[^>]*>([\s\S]*?)<\/section>/i;

/** 依頼書の HTML の概要の節の字（見出し・tag を除き、空白を詰めた物）。節が無ければ undefined。 */
export function summaryText(html: string): string | undefined {
  const inner = SECTION.exec(html)?.[2];
  if (inner === undefined) return undefined;
  return inner
    .replace(/<(h[1-6])\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 依頼書（置き場のページ）に概要の節があり、SUMMARY_MIN 字以上あるかを確かめる。無ければ、直し方を添えて止まる。 */
export async function assertSummary(ctx: Context, key: string, url: string): Promise<void> {
  if (!isPageUrl(ctx.env, url)) {
    throw new TpmError(`依頼書は置き場のページにしてください（roster page put <file> --kind brief --key ${key} で置き、出た URL を --brief に書く）: ${url}`);
  }
  const [path = ''] = await pagePath(ctx, url);
  const text = summaryText(readFileSync(path, 'utf8'));
  if (text === undefined) {
    throw new TpmError([
      `依頼書（${url}）に課題の概要の節がありません。`,
      `振る前に課題を読み（Jira・GitHub の Issue の Key なら roster issue view <Key>）、依頼書に <section id="summary"> を書いてください（ひな形は tpm/brief-template.md の「課題の概要の節」）。`,
      '課題が無い仕事（t- の Key）では、Product Manager の言葉から概要を書きます。',
    ].join('\n'));
  }
  const length = [...text].length;
  if (length < SUMMARY_MIN) {
    throw new TpmError(`依頼書の課題の概要の節が短すぎます（${length} 字。見出しを除いて ${SUMMARY_MIN} 字以上）。何が求められているかを TPM メンバーの言葉で書いてください: ${url}`);
  }
}
