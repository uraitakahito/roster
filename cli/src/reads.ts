// 起動時に読んだ物の照らし（local-114）: メンバーの会話の記録（Claude Code の jsonl）から読み込んだ指示の file と、Read・Bash で読んだ決まりの file を抜き、
// 役ごとの読むはずの物と照らす。ここは純粋な関数だけ（file を読む・置き場に送るのは commands/reads.ts）。
// 読む行は型で決めた物だけ（attachment の instructions・nested_memory・invoked_skills、system の compact_boundary、isMeta の skill の頭、Read・Bash の呼びと結果）。
// HUMAN の email が入る session_context の行は読まない。
import { createHash } from 'node:crypto';
import { basename, dirname, isAbsolute, join, normalize, resolve } from 'node:path';
import { shortenHome } from './home.ts';
import { maskSecrets } from './secrets.ts';

/** 指示の file の種類（Claude Code の instructions の files[].type。User・Project・Local・Managed と、auto memory の AutoMem）。 */
export type InstructionType = string;

/** 記録から抜いた出来事 1 つ。at は記録の時刻（ISO の字）、uuid は記録の行の id（圧縮の後も残した行かを見るため）。 */
export type Observed =
  | { kind: 'instructions', at: string, uuid: string, files: { path: string, type: InstructionType, content: string, hash?: string }[] }
  | { kind: 'nested', at: string, uuid: string, path: string, content: string, hash?: string }
  | { kind: 'skill', at: string, uuid: string, dir: string }
  | { kind: 'invoked-skills', at: string, uuid: string, names: string[] }
  | { kind: 'read', at: string, uuid: string, path: string, start: number, count: number, total: number }
  | { kind: 'bash', at: string, uuid: string, command: string, cwd: string, persisted: boolean }
  /** 控えに持つ形の Bash（命令の字の代わりに、読んだ file と読み方。`withoutContent` が作る）。 */
  | { kind: 'bash-reads', at: string, uuid: string, files: { path: string, read: BashRead }[] }
  | { kind: 'compact', at: string, uuid: string, preserved: string[] };

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string => typeof v === 'string' ? v : '';
const num = (v: unknown): number => typeof v === 'number' && Number.isFinite(v) ? v : 0;

/** skill を読み込んだ時の、isMeta の user 行の頭（Claude Code が SKILL.md の本文の前に付ける）。 */
const SKILL_HEAD = /^Base directory for this skill: (\S+)/;

/** user 行の字（content が字の時と、text の塊の並びの時）。 */
function userText(message: unknown): string {
  if (!isObj(message)) return '';
  const content = message.content;
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.map(part => isObj(part) && part.type === 'text' ? str(part.text) : '').join('');
}

/** tool_result の字（出力が persisted-output に保存されたかを見るため）。 */
function resultText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.map(part => isObj(part) ? str(part.text) : '').join('');
}

/** 結果をまだ見ていない Read・Bash の呼び（id ごと）。input は照らしに使う欄（Read の file_path・Bash の command）だけ。 */
export type PendingCalls = Map<string, { name: string, input: Record<string, unknown>, cwd: string }>;

/**
 * 記録の行（JSON を読んだ物の並び）から、照らしに使う出来事を抜く。読めない行・型の違う行は飛ばす。
 * Read・Bash は、呼び（assistant の tool_use）と結果（user の tool_result）を id で結ぶ。結果の無い呼び（まだ返っていない・中断）は数えない。
 * `calls` を渡すと、前に読んだ所の結果の無い呼びから続けて結び、読み終えた時に結果の無い呼びだけが残る（増えた所だけを読む sync が、
 * 呼びと結果が別の回に分かれても読みを落とさないため）。
 */
