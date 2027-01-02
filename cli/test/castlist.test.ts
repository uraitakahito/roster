// castlist（セッションの台帳。127.0.0.1 の別のサーバー）への組み込み。試験は偽の castlist（fake-castlist.ts。新しい API の決まりで答え、状態を持つ）と、何も待っていない port を使う。
// 本物の castlist（8802）と container には触らない。メンバーは file の連携で、本当には起こさない。
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { copyPlan, SHARED_INFRA, type SourceLookup } from '../src/shared-config.ts';
import { waitAndCopy, type LaunchWait } from '../src/start-copy.ts';
import type { LaunchChoice } from '../src/start-launch.ts';
import { castlistFrameEnv, castlistIssuer, castlistRunArgs, CASTLIST_VOLUME, downMessage, emphasize, keySession, memberOf, memberPrefix, pmStartLines, RESTORE_DOCS, upgradeNotice } from '../src/castlist.ts';
import { pinnedImage, readPinned } from '../src/images.ts';
import { auditStart } from '../src/commands/audit.ts';
import { reviewList } from '../src/commands/review.ts';
import { readSession, sessionEnd, sessionStart, sweep } from '../src/commands/castlist.ts';
import { guard } from '../src/commands/infra.ts';
import { hello } from '../src/commands/role-side.ts';
import { askReview } from '../src/commands/staff.ts';
import { assign, close, roles } from '../src/commands/tpm-side.ts';
import { buildCommand, startTpm } from '../src/command.ts';
import { composeRolesConfig } from '../src/config.ts';
import type { Context } from '../src/context.ts';
import { guardSettings } from '../src/guard.ts';
import type { RoleName } from '../src/protocol.ts';
import { ownPort, requireRole, readRole, writeRole, type RoleRecord } from '../src/roster.ts';
import { HerdrTransport } from '../src/transport/herdr.ts';
import { roleEnv } from '../src/run-role.ts';
import { readReviews } from '../src/reviews.ts';
import { resolveSettings } from '../src/settings.ts';
import { startCastlist, type CastlistSeen, type FakeCastlist } from './fake-castlist.ts';
import { deadUrl } from './next-fake.ts';
import { BRIEF, staffRoot, withPort, world, type World } from './helpers.ts';
import { PROCESS_TIMEOUT } from './limits.ts';
import { wordingDenies } from '../src/wording.ts';

/** 試験の口の居場所の種類（herdr の口と同じ）。 */
const KIND = 'herdr.terminal';

// hook の命令として bin/roster を実の process で起こす試験があるので、環境が混んでいる時は CPU の順番待ちで 5 秒を越える。限りは limits.ts（AI-68）。
vi.setConfig({ testTimeout: PROCESS_TIMEOUT });

const SE = { role: 'software-engineer', title: '計画と実装', brief: BRIEF, wait: 0 } as const;
const tpmSid = 'aaaaaaaa-0000-4000-8000-000000000000';
const SID = 'bbbbbbbb-0000-4000-8000-000000000001';
const SID2 = 'bbbbbbbb-0000-4000-8000-000000000002';
const SID3 = 'bbbbbbbb-0000-4000-8000-000000000003';
/** world の時計の時刻（偽の castlist の既定の now と同じ）。 */
const NOW = '2026-11-20T12:00:00.000Z';
/** 送り手の時刻（sentAt）は world の時計の時刻（UTC の字。ミリ秒は付けても付けなくてもよい）。 */
const SENT_AT = expect.stringMatching(/^2026-11-20T12:00:00(?:\.000)?Z$/) as unknown;

let fake: FakeCastlist;
let dead: string;

beforeAll(async () => {
  fake = await startCastlist(NOW);
  dead = await deadUrl();
});

afterAll(async () => {
  await fake.stop();
});

afterEach(() => {
  fake.intercept = undefined;
});

/** この後に偽の castlist が受けた要求を返す関数。 */
function mark(): () => CastlistSeen[] {
  const since = fake.requests().length;
  return () => fake.requests().slice(since);
}

/** 書く要求だけ（/healthz と読む要求を除く）。 */
const writes = (requests: CastlistSeen[]): CastlistSeen[] => requests.filter(r => r.method !== 'GET');

/** 道の初めの 2 段（/api/events など）。 */
const kindOf = (r: CastlistSeen): string => r.path.split('/').slice(0, 3).join('/');

/** 設定の file を読み直した周り（試験の中で file を消した後）。 */
const withConfig = (ctx: Context): Context => ({ ...ctx, config: composeRolesConfig(ctx.project) });

/** 周りの環境変数を足した周り。 */
const withEnv = (ctx: Context, extra: NodeJS.ProcessEnv): Context => ({ ...ctx, env: { ...ctx.env, ...extra } });

const startInput = (source: string, sid: string, extra: Record<string, unknown> = {}): string =>
  JSON.stringify({ hook_event_name: 'SessionStart', session_id: sid, source, transcript_path: '/nonexistent/transcript.jsonl', cwd: '/w', ...extra });
const endInput = (reason: string, sid: string): string => JSON.stringify({ hook_event_name: 'SessionEnd', session_id: sid, reason, transcript_path: '/nonexistent/transcript.jsonl' });
const bashInput = (sid: string, extra: Record<string, unknown> = {}): string =>
  JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'ls' }, session_id: sid, transcript_path: '/nonexistent/transcript.jsonl', ...extra });

/** 外の命令のうち、castlist に触りうる物（container と、置き場でない URL への curl）。 */
const castlistCalls = (w: World) => w.calls.filter(c => c.cmd === 'container' || (c.cmd === 'curl' && !/127\.0\.0\.1:880[01]/.test(c.args.at(-1) ?? '')));

/** TPM メンバーの周り: roster start の 1 行が付ける環境変数を持つ。 */
const tpmWorkspace = (w: World): Context => withEnv(w.tpm, {
  CLAUDE_CODE_SESSION_ID: tpmSid,
  ROSTER_LAUNCH: 'launch-tpm',
  ROSTER_LAUNCHED_BY: 'tpm.person:human',
  ROSTER_LAUNCH_MODEL: 'claude-opus-5-5',
  ROSTER_LAUNCH_EFFORT: 'medium',
  ROSTER_LAUNCH_FRESH: '1',
});

/** メンバーの周り: roster run-role が付ける環境変数（roleEnv）と、Claude Code の session id。 */
function member(w: World, key: string, sid: string, extra: NodeJS.ProcessEnv = {}): Context {
  const base = w.role(key, 'file:1');
  const record = requireRole(w.tpm, key);
  const env = roleEnv(record, w.project, w.tpm.state.dir, w.tpm.root, base.env);
  return { ...base, env: { ...env, CLAUDE_CODE_SESSION_ID: sid, ...extra } };
}

/** castlist を設定した世界で、roster start（HUMAN の登録）・TPM メンバーの登場・メンバー 1 人の assign までを済ませる。 */
async function launched(config: Record<string, unknown> = {}): Promise<{ w: World, tpm: Context, record: RoleRecord }> {
  const w = world({ castlist: fake.url, ...config });
  await startTpm(w.tpm);
  const tpm = tpmWorkspace(w);
  await sessionStart(tpm, startInput('startup', tpmSid));
  await hello(tpm);
  await assign(tpm, 't-x7k2', SE);
  return { w, tpm, record: requireRole(w.tpm, 't-x7k2') };
}

describe('castlist を設定していない時', () => {
  test('roster start・assign・hello・guard・close・session の hook は、castlist に触らない', async () => {
    const before = fake.requests().length;
    const w = world();
    let made = 0;
    const count = (ctx: Context): Context => ({ ...ctx, clients: { ...ctx.clients, castlist: (url) => {
      made += 1;
      return ctx.clients.castlist(url);
    } } });
    const tpm = count(tpmWorkspace(w));
    const { line } = await startTpm(count(w.tpm));
    expect(line).not.toContain('ROSTER_LAUNCH');
    await hello(tpm);
    await sessionStart(tpm, startInput('startup', tpmSid));
    await assign(tpm, 't-x7k2', SE);
    expect(readRole(w.tpm, 't-x7k2')).not.toHaveProperty('launch');
    expect(readRole(w.tpm, 't-x7k2')).not.toHaveProperty('launchedBy');
    const se = count(member(w, 't-x7k2', SID));
    expect(se.env.ROSTER_LAUNCH).toBeUndefined();
    await sessionStart(se, startInput('startup', SID));
    expect(await guard(se, bashInput(SID, { effort: { level: 'high' } }))).toEqual({ allow: true });
    expect((await hello(se)).some(l => l.startsWith('セッション'))).toBe(false);
    await sessionEnd(se, endInput('other', SID));
    await close(tpm, 't-x7k2');
    expect(castlistCalls(w)).toEqual([]);
    expect(made).toBe(0);
    expect(w.tpm.state.list('sessions')).toEqual([]);
    expect(fake.requests().length).toBe(before);
  });
});

describe('MCP の server につながらない時の警告（設定の mcp 欄）', () => {
  const HEAD = '⚠ 警告: MCP の server につながりません: om';
  const declared = { mcp: { om: { url: 'http://127.0.0.1:1/mcp', headersHelper: 'bin/nope', deny: ['patch_entity'], doc: 'docs/mcp.md' } } };

  test('roster start は警告を mcp に返し、1 行に TPM メンバーの --mcp-config と deny を付ける', async () => {
    const w = world(declared);
    const { mcp, line } = await startTpm(w.tpm);
    expect(mcp).toContain(HEAD);
    expect(mcp).toContain(`  om: headersHelper の file がありません: ${join(w.project, 'bin', 'nope')}`);
    expect(mcp).toContain(`    設定の仕方（token の置き場・server の起こし方）: ${join(w.project, 'docs', 'mcp.md')}`);
    expect(line).toContain(`--mcp-config ${join(w.tpm.state.dir, 'mcp', 'tpm.jsonc')}`);
    expect(line).toContain('mcp__om__patch_entity');
  });

  test('roster hello は、TPM メンバーにもメンバーにも、頭に同じ枠を出す（名乗りは止めない）', async () => {
    const w = world(declared);
    const tpm = tpmWorkspace(w);
    expect(await hello(tpm)).toContain(HEAD);
    await assign(tpm, 't-x7k2', SE);
    const se = await hello(member(w, 't-x7k2', SID));
    expect(se).toContain(HEAD);
    expect(se).toContain('課題の Key: t-x7k2');
  });

  test('宣言が無ければ、出さない・旗も付けない', async () => {
    const w = world();
    const { mcp, line } = await startTpm(w.tpm);
    expect(mcp).toEqual([]);
    expect(line).not.toContain('--mcp-config');
  });
});

