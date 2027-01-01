// CPU の割り当ての頼みと答えの記録（heavy-asks.jsonl）の写しを、resource-scheduler へ送る（AI-130 の段 8）。
// 送るのは、手の道の頼みと答えを判じないで入れる口（ImportHandAsks。resource-scheduler 0.2.0 から）。サービスは、入った記録の上で
// 自動の判じを流し直し、DevOps Engineer メンバーの判じと比べる（測りだけ。割り当ての判じには使わない）。
// 割り当てと回の写し（heavy-mirror.ts）と違い、控え（outbox）は使わない:
//   - 記録の file は足すだけで刈らないので、「どこまで送ったか」（byte の数）を 1 つ覚えれば足りる（resource-scheduler-asks.sent）。
//   - サービスは同じ記録を 2 度入れても増やさないので、送る者が重なっても、覚えが巻き戻っても、害は無い（鍵は取らない）。
//   - 送れない時（サービスが応えない・バージョンが古い 404 など）は、覚えを進めずにやめる。割り当てと回の控えの列には並ばないので、
//     この口を持たないバージョンのサービスでも、割り当てと回の写しの送りは止まらない。
//   - 印（resource-scheduler.jsonc）を置く前の行も送る（測りは、印の前の頼みと答えも使う）。
import { appendFileSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type * as ResourceScheduler from '../gen/resource-scheduler-client/dist-types/index.js';
import { resourceSchedulerApi, sendOnce } from './clients.ts';
import { type AnswerLine, type AskLine, ASKS_FILE, takeAsked } from './heavy-asks.ts';
import { MIRROR_REFUSED } from './heavy-mirror.ts';
import { readMark } from './heavy-outbox.ts';
import { RESOURCE_SCHEDULER_TIMEOUT_MS, resourceSchedulerClient } from './resource-scheduler.ts';

/** どこまで送ったか（heavy-asks.jsonl の頭からの byte の数）を覚える file の名（記録の隣）。 */
export const ASKS_SENT = 'resource-scheduler-asks.sent';
/** 1 度に送る行の数の上限（サービスは、頼み・答えそれぞれ 2000 個まで受ける）。 */
export const ASKS_CHUNK = 200;
/** 1 度の送りに使う長さの上限（ms）。過ぎたら残りは次に送る。 */
export const ASKS_FLUSH_MS = 5000;
/** 入れる者の名（サービスの記録に残る）。 */
const BY = 'roster';

/** 1 度に送る物（頼みと答えの行）。 */
export interface AsksEntry {
  asks: AskLine[]
  answers: AnswerLine[]
}

/** 1 度を送った結果。down は応えない・混んでいる、kept は直れば通る誤りの答え（覚えを進めない）、refused は形で断られた（覚えを進める）。 */
export type AsksSent = 'sent' | 'down' | { kept: string } | { refused: string };

/** 1 度を送る口（試験で替える）。 */
export type AsksSend = (url: string, entry: AsksEntry) => Promise<AsksSent>;

/** 読める時刻だけを Date にする。 */
const date = (text: string | undefined): Date | undefined => {
  if (text === undefined) return undefined;
  const at = new Date(text);
  return Number.isNaN(at.getTime()) ? undefined : at;
};

const askInput = (a: AskLine): ResourceScheduler.HandAsk => ({ id: a.id, at: new Date(a.at), key: a.key, project: a.project, what: a.what, minutes: a.minutes, load1: a.load1 });

const answerInput = (a: AnswerLine): ResourceScheduler.HandAnswer => ({
  at: new Date(a.at),
  key: a.key,
  project: a.project,
  how: a.how,
  ask: a.ask,
  what: a.what,
  load1: a.load1,
  minutes: a.minutes,
  permitFrom: date(a.permit?.from),
  permitUntil: date(a.permit?.until),
  light: a.permit?.light,
  raw: a.permit?.raw,
  holdsPushes: a.permit?.holdsPushes,
  kinds: a.permit?.kinds,
  runs: a.permit?.runs,
  per30: a.permit?.per30,
  retry: date(a.retry),
  holding: a.holding,
});

/** 生成した client で 1 度送る口。make は client を作る関数（試験は偽の HTTP を持つ client を作る物を渡す）。 */
export const asksSend = (make: (url: string) => ResourceScheduler.ResourceSchedulerClient = url => resourceSchedulerClient(url)): AsksSend => async (url, entry) => {
  const sent = await sendOnce(
    () => make(url),
    (client, options) => client.send(new (resourceSchedulerApi().ImportHandAsksCommand)({ by: BY, asks: entry.asks.map(askInput), answers: entry.answers.map(answerInput) }), options),
    { server: 'resource-scheduler', wait: RESOURCE_SCHEDULER_TIMEOUT_MS, outdated: 'resource-scheduler が ImportHandAsks を持たない（resource-scheduler のバージョンが 0.2.0 より古い）' },
  );
  if (sent.kind === 'ok') return 'sent';
  if (sent.kind === 'down' || sent.code === 503) return 'down';
  if (sent.code === 400 || sent.code === 422) return { refused: `${sent.code} ${sent.message}` };
  return { kept: `${sent.code} ${sent.message}` };
};

/** 送った結果。 */
export interface AsksFlushed {
  /** off は印が無い、done は終わりまで送った、down はサービスが応えない、time は長さの上限で残した、error は直れば通る誤り（覚えは進めていない）。 */
  state: 'off' | 'done' | 'down' | 'time' | 'error'
  /** 送れた行の数。 */
  sent: number
  /** 形で断られた行の数（断られた物の file に残した）。 */
  refused: number
  /** まだ送っていない byte の数。 */
  left: number
  /** error の訳。 */
  reason?: string
}

/** 覚えた byte の数（無い・読めない時は 0）。 */
export function asksSentBytes(dir: string): number {
  try {
    const n = Number(readFileSync(join(dir, ASKS_SENT), 'utf8').trim());
    return Number.isSafeInteger(n) && n >= 0 ? n : 0;
  }
  catch {
    return 0;
  }
}

function remember(dir: string, bytes: number): void {
  const tmp = join(dir, `.${ASKS_SENT}.${process.pid}.tmp`);
  writeFileSync(tmp, `${bytes}\n`);
  renameSync(tmp, join(dir, ASKS_SENT));
}

/** 記録の 1 行と、その byte の範囲。 */
interface Row {
  text: string
  from: number
  to: number
}

/** 行を、送る形に読む（読めない行・形の違う行は飛ばす。heavy-asks.ts の readAsks と同じ見方）。 */
function parse(lines: string[]): AsksEntry {
  const out: AsksEntry = { asks: [], answers: [] };
  for (const line of lines) {
    if (line.trim() === '') continue;
    try {
      const row = JSON.parse(line) as Partial<AskLine | AnswerLine> | null;
      if (row?.type === 'ask' && typeof row.id === 'string' && typeof row.key === 'string' && date(row.at) !== undefined) out.asks.push(row as AskLine);
      else if (row?.type === 'answer' && typeof row.key === 'string' && date(row.at) !== undefined) out.answers.push(row as AnswerLine);
    }
    catch {
      // 読めない行は送らない。
    }
  }
  return out;
}

/**
 * 記録の、まだ送っていない行を送る。誤りは投げない（写しの送りで、命令を落とさない）。
 * 書き終えた行（改行で終わる行）だけを、ASKS_CHUNK 行ずつ送り、送れた分だけ覚えを進める。
 * 形で断られた塊は、半分に割って送り直し、断られた行だけを断られた物の file に残す。
 */
export async function flushAsks(dir: string, send: AsksSend = asksSend(), limitMs: number = ASKS_FLUSH_MS, now: () => Date = () => new Date()): Promise<AsksFlushed> {
  let sent = 0;
  let refused = 0;
  let left = 0;
  const end = (state: AsksFlushed['state'], reason?: string): AsksFlushed => ({ state, sent, refused, left, ...(reason === undefined ? {} : { reason }) });
  try {
    const mark = readMark(dir);
    if (mark === undefined) return end('off');
    let data: Buffer;
    try {
      data = readFileSync(join(dir, ASKS_FILE));
    }
    catch {
      return end('done');
    }
    let at = asksSentBytes(dir);
    // 記録が覚えより短い・覚えの所が行の頭でない（file を置き直した）時は、頭から送り直す（サービスは同じ記録を増やさない）。
    if (at > data.length || (at > 0 && data[at - 1] !== 0x0a)) at = 0;
    const deadline = Date.now() + limitMs;
    /**
     * 行の並びを送る。形で断られたら半分に割って送り直し、1 行まで割っても断られた行だけを残す
     * （サービスは、1 行でも形が違えば呼びの全てを断るので、良い行まで巻き込まない）。応えない・直れば通る誤りなら、その結果を返してやめる。
     */
    const deliver = async (rows: Row[]): Promise<'ok' | 'down' | { kept: string }> => {
      const entry = parse(rows.map(row => row.text));
      const count = entry.asks.length + entry.answers.length;
      if (count === 0) return 'ok';
      const r = await send(mark.url, entry);
      if (r === 'down') return 'down';
      if (r === 'sent') {
        sent += count;
        return 'ok';
      }
      if ('kept' in r) return r;
      const [first, last] = [rows[0], rows.at(-1)];
      if (rows.length === 1 || first === undefined || last === undefined) {
        // 同じ行を 2 つの命令が同じ時に送って断られると、同じ name の行が 2 つ残る（読む側は、name で 1 つと見る）。
        appendFileSync(join(dir, MIRROR_REFUSED), `${JSON.stringify({ at: now().toISOString(), name: `${ASKS_FILE}:${first?.from ?? at}-${last?.to ?? at}`, reason: r.refused, entry })}\n`);
        refused += count;
        return 'ok';
      }
      const half = Math.ceil(rows.length / 2);
      const head = await deliver(rows.slice(0, half));
      return head === 'ok' ? deliver(rows.slice(half)) : head;
    };
    for (;;) {
      // 書き終えた行だけを取る（終わりの、改行の無い書きかけは次に回す）。
      let stop = at;
      const rows: Row[] = [];
      while (rows.length < ASKS_CHUNK) {
        const newline = data.indexOf(0x0a, stop);
        if (newline === -1) break;
        rows.push({ text: data.subarray(stop, newline).toString('utf8'), from: stop, to: newline + 1 });
        stop = newline + 1;
      }
      left = data.length - at;
      if (rows.length === 0) return end('done');
      if (Date.now() >= deadline) return end('time');
      // 塊の全てを送り終えてから、覚えを進める（途中でやめた塊は、次に頭から送り直す。送れていた行は、サービスが増やさない）。
      const r = await deliver(rows);
      if (r === 'down') return end('down');
      if (r !== 'ok') return end('error', r.kept);
      at = stop;
      left = data.length - at;
      remember(dir, at);
    }
  }
  catch (e) {
    return end('error', e instanceof Error ? e.message : String(e));
  }
}

/** この process が頼み・答えを足した記録を送る（命令の終わりに呼ぶ。program.ts）。誤りは投げない。 */
export async function asksSettled(send: AsksSend = asksSend()): Promise<void> {
  for (const dir of takeAsked()) await flushAsks(dir, send);
}
