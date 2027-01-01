// cli と本物の resource-scheduler（CPU の割り当てのサービス）のつなぎの試験（AI-130）。$ROSTER_E2E_RESOURCE_SCHEDULER_URL に動いている
// resource-scheduler の URL が在る時だけ流す（CI の resource-scheduler-e2e.yml。手元では docs-site の開発のページの「resource-scheduler とのつなぎ」）。
// ほかの試験は偽の HTTP の handler で流すので、API の形（URL・欄の名・誤りの形）と、サービスの判じとのずれは、ここで見つける。
// サービスの状態（「手の道の間」・割り当て）は 1 つなので、test 1 つの中で順に流す: 手の道で置いた割り当てを持ってサービスの道へ →
// サービスの道で割り当てを置く・回を流す・撮る・返す → 手の道へ戻す → もう 1 度サービスの道へ → サービスが応えない時の戻り道（記録の file から）。
// 頭と終わりで、サービスを「手の道の間」にして割り当てを空にする。共有の環境（8812）には向けない（向けると断る）。
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test, vi } from 'vitest';
import { resourceSchedulerApi } from '../src/clients.ts';
import { heavyList, heavyPermit, heavyReturn } from '../src/commands/heavy.ts';
import { askHeavy, ASK_NOT_PLACED } from '../src/commands/heavy-ask.ts';
import { heavyPath } from '../src/commands/heavy-path.ts';
import { heavyAsks, heavyAuto, heavyScope } from '../src/commands/heavy-queue.ts';
import { heavyRun, type HeavyRunDeps, RUN_NO_PERMIT, RUN_SPENT } from '../src/commands/heavy-run.ts';
import type { Context } from '../src/context.ts';
import { givePermit, PERMITS_FILE } from '../src/heavy.ts';
import { beatSend, mirrorSend, mirrorSettled } from '../src/heavy-mirror.ts';
import { noticesOf } from '../src/heavy-notice-door.ts';
import { writeMark } from '../src/heavy-outbox.ts';
import { readPath } from '../src/heavy-path.ts';
import { queueOf } from '../src/heavy-queue.ts';
import { recordsOf } from '../src/heavy-records.ts';
import { beginShot, endShot } from '../src/heavy-shot.ts';
import { DEFAULT_RESOURCE_SCHEDULER_URL, resourceSchedulerClient } from '../src/resource-scheduler.ts';
import { PROCESS_TIMEOUT } from './limits.ts';

const URL_ = (process.env.ROSTER_E2E_RESOURCE_SCHEDULER_URL ?? '').replace(/\/$/, '');
const SELF = 4242;
/** この流しの印（Key の尾。サービスに前の流しの記録が残っていても、Key で見分ける）。 */
const RUN = Date.now().toString(36);
const A = `e2e-a-${RUN}`;
const B = `e2e-b-${RUN}`;
const C = `e2e-c-${RUN}`;
const D = `e2e-d-${RUN}`;
const E = `e2e-e-${RUN}`;

vi.setConfig({ testTimeout: PROCESS_TIMEOUT * 4 });

