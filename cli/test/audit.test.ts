import { existsSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { readAudits } from '../src/audits.ts';
import { missingCastlistWarning } from '../src/castlist.ts';
import { auditBegin, auditFresh, auditStart } from '../src/commands/audit.ts';
import { incidentAdd } from '../src/commands/incident.ts';
import { pagePut } from '../src/commands/page.ts';
import { askCeo, askTpm, dismiss, notify, reportAudit, reportDecided, reportDocFix, reportDone, reportEnd, reportIncident, reportMerged } from '../src/commands/messages.ts';
import { hello } from '../src/commands/role-side.ts';
import { assign, close, roles } from '../src/commands/tpm-side.ts';
import type { Context } from '../src/context.ts';
import type { GateStop } from '../src/evidence.ts';
import { readRole, requireRole, writeRole } from '../src/roster.ts';
import { BRIEF, world, type World } from './helpers.ts';

const TPM = { model: 'claude-opus-5-5', effort: 'medium' };
const BASE = 'http://127.0.0.1:8801';
const PAGE = `${BASE}/-p/audit/audit-1.html`;
/** 監査のまとめのページの URL（この project の Key audit の folder。roster report audit・decided の --url）。 */
const summary = (w: { tpm: Context }, n = 1): string => `${BASE}/${basename(w.tpm.state.dir)}/audit/audit-${n}.html`;
const hook = (source: string): string => JSON.stringify({ hook_event_name: 'SessionStart', source });

/** skill /audit がある（か、無い）skills の repo に見立てた folder。 */
function fakeRoot(skill: boolean): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'roster-root-')));
  const skills = join(root, 'skill-sets', 'core', '.claude', 'skills');
  mkdirSync(join(skills, 'audit'), { recursive: true });
  if (skill) writeFileSync(join(skills, 'audit', 'SKILL.md'), '# audit');
  return root;
}

/** Product Manager が Auditor を起こし、Auditor が名乗った世界。roster が false なら、TPM メンバーは起きていない。 */
async function withMembers(tpm = true): Promise<World & { root: string, pm: Context, auditor: Context, se: Context }> {
  const w = world();
  if (tpm) await hello(w.tpm, TPM);
  const root = fakeRoot(true);
  // Product Manager の手: メンバーの環境変数（$ROSTER_KEY）を持たない。
  const pm = { ...w.tpm, root };
  await auditStart(pm, { wait: 0 });
  const address = w.wire.list().find(s => s.title === 'Audit')?.address ?? '';
  const base = w.role('audit', address);
  const auditor = { ...base, root, env: { ...base.env, ROSTER_ROLE: 'auditor' } };
  await hello(auditor);
  const se = { ...w.role('t-x7k2', 'file:9'), env: { ...w.role('t-x7k2', 'file:9').env, ROSTER_ROLE: 'software-engineer' } };
  return { ...w, root, pm, auditor, se };
}

/** 時計を進める（TPM メンバーと Auditor の両方）。 */
function at(w: { tpm: Context, auditor: Context }, iso: string): void {
  w.tpm.now = () => new Date(iso);
  w.auditor.now = w.tpm.now;
}

describe('この repo の skill', () => {
  test('roster audit start が起こす skill /audit と、Auditor が読む規程・手順がある', () => {
    const skills = join(import.meta.dirname, '..', '..', 'skill-sets', 'core', '.claude', 'skills');
    for (const file of ['audit/SKILL.md', '_shared/audit-charter.md', '_shared/audit.md']) expect(existsSync(join(skills, file)), file).toBe(true);
  });
});

