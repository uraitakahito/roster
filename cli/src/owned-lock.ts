// 持ち主の印を持つ folder の lock（AI-65）。課題の場所の repo の lock（review-place.ts）と、run の lock（review-run.ts）が使う。
// lock は folder で、中に持ち主の印（`<pid>.<uuid>` の名の file）を 1 つだけ持つ。印の中身は、使う側が書く字（pid・JSON の note）。
// 取るのは rename、消すのは見た印の unlink なので、2 者が同時に同じ古い lock を「古い」と見ても、後の者は先の者が取り直した lock
// （印の名が違う）を消さない（folder ごと消すと、後の者が先の者の lock を消して、2 者が同時に中に入った）。
import { randomUUID } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, renameSync, rmdirSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** fs の誤りの code が codes のどれかか。 */
function codeIn(e: unknown, ...codes: string[]): boolean {
  return codes.includes((e as NodeJS.ErrnoException).code ?? '');
}

/** pid の process が居るか。 */
export function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  }
  catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/** この process の、lock を取る 1 回ごとの印の名（2 度と出ない）。 */
export function newLockOwner(): string {
  return `${process.pid}.${randomUUID()}`;
}

/**
 * lock を取ってみる。owner の名の印（中身は text）を入れた途中の folder を作り、rename で lock の名に置く。
 * rename は、lock が無いか空の folder（持ち主が印を消した後）の時だけ通り、印の在る lock には ENOTEMPTY（Linux は EEXIST も）で落ちる。
 * 印の無い lock がいつも無いので、「中身がまだ書かれていない lock」を時刻で見分ける要が無い。
 * mkdir と rename の間に殺されると途中の folder（`<lock>.<owner>`）が残るが、名が一意なので取り合いは止めず、課題の場所ごと消える。
 */
export function tryTakeLock(lock: string, owner: string, text: string): boolean {
  const draft = `${lock}.${owner}`;
  mkdirSync(draft);
  try {
    writeFileSync(join(draft, owner), text);
    renameSync(draft, lock);
    return true;
  }
  catch (e) {
    rmSync(draft, { recursive: true, force: true });
    if (codeIn(e, 'ENOTEMPTY', 'EEXIST')) return false;
    throw e;
  }
}

/** lock の持ち主の印の名と、その中身（前のバージョンの lock は、印の名が `pid`・`note.json`）。lock が今消えた・空なら undefined。 */
export function lockHolder(lock: string): { owner: string, text: string } | undefined {
  try {
    const owner = readdirSync(lock)[0];
    return owner === undefined ? undefined : { owner, text: readFileSync(join(lock, owner), 'utf8') };
  }
  catch (e) {
    if (codeIn(e, 'ENOENT')) return undefined;
    throw e;
  }
}

/**
 * owner の印を消して lock を手放す（古い lock を消すのも同じ）。消すのは名指した印だけなので、ほかの者が取り直した lock には触れない。
 * 印が無ければ（ほかの者が先に消した）何もせず false。印を消した後の空の folder は、ほかの者が rename で上書きしうるので、消せなければそのままにする。
 */
export function dropLock(lock: string, owner: string): boolean {
  try {
    unlinkSync(join(lock, owner));
  }
  catch (e) {
    if (codeIn(e, 'ENOENT')) return false;
    throw e;
  }
  try {
    rmdirSync(lock);
  }
  catch (e) {
    if (!codeIn(e, 'ENOENT', 'ENOTEMPTY', 'EEXIST')) throw e;
  }
  return true;
}
