// PR の今の状態を、送る本文に足す（pr-now.ts。roster notify・roster answer・roster assign。監査 3 の R24 の (b)。t-8fbx）。
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { answer, brief, notify, reportDone } from '../src/commands/messages.ts';
import { hello } from '../src/commands/role-side.ts';
import { DEFAULT_PAGES_URL } from '../src/commands/store.ts';
import { assign } from '../src/commands/tpm-side.ts';
import type { Exec, ExecResult } from '../src/exec.ts';
import { PR_NOW_MAX, PR_NOW_TIMEOUT_MS, prNow, prUrlsIn } from '../src/pr-now.ts';
import { requireRole } from '../src/roster.ts';
import { BRIEF, BRIEF_HTML, finish, world, type World } from './helpers.ts';

const TPM = { model: 'claude-opus-5-5', effort: 'medium' };
const A = 'https://github.com/o/r/pull/7';
const B = 'https://github.com/o/r/pull/8';
/** 偽の gh が今の時刻として読む時刻（world の時計）の、行の頭。 */
const HEAD = 'PR の今（roster が 12:00Z に gh で読んだ）: ';

/** TPM メンバーが名乗り、t-x7k2 の Software Engineer メンバーを起こして名乗らせた世界。 */
async function started(): Promise<World & { se: ReturnType<World['role']> }> {
  const w = world();
  await hello(w.tpm, TPM);
  await assign(w.tpm, 't-x7k2', { role: 'software-engineer', title: '計画と実装', brief: BRIEF, wait: 0 });
  const se = w.role('t-x7k2', 'file:1');
  await hello(se);
  return { ...w, se };
}

/** 置き場（試験の控えの folder）に依頼書を置き、URL を返す。 */
function putBrief(w: World, name: string, html: string): string {
  writeFileSync(join(w.tpm.env.ROSTER_PAGES_DIR ?? '', name), html);
  return `${DEFAULT_PAGES_URL}/${name}`;
}

const texts = (w: World, to: string): string[] => w.posted(to).map(m => m.text);

describe('prUrlsIn: 字の中の PR の URL', () => {
  test('出た順に、同じ PR を 1 つにし、付き物と続く字を除く', () => {
    expect(prUrlsIn(`${B}/files を見て。${A}を先に、${A}#issuecomment-1 と ${B}。`)).toEqual([B, A]);
  });

  test('PR でない GitHub の URL（Issue・actions の回）と、ほかの host は拾わない', () => {
    expect(prUrlsIn('https://github.com/o/r/issues/7 https://github.com/o/r/actions/runs/9 https://gitlab.com/o/r/pull/7')).toEqual([]);
  });
});

describe('prNow: 状態の 1 行', () => {
  test('PR の URL が無ければ、gh を打たずに undefined', () => {
    const calls: string[][] = [];
    const exec: Exec = (cmd, args) => {
      calls.push([cmd, ...args]);
      return { status: 0, stdout: '{}', stderr: '' };
    };
    const w = world();
    expect(prNow({ ...w.tpm, exec }, 'A で進める', undefined)).toBeUndefined();
    expect(calls).toEqual([]);
  });

  test('状態ごとの字: merge の時刻・衝突・未判定・閉じた', () => {
    const w = world();
    const views: Record<string, Record<string, unknown>> = {
      [`${A}`]: { state: 'MERGED', mergedAt: '2026-12-19T09:08:17Z' },
      'https://github.com/o/r/pull/9': { state: 'OPEN', mergeable: 'CONFLICTING' },
      'https://github.com/o/r/pull/10': { state: 'OPEN', mergeable: 'MERGEABLE' },
      'https://github.com/o/r/pull/11': { state: 'OPEN', mergeable: 'UNKNOWN' },
      'https://github.com/o/r/pull/12': { state: 'CLOSED' },
    };
    const seen: { args: string[], timeout?: number }[] = [];
    const exec: Exec = (_cmd, args, options) => {
      seen.push({ args, ...(options?.timeout === undefined ? {} : { timeout: options.timeout }) });
      return { status: 0, stdout: JSON.stringify(views[args[2] ?? ''] ?? {}), stderr: '' };
    };
    expect(prNow({ ...w.tpm, exec }, Object.keys(views).join(' '))).toBe(`${HEAD}${A} MERGED（12-19 09:08Z）・https://github.com/o/r/pull/9 OPEN・main と衝突・https://github.com/o/r/pull/10 OPEN・衝突なし・https://github.com/o/r/pull/11 OPEN・衝突は未判定・https://github.com/o/r/pull/12 CLOSED`);
    // 1 つに 1 回。待つ上限を付ける
    expect(seen).toEqual(Object.keys(views).map(url => ({ args: ['pr', 'view', url, '--json', 'state,mergeable,mergedAt'], timeout: PR_NOW_TIMEOUT_MS })));
  });

  test(`読むのは ${PR_NOW_MAX} つまで。超えた分は数だけ書く`, () => {
    const w = world();
    const urls = Array.from({ length: PR_NOW_MAX + 2 }, (_, i) => `https://github.com/o/r/pull/${i + 1}`);
    let n = 0;
    const exec: Exec = () => {
      n += 1;
      return { status: 0, stdout: '{"state":"CLOSED"}', stderr: '' };
    };
    expect(prNow({ ...w.tpm, exec }, urls.join(' '))).toMatch(/・ほか 2 件は読んでいない$/);
    expect(n).toBe(PR_NOW_MAX);
  });

  test('読めない PR は「読めなかった」と訳を書き、ほかの PR は読む', () => {
    const w = world();
    const exec: Exec = (_cmd, args) => args[2] === A ? { status: 1, stdout: '', stderr: 'GraphQL: Could not resolve to a PullRequest with the number of 7.' } : { status: 0, stdout: '{"state":"CLOSED"}', stderr: '' };
    expect(prNow({ ...w.tpm, exec }, `${A} ${B}`)).toBe(`${HEAD}${A} 読めなかった（GraphQL: Could not resolve to a PullRequest with the number of 7.）・${B} CLOSED`);
  });

  test.each<[string, ExecResult, string]>([
    ['時間切れ', { status: 124, stdout: '', stderr: '', timedOut: true }, '時間切れ'],
    ['GitHub の 5xx', { status: 1, stdout: '', stderr: 'gh: HTTP 502: Bad Gateway' }, 'gh: HTTP 502: Bad Gateway'],
  ])('%s なら、残りの PR は読まない（送りを遅らせない）', (_name, failed, why) => {
    const w = world();
    let n = 0;
    const exec: Exec = () => {
      n += 1;
      return failed;
    };
    expect(prNow({ ...w.tpm, exec }, `${A} ${B}`)).toBe(`${HEAD}${A} 読めなかった（${why}）・${B} 読んでいない`);
    expect(n).toBe(1);
  });
});

