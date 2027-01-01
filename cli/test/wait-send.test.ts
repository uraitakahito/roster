// 状態 wait の字（待ち）を、castlist の待ちの表（PutWait。castlist 6.2.0 から）へ送る（t-5f7p の plan-7 の 5）。偽の castlist（fake-castlist.ts）を使い、
// 本物の castlist には触らない。字の扱い（秘密の形を伏せる・home を縮める・制御文字・256 字）・番号・控え・送り直し・答えの分け方を見る。
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { sessionStart } from '../src/commands/castlist.ts';
import { wait } from '../src/commands/messages.ts';
import { hello } from '../src/commands/role-side.ts';
import { assign } from '../src/commands/tpm-side.ts';
import { startTpm } from '../src/command.ts';
import type { Context } from '../src/context.ts';
import { requireRole } from '../src/roster.ts';
import { roleEnv } from '../src/run-role.ts';
import { MASK, maskSecrets } from '../src/secrets.ts';
import { statusFile } from '../src/status.ts';
import { dropWaitLock, flushWaits, MAX_AGE_MS, takeWaitLock, readPendingWaits, WAIT_LOCK_FILE, WAIT_PENDING_FILE, WAIT_REFUSED_FILE, waitKindOf, waitSendsSettled, waitSeqFile, waitText } from '../src/wait-send.ts';
import { startCastlist, type CastlistSeen, type FakeCastlist } from './fake-castlist.ts';
import { BRIEF, staffRoot, world, type World } from './helpers.ts';

const SE = { role: 'software-engineer', title: '計画と実装', brief: BRIEF, wait: 0 } as const;
const tpmSid = 'aaaaaaaa-0000-4000-8000-000000000000';
const SID = 'bbbbbbbb-0000-4000-8000-000000000001';
const NOW = '2026-11-20T12:00:00.000Z';
// 試しの秘密の字（本物ではない。形だけを合わせた物）。走査（gitleaks）が repo の字を秘密と読まないよう、つないで作る（file.test.ts と同じ）。
const FAKE_GH = `ghp_${'a'.repeat(36)}`;
const FAKE_AWS = 'AKIA' + 'ABCDEFGHIJKLMNOP';

let fake: FakeCastlist;

beforeAll(async () => {
  fake = await startCastlist(NOW);
});

afterAll(async () => {
  await fake.stop();
});

afterEach(async () => {
  fake.intercept = undefined;
  await waitSendsSettled();
});

/** この後に偽の castlist が受けた、待ちを書く要求（intercept が答えた物は入らない）。 */
function mark(): () => CastlistSeen[] {
  const since = fake.requests().length;
  return () => fake.requests().slice(since).filter(r => r.method === 'PUT' && r.path.startsWith('/api/waits/'));
}

const startInput = (sid: string): string =>
  JSON.stringify({ hook_event_name: 'SessionStart', session_id: sid, source: 'startup', transcript_path: '/nonexistent/transcript.jsonl', cwd: '/w' });

const withEnv = (ctx: Context, extra: NodeJS.ProcessEnv): Context => ({ ...ctx, env: { ...ctx.env, ...extra } });

/** メンバーの周り: roster run-role が付ける環境変数（roleEnv）と、Claude Code の session id。 */
function member(w: World, key: string, address: string, sid: string): Context {
  const base = w.role(key, address);
  const env = roleEnv(requireRole(w.tpm, key), w.project, w.tpm.state.dir, w.tpm.root, base.env);
  return { ...base, root: staffRoot(), env: { ...env, CLAUDE_CODE_SESSION_ID: sid } };
}

/** castlist を設定した世界で、TPM メンバーとメンバー 1 人（session SID）を登録して名乗らせ、それまでの送りを済ませる。 */
async function launched(config: Record<string, unknown> = { castlist: fake.url }): Promise<{ w: World, tpm: Context, se: Context }> {
  const w = world(config);
  await startTpm(w.tpm);
  const tpm = withEnv(w.tpm, { CLAUDE_CODE_SESSION_ID: tpmSid, ROSTER_LAUNCH: 'launch-tpm', ROSTER_LAUNCHED_BY: 'tpm.person:human' });
  await sessionStart(tpm, startInput(tpmSid));
  await hello(tpm);
  await assign(tpm, 't-x7k2', SE);
  const se = member(w, 't-x7k2', 'file:1', SID);
  await sessionStart(se, startInput(SID));
  await hello(se);
  await waitSendsSettled();
  return { w, tpm, se };
}

