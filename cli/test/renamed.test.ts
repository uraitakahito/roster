// CEO を CEO に替える名替えの段 C2（t-pdu8）: 書く値は新しい名（ceo）にし、C2 より前の記録の前の名の値を、読む入口で新しい名の値と同じに読む。
// 見出し・状態の字・返事の相手・設定の手続き・台帳の源・監査の欄・file の名の新旧と、前の名の字を書く所が無いことを見る（C1 の試験の向きを逆にした物）。
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { inputTimeBetween, inputTimeFile } from '../src/commands/input-time.ts';
import { askCeoUrl } from '../src/commands/messages.ts';
import { inState, party } from '../src/commands/reply.ts';
import { relayedAt, RELAYED_FILE } from '../src/commands/route.ts';
import type { PageRecord } from '../src/commands/page.ts';
import { appendAudit, readAudits } from '../src/audits.ts';
import { ledgerDir, readIncidents } from '../src/incidents.ts';
import { buildProgram, commandPaths } from '../src/program.ts';
import { currentHeading, currentWaitKind, FORMER_NAMES_FILE, formerNameUsed, renamedOption, sentLog, waitKindOfText } from '../src/renamed.ts';
import { TpmError } from '../src/skill-sets.ts';
import { waitKindOf } from '../src/wait-send.ts';
import { world } from './helpers.ts';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');

describe('見出しと送った記録', () => {
  test('前の名【ask-pm】は新しい名【ask-ceo】に寄せ、ほかの見出しはそのまま', () => {
    expect(currentHeading('ask-pm')).toBe('ask-ceo');
    expect(currentHeading('ask-ceo')).toBe('ask-ceo');
    expect(currentHeading('done')).toBe('done');
  });

  test('log.jsonl の前の名の行（見出し・pmInputAt）を新しい名に寄せて読む。新しい名の欄が在れば、それを取る', () => {
    const w = world();
    const dir = w.tpm.state.dir;
    mkdirSync(dir, { recursive: true });
    const rows = [
      { id: 'a', at: '2026-12-25T00:00:00.000Z', heading: 'ask-ceo', key: 'AI-8', text: '【ask-ceo】http://x/confirm-1.html' },
      { id: 'b', at: '2026-12-25T00:01:00.000Z', heading: 'answer', key: 'AI-8', text: '【answer】「案 A」', ceoInputAt: '2026-12-25T00:00:30.000Z' },
      { id: 'c', at: '2026-12-25T00:02:00.000Z', heading: 'answer', key: 'AI-8', text: '【answer】「案 B」', pmInputAt: '2026-12-25T00:01:30.000Z', ceoInputAt: '2026-12-25T00:01:40.000Z' },
      { id: 'd', at: '2026-12-25T00:03:00.000Z', heading: 'ask-pm', key: 'AI-8', text: '【ask-pm】http://x/confirm-2.html' },
    ];
    writeFileSync(join(dir, 'log.jsonl'), rows.map(r => `${JSON.stringify(r)}\n`).join(''));
    const log = sentLog(w.tpm.state);
    expect(log.map(l => l.heading)).toEqual(['ask-ceo', 'answer', 'answer', 'ask-ceo']);
    expect(log.map(l => l.ceoInputAt)).toEqual([undefined, '2026-12-25T00:00:30.000Z', '2026-12-25T00:01:40.000Z', undefined]);
    expect(log.some(l => 'pmInputAt' in l)).toBe(false);
    // 本文の字は、受けたまま（見せる字は替えない）。
    expect(log[0]?.text).toBe('【ask-ceo】http://x/confirm-1.html');
  });

  test('【ask-pm】の行の確認の URL は、前の名・新しい名の頭のどちらからも同じに引く（字の長さで切らない）', () => {
    expect(askCeoUrl({ text: '【ask-pm】http://x/confirm-1.html\n項目: 案' })).toBe('http://x/confirm-1.html');
    expect(askCeoUrl({ text: '【ask-ceo】http://x/confirm-1.html\n項目: 案' })).toBe('http://x/confirm-1.html');
    expect(askCeoUrl({ text: '【ask-pm】 http://x/confirm-1.html' })).toBe('');
  });
});

describe('状態の字と待ちの種類', () => {
  test('前の字 回答待ち(PM) は、回答待ち(CEO) と同じ種類 ceo に読み、castlist へは ceo を送る', () => {
    expect(waitKindOfText('回答待ち(CEO): 案')).toBe('ceo');
    expect(waitKindOfText('回答待ち(PM): 案')).toBe('ceo');
    expect(waitKindOfText('作業中: x')).toBe('work');
    expect(waitKindOfText('メッセージキューが応えません')).toBeUndefined();
    expect(waitKindOf('回答待ち(PM): 案')).toBe('ceo');
    expect(waitKindOf('回答待ち(CEO): 案')).toBe('ceo');
    expect(waitKindOf('メッセージキューが応えません')).toBe('other');
  });

  test('roster wait の kind の前の名 pm は、新しい名 ceo に寄せる', () => {
    expect(currentWaitKind('pm')).toBe('ceo');
    expect(currentWaitKind('ceo')).toBe('ceo');
    expect(currentWaitKind('tpm')).toBe('tpm');
  });
});

