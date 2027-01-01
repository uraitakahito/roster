// 決まりの命令の試験の足場: file の連携を使う project と、TPM メンバー・メンバーそれぞれの周りを作る。
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FILE_TYPES, type FileRecord } from '../src/commands/file.ts';
import type { PageRecord } from '../src/commands/page.ts';
import { artifactShelfClient, DEFAULT_PAGES_URL, messageRecordsClient } from '../src/commands/store.ts';
import { createContext, trackerOf, type Context } from '../src/context.ts';
import type { Exec, ExecOptions, ExecResult } from '../src/exec.ts';
import { nextHandler, type NextAnswer, type NextSeen } from './next-fake.ts';
import { reportDone } from '../src/commands/messages.ts';
import { hello } from '../src/commands/role-side.ts';
import { FileTransport } from '../src/transport/file.ts';
import type { Display, Runtime } from '../src/transport/types.ts';
import { selfParty } from '../src/party.ts';
import { recipientName, recordDelivered, type ProcInfo, type ProcRow, type Procs } from '../src/mail.ts';
import { isTpmRole } from '../src/protocol.ts';
import { allRoles, HUMAN_BOSS, writeRole, type RoleRecord } from '../src/roster.ts';
import { MemoryMailroom, MemoryPostOffice } from '../src/mailroom/memory.ts';
import type { Stored } from '../src/mailroom/types.ts';

/** 課題の概要の節（40 字以上）のある依頼書。world が置き場に置く。 */
export const BRIEF_HTML = '<h1>依頼書</h1><section id="summary"><h2>課題の概要</h2><p>試しの課題。メンバーが課題の中身を読めるようにし、TPM メンバーが相談に乗れるようにすることが求められている。</p></section>';
/** world が置き場に置く、概要の節のある依頼書の URL（どの world でも同じ）。 */
export const BRIEF = `${DEFAULT_PAGES_URL}/brief-1.html`;

export interface Call {
  cmd: string
  args: string[]
  options?: ExecOptions
}

/** 誤りの状態の数 → restJson1 の誤りの型（新しい API の決まり）。 */
const ERROR_TYPES: Readonly<Record<number, string>> = { 400: 'ValidationException', 403: 'Forbidden', 404: 'NotFound', 409: 'Conflict', 413: 'PayloadTooLarge', 415: 'UnsupportedMediaType', 500: 'InternalError', 503: 'Unavailable' };

/** 新しい API の誤りの答え。 */
const failed = (status: number, message: string, fieldList?: { path: string, message: string }[]): NextAnswer => ({ status, type: ERROR_TYPES[status] ?? 'InternalError', body: message, ...(fieldList === undefined ? {} : { fieldList }) });

/** 記録（PageRecord・FileRecord。欄は snake_case、n は数）を、新しい API の答えの形（欄は camelCase、n は字）にする。 */
const wire = (record: object): Record<string, unknown> =>
  Object.fromEntries(Object.entries(record).map(([k, v]) => [k.replaceAll(/_([a-z])/g, (_, c: string) => c.toUpperCase()), k === 'n' ? String(v) : v as unknown]));

/** 一覧の 1 頁（新しい API の maxResults・nextToken。nextToken は次の頭の位置の字）。 */
function pageOf<T>(rows: T[], q: URLSearchParams): { items: T[], nextToken?: string } {
  const from = Number(q.get('nextToken') ?? 0);
  const to = from + Number(q.get('maxResults') ?? 100);
  return { items: rows.slice(from, to), ...(to < rows.length ? { nextToken: String(to) } : {}) };
}

/** 偽の置き場が持つメッセージの記録（新しい API の答えの形のまま。時刻は UTC・ミリ秒までの字）。 */
export interface MessageRecord {
  project: string
  id: string
  key?: string
  heading: string
  from: string
  to: string
  text: string
  sentAt: string
  state: string
  deliveredAt?: string
  via?: string
  deliveries?: number
  replyTo?: string
  /** 宛先の project（pagetray 4.1.0 から。ほかの project の受け手へ送った物）。 */
  toProject?: string
  /** 道の欄（pagetray 4.2.0 から。roster の route.ts）。 */
  routeId?: string
  causeId?: string
  causeBy?: string
  relayedAt?: string
  /** 答えた時刻の見立て（message-records 5.1.0 の名。前の名 pmInputAt でも受ける）。 */
  ceoInputAt?: string
  createdAt: string
  updatedAt: string
  /** 送り手の付随する id（「送った側」の書き込みに付いていた時だけ）。 */
  sender?: { issuer: string, ref: string }
}

/** メッセージの状態の強さ（書き足しは、今より強い時だけ替える）。 */
const STATE_RANK: Readonly<Record<string, number>> = { waiting: 0, carried: 0, expired: 1, undeliverable: 1, delivered: 2 };

/** 道の 1 段（project・Key）に置ける字か。 */
const isSegment = (v: string): boolean => /^[A-Za-z0-9._-]{1,255}$/.test(v) && v !== '.' && v !== '..';
/** メッセージの id の形か。 */
const isMessageId = (v: string): boolean => /^[A-Za-z0-9._-]{1,128}$/.test(v);

/**
 * 偽の置き場: 生成した client が送る新しい API（restJson1）の要求と、本文を取る curl（GET /<project>/<Key>/…）を受け、本物（pagetray 1.1.0）と同じ決まりで答える。
 * 番号は種類ごとに今の最大＋1（消した番号も数える）、名指した番号が使われているか消した番号なら 409。消した URL は 410。本物との揃いは、CI のつなぎの段が見る。
 * file（/api/projects/<project>/keys/<Key>/files・/api/files）も同じ決まり。番号は名と拡張子ごと。world は client（{@link FakeStore.client}）を Context に差し込む。
 * メッセージの記録（PutMessage・ListMessages）は、初めての id は 201・もうある id は 200 の書き足し（状態は前へだけ進む）。
 */
export class FakeStore {
  /** 置かれたページ（置き場の中の path → 記録と本文）。 */
  pages = new Map<string, { record: PageRecord, body: Buffer }>();
  /** 消したページの path（番号は 2 度使わず、URL は 410）。 */
  removed = new Set<string>();
  /** true の間、つながらない（curl の exit 7。client は送れない）。 */
  down = false;
  /** 置く要求の答えを替える（置き場が断る時の試験）。message は誤りの訳。 */
  refuse: { code: number, message: string } | undefined;
  /** 置かれた file（置き場の中の path → 記録と中身）。 */
  files = new Map<string, { record: FileRecord, body: Buffer }>();
  /** 消した file の path。 */
  removedFiles = new Set<string>();
  /** 置けば、印を書く要求（SetReplyState・AddReviewMarks）に、この code で誤りを返す（置き場が誤りを返す時の試験）。 */
  markError: number | undefined;
  /** 置く要求（CreatePage・CreateFile）の引数（新しい API の名）。送った順。 */
  posts: URLSearchParams[] = [];
  /**
   * 受けた新しい API の要求（つながらない間の物も）。送った順。メッセージの記録を置く要求（PutMessage）は入れず、{@link FakeStore.messagePuts} に入れる
   * （送る命令のたびに、命令を待たせずに出るので、ページと file の要求の並びを見る試験に混ぜない）。
   */
  requests: NextSeen[] = [];
  /** 置かれたメッセージの記録（`<project>/<id>` → 記録。置いた順）。 */
  messages = new Map<string, MessageRecord>();
  /** 受けた、メッセージの記録を置く要求（PutMessage。つながらない間の物も）。送った順。 */
  messagePuts: NextSeen[] = [];
  /** 置けば、メッセージの記録を置く要求に、この code で誤りを返す（503 は、置き場が castlist に聞けない時）。 */
  messageError: number | undefined;
  /** true の間、メッセージの記録の操作を持たない（pagetray 1.0.2 までの置き場。知らない道の 404 を返す）。 */
  noMessages = false;
  /**
   * 送り手（sessionIssuer・sessionRef）を書いた置く要求に、castlist が何と答えたことにするか（artifact-shelf・message-records の「送り手」）。
   * known は登録のあるセッション（置く）、unregistered は登録が無い（400 の fieldList に /sessionRef）、unreachable は castlist に聞けない（503）。どちらも何も置かない。
   */
  sender: 'known' | 'unregistered' | 'unreachable' = 'known';

