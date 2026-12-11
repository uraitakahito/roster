import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test, vi } from 'vitest';
import { memberOf } from '../src/castlist.ts';
import { askPm, dismiss, reportDone, reportEnd } from '../src/commands/messages.ts';
import { hello } from '../src/commands/role-side.ts';
import { memberAdd, memberClose } from '../src/commands/member.ts';
import { collect } from '../src/commands/timeline.ts';
import { assign, close, roles } from '../src/commands/tpm-side.ts';
import { sendsMessage } from '../src/guard.ts';
import { allRoles, readRole, repoMemberKeys, repoMembers, writeRole } from '../src/roster.ts';
import { BRIEF, world, type World } from './helpers.ts';

const ADD = { brief: BRIEF, wait: 0 } as const;

/** Tech Lead メンバー（AI-36・file:1）が名乗った所まで。members は、TPM メンバーが下げた repo のメンバーの数の上限（無ければ渡さない。上限は 5）。config は project の設定。 */
async function led(members?: number, config: Record<string, unknown> = {}): Promise<World & { lead: World['tpm'] }> {
  const w = world(config);
  await hello(w.tpm);
  await assign(w.tpm, 'AI-36', { role: 'tech-lead', title: '3 つの repo', brief: BRIEF, wait: 0, ...(members === undefined ? {} : { members }) });
  const lead = w.role('AI-36', 'file:1');
  await hello(lead);
  return { ...w, lead };
}