describe('許したメンバーにだけ渡す MCP の server（optIn）と、守る file（protect）', () => {
  /** 動いたら印の file を書く headersHelper を、world の project の bin に置く（動いたかを見るため）。 */
  const helperIn = (w: World, name: string): string => {
    mkdirSync(join(w.project, 'bin'), { recursive: true });
    const file = join(w.project, 'bin', name);
    writeFileSync(file, `#!/bin/sh\n/usr/bin/touch "${file}.ran"\nexit 1\n`, { mode: 0o755 });
    return `${file}.ran`;
  };
  const config = {
    mcp: {
      'om': { url: 'http://127.0.0.1:1/mcp', headersHelper: 'bin/read', deny: ['patch_entity'] },
      'om-write': { url: 'http://127.0.0.1:1/mcp', headersHelper: 'bin/write', deny: ['create_lineage'], optIn: true, protect: ['~/.config/x/writer-password'] },
    },
  };

  test('roster assign --mcp は名簿に残す。optIn でない名・宣言に無い名・許せない役割は断る', async () => {
    const w = world(config);
    await expect(assign(w.tpm, 't-x7k2', { ...SE, mcp: ['om'] })).rejects.toThrow('--mcp に書けるのは、設定の mcp 欄で optIn の server だけです: om（今の optIn: om-write）');
    await expect(assign(w.tpm, 't-x7k2', { ...SE, mcp: ['nope'] })).rejects.toThrow(/optIn の server だけです: nope/);
    await expect(assign(w.tpm, 't-x7k2', { ...SE, role: 'staff-engineer', mcp: ['om-write'] })).rejects.toThrow(/--mcp は、課題のメンバー/);
    const lines = await assign(w.tpm, 't-x7k2', { ...SE, mcp: ['om-write'] });
    expect(lines).toContain('書く MCP: om-write（許した。このメンバーにだけ渡す）');
    expect(requireRole(w.tpm, 't-x7k2').mcp).toEqual(['om-write']);
  });

  test('--no-mcp は、起こし直しで名簿の許しを外す（受け継がない）', async () => {
    const w = world(config);
    await assign(w.tpm, 't-x7k2', { ...SE, mcp: ['om-write'] });
    await close(w.tpm, 't-x7k2');
    await assign(w.tpm, 't-x7k2', { ...SE, mcp: ['om-write'] });
    expect(requireRole(w.tpm, 't-x7k2').mcp).toEqual(['om-write']);
  });

  test('許したメンバーの hello は書く側も確かめて 1 行を出す。許していないメンバーと TPM メンバーと roster start は、書く側の headersHelper を動かさない', async () => {
    const w = world(config);
    const readRan = helperIn(w, 'read');
    const writeRan = helperIn(w, 'write');
    const tpm = tpmWorkspace(w);
    await hello(tpm);
    await startTpm(w.tpm);
    await assign(tpm, 't-x7k2', SE);
    const plain = await hello(member(w, 't-x7k2', SID));
    expect(plain.some(l => l.startsWith('書く MCP'))).toBe(false);
    expect(existsSync(readRan)).toBe(true);
    expect(existsSync(writeRan)).toBe(false);
    await assign(tpm, 't-y8m3', { ...SE, mcp: ['om-write'] });
    const allowed = await hello(member(w, 't-y8m3', SID));
    expect(allowed).toContain('書く MCP: om-write（TPM メンバーが許した。道具は mcp__<名>__*）');
    expect(existsSync(writeRan)).toBe(true);
  });

  test('許した名が設定から消えても、メンバーは名乗れて、渡していないと 1 行で知らせる', async () => {
    const w = world(config);
    const tpm = tpmWorkspace(w);
    await hello(tpm);
    await assign(tpm, 't-x7k2', { ...SE, mcp: ['om-write'] });
    const record = requireRole(w.tpm, 't-x7k2');
    record.mcp = ['gone'];
    writeRole(w.tpm, record);
    const lines = await hello(member(w, 't-x7k2', SID));
    expect(lines).toContain('書く MCP: gone は許されているが、設定の mcp 欄に optIn の宣言が無いか、その roles にこの役が無いので渡していない（TPM メンバーに伝える）');
  });

  test('守る file と、その server の headersHelper を字に含む命令は、DevOps Engineer メンバーのほかは止める', async () => {
    const w = world(config);
    await assign(w.tpm, 't-x7k2', SE);
    const se = member(w, 't-x7k2', SID);
    const bash = (command: string): string => JSON.stringify({ tool_name: 'Bash', tool_input: { command } });
    const cat = await guard(se, bash('cat ~/.config/x/writer-password'));
    expect(cat.allow).toBe(false);
    expect(cat.allow ? '' : cat.reason).toContain('（writer-password）');
    expect((await guard(se, bash(`${join(w.project, 'bin', 'write')}`))).allow).toBe(false);
    expect((await guard(se, bash('cat ~/.config/x/reader-token'))).allow).toBe(true);
    expect((await guard(tpmWorkspace(w), bash('cat ~/.config/x/writer-password'))).allow).toBe(false);
    expect((await guard(withEnv(se, { ROSTER_ROLE: 'devops-engineer' }), bash('cat ~/.config/x/writer-password'))).allow).toBe(true);
  });
});

describe('castlist を設定していない時の警告', () => {
  const RULE = /^━+$/;
  const HEAD = '⚠ 警告: castlist（セッションの台帳）を設定していません';

  test('roster start は、起こす 1 行を今までどおり出し、枠で囲んだ警告を alert に返す（warnings には入れない）', async () => {
    const w = world();
    const { line, warnings, alert } = await startTpm(w.tpm);
    expect(line).toBe(buildCommand(w.tpm.project, w.tpm.root, w.tpm.skillSets, w.tpm.env, [], { deny: wordingDenies(w.tpm.state, undefined) }));
    expect(warnings).toEqual([]);
    expect(alert[0]).toMatch(RULE);
    expect(alert.at(-1)).toMatch(RULE);
    expect(alert).toContain(HEAD);
    expect(alert.join('\n')).toContain(join(w.project, '.claude', 'roles', 'config.jsonc'));
    expect(alert).toContain('  足す 1 行: "castlist": "http://127.0.0.1:8802"');
    expect(alert).toContain('  （足すかは HUMAN が決める。メンバーは何もしなくてよい。TPM メンバーが伝える）');
  });

  test('設定の file が無い project では、作って書くよう言い分ける', async () => {
    const w = world();
    const file = join(w.project, '.claude', 'roles', 'config.jsonc');
    rmSync(file);
    const { alert } = await startTpm(withConfig(w.tpm));
    expect(alert).toContain(`  ${file} が無いので、この project のメンバーは castlist に何も送りません（画面のサーバーの時系列の画面に出ません）。`);
    expect(alert).toContain('  作って書く 1 行: { "castlist": "http://127.0.0.1:8802" }');
  });

  test('roster hello は、TPM メンバーにもメンバーにも、出力の頭に同じ枠を出す', async () => {
    const w = world();
    const tpm = tpmWorkspace(w);
    const lines = await hello(tpm);
    expect(lines[0]).toMatch(RULE);
    expect(lines[1]).toBe(HEAD);
    await assign(tpm, 't-x7k2', SE);
    const se = await hello(member(w, 't-x7k2', SID));
    expect(se[0]).toMatch(RULE);
    expect(se[1]).toBe(HEAD);
  });

  test('設定か $ROSTER_CASTLIST_URL に castlist があれば、警告を出さない', async () => {
    const configured = await launched();
    expect((await hello(configured.tpm)).some(l => l === HEAD)).toBe(false);
    expect((await startTpm(configured.w.tpm)).alert).toEqual([]);
    const byEnv = world({}, { ROSTER_CASTLIST_URL: fake.url });
    expect((await startTpm(byEnv.tpm)).alert).toEqual([]);
    // castlist の有る道でも、infra の警告は infra の欄で返す（共有の物の宣言が足りなければ枠、全て在れば空。AI-61・t-c36s）。
    expect((await startTpm(byEnv.tpm)).infra).toContain('⚠ 警告: この project の設定に、共有の物の守り（infra の宣言）が足りません');
    const declared = world({ infra: Object.fromEntries(SHARED_INFRA.map(name => [name, { guard: 'tpm', match: [`stop fake-${name}`] }])) }, { ROSTER_CASTLIST_URL: fake.url });
    expect((await startTpm(declared.tpm)).infra).toEqual([]);
  });

  test('直下の folder の設定にだけ castlist があれば、読まないことを名指す（無ければその行は出ない）', async () => {
    const w = world({}, {}, { castlist: { castlist: fake.url }, other: { tracker: 'none' } });
    const { alert } = await startTpm(w.tpm);
    expect(alert).toContain('  （直下の folder の設定に castlist がありますが、読みません: castlist）');
    expect((await startTpm(world().tpm)).alert.some(l => l.includes('直下の folder'))).toBe(false);
  });

  test('強める（色を付ける）のは terminal で NO_COLOR が無い時だけ', () => {
    const lines = ['━━', '⚠ 警告'];
    expect(emphasize(lines, { isTTY: true, env: {} })).toEqual(['\u001b[1;31m━━\u001b[0m', '\u001b[1;31m⚠ 警告\u001b[0m']);
    expect(emphasize(lines, { isTTY: false, env: {} })).toEqual(lines);
    expect(emphasize(lines, { isTTY: true, env: { NO_COLOR: '1' } })).toEqual(lines);
  });
});

describe('castlist が止まっている時', () => {
  /** HUMAN が打つ 1 行（project の folder へ移って roster setup。t-8xwt）。 */
  const SETUP_LINE = /^cd \S+ && \S+\/cli\/bin\/roster setup$/m;

  test('roster start は 1 行を出さず、HUMAN が打つ roster setup の 1 行を出す（container を見に行かない。t-8xwt）', async () => {
    const w = world({ castlist: dead });
    let message = '';
    try {
      await startTpm(w.tpm);
    }
    catch (e) {
      message = (e as Error).message;
    }
    const lines = message.split('\n');
    expect(lines[0]).toContain('castlist を起こすのは HUMAN です');
    expect(lines).toContain(`cd ${w.tpm.project} && ${join(w.tpm.root, 'cli', 'bin', 'roster')} setup`);
    expect(message).not.toContain('container ');
    expect(message).not.toContain('claude --model');
    expect(w.calls.some(c => c.cmd === 'container')).toBe(false);
  });

  test('止まった字は、起こす役の名で言う（1 班は TPM メンバー、組織は Director。local-6）', async () => {
    const said = async (config: Record<string, unknown>): Promise<string> => {
      try {
        await startTpm(world({ ...config, castlist: dead }).tpm);
      }
      catch (e) {
        return (e as Error).message;
      }
      return '';
    };
    expect(await said({})).toContain('TPM メンバーは起こしていません（起こす 1 行も出していません）');
    const org = await said({ org: true });
    expect(org).toContain('Director は起こしていません（起こす 1 行も出していません）');
    expect(org).not.toContain('TPM メンバーは起こしていません');
  });

  test('roster assign はメンバーを起こさず、1 行と roster wait human "castlist を起こす" --hand を出す', async () => {
    const w = world({ castlist: dead });
    await hello(w.tpm);
    await expect(assign(w.tpm, 't-x7k2', SE)).rejects.toThrow(/roster wait human "castlist を起こす" --hand/);
    await expect(assign(w.tpm, 't-x7k2', SE)).rejects.toThrow(SETUP_LINE);
    expect(w.wire.list()).toEqual([]);
    expect(readRole(w.tpm, 't-x7k2')).toBeUndefined();
  });

  test('roster audit start はメンバーを起こさない', async () => {
    const w = world({ castlist: dead });
    await expect(auditStart(w.tpm, { wait: 0 })).rejects.toThrow(SETUP_LINE);
    expect(w.wire.list()).toEqual([]);
    expect(readRole(w.tpm, 'audit')).toBeUndefined();
  });

  test('roster hello は名乗らずに止まる', async () => {
    const w = world({ castlist: dead });
    await expect(hello(tpmWorkspace(w))).rejects.toThrow(SETUP_LINE);
    expect(w.tpm.state.read('tpm.jsonc')).toBeUndefined();
  });

  test('guard は、まだ登録していない session の Bash を、1 行を添えて止める（Bash でない道具は通す）', async () => {
    const w = world({ castlist: dead });
    const verdict = await guard(tpmWorkspace(w), bashInput(tpmSid));
    expect(verdict.allow).toBe(false);
    expect(verdict.allow ? '' : verdict.reason).toMatch(SETUP_LINE);
    expect(await guard(tpmWorkspace(w), JSON.stringify({ tool_name: 'Read', tool_input: { file_path: '/x' }, session_id: tpmSid }))).toEqual({ allow: true });
  });

  test('session-start は誤りにせず、何も書かずに終わる', async () => {
    const w = world({ castlist: dead });
    await expect(sessionStart(tpmWorkspace(w), startInput('startup', tpmSid))).resolves.toBeUndefined();
    await expect(sessionEnd(tpmWorkspace(w), endInput('other', tpmSid))).resolves.toBeUndefined();
    expect(w.tpm.state.list('sessions')).toEqual([]);
  });
});

describe('時計', () => {
  test('castlist の時刻と 2 秒より離れていれば、roster report incident を勧める 1 行を出す（止めない）', async () => {
    const w = world({ castlist: fake.url });
    try {
      fake.setNow('2026-11-20T12:00:05.000Z');
      const { warnings, line } = await startTpm(w.tpm);
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toMatch(/5 秒.*roster report incident/);
      expect(line).toContain('claude --model');
      fake.setNow('2026-11-20T11:59:58.500Z');
      expect((await startTpm(w.tpm)).warnings).toEqual([]);
    }
    finally {
      fake.setNow(NOW);
    }
  });
});

describe('roster start', () => {
  test('/healthz を見て、HUMAN を人のセッションとして登録する（2 度目も同じセッション）。1 行に起こした印の環境変数を付ける', async () => {
    const w = world({ castlist: fake.url });
    const got = mark();
    const { line } = await startTpm(w.tpm);
    await startTpm(w.tpm);
    const requests = got();
    expect(requests[0]).toMatchObject({ method: 'GET', path: '/healthz' });
    expect(requests[0]?.headers.host).toBe(new URL(fake.url).host);
    expect(requests[0]?.headers).not.toHaveProperty('origin');
    const posts = requests.filter(r => r.path === '/api/sessions');
    expect(posts).toHaveLength(2);
    expect(posts[0]?.body).toMatchObject({ kind: 'human', namePrefix: 'human', bindings: [{ type: 'tpm.person', value: 'human' }], sentAt: SENT_AT });
    expect(posts[0]?.body?.issuer).toBe(castlistIssuer(w.tpm.state.dir));
    expect(posts.map(p => p.status)).toEqual([201, 200]);
    for (const part of ['ROSTER_LAUNCH="$(uuidgen)"', 'ROSTER_LAUNCHED_BY=tpm.person:human', 'ROSTER_LAUNCH_MODEL=claude-opus-5-5', 'ROSTER_LAUNCH_EFFORT=medium', 'ROSTER_LAUNCH_FRESH=1']) expect(line).toContain(` ${part} `);
    expect(line).toMatch(/ claude --model claude-opus-5-5 --effort medium /);
  });

  test('$ROSTER_CASTLIST_URL は設定の castlist に勝つ', async () => {
    const w = world({ castlist: dead }, { ROSTER_CASTLIST_URL: fake.url });
    const got = mark();
    await expect(startTpm(w.tpm)).resolves.toBeDefined();
    expect(got().some(r => r.path === '/api/sessions')).toBe(true);
  });

  test('castlist の欄は 127.0.0.1 か localhost の http の URL', () => {
    expect(() => world({ castlist: 'http://example.com:8802' })).toThrow(/castlist/);
    expect(() => world({ castlist: 8802 })).toThrow(/castlist/);
  });
});

