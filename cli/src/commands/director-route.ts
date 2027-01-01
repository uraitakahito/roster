// Director と部下の TPM メンバーの道（roster ask director・report director・instruct・director-route。t-pdu8 の C2-D を、t-wr54 の PR 3 で組織の中に作り直した）。
// 組織の状態の folder は 1 つなので、送りは組織の箱の、相手の名簿の行の受け手に置く（ほかのメンバーへの送りと同じ口）。宛先は名簿の行の Key と boss で決める:
// 部下の TPM メンバー（役 tpm）の上は boss の Director（役 director）で、Director は自分を boss に持つ部下の TPM メンバーへ送る。
// 4 つの見出し（【ask-director】【report-director】【instruct】【director-notify】）と頭の字で、指示・問い・答え・知らせを読み分ける。
// 2 人の間の送りを止めるのは、HUMAN の言葉の director-route off だけ（戻すのは on）。命令が数で止める決まり（1 時間 40 通・すぐ応えた往復 6 回）は外した（HUMAN の決め 12-26。t-4nec）。
import { chromePatrol } from './chrome-patrol.ts';
import { claudeStopped } from './claude-stopped.ts';
import { heavyNotices } from './heavy-notices.ts';
import { staleMail } from './stale-mail.ts';
import type { Context } from '../context.ts';
import { ENDED_FILE, type EndedLine } from '../mail.ts';
import { partyOf } from '../party.ts';
import { allRoles, HUMAN_BOSS, isAlive, readRole, requireRole, requireTpmSide, sweepsOrg, type RoleRecord } from '../roster.ts';
import { rowKeyOf, tpmRoleOf } from '../self.ts';
import { TpmError } from '../skill-sets.ts';
import { refuseOneway } from '../oneway-words.ts';
import { tidyMail } from './mail.ts';
import { assertRead, toDirectorRoute, wait, type RouteHeading, type Sent } from './messages.ts';
import { chooseCause, replyRoute } from './route.ts';
import { ceoField, currentValue, sentLog } from '../renamed.ts';

/** list が数える間（ミリ秒。2 週）。 */
const COUNT_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;

/** 命令が本文に足す照らしの行と見分けるため、本文に書かせない字（「照らし」の後ろに 4 字の内で「:」か「：」が続く物）。 */
const CHECK_WORDS = /照らし[^\s:：]{0,4}[:：]/u;

/** Director との道の見出し。 */
const ROUTE: ReadonlySet<string> = new Set(['ask-director', 'report-director', 'instruct', 'director-notify']);

/** 2 人の間の送りを止める印（HUMAN の言葉の off が立てる）。 */
interface OffMark {
  at: string
  /** human は HUMAN の言葉で止めた（前の値 ceo・pm も同じに読む）。前のバージョンの limit・streak（命令が数で止めた印）は、決まりを外したので読まない（offMark）。 */
  by: 'human'
  /** HUMAN の言葉。 */
  ceo?: string
}

/** 道の相手（名簿の TPM 側の行）。 */
interface Peer {
  record: RoleRecord & { address: string }
  /** 相手の名簿の Key（行に出す呼び名。相手がこちらを名指す時の名にもなる）。 */
  name: string
}

/** 自分の名簿の行（TPM 側の行だけが打てる）。 */
function selfRow(ctx: Context, command: string): RoleRecord {
  requireTpmSide(ctx, command);
  const key = rowKeyOf(ctx.env);
  if (tpmRoleOf(ctx.env) === undefined || key === undefined) throw new TpmError(`${command} は、名簿の TPM 側の行（Director か部下の TPM メンバー）が打ちます`);
  return requireRole(ctx, key);
}

/** 名簿の行を道の相手にする（名乗っていなければ止める）。 */
function peerOf(record: RoleRecord): Peer {
  if (record.address === undefined) throw new TpmError(`${record.key} の TPM メンバーが名乗っていません（名簿の行に宛先が無い）。名乗ってから送ってください。送っていません`);
  return { record: { ...record, address: record.address }, name: record.key };
}