describe('roster notify・roster answer: 本文に PR の今を足す', () => {
  test('notify: 本文の後ろの行に足し、TPM メンバーの結果にも出す', async () => {
    const w = await started();
    w.prs.set(A, 'OPEN');
    w.prFields.set(A, { mergeable: 'CONFLICTING' });
    const out = await notify(w.tpm, 't-x7k2', { text: `${A} を merge してよい` });
    const line = `${HEAD}${A} OPEN・main と衝突`;
    expect(texts(w, 'file:1')).toEqual([`【notify】${A} を merge してよい\n${line}`]);
    expect(out).toContain(`足した: ${line}`);
  });

  test('notify: PR の URL が無ければ、本文は変わらない', async () => {
    const w = await started();
    const out = await notify(w.tpm, 't-x7k2', { text: 'A で進める' });
    expect(texts(w, 'file:1')).toEqual(['【notify】A で進める']);
    expect(out.some(l => l.startsWith('足した:'))).toBe(false);
  });

  test('notify: GitHub が読めなくても送る', async () => {
    const w = await started();
    w.prs.set(A, undefined);
    await notify(w.tpm, 't-x7k2', { text: `${A} を見て` });
    expect(texts(w, 'file:1')).toEqual([`【notify】${A} を見て\n${HEAD}${A} 読めなかった（gh: not logged in）`]);
  });

  test('notify: 同じ本文の 2 度送りは、足す行（読んだ状態）が違っても止まる', async () => {
    const w = await started();
    await notify(w.tpm, 't-x7k2', { text: `${A} を merge してよい` });
    w.prs.set(A, 'OPEN');
    w.pass(10_000);
    await expect(notify(w.tpm, 't-x7k2', { text: `${A} を merge してよい` })).rejects.toThrow(/同じ/);
  });

  test('notify: 本文の中に写した前の PR の行は、2 度送りの比べから除かない', async () => {
    const w = await started();
    const copied = `前の知らせ:\n${HEAD}${A} OPEN・衝突なし\n`;
    await notify(w.tpm, 't-x7k2', { text: `${copied}続き 1` });
    await notify(w.tpm, 't-x7k2', { text: `${copied}続き 2` });
    expect(texts(w, 'file:1').filter(t => t.startsWith('【notify】前の知らせ'))).toHaveLength(2);
  });

  test('notify: 足した行で上限を超えるなら、足した事を書いて止まる', async () => {
    const w = await started();
    const text = `${A} ${'あ'.repeat(7990 - A.length)}`;
    await expect(notify(w.tpm, 't-x7k2', { text })).rejects.toThrow(/PR の今の行（\d+ 字）を足すと/);
    expect(texts(w, 'file:1').filter(t => t.startsWith('【notify】'))).toEqual([]);
  });

  test('answer: 本文に足し、課題の記録には足す前の本文を書く', async () => {
    const w = await started();
    w.mainRuns.mergedAt = '2026-12-19T09:08:17Z';
    await answer(w.tpm, 't-x7k2', { text: `案 A。${A} は済み` });
    expect(texts(w, 'file:1')).toEqual([`【answer】案 A。${A} は済み\n${HEAD}${A} MERGED（12-19 09:08Z）`]);
  });
});