describe('roster audit start', () => {
  test('Product Manager が打つと、名簿に Auditor の行を書き、居場所を作る。記録に残る', async () => {
    const w = world();
    await hello(w.tpm, TPM);
    const pm = { ...w.tpm, root: fakeRoot(true) };
    expect(await auditStart(pm, { wait: 0 })).toEqual([
      '起こした: Audit（file:1・Fable 5.2 · high）',
      `folder: ${w.project}`,
      'この居場所で /audit（定期の監査）か /audit <件の番号…>（臨時の監査）を呼ぶ。2 度目からは、先に /clear を打つ',
      '名乗り（roster hello）は待っていない',
    ]);
    expect(w.wire.command('file:1')).toBe(`${pm.root}/cli/bin/roster run-role audit --project ${w.project} --state ${w.tpm.state.dir}`);
    expect(w.wire.list()).toEqual([{ address: 'file:1', title: 'Audit' }]);
    expect(readAudits(w.tpm)).toEqual([{ at: '2026-11-20T12:00:00.000Z', kind: 'start', address: 'file:1' }]);
  });

  test('model などは 旗 > config.jsonc の auditor の欄 > 役割の既定', async () => {
    const w = world({ auditor: { effort: 'medium' } });
    const pm = { ...w.tpm, root: fakeRoot(true) };
    expect((await auditStart(pm, { wait: 0, model: 'claude-opus-5-5' }))[0]).toBe('起こした: Audit（file:1・Opus 5.5 · medium）');
  });

  test('compactWindow は 旗 > config.jsonc の auditor の欄。書かなければ欄を持たない（t-ytmq）', async () => {
    const w = world({ auditor: { compactWindow: 300000 } });
    await auditStart({ ...w.tpm, root: fakeRoot(true) }, { wait: 0, compactWindow: '400000' });
    expect(readRole(w.tpm, 'audit')?.compactWindow).toBe('400000');
    const plain = world();
    await auditStart({ ...plain.tpm, root: fakeRoot(true) }, { wait: 0 });
    expect(readRole(plain.tpm, 'audit')).not.toHaveProperty('compactWindow');
  });

  test('Auditor は 1 人。もうあれば断り、居場所が消えていれば起こし直す', async () => {
    const w = await withMembers();
    await expect(auditStart(w.pm, { wait: 0 })).rejects.toThrow(/Audit の居場所はもうあります（file:1）。その居場所で \/clear を打ってから、\/audit を呼んでください/);
    w.wire.stop('file:1');
    expect(await roles(w.tpm)).toContain('- audit  Audit  消えた（居場所が無い。起こし直すのは Product Manager: roster audit start）');
    expect((await auditStart(w.pm, { wait: 0 }))[0]).toBe('起こし直した: Audit（file:2・Fable 5.2 · high）');
  });

  test('Auditor の行の宛先が、口の表に無い頭（外した道具で起こした古い行）でも、止まらずに起こし直す', async () => {
    const w = await withMembers();
    w.wire.stop('file:1');
    writeRole(w.tpm, { ...requireRole(w.tpm, 'audit'), address: 'workspace:3' });
    expect(await roles(w.tpm)).toContain('- audit  Audit  消えた（居場所が無い。起こし直すのは Product Manager: roster audit start）');
    expect((await auditStart(w.pm, { wait: 0 }))[0]).toBe('起こし直した: Audit（file:2・Fable 5.2 · high）');
    expect(requireRole(w.tpm, 'audit').address).toBe('file:2');
  });

  test('メンバーの居場所からは起こせない。skill /audit が無ければ起こさない', async () => {
    const w = await withMembers();
    await expect(auditStart({ ...w.se, root: w.root }, { wait: 0 })).rejects.toThrow(/Auditor を起こすのは Product Manager です/);
    await expect(auditStart({ ...world().tpm, root: fakeRoot(false) }, { wait: 0 })).rejects.toThrow(/skill \/audit がまだありません/);
  });

  test('TPM メンバーは、Auditor を起こせない・依頼書を送れない・【dismiss】を送れない・閉じられない。答えは返せる', async () => {
    const w = await withMembers();
    await expect(assign(w.tpm, 'audit', { role: 'auditor', brief: BRIEF, wait: 0 })).rejects.toThrow(/Product Manager が roster audit start で起こします/);
    await expect(dismiss(w.tpm, 'audit', { handover: false })).rejects.toThrow(/Auditor に【dismiss】は送れません/);
    await expect(dismiss(w.tpm, 'audit', { handover: true })).rejects.toThrow(/Auditor に【dismiss】は送れません/);
    await expect(close(w.tpm, 'audit')).rejects.toThrow(/roster close では閉じられません/);
    expect(w.wire.list()).toEqual([{ address: 'file:1', title: 'Audit' }]);
    expect(await notify(w.tpm, 'audit', { text: '受け取った' })).toEqual(['送った: 【notify】→ file:1（相手の手が空いた時に届く。送り直さない）']);
  });
});

