// 外へ出す字の当て（outbound.ts）の、命令を動かす folder の読み（local-86）。1 つの命令の字の中の `cd`・`pushd` と git の `-C` を前から順に追い、
// 的の folder を「ありうる物」の集まりにする。`~`・`$HOME`・同じ字の中の代入（`d=…`）・`for w in …` の値は開く。
// 読めない物（知らない変数・命令の置き換え・glob・pipe と後ろで動かす `&` の中の cd・loop の中の相対の cd・loop の中の break・continue・`source`・`case`・関数の定義・
// `--git-dir`・GIT_DIR）は「読めない」にして、的を読まない側（outbound.ts が、出してよい owner の repo と読まずに当てる側）に倒す。
// 括り（`( … )`・命令の置き換え）と sh -c などの中の cd はその中だけに効かせ、`{ … }`・if・loop を pipe か `&` に渡した時は中の cd を外に効かせない。
// if・`||` の後ろ・cd でない命令の後の `&&` の後ろ（並びの終わりから）・loop の後は、通らなかった時の物もありうるとする。loop の本体は、入る時の物が前の回の終わりの物と合わせて変わらなくなるまで読み直す。
// 真似るのは「うっかり」を見分けるのに要るところまで（別名・zsh の AUTO_CD・引用した `~` と `$` は見ない）。
import { isAbsolute, resolve } from 'node:path';
import { type ScopedCommand, scopedCommands, SUBSTITUTED } from './shell.ts';

/** 命令を動かす folder のありうる物（undefined は読めない）。 */
export type Dirs = string[] | undefined;

/** 変数の値のありうる物（undefined は読めない）。 */
type Vars = Map<string, string[] | undefined>;

/** 追う途中の folder と変数。gitDir は、GIT_DIR・GIT_WORK_TREE を代入か export した（後の git の的を読めない）。 */
interface State {
  here: Dirs
  vars: Vars
  gitDir: boolean
}

/**
 * 開いた `{`・if・case・loop。before は入る前の物、start は中で読んだ命令の並びの始まり。
 * loop だけ: head は開いた命令の番号、body は読み直す始まりの番号（for は次の命令、while・until は条件から）、entry は本体に入る時の物、passes は読み直した回数。
 */
interface Frame {
  kind: 'group' | 'if' | 'case' | 'loop'
  before: State
  start: number
  /** 開いた命令の前が pipe（bash では subshell、zsh では今の shell で動く。閉じた所で入る前の物と合わせる）。 */
  piped?: boolean
  head?: number
  body?: number
  entry?: State
  passes?: number
}

/** 追いの設定。 */
export interface DirEnv {
  /** `~` と `$HOME` の値（無ければ読めない）。 */
  home?: string | undefined
  /** CDPATH が在れば、相対の cd の先は読めない。 */
  cdpath?: string | undefined
  /** 環境に GIT_DIR・GIT_WORK_TREE が在れば、git の的を読めない。 */
  gitDir?: boolean | undefined
}

/** 外へ出しうる命令 1 つ（頭を整えた語）と、それを動かす folder。 */
export interface DirCommand {
  words: string[]
  /** 動かす folder のありうる物（git は `-C` を当てた後。undefined は読めない）。 */
  dirs: Dirs
  /** 読めない時の、書いたままの字（訳に出す）。 */
  literal: string
}

/** ありうる物の数の上限（越えたら読めない）。 */
const MAX_DIRS = 32;
/** loop の本体を読み直す回数の上限（越えたら、変わり続ける物を読めない物にして、もう 1 度読む）。 */
const MAX_PASSES = 8;