describe('返事の相手', () => {
  test('前の名 --on pm と置き場の waits_on: pm は、CEO（ceo）と同じに読む', () => {
    expect(party('ceo')).toBe('ceo');
    expect(party('pm')).toBe('ceo');
    expect(party('review')).toBe('review');
    expect(party('boss')).toBeUndefined();
    const page = { waits_on: 'pm', asked_at: '2026-12-25T00:00:00.000Z' } as unknown as PageRecord;
    expect(inState(page, 'waiting', 'ceo')).toBe(true);
    expect(inState(page, 'waiting', 'review')).toBe(false);
  });
});

describe('台帳・監査・file の名', () => {
  test('台帳の件の源と tag の前の名 pm-hand は、ceo-hand に寄せて読む', () => {
    const w = world();
    const dir = join(ledgerDir(w.tpm), 'incidents');
    mkdirSync(dir, { recursive: true });
    const base = { at: '2026-12-25T00:00:00.000Z', project: 'p', key: 'tpm', by: 'TPM', role: 'tpm', text: '画面の操作を頼んだ', severe: false, status: 'open' };
    writeFileSync(join(dir, '1.jsonc'), JSON.stringify({ ...base, n: 1, source: 'ceo-hand', tags: ['ceo-hand'] }));
    writeFileSync(join(dir, '2.jsonc'), JSON.stringify({ ...base, n: 2, source: 'pm-hand', tags: ['pm-hand'] }));
    expect(readIncidents(w.tpm).map(i => [i.source, i.tags])).toEqual([['ceo-hand', ['ceo-hand']], ['ceo-hand', ['ceo-hand']]]);
  });

  test('監査の page-deleted の前の名の欄 pm は、ceo に寄せて読む', () => {
    const w = world();
    appendAudit(w.tpm, { kind: 'page-deleted', url: 'http://x/audit-1.html', by: 'TPM', ceo: '消してよい' });
    w.tpm.state.append('audits.jsonl', { at: '2026-12-25T00:00:00.000Z', kind: 'page-deleted', url: 'http://x/audit-2.html', by: 'TPM', pm: '消して' });
    expect(readAudits(w.tpm).map(e => e.kind === 'page-deleted' ? [e.ceo, 'pm' in e] : [])).toEqual([['消してよい', false], ['消して', false]]);
  });

  test('伝えた時刻の控えは、新しい名 ceo-relayed.jsonl に書き、前の名の file の行を先に読む', () => {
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

  test('ask pm は、ask ceo と同じ旗で在り、help と命令の一覧（COMMANDS と比べる commandPaths）には出ない', () => {
    expect(commandPaths(program)).toContain('ask ceo');
    expect(commandPaths(program)).not.toContain('ask pm');
    expect(sub('ask', 'pm').options.map(o => o.long)).toEqual(sub('ask', 'ceo').options.map(o => o.long));
    expect(sub('ask').helpInformation()).not.toMatch(/\bpm\b/);
  });

  test('--pm・--pm-answer・--pm-quote は help に出さず、--ceo・--ceo-answer・--ceo-quote を出す', () => {
    for (const path of [['page', 'delete']]) {
      const c = sub(...path);
      expect(c.helpInformation(), path.join(' ')).not.toMatch(/--pm\b/);
      expect(c.helpInformation(), path.join(' ')).toMatch(/--ceo\b/);
      expect(c.options.some(o => o.long?.startsWith('--pm') === true), path.join(' ')).toBe(true);
    }
  });

  test('前の名が使われたら、1 行を返し、former-names.jsonl に 1 行足す（設定の値は記録しない）', () => {
    const w = world();
    const out: string[] = [];
    formerNameUsed(w.tpm, 'roster ask pm', 'roster ask ceo', line => out.push(line));
    expect(out).toEqual(['roster: 前の名 roster ask pm で打たれました。今の名は roster ask ceo です（動きは同じ）']);
    const written = w.tpm.state.lines<Record<string, unknown>>(FORMER_NAMES_FILE);
    expect(written).toHaveLength(1);
    expect(written[0]).toMatchObject({ used: 'roster ask pm', current: 'roster ask ceo' });
    expect(typeof written[0]?.by).toBe('string');
  });

  test('仲間の道 other-tpm と cross-project は外した。Director との道は director-route（t-wr54）', () => {
    expect(program.commands.find(c => c.name() === 'other-tpm')).toBeUndefined();
    expect(program.commands.find(c => c.name() === 'cross-project')).toBeUndefined();
    for (const name of ['list', 'off', 'on']) expect(sub('director-route', name).name()).toBe(name);
  });

  test('新しい名と前の名の旗に違う値を書けば断る。どちらか 1 つなら、その値', () => {
    expect(renamedOption('--ceo', '--pm', 'a', undefined)).toBe('a');
    expect(renamedOption('--ceo', '--pm', undefined, 'b')).toBe('b');
    expect(renamedOption('--ceo', '--pm', 'a', 'a')).toBe('a');
    expect(renamedOption('--ceo', '--pm', undefined, undefined)).toBeUndefined();
    expect(() => renamedOption('--ceo', '--pm', 'a', 'b')).toThrow(TpmError);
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
    // 当てるのは roster が書いていた値の字（ask-pm・pm-hand・pm-only・pmInputAt・回答待ち(PM)・file の名）。
    // 'pm' の 1 語は、命令の別名の宣言（commands/register.ts・program.ts）と見分けがつかないので、ここでは当てない（命令と旗の試験が見る）。
    const found = sources(SRC).filter(s => /ask-pm|pm-hand|(?<![\w-])pm-only|pmInputAt|\(PM\)|pm-relayed|pm-input/.test(s.code)).map(s => s.file).sort();
    expect(found).toEqual(['renamed.ts']);
  });
});
