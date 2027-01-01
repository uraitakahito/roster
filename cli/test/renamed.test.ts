// 利用者の役の名替え（Product Manager → CEO は t-pdu8 の C2、CEO → HUMAN は local-78 の H2）: 書く値は今の名（human）にし、
// 前のバージョンの記録の前の名の値（ceo と、その前の pm）を、読む入口で今の名の値と同じに読む。
// 見出し・状態の字・返事の相手・設定の手続き・台帳の源・監査の欄・file の名の新旧と、前の名の字を書く所が無いことを見る。
// サービスの間の値（castlist の待ちの種類・置き場の返事の相手・名簿の上の者の印）は内の名 ceo のまま（wire-names.ts）。
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { inputTimeBetween, inputTimeFile } from '../src/commands/input-time.ts';
import { askHumanUrl } from '../src/commands/messages.ts';
import { inState, party } from '../src/commands/reply.ts';
import { relayedAt, RELAYED_FILE } from '../src/commands/route.ts';
import { incidentReview } from '../src/commands/incident.ts';
import type { PageRecord } from '../src/commands/page.ts';
import { appendAudit, readAudits } from '../src/audits.ts';
import { ledgerDir, readIncidents } from '../src/incidents.ts';
import { buildProgram, commandPaths } from '../src/program.ts';
import { currentHeading, currentWaitKind, FORMER_NAMES_FILE, formerNameUsed, formerOptions, renamedOption, sentLog, waitKindOfText } from '../src/renamed.ts';
import { TpmError } from '../src/skill-sets.ts';
import { waitKindOf } from '../src/wait-send.ts';
import { WIRE_HUMAN } from '../src/wire-names.ts';
import { world } from './helpers.ts';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');

describe('見出しと送った記録', () => {
  test('前の名【ask-pm】・【ask-ceo】は今の名【ask-human】に寄せ、ほかの見出しはそのまま', () => {
    expect(currentHeading('ask-pm')).toBe('ask-human');
    expect(currentHeading('ask-ceo')).toBe('ask-human');
    expect(currentHeading('ask-human')).toBe('ask-human');
    expect(currentHeading('done')).toBe('done');
  });

  test('log.jsonl の前の名の行（見出し・pmInputAt）を今の名に寄せて読む。欄の名 ceoInputAt は内の名のまま、在ればそれを取る', () => {
    const w = world();
    const dir = w.tpm.state.dir;
    mkdirSync(dir, { recursive: true });
    const rows = [
      { id: 'a', at: '2026-12-25T00:00:00.000Z', heading: 'ask-ceo', key: 'AI-8', text: '【ask-ceo】http://x/confirm-1.html' },
      { id: 'b', at: '2026-12-25T00:01:00.000Z', heading: 'answer', key: 'AI-8', text: '【answer】「案 A」', ceoInputAt: '2026-12-25T00:00:30.000Z' },
      { id: 'c', at: '2026-12-25T00:02:00.000Z', heading: 'answer', key: 'AI-8', text: '【answer】「案 B」', pmInputAt: '2026-12-25T00:01:30.000Z', ceoInputAt: '2026-12-25T00:01:40.000Z' },
      { id: 'd', at: '2026-12-25T00:03:00.000Z', heading: 'ask-pm', key: 'AI-8', text: '【ask-pm】http://x/confirm-2.html' },
      { id: 'e', at: '2026-12-25T00:04:00.000Z', heading: 'ask-human', key: 'AI-8', text: '【ask-human】http://x/confirm-3.html' },
    ];
    writeFileSync(join(dir, 'log.jsonl'), rows.map(r => `${JSON.stringify(r)}\n`).join(''));
    const log = sentLog(w.tpm.state);
    expect(log.map(l => l.heading)).toEqual(['ask-human', 'answer', 'answer', 'ask-human', 'ask-human']);
    expect(log.map(l => l.ceoInputAt)).toEqual([undefined, '2026-12-25T00:00:30.000Z', '2026-12-25T00:01:40.000Z', undefined, undefined]);
    expect(log.some(l => 'pmInputAt' in l)).toBe(false);
    // 本文の字は、受けたまま（見せる字は替えない）。
    expect(log[0]?.text).toBe('【ask-ceo】http://x/confirm-1.html');
  });

  test('【ask-pm】の行の確認の URL は、前の名・新しい名の頭のどちらからも同じに引く（字の長さで切らない）', () => {
    expect(askHumanUrl({ text: '【ask-pm】http://x/confirm-1.html\n項目: 案' })).toBe('http://x/confirm-1.html');
    expect(askHumanUrl({ text: '【ask-ceo】http://x/confirm-1.html\n項目: 案' })).toBe('http://x/confirm-1.html');
    expect(askHumanUrl({ text: '【ask-human】http://x/confirm-1.html\n項目: 案' })).toBe('http://x/confirm-1.html');
    expect(askHumanUrl({ text: '【ask-pm】 http://x/confirm-1.html' })).toBe('');
  });
});