  /** 返事の状態を書いた回数（時刻をずらすため）。 */
  private replies = 0;
  /** メッセージの記録を置いた・書き足した回数（createdAt・updatedAt を、書くたびに 1 秒進めるため）。 */
  private messageWrites = 0;

  /** 生成した client に差し込む偽の HTTP の handler。 */
  private readonly handler = nextHandler(seen => this.answer(seen)).handler;

  /** この置き場に送る、生成した message-records の client（Context の clients.messageRecords。メッセージの記録）。偽の置き場は、ページと file とメッセージの記録を 1 つで持つ。 */
  client = (url: string): ReturnType<typeof messageRecordsClient> => messageRecordsClient(url, this.handler);
  /** この置き場に送る、生成した artifact-shelf の client（Context の clients.artifactShelf。ページと file）。 */
  shelfClient = (url: string): ReturnType<typeof artifactShelfClient> => artifactShelfClient(url, this.handler);

  /** 新しい API の要求に答える。知らない道は undefined（型の無い 404 でなく、偽の handler の UnknownOperationException）。 */
  private answer(seen: NextSeen): NextAnswer | undefined {
    const message = /^\/api\/projects\/([^/]+)\/messages\/([^/]+)$/.exec(seen.path)?.slice(1).map(decodeURIComponent);
    const putsMessage = seen.method === 'PUT' && message !== undefined;
    (putsMessage ? this.messagePuts : this.requests).push(seen);
    if (this.down) return { throws: Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:8801'), { code: 'ECONNREFUSED' }) };
    const q = new URLSearchParams(Object.entries(seen.query).flatMap(([k, v]) => typeof v === 'string' ? [[k, v]] : []));
    const at = (re: RegExp): string[] | undefined => re.exec(seen.path)?.slice(1).map(decodeURIComponent);
    const page = at(/^\/api\/projects\/([^/]+)\/keys\/([^/]+)\/kinds\/([^/]+)\/pages\/([^/]+)\/(reply|review)$/);
    const pages = at(/^\/api\/projects\/([^/]+)\/keys\/([^/]+)\/kinds\/([^/]+)\/pages$/);
    const files = at(/^\/api\/projects\/([^/]+)\/keys\/([^/]+)\/files$/);
    if (seen.method === 'POST' && pages !== undefined) return this.createPage(seen, q, pages);
    if (seen.method === 'POST' && files !== undefined) return this.createFile(seen, q, files);
    if (page !== undefined && ((seen.method === 'PUT' && page[4] === 'reply') || (seen.method === 'POST' && page[4] === 'review'))) {
      if (this.markError !== undefined) return failed(this.markError, '置き場の中の誤り');
      const found = this.pages.get(`/${page[0]}/${page[1]}/${page[2]}-${page[3]}.html`);
      if (found === undefined) return failed(404, 'そのページは無い');
      return page[4] === 'reply' ? this.setReply(found.record, seen.body ?? {}) : this.addMarks(found.record, seen.body ?? {});
    }
    if (seen.path === '/api/pages' && seen.method === 'GET') return this.listPages(q);
    if (seen.path === '/api/pages' && seen.method === 'DELETE') return this.deletePages(q);
    if (seen.path === '/api/files' && seen.method === 'GET') return this.listFiles(q);
    if (seen.path === '/api/files' && seen.method === 'DELETE') return this.deleteFiles(q);
    if (this.noMessages) return undefined;
    if (putsMessage) return this.putMessage(q, message, seen.body ?? {});
    if (seen.path === '/api/messages' && seen.method === 'GET') return this.listMessages(q);
    return undefined;
  }

  /**
   * PutMessage（本文は記録の欄）。初めての id は作る（201）。もうある id は書き足す（200）: 状態は強い時だけ替え、deliveries は大きい方、
   * deliveredAt は初めの時刻、via は状態を替えた時か今が空の時だけ。key・heading・from・to・text・sentAt・replyTo は初めの値を保つ（形は書き足す時も見る）。toProject は、まだ空なら入れる。
   * 送り手は「送った側」の書き込み（waiting・carried）の物だけを castlist に聞いて残す（もう入っていれば替えない）。
   */
  private putMessage(q: URLSearchParams, [project = '', id = '']: string[], body: Record<string, unknown>): NextAnswer {
    if (this.messageError !== undefined) return failed(this.messageError, this.messageError === 503 ? 'castlist に送り手を聞けない' : '置き場の中の誤り');
    const text = (name: string): string | undefined => typeof body[name] === 'string' ? body[name] : undefined;
    // 時刻は UTC・ミリ秒まで（細かい時刻は 400）。
    const time = (name: string): string | undefined => /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,3})?Z$/.test(text(name) ?? '') && !Number.isNaN(Date.parse(text(name) ?? '')) ? new Date(text(name) ?? '').toISOString() : undefined;
    const bad = (path: string): NextAnswer => failed(400, '引数が決まりに合わない', [{ path, message: '決まりに合わない' }]);
    const [key, heading, from, to, content, state, via, replyTo, toProject, routeId, causeId, causeBy] = ['key', 'heading', 'from', 'to', 'text', 'state', 'via', 'replyTo', 'toProject', 'routeId', 'causeId', 'causeBy'].map(text);
    const sentAt = time('sentAt');
    const deliveries = typeof body.deliveries === 'number' ? body.deliveries : undefined;
    const length = (v: string): number => [...v].length;
    if (!isSegment(project) || project === 'api') return bad('/project');
    if (!isMessageId(id) || id === '.' || id === '..') return bad('/id');
    if (key !== undefined && !isSegment(key)) return bad('/key');
    if (heading === undefined || !/^[a-z][a-z0-9-]{0,31}$/.test(heading)) return bad('/heading');
    if (from === undefined || length(from) < 1 || length(from) > 200) return bad('/from');
    if (to === undefined || length(to) < 1 || length(to) > 200) return bad('/to');
    if (content === undefined || length(content) < 1 || length(content) > 8000) return bad('/text');
    if (sentAt === undefined) return bad('/sentAt');
    if (state === undefined || !Object.hasOwn(STATE_RANK, state)) return bad('/state');
    if (body.deliveredAt !== undefined && time('deliveredAt') === undefined) return bad('/deliveredAt');
    if (via !== undefined && !/^[a-z][a-z0-9-]{0,31}$/.test(via)) return bad('/via');
    if (body.deliveries !== undefined && (deliveries === undefined || !Number.isInteger(deliveries) || deliveries < 1)) return bad('/deliveries');
    if (replyTo !== undefined && !isMessageId(replyTo)) return bad('/replyTo');
    if (toProject !== undefined && !isSegment(toProject)) return bad('/toProject');
    if (routeId !== undefined && !isMessageId(routeId)) return bad('/routeId');
    if (causeId !== undefined && !isMessageId(causeId)) return bad('/causeId');
    if (causeBy !== undefined && !/^(opened|reply|named|picked|outside)$/.test(causeBy)) return bad('/causeBy');
    if (body.relayedAt !== undefined && time('relayedAt') === undefined) return bad('/relayedAt');
    for (const name of ['ceoInputAt', 'pmInputAt'] as const) if (body[name] !== undefined && time(name) === undefined) return bad(`/${name}`);
    const [relayedAt, ceoInputAt] = [time('relayedAt'), time('ceoInputAt') ?? time('pmInputAt')];
    if (causeBy === 'outside' && (routeId !== undefined || causeId !== undefined)) return failed(400, 'causeBy が outside の時は、routeId と causeId を置けない', [{ path: '/causeBy', message: 'route-outside' }]);
    // 送り手は「送った側」の書き込みだけ castlist に聞く。ほかは、組（片方だけは 400）だけを見る。
    const sending = STATE_RANK[state] === 0;
    if (q.has('sessionIssuer') !== q.has('sessionRef')) return failed(400, 'sessionIssuer と sessionRef は両方書くか、両方書かない', [{ path: '/sessionIssuer', message: '両方書くか、両方書かない' }]);
    const refusal = sending ? this.senderRefusal(q) : undefined;
    if (refusal !== undefined) return refusal;
    const sender = sending && q.has('sessionRef') ? { issuer: q.get('sessionIssuer') ?? '', ref: q.get('sessionRef') ?? '' } : undefined;
    const deliveredAt = time('deliveredAt');
    const now = new Date(Date.parse('2026-11-20T14:00:00.000Z') + (this.messageWrites += 1) * 1000).toISOString();
    const name = `${project}/${id}`;
    const had = this.messages.get(name);
    if (had === undefined) {
      const record: MessageRecord = {
        project,
        id,
        ...(key === undefined ? {} : { key }),
        heading,
        from,
        to,
        text: content,
        sentAt,
        state,
        ...(deliveredAt === undefined ? {} : { deliveredAt }),
        ...(via === undefined ? {} : { via }),
        ...(deliveries === undefined ? {} : { deliveries }),
        ...(replyTo === undefined ? {} : { replyTo }),
        ...(toProject === undefined ? {} : { toProject }),
        ...(routeId === undefined ? {} : { routeId }),
        ...(causeId === undefined ? {} : { causeId }),
        ...(causeBy === undefined ? {} : { causeBy }),
        ...(relayedAt === undefined ? {} : { relayedAt }),
        ...(ceoInputAt === undefined ? {} : { ceoInputAt }),
        createdAt: now,
        updatedAt: now,
        ...(sender === undefined ? {} : { sender }),
      };
      this.messages.set(name, record);
      return { status: 201, body: record };
    }
    const stronger = (STATE_RANK[state] ?? 0) > (STATE_RANK[had.state] ?? 0);
    if (stronger) had.state = state;
    if (via !== undefined && (stronger || had.via === undefined)) had.via = via;
    if (deliveries !== undefined) had.deliveries = Math.max(had.deliveries ?? 0, deliveries);
    if (deliveredAt !== undefined) had.deliveredAt ??= deliveredAt;
    if (sender !== undefined) had.sender ??= sender;
    if (toProject !== undefined) had.toProject ??= toProject;
    // 道の欄も、まだ空なら入れる（初めの値が勝つ）。合わせた記録が「outside なのに道の id を持つ」なら断る（pagetray 4.2.0 の route_fits）。
    const merged = { routeId: had.routeId ?? routeId, causeId: had.causeId ?? causeId, causeBy: had.causeBy ?? causeBy };
    if (merged.causeBy === 'outside' && (merged.routeId !== undefined || merged.causeId !== undefined)) return failed(400, 'causeBy が outside の時は、routeId と causeId を置けない', [{ path: '/causeBy', message: 'route-outside' }]);
    if (routeId !== undefined) had.routeId ??= routeId;
    if (causeId !== undefined) had.causeId ??= causeId;
    if (causeBy !== undefined) had.causeBy ??= causeBy;
    if (relayedAt !== undefined) had.relayedAt ??= relayedAt;
    if (ceoInputAt !== undefined) had.ceoInputAt ??= ceoInputAt;
    had.updatedAt = now;
    return { status: 200, body: had };
  }

  /** ListMessages（送った時刻の新しい順が既定。同じ時刻は置いた順で、新しい順なら後に置いた物が先）。 */
  private listMessages(q: URLSearchParams): NextAnswer {
    const word = (q.get('q') ?? '').trim();
    const found = [...this.messages.values()].map((r, i) => ({ r, i }))
      .filter(({ r }) => (['project', 'key', 'to', 'from', 'state', 'heading', 'routeId'] as const).every(f => !q.has(f) || q.get(f) === r[f]))
      .filter(({ r }) => word === '' || [r.text, r.from, r.to].some(v => v.includes(word)))
      .sort((a, b) => (q.get('sort') === 'sentAt' ? 1 : -1) * (a.r.sentAt.localeCompare(b.r.sentAt) || a.i - b.i))
      .map(({ r }) => r);
    const { items, nextToken } = pageOf(found, q);
    return { status: 200, body: { messages: items, ...(nextToken === undefined ? {} : { nextToken }) } };
  }

  /** 置く要求の送り手を見る。置いてよければ undefined、断るなら誤りの答え。片方だけ書いた時は 400（castlist には聞かない）。 */
  private senderRefusal(q: URLSearchParams): NextAnswer | undefined {
    if (q.has('sessionIssuer') !== q.has('sessionRef')) return failed(400, 'sessionIssuer と sessionRef は両方書くか、両方書かない', [{ path: '/sessionIssuer', message: '両方書くか、両方書かない' }]);
    if (!q.has('sessionRef') || this.sender === 'known') return undefined;
    return this.sender === 'unregistered'
      ? failed(400, 'castlist に登録の無い送り手', [{ path: '/sessionRef', message: 'castlist に登録の無い送り手' }])
      : failed(503, 'castlist に送り手を聞けない');
  }

  /** 置いた時刻（名指しが無ければ、置いた数でずらした時刻）。 */
  private static createdAt(q: URLSearchParams, fallback: string): string {
    const given = q.get('createdAt');
    return given === null ? fallback : new Date(given).toISOString();
  }

  /** CreatePage。 */
  private createPage(seen: NextSeen, q: URLSearchParams, [project = '', key = '', kind = '']: string[]): NextAnswer {
    this.posts.push(q);
    if (this.refuse !== undefined) return failed(this.refuse.code, this.refuse.message);
    const refusal = this.senderRefusal(q);
    if (refusal !== undefined) return refusal;
    const body = seen.bytes ?? Buffer.alloc(0);
    const prefix = `/${project}/${key}/${kind}-`;
    const taken = [...this.pages.keys(), ...this.removed].filter(p => p.startsWith(prefix) && /^\d+\.html$/.test(p.slice(prefix.length))).map(p => Number.parseInt(p.slice(prefix.length), 10));
    const n = Number(q.get('n') ?? Math.max(0, ...taken) + 1);
    if (taken.includes(n)) return failed(409, 'その番号は、もう使われている');
    const record: PageRecord = {
      project,
      key,
      kind,
      n,
      title: /<title>(.*?)<\/title>/.exec(body.toString())?.[1] ?? '',
      role: q.get('role') ?? '',
      workspace: q.get('workspace') ?? '',
      created_at: FakeStore.createdAt(q, `2026-11-20T12:00:${String(this.pages.size).padStart(2, '0')}.000Z`),
      size: body.length,
      path: `/${project}/${key}/${kind}-${n}.html`,
    };
    this.pages.set(record.path, { record, body });
    const url = `${seen.origin ?? ''}${record.path}`;
    return { status: 201, body: { ...wire(record), url }, headers: { location: url } };
  }

  /** CreateFile。 */
  private createFile(seen: NextSeen, q: URLSearchParams, [project = '', key = '']: string[]): NextAnswer {
    this.posts.push(q);
    if (this.refuse !== undefined) return failed(this.refuse.code, this.refuse.message);
    const body = seen.bytes ?? Buffer.alloc(0);
    const [stem = '', ext = ''] = (q.get('name') ?? '').split('.');
    if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(stem) || body.length === 0) return failed(400, '引数が決まりに合わない', [{ path: '/name', message: '決まりに合わない' }]);
    const type = seen.headers['content-type'] ?? '';
    // 縮めた物（artifact-shelf 2.3.0 の shrunk=true）: 名が png・jpg で、Content-Type が image/webp、中身の頭が WebP の物だけを受ける。
    const shrunk = q.get('shrunk') === 'true';
    const originals = ['originalSize', 'originalSha256', 'originalType'].filter(name => q.has(name));
    if (!shrunk && originals.length > 0) return failed(400, 'originalSize・originalSha256・originalType は shrunk=true の時だけ書く');
    if (shrunk) {
      const webp = body.toString('latin1', 0, 4) === 'RIFF' && body.toString('latin1', 8, 12) === 'WEBP';
      if (!['png', 'jpg', 'jpeg'].includes(ext) || type.split(';')[0] !== 'image/webp' || !webp) return failed(415, '受けない種類');
    }
    else if (!Object.hasOwn(FILE_TYPES, ext) || type.split(';')[0] !== FILE_TYPES[ext]?.split(';')[0]) return failed(415, '受けない種類');
    // castlist には、ほかの決まり（400・415）を見終えてから聞く。
    const refusal = this.senderRefusal(q);
    if (refusal !== undefined) return refusal;
    const prefix = `/${project}/${key}/files/${stem}-`;
    const taken = [...this.files.keys(), ...this.removedFiles].filter(p => p.startsWith(prefix) && p.endsWith(`.${ext}`) && /^\d+$/.test(p.slice(prefix.length, -ext.length - 1)))
      .map(p => Number.parseInt(p.slice(prefix.length), 10));
    const n = Number(q.get('n') ?? Math.max(0, ...taken) + 1);
    if (taken.includes(n)) return failed(409, 'その番号は、もう使われている');
    const record: FileRecord = {
      project,
      key,
      name: stem,
      ext,
      n,
      type: shrunk ? 'image/webp' : FILE_TYPES[ext] ?? '',
      size: body.length,
      sha256: '0'.repeat(64),
      role: q.get('role') ?? '',
      workspace: q.get('workspace') ?? '',
      created_at: FakeStore.createdAt(q, `2026-11-20T13:00:${String(this.files.size).padStart(2, '0')}.000Z`),
      path: `/${project}/${key}/files/${stem}-${n}.${ext}`,
      // 置き場は、縮めた物の shrunkAt を置いた時刻にする。
      ...shrunk ? { shrunk_at: '2026-11-20T13:30:00.000Z' } : {},
    };
    this.files.set(record.path, { record, body });
    const url = `${seen.origin ?? ''}${record.path}`;
    return { status: 201, body: { ...wire(record), url }, headers: { location: url } };
  }

  /** SetReplyState（本文は state と on）。 */
  private setReply(r: PageRecord, body: Record<string, unknown>): NextAnswer {
    const now = `2026-11-20T13:00:${String(this.replies += 1).padStart(2, '0')}.000Z`;
    const on = typeof body.on === 'string' ? body.on : 'pm';
    const nowOn = r.waits_on ?? 'pm';
    if (body.state === 'waiting') {
      // 今ほかの相手を待っていれば、待ちを移さない。
      if (r.asked_at !== undefined && r.answered_at === undefined && on !== nowOn) return failed(409, 'そのページは、on の相手の返事を待っていない（何も替えていない）');
      if (r.asked_at === undefined || r.answered_at !== undefined) r.asked_at = now;
      delete r.answered_at;
      if (on === 'pm') delete r.waits_on;
      else r.waits_on = on;
    }
    else if (body.state === 'answered') {
      if (on !== nowOn || (on !== 'pm' && r.asked_at === undefined)) return failed(409, 'そのページは、on の相手の返事を待っていない（何も替えていない）');
      r.asked_at ??= now;
      r.answered_at ??= now;
    }
    else {
      return failed(400, 'state は waiting か answered', [{ path: '/state', message: 'waiting か answered' }]);
    }
    return { status: 200, body: wire(r) };
  }

  /** AddReviewMarks（本文は verdict と targets）。 */
  private addMarks(r: PageRecord, body: Record<string, unknown>): NextAnswer {
    const verdict = typeof body.verdict === 'string' ? body.verdict : undefined;
    const given = Array.isArray(body.targets) ? body.targets.map(String) : [];
    if (verdict !== undefined && r.kind !== 'review') return failed(400, '判定を書けるのは、kind が review のページだけ', [{ path: '/verdict', message: 'kind が review のページだけ' }]);
    if (given.some(t => !t.startsWith('/') && !t.startsWith('https://'))) return failed(400, 'targets は、置き場のページの path か https の URL', [{ path: '/targets', message: 'path か https の URL' }]);
    if (verdict !== undefined) r.verdict = verdict;
    const targets = [...(r.targets ?? []), ...given];
    if (targets.length > 0) r.targets = [...new Set(targets)];
    return { status: 200, body: wire(r) };
  }

  /** ListPages（reply は on の相手の分だけ。on が無ければ HUMAN の分）。 */
  private listPages(q: URLSearchParams): NextAnswer {
    const found = [...this.pages.values()].map(p => p.record)
      .filter(r => (['project', 'key', 'kind', 'role', 'workspace'] as const).every(f => !q.has(f) || q.get(f) === r[f]))
      .filter(r => !q.has('q') || r.title.includes(q.get('q') ?? ''))
      .filter(r => !q.has('reply') || (q.get('reply') === 'answered' ? r.answered_at !== undefined : r.asked_at !== undefined && r.answered_at === undefined))
      .filter(r => !q.has('reply') || (r.waits_on ?? 'pm') === (q.get('on') ?? 'pm'))
      .sort((a, b) => (q.get('sort') === 'createdAt' ? 1 : -1) * a.created_at.localeCompare(b.created_at));
    const { items, nextToken } = pageOf(found, q);
    return { status: 200, body: { pages: items.map(wire), ...(nextToken === undefined ? {} : { nextToken }) } };
  }

  /** ListFiles。 */
  private listFiles(q: URLSearchParams): NextAnswer {
    const found = [...this.files.values()].map(f => f.record)
      .filter(r => (['project', 'key', 'role', 'workspace'] as const).every(f => !q.has(f) || q.get(f) === r[f]))
      .filter(r => !q.has('q') || `${r.name}.${r.ext}`.includes(q.get('q') ?? ''))
      .sort((a, b) => (q.get('sort') === 'createdAt' ? 1 : -1) * a.created_at.localeCompare(b.created_at));
    const { items, nextToken } = pageOf(found, q);
    return { status: 200, body: { files: items.map(wire), ...(nextToken === undefined ? {} : { nextToken }) } };
  }

  /** DeletePages（project と、key・kind・n）。 */
  private deletePages(q: URLSearchParams): NextAnswer {
    const gone = [...this.pages.values()].map(p => p.record)
      .filter(r => r.project === q.get('project') && (['key', 'kind', 'n'] as const).every(f => !q.has(f) || q.get(f) === String(r[f])))
      .map(r => r.path);
    for (const path of gone) {
      this.pages.delete(path);
      this.removed.add(path);
    }
    return { status: 200, body: { removed: gone } };
  }

  /** DeleteFiles（project と、key・name・n）。 */
  private deleteFiles(q: URLSearchParams): NextAnswer {
    const gone = [...this.files.values()].map(f => f.record)
      .filter(r => r.project === q.get('project') && (!q.has('key') || q.get('key') === r.key)
        && (!q.has('name') || q.get('name') === `${r.name}.${r.ext}`) && (!q.has('n') || q.get('n') === String(r.n)))
      .map(r => r.path);
    for (const path of gone) {
      this.files.delete(path);
      this.removedFiles.add(path);
    }
    return { status: 200, body: { removed: gone } };
  }

  /** 本文を取る curl（`-w %{http_code} -o <file> <URL>`）に答える。本文は -o の file に書き、stdout は HTTP の code。 */
  curl(args: string[]): ExecResult {
    if (this.down) return { status: 7, stdout: '000', stderr: 'curl: (7) Failed to connect' };
    const path = decodeURIComponent(new URL(args.at(-1) ?? '').pathname);
    const out = args[args.indexOf('-o') + 1] ?? '';
    const reply = (code: number, body: Buffer | string): ExecResult => {
      writeFileSync(out, body);
      return { status: 0, stdout: String(code), stderr: '' };
    };
    if (this.removed.has(path)) return reply(410, '{"error":"そのページは消した（2026-11-21T00:00:00.000Z）"}');
    if (this.removedFiles.has(path)) return reply(410, '{"error":"その file は消した"}');
    const found = this.pages.get(path) ?? this.files.get(path);
    return found === undefined ? reply(404, '{"error":"そのページは無い"}') : reply(200, found.body);
  }
}

