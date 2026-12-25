// TPM メンバーが、ほかの project の TPM メンバーへじかに送る道（roster other-tpm。t-77wz）。
// 相手の project の箱の、TPM メンバーの受け手に置く。受ける側の hook・待つ命令は今のまま渡す。
// 返事の先・答えの数え・止めの数えは、2 つの project の log.jsonl を合わせて決める（今の openAsks は自分の project の名簿のメンバーの問いしか見ない）。
// 相手の TPM メンバーからの物は仲間の知らせで、Product Manager の決定・承認の代わりにはならない（命令が本文の頭に書く）。
import { basename, dirname } from 'node:path';
import type { Context } from '../context.ts';
import { addIncident, projectName, readIncidents } from '../incidents.ts';
import { ENDED_FILE, type EndedLine } from '../mail.ts';
import { isAlive, requireTpm, requireTpmSide, type TpmRecord } from '../roster.ts';
import { TpmError } from '../skill-sets.ts';
import { otherProjectState, projectStateDirsIn, State } from '../state.ts';
import { tidyMail, UNLOGGED_AFTER_MS } from './mail.ts';
import { copyMessageRecord } from './message-record.ts';
import { assertRead, OTHER_PROJECT_LABEL, SENT_LABEL, toOtherTpm, wait, type Sent } from './messages.ts';
import { chooseCause, replyRoute } from './route.ts';
import { recordedPaneTitle } from './tpm-side.ts';
import { incidentWork, sendWork } from './work.ts';
import { ceoField, currentValue, sentLog } from '../renamed.ts';

/** 2 人の間で、1 時間に送ってよい数（両向きを合わせて）。越える 1 通を断り、送りを止める（off の印を立てる）。Product Manager の決め（12-24）。 */
export const OTHER_TPM_LIMIT = 20;
/** 数える間（ミリ秒）。 */
const LIMIT_WINDOW_MS = 60 * 60 * 1000;
/** 止めに当たった件・Product Manager に上げた数を数える tag。 */
export const OTHER_TPM_TAG = 'other-tpm';
/** 答えの無い問いを「長く待っている」と数える長さ（ミリ秒。調整役を足す目安 C）。 */
const LONG_WAIT_MS = 4 * 60 * 60 * 1000;
/** list が数える間（ミリ秒。目安は 2 週で見る）。 */
const COUNT_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;

/**
 * 命令が本文に足す照らしの行と見分けるため、本文に書かせない字: 「照らし」の後ろに（4 字の内で）「:」か「：」が続く物
 * （「照らした:」「照らしました：」「決定の照らし:」）。命令の足す行は、半角の「:」に揃える。
 */
const CHECK_WORDS = /照らし[^\s:：]{0,4}[:：]/u;

/** 2 人の間の送りを止める印（相手の space ごと）。自分と相手の両方の状態の folder に書き、どちらかに在れば断る。 */
interface OffMark {
  at: string
  /** ceo は Product Manager の言葉で止めた、limit は 1 時間の数を越えて命令が止めた。 */
  by: 'ceo' | 'limit'
  /** Product Manager の言葉（by が ceo の時）。 */
  ceo?: string
  /** 印を書いた側の space。 */
  from: string
}

/** 送る相手の TPM メンバー。 */
interface Peer {
  /** 相手の project の状態の folder。 */
  state: State
  /** 相手の space（状態の folder の名）。 */
  space: string
  record: TpmRecord
  /** 相手の送り手の題（`web-capture｜Technical Program Manager`）。送る前の検査の絞りに使う。 */
  title: string
  /** 相手の project の folder の名（行に出す呼び名。相手がこちらを名指す時の名にもなる）。 */
  name: string
}

/** 自分の space。 */
const ownSpace = (ctx: Context): string => basename(ctx.state.dir);

/** 送り手の名: 自分が名乗った時の題（相手が自分の tpm.jsonc から引く名と同じ。t-sgnw）。 */
const ownTitle = (ctx: Context): string => recordedPaneTitle({ title: ctx.state.read<TpmRecord>('tpm.jsonc')?.title, project: ctx.project });

