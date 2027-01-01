// 外へ出す字の当て（outbound.ts）の、命令を動かす folder の読み（local-86）。1 つの命令の字の中の `cd`・`pushd` と git の `-C` を前から順に追い、
// 的の folder を「ありうる物」の集まりにする。`~`・`$HOME`・同じ字の中の代入（`d=…`）・`for w in …` の値は開く。
// 読めない物（知らない変数・命令の置き換え・glob・pipe と後ろで動かす `&` の中の cd・loop の中の相対の cd・`source`・`--git-dir`・`case`）は
// 「読めない」にして、的を読まない側（outbound.ts が、出してよい owner の repo と読まずに当てる側）に倒す。subshell（`( … )`・命令の置き換え）と
// sh -c などの中の cd は、その中だけに効かせる。if と loop は、閉じた後に、入る前の物もありうるとする。loop の中の命令は、前の回の終わりの物もありうるとする。
// 真似るのは「うっかり」を見分けるのに要るところまで（関数・別名・zsh の AUTO_CD・引用した `~` と `$` は見ない）。
import { isAbsolute, resolve } from 'node:path';
import { type ScopedCommand, scopedCommands, SUBSTITUTED } from './shell.ts';

/** 命令を動かす folder のありうる物（undefined は読めない）。 */
export type Dirs = string[] | undefined;

/** 変数の値のありうる物（undefined は読めない）。 */
type Vars = Map<string, string[] | undefined>;

/** 追う途中の folder と変数。 */
interface State {
  here: Dirs
  vars: Vars
}

/** 開いた if・case・loop。start は、loop の中で読んだ命令の並びの始まり。 */
interface Frame {
  kind: 'if' | 'case' | 'loop'
  before: State
  start: number
}

