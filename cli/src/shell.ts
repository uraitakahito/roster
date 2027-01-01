// shell に渡す語の引用。利用者が写して打つ 1 行と、hook の命令（Claude Code が shell で動かす）が使う。

/** shell の 1 語として打てるように引用する。安全な字だけならそのまま、ほかは '…' で包む。 */
export function shellQuote(word: string): string {
  if (/^[A-Za-z0-9_./:=,+@%-]+$/.test(word)) return word;
  return `'${word.replaceAll('\'', '\'\\\'\'')}'`;
}

/** 命令の頭に付いても、打つ命令そのものではない予約語（書いたままの字で見る）。 */
const RESERVED_WORDS = new Set(['!', '{', 'if', 'then', 'else', 'elif', 'do', 'while', 'until']);

/**
 * 前に付けて後ろの命令を動かす命令（path を外した名で見る。`/usr/bin/env` も）の読み方（local-68。台帳 #3120。前は旗の値を飛ばさず、
 * `sudo -u root pkill` の頭を root と読み、頭だけを見る守りが外れた）。
 * - values: 値を取る旗。短い旗は getopt と同じに読む（`-u root`・`-uroot`・まとめた `-iu root`・`-0n 1`）。長い旗は `--user root` と `--user=root`。
 *   値を `=` でくっ付けた時だけ取る長い旗（GNU xargs の `--replace[=R]`・`--eof[=E]`・`--max-lines[=N]`）は入れない（次の語は本当の命令）。
 * - ambiguous: 値を取るか読み分けられない旗（sudo の `-h` は help と `-h host`）。両方の読みを返す（どちらの命令も守りが見る）。
 * - operands: 旗の後ろで命令の前に来る語の数（timeout の時間・taskset の mask・chrt の優先度・flock の lock の file）。
 * - split: 値が命令の字の旗（env -S）。字を語に割り、旗の所に差し込んで env として読み直す（中に env の旗と代入も書ける）。
 * - lookup: 後ろの命令を動かさずに在り処を見るだけの旗（command -v・-V・-pv）。
 * - whole: 短い旗を字ごとに読まない（arch の `-arch`・`-x86_64`）。
 * - 環境の替え（guard の walkPrefix が役割と Key の替えを読む。local-68 の review-4 の指摘 2・3）: clears は環境を空にする旗（env の `-i`・exec の `-c`）、
 *   unsets は値の名の変数を消す旗（env の `-u`・arch の `-d`）、assigns は値が代入の旗（arch の `-e NAME=V`）、resets は既定で環境を絞る前置き
 *   （sudo の env_reset・doas）。preserves はその絞りを外す旗（sudo の `-E`・`--preserve-env`）、logins は外しても絞る旗（sudo の `-i`・`--login`）。
 * 旗の元は GNU coreutils・findutils・util-linux と macOS（BSD）の man。表に無い旗は値を取らないと読む（その値が命令の名になる）。
 * - longs: 長い旗の全て（値を取らない物も）。getopt_long と同じに、紛れの無い頭（`sudo --us`・`env --ignore`）をその旗と読む（local-68 の plan-2 の (3)）。
 * - scripts: 値を shell の字として動かす旗（su の `-c`・flock の file の後ろの `-c`）。当たれば前置きでなく、字を動かす命令と読む（innerOf）。permutes は旗が
 *   operand の後ろにも来る（su。getopt が並べ替える）。
 * 字を動かす命令のうち、前置きでない物（watch・script）は innerOf が読む。
 */
export interface Prefix {
  values: ReadonlySet<string>
  ambiguous?: ReadonlySet<string>
  operands?: number
  split?: ReadonlySet<string>
  lookup?: RegExp
  whole?: true
  clears?: ReadonlySet<string>
  unsets?: ReadonlySet<string>
  assigns?: ReadonlySet<string>
  resets?: true
  preserves?: ReadonlySet<string>
  logins?: ReadonlySet<string>
  longs?: readonly string[]
  scripts?: ReadonlySet<string>
  permutes?: true
}
const PREFIX_COMMANDS: Readonly<Record<string, Prefix>> = {
  'sudo': { values: new Set(['-u', '-g', '-C', '-D', '-p', '-r', '-t', '-U', '-T', '-R', '-a', '-c', '--user', '--group', '--chdir', '--host', '--prompt', '--role', '--type', '--other-user', '--command-timeout', '--chroot', '--close-from', '--auth-type', '--login-class']), ambiguous: new Set(['-h']), resets: true, preserves: new Set(['-E', '--preserve-env']), logins: new Set(['-i', '--login']), longs: ['--askpass', '--auth-type', '--background', '--bell', '--chdir', '--chroot', '--close-from', '--command-timeout', '--edit', '--group', '--help', '--host', '--list', '--login', '--login-class', '--non-interactive', '--other-user', '--preserve-env', '--preserve-groups', '--prompt', '--remove-timestamp', '--reset-timestamp', '--role', '--set-home', '--shell', '--stdin', '--type', '--user', '--validate', '--version'] },
  'doas': { values: new Set(['-u', '-C', '-a']), resets: true },
  'env': { values: new Set(['-u', '-C', '-P', '--unset', '--chdir']), split: new Set(['-S', '--split-string']), clears: new Set(['-', '-i', '--ignore-environment']), unsets: new Set(['-u', '--unset']), longs: ['--block-signal', '--chdir', '--debug', '--default-signal', '--help', '--ignore-environment', '--ignore-signal', '--list-signal-handling', '--null', '--split-string', '--unset', '--version'] },
  'nice': { values: new Set(['-n', '--adjustment']), longs: ['--adjustment', '--help', '--version'] },
  'timeout': { values: new Set(['-s', '-k', '--signal', '--kill-after']), operands: 1, longs: ['--foreground', '--help', '--kill-after', '--preserve-status', '--signal', '--verbose', '--version'] },
  'gtimeout': { values: new Set(['-s', '-k', '--signal', '--kill-after']), operands: 1, longs: ['--foreground', '--help', '--kill-after', '--preserve-status', '--signal', '--verbose', '--version'] },
  'xargs': { values: new Set(['-n', '-L', '-P', '-s', '-I', '-E', '-d', '-a', '-J', '-R', '-S', '--max-args', '--max-procs', '--max-chars', '--delimiter', '--arg-file', '--process-slot-var']), longs: ['--arg-file', '--delimiter', '--eof', '--exit', '--help', '--interactive', '--max-args', '--max-chars', '--max-lines', '--max-procs', '--no-run-if-empty', '--null', '--open-tty', '--process-slot-var', '--replace', '--show-limits', '--verbose', '--version'] },
  'exec': { values: new Set(['-a']), clears: new Set(['-c']) },
  'time': { values: new Set(['-o', '-f', '--output', '--format']), longs: ['--append', '--format', '--help', '--output', '--portability', '--quiet', '--verbose', '--version'] },
  'caffeinate': { values: new Set(['-t', '-w']) },
  'stdbuf': { values: new Set(['-i', '-o', '-e', '--input', '--output', '--error']), longs: ['--error', '--help', '--input', '--output', '--version'] },
  'arch': { values: new Set(['-arch', '-e', '-d']), whole: true, assigns: new Set(['-e']), unsets: new Set(['-d']), clears: new Set(['-c']) },
  'setsid': { values: new Set(), longs: ['--ctty', '--fork', '--help', '--version', '--wait'] },
  'ionice': { values: new Set(['-c', '-n', '--class', '--classdata']), longs: ['--class', '--classdata', '--help', '--ignore', '--pgid', '--pid', '--uid', '--version'] },
  'taskset': { values: new Set(), operands: 1, longs: ['--all-tasks', '--cpu-list', '--help', '--pid', '--version'] },
  'chrt': { values: new Set(['-T', '-P', '-D', '--sched-runtime', '--sched-period', '--sched-deadline']), operands: 1, longs: ['--all-tasks', '--batch', '--deadline', '--fifo', '--help', '--idle', '--max', '--other', '--pid', '--reset-on-fork', '--rr', '--sched-deadline', '--sched-period', '--sched-runtime', '--verbose', '--version'] },
  'flock': { values: new Set(['-w', '-E', '-c', '--timeout', '--wait', '--conflict-exit-code', '--command']), operands: 1, scripts: new Set(['-c', '--command']), longs: ['--close', '--command', '--conflict-exit-code', '--exclusive', '--fcntl', '--help', '--nb', '--no-fork', '--nonblock', '--shared', '--timeout', '--unlock', '--verbose', '--version', '--wait'] },
  // su は -c の字を動かす（util-linux・macOS）。`-`・`-l`・`--login` は環境を空にする。-c の無い su は命令を動かさない（operand の名は利用者）。
  'su': { values: new Set(['-c', '-g', '-G', '-s', '-w', '--command', '--session-command', '--group', '--supp-group', '--shell', '--whitelist-environment']), operands: 1, scripts: new Set(['-c', '--command', '--session-command']), clears: new Set(['-', '-l', '--login']), permutes: true, longs: ['--command', '--fast', '--group', '--help', '--login', '--preserve-environment', '--pty', '--session-command', '--shell', '--supp-group', '--version', '--whitelist-environment'] },
  'sandbox-exec': { values: new Set(['-f', '-n', '-p', '-D']) },
  'nohup': { values: new Set() },
  'builtin': { values: new Set() },
  'command': { values: new Set(), lookup: /^-[A-Za-z]*[vV]/ },
};

