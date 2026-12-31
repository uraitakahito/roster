// CPU の割り当てと流した回の記録の写しを、resource-scheduler（CPU の割り当てのサービス。AI-130 の段 6）へ送るための控え。
// 正は今の file（load-permits.md・heavy-runs.jsonl）のまま。記録を書く 3 つの所（heavy.ts の givePermit・removePermit、heavy-runs.ts の withRuns）が、
// 記録の鍵の中で、書いた中身と同じ物を「送る物」としてここに 1 件 1 file で控える（鍵の中なので、控えの順は鍵ごとに書いた順と同じ。
// 割り当ての鍵と回の鍵の間は時計の順で、回の始めに添えた割り当ての写しが、その割り当ての終わり（end）の写しより後に届きうる。サービスは、終わった割り当てへ届いた生きている写しを受け流す）。
// 送るのは heavy-mirror.ts（鍵の外・命令の終わり）。ここは file を書くだけで、網は使わない（guard の中でも呼ばれる。guard は送らずに終わる）。
// 写しを送るかは、記録の隣の印（resource-scheduler.jsonc）で決まる。印が無ければ何も控えない（試験と、サービスの無い環境）。
// 印を置く・外すのは DevOps Engineer メンバー（roster heavy mirror on・off）。
// サービスの道（道の印 heavy-path.ts が在る間。AI-130 の段 9b）では、判じと書きはサービスがするので、控えるのは host が判じて流した回
// （roster push の確かめの回・守りが素で通した回）と、サービスへまだ届いていない「回の終わり」だけ（servicePart）。送り先は道の印の URL。
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Permit, Removal } from './heavy.ts';
import { readPath } from './heavy-path.ts';
import type { RunEnd, RunStart } from './heavy-runs.ts';
import { parseJsonc } from './jsonc.ts';

/** 写しを送る印の file の名（記録の隣）。 */
export const MIRROR_MARK = 'resource-scheduler.jsonc';
/** 送る物の控えの folder（記録の隣。1 件 1 file。名の順が書いた順）。 */
export const MIRROR_OUTBOX = 'resource-scheduler-outbox';

/** 写しを送る印。 */
export interface MirrorMark {
  /** resource-scheduler の URL。 */
  url: string
  /** 印を置いた時刻（これより前の記録は送っていない）。 */
  since: string
  /** 印を置いた者（名簿の Key）。 */
  by: string
}

/** 割り当ての写し（resource-scheduler の PermitRecord の形。時刻は UTC の字）。 */
export interface PermitCopy {
  key: string
  project: string
  what: string
  from: string
  until: string
  light?: true
  raw?: true
  holdsPushes?: true
  kinds?: string[]
  runs?: number
  per30?: number
  /** 消した時刻と消し方（消した割り当ての写し）。 */
  removed?: string
  removedHow?: Removal
}

/** 回の写し（resource-scheduler の RunRecord の形。時刻は UTC の字）。 */
export interface RunCopy {
  id: string
  key: string
  project: string
  role?: string
  kind: string
  mode: RunStart['mode']
  at: string
  /** 割り当ての始まり（割り当ての内の回と、素で打った回）。 */
  permitFrom?: string
  light?: true
  worktree: string
  repo?: string
  dir: string
  shape: string
  print?: string
  target?: string
  command: string
  load1: number
  pid?: number
  pidStarted?: string
  /** 心拍（heavy-mirror.ts が、流れている間に足して送る）。 */
  beat?: string
  ended?: string
  seconds?: number
  status?: number
  signal?: string
  stopped?: string
  stuck?: true
  built?: number
}

/** サービスが始まりを記した回の終わり（resource-scheduler の EndRun の入力。サービスの道の間に控える）。 */
export interface EndCopy {
  id: string
  /** 回が終わった時刻（遅れて送る時も、host が見た時刻を添える）。 */
  ended: string
  seconds: number
  status?: number
  signal?: string
  stopped?: string
  stuck?: boolean
  built?: number
}

/**
 * 送る物 1 件。permits・runs は resource-scheduler の ImportRecords の入力（割り当てを先に、回を後に入れる）。
 * end は EndRun で送る「回の終わり」（1 件に 1 つ。permits・runs とは同じ件に入れない）。
 */
export interface MirrorEntry {
  permits?: PermitCopy[]
  runs?: RunCopy[]
  end?: EndCopy
}

