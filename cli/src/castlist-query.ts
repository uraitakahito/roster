// castlist を読む操作（1 つのセッション・線・監査の検索）を、生成した client で送る（AI-36）。
// 引数は前の API（castlist 0.x）の名で受け、新しい名と型に直す（時刻は Date にして UTC で送る・limit は maxResults・after は nextToken）。
// 生成した client は形の決まりの一部しか見ないので、前の castlist が断った引数（知らない名・読めない時刻・範囲の外の数）は、送らずに前と同じ訳で断る（400）。
// 答えは前の API の形（欄の名は snake_case・無い値は null・頁の印は next）にする。呼ぶ側（castlist-read.ts など）は替えない。
import type * as Castlist from '../gen/castlist-client/dist-types/index.js';
import { need, viaNext, type Reply, type Sender } from './castlist.ts';
import { toSnake } from './clients.ts';

/** 引数（前の API の名と値。同じ名を何度でも並べてよい。値が undefined の物は送らない）。 */
export type Params = [string, string | undefined][];

/** 読む操作（op は新しい API の操作の名）。ListSessionSettings は、引数に at があれば GetSessionSettingAt にする。 */
export type Query =
  | { op: 'GetSession', id: string }
  | { op: 'GetSessionLineage' | 'ListSessionSettings', id: string, params?: Params }
  | { op: 'ListSessions' | 'ListEvents' | 'ListSettings', params?: Params };

/** 引数 1 つの直し方: 新しい名と型。 */
type Field = { to: string, kind: 'text' | 'list' | 'time' | 'bool' } | { to: string, kind: 'int', min: number, max: number };

const text = (to: string): Field => ({ to, kind: 'text' });
const time = (to: string): Field => ({ to, kind: 'time' });
const bool = (to: string): Field => ({ to, kind: 'bool' });
/** 頁（今の limit・after）。 */
const PAGE = { limit: { to: 'maxResults', kind: 'int', min: 1, max: 1000 }, after: text('nextToken') } satisfies Record<string, Field>;

/** 操作ごとの、受ける引数（前の API の名 → 直し方）。並びは、知らない引数の訳に出す順。 */
const FIELDS: Record<Exclude<Query['op'], 'GetSession'>, Record<string, Field>> = {
  ListSessions: {
    label: { to: 'label', kind: 'list' },
    binding: text('binding'),
    at: time('at'),
    active_from: time('activeFrom'),
    active_to: time('activeTo'),
    kind: text('kind'),
    model: text('model'),
    effort: text('effort'),
    active: bool('active'),
    launched_by: text('launchedBy'),
    skewed: bool('skewed'),
    sort: text('sort'),
    order: text('order'),
    ...PAGE,
  },
  GetSessionLineage: { direction: text('direction'), depth: { to: 'depth', kind: 'int', min: 1, max: 20 }, type: text('type') },
  ListSessionSettings: { at: time('time') },
  ListEvents: { type: { to: 'type', kind: 'list' }, session: text('session'), from: time('from'), to: time('to'), reason: text('reason'), source: text('source'), skewed: bool('skewed'), ...PAGE },
  ListSettings: { model: text('model'), effort: text('effort'), source: text('source'), from: time('from'), to: time('to'), mismatch: bool('mismatch'), skewed: bool('skewed'), ...PAGE },
};

/** RFC 3339 の時刻（時差は Z か ±hh:mm）。 */
const RFC3339 = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:Z|[+-](\d{2}):(\d{2}))$/i;

/**
 * RFC 3339 の時刻として在る字か。Date.parse は在らない日と時刻（2 月 30 日・11 月 31 日・24 時）を次の日に回して読むので、
 * 字の欄を 1 つずつ見る（前の castlist の RFC 3339 の読みと同じく、在らない物は断る）。
 */
export function isTime(value: string): boolean {
  const m = RFC3339.exec(value);
  if (m === null) return false;
  // 時差の欄は Z の時に無い（undefined）ので 0 にする。
  const [year = 0, month = 0, day = 0, hour = 0, minute = 0, second = 0, offsetHour = 0, offsetMinute = 0] = m.slice(1).map(v => Number(v ?? 0));
  if (month < 1 || month > 12 || day < 1) return false;
  // その月の日の数（次の月の 0 日は、その月の終わりの日）。
  if (day > new Date(Date.UTC(year, month, 0)).getUTCDate()) return false;
  return hour <= 23 && minute <= 59 && second <= 59 && offsetHour <= 23 && offsetMinute <= 59;
}

