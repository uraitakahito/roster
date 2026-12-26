// Tech Lead メンバーと repo のメンバーが、じかに話す道（AI-45 の段 3）。repo のメンバーの成果・merge の知らせ・片付けの終わり・問いは Tech Lead メンバーへ、
// Tech Lead メンバーの依頼書・知らせ・片付けの指示は repo のメンバーへ届く。思わぬ出来事・共有の環境の頼み・相談は、TPM メンバーへ届く。
import { describe, expect, test } from 'vitest';
import { askDevops, askLead, askTpm, reportDone, reportEnd, reportIncident, reportMerged, type DoneOptions } from '../src/commands/messages.ts';
import { hello } from '../src/commands/role-side.ts';
import { memberAdd, memberBrief, memberClose, memberDismiss, memberNotify } from '../src/commands/member.ts';
import { collect } from '../src/commands/timeline.ts';
import { assign } from '../src/commands/tpm-side.ts';
import { readRole, writeRole } from '../src/roster.ts';
import { BRIEF, world, type World, MAIN_PASSED, REVIEW_NONE } from './helpers.ts';

const BRIEF2 = BRIEF.replace('brief-1', 'brief-2');
const DONE: DoneOptions = { kind: 'result', summary: 'server を入れた', remaining: 'なし', decisions: 'なし', points: [] };
const PR = 'https://github.com/o/pagetray/pull/7';

type Ctx = World['tpm'];

/** Tech Lead メンバー（AI-36・file:1）と、名乗った repo のメンバー pagetray（file:2）。 */
async function split(): Promise<World & { lead: Ctx, member: Ctx, texts: (address: string) => string[] }> {
  const w = world();
  await hello(w.tpm);
  await assign(w.tpm, 'AI-36', { role: 'tech-lead', title: '3 つの repo', brief: BRIEF, wait: 0, members: 2 });
  const lead = w.role('AI-36', 'file:1');
  await hello(lead);
  await memberAdd(lead, 'pagetray', { brief: BRIEF, wait: 0 });
  const member = w.role('AI-36.pagetray', 'file:2');
  await hello(member);
  return { ...w, lead, member, texts: address => w.posted(address).map(m => m.text) };
}

describe('repo のメンバーから上へ（Tech Lead メンバーへ届く物）', () => {
  test('成果（【done】）・merge の知らせ（【merged】）は Tech Lead メンバーへ届く。TPM メンバーへは届かない。状態は 回答待ち(Lead)', async () => {
    const w = await split();
    const out = await reportDone(w.member, DONE);
    expect(out[0]).toBe('送った: 【done】→ file:1（相手の手が空いた時に届く。送り直さない）');
    expect(out.at(-1)).toBe('状態: 回答待ち(Lead): 次の依頼（次の【brief】か【dismiss】を待つ。自分から【end】を送らない）');
    await reportMerged(w.member, { pr: PR, note: 'server' });
    expect(w.texts('file:1')).toEqual(['【done】要点: server を入れた／残り: なし／決めてほしいこと: なし', `【merged】${PR} server${MAIN_PASSED}${REVIEW_NONE}`]);
    expect(w.texts('file:tpm')).toEqual([]);
    expect(w.wire.status('file:2')?.wait).toBe('回答待ち(Lead): 次の依頼');
  });

  test('思わぬ出来事・共有の環境の頼み・相談は、repo のメンバーからも TPM メンバーへ届く', async () => {
    const w = await split();
    await reportIncident(w.member, { text: '行き違い', type: 'reliability', tags: [], severe: false });
    await askDevops(w.member, { what: 'builder', why: '落ちた', urgent: false });
    await askTpm(w.member, { text: 'Tech Lead メンバーが応えない', waitingFor: '答え' });
    expect(w.texts('file:tpm').map(t => /^【([^】]+)】/.exec(t)?.[1])).toEqual(['incident', 'ask-devops', 'ask-tpm']);
    expect(w.texts('file:1')).toEqual([]);
  });

  test('問い（roster ask lead）は Tech Lead メンバーへ届き、状態が 回答待ち(Lead) になる。repo のメンバーでないメンバーは打てない', async () => {
    const w = await split();
    expect(await askLead(w.member, { text: '境の取り決めの欄の名は？', waitingFor: '欄の名' })).toEqual(['送った: 【ask-lead】→ file:1（相手の手が空いた時に届く。送り直さない）', '状態: 回答待ち(Lead): 欄の名']);
    expect(w.texts('file:1')).toEqual(['【ask-lead】境の取り決めの欄の名は？']);
    await expect(askLead(w.lead, { text: 'x', waitingFor: 'y' })).rejects.toThrow(/^roster ask lead は、Tech Lead メンバーが起こした repo のメンバーが打ちます/);
  });

  test('2 度送りは、Tech Lead メンバーの宛先で止まる', async () => {
    const w = await split();
    await reportMerged(w.member, { pr: PR, note: 'server' });
    await expect(reportMerged(w.member, { pr: PR, note: 'server' })).rejects.toThrow(/^同じ【merged】を、.*もう送っています/);
    expect(w.texts('file:1')).toHaveLength(1);
  });

  test('TPM メンバーの宛先が無くても、repo のメンバーの成果は Tech Lead メンバーへ送れる', async () => {
    const w = await split();
    w.tpm.state.remove('tpm.jsonc');
    expect((await reportDone(w.member, DONE))[0]).toMatch(/^送った: 【done】→ file:1/);
  });

  test('Tech Lead メンバーが無ければ、送らず・記録も書かずに止まる（TPM メンバーへの相談を案内する）', async () => {
    const w = await split();
    w.wire.stop('file:1');
    await expect(reportDone(w.member, DONE)).rejects.toThrow(/^AI-36 の Tech Lead メンバーがありません。送っていません・記録も書いていません。roster ask tpm で TPM メンバーに知らせてください/);
    await expect(askLead(w.member, { text: 'x', waitingFor: 'y' })).rejects.toThrow(/Tech Lead メンバーがありません/);
    expect((await askTpm(w.member, { text: 'Tech Lead メンバーが無い', waitingFor: '答え' }))[0]).toMatch(/^送った: 【ask-tpm】→ file:tpm/);
  });
});

