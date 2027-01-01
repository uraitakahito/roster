// メンバーを起こす道を、通しで流す試験（t-3sew・監査 3 の R17 の勧告 (c)。roster#394 の後に新しいメンバーが 20 分起きなかった件: 台帳 #1039・#1041）。
// 本物の cli/bin/roster で TPM メンバーが名乗り、roster assign でメンバーを 1 人起こす。file の連携が記録した起動の命令（roster run-role …）を、
// PATH の頭に置いた偽の claude（fixtures/fake-claude.ts）で動かす。偽の claude は、渡された hook を Claude Code の順で動かし、
// hook を 1 つ動かすたびに --mcp-config の file が在ることを見て、roster hello を Bash の命令として guard を通して打つ。
// assign が名乗りを見て 0 で終わるまでを見る。
//
// 実の形の状態の folder: .json の file を 1 つ置き、命令が起きても名を替えず消さない事を見る（AI-142 で、起きるたびの名替え〔前の migrateLegacyJson〕を外した）。
// 設定に MCP の宣言を 1 つ書き、--mcp-config の file を書かせる。
// 外の口は全て閉じる: NATS・置き場・送った記録・four-keys・callboard の URL を、開いて閉じた 127.0.0.1 の port に向け（castlist は書かない。送らない）、
// 状態と控えの folder を一時の folder にする（手元の roster push の cli-test では本物の共有の環境が動いているので、既定の口に戻すと本物に書きうる）。
//
// 当たらない物: 本物の Claude Code の旗の読み方（バージョンが上がって旗が変わる など）と、本物の道具（herdr）の居場所の作り。
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { withoutRosterEnv } from '../src/env.ts';
import { orgStateDir } from '../src/org.ts';
import { PROCESS_TIMEOUT } from './limits.ts';

// 本物の cli/bin/roster（名乗り・assign）と、偽の claude（sh と node）と、その hook の roster を起こして終わりを待つ。試験ごとの限りは、下の MEMBER_LAUNCH_TIMEOUT。
vi.setConfig({ testTimeout: PROCESS_TIMEOUT });

/**
 * この試験の限り（ミリ秒）。node の process が 10 ほど続けて起きる（名乗り・assign・run-role・hook 6 つ・guard・hello）。
 * 環境が混んでいる時は process 1 つで 2.5〜6.6 秒かかる（limits.ts）ので、PROCESS_TIMEOUT の 4 倍にする。assign の --wait（ASSIGN_WAIT 秒）はこれより短くし、
 * 名乗らない時は assign の誤りの字が出るようにする。
 */
const MEMBER_LAUNCH_TIMEOUT = PROCESS_TIMEOUT * 4;
/** assign が名乗りを待つ秒（限りとの間を広げる）。 */
const ASSIGN_WAIT = 60;
/** メンバー（偽の claude）を待つ長さ（ミリ秒）。過ぎたらメンバーを止め、assign の待ちも切って、何が起きたかを字に出す。 */
const MEMBER_WAIT = (ASSIGN_WAIT + 10) * 1000;

/** 試験が起こした子の process（終わりに残っていれば止める）。 */
const children = new Set<ChildProcess>();
afterAll(() => {
  for (const c of children) if (c.exitCode === null && c.signalCode === null) c.kill('SIGKILL');
});

const bin = join(import.meta.dirname, '..', 'bin', 'roster');
const fake = join(import.meta.dirname, 'fixtures', 'fake-claude.ts');
const KEY = 't-e2e1';

/** 開いて閉じた 127.0.0.1 の port（つなぐと、すぐ断られる口）。 */
async function closedPort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  const port = typeof address === 'object' && address !== null ? address.port : 0;
  await new Promise<void>((resolve) => {
    server.close(() => resolve());
  });
  return port;
}

/** 一時の project と、外の口を閉じた環境変数。 */
interface Rig {
  base: string
  project: string
  state: string
  env: NodeJS.ProcessEnv
}

