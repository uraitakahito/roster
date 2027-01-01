// guard (14) と、blender の MCP の呼びの見張り（AI-136 の段 2。guard-blender-mcp.ts）。
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { guard } from '../src/commands/infra.ts';
import { judge } from '../src/guard.ts';
import { blenderCodeProblem, blenderListening, blenderMcpCall, blenderPortCommand, blenderServerCommand, designDir, judgeBlenderMcp } from '../src/guard-blender-mcp.ts';
import { world } from './helpers.ts';

const HEAD = 'COMMAND   PID     USER   FD   TYPE             DEVICE SIZE/OFF NODE NAME';
const row = (command: string, name: string, pid = 4242): string => `${command} ${pid} takahito   23u  IPv4 0x1a2b3c4d5e6f7a8b      0t0  TCP ${name} (LISTEN)`;
const lsof = (rows: string[], status = 0): { status: number, stdout: string, stderr: string } => ({ status, stdout: rows.length === 0 ? '' : [HEAD, ...rows].join('\n') + '\n', stderr: '' });
const ONE = lsof([row('Blender', '127.0.0.1:9876')]);

describe('blenderListening（lsof の出力の読み）', () => {
  test('127.0.0.1:9876 に Blender が 1 つだけなら通す（blender の小文字も）', () => {
    expect(blenderListening(ONE)).toEqual({ ok: true });
    expect(blenderListening(lsof([row('blender', '127.0.0.1:9876')]))).toEqual({ ok: true });
  });

  test.each([
    ['待ち受けが無い（lsof は 1 で何も出さない）', lsof([], 1), /待ち受けがありません。Director に/],
    ['2 つ以上', lsof([row('Blender', '127.0.0.1:9876'), row('Blender', '127.0.0.1:9876', 4243)]), /待ち受けが 2 つあります/],
    ['番地が *', lsof([row('Blender', '*:9876')]), /番地が 127\.0\.0\.1 ではありません（\*:9876）。.*Host を 127\.0\.0\.1 に/],
    ['番地が 0.0.0.0', lsof([row('Blender', '0.0.0.0:9876')]), /番地が 127\.0\.0\.1 ではありません（0\.0\.0\.0:9876）/],
    ['番地が IPv6', lsof([row('Blender', '[::1]:9876')]), /番地が 127\.0\.0\.1 ではありません/],
    ['Blender でない process', lsof([row('python3', '127.0.0.1:9876')]), /Blender でない process です（python3）/],
    ['lsof が落ちた', { status: 2, stdout: '', stderr: 'lsof: boom' }, /lsof が 2 で終わりました/],
    ['lsof を起こせない', { status: 127, stdout: '', stderr: 'spawnSync lsof ENOENT' }, /lsof で見られません（spawnSync lsof ENOENT）/],
    ['時間切れ', { status: 124, stdout: '', stderr: '5000 ミリ秒を過ぎた', timedOut: true }, /lsof で見られません/],
    ['頭の行が無い', { status: 0, stdout: row('Blender', '127.0.0.1:9876'), stderr: '' }, /lsof の出力を読めません/],
    ['欄が足りない', { status: 0, stdout: `${HEAD}\nBlender 4242 127.0.0.1:9876\n`, stderr: '' }, /lsof の出力を読めません/],
    ['LISTEN でない', { status: 0, stdout: `${HEAD}\nBlender 4242 takahito 23u IPv4 0x1 0t0 TCP 127.0.0.1:9876 (ESTABLISHED)\n`, stderr: '' }, /lsof の出力を読めません/],
    ['出力が JSON など', { status: 0, stdout: '{}', stderr: '' }, /lsof の出力を読めません/],
  ])('断る: %s', (_, run, reason) => {
    const r = blenderListening(run);
    expect(r.ok).toBe(false);
    expect(r.ok ? '' : r.reason).toMatch(reason);
  });
});

