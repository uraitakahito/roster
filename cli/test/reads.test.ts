// 起動時に読んだ物の照らし（local-114。reads.ts）: 作り物の会話の記録で、読むはずの物の印（✓・◔・✗・◐・＋）を見る。
// 記録の形は Claude Code の jsonl（2027-01 の記録で確かめた形）。中身は作り物で、本物の記録の字は使わない。
import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { diskFile, projectClaudes, userClaude } from '../src/commands/reads.ts';
import { bashRead, importsOf, judge, observe, publicReads, type Expected, type JudgeInput } from '../src/reads.ts';

const home = '/Users/me';
const tmp = mkdtempSync(join(tmpdir(), 'roster-reads-'));
const file = (rel: string, text: string, mtime?: Date): string => {
  const path = join(tmp, rel);
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, text);
  if (mtime !== undefined) utimesSync(path, mtime, mtime);
  return path;
};

const T0 = '2027-01-02T00:00:00.000Z';
const at = (min: number): string => new Date(Date.parse(T0) + min * 60_000).toISOString();
const old = new Date(Date.parse(T0) - 3600_000);

const userMd = file('config/CLAUDE.md', '# 決まり\n本文\n', old);
const skillMd = file('skills/software-engineer/SKILL.md', '---\nname: x\n---\n本文\n', old);
// 終わりに改行のある file（本物の protocol.md と同じ。disk で行を数える時に 1 行多く数えないかを見る）。
const protocol = file('skills/_shared/protocol.md', `${Array.from({ length: 100 }, (_, i) => `行 ${i + 1}`).join('\n')}\n`, old);
const briefFile = file('pages/p/k/brief-1.html', '<p>依頼</p>', old);
const BRIEF_URL = 'http://127.0.0.1:8801/p/k/brief-1.html';
const tpmMemory = `${home}/.config/claude/projects/-Users-me-projects-ai/memory/MEMORY.md`;
const ownMemory = `${home}/.config/claude/projects/-Users-me--cache-review/memory/MEMORY.md`;

const expected: Expected[] = [
  { kind: 'user', path: userMd },
  { kind: 'skill', path: skillMd },
  { kind: 'protocol', path: protocol },
  { kind: 'brief', path: briefFile, url: BRIEF_URL },
];

let n = 0;
const id = (): string => `u${++n}`;
const instructions = (min: number, files: { path: string, type: string, content: string }[]): object => ({ type: 'attachment', timestamp: at(min), uuid: id(), attachment: { type: 'instructions', files } });
const skill = (min: number, dir: string): object => ({ type: 'user', isMeta: true, timestamp: at(min), uuid: id(), message: { role: 'user', content: [{ type: 'text', text: `Base directory for this skill: ${dir}\n\n# 本文` }] } });
const call = (min: number, tool: 'Read' | 'Bash', input: object, result: object | undefined, content = 'ok', cwd = tmp): object[] => {
  const tid = `t${++n}`;
  return [
    { type: 'assistant', timestamp: at(min), uuid: id(), cwd, message: { content: [{ type: 'tool_use', id: tid, name: tool, input }] } },
    { type: 'user', timestamp: at(min), uuid: id(), cwd, toolUseResult: result, message: { content: [{ type: 'tool_result', tool_use_id: tid, content }] } },
  ];
};
const read = (min: number, path: string, start: number, count: number, total: number): object[] => call(min, 'Read', { file_path: path }, { type: 'text', file: { filePath: path, startLine: start, numLines: count, totalLines: total } });
const bash = (min: number, command: string, content = 'ok', cwd = tmp): object[] => call(min, 'Bash', { command }, { stdout: content }, content, cwd);
const compact = (min: number, preserved: string[] = []): object => ({ type: 'system', subtype: 'compact_boundary', timestamp: at(min), uuid: id(), compactMetadata: { preservedMessages: { allUuids: preserved } } });

const startup = (): object[] => [
  skill(0, join(tmp, 'skills', 'software-engineer')),
  instructions(0, [{ path: userMd, type: 'User', content: '# 決まり\n本文\n' }]),
];

const run = (lines: object[], extra: Partial<JudgeInput> = {}): ReturnType<typeof judge> => judge({
  observed: observe(lines),
  expected,
  home,
  otherRoleDirs: [`${home}/projects/ai`],
  disk: diskFile,
  pageFile: url => url === BRIEF_URL ? briefFile : undefined,
  now: new Date(at(100)),
  ...extra,
});
const markOf = (r: ReturnType<typeof judge>, kind: string): string | undefined => r.rows.find(x => x.kind === kind)?.mark;

