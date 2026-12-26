// 本物の状態の写しで、台帳の移し（roster incident migrate）を試す（AI-61 の計画の 3.9）。既定では skip。
// 流し方: 状態の base（~/.local/state/roster）から、移す project の状態の folder を一時の folder に写し（本物は読むだけ）、
//   LEDGER_MIGRATE_SAMPLE=<写した base> LEDGER_MIGRATE_KEEP=<番号を残す project の状態の folder の名> pnpm test test/ledger-sample.test.ts
// 写しをさらにこの試験の一時の folder へ写してから動かす（渡した写しも書き替えない）。roster は withoutRosterEnv で起こし、
// 状態・控え・置き場の folder を一時の folder に、NATS を使っていない port に、連携を file にする（本物の居場所・NATS・置き場に触れない）。
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test, vi } from 'vitest';
import { withoutRosterEnv } from '../src/env.ts';
import { parseJsonc } from '../src/jsonc.ts';
import { PROCESS_TIMEOUT } from './limits.ts';

// git と bin/roster を実の process で起こすので、環境が混んでいる時は CPU の順番待ちで 5 秒を越えうる。限りは limits.ts（AI-68）。
vi.setConfig({ testTimeout: PROCESS_TIMEOUT });

const sample = process.env.LEDGER_MIGRATE_SAMPLE;
const keep = process.env.LEDGER_MIGRATE_KEEP;
const entry = join(import.meta.dirname, '..', 'bin', 'roster');
const repo = join(import.meta.dirname, '..', '..');

/** folder の incidents/ の件（番号 → 中身）。 */
function incidentsIn(dir: string): Map<number, Record<string, unknown>> {
  const d = join(dir, 'incidents');
  const out = new Map<number, Record<string, unknown>>();
  let names: string[];
  try {
    names = readdirSync(d).filter(f => f.endsWith('.jsonc'));
  }
  catch {
    return out;
  }
  for (const f of names) {
    const v = parseJsonc(readFileSync(join(d, f), 'utf8')) as Record<string, unknown>;
    out.set(Number(v.n), v);
  }
  return out;
}

/** repo の docs・skill・教訓が引く「台帳 #n」の番号。 */
function citedNumbers(): number[] {
  const r = spawnSync('git', ['-C', repo, 'grep', '-hoE', '台帳 #[0-9]+', '--', 'docs-site/src', 'skill-sets', 'tasks'], { encoding: 'utf8' });
  return [...new Set(r.stdout.split('\n').map(l => /#(\d+)/.exec(l)?.[1]).filter(v => v !== undefined).map(Number))].sort((a, b) => a - b);
}

describe.skipIf(sample === undefined || keep === undefined)('本物の状態の写しで台帳を移す（LEDGER_MIGRATE_SAMPLE）', () => {
  test('断る・移す・突き合わせ・前の番号の引き・--check', () => {
    const base = realpathSync(mkdtempSync(join(tmpdir(), 'roster-ledger-sample-')));
    const roster = join(base, 'state', 'roster');
    mkdirSync(roster, { recursive: true });
    cpSync(sample ?? '', roster, { recursive: true });
    const project = join(base, 'project');
    mkdirSync(join(project, '.claude', 'roles'), { recursive: true });
    writeFileSync(join(project, '.claude', 'roles', 'config.jsonc'), JSON.stringify({ transport: 'file' }));
    const state = join(roster, keep ?? '');
    const env = {
      ...withoutRosterEnv(process.env),
      XDG_STATE_HOME: join(base, 'state'),
      XDG_DATA_HOME: join(base, 'data'),
      ROSTER_PAGES_DIR: join(base, 'pages'),
      ROSTER_NATS_URL: 'nats://127.0.0.1:1',
      ROSTER_PROJECT: project,
      ROSTER_STATE: state,
    };
    const run = (args: string[]) => spawnSync(entry, args, { cwd: project, encoding: 'utf8', env });
    const projects = readdirSync(roster).filter(n => incidentsIn(join(roster, n)).size > 0);
    const before = new Map(projects.map(p => [p, incidentsIn(join(roster, p))]));
    const total = [...before.values()].reduce((n, m) => n + m.size, 0);

    // 移す前は、台帳に書く命令を断る（何も書かない）。
    const refused = run(['incident', 'add', 't-sample', '試し', '--type', 'safety']);
    expect(refused.status).not.toBe(0);
    expect(refused.stderr).toContain('台帳の移し（roster incident migrate）がまだです');

    const dry = run(['incident', 'migrate', '--dry-run']);
    expect(dry.status).toBe(0);
    expect(dry.stdout).toContain(`移す件: ${total}`);
    const moved = run(['incident', 'migrate']);
    expect(moved.stderr).toBe('');
    expect(moved.status).toBe(0);
    expect(moved.stdout).toContain(`移した: ${total} 件（突き合わせが合った）`);

    // 残した project の件は、番号ごとに中身が同じ（project の欄が足されただけ）。docs・skill が引く番号も同じ件を指す。
    const ledger = incidentsIn(join(roster, 'ledger'));
    expect(ledger.size).toBe(total);
    const kept = before.get(keep ?? '') ?? new Map<number, Record<string, unknown>>();
    for (const [n, v] of kept) expect(ledger.get(n)).toEqual({ ...v, project: keep });
    const cited = citedNumbers().filter(n => kept.has(n));
    for (const n of cited) expect(ledger.get(n)?.text).toBe(kept.get(n)?.text);

    // 振り直した件は、was に元の project と番号を持ち、中身が同じ。
    for (const [p, items] of before) {
      if (p === keep) continue;
      for (const [n, v] of items) {
        const hit = [...ledger.values()].find(i => (i.was as { project: string, n: number } | undefined)?.project === p && (i.was as { n: number }).n === n);
        expect(hit).toMatchObject({ ...v, n: hit?.n, project: p });
      }
    }
    const check = run(['incident', 'migrate', '--check']);
    expect(check.stdout).toContain(`古い folder は、移した時のまま（${total} 件）`);
    // 移した後は書ける。
    const added = run(['incident', 'add', 't-sample', '試し', '--type', 'safety']);
    expect(added.status).toBe(0);
    process.stdout.write(`${moved.stdout}\n引いた番号: ${cited.length} 件・残した project: ${kept.size} 件・みな: ${total} 件\n`);
  });
});