/** 作品の folder（work/・out/mcp/ が在る）。 */
function design(): { dir: string, work: string, out: string, head: string } {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'roster-design-')));
  mkdirSync(join(dir, 'work'));
  mkdirSync(join(dir, 'out', 'mcp'), { recursive: true });
  const work = join(dir, 'work', 'chair.blend');
  return { dir, work, out: join(dir, 'out', 'mcp'), head: `import bpy\nif bpy.data.filepath != "${work}": raise RuntimeError("開いている作品が違う")\n` };
}

describe('blenderCodeProblem（execute_blender_code の code の照らし）', () => {
  test('照らしの 2 行の後の、場面の問いと一手は通す（注と空の行は飛ばす）', () => {
    const d = design();
    expect(blenderCodeProblem(`${d.head}result = {"n": len(bpy.data.objects)}`, d.dir)).toBeUndefined();
    expect(blenderCodeProblem(`# 椅子の脚を伸ばす\n\n${d.head}bpy.data.objects["Leg"].scale.z = 1.2`, d.dir)).toBeUndefined();
  });

  test.each([
    ['頭が無い', 'bpy.data.objects["Leg"].scale.z = 1.2', /頭に、開いている作品を照らす 2 行/],
    ['import bpy だけ', 'import bpy\nresult = 1', /頭に、開いている作品を照らす 2 行/],
    ['assert で照らす', 'import bpy\nassert bpy.data.filepath == "/x/work/a.blend"', /assert でなく if と raise/],
    ['照らしが 2 行目でない', 'import bpy\nx = 1\nif bpy.data.filepath != "/x/work/a.blend": raise RuntimeError("違う")', /頭に、開いている作品を照らす 2 行/],
  ])('照らしの 2 行が無いと断る: %s', (_, code, reason) => {
    expect(blenderCodeProblem(code, design().dir)).toMatch(reason);
  });

  test('照らしの path は、作品の work/ の直下の .blend の絶対の path だけ', () => {
    const d = design();
    for (const path of [join(d.dir, 'src', 'chair.blend'), 'work/chair.blend', join(d.dir, 'work', 'sub', 'chair.blend'), join(d.dir, 'work', 'chair.txt'), `${d.dir}/work/../work/chair.blend`, '/other/designs/t-x/work/chair.blend']) {
      expect(blenderCodeProblem(`import bpy\nif bpy.data.filepath != "${path}": raise RuntimeError("違う")\nresult = 1`, d.dir), path).toMatch(/照らしの行の path/);
    }
  });

  test.each([
    ['bpy.ops.render.render(write_still=True)', /bpy\.ops\.render: 描き/],
    ['bpy.ops.render.opengl()', /bpy\.ops\.render/],
    ['bpy.ops.wm.save_mainfile()', /save_mainfile: 今の file への上書き/],
    ['bpy.ops.wm.open_mainfile(filepath="/x.blend")', /open_mainfile: 作品の開き替え/],
    ['bpy.ops.wm.revert_mainfile()', /revert_mainfile/],
    ['bpy.ops.wm.read_homefile()', /read_homefile/],
    ['bpy.ops.wm.read_factory_settings()', /read_factory_settings/],
    ['bpy.ops.wm.save_userpref()', /save_userpref: 設定/],
    ['bpy.context.preferences.view.show_splash = False', /preferences: 設定/],
    ['bpy.ops.preferences.addon_disable(module="x")', /preferences|addon_disable/],
    ['bpy.ops.wm.quit_blender()', /quit_blender: Blender を終わらせる/],
    ['bpy.ops.export_scene.gltf(filepath="/x.glb")', /export_scene: 書き出し/],
    ['bpy.ops.wm.obj_export(filepath="/x.obj")', /obj_export: 書き出し/],
    ['bpy.data.libraries.write("/x.blend", set())', /libraries\.write: 書き出し/],
    ['bpy.data.images["a"].save_render("/x.png")', /save_render: 書き出し/],
    ['import os\nos.remove("/x")', /os\.remove: file・process・通信/],
    ['open("/x", "w").write("y")', /open\(: file・process・通信/],
    ['import subprocess', /subprocess/],
    ['exec("x")', /exec\(/],
    // review-11 の指摘 1。
    ['bpy.ops.wm.save_homefile()', /save_homefile: 設定/],
    ['bpy.ops.wm.read_userpref()', /read_userpref: 設定/],
    ['bpy.ops.script.python_file_run(filepath="/x.py")', /python_file_run: ほかの file・text の Python/],
    ['bpy.utils.execfile("/x.py")', /execfile: ほかの file・text の Python/],
    ['bpy.ops.script.reload()', /reload: ほかの file・text の Python/],
    ['bpy.ops.file.unpack_all(method="WRITE_LOCAL")', /unpack_all: 埋めた file の書き出し/],
    ['bpy.ops.wm.url_open(url="https://example.invalid")', /url_open: 埋めた file の書き出し・URL/],
    ['import os\nos.kill(1, 9)', /os\.kill: file・process・通信/],
    ['import os\nos.execv("/bin/sh", [])', /os\.execv: file・process・通信/],
    ['import os\nos._exit(0)', /os\._exit: file・process・通信/],
    ['from os import system', /from os import: file・process・通信/],
    ['import ctypes', /ctypes/],
    ['import tempfile', /tempfile/],
    ['import importlib', /importlib/],
    ['import runpy', /runpy/],
    ['import multiprocessing', /multiprocessing/],
    ['import webbrowser', /webbrowser/],
    ['import http.client', /http: file・process・通信/],
    // review-12 の提案 2。
    ['bpy.ops.text.run_script()', /text\.run_script: ほかの file・text の Python/],
    ['bpy.data.texts["t"].as_module()', /as_module: ほかの file・text の Python/],
    ['bpy.ops.text.save_as(filepath="/x.py")', /text\.save_as: text の書き出し/],
    ['import os as o\no.remove("/x")', /import os as: file・process・通信/],
  ])('止める字は断る: %s', (body, reason) => {
    const d = design();
    expect(blenderCodeProblem(`${d.head}${body}`, d.dir)).toMatch(reason);
  });

  test('os は os.path. だけを通す（保存の成否を見る os.path.isfile など）', () => {
    const d = design();
    expect(blenderCodeProblem(`${d.head}import os\nok = os.path.isfile("${join(d.out, 'a.blend')}")`, d.dir)).toBeUndefined();
  });

  test('save_as_mainfile は、out/mcp/ の下のまだ無い .blend への copy=True の写しだけを通す', () => {
    const d = design();
    const save = (args: string): string | undefined => blenderCodeProblem(`${d.head}r = bpy.ops.wm.save_as_mainfile(${args})\nif r != {"FINISHED"}: raise RuntimeError("保存できない")`, d.dir);
    const fresh = join(d.out, 'chair-20270101T0000Z.blend');
    expect(save(`filepath="${fresh}", copy=True`)).toBeUndefined();
    expect(save(`copy=True, filepath="${fresh}"`)).toBeUndefined();
    expect(save(`filepath="${fresh}"`)).toMatch(/save_as_mainfile\(filepath="<絶対の path>", copy=True\) の形/);
    expect(save(`filepath="${fresh}", copy=False`)).toMatch(/の形/);
    expect(save(`filepath=path, copy=True`)).toMatch(/の形/);
    expect(save(`filepath="${fresh}", copy=True, compress=True`)).toMatch(/の形/);
    expect(save(`filepath="out/mcp/a.blend", copy=True`)).toMatch(/\.\. の無い絶対の path/);
    expect(save(`filepath="${d.out}/../mcp/a.blend", copy=True`)).toMatch(/\.\. の無い絶対の path/);
    expect(save(`filepath="${join(d.out, 'a.glb')}", copy=True`)).toMatch(/\.blend の file/);
    expect(save(`filepath="${d.work}", copy=True`)).toMatch(/の下ではありません/);
    expect(save(`filepath="${join(d.dir, 'out', 'a.blend')}", copy=True`)).toMatch(/の下ではありません/);
    // 在る file（開いている file と同じ path も）には保存しない。
    writeFileSync(join(d.out, 'old.blend'), '');
    expect(save(`filepath="${join(d.out, 'old.blend')}", copy=True`)).toMatch(/在る file です/);
    writeFileSync(d.work, '');
    expect(save(`filepath="${d.work}", copy=True`)).toMatch(/在る file です/);
    // out/mcp/ の中の symlink の folder で外へ出る先は、解いた先で断る。
    symlinkSync(join(d.dir, 'work'), join(d.out, 'link'));
    expect(save(`filepath="${join(d.out, 'link', 'x.blend')}", copy=True`)).toMatch(/symlink を解いた先/);
    // 2 つ目の保存の先も照らす。
    expect(blenderCodeProblem(`${d.head}bpy.ops.wm.save_as_mainfile(filepath="${fresh}", copy=True)\nbpy.ops.wm.save_as_mainfile(filepath="${join(d.out, 'old.blend')}", copy=True)`, d.dir)).toMatch(/在る file です/);
  });
});

describe('judgeBlenderMcp', () => {
  const call = (tool: string, input: Record<string, unknown> = {}): string => JSON.stringify({ tool_name: `mcp__blender__${tool}`, tool_input: input });

  test('blenderMcpCall: blender の MCP の呼びだけを読み、欄の名を並べる', () => {
    expect(blenderMcpCall(call('execute_blender_code', { code: 'x' }))).toEqual({ tool: 'execute_blender_code', fields: ['code'], code: 'x' });
    expect(blenderMcpCall(call('get_blendfile_summary_path_info'))).toEqual({ tool: 'get_blendfile_summary_path_info', fields: [] });
    expect(blenderMcpCall(JSON.stringify({ tool_name: 'mcp__openmetadata__search_metadata', tool_input: {} }))).toBeUndefined();
    expect(blenderMcpCall(JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'ls' } }))).toBeUndefined();
  });

  test('待ち受けが無ければ、読むだけの道具も断る。在れば読むだけの道具は照らさずに通す', () => {
    const read = blenderMcpCall(call('get_objects_summary'))!;
    expect(judgeBlenderMcp(read, { ok: false, reason: '無い' }, '/p', 't-vd12')).toEqual({ allow: false, reason: 'Blender の MCP の呼び（get_objects_summary）は止めます: 無い' });
    expect(judgeBlenderMcp(read, { ok: true }, '/p', 't-vd12')).toEqual({ allow: true });
  });

  test('照らしていない道具は、待ち受けが在っても断る（*_for_cli・render_*_to_path・バージョンを上げて増えた物。review-11 の指摘 4）', () => {
    for (const tool of ['execute_blender_code_for_cli', 'get_blendfile_summary_path_info_for_cli', 'render_viewport_to_path', 'render_thumbnail_to_path', 'new_tool_in_next_version']) {
      expect(judgeBlenderMcp(blenderMcpCall(call(tool))!, { ok: true }, '/p', 't-vd12'), tool).toMatchObject({ allow: false, reason: expect.stringContaining(`道具 ${tool} は、guard が照らしていないので止めます`) as string });
    }
    for (const tool of ['get_blendfile_summary_path_info', 'get_screenshot_of_area_as_image', 'jump_to_view3d_object_by_name', 'search_manual_docs']) {
      expect(judgeBlenderMcp(blenderMcpCall(call(tool))!, { ok: true }, '/p', 't-vd12'), tool).toEqual({ allow: true });
    }
  });

  test('execute_blender_code は、作品の folder（<組織の folder>/designs/<Key>）で照らす。Key が無ければ断る', () => {
    const project = realpathSync(mkdtempSync(join(tmpdir(), 'roster-org-')));
    const work = join(designDir(project, 't-vd12'), 'work', 'chair.blend');
    const code = `import bpy\nif bpy.data.filepath != "${work}": raise RuntimeError("違う")\nresult = 1`;
    const exec = blenderMcpCall(call('execute_blender_code', { code }))!;
    expect(judgeBlenderMcp(exec, { ok: true }, project, 't-vd12')).toEqual({ allow: true });
    expect(judgeBlenderMcp(exec, { ok: true }, project, 't-other')).toMatchObject({ allow: false, reason: expect.stringMatching(/照らしの行の path/) as string });
    expect(judgeBlenderMcp(exec, { ok: true }, project, undefined)).toMatchObject({ allow: false, reason: expect.stringMatching(/課題の Key が分からない/) as string });
    expect(judgeBlenderMcp(blenderMcpCall(call('execute_blender_code', { code: 1 }))!, { ok: true }, project, 't-vd12')).toMatchObject({ allow: false, reason: expect.stringMatching(/code を字で読めません/) as string });
  });
});

