// 利用者の役の名替え（Product Manager → CEO は t-pdu8、CEO → HUMAN は local-78）: 前の名の値を、読む入口で今の名の値に寄せる表と関数。
// roster は今の値（human）を書き、読む所の比べる字も今の値にして、前に書かれた記録の file・設定・旗の前の値（ceo と、その前の pm）を、
// ここで今の値に寄せる（t-pdu8 の plan-3 の 2・plan-8 の 2、local-78 の plan-2 の 2）。
// 寄せた値を記録に書き戻さない（過去の記録は替えない）。書き替える所は、寄せずに読み直して触る欄だけを替える（incidents.ts の updateIncident）。
// 前の名を受けるのをやめても（t-sgnw の plan-13 の C4）、過去の記録の値を読むため、この表は残す。
// 欄の名（ceo・ceoInputAt）と状態の file の名（ceo-relayed.jsonl など）は内の名として替えない（local-78 の plan-2 の 1）。
// サービスの間の値（castlist の待ちの種類・artifact-shelf の返事の相手・名簿の上の者の印）も ceo のままで、wire-names.ts が持つ。
// cli/src で前の名の値の字を持つのは、この file と wire-names.ts と、命令の別名の宣言（commands/register.ts・program.ts）だけ（試験が見る）。
import type { Sent } from './commands/messages.ts';
import type { Context } from './context.ts';
import { actor } from './evidence.ts';
import { WAIT, type HeadingId, type WaitKind } from './protocol.ts';
import { TpmError } from './skill-sets.ts';
import { currentSessionRef } from './session.ts';
import type { State } from './state.ts';

/** 見出しの前の名 → 今の名。 */
const HEADINGS_RENAMED: Readonly<Record<string, HeadingId>> = { 'ask-pm': 'ask-human', 'ask-ceo': 'ask-human' };

/** 見出しを新しい名に寄せる（前の名でなければ、そのまま）。 */
export const currentHeading = (heading: string): string => HEADINGS_RENAMED[heading] ?? heading;

/** 送った記録の file。 */
const SENT_LOG = 'log.jsonl';

/** 前の名の欄を持ちうる、送った記録の 1 行（C2 より前の roster が書いた形）。 */
type SentOnDisk = Sent & { pmInputAt?: string };

/** 送った記録の 1 行を新しい名に寄せる（見出しと、【answer】の行の pmInputAt）。 */
function currentSent(line: SentOnDisk): Sent {
  const { pmInputAt, ...rest } = line;
  const heading = currentHeading(rest.heading);
  const ceoInputAt = rest.ceoInputAt ?? pmInputAt;
  return { ...rest, heading, ...(ceoInputAt === undefined ? {} : { ceoInputAt }) };
}

/** 状態の folder の送った記録（log.jsonl）を、新しい名に寄せて読む。log.jsonl は全て、これで読む。 */
export const sentLog = (state: Pick<State, 'lines'>): Sent[] => state.lines<SentOnDisk>(SENT_LOG).map(currentSent);

/** 状態の字の前の頭 → 今の待ちの種類。 */
const WAIT_HEADS_RENAMED: readonly (readonly [string, WaitKind])[] = [['回答待ち(CEO): ', 'human'], ['回答待ち(PM): ', 'human']];

/** 状態の字から、待ちの種類を引く（前の頭は新しい種類に寄せる）。どの頭でもなければ undefined。 */
export function waitKindOfText(text: string): WaitKind | undefined {
  for (const kind of Object.keys(WAIT) as WaitKind[]) {
    if (text.startsWith(WAIT[kind](''))) return kind;
  }
  return WAIT_HEADS_RENAMED.find(([head]) => text.startsWith(head))?.[1];
}

/** `roster wait` の kind の前の名 → 今の名。 */
const WAIT_KINDS_RENAMED: Readonly<Record<string, WaitKind>> = { ceo: 'human', pm: 'human' };

/** `roster wait` の kind を新しい名に寄せる（前の名でなければ、そのまま）。 */
export const currentWaitKind = (kind: string): string => WAIT_KINDS_RENAMED[kind] ?? kind;

/** 値の前の名 → 今の名（返事の相手・設定の手続き・台帳の源と tag・止めの印の by・local-issues の書き手）。 */
const VALUES_RENAMED: Readonly<Record<string, string>> = { 'ceo': 'human', 'ceo-only': 'human-only', 'ceo-hand': 'human-hand', 'pm': 'human', 'pm-only': 'human-only', 'pm-hand': 'human-hand' };