async function rig(): Promise<Rig> {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'roster-member-launch-')));
  const project = join(base, 'project');
  const port = await closedPort();
  const closed = `http://127.0.0.1:${String(port)}`;
  // 設定: file の連携・MCP の宣言 1 つ（つながらない口。headersHelper は header の JSON を出すだけ）。castlist は書かない。
  mkdirSync(join(project, '.claude', 'roles'), { recursive: true });
  writeFileSync(join(project, '.claude', 'roles', 'config.jsonc'), JSON.stringify({
    transport: 'file',
    mcp: { probe: { url: `${closed}/mcp`, headersHelper: 'helper.sh' } },
  }));
  writeFileSync(join(project, 'helper.sh'), '#!/bin/sh\necho \'{}\'\n');
  chmodSync(join(project, 'helper.sh'), 0o755);
  // PATH の頭の claude（偽物を node で動かす sh の包み）。
  const stub = join(base, 'bin');
  mkdirSync(stub);
  writeFileSync(join(stub, 'claude'), `#!/bin/sh\nexec node ${JSON.stringify(fake)} "$@"\n`);
  chmodSync(join(stub, 'claude'), 0o755);
  const env: NodeJS.ProcessEnv = {
    // 試験を流すメンバーの居場所の roster の環境変数（新旧の名とも）は渡さない（$ROSTER_STATE は XDG_STATE_HOME より先に効く。教訓）。
    ...withoutRosterEnv(process.env),
    XDG_STATE_HOME: join(base, 'xdg-state'),
    XDG_DATA_HOME: join(base, 'xdg-data'),
    ROSTER_PAGES_DIR: join(base, 'pages'),
    ROSTER_REVIEW_DIR: join(base, 'review'),
    ROSTER_NATS_URL: `nats://127.0.0.1:${String(port)}`,
    ROSTER_PAGES_URL: closed,
    ROSTER_MESSAGES_URL: closed,
    ROSTER_FOUR_KEYS_URL: closed,
    ROSTER_CALLBOARD_URL: closed,
    ROSTER_PROJECT: project,
    // TPM メンバーの居場所は、roster start と同じく名簿の Key と役を持つ（t-wr54）。メンバーには roster run-role が自分の物を渡す。
    ROSTER_KEY: 'tpm',
    ROSTER_ROLE: 'tpm',
    FAKE_CLAUDE_REPORT: join(base, 'fake-claude.json'),
    PATH: `${stub}:${process.env.PATH ?? ''}`,
  };
  // 実の形の状態の folder: .json を 1 つ置く（名簿の外の file にする）。命令が起きても、そのまま残る。
  const state = orgStateDir(project, env);
  mkdirSync(state, { recursive: true });
  writeFileSync(join(state, 'legacy.json'), '{}\n');
  return { base, project, state, env };
}

/** 本物の roster を、一時の project の中で打つ（終わりを待つ）。 */
const roster = (r: Rig, args: string[], extra: NodeJS.ProcessEnv = {}) => spawnSync(bin, args, { cwd: r.project, env: { ...r.env, ...extra }, encoding: 'utf8', timeout: MEMBER_LAUNCH_TIMEOUT });

/** 終わるまで待つ子の process の結果。 */
interface Done {
  status: number | null
  stdout: string
  stderr: string
}