describe('guard（hook）で blender の MCP の呼びを見る', () => {
  const LSOF = 'lsof -nP -iTCP:9876 -sTCP:LISTEN';

  test('待ち受けが無ければ断り、guard.jsonl と blender-mcp.jsonl に残す。blender-mcp.jsonl は道具の名と欄の名だけ', async () => {
    const w = world();
    w.answers.set(LSOF, lsof([], 1));
    const vd = w.role('t-vd12', 'file:2', { ROSTER_ROLE: 'visual-designer' });
    const stdin = JSON.stringify({ tool_name: 'mcp__blender__execute_blender_code', tool_input: { code: 'import bpy\nSECRET_CODE' } });
    const verdict = await guard(vd, stdin);
    expect(verdict).toMatchObject({ allow: false, reason: expect.stringMatching(/^Blender の MCP の呼び（execute_blender_code）は止めます: 127\.0\.0\.1:9876 に待ち受けがありません/) as string });
    expect(vd.state.lines<{ tool: string, fields: string[], allow: boolean, by: string }>('blender-mcp.jsonl')).toEqual([expect.objectContaining({ by: 't-vd12', tool: 'execute_blender_code', fields: ['code'], allow: false })]);
    expect(readFileSync(join(vd.state.dir, 'blender-mcp.jsonl'), 'utf8')).not.toContain('SECRET_CODE');
    expect(vd.state.lines<{ command: string }>('guard.jsonl').at(-1)?.command).toBe('mcp__blender__execute_blender_code');
  });

  test('待ち受けが在り、照らしの行が合えば通して記録する。照らしの無い code は断る', async () => {
    const w = world();
    w.answers.set(LSOF, ONE);
    const vd = w.role('t-vd12', 'file:2', { ROSTER_ROLE: 'visual-designer' });
    const work = join(w.project, 'designs', 't-vd12', 'work', 'chair.blend');
    const ok = JSON.stringify({ tool_name: 'mcp__blender__execute_blender_code', tool_input: { code: `import bpy\nif bpy.data.filepath != "${work}": raise RuntimeError("違う")\nresult = 1` } });
    expect(await guard(vd, ok)).toEqual({ allow: true });
    const bare = JSON.stringify({ tool_name: 'mcp__blender__execute_blender_code', tool_input: { code: 'import bpy\nbpy.ops.render.render()' } });
    expect(await guard(vd, bare)).toMatchObject({ allow: false, reason: expect.stringMatching(/照らす 2 行/) as string });
    expect(await guard(vd, JSON.stringify({ tool_name: 'mcp__blender__get_objects_summary', tool_input: {} }))).toEqual({ allow: true });
    expect(vd.state.lines<{ tool: string, allow: boolean }>('blender-mcp.jsonl').map(r => [r.tool, r.allow])).toEqual([['execute_blender_code', true], ['execute_blender_code', false], ['get_objects_summary', true]]);
  });

  test('保存は、hook を通しても作品の out/mcp/ の下のまだ無い名だけを通す（out/mcp/ の外の新しい名は断る。AI-136 の段 5 の試しで確かめていなかった形）', async () => {
    const w = world();
    w.answers.set(LSOF, ONE);
    const vd = w.role('t-vd12', 'file:2', { ROSTER_ROLE: 'visual-designer' });
    const design = join(w.project, 'designs', 't-vd12');
    const head = `import bpy\nif bpy.data.filepath != "${join(design, 'work', 'chair.blend')}": raise RuntimeError("違う")\n`;
    const save = async (target: string) => guard(vd, JSON.stringify({ tool_name: 'mcp__blender__execute_blender_code', tool_input: { code: `${head}bpy.ops.wm.save_as_mainfile(filepath="${target}", copy=True)` } }));
    const outside = /^execute_blender_code は止めます: 保存の先（.+）が .+\/designs\/t-vd12\/out\/mcp\/ の下ではありません/;
    expect(await save(join(design, 'out', 'mcp', 'chair-20270101T0000Z.blend'))).toEqual({ allow: true });
    for (const target of [
      join(design, 'work', 'chair-20270101T0000Z.blend'),
      join(design, 'chair-20270101T0000Z.blend'),
      join(design, 'out', 'chair-20270101T0000Z.blend'),
      join(w.project, 'designs', 't-other', 'out', 'mcp', 'chair-20270101T0000Z.blend'),
    ]) expect(await save(target)).toMatchObject({ allow: false, reason: expect.stringMatching(outside) as string });
    expect(vd.state.lines<{ allow: boolean }>('blender-mcp.jsonl').map(r => r.allow)).toEqual([true, false, false, false, false]);
  });

  test('ほかの MCP の道具には lsof を流さない', async () => {
    const w = world();
    const se = w.role('t-x7k2', 'file:2');
    await guard(se, JSON.stringify({ tool_name: 'mcp__openmetadata__search_metadata', tool_input: { query: 'x' } }));
    expect(w.calls.some(c => c.cmd === 'lsof')).toBe(false);
  });
});