/** castlist のセッションの id の形（ai.common#SessionId。小文字の UUID）。新しい API は、この形でない id を 400 で断る。 */
export const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** 前の API の引数を、新しい API の入力にする。前の castlist が断る物は、その訳（前の castlist と同じ字）。 */
function inputOf(fields: Record<string, Field>, params: Params): { input: Record<string, unknown> } | { error: string } {
  const input: Record<string, unknown> = {};
  for (const [name, value] of params) {
    if (value === undefined) continue;
    const field = fields[name];
    if (field === undefined) return { error: `知らない引数: ${name}（使えるのは ${Object.keys(fields).join('・')}）` };
    if (field.kind === 'list') {
      input[field.to] = [...(input[field.to] as string[] | undefined) ?? [], value];
      continue;
    }
    if (input[field.to] !== undefined) return { error: `${name} は 1 つだけ付ける` };
    switch (field.kind) {
      case 'text':
        input[field.to] = value;
        break;
      case 'time':
        if (!isTime(value)) return { error: `${name} は RFC 3339 の時刻（例 2026-11-22T13:00:00+09:00）` };
        input[field.to] = new Date(value);
        break;
      case 'bool':
        if (value !== 'true' && value !== 'false') return { error: `${name} は true か false` };
        input[field.to] = value === 'true';
        break;
      case 'int': {
        const n = /^\d+$/.test(value) ? Number(value) : Number.NaN;
        if (!(n >= field.min && n <= field.max)) return { error: `${name} は ${field.min} から ${field.max} までの数` };
        input[field.to] = n;
        break;
      }
    }
  }
  return { input };
}

/** 答えを前の API の形にする（clients.ts の toSnake）。labels と detail の中は送られた物なので替えない。 */
const snake = (value: unknown): unknown => toSnake(value, ['labels', 'detail']);

/** 前の API で null の欄（新しい API は欄ごと無い）を null で埋める。 */
const withNulls = (row: unknown, names: string[]): Record<string, unknown> => ({ ...Object.fromEntries(names.map(n => [n, null])), ...row as Record<string, unknown> });

/** セッションの一覧の 1 行（ListSessions の行と、線の点）。 */
const sessionRow = (row: unknown): Record<string, unknown> => withNulls(snake(row), ['first_entered_at', 'last_exited_at', 'last_exit_type', 'model', 'effort']);

/** castlist 4.1 の答えの行が、新しい欄と並べて載せる前の名の欄（5.0.0 で消える）。 */
const OLD_FIELDS = new Set(['actorId', 'actorName']);

/**
 * 行のセッションの欄（sessionId と、在れば sessionName）を確かめ、前の名の欄（OLD_FIELDS）を落とす。
 * 新しい欄が無い・空なら、読めない答え（castlist.ts の need）。
 */
function sessionFields(row: { sessionId?: string, sessionName?: string }, named: boolean): Record<string, unknown> {
  const rest = Object.fromEntries(Object.entries(row).filter(([k]) => !OLD_FIELDS.has(k)));
  return { ...rest, sessionId: need(row.sessionId, 'sessionId'), ...(named ? { sessionName: need(row.sessionName, 'sessionName') } : {}) };
}

/** 設定の 1 行。送り手の id（登録の時に頼んだ物には無い）は、前の API と同じく null で埋める。named は、行がセッションの名を持つか（ListSettings）。 */
const settingRow = (row: Castlist.SettingRow | Castlist.Setting, named: boolean): Record<string, unknown> => withNulls(snake(sessionFields(row, named)), ['id']);

/** 1 つのセッション（GetSession）。 */
function sessionOf(out: Castlist.GetSessionCommandOutput): Record<string, unknown> {
  const body = withNulls(snake(out), ['current_settings']);
  return { ...body, state: withNulls(body.state, ['presence', 'entered_at', 'exited_at']) };
}

/** 頁の答え（as_of・行・next）。 */
const pageOf = (items: string, rows: unknown[], asOf: Date | undefined, next: string | undefined): Record<string, unknown> => ({ as_of: snake(asOf), [items]: rows, next: next ?? null });