/** 頭の、飛ばす語（shell の語と、今の shell で動かす前置き。`{` は組として開く）。 */
const LEADS = new Set(['do', 'then', 'else', 'elif', '{', '!', 'time', 'builtin', 'command', 'noglob', 'nocorrect']);
const CLOSERS: Readonly<Record<string, Frame['kind']>> = { '}': 'group', 'fi': 'if', 'esac': 'case', 'done': 'loop' };
const ASSIGN = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/s;
const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const GIT_ENV = /^GIT_(?:DIR|WORK_TREE)$/;
/** 変数を名指して書き替える命令（値は読めない）。 */
const SETTERS = new Set(['read', 'mapfile', 'readarray', 'getopts', 'unset']);
/** 代入を引数に取る命令。 */
const DECLARERS = new Set(['export', 'local', 'declare', 'typeset', 'readonly']);
const MOVERS = new Set(['cd', 'pushd', 'popd']);

const base = (w: string | undefined): string => (w ?? '').split('/').at(-1) ?? '';
const cap = (list: string[]): string[] | undefined => (list.length > MAX_DIRS ? undefined : list);
const union = (a: string[] | undefined, b: string[] | undefined): string[] | undefined =>
  a === undefined || b === undefined ? undefined : cap([...new Set([...a, ...b])]);
const sameList = (a: string[] | undefined, b: string[] | undefined): boolean =>
  a === undefined || b === undefined ? a === b : a.length === b.length && a.every(x => b.includes(x));
const copy = (s: State): State => ({ here: s.here === undefined ? undefined : [...s.here], vars: new Map(s.vars), gitDir: s.gitDir });
const names = (a: State, b: State): string[] => [...new Set([...a.vars.keys(), ...b.vars.keys()])];
/** どちらもありうる物（片方に無い変数は読めない）。 */
function merge(a: State, b: State): State {
  return { here: union(a.here, b.here), vars: new Map(names(a, b).map(n => [n, union(a.vars.get(n), b.vars.get(n))])), gitDir: a.gitDir || b.gitDir };
}
function same(a: State, b: State): boolean {
  return sameList(a.here, b.here) && a.gitDir === b.gitDir && names(a, b).every(n => a.vars.has(n) === b.vars.has(n) && sameList(a.vars.get(n), b.vars.get(n)));
}
/** a と b で違う物を読めない物にした物（loop の読み直しを終わらせる）。 */
function widen(a: State, b: State): State {
  return {
    here: sameList(a.here, b.here) ? a.here : undefined,
    vars: new Map(names(a, b).map(n => [n, sameList(a.vars.get(n), b.vars.get(n)) ? a.vars.get(n) : undefined])),
    gitDir: a.gitDir || b.gitDir,
  };
}
/** 前後の区切りが pipe か、後ろで動かす `&`（その命令は subshell で動き、cd と代入は後ろに効くか分からない）。 */
const detached = (s: ScopedCommand): boolean => s.before === '|' || s.after === '|' || s.after === '&';

/**
 * 語 1 つを開く（`~`・`$NAME`・`${NAME}`）。ありうる字の並び。読めなければ undefined
 * （命令の置き換え・知らない変数・ほかの形の `$`・glob・`{a,b}`・値が空か空白を含む）。
 */