/** 部下の TPM メンバーの上の Director（行の boss）。上の Director が無ければ断る（roster ask director・report director）。 */
function directorPeer(ctx: Context, self: RoleRecord, command: string): Peer {
  const boss = self.boss === undefined || self.boss === HUMAN_BOSS ? undefined : readRole(ctx, self.boss);
  if (self.role !== 'tpm' || boss?.role !== 'director') throw new TpmError(`${command} は、Director の下の TPM メンバー（行の boss が Director の行）だけが打てます。送っていません`);
  return peerOf(boss);
}

/** Director の下の TPM メンバー（roster instruct の宛先）。自分を boss に持つ役 tpm の行でなければ断る。 */
function subordinatePeer(ctx: Context, self: RoleRecord, key: string): Peer {
  if (self.role !== 'director') throw new TpmError('roster instruct は Director だけが打てます。送っていません');
  const row = readRole(ctx, key);
  if (row?.role !== 'tpm' || row.boss !== self.key) throw new TpmError(`${key} は、この Director の下の TPM メンバー（行の boss が ${self.key} の役 tpm の行）ではありません（部下は roster roles で見る）。送っていません`);
  return peerOf(row);
}

/** 時刻の順に並べる。 */
const byTime = (lines: Sent[]): Sent[] => [...lines].sort((a, b) => a.at.localeCompare(b.at));

/** 2 人の間で行き来した物（組織の log.jsonl の、Director との道の見出しで、送り手と受け手が 2 人の物）。 */
function exchanged(ctx: Context, me: string, peer: Peer): { mine: Sent[], theirs: Sent[] } {
  // HUMAN の答えの写し（copy）は往復でないので、list の数え・直近と、答えの組に入れない（review-8 の提案 2）。
  const lines = sentLog(ctx.state).filter(l => ROUTE.has(l.heading) && l.copy !== true);
  return {
    mine: lines.filter(l => l.sender?.key === me && l.recipient?.key === peer.name),
    theirs: lines.filter(l => l.sender?.key === peer.name && l.recipient?.key === me),
  };
}

/** 2 人の組の名（Key の順に並べた組。止めの印の file の名）。 */
const pairOf = (a: string, b: string): string => [a, b].sort().join('+').replaceAll(/[^A-Za-z0-9.+-]/g, '_');

/** 止めの印の file。 */
const offFile = (me: string, peer: Peer): string => `director-route/off-${pairOf(me, peer.name)}.jsonc`;

/**
 * 2 人の間の止めの印。HUMAN の言葉で止めた印だけを読む: 前のバージョンで命令が数で止めた印（by が limit・streak）は、
 * 決まりを外したので無い物と読む（file は消さない。t-4nec の review-1 の指摘 2）。
 */
function offMark(ctx: Context, me: string, peer: Peer): OffMark | undefined {
  const mark = ctx.state.read<{ at: string, by: string, ceo?: string }>(offFile(me, peer));
  if (mark === undefined || currentValue(mark.by) !== 'human') return undefined;
  return { ...ceoField(mark), by: 'human' };
}

/** 止めの訳の字。 */
const offWhy = (mark: OffMark): string => `${mark.at} に HUMAN の言葉で止めた: 「${mark.ceo ?? ''}」`;

/** 止めてあれば断る。 */
function assertOpen(ctx: Context, me: string, peer: Peer): void {
  const mark = offMark(ctx, me, peer);
  if (mark === undefined) return;
  throw new TpmError(`${peer.name} との間の送りは止めてあります（${offWhy(mark)}）。HUMAN に on を頼んでください（roster director-route list ${peer.name} で答えの無い頼みを見る）。送っていません`);
}

/** 本文に、命令の足す照らしの行と紛れる字があれば断る。 */
function assertBody(text: string): void {
  if (text.trim() === '') throw new TpmError('本文を書いてください。送っていません');
  if (CHECK_WORDS.test(text.normalize('NFKC').replaceAll(/[\s\u200B-\u200D\u2060\uFEFF]/gu, ''))) throw new TpmError('本文に「照らし」と「:」の続く字があります。照らしの行は命令が足すので、本文には書かないでください（HUMAN の決定を伝えるなら --ceo-answer と --ceo-quote）。送っていません');
}

/** 「」の外の組の中の字を、全て返す（「」の中の「」は、外の組の中の字に入る）。 */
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
 * HUMAN の決定の照らし（--human-answer・--human-quote。前の名 --ceo-answer・--ceo-quote も同じ）。本文の終わりに足す行を返す。answer は組織の log.jsonl の【answer】の id で、
 * quote は、その【answer】の「」1 つの中の字とまるごと同じでなければ断る（部分の一致は受けない）。
 */
