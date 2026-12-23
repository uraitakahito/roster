import { describe, expect, test } from 'vitest';
import { hello } from '../src/commands/role-side.ts';
import { besidePort } from '../src/commands/launch.ts';
import { assign } from '../src/commands/tpm-side.ts';
import type { Exec, ExecOptions, ExecResult } from '../src/exec.ts';
import { FileTransport } from '../src/transport/file.ts';
import { ownPort, readRole, requireRole, writeRole, type RoleRecord } from '../src/roster.ts';
import { TpmError } from '../src/skill-sets.ts';
import { coreEnv, HerdrDown, herdrName, HerdrTransport } from '../src/transport/herdr.ts';
import { NameTaken, type Port } from '../src/transport/types.ts';
import { BRIEF, world } from './helpers.ts';

type Answer = Partial<ExecResult> | (() => Partial<ExecResult>);

/** 打たれた命令（`hc …`・`herdr-app …`・`open …`）を覚え、命令の字の頭が合う答えを返す偽の exec。合う答えが無ければ、空の成功。 */
function fake(answers: [prefix: string, result: Answer][] = [], env: NodeJS.ProcessEnv = { HC_SESSION: 'main', SHELL: '/bin/zsh' }) {
  const calls: string[][] = [];
  const options: (ExecOptions | undefined)[] = [];
  const exec: Exec = (cmd, args, given) => {
    calls.push([cmd, ...args]);
    options.push(given);
    const line = [cmd, ...args].join(' ');
    const hit = answers.find(([prefix]) => line.startsWith(prefix))?.[1];
    return { status: 0, stdout: '', stderr: '', ...(typeof hit === 'function' ? hit() : hit) };
  };
  return { calls, options, lines: () => calls.map(c => c.join(' ')), transport: new HerdrTransport(exec, env) };
}
const json = (value: unknown): Partial<ExecResult> => ({ stdout: JSON.stringify(value) });
/** hc の誤り（stderr に JSON。終了コードは種類で決まる）。 */
const failure = (status: number, kind: string): Partial<ExecResult> => ({ status, stderr: JSON.stringify({ error: { kind, message: kind } }) });
const notFound = failure(3, 'not_found');
const SPEC = { title: 'SWE AI-95: herdr の口', name: 'AI-95', cwd: '/repo', command: '/roster/cli/bin/roster run-role AI-95' };