export function expandWord(word: string, vars: ReadonlyMap<string, string[] | undefined>, home: string | undefined): string[] | undefined {
  if (word.includes(SUBSTITUTED)) return undefined;
  let text = word;
  if (/^~(?=\/|$)/.test(text)) {
    if (home === undefined) return undefined;
    text = home + text.slice(1);
  }
  else if (text.startsWith('~') || text.startsWith('=')) return undefined;
  let out = [''];
  let at = 0;
  const literal = (s: string): boolean => {
    if (/[$*?[`]/.test(s) || /\{[^}]*,/.test(s)) return false;
    out = out.map(o => o + s);
    return true;
  };
  for (const m of text.matchAll(/\$(?:\{([A-Za-z_][A-Za-z0-9_]*)\}|([A-Za-z_][A-Za-z0-9_]*))/g)) {
    if (!literal(text.slice(at, m.index))) return undefined;
    const name = m[1] ?? m[2] ?? '';
    const values = vars.has(name) ? vars.get(name) : name === 'HOME' && home !== undefined ? [home] : undefined;
    // 空の値は、引用しなければ語ごと消えるので読めない（`git -C $d commit` の -C が commit を取る）。
    if (values === undefined || values.some(v => v === '' || /\s/.test(v))) return undefined;
    const next = out.flatMap(o => values.map(v => o + v));
    if (next.length > MAX_DIRS) return undefined;
    out = next;
    at = m.index + m[0].length;
  }
  if (!literal(text.slice(at))) return undefined;
  return [...new Set(out)];
}

/** folder のありうる物に、path の語 1 つを当てた物（読めなければ undefined）。 */
function moveDirs(here: Dirs, word: string, vars: ReadonlyMap<string, string[] | undefined>, home: string | undefined): Dirs {
  const to = expandWord(word, vars, home);
  if (to === undefined) return undefined;
  if (to.every(t => isAbsolute(t))) return cap([...new Set(to.map(t => resolve(t)))]);
  if (here === undefined) return undefined;
  return cap([...new Set(here.flatMap(h => to.map(t => resolve(h, t))))]);
}

/** git の前の旗の `-C` を当てた folder（`--git-dir`・`--work-tree` が在れば読めない）と、読めなくした字。 */
function gitDirs(words: readonly string[], st: State, home: string | undefined): { dirs: Dirs, literal?: string } {
  let dirs = st.here;
  let literal: string | undefined;
  for (let i = 1; i < words.length && (words[i] ?? '').startsWith('-'); i++) {
    const w = words[i] ?? '';
    if (/^--(?:git-dir|work-tree)(?:=|$)/.test(w)) return { dirs: undefined, literal: `git ${w}` };
    if (w === '-C') {
      const next = moveDirs(dirs, words[i + 1] ?? '', st.vars, home);
      if (next === undefined && literal === undefined) literal = `git -C ${words[i + 1] ?? ''}`;
      dirs = next;
      i += 1;
    }
    else if (w === '-c' || w === '--namespace' || w === '--exec-path') i += 1;
  }
  return { dirs, ...(literal === undefined ? {} : { literal }) };
}

/** 読んだ命令 1 つ（dirs は、全て読み終えてから、その時の物で決める）。 */
interface Pending {
  words: string[]
  st: State
  gitEnv: boolean
  literal: string
}

/**
 * 命令の字を前から追い、外へ出しうる命令（頭を整えた語の並びで、gh か git を含む物）ごとに、それを動かす folder のありうる物を返す。
 * cwd は打った時の作業 folder。
 */
export function dirCommands(command: string, cwd: string, env: DirEnv = {}): DirCommand[] {
  const list = scopedCommands(command);
  const found: Pending[] = [];
  let st: State = { here: [cwd], vars: new Map(), gitDir: env.gitDir === true };
  let frames: Frame[] = [];
  /** 開いている括りごとの、入る前の物（外から）。 */
  const saved: { id: number, st: State, frames: Frame[] }[] = [];
  let broken = false;
  let literal = cwd;
  /** `&&` の後ろの、通るか分からない cd・代入の前の物（and・or の並びが終わった所で合わせる）。 */
  let chainBase: State | undefined;
  /** 今の命令・前の命令が cd・pushd・popd か（`cd a && cd b` の後ろの cd は、前の cd が通れば通る）。 */
  let lastMoved = false;
  let prevMoved = false;
  const inLoop = (): boolean => frames.some(f => f.kind === 'loop');
  /** 後ろを全て読めない物にする（case・閉じの合わない語・関数の定義）。 */
  const unknownAll = (why: string): void => {
    literal = why;
    st = { here: undefined, vars: new Map([...st.vars.keys()].map(k => [k, undefined])), gitDir: true };
    frames = [];
    broken = true;
  };

  const assign = (name: string, value: string, scoped: ScopedCommand): void => {
    guard(scoped);
    if (GIT_ENV.test(name)) st.gitDir = true;
    // loop の中で自分を読む代入（d=$d/x）は、回ごとに違うので読めない。配列（`d=(a b)`。`(` で切れる）も読まない。
    const self = new RegExp(`\\$\\{?${name}(?![A-Za-z0-9_])`).test(value);
    const values = detached(scoped) || scoped.after === '(' || (inLoop() && self) ? undefined : expandWord(value, st.vars, env.home);
    // `||` の後ろは、動かなかった時の前の値もありうる。
    st.vars.set(name, scoped.before === '||' ? union(st.vars.has(name) ? st.vars.get(name) : undefined, values) : values);
  };
  /** `&&` の後ろで、前が cd でない（`test -d x && cd x`）なら、動く前の物を取っておく（並びの終わりで合わせる）。 */
  const guard = (scoped: ScopedCommand): void => {
    if (scoped.before === '&&' && !prevMoved && chainBase === undefined) chainBase = copy(st);
  };
  const move = (to: State, name: string, args: string[], scoped: ScopedCommand): void => {
    const rest = [...args];
    while (rest[0] !== undefined && /^-[LPe@]+$/.test(rest[0])) rest.shift();
    if (rest[0] === '--') rest.shift();
    literal = `${name} ${rest.join(' ')}`.trim();
    const target = rest[0] ?? '~';
    const opened = expandWord(target, to.vars, env.home);
    const relative = opened === undefined || opened.some(t => !isAbsolute(t));
    // pipe・`&` の中・popd・`cd -`・`cd +1`・zsh の `cd old new`・引数の無い pushd は、先を読めない。相対の先は、CDPATH が在る時と、loop の中
    // （回ごとに前の回の folder から動く）でも読めない。
    const dark = detached(scoped) || name === 'popd' || rest.length > 1 || (name === 'pushd' && rest.length === 0) || /^[-+]/.test(rest[0] ?? '')
      || (relative && ((env.cdpath ?? '') !== '' || inLoop()));
    const moved = dark ? undefined : moveDirs(to.here, target, to.vars, env.home);
    if (to === st) guard(scoped);
    // `||` の後ろは、動かなかった時の前の folder もありうる。
    to.here = scoped.before === '||' ? union(to.here, moved) : moved;
  };

  let i = 0;
  while (i < list.length) {
    const at = i;
    const scoped = list[i];
    i += 1;
    if (scoped === undefined) break;
    // 前の命令で and・or の並びが終わっていれば、通るか分からなかった cd・代入の前の物と合わせる。
    const prev = list[at - 1];
    if (chainBase !== undefined && prev !== undefined && prev.after !== '&&' && prev.after !== '||') {
      st = merge(chainBase, st);
      chainBase = undefined;
    }
    prevMoved = lastMoved;
    lastMoved = false;
    if (scoped.depth < 0 && !broken) unknownAll('case か、閉じの合わない括り');
    if (!broken) {
      // 括りを出たら、入る前の物へ戻し、新しく入った括りごとに、入る前の物を取っておく。
      let k = 0;
      while (k < saved.length && saved[k]?.id === scoped.groups[k]) k += 1;
      while (saved.length > k) {
        const back = saved.pop();
        if (back !== undefined) ({ st, frames } = back);
      }
      for (const id of scoped.groups.slice(k)) saved.push({ id, st: copy(st), frames: [...frames] });
    }
    if (broken) st.here = undefined;
    const keyword = scoped.raw[0] ?? '';
    // 閉じる語。
    const closes = CLOSERS[keyword];
    if (closes !== undefined) {
      const frame = frames.at(-1);
      if (frame?.kind !== closes) {
        if (!broken) unknownAll('閉じの合わない if・loop・{ }');
        continue;
      }
      // loop: 入る時の物と前の回の終わりの物を合わせて変われば、本体を読み直す（その回に読んだ命令は捨てる）。
      if (frame.kind === 'loop' && frame.entry !== undefined && frame.body !== undefined) {
        const next = merge(frame.entry, st);
        if (!same(next, frame.entry)) {
          frame.passes = (frame.passes ?? 0) + 1;
          frame.entry = frame.passes > MAX_PASSES ? widen(frame.entry, next) : next;
          found.length = frame.start;
          chainBase = undefined;
          st = copy(frame.entry);
          i = frame.body;
          continue;
        }
      }
      frames.pop();
      // pipe・`&` に渡した組は subshell で動くので、中の物は外に効かない。ほかは、通らなかった時の入る前の物もありうる（`{ }` は必ず通る）。
      // pipe の右に置いた組は、bash では subshell、zsh では今の shell で動くので、どちらもありうる。
      if (scoped.after === '|' || scoped.after === '&') st = copy(frame.before);
      else if (frame.kind !== 'group' || frame.piped === true) st = merge(frame.before, st);
      continue;
    }
    // else・elif の枝は、then の枝を通らずにも来る。
    if ((keyword === 'else' || keyword === 'elif') && frames.at(-1)?.kind === 'if') st = merge(frames.at(-1)?.before ?? st, st);
    let words = [...scoped.raw];
    while (words.length > 0 && LEADS.has(words[0] ?? '')) {
      if (words[0] === '{') frames.push({ kind: 'group', before: copy(st), start: found.length, piped: scoped.before === '|' });
      words = words.slice(1);
    }
    const opener = words[0] ?? '';
    const top = frames.at(-1);
    if (opener === 'for' || opener === 'select') {
      const name = words[1] ?? '';
      if (!NAME.test(name)) {
        unknownAll('for の形');
        continue;
      }
      const values = words[2] === 'in' ? words.slice(3).map(w => expandWord(w, st.vars, env.home)) : [undefined];
      const frame: Frame = { kind: 'loop', before: copy(st), start: found.length, head: at, body: at + 1, passes: 0 };
      st.vars.set(name, values.some(v => v === undefined) ? undefined : cap([...new Set(values.flatMap(v => v ?? []))]));
      frame.entry = copy(st);
      frames.push(frame);
      continue;
    }
    // case は、型の書き方（`a)`・`(a)`）に依らず、枝ごとに読まないので、後ろを読めない物にする。
    if (opener === 'case') {
      unknownAll('case');
      continue;
    }
    // loop の中の break・continue は、後ろの命令を飛ばすので、後ろを読めない物にする。
    if ((opener === 'break' || opener === 'continue') && inLoop()) {
      unknownAll(opener);
      continue;
    }
    if (opener === 'if' || opener === 'while' || opener === 'until') {
      // 読み直しで while・until の条件に戻った時は、開き直さない。
      if (!(top?.kind === 'loop' && top.head === at)) {
        frames.push(opener === 'if'
          ? { kind: 'if', before: copy(st), start: found.length }
          : { kind: 'loop', before: copy(st), start: found.length, head: at, body: at, entry: copy(st), passes: 0 });
      }
      words = words.slice(1);
      while (words.length > 0 && LEADS.has(words[0] ?? '')) words = words.slice(1);
    }
    // 関数の定義（`f() {`・`function f`）の中の cd は、定義の所で動くかを読めないので、後ろを読めない物にする。
    if (words[0] === 'function' || (words.length === 1 && scoped.after === '(' && !ASSIGN.test(words[0] ?? ''))) {
      unknownAll('関数の定義');
      continue;
    }
    // 足す代入（`d+=/x`）と、添字の代入（`d[0]=x`）は読めない。
    for (const w of words) {
      const m = /^([A-Za-z_][A-Za-z0-9_]*)(?:\+=|\[)/.exec(w);
      if (m !== null) st.vars.set(m[1] ?? '', undefined);
    }
    // 代入だけの命令。
    if (words.length > 0 && words.every(w => ASSIGN.test(w))) {
      for (const w of words) assign(ASSIGN.exec(w)?.[1] ?? '', ASSIGN.exec(w)?.[2] ?? '', scoped);
      continue;
    }
    // 一時の代入（`X=1 cmd`）は飛ばす。
    let temp = 0;
    while (temp < words.length && ASSIGN.test(words[temp] ?? '')) temp += 1;
    words = words.slice(temp);
    const name = base(words[0]);
    if (DECLARERS.has(name)) {
      const args = words.slice(1);
      // 旗の付いた宣言（declare -n など）は、名指した変数を読めない。
      const flagged = args.some(a => a.startsWith('-'));
      for (const a of args) {
        const m = ASSIGN.exec(a);
        const named = m?.[1] ?? (NAME.test(a) ? a : undefined);
        if (named !== undefined && GIT_ENV.test(named)) st.gitDir = true;
        if (m !== null && !flagged) assign(m[1] ?? '', m[2] ?? '', scoped);
        else if (flagged && named !== undefined) st.vars.set(named, undefined);
      }
      continue;
    }
    if (SETTERS.has(name) || (name === 'printf' && words.includes('-v'))) {
      for (const w of words.slice(1)) {
        if (!NAME.test(w)) continue;
        st.vars.set(w, undefined);
        if (GIT_ENV.test(w)) st.gitDir = true;
      }
      continue;
    }
    if (name === 'source' || name === '.') {
      literal = `${name} ${words.slice(1).join(' ')}`.trim();
      st = { here: undefined, vars: new Map([...st.vars.keys()].map(k => [k, undefined])), gitDir: true };
      continue;
    }
    if (MOVERS.has(name)) {
      move(st, name, words.slice(1), scoped);
      lastMoved = true;
      continue;
    }
    // git・gh の的を替える代入（`GIT_DIR=… git`・`env GIT_DIR=… gh`・`sh -c 'GIT_DIR=… git …'`）が、git・gh の語より前に在れば、的を読めない
    // （後ろの commit の文の字は見ない）。
    const gitAt = scoped.raw.findIndex(w => base(w) === 'git' || base(w) === 'gh');
    const gitEnv = (gitAt === -1 ? scoped.raw : scoped.raw.slice(0, gitAt)).some(w => /(?:^|\s)GIT_(?:DIR|WORK_TREE)=/.test(w));
    // 頭を整えた語が、ほかの命令に渡した字（sh -c・xargs など）なら、中の cd はその中だけに効かせる。eval は今の shell に効く。
    const direct = scoped.commands.every(c => base(c[0]) === name);
    const inner = direct || name === 'eval' ? st : copy(st);
    for (const words2 of scoped.commands) {
      const n2 = base(words2[0]);
      if (!direct && MOVERS.has(n2)) {
        move(inner, n2, words2.slice(1), scoped);
        continue;
      }
      if (!words2.some(w => base(w) === 'gh' || base(w) === 'git')) continue;
      found.push({ words: words2, st: copy(inner), gitEnv, literal });
    }
  }
  return found.map((p) => {
    const rest = p.words.slice(p.words.findIndex(w => base(w) === 'gh' || base(w) === 'git'));
    // GIT_DIR は gh の的（git の remote）も替える（gh が -R・URL・GH_REPO で名指せば、outbound.ts がそちらを的にする）。
    if (p.gitEnv || p.st.gitDir) return { words: p.words, dirs: undefined, literal: 'GIT_DIR・GIT_WORK_TREE の代入' };
    if (base(rest[0]) !== 'git') return { words: p.words, dirs: p.st.here, literal: p.literal };
    const git = gitDirs(rest, p.st, env.home);
    return { words: p.words, dirs: git.dirs, literal: p.st.here === undefined ? p.literal : (git.literal ?? p.literal) };
  });
}