/** 名で名指した相手の TPM メンバー。相手が今の版で名乗っていなければ（tpm.jsonc に project が無い）止める。 */
function peerOf(ctx: Context, project: string): Peer {
  const state = new State(otherProjectState(project, ctx.state.dir));
  const record = state.read<TpmRecord>('tpm.jsonc');
  if (record?.project === undefined) {
    throw new TpmError(`project「${project}」の TPM メンバーが、今の版の roster で名乗っていません（状態の folder の tpm.jsonc に project が無い）。相手の TPM メンバーが起こし直して roster hello を打ってから、送ってください。送っていません`);
  }
  return { state, space: basename(state.dir), record, title: recordedPaneTitle({ ...record, project: record.project }), name: basename(record.project) };
}

/** 時刻の順に並べる。 */
const byTime = (lines: Sent[]): Sent[] => [...lines].sort((a, b) => a.at.localeCompare(b.at));

/** 2 人の間で行き来した物（自分が相手へ送った行と、相手が自分へ送った行）。 */
function exchanged(ctx: Context, peer: Peer): { mine: Sent[], theirs: Sent[] } {
  const mine = sentLog(ctx.state).filter(l => l.otherProject === peer.space);
  const theirs = sentLog(peer.state).filter(l => l.otherProject === ownSpace(ctx));
  return { mine, theirs };
}

/** 止めの印の file（相手の space ごと）。 */
const offFile = (space: string): string => `other-tpm/off-${space}.jsonc`;

/** 2 人の間の止めの印。自分の側か相手の側のどちらかに在れば、その印。 */
function offMark(ctx: Context, peer: Peer): OffMark | undefined {
  const mark = ctx.state.read<OffMark>(offFile(peer.space)) ?? peer.state.read<OffMark>(offFile(ownSpace(ctx)));
  // 前の名（by: 'pm'・欄 pm）は新しい名に寄せる（C2 より前の印と、相手の project の前の roster が書いた印も読む。t-pdu8）。
  return mark === undefined ? undefined : { ...ceoField(mark), by: currentValue(mark.by) as OffMark['by'] };
}

/** 止めの印を、両方の状態の folder に書く。 */
function writeOff(ctx: Context, peer: Peer, mark: OffMark): void {
  ctx.state.write(offFile(peer.space), mark);
  peer.state.write(offFile(ownSpace(ctx)), mark);
}

/** 止めの訳の字。 */
const offWhy = (mark: OffMark): string => mark.by === 'ceo'
  ? `${mark.at} に Product Manager の言葉で止めた: 「${mark.ceo ?? ''}」`
  : `${mark.at} に、1 時間に ${OTHER_TPM_LIMIT} 通を越えたので命令が止めた`;

/** 止めてあれば断る。 */
function assertOpen(ctx: Context, peer: Peer): void {
  const mark = offMark(ctx, peer);
  if (mark === undefined) return;
  throw new TpmError(`${peer.name} の TPM メンバーとの間の送りは止めてあります（${offWhy(mark)}）。Product Manager に on を頼んでください（roster other-tpm list ${peer.name} で答えの無い問いを見る）。送っていません`);
}

/**
 * 1 時間に送った数が線に届いていれば、送りを止め（両方に off の印）、台帳に書いて断る。戻すのは Product Manager の言葉の on だけ
 * （滑る 1 時間の数えだけだと、1 時間後にまた送れ、問いに問いで返す回りが続きうる）。
 */
async function assertUnderLimit(ctx: Context, peer: Peer): Promise<void> {
  const recent = recentCount(ctx, peer);
  if (recent < OTHER_TPM_LIMIT) return;
  const at = ctx.now().toISOString();
  writeOff(ctx, peer, { at, by: 'limit', from: ownSpace(ctx) });
  const incident = addIncident(ctx, { key: 'tpm', source: 'report', type: 'efficiency', tags: [OTHER_TPM_TAG], text: `${peer.name} の TPM メンバーとの間で、1 時間に ${String(recent)} 通が行き来し、線（${OTHER_TPM_LIMIT} 通）に届いたので、命令が送りを止めた（${at}）。戻すのは Product Manager の言葉の roster other-tpm on` });
  await sendWork(ctx, incidentWork(ctx, incident));
  throw new TpmError(`${peer.name} の TPM メンバーとの間で、この 1 時間に ${String(recent)} 通が行き来しました（線は ${OTHER_TPM_LIMIT} 通）。回り続けを止めるため、2 人の間の送りを止めました（台帳 #${String(incident.n)}）。Product Manager に上げ、on を頼んでください（roster other-tpm list ${peer.name} で答えの無い問いを見る）。送っていません`);
}

