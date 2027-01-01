// guard (14): HUMAN の画面の Blender を MCP で触る呼びの見張り（AI-136 の案 C。計画の「守り」の (b)〜(d)）。
// 公式の Blender MCP の add-on は 127.0.0.1:9876 で待ち受け、認証無しで受けた code を exec する。そこで guard は、blender の MCP の呼びのたびに:
// (b) 待ち受けが 127.0.0.1:9876 に Blender の 1 つだけかを lsof で見る（無い・2 つ以上・番地が違う・Blender でない・lsof が落ちた・読めないは断る）、
// (c) execute_blender_code の code の頭に、開いている作品を照らす 2 行を求め、保存は <作品>/out/mcp/ の新しい file への写し（copy=True）だけを通し、
//     今の file への上書き・開き替え・設定の書き込み・書き出しの字を断る、
// (d) 描き（bpy.ops.render）の字を断る（描きは CLI で、CPU の割り当ての内）。
// 通す道具は、読むだけ・画面を写すだけ・視点を動かすだけと確かめた物（READ_TOOLS）と execute_blender_code だけ（設定の deny の書き漏らし・バージョンを上げて増えた道具も断る）。
// 作品の folder は組織の folder（findOrg）の designs/<課題の Key>。
// どれも字の検査なので、書き方を替えれば回れる（うっかりを止める守り）。呼びは、道具の名と tool_input の欄の名だけを blender-mcp.jsonl に残す（code や作品の中身は残さない）。
// Bash から 9876 に繋ぐ字も止める（blenderPortCommand。guard.ts の judge が見る）。
import { existsSync, lstatSync, realpathSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, normalize, sep } from 'node:path';
import type { ExecResult } from './exec.ts';
import type { Verdict } from './guard.ts';
import { BLENDER_NAMES } from './heavy-blender.ts';
import { PREFIX_NAMES, rawCommands, splitCommands } from './shell.ts';

/** 設定の mcp 欄の Blender の MCP の名（道具は `mcp__blender__<道具>`）。 */
export const BLENDER_MCP = 'blender';
/** add-on が待ち受ける口（HUMAN が手順 A で Host を 127.0.0.1 にし、Port は既定のまま）。 */
export const BLENDER_MCP_PORT = 9876;
const PREFIX = `mcp__${BLENDER_MCP}__`;
/** code を Blender で流す道具（照らしの 2 行を求める）。 */
const CODE_TOOL = 'execute_blender_code';
/**
 * 照らさずに通す道具: 公式の repo（commit dbbf836）の mcp/blmcp/tools/ で、決まった中身を問うだけ・画面を写すだけ（一時の folder だけに書く）・
 * 視点を動かすだけと読んだ物。ここに無い道具（*_for_cli の 6 つ・render_*_to_path の 2 つ・バージョンを上げて増えた物）は、設定の deny に書き漏らしても断る。
 */
const READ_TOOLS = new Set([
  'get_blendfile_summary_datablocks',
  'get_blendfile_summary_missing_files',
  'get_blendfile_summary_of_linked_libraries',
  'get_blendfile_summary_path_info',
  'get_blendfile_summary_usage_guess',
  'get_object_detail_summary',
  'get_objects_summary',
  'get_python_api_docs',
  'search_api_docs',
  'search_manual_docs',
  'get_screenshot_of_area_as_image',
  'get_screenshot_of_window_as_image',
  'get_screenshot_of_window_as_json',
  'jump_to_tab_by_name',
  'jump_to_tab_by_space_type',
  'jump_to_view3d_object_by_name',
  'jump_to_view3d_object_data_by_name',
]);

/** lsof の出力を読んだ結果。ok でなければ、断る訳。 */
export type Listening = { ok: true } | { ok: false, reason: string };

/** 待ち受けを見る命令の引数（`lsof -nP -iTCP:9876 -sTCP:LISTEN`）。 */
export const LSOF_ARGS = ['-nP', `-iTCP:${BLENDER_MCP_PORT}`, '-sTCP:LISTEN'];
/** lsof を待つ上限（hook の中なので短く）。 */
export const LSOF_TIMEOUT_MS = 5_000;

