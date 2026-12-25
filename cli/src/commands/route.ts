// メッセージの道（t-2wz9 の proposal-7。pagetray 4.2.0 の routeId・causeId・causeBy）。
// 道は、1 つの頼みと、そこから出た次の頼み・返事のまとまり。送る命令が、送る行（log.jsonl の Sent）に道の欄を書き、置き場に写す（message-record.ts）。
// 画面（lightboard）が、道の id でメッセージを集め、通った段を描く。往復・持ち手・長さは画面が組む（ここでは組まない）。
// 時刻の近さや本文で元の頼みを推さない（推すとうその道になる）。命令が自分で付けるのは、取り違えようの無い時だけ（返事の先・使われていない問いが 1 つ）。
import { basename, dirname } from 'node:path';
import type { Context } from '../context.ts';
import { TpmError } from '../skill-sets.ts';
import { projectStateDirsIn, State } from '../state.ts';
import type { Sent } from './messages.ts';
import { linesRenamed, sentLog } from '../renamed.ts';

/**
 * 道への入り方（置き場の causeBy と同じ字）。
 * opened はこの頼みが道を開いた、reply は返事の先の道に入った、named は呼ぶ側（TPM メンバー）が --for で元の頼みを名指した、
 * picked は命令が使われていない問い 1 つを選んだ、outside は道に入らない送り。
 */
export type CauseBy = 'opened' | 'reply' | 'named' | 'picked' | 'outside';

/** 送る行に足す道の欄。outside の時は routeId・causeId を持たない。前の記録の道に入った時は、routeId が無いことがある（前の行に道が無い）。 */
export interface Route {
  routeId?: string
  causeId?: string
  causeBy: CauseBy
}

/** 元の頼みが無ければ道を開く見出し（頼みと依頼書）。ほかの見出しは、返事の先が無ければ道に入らない。 */
const OPENERS: ReadonlySet<string> = new Set(['ask-ceo', 'ask-tpm', 'ask-devops', 'ask-other-tpm', 'ask-director', 'instruct', 'ask-review', 'ask-lead', 'brief']);

/** 送る行に足す欄（Sent の routeId・causeId・causeBy）。 */
export const routeFields = (route: Route): Pick<Sent, 'routeId' | 'causeId' | 'causeBy'> => ({
  ...(route.routeId === undefined ? {} : { routeId: route.routeId }),
  ...(route.causeId === undefined ? {} : { causeId: route.causeId }),
  causeBy: route.causeBy,
});

/**
 * 前の行の道に入る。前の行が道に入らない送り（outside）なら、返事も道に入らない（例:【dismiss】への【end】）。
 * 前の行が見つからない・道の欄の無い前の版の行なら、道の id は付けない（後から推して埋めない）。
 */
function follow(parent: Sent | undefined, by: CauseBy, causeId?: string): Route {
  if (by === 'reply' && parent?.causeBy === 'outside') return { causeBy: 'outside' };
  return { ...(parent?.routeId === undefined ? {} : { routeId: parent.routeId }), ...(causeId === undefined ? {} : { causeId }), causeBy: by };
}

/**
 * 名指しも選びも無い送りの道: 返事の先があれば、その道に入る（reply）。無ければ、頼み・依頼書は道を開き（opened。道の id は自分の id）、ほかは道に入らない（outside）。
 * log は、返事の先を探す行（自分の project の log.jsonl。ほかの project の頼みへの返事は、呼ぶ側が {@link replyRoute} で渡す）。
 */
export function defaultRoute(log: () => Sent[], heading: string, id: string, replyTo?: string): Route {
  if (replyTo !== undefined) return follow(log().find(l => l.id === replyTo), 'reply');
  if (OPENERS.has(heading)) return { routeId: id, causeBy: 'opened' };
  return { causeBy: 'outside' };
}

/** 見つかった前の行への返事の道（ほかの project の頼みへの返事。前の行は相手の log.jsonl にある）。 */
export const replyRoute = (parent: Sent): Route => follow(parent, 'reply');

/** 自分の space（状態の folder の名）。 */
const ownSpace = (ctx: Pick<Context, 'state'>): string => basename(ctx.state.dir);

