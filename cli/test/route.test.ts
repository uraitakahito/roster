// メッセージの道（t-2wz9 の proposal-7。送る行の routeId・causeId・causeBy と、【ask-human】の伝えた時刻・【answer】の人の入力の時刻）。
// 命令が自分で付けるのは、取り違えようの無い時だけ（返事の先・使われていない問いが 1 つ）。時刻の近さや本文では付けない。
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { inputTimeBetween, ownInputTimeFile, recordInputTime } from '../src/commands/input-time.ts';
import { mailPrompt, REWAIT_SIGN, WAKE_SIGN } from '../src/commands/mail.ts';
import { messageRecordsSettled } from '../src/commands/message-record.ts';
import { answer, askDevops, askHuman, askTpm, dismiss, notify, reportDone, reportEnd, wait, type Sent } from '../src/commands/messages.ts';
import { askDirector, instruct } from '../src/commands/director-route.ts';
import { requireRole, writeRole } from '../src/roster.ts';
import { pagePut } from '../src/commands/page.ts';
import { hello } from '../src/commands/role-side.ts';
import { CAUSE_WINDOW_MS, RELAYED_FILE, type Relayed } from '../src/commands/route.ts';
import { assign } from '../src/commands/tpm-side.ts';
import type { Context } from '../src/context.ts';
import type { HeadingId } from '../src/protocol.ts';
import { BRIEF, world, type World } from './helpers.ts';
import { claim } from './mail-helpers.ts';

const TPM = { model: 'claude-opus-5-5', effort: 'medium' };
const KEY = 'AI-8';
const DEVOPS = 'AI-9';

interface Started extends World { se: Context, devops: () => Context, confirm: () => Promise<string> }

/** TPM メンバーと AI-8 の Software Engineer メンバー（file:1）が名乗った世界。confirm は、確認のページを 1 枚置いて URL を返す。 */
async function started(w: World = world()): Promise<Started> {
  await hello(w.tpm, TPM);
  await assign(w.tpm, KEY, { role: 'software-engineer', title: '実装', brief: BRIEF, wait: 0 });
  const se = { ...w.role(KEY, 'file:1'), env: { ...w.role(KEY, 'file:1').env, ROSTER_ROLE: 'software-engineer' } };
  await hello(se);
  const html = join(realpathSync(mkdtempSync(join(tmpdir(), 'roster-route-'))), 'c.html');
  writeFileSync(html, '<title>確認</title>');
  const confirm = async (): Promise<string> => (await pagePut(se, html, { kind: 'confirm' })).find(l => l.startsWith('URL: '))?.slice(5) ?? '';
  const devops = (): Context => ({ ...w.role(DEVOPS, 'file:2'), env: { ...w.role(DEVOPS, 'file:2').env, ROSTER_ROLE: 'devops-engineer' } });
  return { ...w, se, devops, confirm };
}

const log = (w: World): Sent[] => w.tpm.state.lines<Sent>('log.jsonl');
/** 見出しの、いちばん新しい行（無ければ試験を落とす）。 */
function last(w: World, heading: HeadingId, launch = false): Sent {
  const row = log(w).filter(l => l.heading === heading && (l.launch === true) === launch).at(-1);
  if (row === undefined) throw new Error(`【${heading}】の行が無い`);
  return row;
}
/** 道の欄だけ。 */
const routeOf = (l: Sent): Pick<Sent, 'routeId' | 'causeId' | 'causeBy'> => ({
  ...(l.routeId === undefined ? {} : { routeId: l.routeId }),
  ...(l.causeId === undefined ? {} : { causeId: l.causeId }),
  ...(l.causeBy === undefined ? {} : { causeBy: l.causeBy }),
});