describe('状態の字と待ちの種類', () => {
  test('前の字 回答待ち(CEO)・回答待ち(PM) は、回答待ち(HUMAN) と同じ種類 human に読み、castlist へは内の名 ceo を送る', () => {
    expect(waitKindOfText('回答待ち(HUMAN): 案')).toBe('human');
    expect(waitKindOfText('回答待ち(CEO): 案')).toBe('human');
    expect(waitKindOfText('回答待ち(PM): 案')).toBe('human');
    expect(waitKindOfText('作業中: x')).toBe('work');
    expect(waitKindOfText('メッセージキューが応えません')).toBeUndefined();
    expect(waitKindOf('回答待ち(PM): 案')).toBe('ceo');
    expect(waitKindOf('回答待ち(CEO): 案')).toBe('ceo');
    expect(waitKindOf('回答待ち(HUMAN): 案')).toBe(WIRE_HUMAN);
    expect(WIRE_HUMAN).toBe('ceo');
    expect(waitKindOf('メッセージキューが応えません')).toBe('other');
  });

  test('roster wait の kind の前の名 pm・ceo は、今の名 human に寄せる', () => {
    expect(currentWaitKind('pm')).toBe('human');
    expect(currentWaitKind('ceo')).toBe('human');
    expect(currentWaitKind('human')).toBe('human');
    expect(currentWaitKind('tpm')).toBe('tpm');
  });
});

describe('返事の相手', () => {
  test('前の名 --on ceo・--on pm と置き場の waits_on: ceo・pm は、HUMAN（human）と同じに読む', () => {
    expect(party('human')).toBe('human');
    expect(party('ceo')).toBe('human');
    expect(party('pm')).toBe('human');
    expect(party('review')).toBe('review');
    expect(party('boss')).toBeUndefined();
    for (const waitsOn of ['pm', 'ceo', undefined]) {
      // 置き場は HUMAN の待ちの相手を書かない（既定の相手）か、内の名 ceo で返す。
      const page = { ...(waitsOn === undefined ? {} : { waits_on: waitsOn }), asked_at: '2026-12-25T00:00:00.000Z' } as unknown as PageRecord;
      expect(inState(page, 'waiting', 'human'), String(waitsOn)).toBe(true);
      expect(inState(page, 'waiting', 'review'), String(waitsOn)).toBe(false);
    }
  });
});

