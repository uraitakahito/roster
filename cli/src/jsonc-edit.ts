// 設定の file（JSONC）に、コメントと並びを残したまま書き足す（roster start が共有の物の宣言を写す時。t-c36s）。
// 依存を足さない（jsonc.ts と同じ訳）。jsonc.ts の「コメントと末尾のカンマを同じ長さの空白に替える」形で、元の text の位置のまま値の在り処を引き、
// 元の text のその位置に字を継ぎ足す（消すのは、手続きの値の字を替える時だけ）。
import type { Guard } from './config.ts';
import { blankJsonc, parseJsonc, stringEnd } from './jsonc.ts';
import { TpmError } from './skill-sets.ts';

/** 書く宣言 1 つ（守りの欄と、持ち主の欄。t-sgnw）。 */
export interface InfraDecl {
  guard: Guard
  match: string[]
  /** 持ち主の project の folder の名（merge では、在れば値を替え、無ければ match の後ろに足す）。 */
  owner?: string
}

/** 書き足す中身。 */
export interface ConfigEdit {
  /** 一番外に足す castlist の宛先（在れば足さない）。 */
  castlist?: string
  /** 一番外に足す上司の Director の project の folder の名（在れば足さない。roster の入口が組織を組む時。AI-148）。 */
  director?: string
  /** infra に足す名（在る名は merge に入れる）。 */
  add: Record<string, InfraDecl>
  /** infra に在る名に合わせる物: guard は書く値（今と同じなら替えない）、match は今の配列の後ろに足す項目。 */
  merge: Record<string, InfraDecl>
}

interface Member {
  key: string
  keyStart: number
  value: Node
}

interface Node {
  start: number
  end: number
  /** object と配列の閉じる字の位置。 */
  close?: number
  members?: Member[]
  items?: Node[]
}

const skipSpace = (t: string, i: number): number => {
  while (i < t.length && /\s/.test(t[i]!)) i++;
  return i;
};

/** 空白に替えた text（JSON.parse が読めた物）の i から値を 1 つ読み、在り処を返す。 */
function nodeAt(t: string, from: number): Node {
  const start = skipSpace(t, from);
  const c = t[start];
  if (c === '{' || c === '[') {
    const object = c === '{';
    const members: Member[] = [];
    const items: Node[] = [];
    let i = skipSpace(t, start + 1);
    if (t[i] !== (object ? '}' : ']')) {
      for (;;) {
        i = skipSpace(t, i);
        if (object) {
          const keyEnd = stringEnd(t, i);
          const key = JSON.parse(t.slice(i, keyEnd)) as string;
          const value = nodeAt(t, skipSpace(t, keyEnd) + 1);
          members.push({ key, keyStart: i, value });
          i = value.end;
        }
        else {
          const item = nodeAt(t, i);
          items.push(item);
          i = item.end;
        }
        i = skipSpace(t, i);
        if (t[i] !== ',') break;
        i++;
      }
    }
    return { start, end: i + 1, close: i, ...(object ? { members } : { items }) };
  }
  if (c === '"') return { start, end: stringEnd(t, start) };
  const literal = /^[^\s,}\]]+/.exec(t.slice(start))?.[0] ?? '';
  return { start, end: start + literal.length };
}

interface Insert {
  at: number
  text: string
  /** 替える時の終わり（無ければ継ぎ足す）。 */
  end?: number
}

/** 足す欄 1 つ。indent を受けて字を返す（中に object を持つ欄が、中の字を同じ深さで並べるため）。 */
interface Entry {
  render: (indent: string) => string
  /** 行末に note のコメントを付けるか。 */
  noted: boolean
}

const declText = (name: string, d: InfraDecl): string =>
  `${JSON.stringify(name)}: { "guard": ${JSON.stringify(d.guard)}, "match": [${d.match.map(m => JSON.stringify(m)).join(', ')}]${d.owner === undefined ? '' : `, "owner": ${JSON.stringify(d.owner)}`} }`;

/** text の位置 i の行の頭の位置。 */
const lineStartOf = (text: string, i: number): number => text.lastIndexOf('\n', i - 1) + 1;