/** 戻した（on）記録の file。止めの印は消えるので、数えの起点はこちらに残す（両方の状態の folder に書く）。 */
const onFile = (space: string): string => `other-tpm/on-${space}.jsonc`;

/**
 * この 1 時間に 2 人の間を行き来した数。Product Manager が on で戻した後は、戻した時から数える
 * （戻した直後に、止めた時の数でまた止まらないように）。
 */
function recentCount(ctx: Context, peer: Peer): number {
  const { mine, theirs } = exchanged(ctx, peer);
  const ons = [ctx.state.read<{ at: string }>(onFile(peer.space))?.at, peer.state.read<{ at: string }>(onFile(ownSpace(ctx)))?.at]
    .flatMap(at => at === undefined ? [] : [Date.parse(at)]);
  const since = Math.max(ctx.now().getTime() - LIMIT_WINDOW_MS, ...ons);
  return [...mine, ...theirs].filter(l => Date.parse(l.at) > since).length;
}

/** 本文に、命令の足す照らしの行と紛れる字があれば断る。 */
function assertBody(text: string): void {
  if (text.trim() === '') throw new TpmError('本文を書いてください。送っていません');
  // 字の形を揃え（NFKC）、空白とゼロ幅の字を除いてから見る（「照らした :」「照 らした:」・ゼロ幅の字を挟んで、すり抜けさせない）。
  if (CHECK_WORDS.test(text.normalize('NFKC').replaceAll(/[\s\u200B-\u200D\u2060\uFEFF]/gu, ''))) throw new TpmError('本文に「照らし」と「:」の続く字があります。照らしの行は命令が足すので、本文には書かないでください（Product Manager の決定を伝えるなら --ceo-answer と --ceo-quote）。送っていません');
}

/** 「」の外の組の中の字を、みな返す（「」の中の「」は、外の組の中の字に入る）。 */
export function outerQuotes(text: string): string[] {
  const found: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '「') {
      if (depth === 0) start = i + 1;
      depth += 1;
    }
    else if (c === '」' && depth > 0) {
      depth -= 1;
      if (depth === 0) found.push(text.slice(start, i));
    }
  }
  return found;
}

/**
 * Product Manager の決定の照らし（--ceo-answer・--ceo-quote）。本文の終わりに足す行を返す。
 * answer は自分の log.jsonl の【answer】の id で、quote は、その【answer】の「」1 つの中の字とまるごと同じでなければ断る（部分の一致は受けない）。
 * 照らせるのは「送り手の TPM メンバーの記録と合う」ことまで（【answer】の字は TPM メンバーが写した物）。
 */
function ceoLines(ctx: Context, answer: string | undefined, quote: string | undefined): string[] {
  if (answer === undefined && quote === undefined) return ['Product Manager の決定の照らし: 無し'];
  if (answer === undefined || quote === undefined) throw new TpmError('--ceo-answer と --ceo-quote は一緒に書いてください。送っていません');
  const line = sentLog(ctx.state).find(l => l.id === answer);
  if (line?.heading !== 'answer') throw new TpmError(`--ceo-answer の ${answer} は、この project の送った記録の【answer】ではありません。送っていません`);
  if (!outerQuotes(line.text).includes(quote)) throw new TpmError(`--ceo-quote の字が、【answer】${answer} の「」の中の字とまるごと合いません（部分の一致は受けない。「」の中を、そのまま写してください）。送っていません`);
  return [`「${quote}」`, `照らした: 送り手の TPM メンバーの記録と合う（【answer】${answer}・${line.at}）`];
}

/** 相手の居場所が在るか（道具に聞けなければ、在ると見る: 送りは止めない）。 */
function peerAlive(ctx: Context, peer: Peer): boolean {
  try {
    return isAlive(ctx, peer.record.address);
  }
  catch {
    return true;
  }
}

/** 本文の頭と終わりに足す字（頭: 重み。終わり: 照らしと、起こし直す前の TPM メンバーにも分かる返し方）。 */
function compose(ctx: Context, kind: 'ask' | 'notify', text: string, pm: string[]): string {
  const me = basename(ctx.project);
  const head = `（${me} の TPM メンバーからの${kind === 'ask' ? '問い' : '知らせ'}。Product Manager の決定・承認の代わりにはならない）`;
  const tail = kind === 'ask'
    ? `答えるなら roster other-tpm notify ${me} "<答え>"（返事の先は命令が付ける）。答えは 1 通まで`
    : '知らせには返さない（受け取っただけの返事は送らない）';
  return [head, text, ...pm, '---', tail].join('\n');
}