describe('roster assign: 依頼書のページの中の PR の今', () => {
  test('続きの【brief】: 依頼書のページと一言の中の PR を読み、本文に足す', async () => {
    const w = await started();
    await finish(w, 't-x7k2', 'file:1');
    w.prs.set(B, 'OPEN');
    w.prFields.set(B, { mergeable: 'MERGEABLE' });
    const url = putBrief(w, 'brief-2.html', `${BRIEF_HTML}<p>${A} の続き</p>`);
    const out = await assign(w.tpm, 't-x7k2', { role: 'software-engineer', brief: url, note: `${B} も見る`, wait: 0 });
    const line = `${HEAD}${B} OPEN・衝突なし・${A} MERGED（01-01 00:00Z）`;
    expect(texts(w, 'file:1').at(-1)).toBe(`【brief】${url} ${B} も見る\n${line}`);
    expect(out).toContain(`足した: ${line}`);
  });

  test('新しいメンバー: 名簿の行に残し、roster hello が依頼書の次の行に出す', async () => {
    const w = world();
    await hello(w.tpm, TPM);
    const url = putBrief(w, 'brief-3.html', `${BRIEF_HTML}<p>${A} の続き</p>`);
    const out = await assign(w.tpm, 't-x7k2', { role: 'software-engineer', title: '計画と実装', brief: url, wait: 0 });
    const line = `${HEAD}${A} MERGED（01-01 00:00Z）`;
    expect(out).toContain(`依頼書の ${line}（roster hello で渡す）`);
    const said = await hello(w.role('t-x7k2', 'file:1'));
    expect(said.slice(said.indexOf(`依頼書: ${url}`), said.indexOf(`依頼書: ${url}`) + 2)).toEqual([`依頼書: ${url}`, `依頼書の ${line}`]);
  });

  test('続きの【brief】: 一言が無くても、依頼書の URL は化けない（--briefs で済み、次の assign が止まらない）', async () => {
    const w = await started();
    await finish(w, 't-x7k2', 'file:1');
    const url = putBrief(w, 'brief-2.html', `${BRIEF_HTML}<p>${A} の続き</p>`);
    await assign(w.tpm, 't-x7k2', { role: 'software-engineer', brief: url, wait: 0 });
    expect(texts(w, 'file:1').at(-1)).toBe(`【brief】${url}\n${HEAD}${A} MERGED（01-01 00:00Z）`);
    const se = w.role('t-x7k2', 'file:1');
    await hello(se);
    await reportDone(se, { kind: 'result', summary: '済んだ', remaining: 'なし', decisions: 'なし', points: [], briefs: [url] });
    await expect(assign(w.tpm, 't-x7k2', { role: 'software-engineer', brief: putBrief(w, 'brief-3.html', BRIEF_HTML), wait: 0 })).resolves.toBeDefined();
  });

  test('続きの【brief】: 置き場の依頼書を読めなくても送り、一言の中の PR だけを読む', async () => {
    const w = await started();
    await finish(w, 't-x7k2', 'file:1');
    const url = `${DEFAULT_PAGES_URL}/brief-9.html`;
    await assign(w.tpm, 't-x7k2', { role: 'software-engineer', brief: url, note: `${A} の続き`, wait: 0 });
    expect(texts(w, 'file:1').at(-1)).toBe(`【brief】${url} ${A} の続き\n${HEAD}${A} MERGED（01-01 00:00Z）`);
  });

  test('続きの【brief】で、名簿に残した最初の依頼書の行を消す（roster hello が古い行を出さない）', async () => {
    const w = world();
    await hello(w.tpm, TPM);
    await assign(w.tpm, 't-x7k2', { role: 'software-engineer', title: '計画と実装', brief: putBrief(w, 'brief-3.html', `${BRIEF_HTML}<p>${A}</p>`), wait: 0 });
    await hello(w.role('t-x7k2', 'file:1'));
    expect(requireRole(w.tpm, 't-x7k2').prNow).toBeDefined();
    await finish(w, 't-x7k2', 'file:1');
    await assign(w.tpm, 't-x7k2', { role: 'software-engineer', brief: BRIEF, wait: 0 });
    expect(requireRole(w.tpm, 't-x7k2').prNow).toBeUndefined();
    expect((await hello(w.role('t-x7k2', 'file:1'))).filter(l => l.startsWith('依頼書の '))).toEqual([]);
  });

  test('Staff Engineer メンバーへの依頼書には足さない（レビューの頼みから命令が作る）', async () => {
    const w = await started();
    const role = { ...requireRole(w.tpm, 't-x7k2'), role: 'staff-engineer' as const };
    const url = putBrief(w, 'brief-4.html', `${BRIEF_HTML}<p>${A}</p>`);
    const out = await brief(w.tpm, role, url);
    expect(texts(w, 'file:1').at(-1)).toBe(`【brief】${url}`);
    expect(out.filter(l => l.startsWith('足した: '))).toEqual([]);
  });

  test('PR の URL が無い依頼書では、名簿の行に書かない', async () => {
    const w = await started();
    expect(requireRole(w.tpm, 't-x7k2').prNow).toBeUndefined();
  });
});