/** 一時の folder（状態・project・作り物の在る worktree）と、本物の client・本物の時計の周り。 */
function setup() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'roster-e2e-scheduler-')));
  const base = join(root, 'state');
  const state = join(base, 'project');
  mkdirSync(state, { recursive: true });
  const project = join(root, 'ai');
  mkdirSync(project);
  const worktree = join(root, 'wt');
  mkdirSync(join(worktree, 'target', 'debug', '.fingerprint'), { recursive: true });
  writeFileSync(join(worktree, 'target', 'debug', '.fingerprint', 'x'), '');
  writeFileSync(join(worktree, 'Cargo.lock'), 'lock-1');
  const make = (url: string) => resourceSchedulerClient(url);
  const procs = { startedAt: (pid: number) => (pid === SELF ? 'Thu Dec 31 12:00:00 2026' : undefined), list: () => [] };
  const as = (role: string, key: string): Context => ({ exec: (_cmd: string, args: string[]) => ({ status: 1, stdout: '', stderr: args[0] === 'inspect' ? 'Error: not found' : 'この試験は process を起こさない' }), procs, state: { dir: state }, env: { ROSTER_ROLE: role, ROSTER_KEY: key }, project, now: () => new Date(), clients: { resourceScheduler: make } }) as unknown as Context;
  const lines: string[] = [];
  let waits = 0;
  /** heavy run の周り。子は動かさず、流れている間に during を呼ぶ。 */
  const run = (during: () => Promise<void> = () => Promise.resolve()): HeavyRunDeps => ({
    load: () => 3,
    procs: { self: SELF, list: () => [], startedAt: procs.startedAt },
    run: async () => {
      await during();
      return { status: 0, signal: null };
    },
    cwd: worktree,
    gitRoot: () => worktree,
    print: line => lines.push(line),
    // 待てる断りが続いたら、訳を出して落とす（本物の時計で 10 分待たない）。
    sleep: () => {
      waits += 1;
      if (waits > 5) throw new Error(`待ちが続いた:\n${lines.slice(-6).join('\n')}`);
      return new Promise(resolve => setTimeout(resolve, 50));
    },
    beat: () => Promise.resolve(),
  });
  const rows = (): string[] => (existsSync(join(base, PERMITS_FILE)) ? readFileSync(join(base, PERMITS_FILE), 'utf8').split('\n').filter(l => l.startsWith('- ')) : []);
  /** 命令の終わり（program.ts）と同じに、この process が控えた物（回の終わり）をサービスへ送る。 */
  const settle = (): Promise<void> => mirrorSettled(mirrorSend(make));
  return { base, worktree, make, as, run, lines, rows, settle, devops: as('devops-engineer', 'devops') };
}

/**
 * 前の流しの残りを消す: 流れたままの回を終わらせ（落ちた流しは、回の終わりを送らずに終わる。回の終わりは「手の道の間」では受けないので、先に外す）、
 * サービスを「手の道の間」にして、割り当てを空にする。
 */
async function reset(): Promise<void> {
  const api = resourceSchedulerApi();
  const client = resourceSchedulerClient(URL_);
  await client.send(new api.SetManualCommand({ on: false, by: 'e2e' }));
  for (const run of (await client.send(new api.ListRunsCommand({}))).runs ?? []) await client.send(new api.EndRunCommand({ id: run.id, seconds: 0, status: 1, by: 'e2e' }));
  // 頼みの列も空にし、自動を止める（前の流しが、効かせたまま落ちた時）。
  for (const ask of (await client.send(new api.ListAsksCommand({}))).asks ?? []) await client.send(new api.WithdrawAskCommand({ id: ask.id, by: 'e2e' }));
  await client.send(new api.SetAutoCommand({ on: false, by: 'e2e' }));
  await client.send(new api.SetManualCommand({ on: true, by: 'e2e' }));
  await client.send(new api.ImportRecordsCommand({ by: 'e2e', permits: [], runs: [], replacePermits: true }));
}

