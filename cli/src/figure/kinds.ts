// 下書き（*.draft）の種類ごとの決まりの表。種類は「種類: <名>」の行で決まり、無ければ流れ図（draft.ts）。
// 命令（commands/figure.ts）は、下書きについてはこの表から引いた物（JSON・位置の欄・数えの字）を使う。種類を足す時は、読む file を足して KINDS に 1 行足す（描いた SVG の扱いは draw.ts の表に足す）。
import { draftError, draftToJson, fixedNodes, flowMeaning, parseDraft, PLACEMENT_FIELDS } from './draft.ts';
import type { FigureJson } from './fit.ts';
import { PLACE_FIELDS, placeMeaning, readPlaces } from './place.ts';
import { readStates, readTalk, talkMeaning } from './talk.ts';
import { readTimeline, readWaterfall, timeMeaning } from './time.ts';

/** 下書きを読んだ物（種類に依らない形）。 */
export interface Drafted {
  /** 下書きのとおりの JSON（位置直しの前）。同じ下書きからは、いつも同じ JSON。 */
  json: FigureJson
  /** 下書きで \@ の列を決めた箱の id（位置直しで動かさない）。 */
  fixed: ReadonlySet<string>
  /** 読んだ物の数（`帯 2・箱 7・線 6`）。 */
  summary: string
  /** 位置の欄（JSON の配列の名 → 図の意味を変えない欄の名）。 */
  placement: Readonly<Record<string, readonly string[]>>
  /** JSON の意味を、人の読む行にする（突き合わせで違った所を出すため）。 */
  meaning: (json: FigureJson) => string[]
}

/** 流れ図（帯と箱と線。Archify の workflow）の下書きを読む。 */
function readFlow(text: string): Drafted {
  const draft = parseDraft(text);
  const fixed = fixedNodes(draft);
  return {
    json: draftToJson(draft),
    fixed,
    summary: `帯 ${draft.lanes.length}・箱 ${draft.boxes.length}・線 ${draft.edges.length}`,
    placement: PLACEMENT_FIELDS,
    meaning: json => flowMeaning(json, fixed),
  };
}

/** 場所を命令と Archify が決める種類（時刻と長さ・書いた順・道から決まる）。位置の欄は無い。 */
function placed(read: (text: string) => Omit<Drafted, 'fixed' | 'placement' | 'meaning'>, meaning: Drafted['meaning']): (text: string) => Drafted {
  return text => ({ ...read(text), fixed: new Set(), placement: {}, meaning });
}

/** 種類の行の字 → その種類の下書きを読む物。流れ図は種類の行を書かないので、ここに無い。 */
const KINDS: ReadonlyMap<string, (text: string) => Drafted> = new Map([
  ['時系列', placed(readTimeline, timeMeaning)],
  ['時間割', placed(readWaterfall, timeMeaning)],
  ['やりとり', placed(readTalk, talkMeaning)],
  ['状態', placed(readStates, talkMeaning)],
  ['置き場所', text => ({ ...readPlaces(text), fixed: new Set(), placement: PLACE_FIELDS, meaning: placeMeaning })],
]);

/** 下書きの字を、種類の行で選んだ読み方で読む。書き違いは、行の番号つきで並べて止まる。 */
export function readDrafted(text: string): Drafted {
  const lines = text.split('\n');
  const at = lines.flatMap((line, i) => (/^\s*種類(?:[\s:]|$)/.test(line) ? [i] : []));
  const [first, second] = at;
  if (first === undefined) return readFlow(text);
  if (second !== undefined) throw draftError([`${second + 1} 行: 種類が 2 つある`]);
  const name = /^\s*種類\s*:\s*(.*?)\s*$/.exec(lines[first] ?? '')?.[1];
  if (name === undefined) throw draftError([`${first + 1} 行: 種類の行は「種類: <名>」`]);
  const read = KINDS.get(name);
  if (read === undefined) throw draftError([`${first + 1} 行: 種類「${name}」は ${[...KINDS.keys()].join('・')} のどれか（流れ図なら種類の行を書かない）`]);
  // 種類の行は空にして渡す（行の番号を変えない）。
  return read(lines.with(first, '').join('\n'));
}

/**
 * 位置の欄（\@ で決めた箱の col は残す）を除き、object の鍵を並べ替えた字（配列の順は残す）。
 * 下書きから作った JSON とこれが同じなら、意味は同じ（足された欄・帯や箱や線の順・同じ行の重なりも違いになる。review-6 の指摘 2）。
 */
function canonical(json: FigureJson, drafted: Drafted): string {
  const copy = JSON.parse(JSON.stringify(json)) as Record<string, unknown>;
  for (const [list, fields] of Object.entries(drafted.placement)) {
    for (const item of (copy[list] ?? []) as Record<string, unknown>[]) {
      for (const f of fields) if (!(list === 'nodes' && f === 'col' && drafted.fixed.has(String(item.id)))) delete item[f];
    }
  }
  const sort = (v: unknown): unknown => Array.isArray(v) ? v.map(sort) : v !== null && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sort((v as Record<string, unknown>)[k])])) : v;
  return JSON.stringify(sort(copy));
}

/** JSON の意味が下書きと同じかを見る。違う所の行（下書きの側・JSON の側）を返す（同じなら空）。 */
export function meaningDiff(drafted: Drafted, json: FigureJson): string[] {
  if (canonical(drafted.json, drafted) === canonical(json, drafted)) return [];
  const want = drafted.meaning(drafted.json);
  const have = drafted.meaning(json);
  const lines: string[] = [];
  for (const w of want) if (!have.includes(w)) lines.push(`下書き: ${w}`);
  for (const h of have) if (!want.includes(h)) lines.push(`JSON: ${h}`);
  return lines.length > 0 ? lines : ['JSON: 位置の欄のほかに、下書きから作った JSON と違う所がある（足された欄・帯や箱や線の順・同じ行の重なりなど）'];
}