describe('roster member add（Tech Lead メンバーが repo のメンバーを起こす）', () => {
  test('名簿に <課題の Key>.<名> の行（Software Engineer メンバー・親の課題つき）を書き、メンバーを起こす。起こしたメンバーは名乗りで依頼書を受ける', async () => {
    const w = await led(2);
    const out = await memberAdd(w.lead, 'pagetray', { ...ADD, title: 'server' });
    expect(out).toEqual(['起こした: SWE AI-36 pagetray: server（file:2・Opus 5.5 · medium）', `folder: ${w.project}`, '名簿の Key: AI-36.pagetray', '名乗り（roster hello）は待っていない']);
    expect(readRole(w.tpm, 'AI-36.pagetray')).toMatchObject({ key: 'AI-36.pagetray', subject: 'AI-36', role: 'software-engineer', brief: BRIEF, firstBrief: BRIEF, address: 'file:2' });
    expect(w.wire.look('file:2')?.color).toBe('Green');
    // メンバーを起こす所は、TPM メンバーの roster assign と同じ関数を通る（同じ run-role の命令。hook は run-role が付ける）。
    expect(w.wire.command('file:2')).toBe(`${w.tpm.root}/cli/bin/roster run-role AI-36.pagetray --project ${w.project} --state ${w.tpm.state.dir}`);
    const said = await hello(w.role('AI-36.pagetray', 'file:2'));
    expect(said).toContain('役割: Software Engineer');
    expect(said).toContain('課題の Key: AI-36');
    expect(said).toContain('名簿の Key: AI-36.pagetray');
    expect(said).toContain('Tech Lead メンバー: Lead AI-36: 3 つの repo（このメンバーを起こし、依頼書を渡したメンバー）');
    expect(said).toContain(`依頼書: ${BRIEF}`);
  });

  test('repo のメンバー（役割は software-engineer）は、設定の software-engineer.compactWindow を受ける。Tech Lead メンバーは受けない（t-ytmq）', async () => {
    const w = await led(1, { 'software-engineer': { compactWindow: 200000 } });
    await memberAdd(w.lead, 'pagetray', ADD);
    expect(readRole(w.tpm, 'AI-36.pagetray')?.compactWindow).toBe('200000');
    expect(readRole(w.tpm, 'AI-36')).not.toHaveProperty('compactWindow');
  });

  test('課題管理の課題は親と同じ。--cwd で受け持つ repo の folder に起こす', async () => {
    const w = world({ tracker: 'jira' });
    await hello(w.tpm);
    await assign(w.tpm, 'AI-36', { role: 'tech-lead', brief: BRIEF, issue: 'AI-36', noIssueCopy: '試験', wait: 0, members: 1 });
    const lead = w.role('AI-36', 'file:1');
    await hello(lead);
    await memberAdd(lead, 'roster', { ...ADD, cwd: '/tmp' });
    expect(readRole(w.tpm, 'AI-36.roster')).toMatchObject({ issue: 'AI-36', cwd: '/tmp' });
  });

  test('課題の写しは、Tech Lead メンバーが受けた物（か、作らなかった訳）をそのまま渡す。メンバーごとに写し直さない', async () => {
    const w = await led(2);
    const page = readRole(w.tpm, 'AI-36')?.issuePage;
    expect(page).toMatch(/\/AI-36\/issue-1\.html$/);
    const before = w.asked().length;
    await memberAdd(w.lead, 'pagetray', ADD);
    expect(readRole(w.tpm, 'AI-36.pagetray')?.issuePage).toBe(page);
    // 置き場には、依頼書の概要の節を読む 1 度しか頼まない（写しを置き直さない）。
    expect(w.asked().slice(before).filter(a => a.startsWith('PUT') || a.startsWith('POST'))).toEqual([]);
    const skipped = world({ tracker: 'jira' });
    await hello(skipped.tpm);
    await assign(skipped.tpm, 'AI-36', { role: 'tech-lead', brief: BRIEF, issue: 'AI-36', noIssueCopy: 'Jira の認証が切れている', wait: 0, members: 1 });
    const lead = skipped.role('AI-36', 'file:1');
    await hello(lead);
    await memberAdd(lead, 'pagetray', ADD);
    expect(readRole(skipped.tpm, 'AI-36.pagetray')).toMatchObject({ issueCopySkipped: 'Jira の認証が切れている' });
    expect(await hello(skipped.role('AI-36.pagetray', 'file:2'))).toContain('課題の写し: 無し（Jira の認証が切れている）');
  });

  test('上限を超える分は断る。数えるのは今の名簿に居る repo のメンバーで、落ちたメンバーを同じ名で起こし直すのは数えない', async () => {
    const w = await led(1);
    await memberAdd(w.lead, 'pagetray', ADD);
    await expect(memberAdd(w.lead, 'castlist', ADD)).rejects.toThrow(/^repo のメンバーは 1 人までです（TPM メンバーが決めた上限。今: AI-36\.pagetray）。起こしていません。数を増やすなら、roster ask tpm で頼んでください（5 人まで）/);
    expect(repoMembers(w.tpm, 'AI-36').map(r => r.key)).toEqual(['AI-36.pagetray']);
    w.wire.close('file:2');
    expect((await memberAdd(w.lead, 'pagetray', ADD))[0]).toMatch(/^起こし直した: SWE AI-36 pagetray: 課題（file:3/);
  });

  test('Tech Lead メンバーを起こし直す時、--members が無ければ前の上限を受け継ぐ', async () => {
    const w = await led(2);
    w.wire.close('file:1');
    await assign(w.tpm, 'AI-36', { role: 'tech-lead', brief: BRIEF, wait: 0 });
    expect(readRole(w.tpm, 'AI-36')?.members).toBe(2);
    await assign(w.tpm, 'AI-36', { role: 'tech-lead', brief: BRIEF, wait: 0, members: 3, supersede: true });
    expect(readRole(w.tpm, 'AI-36')?.members).toBe(3);
  });

  test('上限は、続きの依頼書でも替えられる', async () => {
    const w = await led(1);
    await memberAdd(w.lead, 'pagetray', ADD);
    await assign(w.tpm, 'AI-36', { role: 'tech-lead', brief: BRIEF, wait: 0, members: 2, supersede: true });
    expect((await memberAdd(w.lead, 'castlist', ADD))[0]).toMatch(/^起こした: SWE AI-36 castlist/);
  });

  test('--members が無ければ 5 人まで起こせる。6 人目は「5 人が上限」で断る（頼む手を勧めない）', async () => {
    const w = await led();
    for (const name of ['a1', 'a2', 'a3', 'a4', 'a5']) expect((await memberAdd(w.lead, name, ADD))[0]).toMatch(new RegExp(`^起こした: SWE AI-36 ${name}`));
    const sixth = memberAdd(w.lead, 'a6', ADD);
    await expect(sixth).rejects.toThrow(/^repo のメンバーは 5 人が上限です（今: AI-36\.a1・AI-36\.a2・AI-36\.a3・AI-36\.a4・AI-36\.a5）。起こしていません。これより増やせません/);
    await expect(sixth).rejects.not.toThrow(/roster ask tpm/);
    expect(repoMembers(w.tpm, 'AI-36')).toHaveLength(5);
  });

  test('--members 5 を付けた時も、6 人目は「5 人が上限」の字で断る', async () => {
    const w = await led(5);
    for (const name of ['a1', 'a2', 'a3', 'a4', 'a5']) await memberAdd(w.lead, name, ADD);
    await expect(memberAdd(w.lead, 'a6', ADD)).rejects.toThrow(/^repo のメンバーは 5 人が上限です.*これより増やせません/);
  });

  test('名簿に 5 を超える古い値（members: 6）が残っていても、5 で縛る', async () => {
    const w = await led();
    const record = readRole(w.tpm, 'AI-36');
    if (record === undefined) throw new Error('AI-36 の行が無い');
    writeRole(w.tpm, { ...record, members: 6 });
    for (const name of ['a1', 'a2', 'a3', 'a4', 'a5']) await memberAdd(w.lead, name, ADD);
    await expect(memberAdd(w.lead, 'a6', ADD)).rejects.toThrow(/^repo のメンバーは 5 人が上限です/);
  });

  test('断る: もう居るメンバー・名の形・名 staff・Tech Lead メンバーでない者', async () => {
    const w = await led(3);
    await memberAdd(w.lead, 'pagetray', ADD);
    await expect(memberAdd(w.lead, 'pagetray', ADD)).rejects.toThrow(/^AI-36\.pagetray のメンバーは、もう居ます（file:2）。起こしていません/);
    await expect(memberAdd(w.lead, 'Page Tray', ADD)).rejects.toThrow(/repo のメンバーの名は、英小文字・数字・- だけ/);
    await expect(memberAdd(w.lead, 'staff', ADD)).rejects.toThrow(/repo のメンバーの名 staff は使えません/);
    await expect(memberAdd(w.role('AI-36.pagetray', 'file:2'), 'x', ADD)).rejects.toThrow(/^roster member add は Tech Lead メンバーが打ちます.*Software Engineer メンバーの session（AI-36\.pagetray）/);
    await expect(memberAdd(w.tpm, 'x', ADD)).rejects.toThrow(/\$ROSTER_KEY がありません/);
    expect(allRoles(w.tpm).map(r => r.key).sort()).toEqual(['AI-36', 'AI-36.pagetray']);
  });

  test('--members は --role tech-lead だけ・1〜5 の整数', async () => {
    const w = world();
    await hello(w.tpm);
    await expect(assign(w.tpm, 't-x7k2', { role: 'software-engineer', brief: BRIEF, wait: 0, members: 2 })).rejects.toThrow(/--members は --role tech-lead だけ/);
    await expect(assign(w.tpm, 'AI-36', { role: 'tech-lead', brief: BRIEF, wait: 0, members: 0 })).rejects.toThrow(/--members は 1〜5 の整数/);
    await expect(assign(w.tpm, 'AI-36', { role: 'tech-lead', brief: BRIEF, wait: 0, members: 6 })).rejects.toThrow(/^--members は 1〜5 の整数にしてください（repo のメンバーの数の上限を下げる時だけ付ける。無ければ 5。戻すなら --members 5）/);
    await expect(assign(w.tpm, 'AI-36', { role: 'tech-lead', brief: BRIEF, wait: 0, members: 2.5 })).rejects.toThrow(/--members は 1〜5 の整数/);
    await assign(w.tpm, 'AI-36', { role: 'tech-lead', brief: BRIEF, wait: 0, members: 5 });
    expect(readRole(w.tpm, 'AI-36')?.members).toBe(5);
  });

  test('guard は roster member を送る命令と見る（subagent に打たせない守りが見分ける）。前の名 roster seat も', () => {
    expect(sendsMessage('roster member add pagetray --brief http://x')).toBe(true);
    expect(sendsMessage('roster member close pagetray')).toBe(true);
    expect(sendsMessage('roster seat add pagetray --brief http://x')).toBe(true);
    expect(sendsMessage('roster membership')).toBe(false);
  });
});