/** 要求の本文。 */
const bodyOf = (r: CastlistSeen): Record<string, unknown> => JSON.parse(r.text ?? '{}') as Record<string, unknown>;

/** 状態を替え、送りが済むのを待つ。 */
async function change(ctx: Context, kind: Parameters<typeof wait>[1], what: string, options: { hand?: boolean } = {}): Promise<void> {
  wait(ctx, kind, what, options);
  await waitSendsSettled();
}

describe('送る字（waitText）', () => {
  test('秘密の決まった形を伏せる（字の file の走査と同じ形）。秘密の鍵の頭からは後ろを全て伏せる', () => {
    expect(maskSecrets(`鍵 ${FAKE_GH} を入れる`)).toBe(`鍵 ${MASK} を入れる`);
    expect(maskSecrets(`${FAKE_AWS} と ${FAKE_GH}`)).toBe(`${MASK} と ${MASK}`);
    expect(maskSecrets(`貼った: ${['-----BEGIN', 'RSA PRIVATE KEY-----'].join(' ')} MIIEow 続き`)).toBe(`貼った: ${MASK}`);
    expect(waitText(`作業中: ${FAKE_GH} で login`)).toBe(`作業中: ${MASK} で login`);
  });
  test('形の決まっていない秘密は見つけない（走査の限り）', () => {
    expect(waitText('作業中: password は hunter2')).toBe('作業中: password は hunter2');
  });
  test('home の path を ~/ に縮める', () => {
    expect(waitText('作業中: /Users/me/projects/ai/x を読む')).toBe('作業中: ~/projects/ai/x を読む');
    expect(waitText('作業中: /home/me を見る')).toBe('作業中: ~ を見る');
  });
  test('制御文字と改行は空白に、前後の空白は落とす。字が残らなければ undefined（種類だけの待ち）', () => {
    expect(waitText('作業中: 1 行目\n2 行目\t終わり')).toBe('作業中: 1 行目 2 行目 終わり');
    expect(waitText(' \n\u0007 ')).toBeUndefined();
    expect(waitText('')).toBeUndefined();
  });
  test('Unicode の字の数で 256 字に切る（絵文字も 1 字）', () => {
    expect(waitText('あ'.repeat(256))).toBe('あ'.repeat(256));
    expect(waitText('あ'.repeat(257))).toBe('あ'.repeat(256));
    const emoji = '😀'.repeat(300);
    expect(Array.from(waitText(emoji) ?? '')).toHaveLength(256);
  });
  test('種類は字の頭から引き、ほかの字は other', () => {
    expect(waitKindOf('作業中: x')).toBe('work');
    // HUMAN の待ちは、castlist へは内の名 ceo で送る（wire-names.ts。castlist の WaitKind は替えない。local-78）。
    expect(waitKindOf('回答待ち(HUMAN): x')).toBe('ceo');
    expect(waitKindOf('回答待ち(CEO): x')).toBe('ceo');
    expect(waitKindOf('回答待ち(TPM): x')).toBe('tpm');
    expect(waitKindOf('回答待ち(レビュー): x')).toBe('review');
    expect(waitKindOf('回答待ち(Lead): x')).toBe('lead');
    expect(waitKindOf('メッセージキューが応えません')).toBe('other');
  });
});