describe('herdr の名と環境', () => {
  test('32 字より長い Key は切り、尻に Key の hash を足す（切った先が同じ別の Key と重ならない）', () => {
    const head = `gh-${'x'.repeat(30)}`;
    const one = herdrName(`${head}-1`);
    const two = herdrName(`${head}-2`);
    expect(one).toMatch(/^gh-x{20}-[0-9a-f]{8}$/);
    expect(one).toHaveLength(32);
    expect(two).not.toBe(one);
    expect(herdrName(`${head}-1`)).toBe(one);
    // 切った所が `-` で終わっても、`-` を重ねない。
    expect(herdrName(`${'a'.repeat(22)}-${'b'.repeat(20)}`)).toMatch(/^a{22}-[0-9a-f]{8}$/);
  });

  test('project（folder の path）が在れば、名の頭に folder の名と _ を足す（同じ core を使う別の project の、同じ Key と名を分ける）', () => {
    expect(herdrName('devops', '/Users/me/projects/ai')).toBe('ai_devops');
    expect(herdrName('devops', '/Users/me/projects/web-capture')).toBe('web-capture_devops');
    expect(herdrName('AI-95.staff', '/p/ai')).toBe('ai_ai-95-staff');
    // folder の名は小文字にし、a-z・0-9 のほかの字（_ も）を - に替える: 名の初めの _ が、いつも project と Key の区切り。
    expect(herdrName('t-x7k2', '/p/My_Repo.v2')).toBe('my-repo-v2_t-x7k2');
    // - の位置が違う組は、重ならない（- でつなぐと、どちらも web-capture-24 になる）。
    expect(herdrName('capture-24', '/p/web')).toBe('web_capture-24');
    expect(herdrName('24', '/p/web-capture')).toBe('web-capture_24');
    // 使える字の無い folder の名は、path の hash にする（path が違えば名も違う）。
    expect(herdrName('devops', '/p/課題')).toMatch(/^[0-9a-f]{8}_devops$/);
    expect(herdrName('devops', '/q/課題')).not.toBe(herdrName('devops', '/p/課題'));
  });

  test('project を足して 32 字を越えた名は切り、尻に project の path と Key の hash を足す（Key か path が違えば重ならない）', () => {
    const key = `CAPTURE-${'9'.repeat(20)}`;
    const one = herdrName(key, '/p/web-capture');
    expect(one).toMatch(/^web-capture_capture-999-[0-9a-f]{8}$/);
    expect(one).toHaveLength(32);
    expect(herdrName(`${key}1`, '/p/web-capture')).not.toBe(one);
    // folder の名が同じでも、path が違えば hash が違う。
    expect(herdrName(key, '/q/web-capture')).not.toBe(one);
    // 切った所が区切りの _ で終わっても、_ と - を重ねない。
    expect(herdrName('x'.repeat(20), `/p/${'a'.repeat(23)}`)).toMatch(/^a{23}-[0-9a-f]{8}$/);
  });

  test('hc に渡す環境は、打った居場所の印（roster・Claude Code・端末の変数）を抜く。core と設定の在り処は残す', () => {
    const env = {
      HOME: '/Users/me',
      PATH: '/Users/me/.local/bin:/usr/bin',
      HC_SESSION: 'main',
      XDG_RUNTIME_DIR: '/tmp/r',
      CLAUDE_CONFIG_DIR: '/Users/me/.config/claude',
      // Codex の置き場（無いと、Codex で起こしたメンバーが ~/.codex を読む。AI-82）。
      CODEX_HOME: '/Users/me/.config/codex',
      ROSTER_KEY: 'tpm',
      CLAUDE_CODE_SESSION_ID: 's',
      CLAUDECODE: '1',
      CLAUDE_PID: '1',
      CLAUDE_EFFORT: 'high',
      // 残す物に挙げていない変数は、名を知らなくても渡さない（端末・版を決める道具の変数）。
      GHOSTTY_SURFACE_ID: 'g',
      TERM_PROGRAM: 'ghostty',
      TERMINFO: '/Applications/Ghostty.app/Contents/Resources/terminfo',
      NODENV_ORIG_PATH: '/usr/bin',
      NODENV_VERSION: '26.13.0',
      LC_ALL: 'ja_JP.UTF-8',
      SSH_AUTH_SOCK: '/tmp/ssh',
      HERDR_TELEMETRY: '0',
    };
    expect(coreEnv(env)).toEqual({ HOME: '/Users/me', PATH: '/Users/me/.local/bin:/usr/bin', HC_SESSION: 'main', XDG_RUNTIME_DIR: '/tmp/r', CLAUDE_CONFIG_DIR: '/Users/me/.config/claude', CODEX_HOME: '/Users/me/.config/codex', LC_ALL: 'ja_JP.UTF-8', SSH_AUTH_SOCK: '/tmp/ssh', HERDR_TELEMETRY: '0' });
    expect(coreEnv({ HOME: '/Users/me' })).toEqual({ HOME: '/Users/me' });
  });

  test('hc は、どの命令も印を抜いた環境で打つ（core が無ければこの回が起こし、その環境が terminal に渡るため）。herdr-app と open は今の環境のまま', () => {
    const env = { HC_SESSION: 'main', SHELL: '/bin/zsh', ROSTER_KEY: 'tpm', PATH: '/usr/bin' };
    const { calls, options, transport } = fake([['hc get', failure(3, 'not_found')]], env);
    transport.launch({ title: 't', name: 'AI-95', cwd: '/repo', command: 'x' });
    transport.open('herdr:ai-95', 'http://127.0.0.1:8801/x');
    expect(calls.map(c => c[0])).toEqual(['hc', 'hc', 'open']);
    expect(options[0]).toEqual({ env: { HC_SESSION: 'main', SHELL: '/bin/zsh', PATH: '/usr/bin' } });
    expect(options[1]).toEqual(options[0]);
    expect(options[2]).toBeUndefined();
  });
});

