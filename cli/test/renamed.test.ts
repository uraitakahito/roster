// Product Manager を CEO に替える名替えの段 C1（t-pdu8）: 新しい名の値を、読む入口で前の名の値と同じに読む。書く値は前のまま。
// 見出し・状態の字・返事の相手・設定の手続き・台帳の源・監査の欄・file の名の新旧と、新しい名の字を書く所が無いことを見る。
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { inputTimeBetween, INPUT_TIME_FILE } from '../src/commands/input-time.ts';
import { askPmUrl } from '../src/commands/messages.ts';
import { inState, party } from '../src/commands/reply.ts';
import { relayedAt, RELAYED_FILE } from '../src/commands/route.ts';
import type { PageRecord } from '../src/commands/page.ts';
import { appendAudit, readAudits } from '../src/audits.ts';
import { ledgerDir, readIncidents } from '../src/incidents.ts';
import { buildProgram, commandPaths } from '../src/program.ts';
import { formerHeading, formerOption, formerWaitKind, sentLog, waitKindOfText } from '../src/renamed.ts';
import { TpmError } from '../src/skill-sets.ts';
import { waitKindOf } from '../src/wait-send.ts';
import { world } from './helpers.ts';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');

describe('見出しと送った記録', () => {
  test('新しい名【ask-ceo】は前の名【ask-pm】に寄せ、ほかの見出しはそのまま', () => {
    expect(formerHeading('ask-ceo')).toBe('ask-pm');
    expect(formerHeading('ask-pm')).toBe('ask-pm');
    expect(formerHeading('done')).toBe('done');
  });

  test('log.jsonl の新しい名の行（見出し・ceoInputAt）を前の名に寄せて読む。前の名の欄が在れば、それを取る', () => {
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
    expect(log.map(l => l.heading)).toEqual(['ask-pm', 'answer', 'answer', 'ask-pm']);
    expect(log.map(l => l.pmInputAt)).toEqual([undefined, '2026-12-25T00:00:30.000Z', '2026-12-25T00:01:30.000Z', undefined]);
    expect(log.some(l => 'ceoInputAt' in l)).toBe(false);
    // 本文の字は、受けたまま（見せる字は替えない）。
    expect(log[0]?.text).toBe('【ask-ceo】http://x/confirm-1.html');
  });

  test('【ask-pm】の行の確認の URL は、前の名・新しい名の頭のどちらからも同じに引く（字の長さで切らない）', () => {
    expect(askPmUrl({ text: '【ask-pm】http://x/confirm-1.html\n項目: 案' })).toBe('http://x/confirm-1.html');
    expect(askPmUrl({ text: '【ask-ceo】http://x/confirm-1.html\n項目: 案' })).toBe('http://x/confirm-1.html');
    expect(askPmUrl({ text: '【ask-pm】 http://x/confirm-1.html' })).toBe('');
  });
});

describe('状態の字と待ちの種類', () => {
  test('回答待ち(CEO) は、回答待ち(PM) と同じ種類 pm に読み、castlist へは pm を送る（C1 は ceo を送らない）', () => {
    expect(waitKindOfText('回答待ち(CEO): 案')).toBe('pm');
    expect(waitKindOfText('回答待ち(PM): 案')).toBe('pm');
    expect(waitKindOfText('作業中: x')).toBe('work');
    expect(waitKindOfText('メッセージキューが応えません')).toBeUndefined();
    expect(waitKindOf('回答待ち(CEO): 案')).toBe('pm');
    expect(waitKindOf('メッセージキューが応えません')).toBe('other');
  });

  test('roster wait の kind の新しい名 ceo は、前の名 pm に寄せる', () => {
    expect(formerWaitKind('ceo')).toBe('pm');
    expect(formerWaitKind('pm')).toBe('pm');
    expect(formerWaitKind('tpm')).toBe('tpm');
  });
});

describe('返事の相手', () => {
  test('--on ceo と置き場の waits_on: ceo は、Product Manager（pm）と同じに読む', () => {
    expect(party('ceo')).toBe('pm');
    expect(party('pm')).toBe('pm');
    expect(party('review')).toBe('review');
    expect(party('boss')).toBeUndefined();
    const page = { waits_on: 'ceo', asked_at: '2026-12-25T00:00:00.000Z' } as unknown as PageRecord;
    expect(inState(page, 'waiting', 'pm')).toBe(true);
    expect(inState(page, 'waiting', 'review')).toBe(false);
  });
});