describe('送る', () => {
  test('状態を替えると、その session・番号・種類・伏せた字・手待ちでない・替えた時刻で送り、控えを消す', async () => {
    const { se } = await launched();
    const puts = mark();
    await change(se, 'work', `計画を書く ${FAKE_GH}`);
    const [put] = puts();
    expect(puts()).toHaveLength(1);
    const body = bodyOf(put as CastlistSeen);
    expect(body).toMatchObject({ by: `claude.session:${SID}`, kind: 'work', text: `作業中: 計画を書く ${MASK}`, hand: false });
    expect(typeof body.n).toBe('number');
    expect(body.changedAt).toBe(body.sentAt);
    expect(JSON.stringify(body)).not.toContain(FAKE_GH);
    expect(readPendingWaits(se)).toEqual([]);
    expect(fake.waits().at(-1)).toMatchObject({ n: body.n, text: `作業中: 計画を書く ${MASK}` });
  });
  test('wait human --hand は手待ち、wait human はそうでない（castlist へは内の名 ceo で送る）', async () => {
    const { se } = await launched();
    const puts = mark();
    await change(se, 'human', 'acli の login', { hand: true });
    await change(se, 'human', '答え');
    expect(puts().map(r => [bodyOf(r).kind, bodyOf(r).hand])).toEqual([['ceo', true], ['ceo', false]]);
  });
  test('番号は session ごとに 1 つずつ増え、控えを消した後も続く', async () => {
    const { se } = await launched();
    const before = se.state.read<{ n: number }>(waitSeqFile(`claude.session:${SID}`))?.n ?? 0;
    const puts = mark();
    await change(se, 'work', '1');
    await change(se, 'work', '2');
    expect(readPendingWaits(se)).toEqual([]);
    await change(se, 'work', '3');
    expect(puts().map(r => bodyOf(r).n)).toEqual([before + 1, before + 2, before + 3]);
  });
  test('TPM メンバーの名乗り（hello）も、その session の待ちとして送る', async () => {
    const w = world({ castlist: fake.url });
    await startTpm(w.tpm);
    const tpm = withEnv(w.tpm, { CLAUDE_CODE_SESSION_ID: tpmSid, ROSTER_LAUNCH: 'launch-again', ROSTER_LAUNCHED_BY: 'tpm.person:human' });
    await sessionStart(tpm, startInput(tpmSid));
    const puts = mark();
    await hello(tpm);
    await waitSendsSettled();
    expect(puts().map(r => bodyOf(r))).toEqual([expect.objectContaining({ by: `claude.session:${tpmSid}`, kind: 'work', text: '作業中: 起動' })]);
  });
  test('AI の CLI の外（会話の id が無い）と、castlist を設定していない project では、控えも書かず送らない', async () => {
    const { se } = await launched();
    const outside: Context = { ...se, env: Object.fromEntries(Object.entries(se.env).filter(([k]) => k !== 'CLAUDE_CODE_SESSION_ID')) };
    const puts = mark();
    await change(outside, 'work', '人が打った');
    expect(outside.state.read<{ wait: string }>(statusFile('file:1'))?.wait).toBe('作業中: 人が打った');
    const plain = world();
    await startTpm(plain.tpm);
    const tpm = withEnv(plain.tpm, { CLAUDE_CODE_SESSION_ID: tpmSid });
    await hello(tpm);
    await waitSendsSettled();
    expect(puts()).toEqual([]);
    expect(readPendingWaits(se)).toEqual([]);
    expect(readPendingWaits(tpm)).toEqual([]);
  });
  test('別の project の同じ session（同じ by）は、出し手（issuer）で分かれて、どちらも足せる', async () => {
    const a = await launched();
    const b = await launched();
    const puts = mark();
    await change(a.se, 'work', 'A の project');
    await change(b.se, 'work', 'B の project');
    const [first, second] = puts().map(bodyOf);
    expect(first?.issuer).not.toBe(second?.issuer);
    expect(fake.waits().slice(-2).map(r => r.text)).toEqual(['作業中: A の project', '作業中: B の project']);
  });
});