/** main で動いた workflow の回（gh run list の 1 行）。 */
export const mainRun = (workflowName: string, status: string, conclusion: string, createdAt = '2020-01-01T00:00:10Z', event = 'push'): Record<string, string> => ({ workflowName, status, conclusion, event, createdAt, url: `https://github.com/o/r/actions/runs/${workflowName}` });
/** world の既定の、main の workflow の回（全て通った 2 つ）。 */
export const MAIN_RUNS_PASSED = [mainRun('test', 'completed', 'success'), mainRun('docs', 'completed', 'success')];
/** 既定の回の時に、【merged】【doc-fix】の本文に命令が足す字。 */
export const MAIN_PASSED = '／main: workflow 2 つ通った';
/** レビューの頼みが無い PR の【merged】【doc-fix】の本文に、命令が足す字。 */
export const REVIEW_NONE = '／レビュー: 記録無し';

export interface World {
  project: string
  /** 外の命令（acli・gh）が打たれた記録。 */
  calls: Call[]
  /** TPM メンバーの周り。 */
  tpm: Context
  /** key のメンバーの周り（address は居場所の宛先。env は、足す環境変数: Codex CLI の中の印など）。 */
  role: (key: string, address: string, env?: NodeJS.ProcessEnv) => Context
  /** file の連携（居場所の見た目・起こす命令を読む）。 */
  wire: FileTransport
  /** 偽の置き場（roster page …・roster file … と、roster assign の課題の写しが使う。API は生成した client で、本文は curl で受ける）。 */
  store: FakeStore
  /** 偽の local-issues（どの周りも、これ 1 つを見る。roster key・道具 local・roster close が使う。t-ga44）。 */
  localIssues: FakeLocalIssues
  /** 置き場に頼んだ物（API の要求は `<method> <path>`、本文を取る curl は `GET <URL>`）。置き場に頼む前に止まるかを見る。 */
  asked: () => string[]
  /** sleep で待った回数。 */
  slept: () => number
  /** PR の URL → `gh pr view` が返す state（無い URL は MERGED）。値が undefined の URL は、gh が読めない（exit 1）。 */
  prs: Map<string, string | undefined>
  /** PR の URL → `gh pr view` が state のほかに返す欄（headRefOid・isDraft など）。無い URL は足さない。 */
  prFields: Map<string, Record<string, unknown>>
  /** `gh run list`（merge の commit で main に動いた workflow）が返す回。list が undefined なら、gh が読めない（exit 1）。mergedAt は、`gh pr view` が返す merge の時刻（無ければ、ずっと前）。error は、読めない時の stderr（無ければ 502）。 */
  mainRuns: { list: unknown[] | undefined, mergedAt?: string, error?: string }
  /** 外の命令の答えを替える（`<命令> <引数…>` の字 → 答え）。無い命令は今までどおり exit 0・`{}`。 */
  answers: Map<string, ExecResult>
  /** folder の path → `git remote get-url origin` が返す URL（文書の食い違いの扱いを決める時に読む。無い folder は origin が無い。t-z82k）。 */
  origins: Map<string, string>
  /** 試験用の配りの口の、預かる側（NATS の server に当たる）。どの周りの口も、これ 1 つを見る（周りごとに別の口＝別の process）。 */
  office: MemoryPostOffice
  /** 偽の process（pid → 始まった時刻の字と、親・命令）。居る process だけを入れる。 */
  procs: FakeProcs
  /** 命令の結果に、返す行のほかに出た字（Context の print）。 */
  printed: string[]
  /** 時を ms 進める（周りの now と、配りの口の時計）。 */
  pass: (ms: number) => void
  /**
   * その受け手宛てに置かれた物（古い順。もう渡った物も入る）。to は、配りの受け手の名（TPM メンバーは tpm、メンバーは Key）か、
   * 居場所の宛先（file:tpm・file:1。名簿から、その居場所のメンバーの受け手の名を引く）。hold・release の to も同じ。
   */
  posted: (to: string) => Stored[]
  /** その受け手を「手を動かしている」にする。これより後に置かれた物は、release まで配りの口に残る（メンバーの hook が渡さない）。 */
  hold: (to: string) => void
  /** hold をやめ、残っていた物を、受け手が hook で受け取った事にする。at は渡した時刻（無ければ今）。 */
  release: (to: string, at?: string) => Promise<void>
  /** 命令を通さずに、その受け手宛ての 1 通を配りの口に置く（from は送り手の題）。置いた id を返す。 */
  send: (to: string, from: string, text: string) => Promise<{ id: string }>
}