describe('(14) Bash から 9876 に繋ぐ字', () => {
  test.each([
    'nc 127.0.0.1 9876',
    'echo x | nc localhost 9876',
    'exec 3<>/dev/tcp/127.0.0.1/9876',
    'python3 -c "import socket; s=socket.create_connection((\'127.0.0.1\', 9876))"',
    'curl http://127.0.0.1:9876/',
    'socat - TCP:127.0.0.1:9876',
    'sh -c "nc 127.0.0.1 9876"',
    // review-11 の指摘 3: 命令を流す roster の命令の -- の後ろは見る。
    'roster infra run review -- nc 127.0.0.1 9876',
    'roster review run --repo roster -- sh -c "nc 127.0.0.1 9876"',
  ])('止める: %s', (command) => {
    expect(blenderPortCommand(command)).toBe(true);
  });

  test.each([
    'lsof -nP -iTCP:9876 -sTCP:LISTEN',
    'nc -z 127.0.0.1 19876',
    'curl http://127.0.0.1:8801/x',
    'roster ask tpm "nc で 9876 に繋がず、socket も使いません"',
    'grep -n 9876 cli/src/guard-blender-mcp.ts',
  ])('通す: %s', (command) => {
    expect(blenderPortCommand(command)).toBe(false);
  });

  test('judge が断る（どの役でも）', () => {
    const asked = { command: 'nc 127.0.0.1 9876', role: 'software-engineer' as const, project: 'p', config: { infra: {}, trackers: { jira: [], github: [] } }, approvals: {}, now: new Date() };
    expect(judge(asked)).toMatchObject({ allow: false, reason: expect.stringMatching(/Blender の MCP の口（127\.0\.0\.1:9876）に Bash から繋ぐ命令は止めます/) as string });
    expect(judge({ ...asked, role: 'devops-engineer' }).allow).toBe(false);
  });
});