describe('既定の道（名指しも選びも無い送り）', () => {
  test('頼みは道を開き（道の id は自分の id）、返事はその道に入る', async () => {
    const w = await started();
    await askTpm(w.se, { text: '進め方の問い', waitingFor: '答え' });
    const ask = last(w, 'ask-tpm');
    expect(routeOf(ask)).toEqual({ routeId: ask.id, causeBy: 'opened' });
    await notify(w.tpm, KEY, { text: '答え' });
    expect(routeOf(last(w, 'notify'))).toEqual({ routeId: ask.id, causeBy: 'reply' });
  });

  test('起こす時の依頼書は道を開き、最初の【done】はその道に入る', async () => {
    const w = await started();
    const brief = last(w, 'brief', true);
    expect(routeOf(brief)).toEqual({ routeId: brief.id, causeBy: 'opened' });
  });

  test('返事の先も元の頼みも無い知らせと【dismiss】は、道に入らない。道に入らない【dismiss】への【end】も入らない', async () => {
    const w = await started();
    await notify(w.tpm, KEY, { text: '知らせ', noReply: true });
    expect(routeOf(last(w, 'notify'))).toEqual({ causeBy: 'outside' });
    await dismiss(w.tpm, KEY, { handover: false, supersede: true });
    expect(routeOf(last(w, 'dismiss'))).toEqual({ causeBy: 'outside' });
    await reportEnd(w.se, { url: BRIEF, prs: [], removed: [], left: 'なし' });
    expect(routeOf(last(w, 'end'))).toEqual({ causeBy: 'outside' });
  });

  test('道の欄の無い前のバージョンの行への返事は、返事の先の道を推さない（道の id を付けない）', async () => {
    const w = await started();
    await askTpm(w.se, { text: '前のバージョンの問い', waitingFor: '答え' });
    // 前のバージョンの行の形（道の欄が無い）に書き戻す。
    const lines = log(w).map(l => l.heading === 'ask-tpm' ? { ...l, routeId: undefined, causeBy: undefined } : l);
    writeFileSync(join(w.tpm.state.dir, 'log.jsonl'), lines.map(l => `${JSON.stringify(l)}\n`).join(''));
    await notify(w.tpm, KEY, { text: '答え' });
    expect(routeOf(last(w, 'notify'))).toEqual({ causeBy: 'reply' });
  });

  test('置く物の送った行にも道の欄を持たせる（受け手の書き足し・相手の project の返事が同じ道を引く）', async () => {
    const w = await started(world({}, {}, {}, { handOver: false }));
    await askTpm(w.se, { text: '問い', waitingFor: '答え' });
    const ask = last(w, 'ask-tpm');
    const stored = w.office.log.find(m => m.id === ask.id);
    expect(JSON.parse(stored?.labels?.sent ?? '{}')).toMatchObject({ routeId: ask.id, causeBy: 'opened' });
  });
});