/** world に渡す、試験用のメンバーの動き。 */
export interface WorldOptions {
  /**
   * 置かれたメッセージを、受け手のメンバーの hook がすぐ渡した事にするか（既定は true）: 渡した記録（delivered.jsonl）に wake と残し、箱から外す。
   * hold した受け手の分は、release まで箱に残る。false なら、どの受け手の分も箱に残る（渡すのは、試験が hook の命令を呼んだ時だけ）。
   */
  handOver?: boolean
  /** project の folder の名（既定は project）。2 つの project の試験（TPM メンバーどうしの送り）で、送り手の題を分ける。 */
  name?: string
  /** 状態の folder を並べる folder（$XDG_STATE_HOME。既定は一時の folder の state）。2 つの project の試験で、状態の folder を隣どうしにする。 */
  stateHome?: string
}

/** 偽の process の表。alive に入れた pid だけが居る。stopped は、止める合図を送った pid。 */
export class FakeProcs implements Procs {
  self = 4242;
  alive = new Map<number, { started: string } & ProcInfo>();
  stopped: number[] = [];

  /** process を足す（始まった時刻の字は、pid から作る）。 */
  add(pid: number, ppid = 1, command = 'node'): void {
    this.alive.set(pid, { started: `started-${pid}`, ppid, command });
  }