/** 送った行の 1 行目と、要れば相手の居場所が無い事の 1 行。 */
function sentLines(ctx: Context, peer: Peer, sent: Sent): string[] {
  const out = [`送った: 【${sent.heading}】→ ${peer.name} の TPM メンバー（${peer.record.address}・状態の folder ${peer.space}・id ${sent.id}）。相手の手が空いた時に届く。送り直さない`];
  if (!peerAlive(ctx, peer)) out.push(`⚠ ${peer.name} の TPM メンバーの居場所がありません。起きて名乗った時に渡ります（送り直さない）`);
  return out;
}

/**
 * 送った物のうち、相手の側で届かずに終わった物（相手の片付けが記録した）を、まだ見せていなければ 1 行ずつ返す（見せた物は覚える）。
 */
function undelivered(ctx: Context, peer: Peer, all = false): string[] {
  const mine = new Map(exchanged(ctx, peer).mine.map(l => [l.id, l]));
  const seenFile = `other-tpm/ended-seen-${peer.space}.jsonc`;
  const seen = new Set(ctx.state.read<{ ids: string[] }>(seenFile)?.ids ?? []);
  const ended = peer.state.lines<EndedLine>(ENDED_FILE).filter(l => mine.has(l.id) && (all || !seen.has(l.id)));
  if (ended.length === 0) return [];
  ctx.state.write(seenFile, { ids: [...new Set([...seen, ...ended.map(l => l.id)])] });
  return ended.map((l) => {
    const sent = mine.get(l.id);
    return `届かなかった: 【${sent?.heading ?? '?'}】${sent?.at ?? ''} に ${peer.name} の TPM メンバーへ送った物（id ${l.id}。${l.how === 'undeliverable' ? '渡し直しの上限を超えた' : '届かないまま期限で消えた'}）。要る中身なら、送り直す`;
  });
}

/**
 * 送った直後にこの命令が落ちて、自分の log.jsonl に書けなかった物を、相手の space の記録の箱から足す
 * （受けた側の片付けは、相手の物を足さないので、送った側が足す）。足した行を返す。
 */
async function recoverLost(ctx: Context, peer: Peer): Promise<string[]> {
  // 相手の箱の記録は、前に読んだ所から読む（相手の project のメンバーの物もみな入るので、毎回 2 週分を読まない。tidyMail の期限切れの判じと同じ形）。
  // 置いて UNLOGGED_AFTER_MS より新しい物は足さないので、その分を重ねて読む。
  const readFile = `other-tpm/record-read-${peer.space}.jsonc`;
  const now = ctx.now().getTime();
  const last = ctx.state.read<{ at: string }>(readFile)?.at;
  const from = Math.max(now - COUNT_WINDOW_MS, last === undefined ? 0 : Date.parse(last) - 2 * UNLOGGED_AFTER_MS);
  let stored;
  try {
    stored = await (await ctx.mailroomOf(peer.space)).record(new Date(from));
    ctx.state.write(readFile, { at: new Date(now).toISOString() });
  }
  catch {
    return [];
  }
  const logged = new Set(sentLog(ctx.state).map(l => l.id));
  const out: string[] = [];
  for (const m of stored) {
    if (m.labels?.[OTHER_PROJECT_LABEL] !== ownSpace(ctx) || logged.has(m.id) || Date.parse(m.at) + UNLOGGED_AFTER_MS > now) continue;
    const raw = m.labels[SENT_LABEL];
    if (raw === undefined) continue;
    try {
      const line = { ...(JSON.parse(raw) as Omit<Sent, 'text' | 'id'>), text: m.text, id: m.id, recovered: true as const };
      ctx.state.append('log.jsonl', line);
      copyMessageRecord(ctx, line);
      logged.add(m.id);
      out.push(`送った記録の抜けを足した: 【${line.heading}】→ ${peer.name} の TPM メンバー（${line.at} に送った。id ${m.id}）`);
    }
    catch {
      // 読めない行は足さない。
    }
  }
  return out;
}