describe('DevOps Engineer メンバーへの依頼書の元の頼み（使われていない【ask-devops】）', () => {
  test('1 つなら、命令が選んで付け、1 行出す。使った問いは、次の依頼書では選ばない', async () => {
    const w = await started();
    await askDevops(w.se, { what: '置き場を起こす', why: '置けない', urgent: false });
    const asked = last(w, 'ask-devops');
    const out = await assign(w.tpm, DEVOPS, { role: 'devops-engineer', title: '置き場', brief: BRIEF, wait: 0 });
    expect(out.join('\n')).toContain(`元の頼み: 【ask-devops】何を: 置き場を起こす／なぜ: 置けない／急ぎ: いいえ（id ${asked.id}）を命令が選んだ`);
    expect(routeOf(last(w, 'brief', true))).toEqual({ routeId: asked.id, causeId: asked.id, causeBy: 'picked' });
    await hello(w.devops());
    await assign(w.tpm, DEVOPS, { role: 'devops-engineer', brief: BRIEF.replace('brief-1', 'brief-2'), wait: 0, after: true });
    const next = last(w, 'brief');
    expect(next.causeBy).toBe('opened');
    expect(next.routeId).toBe(next.id);
  });

  test('2 つ以上なら、起こさずに止めて並べる。--for で名指すか、--no-cause で外す', async () => {
    const w = await started();
    await askDevops(w.se, { what: '置き場を起こす', why: '置けない', urgent: false });
    const first = last(w, 'ask-devops');
    w.pass(31_000);
    await askDevops(w.se, { what: '画面を起こす', why: '見えない', urgent: false });
    const second = last(w, 'ask-devops');
    const options = { role: 'devops-engineer' as const, title: '起こす', brief: BRIEF, wait: 0 };
    await expect(assign(w.tpm, DEVOPS, options)).rejects.toThrow(/使われていない問いが 2 つあります[\s\S]*--for <id>/);
    expect(log(w).some(l => l.heading === 'brief' && l.key === DEVOPS)).toBe(false);
    await assign(w.tpm, DEVOPS, { ...options, for: second.id });
    expect(routeOf(last(w, 'brief', true))).toEqual({ routeId: second.id, causeId: second.id, causeBy: 'named' });
    // 残りの 1 つは、まだ使われていない。
    expect(log(w).some(l => l.causeId === first.id)).toBe(false);
  });

  test('--no-cause なら選ばず、依頼書が道を開く。--for と --no-cause は一緒に書けない。知らない id の --for は止める', async () => {
    const w = await started();
    await askDevops(w.se, { what: '置き場を起こす', why: '置けない', urgent: false });
    const options = { role: 'devops-engineer' as const, title: '起こす', brief: BRIEF, wait: 0 };
    await expect(assign(w.tpm, DEVOPS, { ...options, for: 'x', noCause: true })).rejects.toThrow(/どちらか 1 つ/);
    await expect(assign(w.tpm, DEVOPS, { ...options, for: 'no-such-id' })).rejects.toThrow(/--for の no-such-id は、送った記録/);
    await assign(w.tpm, DEVOPS, { ...options, noCause: true });
    const brief = last(w, 'brief', true);
    expect(routeOf(brief)).toEqual({ routeId: brief.id, causeBy: 'opened' });
  });

  test('t-dpmf の形: --no-cause・--for で送った続きの【brief】も、【done】で済む（旗は道だけを決め、済んだかの数えを変えない）。名乗りを打ち直しても済んだまま', async () => {
    const w = await started();
    const options = { role: 'devops-engineer' as const, title: '置き場', wait: 0 };
    await assign(w.tpm, DEVOPS, { ...options, brief: BRIEF, noCause: true });
    writeRole(w.tpm, { ...requireRole(w.tpm, DEVOPS), launch: 'launch-devops' });
    const devops = (): Context => ({ ...w.devops(), env: { ...w.devops().env, ROSTER_LAUNCH: 'launch-devops' } });
    await hello(devops());
    const done = async (summary: string): Promise<void> => void await reportDone(devops(), { kind: 'result', summary, remaining: 'なし', decisions: 'なし', points: [] });
    await done('brief-1');
    // --no-cause の続きの【brief】
    await assign(w.tpm, DEVOPS, { ...options, brief: BRIEF.replace('brief-1', 'brief-2'), noCause: true });
    await done('brief-2');
    // --for で【ask-devops】を名指した続きの【brief】
    await askDevops(w.se, { what: '画面を起こす', why: '見えない', urgent: false });
    await assign(w.tpm, DEVOPS, { ...options, brief: BRIEF.replace('brief-1', 'brief-3'), for: last(w, 'ask-devops').id });
    expect(last(w, 'brief').causeBy).toBe('named');
    await done('brief-3');
    // 名乗りを打ち直しても（2026-12-26 の DevOps）、前の【done】は数えたまま。続きの【brief】は、旗を付けずに送れる
    w.pass(60_000);
    await hello(devops());
    await assign(w.tpm, DEVOPS, { ...options, brief: BRIEF.replace('brief-1', 'brief-4'), noCause: true });
    expect(last(w, 'brief').settle).toBe('none');
  });

  test('古い問いは候補にしない: 道の欄の無い前のバージョンの行・24 時間より前の行・送った後に【dismiss】の出た Key の行', async () => {
    const w = await started();
    await askDevops(w.se, { what: '前のバージョンの頼み', why: '古い', urgent: false });
    const legacy = last(w, 'ask-devops');
    writeFileSync(join(w.tpm.state.dir, 'log.jsonl'), log(w).map(l => l.id === legacy.id ? { ...l, routeId: undefined, causeBy: undefined } : l).map(l => `${JSON.stringify(l)}\n`).join(''));
    w.pass(31_000);
    await askDevops(w.se, { what: '昨日の頼み', why: '古い', urgent: false });
    w.pass(CAUSE_WINDOW_MS + 60_000);
    const options = { role: 'devops-engineer' as const, title: '起こす', brief: BRIEF, wait: 0 };
    await assign(w.tpm, DEVOPS, options);
    expect(last(w, 'brief', true).causeBy).toBe('opened');
    // 片付けた課題の問い。
    const v = await started();
    await askDevops(v.se, { what: '片付けた課題の頼み', why: '古い', urgent: false });
    await dismiss(v.tpm, KEY, { handover: false, supersede: true });
    await assign(v.tpm, DEVOPS, options);
    expect(last(v, 'brief', true).causeBy).toBe('opened');
  });

  test('選べずに止まる時は、課題の写しのページを置かない', async () => {
    const w = await started();
    await askDevops(w.se, { what: 'A', why: 'a', urgent: false });
    w.pass(31_000);
    await askDevops(w.se, { what: 'B', why: 'b', urgent: false });
    const before = w.asked().length;
    await expect(assign(w.tpm, 'AI-9', { role: 'devops-engineer', title: '起こす', brief: BRIEF, wait: 0 })).rejects.toThrow(/使われていない問いが 2 つ/);
    expect(w.asked().slice(before)).toEqual([]);
  });

  test('ほかの役割のメンバーへの依頼書・知らせは、【ask-devops】を選ばない', async () => {
    const w = await started();
    await askDevops(w.se, { what: '置き場を起こす', why: '置けない', urgent: false });
    await assign(w.tpm, 'AI-10', { role: 'software-engineer', title: '別', brief: BRIEF, wait: 0 });
    expect(last(w, 'brief', true).causeBy).toBe('opened');
    expect(log(w).some(l => l.causeId !== undefined)).toBe(false);
  });
});

