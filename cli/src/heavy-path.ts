// CPU の割り当ての判じを、host の file の仕組み（手の道）とサービス（resource-scheduler。サービスの道）のどちらでするかの印（AI-130 の段 9b）。
// 印は、記録の隣の 1 つの file（resource-scheduler-path.jsonc）。無ければ手の道。写しを送る印（resource-scheduler.jsonc）とは別の物:
// 写しは手の道の間に貯める物で、サービスの道では、判じと書きをサービスがする。
// 印を置く・外すのは DevOps Engineer メンバーの切り替えの命令だけ（手で書かない）。
// 読めない印は、どちらの道とも読まずに断る（読めない印で手の道へ落ちると、サービスの道の間に host の記録へ書いてしまう）。
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseJsonc } from './jsonc.ts';
import { TpmError } from './skill-sets.ts';

/** 道の印の file の名（記録の隣）。 */
export const PATH_MARK = 'resource-scheduler-path.jsonc';

/** 同じ host の中の URL だけ（resource-scheduler.ts の LOCAL_SCHEDULER_URL と同じ形。ここは client を引かないように、形だけを持つ）。 */
const LOCAL_URL = /^http:\/\/(127\.0\.0\.1|localhost):[0-9]{1,5}\/?$/;

/** サービスの道の印。 */
export interface PathMark {
  /** resource-scheduler の URL。 */
  url: string
  /** サービスの道にした時刻。 */
  since: string
  /** 替えた者（名簿の Key）。 */
  by: string
}

/** 道の印を読む。file が無ければ undefined（手の道）。在るのに読めない・形が違う時は断る。 */
export function readPath(dir: string): PathMark | undefined {
  let text: string;
  try {
    text = readFileSync(join(dir, PATH_MARK), 'utf8');
  }
  catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw new TpmError(`道の印（${join(dir, PATH_MARK)}）を読めません（${e instanceof Error ? e.message : String(e)}）。手の道かサービスの道かが分からないので、何もしていません。DevOps Engineer メンバーに知らせてください（roster ask devops）`);
  }
  let mark: Partial<PathMark> | null;
  try {
    mark = parseJsonc(text) as Partial<PathMark> | null;
  }
  catch (e) {
    throw new TpmError(`道の印（${join(dir, PATH_MARK)}）が JSON の形でありません（${e instanceof Error ? e.message : String(e)}）。手の道かサービスの道かが分からないので、何もしていません。DevOps Engineer メンバーに知らせてください（roster ask devops）`);
  }
  if (typeof mark !== 'object' || mark === null || typeof mark.url !== 'string' || !LOCAL_URL.test(mark.url)) {
    throw new TpmError(`道の印（${join(dir, PATH_MARK)}）の url が、同じ host の URL（http://127.0.0.1:<口>）でありません。手の道かサービスの道かが分からないので、何もしていません。DevOps Engineer メンバーに知らせてください（roster ask devops）`);
  }
  return { url: mark.url, since: typeof mark.since === 'string' ? mark.since : '', by: typeof mark.by === 'string' ? mark.by : '' };
}

/** 道の印を置く（隣に書いてから名を替える）。 */
export function writePath(dir: string, mark: PathMark): void {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, PATH_MARK);
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(mark, null, 2)}\n`);
  renameSync(tmp, file);
}

/** 道の印を外す（無ければ何もしない）。 */
export function removePath(dir: string): void {
  rmSync(join(dir, PATH_MARK), { force: true });
}

/**
 * 手の道の書く操作が、記録の鍵の中で呼ぶ: 印がサービスの道なら、書かずに断る
 * （鍵を待つ間に DevOps Engineer メンバーがサービスの道へ切り替えた時に、host の記録へ書かないため）。
 */
export function refuseOnServicePath(dir: string, what: string): void {
  const mark = readPath(dir);
  if (mark !== undefined) throw new TpmError(`${what}を書いていません: 今はサービスの道です（${mark.since} に ${mark.by} が切り替えた）。同じ命令を打ち直してください（サービスに頼みます）`);
}