/** 送る物が空か。 */
export const emptyEntry = (entry: MirrorEntry): boolean => (entry.permits ?? []).length === 0 && (entry.runs ?? []).length === 0 && entry.end === undefined;

/**
 * サービスの道の間に送ってよい分だけにする: host が判じて流した回（push の確かめ・素の回）と、回の終わり。
 * 割り当てと、ほかの回（サービスが判じて記した回）は落とす（サービスは、判じを通らない割り当てと回を受けない）。
 */
export function servicePart(entry: MirrorEntry): MirrorEntry {
  const runs = (entry.runs ?? []).filter(r => r.mode === 'push' || r.mode === 'raw');
  return { ...(runs.length === 0 ? {} : { runs }), ...(entry.end === undefined ? {} : { end: entry.end }) };
}

/** 手の道の間に送ってよい分だけにする: 割り当てと回の写し（回の終わりは、サービスの道の物なので落とす。終わりの行は host の記録に在る）。 */
export function manualPart(entry: MirrorEntry): MirrorEntry {
  return { ...(entry.permits === undefined ? {} : { permits: entry.permits }), ...(entry.runs === undefined ? {} : { runs: entry.runs }) };
}

/** 回の終わりの行を、サービスへ送る形にする。 */
export function endCopy(end: RunEnd): EndCopy {
  return {
    id: end.id,
    ended: end.end,
    seconds: Number.isFinite(end.seconds) && end.seconds >= 0 ? end.seconds : 0,
    ...(end.status === null ? {} : { status: end.status }),
    ...(end.signal === undefined ? {} : { signal: oneLine(end.signal, TEXT_MAX, '?') }),
    ...(end.stopped === undefined ? {} : { stopped: oneLine(end.stopped, TEXT_MAX, '?') }),
    ...((end.stuck ?? []).length === 0 ? {} : { stuck: true }),
    ...(end.built === undefined || !Number.isFinite(end.built) || end.built < 0 ? {} : { built: end.built }),
  };
}

/** 写しの送り先。service は、サービスの道か（道の印の URL）。印が 2 つとも無ければ undefined（送らない）。読めない道の印は断る（readPath）。 */
export function mirrorTarget(dir: string): { url: string, service: boolean } | undefined {
  const path = readPath(dir);
  if (path !== undefined) return { url: path.url, service: true };
  const mark = readMark(dir);
  return mark === undefined ? undefined : { url: mark.url, service: false };
}

/** 印を読む。無い・読めない・形が違う時は undefined（写しを送らない）。 */
export function readMark(dir: string): MirrorMark | undefined {
  let text: string;
  try {
    text = readFileSync(join(dir, MIRROR_MARK), 'utf8');
  }
  catch {
    return undefined;
  }
  try {
    const mark = parseJsonc(text) as Partial<MirrorMark> | null;
    if (typeof mark !== 'object' || mark === null || typeof mark.url !== 'string' || mark.url === '') return undefined;
    return { url: mark.url, since: typeof mark.since === 'string' ? mark.since : '', by: typeof mark.by === 'string' ? mark.by : '' };
  }
  catch {
    return undefined;
  }
}

