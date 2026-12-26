// 問いの命令（roster ask の各見出しと、返事を待つ roster instruct）が、返事の要らない知らせを送らないための字の当て（t-9ncz）。
// 返事の要らない知らせを問いで送ると、送り手は回答待ちになり、受け手は本文に従って返さないので、待ちが閉じない（CAPTURE-594）。
import { TpmError } from './skill-sets.ts';

/**
 * 返事が要らないと言う字。「は」「も」か、間を置かずに続く形だけ（「返事の要らない知らせ」のように「の」で続ける形は、
 * 送り分けそのものを話す本文に多いので当てない）。過去の問いの記録（2026-11-21〜12-26）の 27 件を、この形で拾える。
 */
const ONEWAY = /(?:返事|返信|返答|回答|答え|応答)(?:は|も)?(?:要らない|いらない|要りません|いりません|不要|無用)|no (?:reply|response) (?:is )?(?:needed|required)|no need to (?:reply|respond)/i;

/**
 * 引用（話すために写した字）。開きと閉じが揃った物だけを、最短で除く。閉じの無い引用は除かない
 * （閉じを探して文の終わりまで除くと、その後ろの字を見落とす）。`'…'` は英語の略（don't）と混ざるので除かない。
 */
const QUOTES = [/```[\s\S]*?```/g, /`[^`\n]*`/g, /「[^「」]*」/g, /『[^『』]*』/g, /“[^“”]*”/g, /"[^"\n]*"/g];

/** 引用を除いた字。 */
export function unquoted(text: string): string {
  return QUOTES.reduce((rest, quote) => rest.replace(quote, ' '), text);
}

/** 書き手が書いた欄（引用の外）に在る、返事が要らないと言う字（無ければ undefined）。 */
export function onewayWords(fields: readonly (string | undefined)[]): string | undefined {
  for (const field of fields) {
    if (field === undefined) continue;
    const found = ONEWAY.exec(unquoted(field));
    if (found !== null) return found[0];
  }
  return undefined;
}

/** --needs-reply を付けて送った時に出す行。 */
export const NEEDS_REPLY_NOTE = '--needs-reply: 返事の要らない字の当たりを見ずに送った';

/**
 * 問いの命令の字の欄（fields）に、返事が要らないと言う字が在れば、送らずに断る。advice は、その道の待たない送り方（1 文）。
 * needsReply（--needs-reply）なら当てずに通し、出す行を返す。
 */
export function refuseOneway(options: { command: string, heading: string, fields: readonly (string | undefined)[], advice: string, needsReply?: boolean }): string[] {
  if (options.needsReply === true) return [NEEDS_REPLY_NOTE];
  const found = onewayWords(options.fields);
  if (found === undefined) return [];
  throw new TpmError([
    `「${found}」と在ります。返事の要らない知らせを問い（【${options.heading}】）で送ると、返事待ちのまま残ります（受け手は返さず、待ちが閉じない）。`,
    options.advice,
    `返事を待つ問いなら（字は引用や別の話）、${options.command} に --needs-reply を付けて打ち直してください。送っていません`,
  ].join('\n'));
}
