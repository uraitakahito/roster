// TPM メンバーが、ほかの project の TPM メンバーへじかに送る道（roster other-tpm。t-77wz）。
// 相手の project の箱の、TPM メンバーの受け手に置く。受ける側の hook・待つ命令は今のまま渡す。
// 返事の先・答えの数え・止めの数えは、2 つの project の log.jsonl を合わせて決める（今の openAsks は自分の project の名簿のメンバーの問いしか見ない）。
// 相手の TPM メンバーからの物は仲間の知らせで、CEO の決定・承認の代わりにはならない（命令が本文の頭に書く）。
// 上の project の TPM メンバー（Director）との道（roster ask director・report director・instruct。t-pdu8 の C2-D、t-sgnw の plan-18）も、
// 同じ箱・同じ数え・同じ止めで運ぶ。道の向き（仲間・上へ・下へ）は見出しで分け、頭の字で、指示・問い・答え・知らせを読み分ける。
import { basename, dirname } from 'node:path';
import type { Context } from '../context.ts';
import { addIncident, projectName, readIncidents } from '../incidents.ts';
import { deliveredLines, ENDED_FILE, recipientName, type EndedLine } from '../mail.ts';
import { TPM_PARTY } from '../party.ts';
import { isAlive, requireTpm, requireTpmSide, type TpmRecord } from '../roster.ts';
import { TpmError } from '../skill-sets.ts';
import { otherProjectState, projectStateDirsIn, State } from '../state.ts';
import { INPUT_TIME_FILE, type InputTime } from './input-time.ts';
import { tidyMail, UNLOGGED_AFTER_MS } from './mail.ts';
import { copyMessageRecord } from './message-record.ts';
import { askCeoUrl, assertRead, OTHER_PROJECT_LABEL, SENT_LABEL, toOtherTpm, wait, type CrossHeading, type Sent } from './messages.ts';
import { chooseCause, peerAsksToUs, replyRoute } from './route.ts';
import { recordedPaneTitle } from './tpm-side.ts';
import { incidentWork, sendWork } from './work.ts';
import { ceoField, currentValue, readRenamed, sentLog } from '../renamed.ts';

/**
 * 2 人の間で、1 時間に送ってよい数（両向きと、仲間の道・Director との道をみな合わせて）。越える 1 通を断り、送りを止める（off の印を立てる）。
 * 前は 20（12-24）。続けての往復の線（{@link STREAK_LIMIT}）が入ったので 40（CEO の決め 12-25。t-sgnw の plan-18 の 2 の B）。
 */
export const OTHER_TPM_LIMIT = 40;
/** 続けての往復の線: 相手から渡された物にすぐ応えた送り（Sent の quick）が、2 人の間で両向き合わせてこの数だけ続くと止める（CEO の決め 12-25）。 */
export const STREAK_LIMIT = 6;
/** list が続けての往復の最も長い数を数える間（ミリ秒。1 週。plan-18 の 2 の測る手）。 */
const STREAK_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
/** 数える間（ミリ秒）。 */
const LIMIT_WINDOW_MS = 60 * 60 * 1000;
/** 止めに当たった件・CEO に上げた数を数える tag。 */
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
  /** ceo は CEO の言葉で止めた、limit は 1 時間の数を越えて命令が止めた、streak は続けての往復の線に届いて命令が止めた。 */
  by: 'ceo' | 'limit' | 'streak'
  /** CEO の言葉（by が ceo の時）。 */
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
function offWhy(mark: OffMark): string {
  if (mark.by === 'ceo') return `${mark.at} に CEO の言葉で止めた: 「${mark.ceo ?? ''}」`;
  if (mark.by === 'streak') return `${mark.at} に、相手からの物にすぐ応えた送りが ${STREAK_LIMIT} 回続いたので命令が止めた`;
  return `${mark.at} に、1 時間に ${OTHER_TPM_LIMIT} 通を越えたので命令が止めた`;
}

/** 止めてあれば断る。 */
function assertOpen(ctx: Context, peer: Peer): void {
  const mark = offMark(ctx, peer);
  if (mark === undefined) return;
  throw new TpmError(`${peer.name} の TPM メンバーとの間の送りは止めてあります（${offWhy(mark)}）。CEO に on を頼んでください（roster cross-project list ${peer.name} で答えの無い問いを見る）。送っていません`);
}

/** 線に届いた時: 送りを止め（両方に off の印）、台帳に書いて、断る訳を返す。戻すのは CEO の言葉の on だけ。 */
async function stop(ctx: Context, peer: Peer, by: 'limit' | 'streak', ledger: string, why: string): Promise<never> {
  const at = ctx.now().toISOString();
  writeOff(ctx, peer, { at, by, from: ownSpace(ctx) });
  const incident = addIncident(ctx, { key: 'tpm', source: 'report', type: 'efficiency', tags: [OTHER_TPM_TAG], text: `${peer.name} の TPM メンバーとの間で、${ledger}ので、命令が送りを止めた（${at}）。戻すのは CEO の言葉の roster cross-project on` });
  await sendWork(ctx, incidentWork(ctx, incident));
  throw new TpmError(`${peer.name} の TPM メンバーとの間で、${why}。回り続けを止めるため、2 人の間の送りを止めました（台帳 #${String(incident.n)}）。CEO に上げ、on を頼んでください（roster cross-project list ${peer.name} で答えの無い問いを見る）。送っていません`);
}