describe('【ask-human】の伝えた時刻と、【answer】の人の入力の時刻', () => {
  test('TPM メンバーの wait human は、開いた【ask-human】が 1 つなら伝えた時刻を 1 度だけ控える。answer は、その後の人の入力の時刻を付ける', async () => {
    const w = await started();
    const url = await w.confirm();
    await askHuman(w.se, { url, items: ['案'], waitingFor: '案' });
    const asked = last(w, 'ask-human');
    w.pass(60_000);
    const relayedAt = w.tpm.now().toISOString();
    expect(wait(w.tpm, 'human', '案').at(-1)).toMatch(new RegExp(`^伝えた時刻: 【ask-human】.+（id ${asked.id}）に ${relayedAt.replaceAll('.', '\\.')} を書いた$`));
    w.pass(60_000);
    expect(wait(w.tpm, 'human', '案')).toEqual(['状態: 回答待ち(HUMAN): 案']);
    expect(w.tpm.state.lines<Relayed>(RELAYED_FILE)).toEqual([{ id: asked.id, at: relayedAt }]);
    // HUMAN が TPM メンバーの居場所で答えた。
    w.pass(60_000);
    const input = w.tpm.now().toISOString();
    await mailPrompt(w.tpm, JSON.stringify({ prompt: '案 A で' }));
    w.pass(30_000);
    await answer(w.tpm, KEY, { text: '「案 A で」', urls: [url] });
    const answered = last(w, 'answer');
    expect(answered).toMatchObject({ replyTo: asked.id, routeId: asked.id, causeBy: 'reply', ceoInputAt: input });
  });

  test('前の名【ask-pm】の行（C2 より前の roster が書いた形）も【ask-human】と同じに読む: 伝えた時刻・answer の返事の先と道・人の入力の時刻（t-pdu8）', async () => {
    const w = await started();
    const url = await w.confirm();
    await askHuman(w.se, { url, items: ['案'], waitingFor: '案' });
    const asked = last(w, 'ask-human');
    // C2 より前の roster が書いた見出しと本文の頭に替える。
    writeFileSync(join(w.tpm.state.dir, 'log.jsonl'), log(w).map(l => l.id === asked.id ? { ...l, heading: 'ask-pm', text: l.text.replace('【ask-human】', '【ask-pm】') } : l).map(l => `${JSON.stringify(l)}\n`).join(''));
    w.pass(60_000);
    expect(wait(w.tpm, 'human', '案').at(-1)).toMatch(new RegExp(`^伝えた時刻: 【ask-human】.+（id ${asked.id}）に `));
    w.pass(60_000);
    const input = w.tpm.now().toISOString();
    await mailPrompt(w.tpm, JSON.stringify({ prompt: '案 A で' }));
    w.pass(30_000);
    await answer(w.tpm, KEY, { text: '「案 A で」', urls: [url] });
    expect(last(w, 'answer')).toMatchObject({ replyTo: asked.id, routeId: asked.id, causeBy: 'reply', ceoInputAt: input });
    // 命令が書いた行は新しい名（前の名の行は、試験が替えた 1 行だけ）。
    expect(log(w).filter(l => /-pm$/.test(l.heading) || 'pmInputAt' in l).map(l => l.id)).toEqual([asked.id]);
  });

  test('道の欄の無い前のバージョンの【ask-human】は、開いた数に入れない', async () => {
    const w = await started();
    const old = await w.confirm();
    await askHuman(w.se, { url: old, items: ['前のバージョン'], waitingFor: '前' });
    const legacy = last(w, 'ask-human');
    writeFileSync(join(w.tpm.state.dir, 'log.jsonl'), log(w).map(l => l.id === legacy.id ? { ...l, routeId: undefined, causeBy: undefined } : l).map(l => `${JSON.stringify(l)}\n`).join(''));
    w.pass(60_000);
    const url = await w.confirm();
    await askHuman(w.se, { url, items: ['案'], waitingFor: '案' });
    const asked = last(w, 'ask-human');
    wait(w.tpm, 'human', '案');
    expect(w.tpm.state.lines<Relayed>(RELAYED_FILE).map(l => l.id)).toEqual([asked.id]);
  });

  test('伝えた時刻より前の入力は付けない。メンバーの wait human・手の頼みの wait human・開いた【ask-human】が 2 つの時は控えない', async () => {
    const w = await started();
    await mailPrompt(w.tpm, JSON.stringify({ prompt: '前の話' }));
    w.pass(60_000);
    const url = await w.confirm();
    await askHuman(w.se, { url, items: ['案'], waitingFor: '案' });
    wait(w.se, 'human', '案');
    wait(w.tpm, 'human', 'castlist を起こす', { hand: true });
    expect(w.tpm.state.lines(RELAYED_FILE)).toEqual([]);
    w.pass(60_000);
    const other = await w.confirm();
    await askHuman(w.se, { url: other, items: ['別'], waitingFor: '別' });
    wait(w.tpm, 'human', '2 つ');
    expect(w.tpm.state.lines(RELAYED_FILE)).toEqual([]);
    await answer(w.tpm, KEY, { text: '「案 A で」', urls: [url] });
    expect(last(w, 'answer').ceoInputAt).toBeUndefined();
  });
});