describe.skipIf(URL_ === '')('cli と resource-scheduler のつなぎ', () => {
  test('手の道 → サービスの道 → 割り当て・回・撮り・返し → 手の道 → サービスの道 → 記録の file から手の道', async () => {
    // 口で見る（localhost:8812 などの書き方も断る）。
    if (new URL(URL_).port === new URL(DEFAULT_RESOURCE_SCHEDULER_URL).port) throw new Error(`共有の環境（${DEFAULT_RESOURCE_SCHEDULER_URL}）には向けない: この試験は、サービスの割り当てを空にする`);
    const api = resourceSchedulerApi();
    const client = resourceSchedulerClient(URL_);
    const s = setup();
    const keys = async (): Promise<string[]> => ((await client.send(new api.ListPermitsCommand({}))).permits ?? []).map(p => p.key ?? '');
    await reset();
    try {
      // 1. 手の道: 写しの印を置き、file の仕組みで A の割り当て（今から 30 分）を置く。
      writeMark(s.base, { url: URL_, since: new Date().toISOString(), by: 'devops' });
      const first = givePermit(s.base, { project: 'ai', key: A, what: 'cargo test（つなぎの試験）', minutes: 30 }, () => new Date());
      expect(first.kind).toBe('given');
      expect((await heavyPath(s.devops, undefined)).join('\n')).toContain('道: 手の道');

      // 2. サービスの道へ: host の割り当てが、サービスに入る。「手の道の間」が外れる。
      const toService = await heavyPath(s.devops, 'service');
      expect(toService[0]).toContain('サービスの道に切り替えた');
      expect(readPath(s.base)).toMatchObject({ url: URL_ });
      expect((await client.send(new api.GetManualCommand({}))).manual).toBe(false);
      expect(await keys()).toEqual([A]);
      expect((await heavyPath(s.devops, undefined)).join('\n')).toContain('道: サービスの道');

      // サービスの時計が host より遅れていると（使い捨ての container で 0.3 秒余りを見た）、今しがた host で置いた A の割り当てが、サービスから見て
      // 「まだ始まっていない」になり、次の回が割り当ての外と判じられる。遅れの分を待つ（1 秒より小さい遅れまで）。
      await new Promise(resolve => setTimeout(resolve, 1000));
      // 3. サービスの道の回: A は割り当ての内で流れる。流れている間に、A のいつまでの直後に B の割り当てを置ける
      //    （resource-scheduler 0.3.1 から。回が流れているだけで、続けて置く割り当てを断らない）。
      const [held] = (await client.send(new api.ListPermitsCommand({}))).permits ?? [];
      const until = `${held?.until?.toISOString().slice(0, 19)}Z`;
      let placed: Awaited<ReturnType<typeof heavyPermit>> | undefined;
      let flowing: string[] = [];
      const during = async (): Promise<void> => {
        const open = (await client.send(new api.ListRunsCommand({}))).runs ?? [];
        flowing = open.map(r => r.key ?? '');
        // 心拍（BeatRun）が、流れている回に届く。
        await beatSend(s.make)(URL_, open[0]?.id ?? '', false);
        placed = await heavyPermit(s.devops, B, { what: 'vitest（つなぎの試験）', minutes: 20, start: until, light: true, kind: ['vitest'], runs: '3' }, () => 3);
      };
      expect(await heavyRun(s.as('software-engineer', A), ['cargo', 'test', '-p', 'x'], s.run(during)), s.lines.join('\n')).toBe(0);
      await s.settle();
      expect(flowing).toEqual([A]);
      expect(placed?.code, placed?.lines.join('\n')).toBe(0);
      expect(placed?.lines[0]).toContain('答え: 割り当てる（先の割り当て）');
      expect(await keys()).toEqual([A, B]);
      // 回の始めと終わりは host の控えに在り、割り当ての始まり（slot）を持つ。サービスの側では、もう流れていない。
      const runs = recordsOf(s.base).host.readRuns();
      expect(runs.starts.filter(r => r.key === A).map(r => [r.mode, r.kind, r.slot !== undefined])).toEqual([['permit', 'cargo', true]]);
      expect(runs.ends).toHaveLength(1);
      expect((await client.send(new api.ListRunsCommand({}))).runs ?? []).toEqual([]);

      // 3b. 知らせの口（段 12。resource-scheduler 0.4.0 から）: 動いているかを聞く・知らせを読む・受け取る。流れている回を、host が「居ない」と
      //     確かめた回として片付けると（ReportGone）、回を終えなくても、サービスの側ではもう流れていない。後から届く終わりは、記録を替えない。
      const door = noticesOf(s.base, s.make);
      if (door === undefined) throw new Error('サービスの道のはず');
      expect(await door.health()).toBe('ok');
      expect(Array.isArray(await door.list())).toBe(true);
      // 知らない番号の受け取りは、誤りにならない（サービスは何も替えずに応える）。
      expect(await door.take(999_999_999, 'e2e')).toBe(true);
      let cleared: Awaited<ReturnType<typeof door.gone>> | undefined;
      let left: string[] = ['?'];
      const lost = async (): Promise<void> => {
        const [open] = (await client.send(new api.ListRunsCommand({}))).runs ?? [];
        // pid の違う知らせでは片付けない（居る回を終えない）。
        expect(await door.gone([{ id: open?.id, pid: SELF + 1 }], 'e2e')).toEqual({ ended: [], cleared: [] });
        cleared = await door.gone([{ id: open?.id, pid: SELF, pidStarted: 'Thu Dec 31 12:00:00 2026' }], 'e2e');
        expect(cleared).toEqual({ ended: [open?.id], cleared: [] });
        left = ((await client.send(new api.ListRunsCommand({}))).runs ?? []).map(r => r.key ?? '');
      };
      expect(await heavyRun(s.as('software-engineer', A), ['cargo', 'test', '-p', 'x'], s.run(lost)), s.lines.join('\n')).toBe(0);
      await s.settle();
      expect(cleared).toBeDefined();
      expect(left).toEqual([]);
      expect((await client.send(new api.ListRunsCommand({}))).runs ?? []).toEqual([]);

      // 4. 割り当ての無い C の回は、長さを知らないので始まらない（77。頼む 1 行）。
      const before = s.lines.length;
      expect(await heavyRun(s.as('software-engineer', C), ['cargo', 'test', '-p', 'y'], s.run())).toBe(RUN_NO_PERMIT);
      expect(s.lines.slice(before).join('\n')).toContain('roster ask devops --heavy');

      // 5. 撮り: A の割り当ての内の、共有の口の撮りを数え、終わりを記す。
      const shotDeps = { load: () => 3, procs: { self: SELF, startedAt: () => 'Thu Dec 31 12:00:00 2026', list: () => [] }, ports: () => [8801], sleep: () => undefined };
      const shot = await beginShot(s.as('software-engineer', A), 'run', ['--screenshot=/tmp/a.png', 'http://127.0.0.1:8801/x.html'], shotDeps);
      expect(shot).toBeDefined();
      if (shot !== undefined) expect(await endShot(s.as('software-engineer', A), shot, 0)).toBeUndefined();
      await s.settle();
      expect((await client.send(new api.ListRunsCommand({}))).runs ?? []).toEqual([]);

      // 6. 一覧と返し: A が自分の割り当てを返すと、サービスから消える。
      expect((await heavyList(s.devops, () => 3)).join('\n')).toContain(B);
      expect((await heavyReturn(s.as('software-engineer', A), {})).join('\n')).toContain('返した');
      expect(await keys()).toEqual([B]);

      // 6b. 割り当ての回数（1 度まで）を使い切ると、次の回は 76 で始まらない（断りの訳と数の欄を、本物の答えから読む）。
      const spent = await heavyPermit(s.devops, D, { what: 'vitest 1 度（つなぎの試験）', minutes: 5, kind: ['vitest'], runs: '1' }, () => 3);
      expect(spent.code, spent.lines.join('\n')).toBe(0);
      const vitest = ['npx', 'vitest', 'run', '--maxWorkers=4', 'test/x.test.ts'];
      expect(await heavyRun(s.as('software-engineer', D), vitest, s.run()), s.lines.join('\n')).toBe(0);
      await s.settle();
      const at = s.lines.length;
      expect(await heavyRun(s.as('software-engineer', D), vitest, s.run())).toBe(RUN_SPENT);
      expect(s.lines.slice(at).join('\n')).toContain('回数を使い切った（1/1');
      expect((await heavyReturn(s.as('software-engineer', D), {})).join('\n')).toContain('返した');
      expect(await keys()).toEqual([B]);

      // 6c. 頼みの列（段 11）: 自動を止めている間の頼みは、受け持ちの判じに回る。roster heavy asks に見え、
      // roster heavy permit は、その Key の判じを待つ頼みが 1 つなら自分で名指して置き、頼みは列から外れる。
      const queue = queueOf(s.base, { make: s.make });
      if (queue === undefined) throw new Error('サービスの道のはず');
      expect((await heavyScope(s.devops, undefined))[0]).toContain('自動: 止めている');
      const askE = { id: `ask-e-${RUN}`, key: E, project: 'ai', what: 'vitest（頼みの列）', minutes: 5, light: true, kinds: ['vitest'], runs: 2 };
      const asked = await queue.ask(askE);
      expect(asked.outcome).toBe('keeper');
      expect(asked.ask?.hold).toBe('autoOff');
      expect((await heavyAsks(s.devops)).join('\n')).toMatch(new RegExp(`- ${askE.id} \\| ai \\| ${E} .*DevOps の判じ待ち（自動を止めている）`));
      const named = await heavyPermit(s.devops, E, { what: askE.what, minutes: 5, light: true, kind: ['vitest'], runs: '2' }, () => 3);
      expect(named.code, named.lines.join('\n')).toBe(0);
      expect(named.lines.join('\n')).toContain(`頼みを名指した: ${askE.id}（${askE.what}・5 分・軽い・vitest）。${E} の判じを待つ頼みが 1 つだけで、形（軽い形か・種・長さ）が合うので`);
      expect(await heavyAsks(s.devops)).toEqual(['待っている頼み: 無し']);
      // 置いた後の聞き直しは「置いた」（受け取りの印）。取り下げは、もう待っていないので効かない。
      expect((await queue.ask(askE)).outcome).toBe('placed');
      expect(await queue.withdraw(askE.id)).toBe(false);
      expect((await heavyReturn(s.as('software-engineer', E), {})).join('\n')).toContain('返した');
      // 待っていない頼みを名指すと、命令は名指さずに置く（外れていた事を 1 行出す）。
      const gone = await heavyPermit(s.devops, E, { what: askE.what, minutes: 5, light: true, kind: ['vitest'], runs: '2', ask: askE.id }, () => 3);
      expect(gone.code, gone.lines.join('\n')).toBe(0);
      expect(gone.lines.join('\n')).toContain(`名指した頼み ${askE.id} は、${E} の判じを待つ頼みに無い`);
      expect((await heavyReturn(s.as('software-engineer', E), {})).join('\n')).toContain('返した');

      // 6d. 範囲を置く・自動を戻す／止める。自動を効かせると、範囲の内の頼み（軽い形・種 vitest・5 分）には、サービスが自分で割り当てを置く。
      expect((await heavyScope(s.devops, 'set', { maxMinutes: '15' })).join('\n')).toContain('長さ 15 分まで');
      expect((await queue.scope()).scope.maxMinutes).toBe(15);
      await heavyScope(s.devops, 'set', { maxMinutes: '20' });
      expect((await heavyAuto(s.devops, 'on'))[0]).toContain('自動を効かせた');
      // メンバーの頼む命令（roster ask devops --heavy … --run …）を通す。置くかは、サービスの読む計測（machine-metrics）で分かれる:
      // 計測が読めて load が範囲の線より下の所では置き（命令は 0。割り当てが host の控えに写り、その内で回が流れる）、
      // 計測が読めない所（CI）・load が線以上の所では列に待たせる（命令は聞き直し続け、上限で取り下げて 20）。どちらの答えも、本物の形で読む。
      const asker = s.as('software-engineer', E);
      const said: string[] = [];
      const code = await askHeavy(asker, { heavy: 'vitest（頼みの列）', minutes: 5, run: 'npx vitest run --maxWorkers=4 test/x.test.ts', runs: '2', wait: '1', why: 'つなぎの試験', urgent: false }, {
        print: line => said.push(line),
        // 待つ答えなら、聞き直さずに上限（1 分）で切る（聞き直しの輪は、作り物のサービスの試験が持つ）。
        sleep: () => Promise.resolve(),
        pollMs: 61_000,
        cwd: s.worktree,
        env: {},
        onStop: () => () => undefined,
        waiting: () => ['状態: 割り当て待ち（順番待ち）'],
        working: () => ['状態: 作業中'],
      });
      if (code === 0) {
        expect(said.join('\n')).toContain(`答え: 割り当てる: ${E} の`);
        expect((await keys()).sort()).toEqual([B, E].sort());
        expect(s.rows().some(r => r.includes(`| ${E} |`))).toBe(true);
        expect((await heavyReturn(asker, {})).join('\n')).toContain('返した');
      }
      else {
        expect(code, said.join('\n')).toBe(ASK_NOT_PLACED);
        expect(said.join('\n')).toMatch(/列で待つ（(計測の値が古いか、欠けている|load が範囲の線以上)）/);
        expect(said.join('\n')).toContain('頼みを取り下げた');
        expect(await heavyAsks(s.devops)).toEqual(['待っている頼み: 無し']);
        expect(await keys()).toEqual([B]);
      }
      // 範囲の外（軽い形でない）の頼みは、自動を効かせていても受け持ちの判じに回る。取り下げた後に聞くと「閉じている」。
      const askK = { id: `ask-k-${RUN}`, key: E, project: 'ai', what: 'cargo build --release', minutes: 30 };
      const kept = await queue.ask(askK);
      expect(kept.outcome).toBe('keeper');
      expect(kept.ask?.outside).toEqual(expect.arrayContaining(['notLight', 'minutes']));
      expect((await heavyAsks(s.devops)).join('\n')).toContain('DevOps の判じ待ち（範囲の外。訳: ');
      expect(await queue.withdraw(askK.id)).toBe(true);
      expect((await queue.ask(askK)).outcome).toBe('closed');
      expect((await heavyAuto(s.devops, 'off'))[0]).toContain('自動を止めた');
      expect(await keys()).toEqual([B]);

      // 7. 手の道へ戻す: サービスが「手の道の間」になり、サービスの割り当て（B）が host の file に置かれる。
      const toManual = await heavyPath(s.devops, 'manual');
      expect(toManual[0]).toContain('手の道に切り替えた');
      expect(readPath(s.base)).toBeUndefined();
      expect((await client.send(new api.GetManualCommand({}))).manual).toBe(true);
      expect(s.rows()).toHaveLength(1);
      expect(s.rows()[0]).toContain(B);

      // 8. もう 1 度サービスの道へ: 同じ割り当てが 2 つにならない。
      expect((await heavyPath(s.devops, 'service'))[0]).toContain('サービスの道に切り替えた');
      expect(await keys()).toEqual([B]);

      // 9. サービスが応えない時の戻り道（--stopped --records）: 「手の道の間」にした DB から出した記録（resource-scheduler-server export の出力。
      //    GET /records と同じ形）を、命令が読める。container は無い物として答える（この試験の exec は、inspect に「無い」と返す）。
      await client.send(new api.SetManualCommand({ on: true, by: 'e2e' }));
      // 印はサービスの道なのに、サービスが「手の道の間」: 命令は、誤りの型（409 ManualMode）を読んで、食い違いの字で断る。
      await expect(heavyRun(s.as('software-engineer', C), ['cargo', 'test', '-p', 'y'], s.run())).rejects.toThrow(/「手の道の間」と答えました/);
      // 記録を出す時刻（サービスの時計）が、印を置いた時刻（host の時計）より後になるまで待つ（container の時計は host と少しずれうる。
      // 本物の手では、切り替えから記録を出すまでに分の間が在る）。
      await new Promise(resolve => setTimeout(resolve, 2000));
      const exported = join(s.base, 'resource-scheduler-export.json');
      writeFileSync(exported, await (await fetch(`${URL_}/records`)).text());
      const stopped = await heavyPath(s.devops, 'manual', {}, { stopped: true, records: exported });
      expect(stopped[0]).toContain('手の道に切り替えた');
      expect(readPath(s.base)).toBeUndefined();
      expect(s.rows()).toHaveLength(1);
      expect(s.rows()[0]).toContain(B);
    }
    finally {
      await reset();
    }
  });
});
