// roster time <課題の Key>: 課題にかかった時間を、状態の移りの記録（waits.jsonl）から分けて出す。読むだけなので、どのメンバーも打てる。
// 「メンバーを増やして縮んだか」「何を待っていたか」を、後から数で言うための物。出すのは 3 つ:
// - メンバーごと: 状態の字の種類（作業中・PM 待ち など）ごとの時間。メンバーの状態は、次に替えるまで続いたとして数える。
// - 課題（メンバーを束ねて）: 始めから終わりまで・どれかのメンバーが作業中だった時間・長い空き。
// - 長い空き: どのメンバーの記録（状態の移り・送ったメッセージ・検査や guard が止めた回）も動かなかった間。
// 状態の字が「作業中」のまま止まっていた間（host の止まり・利用の上限など）は、状態だけでは見えないので、長い空きで見る。
// 状態の移りは、roster hello・roster wait・送る命令・メッセージキューの止まりが書く（commands/messages.ts の showWait）。
import { isFolderSkipped, type FolderSkipped } from '../config-folders.ts';
import type { Context } from '../context.ts';
import type { GateStop, GuardStop, WaitChange } from '../evidence.ts';
import { ROLES, WAIT, type RoleName, type WaitKind } from '../protocol.ts';
import { repoMemberKeys, staffKey } from '../roster.ts';
import { TpmError } from '../skill-sets.ts';

/** 長い空きとみなす長さの既定（分）。 */
export const GAP_MINUTES = 60;

/** 作業中の種類の名（どれかのメンバーが作業中だった時間に数える）。 */
const WORK = '作業中';
/** Staff Engineer メンバーが、次の頼みを待つ間の名（課題のメンバーが判定を待つ「レビュー待ち」と分ける）。 */
const NEXT_ASK = '次の頼み待ち';
/** 状態の種類（WAIT の字の頭）と、出す名。 */
const NAMES: Record<WaitKind, string> = { work: WORK, pm: 'PM 待ち', tpm: 'TPM 待ち', lead: 'Lead 待ち', review: 'レビュー待ち' };
/** 名を出す順（決まった名。ほかの名は、出てきた順に後ろへ）。 */
const ORDER = [...Object.values(NAMES), NEXT_ASK];
const PREFIXES = (Object.keys(WAIT) as WaitKind[]).map(kind => [kind, WAIT[kind]('')] as const);

/**
 * 状態の字から、種類の名を引く。決まった頭（`作業中: ` など）はその名。Staff Engineer メンバーの `回答待ち(レビュー)` は、次の頼み待ち。
 * どれにも当たらない字（メッセージキューが応えません・メッセージキューの写しが遅れています）は、`:` の前の字をそのまま名にする。
 */
function nameOf(text: string, role: string): string {
  const kind = PREFIXES.find(([, prefix]) => text.startsWith(prefix))?.[0];
  if (kind === undefined) return text.split(/[:：]/)[0]?.trim() || 'ほか';
  return kind === 'review' && role === 'staff-engineer' ? NEXT_ASK : NAMES[kind];
}

/** 時刻の間（ミリ秒の組）。 */
interface Span {
  from: number
  to: number
}

const length = (spans: Span[]): number => spans.reduce((sum, s) => sum + (s.to - s.from), 0);

/** 重なる間をまとめる（どれかのメンバーが作業中だった時間を、重ねて数えないため）。 */
function union(spans: Span[]): Span[] {
  const out: Span[] = [];
  for (const s of [...spans].sort((a, b) => a.from - b.from)) {
    const last = out.at(-1);
    if (last !== undefined && s.from <= last.to) last.to = Math.max(last.to, s.to);
    else out.push({ ...s });
  }
  return out;
}

/** a のうち、b に重なる分の長さ（b は重なりの無い、時刻の順の間）。 */
const overlap = (a: Span[], b: Span[]): number => a.reduce((sum, s) => sum + b.reduce((n, g) => n + Math.max(0, Math.min(s.to, g.to) - Math.max(s.from, g.from)), 0), 0);

/** ミリ秒を「12.3 時間」にする。 */
const hours = (ms: number): string => `${(ms / 3_600_000).toFixed(1)} 時間`;
/** 時刻（ミリ秒）を、ISO の分までにする（UTC）。 */
const stamp = (ms: number): string => `${new Date(ms).toISOString().slice(0, 16)}Z`;

/** メンバー 1 人の、種類の名ごとの間。 */
interface MemberTime {
  key: string
  role: string
  spans: Map<string, Span[]>
}

/** 送った記録の行（読む欄だけ）。 */
interface SentLine {
  at: string
  key?: string
  heading?: string
  sender?: { key: string }
}

/** 課題の最後の記録（時刻と、何の記録か）。 */
interface Mark {
  at: number
  what: string
}

/**
 * 課題の時間の分け。集めるメンバーは、課題の Key・その Staff Engineer メンバー・Tech Lead メンバーが起こした repo のメンバー（とその Staff Engineer メンバー）。
 * メンバーの最後の状態は、課題の最後の記録の時刻まで続いたとして数える。片付けの終わり（【end】）を送った後の状態は、次に作業中になるまで、
 * どの種類にも数えない（メンバーが閉じられるのを待つ間。同じ Key で次のメンバーが起きれば、その名乗りからまた数える。メンバーの交代）。
 * gapMinutes は、長い空きとみなす長さ。
 */