describe('置き場の記録（pagetray 4.2.0）', () => {
  test('道の欄・伝えた時刻・人の入力の時刻を写す。伝えた時刻は後から書き足し、初めの値が勝つ', async () => {
    const w = await started();
    const url = await w.confirm();
    await askHuman(w.se, { url, items: ['案'], waitingFor: '案' });
    const asked = last(w, 'ask-human');
    w.pass(60_000);
    const relayedAt = w.tpm.now().toISOString();
    wait(w.tpm, 'human', '案');
    w.pass(60_000);
    const input = w.tpm.now().toISOString();
    await mailPrompt(w.tpm, JSON.stringify({ prompt: '案 A で' }));
    await answer(w.tpm, KEY, { text: '「案 A で」', urls: [url] });
    const answered = last(w, 'answer');
    await messageRecordsSettled();
    const record = (id: string): unknown => w.store.messages.get(`${basename(w.tpm.state.dir)}/${id}`);
    expect(record(asked.id)).toMatchObject({ routeId: asked.id, causeBy: 'opened', relayedAt });
    expect(record(answered.id)).toMatchObject({ routeId: asked.id, causeBy: 'reply', replyTo: asked.id, ceoInputAt: input });
    // 道で集める読み口（偽の置き場も routeId で絞る）。
    expect([...w.store.messages.values()].filter(m => m.routeId === asked.id).map(m => m.id)).toEqual([asked.id, answered.id]);
  });

  test('道に入らない送りは causeBy だけを写す（道の id を写さない）', async () => {
    const w = await started();
    await notify(w.tpm, KEY, { text: '知らせ', noReply: true });
    const sent = last(w, 'notify');
    await messageRecordsSettled();
    const record = w.store.messages.get(`${basename(w.tpm.state.dir)}/${sent.id}`);
    expect(record?.causeBy).toBe('outside');
    expect(record?.routeId).toBeUndefined();
  });
});