describe('台帳・監査・file の名', () => {
  test('台帳の件の源と tag の新しい名 ceo-hand は、pm-hand に寄せて読む', () => {
    const w = world();
    const dir = join(ledgerDir(w.tpm), 'incidents');
    mkdirSync(dir, { recursive: true });
    const base = { at: '2026-12-25T00:00:00.000Z', project: 'p', key: 'tpm', by: 'TPM', role: 'tpm', text: '画面の操作を頼んだ', severe: false, status: 'open' };
    writeFileSync(join(dir, '1.jsonc'), JSON.stringify({ ...base, n: 1, source: 'ceo-hand', tags: ['ceo-hand'] }));
    writeFileSync(join(dir, '2.jsonc'), JSON.stringify({ ...base, n: 2, source: 'pm-hand', tags: ['pm-hand'] }));
    expect(readIncidents(w.tpm).map(i => [i.source, i.tags])).toEqual([['pm-hand', ['pm-hand']], ['pm-hand', ['pm-hand']]]);
  });

  test('監査の page-deleted の新しい名の欄 ceo は、pm に寄せて読む', () => {
    const w = world();
    appendAudit(w.tpm, { kind: 'page-deleted', url: 'http://x/audit-1.html', by: 'TPM', pm: '消してよい' });
    w.tpm.state.append('audits.jsonl', { at: '2026-12-25T00:00:00.000Z', kind: 'page-deleted', url: 'http://x/audit-2.html', by: 'TPM', ceo: '消して' });
    expect(readAudits(w.tpm).map(e => e.kind === 'page-deleted' ? [e.pm, 'ceo' in e] : [])).toEqual([['消してよい', false], ['消して', false]]);
  });

  test('伝えた時刻の控えは、前の名の file の行を先に、新しい名 ceo-relayed.jsonl の行を後に読む', () => {
    const w = world();
    expect(RELAYED_FILE).toBe('pm-relayed.jsonl');
    w.tpm.state.append('pm-relayed.jsonl', { id: 'a', at: '2026-12-25T00:00:00.000Z' });
    w.tpm.state.append('ceo-relayed.jsonl', { id: 'a', at: '2026-12-25T00:05:00.000Z' });
    w.tpm.state.append('ceo-relayed.jsonl', { id: 'b', at: '2026-12-25T00:06:00.000Z' });
    expect(relayedAt(w.tpm, 'a')).toBe('2026-12-25T00:00:00.000Z');
    expect(relayedAt(w.tpm, 'b')).toBe('2026-12-25T00:06:00.000Z');
  });

  test('人の入力の時刻は、新しい名 ceo-input.jsonc が在ればそれ、無ければ前の名を読む', () => {
    const w = world();
    expect(INPUT_TIME_FILE).toBe('pm-input.jsonc');
    w.tpm.state.write('pm-input.jsonc', { at: '2026-12-25T00:01:00.000Z' });
    expect(inputTimeBetween(w.tpm, '2026-12-25T00:00:00.000Z', '2026-12-25T01:00:00.000Z')).toBe('2026-12-25T00:01:00.000Z');
    w.tpm.state.write('ceo-input.jsonc', { at: '2026-12-25T00:02:00.000Z' });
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

  test('ask ceo は、ask pm と同じ旗で在り、help と命令の一覧（COMMANDS と比べる commandPaths）には出ない', () => {
    expect(commandPaths(program)).toContain('ask pm');
    expect(commandPaths(program)).not.toContain('ask ceo');
    expect(sub('ask', 'ceo').options.map(o => o.long)).toEqual(sub('ask', 'pm').options.map(o => o.long));
    expect(sub('ask').helpInformation()).not.toMatch(/\bceo\b/);
  });

  test('--ceo・--ceo-answer・--ceo-quote は help に出さない', () => {
    for (const path of [['other-tpm', 'ask'], ['other-tpm', 'notify'], ['other-tpm', 'off'], ['other-tpm', 'on'], ['page', 'delete']]) {
      const c = sub(...path);
      expect(c.helpInformation(), path.join(' ')).not.toMatch(/--ceo/);
      expect(c.options.some(o => o.long?.startsWith('--ceo') === true), path.join(' ')).toBe(true);
    }
  });

  test('前の名と新しい名の旗に違う値を書けば断る。どちらか 1 つなら、その値', () => {
    expect(formerOption('--pm', '--ceo', 'a', undefined)).toBe('a');
    expect(formerOption('--pm', '--ceo', undefined, 'b')).toBe('b');
    expect(formerOption('--pm', '--ceo', 'a', 'a')).toBe('a');
    expect(formerOption('--pm', '--ceo', undefined, undefined)).toBeUndefined();
    expect(() => formerOption('--pm', '--ceo', 'a', 'b')).toThrow(TpmError);
  });
});

describe('書く所が新しい名の値を書かない', () => {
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

  test('新しい名の字（ceo）を code に持つのは、寄せる表（renamed.ts）・命令の別名の宣言・castlist の待ちの種類の型だけ', () => {
    // 当てるのは roster が書きうる値の字（ceo・ceo-only・ask-ceo・ceoInputAt・回答待ち(CEO) など）。ほかの repo の DB の列の名（ceo_input_at）は当てない。
    const found = sources(SRC).filter(s => /\bceo\b|ceoInputAt|CEO\)/.test(s.code)).map(s => s.file).sort();
    expect(found).toEqual(['castlist.ts', 'commands/register.ts', 'program.ts', 'renamed.ts']);
  });
});