/** 送る前に揃える物（両方の命令で同じ）。 */
async function prepare(ctx: Context, command: string, project: string, text: string): Promise<Peer> {
  requireTpmSide(ctx, command);
  requireTpm(ctx);
  const peer = peerOf(ctx, project);
  assertBody(text);
  assertOpen(ctx, peer);
  await assertUnderLimit(ctx, peer);
  // 1 度しか出さない行（片付け・抜けの足し・届かなかった）は、集めたその場で出す（この後で命令が止まっても消えない。toRole と同じ）。
  const once = [...await tidyMail(ctx, { sweep: false }), ...await recoverLost(ctx, peer), ...undelivered(ctx, peer)];
  if (once.length > 0) ctx.print(once);
  // 送る前の検査: 相手の TPM メンバーから来て、まだ渡っていない物で止まる（自分の project のメンバーからの物では止めない）。
  await assertRead(ctx, `${peer.name} の TPM メンバー`, peer.title);
  return peer;
}

/** roster other-tpm ask の旗。 */
export interface OtherAskOptions {
  text: string
  waitingFor: string
  key?: string
  ceoAnswer?: string
  ceoQuote?: string
  /** 元の頼みの id（--for。Product Manager の答えから出た頼みなど。時刻では付けない。route.ts）。 */
  for?: string
}

/** 【ask-other-tpm】ほかの project の TPM メンバーへ、問い・頼みを送る（返事を待つ）。 */
export async function otherTpmAsk(ctx: Context, project: string, options: OtherAskOptions): Promise<string[]> {
  if (options.waitingFor.trim() === '') throw new TpmError('--waiting-for に、何を待つかを書いてください。送っていません');
  const pm = ceoLines(ctx, options.ceoAnswer, options.ceoQuote);
  // 名指した元の頼みの道に入る（無ければ、この頼みが道を開く。ほかの project の TPM メンバーは、送った行の道の id で同じ道に返す）。
  const caused = chooseCause(ctx, options.for === undefined ? {} : { for: options.for });
  const peer = await prepare(ctx, 'roster other-tpm ask', project, options.text);
  const sent = await toOtherTpm(ctx, 'ask-other-tpm', options.key ?? 'tpm', ownTitle(ctx), peer.record.address, compose(ctx, 'ask', options.text, pm), peer.space, undefined, caused.route === undefined ? {} : { route: caused.route });
  return [...caused.lines, ...sentLines(ctx, peer, sent), ...wait(ctx, 'tpm', `${peer.name} の TPM メンバー: ${options.waitingFor}`)];
}

/** roster other-tpm notify の旗。 */
export interface OtherNotifyOptions {
  text: string
  replyTo?: string
  noReply?: boolean
  escalated?: boolean
  key?: string
  ceoAnswer?: string
  ceoQuote?: string
  /** 元の頼みの id（--for。route.ts）。 */
  for?: string
}

/**
 * 返事の先を決める。名指した id は、相手から来た、まだ答えていない【ask-other-tpm】だけを受ける（知らせへの返事・2 度目の答えは断る）。
 * 名指さず、相手から来たまだ答えていない問いが 1 つなら、それ。2 つ以上なら止めて並べる。0 なら付けない（知らせ）。
 */
function replyOf(ctx: Context, peer: Peer, options: OtherNotifyOptions): { replyTo?: string, note?: string, target?: Sent } {
  if (options.replyTo !== undefined && options.noReply === true) throw new TpmError('--reply-to と --no-reply は一緒に書けません。送っていません');
  if (options.noReply === true) return {};
  const { mine, theirs } = exchanged(ctx, peer);
  const answered = new Set(mine.filter(l => l.heading === 'notify-other-tpm').flatMap(l => l.replyTo ?? []));
  const asks = theirs.filter(l => l.heading === 'ask-other-tpm');
  if (options.replyTo !== undefined) {
    const id = options.replyTo;
    const target = [...theirs, ...mine].find(l => l.id === id);
    if (target === undefined) throw new TpmError(`--reply-to の ${id} は、${peer.name} の TPM メンバーとの間のメッセージにありません。送っていません`);
    if (target.heading !== 'ask-other-tpm' || !theirs.includes(target)) throw new TpmError(`--reply-to の ${id} は、${peer.name} の TPM メンバーから来た【ask-other-tpm】ではありません。知らせ（【notify-other-tpm】）や自分の送った物には返せません（回り続けを止めるため）。送っていません`);
    if (answered.has(id)) throw new TpmError(`【ask-other-tpm】${id} には、もう答えています（答えは 1 通まで）。足すことがあれば、新しい問い（roster other-tpm ask）か、--no-reply の知らせにしてください。送っていません`);
    return { replyTo: id, target };
  }
  const open = asks.filter(a => !answered.has(a.id));
  const [one] = open;
  if (one === undefined) return {};
  if (open.length > 1) {
    throw new TpmError([`${peer.name} の TPM メンバーから来て、まだ答えていない【ask-other-tpm】が ${String(open.length)} つあります。--reply-to <id> で名指すか、問いへの答えでなければ --no-reply を付けて打ち直してください。送っていません`, ...open.map(a => `- ${a.id}（${a.at}）${firstLine(a.text)}`)].join('\n'));
  }
  return { replyTo: one.id, target: one, note: `返事の先: ${peer.name} の TPM メンバーの【ask-other-tpm】${one.id}（${one.at}）` };
}