describe('読むはずの物の印', () => {
  test('起動時の指示と skill・Read で全部読んだ protocol.md・cat で読んだ依頼書は ✓ で、読んだ数は 4 / 4', () => {
    const r = run([...startup(), ...read(1, protocol, 1, 100, 100), ...bash(2, `cat "$(roster page path ${BRIEF_URL})"`)]);
    expect(r.rows.map(x => [x.kind, x.mark])).toEqual(expect.arrayContaining([['user', 'ok'], ['skill', 'ok'], ['protocol', 'ok'], ['brief', 'ok']]));
    expect(r.ring).toEqual({ read: 4, expected: 4 });
  });

  test('offset の無い Read でも、返した行が一部なら ◔（n / m 行）で、読んだ数に数えない', () => {
    const r = run([...startup(), ...read(1, protocol, 1, 60, 100)]);
    expect(r.rows.find(x => x.kind === 'protocol')).toMatchObject({ mark: 'partial', lines: { seen: 60, total: 100 } });
    expect(r.ring.read).toBe(2);
  });

  test('何度かの Read と sed -n の範囲は重ねて数え、全ての行に届けば ✓', () => {
    const r = run([...startup(), ...read(1, protocol, 1, 50, 100), ...bash(2, `sed -n 51,100p ${protocol}`)]);
    expect(markOf(r, 'protocol')).toBe('ok');
  });

  test('roster page path を打っただけでは依頼書を読んだに数えない', () => {
    const r = run([...startup(), ...bash(1, `roster page path ${BRIEF_URL}`, briefFile)]);
    expect(r.rows.find(x => x.kind === 'brief')).toMatchObject({ mark: 'missing' });
  });

  test('変数に入れた依頼書の path を sed で読めば ✓（f=$(roster page path …); sed … "$f" | grep -v …）', () => {
    const r = run([...startup(), ...bash(1, `f=$(roster page path ${BRIEF_URL} | head -1); sed -e 's/<[^>]*>//g' "$f" | grep -v '^\\s*$'`)]);
    expect(markOf(r, 'brief')).toBe('ok');
  });

  test('相対の path と cd・変数の path の Bash は解いて比べる。grep・wc・head に渡した物は触れただけ', () => {
    const dir = join(tmp, 'skills');
    expect(bashRead('cd skills/_shared && cat protocol.md', tmp, protocol, home, false)).toEqual({ how: 'full' });
    expect(bashRead(`P=${protocol}; sed -n 1,80p "$P"`, tmp, protocol, home, false)).toEqual({ how: 'lines', ranges: [[1, 80]] });
    expect(bashRead('grep -n 見出し _shared/protocol.md', dir, protocol, home, false)).toEqual({ how: 'touched' });
    expect(bashRead('wc -l _shared/protocol.md', dir, protocol, home, false)).toEqual({ how: 'touched' });
    expect(bashRead('cat _shared/protocol.md | head -40', dir, protocol, home, false)).toEqual({ how: 'touched' });
    expect(bashRead('cat "$UNKNOWN/protocol.md"', dir, protocol, home, false)).toBeUndefined();
    const r = run([...startup(), ...bash(1, 'grep -n 見出し _shared/protocol.md', 'ok', dir)]);
    expect(markOf(r, 'protocol')).toBe('missing');
  });

  test('出力が persisted-output に保存された cat は、全部でなく一部（行は分からない）', () => {
    const r = run([...startup(), ...bash(1, `cat ${protocol}`, '<persisted-output>\nOutput too large')]);
    expect(r.rows.find(x => x.kind === 'protocol')).toMatchObject({ mark: 'partial', lines: { seen: 0, total: 100 } });
  });

  test('CLAUDE.md が @ で指す file が無ければ ✗（file が無い）で、指す file と行を訳にする', () => {
    const withImport = file('config2/CLAUDE.md', '# 決まり\n\n- @guidelines/style.md\n`@not/this.md` は code\n');
    const imports = importsOf('# 決まり\n\n- @guidelines/style.md\n`@not/this.md` は code\n', withImport, home);
    expect(imports).toEqual([{ path: join(tmp, 'config2', 'guidelines', 'style.md'), line: 3 }]);
    const r = run(startup(), { expected: [...expected, { kind: 'import', path: imports[0]?.path ?? '', why: { file: withImport, line: 3 } }] });
    expect(r.rows.find(x => x.kind === 'import')).toMatchObject({ mark: 'missing', reason: 'no-file', why: { line: 3 } });
  });
});