describe('名の決まり', () => {
  test('issuer は tpm. と状態の folder の名（英小文字にし、castlist の受ける形に収める）', () => {
    expect(castlistIssuer('/Users/me/.local/state/tpm/-Users-me-projects-ai')).toBe('tpm.-users-me-projects-ai');
    const long = castlistIssuer(`/s/-${'a'.repeat(100)}`);
    expect(long).toMatch(/^tpm\.[a-z0-9.-]+$/);
    expect(long.length).toBeLessThanOrEqual(64);
    expect(castlistIssuer(`/s/-${'a'.repeat(100)}b`)).not.toBe(long);
  });

  test.each<[string, RoleName, string]>([
    ['t-23zs', 'software-engineer', 't-23zs-swe'],
    ['t-23zs', 'devops-engineer', 't-23zs-devops'],
    ['roster#12', 'sustaining-engineer', 'roster-12-sus'],
    ['AI-12', 'software-engineer', 'ai-12-swe'],
    ['audit', 'auditor', 'audit-audit'],
    ['AI-12', 'staff-engineer', 'ai-12-staff'],
    ['AI-36', 'tech-lead', 'ai-36-lead'],
  ])('メンバーの名の接頭辞: %s・%s → %s', (key, role, prefix) => {
    expect(memberPrefix(key, role)).toBe(prefix);
  });

  test('接頭辞は 32 字まで', () => {
    expect(memberPrefix('a-very-long-key-name-for-the-issue-1', 'software-engineer').length).toBeLessThanOrEqual(32);
  });
});

describe('課題のメンバーが roster ask review で起こした Staff Engineer メンバー', () => {
  test('起こした者（launchedBy）は、課題のメンバーの session（TPM メンバーではない）', async () => {
    const { w } = await launched();
    const se = { ...member(w, 't-x7k2', SID), root: staffRoot() };
    await sessionStart(se, startInput('startup', SID));
    await hello(se);
    await askReview(se, { url: 'https://github.com/o/r/pull/7', wait: 0 });
    const staff = requireRole(w.tpm, 't-x7k2.staff');
    expect(staff.launch).toMatch(/^[0-9a-f-]{36}$/);
    expect(staff.launchedBy).toBe(`claude.session:${SID}`);
  });

  test('頼みは、渡したメンバーの起こしの id を持つ。Staff Engineer メンバーが落ちて起こし直すと、返っていない頼みは新しい回の id になり「Staff Engineer メンバーが見ている」（t-9tac。review-1 の指摘 4）', async () => {
    const { w } = await launched();
    const se = { ...member(w, 't-x7k2', SID), root: staffRoot() };
    await sessionStart(se, startInput('startup', SID));
    await hello(se);
    await askReview(se, { url: 'https://github.com/o/r/pull/7', wait: 0 });
    const first = requireRole(w.tpm, 't-x7k2.staff');
    expect(readReviews(w.tpm).map(r => r.launch)).toEqual([first.launch]);
    w.wire.stop(first.address ?? '');
    await askReview(se, { url: 'https://github.com/o/r/pull/8', wait: 0 });
    const second = requireRole(w.tpm, 't-x7k2.staff');
    expect(second.launch).not.toBe(first.launch);
    expect(readReviews(w.tpm).map(r => r.launch)).toEqual([second.launch, second.launch]);
    expect(reviewList(w.tpm, { key: 't-x7k2' }).slice(0, 2).map(l => l.split('  ')[2])).toEqual(['まだ（Staff Engineer メンバーが見ている）', 'まだ（Staff Engineer メンバーが見ている）']);
  });
});

describe('session-start', () => {
  test('起こされたメンバーの startup: 鍵の session を先頭に登録し、頼んだ model と effort・登場・起こした線を送り、控えを書く', async () => {
    const got = mark();
    const { w, record } = await launched();
    expect(record.launch).toMatch(/^[0-9a-f-]{36}$/);
    expect(record.launchedBy).toBe(`claude.session:${tpmSid}`);
    const tpmPost = got().find(r => r.path === '/api/sessions' && r.body?.kind === 'ai');
    expect(tpmPost?.body).toMatchObject({ namePrefix: 'project-tpm', labels: { 'tpm.project': w.project, 'tpm.launch': 'launch-tpm', 'tpm.role': 'tpm' }, bindings: [{ type: 'claude.session', value: tpmSid }], settings: { model: 'claude-opus-5-5', effort: 'medium' } });
    expect(got().find(r => r.path.startsWith('/api/links/'))?.body).toMatchObject({ type: 'launched', from: 'tpm.person:human', to: `claude.session:${tpmSid}` });

    const se = member(w, 't-x7k2', SID);
    // 自分の居場所の口が、居場所の id を持つ口（herdr の口の形）。
    const seated = withPort(se, { identity: () => ({ kind: KIND, ref: 'herdr:t-x7k2', uuid: 'main/t7' }) });
    const after = mark();
    await sessionStart(seated, startInput('startup', SID));
    const requests = writes(after());
    expect(requests.map(r => [r.method, kindOf(r), r.status])).toEqual([
      ['POST', '/api/sessions', 201],
      ['PUT', '/api/events', 201],
      ['PUT', '/api/links', 201],
    ]);
    expect(requests[0]?.body).toEqual({
      issuer: castlistIssuer(w.tpm.state.dir),
      kind: 'ai',
      namePrefix: 't-x7k2-swe',
      // tpm.boss は名簿の行の boss（振った TPM メンバーの行の Key。t-rjfm）。
      labels: { 'tpm.project': w.project, 'tpm.org': basename(w.tpm.state.dir), 'tpm.launch': record.launch, 'tpm.key': 't-x7k2', 'tpm.role': 'software-engineer', 'tpm.boss': 'tpm', 'tpm.code-mode': 'off' },
      bindings: [{ type: 'claude.session', value: SID }, { type: 'herdr.terminal.ref', value: 'herdr:t-x7k2' }, { type: 'herdr.terminal.uuid', value: 'main/t7' }],
      sentAt: SENT_AT,
      settings: { model: record.model, effort: record.effort },
      // セッションを動かす CLI（castlist 6.1.0 から。AI-82）。
      cli: 'claude',
    });
    expect(requests[1]?.body).toMatchObject({ by: `claude.session:${SID}`, type: 'entered', detail: {} });
    expect(requests[2]?.body).toMatchObject({ type: 'launched', from: `claude.session:${tpmSid}`, to: `claude.session:${SID}` });
    expect(w.tpm.state.read(`sessions/${SID}.jsonc`)).toMatchObject({ name: 't-x7k2-swe.1', launch: record.launch });
  });

  test('同じ hook が 2 度来ても、同じ id で送る（castlist は足さない）', async () => {
    const { w } = await launched();
    const se = member(w, 't-x7k2', SID);
    const first = mark();
    await sessionStart(se, startInput('startup', SID));
    const a = writes(first());
    const second = mark();
    await sessionStart(se, startInput('startup', SID));
    const b = writes(second());
    expect(b.map(r => r.path)).toEqual(a.map(r => r.path));
    expect(b.map(r => r.status)).toEqual([200, 200, 200]);
  });

  test('起こされたばかりの resume は頼んだ物を送り、再登場。2 度目の resume は頼んだ物を送らない', async () => {
    const { w } = await launched();
    const se = member(w, 't-x7k2', SID);
    const first = mark();
    await sessionStart(se, startInput('resume', SID));
    const a = writes(first());
    expect(a[0]?.body).toHaveProperty('settings');
    expect(a.find(r => r.path.startsWith('/api/events/'))?.body).toMatchObject({ type: 'reentered' });
    const second = mark();
    await sessionStart(se, startInput('resume', SID));
    const b = writes(second());
    expect(b[0]?.body).not.toHaveProperty('settings');
    const ids = [...a, ...b].filter(r => r.body?.type === 'reentered').map(r => r.path);
    expect(new Set(ids).size).toBe(2);
  });

  test('/clear: 前の session は交代、新しい session は頼んだ物なしで登録し、登場（source clear）と、同じ起こしの前の session からの継ぐ線', async () => {
    const { w } = await launched();
    const se = member(w, 't-x7k2', SID);
    await sessionStart(se, startInput('startup', SID));
    const got = mark();
    await sessionEnd(se, endInput('clear', SID));
    const se2 = member(w, 't-x7k2', SID2);
    await sessionStart(se2, startInput('clear', SID2));
    const requests = writes(got());
    expect(requests[0]?.body).toMatchObject({ by: `claude.session:${SID}`, type: 'cleared' });
    const post = requests.find(r => r.path === '/api/sessions');
    expect(post?.body).not.toHaveProperty('settings');
    expect(post?.body?.bindings).toEqual([{ type: 'claude.session', value: SID2 }]);
    expect(requests.find(r => r.path.startsWith('/api/events/') && r.body?.by === `claude.session:${SID2}`)?.body).toMatchObject({ type: 'entered', detail: { source: 'clear' } });
    expect(requests.find(r => r.path.startsWith('/api/links/'))?.body).toMatchObject({ type: 'continued', from: `claude.session:${SID}`, to: `claude.session:${SID2}` });
    expect(requests.every(r => r.status === 201)).toBe(true);
    expect(w.tpm.state.read(`sessions/${SID2}.jsonc`)).toMatchObject({ name: 't-x7k2-swe.2' });
  });

  test('fork: 分身と、同じ起こしの前の session からの継ぐ線', async () => {
    const { w } = await launched();
    await sessionStart(member(w, 't-x7k2', SID), startInput('startup', SID));
    const got = mark();
    await sessionStart(member(w, 't-x7k2', SID3), startInput('fork', SID3));
    const requests = writes(got());
    expect(requests.find(r => r.path.startsWith('/api/events/'))?.body).toMatchObject({ by: `claude.session:${SID3}`, type: 'forked' });
    expect(requests.find(r => r.path.startsWith('/api/links/'))?.body).toMatchObject({ type: 'continued', from: `claude.session:${SID}`, to: `claude.session:${SID3}` });
  });

  test('compact: 要約。hook では送らず、2 度の compact は別の id の控えにして子に渡す（送るのは子。compacted.test.ts）', async () => {
    const { w } = await launched();
    const se = member(w, 't-x7k2', SID);
    await sessionStart(se, startInput('startup', SID));
    const got = mark();
    const names: string[] = [];
    const detach = (_ctx: unknown, name: string): boolean => {
      names.push(name);
      return true;
    };
    await sessionStart(se, startInput('compact', SID), undefined, detach);
    await sessionStart(se, startInput('compact', SID), undefined, detach);
    expect(writes(got()).filter(r => r.path.startsWith('/api/events/'))).toEqual([]);
    const ids = names.map(n => se.state.read<{ id: string }>(`compactions/${n}.jsonc`)?.id);
    expect(ids).toEqual([expect.stringMatching(/-compacted-1$/), expect.stringMatching(/-compacted-2$/)]);
    expect(writes(got()).filter(r => r.path === '/api/sessions').every(r => !('settings' in (r.body ?? {})))).toBe(true);
  });
});

describe('session-end', () => {
  test.each([['clear', 'cleared', {}], ['logout', 'exited', { reason: 'logout' }], ['prompt_input_exit', 'exited', { reason: 'prompt_input_exit' }]])('%s → %s', async (reason, type, detail) => {
    const { w } = await launched();
    const se = member(w, 't-x7k2', SID);
    await sessionStart(se, startInput('startup', SID));
    const got = mark();
    await sessionEnd(se, endInput(reason, SID));
    expect(writes(got()).map(r => r.body)).toEqual([expect.objectContaining({ by: `claude.session:${SID}`, type, detail: expect.objectContaining(detail) as unknown })]);
  });
});

/** 写しの JSONL を書く（Claude Code の transcript に見立てる）。 */
function transcript(lines: unknown[]): string {
  const file = join(mkdtempSync(join(tmpdir(), 'roster-transcript-')), 'session.jsonl');
  writeFileSync(file, lines.map(l => `${JSON.stringify(l)}\n`).join(''));
  return file;
}
/** Codex CLI の会話の記録（rollout）の、turn の初めの行。 */
const turnContext = (turn: string, model: string, effort: string) => ({ timestamp: '2026-11-20T12:00:00Z', ordinal: 1, type: 'turn_context', payload: { turn_id: turn, model, effort } });
const assistant = (model: string) => ({ type: 'assistant', message: { model, role: 'assistant', content: [{ type: 'text', text: 'x' }] } });
const user = { type: 'user', message: { role: 'user', content: 'x' } };