  startedAt(pid: number): string | undefined {
    return this.alive.get(pid)?.started;
  }

  info(pid: number): ProcInfo | undefined {
    const p = this.alive.get(pid);
    return p === undefined ? undefined : { ppid: p.ppid, command: p.command };
  }

  stop(pid: number): void {
    this.stopped.push(pid);
    this.alive.delete(pid);
  }

  /** list() が返す process の並び（roster push の待ちの試験が入れる。既定は空で、push は待たない。undefined は ps が読めない）。 */
  listed: ProcRow[] | undefined = [];

  list(): ProcRow[] | undefined {
    return this.listed;
  }
}

/** 置き場の API を、偽の置き場（生成した client に差し込む handler）に送る周り。 */
const withStore = (ctx: Context, store: FakeStore): Context => ({ ...ctx, clients: { ...ctx.clients, artifactShelf: store.shelfClient, messageRecords: store.client } });

/**
 * config は .claude/roles/config.jsonc に書く中身（transport は file に固定する）。env は TPM メンバーの周りの環境変数に足す物。
 * folders は、project の直下の folder の名前 → その folder の設定の中身（上の folder から、下のいくつもの repo を触る形）。
 * options は、試験用のメンバーの動き（WorldOptions）。
 */
/** 居場所の口の操作を差し替えた周り（道具が落ちる・画面に字が出ている、を試験が作る）。どの宛先も、差し替えた口で受ける。 */
export function withPort(ctx: Context, over: Partial<Runtime & Display>): Context {
  const base = ctx.ports.launch;
  const port = {
    runtime: Object.assign(Object.create(base.runtime) as Runtime, over),
    display: Object.assign(Object.create(base.display) as Display, over),
  };
  return { ...ctx, ports: { launch: port, here: () => port, of: () => port } };
}

