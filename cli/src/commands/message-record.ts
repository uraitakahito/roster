// 送った記録（log.jsonl の 1 行）を、メッセージの記録（message-records。前の名 pagetray の 3.0.0 から送った記録だけを持つ。先は store.ts の messagesUrl）に写す（PutMessage）。
// HUMAN が、メッセージの記録の画面（画面のサーバーの http://127.0.0.1:8803/messages）で「誰が誰に何を送ったか」を見るための物。
// 写せなくても、送りは止めない: 誤りは投げず、画面にも出さない。写せなかった事だけを、状態の folder の message-record-failures.jsonl に 1 行残す（写せた時は残さない。AI-110 までの名は message-records.jsonl。サーバーの名と取り違えないように替えた。前の file も、写しの打ち直し（commands/mail.ts の recopyRecords）が読む）。
// 残った行は、TPM メンバーの側の片付けが、手元の記録から作り直して打ち直す（1 度写せないと、届いたのに「まだ届いていない」のまま残っていた。t-w6aq）。
// 送る命令（messages.ts の deliver）は、写しを待たずに始め、命令の終わり（program.ts の runProgram）で済むのを待つ（送りを止めない・遅らせないため）。
import { basename } from 'node:path';
import type { Context } from '../context.ts';
import type { Sent } from './messages.ts';
import { pagesRequest, reason, sender, type Reply } from './store.ts';

/** 写しの記録の file（状態の folder の中）。 */
export const MESSAGE_RECORD_FAILURES_FILE = 'message-record-failures.jsonl';
/** AI-110 までの、写しの記録の file の名（前のバージョンが書いた行を、打ち直しが読む）。 */
export const OLD_MESSAGE_RECORD_FAILURES_FILE = 'message-records.jsonl';

/** 写しの記録の 1 行: 写せなかった回と、送り手を付けずに置いた回。 */
export interface MessageRecordNote {
  at: string
  /** 送った記録（log.jsonl）の id。 */
  id: string
  /** 訳の短い字。 */
  reason: string
  /** 送り手の付随する id を外して置き直し、置けた回だけ（記録は置き場に在る。送り手だけが空）。無ければ、写せなかった回。 */
  placed?: 'without-sender'
}

/**
 * 送った後の、メッセージの進み（NATS で運んだ物だけ。受け手の側・TPM メンバーの片付けが、置き場の記録に書き足す）。
 * delivered は hook が本文を渡した、undeliverable は渡し直しの上限を超えた、expired は届かないまま期限で消えた・メンバーを閉じた。
 */
export interface MessageProgress {
  state: 'delivered' | 'undeliverable' | 'expired'
  /** 届いた時刻（ISO）。delivered の時だけ。 */
  deliveredAt?: string
  /** どの時に渡したか（gate・wake・prompt）か、届かずに終わった訳。 */
  via?: string
  /** 受け手に本文を渡した回数（手元の渡した記録の回数）。 */
  deliveries?: number
}

/** 道の入り方の字（置き場の MessageRouteCause。route.ts の CauseBy）。 */
const CAUSE_BY: ReadonlySet<string> = new Set(['opened', 'reply', 'named', 'picked', 'outside']);

/** 置き場が受けるメッセージの id の形（返事の先の id も同じ）。 */
const MESSAGE_ID = /^[A-Za-z0-9._-]{1,128}$/;
/** 置き場が受ける Key の形。 */
const MESSAGE_KEY = /^[A-Za-z0-9._-]{1,255}$/;
/** 置き場が受ける本文の長さ（字。どの長さも Unicode の符号位置で数える）。 */
const TEXT_MAX = 8000;
/** 置き場が受ける送り手・受け手の名の長さ。 */
const PARTY_MAX = 200;
/** 長い本文を切った時に、後ろに付ける字。 */
const CUT_MARK = '…（長いので切った）';
/** 訳の字の上限。 */
const REASON_MAX = 200;

/** 置き場の道の 1 段に置ける字か（`.`・`..` は置き場が断る）。 */
const fits = (form: RegExp, value: string): boolean => form.test(value) && value !== '.' && value !== '..';

/** 字を、頭の max 字（符号位置）までにする。切った時は mark を付ける（合わせて max 字）。 */
function cut(text: string, max: number, mark = ''): string {
  const chars = [...text];
  return chars.length <= max ? text : `${chars.slice(0, max - [...mark].length).join('')}${mark}`;
}

/** 置けなかった答えの訳。2xx なのに本文を読めない答えは、応えないと分ける（置き場には置けているかもしれない）。 */
function refusal(r: Reply): string {
  if (r.unreadable !== undefined) return `置き場が ${r.unreadable} を返したが、答えを読めない（置けたかは分からない）`;
  return r.code === '000' ? '置き場が応えない' : `${r.code} ${reason(r.body)}`;
}