/** ほかの project の TPM メンバーが、自分の project へ送った行（相手の log.jsonl の、宛先の project が自分の物）。読めない folder は飛ばす。 */
export function peerAsksToUs(ctx: Pick<Context, 'state'>): Sent[] {
  const own = ownSpace(ctx);
  return projectStateDirsIn(dirname(ctx.state.dir)).filter(d => basename(d) !== own).flatMap((d) => {
    try {
      return sentLog(new State(d)).filter(l => l.otherProject === own);
    }
    catch {
      return [];
    }
  });
}

/** --for と --no-cause（TPM メンバーの送る命令の旗）。 */
export interface CauseFlags {
  /** 元の頼みの id を名指す（--for）。 */
  for?: string
  /** 命令が使われていない問いを選んで付けるのをやめる（--no-cause）。 */
  noCause?: boolean
}

/** 名指し・選びの結果: 送る行の道（無ければ、送る所の既定の決め）と、結果に出す行。 */
export interface Caused {
  route?: Route
  lines: string[]
}

/** 行の見出しの後の、初めの 1 行（問いを並べる時に出す）。 */
const firstLine = (l: Sent): string => (l.text.slice(l.heading.length + 2).split('\n')[0] ?? '').slice(0, 60);

/** 元の id として、もう使われた id（自分の project の送った行の causeId）。 */
const usedCauses = (log: Sent[]): Set<string> => new Set(log.flatMap(l => l.causeId ?? []));

/** 元の頼みに選ぶ問いの期限（送ってから。古い問いは、応えずに済んだ物が多く、数えると止まりが続く。PR #655 の review-8）。 */
export const CAUSE_WINDOW_MS = 24 * 60 * 60 * 1000;
/** 伝えた時刻を書く【ask-ceo】の期限（CEO の答えは数日かかることがあるので、問いより長い）。 */
export const RELAY_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * まだ開いている問いか: この版の後に送った行（道の欄 causeBy を持つ。前の版の行は、応えたかを記録から決められない）で、期限の内にあり、
 * どの行の返事の先にもなっておらず、送った後にそのメンバーへ【dismiss】が出ていない（片付けた課題の問いは閉じた物と読む）。
 */
function stillOpen(log: Sent[], now: number, windowMs: number): (row: Sent) => boolean {
  const replied = new Set(log.flatMap(l => l.replyTo ?? []));
  const dismissed = log.filter(l => l.heading === 'dismiss');
  return row => row.causeBy !== undefined
    && now - Date.parse(row.at) <= windowMs
    && !replied.has(row.id)
    && !dismissed.some(d => d.key === row.key && d.at > row.at);
}

/** ほかの project の TPM メンバーから来て、中へ回す依頼書の候補にする頼み（仲間の【ask-other-tpm】と、Director との道の【ask-director】【instruct】。t-pdu8 の C2-D）。 */
const PEER_ASKS: ReadonlySet<string> = new Set(['ask-other-tpm', 'ask-director', 'instruct']);

/**
 * 選ぶ候補: まだ開いていて（下の stillOpen。期限は {@link CAUSE_WINDOW_MS}）、元の id としてまだ使われていない問い。
 * devops は、自分の project の【ask-devops】を候補にする（DevOps Engineer メンバーへの依頼書の時）。ほかの project の TPM メンバーから来た頼み（PEER_ASKS）は、
 * 自分の project のメンバーへ回す依頼書の候補にする（相手の TPM メンバーが中へ回す送り。知らせは、どの知らせが中へ回す物かを命令が決められないので選ばない）。
 */
export function openCauses(ctx: Pick<Context, 'state' | 'now'>, devops: boolean): Sent[] {
  const log = sentLog(ctx.state);
  const used = usedCauses(log);
  const open = stillOpen(log, ctx.now().getTime(), CAUSE_WINDOW_MS);
  const mine = devops ? log.filter(l => l.heading === 'ask-devops' && l.launch !== true) : [];
  const theirs = peerAsksToUs(ctx).filter(l => PEER_ASKS.has(l.heading));
  return [...mine, ...theirs].filter(l => open(l) && !used.has(l.id)).sort((a, b) => a.at.localeCompare(b.at));
}

/**
 * TPM メンバーの送り（【brief】【notify】【ask-other-tpm】【notify-other-tpm】）の元の頼みを決める。
 * --for なら、その id の行（自分の project の送った行か、ほかの project の TPM メンバーから来た行）の道に入る（named）。見つからなければ止める（送っていない）。
 * --no-cause なら選ばない。candidates が渡れば、使われていない問いが 1 つの時だけ、それを付けて 1 行出す（picked）。2 つ以上なら止めて並べる（取り違えない）。
 */