describe('Auditor の roster hello', () => {
  test('題と状態を出し、監査の材料を返す', async () => {
    const w = await withMembers();
    expect(await hello(w.auditor)).toEqual([
      ...missingCastlistWarning(w.tpm),
      '役割: Auditor',
      '課題の Key: audit',
      `監査の規程: 無い（${w.root}/skill-sets/core/.claude/skills/_shared/audit-charter.md）`,
      `監査の手順: 無い（${w.root}/skill-sets/core/.claude/skills/_shared/audit.md）`,
      '前の監査: まだ無い（次が最初の監査）',
      'TPM メンバーの宛先: file:tpm',
      '自分の宛先: file:1',
    ]);
    expect(w.wire.status('file:1')).toEqual({ model: 'Fable 5.2 · high', wait: '回答待ち(CEO): /audit' });
  });

  test('Product Manager が手で起こした居場所でも、名乗る時に題と色を付ける', async () => {
    const w = await withMembers();
    w.wire.present('file:1', { color: 'Red' });
    await hello(w.auditor);
    expect(w.wire.look('file:1')).toEqual({ title: 'Audit', color: 'Olive' });
  });

  test('TPM メンバーが起きていなくても名乗れる', async () => {
    const w = await withMembers(false);
    expect(await hello(w.auditor)).toContain('TPM メンバーの宛先: 無い（TPM メンバーが起きていない）');
  });
});

describe('監査の 1 周（始める → 報告 → 決定）', () => {
  test('始める・報告する・決定を渡す。報告と決定が記録に残る', async () => {
    const w = await withMembers();
    const SUMMARY = summary(w);
    auditFresh(w.auditor, hook('startup'));
    incidentAdd(w.tpm, 't-8zuk', { text: '権限 1', type: 'efficiency', tags: [], severe: false });
    expect(auditBegin(w.auditor, [])).toEqual([
      '監査を始めた: 定期',
      `監査の規程: 無い（${w.root}/skill-sets/core/.claude/skills/_shared/audit-charter.md）`,
      `監査の手順: 無い（${w.root}/skill-sets/core/.claude/skills/_shared/audit.md）`,
      '前の監査: まだ無い（次が最初の監査）',
      'この監査: 1 回目（勧告の詳細のページの頭書きに「監査 N」と書く）',
      '台帳: 未決 1（出来事 1・残りと PM の手 0）・振った 0',
      '見直す: roster incident review／追いかける: roster incident follow',
    ]);
    expect(await reportAudit(w.auditor, { url: SUMMARY, summary: '権限の件は仕組みが止めていない', items: ['R1 をするか', 'R2 を受け入れるか'] })).toEqual([
      '送った: 【audit】→ file:tpm（相手の手が空いた時に届く。送り直さない）',
      '状態: 回答待ち(CEO): 監査の報告',
      'この居場所に、要点と決めてほしいことを書いて、Product Manager の答えを待つ',
    ]);
    expect(w.posted('tpm').at(-1)).toMatchObject({ from: 'Audit', text: `【audit】${SUMMARY} 要点: 権限の件は仕組みが止めていない／決めてほしいこと: (1) R1 をするか (2) R2 を受け入れるか（写し。Product Manager には Audit の居場所でじかに報告した。伝え直さなくてよい）` });
    expect(await reportDecided(w.auditor, { url: SUMMARY, adopted: ['R1'], accepted: ['R2'], later: [] })).toEqual(['送った: 【decided】→ file:tpm（相手の手が空いた時に届く。送り直さない）', '状態: 回答待ち(CEO): 次の /audit']);
    expect(w.posted('tpm').at(-1)?.text).toBe(`【decided】${SUMMARY} する: R1／受け入れる: R2`);
    expect(readAudits(w.tpm).map(e => e.kind)).toEqual(['start', 'fresh', 'begin', 'report', 'decided']);
    expect(readAudits(w.tpm).at(-2)).toMatchObject({ kind: 'report', url: SUMMARY, items: ['R1 をするか', 'R2 を受け入れるか'], copied: true });
  });

  test('前の報告の後に /clear していなければ、始めずに止まる。/clear の後は通り、前の監査と、答えの出ていない報告を出す', async () => {
    const w = await withMembers();
    const SUMMARY = summary(w);
    auditFresh(w.auditor, hook('startup'));
    auditBegin(w.auditor, []);
    await reportAudit(w.auditor, { url: SUMMARY, summary: '要点', items: ['R1 をするか'] });
    at(w, '2026-11-23T12:00:00.000Z');
    expect(() => auditBegin(w.auditor, [])).toThrow(new RegExp(`前の監査の報告（${SUMMARY}・11-20 12:00）の後に、/clear していません。監査は始めていません`));
    // 文脈の要約と、続きから開いた時は、新しい文脈に数えない。
    auditFresh(w.auditor, hook('compact'));
    auditFresh(w.auditor, hook('resume'));
    expect(() => auditBegin(w.auditor, [])).toThrow(/\/clear していません/);
    expect(w.tpm.state.lines<GateStop>('gate.jsonl').map(g => [g.by, g.role, g.gate, g.detail])).toEqual([['audit', 'auditor', 'stale-context', SUMMARY], ['audit', 'auditor', 'stale-context', SUMMARY]]);
    auditFresh(w.auditor, hook('clear'));
    expect(auditBegin(w.auditor, []).slice(3)).toEqual([
      `前の監査: ${SUMMARY}（11-20 12:00 に報告。3 日前）`,
      `答えの出ていない報告: ${SUMMARY}（11-20 12:00 に報告。決めてほしいこと: R1 をするか）。Product Manager に聞き直す`,
      'この監査: 2 回目（勧告の詳細のページの頭書きに「監査 N」と書く）',
      '台帳: 未決 0（出来事 0・残りと PM の手 0）・振った 0',
      '見直す: roster incident review／追いかける: roster incident follow --since 2026-11-20T12:00:00.000Z',
    ]);
    expect(readAudits(w.tpm).filter(e => e.kind === 'fresh').map(e => e.source)).toEqual(['startup', 'clear']);
  });

  test('臨時の監査は、名指した件を記録する。無い番号なら始めない', async () => {
    const w = await withMembers();
    incidentAdd(w.tpm, 't-8zuk', { text: '権限 1', type: 'efficiency', tags: [], severe: false });
    incidentAdd(w.tpm, 'AI-21', { text: '権限 2', type: 'efficiency', tags: [], severe: false });
    expect(() => auditBegin(w.auditor, ['1', '9'])).toThrow('台帳に #9 はありません');
    expect(auditBegin(w.auditor, ['#2', '1'])[0]).toBe('監査を始めた: 臨時（#2・#1）');
    expect(readAudits(w.tpm).at(-1)).toMatchObject({ kind: 'begin', incidents: [2, 1] });
  });

  test('TPM メンバーが起きていなくても報告はできる（写しは送らない）。決定は、起きるまで送らない', async () => {
    const w = await withMembers(false);
    const SUMMARY = summary(w);
    expect((await reportAudit(w.auditor, { url: SUMMARY, summary: '要点', items: [] }))[0]).toBe('TPM メンバーが起きていないので、写しは送っていない（報告は、この居場所とページで Product Manager に出す）');
    expect(readAudits(w.tpm).at(-1)).toMatchObject({ kind: 'report', copied: false });
    await expect(reportDecided(w.auditor, { url: SUMMARY, adopted: ['R1'], accepted: [], later: [] })).rejects.toThrow(/TPM メンバーが起きていません。決定は送っていません・記録していません/);
    expect(readAudits(w.tpm).some(e => e.kind === 'decided')).toBe(false);
  });

  test('旗の誤り: 置き場の外の URL・決定が 1 つも無い', async () => {
    const w = await withMembers();
    const SUMMARY = summary(w);
    await expect(reportAudit(w.auditor, { url: 'https://example.com/a.html', summary: 's', items: [] })).rejects.toThrow(/監査のまとめのページ/);
    await expect(reportDecided(w.auditor, { url: SUMMARY, adopted: [], accepted: [], later: [] })).rejects.toThrow(/--do・--accept・--later のどれか/);
    expect(readAudits(w.tpm).map(e => e.kind)).toEqual(['start']);
  });
});