export function observe(lines: unknown[], calls: PendingCalls = new Map()): Observed[] {
  const out: Observed[] = [];
  for (const line of lines) {
    if (!isObj(line)) continue;
    const at = str(line.timestamp);
    const uuid = str(line.uuid);
    if (line.type === 'attachment' && isObj(line.attachment)) {
      const a = line.attachment;
      if (a.type === 'instructions' && Array.isArray(a.files)) {
        const files = a.files.filter(isObj).map(f => ({ path: str(f.path), type: str(f.type), content: str(f.content) })).filter(f => f.path !== '');
        out.push({ kind: 'instructions', at, uuid, files });
      }
      else if (a.type === 'nested_memory' && str(a.path) !== '') {
        out.push({ kind: 'nested', at, uuid, path: str(a.path), content: isObj(a.content) ? str(a.content.content) : '' });
      }
      else if (a.type === 'invoked_skills' && Array.isArray(a.skills)) {
        // 圧縮の後の skill の path は `projectSettings:<skill の名>` の形（file の path でない）なので、名（`:` と `/` の後ろ）で持つ。
        out.push({ kind: 'invoked-skills', at, uuid, names: a.skills.filter(isObj).map(s => (str(s.name) || str(s.path)).split(/[:/]/).at(-1) ?? '').filter(n => n !== '') });
      }
      continue;
    }
    if (line.type === 'system' && line.subtype === 'compact_boundary') {
      const meta = isObj(line.compactMetadata) ? line.compactMetadata : {};
      const kept = isObj(meta.preservedMessages) ? meta.preservedMessages : {};
      const preserved = Array.isArray(kept.allUuids) ? kept.allUuids.map(str).filter(u => u !== '') : [];
      out.push({ kind: 'compact', at, uuid, preserved });
      continue;
    }
    if (line.type === 'assistant' && isObj(line.message) && Array.isArray(line.message.content)) {
      for (const part of line.message.content) {
        if (isObj(part) && part.type === 'tool_use' && (part.name === 'Read' || part.name === 'Bash') && isObj(part.input)) {
          const input = part.name === 'Read' ? { file_path: part.input.file_path } : { command: part.input.command };
          calls.set(str(part.id), { name: str(part.name), input, cwd: str(line.cwd) });
        }
      }
      continue;
    }
    if (line.type !== 'user') continue;
    if (line.isMeta === true) {
      const head = SKILL_HEAD.exec(userText(line.message));
      if (head?.[1] !== undefined) out.push({ kind: 'skill', at, uuid, dir: head[1] });
      continue;
    }
    if (!isObj(line.message) || !Array.isArray(line.message.content)) continue;
    for (const part of line.message.content) {
      if (!isObj(part) || part.type !== 'tool_result') continue;
      const call = calls.get(str(part.tool_use_id));
      if (call === undefined) continue;
      calls.delete(str(part.tool_use_id));
      if (part.is_error === true) continue;
      if (call.name === 'Read') {
        const file = isObj(line.toolUseResult) && isObj(line.toolUseResult.file) ? line.toolUseResult.file : undefined;
        if (file === undefined) continue;
        out.push({ kind: 'read', at, uuid, path: str(file.filePath) || str(call.input.file_path), start: num(file.startLine) || 1, count: num(file.numLines), total: num(file.totalLines) });
      }
      else {
        out.push({ kind: 'bash', at, uuid, command: str(call.input.command), cwd: call.cwd || str(line.cwd), persisted: resultText(part.content).includes('<persisted-output>') });
      }
    }
  }
  return out;
}

/** Bash の命令 1 つで、ある file をどう読んだか。 */
export type BashRead = { how: 'full' } | { how: 'lines', ranges: [number, number][] } | { how: 'unknown-part' } | { how: 'touched' };