describe('前の名の状態（t-2gjz）', () => {
  /** fn の間に stderr に書いた字を返す。 */
  const stderrOf = (fn: () => void): string => {
    let out = '';
    const write = vi.spyOn(process.stderr, 'write').mockImplementation((chunk: string | Uint8Array) => {
      out += String(chunk);
      return true;
    });
    try {
      fn();
    }
    finally {
      write.mockRestore();
    }
    return out;
  };

  test('名簿の欄 seats（前の名）は members として読み、書く時は members だけを書く。上限もそれで縛る', async () => {
    const w = await led();
    const record = readRole(w.tpm, 'AI-36');
    if (record === undefined) throw new Error('AI-36 の行が無い');
    w.tpm.state.write('roles/AI-36.jsonc', { ...record, members: undefined, seats: 1 });
    expect(readRole(w.tpm, 'AI-36')?.members).toBe(1);
    expect(readRole(w.tpm, 'AI-36')).not.toHaveProperty('seats');
    expect(allRoles(w.tpm).find(r => r.key === 'AI-36')?.members).toBe(1);
    await memberAdd(w.lead, 'pagetray', ADD);
    await expect(memberAdd(w.lead, 'castlist', ADD)).rejects.toThrow(/^repo のメンバーは 1 人までです/);
    writeRole(w.tpm, readRole(w.tpm, 'AI-36')!);
    const stored = w.tpm.state.read<Record<string, unknown>>('roles/AI-36.jsonc');
    expect(stored?.members).toBe(1);
    expect(stored).not.toHaveProperty('seats');
  });

  test('members と seats が両方あれば members を読む', async () => {
    const w = await led(3);
    w.tpm.state.write('roles/AI-36.jsonc', { ...readRole(w.tpm, 'AI-36'), seats: 1 });
    expect(readRole(w.tpm, 'AI-36')?.members).toBe(3);
  });

  test('控えの file が前の名 repo-seats.jsonl だけなら、初めて読む時に repo-members.jsonl へ移して 1 行出す', () => {
    const w = world();
    w.tpm.state.append('repo-seats.jsonl', { at: '2026-01-01T00:00:00.000Z', lead: 'AI-36', key: 'AI-36.pagetray' });
    let keys: string[] = [];
    const out = stderrOf(() => {
      keys = repoMemberKeys(w.tpm, 'AI-36');
    });
    expect(keys).toEqual(['AI-36.pagetray']);
    expect(out).toBe(`roster: 状態の file repo-seats.jsonl を、新しい名 repo-members.jsonl に移した（${w.tpm.state.dir}）\n`);
    expect(existsSync(join(w.tpm.state.dir, 'repo-seats.jsonl'))).toBe(false);
    expect(w.tpm.state.lines('repo-members.jsonl')).toEqual([{ at: '2026-01-01T00:00:00.000Z', lead: 'AI-36', key: 'AI-36.pagetray' }]);
    // 移した後は、もう出さない。
    expect(stderrOf(() => repoMemberKeys(w.tpm, 'AI-36'))).toBe('');
  });

  test('新しい repo-members.jsonl があれば、前の名の file には触らずに新しい方を読む', () => {
    const w = world();
    w.tpm.state.append('repo-seats.jsonl', { at: '2026-01-01T00:00:00.000Z', lead: 'AI-36', key: 'AI-36.old' });
    w.tpm.state.append('repo-members.jsonl', { at: '2026-01-02T00:00:00.000Z', lead: 'AI-36', key: 'AI-36.new' });
    let keys: string[] = [];
    expect(stderrOf(() => {
      keys = repoMemberKeys(w.tpm, 'AI-36');
    })).toBe('');
    expect(keys).toEqual(['AI-36.new']);
    expect(existsSync(join(w.tpm.state.dir, 'repo-seats.jsonl'))).toBe(true);
  });
});