describe('答えの分け方と控え', () => {
  test('答えが無い（castlist が応えない）と控えに残し、命令は 1 秒ほどで通る。片付けが同じ id と同じ本文で送り直して消す', async () => {
    const { se } = await launched();
    const puts = mark();
    fake.intercept = r => r.path.startsWith('/api/waits/') ? 'drop' : undefined;
    const started = Date.now();
    await change(se, 'work', '答えが消える');
    expect(Date.now() - started).toBeLessThan(3000);
    const [kept] = readPendingWaits(se);
    expect(kept).toMatchObject({ kind: 'work', text: '作業中: 答えが消える' });
    fake.intercept = undefined;
    const flushed = await flushWaits(se, fake.url);
    expect(flushed).toEqual({ sent: 1, kept: 0, refused: 0, expired: 0 });
    const resent = puts();
    expect(resent).toHaveLength(1);
    expect(resent[0]?.path).toBe(`/api/waits/${kept?.id}`);
    const again = bodyOf(resent[0] as CastlistSeen);
    expect(again.n).toBe(kept?.n);
    expect([Date.parse(String(again.changedAt)), Date.parse(String(again.sentAt))]).toEqual([Date.parse(kept?.changedAt ?? ''), Date.parse(kept?.sentAt ?? '')]);
  });
  test('C2 より前に控えに積んだ前の値（kind pm）の待ちは、積んだ時の値のまま送り直す（同じ id に違う本文を送らない。t-pdu8）', async () => {
    const { se } = await launched();
    const puts = mark();
    fake.intercept = r => r.path.startsWith('/api/waits/') ? 'drop' : undefined;
    await change(se, 'human', '前の控え');
    const [kept] = readPendingWaits(se);
    expect(kept).toMatchObject({ kind: 'ceo', text: '回答待ち(HUMAN): 前の控え' });
    // C1 の roster が積んだ形に替える。
    se.state.write(WAIT_PENDING_FILE, { items: [{ ...kept, kind: 'pm', text: '回答待ち(PM): 前の控え' }] });
    fake.intercept = undefined;
    expect(await flushWaits(se, fake.url)).toMatchObject({ sent: 1, kept: 0, refused: 0 });
    expect(bodyOf(puts().at(-1) as CastlistSeen)).toMatchObject({ kind: 'pm', text: '回答待ち(PM): 前の控え' });
  });
  test('同じ id の送り直しは 200 で済む（前の送りが届いていて、答えだけが消えた時）', async () => {
    const { se } = await launched();
    let first = true;
    fake.intercept = (r) => {
      if (!r.path.startsWith('/api/waits/') || !first) return undefined;
      first = false;
      // 書かせてから答えを捨てる: 試験が直に書く。
      void fake.send('PUT', r.path, r.body);
      return 'drop';
    };
    await change(se, 'work', '届いたが答えが消えた');
    expect(readPendingWaits(se)).toHaveLength(1);
    fake.intercept = undefined;
    expect(await flushWaits(se, fake.url)).toMatchObject({ sent: 1, kept: 0 });
  });
  test('新しい待ちは、同じ session の残った控えを置き換える（前の待ちは送らない）', async () => {
    const { se } = await launched();
    fake.intercept = r => r.path.startsWith('/api/waits/') ? 'drop' : undefined;
    await change(se, 'work', '古い');
    fake.intercept = undefined;
    await change(se, 'work', '新しい');
    expect(readPendingWaits(se)).toEqual([]);
    expect(fake.waits().at(-1)?.text).toBe('作業中: 新しい');
  });
  test('後の番号の待ちが先に入れば、前の番号の待ちが後から届いても、最後の待ちは後の番号のまま', async () => {
    const { se } = await launched();
    const puts = mark();
    fake.intercept = r => r.path.startsWith('/api/waits/') ? 'drop' : undefined;
    await change(se, 'work', 'A');
    const [a] = readPendingWaits(se);
    fake.intercept = undefined;
    await change(se, 'work', 'B');
    // A の送りが遅れて届く（試験が直に書く）。
    await fake.send('PUT', `/api/waits/${a?.id}`, { ...a, id: undefined, issuer: bodyOf(puts().at(-1) as CastlistSeen).issuer });
    const last = fake.waits().filter(r => r.issuer === bodyOf(puts().at(-1) as CastlistSeen).issuer).sort((x, y) => Number(y.n) - Number(x.n))[0];
    expect(last?.text).toBe('作業中: B');
  });
  test('400（形の誤り）と 409（同じ id で違う本文）は控えから外し、断った記録には id と番号と答えの番号だけを残す（字は書かない）', async () => {
    const { se } = await launched();
    fake.intercept = r => r.path.startsWith('/api/waits/') ? { status: 400, type: 'ValidationException', body: '形が違う' } : undefined;
    await change(se, 'work', `断られる ${FAKE_GH}`);
    fake.intercept = r => r.path.startsWith('/api/waits/') ? { status: 409, type: 'Conflict', body: '違う中身' } : undefined;
    await change(se, 'work', '断られる 2');
    expect(readPendingWaits(se)).toEqual([]);
    const refused = se.state.lines<Record<string, unknown>>(WAIT_REFUSED_FILE);
    expect(refused.map(r => r.code)).toEqual([400, 409]);
    expect(refused.every(r => Object.keys(r).sort().join(',') === 'at,code,id,n')).toBe(true);
    expect(JSON.stringify(refused)).not.toContain('断られる');
  });
  test('404（待ちの口を持たないバージョン）・503（混んでいる）・by のセッションを引けない 400 は控えに残す', async () => {
    const { se } = await launched();
    for (const answer of [
      { status: 404, type: 'UnknownOperationException', body: '知らない道' },
      { status: 503, type: 'Unavailable', body: '混んでいる' },
      { status: 400, type: 'ValidationException', body: 'by のセッション（x）が、出し手 y の鍵の付随する id に無い' },
    ]) {
      fake.intercept = r => r.path.startsWith('/api/waits/') ? answer : undefined;
      await change(se, 'work', `残る ${answer.status}`);
      expect(readPendingWaits(se).map(i => i.text)).toEqual([`作業中: 残る ${answer.status}`]);
    }
  });
  test('替えてから 24 時間を過ぎた控えは、送らずに消す', async () => {
    const { se } = await launched();
    fake.intercept = r => r.path.startsWith('/api/waits/') ? 'drop' : undefined;
    await change(se, 'work', '古くなる');
    fake.intercept = undefined;
    const puts = mark();
    const later: Context = { ...se, now: () => new Date(Date.parse(readPendingWaits(se)[0]?.changedAt ?? NOW) + MAX_AGE_MS) };
    expect(await flushWaits(later, fake.url)).toEqual({ sent: 0, kept: 0, refused: 0, expired: 1 });
    expect(puts()).toEqual([]);
    // 番号は消えずに続く。
    const n = se.state.read<{ n: number }>(waitSeqFile(`claude.session:${SID}`))?.n ?? 0;
    await change(se, 'work', '次');
    expect(fake.waits().at(-1)).toMatchObject({ n: n + 1, text: '作業中: 次' });
  });
});

