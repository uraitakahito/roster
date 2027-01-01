// 見出しの付いたメッセージを送る命令。送る・課題に記録を書く・状態を替える、を 1 度にする（届いたか・見たかは、送る時には見ない。見た時刻は seen.ts の口が引く）。
// メンバーが打つ物（ask・report・wait）と、TPM メンバーが打つ物（answer・notify・dismiss・show）。brief は命令でなく、assign の中で使う。
// レビューの頼み（roster ask review）と判定（roster report review）は staff.ts にある（課題のメンバーと Staff Engineer メンバーの間を、じかに届ける）。
// Auditor は、成果を roster report audit（HUMAN へじかに出した報告の写し）と roster report decided（HUMAN の決定）で出す。
import { randomUUID } from 'node:crypto';
import { loadavg } from 'node:os';
import { basename } from 'node:path';
import { appendAudit } from '../audits.ts';
import type { Context } from '../context.ts';
import { docMismatchFor, ruleText } from '../doc-mismatch.ts';
import { recordGateStop, recordWait } from '../evidence.ts';
import { addIncident, foldIntoIncident, incidentLine, incidentType, INCIDENT_TYPES, ownIncidents, requireLedger, tagLines, type Incident } from '../incidents.ts';
import { MAX_MINUTES, permitsDir, retryTime } from '../heavy.ts';
import { recordAsk } from '../heavy-asks.ts';
import { AUDIT_KEY, HEAVY_NO_HUMAN, isHumanDirect, HEAVY_TRIAL, HEAVY_WAIT, isTpmRole, message, ROLES, TPM_TITLE, WAIT, WAIT_CLOSE, WAIT_NEXT_BRIEF, WAIT_NEXT_BRIEF_LEAD, WAIT_MEMBER_CLOSE, type HeadingId, type WaitKind } from '../protocol.ts';
import { assertOwnTeam, sweepsOrg, topTpm, isAlive, isRepoMember, ownAddress, readRole, repoMembers, requireRole, requireSelf, requireTpm, requireTpmSide, teamTpmOf, writeRole, type RoleRecord } from '../roster.ts';
import { carriedReviews, clearCarry, latestReview, patchReview, pullKey, readReviews, reviewNote, VERDICTS } from '../reviews.ts';
import { patchWordingAsk, readWordingAsks, WORDING_VERDICTS } from '../wording.ts';
import { assertOwnPr } from '../own-pr.ts';
import { TpmError } from '../skill-sets.ts';
import { outboundRecord } from '../outbound.ts';
import { noteToMarkdown } from '../tracker/github.ts';
import { refuseOneway } from '../oneway-words.ts';
import { present, putWait, waitFile } from '../status.ts';
import { MAX_POINTS, type Note, type NoteKind, type NoteLink } from '../tracker/types.ts';
import { isStorePage, pageOwner, pageParts, replyLine, samePage, waitingByParty, waitingUrls, WAITING_PAGES } from './reply.ts';
import { tidyMail } from './mail.ts';
import { chromePatrol } from './chrome-patrol.ts';
import { staleMail } from './stale-mail.ts';
import { tidyUsage } from './usage.ts';
import { incidentWork, messageWork, sendWork } from './work.ts';
import { reviveStoppedStaff } from './codex-stopped.ts';
import { claudeStopped } from './claude-stopped.ts';
import { heavyNotices } from './heavy-notices.ts';
import { copyMessageRecord, copyRelayed } from './message-record.ts';
import { inputTimeBetween } from './input-time.ts';
import { chooseCause, defaultRoute, markRelayed, openCauses, relayedAt, routeFields, type CauseBy, type CauseFlags, type Caused, type Route } from './route.ts';
import { closeIssue } from './issue.ts';
import { syncPairOf } from './task.ts';
import { markEscalated } from './review-marks.ts';
import { pageKey } from './store.ts';
import { pageTitle } from './page.ts';
import { lookMain, namedList, parsePr } from '../watch.ts';
import { briefPrNow } from '../brief.ts';
import { prNow, PR_NOW_HEAD } from '../pr-now.ts';
import { returnedIds, seenTimes, type SeenAt } from '../seen.ts';
import { claimNamed, deliveredLines, endedLines, gateFile, goneWaiter, markPassed, noticedFile, ownName, passedIds, recipientName, recordDelivered, type Claim, type GateMark, type GoneWaiter, type NoticedMark } from '../mail.ts';
import { MAILROOM_LIMITS, type Counts, type Recipient, type Stored } from '../mailroom/types.ts';
import { partyOf, selfParty, TPM_PARTY, type Party } from '../party.ts';
import { currentWaitKind, sentLog } from '../renamed.ts';
import { isMemberSession, keyOf, rowKeyOf } from '../self.ts';

export { selfParty, TPM_PARTY, type Party } from '../party.ts';

/** 記録の 1 行目の一言に使う長さの上限（メッセージの本文から作るとき）。 */
const SUMMARY_LIMIT = 80;

/** 名簿の行のメンバー。 */

/** 送った命令の出力に添える一言。届いたかは送る時には見ない（相手が手を動かしている間は届かず、空いたら届く）。 */
export const SENT_NOTE = '相手の手が空いた時に届く。送り直さない';

/** 送った記録の 1 行（log.jsonl）。 */
export interface Sent {
  at: string
  key: string
  heading: string
  from: string
  to: string
  text: string
  id: string
  /** 前のバージョンの行だけ: 送った後 2 秒の内に届いたのを見たか。今のバージョンは書かない（見た時刻は seen.ts の口が引き、前の行のこの欄も読む）。 */
  delivered?: boolean
  /** 返事の先のメッセージの id。返事を送る命令が、頼みの行から自分で引く（返事の先の節）。【notify】などは旗（--reply-to）でも受ける。 */
  replyTo?: string
  /**
   * 【brief】の行だけ: 送った時に、済んでいない前の依頼書をどう扱ったか（none は扱う物が無かった）。
   * 前のバージョンが書いた行には無いので、本文の「取り消す: 」で読む（openBriefs）。
   */
  settle?: SettleChoice | 'none'
  /** メンバーからメンバーへじかに送った行（レビューの頼みと判定）。前のバージョンが TPM メンバーへ送った【ask-review】【review】の行には無い。 */
  peer?: true
  /** 送ったメンバー。前のバージョンの行には無い。 */
  sender?: Party
  /**
   * 届くメンバー。前のバージョンの行には無い。前のバージョンの、返事の形（--reply-to）の行では、元の行の送り手（cmux が、返事を元のメッセージの送り手の居場所へ届けた）。
   */
  recipient?: Party
  /**
   * 運んだ道。配りの口で送った行は nats。launch は、メンバーを起こす時の依頼書で渡した頼みの行（配りの口には置いていない）。
   * 無い行は、前のバージョンで連携の道具（cmux）が運んだ古い行。
   */
  carrier?: 'nats' | 'launch'
  /**
   * メンバーを起こす時に渡した頼みの行（新しいメンバーへの最初の依頼書・Staff Engineer メンバーを起こす時のレビューの頼み）。メッセージとしては送っていない。
   * 返事（【done】【review】）の先にするために残す。依頼書の数え（openBriefs）は、この行を積まない（最初の依頼書は名簿の firstBrief で 1 つだけ数え、
   * この行からは id だけを借りる）。まだ見ていない物（unsettled）にも数えない。
   */
  launch?: true
  /** NATS で運んだ行: 配りの受け手の名（受け手のメンバーの組から作った字）。 */
  box?: Recipient
  /** 置いた直後に送る命令が落ちて書けなかった行を、TPM メンバーの側の片付けが、置いた物から足した行（commands/mail.ts の tidyMail）。 */
  recovered?: true
  /**
   * 【notify】と【brief】の行だけ: 問いへの返事でない送り（notify の --no-reply・--keep-open、brief の --keep-open）。この行は、相手のまだ応えていない問いを閉じない（openAsks）。
   * --keep-open は、問いを開いたまま送ると名指した印（t-b6qd）。--no-reply は、開いた問いが無い時だけ送る（あれば止まる）。
   */
  noReply?: true
  /** 【done】の行だけ: メンバーが --briefs で名指して済ませた依頼書の URL（渡された時の字のまま）。無ければ、見ていた依頼書のいちばん古い 1 つを済ませる。 */
  briefs?: string[]
  /** HUMAN の答えの写し（Director の answer が班の TPM へ送る【director-notify】。t-wr54）。往復でないので、director-route list の数え・直近と、答えの組に入れない（director-route.ts の exchanged）。 */
  copy?: true
  /**
   * 道の id（t-2wz9。道を開いた頼みの id）。送る命令が書き、置き場の routeId に写す（pagetray 4.2.0 から。前のバージョンの置き場は読み捨てる）。
   * 前のバージョンの行と、道の欄の無い前の行への返事には無い。
   */
  routeId?: string
  /** 元の頼みの id（この送りを出す元になった頼み。名指した・命令が選んだ時だけ）。置き場の causeId。 */
  causeId?: string
  /** 道への入り方（route.ts の CauseBy）。置き場の causeBy。前のバージョンの行には無い。 */
  causeBy?: CauseBy
  /** 【answer】の行だけ: answer の前の、TPM メンバーの居場所への最後の人の入力の時刻（ISO。input-time.ts）。置き場の ceoInputAt。合う時刻が無ければ無い。 */
  ceoInputAt?: string
  /**
   * 受け手の待つ者が切れていた時の、送り手に出す 1 行（`waiterNotice` が作る）。送る命令の結果にだけ載せ、記録（log.jsonl・置き場）には書かない。
   */
  notice?: string
}

/** Director と部下の TPM メンバーの道の見出し（t-pdu8 の C2-D。t-wr54 で組織の中の送りにした）。 */
export type RouteHeading = 'ask-director' | 'report-director' | 'instruct' | 'director-notify';

/** 置く物に持たせる、送った記録の行（本文と id のほか。JSON の字）の欄の名。 */
export const SENT_LABEL = 'sent';

/** 同じメッセージの 2 度送りとみなす間（秒）。 */
const REPEAT_SECONDS = 30;

/**
 * 同じ差出人が、同じ宛先に、同じ見出し・本文のメッセージを REPEAT_SECONDS 秒の内に送っていたら止まる（返事の先を名指した時は、返事の先も同じ物だけ）。
 * 止まった命令の打ち直しを `;` や `||` で 1 行に続けて書くと、止まらなかった時にも 2 度目が動く（課題の記録も 2 件になる）。
 * 課題に記録を書く命令は、記録の前にもこれを呼ぶ。
 */
// 今は待つ物が無い。形だけ非同期にしておく（呼ぶ側を替えずに、Promise を返す配りの口（mailroom）を待てるように）。
// eslint-disable-next-line @typescript-eslint/require-await
async function assertNotRepeat(ctx: Context, id: HeadingId, from: string, to: string, body: string, replyTo?: string, tail?: string): Promise<void> {
  // 命令が足した PR の今の行（pr-now.ts）は、比べる前にどちらからも除く（読んだ時刻・状態が違っても、同じ本文と見る）。
  const text = message(id, withoutPrNow(body));
  // 送る時に本文の後ろへ足しうる物（【end】の「課題を閉じられなかった」）は、足した本文も同じと見る。
  const sameText = (logged: string): boolean => {
    const sent = withoutPrNow(logged);
    return sent === text || (tail !== undefined && sent.startsWith(`${text}${tail}`));
  };
  const since = ctx.now().getTime() - REPEAT_SECONDS * 1000;
  // 返事の先を名指さずに呼んだ時（送る前の検査。返事の先は、送る所で命令が引く）は、返事の先を問わずに比べる:
  // 命令が引いた返事の先は、1 度目が頼みを済ませると 2 度目には違う物になるので、比べると 2 度送りを見逃す。
  // メンバーを起こす時の頼みの行（launch）は、送った物ではないので比べない（起こした直後に、同じ依頼書を【brief】で送り直せる）。
  const same = sentLog(ctx.state).findLast(l => l.launch !== true && l.from === from && l.to === to && sameText(l.text) && (replyTo === undefined || l.replyTo === replyTo));
  if (same === undefined || Date.parse(same.at) < since) return;
  recordGateStop(ctx, 'repeat', same.id);
  throw new TpmError(`同じ【${id}】を、${same.at} にもう送っています（id ${same.id}）。2 度目は送っていません。\n打ち直しを ; や || で 1 行に続けて書いていないか確かめてください。もう 1 度送る必要があれば、${REPEAT_SECONDS} 秒待つか、中身を変えて打つ。`);
}

/** 【end】の本文の後ろに、閉じられなかった事を足す時の区切り（reportEnd）。 */
const END_TAIL = '／';

/** メンバーが TPM メンバーへ送る物の 2 度送りを見る（課題に記録を書く前に呼ぶ）。 */
const notRepeatToTpm = async (ctx: Context, self: RoleRecord, id: HeadingId, body: string): Promise<void> => assertNotRepeat(ctx, id, self.title, requireTpm(ctx, self).address, body);

/**
 * NATS で送れる本文の長さ（字。JavaScript の字の長さ＝UTF-16 で数える。hook が 1 度に渡す字の上限（commands/mail.ts の CONTEXT_MAX）と
 * 同じ数え方にして、絵文字の多い本文が hook の上限を超えないようにする。符号位置で数える置き場の上限（8,000）より、きつい側）。
 */
const NATS_TEXT_MAX = 8000;

/** メッセージキュー（NATS）が応えない時の誤り（queueDown が作る。roster report incident だけが、これを受けて台帳に書いて進む）。 */
export class QueueDownError extends TpmError {}

/** メッセージキュー（NATS）が応えない時の誤り。居場所の状態にも出し、gate.jsonl（種類 queue）に残す。not は「送っていません」などの字。 */
export function queueDown(ctx: Context, not: string, e: unknown): QueueDownError {
  // 状態の移りの記録（waits.jsonl）にも残す（roster time が、止まっていた間を、前の状態に数えないように）。
  showWait(ctx, 'メッセージキューが応えません');
  recordGateStop(ctx, 'queue', `down: ${e instanceof Error ? e.message : String(e)}`.slice(0, 200));
  return new QueueDownError(`メッセージキューが応えません。${not}（${e instanceof Error ? e.message : String(e)}）。${queueDownNext(ctx)}、動いてから同じ命令を打ち直してください`);
}

/**
 * メッセージキューが応えない時に、次にする事の字。メンバー（$ROSTER_KEY がある）は、TPM メンバーにも送れず、HUMAN にじかに聞かない決まりなので、
 * 止まった事を返答に書く（決まりの文の「メッセージキューが応えない時」と同じ）。TPM メンバーは、HUMAN に確かめる。
 */
const queueDownNext = (ctx: Pick<Context, 'env'>): string => keyOf(ctx.env)
  ? 'TPM メンバーにも送れないので、止まった事を返答に書き（メッセージキュー（NATS）が動いているかは、HUMAN が確かめる）'
  : 'メッセージキュー（NATS）が動いているかを HUMAN に確かめ';

/**
 * メッセージを配りの口（NATS）に置き、作った id を返す。長すぎる本文は置かずに誤り。配りの口が誤りなら、置けていないとして止まる（queueDown）。
 * labels は、送った側の記録の欄（deliver の注）。
 */
async function post(ctx: Context, id: string, box: Recipient, from: string, text: string, replyTo: string | undefined, labels: Record<string, string>): Promise<string> {
  const length = text.length;
  if (length > NATS_TEXT_MAX) throw new TpmError(`本文が長すぎます（${length} 字。メッセージキューで送れるのは ${NATS_TEXT_MAX} 字まで）。長い本文はページに書いて（roster page put）、URL を送ってください。送っていません`);
  try {
    await (await ctx.mailroom()).put({ id, from, to: box, text, ...(replyTo === undefined ? {} : { replyTo }), labels });
  }
  catch (e) {
    throw queueDown(ctx, '送っていません', e);
  }
  return id;
}

/**
 * 課題に記録を書く前に、送れるかを確かめる: 配りの口へ軽い問いを 1 つ打つ。応えなければ「メッセージキューが応えません。送っていません」で止める
 * （記録を書いた後で、置けずに止まらないように）。受け手の名乗りは見ない（メッセージは、いつも配りの口に置く）。
 * 受け手の名が作れない組（長い）も、ここで止める（recipientName の誤り。記録を書いた後に、置く所で止まらないように）。
 */
async function assertReachable(ctx: Context, party: Party): Promise<void> {
  recipientName(party);
  try {
    await (await ctx.mailroom()).lag();
  }
  catch (e) {
    throw queueDown(ctx, '送っていません', e);
  }
}

/**
 * メッセージを送り、送った記録を log.jsonl に足す。recipient は届くメンバー、extra は記録の行に足す欄。
 * 足した行は、置き場にも写す（message-record.ts。待たない。写せなくても、送った事と log.jsonl は変わらない）。
 * 運ぶ道は、いつも配りの口（NATS）。受け手の名（mail.ts の recipientName）の箱に置く。受け手の名乗りが効いているかは見ない
 * （名乗る前のメンバー宛ても置く。メンバーの hook が後で渡す）。名が作れない組（長い）は、誤りで止まる（送っていない）。
 * 返事の形（replyTo）でも、届くメンバーは recipient のまま。replyTo は、記録の行と置く物に残す。
 * 置く物には、送った側の記録の欄（Key・見出し・送り手と受け手の Key・送った時刻）を持たせる（commands/mail.ts の sentFrom が読む）。
 * to は、記録の行に残す居場所の宛先（運ぶのには使わない）。
 */
async function deliver(ctx: Context, id: HeadingId, key: string, from: string, to: string, body: string, recipient: Party, replyTo?: string, extra: SentExtra = {}): Promise<string> {
  return sentNote(await deliverSent(ctx, id, key, from, to, body, recipient, replyTo, extra));
}

/** 送った命令の結果に出す行。受け手の待つ者が切れていれば、その 1 行（notice）を 2 行目に足す。 */
const sentNote = (sent: Sent): string => `送った: 【${sent.heading}】→ ${sent.to}（${SENT_NOTE}）${sent.notice === undefined ? '' : `\n${sent.notice}`}`;

/**
 * 送る行に足す欄。route は、名指し・選びで決めた道（無ければ、返事の先と見出しから決める。route.ts の defaultRoute）。
 */
export type SentExtra = Pick<Sent, 'settle' | 'peer' | 'briefs' | 'noReply' | 'ceoInputAt' | 'copy'> & { route?: Route };

/**
 * {@link deliver} と同じに送り、送った記録の行を返す（送った id を、頼みの記録に書く所が使う）。
 * 置いた後に、受け手の待つ者が切れていないかを見て（{@link waiterNotice}）、切れていれば返す行の notice に載せる。
 * plain は、送る命令の中から送る知らせ（待つ者が切れた【incident】）の印: 2 度送りの検査と、待つ者を見る所を通さない（入れ子に止まらないため）。
 */
async function deliverSent(ctx: Context, id: HeadingId, key: string, from: string, to: string, body: string, recipient: Party, replyTo?: string, extra: SentExtra = {}, plain = false): Promise<Sent> {
  if (!plain) await assertNotRepeat(ctx, id, from, to, body, replyTo);
  const text = message(id, body);
  const box = recipientName(recipient);
  // id は置く前に作る（道を開く頼みは、自分の id が道の id。置く物の送った行にも道の欄を持たせ、受け手の書き足しと相手の project の返事が同じ道を引く）。
  const messageId = randomUUID();
  const { route, ...rest } = extra;
  const routed = routeFields(route ?? defaultRoute(() => sentLog(ctx.state), id, messageId, replyTo));
  // 置く物に、置き場の記録に要る欄を持たせる（受け手の側が、この session の log.jsonl を読まずに、同じ値の記録を書き足せるように。
  // 受け手が待っていると、こちらが log.jsonl に書く前に、受け手の書き足しが置き場に先に着くことがある）。
  const at = ctx.now().toISOString();
  const line: Omit<Sent, 'text' | 'id'> = {
    at,
    key,
    heading: id,
    from,
    to,
    ...(replyTo === undefined ? {} : { replyTo }),
    ...rest,
    ...routed,
    sender: selfParty(ctx.env),
    recipient,
    carrier: 'nats',
    box,
  };
  // 送った記録の行（本文と id のほか）も持たせる: 置いた直後にこの命令が落ちて log.jsonl に書けなかった時に、
  // TPM メンバーの側の片付け（commands/mail.ts の tidyMail）が、同じ行を足せるように。
  const labels = { key, heading: id, from: selfParty(ctx.env).key, at, to: recipient.key, [SENT_LABEL]: JSON.stringify(line) };
  const sentId = await post(ctx, messageId, box, from, text, replyTo, labels);
  const sent: Sent = { ...line, text, id: sentId };
  ctx.state.append('log.jsonl', sent);
  copyMessageRecord(ctx, sent);
  if (plain) return sent;
  const notice = await waiterNotice(ctx, box, recipient, id);
  return notice === undefined ? sent : { ...sent, notice };
}

/** 切れた待つ者の台帳の件に付ける tag（tpm/SKILL.md が、この字で見分ける）。 */
export const GONE_WAITER_TAG = '待つ者が切れた';

/**
 * 誤りの訳の、初めの 1 文（送る命令の誤りは「打ち直してください」まで続くが、メッセージはもう置いてあるので、打ち直しを促す字を送り手に見せない）。
 */
const reasonOf = (e: unknown): string => (e instanceof Error ? e.message : String(e)).split('。')[0] ?? '';

/** 時刻を `12-11 19:56Z` の形に。 */
const shortTime = (at: Date): string => `${at.toISOString().slice(5, 16).replace('T', ' ')}Z`;