describe('repo のメンバーと、TPM メンバーの命令', () => {
  test('roster assign・roster dismiss は、repo のメンバーを断る（名簿の行で見分ける）', async () => {
    const w = await led(1);
    await memberAdd(w.lead, 'pagetray', ADD);
    await expect(assign(w.tpm, 'AI-36.pagetray', { role: 'software-engineer', brief: BRIEF, wait: 0 })).rejects.toThrow(/^AI-36\.pagetray は、AI-36 の Tech Lead メンバーが起こした repo のメンバーです/);
    await expect(dismiss(w.tpm, 'AI-36.pagetray', { handover: false })).rejects.toThrow(/^AI-36\.pagetray は、AI-36 の Tech Lead メンバーが起こした repo のメンバーです。片付けの指示は Tech Lead メンバーが送ります/);
    // 点を含む Key でも、名簿に親の課題を持つ行が無ければ、いつもの課題の Key として振れる。
    expect((await assign(w.tpm, 'web.app', { role: 'software-engineer', brief: BRIEF, wait: 0 }))[0]).toMatch(/^起こした: SWE web\.app/);
  });

  test('roster assign は、動いているメンバーと違う役割では振れない（依頼書が、役割を替えたつもりで今のメンバーに届くのを止める）', async () => {
    const w = await led(1);
    await expect(assign(w.tpm, 'AI-36', { role: 'software-engineer', brief: BRIEF, wait: 0 })).rejects.toThrow(/^AI-36 には、Tech Lead メンバーがもう動いています（file:1）。--role software-engineer では起こせません・依頼書も送っていません/);
    expect(w.posted('file:1')).toEqual([]);
  });

  test('roster roles は、居場所の無い repo のメンバーに、Tech Lead メンバーの命令を案内する', async () => {
    const w = await led(1);
    await memberAdd(w.lead, 'pagetray', ADD);
    w.wire.close('file:2');
    expect((await roles(w.tpm)).find(l => l.startsWith('- AI-36.pagetray'))).toContain('消えた（居場所が無い。AI-36 の Tech Lead メンバーが roster member add で起こし直すか、roster member close で名簿から消す）');
  });

  test('roster close <課題の Key> は、残った repo のメンバーも一緒に閉じる', async () => {
    const w = await led(2);
    await memberAdd(w.lead, 'pagetray', ADD);
    await memberAdd(w.lead, 'castlist', ADD);
    const out = await close(w.tpm, 'AI-36');
    expect(out).toEqual(['閉じた: Lead AI-36: 3 つの repo（file:1）', '閉じた: SWE AI-36 castlist: 課題（file:3）', '閉じた: SWE AI-36 pagetray: 課題（file:2）']);
    expect(allRoles(w.tpm)).toEqual([]);
    expect(w.wire.workspaces()).toEqual([]);
  });
});