describe('鍵', () => {
  test('鍵が取れない（ほかの process が持つ）時は、手元の状態だけを書いて送らない', async () => {
    const { se } = await launched();
    const lock = join(se.state.dir, WAIT_LOCK_FILE);
    mkdirSync(dirname(lock), { recursive: true });
    writeFileSync(lock, JSON.stringify({ at: Date.now(), pid: 1, token: 'other' }));
    const puts = mark();
    await change(se, 'work', '鍵が無い');
    expect(se.state.read<{ wait: string }>(statusFile('file:1'))?.wait).toBe('作業中: 鍵が無い');
    expect(puts()).toEqual([]);
    expect(se.state.read(WAIT_PENDING_FILE)).toBeUndefined();
  });
  test('取った process が落ちて残した古い鍵は外して、送る', async () => {
    const { se } = await launched();
    const lock = join(se.state.dir, WAIT_LOCK_FILE);
    mkdirSync(dirname(lock), { recursive: true });
    writeFileSync(lock, JSON.stringify({ at: Date.now() - 60 * 1000, pid: 1, token: 'stale' }));
    const puts = mark();
    await change(se, 'work', '古い鍵');
    expect(puts()).toHaveLength(1);
  });
  test('同じ session の 2 つの周り（2 つの命令）が続けて替えると、番号は重ならず、手元と castlist の最後が揃う', async () => {
    const { se } = await launched();
    const other: Context = { ...se };
    wait(se, 'work', '1 つ目');
    wait(other, 'work', '2 つ目');
    await waitSendsSettled();
    const rows = fake.waits().slice(-2);
    expect(new Set(rows.map(r => r.n)).size).toBe(2);
    const last = [...rows].sort((x, y) => Number(y.n) - Number(x.n))[0];
    expect(last?.text).toBe(se.state.read<{ wait: string }>(statusFile('file:1'))?.wait);
  });
});

