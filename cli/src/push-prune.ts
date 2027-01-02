// 古い push の確かめの log の folder（状態の folder の push/<時刻>-<Key>/）を片付ける（AI-142）。
// folder は roster push 1 回ごとに 1 つ増え、消す処理が無かった（2027-01-02 に 2,106 個・109 MB）。
// 状態の folder の下の folder と file が多いほど、その folder を歩く物と fseventsd の手間が増えるので、7 日より前の回を消す。
// 消すのは、pushes.jsonl に記録が在り、その記録に確かめが 1 つ以上あって、どれも落ちていない回だけ（落ちた確かめの記録は log の path を持つ。
// たまに落ちる試験を探す処理が、この記録を読む）。記録の無い回（途中で止まった push）と、確かめの記録が空の回（共有の target の touch に落ちて断った回。
// その前の確かめが落ちていても記録に残らない）は、落ちた log が入っていうるので残す。名の頭の時刻を読めない folder と、
// 台帳の件（ledger/incidents/）が path を指す回（監査の証拠）も残す。置き場のページは読まない（監査の時系列などが指す回は、台帳の件も指す）。
// 台帳を 1 つの folder に移す前の環境（件が project ごとの incidents/ に在る）では、台帳を読み切れないので片付けない。
// 片付けは確かめを流す回に 1 日に 1 度まで（状態の folder の push-prune.jsonc に時刻を残す）。
import { readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { Context } from './context.ts';
import { ledgerBlocked, ledgerDir } from './incidents.ts';

/** これより前の回の folder を消す（日）。 */
export const PUSH_LOG_DAYS = 7;
/** 片付けの間隔（ミリ秒）。 */
export const PRUNE_EVERY_MS = 24 * 60 * 60 * 1000;
/** 片付けた時刻の印（状態の folder）。 */
export const PRUNE_MARK = 'push-prune.jsonc';

/** 片付けの印の中身。 */
interface PruneMark {
  at: string
  removed: number
}

/** folder の名の頭の時刻（push.ts が `toISOString()` の `:` と `.` を `-` にして付ける）。 */
const STAMP = /^(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z-/;
/** 台帳の件の字の中の、push の log の folder を指す path（名の頭の時刻まで。頭の / の有る無しに依らず当てる。残しすぎの向きに倒す）。 */
const LEDGER_PATH = /push\/(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z)/g;

/** folder の名の頭の時刻。読めなければ undefined。 */
export function pushLogTime(name: string): Date | undefined {
  const m = STAMP.exec(name);
  if (m === null) return undefined;
  const t = new Date(`${m[1]}T${m[2]}:${m[3]}:${m[4]}.${m[5]}Z`);
  return Number.isNaN(t.getTime()) ? undefined : t;
}

/** 片付けが読む push の記録（pushes.jsonl の 1 行。push.ts の PushRecord のうち、回の folder と落ちた確かめを決める欄）。 */
export interface PushLogRecord {
  at: string
  key?: string
  checks: { log?: string }[]
}

/** 回の folder の名（push.ts が記録の at と Key から作る。Key の無い TPM メンバーは 'tpm'）。 */
export function pushLogName(at: string, key: string | undefined): string {
  return `${at.replace(/[:.]/g, '-')}-${key ?? 'tpm'}`;
}

/** 片付けの結果。 */
export interface PruneResult {
  /** 消した（dryRun では、消す）folder の名。 */
  removed: string[]
  /**
   * 7 日より前でも残した数（落ちた確かめのある回・記録の無い回か確かめの記録が空の回・台帳が指す回）と、名を読めない folder の数。
   */
  kept: { failed: number, unrecorded: number, ledger: number, unreadable: number }
  /** 消した（消す）folder の大きさの合計（バイト）。dryRun の時だけ数える。 */
  bytes?: number
}

/** folder の中の file の大きさの合計（読めない物は 0）。 */
function sizeOf(dir: string): number {
  let total = 0;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    try {
      total += e.isDirectory() ? sizeOf(p) : statSync(p).size;
    }
    catch {
      // 消えた・読めない file は数えない
    }
  }
  return total;
}

/** 台帳の件が指す push の log の folder の時刻（読めない件は飛ばす）。 */
function ledgerStamps(ctx: Pick<Context, 'state'>): Set<string> {
  const dir = join(ledgerDir(ctx), 'incidents');
  const found = new Set<string>();
  let names: string[];
  try {
    names = readdirSync(dir);
  }
  catch {
    return found;
  }
  for (const name of names) {
    let text: string;
    try {
      text = readFileSync(join(dir, name), 'utf8');
    }
    catch {
      continue;
    }
    for (const m of text.matchAll(LEDGER_PATH)) if (m[1] !== undefined) found.add(m[1]);
  }
  return found;
}

/**
 * 7 日より前の push の log の folder を消す（上の注の「消す」回だけ。ほかは残す）。
 * 前の片付けから 1 日たっていない時と、台帳を移す前の環境では、何もせず undefined（dryRun は 1 日の間を見ない）。
 * records は pushes.jsonl の記録を返す。消す候補が在る時だけ呼ぶ。
 * dryRun は、消さず・印も書かずに、消す folder と大きさを返す（本物で初めて消す前に数を見るため）。
 */
export function prunePushLogs(ctx: Pick<Context, 'state' | 'now'>, records: () => PushLogRecord[], options: { dryRun?: boolean } = {}): PruneResult | undefined {
  const dryRun = options.dryRun === true;
  const now = ctx.now();
  if (!dryRun) {
    const mark = ctx.state.read<PruneMark>(PRUNE_MARK);
    if (mark !== undefined && now.getTime() - new Date(mark.at).getTime() < PRUNE_EVERY_MS) return undefined;
  }
  if (ledgerBlocked(ctx) !== undefined) return undefined;
  const dir = join(ctx.state.dir, 'push');
  let names: string[];
  try {
    names = readdirSync(dir).sort();
  }
  catch {
    names = [];
  }
  const cutoff = now.getTime() - PUSH_LOG_DAYS * 24 * 60 * 60 * 1000;
  const result: PruneResult = { removed: [], kept: { failed: 0, unrecorded: 0, ledger: 0, unreadable: 0 }, ...(dryRun ? { bytes: 0 } : {}) };
  const old: string[] = [];
  for (const name of names) {
    const t = pushLogTime(name);
    if (t === undefined) result.kept.unreadable++;
    else if (t.getTime() < cutoff) old.push(name);
  }
  if (old.length > 0) {
    // 回ごとの記録の見立て。同じ名の記録が 2 つ在れば、残す側（落ちた > 空 > 通った）に倒す。
    const rank = { passed: 0, empty: 1, failed: 2 } as const;
    const seen = new Map<string, keyof typeof rank>();
    for (const r of records()) {
      const kind = r.checks.some(c => c.log !== undefined) ? 'failed' : r.checks.length === 0 ? 'empty' : 'passed';
      const name = pushLogName(r.at, r.key);
      const before = seen.get(name);
      if (before === undefined || rank[kind] > rank[before]) seen.set(name, kind);
    }
    const cited = ledgerStamps(ctx);
    for (const name of old) {
      const kind = seen.get(name);
      if (kind === 'failed') result.kept.failed++;
      else if (kind !== 'passed') result.kept.unrecorded++;
      else if (cited.has(name.slice(0, 24))) result.kept.ledger++;
      else {
        const p = join(dir, name);
        if (dryRun) result.bytes = (result.bytes ?? 0) + sizeOf(p);
        else rmSync(p, { recursive: true, force: true });
        result.removed.push(name);
      }
    }
  }
  if (!dryRun) ctx.state.write(PRUNE_MARK, { at: now.toISOString(), removed: result.removed.length } satisfies PruneMark);
  return result;
}