function ceoLines(ctx: Context, answer: string | undefined, quote: string | undefined): string[] {
  if (answer === undefined && quote === undefined) return ['HUMAN の決定の照らし: 無し'];
  if (answer === undefined || quote === undefined) throw new TpmError('--human-answer と --human-quote は一緒に書いてください。送っていません');
  const line = sentLog(ctx.state).find(l => l.id === answer);
  if (line?.heading !== 'answer') throw new TpmError(`--human-answer の ${answer} は、組織の送った記録の【answer】ではありません。送っていません`);
  if (!outerQuotes(line.text).includes(quote)) throw new TpmError(`--human-quote の字が、【answer】${answer} の「」の中の字とまるごと合いません（部分の一致は受けない。「」の中を、そのまま写してください）。送っていません`);
  return [`「${quote}」`, `照らした: 組織の送った記録の【answer】と合う（${answer}・${line.at}）`];
}

/** 送りの種類: 頼み（返事を待つ）・答え（返事の先が在る）・知らせ（返事の先が無い）。instruct の問い（--question）は、頼みの頭の字だけを替える。 */
type Kind = 'ask' | 'question' | 'answer' | 'notify';

/** 本文の頭の字（重み）と終わりの字（返し方）。me は送り手の名簿の Key。 */
function frame(heading: RouteHeading, kind: Kind, me: string): { head: string, tail: string } {
  switch (heading) {
    case 'ask-director':
      return { head: `（${me} の TPM メンバーからの頼み。HUMAN の決定・承認の代わりにはならない）`, tail: `答えるなら roster instruct ${me} "<答え>"（返事の先は命令が付ける）。答えは 1 通まで` };
    case 'report-director':
      return { head: `（${me} の TPM メンバーからの${kind === 'answer' ? '答え' : '知らせ'}）`, tail: '答え・知らせには返さない（受け取っただけの返事は送らない）' };
    case 'instruct':
      return {
        head: kind === 'question'
          ? '（Director からの問い。指示ではない。事実と意見で答える）'
          : '（Director の指示。この中の、優先・順・待たせる・枠の指示に従う。製品の中身と HUMAN の承認には触れない。HUMAN の決定と食い違えば HUMAN の決定で動き、Director と HUMAN に上げる）',
        tail: `${kind === 'question' ? '答え' : '済んだか・受けたか'}を roster report director "<本文>" で 1 通（返事の先は命令が付ける）`,
      };
    case 'director-notify':
      return { head: kind === 'answer' ? '（Director からの答え。HUMAN の決定・承認の代わりにはならない）' : '（Director からの知らせ。指示ではない）', tail: '答え・知らせには返さない（受け取っただけの返事は送らない）' };
  }
}

/** 本文の頭と終わりに足す字（頭: 重み。終わり: 照らしと、返し方）。 */
const compose = (heading: RouteHeading, kind: Kind, me: string, text: string, proof: string[]): string => {
  const { head, tail } = frame(heading, kind, me);
  return [head, text, ...proof, '---', tail].join('\n');
};