describe('Tech Lead メンバーから下へ（roster member brief・notify・dismiss）', () => {
  test('次の依頼書（【brief】）: 前の依頼書が済んでいなければ止まり、--after・--supersede で進む。送り手は Tech Lead メンバー', async () => {
    const w = await split();
    await expect(memberBrief(w.lead, 'pagetray', { brief: BRIEF2 })).rejects.toThrow(/^AI-36\.pagetray のメンバーに、まだ済んでいない物があります。送っていません。[\s\S]*【done】が返っていない依頼書: brief-1[\s\S]*させてから進むなら --after、取り消すなら --supersede/);
    expect(await memberBrief(w.lead, 'pagetray', { brief: BRIEF2, after: true })).toEqual(['送った: 【brief】→ file:2（相手の手が空いた時に届く。送り直さない）']);
    const [sent] = w.posted('file:2');
    expect(sent?.from).toBe('Lead AI-36: 3 つの repo');
    // 課題の写し（親の課題の folder に置いた物）の行が間に入る。
    expect(sent?.text).toMatch(new RegExp(`^【brief】${BRIEF2} 課題の写し: \\S+/AI-36/issue-\\d+\\.html brief-1（${BRIEF}）を済ませてから、これをする$`));
    expect(readRole(w.tpm, 'AI-36.pagetray')?.brief).toBe(BRIEF2);
  });

  test('repo のメンバーの【done】は、Tech Lead メンバーの渡した依頼書を、古い順に 1 つずつ済ませる', async () => {
    const w = await split();
    await memberBrief(w.lead, 'pagetray', { brief: BRIEF2, after: true });
    await reportDone(w.member, DONE);
    // brief-1 だけが済み、brief-2 が残る。
    await expect(memberDismiss(w.lead, 'pagetray', {})).rejects.toThrow(/【done】が返っていない依頼書: brief-2[\s\S]*済ませてもらうか取り消すかを決めてください。取り消すなら --supersede/);
    w.pass(31_000);
    await reportDone(w.member, { ...DONE, summary: '試験を足した' });
    expect(await memberDismiss(w.lead, 'pagetray', {})).toEqual(['送った: 【dismiss】→ file:2（相手の手が空いた時に届く。送り直さない）']);
  });

  test('Tech Lead メンバーの題が替わった後の【done】も、前に渡した依頼書を済ませる（送り手を、題の字でなくメンバーの Key で見分ける）', async () => {
    const w = await split();
    await reportDone(w.member, DONE);
    await memberBrief(w.lead, 'pagetray', { brief: BRIEF2 });
    writeRole(w.tpm, { ...readRole(w.tpm, 'AI-36')!, title: 'Lead AI-36: 題を替えた' });
    w.pass(31_000);
    await reportDone(w.member, { ...DONE, summary: '試験を足した' });
    expect((await memberDismiss(w.lead, 'pagetray', {}))[0]).toMatch(/^送った: 【dismiss】/);
  });

  test('知らせ（【notify】）と、片付け: 【dismiss】→ repo のメンバーの【end】が Tech Lead メンバーへ → roster member close', async () => {
    const w = await split();
    await reportDone(w.member, DONE);
    expect(await memberNotify(w.lead, 'pagetray', { text: '欄の名は sessionRef' })).toEqual(['送った: 【notify】→ file:2（相手の手が空いた時に届く。送り直さない）']);
    await memberDismiss(w.lead, 'pagetray', {});
    expect(w.posted('file:2').map(m => m.text)).toEqual(['【notify】欄の名は sessionRef', '【dismiss】このメンバーの仕事に続きは無い。worktree を片付けて【end】を返す（課題は済みにならない。済みにするのは Tech Lead メンバーの片付けの時）。']);
    const ended = await reportEnd(w.member, { prs: [], removed: [], left: 'なし' });
    expect(ended.at(-1)).toBe('状態: 回答待ち(Lead): メンバーを閉じる（居場所は自分で閉じない）');
    expect(w.texts('file:1').at(-1)).toBe('【end】成果: なし／merge した PR: なし／消した worktree: なし／残っている物: なし');
    expect(w.texts('file:tpm')).toEqual([]);
    expect(await memberClose(w.lead, 'pagetray')).toEqual(['閉じた: SWE AI-36 pagetray: 課題（file:2）']);
  });

  test('送る前の検査は、Tech Lead メンバーでも効く: repo のメンバーからまだ読んでいない物があれば、1 度止まる', async () => {
    const w = await split();
    w.hold('file:1');
    await reportDone(w.member, DONE);
    await expect(memberBrief(w.lead, 'pagetray', { brief: BRIEF2 })).rejects.toThrow(/^AI-36\.pagetray のメンバーから、まだ読んでいないメッセージが 1 件あります。送っていません。/);
    expect((await memberBrief(w.lead, 'pagetray', { brief: BRIEF2 }))[0]).toMatch(/^送った: 【brief】/);
  });

  test('居場所の無いメンバーには送らず、Tech Lead メンバーの打てる手（起こし直す・閉じる）を案内する', async () => {
    const w = await split();
    w.wire.stop('file:2');
    for (const send of [() => memberBrief(w.lead, 'pagetray', { brief: BRIEF2 }), () => memberNotify(w.lead, 'pagetray', { text: 'x' }), () => memberDismiss(w.lead, 'pagetray', {})]) {
      await expect(send()).rejects.toThrow(/^AI-36\.pagetray のメンバーの居場所がありません（落ちた・名乗らなかった）。送っていません。起こし直すなら roster member add pagetray --brief <URL>、要らなければ roster member close pagetray で名簿から消す/);
    }
  });

  test('続きの依頼書には、Tech Lead メンバーが今持っている課題の写しを渡す', async () => {
    const w = await split();
    await reportDone(w.member, DONE);
    writeRole(w.tpm, { ...readRole(w.tpm, 'AI-36')!, issuePage: 'http://127.0.0.1:8801/p/AI-36/issue-9.html' });
    await memberBrief({ ...w.lead }, 'pagetray', { brief: BRIEF2 });
    expect(readRole(w.tpm, 'AI-36.pagetray')?.issuePage).toBe('http://127.0.0.1:8801/p/AI-36/issue-9.html');
    expect(w.posted('file:2').at(-1)?.text).toBe(`【brief】${BRIEF2} 課題の写し: http://127.0.0.1:8801/p/AI-36/issue-9.html`);
  });

  test('repo のメンバーのまだ応えていない【ask-lead】が 1 つなら、Tech Lead メンバーの【notify】がそれを返事の先にする。--no-reply は止まり、--keep-open の知らせは、問いを閉じない', async () => {
    const w = await split();
    const rows = (): { id: string, heading: string, replyTo?: string }[] => w.tpm.state.lines('log.jsonl');
    w.pass(60_000);
    await askLead(w.member, { text: '境の取り決めの欄の名は？', waitingFor: '欄の名' });
    const asked = rows().findLast(l => l.heading === 'ask-lead')?.id ?? 'no-ask';
    w.pass(60_000);
    // 開いた問いのある相手への --no-reply は、問いを閉じずに送る形なので止まる（t-b6qd）。
    await expect(memberNotify(w.lead, 'pagetray', { text: '別の知らせ', noReply: true })).rejects.toThrow('AI-36.pagetray のメンバーに、まだ応えていない問いが 1 つあります。--no-reply では、この問いも閉じずに送るので、送っていません。');
    expect(rows().filter(l => l.heading === 'notify')).toHaveLength(0);
    expect(await memberNotify(w.lead, 'pagetray', { text: '別の知らせ', keepOpen: true })).toEqual(['送った: 【notify】→ file:2（相手の手が空いた時に届く。送り直さない）']);
    expect(rows().findLast(l => l.heading === 'notify')).toMatchObject({ noReply: true });
    expect(rows().findLast(l => l.heading === 'notify')?.replyTo).toBeUndefined();
    // repo のメンバーは問い直さなくてよい: 次の【notify】が、前の問いを返事の先にする。
    w.pass(60_000);
    expect(await memberNotify(w.lead, 'pagetray', { text: '欄の名は sessionRef' })).toEqual(['送った: 【notify】→ file:2（相手の手が空いた時に届く。送り直さない）', `返事の先: 【ask-lead】境の取り決めの欄の名は？（id ${asked}）を付けた`]);
    expect(rows().findLast(l => l.heading === 'notify')?.replyTo).toBe(asked);
  });

  test('Tech Lead メンバーの続きの【brief】も、まだ応えていない【ask-lead】が 2 つ以上なら止まり、member notify で閉じる打ち直しを出す。--keep-open なら送る（t-b6qd）', async () => {
    const w = await split();
    const rows = (): { heading: string, noReply?: true, replyTo?: string }[] => w.tpm.state.lines('log.jsonl');
    await reportDone(w.member, DONE);
    w.pass(60_000);
    await askLead(w.member, { text: '1 つ目', waitingFor: '答え' });
    w.pass(60_000);
    await askLead(w.member, { text: '2 つ目', waitingFor: '答え' });
    w.pass(60_000);
    const before = rows().filter(l => l.heading === 'brief').length;
    await expect(memberBrief(w.lead, 'pagetray', { brief: BRIEF2 })).rejects.toThrow('- 先に roster member notify pagetray "<答え>" --reply-to <id> で、問いを 1 つずつ閉じてから、同じ命令を打ち直す');
    expect(rows().filter(l => l.heading === 'brief')).toHaveLength(before);
    await memberBrief(w.lead, 'pagetray', { brief: BRIEF2, keepOpen: true });
    expect(rows().findLast(l => l.heading === 'brief')).toMatchObject({ noReply: true });
  });

  test('メンバーを起こす時の依頼書は、印の行で残り（送り手は Tech Lead メンバー）、起こしたメンバーの最初の【done】がそれを先にする', async () => {
    const w = await split();
    const rows = (): { id: string, heading: string, key: string, from: string, launch?: true, replyTo?: string, sender?: { key: string } }[] => w.tpm.state.lines('log.jsonl');
    const launched = rows().find(l => l.launch === true && l.key === 'AI-36.pagetray');
    expect(launched).toMatchObject({ heading: 'brief', sender: { key: 'AI-36' } });
    await reportDone(w.member, DONE);
    expect(rows().findLast(l => l.heading === 'done')?.replyTo).toBe(launched?.id ?? 'no-launch-row');
  });

  test('時系列の列は、送ったメンバーで決まる（Tech Lead メンバーの【brief】は Tech Lead メンバーの列。TPM メンバーの列に入らない）', async () => {
    const w = await split();
    await reportDone(w.member, DONE);
    await memberBrief(w.lead, 'pagetray', { brief: BRIEF2 });
    const events = collect(w.tpm, 'AI-36').filter(e => e.kind === 'メッセージ');
    // 頭の【brief】（TPM メンバーが Tech Lead メンバーを起こした時の依頼書の行）は TPM メンバーの列。Tech Lead メンバーが repo のメンバーへ送った物（起こす時の行も）は Tech Lead メンバーの列
    expect(events.filter(e => e.what.startsWith('【brief】')).map(e => e.member)).toEqual(['tpm', 'AI-36', 'AI-36']);
    expect(events.find(e => e.what.startsWith('【done】'))?.member).toBe('AI-36.pagetray');
    expect(events.filter(e => e.member === 'tpm').map(e => e.what.slice(0, 7))).toEqual(['【brief】']);
  });

  test('断る: 自分の課題の repo のメンバーでない相手・Tech Lead メンバーでない者', async () => {
    const w = await split();
    await expect(memberBrief(w.lead, 'castlist', { brief: BRIEF2 })).rejects.toThrow(/^AI-36\.castlist のメンバーが名簿にいません/);
    await expect(memberNotify(w.member, 'pagetray', { text: 'x' })).rejects.toThrow(/^roster member notify は Tech Lead メンバーが打ちます/);
    await expect(memberDismiss(w.tpm, 'pagetray', {})).rejects.toThrow(/^roster member dismiss は Tech Lead メンバーが打ちます/);
  });
});