describe('roster member close（Tech Lead メンバーが repo のメンバーを閉じる）', () => {
  test('片付けの終わり（【end】）を送っていない、居るメンバーは閉じない。居場所の無いメンバーは閉じる', async () => {
    const w = await led(2);
    await memberAdd(w.lead, 'pagetray', ADD);
    await expect(memberClose(w.lead, 'pagetray')).rejects.toThrow(/まだ片付けの終わり（【end】）を送っていません。閉じていません/);
    expect(readRole(w.tpm, 'AI-36.pagetray')).toBeDefined();
    w.wire.close('file:2');
    expect(await memberClose(w.lead, 'pagetray')).toEqual(['閉じた: SWE AI-36 pagetray: 課題（居場所はもう無かった）']);
    expect(readRole(w.tpm, 'AI-36.pagetray')).toBeUndefined();
  });

  test('起こし直して、まだ名乗っていないメンバーは、前の回の【end】では閉じない', async () => {
    const w = await led(2);
    await memberAdd(w.lead, 'pagetray', ADD);
    const old = w.role('AI-36.pagetray', 'file:2');
    await hello(old);
    writeRole(w.tpm, { ...readRole(w.tpm, 'AI-36.pagetray')!, dismissed: 'done' });
    await reportEnd(old, { prs: [], removed: [], left: 'なし' });
    w.wire.close('file:2');
    await memberAdd(w.lead, 'pagetray', ADD);
    await expect(memberClose(w.lead, 'pagetray')).rejects.toThrow(/まだ片付けの終わり（【end】）を送っていません/);
  });

  test('その repo のメンバーを見る Staff Engineer メンバーが残っていれば、一緒に閉じる', async () => {
    const w = await led(2);
    await memberAdd(w.lead, 'pagetray', ADD);
    const member = readRole(w.tpm, 'AI-36.pagetray')!;
    writeRole(w.tpm, { ...member, key: 'AI-36.pagetray.staff', subject: 'AI-36.pagetray', role: 'staff-engineer', title: 'レビュー AI-36.pagetray: PR #1', address: 'file:9' });
    w.wire.close('file:2');
    expect(await memberClose(w.lead, 'pagetray')).toEqual(['閉じた: SWE AI-36 pagetray: 課題（居場所はもう無かった）', '閉じた: レビュー AI-36.pagetray: PR #1（居場所はもう無かった）']);
    expect(allRoles(w.tpm).map(r => r.key)).toEqual(['AI-36']);
  });

  test('【end】を送ったメンバーは閉じる', async () => {
    const w = await led(2);
    await memberAdd(w.lead, 'pagetray', ADD);
    const member = w.role('AI-36.pagetray', 'file:2');
    await hello(member);
    // 片付けの指示（【dismiss】）を受けたメンバーにする（指示を送る命令は、後の段で足す）。
    writeRole(w.tpm, { ...readRole(w.tpm, 'AI-36.pagetray')!, dismissed: 'done' });
    await reportEnd(member, { prs: [], removed: [], left: 'なし' });
    expect(await memberClose(w.lead, 'pagetray')).toEqual(['閉じた: SWE AI-36 pagetray: 課題（file:2）']);
    expect(w.wire.workspaces().map(s => s.address)).toEqual(['file:1']);
  });

  test('断る: 名簿に無いメンバー・別の課題のメンバー・Tech Lead メンバーでない者', async () => {
    const w = await led(2);
    await memberAdd(w.lead, 'pagetray', ADD);
    await expect(memberClose(w.lead, 'castlist')).rejects.toThrow(/^AI-36\.castlist のメンバーが名簿にいません/);
    await expect(memberClose(w.role('AI-36.pagetray', 'file:2'), 'pagetray')).rejects.toThrow(/^roster member close は Tech Lead メンバーが打ちます/);
  });
});