/**
 * 線に届いていれば、送りを止めて断る（{@link stop}）。線は 2 つ: 1 時間の数（{@link OTHER_TPM_LIMIT}）と、続けての往復（{@link STREAK_LIMIT}。
 * この送りがすぐ応えた送りで、前から続く数と合わせて線に届く時）。滑る 1 時間の数えだけだと、1 時間後にまた送れ、問いに問いで返す回りが続きうる。
 */
async function assertUnderLimit(ctx: Context, peer: Peer, quick: boolean): Promise<void> {
  const recent = recentCount(ctx, peer);
  if (recent >= OTHER_TPM_LIMIT) {
    await stop(ctx, peer, 'limit', `1 時間に ${String(recent)} 通が行き来し、線（${OTHER_TPM_LIMIT} 通）に届いた`, `この 1 時間に ${String(recent)} 通が行き来しました（線は ${OTHER_TPM_LIMIT} 通）`);
  }
  if (!quick) return;
  const run = streakOf(ctx, peer);
  if (run.length + 1 < STREAK_LIMIT) return;
  const listed = run.map(l => `${l.id}（${l.at}）`).join('・');
  await stop(ctx, peer, 'streak', `相手からの物にすぐ応えた送りが、この送りで ${STREAK_LIMIT} 回続く（人の手もほかの受け取りも挟まない。続いた送り: ${listed}・この送り（送っていない））`, `相手からの物にすぐ応えた送りが、この送りで ${STREAK_LIMIT} 回続きます（線は ${STREAK_LIMIT} 回。人の手もほかの受け取りも挟んでいない）`);
}

/** 戻した（on）記録の file。止めの印は消えるので、数えの起点はこちらに残す（両方の状態の folder に書く）。 */
const onFile = (space: string): string => `other-tpm/on-${space}.jsonc`;

/** 数えの起点: CEO が on で戻した、いちばん新しい時刻（無ければ 0）。 */
function lastOn(ctx: Context, peer: Peer): number {
  const ons = [ctx.state.read<{ at: string }>(onFile(peer.space))?.at, peer.state.read<{ at: string }>(onFile(ownSpace(ctx)))?.at]
    .flatMap(at => at === undefined ? [] : [Date.parse(at)]);
  return Math.max(0, ...ons);
}

/**
 * この 1 時間に 2 人の間を行き来した数。CEO が on で戻した後は、戻した時から数える
 * （戻した直後に、止めた時の数でまた止まらないように）。
 */
function recentCount(ctx: Context, peer: Peer): number {
  const { mine, theirs } = exchanged(ctx, peer);
  const since = Math.max(ctx.now().getTime() - LIMIT_WINDOW_MS, lastOn(ctx, peer));
  return [...mine, ...theirs].filter(l => Date.parse(l.at) > since).length;
}

/** 時刻の順に並べた行の、終わりから続く、すぐ応えた送り（quick）の行（古い順）。 */
function trailingQuick(lines: Sent[]): Sent[] {
  const run: Sent[] = [];
  for (const l of [...lines].reverse()) {
    if (l.quick !== true) break;
    run.unshift(l);
  }
  return run;
}

/**
 * 今続いている続けての往復: 2 人の行（両向き・みなの見出し）を時刻の順に並べ、終わりから続くすぐ応えた送り。
 * CEO が on で戻した時より前の行は数えない（戻した直後に、止めた時の続きでまた止まらないように）。前の版の行は quick を持たないので、そこで切れる。
 */
function streakOf(ctx: Context, peer: Peer): Sent[] {
  const { mine, theirs } = exchanged(ctx, peer);
  const since = lastOn(ctx, peer);
  return trailingQuick(byTime([...mine, ...theirs]).filter(l => Date.parse(l.at) > since));
}