describe('台帳・監査・file の名', () => {
  test('台帳の件の源と tag の前の名 ceo-hand・pm-hand は、human-hand に寄せて読む', () => {
    const w = world();
    const dir = join(ledgerDir(w.tpm), 'incidents');
    mkdirSync(dir, { recursive: true });
    const base = { at: '2026-12-25T00:00:00.000Z', project: 'p', key: 'tpm', by: 'TPM', role: 'tpm', text: '画面の操作を頼んだ', severe: false, status: 'open' };
    writeFileSync(join(dir, '1.jsonc'), JSON.stringify({ ...base, n: 1, source: 'ceo-hand', tags: ['ceo-hand'] }));
    writeFileSync(join(dir, '2.jsonc'), JSON.stringify({ ...base, n: 2, source: 'pm-hand', tags: ['pm-hand'] }));
    writeFileSync(join(dir, '3.jsonc'), JSON.stringify({ ...base, n: 3, source: 'human-hand', tags: ['human-hand'] }));
    expect(readIncidents(w.tpm).map(i => [i.source, i.tags])).toEqual([['human-hand', ['human-hand']], ['human-hand', ['human-hand']], ['human-hand', ['human-hand']]]);
  });

  test('roster incident review --tag の前の値 ceo-hand・pm-hand も、今の値 human-hand の件を引き、前の名として記録する', () => {
    const w = world();
    const dir = join(ledgerDir(w.tpm), 'incidents');
    mkdirSync(dir, { recursive: true });
    const base = { at: '2026-12-25T00:00:00.000Z', project: w.project, key: 'tpm', by: 'TPM', role: 'tpm', text: '画面の操作を頼んだ', severe: false, status: 'open' };
    writeFileSync(join(dir, '1.jsonc'), JSON.stringify({ ...base, n: 1, source: 'ceo-hand', tags: ['ceo-hand'] }));
    writeFileSync(join(dir, '2.jsonc'), JSON.stringify({ ...base, n: 2, source: 'human-hand', tags: ['human-hand'] }));
    const count = (tag: string): number => (JSON.parse(incidentReview(w.tpm, { tag, json: true, allProjects: true })[0] ?? '[]') as unknown[]).length;
    expect(count('human-hand')).toBe(2);
    expect(count('ceo-hand')).toBe(2);
    expect(count('pm-hand')).toBe(2);
    expect(w.tpm.state.lines<{ used: string, current: string }>(FORMER_NAMES_FILE).map(l => `${l.used}→${l.current}`)).toEqual(['--tag ceo-hand→--tag human-hand', '--tag pm-hand→--tag human-hand']);
  });

  test('監査の page-deleted の前の名の欄 pm は、内の名の欄 ceo に寄せて読む', () => {
    const w = world();
    appendAudit(w.tpm, { kind: 'page-deleted', url: 'http://x/audit-1.html', by: 'TPM', ceo: '消してよい' });
    w.tpm.state.append('audits.jsonl', { at: '2026-12-25T00:00:00.000Z', kind: 'page-deleted', url: 'http://x/audit-2.html', by: 'TPM', pm: '消して' });
    expect(readAudits(w.tpm).map(e => e.kind === 'page-deleted' ? [e.ceo, 'pm' in e] : [])).toEqual([['消してよい', false], ['消して', false]]);
  });

  test('伝えた時刻の控えは、内の名 ceo-relayed.jsonl に書き、前の名の file の行を先に読む', () => {
    const w = world();
    expect(RELAYED_FILE).toBe('ceo-relayed.jsonl');
    w.tpm.state.append('pm-relayed.jsonl', { id: 'a', at: '2026-12-25T00:00:00.000Z' });
    w.tpm.state.append('ceo-relayed.jsonl', { id: 'a', at: '2026-12-25T00:05:00.000Z' });
    w.tpm.state.append('ceo-relayed.jsonl', { id: 'b', at: '2026-12-25T00:06:00.000Z' });
    expect(relayedAt(w.tpm, 'a')).toBe('2026-12-25T00:00:00.000Z');
    expect(relayedAt(w.tpm, 'b')).toBe('2026-12-25T00:06:00.000Z');
  });

  test('人の入力の時刻は、TPM 側の行ごとの ceo-input/<Key>.jsonc に書いて読む。前の名 pm-input.jsonc・ceo-input.jsonc は読まない（t-wr54）', () => {
    const w = world();
    expect(inputTimeFile('tpm')).toBe('ceo-input/tpm.jsonc');
    w.tpm.state.write('pm-input.jsonc', { at: '2026-12-25T00:01:00.000Z' });
    w.tpm.state.write('ceo-input.jsonc', { at: '2026-12-25T00:01:00.000Z' });
    expect(inputTimeBetween(w.tpm, '2026-12-25T00:00:00.000Z', '2026-12-25T01:00:00.000Z')).toBeUndefined();
    w.tpm.state.write(inputTimeFile('tpm'), { at: '2026-12-25T00:02:00.000Z' });
    expect(inputTimeBetween(w.tpm, '2026-12-25T00:00:00.000Z', '2026-12-25T01:00:00.000Z')).toBe('2026-12-25T00:02:00.000Z');
  });
});