describe('repo のメンバーの後始末', () => {
  /** github の課題 gh-12 を受け持つ Tech Lead メンバー（file:1）と、repo のメンバー pagetray（file:2）。どちらも【dismiss】を受けた事にしてある。 */
  async function tracked(): Promise<World & { lead: World['tpm'], member: World['tpm'] }> {
    const w = world({ tracker: 'github' });
    await hello(w.tpm);
    await assign(w.tpm, 'gh-12', { role: 'tech-lead', brief: BRIEF, issue: 'gh-12', noIssueCopy: '試験', wait: 0, members: 1 });
    const lead = w.role('gh-12', 'file:1');
    await hello(lead);
    await memberAdd(lead, 'pagetray', ADD);
    const member = w.role('gh-12.pagetray', 'file:2');
    await hello(member);
    for (const key of ['gh-12', 'gh-12.pagetray']) writeRole(w.tpm, { ...readRole(w.tpm, key)!, dismissed: 'done' });
    return { ...w, lead, member };
  }
  const bodies = (w: World): string[] => w.calls.filter(c => c.args[1] === 'comment').map(c => c.options?.input ?? '');
  const closes = (w: World): number => w.calls.filter(c => c.args[1] === 'close').length;

  test('repo のメンバーの【end】は課題を済みにしない。Tech Lead メンバーの【end】で済みになる。repo のメンバーの記録の 1 行目には repo のメンバーの名が入る', async () => {
    const w = await tracked();
    await reportDone(w.member, { kind: 'result', summary: 'server を入れた', remaining: 'なし', decisions: 'なし', points: [] });
    const ended = await reportEnd(w.member, { prs: [], removed: [], left: 'なし' });
    expect(ended).toContain('課題は閉じない: gh-12（repo のメンバー。課題を済みにするのは、Tech Lead メンバーの片付けの時）');
    expect(closes(w)).toBe(0);
    // Tech Lead メンバーは、repo のメンバーが名簿に残っている間は終えられない。
    await expect(reportEnd(w.lead, { prs: [], removed: [], left: 'なし' })).rejects.toThrow(/^repo のメンバーが名簿に残っています（gh-12\.pagetray）。【end】は送っていません/);
    await memberClose(w.lead, 'pagetray');
    expect(await reportEnd(w.lead, { prs: [], removed: [], left: 'なし' })).toContain('課題を閉じた: gh-12');
    expect(closes(w)).toBe(1);
    expect(bodies(w)).toEqual([
      '【結果】Software Engineer（pagetray）: server を入れた',
      '【結果】Software Engineer（pagetray）: 片付けた（残っている物: なし）',
      '【結果】Tech Lead: 片付けた（残っている物: なし）',
    ]);
  });

  test('repo のメンバーは roster ask pm を打てない（確認は Tech Lead メンバーがまとめる）', async () => {
    const w = await tracked();
    await expect(askPm(w.member, { url: 'https://claude.ai/artifact/c1', items: ['案'], waitingFor: '案' })).rejects.toThrow(/^repo のメンバー（gh-12\.pagetray）は roster ask pm を打ちません.*roster ask lead で Tech Lead メンバー（gh-12）に送ってください/);
    expect(bodies(w)).toEqual([]);
    expect(w.posted('file:tpm')).toEqual([]);
  });

  test('出来事の時系列は、課題の Key で集めると repo のメンバーの行も入る（別の課題は入らない）', async () => {
    const w = await tracked();
    await reportDone(w.member, { kind: 'result', summary: 'server を入れた', remaining: 'なし', decisions: 'なし', points: [] });
    expect(collect(w.tpm, 'gh-12').some(e => e.what.includes('【done】') && e.what.includes('server を入れた'))).toBe(true);
    expect(collect(w.tpm, 'gh-1').some(e => e.what.includes('【done】'))).toBe(false);
    // 点を含む別の課題（Key の頭が同じ）は混ぜない。閉じた repo のメンバーの記録は、控えで集め続ける。
    await assign(w.tpm, 'gh-12.other', { role: 'software-engineer', brief: BRIEF, noIssueCopy: '試験', wait: 0 });
    const other = w.role('gh-12.other', 'file:3');
    await hello(other);
    await reportDone(other, { kind: 'result', summary: '別の課題の成果', remaining: 'なし', decisions: 'なし', points: [] });
    w.wire.close('file:2');
    await memberClose(w.lead, 'pagetray');
    const whats = collect(w.tpm, 'gh-12').map(e => e.what);
    expect(whats.some(t => t.includes('別の課題の成果'))).toBe(false);
    expect(whats.some(t => t.includes('server を入れた'))).toBe(true);
  });

  test('台帳での名はメンバーごと（<課題の Key>-<名>-swe）。親の課題の Key を subject に持つ', async () => {
    const w = await tracked();
    expect(memberOf(w.member)).toEqual({ prefix: 'gh-12-pagetray-swe', role: 'software-engineer', key: 'gh-12.pagetray', subject: 'gh-12' });
    expect(memberOf(w.lead)).toEqual({ prefix: 'gh-12-lead', role: 'tech-lead', key: 'gh-12' });
  });
});