export function chooseCause(ctx: Pick<Context, 'state'>, flags: CauseFlags, candidates?: () => Sent[]): Caused {
  if (flags.for !== undefined && flags.noCause === true) throw new TpmError('--for と --no-cause は、どちらか 1 つにしてください。送っていません');
  if (flags.for !== undefined) {
    const id = flags.for;
    const parent = sentLog(ctx.state).find(l => l.id === id) ?? peerAsksToUs(ctx).find(l => l.id === id);
    if (parent === undefined) throw new TpmError(`--for の ${id} は、送った記録（log.jsonl）にも、ほかの project の TPM メンバーから来た物にもありません。id を確かめて打ち直してください。送っていません`);
    // 道を開いた頼み（道の欄の無い前の版の行も）は、その id が道の id（前の版の頼みは、みな元の頼みの無い頼み）。
    const route = parent.routeId === undefined && parent.causeBy === undefined && OPENERS.has(parent.heading) && parent.replyTo === undefined
      ? { routeId: parent.id, causeId: id, causeBy: 'named' as const }
      : follow(parent, 'named', id);
    return { route, lines: [`元の頼み: 【${parent.heading}】${firstLine(parent)}（id ${id}）を名指した`] };
  }
  if (flags.noCause === true || candidates === undefined) return { lines: [] };
  const open = candidates();
  const [only] = open;
  if (only === undefined) return { lines: [] };
  if (open.length > 1) {
    throw new TpmError([
      `元の頼みになりうる、使われていない問いが ${String(open.length)} つあります（取り違えないよう、命令は選びません）。送っていません。`,
      ...open.map(l => `--- ${l.at} 【${l.heading}】${firstLine(l)}（id ${l.id}）`),
      '--- ここまで',
      'この送りの元の頼みを --for <id> で名指すか、どの問いからも出ていない送りなら --no-cause を付けて、打ち直してください',
    ].join('\n'));
  }
  return { route: follow(only, 'picked', only.id), lines: [`元の頼み: 【${only.heading}】${firstLine(only)}（id ${only.id}）を命令が選んだ（違えば、次から --for か --no-cause）`] };
}

/** 伝えた時刻の控え（状態の folder の中。【ask-ceo】の id ごとに初めの 1 行）。読むのは前の名 pm-relayed.jsonl の行も（t-pdu8）。 */
export const RELAYED_FILE = 'ceo-relayed.jsonl';

/** 伝えた時刻の控えの 1 行。 */
export interface Relayed {
  /** 【ask-ceo】の id。 */
  id: string
  /** TPM メンバーが CEO に伝えた時刻（roster wait ceo を打った時刻）。 */
  at: string
}

/** 【ask-ceo】を伝えた時刻（控えの初めの 1 行。前の名の file の行を先に読む）。控えが無ければ undefined。 */
export const relayedAt = (ctx: Pick<Context, 'state'>, id: string): string | undefined => linesRenamed<Relayed>(ctx.state, RELAYED_FILE).find(l => l.id === id)?.at;

/**
 * TPM メンバーが roster wait ceo（CEO に手の操作を頼む --hand の回は除く）を打った時: まだ開いている【ask-ceo】（stillOpen。期限は {@link RELAY_WINDOW_MS}）が 1 つで、まだ伝えた時刻が無ければ、
 * 今を伝えた時刻として控え、置き場のその行に relayedAt を書き足す（copyRelayed。待たない）。結果に出す行を返す。
 * 0 か 2 つ以上なら、どれを伝えたか分からないので書かない（推さない）。
 */
export function markRelayed(ctx: Pick<Context, 'state' | 'now'>, copy: (sent: Sent, at: string) => void): string[] {
  const log = sentLog(ctx.state);
  const isOpen = stillOpen(log, ctx.now().getTime(), RELAY_WINDOW_MS);
  const open = log.filter(l => l.heading === 'ask-ceo' && isOpen(l));
  const [only] = open;
  if (only === undefined || open.length > 1 || relayedAt(ctx, only.id) !== undefined) return [];
  const at = ctx.now().toISOString();
  ctx.state.append(RELAYED_FILE, { id: only.id, at } satisfies Relayed);
  copy(only, at);
  return [`伝えた時刻: 【ask-ceo】${firstLine(only)}（id ${only.id}）に ${at} を書いた`];
}