/** 本文の、重みの行の次の 1 行（問いの見出しに出す）。 */
const firstLine = (text: string): string => (text.split('\n')[1] ?? '').slice(0, 60);

/** 【notify-other-tpm】ほかの project の TPM メンバーへ、知らせ・問いへの答えを送る（返事は要らない）。 */
export async function otherTpmNotify(ctx: Context, project: string, options: OtherNotifyOptions): Promise<string[]> {
  const pm = ceoLines(ctx, options.ceoAnswer, options.ceoQuote);
  const peer = await prepare(ctx, 'roster other-tpm notify', project, options.text);
  const reply = replyOf(ctx, peer, options);
  // 道: 名指せばその道。答えなら、相手の頼みの道（相手の log.jsonl の行の道の id）に入る。どちらでもない知らせは、道に入らない（既定）。
  const caused = chooseCause(ctx, options.for === undefined ? {} : { for: options.for });
  const route = caused.route ?? (reply.target === undefined ? undefined : replyRoute(reply.target));
  const extra = { ...(reply.replyTo === undefined ? { noReply: true as const } : {}), ...(options.escalated === true ? { escalated: true as const } : {}), ...(route === undefined ? {} : { route }) };
  const sent = await toOtherTpm(ctx, 'notify-other-tpm', options.key ?? 'tpm', ownTitle(ctx), peer.record.address, compose(ctx, 'notify', options.text, pm), peer.space, reply.replyTo, extra);
  return [...(reply.note === undefined ? [] : [reply.note]), ...caused.lines, ...sentLines(ctx, peer, sent)];
}

/** 止める・戻す（Product Manager の言葉を添える）。 */
export function otherTpmSwitch(ctx: Context, project: string, on: boolean, pm: string): string[] {
  requireTpmSide(ctx, `roster other-tpm ${on ? 'on' : 'off'}`);
  if (pm.trim() === '') throw new TpmError('--ceo に、Product Manager の言葉を原文のまま書いてください');
  const peer = peerOf(ctx, project);
  if (on) {
    const was = offMark(ctx, peer);
    ctx.state.remove(offFile(peer.space));
    peer.state.remove(offFile(ownSpace(ctx)));
    const at = { at: ctx.now().toISOString() };
    ctx.state.write(onFile(peer.space), at);
    peer.state.write(onFile(ownSpace(ctx)), at);
    ctx.state.append('other-tpm/switches.jsonl', { at: ctx.now().toISOString(), peer: peer.space, on: true, ceo: pm });
    return [was === undefined ? `${peer.name} の TPM メンバーとの間の送りは、止めてありませんでした（そのまま）` : `${peer.name} の TPM メンバーとの間の送りを戻しました（止めていた訳: ${offWhy(was)}）`];
  }
  writeOff(ctx, peer, { at: ctx.now().toISOString(), by: 'ceo', ceo: pm, from: ownSpace(ctx) });
  ctx.state.append('other-tpm/switches.jsonl', { at: ctx.now().toISOString(), peer: peer.space, on: false, ceo: pm });
  return [`${peer.name} の TPM メンバーとの間の送りを、両向きとも止めました。戻すのは roster other-tpm on ${peer.name} --ceo "<Product Manager の言葉>"。箱に残った物は、今のまま渡ります`];
}