/**
 * 置いた後に、受け手の待つ者が切れていないかを見る（mail.ts の goneWaiter。t-569v）。切れていれば、送り手に出す 1 行を返す。
 * 同じ印の切れは、台帳と TPM メンバーへの知らせを 1 度だけにする（知らせた印の file。noticedFile）:
 * 送り手が TPM メンバーでなければ台帳に 1 件書いて【incident】を送り、TPM メンバーなら台帳だけ（出た行で知る）。受け手が TPM メンバーの時も台帳だけ
 * （TPM メンバーは起きないので、【incident】は届かない）。
 * メッセージはもう置いてあるので、ここで落ちた物（見る・台帳・知らせ）は、どれも命令を止めず、落ちた事を行に書くだけにする。
 */
async function waiterNotice(ctx: Context, box: Recipient, recipient: Party, heading: HeadingId): Promise<string | undefined> {
  let gone: GoneWaiter | undefined;
  try {
    gone = await goneWaiter(ctx, box);
  }
  catch (e) {
    return `⚠ 待つ者を見られなかった（${reasonOf(e)}）`;
  }
  if (gone === undefined) return undefined;
  const head = `⚠ ${whoOf(ctx, recipient)}は ${shortTime(gone.since)} から手を止めていますが、起こす待つ者が居ません。人が入力するまで届きません（送り直さない）。`;
  const hint = '問いや権限の画面で止まっていることもあります（HUMAN に、画面を見て、問いなら答える・空いていれば 1 行送る、と頼む）';
  let told: string;
  try {
    told = await noticeGone(ctx, box, recipient, gone, heading);
  }
  catch (e) {
    told = `台帳と TPM メンバーへの知らせに落ちた（${reasonOf(e)}）。`;
  }
  return `${head}${told}${hint}`;
}

/** 受け手が TPM 側の行（TPM メンバー・Director）か。roster が起こしていない session の組（TPM_PARTY）も TPM 側と読む。 */
function isTpmParty(ctx: Context, recipient: Party): boolean {
  return recipient.key === TPM_PARTY || isTpmRole(readRole(ctx, recipient.key)?.role);
}

/** 行に出す受け手の呼び名（TPM 側は、組の Key でなく「TPM メンバー」）。続く字との間の空白も付ける（Key の後だけ）。 */
function whoOf(ctx: Context, recipient: Party): string {
  return isTpmParty(ctx, recipient) ? 'TPM メンバー' : `${recipient.key} `;
}

/** 切れた待つ者を、台帳に書き、要れば TPM メンバーに知らせる（同じ印は 1 度だけ）。送り手に出す行の中ほどの字を返す。 */
async function noticeGone(ctx: Context, box: Recipient, recipient: Party, gone: GoneWaiter, heading: HeadingId): Promise<string> {
  const { mark } = gone;
  const noticed = ctx.state.read<NoticedMark>(noticedFile(box));
  if (noticed?.pid === mark.pid && noticed.started === mark.started) return `知らせ済み（台帳 #${noticed.n}）。`;
  const fromTpm = !isMemberSession(ctx.env);
  const toTpmSelf = isTpmParty(ctx, recipient);
  const text = `${whoOf(ctx, recipient)}の待つ者が切れていた（${shortTime(gone.since)} から手を止めている。印の pid ${mark.pid}）。【${heading}】を送った時に命令が見つけた。人が入力するまで、メッセージは渡らない`;
  const incident = addIncident(ctx, { key: recipient.key, source: 'report', type: 'reliability', tags: [GONE_WAITER_TAG], text });
  ctx.state.write(noticedFile(box), { pid: mark.pid, started: mark.started, at: ctx.now().toISOString(), n: incident.n } satisfies NoticedMark);
  // castlist の仕事の表へは、台帳に書いたら必ず送る（reportIncident と同じ。中で呑む。t-569v review-8 の指摘 3）。
  await sendWork(ctx, incidentWork(ctx, incident));
  if (fromTpm) return `台帳に書きました（#${incident.n}）。`;
  if (toTpmSelf) return `台帳に書きました（#${incident.n}。TPM メンバーは起きないので、知らせは送っていない）。`;
  const self = requireSelf(ctx);
  const counts = tagLines(ctx, incident);
  try {
    const tpm = requireTpm(ctx, self);
    await deliverSent(ctx, 'incident', self.key, self.title, tpm.address, incidentBody(incident, counts), partyOf(tpm), undefined, {}, true);
  }
  catch (e) {
    return `台帳に書いたが（#${incident.n}）、TPM メンバーへの知らせに落ちた（${reasonOf(e)}）。`;
  }
  return `TPM メンバーに知らせました（台帳 #${incident.n}）。`;
}

/**
 * メンバーを起こす時に渡した頼み（新しいメンバーへの最初の依頼書・Staff Engineer メンバーを起こす時のレビューの頼み）を、送った記録に 1 行残し、作った id を返す。
 * 配りの口には置かない（中身は、起こす時の依頼書で渡してある）。行は印（launch）を持ち、置き場には「ほかの道具で運んだ」（carried）の記録として写る。
 * 返事（最初の【done】・【review】）が、この行を返事の先にする。依頼書の数え・まだ見ていない物には数えない（openBriefs・unsettled）。
 * member は起こしたメンバーの名簿の行（宛先が書いてある物）。key は記録の行の Key（【brief】は受け手の Key、【ask-review】は頼んだ課題のメンバーの Key。送る時と同じ）。
 * asker は、頼んだメンバー（無ければ、命令を打ったメンバー）。TPM メンバーが Staff Engineer メンバーを起こし直す時も、頼みの送り手は課題のメンバーにする
 * （送り手の名 from と、送り手のメンバー sender を食い違わせない）。
 * replyTo は、この行が閉じる前の頼み（返っていない頼みのままメンバーを起こし直した時の、元の【ask-review】）。
 */
export function recordLaunchAsk(ctx: Context, id: 'brief' | 'ask-review', key: string, from: string, member: RoleRecord, body: string, asker?: RoleRecord, replyTo?: string, route?: Route): string {
  const messageId = randomUUID();
  const sent: Sent = {
    at: ctx.now().toISOString(),
    key,
    heading: id,
    from,
    to: member.address ?? '',
    ...(replyTo === undefined ? {} : { replyTo }),
    ...(id === 'ask-review' ? { peer: true as const } : {}),
    sender: asker === undefined ? selfParty(ctx.env) : partyOf(asker),
    recipient: partyOf(member),
    carrier: 'launch',
    launch: true,
    ...routeFields(route ?? defaultRoute(() => sentLog(ctx.state), id, messageId, replyTo)),
    text: message(id, body),
    id: messageId,
  };
  ctx.state.append('log.jsonl', sent);
  copyMessageRecord(ctx, sent);
  return sent.id;
}

/** メンバーから班の TPM メンバーへ（boss をたどって最初の TPM 側の行。repo のメンバーと Staff Engineer メンバーも班の TPM メンバーへ）。 */
async function toTpm(ctx: Context, self: RoleRecord, id: HeadingId, body: string, replyTo?: string, extra: Pick<Sent, 'briefs'> = {}): Promise<string> {
  const tpm = requireTpm(ctx, self);
  return deliver(ctx, id, self.key, self.title, tpm.address, body, partyOf(tpm), replyTo, extra);
}

/**
 * HUMAN と話す TPM 側の行へ（【ask-human】。t-wr54 の決め事 9）: 組織の上の TPM 側の行（boss が HUMAN の行。Director か、Director の無い組織の TPM メンバー）。
 * メンバーも部下の TPM メンバーも、HUMAN への確認はここへ送る（Director が HUMAN に聞き、roster answer で、確認を送ったメンバーへじかに返す）。
 */
async function toHumanTpm(ctx: Context, self: RoleRecord, id: HeadingId, body: string, replyTo?: string): Promise<string> {
  const tpm = topTpm(ctx);
  if (tpm?.address === undefined) throw new TpmError('HUMAN と話す TPM メンバーの宛先がありません（HUMAN が roster start で起こし、名乗る）。送っていません');
  const sent = await deliver(ctx, id, self.key, self.title, tpm.address, body, partyOf(tpm), replyTo);
  // 課題を受け持つ班の TPM メンバー（Director でない時）にも、【copy】で写す（HUMAN への問いを知るため。review-7 の指摘 6）。
  const team = teamTpmOf(ctx, self);
  if (team === undefined || team.key === tpm.key || team.address === undefined) return sent;
  try {
    await deliver(ctx, 'copy', self.key, self.title, team.address, `HUMAN への確認（【${id}】）を Director に送った写し（返事は要らない）:\n${body}`, partyOf(team));
    return `${sent}\n写し: 【copy】→ ${team.key}（班の TPM メンバー）`;
  }
  catch (e) {
    return `${sent}\n写しを ${team.key} へ送れなかった（${reasonOf(e)}）`;
  }
}

/**
 * Director の【answer】の写しを、答えた行の班の TPM メンバー（Director でない時）へ、返事の要らない【director-notify】で送る（review-7 の指摘 6）。出す行。
 */
async function copyAnswer(ctx: Context, member: RoleRecord, text: string): Promise<string[]> {
  const team = teamTpmOf(ctx, member);
  if (team === undefined || team.role !== 'tpm' || team.key === rowKeyOf(ctx.env) || team.key === member.key || team.address === undefined) return [];
  try {
    await toRole(ctx, team, 'director-notify', `HUMAN の答え（【answer】${member.key} へ）の写し:\n${text}`, undefined, { noReply: true, copy: true });
    return [`写し: 【director-notify】→ ${team.key}（班の TPM メンバー）`];
  }
  catch (e) {
    return [`写しを ${team.key} へ送れなかった（${reasonOf(e)}）`];
  }
}

/**
 * 上へ送る先（自分に仕事を振った者）。repo のメンバー（Tech Lead メンバーが起こす）は親の課題の Tech Lead メンバー、ほかのメンバーは TPM メンバー。
 * 成果（【done】）・merge の知らせ（【merged】【doc-fix】）・片付けの終わり（【end】）・問い（【ask-lead】）は、ここへ送る。
 * 思わぬ出来事・共有の環境の頼み・TPM メンバーへの相談は、どのメンバーも TPM メンバーへ送る（toTpm）。
 * Tech Lead メンバーが無ければ止まる（送っていない・記録も書いていない）。
 */
interface Boss {
  /** 居場所の宛先（記録の行と、2 度送りの検査に使う）。 */
  address: string
  party: Party
  /** Tech Lead メンバーの名簿の行（上が TPM メンバーなら無い）。 */
  lead?: RoleRecord
}

function bossOf(ctx: Context, self: RoleRecord): Boss {
  if (!isRepoMember(self)) {
    const tpm = requireTpm(ctx, self);
    return { address: tpm.address, party: partyOf(tpm) };
  }
  const lead = self.subject === undefined ? undefined : readRole(ctx, self.subject);
  const address = lead?.address;
  if (lead === undefined || address === undefined || !isAlive(ctx, address)) {
    throw new TpmError(`${self.subject ?? ''} の Tech Lead メンバーがありません。送っていません・記録も書いていません。roster ask tpm で TPM メンバーに知らせてください`);
  }
  return { address, party: partyOf(lead), lead };
}

/** メンバーから、自分に仕事を振った者（bossOf）へ。replyTo は返事の先（【done】【end】）。 */
async function toBoss(ctx: Context, self: RoleRecord, id: HeadingId, body: string, extra: Pick<Sent, 'briefs'> = {}, replyTo?: string): Promise<string> {
  return sentNote(await toBossSent(ctx, self, id, body, extra, replyTo));
}

/** {@link toBoss} と同じに送り、送った記録の行を返す（送った id と時刻を、castlist の仕事の表へ送る所が使う）。 */
async function toBossSent(ctx: Context, self: RoleRecord, id: HeadingId, body: string, extra: Pick<Sent, 'briefs'> = {}, replyTo?: string): Promise<Sent> {
  const boss = bossOf(ctx, self);
  return deliverSent(ctx, id, self.key, self.title, boss.address, body, boss.party, replyTo, extra);
}

/** メンバーが、自分に仕事を振った者へ送る物の 2 度送りを見る（課題に記録を書く前に呼ぶ）。Tech Lead メンバーへ送る時は、その箱に置けるかも確かめる。 */
async function notRepeatToBoss(ctx: Context, self: RoleRecord, id: HeadingId, body: string, tail?: string): Promise<void> {
  const boss = bossOf(ctx, self);
  await assertNotRepeat(ctx, id, self.title, boss.address, body, undefined, tail);
  if (boss.lead !== undefined) await assertReachable(ctx, boss.party);
}

/** メンバーの居場所が今あるかを見て、宛先を返す。無ければ止まる。 */
function workspaceOf(ctx: Context, role: RoleRecord): string {
  const address = role.address;
  if (address === undefined || !isAlive(ctx, address)) {
    throw new TpmError(`${role.key} のメンバーの居場所がありません（roster roles で名簿を見る）`);
  }
  return address;
}

/**
 * 仕事を振る者（TPM メンバー。repo のメンバーには、その Tech Lead メンバー）からメンバーへ。居場所が無ければ止まる。
 * from は送り手の名（TPM メンバーの題か、Tech Lead メンバーの名簿の題）。記録の行の Key は、どちらも受け手の Key（依頼書の数えが、受け手の Key の行を読む）。
 */
async function toRole(ctx: Context, role: RoleRecord, id: HeadingId, body: string, replyTo?: string, extra: RoleExtra = {}, from: string = TPM_TITLE): Promise<string> {
  return sentNote(await toRoleSent(ctx, role, id, body, replyTo, extra, from));
}

/** {@link toRole} の送る行に足せる欄。 */
type RoleExtra = Pick<SentExtra, 'settle' | 'noReply' | 'route' | 'ceoInputAt' | 'copy'>;

/** {@link toRole} と同じに送り、送った行を返す（送った id を使う時。記録から引き直さない）。 */
async function toRoleSent(ctx: Context, role: RoleRecord, id: HeadingId, body: string, replyTo?: string, extra: RoleExtra = {}, from: string = TPM_TITLE): Promise<Sent> {
  // 渡せない物・期限切れを記録し、命令の結果に 1 通につき 1 度だけ出す（TPM メンバーの session だけ。メンバーの session では何もしない）。
  // 組織の片付けは、組織の上の TPM 側の行だけがする（部下の TPM メンバーと競らないように。t-wr54 の決め事 11）。
  const sweeps = sweepsOrg(ctx);
  const ended = sweeps ? await tidyMail(ctx, { sweep: false }) : [];
  if (ended.length > 0) ctx.print(ended);
  // 届かない頼みの見回り（5 分ごと。部下の TPM メンバーは自分の班の行だけ、Director は組織の全て。t-6294・台帳 #2708）。
  const stale = await staleMail(ctx, { sweep: false });
  if (stale.length > 0) ctx.print(stale);
  // 残った Chrome の見回り（同じ範囲・5 分ごと。t-qsn6・台帳 #2723）。
  const chrome = await chromePatrol(ctx, { sweep: false });
  if (chrome.length > 0) ctx.print(chrome);
  // Claude Code の枠・credits で止まったメンバーと、model の替わりの見回り（同じ範囲・5 分ごと。AI-131）。
  const claude = await claudeStopped(ctx, { sweep: false });
  if (claude.length > 0) ctx.print(claude);
  // resource-scheduler の知らせの見回り（同じ範囲・5 分ごと。サービスの道の間だけ。AI-130 の段 12）。
  const notices = await heavyNotices(ctx, { sweep: false });
  if (notices.length > 0) ctx.print(notices);
  // まだ送っていないセッションのトークンの数を、castlist へ取り込む（1 時間に 1 度。TPM メンバーの session だけ。誤りでも止めない）。
  // Codex CLI の会話の記録の読めない所を台帳に書いたら、その行を出す。
  const usage = sweeps ? await tidyUsage(ctx) : [];
  if (usage.length > 0) ctx.print(usage);
  const sent = await deliverSent(ctx, id, role.key, from, workspaceOf(ctx, role), body, partyOf(role), replyTo, extra);
  // Codex の枠切れで止まったレビューのメンバーを起こし直す（TPM メンバーの session だけ。t-a7ub）。受け手は飛ばす: 送った直後に閉じると、送った物が消え、
  // 呼んだ命令（roster assign の【brief】など）が後で古い名簿の行を書き戻して、起こし直したメンバーが名簿から外れる（review-1 の指摘 1）。受け手は次の TPM メンバーの命令で見る。
  const revived = await reviveStoppedStaff(ctx, { except: role.key });
  if (revived.length > 0) ctx.print(revived);
  return sent;
}

/** メンバーの相手（課題のメンバーから見た Staff Engineer メンバー・その逆）の宛先。居場所が無ければ止まる（送っていない・記録も書いていない）。 */
function peerWorkspace(ctx: Context, peer: RoleRecord): string {
  const address = peer.address;
  if (address === undefined || !isAlive(ctx, address)) {
    throw new TpmError(`${peer.key} の居場所がありません。送っていません・記録も書いていません。roster ask tpm で TPM メンバーに知らせてください`);
  }
  return address;
}

/**
 * メンバーからメンバーへ、じかに（レビューの頼みと判定だけ）。送り手の名は名簿の題。相手の居場所が無ければ止まる。
 * replyTo は返事の先（【review】の、頼みの id）。返すのは、結果に出す 1 行と、送った id（【ask-review】の id を、頼みの記録に書く）。
 */
export async function toPeer(ctx: Context, self: RoleRecord, peer: RoleRecord, id: HeadingId, body: string, replyTo?: string): Promise<{ note: string, id: string }> {
  const sent = await deliverSent(ctx, id, self.key, self.title, peerWorkspace(ctx, peer), body, partyOf(peer), replyTo, { peer: true });
  return { note: sentNote(sent), id: sent.id };
}

/**
 * Director と部下の TPM メンバーの道（director-route.ts）: 組織の箱の、相手の TPM 側の行の受け手に置く。to は相手の居場所の宛先、
 * recipient は相手の組。送った記録の行を返す。
 */
export async function toDirectorRoute(ctx: Context, id: RouteHeading, key: string, from: string, to: string, recipient: Party, body: string, replyTo?: string, extra: Pick<SentExtra, 'noReply' | 'route'> = {}): Promise<Sent> {
  return deliverSent(ctx, id, key, from, to, body, recipient, replyTo, extra);
}

/** メンバーがメンバーへじかに送る物の 2 度送りを見る（課題に記録を書く前に呼ぶ。相手の宛先で数える）。配りの口に置けるかも確かめる。 */
export async function notRepeatToPeer(ctx: Context, self: RoleRecord, peer: RoleRecord, id: HeadingId, body: string): Promise<void> {
  await assertNotRepeat(ctx, id, self.title, peerWorkspace(ctx, peer), body);
  await assertReachable(ctx, partyOf(peer));
}

/**
 * 課題の記録の 1 行目に書くメンバーの名。repo のメンバー（Tech Lead メンバーが起こす）は、同じ課題に同じ役割のメンバーが何人も書くので、
 * メンバーの名を添える（`Software Engineer（pagetray）`）。ほかのメンバーは、役割の名だけ（今までどおり）。
 */
export const noteRole = (role: RoleRecord): string => isRepoMember(role) && role.subject !== undefined
  ? `${ROLES[role.role].label}（${role.key.slice(role.subject.length + 1)}）`
  : ROLES[role.role].label;

/**
 * 課題に記録を書く。課題が無い・課題管理を使わない project・記録（コメント）を持たない道具の課題（ローカルの課題 local-12。t-ga44）なら書かない
 * （書かない記録は tracker.jsonl にも残さない）。
 * メンバーの記録には、記録「レビュー」を書かずに返った判定（Codex CLI で動くレビューのメンバーの物。頼みの carry）を、リンクの段に 1 行ずつ足す
 * （同じページ・同じ判定は 1 行）。書けた後に carry を消す。書いた直後に落ちると、同じ行が次の記録にもう 1 度載る（コメントは増えない）。
 * 足すのは、頼んだメンバー自身の記録だけ: 名簿の行の Key が頼んだメンバーで、書く先が、判定を書くはずだった課題の時。
 * TPM メンバーの「決定」（受け手の名簿の行で書く）と、レビューのメンバーの「レビュー」には足さず、carry も消さない。
 * 書けた後に carry を消せなくても、呼んだ命令は止めない（1 行出す。同じ行が次の記録にもう 1 度載る）。
 */
export async function record(ctx: Context, role: RoleRecord, note: Note): Promise<string[]> {
  if (role.issue === undefined || !ctx.tracker.owns(role.issue) || ctx.tracker.keepsNotes?.(role.issue) === false) return [];
  if (note.kind !== '確認' && note.points.length > MAX_POINTS) throw new TpmError(`記録の要点は ${MAX_POINTS} つまでにしてください（中身はページに書く）`);
  const carried = note.kind === '決定' || note.kind === 'レビュー' ? [] : carriedReviews(ctx, role.key, role.issue);
  const lines = new Map(carried.flatMap(r => r.verdict === undefined || r.page === undefined ? [] : [[`${r.verdict} ${r.page}`, { label: `レビュー（${VERDICTS[r.verdict]}）`, url: r.page }] as const]));
  const written = lines.size === 0 ? note : { ...note, links: [...note.links, ...lines.values()] };
  // GitHub の Issue へ書く記録は、書く前にローカルの課題に照らす（roster の中の gh は guard を通らないため。AI-119 の段 8・t-24xf）。
  const repo = await ctx.tracker.githubRepo?.(role.issue);
  const refusal = repo === undefined ? undefined : await outboundRecord(ctx, repo, noteToMarkdown(written));
  if (refusal !== undefined) throw new TpmError(`${refusal}。課題の記録を書いていません（メッセージも送っていません）`);
  await ctx.tracker.comment(role.issue, written);
  const kept: string[] = [];
  for (const r of carried) {
    try {
      clearCarry(ctx, r.n);
    }
    catch (e) {
      kept.push(`載せた印を消せなかった（頼み #${r.n}: ${(e as Error).message}）。同じ行が、次の記録にもう 1 度載る`);
    }
  }
  return [`記録を書いた: ${role.issue}【${note.kind}】${lines.size === 0 ? '' : `（レビューの判定 ${lines.size} 件を載せた）`}`, ...kept];
}