/** 追いの設定。 */
export interface DirEnv {
  /** `~` と `$HOME` の値（無ければ読めない）。 */
  home?: string | undefined
  /** CDPATH が在れば、相対の cd の先は読めない。 */
  cdpath?: string | undefined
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

/** 頭の、飛ばす語（shell の語と、今の shell で動かす前置き）。 */
const LEADS = new Set(['do', 'then', 'else', 'elif', '{', '!', 'time', 'builtin', 'command', 'noglob', 'nocorrect']);
const ASSIGN = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/s;
const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
/** 変数を名指して書き替える命令（値は読めない）。 */
const SETTERS = new Set(['read', 'mapfile', 'readarray', 'getopts', 'unset']);
/** 代入を引数に取る命令。 */
const DECLARERS = new Set(['export', 'local', 'declare', 'typeset', 'readonly']);
const MOVERS = new Set(['cd', 'pushd', 'popd']);

const base = (w: string | undefined): string => (w ?? '').split('/').at(-1) ?? '';
const cap = (list: string[]): string[] | undefined => (list.length > MAX_DIRS ? undefined : list);
const union = (a: string[] | undefined, b: string[] | undefined): string[] | undefined =>
  a === undefined || b === undefined ? undefined : cap([...new Set([...a, ...b])]);
const copy = (s: State): State => ({ here: s.here === undefined ? undefined : [...s.here], vars: new Map(s.vars) });
/** どちらもありうる物（片方に無い変数は読めない）。 */
function merge(a: State, b: State): State {
  const names = new Set([...a.vars.keys(), ...b.vars.keys()]);
  return { here: union(a.here, b.here), vars: new Map([...names].map(n => [n, union(a.vars.get(n), b.vars.get(n))])) };
}
/** 前後の区切りが pipe か、後ろで動かす `&`（その命令は subshell で動き、cd と代入は後ろに効くか分からない）。 */
const detached = (s: ScopedCommand): boolean => s.before === '|' || s.after === '|' || s.after === '&';

/**
 * 語 1 つを開く（`~`・`$NAME`・`${NAME}`）。ありうる字の並び。読めなければ undefined
 * （命令の置き換え・知らない変数・ほかの形の `$`・glob・`{a,b}`・値に空白）。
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

/** 頭の shell の語を飛ばした語。 */
function lead(words: string[]): string[] {
  let k = 0;
  while (k < words.length && LEADS.has(words[k] ?? '')) k += 1;
  return words.slice(k);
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
  const found: Pending[] = [];
  let st: State = { here: [cwd], vars: new Map() };
  let frames: Frame[] = [];
  /** subshell の深さごとの、入る前の物。 */
  const saved: { st: State, frames: Frame[] }[] = [];
  let broken = false;
  let literal = cwd;
  const inLoop = (): boolean => frames.some(f => f.kind === 'loop');
  const unknownAll = (): void => {
    literal = 'case か、閉じの合わない if・loop';
    st = { here: undefined, vars: new Map([...st.vars.keys()].map(k => [k, undefined])) };
    frames = [];
    broken = true;
  };

  const assign = (to: State, name: string, value: string, scoped: ScopedCommand): void => {
    // loop の中で自分を読む代入（d=$d/x）は、回ごとに違うので読めない。配列（`d=(a b)`。`(` で切れる）も読まない。
    const self = new RegExp(`\\$\\{?${name}(?![A-Za-z0-9_])`).test(value);
    to.vars.set(name, detached(scoped) || scoped.after === '(' || (inLoop() && self) ? undefined : expandWord(value, to.vars, env.home));
  };
  const move = (to: State, name: string, args: string[], scoped: ScopedCommand): void => {
    const rest = [...args];
    while (rest[0] !== undefined && /^-[LPe@]+$/.test(rest[0])) rest.shift();
    if (rest[0] === '--') rest.shift();
    literal = `${name} ${rest.join(' ')}`.trim();
    // pipe・`&` の中・popd・`cd -`・`cd +1`・zsh の `cd old new`・引数の無い pushd は、先を読めない。
    if (detached(scoped) || name === 'popd' || rest.length > 1 || (name === 'pushd' && rest.length === 0) || /^[-+]/.test(rest[0] ?? '')) {
      to.here = undefined;
      return;
    }
    const target = rest[0] ?? '~';
    const opened = expandWord(target, to.vars, env.home);
    // 相対の先は、CDPATH が在る時と、loop の中（回ごとに前の回の folder から動く）では読めない。
    if ((opened === undefined || opened.some(t => !isAbsolute(t))) && ((env.cdpath ?? '') !== '' || inLoop())) {
      to.here = undefined;
      return;
    }
    to.here = moveDirs(to.here, target, to.vars, env.home);
  };

  for (const scoped of scopedCommands(command)) {
    if (scoped.depth < 0) unknownAll();
    while (!broken && saved.length < scoped.depth) saved.push({ st: copy(st), frames: [...frames] });
    while (!broken && saved.length > scoped.depth) {
      const back = saved.pop();
      if (back !== undefined) ({ st, frames } = back);
    }
    if (broken) st.here = undefined;
    const keyword = scoped.raw[0] ?? '';
    // 閉じる語。loop の中の命令は、前の回の終わりの物でも動く。
    if (keyword === 'fi' || keyword === 'done' || keyword === 'esac') {
      const frame = frames.pop();
      if (frame === undefined || frame.kind !== (keyword === 'fi' ? 'if' : keyword === 'done' ? 'loop' : 'case')) {
        unknownAll();
        continue;
      }
      if (frame.kind === 'loop') for (const p of found.slice(frame.start)) p.st = merge(p.st, st);
      st = merge(frame.before, st);
      continue;
    }
    // else・elif の枝は、then の枝を通らずにも来る。
    if ((keyword === 'else' || keyword === 'elif') && frames.at(-1)?.kind === 'if') st = merge(frames.at(-1)?.before ?? st, st);
    let words = lead(scoped.raw);
    const opener = words[0] ?? '';
    if (opener === 'for' || opener === 'select') {
      frames.push({ kind: 'loop', before: copy(st), start: found.length });
      const name = words[1] ?? '';
      if (!NAME.test(name)) unknownAll();
      else if (words[2] === 'in') {
        const values = words.slice(3).map(w => expandWord(w, st.vars, env.home));
        st.vars.set(name, values.some(v => v === undefined) ? undefined : cap([...new Set(values.flatMap(v => v ?? []))]));
      }
      else st.vars.set(name, undefined);
      continue;
    }
    if (opener === 'case') {
      frames.push({ kind: 'case', before: copy(st), start: found.length });
      continue;
    }
    if (opener === 'if' || opener === 'while' || opener === 'until') {
      frames.push({ kind: opener === 'if' ? 'if' : 'loop', before: copy(st), start: found.length });
      words = lead(words.slice(1));
    }
    // 足す代入（`d+=/x`）と、添字の代入（`d[0]=x`）は読めない。
    for (const w of words) {
      const m = /^([A-Za-z_][A-Za-z0-9_]*)(?:\+=|\[)/.exec(w);
      if (m !== null) st.vars.set(m[1] ?? '', undefined);
    }
    // 代入だけの命令。
    if (words.length > 0 && words.every(w => ASSIGN.test(w))) {
      for (const w of words) assign(st, ASSIGN.exec(w)?.[1] ?? '', ASSIGN.exec(w)?.[2] ?? '', scoped);
      continue;
    }
    // 一時の代入（`X=1 cmd`）は飛ばす。git の的を替える物（GIT_DIR・GIT_WORK_TREE）が在れば、的を読めない。
    let temp = 0;
    while (temp < words.length && ASSIGN.test(words[temp] ?? '')) temp += 1;
    const gitEnv = words.slice(0, temp).some(w => /^GIT_(?:DIR|WORK_TREE)=/.test(w));
    words = words.slice(temp);
    const name = base(words[0]);
    if (DECLARERS.has(name)) {
      const args = words.slice(1);
      // 旗の付いた宣言（declare -n など）は、名指した変数を読めない。
      const flagged = args.some(a => a.startsWith('-'));
      for (const a of args) {
        const m = ASSIGN.exec(a);
        if (m !== null) {
          if (flagged) st.vars.set(m[1] ?? '', undefined);
          else assign(st, m[1] ?? '', m[2] ?? '', scoped);
        }
        else if (flagged && NAME.test(a)) st.vars.set(a, undefined);
      }
      continue;
    }
    if (SETTERS.has(name) || (name === 'printf' && words.includes('-v'))) {
      for (const w of words.slice(1)) if (NAME.test(w)) st.vars.set(w, undefined);
      continue;
    }
    if (name === 'source' || name === '.') {
      literal = `${name} ${words.slice(1).join(' ')}`.trim();
      st = { here: undefined, vars: new Map([...st.vars.keys()].map(k => [k, undefined])) };
      continue;
    }
    if (MOVERS.has(name)) {
      move(st, name, words.slice(1), scoped);
      continue;
    }
    // 頭を整えた語が、ほかの命令に渡した字（sh -c・xargs など）なら、中の cd はその中だけに効かせる。eval は今の shell に効く。
    const direct = scoped.commands.every(c => base(c[0]) === name);
    const inner = direct || name === 'eval' ? st : copy(st);
    for (const words2 of scoped.commands) {
      const n2 = base(words2[0]);
      if (!direct && MOVERS.has(n2)) {
        move(inner, n2, words2.slice(1), scoped);
        continue;
      }
      if (!words2.some(w => w === 'gh' || w === 'git' || base(w) === 'gh' || base(w) === 'git')) continue;
      found.push({ words: words2, st: copy(inner), gitEnv, literal });
    }
  }
  return found.map((p) => {
    const j = p.words.findIndex(w => base(w) === 'gh' || base(w) === 'git');
    const rest = p.words.slice(j);
    if (p.gitEnv) return { words: p.words, dirs: undefined, literal: 'GIT_DIR・GIT_WORK_TREE の代入' };
    if (base(rest[0]) !== 'git') return { words: p.words, dirs: p.st.here, literal: p.literal };
    const git = gitDirs(rest, p.st, env.home);
    return { words: p.words, dirs: git.dirs, literal: p.st.here === undefined ? p.literal : (git.literal ?? p.literal) };
  });
}