describe('命令と旗の別名', () => {
  const program = buildProgram();
  const sub = (...names: string[]) => names.reduce((c, n) => {
    const next = c.commands.find(x => x.name() === n);
    if (next === undefined) throw new Error(`命令 ${n} が無い`);
    return next;
  }, program);

  test('ask pm・ask ceo は、ask human と同じ旗で在り、help と命令の一覧（COMMANDS と比べる commandPaths）には出ない', () => {
    expect(commandPaths(program)).toContain('ask human');
    for (const former of ['pm', 'ceo']) {
      expect(commandPaths(program)).not.toContain(`ask ${former}`);
      expect(sub('ask', former).options.map(o => o.long)).toEqual(sub('ask', 'human').options.map(o => o.long));
      expect(sub('ask').helpInformation()).not.toMatch(new RegExp(`\\b${former}\\b`));
    }
  });

  test('前の名の旗（--ceo・--ceo-answer・--ceo-quote・--pm）は help に出さず、今の名（--human・--human-answer・--human-quote）を出す', () => {
    const cases: [string[], string[], string[]][] = [
      [['page', 'delete'], ['--human'], ['--ceo', '--pm']],
      [['task', 'raise'], ['--human'], ['--ceo']],
      [['task', 'lower'], ['--human'], ['--ceo']],
      [['director-route', 'off'], ['--human'], ['--ceo']],
      [['director-route', 'on'], ['--human'], ['--ceo']],
      [['ask', 'director'], ['--human-answer', '--human-quote'], ['--ceo-answer', '--ceo-quote']],
      [['report', 'director'], ['--human-answer', '--human-quote'], ['--ceo-answer', '--ceo-quote']],
      [['instruct'], ['--human-answer', '--human-quote'], ['--ceo-answer', '--ceo-quote']],
    ];
    for (const [path, current, formers] of cases) {
      const c = sub(...path);
      const help = c.helpInformation();
      for (const flag of current) expect(help, `${path.join(' ')} ${flag}`).toMatch(new RegExp(`${flag}\\b`));
      for (const flag of formers) {
        expect(help, `${path.join(' ')} ${flag}`).not.toMatch(new RegExp(`${flag}(?![\\w-])`));
        expect(c.options.some(o => o.long === flag), `${path.join(' ')} ${flag}`).toBe(true);
      }
    }
  });

  test('前の名の旗は、今の名の旗と同じ値に寄せ、1 行と記録を残す。違う値が 2 つなら断る', () => {
    const w = world();
    const out: string[] = [];
    const write = (line: string): number => out.push(line);
    expect(formerOptions(w.tpm, '--human', undefined, [['--ceo', 'a']], write)).toBe('a');
    expect(formerOptions(w.tpm, '--human', 'a', [['--ceo', undefined], ['--pm', undefined]], write)).toBe('a');
    expect(formerOptions(w.tpm, '--human', undefined, [['--ceo', undefined], ['--pm', 'b']], write)).toBe('b');
    expect(() => formerOptions(w.tpm, '--human', 'a', [['--ceo', 'b']], write)).toThrow(TpmError);
    // 断った回は、記録に書かない。
    expect(out).toHaveLength(2);
    expect(w.tpm.state.lines<{ used: string, current: string }>(FORMER_NAMES_FILE).map(l => `${l.used}→${l.current}`)).toEqual(['--ceo→--human', '--pm→--human']);
  });

  test('前の名が使われたら、1 行を返し、former-names.jsonl に 1 行足す（設定の値は記録しない）', () => {
    const w = world();
    const out: string[] = [];
    formerNameUsed(w.tpm, 'roster ask ceo', 'roster ask human', line => out.push(line));
    expect(out).toEqual(['roster: 前の名 roster ask ceo で打たれました。今の名は roster ask human です（動きは同じ）']);
    const written = w.tpm.state.lines<Record<string, unknown>>(FORMER_NAMES_FILE);
    expect(written).toHaveLength(1);
    expect(written[0]).toMatchObject({ used: 'roster ask ceo', current: 'roster ask human' });
    expect(typeof written[0]?.by).toBe('string');
  });

  test('仲間の道 other-tpm と cross-project は外した。Director との道は director-route（t-wr54）', () => {
    expect(program.commands.find(c => c.name() === 'other-tpm')).toBeUndefined();
    expect(program.commands.find(c => c.name() === 'cross-project')).toBeUndefined();
    for (const name of ['list', 'off', 'on']) expect(sub('director-route', name).name()).toBe(name);
  });

  test('新しい名と前の名の旗に違う値を書けば断る。どちらか 1 つなら、その値', () => {
    expect(renamedOption('--human', '--ceo', 'a', undefined)).toBe('a');
    expect(renamedOption('--human', '--ceo', undefined, 'b')).toBe('b');
    expect(renamedOption('--human', '--ceo', 'a', 'a')).toBe('a');
    expect(renamedOption('--human', '--ceo', undefined, undefined)).toBeUndefined();
    expect(() => renamedOption('--human', '--ceo', 'a', 'b')).toThrow(TpmError);
  });
});