describe('人の入力の時刻の控え（hook）', () => {
  test('TPM メンバーの居場所だけで、時刻だけを控える。待つ者が起こした回・待ち直し・裏の命令の知らせは控えない', async () => {
    const w = await started();
    const se = w.se;
    await mailPrompt(se, JSON.stringify({ prompt: 'メンバーの居場所の入力' }));
    expect(se.state.read(ownInputTimeFile(se.env))).toBeUndefined();
    expect(se.state.list('ceo-input')).toEqual([]);
    for (const prompt of [`roster: ${WAKE_SIGN}（メッセージキューから渡した）。`, `待つ命令が 23 時間続いたので、${REWAIT_SIGN}`, '<task-notification>\n<task-id>b1</task-id>', '&lt;task-notification&gt;\n&lt;task-id&gt;b2&lt;/task-id&gt;']) {
      await mailPrompt(w.tpm, JSON.stringify({ prompt }));
      expect(w.tpm.state.read(ownInputTimeFile(w.tpm.env)), prompt).toBeUndefined();
    }
    const at = w.tpm.now().toISOString();
    await mailPrompt(w.tpm, JSON.stringify({ prompt: '秘密の字は控えない' }));
    expect(w.tpm.state.read(ownInputTimeFile(w.tpm.env))).toEqual({ at });
  });

  test('控えに落ちても、入力の前に届いていたメッセージは渡す', async () => {
    const w = await started(world({ messages: 'nats' }, {}, {}, { handOver: false }));
    claim(w, w.tpm, 300);
    // 控えの file の所に folder を置き、書けなくする。
    mkdirSync(join(w.tpm.state.dir, ownInputTimeFile(w.tpm.env)), { recursive: true });
    expect(() => recordInputTime(w.tpm, '入力', [])).toThrow();
    await askTpm(w.se, { text: '届いていた問い', waitingFor: '答え' });
    expect(await mailPrompt(w.tpm, JSON.stringify({ prompt: '入力' }))).toContain('届いていた問い');
  });

  test('控えた時刻は、間の内の時だけ返す', () => {
    const w = world();
    w.tpm.state.write(ownInputTimeFile(w.tpm.env), { at: '2026-11-20T12:00:00.000Z' });
    expect(inputTimeBetween(w.tpm, '2026-11-20T11:00:00.000Z', '2026-11-20T13:00:00.000Z')).toBe('2026-11-20T12:00:00.000Z');
    expect(inputTimeBetween(w.tpm, '2026-11-20T12:00:00.000Z', '2026-11-20T13:00:00.000Z')).toBeUndefined();
    expect(inputTimeBetween(w.tpm, '2026-11-20T11:00:00.000Z', '2026-11-20T11:30:00.000Z')).toBeUndefined();
  });
});