describe('圧縮の境', () => {
  test('境より前だけに読んだ protocol.md と依頼書は ✗（圧縮の後に読み直していない）。compact_file_reference は数えない', () => {
    const lines = [
      ...startup(),
      ...read(1, protocol, 1, 100, 100),
      ...bash(2, `cat "$(roster page path ${BRIEF_URL})"`),
      compact(10),
      { type: 'attachment', timestamp: at(10), uuid: id(), attachment: { type: 'compact_file_reference', filename: protocol, pathOnly: true } },
      { type: 'attachment', timestamp: at(10), uuid: id(), attachment: { type: 'invoked_skills', skills: [{ name: 'software-engineer', path: 'projectSettings:software-engineer', content: '# 本文' }] } },
      instructions(10, [{ path: userMd, type: 'User', content: '# 決まり\n本文\n' }]),
    ];
    const r = run(lines);
    expect(r.rows.find(x => x.kind === 'protocol')).toMatchObject({ mark: 'missing', reason: 'after-compact' });
    expect(r.rows.find(x => x.kind === 'brief')).toMatchObject({ mark: 'missing', reason: 'after-compact' });
    expect(markOf(r, 'skill')).toBe('ok');
    expect(markOf(r, 'user')).toBe('ok');
    expect(r.compactions).toBe(1);
  });

  test('境の後に読み直せば ✓。境が残した行（preserved）の読みは、境より前でも数える', () => {
    const before = read(1, protocol, 1, 100, 100);
    const keptUuid = (before[1] as { uuid: string }).uuid;
    const r = run([...startup(), ...before, compact(10, [keptUuid]), instructions(10, [{ path: userMd, type: 'User', content: '# 決まり\n本文\n' }])]);
    expect(markOf(r, 'protocol')).toBe('ok');
    const again = run([...startup(), ...read(1, protocol, 1, 100, 100), compact(10), ...read(11, protocol, 1, 100, 100)]);
    expect(markOf(again, 'protocol')).toBe('ok');
  });

  test('境の後に指示が付き直さなければ、HUMAN の CLAUDE.md も ✗（圧縮の後に読み直していない）', () => {
    const r = run([...startup(), compact(10)]);
    expect(r.rows.find(x => x.kind === 'user')).toMatchObject({ mark: 'missing', reason: 'after-compact' });
  });
});

describe('古い', () => {
  test('記録の中身と disk の違いが空白だけなら古いにしない。中身が違えば ◐', () => {
    expect(markOf(run([...startup().slice(0, 1), instructions(0, [{ path: userMd, type: 'User', content: '  # 決まり  \n本文' }])]), 'user')).toBe('ok');
    expect(markOf(run([...startup().slice(0, 1), instructions(0, [{ path: userMd, type: 'User', content: '# 前の決まり\n' }])]), 'user')).toBe('stale');
  });

  test('SKILL.md と protocol.md は disk の変えた時刻で比べる（記録の SKILL.md は形が disk と違うので、中身では比べない）', () => {
    expect(markOf(run([...startup(), ...read(1, protocol, 1, 100, 100)]), 'skill')).toBe('ok');
    const later = file('skills2/software-engineer/SKILL.md', '本文', new Date(at(50)));
    const r = run([skill(0, join(tmp, 'skills2', 'software-engineer'))], { expected: [{ kind: 'skill', path: later }] });
    expect(markOf(r, 'skill')).toBe('stale');
  });
});

describe('読むはずの物の外', () => {
  test('TPM の folder の auto memory は ＋（別の役の物）、自分の folder の物は「そのほか」、入れ子の CLAUDE.md は「作業の repo の決まり」', () => {
    const r = run([
      ...startup(),
      instructions(0, [{ path: tpmMemory, type: 'AutoMem', content: 'TPM の決まり' }, { path: ownMemory, type: 'AutoMem', content: '自分の物' }]),
      { type: 'attachment', timestamp: at(3), uuid: id(), attachment: { type: 'nested_memory', path: '/repo/CLAUDE.md', content: { path: '/repo/CLAUDE.md', type: 'Project', content: 'repo の決まり' } } },
    ]);
    expect(r.rows.find(x => x.path === '~/.config/claude/projects/-Users-me-projects-ai/memory/MEMORY.md')?.mark).toBe('extra');
    expect(r.rows.find(x => x.path.includes('cache-review'))?.mark).toBe('other');
    expect(r.rows.find(x => x.path === '/repo/CLAUDE.md')?.mark).toBe('repo');
  });

  test('path は家の folder を ~ に縮め、出す JSON に読んだ中身は入れない', () => {
    const r = run([...startup(), instructions(0, [{ path: tpmMemory, type: 'AutoMem', content: '中身' }])]);
    const out = JSON.stringify(publicReads(r));
    expect(out).not.toContain('/Users/me');
    expect(out).not.toContain('中身');
  });

  test('HUMAN の email が入る session_context の行は読まない', () => {
    const lines = [...startup(), { type: 'attachment', timestamp: at(0), uuid: id(), attachment: { type: 'session_context', context: 'user@example.com' } }];
    expect(JSON.stringify(observe(lines))).not.toContain('example.com');
  });
});