/**
 * castlist に読む操作を 1 つ頼む（生成した client）。
 * 断る引数は、送らずに refused（400。前の castlist と同じ訳）にする。
 */
export async function query(ctx: Sender, url: string, q: Query): Promise<Reply> {
  const params = 'params' in q ? q.params ?? [] : [];
  // 新しい API は SessionId の形でない id を 400 で断る。前の castlist は、無い id として 404（道の id）か空の答え（絞り）を返すので、それに合わせて送らない。
  if ('id' in q && !SESSION_ID.test(q.id)) return { kind: 'refused', code: 404, error: 'そのセッションは無い' };
  const filter = q.op === 'ListEvents' ? 'session' : q.op === 'ListSessions' ? 'launched_by' : undefined;
  if (filter !== undefined && params.some(([name, value]) => name === filter && value !== undefined && !SESSION_ID.test(value))) {
    const items = q.op === 'ListEvents' ? 'events' : 'sessions';
    const body = pageOf(items, [], new Date(), undefined);
    return { kind: 'ok', code: 200, body, text: JSON.stringify(body) };
  }
  if (q.op === 'GetSession') return viaNext(ctx, url, (client, api, options) => client.send(new api.GetSessionCommand({ sessionId: q.id }), options), sessionOf);
  const made = inputOf(FIELDS[q.op], params);
  if ('error' in made) return { kind: 'refused', code: 400, error: made.error };
  const { input } = made;
  switch (q.op) {
    case 'GetSessionLineage':
      return viaNext(ctx, url, (client, api, options) => client.send(new api.GetSessionLineageCommand({ ...input, sessionId: q.id }), options), out => ({ as_of: snake(out.asOf), session_id: need(out.sessionId, 'sessionId'), nodes: (out.nodes ?? []).map(sessionRow), edges: snake(out.edges ?? []) }));
    case 'ListSessions':
      return viaNext(ctx, url, (client, api, options) => client.send(new api.ListSessionsCommand(input), options), out => pageOf('sessions', (out.sessions ?? []).map(sessionRow), out.asOf, out.nextToken));
    case 'ListEvents':
      return viaNext(ctx, url, (client, api, options) => client.send(new api.ListEventsCommand(input), options), out => pageOf('events', (out.events ?? []).map(e => snake(sessionFields(e, true))), out.asOf, out.nextToken));
    case 'ListSettings':
      return viaNext(ctx, url, (client, api, options) => client.send(new api.ListSettingsCommand(input), options), out => pageOf('settings', (out.settings ?? []).map(s => settingRow(s, true)), out.asOf, out.nextToken));
    case 'ListSessionSettings':
      return sessionSettings(ctx, url, q.id, input.time as Date | undefined);
  }
}

/**
 * 1 つのセッションの model と effort（settings の答えの形）。at が無ければ ListSessionSettings で全部、あれば GetSessionSettingAt でその時の 1 行。
 * この 2 つの答えの行にはセッションの名が無いので、先に GetSession で名を引いて足す（無いセッションの 404 も、ここで返る）。
 */
async function sessionSettings(ctx: Sender, url: string, id: string, at: Date | undefined): Promise<Reply> {
  const session = await viaNext(ctx, url, (client, api, options) => client.send(new api.GetSessionCommand({ sessionId: id }), options), out => need(out.name, 'name'));
  if (session.kind !== 'ok') return session;
  const named = (row: Castlist.Setting): Record<string, unknown> => ({ ...settingRow(row, false), session_name: session.body });
  if (at === undefined) {
    return viaNext(ctx, url, (client, api, options) => client.send(new api.ListSessionSettingsCommand({ sessionId: id }), options), out => ({ as_of: snake(out.asOf), session_id: need(out.sessionId, 'sessionId'), settings: (out.settings ?? []).map(named) }));
  }
  return viaNext(ctx, url, (client, api, options) => client.send(new api.GetSessionSettingAtCommand({ sessionId: id, time: at }), options), out => ({ as_of: snake(out.asOf), session_id: need(out.sessionId, 'sessionId'), at: snake(out.at), setting: out.setting === undefined ? null : named(out.setting) }));
}