/** 印を置く（隣に書いてから名を替える）。 */
export function writeMark(dir: string, mark: MirrorMark): void {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, MIRROR_MARK);
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(mark, null, 2)}\n`);
  renameSync(tmp, file);
}

/** 印を外す（無ければ何もしない）。 */
export function removeMark(dir: string): void {
  rmSync(join(dir, MIRROR_MARK), { force: true });
}

/** サービスが 1 行として受ける字にする（改行を空白にし、長さを切る。空なら代わりの字）。 */
const oneLine = (text: string, max: number, empty: string): string => {
  const flat = text.replaceAll(/[\r\n]+/g, ' ').trim().slice(0, max);
  return flat === '' ? empty : flat;
};

/** サービスの字の長さの上限（名は 200 字・ほかは 1000 字）。 */
const NAME_MAX = 200;
const TEXT_MAX = 1000;

/** 割り当ての行を写しにする。removed は消した時（時刻と消し方）。 */
export function permitCopy(p: Permit, removed?: { at: Date, how: Removal }): PermitCopy {
  return {
    key: p.key,
    project: oneLine(p.project, NAME_MAX, '?'),
    what: oneLine(p.what, TEXT_MAX, '?'),
    from: p.from,
    until: p.until,
    ...(p.light === true ? { light: true as const } : {}),
    ...(p.raw === true ? { raw: true as const } : {}),
    ...(p.holdsPushes === true ? { holdsPushes: true as const } : {}),
    ...(p.kinds === undefined ? {} : { kinds: [...p.kinds] }),
    ...(p.runs === undefined ? {} : { runs: p.runs }),
    ...(p.per30 === undefined ? {} : { per30: p.per30 }),
    ...(removed === undefined ? {} : { removed: removed.at.toISOString(), removedHow: removed.how }),
  };
}

/** 回の始めの行（と、在れば終わりの行）を写しにする。 */
export function runCopy(s: RunStart, end?: RunEnd): RunCopy {
  return {
    id: s.id,
    key: s.key,
    project: oneLine(s.project, NAME_MAX, '?'),
    ...(s.role === undefined ? {} : { role: oneLine(s.role, NAME_MAX, '?') }),
    kind: s.kind,
    mode: s.mode,
    at: s.at,
    ...(s.slot === undefined ? {} : { permitFrom: s.slot }),
    ...(s.light === true ? { light: true as const } : {}),
    worktree: oneLine(s.worktree, TEXT_MAX, '?'),
    ...(s.repo === undefined ? {} : { repo: oneLine(s.repo, TEXT_MAX, '?') }),
    dir: oneLine(s.dir, TEXT_MAX, '.'),
    shape: oneLine(s.shape, TEXT_MAX, s.kind),
    ...(s.print === '' ? {} : { print: oneLine(s.print, TEXT_MAX, '') }),
    ...(s.target === undefined ? {} : { target: oneLine(s.target, TEXT_MAX, '?') }),
    command: oneLine(s.command, TEXT_MAX, s.kind),
    load1: Number.isFinite(s.load) && s.load >= 0 ? s.load : 0,
    ...(s.pid === undefined ? {} : { pid: s.pid }),
    ...(s.started === undefined ? {} : { pidStarted: oneLine(s.started, NAME_MAX, '?') }),
    ...(end === undefined
      ? {}
      : {
          ended: end.end,
          ...(Number.isFinite(end.seconds) && end.seconds >= 0 ? { seconds: end.seconds } : {}),
          ...(end.status === null ? {} : { status: end.status }),
          ...(end.signal === undefined ? {} : { signal: oneLine(end.signal, TEXT_MAX, '?') }),
          ...(end.stopped === undefined ? {} : { stopped: oneLine(end.stopped, TEXT_MAX, '?') }),
          ...((end.stuck ?? []).length === 0 ? {} : { stuck: true as const }),
          ...(end.built === undefined || !Number.isFinite(end.built) || end.built < 0 ? {} : { built: end.built }),
        }),
  };
}

/** この process が控えた folder（命令の終わりに、heavy-mirror.ts がここを送る）。 */
const queued = new Set<string>();

/** この process が控えた folder を渡し、空にする。 */
export function takeQueued(): string[] {
  const dirs = [...queued];
  queued.clear();
  return dirs;
}

/** 同じミリ秒に控えた物の順を保つ番号。 */
let serial = 0;

/**
 * 送る物を 1 件控える（写しの印か道の印が在る時だけ。道に合う分だけを控える）。記録の鍵の中で呼ぶ。
 * 誤りは投げない（写しの控えで、記録の書き込みを落とさない。控えられなかった物は送られず、file と写しを照らす時に見える）。
 */
export function queueMirror(dir: string, given: MirrorEntry): void {
  try {
    const target = mirrorTarget(dir);
    if (target === undefined) return;
    const entry = target.service ? servicePart(given) : manualPart(given);
    if (emptyEntry(entry)) return;
    const box = join(dir, MIRROR_OUTBOX);
    mkdirSync(box, { recursive: true });
    serial += 1;
    const name = `${String(Date.now()).padStart(13, '0')}-${String(process.pid).padStart(7, '0')}-${String(serial).padStart(4, '0')}.json`;
    const tmp = join(box, `.${name}.tmp`);
    writeFileSync(tmp, `${JSON.stringify(entry)}\n`);
    renameSync(tmp, join(box, name));
    queued.add(dir);
  }
  catch {
    // 控えられない時は送らない（記録は書けている）。
  }
}