describe('HerdrTransport: 動かす口', () => {
  test('宛先の名は、名簿の Key を hc の名の字（a-z 0-9 - _・32 字まで）に直して作る', () => {
    expect(herdrName('AI-95')).toBe('ai-95');
    expect(herdrName('AI-95.staff')).toBe('ai-95-staff');
    expect(herdrName('gh#12')).toBe('gh-12');
    expect(herdrName('t-x7k2')).toBe('t-x7k2');
    expect(herdrName('a'.repeat(32))).toBe('a'.repeat(32));
    expect(() => herdrName('課題')).toThrow(TpmError);
  });

  test('launch は、名・folder・窓に並べる label を付けて、login の対話 shell 越しに裏で起こし、宛先 herdr:<名> を返す', () => {
    const { transport, calls } = fake([['hc get', notFound], ['hc run', json({ address: 't7', name: 'ai-95', state: 'live' })]]);
    expect(transport.launch(SPEC)).toBe('herdr:ai-95');
    expect(calls).toEqual([
      ['hc', 'get', 'ai-95', '--json'],
      ['hc', 'run', '--bg', '--json', '--no-parent', '--name', 'ai-95', '--cwd', '/repo', '--label', 'herdr.space=ai-95', '--label', 'herdr.tab=ai-95', '--label', 'roster.title=SWE AI-95: herdr の口', '--', '/bin/zsh', '-lic', SPEC.command],
    ]);
  });

  test('launch は、名が無ければ題から名を作り、SHELL が無ければ /bin/zsh を使う', () => {
    const { transport, calls } = fake([['hc get', notFound]], {});
    expect(transport.launch({ title: 'Audit', cwd: '/repo', command: 'x' })).toBe('herdr:audit');
    expect(calls[1]?.slice(-4)).toEqual(['--', '/bin/zsh', '-lic', 'x']);
  });

  test('launch は、同じ名の終わった terminal（前に起こしたメンバーの残り）を、先に片付ける', () => {
    let left = 2;
    const { transport, lines } = fake([
      ['hc get', () => (left > 0 ? json({ address: 't3', name: 'ai-95', state: 'finished' }) : notFound)],
      ['hc rm', () => (left--, json({ removed: 't3' }))],
    ]);
    expect(transport.launch(SPEC)).toBe('herdr:ai-95');
    expect(lines().slice(0, 5)).toEqual(['hc get ai-95 --json', 'hc rm ai-95 --json', 'hc get ai-95 --json', 'hc rm ai-95 --json', 'hc get ai-95 --json']);
  });

  test('clear は、同じ名の終わった terminal だけを一覧から消す（生きている物・無い物には触れない）', () => {
    let left = 1;
    const ended = fake([
      ['hc get', () => (left > 0 ? json({ address: 't3', name: 'ai-95', state: 'finished' }) : notFound)],
      ['hc rm', () => (left--, json({ removed: 't3' }))],
    ]);
    expect(ended.transport.clear('herdr:ai-95')).toBe(true);
    expect(ended.lines()).toEqual(['hc get ai-95 --json', 'hc rm ai-95 --json', 'hc get ai-95 --json']);
    const live = fake([['hc get', json({ address: 't3', name: 'ai-95', state: 'live' })]]);
    expect(live.transport.clear('herdr:ai-95')).toBe(false);
    expect(live.lines()).toEqual(['hc get ai-95 --json']);
    expect(fake([['hc get', notFound]]).transport.clear('herdr:ai-95')).toBe(false);
  });

  test('launch は、project が在れば、名・label・宛先に folder の名を足す', () => {
    const { lines, transport } = fake([['hc get', notFound], ['hc run', json({ address: 't4' })]], { SHELL: '/bin/zsh' });
    expect(transport.launch({ ...SPEC, project: '/Users/me/projects/ai' })).toBe('herdr:ai_ai-95');
    expect(lines()).toEqual([
      'hc get ai_ai-95 --json',
      'hc run --bg --json --no-parent --name ai_ai-95 --cwd /repo --label herdr.space=ai_ai-95 --label herdr.tab=ai_ai-95 --label roster.title=SWE AI-95: herdr の口 -- /bin/zsh -lic /roster/cli/bin/roster run-role AI-95',
    ]);
  });

  test('同じ名の居場所がもう動いていれば、持ち主を確かめるよう伝えて止まる（NameTaken。roster close は勧めない）。ほかの落ちは HerdrDown', () => {
    const taken = fake([['hc get', json({ address: 't3', name: 'ai-95', state: 'live' })], ['hc run', failure(1, 'name_taken')]]);
    expect(() => taken.transport.launch(SPEC)).toThrow(NameTaken);
    expect(() => taken.transport.launch(SPEC)).toThrow(/同じ名（ai-95）の居場所がもう動いています。起こしていません。.*宛先 herdr:ai-95 の行が在れば/);
    expect(() => taken.transport.launch(SPEC)).not.toThrow(/roster close/);
    const down = fake([['hc get', notFound], ['hc run', { status: 1, stderr: 'hc: no core for session main' }]]);
    expect(() => down.transport.launch(SPEC)).toThrow(HerdrDown);
    expect(() => down.transport.launch(SPEC)).toThrow(/no core for session main/);
  });

  test('list は生きている terminal を宛先にする（名の無い物は core の番号）', () => {
    const { transport } = fake([['hc ls --json', json({ hidden_finished: 1, terminals: [{ address: 't1', name: 'ai-95' }, { address: 't2', name: '' }] })]]);
    expect(transport.list()).toEqual([{ address: 'herdr:ai-95', title: 'ai-95' }, { address: 'herdr:t2', title: 't2' }]);
  });

  test('alive は、state が live の時だけ true。無い terminal・終わった terminal は false、hc が答えなければ誤り', () => {
    expect(fake([['hc get ai-95', json({ address: 't1', state: 'live' })]]).transport.alive('herdr:ai-95')).toBe(true);
    expect(fake([['hc get ai-95', json({ address: 't1', state: 'finished' })]]).transport.alive('herdr:ai-95')).toBe(false);
    expect(fake([['hc get', notFound]]).transport.alive('herdr:ai-95')).toBe(false);
    expect(() => fake([['hc get', { status: 1, stderr: 'no core' }]]).transport.alive('herdr:ai-95')).toThrow(HerdrDown);
    expect(() => fake([['hc get', { stdout: 'not json' }]]).transport.alive('herdr:ai-95')).toThrow(/JSON として読めません/);
  });

  test('stop は、止めてから一覧から消す。もう無ければ何もしない', () => {
    const gone = fake([['hc kill', notFound]]);
    gone.transport.stop('herdr:ai-95');
    expect(gone.lines()).toEqual(['hc kill ai-95 --json']);
    const live = fake();
    live.transport.stop('herdr:ai-95');
    expect(live.lines()).toEqual(['hc kill ai-95 --json', 'hc rm ai-95 --json']);
    expect(() => fake([['hc kill', { status: 1, stderr: 'no core' }]]).transport.stop('herdr:ai-95')).toThrow(HerdrDown);
  });

  test('read は画面の字', () => {
    const { transport, lines } = fake([['hc read ai-95', { stdout: '❯ \n' }]]);
    expect(transport.read('herdr:ai-95')).toBe('❯ \n');
    expect(lines()).toEqual(['hc read ai-95']);
  });

  test('self は、自分の terminal（HC_TERMINAL_ID）の名を hc に聞く。herdr の外・core に無い terminal は TpmError', () => {
    const inside = fake([['hc get t4', json({ address: 't4', name: 'ai-95', state: 'live' })]], { HC_SESSION: 'main', HC_TERMINAL_ID: 't4' });
    expect(inside.transport.self()).toBe('herdr:ai-95');
    expect(fake([['hc get t4', json({ address: 't4', name: '', state: 'live' })]], { HC_TERMINAL_ID: 't4' }).transport.self()).toBe('herdr:t4');
    expect(() => fake().transport.self()).toThrow(/herdr の terminal の中で実行してください/);
    expect(() => fake([['hc get', notFound]], { HC_TERMINAL_ID: 't4' }).transport.self()).toThrow(/この terminal（t4）がありません/);
  });

  test('居場所の印と id は、core（HC_SESSION。無ければ default）と core の番号の組。herdr の外では無い', () => {
    const env = { HC_SESSION: 'main', HC_TERMINAL_ID: 't4' };
    const { transport } = fake([['hc get t4', json({ address: 't4', name: 'ai-95', state: 'live' })]], env);
    expect(transport.seat(env)).toBe('main/t4');
    expect(transport.seat({})).toBeUndefined();
    expect(transport.identity(env)).toEqual({ kind: 'herdr.terminal', ref: 'herdr:ai-95', uuid: 'main/t4' });
    expect(transport.identity({})).toEqual({ kind: 'herdr.terminal' });
    // HC_SESSION の無い core（名は default）の terminal には、HC_SESSION が渡らない。印と id は default で揃える。
    const bare = { HC_TERMINAL_ID: 't4' };
    expect(transport.seat(bare)).toBe('default/t4');
    expect(transport.identity(bare)).toEqual({ kind: 'herdr.terminal', ref: 'herdr:ai-95', uuid: 'default/t4' });
    // hc が答えなくても、id は返す（宛先だけが無い）。
    expect(fake([['hc get', { status: 1, stderr: 'no core' }]], env).transport.identity(env)).toEqual({ kind: 'herdr.terminal', uuid: 'main/t4' });
  });

  test('突き合わせの一覧は、今の core の terminal だけ。ほかの core の id は、見る範囲の外', () => {
    const { transport } = fake([['hc ls --json', json({ terminals: [{ address: 't1', name: 'ai-95' }] })]]);
    expect([...transport.workspacesById()]).toEqual([['main/t1', { address: 'herdr:ai-95', title: 'ai-95' }]]);
    expect(transport.sees('main/t9')).toBe(true);
    expect(transport.sees('try/t1')).toBe(false);
    // HC_SESSION が無ければ、hc が頼むのは default の core。
    const bare = fake([['hc ls --json', json({ terminals: [{ address: 't1', name: 'ai-95' }] })]], {});
    expect([...bare.transport.workspacesById().keys()]).toEqual(['default/t1']);
    expect(bare.transport.sees('default/t1')).toBe(true);
    expect(bare.transport.sees('main/t1')).toBe(false);
  });
});