/** 字を shell の語に切る（'…'・"…" の引用を解く。$(…) は 1 つの語のまま残す）。演算子（; && || | 改行）は語として返す。 */
function words(command: string): string[] {
  const out: string[] = [];
  let cur = '';
  let had = false;
  const flush = (): void => {
    if (had) out.push(cur);
    cur = '';
    had = false;
  };
  for (let i = 0; i < command.length; i++) {
    const c = command[i] ?? '';
    if (c === '\'') {
      const end = command.indexOf('\'', i + 1);
      cur += command.slice(i + 1, end < 0 ? undefined : end);
      had = true;
      i = end < 0 ? command.length : end;
    }
    else if (c === '"') {
      let j = i + 1;
      while (j < command.length && command[j] !== '"') {
        if (command[j] === '\\' && j + 1 < command.length) j++;
        cur += command[j] ?? '';
        j++;
      }
      had = true;
      i = j;
    }
    else if (c === '$' && command[i + 1] === '(') {
      let depth = 0;
      let j = i;
      for (; j < command.length; j++) {
        if (command[j] === '(') depth++;
        else if (command[j] === ')' && --depth === 0) break;
      }
      cur += command.slice(i, j + 1);
      had = true;
      i = j;
    }
    else if (c === ';' || c === '\n' || c === '|' || c === '&') {
      flush();
      const two = command.slice(i, i + 2);
      if (two === '&&' || two === '||') {
        out.push(two);
        i++;
      }
      else if (c !== '&') out.push(c === '\n' ? ';' : c);
    }
    else if (c === ' ' || c === '\t') flush();
    else {
      cur += c;
      had = true;
    }
  }
  flush();
  return out;
}

/** pipe の後ろにあっても、出力を絞らずそのまま見せる命令。 */
const PASS_THROUGH = new Set(['cat', 'less', 'more', 'tee']);

/** 空の行だけを落とす grep（`grep -v '^$'`・`grep -v '^\s*$'` など）。読んだ字は減らないので、そのまま見せる物と同じに見る。 */
const dropsBlankOnly = (cmd: string[]): boolean => cmd[0] === 'grep' && cmd.length === 3 && cmd[1] === '-v' && /^\^(?:\\s\*|\[\[:space:\]\]\*|\s\*)?\$$/.test(cmd[2] ?? '');

/** 出力（標準出力）を file に書く redirect が在るか（`>`・`>>`・`1>`・`&>`・`>|` と、付けて書いた `>out` など）。 */
const writesStdout = (argv: string[]): boolean => argv.some(a => /^(?:1?>>?|&>>?|>\|)/.test(a));

/** redirect の語（`>`・`>>`・`2>`・`&>`・`<`）と、その先の語を除く（`>file` のように付けて書いた語も除く）。`<` の先は読む file なので残す。 */
function withoutRedirects(argv: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] ?? '';
    if (/^(?:\d*>>?|&>>?|>\|)$/.test(a)) i++;
    else if (/^(?:\d*>>?|&>>?)\S/.test(a)) continue;
    else if (a !== '<') out.push(a);
  }
  return out;
}

/** 字の中の ~ と $HOME を家の folder にする。 */
const expandHome = (word: string, home: string): string => word.replace(/^~(?=\/|$)/, home).replace(/^\$(?:HOME|\{HOME\})(?=\/|$)/, home);

/**
 * Bash の命令 1 つが、名指した file（絶対の path）をどう読んだかを見る。読んでいなければ undefined。
 * - 命令の中の `cd <dir>` と、同じ命令の中の単純な代入（`P=<path>`）を解いてから比べる（解けない変数は比べられないので、その語は見ない）。
 * - `cat <file>` と -n の無い `sed`（出力を pipe で絞らない・出力が persisted-output に保存されていない）は全部、`sed -n '<a>,<b>p' <file>` はその行（範囲が幾つあっても、それぞれの行だけ）、出力が persisted-output に保存された物は一部（行は分からない）。
 * - 出力を pipe で後ろに渡したら、後ろがそのまま見せる物（cat・less・more・tee と、空の行だけを落とす `grep -v '^$'`）でなければ「触れた」。redirect（`>`・`>>`・`2>` など）の先の file は名指しに数えず、出力を file に書いた物も「触れた」。
 * - ほかの命令（grep・wc・head・tail など）で file を名指したのは「触れた」。
 * - `$(roster page path <URL>)` の語と、それを入れた変数は、pageFile(URL) の path として読む（依頼書を cat で読む形）。
 */
export function bashRead(command: string, cwd: string, target: string, home: string, persisted: boolean, pageFile: (url: string) => string | undefined = () => undefined): BashRead | undefined {
  return bashReads(command, cwd, home, persisted, pageFile).get(target);
}