describe('review-15 の直し', () => {
  test('手元の状態の file を書けなければ、命令は誤りで止まり、番号を進めず、送らず、鍵を残さない（指摘 1）', async () => {
    const { se } = await launched();
    const seqFile = waitSeqFile(`claude.session:${SID}`);
    const before = se.state.read<{ n: number }>(seqFile)?.n;
    // 状態の file の在り処を folder にして、書けなくする。
    const status = join(se.state.dir, statusFile('file:1'));
    rmSync(status, { force: true });
    mkdirSync(status, { recursive: true });
    const puts = mark();
    expect(() => wait(se, 'work', '書けない')).toThrow();
    await waitSendsSettled();
    expect(puts()).toEqual([]);
    expect(se.state.read<{ n: number }>(seqFile)?.n).toBe(before);
    expect(existsSync(join(se.state.dir, WAIT_LOCK_FILE))).toBe(false);
  });
  test('別の process が 4 つ、同じ残った鍵から同時に鍵を取り合っても、番号は重ならず欠けない（指摘 2）', async () => {
    const { se } = await launched();
    const lock = join(se.state.dir, WAIT_LOCK_FILE);
    mkdirSync(dirname(lock), { recursive: true });
    writeFileSync(lock, JSON.stringify({ at: Date.now() - 60 * 1000, pid: 1, token: 'stale' }));
    const out = join(se.state.dir, 'wait', 'taken.txt');
    const worker = join(import.meta.dirname, 'fixtures', 'wait-lock-worker.ts');
    const runs = Array.from({ length: 4 }, () => new Promise<number>((resolve) => {
      const child = spawn(process.execPath, [worker, se.state.dir, '25', out], { stdio: 'ignore' });
      child.on('exit', code => resolve(code ?? 1));
    }));
    expect(await Promise.all(runs)).toEqual([0, 0, 0, 0]);
    const taken = readFileSync(out, 'utf8').trim().split('\n').map(Number);
    expect(taken).toHaveLength(100);
    expect([...taken].sort((a, b) => a - b)).toEqual(Array.from({ length: 100 }, (_, i) => i + 1));
    expect(existsSync(lock)).toBe(false);
  }, 30_000);
  test('castlist が答えずに繋いだままでも、替えた時から 1 秒ほどで命令が終わり、控えを残す（指摘 3）', async () => {
    const { se } = await launched();
    fake.intercept = r => r.path.startsWith('/api/waits/') ? 'hang' : undefined;
    const started = Date.now();
    await change(se, 'work', '答えない');
    expect(Date.now() - started).toBeLessThan(1500);
    expect(readPendingWaits(se).map(i => i.text)).toEqual(['作業中: 答えない']);
  });
  test('答えを受けた時に鍵が塞がっていても、締めの残りまでしか待たず、控えはそのまま（同じ id の送り直しで済む。指摘 3）', async () => {
    const { se } = await launched();
    const lock = join(se.state.dir, WAIT_LOCK_FILE);
    fake.intercept = (r) => {
      if (!r.path.startsWith('/api/waits/')) return undefined;
      // 答える前に、ほかの process が鍵を取った形にする（新しい鍵なので外さない）。
      writeFileSync(lock, JSON.stringify({ at: Date.now(), pid: 1, token: 'busy' }));
      return { status: 201, body: {} };
    };
    const started = Date.now();
    await change(se, 'work', '鍵が塞がる');
    expect(Date.now() - started).toBeLessThan(1500);
    expect(readPendingWaits(se).map(i => i.text)).toEqual(['作業中: 鍵が塞がる']);
    fake.intercept = undefined;
    // 塞いだ鍵を外してから送り直す。
    unlinkSync(lock);
    expect(await flushWaits(se, fake.url)).toMatchObject({ sent: 1, kept: 0 });
  });
  test('片付けは控えを並べて送る: 1 つが答えなくても、ほかの session の分は届き、全体は締めの内に終わる（指摘 4）', async () => {
    const { tpm, se } = await launched();
    fake.intercept = r => r.path.startsWith('/api/waits/') ? 'drop' : undefined;
    await change(se, 'work', 'メンバーの分');
    await change(tpm, 'work', 'TPM の分');
    expect(readPendingWaits(se)).toHaveLength(2);
    fake.intercept = r => r.path.startsWith('/api/waits/') && (r.body as { by?: string } | undefined)?.by === `claude.session:${SID}` ? 'hang' : undefined;
    const started = Date.now();
    const flushed = await flushWaits(tpm, fake.url, 1000);
    expect(Date.now() - started).toBeLessThan(1500);
    expect(flushed).toMatchObject({ sent: 1, kept: 1 });
    expect(readPendingWaits(se).map(i => i.text)).toEqual(['作業中: メンバーの分']);
  });
  test('AI の CLI の外（会話の id が無い）の片付けは、残った控えを送り直さない（指摘 5）', async () => {
    const { se } = await launched();
    fake.intercept = r => r.path.startsWith('/api/waits/') ? 'drop' : undefined;
    await change(se, 'work', '残る');
    fake.intercept = undefined;
    const outside: Context = { ...se, env: Object.fromEntries(Object.entries(se.env).filter(([k]) => k !== 'CLAUDE_CODE_SESSION_ID')) };
    const puts = mark();
    expect(await flushWaits(outside, fake.url)).toEqual({ sent: 0, kept: 1, refused: 0, expired: 0 });
    expect(puts()).toEqual([]);
  });
  test('控えが壊れていても、stderr には処理の名だけを出し、控えの字を出さない（指摘 6）', async () => {
    const { se } = await launched();
    writeFileSync(join(se.state.dir, WAIT_PENDING_FILE), '{"items": [{"text": "秘密めいた字 broken');
    const errors: string[] = [];
    const spy = vi.spyOn(process.stderr, 'write').mockImplementation((chunk: string | Uint8Array) => {
      errors.push(String(chunk));
      return true;
    });
    try {
      await change(se, 'work', '控えが壊れている');
    }
    finally {
      spy.mockRestore();
    }
    expect(se.state.read<{ wait: string }>(statusFile('file:1'))?.wait).toBe('作業中: 控えが壊れている');
    expect(errors.join('')).toContain('roster: castlist へ送る待ち: 控えを書けないので送らない');
    expect(errors.join('')).not.toContain('秘密めいた字');
  });
});

describe('review-16 の直し', () => {
  test('外す権利の folder が残っていても、鍵は締めの内に誤りを投げる（回り続けない）。古い権利の folder は次の回に片付く', async () => {
    const { se } = await launched();
    const lock = join(se.state.dir, WAIT_LOCK_FILE);
    mkdirSync(dirname(lock), { recursive: true });
    writeFileSync(lock, JSON.stringify({ at: Date.now() - 60 * 1000, pid: 1, token: 'stale' }));
    mkdirSync(`${lock}.reclaim`);
    const started = Date.now();
    expect(() => takeWaitLock(se, 100)).toThrow();
    expect(Date.now() - started).toBeLessThan(500);
    // 権利の folder が古くなれば（外す途中で落ちた process の物）、片付けてから外して取れる。
    const old = new Date(Date.now() - 60 * 1000);
    utimesSync(`${lock}.reclaim`, old, old);
    const held = takeWaitLock(se, 500);
    expect(existsSync(`${lock}.reclaim`)).toBe(false);
    dropWaitLock(held);
    expect(existsSync(lock)).toBe(false);
  });
});