describe('HerdrTransport: 見せる口', () => {
  const labelled = (labels: Record<string, string>) => json({ address: 't4', name: 'ai-95', state: 'live', labels });
  const WINDOW = { 'herdr.space': 'ai-95', 'herdr.tab': 'ai-95', 'roster.title': 'SWE AI-95: herdr の口', 'roster.mark': '🛠' };

  test('題と印は label に持ち、space の名（<印> <題>）に写す。色・説明・状態 model は出さない', () => {
    const { transport, calls } = fake([['hc get', labelled(WINDOW)]]);
    transport.present('herdr:ai-95', { mark: '🛠', color: 'Green', model: 'Opus 5.5 · medium' });
    expect(calls).toEqual([
      ['hc', 'label', 'ai-95', 'roster.mark=🛠', '--json'],
      ['hc', 'get', 'ai-95', '--json'],
      ['herdr-app', 'do', 'space.rename', '--id', 'ai-95', '--name', '🛠 SWE AI-95: herdr の口'],
    ]);
    const only = fake();
    only.transport.present('herdr:ai-95', { color: 'Green', model: 'Opus 5.5 · medium', description: null });
    expect(only.calls).toEqual([]);
  });

  test('題を替えると、label と space の名を替える（印は前のまま）', () => {
    const { transport, lines } = fake([['hc get', labelled({ ...WINDOW, 'roster.title': 'レビュー AI-95: PR #7', 'roster.mark': '🔍' })]]);
    transport.present('herdr:ai-95', { title: 'レビュー AI-95: PR #7' });
    expect(lines()).toEqual(['hc label ai-95 roster.title=レビュー AI-95: PR #7 --json', 'hc get ai-95 --json', 'herdr-app do space.rename --id ai-95 --name 🔍 レビュー AI-95: PR #7']);
  });

  test('待ちの字は tab の名に写す（space の名は替えない）', () => {
    const { transport, lines } = fake([['hc get', labelled(WINDOW)]]);
    transport.present('herdr:ai-95', { wait: '作業中: 段 3' });
    expect(lines()).toEqual(['hc get ai-95 --json', 'herdr-app do tab.rename --id ai-95 --name 作業中: 段 3']);
  });

  test('窓（Herdr.app）が起きていなければ、何もせずに済ませる。ほかの落ちは誤り', () => {
    const none = fake([['hc get', labelled(WINDOW)], ['herdr-app', { status: 2, stderr: 'herdr-app: no Herdr window at /x/herdr-app.sock: No such file or directory (os error 2)' }]]);
    expect(() => none.transport.present('herdr:ai-95', { mark: '🛠', wait: '作業中: 段 3' })).not.toThrow();
    const broken = fake([['hc get', labelled(WINDOW)], ['herdr-app', { status: 1, stdout: '{ "error": "unknown space" }' }]]);
    expect(() => broken.transport.present('herdr:ai-95', { mark: '🛠' })).toThrow(/herdr-app do space.rename が失敗しました: \{ "error": "unknown space" \}/);
  });

  test('窓に居場所（space・tab）がまだ無ければ、何もせずに済ませる（起こした直後。label には持つ）', () => {
    const early = fake([['hc get', labelled(WINDOW)], ['herdr-app', { status: 1, stderr: '{ "error": "no space \\"ai-95\\"" }' }]]);
    expect(() => early.transport.present('herdr:ai-95', { mark: '🛠' })).not.toThrow();
    expect(early.lines()).toEqual(['hc label ai-95 roster.mark=🛠 --json', 'hc get ai-95 --json', 'herdr-app do space.rename --id ai-95 --name 🛠 SWE AI-95: herdr の口']);
    const tab = fake([['hc get', labelled(WINDOW)], ['herdr-app', { status: 1, stderr: '{ "error": "no tab \\"ai-95\\"" }' }]]);
    expect(() => tab.transport.present('herdr:ai-95', { wait: '作業中: 起動' })).not.toThrow();
  });

  test('roster が起こしていない terminal（space の label が無い）は、label に持つだけで窓には出さない', () => {
    const { transport, lines } = fake([['hc get', labelled({})]]);
    transport.present('herdr:t4', { title: 'Technical Program Manager', mark: '📋', wait: '作業中: 起動' });
    expect(lines()).toEqual(['hc label t4 roster.title=Technical Program Manager roster.mark=📋 --json', 'hc get t4 --json']);
  });

  test('ページは OS の既定の browser で開く。バナーの設定は持たない', () => {
    const { transport, lines } = fake();
    transport.open('herdr:ai-95', 'http://127.0.0.1:8801/p/brief-1.html');
    expect(lines()).toEqual(['open http://127.0.0.1:8801/p/brief-1.html']);
    expect((transport as { banner?: string }).banner).toBeUndefined();
    expect(() => fake([['open', { status: 1, stderr: 'no app' }]]).transport.open('herdr:ai-95', 'http://x')).toThrow(TpmError);
  });
});