/** Bash の命令 1 つが名指した file ごとの読み方（決まりは `bashRead` と同じ。path は解いた絶対の path）。 */
export function bashReads(command: string, cwd: string, home: string, persisted: boolean, pageFile: (url: string) => string | undefined = () => undefined): Map<string, BashRead> {
  const vars = new Map<string, string>();
  let dir = cwd;
  const found = new Map<string, BashRead>();
  let targets: string[] = [];
  const seg: string[][] = [[]];
  const ops: string[] = [];
  for (const w of words(command)) {
    if (w === ';' || w === '&&' || w === '||' || w === '|') {
      ops.push(w);
      seg.push([]);
    }
    else seg.at(-1)?.push(w);
  }
  const rank = (r: BashRead): number => r.how === 'full' ? 3 : r.how === 'lines' ? 2 : r.how === 'unknown-part' ? 1 : 0;
  const better = (r: BashRead): void => {
    for (const target of targets) {
      const had = found.get(target);
      if (had === undefined || rank(r) > rank(had)) found.set(target, r);
      // 範囲は 1 つにまとめず並べる（間の読んでいない行を読んだに数えないため。重ねるのは judge の coveredLines）。
      else if (had.how === 'lines' && r.how === 'lines') found.set(target, { how: 'lines', ranges: [...had.ranges, ...r.ranges] });
    }
  };
  const resolveWord = (w: string): string | undefined => {
    const sub = /^\$\(\s*roster\s+page\s+path\s+(\S+?)\s*\)$/.exec(w);
    if (sub?.[1] !== undefined) return pageFile(sub[1]);
    let v = w.replace(/\$\{?([A-Za-z_][A-Za-z0-9_]*)\}?/g, (m, name: string) => name === 'HOME' ? m : vars.get(name) ?? '\u0000');
    if (v.includes('\u0000') || v.includes('$(')) return undefined;
    v = expandHome(v, home);
    return normalize(isAbsolute(v) ? v : resolve(dir, v));
  };
  seg.forEach((args, i) => {
    let rest = args;
    while (rest.length > 0 && /^[A-Za-z_][A-Za-z0-9_]*=/.test(rest[0] ?? '')) {
      const [name = '', ...value] = (rest[0] ?? '').split('=');
      const v = value.join('=');
      const page = /^\$\(\s*roster\s+page\s+path\s+(\S+)/.exec(v);
      const r = page?.[1] !== undefined ? pageFile(page[1]) : v.includes('$') && !/^\$\{?HOME\}?/.test(v) ? undefined : expandHome(v, home);
      if (r !== undefined) vars.set(name, r);
      else vars.delete(name);
      rest = rest.slice(1);
    }
    const [cmd, ...argv] = rest;
    if (cmd === undefined) return;
    if (cmd === 'cd') {
      const to = argv[0] === undefined ? home : resolveWord(argv[0]);
      if (to !== undefined) dir = to;
      return;
    }
    // 後ろに pipe で渡したら、後ろがそのまま見せる物でなければ（head・tail・wc・grep・sed -n・awk など）、出た物は一部か数えただけなので「触れた」。
    const next = (seg[i + 1] ?? []).filter(w => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(w));
    // 出力を file に書いた（`> out`・`>> out`・`&> out`。`2>` は誤りだけなので除く）なら、画面に出ていないので「触れた」。
    const cut = (ops[i] === '|' && !PASS_THROUGH.has(next[0] ?? '') && !dropsBlankOnly(next)) || writesStdout(argv);
    targets = [...new Set(operands(cmd, withoutRedirects(argv)).filter(a => !a.startsWith('-') || a.startsWith('$(')).flatMap(a => resolveWord(a) ?? []))];
    if (targets.length === 0) return;
    if (cmd === 'cat' && argv.every(a => !a.startsWith('-'))) {
      better(cut ? { how: 'touched' } : persisted ? { how: 'unknown-part' } : { how: 'full' });
      return;
    }
    if (cmd === 'sed' && !cut) {
      if (argv.includes('-n')) {
        // 範囲は、引数ごと（-n 1,10p -e 480,493p）にも、1 つの引数の中の ; の並び（'1,10p;480,493p'）にも書ける。
        const ranges = argv.flatMap(a => /^(?:\d+,\d+p;?)+$/.test(a) ? [...a.matchAll(/(\d+),(\d+)p/g)].map((m): [number, number] => [Number(m[1]), Number(m[2])]) : []);
        if (ranges.length > 0) {
          better({ how: 'lines', ranges });
          return;
        }
      }
      // -n の無い sed（s/…/…/ など）は、file を全て出す。
      else if (!argv.includes('-i')) {
        better(persisted ? { how: 'unknown-part' } : { how: 'full' });
        return;
      }
    }
    better({ how: 'touched' });
  });
  return found;
}

/**
 * 命令の引数のうち、file を名指しうる物。sed の script（`-e`・`-f` の次の語と、それが無い時の初めの語）は file でないので除く
 * （`s/x/<値>/` や `1,35p` を path として控えに書かないため。範囲は bashReads が引数から別に読む）。
 */
function operands(cmd: string, argv: string[]): string[] {
  if (cmd !== 'sed') return argv;
  const scripts = new Set<number>();
  argv.forEach((a, i) => {
    if (a === '-e' || a === '-f') scripts.add(i + 1);
  });
  if (scripts.size === 0) {
    const first = argv.findIndex(a => !a.startsWith('-'));
    if (first >= 0) scripts.add(first);
  }
  return argv.filter((_, i) => !scripts.has(i));
}

/** 読むはずの物 1 つ。path は絶対の path（家の folder のまま。縮めるのは出す時）。why は、読むはずの訳になった file と行（取り込みの書き方で指された時）。 */
export interface Expected {
  kind: 'user' | 'project' | 'import' | 'skill' | 'protocol' | 'brief'
  path: string
  /** 依頼書の URL（kind が brief の時）。 */
  url?: string
  why?: { file: string, line: number }
}

/** disk の今の file（無ければ undefined）。 */
export interface DiskFile {
  text: string
  mtimeMs: number
}

/** 照らしの行の印。ok=全部読んだ・partial=一部・missing=読んでいない・stale=読んだ後に変わった・extra=別の役の物・repo=作業の repo の決まり・other=そのほかに読んだ物。 */
export type Mark = 'ok' | 'partial' | 'missing' | 'stale' | 'extra' | 'repo' | 'other';

/** 照らしの行 1 つ（出す形。path は ~ に縮めた物）。 */
export interface ReadRow {
  mark: Mark
  kind: Expected['kind'] | 'memory' | 'nested' | 'instructions'
  path: string
  url?: string
  /** 読んだ行（protocol.md を一部だけ読んだ時）。seen が分からない時（出力が persisted-output に保存された cat）は 0。 */
  lines?: { seen: number, total: number }
  why?: { file: string, line: number }
  /** missing の訳: 'no-file'（file が無い）・'after-compact'（圧縮の前に読んだが、後に読み直していない）。 */
  reason?: 'no-file' | 'after-compact'
  readAt?: string
  /** 読んだ時の写しの URL（置き場の file。依頼書はページの URL）。roster reads sync が足す。 */
  copy?: string
  /** 写しを置かなかった訳（secret: 秘密の形に当たった）。 */
  copyNote?: 'secret'
  /** 照らしに使った中身の指紋の元（instructions・nested の読んだ時の中身。写しを置く時に使う）。出す JSON には入れない。 */
  content?: string
  /** 読んだ時の中身の指紋（contentHash。写しの名と、置いた写しを引く鍵）。出す JSON には入れない。 */
  hash?: string
}

/** 照らしの結果。 */
export interface Reads {
  version: 1
  checkedAt: string
  compactions: number
  ring: { read: number, expected: number }
  rows: ReadRow[]
}

/** 照らしに要る周り。 */
export interface JudgeInput {
  observed: Observed[]
  expected: Expected[]
  home: string
  /** TPM・Director の名簿の cwd（そのメンバーの auto memory を別の役の物と見るため）。メンバー自身が TPM・Director なら空にする。 */
  otherRoleDirs: string[]
  /** disk の今の file を読む（無ければ undefined）。 */
  disk: (path: string) => DiskFile | undefined
  /** 置き場のページの URL を控えの file の path にする（依頼書の読みを見るため）。 */
  pageFile?: (url: string) => string | undefined
  now: Date
}

/** Claude Code が auto memory の folder の名にする形（cwd の英数字でない字を - に）。 */
export const projectSlug = (cwd: string): string => cwd.replaceAll(/[^A-Za-z0-9]/g, '-');

/** 前後と行の終わりの空白を落とす（記録の中身と disk の比べは、空白の差で古いにしない）。 */
const squeeze = (text: string): string => text.split('\n').map(l => l.trimEnd()).join('\n').trim();

/** 古いかどうかの比べに使う指紋（空白を落とした中身の SHA-256）。 */
export const contentHash = (text: string): string => createHash('sha256').update(squeeze(text)).digest('hex');

/**
 * 控えに持つ形にする（増えた所だけを読む時に、前の出来事を持ち越すため）。読んだ中身は指紋に替え、Bash の命令は字を持たずに、
 * 名指した file と読み方（触れただけの物は除く）に解いて持つ（命令の字の秘密を控えに書かず、長い会話でも控えを小さくするため）。
 */
export function withoutContent(observed: Observed[], home: string, pageFile: (url: string) => string | undefined = () => undefined): Observed[] {
  return observed.map((o) => {
    if (o.kind === 'instructions') return { ...o, files: o.files.map(f => ({ path: f.path, type: f.type, content: '', hash: f.hash ?? contentHash(f.content) })) };
    if (o.kind === 'nested') return { ...o, content: '', hash: o.hash ?? contentHash(o.content) };
    if (o.kind === 'bash') {
      // path にも秘密の形を伏せる（file の名に token を入れた物を、控えにそのまま書かないため。念のため）。
      const files = [...bashReads(o.command, o.cwd, home, o.persisted, pageFile)].filter(([, read]) => read.how !== 'touched').map(([path, read]) => ({ path: maskSecrets(path), read }));
      return { kind: 'bash-reads', at: o.at, uuid: o.uuid, files };
    }
    return o;
  });
}

/** 読んだ行の範囲を重ね、数える。 */
function coveredLines(ranges: [number, number][], total: number): number {
  const seen = new Set<number>();
  for (const [from, to] of ranges) for (let l = Math.max(1, from); l <= Math.min(total, to); l++) seen.add(l);
  return seen.size;
}

const EXPECTED_KINDS = new Set<ReadRow['kind']>(['user', 'project', 'import', 'skill', 'protocol', 'brief']);

const ORDER: Mark[] = ['missing', 'partial', 'stale', 'extra', 'repo', 'ok', 'other'];

/**
 * 読んだ物を読むはずの物と照らす。
 * - いちばん後の圧縮の境より前の出来事は、境が残した行（preserved）でなければ数えない。境より前だけに読んだ読むはずの物は missing（after-compact）。
 * - 読んだ数（ring）の read は ok の数（一部・古いは数えない）、expected は読むはずの物の数。
 */
export function judge(input: JudgeInput): Reads {
  const { observed, expected, home, disk } = input;
  const compacts = observed.filter((o): o is Extract<Observed, { kind: 'compact' }> => o.kind === 'compact');
  const last = compacts.at(-1);
  const lastIndex = last === undefined ? -1 : observed.indexOf(last);
  const kept = new Set(last?.preserved ?? []);
  const live = (o: Observed, i: number): boolean => i > lastIndex || kept.has(o.uuid);
  const loaded = new Map<string, { at: string, type: string, content: string, hash: string, live: boolean }>();
  const nested = new Map<string, { at: string, content: string, hash: string }>();
  /** 行に付ける、読んだ時の中身（控えから読んだ出来事は中身を持たない）と指紋（写しの鍵）。 */
  const body = (got: { content: string, hash: string }): Pick<ReadRow, 'content' | 'hash'> => ({ ...got.content === '' ? {} : { content: got.content }, hash: got.hash });
  const skillDirs = new Map<string, { at: string, live: boolean }>();
  const skillNamesSeen = new Map<string, { at: string, live: boolean }>();
  observed.forEach((o, i) => {
    const l = live(o, i);
    if (o.kind === 'instructions') for (const f of o.files) loaded.set(f.path, { at: o.at, type: f.type, content: f.content, hash: f.hash ?? contentHash(f.content), live: l || loaded.get(f.path)?.live === true });
    else if (o.kind === 'nested' && l) nested.set(o.path, { at: o.at, content: o.content, hash: o.hash ?? contentHash(o.content) });
    else if (o.kind === 'skill') skillDirs.set(normalize(o.dir), { at: o.at, live: l || skillDirs.get(normalize(o.dir))?.live === true });
    else if (o.kind === 'invoked-skills') for (const n of o.names) skillNamesSeen.set(n, { at: o.at, live: l || skillNamesSeen.get(n)?.live === true });
  });
  const rows: ReadRow[] = [];
  const short = (p: string): string => shortenHome(p);
  const stale = (path: string, readAt: string, hash?: string): boolean => {
    const now = disk(path);
    if (now === undefined) return false;
    if (hash !== undefined) return contentHash(now.text) !== hash;
    const at = Date.parse(readAt);
    return Number.isFinite(at) && now.mtimeMs > at;
  };
  for (const e of expected) {
    const base: ReadRow = { mark: 'missing', kind: e.kind, path: short(e.path), ...e.url === undefined ? {} : { url: e.url }, ...e.why === undefined ? {} : { why: { file: short(e.why.file), line: e.why.line } } };
    if (e.kind === 'user' || e.kind === 'project' || e.kind === 'import') {
      const got = loaded.get(e.path);
      if (got === undefined || !got.live) {
        rows.push({ ...base, ...got === undefined ? disk(e.path) === undefined ? { reason: 'no-file' } : {} : { reason: 'after-compact', readAt: got.at } });
        continue;
      }
      rows.push({ ...base, mark: stale(e.path, got.at, got.hash) ? 'stale' : 'ok', readAt: got.at, ...body(got) });
      continue;
    }
    if (e.kind === 'skill') {
      const byDir = skillDirs.get(dirname(normalize(e.path)));
      const byName = skillNamesSeen.get(basename(dirname(e.path)));
      // 起動時の読み込み（dir で照らす）と、圧縮の後に付き直した物（名で照らす）の、効いている方・新しい方。
      const got = [byDir, byName].filter(g => g !== undefined).sort((a, b) => Number(b.live) - Number(a.live) || b.at.localeCompare(a.at))[0];
      if (got === undefined || !got.live) {
        rows.push({ ...base, ...got === undefined ? {} : { reason: 'after-compact', readAt: got.at } });
        continue;
      }
      rows.push({ ...base, mark: stale(e.path, got.at) ? 'stale' : 'ok', readAt: got.at });
      continue;
    }
    // protocol・brief: Read と Bash の読み。
    const target = e.kind === 'brief' && e.url !== undefined ? input.pageFile?.(e.url) ?? e.path : e.path;
    let total = 0;
    const ranges: [number, number][] = [];
    let full = false;
    let unknownPart = false;
    let readAt: string | undefined;
    let before: string | undefined;
    observed.forEach((o, i) => {
      if (o.kind === 'read' && normalize(o.path) === target) {
        if (!live(o, i)) {
          before = o.at;
          return;
        }
        total = o.total || total;
        ranges.push([o.start, o.start + Math.max(o.count, 1) - 1]);
        readAt = o.at;
      }
      else if (o.kind === 'bash' || o.kind === 'bash-reads') {
        const r = o.kind === 'bash' ? bashRead(o.command, o.cwd, target, home, o.persisted, input.pageFile) : o.files.find(f => f.path === target)?.read;
        if (r === undefined || r.how === 'touched') return;
        if (!live(o, i)) {
          before = o.at;
          return;
        }
        readAt = o.at;
        if (r.how === 'full') full = true;
        else if (r.how === 'lines') ranges.push(...r.ranges);
        else unknownPart = true;
      }
    });
    if (readAt === undefined) {
      rows.push({ ...base, ...before !== undefined ? { reason: 'after-compact', readAt: before } : disk(target) === undefined && e.kind !== 'brief' ? { reason: 'no-file' } : {} });
      continue;
    }
    // disk で数える時は、終わりの改行の後を行に数えない（wc -l と Read の totalLines に合わせる）。
    const lineCount = total || (disk(target)?.text.replace(/\n$/, '').split('\n').length ?? 0);
    const seen = coveredLines(ranges, lineCount);
    const whole = full || (lineCount > 0 && seen >= lineCount);
    if (e.kind !== 'brief' && stale(target, readAt)) rows.push({ ...base, mark: 'stale', readAt });
    else if (whole || e.kind === 'brief') rows.push({ ...base, mark: 'ok', readAt });
    else rows.push({ ...base, mark: 'partial', readAt, lines: { seen: unknownPart && seen === 0 ? 0 : seen, total: lineCount } });
  }
  const expectedPaths = new Set(expected.map(e => e.path));
  const otherSlugs = new Set(input.otherRoleDirs.map(projectSlug));
  for (const [path, got] of loaded) {
    if (expectedPaths.has(path) || !got.live) continue;
    if (got.type === 'AutoMem') {
      const slug = /\/projects\/([^/]+)\/memory\//.exec(path)?.[1];
      rows.push({ mark: slug !== undefined && otherSlugs.has(slug) ? 'extra' : 'other', kind: 'memory', path: short(path), readAt: got.at, ...body(got) });
    }
    else rows.push({ mark: 'other', kind: 'instructions', path: short(path), readAt: got.at, ...body(got) });
  }
  for (const [path, got] of nested) {
    if (expectedPaths.has(path) || loaded.has(path)) continue;
    rows.push({ mark: 'repo', kind: 'nested', path: short(path), readAt: got.at, ...body(got) });
  }
  rows.sort((a, b) => ORDER.indexOf(a.mark) - ORDER.indexOf(b.mark));
  return {
    version: 1,
    checkedAt: input.now.toISOString(),
    compactions: compacts.length,
    ring: { read: rows.filter(r => r.mark === 'ok' && EXPECTED_KINDS.has(r.kind)).length, expected: expected.length },
    rows,
  };
}

/** Claude Code の取り込み（`@path`）を、CLAUDE.md の字から拾う（code の囲み・` ` の中は除く。path らしい物だけ）。行の番号は 1 から。 */
export function importsOf(text: string, file: string, home: string): { path: string, line: number }[] {
  const out: { path: string, line: number }[] = [];
  let fence = false;
  text.split('\n').forEach((line, i) => {
    if (/^\s*(```|~~~)/.test(line)) {
      fence = !fence;
      return;
    }
    if (fence) return;
    const plain = line.replaceAll(/`[^`]*`/g, '');
    for (const m of plain.matchAll(/(?:^|[\s([])@((?:~|\.{1,2})?\/?[A-Za-z0-9_.\-/]+)/g)) {
      const raw = (m[1] ?? '').replace(/[).,\]]+$/, '');
      if (!raw.includes('/') && !raw.includes('.')) continue;
      const expanded = expandHome(raw, home);
      out.push({ path: normalize(isAbsolute(expanded) ? expanded : join(dirname(file), expanded)), line: i + 1 });
    }
  });
  return out;
}

/** 出す JSON（写しの元の中身を除く）。 */
export const publicReads = (reads: Reads): Reads => ({
  ...reads,
  rows: reads.rows.map((row) => {
    const { content, hash, ...rest } = row;
    void content;
    void hash;
    return rest;
  }),
});