describe('guard と castlist', () => {
  test('登録した session: effort と、写しの最後の model（<synthetic> は飛ばす）を見た物として送る。変わらなければ送らない', async () => {
    const { w } = await launched();
    const se = member(w, 't-x7k2', SID);
    await sessionStart(se, startInput('startup', SID));
    const path = transcript([user, assistant('claude-opus-5-5'), user, assistant('<synthetic>')]);
    const got = mark();
    expect(await guard(se, bashInput(SID, { transcript_path: path, effort: { level: 'high' } }))).toEqual({ allow: true });
    expect(await guard(se, bashInput(SID, { transcript_path: path, effort: { level: 'high' } }))).toEqual({ allow: true });
    let puts = writes(got());
    expect(puts.map(r => [r.method, kindOf(r)])).toEqual([['PUT', '/api/settings']]);
    expect(puts[0]?.body).toMatchObject({ by: `claude.session:${SID}`, model: 'claude-opus-5-5', effort: 'high', source: 'observed', sentAt: SENT_AT });
    // effort を替えた
    expect(await guard(se, bashInput(SID, { transcript_path: path, effort: { level: 'low' } }))).toEqual({ allow: true });
    // model を替えた
    appendFileSync(path, `${JSON.stringify(assistant('claude-fable-5-2'))}\n${JSON.stringify(assistant('<synthetic>'))}\n`);
    expect(await guard(se, bashInput(SID, { transcript_path: path, effort: { level: 'low' } }))).toEqual({ allow: true });
    puts = writes(got());
    expect(puts.map(r => [r.body?.model, r.body?.effort])).toEqual([['claude-opus-5-5', 'high'], ['claude-opus-5-5', 'low'], ['claude-fable-5-2', 'low']]);
    expect(new Set(puts.map(r => r.path)).size).toBe(3);
  });

  test('写しから model を読めなければ、session に 1 度だけ model 不明を送り、Bash は通す', async () => {
    const { w } = await launched();
    const se = member(w, 't-x7k2', SID);
    await sessionStart(se, startInput('startup', SID));
    const path = transcript([user, { type: 'assistant', message: { role: 'assistant', content: [] } }, { type: 'assistant', msg: { model: 'claude-opus-5-5' } }]);
    const got = mark();
    expect(await guard(se, bashInput(SID, { transcript_path: path, effort: { level: 'high' } }))).toEqual({ allow: true });
    expect(await guard(se, bashInput(SID, { transcript_path: path, effort: { level: 'high' } }))).toEqual({ allow: true });
    const events = writes(got()).filter(r => r.path.startsWith('/api/events/'));
    expect(events.map(r => r.body?.type)).toEqual(['model_unreadable']);
  });

  test('まだ登録していない session は、guard が登録してから通す', async () => {
    const { w } = await launched();
    const se = member(w, 't-x7k2', SID);
    const got = mark();
    expect(await guard(se, bashInput(SID))).toEqual({ allow: true });
    expect(writes(got()).find(r => r.path === '/api/sessions')?.body?.bindings).toEqual([{ type: 'claude.session', value: SID }]);
    expect(w.tpm.state.read(`sessions/${SID}.jsonc`)).toMatchObject({ name: 't-x7k2-swe.1' });
  });

  test('送る物がある時に castlist が止まっていれば、1 行を添えて止める', async () => {
    const { w } = await launched();
    const se = member(w, 't-x7k2', SID);
    await sessionStart(se, startInput('startup', SID));
    const path = transcript([user, assistant('claude-opus-5-5')]);
    expect(await guard(se, bashInput(SID, { transcript_path: path, effort: { level: 'high' } }))).toEqual({ allow: true });
    const down = withEnv(se, { ROSTER_CASTLIST_URL: dead });
    // 送る物が無ければ、castlist に聞かずに通す
    expect(await guard(down, bashInput(SID, { transcript_path: path, effort: { level: 'high' } }))).toEqual({ allow: true });
    const verdict = await guard(down, bashInput(SID, { transcript_path: path, effort: { level: 'max' } }));
    expect(verdict.allow).toBe(false);
    expect(verdict.allow ? '' : verdict.reason).toMatch(/^cd \S+ && \S+\/cli\/bin\/roster setup$/m);
  });
});

describe('hello と castlist', () => {
  test('メンバーの hello: セッションの名の行を出し、名乗りを送る（登録が無ければ先に登録する）', async () => {
    const { w } = await launched();
    const se = member(w, 't-x7k2', SID);
    const got = mark();
    const lines = await hello(se);
    expect(lines).toContain('セッション: t-x7k2-swe.1');
    const requests = writes(got());
    expect(requests[0]?.path).toBe('/api/sessions');
    expect(requests.find(r => r.body?.type === 'reported_in')?.body).toMatchObject({ by: `claude.session:${SID}` });
  });

  test('Codex CLI のメンバーの hello: 会話の id は CODEX_THREAD_ID から読み、種類 codex.session で登録して名乗る。鍵からも同じ id を引ける（AI-82）', async () => {
    const { w } = await launched();
    const se = member(w, 't-x7k2', SID, { CLAUDE_CODE_SESSION_ID: undefined, CODEX_THREAD_ID: SID2 });
    const got = mark();
    const lines = await hello(se);
    expect(lines).toContain('セッション: t-x7k2-swe.1');
    const requests = writes(got());
    expect(requests[0]?.body).toMatchObject({ bindings: [{ type: 'codex.session', value: SID2 }] });
    expect(requests.find(r => r.body?.type === 'entered')?.body).toMatchObject({ by: `codex.session:${SID2}` });
    expect(requests.find(r => r.body?.type === 'launched')?.body).toMatchObject({ from: `claude.session:${tpmSid}`, to: `codex.session:${SID2}` });
    expect(requests.find(r => r.body?.type === 'reported_in')?.body).toMatchObject({ by: `codex.session:${SID2}` });
    const record = readSession(se, SID2);
    expect(record?.cli).toBe('codex');
    expect(await keySession(se, fake.url, record?.id ?? '')).toEqual({ kind: 'found', ref: `codex.session:${SID2}` });
    // 控えた CLI は、会話の id の変数を持たない hook（入力の session_id だけ）からの出来事にも使う。
    const hook = member(w, 't-x7k2', SID, { CLAUDE_CODE_SESSION_ID: undefined });
    const after = mark();
    await sessionEnd(hook, endInput('other', SID2));
    expect(writes(after()).find(r => r.body?.type === 'exited')?.body).toMatchObject({ by: `codex.session:${SID2}` });
    // Claude Code の控えには cli を書かない（今までの控えと同じ形）。
    expect(readSession(se, tpmSid)).not.toHaveProperty('cli');
  });

  test('Codex CLI の hook が hello より先に来ても、初めの登録が codex.session になる（hook は会話の id の変数を持たないので、命令の --cli codex で名指す。AI-82）', async () => {
    const { w } = await launched();
    // hook の環境: 会話の id の変数は無い（入力の session_id だけ）。
    const hook = member(w, 't-x7k2', SID, { CLAUDE_CODE_SESSION_ID: undefined });
    const got = mark();
    await sessionStart(hook, startInput('startup', SID2), 'codex');
    expect(writes(got()).find(r => r.path === '/api/sessions')?.body).toMatchObject({ bindings: [{ type: 'codex.session', value: SID2 }] });
    expect(readSession(hook, SID2)).toMatchObject({ cli: 'codex' });
    // Codex CLI の会話の記録（rollout）の path も控える（トークンの数の取り込みが読む）。
    expect(readSession(hook, SID2)).toHaveProperty('transcript');
    // 続く guard・hello も、同じ鍵（codex.session）で送る。会話は 2 つの鍵に割れない。
    const later = mark();
    expect(await guard(hook, bashInput(SID2), 'codex')).toEqual({ allow: true });
    const se = member(w, 't-x7k2', SID, { CLAUDE_CODE_SESSION_ID: undefined, CODEX_THREAD_ID: SID2 });
    await hello(se);
    const sent = writes(later());
    expect(sent.filter(r => r.path === '/api/sessions')).toEqual([]);
    expect(sent.find(r => r.body?.type === 'reported_in')?.body).toMatchObject({ by: `codex.session:${SID2}` });
    expect(JSON.stringify(sent)).not.toContain(`claude.session:${SID2}`);
  });

  test('Codex CLI の guard だけが先に来た時も、初めの登録が codex.session になる', async () => {
    const { w } = await launched();
    const hook = member(w, 't-x7k2', SID, { CLAUDE_CODE_SESSION_ID: undefined });
    const got = mark();
    expect(await guard(hook, bashInput(SID3), 'codex')).toEqual({ allow: true });
    expect(writes(got()).find(r => r.path === '/api/sessions')?.body).toMatchObject({ bindings: [{ type: 'codex.session', value: SID3 }] });
  });

  test('Codex CLI の guard: 会話の記録（rollout）の今の turn の model と effort を見た物として送る。変わらなければ送らず、会話の中で替われば次の番号で送る（AI-82）', async () => {
    const { w } = await launched();
    const hook = member(w, 't-x7k2', SID, { CLAUDE_CODE_SESSION_ID: undefined });
    const path = transcript([turnContext('turn-1', 'gpt-x', 'high')]);
    await sessionStart(hook, startInput('startup', SID2, { transcript_path: path }), 'codex');
    const got = mark();
    // 初めの turn の初めの命令で送る（うその model 不明を出さない）。
    expect(await guard(hook, bashInput(SID2, { transcript_path: path, turn_id: 'turn-1' }), 'codex')).toEqual({ allow: true });
    expect(await guard(hook, bashInput(SID2, { transcript_path: path, turn_id: 'turn-1' }), 'codex')).toEqual({ allow: true });
    let sent = writes(got());
    expect(sent.map(r => [r.method, kindOf(r)])).toEqual([['PUT', '/api/settings']]);
    expect(sent[0]?.body).toMatchObject({ by: `codex.session:${SID2}`, model: 'gpt-x', effort: 'high', source: 'observed', sentAt: SENT_AT });
    // 次の turn の行がまだ無い（記録の最後は前の turn）: 前の組を今の物として送らず、model 不明も出さない。
    expect(await guard(hook, bashInput(SID2, { transcript_path: path, turn_id: 'turn-2' }), 'codex')).toEqual({ allow: true });
    expect(writes(got())).toHaveLength(1);
    // 同じ model と effort の turn では、行を足さない。
    appendFileSync(path, `${JSON.stringify(turnContext('turn-2', 'gpt-x', 'high'))}\n`);
    expect(await guard(hook, bashInput(SID2, { transcript_path: path, turn_id: 'turn-2' }), 'codex')).toEqual({ allow: true });
    expect(writes(got())).toHaveLength(1);
    // 会話の中で effort を替えた・model を替えた。
    appendFileSync(path, `${JSON.stringify(turnContext('turn-3', 'gpt-x', 'low'))}\n`);
    expect(await guard(hook, bashInput(SID2, { transcript_path: path, turn_id: 'turn-3' }), 'codex')).toEqual({ allow: true });
    appendFileSync(path, `${JSON.stringify(turnContext('turn-4', 'gpt-y', 'low'))}\n`);
    expect(await guard(hook, bashInput(SID2, { transcript_path: path, turn_id: 'turn-4' }), 'codex')).toEqual({ allow: true });
    sent = writes(got());
    expect(sent.map(r => [kindOf(r), r.body?.model, r.body?.effort])).toEqual([['/api/settings', 'gpt-x', 'high'], ['/api/settings', 'gpt-x', 'low'], ['/api/settings', 'gpt-y', 'low']]);
    expect(sent.map(r => r.path.split('-').at(-1))).toEqual(['1', '2', '3']);
    expect(readSession(hook, SID2)).toMatchObject({ observed: { model: 'gpt-y', effort: 'low' }, transcript: path });
  });

  test('Codex CLI の guard: 会話の記録から読めなければ、session に 1 度だけ model 不明を訳つきで送る（初めから読めない時も、送れた後に読めなくなった時も）。次に読めれば、また送る', async () => {
    const { w } = await launched();
    const hook = member(w, 't-x7k2', SID, { CLAUDE_CODE_SESSION_ID: undefined });
    // 初めから読めない: 会話の記録が無い（hook の入力の path に file が無く、置き場も分からない）。
    const got = mark();
    expect(await guard(hook, bashInput(SID3), 'codex')).toEqual({ allow: true });
    expect(await guard(hook, bashInput(SID3), 'codex')).toEqual({ allow: true });
    expect(writes(got()).filter(r => r.path.startsWith('/api/events/') && r.body?.type === 'model_unreadable').map(r => r.body?.detail)).toEqual([{ reason: 'no-rollout' }]);
    expect(writes(got()).filter(r => r.path.startsWith('/api/settings/'))).toEqual([]);
    // 送れた後に読めなくなる（turn の初めの行の形が変わった）。
    const path = transcript([turnContext('turn-1', 'gpt-x', 'high')]);
    await sessionStart(hook, startInput('startup', SID2, { transcript_path: path }), 'codex');
    const later = mark();
    expect(await guard(hook, bashInput(SID2, { transcript_path: path, turn_id: 'turn-1' }), 'codex')).toEqual({ allow: true });
    appendFileSync(path, `${JSON.stringify({ type: 'turn_context', payload: { turn_id: 'turn-2', model: 'gpt-x', reasoning: { effort: 'low' } } })}\n`);
    expect(await guard(hook, bashInput(SID2, { transcript_path: path, turn_id: 'turn-2' }), 'codex')).toEqual({ allow: true });
    expect(await guard(hook, bashInput(SID2, { transcript_path: path, turn_id: 'turn-2' }), 'codex')).toEqual({ allow: true });
    // 次に読めれば、見た物を送る。
    appendFileSync(path, `${JSON.stringify(turnContext('turn-3', 'gpt-x', 'low'))}\n`);
    expect(await guard(hook, bashInput(SID2, { transcript_path: path, turn_id: 'turn-3' }), 'codex')).toEqual({ allow: true });
    expect(writes(later()).map(r => [kindOf(r), r.body?.type ?? r.body?.effort, (r.body?.detail as { reason?: string } | undefined)?.reason])).toEqual([
      ['/api/settings', 'high', undefined],
      ['/api/events', 'model_unreadable', 'no-effort'],
      ['/api/settings', 'low', undefined],
    ]);
  });

  test('Codex CLI の guard: 同じ turn の 2 度目の命令でも、記録の turn の id が hook の入力と合わなければ、id の作りが変わったとみなして model 不明（turn-mismatch）を 1 度送る。見た物は送らない', async () => {
    const { w } = await launched();
    const hook = member(w, 't-x7k2', SID, { CLAUDE_CODE_SESSION_ID: undefined });
    const path = transcript([turnContext('rollout-turn-1', 'gpt-x', 'high')]);
    await sessionStart(hook, startInput('startup', SID2, { transcript_path: path }), 'codex');
    const got = mark();
    // 1 度目は「まだ書かれていない」とみなす。
    expect(await guard(hook, bashInput(SID2, { transcript_path: path, turn_id: 'hook-turn-1' }), 'codex')).toEqual({ allow: true });
    expect(writes(got())).toEqual([]);
    expect(await guard(hook, bashInput(SID2, { transcript_path: path, turn_id: 'hook-turn-1' }), 'codex')).toEqual({ allow: true });
    // 次の turn でも合わない: model 不明は session に 1 度だけ。
    appendFileSync(path, `${JSON.stringify(turnContext('rollout-turn-2', 'gpt-x', 'high'))}\n`);
    expect(await guard(hook, bashInput(SID2, { transcript_path: path, turn_id: 'hook-turn-2' }), 'codex')).toEqual({ allow: true });
    expect(await guard(hook, bashInput(SID2, { transcript_path: path, turn_id: 'hook-turn-2' }), 'codex')).toEqual({ allow: true });
    expect(writes(got()).map(r => [kindOf(r), r.body?.type, r.body?.detail])).toEqual([['/api/events', 'model_unreadable', { reason: 'turn-mismatch' }]]);
  });

  test('Codex CLI で動かす行のメンバーは、guard の hook が動いた印の在る会話からだけ名乗れる（AI-82）', async () => {
    const { w } = await launched();
    const record = requireRole(w.tpm, 't-x7k2');
    writeRole(w.tpm, { ...record, cli: 'codex' });
    const se = member(w, 't-x7k2', SID, { CLAUDE_CODE_SESSION_ID: undefined, CODEX_THREAD_ID: SID2 });
    await expect(hello(se)).rejects.toThrow(/guard の hook が動いた印が、この会話にありません。名乗っていません/);
    // Claude Code の会話から打っても名乗れない。
    await expect(hello(member(w, 't-x7k2', SID))).rejects.toThrow(/名乗っていません/);
    // guard の hook（--cli codex）が動けば、印が付いて名乗れる。
    const hook = member(w, 't-x7k2', SID, { CLAUDE_CODE_SESSION_ID: undefined });
    expect(await guard(hook, bashInput(SID2), 'codex')).toEqual({ allow: true });
    expect(await hello(se)).toContain('セッション: t-x7k2-swe.1');
    // 状態の model は、名簿の Claude Code の model でなく、Codex CLI で動いている事を出す。
    expect(w.wire.status(requireRole(w.tpm, 't-x7k2').address ?? '')?.model).toBe('Codex CLI · 置き場の既定の model');
  });

  test('TPM メンバーの hello もセッションの名を出す', async () => {
    const { tpm } = await launched();
    expect(await hello(tpm)).toContain('セッション: project-tpm.1');
  });
});