describe('roster assign（herdr で起こす）', () => {
  const SE = { role: 'software-engineer', title: '題', brief: BRIEF, wait: 0 } as const;
  const hcCalls = (w: ReturnType<typeof world>) => w.calls.filter(c => c.cmd === 'hc' || c.cmd === 'herdr-app').map(c => [c.cmd, ...c.args].join(' '));

  test('起こす口が herdr なら、宛先 herdr:<Key の名> を名簿に書き、役割の印を付ける', async () => {
    const w = world();
    await hello(w.tpm);
    const tpm = { ...w.tpm, ports: { ...w.tpm.ports, launch: w.tpm.ports.of('herdr:x') } };
    const out = await assign(tpm, 'AI-95', SE);
    // 試験の project の folder の名は project。
    expect(out[0]).toBe('起こした: SWE AI-95: 題（herdr:project_ai-95・Opus 5.5 · medium）');
    expect(requireRole(w.tpm, 'AI-95').address).toBe('herdr:project_ai-95');
    const lines = hcCalls(w);
    expect(lines[0]).toBe('hc get project_ai-95 --json');
    expect(lines[1]).toMatch(/^hc run --bg --json --no-parent --name project_ai-95 --cwd .* --label herdr\.space=project_ai-95 --label herdr\.tab=project_ai-95 --label roster\.title=SWE AI-95: 題 -- \S+ -lic \S+roster run-role AI-95 /);
    expect(lines).toContain('hc label project_ai-95 roster.mark=🛠 --json');
    // 起こしたメンバーの自分の口は、宛先の頭で herdr になる（名乗りも、この口に聞く）。
    expect(ownPort(w.role('AI-95', 'file:9'))?.runtime).toBeInstanceOf(HerdrTransport);
  });

  /** 名簿の行の、試験で替えない欄。 */
  const ROW: Omit<RoleRecord, 'key' | 'title' | 'cwd'> = { role: 'software-engineer', addDirs: [], model: 'claude-opus-5-5', effort: 'medium', permissionMode: 'bypassPermissions' };

  /** 起こす口を、launch が決まった誤りで止まる口に替えた TPM メンバー。before は、止まる前にする事（別の起こしが名簿を書く、など）。 */
  const failing = (w: ReturnType<typeof world>, error: Error, before: () => void = () => undefined) => {
    const port: Port = { ...w.tpm.ports.launch, runtime: { ...w.tpm.ports.launch.runtime, launch: () => {
      before();
      throw error;
    } } };
    return { ...w.tpm, ports: { ...w.tpm.ports, launch: port } };
  };

  test('同じ名が動いていて起こせなかった時は、名簿を起こす前に戻す: 行が無かったなら消し、在ったなら前の行に戻す（台帳 #1792）', async () => {
    const w = world();
    await hello(w.tpm);
    const tpm = failing(w, new NameTaken('同じ名'));
    // 新しい行: 宛先の無い「消えた」の行を残さない。
    await expect(assign(tpm, 'devops', { role: 'devops-engineer', brief: BRIEF, wait: 0 })).rejects.toThrow(NameTaken);
    expect(readRole(w.tpm, 'devops')).toBeUndefined();
    // 前から在った行（居場所の消えたメンバーの起こし直し）: 前の行のまま（宛先も依頼書も失わない）。
    const old: RoleRecord = { ...ROW, key: 't-x7k2', title: 'SWE t-x7k2: 前', cwd: w.tpm.project, address: 'file:99', brief: 'http://old/brief-1.html' };
    writeRole(w.tpm, old);
    await expect(assign(tpm, 't-x7k2', SE)).rejects.toThrow(NameTaken);
    expect(readRole(w.tpm, 't-x7k2')).toEqual(old);
  });

  test('ほかの誤り（道具が答えない）で止まった時と、別の起こしが行を書き替えていた時は、名簿を戻さない', async () => {
    const w = world();
    await hello(w.tpm);
    // 道具が答えない: 居場所が出来ているかもしれないので、行は残す。
    await expect(assign(failing(w, new HerdrDown('hc が答えない')), 't-x7k2', SE)).rejects.toThrow(HerdrDown);
    expect(readRole(w.tpm, 't-x7k2')?.title).toBe('SWE t-x7k2: 題');
    // 断られるまでの間に、同じ Key の別の起こしが行を書いた: その行には触らない。
    const other: RoleRecord = { ...ROW, key: 't-y8m3', title: 'SWE t-y8m3: 別の起こし', cwd: w.tpm.project, address: 'file:77' };
    const tpm = failing(w, new NameTaken('同じ名'), () => writeRole(w.tpm, other));
    await expect(assign(tpm, 't-y8m3', SE)).rejects.toThrow(NameTaken);
    expect(readRole(w.tpm, 't-y8m3')).toEqual(other);
  });

  test('試験の口を設定で選べば、その口で起こす（hc を打たない）', async () => {
    const w = world();
    await hello(w.tpm);
    await assign(w.tpm, 't-x7k2', SE);
    expect(requireRole(w.tpm, 't-x7k2').address).toBe('file:1');
    expect(hcCalls(w)).toEqual([]);
  });

  test('隣に起こすメンバー（レビュー・repo のメンバー）の口は、隣のメンバーの宛先の頭で選ぶ。頭の口が無ければ、設定の道具', () => {
    const w = world();
    expect(besidePort(w.tpm, 'herdr:ai-95')?.runtime).toBeInstanceOf(HerdrTransport);
    expect(besidePort(w.tpm, 'file:1')?.runtime).toBeInstanceOf(FileTransport);
    // 外した道具（cmux）の宛先が名簿に残っていても、止まらずに設定の道具で起こす。
    expect(besidePort(w.tpm, 'workspace:3')).toBeUndefined();
    expect(besidePort(w.tpm, undefined)).toBeUndefined();
  });

  test('鍵の無い session（TPM メンバーの居場所の外で打った命令）の自分の口は、名乗った TPM メンバーの口でなく、設定の道具の口', async () => {
    const w = world();
    await hello(w.tpm);
    // 名乗った TPM メンバーの宛先を herdr に書き替える。この session は、その居場所に居ない（herdr の印が環境に無い）。
    w.tpm.state.write('tpm.jsonc', { address: 'herdr:desk', seat: 'main/t1' });
    expect(ownPort(w.tpm)).toBe(w.tpm.ports.launch);
  });
});