/** 前置きの命令の名（path を外す）。表は prototype を持つ object なので、自分の欄だけを引く（`toString`・`constructor` を前置きと読まない。review-2 の提案 7）。 */
export function prefixOf(word: string | undefined): Prefix | undefined {
  const base = word?.split('/').at(-1) ?? '';
  return Object.hasOwn(PREFIX_COMMANDS, base) ? PREFIX_COMMANDS[base] : undefined;
}

/** 前置きの命令の名の全て（子の process を辿る push-wait.ts も使う）。 */
export const PREFIX_NAMES: ReadonlySet<string> = new Set(Object.keys(PREFIX_COMMANDS));

/**
 * 前置きの旗 1 語の読み。kind: flag は値を取らない（くっ付いた値も含めて 1 語）、next は次の語が値、split は値が命令の字、ambiguous は読み分けられない。
 * opt は値を取った旗（`-u`・`--unset`。値を取る字に当たらなければ無い）、value はくっ付いた値、letters は短い旗で字ごとに見た所（値の字まで）、long は長い旗の名
 * （略した頭は、当たった旗の名に直す）。
 */
export interface FlagRead {
  kind: 'flag' | 'next' | 'ambiguous' | 'split'
  opt?: string
  value?: string
  letters?: string
  long?: string
}

/** 前置き prefix の旗 1 語 flag を読む（長い旗は `--name` と `--name=値`、短い旗は getopt と同じに字ごとに）。 */
export function readFlag(prefix: Prefix, flag: string): FlagRead {
  if (flag.startsWith('--')) {
    const eq = flag.indexOf('=');
    const value = eq === -1 ? undefined : flag.slice(eq + 1);
    const longs = longsOf(prefix, eq === -1 ? flag : flag.slice(0, eq));
    const name = longs[0] ?? flag;
    const long = { long: name };
    // 紛れる頭（`sudo --h` は --help・--host）で、値を取る物と取らない物が混じれば、読み分けられない旗と同じに両方の読み（値が無い時）。
    const valued = longs.filter(l => prefix.values.has(l));
    if (value === undefined && valued.length > 0 && valued.length < longs.length) return { kind: 'ambiguous', opt: valued[0], ...long };
    if (prefix.split?.has(name) === true) return { kind: 'split', opt: name, ...long, ...(value === undefined ? {} : { value }) };
    if (value !== undefined) return prefix.values.has(name) ? { kind: 'flag', opt: name, value, ...long } : { kind: 'flag', ...long };
    return prefix.values.has(name) ? { kind: 'next', opt: name, ...long } : prefix.ambiguous?.has(name) === true ? { kind: 'ambiguous', opt: name, ...long } : { kind: 'flag', ...long };
  }
  if (prefix.whole === true) return prefix.values.has(flag) ? { kind: 'next', opt: flag } : { kind: 'flag' };
  // getopt と同じに、字を頭から見る。値を取る字に当たったら、残りの字があればそれが値、無ければ次の語が値。
  for (let i = 1; i < flag.length; i += 1) {
    const opt = `-${flag[i] ?? ''}`;
    const rest = flag.slice(i + 1);
    const letters = flag.slice(1, i + 1);
    const taken = rest === '' ? {} : { value: rest };
    if (prefix.split?.has(opt) === true) return { kind: 'split', opt, letters, ...taken };
    if (prefix.values.has(opt)) return { kind: rest === '' ? 'next' : 'flag', opt, letters, ...taken };
    if (prefix.ambiguous?.has(opt) === true) return { kind: rest === '' ? 'ambiguous' : 'flag', opt, letters, ...taken };
  }
  return { kind: 'flag', letters: flag.slice(1) };
}