const ASK_HUMAN = 'Director に「HUMAN に Blender の MCP の待ち受けを始めてもらう」を roster ask tpm で頼んでください';
const ASK_HOST = 'Director に「HUMAN に add-on の Host を 127.0.0.1 にしてもらう」を roster ask tpm で頼んでください';

/**
 * `lsof -nP -iTCP:9876 -sTCP:LISTEN` の出力を読み、待ち受けが 127.0.0.1:9876 に Blender の 1 つだけかを見る。
 * lsof は当たりが無いと 1 で終わり何も出さない（待ち受けが無い）。起こせない（127）・時間切れ・そのほかの落ち・頭の行の無い出力・欄の足りない行は断る。
 */
export function blenderListening(run: ExecResult): Listening {
  if (run.timedOut === true || run.status === 127) return { ok: false, reason: `待ち受けを lsof で見られません（${run.stderr.trim().split('\n')[0] ?? ''}）。見られない間は通しません` };
  const lines = run.stdout.split('\n').filter(l => l.trim() !== '');
  if (run.status === 1 && lines.length === 0) return { ok: false, reason: `127.0.0.1:${BLENDER_MCP_PORT} に待ち受けがありません。${ASK_HUMAN}` };
  if (run.status !== 0) return { ok: false, reason: `待ち受けを見る lsof が ${run.status} で終わりました。見られない間は通しません` };
  const [head, ...rows] = lines;
  if (head === undefined || !/^COMMAND\s+PID\s/.test(head) || rows.length === 0) return { ok: false, reason: 'lsof の出力を読めません。読めない間は通しません' };
  if (rows.length > 1) return { ok: false, reason: `${BLENDER_MCP_PORT} の待ち受けが ${rows.length} つあります（1 つだけの時に通します）。${ASK_HUMAN}（ほかの待ち受けを止めてから）` };
  const cols = (rows[0] ?? '').trim().split(/\s+/);
  const name = cols.at(-2) === undefined || cols.at(-1) !== '(LISTEN)' ? undefined : cols.at(-2);
  if (cols.length < 10 || name === undefined) return { ok: false, reason: 'lsof の出力を読めません。読めない間は通しません' };
  if (!BLENDER_NAMES.has(cols[0] ?? '')) return { ok: false, reason: `${BLENDER_MCP_PORT} で待ち受けているのは Blender でない process です（${cols[0] ?? '?'}）。code を送りません` };
  if (name !== `127.0.0.1:${BLENDER_MCP_PORT}`) return { ok: false, reason: `Blender の待ち受けの番地が 127.0.0.1 ではありません（${name}）。${ASK_HOST}` };
  return { ok: true };
}

/** 作品の folder（`<組織の folder>/designs/<課題の Key>`）。 */
export const designDir = (project: string, key: string): string => join(project, 'designs', key);

/** 作品の照らしの 2 行（code の頭に書く形）。 */
const CHECK_LINE = /^if bpy\.data\.filepath != "([^"\\]+)": raise RuntimeError\("[^"\\]*"\)$/;

/**
 * 止める字（今の file への上書き・開き替え・設定の書き込み・add-on の外し・終わり・書き出し・描き、と Python の外へ出る道）。
 * save_as_mainfile は別に照らす（下の saveTargets）。
 */