/**
 * 送った記録 1 行を置き場に置く。残す物が無ければ（置けた）undefined、あれば写しの記録に残す欄を返す（投げない）。
 * 状態は、cmux が運んだ行は carried（「ほかの道具で運んだ」。届いたかは置き場に書かない）、NATS で運んだ行（carrier が nats）は waiting（届くのを待っている）。
 * 送り手・受け手の名は、メンバーの Key（TPM メンバーは tpm）。置き場の記録の名は初めの値から替わらないので、替わる居場所の題でなく Key で書く。
 * 送り手の組の無い前のバージョンの行は居場所の題、届くメンバーの分からない行は宛先の字に落とす。どちらも PARTY_MAX 字までに切り、空なら写さない。
 * id の形が置き場の決まりに合わない時は、字を替えずに、写さない。Key・返事の先は、形が合う時だけ付ける。
 * 道の欄（routeId・causeId・causeBy・ceoInputAt。pagetray 4.2.0 から）も、形が合う時だけ写す。4.2.0 より前の置き場は、知らない欄を読み捨てる（置けて、欄だけが無い）。
 * outside の行に道の id は書かない（置き場が 400 で断る。route.ts もそう作るが、前のバージョンの行の写し直しで混ざらないよう、ここでも外す）。
 * relayedAt は、【ask-human】の行に後から書き足す時だけ（{@link copyRelayed}）。
 * 送り手の付随する id は、ページを置く時と同じ（store.ts の sender）。それを置き場が castlist に聞けない（503）・castlist に登録が無いと断った（400 の /sessionRef）時は、
 * 付随する id を外して 1 度だけ置き直す（送り手が空の記録になる）。
 * progress があれば、送った後の進みの書き足し（状態と、届いた時刻・道・回数を足す）。送った側の書き込みではないので、送り手の付随する id は付けない。
 * recopy は、写せなかった物の打ち直し（TPM メンバーの側が打つので、送り手の付随する id は付けない）。
 */
async function put(ctx: Context, sent: Sent, progress?: MessageProgress, project = basename(ctx.state.dir), relayedAt?: string, recopy = false): Promise<Pick<MessageRecordNote, 'reason' | 'placed'> | undefined> {
  if (!fits(MESSAGE_ID, sent.id)) return { reason: 'id の形が、置き場の決まりに合わない（写していない）' };
  const from = cut(sent.sender?.key ?? sent.from, PARTY_MAX);
  const to = cut(sent.recipient?.key ?? sent.to, PARTY_MAX);
  if (from === '' || to === '') return { reason: '送り手か受け手の名が空（写していない）' };
  try {
    // 送った後の書き足し（進み・伝えた時刻）と打ち直し（{@link recopyMessageRecord}）は、送った側の書き込みではないので、送り手の付随する id を付けない。
    const senderIds = progress === undefined && relayedAt === undefined && !recopy ? sender(ctx) : {};
    const send = (ids: Record<string, string>): Promise<Reply> => pagesRequest(ctx, {
      op: 'PutMessage',
      query: new URLSearchParams({ project, id: sent.id, ...ids }),
      message: {
        ...(fits(MESSAGE_KEY, sent.key) ? { key: sent.key } : {}),
        heading: sent.heading,
        from,
        to,
        text: cut(sent.text, TEXT_MAX, CUT_MARK),
        sentAt: new Date(sent.at),
        state: progress?.state ?? (sent.carrier === 'nats' ? 'waiting' : 'carried'),
        ...(progress?.deliveredAt === undefined ? {} : { deliveredAt: new Date(progress.deliveredAt) }),
        ...(progress?.via === undefined ? {} : { via: progress.via }),
        ...(progress?.deliveries === undefined ? {} : { deliveries: progress.deliveries }),
        ...(sent.replyTo !== undefined && fits(MESSAGE_ID, sent.replyTo) ? { replyTo: sent.replyTo } : {}),
        ...routeOf(sent),
        ...(sent.ceoInputAt === undefined ? {} : { ceoInputAt: new Date(sent.ceoInputAt) }),
        ...(relayedAt === undefined ? {} : { relayedAt: new Date(relayedAt) }),
      },
    });
    const placed = (r: Reply): boolean => r.code === '201' || r.code === '200';
    const first = await send(senderIds);
    if (placed(first)) return undefined;
    if (senderIds.session_ref === undefined || (first.code !== '503' && first.unknownSender !== true)) return { reason: refusal(first) };
    const second = await send({});
    return placed(second)
      ? { reason: `送り手を付けずに置いた（${refusal(first)}）`, placed: 'without-sender' }
      : { reason: `${refusal(first)}。送り手を外しても置けない（${refusal(second)}）` };
  }
  catch (e) {
    return { reason: e instanceof Error ? e.message : String(e) };
  }
}