/** 時刻を `12-24 20:09Z` の形に。 */
const short = (at: string): string => `${at.slice(5, 16).replace('T', ' ')}Z`;

/**
 * 2 人の間のやりとりを出す: 止めの印・この 1 時間の数・答えの無い問い・届かなかった物・直近の 10 通・2 週の数え
 * （Product Manager に上げた数・答えの無い問いが 4 時間を越えた数・止めに当たった数。調整役を足す目安）。
 * project を書かなければ、名乗ったほかの project をみな出す。
 */
export async function otherTpmList(ctx: Context, project?: string): Promise<string[]> {
  requireTpmSide(ctx, 'roster other-tpm list');
  const peers = project === undefined
    ? projectStateDirsIn(dirname(ctx.state.dir))
        .filter(d => basename(d) !== ownSpace(ctx))
        .flatMap((d) => {
          try {
            return [peerOf(ctx, basename(d))];
          }
          catch {
            return [];
          }
        })
    : [peerOf(ctx, project)];
  if (peers.length === 0) return ['ほかの project で、今の版の roster で名乗った TPM メンバーは居ません'];
  const out: string[] = [];
  const now = ctx.now().getTime();
  for (const peer of peers) {
    const { mine, theirs } = exchanged(ctx, peer);
    const all = byTime([...mine, ...theirs]);
    const mark = offMark(ctx, peer);
    const recent = recentCount(ctx, peer);
    out.push(`## ${peer.name}（状態の folder ${peer.space}・${peer.record.address}）`);
    out.push(`送り: ${mark === undefined ? '通す' : `止めてある（${offWhy(mark)}）`}・この 1 時間 ${String(recent)} 通（線 ${OTHER_TPM_LIMIT} 通）`);
    out.push(...await recoverLost(ctx, peer));
    const answeredBy = (asker: Sent[], answerer: Sent[]): Sent[] => {
      const answered = new Set(answerer.filter(l => l.heading === 'notify-other-tpm').flatMap(l => l.replyTo ?? []));
      return asker.filter(l => l.heading === 'ask-other-tpm' && !answered.has(l.id));
    };
    const open = [...answeredBy(theirs, mine).map(l => ({ l, who: '相手から（こちらが答える）' })), ...answeredBy(mine, theirs).map(l => ({ l, who: 'こちらから（相手が答える）' }))];
    out.push(open.length === 0 ? '答えの無い問い: 無し' : `答えの無い問い: ${String(open.length)}`);
    for (const { l, who } of open) out.push(`- ${who} ${short(l.at)}（id ${l.id}）${firstLine(l.text)}`);
    out.push(...undelivered(ctx, peer, true));
    out.push('直近（新しい順に 10 通）:');
    for (const l of all.slice(-10).reverse()) out.push(`- ${short(l.at)} ${mine.includes(l) ? '→' : '←'} 【${l.heading}】${l.escalated === true ? '［Product Manager に上げた］' : ''}${firstLine(l.text)}`);
    const since = now - COUNT_WINDOW_MS;
    const inWindow = all.filter(l => Date.parse(l.at) > since);
    const escalated = inWindow.filter(l => l.escalated === true).length;
    // 答えの無い問いが 4 時間を越えた数（止めてあった間は、止めに当たった数に入るので数えない）。
    const longWait = open.filter(({ l }) => Date.parse(l.at) > since && now - Date.parse(l.at) > LONG_WAIT_MS && mark === undefined).length;
    // 止めの件は、止めた側の project の台帳に入る。こちらが止めた件と、相手が止めた件（相手の project の件で、こちらを名指す物）を合わせて数える。
    const me = basename(ctx.project);
    const stops = readIncidents(ctx).filter(i => i.tags.includes(OTHER_TPM_TAG) && Date.parse(i.at) > since
      && ((i.project === projectName(ctx) && i.text.startsWith(`${peer.name} の TPM メンバーとの間で`)) || (i.project === peer.space && i.text.startsWith(`${me} の TPM メンバーとの間で`)))).length;
    out.push(`2 週の数え: 送り ${String(inWindow.length)} 通・Product Manager に上げた ${String(escalated)}・答えの無い問いが 4 時間を越えた ${String(longWait)}・${OTHER_TPM_LIMIT} 通の止めに当たった ${String(stops)}（台帳の tag ${OTHER_TPM_TAG}）`);
  }
  return out;
}