/** 当てない答えだけを返す偽の local-issues の client（CheckOutbound は checked:false、一覧は空）。 */
/** 作り物の local-issues の課題 1 つ。 */
export interface FakeIssue {
  key: string
  title: string
  body: string
  status: string
  createdBy: string
  updatedBy: string
  parent?: string
  links: { target: string, kind: string }[]
  /** 対の外の課題の Key（t-ga44）。 */
  counterpart?: string
  /** 対の写し。 */
  counterpartRef?: { key: string, url: string, title: string, state: string }
  /** 読めない印の時刻。 */
  counterpartLostAt?: string
}

/** 作り物の誤り（生成した client が投げる形: 名・状態の数・欄）。 */
const fakeError = (name: string, code: number, message: string, more: Record<string, unknown> = {}): Error => Object.assign(new Error(message), { name, $metadata: { httpStatusCode: code }, ...more });

/**
 * 作り物の local-issues の client（本物の 127.0.0.1:8811 に繋がない）。課題を memory に持ち、ローカルの課題の命令（roster key・道具 local・roster close。t-ga44）が
 * 送る CreateIssue・GetIssue・UpdateIssue・ListIssues と、対の課題の命令（roster key --pair・task pair・refresh・report end）が送る PairIssue・SyncCounterpart に答える
 * （local-issues 0.3.0 の決まり: 同じ Key の対は 409 CounterpartExists で在る番号・対の題と状態は UpdateIssue で替えない・読めない対だけ note で done・題は頭の 200 字）。
 * 外へ出す字の当て（CheckOutbound）は当てない答え、ほか（GetAllowedOwners）は空の一覧を返す（応えないと guard が外へ出る命令を全て止めるため。AI-119 brief-41）。
 * down を真にすると、どの要求にも応えない。
 */
export class FakeLocalIssues {
  issues: FakeIssue[] = [];
  /** 受けた操作と入力（CheckOutbound・GetAllowedOwners を除く）。 */
  sent: { op: string, input: Record<string, unknown> }[] = [];
  down = false;
  /** 生成した client の代わり（Context の clients.localIssues が返す）。 */
  readonly client = {
    send: (command: { input?: unknown }): Promise<unknown> => this.answer(command.constructor.name.replace(/Command$/, ''), (command.input ?? {}) as Record<string, unknown>),
    destroy: (): void => undefined,
  };

  /** 課題を 1 つ置く（番号は置いた順）。 */
  add(issue: Partial<FakeIssue> & Pick<FakeIssue, 'title'>): FakeIssue {
    const made: FakeIssue = { key: `local-${this.issues.length + 1}`, body: '', status: 'todo', createdBy: 'example-actor', updatedBy: 'example-actor', links: [], ...issue };
    this.issues.push(made);
    return made;
  }