// ---- 入口の検査（送る前に見る。どちらも、課題への記録などを書く前に通す） ----

/** 未読で止まったときの字（送る命令と、ページを置く命令）。 */
const READ_STOP = {
  send: { not: '送っていません', retry: '同じ命令を打ち直せば送ります（事情が変わっていたら、中身を変えて打つ）' },
  put: { not: 'ページを置いていません', retry: '同じ命令を打ち直せば置きます（事情が変わっていたら、ページを書き直して打つ）' },
} as const;

/**
 * 送る前の検査。自分宛てで、配りの口（NATS）にまだ残っている物（まだ渡っていない物）があれば、1 度だけ止まる（行き違いを減らす）。
 * from は相手の題（TPM メンバーがメンバーに送るとき。ほかのメンバーからのメッセージでは止まらない）。メンバーが受けるのは TPM メンバーと、レビューの相手（課題のメンバーと Staff Engineer メンバー）からだけなので、付けずにどれでも止まる。
 * action は止まった時の字（put は roster page put が置く前に呼ぶとき）。
 * 自分の受け手の名が作れなければ（長い組）、検査を通す。
 * - 自分（この session）の名乗りが効いている時: 本文は出さず、すぐ後の hook に渡させる（assertHandedOver）。
 * - 名乗りが効いていない時（渡す hook を持たない session）: 本文を命令の結果に出して止まる（assertUnclaimed）。
 *   これは、roster のメンバーの session だけ（isMember）。メンバーでない Claude Code の session（$ROSTER_KEY が無く、TPM メンバーの居場所でもない）では、検査をしない（印を付けない）。
 */
export async function assertRead(ctx: Context, who: string, from?: string, action: keyof typeof READ_STOP = 'send'): Promise<void> {
  const name = ownName(ctx);
  if (name === undefined) return;
  const claim = claimNamed(ctx, name);
  if (claim !== undefined) await assertHandedOver(ctx, claim, who, from, action);
  else if (isMember(ctx)) await assertUnclaimed(ctx, name, who, from, action);
}

/**
 * この session が、roster のメンバーか: roster が起こした名簿の行（メンバーも TPM 側も $ROSTER_KEY がある）。
 * 名乗りが効いていない時に「見せた」の印を付けてよいのは、メンバーの session だけ。$ROSTER_KEY の無い session は、全て TPM メンバーの受け手の名になるので、
 * メンバーでない Claude Code の session（人の terminal など）が印を付けると、TPM メンバーが読まないまま、その物が「見せた」になる。
 */
export function isMember(ctx: Context): boolean {
  return rowKeyOf(ctx.env) !== undefined;
}

/**
 * 名乗りが効いていない session に見せた物を覚え、出す行（送り手・id・本文）を返す: 「検査では止めない」の印を付け（次の検査では止まらない）、
 * 渡した記録に output と残す（届いたには数えないが、見た時刻の口（seen.ts）は「見せた」と読む）。箱の物は消さない（期限で消える）。
 */
function shownLines(ctx: Context, name: Recipient, unread: Stored[]): string[] {
  const ids = unread.map(m => m.id);
  markPassed(ctx, name, ids);
  for (const id of ids) recordDelivered(ctx, id, name, 'output');
  return unread.flatMap(m => [`--- ${m.from}（id ${m.id}）`, m.text]);
}

/**
 * roster inbox の、名乗りが効いていない session の分: 配りの口に残っている自分宛てのうち、まだ見せていない物（印の無い物）を出す行を返す。無ければ空。
 * 見せた物は覚える（shownLines）ので、ここで見せた物では、送る前の検査は止まらない。
 */
export async function showUnread(ctx: Context, name: Recipient): Promise<string[]> {
  const passed = passedIds(ctx, name);
  const unread = (await (await ctx.mailroom()).peek(name)).filter(m => !passed.has(m.id));
  return unread.length === 0 ? [] : shownLines(ctx, name, unread);
}

/**
 * 送る前の検査の、名乗りが効いていない session の形（渡す hook を持たない: Claude Code の pid が分からなかった session・試験）。
 * 配りの口の自分宛てのうち、「検査では止めない」の印の無い物があれば、本文を出して 1 度止まる。見せた物は覚える（shownLines）ので、打ち直しは通る。
 * 写しの遅れと、配りの口が応えない時の扱いは、名乗っている時（assertHandedOver）と同じ。from で絞る決まりも同じ。
 */
async function assertUnclaimed(ctx: Context, name: Recipient, who: string, from: string | undefined, action: keyof typeof READ_STOP): Promise<void> {
  const not = READ_STOP[action].not;
  const asked = await askQueue(ctx, name).catch((e: unknown) => {
    throw queueDown(ctx, not, e);
  });
  assertNoLag(ctx, asked.lag, not);
  const passed = passedIds(ctx, name);
  const unread = asked.letters.filter(m => (from === undefined || m.from === from) && !passed.has(m.id));
  if (unread.length === 0) return;
  const lines = shownLines(ctx, name, unread);
  recordGateStop(ctx, 'unread', unread.map(m => m.id).join(' '));
  throw new TpmError([
    `${who}から、まだ読んでいないメッセージが ${unread.length} 件あります。${not}。`,
    ...lines,
    '--- ここまで',
    `読んだうえで、${READ_STOP[action].retry}。`,
  ].join('\n'));
}

/** 写しの遅れ（N4）が、待っても残っていれば止める。居場所の状態にも出す。 */
function assertNoLag(ctx: Context, lag: number, not: string): void {
  if (lag === 0) return;
  showWait(ctx, 'メッセージキューの写しが遅れています');
  recordGateStop(ctx, 'queue', `lag: ${lag}`);
  throw new TpmError(`メッセージキューの写しが遅れています（まだ写されていない物が ${lag} 通）。${not}。少し待って、同じ命令を打ち直してください`);
}

/** T8 の (a)「渡している途中」と見る間に足す、取り置きの長さの後の少しの間（ミリ秒）。 */
const HANDING_GRACE_MS = 5000;

/** 写しの遅れ（N4）が無くなるのを待つ回数と、1 回の間（合わせて長くて 2 秒）。 */
const LAG_TRIES = 20;
const LAG_PAUSE_MS = 100;

/**
 * hook がメッセージを渡してから、この間（ミリ秒）の内に来た送りは、渡す前に書かれた命令と見なして 1 度止める。
 * メンバー（model）が、渡された本文を受け取って次の命令を書くには、少なくとも 1 回の往復が要る。それより早く来た送りは、
 * 1 度の返答で並べて書かれた物（前の命令が検査で止まり、hook が本文を渡した直後に、後ろの命令が動いた）。外れても、打ち直しが 1 度増えるだけ。
 * 会話の記録を見る guard の守り（commands/mail.ts の mailGuard）は、Claude Code 2.1.332 では働かない
 * （PreToolUse の時に、その返答の行がまだ会話の記録に書かれていない）ので、並べた送りは、ここで時刻で止める。
 */
const FRESH_MS = 2000;

/**
 * hook が、この session の自分宛てを渡した直後（FRESH_MS の内）なら、送らずに 1 度止める。本文は出さない（もう文脈に渡っている）。
 * 見るのは、手元の渡した記録のうち、自分の受け手の名・今の session（どちらかの id が分からない行は、同じと見る）・hook が渡した行（output は除く）。
 * 止めた印（mail.ts の GateMark）は書かない（hook に渡させる物が無い）。gate.jsonl には fresh と残す。
 */
function assertNotFresh(ctx: Context, claim: Claim, not: string): void {
  const now = ctx.now().getTime();
  const fresh = deliveredLines(ctx).filter(l => l.to === claim.name && l.when !== 'output'
    && (l.session === undefined || claim.session === undefined || l.session === claim.session)
    && now - Date.parse(l.at) >= 0 && now - Date.parse(l.at) < FRESH_MS);
  if (fresh.length === 0) return;
  recordGateStop(ctx, 'fresh', fresh.map(l => l.id).join(' '));
  throw new TpmError(`直前に、hook がメッセージを渡しました（${fresh.length} 件）。渡された物を読んでから、同じ命令を打ち直してください（${not}）`);
}

/** メッセージの本文の頭の見出し（`【brief】…` の brief）。無ければ空。 */
const headingOf = (text: string): string => /^【([^】]+)】/.exec(text)?.[1] ?? '';

/** 配りの口に聞いた、自分宛ての様子: 写しの遅れ・残っている物（古い順）・箱の数。 */
async function askQueue(ctx: Context, name: Recipient): Promise<{ lag: number, letters: Stored[], counts: Counts }> {
  const room = await ctx.mailroom();
  let lag = await room.lag();
  for (let i = 0; lag > 0 && i < LAG_TRIES; i++) {
    await ctx.sleep(LAG_PAUSE_MS);
    lag = await room.lag();
  }
  if (lag > 0) return { lag, letters: [], counts: { waiting: 0, held: 0 } };
  const letters = await room.peek(name);
  return { lag, letters, counts: letters.length === 0 ? { waiting: 0, held: 0 } : await room.counts(name) };
}

/**
 * 送る前の検査の、自分の名乗りが効いている時の形（claim は自分の名乗り）。
 * 先に、hook が自分宛てを渡した直後でないかを見る（assertNotFresh。配りの口には聞かない）。
 * 自分宛てで、配りの口にまだ残っている物（まだ渡っていない物）があれば止める。**本文は出さない**: 止めた事を印（mail.ts の GateMark）に書き、
 * すぐ後の hook（roster mail gate）が本文を渡す。渡された後の打ち直しは通る。
 * - 写しの遅れ（N4）が、長くて 2 秒待っても残れば止める。配りの口が応えなければ止める。どちらも、居場所の状態に出す。
 * - 「検査では止めない」の印の付いた id と、渡し直しの上限を超えた物しか残っていない時（箱の数が 0）は、止めない。
 * - 前の印が残っていて（hook が渡していない）、同じ id がまだ残っている時（T8）:
 *   (a) 印を書いてから、取り置きの長さ（30 秒）＋ HANDING_GRACE_MS の内で、取り置き中の物があれば、渡している途中と見て、もう 1 度止める。
 *   (b) そうでなければ（取り置き中が無い・その間を過ぎた）、hook が働いていないと見て、本文を命令の結果に出して通す。出した id には「検査では止めない」の印を付ける。
 *       届いたとは記録せず（渡した記録に output と残す）、配りの口にも残す（hook が後で渡せる）。
 * from（相手の題）で絞る決まりは、今までと同じ（TPM メンバーがメンバーに送る時は、そのメンバーからの物だけで止まる）。
 */
async function assertHandedOver(ctx: Context, claim: Claim, who: string, from: string | undefined, action: keyof typeof READ_STOP): Promise<void> {
  const name = claim.name;
  const not = READ_STOP[action].not;
  assertNotFresh(ctx, claim, not);
  const asked = await askQueue(ctx, name).catch((e: unknown) => {
    throw queueDown(ctx, not, e);
  });
  assertNoLag(ctx, asked.lag, not);
  const mark = ctx.state.read<GateMark>(gateFile(name));
  // 印の物が、もう 1 つも残っていなければ（hook のほかの道で渡った）、印を消す。
  if (mark !== undefined && !asked.letters.some(m => mark.ids.includes(m.id))) ctx.state.remove(gateFile(name));
  const passed = passedIds(ctx, name);
  const unread = asked.letters.filter(m => (from === undefined || m.from === from) && !passed.has(m.id));
  // 残っていても箱の数が 0 なのは、渡し直しの上限を超えた物（片付けるのは TPM メンバーの命令）。
  if (unread.length === 0 || asked.counts.waiting + asked.counts.held === 0) return;
  const ids = unread.map(m => m.id);
  const again = mark !== undefined && unread.some(m => mark.ids.includes(m.id));
  // 渡している途中と見るのは、印を書いてから、取り置きの長さ＋少しの間の内だけ。箱の取り置き中の数は、止めた物と違う物の取り置きでも
  // 増えるので、数だけで見ると、(b) に行かないまま渡し直しの上限に届く道がある。
  const handing = mark !== undefined && ctx.now().getTime() - Date.parse(mark.at) < MAILROOM_LIMITS.holdMs + HANDING_GRACE_MS;
  if (again && handing && asked.counts.held > 0) {
    recordGateStop(ctx, 'unread', ids.join(' '));
    throw new TpmError(`${who}からのメッセージ ${unread.length} 件を、渡している途中です。${not}。長くて 30 秒待って、同じ命令を打ち直してください`);
  }
  if (again) {
    ctx.print([
      `${who}から、まだ渡っていないメッセージが ${unread.length} 件あります。渡す hook が働いていないようなので、ここに出します（届いたとは記録しません）。読んだうえで進めてください。`,
      ...unread.flatMap(m => [`--- ${m.from}（id ${m.id}）`, m.text]),
      '--- ここまで',
    ]);
    markPassed(ctx, name, ids);
    for (const id of ids) recordDelivered(ctx, id, name, 'output');
    ctx.state.remove(gateFile(name));
    return;
  }
  const reason = `送る前の検査が止めた: ${who}から、まだ渡っていないメッセージが ${unread.length} 件あった（${not}）`;
  ctx.state.write(gateFile(name), { at: ctx.now().toISOString(), ids, reason } satisfies GateMark);
  recordGateStop(ctx, 'unread', ids.join(' '));
  throw new TpmError([
    `${who}から、まだ渡っていないメッセージが ${unread.length} 件あります（${unread.map(m => `【${headingOf(m.text)}】${m.from}`).join('・')}）。${not}。`,
    `この後すぐ、hook が本文を渡します。渡された物を読んでから、${READ_STOP[action].retry}。`,
  ].join('\n'));
}

/**
 * メッセージを送るメンバーの、自分の名簿の行。送る前の検査（assertRead）を通し、配りの口に置けるかを確かめる
 * （課題に記録を書く前に止めるため。assertReachable）。
 */
export async function sender(ctx: Context): Promise<RoleRecord> {
  const self = requireSelf(ctx);
  await assertRead(ctx, '相手');
  const tpm = teamTpmOf(ctx, self);
  await assertReachable(ctx, tpm === undefined ? { key: TPM_PARTY } : partyOf(tpm));
  return self;
}

/** Managing Editor が打たない命令の断りに添える字（常駐の命令が足されたら、ここを替える。AI-141）。 */
const EDITOR_INSTEAD = '文言の判定と直しの依頼は、Managing Editor の命令で出します（PR は出さず、HUMAN とは Managing Editor の居場所でじかに話す）';

/**
 * 成果を PR や【done】で出さないメンバーが、打たない命令を止める。
 * Auditor は HUMAN へじかに報告する。Managing Editor は HUMAN とじかに話し、文言の判定を返す。Staff Engineer メンバーはレビューのページで返す（【end】を打てると、レビューが済んだだけで課題が済みになる）。
 */
export function notAuditor(self: RoleRecord, command: string): void {
  if (self.role === 'managing-editor') throw new TpmError(`Managing Editor は ${command} を打ちません。${EDITOR_INSTEAD}`);
  if (self.role === 'auditor') {
    throw new TpmError(`Auditor は ${command} を打ちません。監査の報告は roster report audit、HUMAN の決定は roster report decided で出してください（PR は出さず、HUMAN とは Audit の居場所でじかに話す）`);
  }
  if (self.role === 'staff-engineer') {
    throw new TpmError(`Staff Engineer メンバーは ${command} を打ちません。レビューの結果は roster report review で返してください（PR は出さず、直さない。HUMAN に決めてほしいことは、roster ask tpm で TPM メンバーに送る）`);
  }
}

/** Auditor だけが打つ命令の、自分の名簿の行。送る前の検査（assertRead）を通す。 */
async function auditor(ctx: Context, command: string): Promise<RoleRecord> {
  const self = await sender(ctx);
  if (self.role !== 'auditor') throw new TpmError(`${command} は Auditor が打ちます`);
  return self;
}

/**
 * TPM メンバーの居場所が今あれば、その宛先。TPM メンバーが名乗っていない・居場所が無ければ undefined。
 * 一覧でなく、宛先を名指して見る（道具に聞くのは 1 つで済む）。
 */
function tpmWorkspace(ctx: Context, self?: RoleRecord): string | undefined {
  const address = teamTpmOf(ctx, self)?.address;
  return address !== undefined && quietly(() => isAlive(ctx, address)) === true ? address : undefined;
}

/** TPM メンバーがメッセージを送る先の、名簿の行。送る前の検査（assertRead）を通し、配りの口に置けるかを確かめる（assertReachable）。 */
export async function receiver(ctx: Context, key: string): Promise<RoleRecord> {
  const role = requireRole(ctx, key);
  await assertRead(ctx, `${role.key} のメンバー`, role.title);
  await assertReachable(ctx, partyOf(role));
  return role;
}

/** 済んでいない物を、どう扱って送るか（--supersede は取り消す、--after は済ませてから。after は続きの assign だけ）。 */
export type SettleChoice = 'supersede' | 'after';