/**
 * 長い旗の名 name が当たる旗（getopt_long と同じに、同じ名が在ればそれだけ、無ければ name で始まる物の全て）。longs の無い前置きと、どれにも当たらない名は、name のまま。
 */
function longsOf(prefix: Prefix, name: string): string[] {
  const longs = prefix.longs;
  if (longs === undefined || longs.includes(name) || prefix.values.has(name)) return [name];
  const hits = longs.filter(l => l.startsWith(name));
  return hits.length === 0 ? [name] : hits;
}

/** 旗の語（readFlag の読み）が、names のどれかの旗を含むか（長い旗は `=` の前の名、短い旗は字ごとに見た所の字）。 */
export function flagIn(names: ReadonlySet<string> | undefined, word: string, read: FlagRead): boolean {
  if (names === undefined) return false;
  if (word.startsWith('--')) return names.has(read.long ?? word.split('=')[0] ?? '');
  if (word === '-') return names.has('-');
  // 字ごとに読まない前置き（arch）は、語の全体で当てる（`arch -c`。review-5 の指摘 4）。
  if (read.letters === undefined) return names.has(word);
  return [...(read.letters ?? '')].some(c => names.has(`-${c}`));
}

/**
 * 前置きの並びの中の `env -S '<字>'`（`-S<字>`・`--split-string=<字>`・まとめた `-iS <字>` も）を、envSplit で割った語にその場で差し替える（重なれば繰り返す）。
 * 頭を整える head() と、書いたままの語を辿る guard の walkPrefix（役割と Key の替えの判じ）が使う（local-68。前は rawCommands の側で開かず、
 * `env -S 'ROSTER_ROLE= roster …'` の替えを見落とした）。決めるのは印を除いた字で、字は印の残った語から取る。
 */
export function openEnvSplit(words: string[]): string[] {
  const plain = unmarkAll(words);
  let k = 0;
  for (;;) {
    while (k < plain.length && ASSIGNMENT.test(plain[k] ?? '')) k += 1;
    if (RESERVED_WORDS.has(plain[k] ?? '')) {
      k += 1;
      continue;
    }
    const prefix = prefixOf(plain[k]);
    if (prefix === undefined) return words;
    for (k += 1; k < plain.length && (plain[k] ?? '').startsWith('-'); k += 1) {
      const flag = plain[k] ?? '';
      if (flag === '--') {
        k += 1;
        break;
      }
      const read = readFlag(prefix, flag);
      // 読み分けられない旗（sudo -h）は、次の語が前置きの名なら値でないと読み、ほかは値と読んで開き進む（どちらの読みでも、後ろの env -S の字は同じに開く。
      // walkPrefix は head() の両方の読みを通らないので、ここで止めると `sudo -E -h env -S '…'` の中を見落とす。review-5 の指摘 6）。
      if (read.kind === 'ambiguous' && prefixOf(plain[k + 1]) === undefined && !(plain[k + 1] ?? '-').startsWith('-')) k += 1;
      if (read.kind === 'next') k += 1;
      if (read.kind !== 'split') continue;
      const marked = readFlag(prefix, words[k] ?? '');
      const script = read.value === undefined ? words[k + 1] : marked.value;
      // まとめた旗の、-S の前の字（`-iS` の i）は残す。
      const keep = read.letters !== undefined && read.letters.length > 1 ? [`-${read.letters.slice(0, -1)}`] : [];
      const after = words.slice(read.value === undefined ? k + 2 : k + 1);
      return openEnvSplit([...words.slice(0, k), ...keep, ...(script === undefined ? [] : envSplit(script)), ...after]);
    }
    k += prefix.operands ?? 0;
  }
}
/** -c で字の命令を動かす shell。 */
export const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh']);
/** 変数への代入（FOO=1）。 */
// 足す代入（`FOO+=1`）も代入（review-8 の提案 5 の周り）。
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*\+?=/;

/**
 * 命令の置き換え（`$(…)`・backtick）の跡に、語の中に残す印（値の分からない所）。語の途中の置き換え（`"$(cat f)":/data`・`x$(echo y)`）も、
 * 字で書いた語と見分けられるようにする（t-ta2b の review-1 の指摘 1。前は跡を残さず、`:/data`・`x` の字の語に見えた）。
 * 印が見えるのは splitCommandsMarked だけ。splitCommands・rawCommands は印を除いた語を返す（review-3 の指摘 1）。
 */
export const SUBSTITUTED = '\u0000';

/** here-document の終わりの印（`<<-` なら字下げを許す。quoted は印を引用したか（`'EOF'`・`"EOF"`・`\EOF`。引用しない本文は shell が置き換えを動かす））。 */
interface Heredoc {
  end: string
  strip: boolean
  quoted: boolean
}