describe('close と castlist', () => {
  test('その起こしのセッションのうち、まだ居る物にだけ幕引きを送る', async () => {
    const { w, tpm } = await launched();
    const se = member(w, 't-x7k2', SID);
    await sessionStart(se, startInput('startup', SID));
    await sessionEnd(se, endInput('clear', SID));
    await sessionStart(member(w, 't-x7k2', SID2), startInput('clear', SID2));
    const got = mark();
    await close(tpm, 't-x7k2');
    expect(writes(got()).map(r => r.body)).toEqual([expect.objectContaining({ type: 'closed', by: `claude.session:${SID2}` })]);
  });
});

describe('model の別名を断る', () => {
  test('config.jsonc のメンバーの欄', async () => {
    const w = world({ 'software-engineer': { model: 'opus' } });
    await expect(assign(w.tpm, 't-x7k2', SE)).rejects.toThrow(/config\.jsonc.*software-engineer.*opus/);
  });

  test('--model の旗', async () => {
    const w = world();
    await expect(assign(w.tpm, 't-x7k2', { ...SE, model: 'sonnet' })).rejects.toThrow(/--model.*sonnet/);
    await expect(hello(w.tpm, { model: 'haiku' })).rejects.toThrow(/--model.*haiku/);
  });

  test('$ROSTER_MODEL', async () => {
    expect(() => resolveSettings('software-engineer', { env: { ROSTER_MODEL: 'opus[1m]' } })).toThrow(/\$ROSTER_MODEL.*opus\[1m\]/);
    const w = world({}, { ROSTER_MODEL: 'opus' });
    await expect(startTpm(w.tpm)).rejects.toThrow(/\$ROSTER_MODEL/);
  });

  test('claude- で始まる id は通す', () => {
    expect(resolveSettings('software-engineer', { flags: { model: 'claude-sonnet-5-5' }, env: {} }).model).toBe('claude-sonnet-5-5');
  });
});

describe('hook の settings', () => {
  const hooks = (role?: RoleName) => (JSON.parse(guardSettings('/r/cli/bin/roster', role)) as { hooks: Record<string, { matcher?: string, hooks: { command: string }[] }[]> }).hooks;

  test.each<[string, RoleName | undefined]>([['TPM メンバー', undefined], ['メンバー', 'software-engineer'], ['Auditor', 'auditor']])('%s: session の始まりと終わりに roster castlist を呼ぶ', (_label, role) => {
    const h = hooks(role);
    expect(h.SessionStart?.flatMap(g => g.hooks.map(x => x.command))).toContain('/r/cli/bin/roster castlist session-start');
    expect(h.SessionEnd?.flatMap(g => g.hooks.map(x => x.command))).toContain('/r/cli/bin/roster castlist session-end');
    expect(h.PreToolUse?.[0]?.hooks.map(x => x.command)).toEqual(['/r/cli/bin/roster guard']);
  });

  test.each<[string, RoleName | undefined, string[]]>([
    ['TPM メンバー', undefined, ['/r/cli/bin/roster mail claim --keep || true', '/r/cli/bin/roster mail wait', '/r/cli/bin/roster reply-language check || true']],
    ['Software Engineer メンバー', 'software-engineer', ['/r/cli/bin/roster mail claim --keep || true', '/r/cli/bin/roster mail wait', '/r/cli/bin/roster reads sync || true']],
    ['Staff Engineer メンバー', 'staff-engineer', ['/r/cli/bin/roster mail claim --keep || true', '/r/cli/bin/roster mail wait', '/r/cli/bin/roster reads sync || true']],
    ['Auditor', 'auditor', ['/r/cli/bin/roster mail claim --keep || true', '/r/cli/bin/roster mail wait', '/r/cli/bin/roster reads sync || true']],
  ])('%s: 手を止める時の hook（返事の言葉を数えるのは TPM メンバーだけ）', (_label, role, commands) => {
    expect(hooks(role).Stop?.flatMap(g => g.hooks.map(x => x.command))).toEqual(commands);
  });

  test('Auditor は、始まりに roster audit fresh も呼ぶ', () => {
    expect(hooks('auditor').SessionStart?.filter(g => g.matcher === undefined).flatMap(g => g.hooks.map(x => x.command))).toEqual(['/r/cli/bin/roster audit fresh', '/r/cli/bin/roster castlist session-start', '/r/cli/bin/roster mail claim', '/r/cli/bin/roster mail wait']);
  });

  // 圧縮の後に読み直す物を出す hook は、matcher compact の別の項（matcher の無い項は替えない。t-ytmq の plan-6 の PR 2）。
  test.each<[string, RoleName | undefined]>([['TPM メンバー', undefined], ['Software Engineer メンバー', 'software-engineer'], ['Staff Engineer メンバー', 'staff-engineer'], ['Auditor', 'auditor']])('%s: 圧縮の時だけ roster after-compact を呼ぶ', (_label, role) => {
    const start = hooks(role).SessionStart ?? [];
    expect(start.filter(g => g.matcher === 'compact').map(g => g.hooks.map(x => x.command))).toEqual([['/r/cli/bin/roster after-compact']]);
    expect(start.filter(g => g.matcher === undefined).flatMap(g => g.hooks.map(x => x.command))).not.toContain('/r/cli/bin/roster after-compact');
  });
});

describe('roster castlist の命令（hook が bin/roster を動かす）', () => {
  /** 試験を流すメンバーの居場所の ROSTER_* と Claude Code の変数を抜いた環境で、folder の中で roster を動かす。 */
  const run = (dir: string, args: string[], input: string) => {
    const env: NodeJS.ProcessEnv = { PATH: process.env.PATH, HOME: process.env.HOME, XDG_STATE_HOME: join(dir, 'state') };
    return spawnSync(join(import.meta.dirname, '..', 'bin', 'roster'), args, { cwd: dir, env, input, encoding: 'utf8' });
  };
  const folder = (config: Record<string, unknown>): string => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'roster-castlist-cli-')));
    mkdirSync(join(dir, '.claude', 'roles'), { recursive: true });
    writeFileSync(join(dir, '.claude', 'roles', 'config.jsonc'), JSON.stringify({ transport: 'file', ...config }));
    return dir;
  };

  test.each([['設定が無い', false], ['castlist が止まっている', true]] as const)('%s時も、session-start と session-end は何も出さずに 0 で終わる', (_label, configured) => {
    const dir = folder(configured ? { castlist: dead } : {});
    for (const [command, input] of [['session-start', startInput('startup', SID)], ['session-end', endInput('other', SID)]] as const) {
      const r = run(dir, ['castlist', command], input);
      expect(r.status).toBe(0);
      expect(r.stdout).toBe('');
    }
  });

  test('読めない標準入力でも 0 で終わる', () => {
    expect(run(folder({ castlist: dead }), ['castlist', 'session-start'], 'not json').status).toBe(0);
  });
});

describe('メンバーを起こす環境変数', () => {
  test('名簿に起こしの印があれば、起こしの id・起こした者・頼んだ model と effort・起こしたばかりの印を渡す', async () => {
    const { record } = await launched();
    const env = roleEnv(record, '/p', '/s', '/r', { PATH: '/usr/bin' });
    expect(env).toMatchObject({
      ROSTER_LAUNCH: record.launch,
      ROSTER_LAUNCHED_BY: `claude.session:${tpmSid}`,
      ROSTER_LAUNCH_MODEL: record.model,
      ROSTER_LAUNCH_EFFORT: record.effort,
      ROSTER_LAUNCH_FRESH: '1',
    });
  });

  test('印が無ければ、受け継いだ起こしの環境変数（TPM メンバーの物）を渡さない', async () => {
    const w = world();
    await assign(w.tpm, 't-x7k2', SE);
    const names = ['LAUNCH', 'LAUNCHED_BY', 'LAUNCH_MODEL', 'LAUNCH_EFFORT', 'LAUNCH_FRESH'];
    const inherited = { PATH: '/usr/bin', ...Object.fromEntries(names.map(n => [`ROSTER_${n}`, 'x'])) };
    const env = roleEnv(requireRole(w.tpm, 't-x7k2'), '/p', '/s', '/r', inherited);
    for (const name of names) expect(env).not.toHaveProperty(`ROSTER_${name}`);
  });

  test('roster audit start の起こした者は HUMAN', async () => {
    const w = world({ castlist: fake.url });
    await startTpm(w.tpm);
    await auditStart(w.tpm, { wait: 0 });
    expect(requireRole(w.tpm, 'audit')).toMatchObject({ launchedBy: 'tpm.person:human' });
  });

  test('roster audit start は、roster start より先に打っても、起こす前に HUMAN を登録する（鍵を替えた後の初回。local-78）', async () => {
    const w = world({ castlist: fake.url });
    const got = mark();
    await auditStart(w.tpm, { wait: 0 });
    const posts = got().filter(r => r.method === 'POST' && r.path === '/api/sessions');
    expect(posts[0]?.body).toMatchObject({ kind: 'human', namePrefix: 'human', bindings: [{ type: 'tpm.person', value: 'human' }] });
    expect(requireRole(w.tpm, 'audit')).toMatchObject({ launchedBy: 'tpm.person:human' });
  });
});