describe('読むはずの物の組み方', () => {
  test('HUMAN の CLAUDE.md は会話の記録の path から設定の folder を引く', () => {
    expect(userClaude({}, '/Users/me/.config/claude/projects/-x/s.jsonl')).toBe('/Users/me/.config/claude/CLAUDE.md');
  });

  test('cwd から上の CLAUDE.md を上から並べ、家の .claude/CLAUDE.md は除く', () => {
    const top = file('h/CLAUDE.md', 'a');
    file('h/.claude/CLAUDE.md', 'b');
    const inner = file('h/work/repo/CLAUDE.md', 'c');
    const found = projectClaudes(join(tmp, 'h', 'work', 'repo'), join(tmp, 'h'));
    expect(found.filter(p => p.startsWith(tmp))).toEqual([top, inner]);
  });
});

describe('review-3 の指摘（sed の範囲・行の数え・pipe・redirect・CLAUDE.local.md）', () => {
  test('1 つの命令に並べた sed -n の範囲は、間の行を読んだに数えず ◔（24 / 100 行）', () => {
    const r = run([...startup(), ...bash(1, `sed -n 1,10p ${protocol}; sed -n 87,100p ${protocol}`)]);
    expect(r.rows.find(x => x.kind === 'protocol')).toMatchObject({ mark: 'partial', lines: { seen: 24, total: 100 } });
    expect(bashRead(`sed -n '1,10p;87,100p' ${protocol}`, tmp, protocol, home, false)).toEqual({ how: 'lines', ranges: [[1, 10], [87, 100]] });
  });

  test('終わりに改行のある file を sed -n だけで全ての行まで読めば ✓（disk の行の数を 1 多く数えない）', () => {
    const r = run([...startup(), ...bash(1, `sed -n 1,100p ${protocol}`)]);
    expect(markOf(r, 'protocol')).toBe('ok');
  });

  test('cat を grep・sed -n・awk に渡したら触れただけ、cat・less に渡したら全部', () => {
    for (const tail of ['grep -n x', 'sed -n 1,5p', 'awk 1', 'rg x']) expect(bashRead(`cat ${protocol} | ${tail}`, tmp, protocol, home, false)).toEqual({ how: 'touched' });
    expect(bashRead(`cat ${protocol} | less`, tmp, protocol, home, false)).toEqual({ how: 'full' });
    expect(bashRead(`cat ${protocol} | grep -v '^$'`, tmp, protocol, home, false)).toEqual({ how: 'full' });
    expect(bashRead(`cat ${protocol} | grep -v x`, tmp, protocol, home, false)).toEqual({ how: 'touched' });
  });

  test('redirect の先の file は読んだに数えない', () => {
    expect(bashRead(`cat new.md > ${protocol}`, tmp, protocol, home, false)).toBeUndefined();
    expect(bashRead(`cat new.md >>${protocol}`, tmp, protocol, home, false)).toBeUndefined();
    expect(bashRead(`cat < ${protocol}`, tmp, protocol, home, false)).toEqual({ how: 'full' });
    // 出力を file に書いた読みは、画面に出ていないので触れただけ（誤りだけを書く 2> は読んだまま）。
    expect(bashRead(`sed -n 1,5p ${protocol} > out.txt`, tmp, protocol, home, false)).toEqual({ how: 'touched' });
    expect(bashRead(`cat ${protocol} >out.txt`, tmp, protocol, home, false)).toEqual({ how: 'touched' });
    expect(bashRead(`cat ${protocol} 2>/dev/null`, tmp, protocol, home, false)).toEqual({ how: 'full' });
  });

  test('cwd の CLAUDE.local.md も読むはずの物に入れる', () => {
    const d = join(tmp, 'local-md');
    mkdirSync(d, { recursive: true });
    writeFileSync(join(d, 'CLAUDE.local.md'), '# 手元の決まり\n');
    expect(projectClaudes(d, '/Users/me')).toContain(join(d, 'CLAUDE.local.md'));
  });
});