/** 値を新しい名に寄せる（前の名でなければ、そのまま）。 */
export const currentValue = (value: string): string => VALUES_RENAMED[value] ?? value;

/** 値を新しい名に寄せる。字でない値は、そのまま返す（設定の値など、型を確かめる前の値）。 */
export const currentUnknown = (value: unknown): unknown => typeof value === 'string' ? currentValue(value) : value;

/** 欄の前の名 pm の値を、新しい名 ceo の欄に寄せる（Director との道の止めの印・監査の page-deleted）。新しい名の欄が在れば、それを取る。 */
export function ceoField<T extends { ceo?: string }>(record: T & { pm?: string }): T {
  const { pm, ...rest } = record;
  const ceo = rest.ceo ?? pm;
  return { ...rest, ...(ceo === undefined ? {} : { ceo }) } as T;
}

/** 状態の folder の file の新しい名 → 前の名（C2 から新しい名に書く。C2 より前に書いた前の名の file も読む）。 */
export const FILES_RENAMED = { 'ceo-relayed.jsonl': 'pm-relayed.jsonl', 'ceo-input.jsonc': 'pm-input.jsonc' } as const;

/** 1 つの値を持つ file（.jsonc）を読む: 新しい名が在ればそれ、無ければ前の名。 */
export function readRenamed<T>(state: Pick<State, 'read'>, file: keyof typeof FILES_RENAMED): T | undefined {
  return state.read<T>(file) ?? state.read<T>(FILES_RENAMED[file]);
}

/** 1 行 1 件の file（.jsonl）を読む: 前の名の行を先に、新しい名の行を後に並べる（C2 の前に書いた行も読む）。 */
export function linesRenamed<T>(state: Pick<State, 'lines'>, file: keyof typeof FILES_RENAMED): T[] {
  return [...state.lines<T>(FILES_RENAMED[file]), ...state.lines<T>(file)];
}

/** 前の名（命令・旗・値）が使われた記録の file（状態の folder の中。1 行 1 回）。C4 で前の名をやめる時を決める材料（plan-13 の C4）。 */
export const FORMER_NAMES_FILE = 'former-names.jsonl';

/** 前の名が使われた時に stderr に出す 1 行。 */
export const formerNameLine = (used: string, current: string): string => `roster: 前の名 ${used} で打たれました。今の名は ${current} です（動きは同じ）`;

/**
 * 前の名が使われた: 命令の本体より先に、記録に 1 行足し、stderr に 1 行出す（本体が落ちても今の名が見える。動きは替えない）。
 * used・current は打たれた名と今の名（`roster ask pm`・`--pm` など）。write は試験が替える。
 * 設定の値（pm・pm-only）は、命令が読むたびに当たるので、ここには書かない（C4 の前に設定の file を探す）。
 */
export function formerNameUsed(ctx: Pick<Context, 'state' | 'env' | 'now'>, used: string, current: string, write: (line: string) => void = line => process.stderr.write(`${line}\n`)): void {
  const session = currentSessionRef(ctx.env);
  ctx.state.append(FORMER_NAMES_FILE, { at: ctx.now().toISOString(), used, current, ...actor(ctx.env), ...(session === undefined ? {} : { session }) });
  write(formerNameLine(used, current));
}

/** 旗の新しい名の値と、隠した前の名の値を 1 つにする（両方を書いて値が違えば断る）。 */
export function renamedOption(current: string, former: string, a: string | undefined, b: string | undefined): string | undefined {
  if (a !== undefined && b !== undefined && a !== b) throw new TpmError(`${current} と ${former} に違う値が書いてあります。どちらか 1 つにしてください`);
  return a ?? b;
}

/**
 * 旗の今の名の値と、隠した前の名（いくつか）の値を 1 つにする。前の名が使われたら、その名ごとに記録に 1 行足し、stderr に 1 行出す（formerNameUsed）。
 * 違う値が 2 つ書いてあれば断る（renamedOption）。formers は `[前の名, 値]` の並び（`['--ceo', options.ceo]` など）。
 */
export function formerOptions(ctx: Pick<Context, 'state' | 'env' | 'now'>, current: string, value: string | undefined, formers: readonly (readonly [string, string | undefined])[], write?: (line: string) => void): string | undefined {
  // 違う値が 2 つなら、記録を書く前に断る（1 つの旗の内。旗をいくつもまたぐ時は、呼ぶ側が先に全てを renamedOption で確かめる）。
  const merged = formers.reduce((got, [former, given]) => renamedOption(current, former, got, given), value);
  for (const [former, given] of formers) {
    if (given !== undefined) formerNameUsed(ctx, former, current, write);
  }
  return merged;
}