describe('(14) Bash から blender-mcp を起こす命令', () => {
  test.each([
    'blender-mcp',
    '/Users/me/.local/bin/blender-mcp',
    'scripts/blender-mcp < req.jsonl',
    'BLENDER_MCP_PORT=9876 blender-mcp',
    'env BLENDER_MCP_HOST=127.0.0.1 blender-mcp',
    'sh scripts/blender-mcp',
    'uv tool run blender-mcp',
    'uv run --with x blender-mcp',
    'uvx blender-mcp',
    'cd /r && ./scripts/blender-mcp',
    // review-11 の指摘 2。
    'timeout 5 scripts/blender-mcp',
    'timeout -s KILL 5 blender-mcp',
    '. scripts/blender-mcp',
    'source scripts/blender-mcp',
    'nohup blender-mcp &',
    'env -u X blender-mcp',
    'uvx --from git+https://example.invalid/blender_mcp@dbbf836#subdirectory=mcp blender-mcp',
    'npx -y x blender-mcp',
    'python -m blmcp',
    'python3 -mblmcp',
    '/Users/me/.local/share/uv/tools/blender-mcp/bin/python -m blmcp --transport stdio',
    'roster heavy run -- blender-mcp',
    'roster infra run review -- timeout 5 scripts/blender-mcp',
  ])('止める: %s', (command) => {
    expect(blenderServerCommand(command)).toBe(true);
  });

  test.each([
    'uv tool list',
    'uv tool install --from git+https://example.invalid/blender_mcp@dbbf836#subdirectory=mcp blender-mcp',
    'shellcheck scripts/blender-mcp',
    'cat scripts/blender-mcp',
    'git add scripts/blender-mcp',
    'roster mcp check',
    'roster ask tpm "scripts/blender-mcp を python -m blmcp で起こさない"',
    'ls ~/.local/share/uv/tools/blender-mcp/bin',
    // review-12 の提案 1。
    'sh -c \'cat scripts/blender-mcp\'',
  ])('通す: %s', (command) => {
    expect(blenderServerCommand(command)).toBe(false);
  });

  test('judge が断る', () => {
    const asked = { command: 'scripts/blender-mcp', role: 'visual-designer' as const, project: 'p', config: { infra: {}, trackers: { jira: [], github: [] } }, approvals: {}, now: new Date() };
    expect(judge(asked)).toMatchObject({ allow: false, reason: expect.stringMatching(/Blender の MCP の server（blender-mcp）を Bash から起こす命令は止めます/) as string });
  });
});