/** object（obj）の終わりに欄を足す。欄は 1 つ 1 行で、行末に note のコメントを付ける。 */
function insertMembers(text: string, comments: string, obj: Node, entries: Entry[], note: string): Insert[] {
  const close = obj.close!;
  const inserts: Insert[] = [];
  const last = obj.members!.at(-1);
  // 前の欄の後ろにカンマが無ければ足す（末尾のカンマが在れば、そのまま）。カンマはコメントを空白に替えた text で探す。
  if (last !== undefined && !comments.slice(last.value.end, close).includes(',')) inserts.push({ at: last.value.end, text: ',' });
  const closeLine = lineStartOf(text, close);
  const closeIndent = /^[ \t]*/.exec(text.slice(closeLine))![0];
  const memberLine = last === undefined ? undefined : lineStartOf(text, last.keyStart);
  const indent = memberLine !== undefined && comments.slice(memberLine, last!.keyStart).trim() === ''
    ? text.slice(memberLine, last!.keyStart)
    : `${closeIndent}  `;
  const lines = entries.map((e, k) => `${indent}${e.render(indent)}${k < entries.length - 1 ? ',' : ''}${e.noted ? ` // ${note}` : ''}`);
  // 閉じる字が行の頭（空白とコメントの後）に在れば、その行の前に足す。そうでなければ（1 行の file・{}）、閉じる字の前で行を分ける。
  if (comments.slice(closeLine, close).trim() === '') inserts.push({ at: closeLine, text: `${lines.join('\n')}\n` });
  else inserts.push({ at: close, text: `\n${lines.join('\n')}\n${closeIndent}` });
  return inserts;
}

/**
 * 設定の file の text に、castlist の宛先・director の欄と infra の宣言を書き足した text を返す。コメント・空行・欄の並びは残す。
 * text が空かコメントだけなら、後ろに object を足す。一番外が object でない text・読めない text は TpmError。
 * note は、足した行の行末に付けるコメントの字（「roster start が写した（日付）」）。
 */
export function editRolesConfig(text: string, edit: ConfigEdit, note: string): string {
  // 行の終わりが CRLF の file は、LF にして書き足し、CRLF に戻す（足す行の終わりを元に揃える。review-3 の指摘 6）。
  if (text.includes('\r\n')) return editLf(text.replaceAll('\r\n', '\n'), edit, note).replaceAll('\n', '\r\n');
  return editLf(text, edit, note);
}

function editLf(text: string, edit: ConfigEdit, note: string): string {
  let empty: boolean;
  try {
    empty = blankJsonc(text).both.trim() === '';
    if (!empty) parseJsonc(text);
  }
  catch (e) {
    throw new TpmError(`設定を JSONC として読めないので、書き足しません: ${(e as Error).message}`);
  }
  const base = empty ? `${text}${text === '' || text.endsWith('\n') ? '' : '\n'}{\n}\n` : text;
  const { comments, both } = blankJsonc(base);
  const root = nodeAt(both, 0);
  if (root.members === undefined) throw new TpmError('設定の一番外が object（{ … }）でないので、書き足しません');
  const inserts: Insert[] = [];
  const top: Entry[] = [];
  if (edit.castlist !== undefined && !root.members.some(m => m.key === 'castlist')) {
    top.push({ render: () => `"castlist": ${JSON.stringify(edit.castlist)}`, noted: true });
  }
  if (edit.director !== undefined && !root.members.some(m => m.key === 'director')) {
    top.push({ render: () => `"director": ${JSON.stringify(edit.director)}`, noted: true });
  }
  const adds = Object.entries(edit.add);
  const infra = root.members.find(m => m.key === 'infra');
  if (infra === undefined) {
    if (adds.length > 0) {
      top.push({
        render: indent => `"infra": {\n${adds.map(([name, d], k) => `${indent}  ${declText(name, d)}${k < adds.length - 1 ? ',' : ''} // ${note}`).join('\n')}\n${indent}}`,
        noted: false,
      });
    }
  }
  else {
    if (infra.value.members === undefined) throw new TpmError('設定の infra が object（{ … }）でないので、書き足しません');
    if (adds.length > 0) inserts.push(...insertMembers(base, comments, infra.value, adds.map(([name, d]) => ({ render: () => declText(name, d), noted: true })), note));
    for (const [name, d] of Object.entries(edit.merge)) {
      const env = infra.value.members.find(m => m.key === name)?.value;
      const guard = env?.members?.find(m => m.key === 'guard')?.value;
      const match = env?.members?.find(m => m.key === 'match')?.value;
      if (guard === undefined || match?.items === undefined) throw new TpmError(`設定の infra.${name} に guard か match（配列）が無いので、合わせられません`);
      if (JSON.parse(both.slice(guard.start, guard.end)) !== d.guard) inserts.push({ at: guard.start, end: guard.end, text: JSON.stringify(d.guard) });
      // match の最後の項目の後ろに足す（空の配列なら、閉じる字の前に）。
      const lastItem = match.items.at(-1);
      const items = d.match.map(m => JSON.stringify(m)).join(', ');
      if (d.match.length > 0) inserts.push(lastItem === undefined ? { at: match.close!, text: items } : { at: lastItem.end, text: `, ${items}` });
      // 持ち主: 在れば値を替え（同じなら替えない）、無ければ match の配列の後ろに足す（t-sgnw）。
      if (d.owner !== undefined) {
        const owner = env?.members?.find(m => m.key === 'owner')?.value;
        if (owner === undefined) inserts.push({ at: match.end, text: `, "owner": ${JSON.stringify(d.owner)}` });
        else if (JSON.parse(both.slice(owner.start, owner.end)) !== d.owner) inserts.push({ at: owner.start, end: owner.end, text: JSON.stringify(d.owner) });
      }
    }
  }
  if (top.length > 0) inserts.push(...insertMembers(base, comments, root, top, note));
  // 後ろから当てる（前の位置がずれない）。同じ位置は、足した順に並ぶよう逆から当てる。
  let out = base;
  for (const ins of inserts.map((ins, k) => ({ ins, k })).sort((a, b) => b.ins.at - a.ins.at || b.k - a.k).map(x => x.ins)) {
    out = out.slice(0, ins.at) + ins.text + out.slice(ins.end ?? ins.at);
  }
  return out;
}

/**
 * 設定の file の text の、一番外の欄（infra・mcp など）の中の名ごとの値を置き換えた text を返す（roster infra adopt。local-13 の段 2）。
 * edits は 欄 → 名 → 値（null は名を消す）。在る名は値の字だけを替え、無い名は欄の終わりに足し、無い欄は一番外に足す。ほかの名・欄・コメントは残す。
 * 読めない text・一番外か欄が object でない text は TpmError。
 */
export function replaceNamed(text: string, edits: Record<string, Record<string, unknown>>): string {
  const lf = text.includes('\r\n');
  const out = replaceNamedLf(lf ? text.replaceAll('\r\n', '\n') : text, edits);
  return lf ? out.replaceAll('\n', '\r\n') : out;
}

function replaceNamedLf(text: string, edits: Record<string, Record<string, unknown>>): string {
  let empty: boolean;
  try {
    empty = blankJsonc(text).both.trim() === '';
    if (!empty) parseJsonc(text);
  }
  catch (e) {
    throw new TpmError(`設定を JSONC として読めないので、書き替えません: ${(e as Error).message}`);
  }
  const base = empty ? `${text}${text === '' || text.endsWith('\n') ? '' : '\n'}{\n}\n` : text;
  const { comments, both } = blankJsonc(base);
  const root = nodeAt(both, 0);
  if (root.members === undefined) throw new TpmError('設定の一番外が object（{ … }）でないので、書き替えません');
  const inserts: Insert[] = [];
  const top: Entry[] = [];
  for (const [field, named] of Object.entries(edits)) {
    const kept = Object.entries(named).filter(([, v]) => v !== null);
    const member = root.members.find(m => m.key === field);
    if (member === undefined) {
      if (kept.length > 0) {
        top.push({ render: indent => `${JSON.stringify(field)}: {\n${kept.map(([name, v], k) => `${indent}  ${JSON.stringify(name)}: ${JSON.stringify(v)}${k < kept.length - 1 ? ',' : ''}`).join('\n')}\n${indent}}`, noted: false });
      }
      continue;
    }
    const obj = member.value;
    if (obj.members === undefined) throw new TpmError(`設定の ${field} が object（{ … }）でないので、書き替えません`);
    const adds: Entry[] = [];
    for (const [name, value] of Object.entries(named)) {
      const at = obj.members.findIndex(m => m.key === name);
      const had = obj.members[at];
      if (had === undefined) {
        if (value !== null) adds.push({ render: () => `${JSON.stringify(name)}: ${JSON.stringify(value)}`, noted: false });
        continue;
      }
      if (value !== null) {
        inserts.push({ at: had.value.start, end: had.value.end, text: JSON.stringify(value) });
        continue;
      }
      // 名を消す: 後ろにカンマがあれば、そのカンマまで消す。終わりの名（後ろにカンマが無い）は名だけを消し、前の名との間のカンマは、
      // 足す名が無ければ消し、在れば足す名との間のカンマとして残す（insertMembers は元の字のカンマを見て足さない。review-9 の指摘 5）。
      // 消すのはカンマの字だけで、前の名の後ろのコメントは残す。
      const next = obj.members[at + 1];
      const after = comments.slice(had.value.end, next?.keyStart ?? obj.close!);
      const comma = after.indexOf(',');
      if (comma >= 0) {
        inserts.push({ at: had.keyStart, end: had.value.end + comma + 1, text: '' });
        continue;
      }
      inserts.push({ at: had.keyStart, end: had.value.end, text: '' });
      const prev = obj.members[at - 1];
      const adding = Object.entries(named).some(([n, v]) => v !== null && !obj.members!.some(m => m.key === n));
      if (prev !== undefined && named[prev.key] !== null && !adding) {
        const before = comments.slice(prev.value.end, had.keyStart).indexOf(',');
        if (before >= 0) inserts.push({ at: prev.value.end + before, end: prev.value.end + before + 1, text: '' });
      }
    }
    // 足す名は、消さずに残る名の後ろに続ける（消す名の後ろにカンマを足さない）。
    if (adds.length > 0) inserts.push(...insertMembers(base, comments, { ...obj, members: obj.members.filter(m => named[m.key] !== null) }, adds, ''));
  }
  if (top.length > 0) inserts.push(...insertMembers(base, comments, root, top, ''));
  let out = base;
  for (const ins of inserts.map((ins, k) => ({ ins, k })).sort((a, b) => b.ins.at - a.ins.at || b.k - a.k).map(x => x.ins)) {
    out = out.slice(0, ins.at) + ins.text + out.slice(ins.end ?? ins.at);
  }
  return out;
}