/** TPM メンバーとして roster assign を裏で打ち、file の連携が記録した起動の命令を偽の claude で動かして、両方の結果を返す。 */
async function launchMember(r: Rig): Promise<{ assign: Done, member: Done, report: { mcpConfig?: string, steps: { event: string, command: string, status: number | null, skipped?: string, stderr?: string }[], error?: string } }> {
  const child = spawn(bin, ['assign', KEY, '--role', 'software-engineer', '--wait', String(ASSIGN_WAIT)], { cwd: r.project, env: r.env });
  children.add(child);
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (b: Buffer) => {
    stdout += b.toString();
  });
  child.stderr.on('data', (b: Buffer) => {
    stderr += b.toString();
  });
  const exited = new Promise<number | null>((resolve) => {
    child.on('close', resolve);
  });
  // assign が居場所を作る（file の連携は、動かす命令を file に書くだけ）のを待つ。
  const workspaceFile = join(r.state, 'file-transport', 'seats', 'file-1.jsonc');
  for (let i = 0; i < 300 && !existsSync(workspaceFile) && child.exitCode === null; i++) {
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  if (!existsSync(workspaceFile)) {
    child.kill();
    const status = await exited;
    return { assign: { status, stdout, stderr }, member: { status: null, stdout: '', stderr: '' }, report: { steps: [], error: 'assign が居場所を作らなかった' } };
  }
  const { command, cwd } = JSON.parse(readFileSync(workspaceFile, 'utf8')) as { command: string, cwd: string };
  // 居場所の中で動く形: 連携の道具が自分の宛先を渡す（herdr は HC_TERMINAL_ID。file の連携は ROSTER_ADDRESS）。
  const member = await new Promise<Done>((resolve) => {
    const p = spawn('/bin/sh', ['-c', command], { cwd, env: { ...r.env, ROSTER_ADDRESS: 'file:1' } });
    children.add(p);
    // メンバーが詰まったら止める（hook が詰まった時も、限りの内に字を出して落ちる）。
    const timer = setTimeout(() => {
      err += `\n（試験: メンバーが ${String(MEMBER_WAIT / 1000)} 秒の内に終わらないので止めた）`;
      p.kill('SIGKILL');
    }, MEMBER_WAIT);
    let out = '';
    let err = '';
    p.stdout.on('data', (b: Buffer) => {
      out += b.toString();
    });
    p.stderr.on('data', (b: Buffer) => {
      err += b.toString();
    });
    p.on('close', (status) => {
      clearTimeout(timer);
      resolve({ status, stdout: out, stderr: err });
    });
  });
  // メンバーが落ちたら、名乗りは来ないので、assign の待ちを切る（--wait を待ち切らずに落とす）。
  if (member.status !== 0) child.kill();
  const status = await exited;
  const reportFile = r.env.FAKE_CLAUDE_REPORT ?? '';
  const report = existsSync(reportFile) ? JSON.parse(readFileSync(reportFile, 'utf8')) as Awaited<ReturnType<typeof launchMember>>['report'] : { steps: [], error: '偽の claude が起きなかった（報告が無い）' };
  return { assign: { status, stdout, stderr }, member, report };
}

describe('メンバーを起こす道を通しで流す（t-3sew）', () => {
  let r: Rig;
  beforeAll(async () => {
    r = await rig();
  });

  test('TPM メンバーが名乗り、roster assign で起こしたメンバーが、hook を通って名乗るまで', { timeout: MEMBER_LAUNCH_TIMEOUT }, async () => {
    const tpm = roster(r, ['hello']);
    expect(tpm.status, tpm.stderr).toBe(0);
    const { assign, member, report } = await launchMember(r);
    // 落ちた時に、どこで落ちたかが字に出るように、偽の claude の報告を添えて見る。
    const detail = JSON.stringify({ assign, member, report }, null, 2);
    expect(report.error, detail).toBeUndefined();
    expect(member.status, detail).toBe(0);
    expect(assign.status, detail).toBe(0);
    expect(assign.stdout, detail).toContain('名乗った（roster hello が来た）');
    // MCP の宣言があるので --mcp-config を渡し、その file は終わりまで在った。
    expect(report.mcpConfig, detail).toBe(join(r.state, 'mcp', `${KEY}.jsonc`));
    expect(existsSync(report.mcpConfig ?? ''), detail).toBe(true);
    // 動かした hook: guard は roster hello を通し（0）、裏で待つ hook（mail wait）は飛ばした。
    const events = report.steps.map(s => s.event);
    expect(events, detail).toEqual(expect.arrayContaining(['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'Bash', 'PostToolUse', 'SessionEnd']));
    expect(report.steps.filter(s => s.event === 'PreToolUse').map(s => s.status), detail).toEqual([0]);
    // 飛ばした物のほかの hook と命令は、全て 0 で終わった（hook の命令の名の崩れ・投げる hook も当てる）。
    expect(report.steps.filter(s => s.skipped === undefined && s.status !== 0), detail).toEqual([]);
    expect(report.steps.filter(s => s.skipped === 'async').length, detail).toBeGreaterThan(0);
    // 名乗りが名簿に書かれ、.json の file は名を替えられずに残った（実の形の状態の folder で流した）。
    const role = JSON.parse(readFileSync(join(r.state, 'roles', `${KEY}.jsonc`), 'utf8')) as { helloAt?: string, address?: string };
    expect(role.helloAt, detail).toBeTypeOf('string');
    expect(role.address, detail).toBe('file:1');
    expect(existsSync(join(r.state, 'legacy.json'))).toBe(true);
    expect(existsSync(join(r.state, 'legacy.jsonc'))).toBe(false);
  });
});