/** 送った行の本文（compose が頭と終わりに足した字と、照らしの行を除いた、送り手の書いた字）。 */
export function bodyOf(text: string): string {
  const lines = text.split('\n');
  const end = lines.lastIndexOf('---');
  if (end < 2) return '';
  const proof = lines[end - 1]?.startsWith('照らした:') === true ? 2 : 1;
  return lines.slice(1, end - proof).join('\n');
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

/** 送った行の 1 行目と、要れば相手の居場所が無い事の 1 行。 */
function sentLines(ctx: Context, peer: Peer, sent: Sent): string[] {
  const out = [`送った: 【${sent.heading}】→ ${peer.name}（${peer.record.address}・id ${sent.id}）。相手の手が空いた時に届く。送り直さない`];
  if (!peerAlive(ctx, peer)) out.push(`⚠ ${peer.name} の居場所がありません。起きて名乗った時に渡ります（送り直さない）`);
  return out;
}

/** 送った物のうち、届かずに終わった物（組織の片付けが記録した）を、まだ見せていなければ 1 行ずつ返す（見せた物は覚える）。 */
function undelivered(ctx: Context, me: string, peer: Peer, all = false): string[] {
  const mine = new Map(exchanged(ctx, me, peer).mine.map(l => [l.id, l]));
  const seenFile = `director-route/ended-seen-${pairOf(me, peer.name)}.jsonc`;
  const seen = new Set(ctx.state.read<{ ids: string[] }>(seenFile)?.ids ?? []);
  const ended = ctx.state.lines<EndedLine>(ENDED_FILE).filter(l => mine.has(l.id) && (all || !seen.has(l.id)));
  if (ended.length === 0) return [];
  ctx.state.write(seenFile, { ids: [...new Set([...seen, ...ended.map(l => l.id)])] });
  return ended.map(l => `届かなかった: 【${mine.get(l.id)?.heading ?? '?'}】${mine.get(l.id)?.at ?? ''} に ${peer.name} へ送った物（id ${l.id}。${l.how === 'undeliverable' ? '渡し直しの上限を超えた' : '届かないまま期限で消えた'}）。要る中身なら、送り直す`);
}

/** 送る前に揃える物（どの命令でも同じ）。 */
async function prepare(ctx: Context, self: RoleRecord, peer: Peer, text: string): Promise<void> {
  assertBody(text);
  assertOpen(ctx, self.key, peer);
  // 組織の片付けは、組織の上の TPM 側の行だけがする（review-7 の指摘 5）。
  // 届かない頼みの見回りも、ここで見る（部下の TPM メンバーは自分の班の行だけ、Director は組織の全て。t-6294・台帳 #2708）。
  const once = [...(sweepsOrg(ctx) ? await tidyMail(ctx, { sweep: false }) : []), ...await staleMail(ctx, { sweep: false }), ...await chromePatrol(ctx, { sweep: false }), ...await claudeStopped(ctx, { sweep: false }), ...await heavyNotices(ctx, { sweep: false }), ...undelivered(ctx, self.key, peer)];
  if (once.length > 0) ctx.print(once);
  // 送る前の検査: 相手から来て、まだ渡っていない物で止まる。
  await assertRead(ctx, peer.name, peer.record.title);
}

/** 頼み・答え・知らせの見出しの組（上へ: 部下 → Director。下へ: Director → 部下）。 */
const LANES = { up: { ask: 'ask-director', notify: 'report-director' }, down: { ask: 'instruct', notify: 'director-notify' } } as const satisfies Record<string, { ask: RouteHeading, notify: RouteHeading }>;

/** 答え・知らせの見出し → 答える頼みの見出し。 */
const ANSWERS: Readonly<Record<string, RouteHeading>> = { 'report-director': 'instruct', 'director-notify': 'ask-director' };

/** 答えの行が指す頼みの id。 */
const answeredIds = (answerer: Sent[]): Set<string> => new Set(answerer.filter(l => Object.hasOwn(ANSWERS, l.heading)).flatMap(l => l.replyTo ?? []));

/** 本文の、重みの行の次の 1 行（問いの見出しに出す）。 */
const firstLine = (text: string): string => (text.split('\n')[1] ?? '').slice(0, 60);

/** ask director・instruct（--waiting-for 在り）の旗。 */
export interface RouteAskOptions {
  text: string
  waitingFor: string
  key?: string
  ceoAnswer?: string
  ceoQuote?: string
  /** 元の頼みの id（--for。route.ts）。 */
  for?: string
  /** 返事の要らない字の当たりを見ずに送る（--needs-reply。oneway-words.ts）。 */
  needsReply?: boolean
}

/** 頼み（返事を待つ）を送る。question は【instruct】の問い（頭の字だけを替える）。 */
async function sendAsk(ctx: Context, self: RoleRecord, peer: Peer, lane: keyof typeof LANES, options: RouteAskOptions & { question?: boolean }): Promise<string[]> {
  if (options.waitingFor.trim() === '') throw new TpmError('--waiting-for に、何を待つかを書いてください。送っていません');
  // 当てるのは書き手の欄だけ（--human-quote は HUMAN の言葉の写しなので当てない。t-9ncz の review-1 の指摘 3）。
  const checked = refuseOneway({ ...ONEWAY_ADVICE[lane], fields: [options.text, options.waitingFor], needsReply: options.needsReply });
  const proof = ceoLines(ctx, options.ceoAnswer, options.ceoQuote);
  const caused = chooseCause(ctx, options.for === undefined ? {} : { for: options.for });
  await prepare(ctx, self, peer, options.text);
  if (lane === 'down') assertAnsweredFirst(ctx, self.key, peer);
  const heading = LANES[lane].ask;
  const extra = caused.route === undefined ? {} : { route: caused.route };
  const sent = await toDirectorRoute(ctx, heading, options.key ?? self.key, self.title, peer.record.address, partyOf(peer.record), compose(heading, options.question === true ? 'question' : 'ask', self.key, options.text, proof), undefined, extra);
  return [...caused.lines, ...sentLines(ctx, peer, sent), ...checked, ...wait(ctx, 'tpm', `${peer.name}: ${options.waitingFor}`)];
}

/** 頼みの本文に返事の要らない字が在った時の、道ごとの待たない送り方（t-9ncz）。 */
const ONEWAY_ADVICE = {
  up: { command: 'roster ask director', heading: 'ask-director', advice: 'Director への知らせは roster report director "<本文>" --no-reply で送ってください（返事を待たない）。' },
  down: { command: 'roster instruct', heading: 'instruct', advice: '知らせは --waiting-for を外して送ってください（【director-notify】。返事を待たない）。' },
} as const satisfies Record<keyof typeof LANES, { command: string, heading: string, advice: string }>;

/** report director・instruct（--waiting-for 無し）の旗。 */
export interface RouteNotifyOptions {
  text: string
  replyTo?: string
  noReply?: boolean
  key?: string
  ceoAnswer?: string
  ceoQuote?: string
  /** 元の頼みの id（--for。route.ts）。 */
  for?: string
}

/** 返事の先を決める（名指した id は相手から来た、まだ答えていない頼みだけ。名指さず 1 つならそれ。2 つ以上なら止める。0 なら知らせ）。 */
function replyOf(ctx: Context, me: string, peer: Peer, heading: RouteHeading, options: RouteNotifyOptions): { replyTo?: string, note?: string, target?: Sent } {
  if (options.replyTo !== undefined && options.noReply === true) throw new TpmError('--reply-to と --no-reply は一緒に書けません。送っていません');
  if (options.noReply === true) return {};
  const ask = ANSWERS[heading];
  const { mine, theirs } = exchanged(ctx, me, peer);
  const answered = answeredIds(mine);
  if (options.replyTo !== undefined) {
    const id = options.replyTo;
    const target = theirs.find(l => l.id === id);
    if (target?.heading !== ask) throw new TpmError(`--reply-to の ${id} は、${peer.name} から来た【${ask ?? '?'}】ではありません（【${heading}】が答えるのは【${ask ?? '?'}】だけ）。送っていません`);
    if (answered.has(id)) throw new TpmError(`【${ask ?? '?'}】${id} には、もう答えています（答えは 1 通まで）。送っていません`);
    return { replyTo: id, target };
  }
  const open = theirs.filter(l => l.heading === ask && !answered.has(l.id));
  const [one] = open;
  if (one === undefined) return {};
  if (open.length > 1) {
    throw new TpmError([`${peer.name} から来て、まだ答えていない【${ask ?? '?'}】が ${String(open.length)} つあります。--reply-to <id> で名指すか、答えでなければ --no-reply を付けて打ち直してください。送っていません`, ...open.map(a => `- ${a.id}（${a.at}）${firstLine(a.text)}`)].join('\n'));
  }
  return { replyTo: one.id, target: one, note: `返事の先: ${peer.name} の【${one.heading}】${one.id}（${one.at}）` };
}

/** 答え・知らせ（返事は要らない）を送る。 */
async function sendNotify(ctx: Context, self: RoleRecord, peer: Peer, lane: keyof typeof LANES, options: RouteNotifyOptions): Promise<string[]> {
  const proof = ceoLines(ctx, options.ceoAnswer, options.ceoQuote);
  await prepare(ctx, self, peer, options.text);
  const heading = LANES[lane].notify;
  const reply = replyOf(ctx, self.key, peer, heading, options);
  const caused = chooseCause(ctx, options.for === undefined ? {} : { for: options.for });
  const route = caused.route ?? (reply.target === undefined ? undefined : replyRoute(reply.target));
  const extra = {
    ...(reply.replyTo === undefined ? { noReply: true as const } : {}),
    ...(route === undefined ? {} : { route }),
  };
  const kind = reply.replyTo === undefined ? 'notify' : 'answer';
  const sent = await toDirectorRoute(ctx, heading, options.key ?? self.key, self.title, peer.record.address, partyOf(peer.record), compose(heading, kind, self.key, options.text, proof), reply.replyTo, extra);
  return [...(reply.note === undefined ? [] : [reply.note]), ...caused.lines, ...sentLines(ctx, peer, sent)];
}

/** 【ask-director】部下の TPM メンバーが、上の Director（行の boss）へ、頼み・問いを送る（返事を待つ）。 */
export async function askDirector(ctx: Context, options: RouteAskOptions): Promise<string[]> {
  const command = 'roster ask director';
  const self = selfRow(ctx, command);
  return sendAsk(ctx, self, directorPeer(ctx, self, command), 'up', options);
}

/** 【report-director】部下の TPM メンバーが、上の Director へ、【instruct】への答え・知らせを送る（返事は要らない）。 */
export async function reportDirector(ctx: Context, options: RouteNotifyOptions): Promise<string[]> {
  const command = 'roster report director';
  const self = selfRow(ctx, command);
  return sendNotify(ctx, self, directorPeer(ctx, self, command), 'up', options);
}

/** roster instruct の旗。--waiting-for が在れば【instruct】（指示・問い。返事を待つ）、無ければ【director-notify】（答え・知らせ）。 */
export interface InstructOptions extends RouteNotifyOptions {
  waitingFor?: string
  /** 問い（指示ではない）。頭の字だけを替える。--waiting-for と一緒に書く。 */
  question?: boolean
  /** 返事の要らない字の当たりを見ずに送る（--needs-reply。--waiting-for と一緒に。oneway-words.ts）。 */
  needsReply?: boolean
}

/** Director が、下の TPM メンバー（Key で名指す）へ、指示・問い（【instruct】）か、答え・知らせ（【director-notify】）を送る。 */
export async function instruct(ctx: Context, key: string, options: InstructOptions): Promise<string[]> {
  const self = selfRow(ctx, 'roster instruct');
  const peer = subordinatePeer(ctx, self, key);
  const { waitingFor, question, needsReply, ...rest } = options;
  if (waitingFor === undefined) {
    if (question === true) throw new TpmError('--question は、答えを待つ問いの印です。--waiting-for と一緒に書いてください。送っていません');
    return sendNotify(ctx, self, peer, 'down', rest);
  }
  if (rest.replyTo !== undefined || rest.noReply === true) throw new TpmError('--waiting-for（返事を待つ指示・問い）と、--reply-to・--no-reply（答え・知らせ）は一緒に書けません。答えるなら --waiting-for を外してください。送っていません');
  return sendAsk(ctx, self, peer, 'down', { ...rest, waitingFor, ...(question === true ? { question: true } : {}), ...(needsReply === true ? { needsReply: true } : {}) });
}

/** 返事を待つ【instruct】の前に、相手から来た答えていない【ask-director】が在れば止める（問い返す時は、先に待たない instruct で答えてから問う）。 */
function assertAnsweredFirst(ctx: Context, me: string, peer: Peer): void {
  const { mine, theirs } = exchanged(ctx, me, peer);
  const answered = answeredIds(mine);
  const open = theirs.filter(l => l.heading === 'ask-director' && !answered.has(l.id));
  if (open.length === 0) return;
  throw new TpmError([`${peer.name} から来て、まだ答えていない【ask-director】が ${String(open.length)} つあります。問い返すなら、先に roster instruct ${peer.name} "<答え（問い返すこと）>"（--waiting-for 無し）で答えてから、--waiting-for の問いを送ってください。送っていません`, ...open.map(a => `- ${a.id}（${a.at}）${firstLine(a.text)}`)].join('\n'));
}

/** 道の相手: Director は名指した部下、部下の TPM メンバーは上の Director（名指せば、それと同じ時だけ）。 */
function routePeer(ctx: Context, self: RoleRecord, key: string | undefined, command: string): Peer {
  if (self.role === 'director') {
    if (key === undefined) throw new TpmError(`${command}: 部下の TPM メンバーの Key を名指してください`);
    return subordinatePeer(ctx, self, key);
  }
  const peer = directorPeer(ctx, self, command);
  if (key !== undefined && key !== peer.name) throw new TpmError(`${command}: ${key} は、この TPM メンバーの上の Director（${peer.name}）ではありません`);
  return peer;
}

/** 止める・戻す（HUMAN の言葉を添える。roster director-route on|off <Key>）。 */
export function directorRouteSwitch(ctx: Context, key: string, on: boolean, ceo: string): string[] {
  const command = `roster director-route ${on ? 'on' : 'off'}`;
  const self = selfRow(ctx, command);
  if (ceo.trim() === '') throw new TpmError('--human に、HUMAN の言葉を原文のまま書いてください');
  const peer = routePeer(ctx, self, key, command);
  const at = ctx.now().toISOString();
  ctx.state.append('director-route/switches.jsonl', { at, me: self.key, peer: peer.name, on, ceo });
  if (on) {
    const was = offMark(ctx, self.key, peer);
    ctx.state.remove(offFile(self.key, peer));
    return [was === undefined ? `${peer.name} との間の送りは、止めてありませんでした（そのまま）` : `${peer.name} との間の送りを戻しました（止めていた訳: ${offWhy(was)}）`];
  }
  ctx.state.write(offFile(self.key, peer), { at, by: 'human', ceo } satisfies OffMark);
  return [`${peer.name} との間の送りを、両向きとも止めました。戻すのは roster director-route on ${peer.name} --human "<HUMAN の言葉>"。箱に残った物は、今のまま渡ります`];
}

/** 時刻を `12-24 20:09Z` の形に。 */
const short = (at: string): string => `${at.slice(5, 16).replace('T', ' ')}Z`;

/**
 * 2 人の間のやりとりを出す: 止めの印・答えの無い頼み・届かなかった物・直近の 10 通・2 週の数え。
 * Director は、名指さなければ部下の TPM メンバーを全て出す。部下の TPM メンバーは上の Director を出す。
 */
export function directorRouteList(ctx: Context, key?: string): string[] {
  const command = 'roster director-route list';
  const self = selfRow(ctx, command);
  const peers = self.role === 'director' && key === undefined
    ? allRoles(ctx).filter(r => r.role === 'tpm' && r.boss === self.key && r.address !== undefined).map(peerOf)
    : [routePeer(ctx, self, key, command)];
  if (peers.length === 0) return ['名乗った部下の TPM メンバーは居ません'];
  const out: string[] = [];
  const now = ctx.now().getTime();
  for (const peer of peers) {
    const { mine, theirs } = exchanged(ctx, self.key, peer);
    const all = byTime([...mine, ...theirs]);
    const mark = offMark(ctx, self.key, peer);
    out.push(`## ${peer.name}（${peer.record.address}・${peer.record.role === 'director' ? '上の Director' : '部下の TPM メンバー'}）`);
    out.push(`送り: ${mark === undefined ? '通す' : `止めてある（${offWhy(mark)}）`}`);
    const unanswered = (asker: Sent[], answerer: Sent[]): Sent[] => {
      const answered = answeredIds(answerer);
      return asker.filter(l => Object.values(ANSWERS).includes(l.heading as RouteHeading) && !answered.has(l.id));
    };
    const open = [...unanswered(theirs, mine).map(l => ({ l, who: '相手から（こちらが答える）' })), ...unanswered(mine, theirs).map(l => ({ l, who: 'こちらから（相手が答える）' }))];
    out.push(open.length === 0 ? '答えの無い頼み: 無し' : `答えの無い頼み: ${String(open.length)}`);
    for (const { l, who } of open) out.push(`- ${who} ${short(l.at)} 【${l.heading}】（id ${l.id}）${firstLine(l.text)}`);
    out.push(...undelivered(ctx, self.key, peer, true));
    out.push('直近（新しい順に 10 通）:');
    for (const l of all.slice(-10).reverse()) out.push(`- ${short(l.at)} ${mine.includes(l) ? '→' : '←'} 【${l.heading}】${firstLine(l.text)}`);
    const since = now - COUNT_WINDOW_MS;
    out.push(`2 週の数え: 送り ${String(all.filter(l => Date.parse(l.at) > since).length)} 通`);
  }
  return out;
}