describe('書く所が前の名の値を書かない', () => {
  /** cli/src の .ts を、注を外した字で返す。 */
  function sources(dir: string): { file: string, code: string }[] {
    return readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) return sources(path);
      if (!name.endsWith('.ts')) return [];
      const code = readFileSync(path, 'utf8').replaceAll(/\/\*[\s\S]*?\*\//g, '').replaceAll(/(^|[^:'"`])\/\/.*$/gm, '$1');
      return [{ file: relative(SRC, path), code }];
    });
  }

  test('前の名の値の字を code に持つのは、寄せる表（renamed.ts）だけ', () => {
    // 当てるのは roster が書いていた値の字（ask-pm・ask-ceo・pm-hand・ceo-hand・pm-only・ceo-only・pmInputAt・回答待ち(PM)・回答待ち(CEO)・
    // file の名・HUMAN のセッションの前の鍵）。'pm'・'ceo' の 1 語は、命令の別名の宣言（commands/register.ts・program.ts）と、
    // 内の名（欄の名 ceo・ceoInputAt、wire-names.ts）と見分けがつかないので、ここでは当てない（命令と旗の試験と、次の試験が見る）。
    const found = sources(SRC).filter(s => /ask-pm|ask-ceo|pm-hand|ceo-hand|(?<![\w-])(?:pm|ceo)-only|pmInputAt|\((?:PM|CEO)\)|pm-relayed|pm-input|person:ceo|product-manager/.test(s.code)).map(s => s.file).sort();
    expect(found).toEqual(['renamed.ts']);
  });

  test('サービスの間の内の名 ceo の値の字を code に書くのは wire-names.ts だけ（ほかは WIRE_HUMAN を使う）', () => {
    // 'ceo' の字（引用符の付いた値）は、寄せる表（renamed.ts）と、前の名の命令の宣言（commands/register.ts）のほかは wire-names.ts だけ。
    const found = sources(SRC).filter(s => /['"`]ceo['"`]/.test(s.code)).map(s => s.file).sort();
    expect(found).toEqual(['commands/register.ts', 'renamed.ts', 'wire-names.ts']);
  });
});