export function time(ctx: Context, key: string, options: { gapMinutes?: number } = {}): string[] {
  const gapMinutes = options.gapMinutes ?? GAP_MINUTES;
  if (!Number.isFinite(gapMinutes) || gapMinutes <= 0) throw new TpmError('--gap は 0 より大きい数（分）にしてください');
  const keys = new Set([key, ...repoMemberKeys(ctx, key)].flatMap(k => [k, staffKey(k)]));
  const mine = (by: string | undefined): boolean => by !== undefined && keys.has(by);
  const waits = ctx.state.lines<WaitChange>('waits.jsonl').filter(l => mine(l.by)).sort((a, b) => a.at.localeCompare(b.at));
  if (waits.length === 0) return [`${key} の状態の記録がありません（waits.jsonl。roster hello・roster wait・送る命令が書く）`];
  // どのメンバーの記録も動かなかった間を見るための、記録の時刻（状態の移り・送ったメッセージ・検査や guard が止めた回）。
  const sent = ctx.state.lines<SentLine>('log.jsonl').filter(l => mine(l.key));
  const marks: Mark[] = [
    ...waits.map(l => ({ at: Date.parse(l.at), what: `状態の移り（${l.by}）` })),
    ...sent.map(l => ({ at: Date.parse(l.at), what: `メッセージ【${l.heading ?? ''}】（${l.key ?? ''}）` })),
    ...ctx.state.lines<GateStop>('gate.jsonl').filter(l => mine(l.by)).map(l => ({ at: Date.parse(l.at), what: `送る前の検査（${l.by}）` })),
    // kind の付いた行（読み飛ばしの記録。t-3sew）は、メンバーの手でないので数えない。
    ...ctx.state.lines<GuardStop | FolderSkipped>('guard.jsonl').filter(l => mine(l.by) && !isFolderSkipped(l)).map(l => ({ at: Date.parse(l.at), what: `guard（${l.by}）` })),
  ].sort((a, b) => a.at - b.at);
  const times = [...new Set(marks.map(m => m.at))];
  const start = times[0] ?? 0;
  const last = marks.at(-1);
  const end = last?.at ?? start;

  // 片付けの終わり（【end】）を送った後の状態は、次に作業中になるまで数えない（メンバーが閉じられるのを待つ間。その間にメッセージキューの止まりの字に
  // 替わっても数えない）。同じ Key で次のメンバーが起きれば（メンバーの交代）、その名乗り（作業中）からまた数える。数える状態なら、その種類の名を返す。
  const ends = sent.filter(l => l.heading === 'end' && (l.sender === undefined || l.sender.key === l.key));
  const counted = (w: WaitChange): string | undefined => {
    const name = nameOf(w.text, w.role);
    if (name === WORK) return name;
    const end = ends.findLast(e => e.key === w.by && e.at <= w.at);
    if (end === undefined) return name;
    return waits.some(o => o.by === w.by && o.at > end.at && o.at < w.at && nameOf(o.text, o.role) === WORK) ? name : undefined;
  };

  const members = new Map<string, MemberTime>();
  const lastOf = new Map<string, WaitChange>();
  const close = (member: MemberTime, change: WaitChange, to: number): void => {
    const from = Date.parse(change.at);
    if (to <= from) return;
    const name = counted(change);
    if (name !== undefined) member.spans.set(name, [...member.spans.get(name) ?? [], { from, to }]);
  };
  for (const w of waits) {
    const member = members.get(w.by) ?? { key: w.by, role: w.role, spans: new Map<string, Span[]>() };
    members.set(w.by, member);
    const before = lastOf.get(w.by);
    if (before !== undefined) close(member, before, Date.parse(w.at));
    lastOf.set(w.by, w);
  }
  for (const [by, change] of lastOf) {
    const member = members.get(by);
    if (member === undefined) continue;
    close(member, change, end);
  }

  const gapMs = gapMinutes * 60_000;
  const gaps: Span[] = times.slice(1).flatMap((at, i) => at - (times[i] ?? at) >= gapMs ? [{ from: times[i] ?? at, to: at }] : []);
  const working = union([...members.values()].flatMap(s => s.spans.get(WORK) ?? []));
  // 空きの間の、メンバーごとの状態（空きの始まりに出ていた字の種類）。何を待って止まっていたかを見る。片付けを終えたメンバーは出さない。
  const stateAt = (ms: number): string => [...members.values()].flatMap((member) => {
    const change = waits.findLast(w => w.by === member.key && Date.parse(w.at) <= ms);
    const name = change === undefined ? undefined : counted(change);
    return name === undefined ? [] : [`${member.key} ${name}`];
  }).join('・') || '無し';
  const label = (role: string): string => Object.hasOwn(ROLES, role) ? ROLES[role as RoleName].label : role;
  const named = (member: MemberTime): string[] => [...ORDER.filter(n => member.spans.has(n)), ...[...member.spans.keys()].filter(n => !ORDER.includes(n))];
  const row = (member: MemberTime): string => `- ${member.key}（${label(member.role)}）  ${named(member).map(name => `${name} ${hours(length(member.spans.get(name) ?? []))}`).join('・')}`;
  return [
    `${key} の時間の分け（${stamp(start)} 〜 ${stamp(end)}。メンバー ${members.size} 人。最後の記録: ${last?.what ?? '無し'}）`,
    `始めから終わりまで: ${hours(end - start)}`,
    `どれかのメンバーが作業中: ${hours(length(working))}（うち、長い空きに重なる分 ${hours(overlap(working, gaps))}。状態が作業中のまま、どのメンバーの記録も動かなかった間）`,
    `長い空き（どのメンバーの記録も ${gapMinutes} 分以上動かなかった間）: ${gaps.length} 回・合わせて ${hours(length(gaps))}`,
    ...gaps.map(g => `  ${stamp(g.from)} → ${stamp(g.to)}  ${hours(g.to - g.from)}（その間の状態: ${stateAt(g.from)}）`),
    'メンバーごと（状態は、次に替えるまで続いたとして数える。メンバーの分を足すと、始めから終わりまでより長くなる）:',
    ...[...members.values()].map(row),
  ];
}