/** 置き場に写す道の欄（形の合う物だけ。outside の行には道の id を付けない）。 */
function routeOf(sent: Sent): { routeId?: string, causeId?: string, causeBy?: string } {
  const by = sent.causeBy !== undefined && CAUSE_BY.has(sent.causeBy) ? sent.causeBy : undefined;
  if (by === 'outside') return { causeBy: by };
  return {
    ...(sent.routeId !== undefined && fits(MESSAGE_ID, sent.routeId) ? { routeId: sent.routeId } : {}),
    ...(sent.causeId !== undefined && fits(MESSAGE_ID, sent.causeId) ? { causeId: sent.causeId } : {}),
    ...(by === undefined ? {} : { causeBy: by }),
  };
}

/** 始めて、まだ済んでいない写し。 */
const pending = new Set<Promise<void>>();

/**
 * 送った記録 1 行を、置き場に写し始める（待たない。送りを止めない・遅らせない）。
 * 写せなかった時と、送り手を付けずに置いた時だけ、MESSAGE_RECORD_FAILURES_FILE に 1 行残す（それも書けなければ、何もしない）。済むのを待つのは {@link messageRecordsSettled}。
 * progress は、送った後の進み（届いた・渡せない・期限切れ）を書き足す時に渡す。
 * project は、記録を持つ project（送った側の状態の folder の名）。ほかの project の TPM メンバーが送った物（roster other-tpm）の進みを、
 * 受けた側が書き足す時に、送った側の project を渡す（無ければ自分の project。同じ id の記録を 2 つの project に分けない）。
 */
export function copyMessageRecord(ctx: Context, sent: Sent, progress?: MessageProgress, project?: string): void {
  track(ctx, sent, put(ctx, sent, progress, project));
}

/**
 * 写せなかった物を、手元の記録から作り直して打ち直し始める（待たない。{@link copyMessageRecord} と同じ。t-w6aq）。
 * 置き場は状態を前へだけ進め、初めの値を保つので、同じ物を何度打ち直しても害は無い。送り手の付随する id は付けない（打つのは TPM メンバーの側）。
 * relayedAt は、【ask-human】を HUMAN に伝えた時刻（手元の記録に在れば。伝えた時刻の写しが落ちた物も戻す）。
 * また写せなければ、写しの記録に新しい行が残り、次の打ち直しで拾われる。
 */
export function recopyMessageRecord(ctx: Context, sent: Sent, progress?: MessageProgress, relayedAt?: string): void {
  track(ctx, sent, put(ctx, sent, progress, undefined, relayedAt, true));
}

/**
 * 写せなかった物を、1 通打ち直して済むのを待ち、写せなかった訳を返す（置けたら undefined。投げない）。写しの記録の file には書かない
 * （roster mail recopy が、名指した folder の file を書かずに打つため）。
 */
export async function recopyNow(ctx: Context, sent: Sent, progress?: MessageProgress, relayedAt?: string): Promise<string | undefined> {
  const note = await put(ctx, sent, progress, undefined, relayedAt, true);
  return note === undefined || note.placed !== undefined ? undefined : note.reason;
}

/** 始めた写しを、済むまで pending に持つ。残す物があれば（写せなかった・送り手を付けずに置いた）写しの記録に 1 行残す（それも書けなければ、何もしない）。 */
function track(ctx: Context, sent: Sent, putting: Promise<Pick<MessageRecordNote, 'reason' | 'placed'> | undefined>): void {
  const copying = putting
    .then((note) => {
      if (note !== undefined) ctx.state.append(MESSAGE_RECORD_FAILURES_FILE, { at: ctx.now().toISOString(), id: sent.id, ...note, reason: cut(note.reason, REASON_MAX) } satisfies MessageRecordNote);
    })
    .catch(() => undefined)
    .finally(() => pending.delete(copying));
  pending.add(copying);
}

/**
 * 【ask-human】の行に、TPM メンバーが HUMAN に伝えた時刻（relayedAt。pagetray 4.2.0 から）を書き足し始める（待たない。{@link copyMessageRecord} と同じ）。
 * 状態は送った時のまま（waiting か carried。置き場は弱い状態に戻さないので、届いた記録を替えない）。送り手の付随する id は付けない。
 */
export function copyRelayed(ctx: Context, sent: Sent, at: string): void {
  track(ctx, sent, put(ctx, sent, undefined, undefined, at));
}

/** 始めた写しが全て済む（置けた・写しの記録に残した）のを待つ。命令の終わりと、試験が呼ぶ。誤りは投げない。 */
export async function messageRecordsSettled(): Promise<void> {
  while (pending.size > 0) await Promise.all(pending);
}