const FORBIDDEN: [RegExp, string][] = [
  [/\bbpy\.ops\.render\b|\bops\.render\./, '描き（bpy.ops.render）は CLI で、CPU の割り当ての内で流します（計画の (d)）'],
  [/\bsave_mainfile\b/, '今の file への上書き（save_mainfile）。保存は out/mcp/ の新しい file へ save_as_mainfile(filepath="…", copy=True) で'],
  [/\b(?:open_mainfile|revert_mainfile|read_homefile|read_factory_settings|recover_last_session|recover_auto_save)\b/, '作品の開き替え・読み直し'],
  [/\b(?:save_userpref|preferences|save_homefile|read_\w*userpref)\b/, '設定（preferences・startup.blend）の書き込み・読み直し'],
  [/\b(?:python_file_run|execfile|reload|as_module)\b|\btext\.run_script\b/, 'ほかの file・text の Python を流す・読み直す手（照らしを回る）'],
  [/\btext\.save\w*\b/, 'text の書き出し'],
  [/\bunpack_\w+|\burl_open\b/, '埋めた file の書き出し・URL を開く手'],
  [/\baddon_(?:disable|enable|remove|install)\b|\bextension_\w+\b/, 'add-on・extension の入れ替え'],
  [/\bquit_blender\b|\bsys\.exit\b/, 'Blender を終わらせる手'],
  [/\bexport_\w+|\w+_export\b|\blibraries\.write\b|\bsave_render\b|\bimage\.save\w*\b|\.save\(/, '書き出し（.glb などは保存した写しから CLI で）'],
  // os は os.path.（path の字を扱う・在るかを見る）だけを通す。from os import … も止める。
  [/\bopen\(|\b(?:subprocess|shutil|socket|urllib|requests|pathlib|ctypes|multiprocessing|importlib|runpy|tempfile|webbrowser|http|ftplib|smtplib|asyncio|threading|signal|pty|pickle|marshal)\b|\bos\.(?!path\.)\w+|\bfrom\s+os\s+import\b|\bimport\s+os\s+as\b|\b__import__\b|\b(?:exec|eval|compile)\(/, 'file・process・通信を直に触る Python'],
];

/** save_as_mainfile の呼び 1 つの字（filepath と copy=True だけを、字で書いた形）。 */
const SAVE_AS = /save_as_mainfile\(\s*(?:filepath\s*=\s*"([^"\\]*)"\s*,\s*copy\s*=\s*True|copy\s*=\s*True\s*,\s*filepath\s*=\s*"([^"\\]*)")\s*,?\s*\)/g;

/** symlink を解いた path（まだ無い名は、在るいちばん近い親を解いて足す）。 */
function resolved(path: string): string {
  const rest: string[] = [];
  let dir = path;
  while (!existsSync(dir) && dirname(dir) !== dir) {
    rest.unshift(basename(dir));
    dir = dirname(dir);
  }
  return join(realpathSync.native(dir), ...rest);
}

/** 保存の先 1 つを照らす（通すなら undefined）。 */
function saveTargetProblem(path: string, outDir: string): string | undefined {
  if (!isAbsolute(path) || path.split(/[\\/]/).includes('..') || normalize(path) !== path) return `保存の先（${path}）は、.. の無い絶対の path を字で書いてください`;
  if (!path.endsWith('.blend')) return `保存の先（${path}）は .blend の file にしてください`;
  if (existsSync(path) || isLink(path)) return `保存の先（${path}）は在る file です。在る file には保存しません（<名>-<UTC の時刻>.blend の新しい名で）`;
  const out = resolved(outDir);
  const real = resolved(path);
  if (!real.startsWith(`${out}${sep}`)) return `保存の先（${path}）が ${outDir}/ の下ではありません（symlink を解いた先: ${real}）`;
  return undefined;
}

const isLink = (path: string): boolean => {
  try {
    return lstatSync(path).isSymbolicLink();
  }
  catch {
    return false;
  }
};

/**
 * execute_blender_code の code を照らす（通すなら undefined、断るなら訳）。
 * 頭の 2 行（`import bpy` と、開いている作品が `<作品>/work/` の file かを照らす if の行）・止める字・save_as_mainfile の先を見る。
 */
export function blenderCodeProblem(code: string, design: string): string | undefined {
  const lines = code.split('\n').map(l => l.trim()).filter(l => l !== '' && !l.startsWith('#'));
  const opened = CHECK_LINE.exec(lines[1] ?? '')?.[1];
  const work = join(design, 'work');
  if (lines[0] !== 'import bpy' || opened === undefined) {
    return `code の頭に、開いている作品を照らす 2 行を書いてください: import bpy ／ if bpy.data.filepath != "${work}/<名>.blend": raise RuntimeError("開いている作品が違う")（assert でなく if と raise で）`;
  }
  if (!isAbsolute(opened) || opened.split('/').includes('..') || dirname(opened) !== work || !opened.endsWith('.blend')) {
    return `照らしの行の path（${opened}）は、${work}/ の直下の .blend を絶対の path で書いてください`;
  }
  for (const [re, what] of FORBIDDEN) {
    const hit = re.exec(code)?.[0];
    if (hit !== undefined) return `code に止める字があります（${hit}: ${what}）`;
  }
  const calls = (code.match(/save_as_mainfile/g) ?? []).length;
  const targets = [...code.matchAll(SAVE_AS)].map(m => m[1] ?? m[2] ?? '');
  if (targets.length !== calls) return 'save_as_mainfile は、save_as_mainfile(filepath="<絶対の path>", copy=True) の形（path は字で、変数・式にしない）でだけ書けます';
  for (const target of targets) {
    const problem = saveTargetProblem(target, join(design, 'out', 'mcp'));
    if (problem !== undefined) return problem;
  }
  return undefined;
}

/** blender の MCP の呼び 1 つ（hook の入力から読んだ物）。 */
export interface BlenderMcpCall {
  /** 道具の名（mcp__blender__ を外した物）。 */
  tool: string
  /** tool_input の欄の名（中身は持たない）。 */
  fields: string[]
  /** execute_blender_code の code（字でなければ undefined）。 */
  code?: string
}

/** hook の入力が blender の MCP の呼びなら、その中身（ほかの道具なら undefined）。 */
export function blenderMcpCall(stdin: string): BlenderMcpCall | undefined {
  const input = JSON.parse(stdin) as { tool_name?: unknown, tool_input?: unknown };
  if (typeof input.tool_name !== 'string' || !input.tool_name.startsWith(PREFIX)) return undefined;
  const args = typeof input.tool_input === 'object' && input.tool_input !== null && !Array.isArray(input.tool_input) ? input.tool_input as Record<string, unknown> : {};
  const code = args.code;
  return { tool: input.tool_name.slice(PREFIX.length), fields: Object.keys(args).sort(), ...(typeof code === 'string' ? { code } : {}) };
}

/**
 * blender の MCP の呼びを通すか。待ち受けの確かめ（全ての道具）と、execute_blender_code の code の照らし。
 * key は呼んだメンバーの課題の Key（作品の folder を決める。無ければ断る）。
 */
export function judgeBlenderMcp(call: BlenderMcpCall, listening: Listening, project: string, key: string | undefined): Verdict {
  if (!listening.ok) return { allow: false, reason: `Blender の MCP の呼び（${call.tool}）は止めます: ${listening.reason}` };
  if (READ_TOOLS.has(call.tool)) return { allow: true };
  if (call.tool !== CODE_TOOL) return { allow: false, reason: `Blender の MCP の道具 ${call.tool} は、guard が照らしていないので止めます（通すのは、読むだけ・画面を写すだけ・視点を動かすだけと確かめた道具と、照らす execute_blender_code。heavy run の外で Blender を起こす *_for_cli と、HUMAN の Blender で描く render_*_to_path も止める）。要るなら roster ask tpm で頼んでください` };
  if (key === undefined || key === '') return { allow: false, reason: '課題の Key が分からないので、作品の folder を決められません。execute_blender_code は roster が起こしたメンバーからだけ通します' };
  if (call.code === undefined) return { allow: false, reason: 'execute_blender_code の code を字で読めません' };
  const problem = blenderCodeProblem(call.code, designDir(project, key));
  return problem === undefined ? { allow: true } : { allow: false, reason: `execute_blender_code は止めます: ${problem}` };
}

const PORT_WORD = new RegExp(`(?<![0-9])${BLENDER_MCP_PORT}(?![0-9])`);
const CONNECTS = /\b(?:nc|ncat|netcat|socat|telnet|curl|wget|websocat|http)\b|\/dev\/(?:tcp|udp)\/|\bsocket\b|\bconnect\(/;

/**
 * 単純な命令のうち、動かす語の並び。roster の命令は、本文に字が入る（roster ask tpm など）ので見ず、命令を流す形（infra run・review run・heavy run の `--` の後ろ）だけを見る。
 */
function runs(words: string[]): string[] {
  if (basename(words[0] ?? '') !== 'roster') return words;
  const dash = words.indexOf('--');
  return dash < 0 ? [] : words.slice(dash + 1);
}

/**
 * Bash の命令が、Blender の MCP の口（9876）に繋ぐ字か（単純な命令ごとに、9876 と nc・/dev/tcp・socket などの字が並ぶ）。lsof で見るのは通す。
 * 9876 は番号として入る字（PR の番号の URL など）でも、繋ぐ字と並べば止まる（止める方への誤り）。
 */
export function blenderPortCommand(command: string): boolean {
  if (!PORT_WORD.test(command)) return false;
  const simple = splitCommands(command);
  const parts = simple.length === 0 ? [command] : simple.map(runs).map(words => words.join(' '));
  return parts.some(part => PORT_WORD.test(part) && CONNECTS.test(part)) || (/\/dev\/(?:tcp|udp)\/[^\s/]+\/9876\b/.test(command));
}

/** MCP server の命令の名（uv tool で入れる物と、roster の scripts/blender-mcp）。 */
const SERVER_NAME = 'blender-mcp';
/** 後ろの語を動かす命令（旗の値を読み分けないので、後ろの語のどれかが blender-mcp なら起こすと見る）。前置きの名は shell.ts の表から（local-68 の (1)）。 */
const WRAPPERS: ReadonlySet<string> = new Set([...PREFIX_NAMES, 'sh', 'bash', 'zsh', 'dash', 'uvx', 'npx', 'pipx', '.', 'source']);
/** 公式の package の名（python -m blmcp で server が起きる）。 */
const SERVER_PACKAGE = 'blmcp';

/**
 * Bash の命令が、Blender の MCP の server（blender-mcp）を起こすか（頭の語か、包む命令・uv tool run・uv run の後ろの語）。
 * 起こした server は Claude Code の外で道具を出すので、optIn・roles・deny と guard の照らしを回れる（AI-136 の段 1 の review-7 の指摘 1）。バージョン・入れた所を見るのは roster mcp check と uv tool list。
 */
export function blenderServerCommand(command: string): boolean {
  // sh -c '…' の字のような空白を含む語は、命令の名でなく字なので見ない（中の命令は splitCommands が分けて見る）。
  const named = (w: string): boolean => !/\s/.test(w) && basename(w) === SERVER_NAME;
  // splitCommands は env・sudo などの前置きを旗の値まで外す（local-68）。前置きの後ろの語のどれかを見るため、前置きを残した rawCommands でも見る。
  return [...splitCommands(command), ...rawCommands(command)].map(runs).some((all) => {
    // 頭の VAR=値 は飛ばす。
    const start = all.findIndex(w => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(w));
    const words = start < 0 ? [] : all.slice(start);
    const head = basename(words[0] ?? '');
    // python -m blmcp・python -mblmcp（どの python・包む命令の後ろでも）。
    if (words.some((w, i) => w === `-m${SERVER_PACKAGE}` || (w === '-m' && words[i + 1] === SERVER_PACKAGE))) return true;
    if (named(words[0] ?? '')) return true;
    // uv run・uv tool run と包む命令は、後ろの語のどれかが blender-mcp なら起こすと見る。
    if (head === 'uv' && (words[1] === 'run' || (words[1] === 'tool' && words[2] === 'run'))) return words.slice(2).some(named);
    return WRAPPERS.has(head) && words.slice(1).some(named);
  });
}

/** Bash から blender-mcp を起こす命令を止めた訳。 */
export const BLENDER_SERVER_REASON = `Blender の MCP の server（${SERVER_NAME}）を Bash から起こす命令は止めます。Claude Code の外で道具を出すので、許し（roster assign --mcp ${BLENDER_MCP}）・役の限り・止める道具と、guard の照らしを回れるためです（AI-136）。Blender は、許された Visual Designer メンバーが MCP の道具（mcp__${BLENDER_MCP}__*）で触ります。つながるかは roster mcp check、入ったバージョンは uv tool list で見ます`;

/** Bash で 9876 に繋ぐ字を止めた訳。 */
export const BLENDER_PORT_REASON = `Blender の MCP の口（127.0.0.1:${BLENDER_MCP_PORT}）に Bash から繋ぐ命令は止めます。口に認証が無く、HUMAN の Blender に Python を流せるためです。Blender は、Director が許した Visual Designer メンバーが MCP の道具（mcp__${BLENDER_MCP}__*）で触ります（AI-136）。待ち受けを見るだけなら lsof ${LSOF_ARGS.join(' ')}`;