/** 間の内の、続けての往復の最も長い回数（list の測る手）。 */
function longestStreak(lines: Sent[]): number {
  let best = 0;
  let run = 0;
  for (const l of lines) {
    run = l.quick === true ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return best;
}

/**
 * この送りが、相手から渡された物にすぐ応えた送りか: 自分（TPM メンバーの受け手）へ最後に渡した物（delivered.jsonl。hook が渡した物と、渡す hook を持たない session で命令の結果に出した物）が
 * 相手の送った物（相手の log.jsonl の、宛先が自分の space の行）で、渡した時より後に人の入力（input-time.ts の控え）が無い。
 * 人の入力やメンバーの物（ほかの受け取り）を挟めば、すぐ応えた送りでない。
 */
function quickReply(ctx: Context, peer: Peer): boolean {
  const me = recipientName({ key: TPM_PARTY });
  // 渡し直し（nth が 2 以上）は数えない: 前に渡った古い物が、後の受け取り（メンバーの【done】など）の上に来て、すぐ応えた送りに見えないように。
  const last = deliveredLines(ctx).filter(l => l.to === me && l.nth <= 1).at(-1);
  if (last === undefined) return false;
  // 人の入力の回に一緒に渡った物（when が prompt）への送りは、人の手を挟んだ送り（入力の時刻は渡すより先に控えるので、時刻では比べられない）。
  if (last.when === 'prompt') return false;
  if (!exchanged(ctx, peer).theirs.some(l => l.id === last.id)) return false;
  const input = readRenamed<InputTime>(ctx.state, INPUT_TIME_FILE)?.at;
  return typeof input !== 'string' || !(Date.parse(input) > Date.parse(last.at));
}

/** 本文に、命令の足す照らしの行と紛れる字があれば断る。 */
function assertBody(text: string): void {
  if (text.trim() === '') throw new TpmError('本文を書いてください。送っていません');
  // 字の形を揃え（NFKC）、空白とゼロ幅の字を除いてから見る（「照らした :」「照 らした:」・ゼロ幅の字を挟んで、すり抜けさせない）。
  if (CHECK_WORDS.test(text.normalize('NFKC').replaceAll(/[\s\u200B-\u200D\u2060\uFEFF]/gu, ''))) throw new TpmError('本文に「照らし」と「:」の続く字があります。照らしの行は命令が足すので、本文には書かないでください（CEO の決定を伝えるなら --ceo-answer と --ceo-quote）。送っていません');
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
 * CEO の決定の照らし（--ceo-answer・--ceo-quote）。本文の終わりに足す行を返す。
 * answer は自分の log.jsonl の【answer】の id で、quote は、その【answer】の「」1 つの中の字とまるごと同じでなければ断る（部分の一致は受けない）。
 * 照らせるのは「送り手の TPM メンバーの記録と合う」ことまで（【answer】の字は TPM メンバーが写した物）。
 */
function ceoLines(ctx: Context, answer: string | undefined, quote: string | undefined): string[] {
  if (answer === undefined && quote === undefined) return ['CEO の決定の照らし: 無し'];
  if (answer === undefined || quote === undefined) throw new TpmError('--ceo-answer と --ceo-quote は一緒に書いてください。送っていません');
  const line = sentLog(ctx.state).find(l => l.id === answer);
  if (line?.heading !== 'answer') throw new TpmError(`--ceo-answer の ${answer} は、この project の送った記録の【answer】ではありません。送っていません`);
  if (!outerQuotes(line.text).includes(quote)) throw new TpmError(`--ceo-quote の字が、【answer】${answer} の「」の中の字とまるごと合いません（部分の一致は受けない。「」の中を、そのまま写してください）。送っていません`);
  // Director の知らせを写した【answer】（roster answer --from-director）は、CEO の言葉と照らしていない事を添える（t-sgnw の plan-18 の 3 の 5）。
  const copied = line.fromDirector === undefined ? '' : `。Director の知らせ ${line.fromDirector} を写した物。CEO の言葉とは照らしていない`;
  return [`「${quote}」`, `照らした: 送り手の TPM メンバーの記録と合う（【answer】${answer}・${line.at}${copied}）`];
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

/** 送りの種類: 頼み（返事を待つ）・答え（返事の先が在る）・知らせ（返事の先が無い）。instruct の問い（--question）は、頼みの頭の字だけを替える。 */
type Kind = 'ask' | 'question' | 'answer' | 'notify';

/**
 * 本文の頭の字（重み）と終わりの字（起こし直す前の TPM メンバーにも分かる返し方）。見出しと種類で引く（t-sgnw の plan-18 の 1 の表）。
 * me は送り手の project の folder の名。
 */
function frame(heading: CrossHeading, kind: Kind, me: string): { head: string, tail: string } {
  switch (heading) {
    case 'ask-other-tpm':
      return { head: `（${me} の TPM メンバーからの問い。CEO の決定・承認の代わりにはならない）`, tail: `答えるなら roster other-tpm notify ${me} "<答え>"（返事の先は命令が付ける）。答えは 1 通まで` };
    case 'notify-other-tpm':
      return { head: `（${me} の TPM メンバーからの知らせ。CEO の決定・承認の代わりにはならない）`, tail: '知らせには返さない（受け取っただけの返事は送らない）' };
    case 'ask-director':
      return { head: `（${me} の TPM メンバーからの頼み。CEO の決定・承認の代わりにはならない）`, tail: `答えるなら roster instruct ${me} "<答え>"（返事の先は命令が付ける）。答えは 1 通まで` };
    case 'report-director':
      return { head: `（${me} の TPM メンバーからの${kind === 'answer' ? '答え' : '知らせ'}）`, tail: '答え・知らせには返さない（受け取っただけの返事は送らない）' };
    case 'instruct':
      return {
        head: kind === 'question'
          ? '（Director からの問い。指示ではない。事実と意見で答える）'
          : '（Director の指示。この中の、優先・順・待たせる・枠の指示に従う。製品の中身と CEO の承認には触れない。CEO の決定と食い違えば CEO の決定で動き、Director と CEO に上げる）',
        tail: `${kind === 'question' ? '答え' : '済んだか・受けたか'}を roster report director "<本文>" で 1 通（返事の先は命令が付ける）`,
      };
    case 'director-notify':
      return { head: kind === 'answer' ? '（Director からの答え。CEO の決定・承認の代わりにはならない）' : '（Director からの知らせ。指示ではない）', tail: '答え・知らせには返さない（受け取っただけの返事は送らない）' };
  }
}

/** 本文の頭と終わりに足す字（頭: 重み。終わり: 照らしと、返し方）。 */
function compose(ctx: Context, heading: CrossHeading, kind: Kind, text: string, pm: string[]): string {
  const { head, tail } = frame(heading, kind, basename(ctx.project));
  return [head, text, ...pm, '---', tail].join('\n');
}

/**
 * 送った行の本文（compose が頭と終わりに足した字と、照らしの行を除いた、送り手の書いた字）。
 * 照らしの行は、'---' の前の 1 行（無し）か 2 行（「」と「照らした:」）。本文は「照らし…:」の字を持てない（assertBody）ので取り違えない。
 */
export function bodyOf(text: string): string {
  const lines = text.split('\n');
  const end = lines.lastIndexOf('---');
  if (end < 2) return '';
  const proof = lines[end - 1]?.startsWith('照らした:') === true ? 2 : 1;
  return lines.slice(1, end - proof).join('\n');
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

/** 道の向き: peer は仲間の TPM メンバーへ（other-tpm）、up は上の project の TPM メンバー（Director）へ、down は Director から下の project の TPM メンバーへ。 */
type Lane = 'peer' | 'up' | 'down';

/** 道の向きごとの、頼み（返事を待つ）と、答え・知らせの見出し。 */
const LANES: Readonly<Record<Lane, { ask: CrossHeading, notify: CrossHeading }>> = {
  peer: { ask: 'ask-other-tpm', notify: 'notify-other-tpm' },
  up: { ask: 'ask-director', notify: 'report-director' },
  down: { ask: 'instruct', notify: 'director-notify' },
};

/** 答え・知らせの見出し → 答える頼みの見出し（上へは下からの頼みに、下へは上からの頼みに答える）。 */
const ANSWERS: Readonly<Record<string, CrossHeading>> = { 'notify-other-tpm': 'ask-other-tpm', 'report-director': 'instruct', 'director-notify': 'ask-director' };

/** 答えを返せる頼みの見出し。 */
const ASKS: ReadonlySet<string> = new Set(Object.values(ANSWERS));

/** その頼みに答える命令（断る訳と、list の字に出す）。 */
const ANSWER_COMMAND: Readonly<Record<string, string>> = { 'ask-other-tpm': 'roster other-tpm notify', 'instruct': 'roster report director', 'ask-director': 'roster instruct（--waiting-for 無し）' };

/** 自分の project の folder の名（相手がこちらを名指す名）。 */
const ownName = (ctx: Context): string => basename(ctx.project);

/** 上の project の TPM メンバー（Director）。自分の設定に欄 director が無ければ断る（roster ask director・report director）。 */
function directorPeer(ctx: Context, command: string): Peer {
  const director = ctx.config.director;
  if (director === undefined) throw new TpmError(`この project の設定（.claude/roles/config.jsonc）に、上の project を名指す欄 director がありません。${command} は、上の project を持つ project の TPM メンバーだけが打てます。ほかの project の TPM メンバーには roster other-tpm ask|notify。送っていません`);
  return peerOf(ctx, director);
}

/**
 * 下の project の TPM メンバー（roster instruct の宛先）。相手が名乗った時の記録（tpm.jsonc）の director が自分の project の名でなければ断る
 * （相手の設定の file はその場で読まない: 名乗りの記録で両側を揃える。設定の欄 title は判じに使わない）。
 */
function subordinatePeer(ctx: Context, project: string): Peer {
  const peer = peerOf(ctx, project);
  if (peer.record.director !== ownName(ctx)) {
    throw new TpmError(`${peer.name} の TPM メンバーは、名乗った時の設定の欄 director で、この project（${ownName(ctx)}）を上の project に名指していません（名指しているのは ${peer.record.director ?? '無し'}）。roster instruct は、上の project の TPM メンバー（Director）だけが打てます。仲間の TPM メンバーには roster other-tpm ask|notify。相手が設定を替えたばかりなら、相手が roster hello で名乗り直してから。送っていません`);
  }
  return peer;
}

/** 送る前に揃える物（どの命令でも同じ）。peer は宛先の TPM メンバー、quick は、この送りが相手からの物にすぐ応えた送りか。 */
async function prepare(ctx: Context, command: string, resolve: () => Peer, text: string): Promise<{ peer: Peer, quick: boolean }> {
  requireTpmSide(ctx, command);
  requireTpm(ctx);
  const peer = resolve();
  assertBody(text);
  assertOpen(ctx, peer);
  const quick = quickReply(ctx, peer);
  await assertUnderLimit(ctx, peer, quick);
  // 1 度しか出さない行（片付け・抜けの足し・届かなかった）は、集めたその場で出す（この後で命令が止まっても消えない。toRole と同じ）。
  const once = [...await tidyMail(ctx, { sweep: false }), ...await recoverLost(ctx, peer), ...undelivered(ctx, peer)];
  if (once.length > 0) ctx.print(once);
  // 送る前の検査: 相手の TPM メンバーから来て、まだ渡っていない物で止まる（自分の project のメンバーからの物では止めない）。
  await assertRead(ctx, `${peer.name} の TPM メンバー`, peer.title);
  return { peer, quick };
}

/** roster other-tpm ask・ask director・instruct（--waiting-for 在り）の旗。 */
export interface OtherAskOptions {
  text: string
  waitingFor: string
  key?: string
  ceoAnswer?: string
  ceoQuote?: string
  /** 元の頼みの id（--for。CEO の答えから出た頼みなど。時刻では付けない。route.ts）。 */
  for?: string
}

/** 頼み（返事を待つ）を送る。relay は【ask-director】の取り次いだ【ask-ceo】、question は【instruct】の問い（頭の字だけを替える）。 */
async function sendAsk(ctx: Context, lane: Lane, command: string, resolve: () => Peer, options: OtherAskOptions & { relay?: string, question?: boolean }): Promise<string[]> {
  if (options.waitingFor.trim() === '') throw new TpmError('--waiting-for に、何を待つかを書いてください。送っていません');
  const pm = ceoLines(ctx, options.ceoAnswer, options.ceoQuote);
  // 名指した元の頼みの道に入る（無ければ、この頼みが道を開く。ほかの project の TPM メンバーは、送った行の道の id で同じ道に返す）。
  // 取り次ぎ（--relay）は、名指さなければ、取り次いだ【ask-ceo】の道に入る。
  const named = options.for ?? options.relay;
  const caused = chooseCause(ctx, named === undefined ? {} : { for: named });
  const { peer, quick } = await prepare(ctx, command, resolve, options.text);
  if (lane === 'down') assertAnsweredFirst(ctx, peer);
  const heading = LANES[lane].ask;
  const extra = { ...(caused.route === undefined ? {} : { route: caused.route }), ...(options.relay === undefined ? {} : { relay: options.relay }), ...(quick ? { quick: true as const } : {}) };
  const sent = await toOtherTpm(ctx, heading, options.key ?? 'tpm', ownTitle(ctx), peer.record.address, compose(ctx, heading, options.question === true ? 'question' : 'ask', options.text, pm), peer.space, undefined, extra);
  return [...caused.lines, ...sentLines(ctx, peer, sent), ...wait(ctx, 'tpm', `${peer.name} の TPM メンバー: ${options.waitingFor}`)];
}

/** 【ask-other-tpm】ほかの project の TPM メンバーへ、問い・頼みを送る（返事を待つ）。 */
export async function otherTpmAsk(ctx: Context, project: string, options: OtherAskOptions): Promise<string[]> {
  return sendAsk(ctx, 'peer', 'roster other-tpm ask', () => peerOf(ctx, project), options);
}

/** roster other-tpm notify・report director・instruct（--waiting-for 無し）の旗。 */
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
 * 返事の先を決める。名指した id は、相手から来た、まだ答えていない頼み（答えの見出しが答える物）だけを受ける（知らせへの返事・2 度目の答えは断る）。
 * 名指さず、相手から来たまだ答えていない頼みが 1 つなら、それ。2 つ以上なら止めて並べる。0 なら付けない（知らせ）。
 */
function replyOf(ctx: Context, peer: Peer, heading: CrossHeading, options: OtherNotifyOptions): { replyTo?: string, note?: string, target?: Sent } {
  if (options.replyTo !== undefined && options.noReply === true) throw new TpmError('--reply-to と --no-reply は一緒に書けません。送っていません');
  if (options.noReply === true) return {};
  const ask = ANSWERS[heading];
  const { mine, theirs } = exchanged(ctx, peer);
  const answered = answeredIds(mine);
  const asks = theirs.filter(l => l.heading === ask);
  if (options.replyTo !== undefined) {
    const id = options.replyTo;
    const target = [...theirs, ...mine].find(l => l.id === id);
    if (target === undefined) throw new TpmError(`--reply-to の ${id} は、${peer.name} の TPM メンバーとの間のメッセージにありません。送っていません`);
    if (target.heading !== ask || !theirs.includes(target)) throw new TpmError(`--reply-to の ${id} は、${peer.name} の TPM メンバーから来た【${ask ?? '?'}】ではありません（【${heading}】が答えるのは【${ask ?? '?'}】だけ）。知らせや自分の送った物には返せません（回り続けを止めるため）。送っていません`);
    if (answered.has(id)) throw new TpmError(`【${ask ?? '?'}】${id} には、もう答えています（答えは 1 通まで）。足すことがあれば、新しい頼みか、--no-reply の知らせにしてください。送っていません`);
    return { replyTo: id, target };
  }
  const open = asks.filter(a => !answered.has(a.id));
  const [one] = open;
  if (one === undefined) return {};
  if (open.length > 1) {
    throw new TpmError([`${peer.name} の TPM メンバーから来て、まだ答えていない【${ask ?? '?'}】が ${String(open.length)} つあります。--reply-to <id> で名指すか、答えでなければ --no-reply を付けて打ち直してください。送っていません`, ...open.map(a => `- ${a.id}（${a.at}）${firstLine(a.text)}`)].join('\n'));
  }
  return { replyTo: one.id, target: one, note: `返事の先: ${peer.name} の TPM メンバーの【${one.heading}】${one.id}（${one.at}）` };
}

/** 答えの行（答え・知らせの見出しで、返事の先の在る物）が指す頼みの id。 */
const answeredIds = (answerer: Sent[]): Set<string> => new Set(answerer.filter(l => Object.hasOwn(ANSWERS, l.heading)).flatMap(l => l.replyTo ?? []));

/** 本文の、重みの行の次の 1 行（問いの見出しに出す）。 */
const firstLine = (text: string): string => (text.split('\n')[1] ?? '').slice(0, 60);

/** 答え・知らせ（返事は要らない）を送る。 */
async function sendNotify(ctx: Context, lane: Lane, command: string, resolve: () => Peer, options: OtherNotifyOptions): Promise<string[]> {
  const pm = ceoLines(ctx, options.ceoAnswer, options.ceoQuote);
  const { peer, quick } = await prepare(ctx, command, resolve, options.text);
  const heading = LANES[lane].notify;
  const reply = replyOf(ctx, peer, heading, options);
  // 道: 名指せばその道。答えなら、相手の頼みの道（相手の log.jsonl の行の道の id）に入る。どちらでもない知らせは、道に入らない（既定）。
  const caused = chooseCause(ctx, options.for === undefined ? {} : { for: options.for });
  const route = caused.route ?? (reply.target === undefined ? undefined : replyRoute(reply.target));
  const extra = {
    ...(reply.replyTo === undefined ? { noReply: true as const } : {}),
    ...(options.escalated === true ? { escalated: true as const } : {}),
    ...(route === undefined ? {} : { route }),
    ...(quick ? { quick: true as const } : {}),
  };
  const kind = reply.replyTo === undefined ? 'notify' : 'answer';
  const sent = await toOtherTpm(ctx, heading, options.key ?? 'tpm', ownTitle(ctx), peer.record.address, compose(ctx, heading, kind, options.text, pm), peer.space, reply.replyTo, extra);
  return [...(reply.note === undefined ? [] : [reply.note]), ...caused.lines, ...sentLines(ctx, peer, sent)];
}

/** 【notify-other-tpm】ほかの project の TPM メンバーへ、知らせ・問いへの答えを送る（返事は要らない）。 */
export async function otherTpmNotify(ctx: Context, project: string, options: OtherNotifyOptions): Promise<string[]> {
  return sendNotify(ctx, 'peer', 'roster other-tpm notify', () => peerOf(ctx, project), options);
}

/**
 * 取り次ぐ【ask-ceo】（--relay）の、本文の頭に写す 1 行と課題の Key。自分の project の送った記録の【ask-ceo】（前の名【ask-pm】の行も）だけを受ける。
 * key を書いたら、元の行の Key と合わなければ断る。
 */
function relayOf(ctx: Context, id: string, key: string | undefined): { line: string, key: string } {
  const asked = sentLog(ctx.state).find(l => l.id === id);
  if (asked?.heading !== 'ask-ceo') throw new TpmError(`--relay の ${id} は、この project の送った記録の【ask-ceo】ではありません。メンバーの確認（【ask-ceo】）の id を書いてください。送っていません`);
  if (key !== undefined && key !== asked.key) throw new TpmError(`--key の ${key} が、取り次ぐ【ask-ceo】${id} の課題の Key（${asked.key}）と合いません。--key を外すか、合わせてください。送っていません`);
  return { line: `CEO への確認の取り次ぎ（${asked.key} の【ask-ceo】${id}）: ${asked.text.slice(asked.text.indexOf('】') + 1)}`, key: asked.key };
}

/** roster ask director の旗。 */
export interface AskDirectorOptions extends OtherAskOptions {
  /** 取り次ぐ【ask-ceo】の id（CEO への確認を Director に頼む。命令が、確認のページの URL・項目・メンバーの Key を本文に写す）。 */
  relay?: string
}

/** 【ask-director】上の project の TPM メンバー（Director）へ、頼み・問いを送る（返事を待つ）。宛先は設定の欄 director。 */
export async function askDirector(ctx: Context, options: AskDirectorOptions): Promise<string[]> {
  const command = 'roster ask director';
  if (options.relay === undefined) return sendAsk(ctx, 'up', command, () => directorPeer(ctx, command), options);
  // 取り次ぎの元を引く前に、TPM メンバーの命令である事を見る（メンバーが --relay 付きで打っても、先に役の断りを出す）。
  requireTpmSide(ctx, command);
  const relay = relayOf(ctx, options.relay, options.key);
  const text = options.text.trim() === '' ? relay.line : `${relay.line}\n${options.text}`;
  return sendAsk(ctx, 'up', command, () => directorPeer(ctx, command), { ...options, text, key: relay.key });
}

/** 【report-director】上の project の TPM メンバー（Director）へ、【instruct】への答え・知らせを送る（返事は要らない）。 */
export async function reportDirector(ctx: Context, options: OtherNotifyOptions): Promise<string[]> {
  const command = 'roster report director';
  return sendNotify(ctx, 'up', command, () => directorPeer(ctx, command), options);
}

/** roster instruct の旗。--waiting-for が在れば【instruct】（指示・問い。返事を待つ）、無ければ【director-notify】（答え・知らせ）。 */
export interface InstructOptions extends Omit<OtherNotifyOptions, 'escalated'> {
  waitingFor?: string
  /** 問い（指示ではない）。頭の字だけを替える。--waiting-for と一緒に書く。 */
  question?: boolean
}

/** Director が、下の project の TPM メンバーへ、指示・問い（【instruct】）か、答え・知らせ（【director-notify】）を送る。 */
export async function instruct(ctx: Context, project: string, options: InstructOptions): Promise<string[]> {
  const command = 'roster instruct';
  const resolve = (): Peer => subordinatePeer(ctx, project);
  const { waitingFor, question, ...rest } = options;
  if (waitingFor === undefined) {
    if (question === true) throw new TpmError('--question は、答えを待つ問いの印です。--waiting-for と一緒に書いてください。送っていません');
    return sendNotify(ctx, 'down', command, resolve, rest);
  }
  if (rest.replyTo !== undefined || rest.noReply === true) throw new TpmError('--waiting-for（返事を待つ指示・問い）と、--reply-to・--no-reply（答え・知らせ）は一緒に書けません。答えるなら --waiting-for を外してください。送っていません');
  return sendAsk(ctx, 'down', command, resolve, { ...rest, waitingFor, ...(question === true ? { question: true } : {}) });
}

/**
 * 返事を待つ【instruct】の前に、相手から来た答えていない【ask-director】が在れば止める（問い返す時は、先に待たない instruct で答えてから問う。
 * 元の頼みが答えの無いまま cross-project list に残らないように。t-sgnw の plan-18 の 1）。
 */
function assertAnsweredFirst(ctx: Context, peer: Peer): void {
  const { mine, theirs } = exchanged(ctx, peer);
  const answered = answeredIds(mine);
  const open = theirs.filter(l => l.heading === 'ask-director' && !answered.has(l.id));
  if (open.length === 0) return;
  throw new TpmError([`${peer.name} の TPM メンバーから来て、まだ答えていない【ask-director】が ${String(open.length)} つあります。問い返すなら、先に roster instruct ${peer.name} "<答え（問い返すこと）>"（--waiting-for 無し）で答えてから、--waiting-for の問いを送ってください。送っていません`, ...open.map(a => `- ${a.id}（${a.at}）${firstLine(a.text)}`)].join('\n'));
}

/** 止める・戻す（CEO の言葉を添える）。command は、打った命令の名（roster cross-project か、前の名の roster other-tpm）。 */
export function otherTpmSwitch(ctx: Context, project: string, on: boolean, ceo: string, command = 'roster cross-project'): string[] {
  requireTpmSide(ctx, `${command} ${on ? 'on' : 'off'}`);
  if (ceo.trim() === '') throw new TpmError('--ceo に、CEO の言葉を原文のまま書いてください');
  const peer = peerOf(ctx, project);
  if (on) {
    const was = offMark(ctx, peer);
    ctx.state.remove(offFile(peer.space));
    peer.state.remove(offFile(ownSpace(ctx)));
    const at = { at: ctx.now().toISOString() };
    ctx.state.write(onFile(peer.space), at);
    peer.state.write(onFile(ownSpace(ctx)), at);
    ctx.state.append('other-tpm/switches.jsonl', { at: ctx.now().toISOString(), peer: peer.space, on: true, ceo });
    return [was === undefined ? `${peer.name} の TPM メンバーとの間の送りは、止めてありませんでした（そのまま）` : `${peer.name} の TPM メンバーとの間の送りを戻しました（止めていた訳: ${offWhy(was)}）`];
  }
  writeOff(ctx, peer, { at: ctx.now().toISOString(), by: 'ceo', ceo, from: ownSpace(ctx) });
  ctx.state.append('other-tpm/switches.jsonl', { at: ctx.now().toISOString(), peer: peer.space, on: false, ceo });
  return [`${peer.name} の TPM メンバーとの間の送り（仲間の道と Director との道）を、両向きとも止めました。戻すのは roster cross-project on ${peer.name} --ceo "<CEO の言葉>"。箱に残った物は、今のまま渡ります`];
}

/** 時刻を `12-24 20:09Z` の形に。 */
const short = (at: string): string => `${at.slice(5, 16).replace('T', ' ')}Z`;

/** 見出しの道の字（list の行に添える）。 */
const laneLabel = (heading: string): string => LANES.peer.ask === heading || LANES.peer.notify === heading ? '仲間' : 'Director';

/**
 * 2 人の間のやりとりを出す（仲間の道と Director との道を 1 組で）: 止めの印・この 1 時間の数・続けての往復・答えの無い頼み・届かなかった物・直近の 10 通・2 週の数え
 * （CEO に上げた数・答えの無い頼みが 4 時間を越えた数・止めに当たった数。調整役を足す目安）。
 * project を書かなければ、名乗ったほかの project をみな出す。command は、打った命令の名（roster cross-project か、前の名の roster other-tpm）。
 */
export async function otherTpmList(ctx: Context, project?: string, command = 'roster cross-project'): Promise<string[]> {
  requireTpmSide(ctx, `${command} list`);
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
    const role = peer.record.director === ownName(ctx) ? '・下の project' : ctx.config.director === peer.name ? '・上の project（Director）' : '';
    out.push(`## ${peer.name}（状態の folder ${peer.space}・${peer.record.address}${role}）`);
    out.push(`送り: ${mark === undefined ? '通す' : `止めてある（${offWhy(mark)}）`}・この 1 時間 ${String(recent)} 通（線 ${OTHER_TPM_LIMIT} 通）`);
    const weekly = all.filter(l => Date.parse(l.at) > now - STREAK_WINDOW_MS);
    out.push(`続けての往復: 今 ${String(streakOf(ctx, peer).length)} 回・この 1 週の最も長い ${String(longestStreak(weekly))} 回（線 ${STREAK_LIMIT} 回）`);
    out.push(...await recoverLost(ctx, peer));
    const unanswered = (asker: Sent[], answerer: Sent[]): Sent[] => {
      const answered = answeredIds(answerer);
      return asker.filter(l => ASKS.has(l.heading) && !answered.has(l.id));
    };
    const open = [...unanswered(theirs, mine).map(l => ({ l, who: '相手から（こちらが答える）' })), ...unanswered(mine, theirs).map(l => ({ l, who: 'こちらから（相手が答える）' }))];
    out.push(open.length === 0 ? '答えの無い頼み: 無し' : `答えの無い頼み: ${String(open.length)}`);
    for (const { l, who } of open) out.push(`- ${who} ${short(l.at)} 【${l.heading}】（id ${l.id}。答えは ${ANSWER_COMMAND[l.heading] ?? '?'}）${firstLine(l.text)}`);
    out.push(...undelivered(ctx, peer, true));
    out.push('直近（新しい順に 10 通）:');
    for (const l of all.slice(-10).reverse()) out.push(`- ${short(l.at)} ${mine.includes(l) ? '→' : '←'} ${laneLabel(l.heading)} 【${l.heading}】${l.escalated === true ? '［CEO に上げた］' : ''}${firstLine(l.text)}`);
    const since = now - COUNT_WINDOW_MS;
    const inWindow = all.filter(l => Date.parse(l.at) > since);
    const escalated = inWindow.filter(l => l.escalated === true).length;
    // 答えの無い頼みが 4 時間を越えた数（止めてあった間は、止めに当たった数に入るので数えない）。
    const longWait = open.filter(({ l }) => Date.parse(l.at) > since && now - Date.parse(l.at) > LONG_WAIT_MS && mark === undefined).length;
    // 止めの件は、止めた側の project の台帳に入る。こちらが止めた件と、相手が止めた件（相手の project の件で、こちらを名指す物）を合わせて数える。
    const me = ownName(ctx);
    const stops = readIncidents(ctx).filter(i => i.tags.includes(OTHER_TPM_TAG) && Date.parse(i.at) > since
      && ((i.project === projectName(ctx) && i.text.startsWith(`${peer.name} の TPM メンバーとの間で`)) || (i.project === peer.space && i.text.startsWith(`${me} の TPM メンバーとの間で`)))).length;
    out.push(`2 週の数え: 送り ${String(inWindow.length)} 通・CEO に上げた ${String(escalated)}・答えの無い頼みが 4 時間を越えた ${String(longWait)}・止めに当たった ${String(stops)}（台帳の tag ${OTHER_TPM_TAG}）`);
  }
  return out;
}

/** roster answer --from-director が組む答え（messages.ts の answer に渡す）。 */
export interface DirectorAnswer {
  text: string
  url: string
  replyTo: string
  fromDirector: string
}

/**
 * Director の【director-notify】から、CEO の答えを返す【answer】を組む（t-sgnw の plan-18 の 3 の 5。手で写さない）。
 * 知らせの返事の先の【ask-director】の relay から元の【ask-ceo】を引き、Key が合わなければ断る。知らせの本文の「」の外の組がちょうど 1 つでなければ断る。
 * 本文はその「」の中の字に「Director の知らせ <id> から」を添えた物、答えた確認は元の【ask-ceo】の確認のページ、返事の先は元の【ask-ceo】。
 */
export function directorAnswer(ctx: Context, key: string, id: string): DirectorAnswer {
  requireTpmSide(ctx, 'roster answer --from-director');
  const notice = peerAsksToUs(ctx).find(l => l.id === id);
  if (notice?.heading !== 'director-notify') throw new TpmError(`--from-director の ${id} は、上の project の TPM メンバー（Director）から来た【director-notify】ではありません。答えは送っていません`);
  const own = sentLog(ctx.state);
  const ask = notice.replyTo === undefined ? undefined : own.find(l => l.id === notice.replyTo);
  if (ask?.heading !== 'ask-director' || ask.relay === undefined) throw new TpmError(`【director-notify】${id} は、CEO への確認の取り次ぎ（roster ask director --relay）の【ask-director】への答えではありません。CEO の答えでなければ、roster answer の本文に書いてください。答えは送っていません`);
  const asked = own.find(l => l.id === ask.relay);
  if (asked?.heading !== 'ask-ceo') throw new TpmError(`取り次いだ【ask-ceo】${ask.relay} が、この project の送った記録にありません。答えは送っていません`);
  if (asked.key !== key) throw new TpmError(`【director-notify】${id} が答えた確認は ${asked.key} の物です（打った Key は ${key}）。Key を合わせて打ち直してください。答えは送っていません`);
  const quotes = outerQuotes(bodyOf(notice.text));
  const [quote] = quotes;
  if (quote === undefined || quotes.length > 1) throw new TpmError(`【director-notify】${id} の本文に、CEO の原文の「」が ${String(quotes.length)} つあります（ちょうど 1 つの時だけ写す）。Director に、原文を「」1 つに入れて送り直してもらうか、確かめて本文を書いてください（その時は --from-director を付けない）。答えは送っていません`);
  return { text: `「${quote}」（Director の知らせ ${id} から）`, url: askCeoUrl(asked), replyTo: asked.id, fromDirector: id };
}