describe('落ちた session の突き合わせ（推しの幕引き）', () => {
  /** 居場所の id を持つ口の中の周り: 自分の居場所（ref と uuid）と、道具の居場所の一覧（uuid → ref）。一覧が誤りなら workspaces は throw する。 */
  function inPlace(ctx: Context, me: { ref: string, uuid: string }, workspaces: () => Record<string, string>): Context {
    const workspacesById = () => new Map(Object.entries(workspaces()).map(([uuid, ref]) => [uuid, { address: ref, title: '' }]));
    return withPort(ctx, { workspacesById, identity: () => ({ kind: KIND, ...me }) });
  }

  const tpmAt = { ref: 'herdr:t1', uuid: 'U-TPM' };
  const SE_AT = { ref: 'herdr:t2', uuid: 'U-SE' };
  const inferredCloses = (requests: CastlistSeen[]) => writes(requests).filter(r => r.body?.type === 'closed' && (r.body.detail as { inferred?: unknown } | undefined)?.inferred === true);

  /** メンバー 1 人（SID）が SE_AT で登場した世界。workspaces は TPM メンバーが見る道具の一覧（試験の中で替える）。 */
  async function world2(): Promise<{ w: World, se: Context, tpmIn: (workspaces: Record<string, string>, me?: { ref: string, uuid: string }) => Context }> {
    const { w, tpm } = await launched();
    const se = inPlace(member(w, 't-x7k2', SID), SE_AT, () => ({ [tpmAt.uuid]: tpmAt.ref, [SE_AT.uuid]: SE_AT.ref }));
    await sessionStart(se, startInput('startup', SID));
    const tpmIn = (workspaces: Record<string, string>, me = tpmAt): Context => inPlace(tpm, me, () => workspaces);
    return { w, se, tpmIn };
  }

  test('登録で、控えに居場所（種類・ref・uuid）を書く', async () => {
    const { w } = await world2();
    expect(readSession(w.tpm, SID)?.workspace).toEqual({ kind: KIND, ...SE_AT });
  });

  test('別の種類の居場所に登録した session は、この口の一覧に載らないので見ない（消えたと推さない）。種類の無い前のバージョンの控え（外した道具の居場所）も見ない', async () => {
    const { w, tpmIn } = await world2();
    const record = readSession(w.tpm, SID)!;
    // 別の道具の居場所: 一覧に uuid が無くても、幕引きを送らない。
    w.tpm.state.write(`sessions/${SID}.jsonc`, { ...record, workspace: { ...SE_AT, kind: 'other.pane' } });
    const got = mark();
    await roles(tpmIn({ [tpmAt.uuid]: tpmAt.ref }));
    expect(inferredCloses(got())).toEqual([]);
    expect(readSession(w.tpm, SID)).toMatchObject({ present: true });
    // 前のバージョンの控え（種類が無い。外した道具 cmux の居場所）: どの口の一覧にも載らないので、見ない。
    w.tpm.state.write(`sessions/${SID}.jsonc`, { ...record, workspace: SE_AT });
    const after = mark();
    await roles(tpmIn({ [tpmAt.uuid]: tpmAt.ref }));
    expect(inferredCloses(after())).toEqual([]);
    // 同じ種類の居場所なら、一覧に無ければ消えたと推す。
    w.tpm.state.write(`sessions/${SID}.jsonc`, { ...record, workspace: { ...SE_AT, kind: KIND } });
    const last = mark();
    await roles(tpmIn({ [tpmAt.uuid]: tpmAt.ref }));
    expect(inferredCloses(last()).map(r => r.body)).toEqual([expect.objectContaining({ detail: { inferred: true, reason: 'workspace_gone' } })]);
  });

  test('herdr の居場所は、core（HC_SESSION）と番号の組で突き合わせる。ほかの core の terminal は、一覧に無くても消えたと推さない', async () => {
    const { w, tpm } = await launched();
    const record = readSession(w.tpm, SID) ?? (await sessionStart(member(w, 't-x7k2', SID), startInput('startup', SID)), readSession(w.tpm, SID)!);
    const me = { kind: 'herdr.terminal', ref: 'herdr:desk', uuid: 'main/t1' };
    // 突き合わせは周りごとに 1 度なので、命令ごとに新しい周りを作る。
    const inHerdr = (): Context => withPort(tpm, {
      workspacesById: () => new Map([[me.uuid, { address: me.ref, title: 'tpm' }]]),
      identity: () => me,
      sees: uuid => uuid.startsWith('main/'),
    });
    // ほかの core（試しの session）で動くメンバー: この core の一覧には載らないが、幕引きを送らない。
    w.tpm.state.write(`sessions/${SID}.jsonc`, { ...record, workspace: { kind: 'herdr.terminal', ref: 'herdr:t-x7k2', uuid: 'try/t5' } });
    const got = mark();
    await roles(inHerdr());
    expect(inferredCloses(got())).toEqual([]);
    expect(readSession(w.tpm, SID)).toMatchObject({ present: true });
    // 同じ core の terminal が一覧から消えていれば、落ちたと推す。
    w.tpm.state.write(`sessions/${SID}.jsonc`, { ...record, workspace: { kind: 'herdr.terminal', ref: 'herdr:t-x7k2', uuid: 'main/t5' } });
    const after = mark();
    await roles(inHerdr());
    expect(inferredCloses(after()).map(r => r.body)).toEqual([expect.objectContaining({ detail: { inferred: true, reason: 'workspace_gone' } })]);
  });

  test('自分の居場所の口は、控えた宛先の頭で選ぶ（設定の連携の名では決めない）。宛先が無ければ起こす口、頭の口が無ければ無し', async () => {
    // 名乗る前の TPM メンバー: 宛先がまだ無いので、新しい居場所を起こす口。
    const fresh = world();
    expect(ownPort(fresh.tpm)).toBe(fresh.tpm.ports.launch);
    const { w } = await launched();
    const se = member(w, 't-x7k2', SID);
    expect(requireRole(w.tpm, 't-x7k2').address).toMatch(/^file:/);
    expect(ownPort(se)).toBe(se.ports.of('file:'));
    // herdr の口の居場所のメンバー（設定の連携が file のままでも、口は宛先の頭で herdr になる）。
    writeRole(w.tpm, { ...requireRole(w.tpm, 't-x7k2'), address: 'herdr:t-x7k2' });
    expect(ownPort(se)?.runtime).toBeInstanceOf(HerdrTransport);
    // 外した道具（cmux）の頭: 口が無い（居場所の id を足さず、突き合わせもしない）。
    writeRole(w.tpm, { ...requireRole(w.tpm, 't-x7k2'), address: 'workspace:3' });
    expect(ownPort(se)).toBeUndefined();
    const got = mark();
    await sessionStart(se, startInput('startup', SID));
    expect(got().find(r => r.path === '/api/sessions' && r.body?.namePrefix === 't-x7k2-swe')?.body).toMatchObject({ bindings: [{ type: 'claude.session', value: SID }] });
    expect(await sweep(se)).toEqual([]);
  });

  test('居場所の uuid が一覧に無い「居る」session に、推しの幕引き（workspace_gone）を番号つきの id で送り、控えを居ないにする', async () => {
    const { w, tpmIn } = await world2();
    const got = mark();
    const lines = await roles(tpmIn({ [tpmAt.uuid]: tpmAt.ref }));
    const closes = inferredCloses(got());
    expect(closes.map(r => r.body)).toEqual([expect.objectContaining({ by: `claude.session:${SID}`, type: 'closed', detail: { inferred: true, reason: 'workspace_gone' } })]);
    expect(closes[0]?.path).toMatch(new RegExp(`-${SID}-closed-1$`));
    expect(readSession(w.tpm, SID)).toMatchObject({ present: false, endedBy: 'inferred' });
    expect(lines.join('\n')).toContain('t-x7k2-swe.1');
    // 2 度目は何も送らない。
    const again = mark();
    await roles(tpmIn({ [tpmAt.uuid]: tpmAt.ref }));
    expect(inferredCloses(again())).toEqual([]);
  });

  test('uuid が残り ref が替わり、今の組に後から別の session が登録していれば、古い方に推しの幕引き（superseded）', async () => {
    const { w, tpmIn } = await world2();
    const restored = { ref: 'herdr:t12', uuid: SE_AT.uuid };
    await sessionStart(inPlace(member(w, 't-x7k2', SID2), restored, () => ({})), startInput('startup', SID2));
    const got = mark();
    await roles(tpmIn({ 'U-TPM2': 'herdr:t11', [SE_AT.uuid]: restored.ref }, { ref: 'herdr:t11', uuid: 'U-TPM2' }));
    expect(inferredCloses(got()).map(r => r.body)).toEqual([expect.objectContaining({ by: `claude.session:${SID}`, detail: { inferred: true, reason: 'superseded' } })]);
    expect(readSession(w.tpm, SID2)?.present).toBe(true);
  });

  test('自分（TPM メンバー）が、復元された居場所に後から入ったのでも superseded', async () => {
    const { tpmIn } = await world2();
    const got = mark();
    await roles(tpmIn({ [SE_AT.uuid]: 'herdr:t11' }, { ref: 'herdr:t11', uuid: SE_AT.uuid }));
    expect(inferredCloses(got()).map(r => r.body)).toEqual([expect.objectContaining({ by: `claude.session:${SID}`, detail: { inferred: true, reason: 'superseded' } })]);
  });

  test('uuid が残り ref が替わっただけ（道具が session を続けたかもしれない）なら、送らない', async () => {
    const { w, tpmIn } = await world2();
    const got = mark();
    await roles(tpmIn({ 'U-TPM2': 'herdr:t11', [SE_AT.uuid]: 'herdr:t12' }, { ref: 'herdr:t11', uuid: 'U-TPM2' }));
    expect(inferredCloses(got())).toEqual([]);
    expect(readSession(w.tpm, SID)?.present).toBe(true);
  });

  test('自分と関わらない組（ref も同じ）に 2 つ居ても、後先を決められないので送らない', async () => {
    const { w, tpmIn } = await world2();
    await sessionStart(inPlace(member(w, 't-x7k2', SID2), SE_AT, () => ({})), startInput('startup', SID2));
    const got = mark();
    await roles(tpmIn({ [tpmAt.uuid]: tpmAt.ref, [SE_AT.uuid]: SE_AT.ref }));
    expect(inferredCloses(got())).toEqual([]);
  });

  test('再起動で道具が居場所を同じ uuid と ref で戻し、同じ組に後から名乗った自分が居れば、前の session に推しの幕引き（superseded）', async () => {
    // 前の session（SID）は再起動で落ち、終わりを送れずに「居る」のまま。道具は居場所を同じ名（SE_AT）で戻し、そこで次の session（SID2）が始まった。
    const { w } = await world2();
    const list = () => ({ [tpmAt.uuid]: tpmAt.ref, [SE_AT.uuid]: SE_AT.ref });
    await sessionStart(inPlace(member(w, 't-x7k2', SID2), SE_AT, list), startInput('startup', SID2));
    expect(readSession(w.tpm, SID)?.workspace).toEqual(readSession(w.tpm, SID2)?.workspace);
    const got = mark();
    const lines = await hello(inPlace(member(w, 't-x7k2', SID2), SE_AT, list));
    expect(inferredCloses(got()).map(r => r.body)).toEqual([expect.objectContaining({ by: `claude.session:${SID}`, detail: { inferred: true, reason: 'superseded' } })]);
    expect(readSession(w.tpm, SID)).toMatchObject({ present: false, endedBy: 'inferred' });
    expect(readSession(w.tpm, SID2)?.present).toBe(true);
    expect(lines.join('\n')).toContain('t-x7k2-swe.1（居場所に後から別の session が入った）');
  });

  test('組がそのまま一覧にある session と、自分の session には送らない', async () => {
    const { w, tpmIn } = await world2();
    const got = mark();
    await roles(tpmIn({ [tpmAt.uuid]: tpmAt.ref, [SE_AT.uuid]: SE_AT.ref }));
    expect(inferredCloses(got())).toEqual([]);
    // 自分の居場所が一覧に無くても、自分は閉じない（その時は突き合わせごと止める）。
    expect(readSession(w.tpm, tpmSid)?.present).toBe(true);
  });

  test('一覧に自分の組が無い・一覧が空・一覧が誤りなら、何も送らず、命令は続ける', async () => {
    const { tpmIn } = await world2();
    const got = mark();
    expect((await roles(tpmIn({}))).join('\n')).toContain('名簿');
    await roles(tpmIn({ [tpmAt.uuid]: 'herdr:t99' }));
    const broken = inPlace(tpmIn({}), tpmAt, () => {
      throw new Error('道具が答えない');
    });
    expect((await roles(broken)).join('\n')).toContain('名簿');
    expect(inferredCloses(got())).toEqual([]);
  });

  test('控えの居場所が揃っていない session は、castlist の付随する id（種類ごとに最新）から引いて突き合わせる', async () => {
    const { w, tpmIn } = await world2();
    const record = readSession(w.tpm, SID);
    if (record === undefined) throw new Error('控えが無い');
    // 登録の時に道具が答えず、ref を読めなかった控え（種類と uuid だけ）。
    record.workspace = { kind: KIND, uuid: SE_AT.uuid };
    w.tpm.state.write(`sessions/${SID}.jsonc`, record);
    const got = mark();
    await roles(tpmIn({ [tpmAt.uuid]: tpmAt.ref }));
    expect(got().some(r => r.method === 'GET' && r.path === `/api/sessions/${record.id}`)).toBe(true);
    expect(inferredCloses(got()).map(r => r.body)).toEqual([expect.objectContaining({ by: `claude.session:${SID}`, detail: { inferred: true, reason: 'workspace_gone' } })]);
    expect(readSession(w.tpm, SID)?.workspace).toEqual({ kind: KIND, ...SE_AT });
  });

  test('assign とメンバーの hello も突き合わせる', async () => {
    const { tpmIn } = await world2();
    const got = mark();
    await assign(tpmIn({ [tpmAt.uuid]: tpmAt.ref }), 't-q9zz', SE);
    expect(inferredCloses(got())).toHaveLength(1);
    const { w } = await world2();
    const other = inPlace(member(w, 't-x7k2', SID3), { ref: 'herdr:t3', uuid: 'U-3' }, () => ({ 'U-3': 'herdr:t3' }));
    const got2 = mark();
    await hello(other);
    expect(inferredCloses(got2())).toHaveLength(1);
  });

  test('推しで閉じた session が Bash を打てば、今の居場所で登録し直し、番号つきの再登場を送り、もう閉じない', async () => {
    const { w, se, tpmIn } = await world2();
    await roles(tpmIn({ [tpmAt.uuid]: tpmAt.ref }));
    const moved = { ref: 'herdr:t12', uuid: SE_AT.uuid };
    const back = inPlace(se, moved, () => ({}));
    const got = mark();
    expect((await guard(back, bashInput(SID))).allow).toBe(true);
    const sent = writes(got());
    expect(sent.find(r => r.path === '/api/sessions')?.body?.bindings).toContainEqual({ type: 'herdr.terminal.ref', value: moved.ref });
    const re = sent.find(r => r.body?.type === 'reentered');
    expect(re?.body).toMatchObject({ by: `claude.session:${SID}`, detail: { source: 'guard' } });
    expect(re?.path).toMatch(new RegExp(`-${SID}-reentered-1$`));
    expect(readSession(w.tpm, SID)).toMatchObject({ present: true, workspace: moved });
    expect(readSession(w.tpm, SID)?.endedBy).toBeUndefined();
    const after = mark();
    await roles(tpmIn({ [tpmAt.uuid]: tpmAt.ref, [moved.uuid]: moved.ref }));
    expect(inferredCloses(after())).toEqual([]);
  });

  test('castlist から居場所を引く間に控えが替わっても、替わった所を消さず、居場所だけを足す', async () => {
    const { w, tpmIn } = await world2();
    const record = readSession(w.tpm, SID);
    if (record === undefined) throw new Error('控えが無い');
    // 登録の時に道具が答えず、ref を読めなかった控え（種類と uuid だけ）。
    record.workspace = { kind: KIND, uuid: SE_AT.uuid };
    w.tpm.state.write(`sessions/${SID}.jsonc`, record);
    // 引く間（GetSession を castlist が受けた時）に、その session の SessionEnd が退場を送った（控えは居ないになり、番号が進む）。
    fake.intercept = (seen) => {
      if (seen.method === 'GET' && seen.path.startsWith('/api/sessions/')) {
        const now = readSession(w.tpm, SID);
        if (now !== undefined) w.tpm.state.write(`sessions/${SID}.jsonc`, { ...now, present: false, seq: { ...now.seq, exited: 1 } });
      }
      return undefined;
    };
    const got = mark();
    await roles(tpmIn({ [tpmAt.uuid]: tpmAt.ref, [SE_AT.uuid]: SE_AT.ref }));
    expect(readSession(w.tpm, SID)).toMatchObject({ present: false, seq: { exited: 1 }, workspace: SE_AT });
    expect(inferredCloses(got())).toEqual([]);
  });

  test('自分の session の id が無い所（roster の起こした session の外）で打っても、突き合わせない', async () => {
    const { tpmIn } = await world2();
    const outside = tpmIn({ [tpmAt.uuid]: tpmAt.ref });
    const got = mark();
    await roles({ ...outside, env: { ...outside.env, CLAUDE_CODE_SESSION_ID: undefined } });
    expect(inferredCloses(got())).toEqual([]);
  });

  test('castlist が応えなければ、そこでやめて 1 行出し、命令は続ける', async () => {
    const { w, tpmIn } = await world2();
    const record = readSession(w.tpm, SID);
    if (record === undefined) throw new Error('控えが無い');
    // 登録の時に道具が答えず、ref を読めなかった控え（種類と uuid だけ）。
    record.workspace = { kind: KIND, uuid: SE_AT.uuid };
    w.tpm.state.write(`sessions/${SID}.jsonc`, record);
    fake.intercept = seen => seen.path.startsWith('/api/sessions/') ? 'drop' : undefined;
    const lines = await roles(tpmIn({ [tpmAt.uuid]: tpmAt.ref }));
    expect(lines.join('\n')).toContain('落ちた session の突き合わせをやめました');
    expect(lines.join('\n')).toContain('名簿');
  });

  test('幕引きを送れなければ、送れなかった session を 1 行で出す', async () => {
    const { tpmIn } = await world2();
    fake.intercept = seen => seen.method === 'PUT' && seen.path.startsWith('/api/events/') ? 'drop' : undefined;
    const lines = await roles(tpmIn({ [tpmAt.uuid]: tpmAt.ref }));
    expect(lines.join('\n')).toContain('落ちたと推した幕引きを送れませんでした（t-x7k2-swe.1）');
  });

  test('推しで閉じた session が roster hello を打てば、名乗りより前に再登場を送る', async () => {
    const { se, tpmIn } = await world2();
    await roles(tpmIn({ [tpmAt.uuid]: tpmAt.ref }));
    const got = mark();
    await hello(inPlace(se, { ref: 'herdr:t12', uuid: SE_AT.uuid }, () => ({ [SE_AT.uuid]: 'herdr:t12' })));
    const types = writes(got()).map(r => r.body?.type).filter(t => t === 'reentered' || t === 'reported_in');
    expect(types).toEqual(['reentered', 'reported_in']);
    expect(writes(got()).find(r => r.body?.type === 'reentered')?.body?.detail).toEqual({ source: 'hello' });
  });

  test('退場・交代・roster close の後の session が Bash を打っても、再登場を送らない', async () => {
    const { w, se } = await world2();
    await sessionEnd(se, endInput('other', SID));
    const got = mark();
    await guard(se, bashInput(SID));
    expect(writes(got()).filter(r => r.body?.type === 'reentered' || r.path === '/api/sessions')).toEqual([]);
    expect(readSession(w.tpm, SID)?.present).toBe(false);
  });

  test('推しで閉じて戻った session も、roster close の幕引きは castlist に残る（推しの id と別）', async () => {
    const { se, tpmIn } = await world2();
    await roles(tpmIn({ [tpmAt.uuid]: tpmAt.ref }));
    await guard(inPlace(se, { ref: 'herdr:t12', uuid: SE_AT.uuid }, () => ({})), bashInput(SID));
    const got = mark();
    await close(tpmIn({ [tpmAt.uuid]: tpmAt.ref, [SE_AT.uuid]: 'herdr:t12' }), 't-x7k2');
    const closes = writes(got()).filter(r => r.body?.type === 'closed');
    expect(closes.map(r => r.body?.detail)).toEqual([{}]);
    expect(closes[0]?.path).toMatch(new RegExp(`-${SID}-closed$`));
  });
});