describe('Director との道（組織の中）', () => {
  /** 組織 engineering（Director が w.tpm）に、AI-8 の Software Engineer メンバーと、隣の ai の部下の TPM メンバー tpm/ai が名乗った世界（t-wr54）。 */
  async function org(): Promise<{ a: Started, ai: Context }> {
    const a = await started(world({ org: true }, {}, {}, { name: 'engineering' }));
    const aiDir = join(dirname(a.project), 'ai');
    mkdirSync(join(aiDir, '.claude', 'roles'), { recursive: true });
    writeFileSync(join(aiDir, '.claude', 'roles', 'config.jsonc'), JSON.stringify({ director: 'engineering', transport: 'file' }));
    writeRole(a.tpm, { key: 'tpm/ai', role: 'tpm', title: 'ai｜Technical Program Manager', cwd: aiDir, team: aiDir, boss: 'director', addDirs: [], model: 'm', effort: 'e', permissionMode: 'p' });
    const ai = a.role('tpm/ai', 'file:ai', { ROSTER_ROLE: 'tpm', ROSTER_PROJECT: aiDir });
    await hello(ai, TPM);
    return { a, ai };
  }

  test('答えから出た頼みは --for で名指した時だけ答えの道に入り、相手の答えも同じ道に入る', async () => {
    const { a, ai } = await org();
    const url = await a.confirm();
    await askHuman(a.se, { url, items: ['案'], waitingFor: '案' });
    const asked = last(a, 'ask-human');
    await answer(a.tpm, KEY, { text: '「案 A で」', urls: [url] });
    const answered = last(a, 'answer');
    await askDirector(ai, { text: '案 A の用意を', waitingFor: '用意', for: answered.id });
    const ask = last(a, 'ask-director');
    expect(routeOf(ask)).toEqual({ routeId: asked.id, causeId: answered.id, causeBy: 'named' });
    // Director が、自分のメンバーへ依頼書で回す（使われていない【ask-director】が 1 つなので、命令が選ぶ）。
    a.pass(31_000);
    const out = await assign(a.tpm, KEY, { role: 'software-engineer', brief: BRIEF.replace('brief-1', 'brief-2'), wait: 0, after: true });
    expect(out.join('\n')).toContain(`（id ${ask.id}）を命令が選んだ`);
    expect(routeOf(last(a, 'brief'))).toEqual({ routeId: asked.id, causeId: ask.id, causeBy: 'picked' });
    // 相手の頼みを読んでから答える（読んでいない物が在れば 1 度止まるので、その時は打ち直す）。
    await instruct(a.tpm, 'tpm/ai', { text: '用意できた' }).catch(async () => instruct(a.tpm, 'tpm/ai', { text: '用意できた' }));
    expect(routeOf(last(a, 'director-notify'))).toEqual({ routeId: asked.id, causeBy: 'reply' });
  });

  test('名指さない頼みは、時刻が近くても答えの道に入らない（新しい道を開く）', async () => {
    const { a, ai } = await org();
    const url = await a.confirm();
    await askHuman(a.se, { url, items: ['案'], waitingFor: '案' });
    await answer(a.tpm, KEY, { text: '「案 A で」', urls: [url] });
    await askDirector(ai, { text: '用意を', waitingFor: '用意' });
    const ask = last(a, 'ask-director');
    expect(routeOf(ask)).toEqual({ routeId: ask.id, causeBy: 'opened' });
  });
});