  private answer(op: string, input: Record<string, unknown>): Promise<unknown> {
    if (this.down) return Promise.reject(new Error('connect ECONNREFUSED'));
    if (op === 'CheckOutbound') return Promise.resolve({ checked: false, allowedSet: true, matches: [] });
    if (op === 'GetAllowedOwners') return Promise.resolve({ owners: [] });
    this.sent.push({ op, input });
    const shown = (i: FakeIssue): Record<string, unknown> => ({ ...i, links: i.links.map(l => ({ ...l })) });
    const pairOf = (key: unknown): FakeIssue | undefined => this.issues.find(i => i.counterpart !== undefined && i.counterpart.toLowerCase() === String(key).toLowerCase());
    if (op === 'CreateIssue') {
      if (Array.from(String(input.title)).length > 200) return Promise.reject(fakeError('ValidationException', 400, '題は 200 字まで'));
      const had = input.counterpart === undefined ? undefined : pairOf(input.counterpart);
      if (had !== undefined) return Promise.reject(fakeError('CounterpartExists', 409, '同じ外の課題の対が、もう在る', { key: had.key }));
      const made = this.add({ title: String(input.title), createdBy: String(input.actor), updatedBy: String(input.actor), ...(typeof input.parent === 'string' ? { parent: input.parent } : {}), ...(typeof input.counterpart === 'string' ? { counterpart: input.counterpart } : {}) });
      return Promise.resolve({ issue: shown(made) });
    }
    if (op === 'ListIssues') {
      const hit = this.issues.filter(i => (input.status === undefined || i.status === input.status)
        && (input.linkedTo === undefined || i.links.some(l => l.target === input.linkedTo))
        && (input.parent === undefined || i.parent === input.parent)
        && (typeof input.counterpart !== 'string' || i.counterpart?.toLowerCase() === input.counterpart.toLowerCase())
        && (input.hasCounterpart === undefined || (i.counterpart !== undefined) === input.hasCounterpart));
      return Promise.resolve({ issues: hit.map(i => ({ ...shown(i), body: undefined })) });
    }
    if (op === 'SyncCounterpart') {
      const pair = pairOf(input.counterpart);
      if (pair === undefined) return Promise.reject(fakeError('NotFound', 404, 'その Key の対は無い'));
      if (typeof input.movedTo === 'string') {
        if (pairOf(input.movedTo) !== undefined) return Promise.reject(fakeError('CounterpartExists', 409, '移った先の対が、もう在る', { key: pairOf(input.movedTo)?.key }));
        pair.counterpart = input.movedTo;
      }
      pair.counterpartRef = { key: pair.counterpart ?? '', url: String(input.url), title: String(input.title), state: String(input.state) };
      if (input.lost === true) {
        pair.counterpartLostAt ??= '2026-12-27T00:00:00Z';
      }
      else {
        delete pair.counterpartLostAt;
        pair.title = Array.from(String(input.title).trim()).slice(0, 200).join('');
        if (typeof input.category === 'string') pair.status = input.category;
      }
      pair.updatedBy = String(input.actor);
      return Promise.resolve({ issue: shown(pair) });
    }
    const issue = this.issues.find(i => i.key === input.key);
    if (issue === undefined) return Promise.reject(fakeError('NotFound', 404, 'その番号の課題は無い'));
    if (op === 'GetIssue') return Promise.resolve({ issue: shown(issue) });
    if (op === 'PairIssue') {
      const had = pairOf(input.counterpart);
      if (had !== undefined || issue.counterpart !== undefined) return Promise.reject(fakeError('CounterpartExists', 409, '対がもう在る', { key: had?.key ?? issue.key }));
      issue.counterpart = String(input.counterpart);
      issue.title = Array.from(String(input.title).trim()).slice(0, 200).join('');
      issue.updatedBy = String(input.actor);
      return Promise.resolve({ issue: shown(issue) });
    }
    if (op === 'UpdateIssue') {
      // 対の題と状態は替えない（正本は Jira・GitHub）。読めない印の付いた対だけ、note を添えて done にできる。
      const lostDone = issue.counterpartLostAt !== undefined && input.status === 'done' && typeof input.note === 'string';
      if (issue.counterpart !== undefined && (input.title !== undefined || (input.status !== undefined && !lostDone))) return Promise.reject(fakeError('ValidationException', 400, '対の課題の題と状態は替えない'));
      if (input.note !== undefined && !lostDone) return Promise.reject(fakeError('ValidationException', 400, 'note は読めない対を済みにする時だけ'));
      if (typeof input.status === 'string') issue.status = input.status;
      if (typeof input.note === 'string') issue.body = `${issue.body}\n済みにした訳（${String(input.actor)}・2026-12-27T00:00:00Z）: ${input.note}`;
      issue.updatedBy = String(input.actor);
      return Promise.resolve({ issue: shown(issue) });
    }
    return Promise.resolve({ owners: [] });
  }
}

