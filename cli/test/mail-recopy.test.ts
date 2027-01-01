// 置き場に写せなかった物の打ち直し（commands/mail.ts の recopyRecords・roster mail recopy。t-w6aq）。
// 届いた印の写しが 1 度落ちると、置き場の記録が「まだ届いていない」（waiting）のまま残り、lightboard の未着の欄に何週も出ていた。
import { cpSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { close } from '../src/commands/tpm-side.ts';
import { mailPrompt, mailRecopy, tidyMail } from '../src/commands/mail.ts';
import { MESSAGE_RECORD_FAILURES_FILE, messageRecordsSettled, OLD_MESSAGE_RECORD_FAILURES_FILE, type MessageRecordNote } from '../src/commands/message-record.ts';
import { notify, TPM_PARTY } from '../src/commands/messages.ts';
import { RELAYED_FILE } from '../src/commands/route.ts';
import { hello } from '../src/commands/role-side.ts';
import type { World } from './helpers.ts';
import { claim, natsWorld, TPM } from './mail-helpers.ts';

const HOURS = 3_600_000;
const recordOf = (w: World, id: string): Record<string, unknown> | undefined => [...w.store.messages.values()].find(r => r.id === id) as Record<string, unknown> | undefined;
const notes = (w: World): MessageRecordNote[] => w.tpm.state.lines<MessageRecordNote>(MESSAGE_RECORD_FAILURES_FILE);
const lastSentId = (w: World): string => w.tpm.state.lines<{ id: string }>('log.jsonl').at(-1)?.id ?? '';

describe('置き場に写せなかった物の打ち直し', () => {
  test('届いた印の写しが落ちても、TPM メンバーが名乗る時に、渡した記録から「届いた」を打ち直す（届いた時刻・道・回数は初めの渡しの物）', async () => {
    const w = await natsWorld();
    claim(w, w.se, 200);
    await notify(w.tpm, 't-x7k2', { text: '届く物' });
    const id = lastSentId(w);
    await messageRecordsSettled();
    expect(recordOf(w, id)).toMatchObject({ state: 'waiting' });
    w.pass(60_000);
    w.store.down = true;
    await mailPrompt(w.role('t-x7k2', 'file:1'), '{}');
    await messageRecordsSettled();
    expect(recordOf(w, id)).toMatchObject({ state: 'waiting' });
    expect(notes(w).map(n => [n.id, n.reason])).toEqual([[id, '置き場が応えない']]);
    w.store.down = false;
    w.pass(60_000);
    await hello(w.tpm, TPM);
    await messageRecordsSettled();
    expect(recordOf(w, id)).toMatchObject({ state: 'delivered', deliveredAt: '2026-11-20T12:01:00.000Z', via: 'prompt', deliveries: 1 });
  });

  test('送った時の写しが落ちた物は、送った時の状態で置く（送り手の付随する id は付けない）。届かずに終わった物は、その終わりで置く', async () => {
    const w = await natsWorld();
    claim(w, w.se, 200);
    w.store.down = true;
    await notify(w.tpm, 't-x7k2', { text: 'まだ渡っていない物' });
    const waiting = lastSentId(w);
    await messageRecordsSettled();
    w.store.down = false;
    await tidyMail(w.tpm, { sweep: true });
    await messageRecordsSettled();
    expect(recordOf(w, waiting)).toMatchObject({ state: 'waiting', text: '【notify】まだ渡っていない物' });
    expect(recordOf(w, waiting)).not.toHaveProperty('sessionRef');

    // メンバーを閉じて「期限切れ（メンバーを閉じた）」になった物の写しが落ちた。
    await (await w.se.mailroom()).counts('t-x7k2');
    w.store.down = true;
    await close(w.tpm, 't-x7k2');
    await messageRecordsSettled();
    w.store.down = false;
    await tidyMail(w.tpm, { sweep: true });
    await messageRecordsSettled();
    expect(recordOf(w, waiting)).toMatchObject({ state: 'expired', via: 'closed' });
  });

  test('前の回より後の行だけを打ち直す。送る命令の時は 1 時間に 1 度。また写せなければ、次の回に拾う', async () => {
    const w = await natsWorld();
    w.store.down = true;
    await notify(w.tpm, 't-x7k2', { text: '写せない物' });
    const id = lastSentId(w);
    await messageRecordsSettled();
    // 打ち直しもまた落ちる: 写しの記録に新しい行が残る。
    await tidyMail(w.tpm, { sweep: true });
    await messageRecordsSettled();
    expect(notes(w).filter(n => n.id === id)).toHaveLength(2);
    w.store.down = false;
    const puts = w.store.messagePuts.length;
    w.pass(HOURS - 1000);
    await tidyMail(w.tpm, { sweep: false });
    await messageRecordsSettled();
    expect(w.store.messagePuts).toHaveLength(puts);
    w.pass(1000);
    await tidyMail(w.tpm, { sweep: false });
    await messageRecordsSettled();
    expect(w.store.messagePuts.slice(puts).filter(p => p.path.endsWith(`/${id}`))).toHaveLength(1);
    expect(recordOf(w, id)).toMatchObject({ state: 'waiting' });
    // 打ち直せた後は、もう打たない。
    const retried = w.store.messagePuts.length;
    await tidyMail(w.tpm, { sweep: true });
    await messageRecordsSettled();
    expect(w.store.messagePuts).toHaveLength(retried);
  });

  test('写しの記録に壊れた行があっても、TPM メンバーの名乗りと送りは止まらない（打ち直しを見送る）', async () => {
    const w = await natsWorld();
    writeFileSync(join(w.tpm.state.dir, MESSAGE_RECORD_FAILURES_FILE), '{"at":"2026-11-20T12:00:00.000Z","id":"m-1","rea\n');
    expect((await hello(w.tpm, TPM)).some(l => l.startsWith('TPM メンバーの宛先'))).toBe(true);
    w.pass(2 * HOURS);
    await expect(notify(w.tpm, 't-x7k2', { text: '送れる' })).resolves.toHaveLength(1);
  });

  test('渡した後に届かずに終わった物は、届いた（delivered）で打ち直す（置き場の強さの順。写しが落ちなかった時と同じ記録）', async () => {
    const w = await natsWorld();
    claim(w, w.se, 200);
    await notify(w.tpm, 't-x7k2', { text: '渡した物' });
    const id = lastSentId(w);
    await messageRecordsSettled();
    w.store.down = true;
    await mailPrompt(w.role('t-x7k2', 'file:1'), '{}');
    await messageRecordsSettled();
    w.store.down = false;
    // 後で渡し直しの上限を超えた（done が落ちた）と記録された。
    w.tpm.state.append('mail-ended.jsonl', { at: '2026-11-20T13:00:00.000Z', id, to: 't-x7k2', how: 'undeliverable' });
    await tidyMail(w.tpm, { sweep: true });
    await messageRecordsSettled();
    expect(recordOf(w, id)).toMatchObject({ state: 'delivered', via: 'prompt', deliveries: 1 });
  });

  test('HUMAN に伝えた時刻が手元に在れば、打ち直しでも付ける。写しの記録の file が短くなったら、初めから見直す', async () => {
    const w = await natsWorld();
    w.store.down = true;
    await notify(w.tpm, 't-x7k2', { text: '伝えた物' });
    const id = lastSentId(w);
    await messageRecordsSettled();
    w.tpm.state.append(RELAYED_FILE, { id, at: '2026-11-20T12:05:00.000Z' });
    // 前の回に、今より多くの行を見たと覚えている（file を手で消した後など）。
    w.tpm.state.write('mail/record-recopy.jsonc', { seen: { [MESSAGE_RECORD_FAILURES_FILE]: 99 }, checked: '2026-11-20T11:00:00.000Z' });
    w.store.down = false;
    await tidyMail(w.tpm, { sweep: true });
    await messageRecordsSettled();
    expect(recordOf(w, id)).toMatchObject({ state: 'waiting', relayedAt: '2026-11-20T12:05:00.000Z' });
  });

  test('roster mail recopy --state: 名指した folder の物（前の名の写しの記録も）を、その folder の名の project に置く。--dry-run は一覧だけ。folder の file は書かない', async () => {
    const w = await natsWorld();
    claim(w, w.se, 200);
    await notify(w.tpm, 't-x7k2', { text: '届く物' });
    const id = lastSentId(w);
    await mailPrompt(w.role('t-x7k2', 'file:1'), '{}');
    await messageRecordsSettled();
    const other = join(mkdtempSync(join(tmpdir(), 'roster-recopy-')), '-Users-me-projects-old');
    cpSync(w.tpm.state.dir, other, { recursive: true });
    writeFileSync(join(other, OLD_MESSAGE_RECORD_FAILURES_FILE), `${JSON.stringify({ at: '2026-11-20T12:00:01.000Z', id, reason: '404 置き場が、この roster の呼ぶ操作を持たない' })}\n`);
    const before = readdirSync(other, { recursive: true }).length;
    const line = `- ${id} 【notify】${TPM_PARTY} → t-x7k2（2026-11-20T12:00:00.000Z に送った）: delivered（prompt・2026-11-20T12:00:00.000Z）`;
    const puts = w.store.messagePuts.length;
    expect(await mailRecopy(w.tpm, { state: other, dryRun: true })).toEqual(['打ち直す物: 1 通（project -Users-me-projects-old。--dry-run なので打っていない）', line]);
    expect(w.store.messagePuts).toHaveLength(puts);
    // 置き場が応えない時は、結果の行に訳を出し、folder には書かない。
    w.store.down = true;
    expect(await mailRecopy(w.se, { state: other })).toEqual(['打ち直した: 1 通（project -Users-me-projects-old）', `${line} → 写せなかった（置き場が応えない）`]);
    w.store.down = false;
    expect(await mailRecopy(w.se, { state: other })).toEqual(['打ち直した: 1 通（project -Users-me-projects-old）', `${line} → 置いた`]);
    const moved = [...w.store.messages.values()].find(r => r.id === id && r.project === basename(other));
    expect(moved).toMatchObject({ state: 'delivered', via: 'prompt', deliveries: 1 });
    expect(moved).not.toHaveProperty('sessionRef');
    expect(readdirSync(other, { recursive: true })).toHaveLength(before);
    await expect(mailRecopy(w.tpm, { state: join(other, 'none') })).rejects.toThrow(/がありません/);
    // --id で絞る。無い id を名指せば、打たずに止まる。
    expect(await mailRecopy(w.tpm, { state: other, id: [id], dryRun: true })).toEqual(['打ち直す物: 1 通（project -Users-me-projects-old。--dry-run なので打っていない）', line]);
    await expect(mailRecopy(w.tpm, { state: other, id: [id, 'no-such'] })).rejects.toThrow(/no-such/);
  });
});
