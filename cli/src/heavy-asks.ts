// CPU の割り当ての頼みと、DevOps Engineer メンバーの答えの記録（AI-130 の段 6）。
// 割り当ての記録（load-permits.md）は「置いた割り当て」しか持たず、待たせた頼みは積まない。頼んでから答えまでの長さと、
// 待たせた答えは、メッセージの中にしか残らない。ここは、それを roster を動かす環境に 1 つの file（heavy-asks.jsonl。割り当ての記録の隣）に、
// 1 行ずつ足して残す: 頼み（roster ask devops --heavy）と、答え（roster heavy permit・roster heavy hold）。
// 使うのは、後の測り（頼みから答えまでの長さ・サービスの自動の判じと DevOps Engineer メンバーの判じが合った割合。AI-130 の段 8）。
// 割り当ての判じには使わない（読むのは測りだけ）。書き損ねても命令を落とさない。
// 残す字は、割り当ての記録と同じ物（Key・project・何を・長さ・時刻・load・割り当ての形）だけ。頼みの訳（--why）と、待つ間に止まる物（--stops）は残さない。
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Permit } from './heavy.ts';

/** 頼みと答えの記録の file の名（割り当ての記録の隣）。 */
export const ASKS_FILE = 'heavy-asks.jsonl';
/** 答えを頼みに結ぶ時に、さかのぼる長さ（ms）。これより前の頼みには結ばない。 */
export const ASK_OPEN_MS = 24 * 60 * 60 * 1000;
/** 「何を」の字の長さの上限。 */
const WHAT_MAX = 1000;

/** 頼みの行（roster ask devops --heavy が、送れた後に書く）。 */
export interface AskLine {
  type: 'ask'
  /** 頼みの id（命令が作る）。 */
  id: string
  /** 頼んだ時刻。 */
  at: string
  key: string
  project: string
  what: string
  /** 頼んだ長さ（分）。 */
  minutes: number
  /** 頼んだ時の 1 分の load。 */
  load1: number
}

/**
 * 答えの種。permit は今からの割り当てを置いた、ahead は先の割り当てを置いた、hold は待たせると答えた（roster heavy hold）。
 * busy（時刻の重なる割り当てが在る）と load（軽い割り当てを重ねる線の上）は、roster heavy permit が置かずに終えた回。
 * busy・load の後に、DevOps Engineer メンバーが先の割り当てを置き直すことがあるので、この 2 つは頼みを閉じない。
 */
export type AnswerHow = 'permit' | 'ahead' | 'hold' | 'busy' | 'load';

/** 頼みを閉じる答え（この後の答えは、同じ頼みに結ばない）。 */
const FINAL: readonly AnswerHow[] = ['permit', 'ahead', 'hold'];

/** 答えの行（roster heavy permit・roster heavy hold が書く）。 */
export interface AnswerLine {
  type: 'answer'
  /** 答えた時刻。 */
  at: string
  key: string
  project: string
  how: AnswerHow
  /** 結んだ頼みの id（その Key の、まだ閉じていない頼みのうち、長さの合う物を先に、いちばん古い物。無ければ欄が無い: 頼まれずに置いた割り当てなど）。 */
  ask?: string
  what: string
  /** 答えた時の 1 分の load。 */
  load1: number
  /** 置いた割り当て（permit・ahead）。 */
  permit?: Pick<Permit, 'from' | 'until' | 'light' | 'raw' | 'holdsPushes' | 'kinds' | 'runs' | 'per30'>
  /** 頼んだ長さ（分。roster heavy permit の --minutes）。 */
  minutes?: number
  /** 頼み直してよい時刻（hold・load）と、同じ長さが入るいちばん早い始まり（busy）。 */
  retry?: string
  /** 重なっていた割り当ての数（busy・load）。 */
  holding?: number
}

/** 読んだ記録。 */
export interface Asks {
  asks: AskLine[]
  answers: AnswerLine[]
}

const clip = (text: string): string => text.replaceAll(/[\r\n]+/g, ' ').trim().slice(0, WHAT_MAX);
const loadOf = (load: number): number => Number.isFinite(load) && load >= 0 ? Math.round(load * 100) / 100 : 0;