describe('castlist のバージョンを上げる作業の印（t-gbh2）', () => {
  const url = 'http://127.0.0.1:8802';
  const mark = { startedAt: '2026-11-20T12:00:00.000Z', until: '2026-11-20T12:05:00.000Z', from: 'v4.1.0', to: 'v4.1.1' };

  test('印が無ければ、今までどおり HUMAN の 1 行を出す', () => {
    const w = world();
    expect(upgradeNotice(w.tpm)).toBeUndefined();
    expect(downMessage(w.tpm, url, '名乗っていません。')).toContain('castlist を起こすのは HUMAN です');
  });

  test('入れ替えの間は、1 行の代わりにバージョンを上げ終えるのを待つよう言う。見込みを過ぎた印は読まない', () => {
    const w = world();
    w.tpm.state.write('castlist-upgrade.json', mark);
    const text = downMessage(w.tpm, url, '名乗っていません。', ['この 1 行を HUMAN に渡し、起きたら打ち直してください。']);
    expect(text).toBe(`castlist（${url}）が応えません。名乗っていません。DevOps Engineer メンバーが castlist のバージョンを上げています（v4.1.0 → v4.1.1。見込み 2026-11-20T12:05:00.000Z）。待って打ち直してください`);
    w.tpm.state.write('castlist-upgrade.json', { ...mark, until: '2026-11-20T11:59:59.000Z' });
    expect(upgradeNotice(w.tpm)).toBeUndefined();
    expect(downMessage(w.tpm, url, '')).toContain('castlist を起こすのは HUMAN です');
  });

  test('戻せない印は、見込みを過ぎても読み、HUMAN のリストアと --clear を言う', () => {
    const w = world();
    w.tpm.state.write('castlist-upgrade.json', { ...mark, until: '2026-11-20T11:00:00.000Z', stuck: { backup: '/h/castlist-backup-x.db' } });
    const text = upgradeNotice(w.tpm) ?? '';
    expect(text).toContain('戻せずに止まっています。HUMAN が写し（/h/castlist-backup-x.db）からリストアします');
    expect(text).toContain(RESTORE_DOCS);
    expect(text).toContain('roster castlist upgrade --clear');
    // 印の消し忘れの後に別の訳で止まった時のため、今までの 1 行も添える（review-5 の提案 9）。
    const down = downMessage(w.tpm, url, '');
    expect(down).toContain('リストアが済んだのに止まっているなら（印の消し忘れ）、HUMAN が自分の terminal で次の 1 行を打ちます:');
    expect(down.split('\n').length).toBeGreaterThan(2);
  });

  test('命令の pid がある印は、生きている間は見込みを過ぎても読み、居なければ見込みの内でも読まない（review-5 の指摘 4）', () => {
    const w = world();
    w.tpm.state.write('castlist-upgrade.json', { ...mark, until: '2026-11-20T11:00:00.000Z', pid: process.pid });
    expect(upgradeNotice(w.tpm)).toContain('castlist のバージョンを上げています');
    const gone = spawnSync('true').pid;
    w.tpm.state.write('castlist-upgrade.json', { ...mark, until: '2026-11-20T23:00:00.000Z', pid: gone });
    expect(upgradeNotice(w.tpm)).toBeUndefined();
  });
});