describe('まとめと勧告の詳細', () => {
  /** Auditor が勧告の詳細（--kind finding）を 1 枚置き、その URL を返す。 */
  async function putFinding(w: { auditor: Context, root: string }, title: string): Promise<string> {
    const file = join(w.root, `${title.length}.html`);
    writeFileSync(file, `<!DOCTYPE html><html><head><title>${title}</title></head><body>詳細</body></html>`);
    return ((await pagePut(w.auditor, file, { kind: 'finding' }))[1] ?? '').replace(/^URL: /, '');
  }

  test('詳細は finding-N.html に置かれる。--item・--do に URL だけを書くと、題を引いて「題 URL」で写しと記録に載せる', async () => {
    const w = await withMembers();
    const SUMMARY = summary(w);
    const r17 = await putFinding(w, '監査 3・R17 の詳細');
    const r18 = await putFinding(w, '監査 3（12-09）R18 &amp; R19 &#12539; 続き\n の詳細');
    expect(r17).toBe(`${BASE}/${basename(w.tpm.state.dir)}/audit/finding-1.html`);
    const R18 = '監査 3（12-09）R18 & R19 ・ 続き の詳細';
    await reportAudit(w.auditor, { url: SUMMARY, summary: '要点', items: [r17, `R18 をするか ${r18}`, 'R6 を見送るか'] });
    expect(w.posted('tpm').at(-1)?.text).toBe(`【audit】${SUMMARY} 要点: 要点／決めてほしいこと: (1) 監査 3・R17 の詳細 ${r17} (2) R18 をするか ${r18} (3) R6 を見送るか（写し。Product Manager には Audit の居場所でじかに報告した。伝え直さなくてよい）`);
    expect(readAudits(w.tpm).at(-1)).toMatchObject({ kind: 'report', items: [`監査 3・R17 の詳細 ${r17}`, `R18 をするか ${r18}`, 'R6 を見送るか'] });
    // 字が詳細の URL で始まれば、言葉を添えても題を頭に付ける。URL の後に続く字（,・"）は URL に読まない。
    await reportDecided(w.auditor, { url: SUMMARY, adopted: [`${r17} Product Manager の言葉（原文）:「する」`], accepted: [], later: [`<${r18}>,"R19"`] });
    expect(w.posted('tpm').at(-1)?.text).toBe(`【decided】${SUMMARY} する: 監査 3・R17 の詳細 ${r17} Product Manager の言葉（原文）:「する」／見送る: <${r18}>,"R19"`);
    expect(readAudits(w.tpm).at(-1)).toMatchObject({ kind: 'decided', adopted: [`監査 3・R17 の詳細 ${r17} Product Manager の言葉（原文）:「する」`] });
    await reportDecided(w.auditor, { url: SUMMARY, adopted: [], accepted: [r18], later: [] });
    expect(w.posted('tpm').at(-1)?.text).toBe(`【decided】${SUMMARY} 受け入れる: ${R18} ${r18}`);
  });

  test('--url は監査のまとめだけ。項目の中の置き場の URL は、置いてある詳細だけ。どれも、送る前・記録する前に止まる', async () => {
    const w = await withMembers();
    const SUMMARY = summary(w);
    const r17 = await putFinding(w, '監査 3・R17 の詳細');
    await expect(reportAudit(w.auditor, { url: r17, summary: 's', items: [] })).rejects.toThrow(/--url は、roster page put --kind audit で置いた監査のまとめのページ/);
    await expect(reportDecided(w.auditor, { url: `${BASE}/${basename(w.tpm.state.dir)}/t-x7k2/plan-1.html`, adopted: ['R1'], accepted: [], later: [] })).rejects.toThrow(/監査のまとめのページ/);
    await expect(reportAudit(w.auditor, { url: SUMMARY, summary: 's', items: [`R17 ${SUMMARY}`] })).rejects.toThrow(`--item の URL が、まとめ（--url）と同じです。勧告の詳細のページ（roster page put --kind finding で置いた物）の URL を書いてください: ${SUMMARY}`);
    await expect(reportDecided(w.auditor, { url: SUMMARY, adopted: [], accepted: [], later: [r17.replace('finding-1', 'finding-9')] })).rejects.toThrow(/置き場にページがありません（404）/);
    await expect(reportDecided(w.auditor, { url: SUMMARY, adopted: [summary(w, 9)], accepted: [], later: [] })).rejects.toThrow(/置き場にページがありません（404）/);
    // 置き場の外の URL（PR など）と、Key audit の外の置き場の URL（時系列・ほかの課題）は、そのまま通す。
    const timeline = `${BASE}/${basename(w.tpm.state.dir)}/t-x7k2/timeline-1.html`;
    await reportAudit(w.auditor, { url: SUMMARY, summary: 's', items: ['R1 https://github.com/o/r/pull/7', `${timeline} の時系列`] });
    expect(readAudits(w.tpm).at(-1)).toMatchObject({ kind: 'report', items: ['R1 https://github.com/o/r/pull/7', `${timeline} の時系列`] });
    expect(readAudits(w.tpm).map(e => e.kind)).toEqual(['start', 'report']);
    expect(w.posted('tpm').filter(m => m.text.startsWith('【decided】'))).toEqual([]);
  });
});