export function world(config: Record<string, unknown> = {}, env: NodeJS.ProcessEnv = {}, folders: Record<string, Record<string, unknown>> = {}, options: WorldOptions = {}): World {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'roster-world-')));
  const project = join(base, options.name ?? 'project');
  const put = (dir: string, body: Record<string, unknown>): void => {
    mkdirSync(join(dir, '.claude', 'roles'), { recursive: true });
    writeFileSync(join(dir, '.claude', 'roles', 'config.jsonc'), JSON.stringify(body));
  };
  put(project, { ...config, transport: 'file' });
  for (const [name, body] of Object.entries(folders)) put(join(project, name), body);
  mkdirSync(join(base, 'pages'));
  writeFileSync(join(base, 'pages', 'brief-1.html'), BRIEF_HTML);
  const calls: Call[] = [];
  const store = new FakeStore();
  const localIssues = new FakeLocalIssues();
  const prs = new Map<string, string | undefined>();
  const prFields = new Map<string, Record<string, unknown>>();
  const mainRuns: { list: unknown[] | undefined, mergedAt?: string, error?: string } = { list: MAIN_RUNS_PASSED };
  const answers = new Map<string, ExecResult>();
  const origins = new Map<string, string>();
  // GitHub の Issue を課題管理にした project は、記録を書く repo を origin で読む（書く前の当ての的と、gh issue comment -R。t-24xf）。作り物の repo を置く。
  for (const [dir, body] of [[project, config], ...Object.entries(folders).map(([name, b]) => [join(project, name), b] as const)] as const) {
    if ((body as { tracker?: unknown }).tracker === 'github') origins.set(dir, 'https://github.com/example-user/project.git');
  }
  const exec: Exec = (cmd, args, options) => {
    // git remote get-url origin は、文書の食い違いの扱いを決める時に folder の repo を読む命令（calls には数えない。t-z82k）。
    if (cmd === 'git' && args.join(' ') === 'remote get-url origin') {
      const url = origins.get(options?.cwd ?? '');
      return url === undefined ? { status: 2, stdout: '', stderr: 'error: No such remote \'origin\'' } : { status: 0, stdout: `${url}\n`, stderr: '' };
    }
    // gh pr view は、送る前に PR が merge 済みかを見る命令（calls には数えない。記録の gh と分けるため）。
    if (cmd === 'gh' && args[0] === 'pr' && args[1] === 'view') {
      const pr = args[2] ?? '';
      const state = prs.has(pr) ? prs.get(pr) : 'MERGED';
      // merge 済みの PR は、merge の commit と時刻も返す（roster report merged が、main の workflow を見るのに読む）。merge は、ずっと前（回がまだ無い「merge の直後」ではない）。
      const merge = state === 'MERGED' ? { mergeCommit: { oid: 'merge-sha' }, mergedAt: mainRuns.mergedAt ?? '2020-01-01T00:00:00Z' } : {};
      return state === undefined ? { status: 1, stdout: '', stderr: 'gh: not logged in' } : { status: 0, stdout: JSON.stringify({ state, ...merge, ...prFields.get(pr) }), stderr: '' };
    }
    // gh run list は、merge の commit で main に動いた workflow を見る命令（calls には数えない）。既定は「全て通った 2 つ」。
    if (cmd === 'gh' && args[0] === 'run' && args[1] === 'list') {
      return mainRuns.list === undefined ? { status: 1, stdout: '', stderr: mainRuns.error ?? 'gh: HTTP 502: Bad Gateway' } : { status: 0, stdout: JSON.stringify(mainRuns.list), stderr: '' };
    }
    calls.push({ cmd, args, ...(options === undefined ? {} : { options }) });
    const answer = answers.get([cmd, ...args].join(' '));
    if (answer !== undefined) return answer;
    // curl は置き場の本文を取る要求（roster page path・roster assign の課題の写しなど）。偽の置き場が答える。
    return cmd === 'curl' ? store.curl(args) : { status: 0, stdout: '{}', stderr: '' };
  };
  let slept = 0;
  let now = Date.parse('2026-11-20T12:00:00.000Z');
  const office = new MemoryPostOffice(() => new Date(now));
  const procs = new FakeProcs();
  const printed: string[] = [];
  // 受け手のメンバーの hook に当たる口。置かれた物を取り置き、渡した記録を書いて「渡せた」と返す。
  const mailroom = new MemoryMailroom(office);
  const held = new Set<string>();
  const handOver = async (ctx: Context, box: string, when?: string): Promise<void> => {
    for (;;) {
      const taken = await mailroom.take(box, { max: 20, chars: Number.MAX_SAFE_INTEGER });
      if (taken.length === 0) return;
      for (const m of taken) recordDelivered(when === undefined ? ctx : { ...ctx, now: () => new Date(when) }, m.id, box, 'wake');
      await mailroom.done(taken);
    }
  };
  const at = (env: NodeJS.ProcessEnv): Context => {
    // 周りごとに別の口（別の process に当たる）。同じ預かる側を見る。
    const room = new MemoryMailroom(office);
    const put = room.put.bind(room);
    room.put = async (letter) => {
      const result = await put(letter);
      if (options.handOver !== false && ![...held].some(to => boxOf(to) === letter.to)) await handOver(ctx, letter.to);
      return result;
    };
    // 控えの folder とレビューの場所も一時の folder にする（本物の控えに試験のページを置かない。home の下にレビューの場所を作らない）。
    const made = withStore(createContext({ XDG_STATE_HOME: options.stateHome ?? join(base, 'state'), ROSTER_PAGES_DIR: join(base, 'pages'), ROSTER_REVIEW_DIR: join(base, 'review'), ...env }, project, exec), store);
    // local-issues は偽物にする（本物の 127.0.0.1:8811 に繋がない。応えないと guard が外へ出る命令を全て止めるので、当てない答えを返す。AI-119 brief-41）。
    // 当てる・応えない形は outbound.test.ts と task.test.ts が偽の server で見る。課題管理（道具 local）も、この client で組み直す。
    const clients: Context['clients'] = { ...made.clients, localIssues: () => localIssues.client as unknown as ReturnType<Context['clients']['localIssues']> };
    const ctx: Context = {
      ...made,
      clients,
      tracker: trackerOf({ ...made, clients }),
      now: () => new Date(now),
      sleep: () => {
        slept += 1;
        return Promise.resolve();
      },
      mailroom: () => Promise.resolve(room),
      procs,
      print: lines => void printed.push(...lines),
    };
    return ctx;
  };
  // TPM 側の居場所は、roster start と同じく名簿の Key と役を持つ（設定の org が真なら Director。t-wr54）。env に Key があればそれ。
  const tpmRole = config['org'] === true ? 'director' : 'tpm';
  const tpm = at({ ROSTER_KEY: tpmRole, ROSTER_ROLE: tpmRole, ...env });
  // 居場所の宛先（file:…）から、その居場所のメンバーの受け手の名を引く。宛先でなければ、受け手の名としてそのまま返す。
  const boxOf = (to: string): string => {
    if (!to.startsWith('file:')) return to;
    if (to === tpm.ports.launch.runtime.self()) return recipientName(selfParty(tpm.env));
    const member = allRoles(tpm).find(r => r.address === to);
    return member === undefined ? to : recipientName({ key: member.key, ...(member.launch === undefined ? {} : { launch: member.launch }) });
  };
  return {
    project,
    calls,
    store,
    localIssues,
    asked: () => [...store.requests.map(r => `${r.method} ${r.path}`), ...calls.filter(c => c.cmd === 'curl').map(c => `GET ${c.args.at(-1) ?? ''}`)],
    tpm,
    role: (key, address, more = {}) => at({ ROSTER_PROJECT: project, ROSTER_KEY: key, ROSTER_ADDRESS: address, ...more }),
    wire: new FileTransport(tpm.state, 'file:tpm'),
    slept: () => slept,
    prs,
    prFields,
    mainRuns,
    answers,
    origins,
    office,
    procs,
    printed,
    pass: (ms) => {
      now += ms;
    },
    posted: to => office.log.filter(m => m.to === boxOf(to)),
    hold: to => void held.add(to),
    send: async (to, from, text) => {
      const id = `m${office.log.length + 1}`;
      await (await tpm.mailroom()).put({ id, from, to: boxOf(to), text });
      return { id };
    },
    release: async (to, when) => {
      held.delete(to);
      await handOver(tpm, boxOf(to), when);
    },
  };
}

/** メンバーが名乗り、いちばん新しい依頼書の【done】を返す（TPM メンバーの dismiss・続きの assign が、済んでいない依頼書で止まらないように）。 */
export async function finish(w: World, key: string, address: string): Promise<void> {
  const se = w.role(key, address);
  await hello(se);
  await reportDone(se, { kind: 'result', summary: '済んだ', remaining: 'なし', decisions: 'なし', points: [] });
}

/** Staff Engineer メンバーの skill が在る、偽の roster の root（roster assign --role staff-engineer は、skill が無ければ起こす前に止まる）。 */
export function staffRoot(): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'roster-root-')));
  mkdirSync(join(root, 'skill-sets', 'core', '.claude', 'skills', 'staff-engineer'), { recursive: true });
  writeFileSync(join(root, 'skill-sets', 'core', '.claude', 'skills', 'staff-engineer', 'SKILL.md'), '# Staff Engineer メンバー\n');
  return root;
}

/** TPM 側の行を名簿に書く（名乗った TPM メンバーの代わり。前の tpm.jsonc の代わり。t-wr54）。 */
export function writeTpmRow(ctx: Pick<Context, 'state' | 'project'>, address: string, more: Partial<RoleRecord> = {}): void {
  writeRole(ctx, { key: 'tpm', role: 'tpm', title: 'TPM', cwd: ctx.project, team: ctx.project, boss: HUMAN_BOSS, addDirs: [], model: 'm', effort: 'e', permissionMode: 'p', address, ...more });
}

/** 名簿のメンバーの行（TPM 側の行を除く。t-wr54）。 */
export const members = (w: Pick<World, 'tpm'>): RoleRecord[] => allRoles(w.tpm).filter(r => !isTpmRole(r.role));