describe('castlist を起こす 1 行に、設定の castlist-frame を -e で渡す（HEXASCOPE-9）', () => {
  const url = 'http://127.0.0.1:8802';
  const links = { key: [{ url: 'http://127.0.0.1:8803/messages/tasks/{key}', label: { ja: 'メッセージの記録', en: 'Messages' } }] };
  const FRAME = { 'glossary-url': 'http://127.0.0.1:8808', links, 'agent-docs-url': 'https://example.com/agents.json' };
  const ENV = ['CASTLIST_FRAME_GLOSSARY_URL=http://127.0.0.1:8808', `CASTLIST_FRAME_LINKS=${JSON.stringify(links)}`, 'CASTLIST_FRAME_AGENT_DOCS_URL=https://example.com/agents.json'] as const;
  const head = ['container', 'run', '-d', '--name', 'castlist.box', '-p', '127.0.0.1:8802:8080', '-v', 'castlist-data-v1:/data', '-m', '200M', '-c', '1'];

  test('image は .castlist-version のバージョンと digest、volume は CASTLIST_VOLUME（t-85wv。バージョンを上げる時は、ここのバージョンも替える）', () => {
    const w = world({ castlist: url });
    const pinned = readPinned(join(import.meta.dirname, '..', '..'), 'castlist');
    expect(pinned.version).toBe('v7.4.0');
    expect(CASTLIST_VOLUME).toBe('castlist-data-v1');
    expect(castlistRunArgs(w.tpm, url).at(-1)).toBe(`ghcr.io/uraitakahito/castlist:${pinned.version}@${pinned.digest}`);
  });

  test('port は設定の castlist の URL の port（t-8xwt のレビュー）', () => {
    const other = 'http://127.0.0.1:18802';
    const w = world({ castlist: other });
    const args = castlistRunArgs(w.tpm, other);
    expect(args[args.indexOf('-p') + 1]).toBe('127.0.0.1:18802:8080');
  });

  test('設定に書かなければ、今までと同じ 1 行（-e は無い）', () => {
    const w = world({ castlist: url });
    expect(castlistFrameEnv(w.tpm.config)).toEqual([]);
    expect(castlistRunArgs(w.tpm, url)).toEqual([...head, pinnedImage(w.tpm.root, 'castlist')]);
  });

  test('書いた欄を、image の前に -e で足す（書いた欄だけ）', () => {
    const w = world({ 'castlist': url, 'castlist-frame': FRAME });
    expect(castlistFrameEnv(w.tpm.config)).toEqual(ENV);
    expect(castlistRunArgs(w.tpm, url)).toEqual([...head, ...ENV.flatMap(e => ['-e', e]), pinnedImage(w.tpm.root, 'castlist')]);
    const one = world({ 'castlist': url, 'castlist-frame': { 'agent-docs-url': 'https://example.com/agents.json' } });
    expect(castlistRunArgs(one.tpm, url)).toEqual([...head, '-e', ENV[2], pinnedImage(one.tpm.root, 'castlist')]);
  });

  test('over.env は、設定の -e を差し替える（バージョンを上げた後の戻しが、前の container の値で作り直す）', () => {
    const w = world({ 'castlist': url, 'castlist-frame': FRAME });
    expect(castlistRunArgs(w.tpm, url, { image: 'x', env: ['CASTLIST_FRAME_GLOSSARY_URL=http://127.0.0.1:1'] })).toEqual([...head, '-e', 'CASTLIST_FRAME_GLOSSARY_URL=http://127.0.0.1:1', 'x']);
    expect(castlistRunArgs(w.tpm, url, { image: 'x', env: [] })).toEqual([...head, 'x']);
  });
});

describe('castlist が止まっている時の 1 行は roster setup（t-8xwt）', () => {
  const url = 'http://127.0.0.1:8802';

  test('container の命令でなく、project の folder へ移って roster setup を打つ 1 行を出す（container を見に行かない）', () => {
    const w = world({ castlist: url });
    const text = downMessage(w.tpm, url, '名乗っていません。', ['この 1 行を HUMAN に渡し、起きたら打ち直してください。']);
    expect(text.split('\n')).toEqual([
      `castlist（${url}）が応えません。名乗っていません。castlist を起こすのは HUMAN です。HUMAN が自分の terminal で次の 1 行を打ちます（止まっている物の一覧を見せて [y/N] を聞き、y で castlist ほか止まっている物を順に起こす）:`,
      `cd ${w.tpm.project} && ${join(w.tpm.root, 'cli', 'bin', 'roster')} setup`,
      'この 1 行を HUMAN に渡し、起きたら打ち直してください。',
    ]);
    expect(w.calls.some(c => c.cmd === 'container')).toBe(false);
  });

  test('1 行は、空白や引用符の在る path でも、写して shell で打てるよう引用する', () => {
    const [line = ''] = pmStartLines({ root: '/a b/ro\'ster', project: '/p q/ai' });
    // sh が語に割り直すと、元の語に戻る（打たずに、語を 1 行ずつ出すだけ）。
    const back = spawnSync('sh', ['-c', `printf '%s\\n' ${line.replace(' && ', ' ')}`], { encoding: 'utf8' }).stdout.trimEnd().split('\n');
    expect(back).toEqual(['cd', '/p q/ai', '/a b/ro\'ster/cli/bin/roster', 'setup']);
  });
});

describe('roster start の w（警告の後に待ち、書いてから起こす。t-c36s・review-3 の指摘 1・2）', () => {
  // 写す元（SHARED_INFRA の全ての宣言と castlist の宛先）。match の字は作り物（共有の物を止める命令に見えないように）。
  const lookupOf = (castlist: string): SourceLookup => ({ kind: 'found', source: {
    dir: '/src',
    file: '/src/.claude/roles/config.jsonc',
    castlist,
    infra: Object.fromEntries(SHARED_INFRA.map(name => [name, { guard: 'tpm' as const, match: [`stop fake-${name}`] }])),
  } });
  const configText = (w: World): string => readFileSync(join(w.project, '.claude', 'roles', 'config.jsonc'), 'utf8');

  /** castlist の無い世界で、startTpm を写す元つきで呼び、答えの順に問いに答える待ちを組む。 */
  async function waiting(castlist: string, answers: LaunchChoice[], shownOf?: LaunchWait['shownOf']) {
    const w = world();
    const lookup = lookupOf(castlist);
    const start = await startTpm(w.tpm, lookup);
    const asked: boolean[] = [];
    const said: string[] = [];
    const shownOfAll: LaunchWait['shownOf'] = (_c, s) => [...s.alert, ...s.infra, ...s.warnings];
    const o: LaunchWait = {
      dir: w.project,
      lookup,
      plan: copyPlan(w.tpm, lookup),
      ctx: w.tpm,
      start,
      shown: shownOfAll(w.tpm, start),
      ask: (canWrite) => {
        asked.push(canWrite);
        return Promise.resolve(answers.shift() ?? 'cancel');
      },
      reload: () => withConfig(w.tpm),
      shownOf: shownOf ?? shownOfAll,
      say: line => said.push(line),
      now: new Date(2026, 11, 14, 12),
    };
    return { w, o, start, asked, said };
  }

  test('w の後は、書いた設定で startTpm を呼び直し、起こしの印の付いた 1 行で起こす', async () => {
    const { w, o, start, asked, said } = await waiting(fake.url, ['write']);
    expect(start.line).not.toContain('ROSTER_LAUNCH');
    expect(start.infra.join('\n')).toContain('共有の物の守り');
    const got = mark();
    const chosen = await waitAndCopy(o);
    if (chosen === 'cancel') throw new Error('cancel');
    expect(asked).toEqual([true]);
    expect(chosen.start.line).toContain(' ROSTER_LAUNCH="$(uuidgen)" ');
    expect(chosen.start.infra).toEqual([]);
    expect(chosen.ctx.config.castlist).toBe(fake.url);
    expect(got().some(r => r.method === 'POST' && r.path === '/api/sessions')).toBe(true);
    expect(configText(w)).toContain(`"castlist": "${fake.url}"`);
    expect(said.some(l => l.includes('に書きました（足した: '))).toBe(true);
  });

  test('台帳が止まっていれば、書いた後に投げ、file は書いたままと出す', async () => {
    const { w, o, said } = await waiting(dead, ['write']);
    await expect(waitAndCopy(o)).rejects.toThrow();
    expect(configText(w)).toContain(`"castlist": "${dead}"`);
    expect(said.at(-1)).toBe(`roster: file は書きました（${join(w.project, '.claude', 'roles', 'config.jsonc')}）`);
  });

  test('書けなければ訳を出し、w の無い問いで聞き直す。Enter なら前の 1 行で起こす', async () => {
    const { w, o, start, asked, said } = await waiting(fake.url, ['write', 'launch']);
    const before = configText(w);
    // 権限（chmod）で書けなくすると root では書けてしまうので、断る書き手を渡す（review-4 の指摘 1）。
    const chosen = await waitAndCopy({ ...o, write: () => ({ ok: false, reason: '試しの断り' }) });
    if (chosen === 'cancel') throw new Error('cancel');
    expect(asked).toEqual([true, false]);
    expect(chosen.start.line).toBe(start.line);
    expect(said).toContain('roster: 書きませんでした（試しの断り）。file は元のままです');
    expect(configText(w)).toBe(before);
  });

  test('書いた後の警告に新しい行があれば、出してもう 1 度待つ（やめれば cancel）。同じ物だけなら待たない', async () => {
    const fresh = await waiting(fake.url, ['write', 'cancel'], () => ['roster: 新しく出た行']);
    expect(await waitAndCopy(fresh.o)).toBe('cancel');
    expect(fresh.asked).toEqual([true, false]);
    expect(fresh.said).toContain('roster: 新しく出た行');
    const same = await waiting(fake.url, ['write'], () => []);
    expect(await waitAndCopy(same.o)).not.toBe('cancel');
    expect(same.asked).toEqual([true]);
  });
});

describe('TPM 側の行の名の接頭辞（t-wr54）', () => {
  test('組織の中の Director と部下の TPM は、班の名と役で名を作り、重ならない。名簿の Key も印に残し、名簿の行の boss も持つ（t-rjfm）', () => {
    // 名簿の行（boss の無い前のバージョンの行は、boss を持たない）。
    const rows: Record<string, { boss?: string }> = { 'roles/director.jsonc': { boss: 'ceo' }, 'roles/tpm_ai.jsonc': { boss: 'director' }, 'roles/tpm_web-capture.jsonc': {} };
    const state = { read: (file: string) => rows[file] };
    const of = (env: NodeJS.ProcessEnv, project: string) => memberOf({ env, project, state } as unknown as Context);
    const director = of({ ROSTER_KEY: 'director', ROSTER_ROLE: 'director' }, '/p/engineering');
    const ai = of({ ROSTER_KEY: 'tpm/ai', ROSTER_ROLE: 'tpm' }, '/p/ai');
    const web = of({ ROSTER_KEY: 'tpm/web-capture', ROSTER_ROLE: 'tpm' }, '/p/web-capture');
    expect([director, ai, web]).toEqual([
      { prefix: 'engineering-director', role: 'director', key: 'director', boss: 'ceo' },
      { prefix: 'ai-tpm', role: 'tpm', key: 'tpm/ai', boss: 'director' },
      { prefix: 'web-capture-tpm', role: 'tpm', key: 'tpm/web-capture' },
    ]);
    expect(new Set([director, ai, web].map(m => m.prefix)).size).toBe(3);
    // 名簿の行の無い session（$ROSTER_KEY の無い、HUMAN の terminal など）は、行を読まず boss も持たない。
    expect(of({}, '/p/x')).not.toHaveProperty('boss');
  });

  test('Staff Engineer メンバーと Auditor も、名簿の行の boss をそのまま持つ（画面の上下にどう使うかは lightboard が決める。t-rjfm）', () => {
    const rows: Record<string, object> = {
      'roles/t-x7k2.staff.jsonc': { key: 't-x7k2.staff', role: 'staff-engineer', subject: 't-x7k2', boss: 'tpm/ai' },
      'roles/audit.jsonc': { key: 'audit', role: 'auditor', boss: 'ceo' },
    };
    const state = { read: (file: string) => rows[file] };
    const of = (env: NodeJS.ProcessEnv) => memberOf({ env, project: '/p/ai', state } as unknown as Context);
    expect(of({ ROSTER_KEY: 't-x7k2.staff', ROSTER_ROLE: 'staff-engineer' })).toMatchObject({ role: 'staff-engineer', key: 't-x7k2.staff', subject: 't-x7k2', boss: 'tpm/ai' });
    expect(of({ ROSTER_KEY: 'audit', ROSTER_ROLE: 'auditor' })).toMatchObject({ role: 'auditor', key: 'audit', boss: 'ceo' });
  });
});

describe('偽の castlist の外へ書く名（castlist 7.3.0。t-ga44）', () => {
  test('セッションを作った時だけ覚え、同じ bind の登録では替えない', async () => {
    const body = (externalKey: string) => ({ issuer: 'example-issuer', kind: 'ai', namePrefix: 'example', labels: {}, bindings: [{ type: 'claude.session', value: 'example-ext-1' }], sentAt: NOW, externalKey });
    const a = await fake.send('POST', '/api/sessions', body('EXAMPLE-1')) as { session: { id: string } };
    await fake.send('POST', '/api/sessions', body('EXAMPLE-2'));
    const got = await (await fetch(`${fake.url}/api/sessions/${a.session.id}`, { headers: { 'accept-language': 'ja' } })).json() as Record<string, unknown>;
    expect(got).toMatchObject({ externalKey: 'EXAMPLE-1' });
  });
});