describe('作り物の Blender の MCP の server（test/fixtures/fake-blender-mcp）', () => {
  test('initialize・tools/list に答え、tools/call の道具の名だけを file に書く', async () => {
    const log = join(realpathSync(mkdtempSync(join(tmpdir(), 'roster-fake-mcp-'))), 'calls.log');
    const child = spawn(join(import.meta.dirname, 'fixtures', 'fake-blender-mcp'), [], { env: { ...process.env, FAKE_BLENDER_MCP_LOG: log }, stdio: ['pipe', 'pipe', 'inherit'] });
    const replies: Record<string, unknown>[] = [];
    const done = new Promise<void>((resolve) => {
      let out = '';
      child.stdout.on('data', (c: Buffer) => {
        out += c.toString();
        const lines = out.split('\n');
        out = lines.pop() ?? '';
        for (const line of lines) replies.push(JSON.parse(line) as Record<string, unknown>);
        if (replies.length === 3) resolve();
      });
    });
    for (const m of [
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } },
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      { jsonrpc: '2.0', id: 2, method: 'tools/list' },
      { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'execute_blender_code', arguments: { code: 'SECRET_CODE' } } },
    ]) child.stdin.write(`${JSON.stringify(m)}\n`);
    await done;
    child.kill();
    expect(replies.map(r => r.id)).toEqual([1, 2, 3]);
    expect((replies[1]?.result as { tools: { name: string }[] }).tools.map(t => t.name)).toEqual(['execute_blender_code', 'get_blendfile_summary_path_info']);
    expect(readFileSync(log, 'utf8')).toBe('execute_blender_code\n');
  });
});