/** 依頼書の URL から、見せる名（brief-4 など）。 */
const briefName = (url: string): string => url.replace(/[?#].*$/, '').split('/').at(-1)?.replace(/\.html$/, '') || url;

/** 【done】が返っていない依頼書 1 つ。seen はメンバーがそれを見た時刻（まだ見ていなければ undefined）。id は【brief】で送った物だけ。 */
export interface OpenBrief {
  url: string
  id?: string
  seen?: string
}

/**
 * そのメンバー（今の居場所）に渡し、【done】が返っていない依頼書（古い順）。log.jsonl の順に、次のとおり数える。
 * - 起こしたときに渡した依頼書（firstBrief）は、名乗った時刻に見た物とする。
 * - 【brief】は積む（--after で送った物も、旗を付けずに送った物も）。--supersede で送った物は、それより前を取り消してから積む。【dismiss】は全部を取り消す。
 * - Staff Engineer メンバーには、課題のメンバーがじかに送った【ask-review】（頭が依頼書の URL）も積む。
 * - 【done】は、その時刻までにメンバーが見ていた依頼書のうち、いちばん古い物を 1 つ済ませる（メンバーは積まれた順にこなす）。まだ見ていない依頼書の分には数えない（行き違いで出た、前の依頼書の分）。【end】は全部を済ませる。
 * - 数える【done】【end】は、今のメンバーが送った物だけ（sentByThisMember。前の居場所の物は数えない）。
 * - メンバーが --briefs で名指した【done】は、名指した依頼書を全て済ませる（見た時刻は問わない。名指したことが見た証し。1 通で依頼書いくつかを済ませた時。台帳 #110）。
 * 見た時刻は、見た時刻の口（seen.ts の seenTimes）が決める: hook が渡した時刻と、roster inbox・送る前の検査が見せた時刻の早い方。
 * メンバーは hook が渡す前に roster inbox で読んで済ませることがあるので、届いた時刻だけでは【done】が依頼書より前に見える（台帳 #36）。
 * 前のバージョンが時刻を書かずに覚えた物（shown/ の id だけの項目）は、送った時刻に見せた物とする。見せたのは確かで、メンバーの送る命令は未読をすべて見せてからでないと送れないので、
 * その後の【done】は見た後に出た物（時刻を使わないと、画面に届くのが【done】より後なら済まないまま残る。台帳 #58）。
 */
function openBriefs(role: RoleRecord, address: string, log: Sent[], seenAt: SeenAt): OpenBrief[] {
  const seen = (l: Sent): string | undefined => seenAt(l)?.at;
  const assigned = fromAssigner(role);
  // 前のバージョンで起こしたメンバー（名簿に firstBrief の欄が無い）の最初の依頼書は数えない（止めすぎるより、見逃す側に倒す）。
  const first = role.firstBrief;
  // 起こす時の頼みの行（launch）が在れば、その id を最初の依頼書に借りる（【done】の返事の先になる）。行そのものは、下で積まない（2 つに数えない）。
  // 宛先も見る（メンバーの交代で、同じ依頼書の URL のまま起こし直した時に、前のメンバーの行から借りない）。
  const launched = first === undefined ? undefined : log.findLast(l => l.launch === true && l.heading === 'brief' && l.key === role.key && l.to === address && briefUrl(l) === first)?.id;
  let open: OpenBrief[] = first === undefined ? [] : [{ url: first, ...(launched === undefined ? {} : { id: launched }), ...(role.helloAt === undefined ? {} : { seen: role.helloAt }) }];
  // 送った時刻の順に読む（同じ時刻は、file の順のまま）。後から足した行（置いた直後に落ちた送る命令の行。commands/mail.ts の tidyMail）は
  // file の末尾に入るので、file の順に読むと、足した【dismiss】・【brief】が、時刻と違う所で効く。
  for (const l of [...log].sort((a, b) => a.at.localeCompare(b.at))) {
    // 起こす時の頼みの行は積まない（最初の依頼書は、上の firstBrief で数えてある）。
    if (l.launch === true) continue;
    // 課題のメンバーがじかに送ったレビューの頼み（【ask-review】。記録の Key は送った課題のメンバー）も、Staff Engineer メンバーの依頼書に積む。
    // Tech Lead メンバーに届く repo のメンバーの頼みは、依頼書に積まない（Tech Lead メンバーの【done】は、TPM メンバーの依頼書だけを済ませる。頼みは reviews.ts の記録で数える）。
    if (l.peer === true && l.heading === 'ask-review' && l.to === address && role.role === 'staff-engineer') {
      const at = seen(l);
      open.push({ url: l.text.slice('【ask-review】'.length).split(/\s/)[0] ?? '', id: l.id, ...(at === undefined ? {} : { seen: at }) });
      continue;
    }
    if (l.key !== role.key) continue;
    if (assigned(l)) {
      if (l.to !== address) continue;
      if (l.heading === 'dismiss') open = [];
      if (l.heading !== 'brief') continue;
      if ((l.settle ?? (l.text.includes(' 取り消す: ') ? 'supersede' : 'none')) === 'supersede') open = [];
      const at = seen(l);
      open.push({ url: briefUrl(l), id: l.id, ...(at === undefined ? {} : { seen: at }) });
    }
    else if (sentByThisMember(role, l)) {
      // 前の居場所（メンバーの交代の前）が出した物は数えない。
      if (l.heading === 'end') open = [];
      // Staff Engineer メンバーは、依頼書 1 つの成果を【review】で返す（【done】は送らない）。
      if (l.heading !== 'done' && !(l.heading === 'review' && role.role === 'staff-engineer')) continue;
      if (l.heading === 'done' && l.briefs !== undefined) {
        const named = l.briefs;
        open = open.filter(b => !named.includes(b.url));
        continue;
      }
      const i = open.findIndex(b => b.seen !== undefined && b.seen <= l.at);
      if (i >= 0) open.splice(i, 1);
    }
  }
  return open;
}

/**
 * 記録の行が、名簿の行の今のメンバー（今の起こし）の送った物か。行と名簿の両方に起こしの id（launch）があれば、それが同じかで見る。
 * どちらかに無ければ（castlist の無い project・前のバージョンの行）、名乗った時刻（helloAt）より後に送った物とする。
 * 時刻だけで見ると、同じメンバーが roster hello を打ち直した時（前のバージョンは helloAt を上書きした）に、それより前の【done】を前のメンバーの物と読み、
 * 済んだ依頼書が済んでいない物に積もる（2026-12-26 の DevOps。146 の依頼書が済まずに、続きの【brief】が止まった。t-dpmf）。
 */
const sentByThisMember = (role: RoleRecord, l: Sent): boolean => role.launch !== undefined && l.sender?.launch !== undefined
  ? l.sender.launch === role.launch
  : role.helloAt !== undefined && l.at >= role.helloAt;

/** 本文に名を並べるのは、この数まで（残りは数だけ書く。並びが長いと、メッセージキューの本文の上限を越えて送れない。t-dpmf）。 */
const SETTLE_NAMES_MAX = 5;

/** 【brief】の行の、依頼書の URL（本文の頭）。 */
// 依頼書の URL の後ろは、空白か、命令が足した PR の今の行の改行（一言の無い【brief】）。
const briefUrl = (l: Pick<Sent, 'text'>): string => l.text.slice('【brief】'.length).split(/\s/)[0] ?? '';

/**
 * 記録の行が、そのメンバーに仕事を振る者（TPM メンバー。repo のメンバーには、その Tech Lead メンバー）の送った物か、を見る関数。
 * repo のメンバーは、行の送り手のメンバーの Key（Sent の sender）が親の課題の Key かで見る（Tech Lead メンバーの題は替わりうるので、題の字では見ない）。
 * ほかのメンバーは、今までどおり送り手の題が TPM メンバーの題か。
 */
const fromAssigner = (role: RoleRecord): (l: Sent) => boolean => isRepoMember(role)
  ? l => l.sender?.key === role.subject
  : l => l.from === TPM_TITLE;

/**
 * 仕事を振る者（TPM メンバーか Tech Lead メンバー）がそのメンバーに送り、まだ済んでいない物。
 * unseen は、送ってメンバーがまだ見ていないメッセージ（届いておらず、roster も見せていない。headings があれば、その見出しだけ）。briefs は、【done】が返っていない依頼書（openBriefs）。
 * どちらも、見たかを見た時刻の口で決める（配られていなくても、送る前の検査や roster inbox で見せた物は見た。台帳 #110）。
 */
function unsettled(ctx: Context, role: RoleRecord, address: string, headings?: HeadingId[]): { unseen: Sent[], briefs: OpenBrief[] } {
  const log = sentLog(ctx.state);
  const seenAt = seenTimes(ctx, { live: true });
  const assigned = fromAssigner(role);
  // 起こす時の頼みの行（launch）は、送った物ではないので数えない（起きたかは、名乗りで見る）。
  const unseen = log.filter(l => l.launch !== true && l.key === role.key && assigned(l) && l.to === address && (headings === undefined || headings.includes(l.heading as HeadingId)) && seenAt(l) === undefined);
  return { unseen, briefs: openBriefs(role, address, log, seenAt) };
}

/**
 * 送る前の検査（TPM メンバーの dismiss と続きの assign）。そのメンバーに、送って済んでいない物があれば、出して止まる（自分の送った物どうしの行き違いを減らす）。
 * choice があれば止まらず、本文に足す一言を返す（取り消す物・済ませてから進む物）。済んでいない物が無いのに choice を付けたら止まる（うその一言を送らない）。
 */
export function assertSettled(ctx: Context, role: RoleRecord, command: 'dismiss' | 'assign', choice?: SettleChoice, by: 'tpm' | 'lead' = 'tpm'): string | undefined {
  const { unseen, briefs } = unsettled(ctx, role, workspaceOf(ctx, role), command === 'assign' ? ['brief'] : undefined);
  // 届け違いで返した物は、配られて既読になっているので「まだ見ていない」と字を分ける（TPM メンバーが【returned】で扱った後なら --supersede で外す）。
  // 届かないまま終わった物は、TPM メンバーの片付け（commands/mail.ts の tidyMail）が記録する。Tech Lead メンバーが送った物に、その字が出るのは、TPM メンバーの片付けの後。
  const returned = returnedIds(ctx);
  // NATS で運んで、届かないまま終わった物（渡せない・期限切れ・メンバーを閉じた）も、宛先のメンバーは見ていない。
  const lost = new Set(endedLines(ctx).map(e => e.id));
  const what = (l: Sent): string => returned.has(l.id) ? '届け違いで返した' : lost.has(l.id) ? '届かないまま終わった' : 'まだ見ていない';
  // 済んでいない依頼書として挙げる【brief】は、まだ見ていない物として 2 度挙げない。
  const late = unseen.filter(l => !briefs.some(b => b.id === l.id));
  const names = [...briefs.map(b => `${briefName(b.url)}（${b.url}）`), ...late.map(l => `${what(l)}【${l.heading}】（${l.at} に送った。id ${l.id}）`)];
  if (choice !== undefined) {
    if (names.length === 0) throw new TpmError(`${role.key} のメンバーに、済んでいない物はありません。--${choice} を付けずに打ってください`);
    const shown = names.length <= SETTLE_NAMES_MAX ? names.join('・') : `${names.slice(0, SETTLE_NAMES_MAX).join('・')}・ほか ${names.length - SETTLE_NAMES_MAX} 件（合わせて ${names.length} 件）`;
    return choice === 'supersede' ? `取り消す: ${shown}` : `${shown}を済ませてから、これをする`;
  }
  if (unseen.length === 0 && briefs.length === 0) return undefined;
  recordGateStop(ctx, 'unsettled', [`${role.key}:`, ...unseen.map(l => l.id), ...briefs.map(b => b.url)].join(' '));
  const how = command === 'dismiss'
    ? `${by === 'tpm' ? 'この依頼書・メッセージをどうするかを HUMAN に確かめてください。' : 'この依頼書・メッセージを、済ませてもらうか取り消すかを決めてください。'}取り消すなら --supersede を付けて打ち直す（本文に「取り消す: …」と載る）。`
    : 'させてから進むなら --after、取り消すなら --supersede を付けて打ち直す（本文に一言が載る）。';
  throw new TpmError([
    `${role.key} のメンバーに、まだ済んでいない物があります。送っていません。`,
    ...unseen.flatMap(l => [returned.has(l.id)
      ? `--- 届け違いで返した（${l.at} に送った。id ${l.id}。roster returned show ${l.id}。送り直したか、要らないと決めたなら --supersede）`
      : lost.has(l.id)
        ? `--- 届かないまま終わった（渡せない・期限切れ。${l.at} に送った。id ${l.id}。送り直したか、要らないと決めたなら --supersede）`
        : `--- まだ見ていない（届いておらず、roster も見せていない。${l.at} に送った。id ${l.id}）`, l.text]),
    ...(briefs.length === 0 ? [] : [`--- 【done】が返っていない依頼書: ${briefs.map(b => `${briefName(b.url)}（${b.url}）`).join('・')}`]),
    '--- ここまで',
    how,
  ].join('\n'));
}

/** `gh pr view` の JSON（読む欄だけ）。 */
interface PrView {
  state?: string
}

/**
 * PR が merge 済みかを見る（`gh pr view <URL> --json state`）。MERGED でなければ止まる（merge が断られたのに【merged】を送らない）。
 * unchecked（確かめない訳）があれば見ずに通し、メッセージに添える字を返す。確かめたときは空の字。
 * what は、確かめなかった物の名（【merged】【doc-fix】は、main の workflow も見ないので UNCHECKED_BOTH を渡す）。
 */
export function assertMerged(ctx: Context, prs: string[], unchecked?: string, what = 'merge'): string {
  if (unchecked !== undefined) {
    if (unchecked.trim() === '') throw new TpmError('--unchecked には、merge を確かめない訳を書いてください');
    return `（${what} は確かめていない: ${unchecked}）`;
  }
  for (const pr of prs) {
    const r = ctx.exec('gh', ['pr', 'view', pr, '--json', 'state']);
    if (r.status !== 0) {
      recordGateStop(ctx, 'pr-unreadable', pr);
      throw new TpmError(`PR の状態を読めません（gh pr view が失敗）: ${pr}\n${(r.stderr || r.stdout).trim()}\n送っていません。gh で読めない PR なら、merge を自分で確かめてから --unchecked "<確かめた方法>" を付けて打ち直してください。`);
    }
    const state = (JSON.parse(r.stdout) as PrView).state;
    if (state !== 'MERGED') {
      recordGateStop(ctx, 'not-merged', `${pr} ${state ?? '不明'}`);
      throw new TpmError(`PR はまだ merge されていません（state: ${state ?? '不明'}）: ${pr}\n送っていません。merge を確かめてから打ち直してください。`);
    }
  }
  return '';
}

/** --unchecked の時に、【merged】【doc-fix】が確かめなかった物（1 つの旗が、merge の確かめと main の workflow の確かめを、両方とも外す）。 */
const UNCHECKED_BOTH = 'merge と main の workflow';

/**
 * merge した PR の、merge の commit で main に動いた workflow を見て、知らせの本文に足す字を返す（【merged】と【doc-fix】だけ。【end】は見ない）。
 * メンバーが `gh run list` を打って読む回を、命令が受け持つ。判じ方は roster watch main と同じ（workflow ごとに、いちばん新しい回）。
 * - まだ動いている・merge の直後（2 分の内。回が、まだ作られきっていないことがある）: 送らずに止まる（roster watch main で待ってから打ち直す）。
 *   落ちた回がもう在っても同じ（全て終わってから送る。送った本文が、後から変わらないように）。
 * - 全て終わった: 結果を返す。落ちていても止めない（落ちたことを書いて送る決まり）。取り消された回は、後の回に替わった物（docs など）なら落ちたと書かず、取り消しの数を足す。時間の上限で切れた回・人が止めた回・訳を決められない回は、落ちたに入る。
 * - --pr が PR の URL の形でない: repo が分からないので、読めない時と同じく止まる。
 * - 読めない: 送らずに止まり、--unchecked を求める（PR の状態を読めない時と同じ）。待てば直る物（GitHub が応えない）と、待っても直らない物（認証・権限）で、勧める手を分ける。
 * - unchecked（確かめない訳）があれば、見ずに空の字を返す（訳は assertMerged が本文に足す）。
 */
export function mainWorkflows(ctx: Context, pr: string, unchecked?: string): string {
  if (unchecked !== undefined) return '';
  const ref = parsePr(pr);
  if (ref === undefined) {
    // PR の URL の形でない --pr（番号だけ、など）は、repo が分からず main の workflow を見られない。読めない PR と同じく止める。
    recordGateStop(ctx, 'main-unreadable', pr);
    throw new TpmError(`main の workflow を見られません（--pr が PR の URL の形でない）: ${pr}\n送っていません。--pr に PR の URL（https://github.com/<owner>/<repo>/pull/<番号>）を書いて打ち直してください。GitHub の PR でないなら、main の workflow を自分で確かめてから --unchecked "<確かめた方法>" を付けて打ち直してください。`);
  }
  const look = lookMain(ctx.exec, ref, ctx.now());
  switch (look.state) {
    case 'passed':
      return `／main: workflow ${look.total} つ通った${look.cancelled === undefined ? '' : `・取り消し ${look.cancelled} つ（後の回が済ませたかは見ていない）`}`;
    case 'failed':
      if (look.pending > 0 || look.fresh === true) {
        recordGateStop(ctx, 'main-running', ref.url);
        throw new TpmError(`main の workflow に落ちた物（${namedList(look.failed)}）がありますが、${look.pending > 0 ? `まだ ${look.pending} つが動いています` : 'merge から 2 分の内で、回が作られきっていないかもしれません'}: ${ref.url}\n送っていません。全て終わってから送ります。roster watch main ${ref.url} を裏で起こして待ち（全て終わるまで待つ）、終わってから打ち直してください。`);
      }
      return `／main: 落ちた ${namedList(look.failed)}（ほか: 通った ${look.passed}）`;
    case 'none':
      return '／main: この merge で動いた workflow は無い';
    case 'pending':
      recordGateStop(ctx, 'main-running', ref.url);
      throw new TpmError(`main の workflow が、まだ終わっていません（${look.total === 0 ? 'merge の直後で、回がまだ作られていない' : look.done === look.total ? `merge から 2 分の内。在る ${look.total} つは終わっているが、回が作られきるのを待つ` : `${look.total} つのうち ${look.total - look.done} つが動いている`}）: ${ref.url}\n送っていません。roster watch main ${ref.url} を裏で起こして待ち、終わってから打ち直してください。`);
    case 'unreachable':
      recordGateStop(ctx, 'main-unreadable', ref.url);
      throw new TpmError(`main の workflow を読めません（GitHub が応えない）: ${ref.url}\n${look.message}\n送っていません。roster watch github --repo ${ref.repo} を裏で起こして待ち、戻ってから打ち直してください。待てない時は、merge と main の workflow を自分で確かめてから --unchecked "<確かめた方法>" を付けて打ち直してください（--unchecked は、merge の確かめも外す）。`);
    case 'invalid':
      recordGateStop(ctx, 'main-unreadable', ref.url);
      throw new TpmError(`main の workflow を読めません（待っても直らない誤り）: ${ref.url}\n${look.message}\n送っていません。gh auth status で認証と権限を確かめてください。gh で読めない PR なら、merge と main の workflow を自分で確かめてから --unchecked "<確かめた方法>" を付けて打ち直してください（--unchecked は、merge の確かめも外す）。`);
  }
}

const required = (value: string | undefined, name: string): string => {
  if (value === undefined || value.trim() === '') throw new TpmError(`${name} を書いてください（無ければ「なし」）`);
  return value;
};

/** 記録の 1 行目の一言: 本文の 1 行目を、SUMMARY_LIMIT 字までに切る。 */
export const oneLine = (text: string): string => {
  const first = text.split('\n')[0] ?? '';
  return first.length > SUMMARY_LIMIT ? `${first.slice(0, SUMMARY_LIMIT)}…` : first;
};

// ---- メンバーが打つ ----

/** `roster wait` が状態の folder の `waits/<宛先>.jsonc` に書く記録（file の名は status.ts の waitFile。居場所を閉じる時に消える）。 */
export interface WaitRecord {
  /** 待ちの種類。heavy は `roster wait heavy`（CPU負荷が高い試しの答えの後の待ち。WAIT の鍵ではない）。 */
  kind: WaitKind | 'heavy'
  text: string
  at: string
  /** `roster wait human --hand` の回だけ: 頼んだ手を数えた台帳の件の番号（打ち直しを同じ件に寄せるため）。 */
  hand?: number
}

/** HUMAN に頼んだ手の操作の tag（`roster wait human --hand`。前の値 ceo-hand・pm-hand は renamed.ts が寄せる）。 */
export const HUMAN_HAND = 'human-hand';

/**
 * 状態 wait を替え、打った時刻を記録する。hand は、HUMAN に手の操作を頼んで待つ回（wait human だけ）。
 * 頼んだ手を台帳に数える（権限が足りず人の手が要った回数を、後から数で言えるように）。
 * 前の wait がまだ同じ頼み（--hand で数えた未決の件）のままなら、打ち直しとしてその件に寄せる（同じ頼みを 2 件に数えない）。
 */
export function wait(ctx: Context, kind: WaitKind, what: string, options: { hand?: boolean } = {}): string[] {
  if (options.hand === true && kind !== 'human') throw new TpmError('--hand は roster wait human だけに付ける（HUMAN に手の操作を頼んだ回）');
  // 台帳に書く回は、状態を替える前に、台帳が使えるかを見る（使えなければ何も書かずに止める。AI-61）。
  if (options.hand === true) requireLedger(ctx);
  const text = WAIT[kind](what);
  const address = showWait(ctx, text, { hand: options.hand === true });
  const written = ctx.state.read<WaitRecord>(waitFile(address));
  // 前の roster が書いた待ちの kind（ceo・pm）は、今の名（human）に寄せて読む（打ち直しを同じ件に寄せるため。t-pdu8・local-78）。
  const before = written === undefined ? undefined : { ...written, kind: currentWaitKind(written.kind) as WaitKind };
  const record: WaitRecord = { kind, text, at: ctx.now().toISOString() };
  if (options.hand !== true) {
    ctx.state.write(waitFile(address), record);
    // TPM メンバーが HUMAN の答えを待つ: 開いた【ask-human】が 1 つなら、伝えた時刻を書く（route.ts。メンバーの wait human では書かない）。
    const relayed = kind === 'human' && !isMemberSession(ctx.env) ? markRelayed(ctx, (sent, at) => copyRelayed(ctx, sent, at)) : [];
    return [`状態: ${text}`, ...relayed];
  }
  const asked = before?.kind === 'human' && before.hand !== undefined
    // 移す前の --hand の番号は、移した時に振り直した project では was の番号（AI-61）。
    ? ownIncidents(ctx).find(i => (i.was?.n ?? i.n) === before.hand && i.source === HUMAN_HAND && i.status === 'open')
    : undefined;
  if (asked !== undefined) {
    const folded = foldIntoIncident(ctx, asked, `打ち直し: ${what}`, what);
    ctx.state.write(waitFile(address), { ...record, hand: folded.n });
    return [`状態: ${text}`, `台帳の件に寄せた（打ち直し。新しい件にしない）: ${incidentLine(folded)}`];
  }
  const incident = addIncident(ctx, { key: rowKeyOf(ctx.env) || 'tpm', source: HUMAN_HAND, text: what, tags: [HUMAN_HAND] });
  ctx.state.write(waitFile(address), { ...record, hand: incident.n });
  return [`状態: ${text}`, `台帳に入れた: ${incidentLine(incident)}`, ...tagLines(ctx, incident)];
}

/**
 * 「残り」「残っている物」が「なし」でなければ、台帳に入れる（振るか捨てるかを決めるまで、見直しに出続ける）。入れた行を返す。
 * 【end】の「残っている物」は、同じ Key の未決の【done】の「残り」があれば、そのいちばん新しい件に寄せる（中身が重なることが多いため）。
 */
/** 「残り」「残っている物」が「なし」か（台帳に入れない）。 */
const noneLeft = (text: string): boolean => /^(なし|無し)/.test(text.trim());

function keepRemaining(ctx: Context, self: RoleRecord, heading: 'done' | 'end', text: string): string[] {
  if (noneLeft(text)) return [];
  const done = heading === 'end'
    ? ownIncidents(ctx).filter(i => i.source === 'remaining' && i.status === 'open' && i.key === self.key && i.text.startsWith('【done】')).at(-1)
    : undefined;
  if (done !== undefined) {
    foldIntoIncident(ctx, done, `【end】の残り: ${text}`, text);
    return [`台帳の #${done.n}（【done】の残り）に寄せた（TPM メンバーが、振るか捨てるかを決める）`];
  }
  const incident = addIncident(ctx, { key: self.key, source: 'remaining', text: `【${heading}】の残り: ${text}` });
  return [`台帳に入れた（TPM メンバーが、振るか捨てるかを決める）: #${incident.n}`];
}

/** `roster report incident` の旗。 */
export interface IncidentOptions {
  text: string
  type: string
  tags: string[]
  severe: boolean
}

/** メッセージキューが応えない時に、roster report incident が台帳に書いた後で出す行。 */
const INCIDENT_NOT_SENT = 'メッセージキューが応えないので、TPM メンバーには送っていない（台帳には書いた。打ち直さない。TPM メンバーにも送れないので、止まった事を返答に書く）';

/** f を動かす。メッセージキューが応えない誤り（QueueDownError）だけを受けて返し、ほかの誤りは投げる。 */
async function unlessQueueDown<T>(f: () => Promise<T>): Promise<T | QueueDownError> {
  try {
    return await f();
  }
  catch (e) {
    if (e instanceof QueueDownError) return e;
    throw e;
  }
}

/** 台帳に書いた後の送りの結果の行。送れなかった時（どの訳でも）は、誤りにせず、送っていない事と訳を出す（誤りで終わると、打ち直しで台帳に 2 件書かれる）。 */
async function sentOrNot(send: () => Promise<string>): Promise<string> {
  try {
    return await send();
  }
  catch (e) {
    if (e instanceof QueueDownError) return INCIDENT_NOT_SENT;
    if (e instanceof TpmError) return `TPM メンバーには送っていない（台帳には書いた。打ち直さない）: ${e.message}`;
    throw e;
  }
}

/**
 * メンバーが、気づいた出来事（起きた事実）を台帳に書き、TPM メンバーに知らせる（【incident】）。課題管理には書かない。
 * 順は、送る前の検査 → 台帳に書く → TPM メンバーに送る。まだ渡っていない物があって検査が止めた時は、台帳にも書かない（打ち直しで書く）。
 * メッセージキュー（NATS）が応えない時（検査の問い・置く所のどちらでも）は、止めずに台帳に書き、送っていない事を結果に出して、誤りにせず終わる
 * （誤りで終わると、打ち直しで台帳に 2 件書かれる。応えない事は、queueDown が居場所の状態と gate.jsonl に残してある）。
 * メッセージキューが止まった事を、メッセージキューに頼らずに台帳に残すための、この命令だけの扱い。
 */
export async function reportIncident(ctx: Context, options: IncidentOptions): Promise<string[]> {
  const type = incidentType(options.type);
  requireLedger(ctx);
  const checked = await unlessQueueDown(() => sender(ctx));
  const self = checked instanceof QueueDownError ? requireSelf(ctx) : checked;
  const incident = addIncident(ctx, { key: self.key, source: 'report', text: options.text, type, tags: options.tags, severe: options.severe });
  const counts = tagLines(ctx, incident);
  const sent = checked instanceof QueueDownError ? INCIDENT_NOT_SENT : await sentOrNot(() => toTpm(ctx, self, 'incident', incidentBody(incident, counts)));
  // castlist の仕事の表へ（台帳に書いたので、TPM メンバーに送れなかった時も送る。castlist を設定した時だけ。送れなくても止めない）。
  await sendWork(ctx, incidentWork(ctx, incident));
  return [`台帳に書いた: ${incidentLine(incident)}`, ...counts, sent];
}

/** 問いの命令が、返事の要らない字で断った時に勧める、メンバーの待たない送り方（t-9ncz）。 */
const NOTE_ADVICE = '返事の要らない知らせは roster report note "<本文>" で送ってください（【note】。TPM メンバーへ届き、状態は替えない）。済んだ事は roster report done・merged、思わぬ出来事は roster report incident で。';
const LEAD_NOTE_ADVICE = '返事の要らない知らせは roster report note "<本文>" で送ってください（【note】は Tech Lead メンバーでなく TPM メンバーへ届く）。Tech Lead メンバーへの済んだ事は roster report done・merged で。';
const DEVOPS_ADVICE = 'CPU負荷が高い試しを早く終えた時は、何も送らず roster heavy return で割り当てを返します（protocol.md の「roster を動かす環境の負荷」）。止めた知らせ（--what "止めた: …"）は、返事の要らない字を除いて --what のまま送ってください。ほかの知らせは roster report note "<本文>"（【note】）で。';

/**
 * 返事の要らない知らせを、班の TPM メンバーへ送る（【note】。t-9ncz）。状態は替えない（問いでないので、作業中のまま）。課題に記録は書かない。
 * 宛先は【incident】【ask-tpm】と同じ班の TPM メンバー（repo のメンバーからも）。TPM 側の行は requireSelf が断り、Auditor と Managing Editor はここで断る。
 */
export async function reportNote(ctx: Context, options: { text: string }): Promise<string[]> {
  const self = requireSelf(ctx);
  if (self.role === 'auditor') throw new TpmError('Auditor は roster report note を打ちません。監査の報告は roster report audit、HUMAN の決定は roster report decided で出してください');
  if (self.role === 'managing-editor') throw new TpmError(`Managing Editor は roster report note を打ちません。${EDITOR_INSTEAD}`);
  if (options.text.trim() === '') throw new TpmError('知らせの本文を書いてください。送っていません');
  await sender(ctx);
  return [await toTpm(ctx, self, 'note', options.text)];
}

/**
 * 【incident】の本文: `#<番号>[ [深刻]] <種類>: <事実>（tag: a・b）`。counts（tag ごとの件数の行など）があれば、`／` で続ける
 * （「これで N 件目」を、打ったメンバーの画面だけでなく TPM メンバーにも見せる。t-q49q）。
 */
function incidentBody(incident: Incident, counts: string[]): string {
  const tags = incident.tags.length === 0 ? '' : `（tag: ${incident.tags.join('・')}）`;
  return `#${incident.n}${incident.severe ? ' [深刻]' : ''} ${incident.type === undefined ? '' : INCIDENT_TYPES[incident.type]}: ${incident.text}${tags}${counts.map(c => `／${c}`).join('')}`;
}

/**
 * 命令が見つけた揺れの件（commands/flaky.ts）を、TPM メンバーへ送る。送れたら true。
 * 送る前の未読の検査（assertRead）は通さない: 検査はメンバーの行き違いを防ぐための物で、機械が見た事実の知らせには当たらない。
 * 裏の見張りで検査が止めると、止まった時の印が関わらない所で渡り、送り直しで台帳に 2 件目ができる（t-q49q の review-1 の指摘 2）。
 * メッセージキューが応えない・TPM メンバーの居場所が無いなど、送れない時は false（誤りにしない。件に unsent の印を書くのは呼ぶ側）。
 */
export async function sendFoundIncident(ctx: Context, incident: Incident, counts: string[]): Promise<boolean> {
  try {
    const self = requireSelf(ctx);
    // キューに届くかは、queueDown（メンバーの状態を「待つ」に替え、gate.jsonl に止めた記録を残す）を通らずに見る: 裏の見張りは待っていない。
    await (await ctx.mailroom()).lag();
    await toTpm(ctx, self, 'incident', incidentBody(incident, counts));
    return true;
  }
  catch {
    return false;
  }
}

/** 状態 wait の字を出し（居場所に見せ、state にも持つ）、移りを waits.jsonl に残す。自分の宛先を返す。 */
export function showWait(ctx: Context, text: string, options: { hand?: boolean } = {}): string {
  const address = ownAddress(ctx);
  putWait(ctx, address, text, options);
  recordWait(ctx, address, text);
  return address;
}

/** TPM メンバーに決めてほしいことを送り（【ask-tpm】）、状態を回答待ちにする。 */
export async function askTpm(ctx: Context, options: { text: string, waitingFor: string, replyTo?: string, review?: number, wording?: number, needsReply?: boolean }): Promise<string[]> {
  const checked = refuseOneway({ command: 'roster ask tpm', heading: 'ask-tpm', fields: [options.text, options.waitingFor], advice: NOTE_ADVICE, needsReply: options.needsReply });
  const self = await sender(ctx);
  if (options.review !== undefined && options.wording !== undefined) throw new TpmError('--review と --wording は一緒に書けません（上げる判定は 1 つ）。送っていません');
  if (options.wording !== undefined) return askTpmWording(ctx, self, { ...options, wording: options.wording }, checked);
  if (options.review === undefined) return [await toTpm(ctx, self, 'ask-tpm', options.text, options.replyTo), ...checked, ...wait(ctx, 'tpm', options.waitingFor)];
  // レビューの判定を受けずに上げる: TPM メンバーは判定を受け取っていないので、レビューのページの URL を本文に足し、上げたことを頼みの記録に残す。
  const review = readReviews(ctx).find(r => r.n === options.review);
  if (review === undefined || review.key !== self.key) throw new TpmError(`--review は、自分の課題（${self.key}）のレビューの頼みの番号にしてください（roster review list --key ${self.key} で見る）`);
  if (review.verdict === undefined || review.page === undefined) throw new TpmError(`レビュー #${review.n} は、まだ判定が返っていません。送っていません`);
  // 上げるのは「Needs changes」を受けない時だけ（ほかの判定は、受けるか・直すかを課題のメンバーが決めて進む）。
  if (review.verdict !== 'reject') throw new TpmError(`レビュー #${review.n} の判定は「${VERDICTS[review.verdict]}」です。--review で上げるのは「${VERDICTS.reject}」を受けない時だけです（ほかの判定は、指摘ごとに自分で決めて進む）。送っていません`);
  const sent = await toTpm(ctx, self, 'ask-tpm', `レビュー #${review.n}（判定: ${VERDICTS[review.verdict]}。${review.page}）を受けない: ${options.text}`, options.replyTo);
  // 2 度目に上げても、最初に上げた時刻を残す。
  if (review.escalatedAt === undefined) patchReview(ctx, review.n, { escalatedAt: ctx.now().toISOString() });
  // 置き場のレビューのページを「上げた」にする（TPM メンバーが決めたら roster page reply --answered --on tpm で外す）。
  return [sent, ...checked, ...await markEscalated(ctx, review.page), ...wait(ctx, 'tpm', options.waitingFor)];
}

/**
 * 文言の判定（Needs changes）を受けずに上げる（roster ask tpm --wording。上げ先 Y の入口。AI-141）: TPM メンバー・Director・Managing Editor が依頼の番号と判定のページを
 * 本文の字から探さずに済むよう、頭に頼みの番号・判定・判定のページ・PR を足し、上げた時刻を頼みの記録に残す。
 */
async function askTpmWording(ctx: Context, self: RoleRecord, options: { text: string, waitingFor: string, replyTo?: string, wording: number }, checked: string[]): Promise<string[]> {
  const ask = readWordingAsks(ctx).find(a => a.n === options.wording);
  if (ask === undefined || ask.key !== self.key) throw new TpmError(`--wording は、自分の課題（${self.key}）の文言の確認の依頼の番号にしてください（roster wording list で見る）`);
  // merge 条件の確認で見るのは、その PR のいちばん新しい依頼。古い依頼を上げると、Managing Editor の roster wording allow が断る（review-12 の提案 1）。
  const later = readWordingAsks(ctx).find(a => a.n > ask.n && pullKey(a.url) === pullKey(ask.url));
  if (later !== undefined) throw new TpmError(`文言の確認 #${ask.n} の後に、同じ PR の依頼 #${later.n} があります。上げるのは、いちばん新しい依頼（#${later.n}）の判定です。送っていません`);
  if (ask.verdict === undefined || ask.page === undefined) throw new TpmError(`文言の確認 #${ask.n} は、まだ判定が返っていません。送っていません`);
  if (ask.verdict !== 'reject') throw new TpmError(`文言の確認 #${ask.n} の判定は「${WORDING_VERDICTS[ask.verdict]}」です。--wording で上げるのは「${WORDING_VERDICTS.reject}」を受けない時だけです。送っていません`);
  const sent = await toTpm(ctx, self, 'ask-tpm', `文言の確認 #${ask.n}（判定: ${WORDING_VERDICTS[ask.verdict]}。${ask.page}・${ask.url}）を受けない: ${options.text}（上げ先は TPM メンバー → Director → Managing Editor。通すなら Managing Editor が roster wording allow ${ask.n}）`, options.replyTo);
  if (ask.escalatedAt === undefined) patchWordingAsk(ctx, ask.n, { escalatedAt: ctx.now().toISOString() });
  return [sent, ...checked, ...wait(ctx, 'tpm', options.waitingFor)];
}

/**
 * repo のメンバーが、Tech Lead メンバーに問いを送り（【ask-lead】）、状態を回答待ち(Lead) にする。答えは【notify】で来る。
 * Tech Lead メンバーが無い時（落ちた・応えない）は、送らずに止まる（TPM メンバーへの相談は roster ask tpm）。
 */
export async function askLead(ctx: Context, options: { text: string, waitingFor: string, needsReply?: boolean }): Promise<string[]> {
  const checked = refuseOneway({ command: 'roster ask lead', heading: 'ask-lead', fields: [options.text, options.waitingFor], advice: LEAD_NOTE_ADVICE, needsReply: options.needsReply });
  const self = await sender(ctx);
  if (!isRepoMember(self)) throw new TpmError('roster ask lead は、Tech Lead メンバーが起こした repo のメンバーが打ちます。ほかのメンバーは roster ask tpm で TPM メンバーに送ってください');
  return [await toBoss(ctx, self, 'ask-lead', options.text), ...checked, ...wait(ctx, 'lead', options.waitingFor)];
}

/**
 * --supersede で名指した古い確認を、送る前に確かめる。受けるのは、自分の Key の、今返事待ちの確認だけ。
 * 置き場に聞けない時（止まっている）は、返事待ちかを確かめずに通す（送った後に印を外せず、直し方の行が出る）。
 */
async function assertSupersede(ctx: Context, self: RoleRecord, url: string, supersede: string[]): Promise<void> {
  for (const old of supersede) {
    const owner = pageOwner(ctx, old);
    if (owner === undefined) throw new TpmError(`--supersede は、置き場の確認のページの URL にしてください: ${old}`);
    if (owner.project !== basename(ctx.state.dir) || owner.key !== pageKey(self.key)) {
      throw new TpmError(`--supersede: ${self.key} の確認だけを置き換えられます（別の project・Key のページ）: ${old}`);
    }
    if (samePage(ctx, old, url)) throw new TpmError(`--supersede に、送る確認そのものは書けません: ${old}`);
  }
  if (supersede.length === 0) return;
  const waiting = await waitingUrls(ctx, self.key);
  if (waiting === undefined) return;
  const notWaiting = supersede.filter(old => !waiting.some(w => samePage(ctx, w, old)));
  if (notWaiting.length > 0) {
    throw new TpmError([
      `--supersede: 返事待ちではありません（答え済みか、roster ask human で送っていない）。何も送っていません:`,
      ...notWaiting,
      `今の ${self.key} の返事待ち: ${waiting.length === 0 ? '無し' : waiting.join(' ')}`,
    ].join('\n'));
  }
}

/**
 * HUMAN に決めてほしいことを書いた確認のページを、TPM メンバーに送る。ページは開かない（HUMAN は画面のサーバーのページの一覧で見る）。
 * supersede は、この確認で置き換える古い確認。送った後、その返事待ちの印を外す（答える要が無くなったため）。
 */
export async function askHuman(ctx: Context, options: { url: string, items: string[], waitingFor: string, supersede?: string[], needsReply?: boolean }): Promise<string[]> {
  const checked = refuseOneway({ command: 'roster ask human', heading: 'ask-human', fields: [...options.items, options.waitingFor], advice: 'HUMAN の答えは必ず返ります。返事の要らない字を除いて送るか、知らせるだけなら確認でなく結果のページに書いてください。', needsReply: options.needsReply });
  const self = await sender(ctx);
  notAuditor(self, 'roster ask human');
  // repo のメンバーの確認は、Tech Lead メンバーがまとめて送る（HUMAN への確認が、メンバーごとにばらばらに届かないように）。
  if (isRepoMember(self)) throw new TpmError(`repo のメンバー（${self.key}）は roster ask human を打ちません。HUMAN に決めてほしいことは、roster ask lead で Tech Lead メンバー（${self.subject ?? ''}）に送ってください（Tech Lead メンバーが、まとめて確認にする）。送っていません`);
  if (options.items.length === 0) throw new TpmError('--item で、決めてほしい項目の題を 1 つ以上書いてください');
  const supersede = options.supersede ?? [];
  const body = [
    `${options.url} 項目: ${options.items.map((item, i) => `(${i + 1}) ${item}`).join(' ')}`,
    ...(supersede.length === 0 ? [] : [`置き換える確認: ${supersede.join(' ')}`]),
  ].join(' ');
  await notRepeatToTpm(ctx, self, 'ask-human', body);
  await assertSupersede(ctx, self, options.url, supersede);
  const recorded = await record(ctx, self, {
    kind: '確認',
    role: noteRole(self),
    summary: `HUMAN に確かめる（${options.items.length} 項）`,
    links: [{ label: '確認', url: options.url }, ...supersede.map(url => ({ label: '置き換えた確認', url }))],
    points: options.items,
  });
  // 前の確認を置き換える時は、置き換えた【ask-human】を返事の先にする（頼みが、前の頼みを閉じる）。
  const sent = await toHumanTpm(ctx, self, 'ask-human', body, askedPm(ctx, self.key, supersede));
  // 置き場の確認のページを返事待ちにする（HUMAN が、画面のサーバーのページの一覧の印と件数で気づく）。書けなくても、送った事は変わらない。
  // 置き換えた古い確認は、返事待ちから外す（残すと、答える要の無いページが「返事待ち」に出続ける）。
  const marks = await replyLine(ctx, options.url, 'waiting');
  for (const old of supersede) marks.push(...await replyLine(ctx, old, 'answered', '置き換えたので返事待ちを外した'));
  return [...recorded, sent, ...checked, ...marks, ...wait(ctx, 'human', options.waitingFor)];
}

/** `roster ask devops` の旗。what か heavy のどちらか 1 つ。heavy（CPU負荷が高い試しの割り当ての頼み）は minutes が要る。 */
export interface AskDevopsOptions {
  what?: string
  heavy?: string
  minutes?: number
  stops?: string
  why: string
  urgent: boolean
  /** 返事の要らない字の当たりを見ずに送る（--needs-reply。oneway-words.ts）。 */
  needsReply?: boolean
  /**
   * resource-scheduler の列に置いた頼み（サービスの道の間。AI-130 の段 11）: 本文に頼みの id と判じ待ちの訳を添え、host の頼みの行は書かない
   * （頼みはサービスの列に在る）。付けるのは roster ask devops --heavy の命令（heavy-ask.ts）。
   */
  queued?: { id: string, why: string }
}

/** --heavy の頼みの、何をと長さ（確かめて返す）。 */
export function heavyFields(options: Pick<AskDevopsOptions, 'heavy' | 'minutes'>): { heavy: string, minutes: number } {
  const heavy = (options.heavy ?? '').trim();
  if (heavy === '' || /[\r\n]/.test(heavy)) throw new TpmError('--heavy に、何を流すかを 1 行で書いてください');
  const minutes = options.minutes;
  if (minutes === undefined || !Number.isInteger(minutes) || minutes < 1 || minutes > MAX_MINUTES) throw new TpmError(`--heavy には --minutes（流す長さの見込み。1〜${MAX_MINUTES} の整数の分）を付けてください（割り当ては長くても ${MAX_MINUTES} 分。越えるなら分けて頼む）`);
  return { heavy, minutes };
}

/**
 * 共有の環境で DevOps Engineer メンバーの手が要ることを、TPM メンバーに送る（【ask-devops】）。
 * --heavy は CPU負荷が高い試しの割り当ての頼み: 本文を決まった形（何を・長さ・待つ間に止まる物）で作り、状態を割り当て待ち（返事待ち）にする（t-9eh8）。
 */
export async function askDevops(ctx: Context, options: AskDevopsOptions): Promise<string[]> {
  if ((options.what === undefined) === (options.heavy === undefined)) throw new TpmError('--what か --heavy のどちらか 1 つを書いてください（CPU の割り当てを頼むのは --heavy）');
  const checked = refuseOneway({ command: 'roster ask devops', heading: 'ask-devops', fields: [options.what, options.heavy, options.why], advice: DEVOPS_ADVICE, needsReply: options.needsReply });
  const urgent = `／急ぎ: ${options.urgent ? 'はい' : 'いいえ'}`;
  if (options.heavy === undefined) {
    if (options.minutes !== undefined || options.stops !== undefined) throw new TpmError('--minutes・--stops は --heavy（CPU の割り当ての頼み）に付けます');
    const self = await sender(ctx);
    return [await toTpm(ctx, self, 'ask-devops', `何を: ${options.what}／なぜ: ${options.why}${urgent}`), ...checked];
  }
  const { heavy, minutes } = heavyFields(options);
  const stops = options.stops?.trim() || '無し';
  const self = await sender(ctx);
  const body = `何を: ${HEAVY_TRIAL}: ${heavy}／長さ: ${minutes} 分ほど／待つ間に止まる物: ${stops}／なぜ: ${options.why}${urgent}${options.queued === undefined ? '' : `／頼みの id: ${options.queued.id}（resource-scheduler の列で、DevOps の判じを待つ。訳: ${options.queued.why}。roster heavy asks で見られる）`}`;
  const sent = await toTpm(ctx, self, 'ask-devops', body);
  // 送れた頼みを、頼みと答えの記録に残す（後の測りに使う。頼みの訳と、待つ間に止まる物は残さない。AI-130 の段 6）。
  const key = keyOf(ctx.env);
  if (key !== undefined && options.queued === undefined) recordAsk(permitsDir(ctx), { id: randomUUID(), key, project: basename(ctx.project), what: heavy, minutes, load1: loadavg()[0] ?? 0 }, ctx.now());
  return [sent, ...checked, ...wait(ctx, 'tpm', `${HEAVY_WAIT.asked}: ${heavy}。${HEAVY_NO_HUMAN}`)];
}

/**
 * CPU負荷が高い試しの「待つ」の答えを受けた後の状態（`roster wait heavy "<何を>" --queue|--load --until <時刻>`）。
 * この時は誰の答えも待たず、時刻が来たら自分で頼み直すので、回答待ちの頭を付けない（待ちの種類は other で送られる。t-9eh8）。
 */
export function waitHeavy(ctx: Context, what: string, options: { reason: 'queue' | 'load', until: string }): string[] {
  const trial = what.trim();
  if (trial === '' || /[\r\n]/.test(trial)) throw new TpmError('何を流す頼みかを 1 行で書いてください');
  const until = retryTime(options.until, ctx.now());
  const text = `${HEAVY_WAIT[options.reason]}: ${trial}。${new Date(until).toISOString().slice(0, 19)}Z の後に頼み直す。${HEAVY_NO_HUMAN}`;
  const address = showWait(ctx, text);
  ctx.state.write(waitFile(address), { kind: 'heavy', text, at: ctx.now().toISOString() } satisfies WaitRecord);
  return [`状態: ${text}`];
}

/** 【merged】【doc-fix】の本文に足す、その PR のいちばん新しいレビュー（`／レビュー: #12 Approved（見た 1a2b3c4）`。TPM メンバーが記録を引かずに見られる）。 */
function reviewSuffix(ctx: Context, pr: string): string {
  const key = pullKey(pr);
  const latest = key === undefined ? undefined : latestReview(readReviews(ctx), key);
  return `／レビュー: ${latest === undefined ? '記録無し' : reviewNote(latest)}`;
}

/** 自分の PR を 1 本 merge したと知らせる（【merged】）。 */
export async function reportMerged(ctx: Context, options: { pr: string, note: string, unchecked?: string, notMine?: string }): Promise<string[]> {
  const self = await sender(ctx);
  notAuditor(self, 'roster report merged');
  const own = ownMerged(ctx, options, 'roster report merged');
  const checked = assertMerged(ctx, [options.pr], options.unchecked, UNCHECKED_BOTH);
  const main = mainWorkflows(ctx, options.pr, options.unchecked);
  const sent = await toBossSent(ctx, self, 'merged', `${options.pr} ${options.note}${main}${reviewSuffix(ctx, options.pr)}${checked}`);
  // castlist の仕事の表へ（castlist を設定した時だけ。送れなくても止めない）。
  await sendWork(ctx, messageWork(ctx, sent, { kind: 'merged', target: options.pr }));
  return [sentNote(sent), ...own];
}

/**
 * 【merged】【doc-fix】で名指した PR が、自分の課題の merge 済みの PR かを確かめる（own-pr.ts。番号の書き違いで、別の課題の PR の【merged】を送らない。t-6ruy）。
 * --unchecked の時は gh で読まない PR なので見ない。通した時に出す行（--not-mine の時の 1 行）を返す。
 */
function ownMerged(ctx: Context, options: { pr: string, unchecked?: string, notMine?: string }, command: string): string[] {
  if (options.unchecked !== undefined) return [];
  return assertOwnPr(ctx, options.pr, { want: 'MERGED', command, ...(options.notMine === undefined ? {} : { notMine: options.notMine }) });
}

/** 挙げるだけの repo で【doc-fix】を断った時に、台帳の件に付ける tag（t-z82k）。 */
export const DOC_FIX_REFUSED_TAG = '挙げるだけのrepoを直した';

/**
 * 文書やコメントの食い違いを直した PR を merge したと知らせ、課題があれば記録を書く（【doc-fix】）。
 * PR の repo が文書の食い違いを挙げるだけの repo なら（doc-mismatch.ts）、送らず記録も書かず、台帳に件を書いて止まる（t-z82k）。
 * merge 済みの PR にしか打てないので、書き替えそのものは防げない。merge の後に見つけて、戻すかを TPM メンバーと HUMAN が決められるようにする。
 */
export async function reportDocFix(ctx: Context, options: { pr: string, note: string, unchecked?: string, notMine?: string }): Promise<string[]> {
  const self = await sender(ctx);
  notAuditor(self, 'roster report doc-fix');
  const own = ownMerged(ctx, options, 'roster report doc-fix');
  const checked = assertMerged(ctx, [options.pr], options.unchecked, UNCHECKED_BOTH);
  const repo = parsePr(options.pr)?.repo;
  const rule = docMismatchFor(ctx, repo);
  if (rule.value === 'report') {
    const name = repo ?? options.pr;
    requireLedger(ctx);
    const incident = addIncident(ctx, {
      key: self.key,
      source: 'report',
      tags: [DOC_FIX_REFUSED_TAG],
      text: `文書の食い違いを挙げるだけの repo（${name}・${ruleText(rule)}）で、食い違いを直した PR を merge した: ${options.pr} ${options.note}`,
    });
    throw new TpmError(`${name} は、文書の食い違いを挙げるだけの repo です（on-doc-mismatch: report・${rule.from}）。【doc-fix】は送りません。PR は merge 済みなので、台帳に #${incident.n} として書きました。戻す（revert）かは自分で決めず、roster ask tpm で TPM メンバーに知らせてください`);
  }
  const main = mainWorkflows(ctx, options.pr, options.unchecked);
  const body = `${options.pr}（merge 済み）${options.note}${main}${reviewSuffix(ctx, options.pr)}${checked}`;
  await notRepeatToBoss(ctx, self, 'doc-fix', body);
  const recorded = await record(ctx, self, { kind: '文書の修正', role: noteRole(self), summary: options.note, links: [{ label: 'PR（merge 済み）', url: options.pr }], points: [] });
  return [...recorded, await toBoss(ctx, self, 'doc-fix', body), ...own];
}

/** `roster report done --kind` の値（`roster page put --kind` と同じ語）と、課題に書く記録の種類。 */
export const DONE_KINDS = { proposal: '提案', plan: '計画', result: '結果', audit: '監査' } as const satisfies Record<string, NoteKind>;
/** `roster report done --kind` に書ける値。 */
export type DoneKind = keyof typeof DONE_KINDS;

/** `--kind` の値を読む。前の値（提案・計画・結果）は誤りにし、替わりの値を案内する。 */
export function doneKind(value: string): DoneKind {
  if (Object.hasOwn(DONE_KINDS, value)) return value as DoneKind;
  const renamed = Object.entries(DONE_KINDS).find(([, note]) => note === value)?.[0];
  if (renamed !== undefined) throw new TpmError(`--kind ${value} は ${renamed} に替わりました（--kind ${renamed}）`);
  throw new TpmError(`--kind は ${Object.keys(DONE_KINDS).join('・')} のどれかにしてください`);
}

/** `roster report done` の旗。 */
export interface DoneOptions {
  url?: string
  /** 成果の種類。課題の記録は DONE_KINDS の日本語の種類で書く。 */
  kind: DoneKind
  summary: string
  /** 依頼の外で直すとよい物・やらなかった物・merge していない PR。無ければ「なし」。直すのを勧める物には「確かめた: 方法」か「確かめていない」を添える（命令は中身を見ない）。 */
  remaining?: string
  /** 【ask-human】で送った項目の題。無ければ「なし」。 */
  decisions?: string
  points: string[]
  /** 1 通で済ませた依頼書（名か URL）。無ければ、見ていた依頼書のいちばん古い 1 つを済ませる。 */
  briefs?: string[]
}

/** 誤りで止まったら undefined を返す（止めずに済ませる物のため）。 */
function quietly<T>(f: () => T): T | undefined {
  try {
    return f();
  }
  catch (e) {
    if (e instanceof TpmError) return undefined;
    throw e;
  }
}

/** メンバー（自分）に渡されていて、【done】が返っていない依頼書。見たかは、TPM メンバーの検査（unsettled）と同じ見た時刻の口で決める。 */
export function ownOpenBriefs(ctx: Context, self: RoleRecord): OpenBrief[] {
  const address = self.address ?? ownAddress(ctx);
  return openBriefs(self, address, sentLog(ctx.state), seenTimes(ctx, { live: true }));
}

/**
 * --briefs に名指した依頼書を、済んでいない依頼書の URL に引き当てる。URL は置き場の同じページか（前の置き場の URL も）で、名（brief-2）は当たるのが 1 つの時だけ受ける。
 * 当たらない・2 つ当たる時は、送らずに止まる（うその「済ませた」を送らない）。
 */
function namedBriefs(ctx: Context, open: OpenBrief[], specs: string[]): string[] {
  const list = open.length === 0 ? '無し' : open.map(b => `${briefName(b.url)}（${b.url}）`).join('・');
  const urls = specs.map((spec) => {
    // 同じ URL の依頼書が 2 つ積まれていても（送り直した時）、同じ依頼書なので 1 つに数える。
    const hits = [...new Set(open.filter(b => /^https?:\/\//.test(spec) ? b.url === spec || samePage(ctx, b.url, spec) : briefName(b.url) === spec).map(b => b.url))];
    if (hits.length > 1) throw new TpmError(`--briefs の ${spec} に当たる依頼書が ${hits.length} つあります。URL で名指してください。送っていません。\n済んでいない依頼書: ${list}`);
    const [hit] = hits;
    if (hit === undefined) throw new TpmError(`--briefs の ${spec} は、渡されていて済んでいない依頼書にありません。送っていません。\n済んでいない依頼書: ${list}`);
    return hit;
  });
  // 名と URL で同じ依頼書を 2 度名指しても、1 つにまとめる。
  return [...new Set(urls)];
}

/** 本文で依頼書を見せる字。名が済んでいない依頼書の中で 2 つ以上に当たる時だけ、URL を添える（TPM メンバーがどれか分かるように）。 */
const briefLabel = (open: OpenBrief[], url: string): string => {
  const name = briefName(url);
  return new Set(open.filter(b => briefName(b.url) === name).map(b => b.url)).size > 1 ? `${name}（${url}）` : name;
};

/** 依頼書 1 つの成果を出した。TPM メンバーは「残り」と「決めてほしいこと」で【dismiss】を送るかを決めるので、どちらも必ず書く。 */
export async function reportDone(ctx: Context, options: DoneOptions): Promise<string[]> {
  const self = await sender(ctx);
  notAuditor(self, 'roster report done');
  const remaining = required(options.remaining, '--remaining（残り）');
  const decisions = required(options.decisions, '--decisions（決めてほしいこと）');
  // 「残り」を台帳に入れる回は、課題管理・送りより前に、台帳が使えるかを見る（途中で止まって、打ち直しで記録が 2 重にならないように。AI-61）。
  if (!noneLeft(remaining)) requireLedger(ctx);
  const kind = DONE_KINDS[options.kind];
  const naming = options.briefs !== undefined && options.briefs.length > 0;
  // 名指した時は、引き当てが誤りで止まれば送らない。名指さない時の数えは案内のためだけなので、連携の道具が誤りで止まっても送る（今までどおり）。
  const open = naming ? ownOpenBriefs(ctx, self) : quietly(() => ownOpenBriefs(ctx, self)) ?? [];
  const named = naming ? namedBriefs(ctx, open, options.briefs ?? []) : undefined;
  const body = `${options.url === undefined ? '' : `${options.url} `}要点: ${options.summary}／残り: ${remaining}／決めてほしいこと: ${decisions}${named === undefined ? '' : `／済ませた依頼書: ${named.map(u => briefLabel(open, u)).join('・')}`}`;
  await notRepeatToBoss(ctx, self, 'done', body);
  const recorded = await record(ctx, self, {
    kind,
    role: noteRole(self),
    summary: oneLine(options.summary),
    links: options.url === undefined ? [] : [{ label: kind, url: options.url }],
    points: options.points,
  });
  // 返事の先は、この【done】が済ませる依頼書（名指した物、無ければ見ていたいちばん古い 1 つ。openBriefs と同じ決め方）のうち、送った id の分かるいちばん古い物。
  const at = ctx.now().toISOString();
  const settles = named === undefined ? open.filter(b => b.seen !== undefined && b.seen <= at).slice(0, 1) : open.filter(b => named.includes(b.url));
  const done = await toBossSent(ctx, self, 'done', body, named === undefined ? {} : { briefs: named }, settles.find(b => b.id !== undefined)?.id);
  const sent = sentNote(done);
  // castlist の仕事の表へ（castlist を設定した時だけ。送れなくても止めない）。
  await sendWork(ctx, messageWork(ctx, done, { kind: 'done' }));
  // repo のメンバーは、次の依頼書を Tech Lead メンバーから受ける。
  const next = isRepoMember(self) ? WAIT_NEXT_BRIEF_LEAD : WAIT_NEXT_BRIEF;
  showWait(ctx, next);
  // 名指さず、見ていて済んでいない依頼書がいくつもあれば、済んだのは古い 1 つだけと知らせる（止めない。1 通で済ませた時の名指し忘れ）。
  const seenOpen = named === undefined ? open.filter(b => b.seen !== undefined) : [];
  const hint = seenOpen.length < 2 ? [] : [`済ませた依頼書がいくつもあれば --briefs で名指す（今は ${briefName(seenOpen[0]?.url ?? '')} だけを済ませた。済んでいない: ${seenOpen.slice(1).map(b => briefName(b.url)).join('・')}）`];
  return [...recorded, sent, ...keepRemaining(ctx, self, 'done', remaining), ...hint, `状態: ${next}（次の【brief】か【dismiss】を待つ。自分から【end】を送らない）`];
}

/** `roster report end` の旗。 */
export interface EndOptions {
  url?: string
  prs: string[]
  removed: string[]
  /** 残っている物。無ければ「なし」。 */
  left?: string
  /** --pr の merge を確かめない訳（gh で読めない PR）。 */
  unchecked?: string
}

/** 【dismiss】を受けて片付けた。課題に結果を書き、課題を閉じる（メンバーの交代なら閉じない）。 */
export async function reportEnd(ctx: Context, options: EndOptions): Promise<string[]> {
  const self = await sender(ctx);
  notAuditor(self, 'roster report end');
  if (self.dismissed === undefined && !ROLES[self.role].endsWithoutDismiss) {
    throw new TpmError('【dismiss】がまだ来ていません。【done】の後は次の【brief】か【dismiss】を待ち、自分から【end】を送らない');
  }
  // Tech Lead メンバーは、起こした repo のメンバーを片付けてから終える（閉じ忘れのメンバーを残さない）。
  const members = self.role === 'tech-lead' ? repoMembers(ctx, self.key) : [];
  if (members.length > 0) throw new TpmError(`repo のメンバーが名簿に残っています（${members.map(r => r.key).join('・')}）。【end】は送っていません。メンバーごとに roster member dismiss <名> で片付けの指示を送り、【end】を受けて roster member close <名> で閉じてから、打ち直してください（居場所の無いメンバーは、そのまま roster member close <名> で閉じる）`);
  const left = required(options.left, '--left（残っている物）');
  if (!noneLeft(left)) requireLedger(ctx);
  const checked = assertMerged(ctx, options.prs, options.prs.length === 0 ? undefined : options.unchecked);
  const body = `成果: ${options.url ?? 'なし'}／merge した PR: ${options.prs.join(' ') || 'なし'}／消した worktree: ${options.removed.join(' ') || 'なし'}／残っている物: ${left}${checked}`;
  await notRepeatToBoss(ctx, self, 'end', body, END_TAIL);
  const links: NoteLink[] = [
    ...(options.url === undefined ? [] : [{ label: '成果', url: options.url }]),
    ...options.prs.map(pr => ({ label: 'PR（merge 済み）', url: pr })),
  ];
  const out = await record(ctx, self, { kind: '結果', role: noteRole(self), summary: `片付けた（残っている物: ${oneLine(left)}）`, links, points: [] });
  // 閉じられなかった事は【end】の本文に足す（止めると、結果のコメントだけが残って【end】が届かない）。
  let closeFailure: string | undefined;
  if (self.issue !== undefined && ctx.tracker.owns(self.issue)) {
    if (self.dismissed === 'handover') {
      out.push(`課題は閉じない: ${self.issue}（メンバーの交代。次のメンバーが引き継ぐ）`);
    }
    else if (isRepoMember(self)) {
      // 分けた課題は、repo のメンバーが先に片付けを終える。課題を済みにするのは、Tech Lead メンバーの片付けの時。
      out.push(`課題は閉じない: ${self.issue}（repo のメンバー。課題を済みにするのは、Tech Lead メンバーの片付けの時）`);
    }
    else {
      const closed = await closeIssue(ctx, self.issue);
      closeFailure = closed.failure;
      out.push(closed.ok ? closed.line : `${closed.line}。【end】に載せたので、TPM メンバーが打ち直す（自分では打ち直さない）`);
      // 閉じた（替えた・もう済んでいた）時だけ、同じ時に対の課題（local-issues）を済みにする（t-ga44）。閉じられなかった時は TPM の roster close・refresh が写す。
      if (closed.ok) out.push(...await syncPairOf(ctx, self.issue));
    }
  }
  const sentBody = closeFailure === undefined ? body : `${body}${END_TAIL}${closeFailure}`;
  out.push(await toBoss(ctx, self, 'end', sentBody, {}, lastDismiss(ctx, self)), ...keepRemaining(ctx, self, 'end', left));
  // repo のメンバーを閉じるのは、Tech Lead メンバー（roster member close）。
  const closing = isRepoMember(self) ? WAIT_MEMBER_CLOSE : WAIT_CLOSE;
  showWait(ctx, closing);
  out.push(`状態: ${closing}（居場所は自分で閉じない）`);
  return out;
}

/** そのメンバー（今の居場所）が受けた、いちばん新しい【dismiss】の id（【end】の返事の先）。無ければ undefined（【dismiss】を待たずに終える役割など）。 */
function lastDismiss(ctx: Context, self: RoleRecord): string | undefined {
  // 【dismiss】を受けていないメンバー（【dismiss】を待たずに終える役割・【dismiss】の後に【brief】で戻されたメンバー）は、前の【dismiss】を先にしない。
  if (self.dismissed === undefined) return undefined;
  const assigned = fromAssigner(self);
  return byTime(sentLog(ctx.state)).findLast(l => l.heading === 'dismiss' && l.key === self.key && assigned(l) && (self.address === undefined || l.to === self.address))?.id;
}

/** 送った時刻の順（同じ時刻は file の順のまま）。後から足した行（commands/mail.ts の tidyMail）は file の末尾に入るので、file の順では引かない。 */
const byTime = (log: Sent[]): Sent[] => [...log].sort((a, b) => a.at.localeCompare(b.at));

/** Dependabot の PR だけで使う見出し。recreated は、新しい番号の題に替える。 */
export async function reportDependabot(ctx: Context, id: 'merge-request' | 'not-yet' | 'recreated', options: { text: string, title?: string }): Promise<string[]> {
  const self = await sender(ctx);
  const out: string[] = [];
  if (id === 'recreated' && options.title !== undefined) {
    // 居場所の題を替えられなければ、名簿の題も替えない（送る前の検査は、相手を名簿の題で見分ける。居場所の題とずらさない）。知らせは止めない。
    const failed = present(ctx, self.address ?? ownAddress(ctx), { title: options.title });
    if (failed === undefined) {
      self.title = options.title;
      writeRole(ctx, self);
      out.push(`題を替えた: ${options.title}`);
    }
    else {
      out.push(`居場所の題を替えられなかった（名簿の題は ${self.title} のまま）: ${failed}`);
    }
  }
  out.push(await toTpm(ctx, self, id, options.text));
  if (id === 'merge-request') out.push(...wait(ctx, 'tpm', 'merge'));
  return out;
}

// ---- Auditor が打つ ----

/** `roster report audit` の旗。 */
export interface AuditOptions {
  /** 監査のまとめのページ（roster page put --kind audit で置いた URL）。 */
  url: string
  summary: string
  /** HUMAN に決めてほしい項目の題か、勧告の詳細のページの URL（無ければ空）。 */
  items: string[]
}

/** この project の監査のページ（Key audit の folder）で、種類が kind の物か。 */
function auditPage(ctx: Context, url: string, kind: 'audit' | 'finding'): boolean {
  const parts = pageParts(ctx, url);
  return parts !== undefined && parts.project === basename(ctx.state.dir) && parts.key === AUDIT_KEY && parts.kind === kind;
}

/**
 * --url は監査のまとめ（audit-N.html）だけを受ける。答えの出ていない報告は、報告と決定の --url の字で突き合わせるので、
 * 詳細（finding-N.html）やほかのページが入ると、報告が答えの無いまま残り続ける。
 */
function requireAuditSummary(ctx: Context, url: string): void {
  if (auditPage(ctx, url, 'audit')) return;
  throw new TpmError(`--url は、roster page put --kind audit で置いた監査のまとめのページ（…/${AUDIT_KEY}/audit-<番号>.html）の URL にしてください（勧告の詳細のページは --url でなく、項目の字に書く）: ${url}`);
}

/** 字の中の置き場のページの URL（`.html` まで。後ろに続く字を URL に読まない）。 */
const PAGE_URLS_IN_TEXT = /https?:\/\/[\x21-\x7e]*?\.html/g;

/**
 * 監査の項目（--item・--do・--accept・--later）の字を読む。summary は、その報告・決定のまとめの URL（--url）。
 * 字の中の、この project の Key audit の folder のページの URL を、勧告の詳細と見る: まとめそのもの（--url）と、置き場に無いページは止める
 * （まとめや、無いページを写し違えないため）。詳細は finding（この手順から）と、前の監査の audit-N（監査 3 は詳細も audit で置いた）の両方を受ける。
 * Key audit の外の置き場の URL（時系列・ほかの課題のページ・file）と、置き場の外の URL（PR など）は、そのまま通す。
 * 字が詳細の URL で始まれば、詳細の題を引いて頭に付ける（「題 URL」「題 URL 言葉…」）。
 */
async function auditItems(ctx: Context, flag: string, values: string[], summary: string): Promise<string[]> {
  const items: string[] = [];
  for (const value of values) {
    const text = value.trim();
    const details = (text.match(PAGE_URLS_IN_TEXT) ?? []).filter(u => auditPage(ctx, u, 'finding') || auditPage(ctx, u, 'audit'));
    let title: string | undefined;
    for (const url of details) {
      if (samePage(ctx, url, summary)) throw new TpmError(`${flag} の URL が、まとめ（--url）と同じです。勧告の詳細のページ（roster page put --kind finding で置いた物）の URL を書いてください: ${url}`);
      const found = await pageTitle(ctx, url);
      if (text.startsWith(url)) title = found;
    }
    items.push(title === undefined ? text : `${title} ${text}`);
  }
  return items;
}

/**
 * Auditor が、監査のページを HUMAN へじかに報告した（報告は Audit の居場所とページに出ている）。
 * 記録を残し、TPM メンバーに写しを送り（【audit】。TPM メンバーは伝え直さない）、状態を回答待ち(HUMAN) にする。
 * TPM メンバーが起きていなくても報告はできる（写しは送らず、その事を出す）。
 */
export async function reportAudit(ctx: Context, options: AuditOptions): Promise<string[]> {
  const self = await auditor(ctx, 'roster report audit');
  requireAuditSummary(ctx, options.url);
  const items = await auditItems(ctx, '--item', options.items, options.url);
  const decisions = items.length === 0 ? 'なし' : items.map((item, i) => `(${i + 1}) ${item}`).join(' ');
  const body = `${options.url} 要点: ${options.summary}／決めてほしいこと: ${decisions}（写し。HUMAN には Audit の居場所でじかに報告した。伝え直さなくてよい）`;
  const copied = tpmWorkspace(ctx) !== undefined;
  const sent = copied ? await toTpm(ctx, self, 'audit', body) : 'TPM メンバーが起きていないので、写しは送っていない（報告は、この居場所とページで HUMAN に出す）';
  appendAudit(ctx, { kind: 'report', url: options.url, summary: options.summary, items, copied });
  return [sent, ...wait(ctx, 'human', '監査の報告'), 'この居場所に、要点と決めてほしいことを書いて、HUMAN の答えを待つ'];
}

/** `roster report decided` の旗。どれも、監査のページの勧告の題か、勧告の詳細のページの URL。 */
export interface DecidedOptions {
  url: string
  /** する（TPM メンバーが課題にして振る）。 */
  adopted: string[]
  /** 受け入れる（直さない）。 */
  accepted: string[]
  /** 見送る（今は決めない）。 */
  later: string[]
}

/**
 * Auditor が、HUMAN の決定を TPM メンバーに渡す（【decided】）。TPM メンバーは「する」の勧告を課題にして振る。
 * TPM メンバーが起きていなければ、送らず・記録せずに止まる（起きた後に打ち直す）。
 */
export async function reportDecided(ctx: Context, options: DecidedOptions): Promise<string[]> {
  const self = await auditor(ctx, 'roster report decided');
  if (options.adopted.length + options.accepted.length + options.later.length === 0) throw new TpmError('--do・--accept・--later のどれかで、勧告の題を 1 つ以上書いてください');
  requireAuditSummary(ctx, options.url);
  const adopted = await auditItems(ctx, '--do', options.adopted, options.url);
  const accepted = await auditItems(ctx, '--accept', options.accepted, options.url);
  const later = await auditItems(ctx, '--later', options.later, options.url);
  if (tpmWorkspace(ctx) === undefined) throw new TpmError('TPM メンバーが起きていません。決定は送っていません・記録していません。HUMAN にそう伝え、TPM メンバーが起きた後に、同じ命令を打ち直してください');
  const part = (label: string, titles: string[]): string[] => titles.length === 0 ? [] : [`${label}: ${titles.join('、')}`];
  const body = `${options.url} ${[...part('する', adopted), ...part('受け入れる', accepted), ...part('見送る', later)].join('／')}`;
  const sent = await toTpm(ctx, self, 'decided', body);
  appendAudit(ctx, { kind: 'decided', url: options.url, adopted, accepted, later });
  // HUMAN は今この居場所で答えたところなので、新しい待ちとは記録しない（wait の記録は書かず、状態の字だけ替える）。
  const text = WAIT.human('次の /audit');
  showWait(ctx, text);
  return [sent, `状態: ${text}`];
}

// ---- TPM メンバーが打つ ----

/**
 * TPM メンバーの依頼書の元の頼み（route.ts）。返事の先（取り消す依頼書か、まだ応えていない問いが 1 つ）が無い時だけ、使われていない問いから選ぶ。
 * 選べなければ投げる。課題の写しのページを置く前に呼ぶ（止まった回に写しだけが増えないように。PR #655 の review-8）。
 */
export function briefCause(ctx: Context, role: RoleRecord, flags: CauseFlags, supersede: boolean, keepOpen = false): Caused {
  const replyTo = supersede
    ? unsettled(ctx, role, workspaceOf(ctx, role)).briefs.find(b => b.id !== undefined)?.id
    : keepOpen ? undefined : askReply(ctx, role, 'tpm', false).replyTo;
  return chooseCause(ctx, flags, replyTo === undefined ? () => openCauses(ctx, role.role === 'devops-engineer') : undefined);
}

/**
 * 動いているメンバーに、新しい依頼書を送る。keepOpen（--keep-open）は、まだ応えていない問いを返事の先にせず、行に noReply の印を書く
 * （問いを開いたまま送る。印が無いと、openAsks がこの行を「広く応えうる送り」と見て、問いを応え済みと数える。t-b6qd の review-3）。
 * 問いを結ばない送り方を止めるのは、呼ぶ所が写しを置く前に打つ assertBriefAsks。
 */
export async function brief(ctx: Context, role: RoleRecord, url: string, note?: string, settled?: { text: string, choice: SettleChoice }, from: string = TPM_TITLE, caused: Caused = { lines: [] }, keepOpen = false): Promise<string[]> {
  await assertRead(ctx, `${role.key} のメンバー`, role.title);
  // 依頼書と一言の中の PR の今の状態を足す（R24 の (b)。Staff Engineer メンバーの依頼書は、レビューの頼みから命令が作るので見ない）。
  const prs = role.role === 'staff-engineer' ? undefined : await briefPrNow(ctx, url, note);
  const body = withPrNow('brief', [url, issueCopyLine(role), note, settled?.text].filter(v => v !== undefined).join(' '), prs);
  // 前の依頼書を取り消す時は、取り消した依頼書（送った id の分かるいちばん古い物）を返事の先にする（頼みが、前の頼みを閉じる）。
  const superseded = settled?.choice === 'supersede' ? unsettled(ctx, role, workspaceOf(ctx, role)).briefs.find(b => b.id !== undefined)?.id : undefined;
  // 取り消す依頼書が無ければ、そのメンバーのまだ応えていない問いが 1 つの時、それを返事の先にする（仕事を振る者は、問いに次の依頼書で応えることがある）。
  const asked: AskReply = superseded === undefined && !keepOpen ? askReply(ctx, role, from === TPM_TITLE ? 'tpm' : 'lead', false) : { lines: [] };
  const replyTo = superseded ?? asked.replyTo;
  // 元の頼み（caused）は、TPM メンバーの依頼書の時に、呼ぶ所が写しの前に決めて渡す（briefCause）。渡らなければ（Staff Engineer メンバー・Tech Lead メンバーの依頼書）決めない。
  const sent = await toRole(ctx, role, 'brief', body, replyTo, { settle: settled?.choice ?? 'none', ...(keepOpen ? { noReply: true as const } : {}), ...(caused.route === undefined ? {} : { route: caused.route }) }, from);
  role.brief = url;
  delete role.dismissed;
  // 起こした時の依頼書の PR の状態は、もう古い（roster hello が出すのは最初の依頼書の物）。
  delete role.prNow;
  writeRole(ctx, role);
  // 問いを返事の先にした時は、【notify】と同じに、付けたことを出す（黙って付けない）。
  return [sent, ...asked.lines, ...caused.lines, ...prLines(prs)];
}

/** 課題の写しの一言（【brief】とメンバーの roster hello）。写しも、作らなかった訳も無ければ undefined。 */
export function issueCopyLine(role: RoleRecord): string | undefined {
  if (role.issuePage !== undefined) return `課題の写し: ${role.issuePage}`;
  if (role.issueCopySkipped !== undefined) return `課題の写し: 無し（${role.issueCopySkipped}）`;
  return undefined;
}

/** `roster answer` の旗。 */
export interface AnswerOptions {
  text: string
  replyTo?: string
  /** 答えた確認のページの URL。無ければ、その Key の返事待ちのページ（1 枚の時だけ）。 */
  urls?: string[]
  /** その Key の返事待ちのページの、全てへの答え。 */
  all?: boolean
}

/**
 * 答えたにする、置き場のページの URL。--url があればそれ。無ければ、その Key の返事待ちのページ。
 * 返事待ちが 2 枚以上あって、どれへの答えかが書かれていなければ、送る前に止まる（別の確認まで「答えた」にしないため）。
 * 置き場に聞けない時（止まっている）と、返事の状態を持てない前の置き場では空（印は付けないが、答えは返す）。
 */
async function answeredPages(ctx: Context, key: string, options: AnswerOptions): Promise<string[]> {
  const urls = options.urls ?? [];
  const foreign = urls.find(url => !isStorePage(ctx, url));
  if (foreign !== undefined) throw new TpmError(`--url は、置き場の確認のページの URL にしてください: ${foreign}`);
  if (urls.length > 0) return urls;
  const waiting = await waitingUrls(ctx, key) ?? [];
  if (waiting.length > 1 && options.all !== true) {
    throw new TpmError([
      `${key} に、返事待ちのページが ${waiting.length} 枚あります。答えは送っていません・記録も書いていません。`,
      ...waiting,
      'どのページへの答えかを --url <URL>（何度でも）で書くか、全てへの答えなら --all を付けて、打ち直してください',
    ].join('\n'));
  }
  return waiting;
}

/** 【ask-human】の行の、確認のページの URL（本文の頭。見出しの字の長さで切らない: 見出しの前の名の行も同じに読む。t-pdu8）。 */
export const askHumanUrl = (l: Pick<Sent, 'text'>): string => l.text.slice(l.text.indexOf('】') + 1).split(/\s/)[0] ?? '';

/**
 * その Key のメンバーが、urls の確認のページを送った【ask-human】の id（【answer】と、置き換える【ask-human】の返事の先）。無ければ undefined。
 * 同じページを 2 度送っていれば新しい方（古い方は、答え済みかもしれない）。ページがいくつもあれば、そのうちいちばん古い物。
 */
function askedPm(ctx: Context, key: string, urls: string[]): string | undefined {
  return askedPms(ctx, key, urls)[0]?.id;
}

/**
 * urls の確認のページそれぞれを送った【ask-human】（古い順。同じ行は 1 つに）。ページごとに、同じページを 2 度送っていれば新しい方。
 * 送った記録に無いページ（roster ask human で送っていない）は数えない。
 */
function askedPms(ctx: Context, key: string, urls: string[]): Sent[] {
  if (urls.length === 0) return [];
  const asked = byTime(sentLog(ctx.state)).filter(l => l.heading === 'ask-human' && l.key === key);
  const latest = new Set(urls.flatMap(u => asked.findLast(l => samePage(ctx, askHumanUrl(l), u))?.id ?? []));
  return asked.filter(l => latest.has(l.id));
}

/** HUMAN の答えを返す。課題があれば、返す前に「決定」の記録を書く。返した後、置き場の返事待ちのページを答えたにする。 */
export async function answer(ctx: Context, key: string, options: AnswerOptions): Promise<string[]> {
  requireTpmSide(ctx, 'roster answer');
  // HUMAN と話すのは組織の上の TPM 側の行だけ（【ask-human】もそこへ届く）。部下の TPM メンバーは答えない（review-7 の指摘 1）。
  if (!sweepsOrg(ctx)) throw new TpmError('roster answer は、HUMAN と話す組織の上の TPM 側の行（Director）が打ちます。部下の TPM メンバーは、HUMAN に決めてほしい事を roster ask director で頼んでください。答えは送っていません');
  const role = await receiver(ctx, key);
  if (role.address !== undefined) await assertNotRepeat(ctx, 'answer', TPM_TITLE, role.address, options.text, options.replyTo);
  const pages = await answeredPages(ctx, key, options);
  // 課題の記録は HUMAN の決めの写しなので、PR の状態を足す前の本文で書く。
  // PR の今の行は記録を書く前に読む（足すと長すぎる時に、記録だけ書いて止まらないように）。
  const prs = prNow(ctx, options.text);
  const body = withPrNow('answer', options.text, prs);
  // 課題の記録の先は、打った Director の周り（その班の設定の課題管理）で決まる。前提: 組織の課題管理の道具は Key の形で記録の先を選ぶので、
  // 班ごとに違う課題管理（班の設定にだけ書いた github など）は、組織の設定の folders に班の repo を入れて読ませる（review-7 の指摘 7。的の行の班の設定から組む形は、まだ作っていない）。
  const recorded = await record(ctx, role, { kind: '決定', role: 'TPM', summary: oneLine(options.text), links: [], points: [] });
  // 返事の先は、旗が無ければ、答えた確認を送った【ask-human】（いくつもあれば、いちばん古い物）。
  // 行の返事の先は 1 つなので、ほかの【ask-human】は、それぞれを返事の先にした短い【answer】で閉じる（--all・--url を並べた時。
  // 閉じないと、2 つ目からの問いが開いたまま数えられ、lightboard の現況に「答えを待つ」が残る。t-xs78）。
  const [first, ...rest] = options.replyTo === undefined ? askedPms(ctx, key, pages) : [];
  const replyTo = options.replyTo ?? first?.id;
  const main = await toRoleSent(ctx, role, 'answer', body, replyTo, answeredExtra(ctx, replyTo));
  const sent = [sentNote(main)];
  let stopped: { left: Sent[], reason: string } | undefined;
  for (const [n, asked] of rest.entries()) {
    const pointer = `${askHumanUrl(asked)} への HUMAN の答えは、同じ時に送った【answer】（id ${main.id}）に載せたとおり（確認をまとめて答えた）`;
    try {
      sent.push(sentNote(await toRoleSent(ctx, role, 'answer', pointer, asked.id, answeredExtra(ctx, asked.id))));
    }
    catch (e) {
      // 答えはもう届いているので、止まる前に印と写しを済ませる（打ち直しは、閉じていない問いを結ぶ 1 通だけで済む）。
      stopped = { left: rest.slice(n), reason: reasonOf(e) };
      break;
    }
  }
  const marks: string[] = [];
  for (const url of pages) marks.push(...await replyLine(ctx, url, 'answered'));
  const done = [...recorded, ...sent, ...await copyAnswer(ctx, role, options.text), ...prLines(prs), ...marks];
  if (stopped === undefined) return done;
  throw new TpmError([
    `答えを載せた【answer】は送りました。確認ごとの問いを閉じる短い【answer】の送りで止まりました（${stopped.reason}）。`,
    '送れた物と済ませた物:',
    ...done,
    `まだ閉じていない【ask-human】（${stopped.left.length} つ。答えは届いているので、問いを結ぶだけ）:`,
    ...stopped.left.map(l => `--- ${askHumanUrl(l)}（id ${l.id}）`),
    `閉じる打ち直し方: 問いごとに roster answer ${key} --url <確認の URL> --reply-to <id> "<確認の URL> への答えは【answer】${main.id} に載せたとおり"`,
  ].join('\n'));
}

/** 【answer】の行に足す欄（答えた【ask-human】の前の、人の入力の時刻）。 */
function answeredExtra(ctx: Context, replyTo: string | undefined): Pick<Sent, 'ceoInputAt'> {
  const ceoInputAt = answeredInput(ctx, replyTo);
  return ceoInputAt === undefined ? {} : { ceoInputAt };
}

/**
 * 【answer】の行の ceoInputAt: 答えた【ask-human】を伝えた時刻（控えが無ければ、送った時刻）より後の、TPM メンバーの居場所への最後の人の入力（input-time.ts）。
 * 返事の先が【ask-human】でない・合う時刻が無ければ undefined（書かない）。
 */
function answeredInput(ctx: Context, replyTo: string | undefined): string | undefined {
  if (replyTo === undefined) return undefined;
  const asked = sentLog(ctx.state).find(l => l.id === replyTo);
  if (asked?.heading !== 'ask-human') return undefined;
  return inputTimeBetween(ctx, relayedAt(ctx, asked.id) ?? asked.at, ctx.now().toISOString());
}

/** 問いに応える者（仕事を振る者）: TPM メンバーか、repo のメンバーの Tech Lead メンバー。 */
export type Answerer = 'tpm' | 'lead';

/** 応える者ごとの、問いの見出し（TPM メンバーの【notify】は【ask-tpm】【ask-devops】の、Tech Lead メンバーの【notify】は【ask-lead】の返事になる）。 */
const ASKS: Record<Answerer, HeadingId[]> = { tpm: ['ask-tpm', 'ask-devops'], lead: ['ask-lead'] };

/**
 * そのメンバー（今の居場所）が送り、まだ応えていない問い（古い順）: 返事の先に指されておらず、応える者が「広く応えうる送り」をそのメンバーへ最後に送った時より後の物。
 * 広く応えうる送りは、返事の先を持たない【notify】【brief】【dismiss】【answer】（前のバージョンの、旗を打たなかった返事も、ここに入る）。
 * 返事の先を名指した送りは、指した問いだけを閉じる（ほかの問いは残る）。--no-reply の知らせ（行の印 noReply）は、問いへの返事でないので、どの問いも閉じない。
 * 返事の先を付ける前の問いや、先無しで応え済みの問いを、溜めない。
 */
function openAsks(ctx: Context, role: RoleRecord, by: Answerer): Sent[] {
  const log = byTime(sentLog(ctx.state));
  const toMember = sentByAnswerer(role, by);
  const last = log.findLast(l => l.launch !== true && l.replyTo === undefined && l.noReply !== true && toMember(l))?.at ?? '';
  const replied = new Set(log.flatMap(l => l.replyTo ?? []));
  return log.filter(l => l.key === role.key && ASKS[by].includes(l.heading as HeadingId) && l.sender?.key === role.key
    && l.at > last && (role.helloAt === undefined || sentByThisMember(role, l)) && !replied.has(l.id));
}

/**
 * resource-scheduler の頼みの id を本文に持つ【ask-devops】（判じ待ちの頼みを送った行。askDevops の queued）と、それにまだ答えが返っていないか。
 * 割り当ての知らせの見回り（heavy-notices.ts）が、列から外れた頼みを人へ出すかを決めるのに使う。行が無ければ undefined。
 */
export function heavyAskMail(ctx: Context, key: string, askId: string): { id: string, open: boolean } | undefined {
  const sent = byTime(sentLog(ctx.state)).findLast(l => l.key === key && l.heading === 'ask-devops' && l.text.includes(`頼みの id: ${askId}（`));
  if (sent === undefined) return undefined;
  const role = readRole(ctx, key);
  return { id: sent.id, open: role !== undefined && openAsks(ctx, role, 'tpm').some(a => a.id === sent.id) };
}

/**
 * 応える者がそのメンバー（今の居場所）へ送った行か（{@link openAsks} と、印を添える {@link askLines} が同じ見分けを使う）。
 * Tech Lead メンバーの送りは、送り手のメンバーで見る（fromAssigner）。TPM メンバーの送りは、送り手の題で見る（repo のメンバーの【ask-tpm】にも、TPM メンバーが答える）。
 */
function sentByAnswerer(role: RoleRecord, by: Answerer): (l: Sent) => boolean {
  const answerer: (l: Sent) => boolean = by === 'lead' ? fromAssigner(role) : l => l.from === TPM_TITLE;
  return l => l.key === role.key && answerer(l) && (role.address === undefined || l.to === role.address);
}

/** 仕事を振る者が、そのメンバーへ送る物の、返事の先の決め（{@link askReply}）。 */
interface AskReply {
  replyTo?: string
  /** 命令が返事の先を付けた時に、結果に出す行。 */
  lines: string[]
}

/**
 * 仕事を振る者がメンバーへ送る物（【notify】【brief】【dismiss】）の返事の先を、そのメンバーのまだ応えていない問いから決める。
 * 問いが 1 つなら、それを返事の先にし、付けたことを結果に出す行を返す。無ければ付けない。2 つ以上の時、【notify】（strict）は、どの問いへの返事かを
 * 取り違えないよう、送らずに止まって問いを並べる（--reply-to か --keep-open で打ち直す）。【brief】【dismiss】は、付けずに送る（【brief】は、呼ぶ所が assertBriefAsks で先に止める）。
 */
function askReply(ctx: Context, role: RoleRecord, by: Answerer, strict: boolean): AskReply {
  const open = openAsks(ctx, role, by);
  const [only] = open;
  if (only === undefined) return { lines: [] };
  if (open.length === 1) return { replyTo: only.id, lines: [`返事の先: 【${only.heading}】${oneLine(only.text.slice(only.heading.length + 2))}（id ${only.id}）を付けた`] };
  if (!strict) return { lines: [] };
  recordGateStop(ctx, 'asks', [`${role.key}:`, ...open.map(l => l.id)].join(' '));
  throw new TpmError([
    `${role.key} のメンバーの、まだ応えていない問いが ${open.length} つあります。送っていません。`,
    ...askLines(ctx, role, by, open),
    'どの問いへの返事かを --reply-to <id> で名指すか、問いへの返事でなく、問いを開いたまま送るなら --keep-open を付けて、打ち直してください（名指して答えた後も、残りの問いは数えたまま）',
  ].join('\n'));
}

/**
 * 開いた問いを並べる行（止めの文と、--reply-to で送った後の残り）。問いごとに、答えが出ているかもしれない印があれば、下に添える（t-ga87）:
 * (1) 問いの後に、応える者がそのメンバーへ返事の先を付けずに送った【notify】（--no-reply・--keep-open。行の印 noReply）。答えを先無しで送った形（2026-12-26 の AI-119 の 13:57:01）。
 *     中身は見ないので、関わりの無い知らせも拾う（#718 の後は、別の話と名指した --keep-open の知らせが多い）。答えと言い切らず、答えだった時だけ閉じるよう書く（review-3 の指摘 1）。
 * (2) 問いの道（routeId が問いの id）に返った【done】。DevOps Engineer メンバーなどの答えが、メンバーへ返されていない形（同じ日の CAPTURE-420 の 12:52:53）。
 *     道を自分で開いた問い（返事の先を持たない頼み。【ask-devops】はいつもそう）だけに出る。返事の先を付けた問いは道の id が自分の id でないので、出ない（review-3 の提案 3）。
 * 印が無いと、並べた問いを答えの来ていない問いと読み、別の問いを名指して送り、問いが「答えを待つ」に残る（同じ日の 13:59:29 の止めの後の 13:59:40）。
 */
function askLines(ctx: Context, role: RoleRecord, by: Answerer, open: Sent[]): string[] {
  const log = byTime(sentLog(ctx.state));
  const toMember = sentByAnswerer(role, by);
  return [...open.flatMap((ask) => {
    const notices = log.filter(l => l.heading === 'notify' && l.noReply === true && l.at > ask.at && toMember(l));
    const done = log.filter(l => l.heading === 'done' && l.routeId === ask.id);
    return [
      `--- ${ask.at} 【${ask.heading}】${oneLine(ask.text.slice(ask.heading.length + 2))}（id ${ask.id}）`,
      ...notices.map(l => `    返事の先を付けずに送った知らせ: ${l.at}（id ${l.id}）。それがこの問いへの答えだったなら、--reply-to ${ask.id} で閉じる（関わりの無い知らせなら閉じない）`),
      ...done.map(l => `    答えが道に返っている: ${l.at} に、この問いの道へ【done】が返った（id ${l.id}）。メンバーへ返したかを確かめ、返すなら --reply-to ${ask.id} で`),
    ];
  }), '--- ここまで'];
}

/**
 * 【brief】の送る前の止め（t-b6qd）: 問いを結ばずに依頼書を送る形を止める。止めるのは、まだ応えていない問いが 2 つ以上の時（返事の先は 1 つしか付かない）と、
 * --supersede で 1 つ以上の時（取り消す依頼書を返事の先にするので、問いを 1 つも結ばない）。--keep-open なら止めない。
 * 問いが残ると、lightboard はメンバーが新しい依頼書で働く間も「答えを待つ」を出す（roster の数えは、先無しの【brief】を広く応えうる送りと見るので、数えも食い違う）。
 * 呼ぶ所（roster assign・roster member brief）が、課題の写しを置く前に打つ（止まった回に写しだけが増えないように）。notify は、問いに答える命令の打ち方（Key か名を入れた形）。
 */
export function assertBriefAsks(ctx: Context, role: RoleRecord, by: Answerer, supersede: boolean, keepOpen: boolean, notify: string): void {
  if (keepOpen) return;
  const open = openAsks(ctx, role, by);
  // 取り消す依頼書を返事の先にするのは、id の分かる依頼書が在る時だけ（brief と同じ決め）。無ければ、問いが 1 つなら brief がそれを結ぶ（review-6 の指摘 2）。
  const superseding = supersede && unsettled(ctx, role, workspaceOf(ctx, role)).briefs.some(b => b.id !== undefined);
  if (superseding ? open.length === 0 : open.length < 2) return;
  recordGateStop(ctx, 'asks', [`${role.key}:`, ...open.map(l => l.id)].join(' '));
  throw new TpmError([
    superseding
      ? `${role.key} のメンバーに、まだ応えていない問いが ${open.length} つあります。--supersede の【brief】は、取り消す依頼書を返事の先にするので、問いを閉じません。送っていません。`
      : `${role.key} のメンバーに、まだ応えていない問いが ${open.length} つあります。【brief】の返事の先は 1 つなので、問いが開いたまま残ります。送っていません。`,
    ...askLines(ctx, role, by, open),
    '打ち直し方（どれか 1 つ）:',
    `- 先に ${notify} "<答え>" --reply-to <id> で、問いを 1 つずつ閉じてから、同じ命令を打ち直す`,
    '- 本当に別の話で、問いを開いたまま依頼書を送るなら --keep-open（問いは「答えを待つ」のまま残る）',
  ].join('\n'));
}

/** `roster notify`・`roster member notify` の旗。 */
export interface NotifyOptions {
  text: string
  /** 返事の先を名指す。 */
  replyTo?: string
  /** 問いへの返事でない（返事の先を付けない）。開いた問いがあれば止まる（t-b6qd）。 */
  noReply?: boolean
  /** 問いを開いたまま送る（返事の先を付けず、行に noReply の印を書く。t-b6qd）。 */
  keepOpen?: boolean
  /** TPM メンバーの【notify】だけ: 元の頼みの名指し（--for）。route.ts。 */
  cause?: Pick<CauseFlags, 'for'>
}

/** 【notify】1 通の返事の先の決め（{@link decideNotify}）。noReply は行に印を書くか。 */
interface NotifyReply extends AskReply {
  noReply: boolean
}

/**
 * 【notify】1 通の、送る前の検査と返事の先の決め（送らない）。返事の先は、旗で名指した物。--keep-open なら付けず、行に印を残す（問いを閉じない）。
 * --no-reply は、そのメンバーにまだ応えていない問いがあれば止まり（問いを閉じずに送る形。2026-12-26 の 12:53:16 の 4 通。t-b6qd）、無ければ --keep-open と同じ。
 * どの旗も無ければ、そのメンバーのまだ応えていない問い（{@link askReply}）。旗で名指していない時は、返事の先を引く前に、同じ本文の 2 度送りを見る
 * （命令が引いた返事の先は、1 度目と 2 度目で違いうる）。
 */
async function decideNotify(ctx: Context, role: RoleRecord, options: NotifyOptions, by: Answerer, from: string): Promise<NotifyReply> {
  const flags = [options.replyTo === undefined ? undefined : '--reply-to', options.noReply === true ? '--no-reply' : undefined, options.keepOpen === true ? '--keep-open' : undefined].filter(f => f !== undefined);
  if (flags.length > 1) throw new TpmError(`${flags.join(' と ')} は、${flags.length === 2 ? 'どちらか' : 'どれか'} 1 つにしてください。送っていません`);
  if (options.replyTo === undefined && role.address !== undefined) await assertNotRepeat(ctx, 'notify', from, role.address, options.text);
  if (options.replyTo !== undefined) {
    // 名指した問いのほかに、まだ応えていない問いが残れば、送った後に並べる（止めない。2 つの問いに別々に答えるのは正しい形。t-ga87）。
    // 名指した id が開いた問いでない時（閉じた問い・問いでない行）も、開いた問いを全て出す。
    const rest = openAsks(ctx, role, by).filter(l => l.id !== options.replyTo);
    const lines = rest.length === 0 ? [] : [`まだ応えていない問いが ${rest.length} つ残っています（この送りは閉じない。答えたら --reply-to <id> で閉じる。閉じないと HUMAN の画面に「答えを待つ」が残る）:`, ...askLines(ctx, role, by, rest)];
    return { replyTo: options.replyTo, lines, noReply: false };
  }
  if (options.keepOpen === true) return { lines: [], noReply: true };
  if (options.noReply !== true) return { ...askReply(ctx, role, by, true), noReply: false };
  const open = openAsks(ctx, role, by);
  if (open.length === 0) return { lines: [], noReply: true };
  recordGateStop(ctx, 'asks', [`${role.key}:`, ...open.map(l => l.id)].join(' '));
  throw new TpmError([
    `${role.key} のメンバーに、まだ応えていない問いが ${open.length} つあります。--no-reply では、${open.length === 1 ? 'この問い' : 'どの問い'}も閉じずに送るので、送っていません。`,
    ...askLines(ctx, role, by, open),
    '打ち直し方（どれか 1 つ）:',
    open.length === 1
      ? '- この問いへの返事なら、--no-reply を外す（問いが 1 つなら、命令が返事の先にする）か、--reply-to <id> で名指す'
      : '- どれかの問いへの返事なら、--no-reply を外して --reply-to <id> で名指す（残りの問いは数えたまま）',
    '- 本当に別の話で、問いを開いたまま送るなら --keep-open（問いは「答えを待つ」のまま残る）',
  ].join('\n'));
}

/** 決めた返事の先で【notify】を送る（{@link decideNotify} の後）。caused は元の頼み（TPM メンバーの --for）、prs は PR の今の行。 */
async function sendDecided(ctx: Context, role: RoleRecord, text: string, reply: NotifyReply, from: string, caused: Caused, prs: string | undefined): Promise<string[]> {
  const extra = { ...(reply.noReply ? { noReply: true as const } : {}), ...(caused.route === undefined ? {} : { route: caused.route }) };
  return [await toRole(ctx, role, 'notify', withPrNow('notify', text, prs), reply.replyTo, extra, from), ...reply.lines];
}

/** 【notify】を 1 通送る（Tech Lead メンバーの roster member notify）。決めは {@link decideNotify}。 */
async function sendNotify(ctx: Context, role: RoleRecord, options: NotifyOptions, by: Answerer, from: string): Promise<string[]> {
  const reply = await decideNotify(ctx, role, options, by, from);
  const prs = prNow(ctx, options.text);
  return [...await sendDecided(ctx, role, options.text, reply, from, { lines: [] }, prs), ...prLines(prs)];
}

/** 本文に、PR の今の状態の行（pr-now.ts）を足す。 */
function withPrNow(id: HeadingId, text: string, prs: string | undefined): string {
  if (prs === undefined) return text;
  const sent = `${text}\n${prs}`;
  // 足した行で上限を超えるなら、本文が長すぎたと読まれないように、足した事を書いて止める（post の誤りの前に。post と同じく見出しを付けて数える）。
  if (message(id, text).length <= NATS_TEXT_MAX && message(id, sent).length > NATS_TEXT_MAX) throw new TpmError(`本文（${text.length} 字）に PR の今の行（${prs.length + 1} 字）を足すと、メッセージキューで送れる ${NATS_TEXT_MAX} 字を超えます。本文を縮めるか、ページに書いて（roster page put）URL を送ってください。送っていません`);
  return sent;
}

/**
 * 本文から、命令が足した PR の今の行（終わりの行）を除く。2 度送りの見張りが使う（足す行には読んだ時刻と、その時の状態が入るので、足した後の字では比べない）。
 * 【brief】は、送る所の見張り（deliverSent）だけが見るので、ここで除けば、足した本文どうしでも比べられる。
 */
function withoutPrNow(text: string): string {
  // 終わりの行が、命令が足した形（時刻まで）の時だけ除く（本文に写した前のメッセージの行は除かない）。
  return text.replace(PR_NOW_LAST, '');
}

const PR_NOW_LAST = new RegExp(`\\n${PR_NOW_HEAD}roster が \\d{2}:\\d{2}Z に gh で読んだ）: [^\\n]*$`);

/** 送り手の命令の結果に出す、足した行。 */
function prLines(prs: string | undefined): string[] {
  return prs === undefined ? [] : [`足した: ${prs}`];
}

/**
 * メンバーに、返事の要らないメッセージを送る（【notify】）。そのメンバーにまだ応えていない問い（【ask-tpm】【ask-devops】）が 1 つあれば、
 * それを返事の先にする（命令が付ける。問いへの返事でなく、問いを開いたまま送るなら --keep-open）。
 * Key をいくつも書けば、同じ本文を Key ごとに送り、返事の先も Key ごとに決める（まとめて上に返した後に、問いを全て閉じる 1 行。t-b6qd）。
 * 全て確かめてから送る: どれかの Key が送る前の検査・返事の先の決めで止まれば、どこにも送らずに、Key ごとの訳を並べて止まる
 * （途中まで送った形を作らない。打ち直しで、送った Key に 2 度送りの止めが当たらないように）。
 */
export async function notify(ctx: Context, keys: string | readonly string[], options: NotifyOptions): Promise<string[]> {
  requireTpmSide(ctx, 'roster notify');
  const list = typeof keys === 'string' ? [keys] : [...keys];
  if (list.length === 0) throw new TpmError('送る先の Key を書いてください。送っていません');
  const twice = list.filter((k, i) => list.indexOf(k) !== i);
  if (twice.length > 0) throw new TpmError(`同じ Key が 2 度あります: ${[...new Set(twice)].join('・')}。送っていません`);
  if (list.length > 1 && options.replyTo !== undefined) throw new TpmError('--reply-to は、Key が 1 つの時だけ書けます（問いの id はメンバーごと）。Key ごとに打つか、--reply-to を外して命令に決めさせてください。送っていません');
  if (list.length > 1 && options.cause !== undefined) throw new TpmError('--for は、Key が 1 つの時だけ書けます（元の頼みはメンバーごと。ほかのメンバーへの知らせを、その頼みの道に入れない）。Key ごとに打ってください。送っていません');
  // 終わりの引数を本文と読むので、本文を書き忘れると、終わりの Key が本文になる（roster notify AI-118 AI-119）。名簿の Key と同じ字の本文は止める。
  if (readRole(ctx, options.text.trim()) !== undefined) throw new TpmError(`本文が名簿の Key（${options.text.trim()}）と同じです。本文を書き忘れていませんか（roster notify <Key>… "<本文>"。終わりの 1 つを本文と読む）。送っていません`);
  const decided: { role: RoleRecord, reply: NotifyReply }[] = [];
  const stops: string[] = [];
  for (const key of list) {
    try {
      assertOwnTeam(ctx, readRole(ctx, key), 'roster notify');
      const role = await receiver(ctx, key);
      decided.push({ role, reply: await decideNotify(ctx, role, options, 'tpm', TPM_TITLE) });
    }
    catch (e) {
      if (list.length === 1 || !(e instanceof TpmError)) throw e;
      stops.push(`[${key}] ${e.message}`);
    }
  }
  if (stops.length > 0) {
    throw new TpmError([
      `どこにも送っていません（${list.length} 人のうち ${stops.length} 人で止まった。止まった Key の訳を読み、直してから、同じ命令を打ち直してください）。`,
      ...stops,
      // 塊の出口の --reply-to は、Key がいくつもの時には書けない（上で断る）。名指す Key は外して別に打つ。
      'Key をいくつも書いた時の打ち直し方: 問いを --reply-to <id> で名指す Key は、この命令から外して roster notify <その Key> "<本文>" --reply-to <id> で別に打ち、残りの Key でこの命令を打ち直す（--keep-open・--no-reply を外す打ち直しは、Key をいくつも書いたままでよい）',
    ].join('\n'));
  }
  // 元の頼みと PR の今は、本文で決まるので 1 度だけ引く。
  const caused = options.cause === undefined ? { lines: [] } : chooseCause(ctx, options.cause);
  const prs = prNow(ctx, options.text);
  const out: string[] = [];
  const sent: string[] = [];
  for (const { role, reply } of decided) {
    try {
      // 前の Key へ送った後に、止まった Staff Engineer メンバーが起こし直されて宛先が替わることがある（toRole の reviveStoppedStaff）。確かめた時の宛先と違えば送らない（review-6 の指摘 3）。
      const now = readRole(ctx, role.key);
      if (now?.address !== role.address) throw new TpmError(`${role.key} の宛先が、確かめた時（${role.address ?? '無し'}）から替わりました（今 ${now?.address ?? '無し'}）。送っていません`);
      out.push(...await sendDecided(ctx, role, options.text, reply, TPM_TITLE, caused, prs));
      sent.push(role.key);
    }
    catch (e) {
      if (sent.length === 0) throw e;
      const left = decided.map(d => d.role.key).filter(k => !sent.includes(k) && k !== role.key);
      throw new TpmError([
        `${sent.join('・')} には送りました。${role.key} で止まりました（${e instanceof Error ? e.message : String(e)}）。`,
        // 送れた Key の結果（返事の先の行）も出す: どの問いが閉じたかを、打ち直しの前に見るため（review-6 の提案 5）。
        '送れた Key の結果:',
        ...out,
        `送っていない Key: ${[role.key, ...left].join('・')}（直してから、その Key だけで打ち直す）`,
      ].join('\n'));
    }
  }
  return [...out, ...caused.lines, ...prLines(prs)];
}

/**
 * Tech Lead メンバーが、自分の repo のメンバーに、返事の要らないメッセージ（知らせ・問いへの答え）を送る（【notify】。member.ts の memberNotify）。
 * そのメンバーにまだ応えていない【ask-lead】が 1 つあれば、それを返事の先にする。
 */
export async function notifyMember(ctx: Context, lead: RoleRecord, member: RoleRecord, options: NotifyOptions): Promise<string[]> {
  return sendNotify(ctx, await receiver(ctx, member.key), options, 'lead', lead.title);
}

/** この課題に続きは無い、と知らせる。handover はメンバーの交代（課題は続くので、メンバーは課題を閉じない）。 */
export async function dismiss(ctx: Context, key: string, options: { handover: boolean, supersede?: boolean }): Promise<string[]> {
  requireTpmSide(ctx, 'roster dismiss');
  const direct = readRole(ctx, key)?.role;
  if (isHumanDirect(direct)) throw new TpmError(`${ROLES[direct].label} に【dismiss】は送れません（${ROLES[direct].label} は、HUMAN が起こし、閉じる）`);
  if (isTpmRole(readRole(ctx, key)?.role)) throw new TpmError(`${key} は TPM 側の行（TPM メンバー・Director）です。【dismiss】は送れません（部下の TPM メンバーへの指示は roster instruct、閉じるのは roster close）`);
  assertOwnTeam(ctx, readRole(ctx, key), 'roster dismiss');
  // Staff Engineer メンバーは worktree も PR も持たないので、片付けのやりとり（【dismiss】と【end】）は要らない。
  if (readRole(ctx, key)?.role === 'staff-engineer') throw new TpmError(`Staff Engineer メンバーに【dismiss】は送りません。roster close ${key} で閉じます（課題のメンバーを roster close で閉じる時にも、一緒に閉じる）`);
  const member = readRole(ctx, key);
  if (member !== undefined && isRepoMember(member)) throw new TpmError(`${key} は、${member.subject ?? ''} の Tech Lead メンバーが起こした repo のメンバーです。片付けの指示は Tech Lead メンバーが送ります。残ったメンバーは、roster close ${member.subject ?? ''} が一緒に閉じます`);
  const role = await receiver(ctx, key);
  const settled = assertSettled(ctx, role, 'dismiss', options.supersede === true ? 'supersede' : undefined);
  const body = [options.handover
    ? 'メンバーの交代のため（課題は続くので、課題は閉じない）。worktree を片付けて【end】を返す。'
    : 'この課題に続きは無い。worktree と課題を片付けて【end】を返す。', settled].filter(v => v !== undefined).join('');
  // そのメンバーのまだ応えていない問いが 1 つなら、それを返事の先にする（問いに、片付けの指示で応えた）。
  const asked = askReply(ctx, role, 'tpm', false);
  const sent = await toRole(ctx, role, 'dismiss', body, asked.replyTo);
  role.dismissed = options.handover ? 'handover' : 'done';
  writeRole(ctx, role);
  // 答えが要らなくなった確認が、置き場で返事待ちのまま残らないように知らせる（止めない）。
  const all = await waitingByParty(ctx, key);
  const left = (['human', 'review', 'tpm'] as const).flatMap((on) => {
    const waiting = all?.[on] ?? [];
    return waiting.length === 0
      ? []
      : [`置き場に、${key} の${WAITING_PAGES[on]}が ${waiting.length} 枚残っています:`, ...waiting, `もう答えが要らなければ、roster page reply <URL>… --answered${on === 'human' ? '' : ` --on ${on}`} で印を外す`];
  });
  return [sent, ...asked.lines, ...left];
}

/**
 * Tech Lead メンバーが、自分の repo のメンバーに、片付けの指示を送る（【dismiss】。member.ts の memberDismiss）。受けたメンバーは worktree を片付けて【end】を Tech Lead メンバーへ返す
 * （repo のメンバーの【end】は、課題を済みにしない）。済んでいない依頼書・まだ見ていない物があれば止まる（--supersede で取り消す）。
 * 置き場の返事待ちのページは出さない（TPM メンバーの dismiss は出す）: repo のメンバーのページは親の課題の Key で置かれ、メンバーごとには引けない。
 * 親の課題の返事待ちは、TPM メンバーが Tech Lead メンバーに送る TPM メンバーの命令（課題の Key を名指した roster dismiss）が、まとめて出す。
 */
export async function dismissMember(ctx: Context, lead: RoleRecord, member: RoleRecord, options: { supersede?: boolean }): Promise<string[]> {
  const role = await receiver(ctx, member.key);
  const settled = assertSettled(ctx, role, 'dismiss', options.supersede === true ? 'supersede' : undefined, 'lead');
  const body = ['このメンバーの仕事に続きは無い。worktree を片付けて【end】を返す（課題は済みにならない。済みにするのは Tech Lead メンバーの片付けの時）。', settled].filter(v => v !== undefined).join('');
  const asked = askReply(ctx, role, 'lead', false);
  const sent = await toRole(ctx, role, 'dismiss', body, asked.replyTo, {}, lead.title);
  role.dismissed = 'done';
  writeRole(ctx, role);
  return [sent, ...asked.lines];
}

/** URL を自分の居場所で開いて、人に見せる。 */
export function show(ctx: Context, url: string): string[] {
  const address = ownAddress(ctx);
  ctx.ports.of(address).display.open(address, url);
  return [`開いた: ${url}`];
}