/** 記録を読む（読めない行は飛ばす）。 */
export function readAsks(dir: string): Asks {
  const out: Asks = { asks: [], answers: [] };
  let text: string;
  try {
    text = readFileSync(join(dir, ASKS_FILE), 'utf8');
  }
  catch {
    return out;
  }
  for (const line of text.split('\n')) {
    if (line.trim() === '') continue;
    try {
      const row = JSON.parse(line) as Partial<AskLine | AnswerLine> | null;
      if (row?.type === 'ask' && typeof row.id === 'string' && typeof row.key === 'string' && typeof row.at === 'string') out.asks.push(row as AskLine);
      else if (row?.type === 'answer' && typeof row.key === 'string' && typeof row.at === 'string') out.answers.push(row as AnswerLine);
    }
    catch {
      // 読めない行は飛ばす（測りの記録で、判じには使わない）。
    }
  }
  return out;
}

/** この process が行を足した記録の folder（命令の終わりに、写しを送る。heavy-asks-mirror.ts）。 */
const asked = new Set<string>();

/** この process が行を足した記録の folder を取り出す（取り出した分は空にする）。 */
export function takeAsked(): string[] {
  const dirs = [...asked];
  asked.clear();
  return dirs;
}

/** 1 行を足す。書けなくても投げない（測りの記録で、命令を落とさない）。 */
function append(dir: string, row: AskLine | AnswerLine): void {
  try {
    mkdirSync(dir, { recursive: true });
    appendFileSync(join(dir, ASKS_FILE), `${JSON.stringify(row)}\n`);
    asked.add(dir);
  }
  catch {
    // 書けない時は残さない。
  }
}

/** 頼みを残す。 */
export function recordAsk(dir: string, ask: { id: string, key: string, project: string, what: string, minutes: number, load1: number }, now: Date): void {
  append(dir, { type: 'ask', id: ask.id, at: now.toISOString(), key: ask.key, project: clip(ask.project), what: clip(ask.what), minutes: ask.minutes, load1: loadOf(ask.load1) });
}

/**
 * 答えを結ぶ頼みの id（その Key の、まだ閉じていない、ASK_OPEN_MS の内の頼み。無ければ undefined）。
 * 同じ Key の頼みがいくつも開いている時は、答えの長さ（minutes）と合う頼みを先に、その中でいちばん古い物を選ぶ
 * （DevOps Engineer メンバーは古い頼みから答える。待たせた後の頼み直しでは、元の頼みからの長さが残る）。
 * 長さも同じ頼みが重なった時と、忘れられた頼みが残っている時は、結びが入れ替わりうる（測りの側で、そう読む）。
 */
export function openAsk(asks: Asks, key: string, now: Date, minutes?: number): string | undefined {
  const closed = new Set(asks.answers.filter(a => a.ask !== undefined && FINAL.includes(a.how)).map(a => a.ask));
  const open = asks.asks.filter(a => a.key === key && !closed.has(a.id) && now.getTime() - Date.parse(a.at) <= ASK_OPEN_MS && Date.parse(a.at) <= now.getTime());
  return (open.find(a => a.minutes === minutes) ?? open[0])?.id;
}

/** 答えを残す（その Key の、まだ閉じていない頼みに結ぶ。選び方は openAsk）。 */
export function recordAnswer(dir: string, answer: Omit<AnswerLine, 'type' | 'at' | 'ask'>, now: Date): void {
  try {
    const ask = openAsk(readAsks(dir), answer.key, now, answer.minutes);
    append(dir, { type: 'answer', at: now.toISOString(), ...(ask === undefined ? {} : { ask }), ...answer, project: clip(answer.project), what: clip(answer.what), load1: loadOf(answer.load1) });
  }
  catch {
    // 読めない・作れない時は残さない。
  }
}

/** 置いた割り当ての、答えの行に残す欄。 */
export function permitShape(p: Permit): NonNullable<AnswerLine['permit']> {
  return {
    from: p.from,
    until: p.until,
    ...(p.light === true ? { light: true } : {}),
    ...(p.raw === true ? { raw: true } : {}),
    ...(p.holdsPushes === true ? { holdsPushes: true } : {}),
    ...(p.kinds === undefined ? {} : { kinds: [...p.kinds] }),
    ...(p.runs === undefined ? {} : { runs: p.runs }),
    ...(p.per30 === undefined ? {} : { per30: p.per30 }),
  };
}
