// Product Manager を CEO に替える名替え（t-pdu8）の段 C1: 新しい名の値を、読む入口で前の名の値に寄せる表と関数。
// C1 の間、roster は新しい値（ceo）を書かない・送らない。読む所の比べる字は前の値のままにして、記録の file・設定・旗を解く入口で寄せる。
// C2 で書く所を新しい値に替える時に寄せる向きを逆にし、C4 で前の名をやめる時にこの表を外す（取り決めは t-pdu8 の plan-3 の 2）。
// cli/src で新しい名の字を持つのは、この file と、命令の別名の宣言（commands/register.ts・program.ts）と、castlist の待ちの種類の型（castlist.ts）だけ（試験が見る）。
import type { Sent } from './commands/messages.ts';
import { WAIT, type HeadingId, type WaitKind } from './protocol.ts';
import { TpmError } from './skill-sets.ts';
import type { State } from './state.ts';

/** 見出しの新しい名 → 前の名。 */
const HEADINGS_RENAMED: Readonly<Record<string, HeadingId>> = { 'ask-ceo': 'ask-pm' };

/** 見出しを前の名に寄せる（新しい名でなければ、そのまま）。 */
export const formerHeading = (heading: string): string => HEADINGS_RENAMED[heading] ?? heading;

/** 送った記録の file。 */
const SENT_LOG = 'log.jsonl';

/** 新しい名の欄を持ちうる、送った記録の 1 行（C2 の roster が書く形）。 */
type SentOnDisk = Sent & { ceoInputAt?: string };

/** 送った記録の 1 行を前の名に寄せる（見出しと、【answer】の行の ceoInputAt）。 */
function formerSent(line: SentOnDisk): Sent {
  const { ceoInputAt, ...rest } = line;
  const heading = formerHeading(rest.heading);
  const pmInputAt = rest.pmInputAt ?? ceoInputAt;
  return { ...rest, heading, ...(pmInputAt === undefined ? {} : { pmInputAt }) };
}

/** 状態の folder の送った記録（log.jsonl）を、前の名に寄せて読む。log.jsonl はみな、これで読む。 */
export const sentLog = (state: Pick<State, 'lines'>): Sent[] => state.lines<SentOnDisk>(SENT_LOG).map(formerSent);

/** 状態の字の新しい頭 → 前の待ちの種類。 */
const WAIT_HEADS_RENAMED: readonly (readonly [string, WaitKind])[] = [['回答待ち(CEO): ', 'pm']];

/** 状態の字から、待ちの種類を引く（新しい頭は前の種類に寄せる）。どの頭でもなければ undefined。 */
export function waitKindOfText(text: string): WaitKind | undefined {
  for (const kind of Object.keys(WAIT) as WaitKind[]) {
    if (text.startsWith(WAIT[kind](''))) return kind;
  }
  return WAIT_HEADS_RENAMED.find(([head]) => text.startsWith(head))?.[1];
}

/** `roster wait` の kind の新しい名 → 前の名。 */
const WAIT_KINDS_RENAMED: Readonly<Record<string, WaitKind>> = { ceo: 'pm' };

/** `roster wait` の kind を前の名に寄せる（新しい名でなければ、そのまま）。 */
export const formerWaitKind = (kind: string): string => WAIT_KINDS_RENAMED[kind] ?? kind;

/** 値の新しい名 → 前の名（返事の相手・設定の手続き・台帳の源と tag・止めの印の by）。 */
const VALUES_RENAMED: Readonly<Record<string, string>> = { 'ceo': 'pm', 'ceo-only': 'pm-only', 'ceo-hand': 'pm-hand' };

/** 値を前の名に寄せる（新しい名でなければ、そのまま）。 */
export const formerValue = (value: string): string => VALUES_RENAMED[value] ?? value;

/** 値を前の名に寄せる。字でない値は、そのまま返す（設定の値など、型を確かめる前の値）。 */
export const formerUnknown = (value: unknown): unknown => typeof value === 'string' ? formerValue(value) : value;

/** 欄の新しい名 ceo の値を、前の名 pm の欄に寄せる（other-tpm の止めの印・監査の page-deleted）。前の名の欄が在れば、それを取る。 */
export function formerPmField<T extends { pm?: string }>(record: T & { ceo?: string }): T {
  const { ceo, ...rest } = record;
  const pm = rest.pm ?? ceo;
  return { ...rest, ...(pm === undefined ? {} : { pm }) } as T;
}

/** 状態の folder の file の前の名 → 新しい名（C2 から新しい名に書く）。 */
export const FILES_RENAMED = { 'pm-relayed.jsonl': 'ceo-relayed.jsonl', 'pm-input.jsonc': 'ceo-input.jsonc' } as const;

/** 1 つの値を持つ file（.jsonc）を読む: 新しい名が在ればそれ、無ければ前の名。 */
export function readRenamed<T>(state: Pick<State, 'read'>, former: keyof typeof FILES_RENAMED): T | undefined {
  return state.read<T>(FILES_RENAMED[former]) ?? state.read<T>(former);
}

/** 1 行 1 件の file（.jsonl）を読む: 前の名の行を先に、新しい名の行を後に並べる（C2 の前に書いた行も読む）。 */
export function linesRenamed<T>(state: Pick<State, 'lines'>, former: keyof typeof FILES_RENAMED): T[] {
  return [...state.lines<T>(former), ...state.lines<T>(FILES_RENAMED[former])];
}

/** 旗の前の名の値と、隠した新しい名の値を 1 つにする（両方を書いて値が違えば断る）。 */
export function formerOption(former: string, renamed: string, a: string | undefined, b: string | undefined): string | undefined {
  if (a !== undefined && b !== undefined && a !== b) throw new TpmError(`${former} と ${renamed} に違う値が書いてあります。どちらか 1 つにしてください`);
  return a ?? b;
}
