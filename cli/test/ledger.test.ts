// roster を動かす環境に 1 つの台帳（ledger/）と、古い台帳からの移し（roster incident migrate）。AI-61。
import { mkdirSync, writeFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { incidentDrop, incidentReview, incidentTag } from '../src/commands/incident.ts';
import { migrate, migrateCheck, migrateReset, migrateRetire, migrateUndo } from '../src/commands/ledger-migrate.ts';
import { reportDone, reportIncident, wait } from '../src/commands/messages.ts';
import { hello } from '../src/commands/role-side.ts';
import { assign } from '../src/commands/tpm-side.ts';
import { incidentTimeline } from '../src/commands/timeline.ts';
import { addIncident, incidentLine, incidentNumber, ledger, ledgerDir, MIGRATING, NOT_MIGRATED, openLine, projectName, readIncidents, readIncidentsAsWritten, readMark, UNDOING } from '../src/incidents.ts';
import { State } from '../src/state.ts';
import type { Context } from '../src/context.ts';
import { BRIEF, world, type World } from './helpers.ts';

/** 古い台帳の 1 件（project・was の欄は無い）。 */
const legacy = (n: number, at: string, key = 't-old', more: Record<string, unknown> = {}): Record<string, unknown> =>
  ({ n, at, key, by: key, role: 'software-engineer', source: 'report', type: 'reliability', text: `件 ${n}`, tags: [], severe: false, status: 'open', ...more });

/** 台帳の隣に、ほかの project の状態の folder を作る（TPM 側の行を置いて project と数えさせる）。 */
function otherProject(ctx: Context, name: string): State {
  const dir = join(dirname(ctx.state.dir), name);
  mkdirSync(dir, { recursive: true });
  const state = new State(dir);
  state.write('roles/tpm.jsonc', { key: 'tpm', role: 'tpm' });
  return state;
}

/** その project の TPM メンバーの周り（状態の folder だけ替える）。 */
const tpmOf = (ctx: Context, state: State): Context => ({ ...ctx, state });

/** TPM メンバーが名乗った world。 */
async function started(): Promise<World> {
  const w = world();
  await hello(w.tpm, { model: 'claude-opus-5-5', effort: 'medium' });
  return w;
}

/** 自分の project に 3 件、web-capture に 2 件の古い台帳を置く（web-capture の #2 が、自分の #3 より前の時刻）。 */
async function withLegacy(): Promise<{ w: World, web: State }> {
  const w = await started();
  w.tpm.state.write('incidents/1.jsonc', legacy(1, '2026-11-20T01:00:00.000Z'));
  w.tpm.state.write('incidents/2.jsonc', legacy(2, '2026-11-20T02:00:00.000Z'));
  w.tpm.state.write('incidents/3.jsonc', legacy(3, '2026-11-20T05:00:00.000Z'));
  const web = otherProject(w.tpm, '-Users-me-projects-web-capture');
  web.write('incidents/1.jsonc', legacy(1, '2026-11-20T04:00:00.000Z', 'CAPTURE-1'));
  web.write('incidents/2.jsonc', legacy(2, '2026-11-20T03:00:00.000Z', 'CAPTURE-2'));
  return { w, web };
}

describe('台帳の置き場', () => {
  test('状態の folder の親の ledger/。古い台帳の無い環境では、印が無くても書ける', async () => {
    const w = await started();
    expect(ledgerDir(w.tpm)).toBe(join(dirname(w.tpm.state.dir), 'ledger'));
    const incident = addIncident(w.tpm, { key: 't-x7k2', source: 'add', text: 'x', type: 'safety' });
    expect(incident).toMatchObject({ n: 1, project: projectName(w.tpm) });
    expect(ledger(w.tpm).read('incidents/1.jsonc')).toMatchObject({ n: 1 });
    expect(w.tpm.state.list('incidents')).toEqual([]);
  });

  test('$ROSTER_STATE だけを一時の folder にすると、台帳もその隣に閉じる（ほかの環境の古い台帳を見ない）', async () => {
    const { w } = await withLegacy();
    const lone = join(dirname(dirname(w.tpm.state.dir)), 'elsewhere', 'state');
    mkdirSync(lone, { recursive: true });
    const ctx = tpmOf(w.tpm, new State(lone));
    expect(ledgerDir(ctx)).toBe(join(dirname(lone), 'ledger'));
    expect(addIncident(ctx, { key: 't-x7k2', source: 'add', text: 'x', type: 'safety' }).n).toBe(1);
  });
});

describe('移す前（済みの印が無く、古い台帳に件がある）', () => {
  test('台帳に書く命令は断り、読む命令は訳を 1 行出す', async () => {
    const { w } = await withLegacy();
    expect(() => addIncident(w.tpm, { key: 't-x7k2', source: 'add', text: 'x', type: 'safety' })).toThrow(NOT_MIGRATED);
    expect(incidentReview(w.tpm)).toEqual([`台帳: ${NOT_MIGRATED}`]);
    expect(openLine(w.tpm)).toEqual([`台帳: ${NOT_MIGRATED}`]);
    expect(() => incidentDrop(w.tpm, ['1'], { why: 'x' })).toThrow(NOT_MIGRATED);
    await expect(incidentTimeline(w.tpm, '#1')).rejects.toThrow(NOT_MIGRATED);
    expect(w.store.pages.size).toBe(0);
    // 移しの鍵が在る間は「移しています。数分待つ」。
    ledger(w.tpm).write('migrating.lock', { at: 'x', by: { by: 'tpm', role: 'tpm' }, pid: 1, host: 'elsewhere', written: [] });
    expect(() => addIncident(w.tpm, { key: 't-x7k2', source: 'add', text: 'x', type: 'safety' })).toThrow(MIGRATING);
  });

  test('<repo>#<PR> の形（roster#330）は、移す前も後も、台帳の番号でなく Key として読む', async () => {
    const { w } = await withLegacy();
    w.tpm.state.append('log.jsonl', { at: '2026-11-20T03:00:00.000Z', key: 'roster#330', heading: 'merge-request', from: 'SE', to: 'TPM', text: 'PR の記録', id: 'r-1' });
    // Key として集めてページを置く（置き場の folder は roster_330。t-jdcu）。台帳の訳では止まらない。
    expect((await incidentTimeline(w.tpm, 'roster#330'))[0]).toMatch(/^時系列を置いた（1 行）: .*\/roster_330\/timeline-1\.html$/);
    migrate(w.tpm);
    expect((await incidentTimeline(w.tpm, 'roster#330'))[0]).toMatch(/\/roster_330\/timeline-2\.html$/);
  });

  test('入口で断るので、課題管理・状態・送り・台帳のどれも書かない（【done】の残り・wait --hand・report incident）', async () => {
    const { w } = await withLegacy();
    await assign(w.tpm, 't-x7k2', { role: 'software-engineer', title: '計画', brief: BRIEF, wait: 0 });
    const se = w.role('t-x7k2', 'file:1');
    await hello(se);
    const before = ['log.jsonl', 'tracker.jsonl', 'waits.jsonl'].map(f => w.tpm.state.lines(f).length);
    const posted = w.posted('tpm').length;
    await expect(reportDone(se, { kind: 'result', summary: 's', remaining: '残りがある', decisions: 'なし', points: [] })).rejects.toThrow(NOT_MIGRATED);
    expect(() => wait(se, 'human', '画面の操作', { hand: true })).toThrow(NOT_MIGRATED);
    await expect(reportIncident(se, { text: 'x', type: 'safety', tags: [], severe: false })).rejects.toThrow(NOT_MIGRATED);
    expect(['log.jsonl', 'tracker.jsonl', 'waits.jsonl'].map(f => w.tpm.state.lines(f).length)).toEqual(before);
    expect(w.posted('tpm').length).toBe(posted);
    // 残りが「なし」なら、台帳に書かないので送れる。
    expect((await reportDone(se, { kind: 'result', summary: 's', remaining: 'なし', decisions: 'なし', points: [] })).join('\n')).toMatch(/送った/);
  });
});

describe('roster incident migrate', () => {
  test('--dry-run は何も書かない。残す project の番号はそのまま、ほかは元の時刻の順に後ろから振り、was に元の番号を残す', async () => {
    const { w } = await withLegacy();
    const dry = migrate(w.tpm, { dryRun: true });
    expect(dry).toContain('番号を振り直す件: 2（#4 から。元の時刻の順）');
    expect(readIncidents(w.tpm)).toEqual([]);
    expect(readMark(w.tpm)).toBeUndefined();
    const out = migrate(w.tpm);
    expect(out).toContain(`移した: 5 件（突き合わせが合った）。済みの印を置いた: ${ledgerDir(w.tpm)}/migrated.jsonc`);
    const all = readIncidents(w.tpm);
    expect(all.map(i => [i.n, i.project, i.key, i.was])).toEqual([
      [1, projectName(w.tpm), 't-old', undefined],
      [2, projectName(w.tpm), 't-old', undefined],
      [3, projectName(w.tpm), 't-old', undefined],
      [4, '-Users-me-projects-web-capture', 'CAPTURE-2', { project: '-Users-me-projects-web-capture', n: 2 }],
      [5, '-Users-me-projects-web-capture', 'CAPTURE-1', { project: '-Users-me-projects-web-capture', n: 1 }],
    ]);
    expect(readMark(w.tpm)).toMatchObject({ status: 'done', keep: projectName(w.tpm), start: 4, counts: { [projectName(w.tpm)]: 3, '-Users-me-projects-web-capture': 2 } });
    expect(ledger(w.tpm).read('migrating.lock')).toBeUndefined();
    // 移した後は書ける。古い folder は消さない。
    expect(addIncident(w.tpm, { key: 't-x7k2', source: 'add', text: 'x', type: 'safety' }).n).toBe(6);
    expect(w.tpm.state.list('incidents')).toEqual(['1', '2', '3']);
    expect(() => migrate(w.tpm)).toThrow(/移しは済んでいます/);
  });

  test('移す前の番号（web-capture#2）で引ける。名が 2 つ以上の project に当たれば、名の全体を求める', async () => {
    const { w } = await withLegacy();
    const other = otherProject(w.tpm, '-Users-me-web-capture');
    other.write('incidents/1.jsonc', legacy(1, '2026-11-20T06:00:00.000Z'));
    migrate(w.tpm);
    expect(incidentNumber(w.tpm, '#3')).toBe(3);
    expect(incidentNumber(w.tpm, '-Users-me-projects-web-capture#2')).toBe(4);
    expect(() => incidentNumber(w.tpm, 'web-capture#2')).toThrow(/2 つ以上の project に当たります/);
    expect(incidentNumber(w.tpm, 'projects-web-capture#1')).toBe(5);
  });

  test('打てるのは TPM メンバー・HUMAN・Software Engineer メンバー', async () => {
    const { w } = await withLegacy();
    const staff = { ...w.tpm, env: { ...w.tpm.env, ROSTER_KEY: 't-x7k2.staff', ROSTER_ROLE: 'staff-engineer' } };
    expect(() => migrate(staff)).toThrow(/TPM メンバー・HUMAN・Software Engineer メンバーです/);
    const se = { ...w.tpm, env: { ...w.tpm.env, ROSTER_KEY: 't-x7k2', ROSTER_ROLE: 'software-engineer' } };
    // 並びは状態の folder の名の順（組織の folder は org- で始まるので、- で始まる前の folder より後ろ。t-wr54）。
    expect(migrate(se, { dryRun: true })[0]).toBe(`移す件: 5（-Users-me-projects-web-capture 2・${projectName(w.tpm)} 3）`);
  });

  test('鍵がある時は止まる。--reset は移しが書いた file と鍵だけを消す（手で足した件は残る）。動いている移しは片付けない', async () => {
    const { w } = await withLegacy();
    const l = ledger(w.tpm);
    l.write('incidents/1.jsonc', { n: 1 });
    l.write('incidents/9.jsonc', { n: 9 });
    l.write('migrating.lock', { at: 'x', by: { by: 'tpm', role: 'tpm' }, pid: process.pid, host: hostname(), written: ['incidents/1.jsonc'] });
    expect(() => migrateReset(w.tpm)).toThrow(/移しが動いています/);
    l.write('migrating.lock', { at: 'x', by: { by: 'tpm', role: 'tpm' }, pid: 1, host: 'elsewhere', written: ['incidents/1.jsonc'] });
    expect(() => migrate(w.tpm)).toThrow(/前の移しが止まっています/);
    expect(migrateReset(w.tpm)).toEqual(['止まった移しを片付けた: 移しが書いた 1 件と鍵を消した（古い folder はそのまま）']);
    expect(l.list('incidents')).toEqual(['9']);
    expect(() => migrate(w.tpm)).toThrow(/もう件があります/);
  });

  test('--check は、移した後に古い folder へ増えた件と、中身の替わった件を出す', async () => {
    const { w, web } = await withLegacy();
    migrate(w.tpm);
    expect(migrateCheck(w.tpm)).toEqual(['古い folder は、移した時のまま（5 件）']);
    web.write('incidents/3.jsonc', legacy(3, '2026-11-21T00:00:00.000Z'));
    w.tpm.state.write('incidents/2.jsonc', { ...legacy(2, '2026-11-20T02:00:00.000Z'), status: 'dropped' });
    expect(migrateCheck(w.tpm).slice(1, 3)).toEqual(['  増えた: -Users-me-projects-web-capture#3', `  替わった: ${projectName(w.tpm)}#2`]);
  });

  test('--undo: 先に印を undoing にし（書く命令は断る）、印の後の件と替わった件を古い folder へ書き戻す。打ち直しても 2 度書かない', async () => {
    const { w, web } = await withLegacy();
    migrate(w.tpm);
    addIncident(w.tpm, { key: 't-new', source: 'add', text: '新しい件', type: 'safety' });
    incidentTag(tpmOf(w.tpm, web), '-Users-me-projects-web-capture#1', ['権限']);
    const out = migrateUndo(w.tpm);
    expect(out).toContain('  #5 → -Users-me-projects-web-capture#1');
    expect(out).toContain(`  #6 → ${projectName(w.tpm)}#4`);
    expect(readMark(w.tpm)?.status).toBe('undoing');
    expect(web.read('incidents/1.jsonc')).toMatchObject({ n: 1, key: 'CAPTURE-1', tags: ['権限'] });
    expect(web.read<Record<string, unknown>>('incidents/1.jsonc')?.project).toBeUndefined();
    expect(w.tpm.state.read('incidents/4.jsonc')).toMatchObject({ n: 4, key: 't-new', text: '新しい件' });
    expect(() => addIncident(w.tpm, { key: 't-x', source: 'add', text: 'x', type: 'safety' })).toThrow(UNDOING);
    migrateUndo(w.tpm);
    expect(w.tpm.state.list('incidents')).toEqual(['1', '2', '3', '4']);
  });
});

describe('roster incident migrate --retire（t-jdcu）', () => {
  test('移した時のままなら、どの project の incidents/ も incidents.retired/ に名を替えて退ける（消さない）。2 度目は何もしない', async () => {
    const { w, web } = await withLegacy();
    expect(() => migrateRetire(w.tpm)).toThrow('まだ移していません');
    migrate(w.tpm);
    const out = migrateRetire(w.tpm);
    expect(out[0]).toBe('古い folder を退けた（名を替えた。消していない）: 2');
    expect(out).toContain(`  ${projectName(w.tpm)}: incidents/ → incidents.retired/（3 件）`);
    expect(w.tpm.state.list('incidents')).toEqual([]);
    expect(w.tpm.state.list('incidents.retired')).toEqual(['1', '2', '3']);
    expect(web.list('incidents.retired')).toEqual(['1', '2']);
    expect(readMark(w.tpm)?.retired?.projects.toSorted()).toEqual([projectName(w.tpm), '-Users-me-projects-web-capture'].toSorted());
    expect(migrateRetire(w.tpm)[0]).toMatch(/^古い folder は退けてあります/);
  });

  test('退けた後も、台帳に書ける・前の番号で引ける・--check は退けた folder を見て「移した時のまま」と出す', async () => {
    const { w } = await withLegacy();
    migrate(w.tpm);
    migrateRetire(w.tpm);
    expect(addIncident(w.tpm, { key: 't-new', source: 'add', text: 'x', type: 'safety' }).n).toBe(6);
    expect(incidentNumber(w.tpm, '-Users-me-projects-web-capture#2')).toBe(4);
    expect(migrateCheck(w.tpm)).toEqual([`古い folder は、移した時のまま（5 件。${readMark(w.tpm)?.retired?.at} に incidents.retired/ へ退けた: 5・incidents/: 0）`]);
  });

  test('退けた後に古いコードが incidents/ に書いた件（1 から振るので退けた件と番号がぶつかる）・退けた folder から消えた件を、--check が出す', async () => {
    const { w, web } = await withLegacy();
    migrate(w.tpm);
    migrateRetire(w.tpm);
    web.write('incidents/1.jsonc', legacy(1, '2026-11-21T00:00:00.000Z', 'CAPTURE-9'));
    w.tpm.state.remove('incidents.retired/2.jsonc');
    expect(migrateCheck(w.tpm)).toEqual([
      '古い folder が、移した後に替わっています（古いコードの命令が書いた物。台帳には入っていない）: 増えた 0・替わった 0・無い 1・退けた後に書かれた 1',
      `  無い: ${projectName(w.tpm)}#2（incidents.retired/ にも incidents/ にも無い）`,
      '  退けた後に書かれた: -Users-me-projects-web-capture#1（incidents/ の新しい件。incidents.retired/ の同じ番号の件とは別の物）',
      '  台帳に入れるかは TPM メンバーが決める（roster incident add で書き直すなど）',
    ]);
  });

  test('古い folder が移した後に替わっていれば、退けない（何も替えない）', async () => {
    const { w, web } = await withLegacy();
    migrate(w.tpm);
    web.write('incidents/3.jsonc', legacy(3, '2026-11-21T00:00:00.000Z'));
    expect(() => migrateRetire(w.tpm)).toThrow(/増えた 1・替わった 0・無い 0）。退けていません/);
    expect(w.tpm.state.list('incidents')).toEqual(['1', '2', '3']);
    expect(readMark(w.tpm)?.retired).toBeUndefined();
  });

  test('移した後に古い folder から消えた件があれば、退けない（退けたせいで消えたように見えないように）', async () => {
    const { w, web } = await withLegacy();
    migrate(w.tpm);
    web.remove('incidents/1.jsonc');
    web.remove('incidents/2.jsonc');
    expect(() => migrateRetire(w.tpm)).toThrow(/増えた 0・替わった 0・無い 2）。退けていません/);
    expect(migrateCheck(w.tpm)).toContain('  無い: -Users-me-projects-web-capture#1（incidents/ にも無い）');
    expect(readMark(w.tpm)?.retired).toBeUndefined();
  });

  test('退けた folder がもう在れば、どの project も替えずに止まる', async () => {
    const { w, web } = await withLegacy();
    migrate(w.tpm);
    web.write('incidents.retired/9.jsonc', { n: 9 });
    expect(() => migrateRetire(w.tpm)).toThrow(/退けた folder がもう在ります: .*-Users-me-projects-web-capture\/incidents\.retired/);
    expect(w.tpm.state.list('incidents')).toEqual(['1', '2', '3']);
    expect(readMark(w.tpm)?.retired).toBeUndefined();
  });

  test('--undo は、退けた folder の名を戻してから書き戻す。incidents/ にも件があれば何も替えずに止まる', async () => {
    const { w, web } = await withLegacy();
    migrate(w.tpm);
    migrateRetire(w.tpm);
    addIncident(w.tpm, { key: 't-new', source: 'add', text: '新しい件', type: 'safety' });
    web.write('incidents/3.jsonc', legacy(3, '2026-11-21T00:00:00.000Z'));
    expect(() => migrateUndo(w.tpm)).toThrow(/両方に物があります: -Users-me-projects-web-capture（3\.jsonc）。何も替えていません/);
    expect(readMark(w.tpm)?.status).toBe('done');
    web.remove('incidents/3.jsonc');
    const out = migrateUndo(w.tpm);
    expect(out[0]?.split(': ')[1]?.split('・').toSorted()).toEqual([projectName(w.tpm), '-Users-me-projects-web-capture'].toSorted());
    expect(out).toContain(`  #6 → ${projectName(w.tpm)}#4`);
    expect(w.tpm.state.list('incidents')).toEqual(['1', '2', '3', '4']);
    expect(web.list('incidents')).toEqual(['1', '2']);
    expect(w.tpm.state.list('incidents.retired')).toEqual([]);
    expect(readMark(w.tpm)).toMatchObject({ status: 'undoing' });
    expect(readMark(w.tpm)?.retired).toBeUndefined();
  });

  test('--undo は、incidents/ に .jsonc でない物（書きかけの tmp・.DS_Store）だけが在っても、どの project も替える前に止まる', async () => {
    const { w, web } = await withLegacy();
    migrate(w.tpm);
    migrateRetire(w.tpm);
    mkdirSync(join(web.dir, 'incidents'));
    writeFileSync(join(web.dir, 'incidents', '.DS_Store'), '');
    expect(() => migrateUndo(w.tpm)).toThrow(/両方に物があります: -Users-me-projects-web-capture（\.DS_Store）。何も替えていません/);
    expect(w.tpm.state.list('incidents.retired')).toEqual(['1', '2', '3']);
    expect(readMark(w.tpm)?.status).toBe('done');
    expect(readMark(w.tpm)?.retired).toBeDefined();
  });

  test('--undo の後は退けない', async () => {
    const { w } = await withLegacy();
    migrate(w.tpm);
    migrateUndo(w.tpm);
    expect(() => migrateRetire(w.tpm)).toThrow('台帳を戻しています（印が undoing）。退けません');
  });
});

describe('移した後の見え方と扱い', () => {
  test('review は既定で自分の project の件だけ、--all-projects で全て。Auditor は全て', async () => {
    const { w } = await withLegacy();
    migrate(w.tpm);
    expect(incidentReview(w.tpm).filter(l => l.startsWith('#')).map(l => l.split(' ')[0])).toEqual(['#1', '#2', '#3']);
    expect(incidentReview(w.tpm, { allProjects: true }).filter(l => l.startsWith('#'))).toHaveLength(5);
    const auditor = { ...w.tpm, env: { ...w.tpm.env, ROSTER_KEY: 'audit', ROSTER_ROLE: 'auditor' } };
    expect(incidentReview(auditor).filter(l => l.startsWith('#'))).toHaveLength(5);
  });

  test('ほかの project の件が混じる一覧では、行に件の project を出す', async () => {
    const { w } = await withLegacy();
    migrate(w.tpm);
    expect(incidentReview(w.tpm, { allProjects: true }).find(l => l.startsWith('#4 '))).toMatch(/ project: -Users-me-projects-web-capture$/);
    expect(incidentLine(readIncidents(w.tpm)[0]!, projectName(w.tpm))).not.toMatch(/project:/);
  });

  test('移す前の --hand の待ちは、移した後に打ち直しても、was の番号の件に寄せる', async () => {
    const { w, web } = await withLegacy();
    web.write('incidents/3.jsonc', legacy(3, '2026-11-20T07:00:00.000Z', 'tpm', { source: 'pm-hand', type: undefined, tags: ['pm-hand'], text: '画面の操作' }));
    const webTpm = tpmOf(w.tpm, web);
    const address = webTpm.ports.launch.runtime.self();
    web.write(`waits/${address.replaceAll(/[^A-Za-z0-9._-]/g, '-')}.jsonc`, { kind: 'pm', text: '回答待ち(PM): 画面の操作', at: 'x', hand: 3 });
    migrate(w.tpm);
    expect(wait(webTpm, 'human', '画面の操作', { hand: true })[1]).toMatch(/^台帳の件に寄せた（打ち直し。新しい件にしない）: #6 /);
    // 寄せても、C2 より前の件の源と tag は書いたままの値（pm-hand）で残る（寄せた値を書き戻さない。t-pdu8）。
    expect(readIncidentsAsWritten(w.tpm).find(i => i.n === 6)).toMatchObject({ source: 'pm-hand', tags: ['pm-hand'] });
    expect(readIncidents(w.tpm).find(i => i.n === 6)).toMatchObject({ source: 'human-hand', tags: ['human-hand'] });
  });

  test('移しの突き合わせと --undo の書き戻しは、C2 より前の値（pm-hand）の件を、書いたままの値で比べて書き戻す（t-pdu8）', async () => {
    const { w, web } = await withLegacy();
    web.write('incidents/1.jsonc', legacy(1, '2026-11-20T04:00:00.000Z', 'tpm', { source: 'pm-hand', type: undefined, tags: ['pm-hand'], text: '画面の操作' }));
    expect(migrate(w.tpm).at(-1)).not.toMatch(/突き合わせが合いません/);
    incidentTag(tpmOf(w.tpm, web), '-Users-me-projects-web-capture#1', ['権限']);
    migrateUndo(w.tpm);
    expect(web.read('incidents/1.jsonc')).toMatchObject({ n: 1, source: 'pm-hand', tags: ['pm-hand', '権限'] });
  });

  test('扱いを決めるのは、件の project の TPM メンバーか Auditor だけ', async () => {
    const { w, web } = await withLegacy();
    migrate(w.tpm);
    expect(() => incidentDrop(tpmOf(w.tpm, web), ['1'], { why: 'x' })).toThrow(/ほかの project の件です: #1/);
    expect(readIncidents(w.tpm)[0]?.status).toBe('open');
    const webTpm = tpmOf(w.tpm, web);
    expect(incidentTag(webTpm, '4', ['x'])[0]).toMatch(/^tag を付けた: #4 /);
  });

  test('ほかの project の件の時系列は、その project の記録を読み、ページは今の居場所の project に置く', async () => {
    const { w, web } = await withLegacy();
    web.append('log.jsonl', { at: '2026-11-20T03:00:00.000Z', key: 'CAPTURE-2', heading: 'incident', from: 'SWE', to: 'TPM', text: 'web の記録', id: 'w-1' });
    migrate(w.tpm);
    const out = await incidentTimeline(w.tpm, '4', { minutes: 10 });
    expect(out[0]).toMatch(/^時系列を置いた/);
    const page = [...w.store.pages.values()].find(p => p.record.kind === 'timeline');
    expect(page?.body.toString()).toContain('web の記録');
    expect(readIncidents(w.tpm)[3]?.timeline).toMatch(/timeline-1\.html$/);
    expect(out).toContain('件の project: -Users-me-projects-web-capture（この居場所の project と違う。番号は roster を動かす環境に 1 つ。移す前の番号なら <project>#<番号> で名指す）');
  });
});