describe('前の監査（詳細も種類 audit で置いた監査 3）', () => {
  test('まとめと違う audit-N の URL は前の監査の詳細として受け、題を引く', async () => {
    const w = await withMembers();
    const file = join(w.root, 'old.html');
    writeFileSync(file, '<html><head><title lang="ja">監査 3・R18 の詳細</title></head></html>');
    await pagePut(w.auditor, file, { kind: 'audit' });
    const old = summary(w, 1);
    const SUMMARY = summary(w, 2);
    await pagePut(w.auditor, file, { kind: 'audit' });
    await reportDecided(w.auditor, { url: SUMMARY, adopted: [`${old} Product Manager の言葉（原文）:「する」`], accepted: [], later: [] });
    expect(w.posted('tpm').at(-1)?.text).toBe(`【decided】${SUMMARY} する: 監査 3・R18 の詳細 ${old} Product Manager の言葉（原文）:「する」`);
  });
});

describe('誰が打てるか', () => {
  test('監査の命令は Auditor だけ。hook の印も、Auditor でだけ書く', async () => {
    const w = await withMembers();
    await assign(w.tpm, 't-x7k2', { role: 'software-engineer', title: '題', brief: BRIEF, wait: 0 });
    await hello(w.se);
    expect(() => auditBegin(w.se, [])).toThrow(/roster audit begin は Auditor（Audit の居場所）が打ちます/);
    expect(() => auditBegin(w.tpm, [])).toThrow(/Auditor（Audit の居場所）が打ちます/);
    await expect(reportAudit(w.se, { url: PAGE, summary: 's', items: [] })).rejects.toThrow(/roster report audit は Auditor が打ちます/);
    await expect(reportDecided(w.se, { url: PAGE, adopted: ['R1'], accepted: [], later: [] })).rejects.toThrow(/roster report decided は Auditor/);
    auditFresh(w.se, hook('clear'));
    auditFresh(w.tpm, hook('startup'));
    expect(readAudits(w.tpm).map(e => e.kind)).toEqual(['start']);
  });

  test('Auditor は、PR や【done】の命令を打たない。問いと【incident】は打てる', async () => {
    const w = await withMembers();
    for (const [command, run] of [
      ['roster report done', () => reportDone(w.auditor, { kind: 'audit', summary: 's', remaining: 'なし', decisions: 'なし', points: [] })],
      ['roster report end', () => reportEnd(w.auditor, { prs: [], removed: [], left: 'なし' })],
      ['roster report merged', () => reportMerged(w.auditor, { pr: 'https://github.com/o/r/pull/7', note: 'x' })],
      ['roster report doc-fix', () => reportDocFix(w.auditor, { pr: 'https://github.com/o/r/pull/7', note: 'x' })],
      ['roster ask ceo', () => askCeo(w.auditor, { url: PAGE, items: ['x'], waitingFor: 'x' })],
    ] as const) await expect(async () => await run(), command).rejects.toThrow(`Auditor は ${command} を打ちません`);
    expect(w.posted('tpm')).toEqual([]);
    expect((await askTpm(w.auditor, { text: 'この件の依頼書の URL を教えてほしい', waitingFor: '依頼書の URL' }))[0]).toBe('送った: 【ask-tpm】→ file:tpm（相手の手が空いた時に届く。送り直さない）');
    expect((await reportIncident(w.auditor, { text: '監査のページに誤りを書いた', type: 'reliability', tags: ['監査の誤り'], severe: false }))[0]).toMatch(/^台帳に書いた: #1 信頼性 audit /);
  });
});

describe('TPM メンバーの名簿の「前の監査」の 1 行', () => {
  test('Auditor を 1 度も起こしていなければ出さない。起こした後は、前の報告の日と日数を出す', async () => {
    const fresh = world();
    await hello(fresh.tpm, TPM);
    expect(await roles(fresh.tpm)).toEqual(['名簿: メンバーはいない']);
    const w = await withMembers();
    const SUMMARY = summary(w);
    expect((await roles(w.tpm)).at(-1)).toBe('前の監査: まだ無い（目安は週 1。Product Manager が Audit の居場所で /audit を呼ぶ）');
    await reportAudit(w.auditor, { url: SUMMARY, summary: '要点', items: [] });
    at(w, '2026-11-26T11:59:00.000Z');
    expect((await roles(w.tpm)).at(-1)).toBe('前の監査: 2026-11-20（5 日前。目安は週 1）');
    at(w, '2026-11-28T12:00:00.000Z');
    expect((await roles(w.tpm)).at(-1)).toBe('前の監査: 2026-11-20（8 日前。目安は週 1。目安を過ぎているので、Product Manager に一言伝える）');
    expect((await hello(w.tpm, TPM)).at(-1)).toMatch(/^前の監査: 2026-11-20（8 日前/);
  });
});