/** `<<` の後ろ（i）から終わりの印を読む。印と、読み終えた位置（印が読めなければ、`-` と空白の後ろ）。 */
function heredocMark(s: string, i: number): { doc: Heredoc | undefined, next: number } {
  let j = i;
  const strip = s[j] === '-';
  if (strip) j += 1;
  while (s[j] === ' ' || s[j] === '\t') j += 1;
  const m = /^(?:'([^']*)'|"([^"]*)"|([^\s;&|<>()]+))/.exec(s.slice(j));
  if (m === null) return { doc: undefined, next: j };
  const quoted = m[3] === undefined || m[3].includes('\\') || /['"]/.test(m[3]);
  return { doc: { end: m[1] ?? m[2] ?? (m[3] ?? '').replace(/['"\\]/g, ''), strip, quoted }, next: j + m[0].length };
}

/**
 * 改行の後ろ（i）から、here-document の中身を、終わりの印の行まで（いくつもあれば順に）読み飛ばした位置。
 * strict なら、終わりの印の行が無い時に -1 を返す（命令の置き換えの中の `$((1<<2))` を here-document と読み違えた時に、読み飛ばさないため。review-5 の指摘 3）。
 */
function skipHeredocBodies(s: string, i: number, docs: Heredoc[], strict = false): number {
  let at = i;
  for (const doc of docs) {
    let found = false;
    while (at < s.length && !found) {
      const end = s.indexOf('\n', at);
      const line = s.slice(at, end === -1 ? s.length : end);
      at = end === -1 ? s.length : end + 1;
      found = (doc.strip ? line.replace(/^\t+/, '') : line) === doc.end;
    }
    if (strict && !found) return -1;
  }
  return at;
}

/** $'…' の中の、backslash と字 1 つの印が表す字（\\・\'・\"・\? は字そのもの。ほかの印は書いたまま残す）。 */
const ANSI_ESCAPES: Record<string, string> = { a: '\u0007', b: '\b', e: '\u001b', E: '\u001b', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v' };

/** 字の命令を読む途中の位置と、出てきた単純な命令（語の並び）。 */
class Lexer {
  private i = 0;
  private words: string[] = [];
  private word: string | undefined;
  /** 次の語は redirect の先（命令の語ではない）。 */
  private redirect = false;
  /** 次の語は、file への書き出しの先（`>`・`>>`・`>|`・`>&`）。 */
  private redirectOut = false;
  /** 行の終わりで読み飛ばす here-document の終わりの印。 */
  private heredocs: Heredoc[] = [];
  readonly commands: string[][] = [];
  /** 命令ごとの括りの深さと区切り（raw の時だけ commands と同じ並び。scopedCommands が使う）。 */
  readonly scopes: Scope[] = [];
  /** 今の `( … )` の深さ（case の `a)` でも減るので、負にもなる）。 */
  private depth = 0;
  /** 今 開いている括り（`( … )` と命令の置き換え）の番号の並び（番号は字の命令 1 つの中で 1 度だけ使う）。 */
  private groups: number[] = [];
  /** 括りの番号の数え（置き換えの中の Lexer と分け合う）。 */
  private readonly ids: { n: number };
  /** 今の命令の前の区切り。 */
  private before = '';
  /** file への書き出しの先（先が `/dev/null`・fd の番号・`-` の物は数えない。命令の置き換えの中も数える）。 */
  readonly writes: string[] = [];
  /** 引用しない here-document の本文に、置き換え（`$(…)`・backtick）があったか（shell が動かす。命令の置き換えの中も数える）。 */
  heredocRuns = false;

  private readonly src: string;
  /** 命令の置き換えの中を、頭を整えずに書いたままで入れるか（rawCommands・scanCommand）。 */
  private readonly raw: boolean;
  /** 引用しない here-document の本文の置き換え（`$(…)`・backtick）も、命令として読むか（guard の環境の当て方だけ。t-wdgr の review-1 の指摘 1）。 */
  private readonly bodies: boolean;

  constructor(src: string, raw = false, bodies = false, ids = { n: 0 }) {
    this.src = src;
    this.ids = ids;
    this.raw = raw;
    this.bodies = bodies;
  }

  run(): string[][] {
    const s = this.src;
    while (this.i < s.length) {
      const c = s[this.i] ?? '';
      if (c === '\\') {
        // 行の続き（\ と改行）は何も足さない。
        if (s[this.i + 1] !== '\n') this.add(s[this.i + 1] ?? '');
        this.i += 2;
      }
      else if (c === '\'') {
        const end = s.indexOf('\'', this.i + 1);
        this.add(s.slice(this.i + 1, end === -1 ? s.length : end));
        this.i = end === -1 ? s.length : end + 1;
      }
      else if (c === '"') this.doubleQuoted();
      else if (c === '$' && s[this.i + 1] === '\'') this.ansiQuoted();
      else if (c === '$' && s[this.i + 1] === '"') {
        // $"…"（翻訳の引用）は "…" と同じに読む。
        this.i += 1;
        this.doubleQuoted();
      }
      else if (c === '$' && s[this.i + 1] === '(') this.add(this.substitution(this.i + 2));
      else if (c === '`') this.add(this.backtick());
      else if (c === '#' && this.word === undefined) {
        // 語の頭の # から行の終わりまでは注釈。
        const end = s.indexOf('\n', this.i);
        this.i = end === -1 ? s.length : end;
      }
      else if (c === ' ' || c === '\t') {
        this.endWord();
        this.i += 1;
      }
      else if (c === '<' || c === '>') this.redirection();
      else if (c === '\n' || c === ';' || c === '&' || c === '|' || c === '(' || c === ')') {
        // `&&`・`||` は 1 つの区切り（`&` を後ろで動かす区切りと読まない）。`&>` は redirect の前の区切り（前からの分け方のまま）。
        // `<(`・`>(`（process substitution）の `(` は `<(` と残す（関数の定義の `f (` と見分けるため）。
        const sep = (c === '&' || c === '|') && s[this.i + 1] === c
          ? `${c}${c}`
          : c === '&' && s[this.i + 1] === '>' ? '&>' : c === '(' && (s[this.i - 1] === '<' || s[this.i - 1] === '>') ? '<(' : c;
        this.endCommand(sep);
        this.i += sep === '&>' || sep === '<(' ? 1 : sep.length;
        if (c === '(') {
          this.depth += 1;
          this.ids.n += 1;
          this.groups.push(this.ids.n);
        }
        else if (c === ')') {
          this.depth -= 1;
          this.groups.pop();
        }
        if (c === '\n') this.skipHeredocs();
      }
      else {
        this.add(c);
        this.i += 1;
      }
    }
    this.endCommand();
    return this.commands;
  }

  private add(text: string): void {
    this.word = (this.word ?? '') + text;
  }

  private endWord(): void {
    if (this.word === undefined) return;
    if (this.redirect) {
      if (this.redirectOut && this.word !== '/dev/null' && !/^(?:\d+|-)$/.test(this.word)) this.writes.push(this.word);
      this.redirect = false;
      this.redirectOut = false;
    }
    else this.words.push(this.word);
    this.word = undefined;
  }

  private endCommand(sep = ''): void {
    this.endWord();
    this.redirect = false;
    this.redirectOut = false;
    if (this.words.length > 0) {
      this.commands.push(this.words);
      this.scopes.push({ depth: this.depth, groups: [...this.groups], before: this.before, after: sep });
    }
    this.words = [];
    if (sep !== '') this.before = sep;
  }

  /** "…" の中。$(…) と `…` は中の命令も読む。 */
  private doubleQuoted(): void {
    const s = this.src;
    this.i += 1;
    let text = '';
    while (this.i < s.length && s[this.i] !== '"') {
      if (s[this.i] === '\\') {
        text += s[this.i + 1] ?? '';
        this.i += 2;
      }
      else if (s[this.i] === '$' && s[this.i + 1] === '(') text += this.substitution(this.i + 2);
      else if (s[this.i] === '`') text += this.backtick();
      else {
        text += s[this.i];
        this.i += 1;
      }
    }
    this.i += 1;
    this.add(text);
  }

  /** $'…'（ANSI-C の引用）の中。backslash の印を解いて字にする（中の置き換えは動かない。t-wdgr の review-3 の指摘 5）。 */
  private ansiQuoted(): void {
    const s = this.src;
    this.i += 2;
    let text = '';
    while (this.i < s.length && s[this.i] !== '\'') {
      if (s[this.i] === '\\') {
        const e = s[this.i + 1] ?? '';
        // 数で書いた印（\x の 16 進・8 進・\u・\U）と、\c の制御の字（review-4 の指摘 2）。
        const code = /^(?:x([0-9A-Fa-f]{1,2})|([0-7]{1,3})|u([0-9A-Fa-f]{1,4})|U([0-9A-Fa-f]{1,8}))/.exec(s.slice(this.i + 1));
        const point = code === null ? undefined : Number.parseInt(code[1] ?? code[3] ?? code[4] ?? code[2] ?? '', code[2] === undefined ? 16 : 8);
        if (code !== null && point !== undefined && point <= 0x10FFFF) {
          text += String.fromCodePoint(point);
          this.i += 1 + code[0].length;
          continue;
        }
        if (e === 'c' && this.i + 2 < s.length) {
          text += String.fromCharCode(s.charCodeAt(this.i + 2) & 0x1F);
          this.i += 3;
          continue;
        }
        text += ANSI_ESCAPES[e] ?? (e === '\\' || e === '\'' || e === '"' || e === '?' ? e : `\\${e}`);
        this.i += 2;
      }
      else {
        text += s[this.i];
        this.i += 1;
      }
    }
    this.i += 1;
    this.add(text);
  }

  /** $( の後ろ（start）から、対の ) までを命令として読む。返すのは語に足す字（中身は語にしない。跡の印 SUBSTITUTED）。 */
  private substitution(start: number): string {
    const s = this.src;
    let depth = 1;
    let j = start;
    let quote: string | undefined;
    // 中の here-document の本文は字のまま読み飛ばす（本文の ' や ) を、引用の始まりや終わりと読まない。t-y67q の review-3 の指摘 4）。
    const docs: Heredoc[] = [];
    for (; j < s.length && depth > 0; j += 1) {
      const c = s[j];
      if (quote !== undefined) {
        // $'…' の中では \' が終わりでない（quote は $'）。
        if (c === '\\' && quote !== '\'') j += 1;
        else if (c === quote.at(-1)) quote = undefined;
      }
      else if (c === '\n' && docs.length > 0) {
        const after = skipHeredocBodies(s, j + 1, docs, true);
        if (after !== -1) j = after - 1;
        docs.length = 0;
      }
      else if (s.startsWith('<<<', j)) j += 2;
      else if (s.startsWith('<<', j)) {
        const mark = heredocMark(s, j + 2);
        if (mark.doc !== undefined) docs.push(mark.doc);
        j = mark.next - 1;
      }
      else if (c === '\'' || c === '"') quote = c === '\'' && s[j - 1] === '$' ? '$\'' : c;
      else if (c === '\\') j += 1;
      else if (c === '(') depth += 1;
      else if (c === ')') depth -= 1;
    }
    this.inner(s.slice(start, depth === 0 ? j - 1 : j));
    this.i = j;
    return SUBSTITUTED;
  }

  /** `…` を命令として読む。返すのは跡の印 SUBSTITUTED。 */
  private backtick(): string {
    const s = this.src;
    const end = s.indexOf('`', this.i + 1);
    this.inner(s.slice(this.i + 1, end === -1 ? s.length : end));
    this.i = end === -1 ? s.length : end + 1;
    return SUBSTITUTED;
  }

  /** 命令の置き換えの中の命令を足す（raw なら書いたまま、ほかは頭を整えた形）。中の書き出しも数える。 */
  private inner(src: string): void {
    this.ids.n += 1;
    const id = this.ids.n;
    const lexer = new Lexer(src, this.raw, this.bodies, this.ids);
    const commands = lexer.run();
    this.commands.push(...(this.raw ? commands : commands.flatMap(words => head(words, this.bodies))));
    // 置き換えの中は subshell（1 つ深く、括りの番号を 1 つ足す）。
    this.scopes.push(...lexer.scopes.map(scope => ({ ...scope, depth: this.depth + 1 + scope.depth, groups: [...this.groups, id, ...scope.groups] })));
    this.writes.push(...lexer.writes);
    if (lexer.heredocRuns) this.heredocRuns = true;
  }

  /** `<`・`>`・`>>`・`>&`・`<<`（here-document）・`<<<`（here-string）。次の語は redirect の先なので命令の語にしない。 */
  private redirection(): void {
    const s = this.src;
    // 2>&1 の 2 のような、redirect の前に付いた fd の番号は語にしない。
    if (this.word !== undefined && /^\d+$/.test(this.word)) this.word = undefined;
    this.endWord();
    if (s.startsWith('<<<', this.i)) {
      this.i += 3;
      this.redirect = true;
      return;
    }
    if (s.startsWith('<<', this.i)) {
      const mark = heredocMark(s, this.i + 2);
      if (mark.doc !== undefined) this.heredocs.push(mark.doc);
      this.i = mark.next;
      return;
    }
    // `<>`（読み書きで開く）も書き出しに数える（review-4 の指摘 6）。
    this.redirectOut = s[this.i] === '>' || s.startsWith('<>', this.i);
    this.i += 1;
    while (s[this.i] === '>' || s[this.i] === '&' || s[this.i] === '|') this.i += 1;
    // 2>&1 の 1、>&- の - は redirect の先。
    this.redirect = true;
  }

  /**
   * 改行の後、here-document の中身（命令ではない字）を、終わりの印の行まで読み飛ばす。引用しない本文に置き換えがあれば覚える。
   * bodies なら、引用しない本文の置き換えの中の命令も読む（本文のほかの字は命令にしない）。
   */
  private skipHeredocs(): void {
    const from = this.i;
    this.i = skipHeredocBodies(this.src, this.i, this.heredocs);
    const body = this.src.slice(from, this.i);
    if (this.heredocs.some(doc => !doc.quoted) && (body.includes('$(') || body.includes('`'))) this.heredocRuns = true;
    if (this.bodies) {
      let at = from;
      for (const doc of this.heredocs) {
        const end = skipHeredocBodies(this.src, at, [doc]);
        if (!doc.quoted) this.bodySubstitutions(this.src.slice(at, end));
        at = end;
      }
    }
    this.heredocs = [];
  }

  /** here-document の本文の、置き換え（`$(…)`・backtick）の中の命令だけを足す。backslash の次の字は置き換えの始まりと読まない（shell と同じ）。 */
  private bodySubstitutions(body: string): void {
    const lexer = new Lexer(body, this.raw, true);
    while (lexer.i < body.length) {
      if (body[lexer.i] === '\\') lexer.i += 2;
      else if (body[lexer.i] === '$' && body[lexer.i + 1] === '(') lexer.substitution(lexer.i + 2);
      else if (body[lexer.i] === '`') lexer.backtick();
      else lexer.i += 1;
    }
    this.commands.push(...lexer.commands);
    this.writes.push(...lexer.writes);
  }
}

/**
 * 字の命令を、単純な命令（語の並び）に分ける。; && || | & 改行で分け、$(…)・`…`・sh -c '…' の中の命令も拾う。
 * 引用の中の字・注釈・here-document の中身・redirect の先は、命令の語にしない。
 * 頭の代入（FOO=1）と、前に付けて命令を動かす語（sudo・env・if など）は外し、命令の名は path を外した名にする。
 * shell を真似るのは「うっかり」を見分けるのに要るところまで（別名・関数・script の中は見ない）。
 */
export function splitCommands(src: string): string[][] {
  return splitCommandsMarked(src).map(unmarkAll);
}

/**
 * splitCommands と同じ分け方で、命令の置き換えの跡の印（SUBSTITUTED）を語に残した形。値の分からない語を見分けたい所（guard の、名と volume の旗の値と、
 * 名を書かずに的を選ぶ命令の的）だけが使う。ほかの所は、印の無い splitCommands を使う（語を字のまま比べる守りが、印の付いた語を別の語と読まないため。
 * t-ta2b の review-3 の指摘 1）。頭を整える所（前置きの語・命令の名・sh -c）は、印を除いた字で読む。
 * bodies なら、引用しない here-document の本文の置き換え（`$(…)`・backtick）の中の命令も入れる（shell が動かす。guard の環境の当て方だけ。t-wdgr）。
 */
export function splitCommandsMarked(src: string, bodies = false): string[][] {
  return new Lexer(src, false, bodies).run().flatMap(words => head(words, bodies));
}

/** scanCommand の答え。 */
export interface Scanned {
  /** 単純な命令（頭を整えない形。rawCommands と同じ）。 */
  commands: string[][]
  /** file への書き出し（`>`・`>>`・`>|`・`>&`・`&>`）の先（書いたままの字。印は除く）。先が `/dev/null`・fd の番号・`-` の物と、引用の中と here-document の中身の `>` は数えない。 */
  writes: string[]
  /** 引用しない here-document の本文に置き換えがあるか（印の頭の字に依らない。`<<1`・`<<@` も。review-4 の指摘 1）。 */
  heredocRuns: boolean
  /** 単純な命令（commands と同じ並び）の語に、置き換えの跡の印を残した形（命令の名の位置の置き換え `$(…)echo` を見分けるため。review-4 の指摘 8）。 */
  marked: string[][]
}

/**
 * 字の命令を、単純な命令に分けるが、頭を整えない（頭の代入・前置きの語・命令の名の path を、書いたまま残す）。$(…)・`…` の中も書いたままで入る。
 * file への書き出しの先と、引用しない here-document の本文の置き換えも返す。命令の名を書いたままの字で見たい時に使う（guard の、名が変数か置き換えの命令と、読むだけのメンバーの守りの書き出し）。
 * bodies は splitCommandsMarked と同じ（本文の置き換えの中の命令も、commands と marked に入れる）。
 */
export function scanCommand(src: string, bodies = false): Scanned {
  const lexer = new Lexer(src, true, bodies);
  const marked = lexer.run();
  return { commands: marked.map(unmarkAll), writes: lexer.writes.map(w => w.replaceAll(SUBSTITUTED, '')), heredocRuns: lexer.heredocRuns, marked };
}

/** 単純な命令 1 つの、括りの深さと前後の区切り（`;`・`&&`・`||`・`|`・`&`・`&>`・`(`・`<(`・`)`・改行。初めと終わりは空の字）。 */
export interface Scope {
  /** `( … )` の subshell と命令の置き換えの深さ（0 が打った shell。case の `a)` を閉じと読むので、負にもなる）。 */
  depth: number
  /** 開いている括りの番号の並び（外から。並びが変われば、前の括りを出た。`(a); (b)` は深さが同じでも番号が違う）。 */
  groups: number[]
  before: string
  after: string
}

/** scopedCommands の 1 つ。 */
export interface ScopedCommand extends Scope {
  /** 頭を整えない語（置き換えの跡の印を残す）。 */
  raw: string[]
  /** 頭を整えた語（splitCommandsMarked の 1 つぶん。sh -c・eval の中の命令や、読み分けた旗で、いくつにもなる）。 */
  commands: string[][]
}

/**
 * 字の命令を、単純な命令ごとに、頭を整えない語・整えた語・括りの深さと区切りにして返す（outbound の、cd と変数の追いが使う）。
 * 整えた語を並べると、splitCommandsMarked とおよそ同じ（置き換えの中の命令の頭を 1 度だけ整える）。
 */
export function scopedCommands(src: string): ScopedCommand[] {
  const lexer = new Lexer(src, true, false);
  return lexer.run().map((raw, i) => ({ ...(lexer.scopes[i] ?? { depth: 0, groups: [], before: '', after: '' }), raw, commands: head(raw, false) }));
}

/** scanCommand の単純な命令だけ。 */
export function rawCommands(src: string): string[][] {
  return scanCommand(src).commands;
}

/** 語から、置き換えの跡の印を除く（前の形。`x$(…)` は x、`$(…)` は空の語）。 */
const unmarkAll = (words: string[]): string[] => words.map(word => word.replaceAll(SUBSTITUTED, ''));

/**
 * env -S の字を、env と同じに語に割る（GNU coreutils の env の split-string）。空白で切り、`'…'`・`"…"` の引用を外し、`\_` は空白（引用の外では語の切れ目）、
 * `\t`・`\n` などの印は字、語の頭の `#` から終わりは注。`\c`（残りの字を捨てる印）は、そこで割るのをやめる。単引用の中の印は `\\` と `\'` だけ。`${VAR}` は字のまま残す
 * （値は読めない）。
 */
const ENV_ESCAPES: Readonly<Record<string, string>> = { _: ' ', t: '\t', n: '\n', r: '\r', f: '\f', v: '\v' };
function envSplit(script: string): string[] {
  const parts: string[] = [];
  let word: string | undefined;
  let quote: '\'' | '"' | undefined;
  for (let i = 0; i < script.length; i += 1) {
    const c = script[i] ?? '';
    if (quote === undefined && /\s/.test(c)) {
      if (word !== undefined) parts.push(word);
      word = undefined;
      continue;
    }
    if (quote === undefined && c === '#' && word === undefined) break;
    if (c === quote) {
      quote = undefined;
      word ??= '';
      continue;
    }
    if (quote === undefined && (c === '\'' || c === '"')) {
      quote = c;
      word ??= '';
      continue;
    }
    // 単引用の中では、`\\` と `\'` だけが印（GNU env と同じ。ほかの `\` は字のまま。local-68 の plan-2 の (4)）。
    if (c === '\\' && quote === '\'') {
      const e = script[i + 1] ?? '';
      if (e === '\\' || e === '\'') i += 1;
      word = (word ?? '') + (e === '\\' || e === '\'' ? e : c);
      continue;
    }
    if (c === '\\') {
      const e = script[i + 1] ?? '';
      i += 1;
      if (e === 'c') break;
      if (e === '_' && quote === undefined) {
        if (word !== undefined) parts.push(word);
        word = undefined;
        continue;
      }
      word = (word ?? '') + (ENV_ESCAPES[e] ?? e);
      continue;
    }
    word = (word ?? '') + c;
  }
  if (word !== undefined) parts.push(word);
  return parts;
}

/**
 * 字を動かす命令の中（innerOf）: scripts は shell の字（here は今の shell で動く eval、clears は環境を空にして動かす `su -l -c`）、at は語のまま動かす命令の頭の位置。
 * 読み分けられない時（file の後ろに -c の在る script）は、両方を持つ。
 */
export interface Inner { scripts: string[], at?: number, here?: true, clears?: true }

/** watch（procps）の旗。-d・--differences は値をくっ付けた時だけ取る（`-d=permanent`）。-x・--exec は、語をつながずに sh -c でなく語のまま動かす。 */
const WATCH: Prefix = { values: new Set(['-n', '-q', '-s', '--interval', '--equexit', '--shotsdir']), longs: ['--beep', '--chgexit', '--color', '--differences', '--equexit', '--errexit', '--exec', '--help', '--interval', '--no-color', '--no-linewrap', '--no-rerun', '--no-title', '--precise', '--shotsdir', '--version'] };

/** script の旗（util-linux の `-c 字` と、BSD・macOS の `-t 時間`・`-T 形`）。 */
const SCRIPT: Prefix = { values: new Set(['-c', '-t', '-T', '-I', '-O', '-B', '-E', '-m', '-o', '--command', '--echo', '--log-in', '--log-io', '--log-out', '--log-timing', '--logging-format', '--output-limit']), longs: ['--append', '--command', '--echo', '--flush', '--force', '--help', '--log-in', '--log-io', '--log-out', '--log-timing', '--logging-format', '--output-limit', '--quiet', '--return', '--version'] };

/**
 * 前置きの命令（plain[k]）が、値を字として動かす旗（scripts。su の `-c`・flock の file の後ろの `-c`）を持つなら、その旗の語の位置。flock は旗・file の後ろの語だけを見る
 * （後ろの命令の引数の `-c` を取り違えない）。su は旗を並べ替えるので、`--` までの全ての語を見る。
 */
function scriptFlagAt(plain: string[], k: number): number | undefined {
  const prefix = prefixOf(plain[k]);
  if (prefix?.scripts === undefined) return undefined;
  let operands = prefix.operands ?? 0;
  for (let i = k + 1; i < plain.length; i += 1) {
    const word = plain[i] ?? '';
    // su は利用者の名の後ろの語を shell に渡すので、`--` の後ろの -c も字を動かす（`su root -- -c '…'`。review-8 の指摘 3）。
    if (word === '--') {
      if (prefix.permutes === true) continue;
      return undefined;
    }
    if (word.startsWith('-') && word !== '-') {
      const read = readFlag(prefix, word);
      if (read.opt !== undefined && prefix.scripts.has(read.opt)) return i;
      if (read.kind === 'next') i += 1;
      continue;
    }
    if (word === '-') continue;
    if (operands > 0) operands -= 1;
    else if (prefix.permutes !== true) return undefined;
  }
  return undefined;
}

/** 前置きの命令（words[k]。印は除いて見る）が、字を動かす旗（su -c・flock … -c）で動くか。そうなら前置きとして辿らず、innerOf で中を読む（guard の walkPrefix も使う）。 */
export const takesScript = (words: string[], k: number): boolean => scriptFlagAt(unmarkAll(words), k) !== undefined;

/**
 * 命令（words[at] が名。印の残った語）が字を命令として動かすなら、その中（local-68 の plan-2 の (3)。前は sh -c・eval だけを開き、watch・su -c などはすり抜けた）。
 * eval は語をつないだ字、shell（sh など）は `-c` の字、su・flock は -c の字、watch は -x の無い時はつないだ字（sh -c で動かす）・-x の時は語のまま、
 * script は util-linux の `-c` の字か、BSD・macOS の file の後ろの語のまま。頭を整える head() と、guard の役割と Key の替えの判じが使う。
 */
export function innerOf(words: string[], at: number): Inner | undefined {
  const plain = unmarkAll(words);
  const name = plain[at]?.split('/').at(-1) ?? '';
  if (name === 'eval') return { scripts: [words.slice(at + 1).join(' ')], here: true };
  if (SHELLS.has(name)) {
    const c = plain.findIndex((w, k) => k > at && /^-[a-z]*c[a-z]*$/.test(w));
    const script = c === -1 ? undefined : words[c + 1];
    return script === undefined ? undefined : { scripts: [script] };
  }
  const prefix = prefixOf(plain[at]);
  const flag = scriptFlagAt(plain, at);
  if (prefix !== undefined && flag !== undefined) {
    const script = readFlag(prefix, plain[flag] ?? '').value === undefined ? words[flag + 1] : readFlag(prefix, words[flag] ?? '').value;
    const clears = plain.slice(at + 1).some(w => w.startsWith('-') && flagIn(prefix.clears, w, readFlag(prefix, w)));
    return script === undefined ? undefined : { scripts: [script], ...(clears ? { clears: true as const } : {}) };
  }
  if (name === 'watch') return watchInner(words, plain, at);
  if (name === 'script') return scriptInner(words, plain, at);
  return undefined;
}

/** watch の中（innerOf）。短い旗は getopt と同じに字ごとに読み、-d の後ろの字は -d の値（`-dx` の x は -x でない）。 */
function watchInner(words: string[], plain: string[], at: number): Inner | undefined {
  let exec = false;
  let i = at + 1;
  for (; i < plain.length && (plain[i] ?? '').startsWith('-'); i += 1) {
    const word = plain[i] ?? '';
    if (word === '--') {
      i += 1;
      break;
    }
    if (word.startsWith('--')) {
      const read = readFlag(WATCH, word);
      if (read.long === '--exec') exec = true;
      if (read.kind === 'next') i += 1;
      continue;
    }
    for (let j = 1; j < word.length; j += 1) {
      const c = word[j] ?? '';
      if (c === 'x') exec = true;
      if (c === 'd') break;
      if (WATCH.values.has(`-${c}`)) {
        if (j === word.length - 1) i += 1;
        break;
      }
    }
  }
  if (i >= words.length) return undefined;
  return exec ? { scripts: [], at: i } : { scripts: [words.slice(i).join(' ')] };
}

/**
 * script の中（innerOf）。BSD・macOS は旗の後ろの file で旗の読みをやめ、file の後ろの語を命令として動かす（`script -q /dev/null roster setup`）。util-linux は `-c 字`
 * （旗を並べ替えるので file の後ろの -c も）。file より前の -c は util-linux の形。file より後ろの -c は、後ろの命令の旗（`claude -c`）か util-linux の字か読み分けられないので、
 * 両方の読みを返す（review-8 の指摘 1）。
 */
function scriptInner(words: string[], plain: string[], at: number): Inner | undefined {
  const scripts: string[] = [];
  const take = (i: number): number => {
    const read = readFlag(SCRIPT, plain[i] ?? '');
    if (read.opt === '-c' || read.opt === '--command') {
      const script = read.value === undefined ? words[i + 1] : readFlag(SCRIPT, words[i] ?? '').value;
      if (script !== undefined) scripts.push(script);
    }
    return read.kind === 'next' ? i + 1 : i;
  };
  let i = at + 1;
  for (; i < plain.length && (plain[i] ?? '').startsWith('-'); i += 1) {
    if (plain[i] === '--') {
      i += 1;
      break;
    }
    i = take(i);
  }
  if (scripts.length > 0) return { scripts };
  for (let k = i + 1; k < plain.length; k += 1) if ((plain[k] ?? '').startsWith('-')) k = take(k);
  // file の後ろに語が在れば、それが命令。
  const command = i + 1 < words.length ? { at: i + 1 } : {};
  return scripts.length === 0 && command.at === undefined ? undefined : { scripts, ...command };
}

/**
 * 前置きの並び（頭の代入・予約語・前置きの命令と旗と operand）を辿った、後ろの命令の名の位置（at）。在り処を見るだけの `command -v x` は command の位置。
 * 読み分けられない旗（sudo -h）は choose が決める: value は次の語を値と読む、flag は値でないと読む、split は辿るのをやめてその旗の位置（split）を返す（head() が両方の読みを読む）。
 */
function walkHead(plain: string[], choose: (k: number) => 'value' | 'flag' | 'split'): { at: number, split?: number } {
  let k = 0;
  for (;;) {
    while (k < plain.length && ASSIGNMENT.test(plain[k] ?? '')) k += 1;
    if (RESERVED_WORDS.has(plain[k] ?? '')) {
      k += 1;
      continue;
    }
    const prefix = prefixOf(plain[k]);
    if (prefix === undefined || takesScript(plain, k)) return { at: k };
    const at = k;
    let lookup = false;
    // 旗と旗の値を飛ばす。`--` で旗が終わる。
    for (k += 1; k < plain.length && (plain[k] ?? '').startsWith('-'); k += 1) {
      const flag = plain[k] ?? '';
      if (flag === '--') {
        k += 1;
        break;
      }
      if (prefix.lookup?.test(flag) === true) lookup = true;
      const read = readFlag(prefix, flag);
      if (read.kind === 'next') k += 1;
      else if (read.kind === 'ambiguous') {
        const chosen = choose(k);
        if (chosen === 'split') return { at: k, split: k };
        if (chosen === 'value') k += 1;
      }
    }
    // 在り処を見るだけの `command -v x` は後ろを動かさないので、command を命令の名のまま残す。
    if (lookup) return { at };
    k += prefix.operands ?? 0;
  }
}

/**
 * 単純な命令（語の並び）の、前置きの並びを辿った後ろの命令の名の位置（guard-cli・guard-chrome の道具の見分けが使う。local-68 の (1)。前は guard ごとに別の表を持った）。
 * 読み分けられない旗（sudo -h）は、次の語が前置きの名か旗なら値でない、ほかは値と読む。
 */
export function prefixEnd(words: readonly string[]): number {
  const plain = unmarkAll([...words]);
  return walkHead(plain, k => (prefixOf(plain[k + 1]) !== undefined || (plain[k + 1] ?? '-').startsWith('-') ? 'flag' : 'value')).at;
}

/** 単純な命令 1 つの頭を整える。sh -c と eval は、中の字を命令として読む。決めるのは印を除いた字で、返す語には印を残す。 */
function head(given: string[], bodies: boolean): string[][] {
  // env -S の字は、語に割って env の引数として読み直す（1 行に貼り直さない。review-2 の指摘 2）。
  const words = openEnvSplit(given);
  const plain = unmarkAll(words);
  const walked = walkHead(plain, k => ((plain[k + 1] ?? '-').startsWith('-') ? 'flag' : 'split'));
  if (walked.split !== undefined) {
    // 読み分けられない旗（sudo -h）: 値と読む形と、値を取らないと読む形の両方を読む。次の語が旗なら値でないので分けない（重ねた `-h -h …` で読みの数が増えない。
    // review-2 の指摘 1）。値を取らない側は、その旗を値の無い旗（`-`）に置き換えて読み直す（同じ所でまた分けない）。
    const k = walked.split;
    return [...head([...words.slice(0, k), ...words.slice(k + 2)], bodies), ...head([...words.slice(0, k), '-', ...words.slice(k + 1)], bodies)];
  }
  const k = walked.at;
  const rest = plain.slice(k);
  const name = rest[0]?.split('/').at(-1);
  // 命令の名が置き換えだけの語（`$(…) args`）は、名を読めないので命令に数えない（前からの形）。
  if (name === undefined || name === '') return [];
  // sh -c・eval などの中の字は、印の残った語から読む（中の語の途中の置き換えにも印を残す。決めるのは印を除いた字。review-4 の指摘 2）。
  const inner = innerOf(words, k);
  if (inner !== undefined) return [...inner.scripts.flatMap(script => splitCommandsMarked(script, bodies)), ...(inner.at === undefined ? [] : head(words.slice(inner.at), bodies))];
  return [[name, ...words.slice(k + 1)]];
}
