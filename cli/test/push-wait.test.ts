// roster push の待ち（t-7pju）: 重い確かめを本で数える・push を待たせる割り当てを拾う・待つ輪。process の並びと割り当ての記録は作り物（本物の ps と ~/.local/state/roster を読まない）。
import { mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { type Permit, PERMITS_FILE, PERMITS_HEAD, permitRow } from '../src/heavy.ts';
import type { ProcRow } from '../src/mail.ts';
import { binaryUnder, countHeavy, HEAVY_LIMIT, heavyKind, holdingSlots, NOTE_EVERY_MS, PUSH_LOAD_LIMIT, PushWait, RECOUNT_MS, WAIT_LIMIT_MS } from '../src/push-wait.ts';

const SELF = 500;

describe('重い確かめの process を見分ける', () => {
  test.each([
    ['/Users/me/.rustup/toolchains/1.100.0-aarch64-apple-darwin/bin/cargo build --release --locked --target wasm32-unknown-unknown -p lightboard-app', 'cargo'],
    ['/Users/me/.rustup/toolchains/1.100.0-aarch64-apple-darwin/bin/cargo-clippy clippy --locked -- -D warnings', 'cargo'],
    ['cargo --locked build', 'cargo'],
    ['cargo -q test', 'cargo'],
    ['cargo --color never clippy', 'cargo'],
    ['cargo +stable check', 'cargo'],
    ['cargo -C sub build', 'cargo'],
    ['cargo run --release -p lightboard', 'cargo'],
    ['cargo doc --locked --workspace', 'cargo'],
    ['cargo bench', 'cargo'],
    ['cargo nextest run', 'cargo'],
    ['cargo b', 'cargo'],
    ['vitest run', 'vitest'],
    ['node /w/cli/node_modules/vitest/vitest.mjs run', 'vitest'],
    ['node --max-old-space-size=4096 /w/node_modules/.bin/vitest run', 'vitest'],
    ['node /w/cli/node_modules/vitest/dist/workers/forks.js', 'vitest'],
    ['sh -c vitest run', 'vitest'],
  ])('数える: %s', (args, kind) => {
    expect(heavyKind(args)).toBe(kind);
  });

  test.each([
    // 字だけ vitest を含む path（roster の試験が残した一時の folder の物。12-27 に実に見た）。
    '/bin/sh /private/var/folders/v1/T/roster-vitest-vdNL2d/roster-wait-codex-fUEgiS/cli/bin/roster-mail-wait',
    'pgrep -fl vitest',
    'rg vitest src',
    'grep -E vitest|cargo build',
    'bash -c until [ $(pgrep -f vitest | wc -l) -lt 2 ]; do sleep 30; done',
    '/bin/zsh -c source /Users/me/.claude/shell-snapshots/s.sh && eval \'pnpm exec vitest run\'',
    'vitest-watchdog',
    'cargo fmt',
    'cargo --version',
    'cargo',
    'cargo-clippy --version',
    'node /w/cli/bin/roster.ts push',
    'pnpm test',
    'rustc --crate-name foo',
  ])('数えない: %s', (args) => {
    expect(heavyKind(args)).toBeUndefined();
  });
});

describe('本で数える', () => {
  const row = (pid: number, ppid: number, args: string): ProcRow => ({ pid, ppid, args });

  test('根だけを数える（worker・cargo-clippy の下の cargo check・rustup の proxy の下の cargo を畳む）', () => {
    const rows = [
      row(10, 1, 'pnpm test'),
      row(11, 10, 'sh -c vitest run'),
      row(12, 11, 'node /w/node_modules/vitest/vitest.mjs run'),
      row(13, 12, 'node /w/node_modules/vitest/dist/workers/forks.js'),
      row(14, 12, 'node /w/node_modules/vitest/dist/workers/forks.js'),
      row(20, 1, 'bash ci/build-web.sh'),
      row(21, 20, '/u/.cargo/bin/cargo clippy --locked'),
      row(22, 21, '/u/.rustup/toolchains/x/bin/cargo clippy --locked'),
      row(23, 22, '/u/.rustup/toolchains/x/bin/cargo-clippy clippy --locked'),
      row(24, 23, '/u/.rustup/toolchains/x/bin/cargo check --locked'),
      row(25, 24, 'rustc --crate-name a'),
      row(30, 1, 'vitest run'),
    ];
    expect(countHeavy(rows, SELF)).toEqual({ vitest: [11, 30], cargo: [21] });
  });

  test('自分の先祖と子孫は数えない（試験の vitest の中で打った push・自分の確かめ）', () => {
    const rows = [
      row(100, 1, 'node /w/node_modules/vitest/vitest.mjs run'),
      row(101, 100, 'node /w/node_modules/vitest/dist/workers/forks.js'),
      row(SELF, 101, 'node /w/cli/bin/roster.ts push'),
      row(600, SELF, 'pnpm test'),
      row(601, 600, 'sh -c vitest run'),
      row(602, SELF, 'cargo build'),
      row(700, 1, 'cargo test'),
    ];
    expect(countHeavy(rows, SELF)).toEqual({ vitest: [], cargo: [700] });
  });

  test('cargo run は、子孫に rustc・build script が居る間だけ数える（組み終えて binary を流す server は数えない。t-mjns の段 1 の PR 3）', () => {
    const rows = [
      row(800, 1, 'cargo run -p server'),
      row(801, 800, '/w/target/debug/server --port 7000'),
      row(810, 1, 'cargo r --release'),
      row(811, 810, '/h/.rustup/toolchains/x/bin/rustc --crate-name app'),
      row(820, 1, 'cargo run'),
      row(821, 820, '/w/target/debug/build/x-1/build-script-build'),
      row(830, 1, 'cargo install --path .'),
      row(840, 1, 'cargo run'),
      row(841, 840, '/h/.cargo/bin/sccache /h/.rustup/toolchains/x/bin/rustc --crate-name app'),
    ];
    expect(countHeavy(rows, SELF)).toEqual({ vitest: [], cargo: [810, 820, 830, 840] });
  });

  test('親の表が輪になっていても止まる', () => {
    const rows = [row(1, 2, 'cargo build'), row(2, 1, 'cargo build')];
    expect(countHeavy(rows, SELF).cargo.length).toBeLessThanOrEqual(2);
  });
});

const NOW = Date.parse('2026-12-27T12:00:00Z');
const at = (min: number): string => `${new Date(NOW + min * 60_000).toISOString().slice(0, 19)}Z`;
const slot = (over: Partial<Permit>): Permit => ({ from: at(-10), until: at(30), project: 'engineering', key: 't-e2e', what: 'browserhive の e2e 一式', holdsPushes: true, ...over });

describe('push を待たせる枠', () => {
  test('印の付いた・始まった・過ぎていない・他人の割り当てだけ', () => {
    const now = new Date(NOW);
    const hold = slot({});
    const permits = [
      hold,
      slot({ key: 't-plain', holdsPushes: undefined }),
      slot({ key: 't-ahead', from: at(5) }),
      slot({ key: 't-past', from: at(-40), until: at(-1) }),
      slot({ key: 't-me' }),
    ];
    expect(holdingSlots(permits, 't-me', now)).toEqual([hold]);
    // Key がそのまま合う時だけ自分。分けた課題の repo のメンバー（<課題の Key>.<名>）は、課題の Key の枠で待つ。
    expect(holdingSlots([slot({ key: 't-me' })], 't-me.web', now)).toHaveLength(1);
    // Key の無い TPM メンバーには、みな他人の物。
    expect(holdingSlots([slot({ key: 't-me' })], undefined, now)).toHaveLength(1);
  });
});

/** 待ちの作り物: 時計・眠り・process の並び・割り当ての記録・load。眠るたびに時計を進め、onSleep で周りを替える。 */
function fake(rows: ProcRow[] = [], permits: Permit[] = []) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'roster-push-wait-')));
  const state = { now: NOW, rows, load: 5, listed: 0, printed: [] as string[], slept: [] as number[], onSleep: (): void => {} };
  const writeSlots = (list: Permit[], extra: string[] = []): void => writeFileSync(join(dir, PERMITS_FILE), `${[PERMITS_HEAD, ...list.map(permitRow), ...extra].join('\n')}\n`);
  writeSlots(permits);
  const gate = new PushWait({
    procs: {
      self: SELF,
      list: () => {
        state.listed++;
        return state.rows;
      },
    },
    permitsDir: dir,
    key: 't-me',
    load: () => state.load,
    now: () => new Date(state.now),
    sleep: (ms) => {
      state.slept.push(ms);
      state.now += ms;
      state.onSleep();
    },
    print: line => void state.printed.push(line),
  });
  return { gate, state, writeSlots, dir };
}

const vitests = (n: number): ProcRow[] => Array.from({ length: n }, (_, i) => ({ pid: 1000 + i, ppid: 1, args: 'vitest run' }));
const cargos = (n: number): ProcRow[] => Array.from({ length: n }, (_, i) => ({ pid: 2000 + i, ppid: 1, args: 'cargo clippy --all-targets' }));

describe('待つ輪', () => {
  test('同じ種のほかの物が無ければ待たない', () => {
    const { gate, state } = fake(cargos(1));
    expect(gate.room('cli-test', 'vitest')).toEqual({ kind: 'room', waitedMs: 0, lines: [] });
    expect(state.slept).toEqual([]);
  });

  test('同じ種のほかの物が 1 本でも在れば待ち、無くなったら流す（cargo・vitest は環境で 1 本ずつ。local-11）', () => {
    const { gate, state } = fake(vitests(1));
    let n = 0;
    state.onSleep = () => {
      if (++n === 3) state.rows = [];
    };
    const r = gate.room('cli-test', 'vitest');
    expect(r.kind).toBe('room');
    expect(r.waitedMs).toBe(3 * RECOUNT_MS);
    expect(state.printed).toEqual([
      `待つ: ほかの重い確かめ（vitest 1 本: pid 1000。vitest は環境で 1 本ずつ）。次の確かめ cli-test の前。30 秒おきに数え直す（上限 ${at(60)}）`,
      '空いた: 1 分 30 秒待った。cli-test を流す',
    ]);
    expect(gate.waitedMs).toBe(3 * RECOUNT_MS);
  });

  test('cargo の確かめは、ほかの cargo 1 本で待つ（12-30 の clippy 2 本の重なり）', () => {
    const { gate, state } = fake(cargos(1));
    state.onSleep = () => {
      state.rows = [];
    };
    expect(gate.room('clippy', 'cargo').waitedMs).toBe(RECOUNT_MS);
    expect(state.printed[0]).toContain('cargo 1 本: pid 2000。cargo は環境で 1 本ずつ');
  });

  test('種の違う物とは並ぶ（cargo の確かめと vitest・vitest の確かめと cargo）。重い種でない確かめは本数を数えず、ps も読まない', () => {
    const { gate, state } = fake([...vitests(3), ...cargos(3)]);
    state.rows = vitests(3);
    expect(gate.room('clippy', 'cargo').waitedMs).toBe(0);
    state.rows = cargos(3);
    expect(gate.room('cli-test', 'vitest').waitedMs).toBe(0);
    const listed = state.listed;
    state.rows = [...vitests(3), ...cargos(3)];
    expect(gate.room('cli-lint').waitedMs).toBe(0);
    expect(state.listed).toBe(listed);
    expect(state.printed).toEqual([]);
  });

  test('1 分の load が 40 以上の間は、種に依らず待つ（数が動いても行は出し直さない）', () => {
    const { gate, state } = fake();
    state.load = 52.37;
    let n = 0;
    state.onSleep = () => {
      n++;
      state.load = n < 4 ? 45 - n : 39.9;
    };
    const r = gate.room('cli-lint');
    expect(r.kind).toBe('room');
    expect(r.waitedMs).toBe(4 * RECOUNT_MS);
    expect(state.printed).toEqual([
      `待つ: 環境が混んでいる（1 分の load 52.4。40 以上の間は待つ）。次の確かめ cli-lint の前。30 秒おきに数え直す（上限 ${at(60)}）`,
      '空いた: 2 分待った。cli-lint を流す',
    ]);
  });

  test('load が 40 ちょうどでも待ち、40 未満なら待たない', () => {
    const { gate, state } = fake();
    state.load = 39.99;
    expect(gate.room('one').waitedMs).toBe(0);
    state.load = 40;
    state.onSleep = () => {
      state.load = 10;
    };
    expect(gate.room('two').waitedMs).toBe(RECOUNT_MS);
  });

  test('訳が変わった時と 5 分おきだけ行を出す', () => {
    const { gate, state } = fake(vitests(1));
    let n = 0;
    state.onSleep = () => {
      n++;
      if (n === 2) state.load = 41;
      if (n === 2 + NOTE_EVERY_MS / RECOUNT_MS + 1) {
        state.rows = [];
        state.load = 1;
      }
    };
    gate.room('cli-test', 'vitest');
    const waits = state.printed.filter(l => l.startsWith('待つ:'));
    expect(waits).toHaveLength(3);
    expect(waits[1]).toContain('vitest 1 本: pid 1000。vitest は環境で 1 本ずつ）・環境が混んでいる（1 分の load 41。');
    // 上限の時刻は待つ間も同じ（今＋残り）。5 分おきの行は、訳の変わった行と同じ字。
    expect(waits[2]).toBe(waits[1]);
  });

  test('上限で止まる（push 1 回で合わせて 60 分。2 つ目の確かめの前の待ちも合わせる。今の code の形のまま。local-11）', () => {
    const { gate, state } = fake(vitests(1));
    let n = 0;
    state.onSleep = () => {
      if (++n === 20) state.rows = [];
    };
    expect(gate.room('cli-typecheck', 'vitest').kind).toBe('room');
    state.rows = vitests(2);
    const r = gate.room('cli-test', 'vitest');
    expect(r.kind).toBe('timedOut');
    expect(WAIT_LIMIT_MS).toBe(60 * 60_000);
    expect(gate.waitedMs).toBe(WAIT_LIMIT_MS);
    expect(r.lines.at(-1)).toMatch(/^push していない: 待ちの上限を過ぎた（この push で 60 分待った。待たせた物: ほかの重い確かめ（vitest 2 本/);
    expect(state.printed.at(-1)).toMatch(/^待つ: /);
  });

  test('印の付いた他人の割り当ての間は待ち、割り当てが消えたら流す。印の無い枠・自分の割り当てでは待たない', () => {
    const { gate, state, writeSlots } = fake([], [slot({ key: 't-plain', holdsPushes: undefined }), slot({ key: 't-me' })]);
    expect(gate.room('one').waitedMs).toBe(0);
    writeSlots([slot({})]);
    state.onSleep = () => {
      if (state.now >= NOW + 2 * 60_000) writeSlots([]);
    };
    const r = gate.room('two');
    expect(r.kind).toBe('room');
    expect(state.printed[0]).toBe(`待つ: 他人の割り当て（t-e2e の「browserhive の e2e 一式」${at(-10)} 〜 ${at(30)}）。次の確かめ two の前。30 秒おきに数え直す（上限 ${at(60)}）`);
  });

  test('上限の時刻が印の付いた枠のいつまでより前なら、1 度だけそこまで延ばす', () => {
    // 先に数で 10 分待たせ、その後に 60 分の枠が始まる。枠の終わり（70 分）は、延ばさなければ上限（60 分）より後。
    const { gate, state, writeSlots } = fake(vitests(1));
    state.onSleep = () => {
      if (state.now === NOW + 10 * 60_000) {
        state.rows = [];
        writeSlots([slot({ from: at(10), until: at(70) })]);
      }
      if (state.now >= NOW + 70 * 60_000) writeSlots([]);
    };
    const r = gate.room('cli-test', 'vitest');
    expect(r.kind).toBe('room');
    expect(r.waitedMs).toBe(70 * 60_000);
  });

  test('読めない行は飛ばして読み、待たずに流す。push 1 回に 1 度だけ、数と初めの行を 1 行で出す（local-32）', () => {
    const { gate, state, writeSlots, dir } = fake();
    writeSlots([], ['- こわれた行', '- 2026-12-23T14:00:00Z 〜']);
    state.onSleep = () => {
      throw new Error('待った');
    };
    expect(gate.room('one')).toEqual({ kind: 'room', waitedMs: 0, lines: [] });
    expect(gate.room('two', 'vitest').kind).toBe('room');
    expect(state.printed).toEqual([`割り当ての記録（${join(dir, PERMITS_FILE)}）の読めない行 2 つを飛ばして読む（初めの行: - こわれた行）。push を待たせる印は読めた行だけで見る。DevOps Engineer メンバーに roster heavy list の「読めない行」を直してもらう`]);
    expect(gate.lines).toEqual(state.printed);
  });

  test('欄の読めない許しの行（runs=1５ など）も飛ばし、読めた印の付いた割り当ては今までどおり待つ（local-32。前は t-mjns 段 2 の review-15 の提案で、読めない行でみなの push を待たせた）', () => {
    const { gate, state, writeSlots } = fake();
    writeSlots([slot({})], ['- 2026-12-23T14:00:00Z 〜 2026-12-23T15:00:00Z | p | t-a | cargo test | runs=1５']);
    state.onSleep = () => {
      if (state.now >= NOW + 60_000) writeSlots([], ['- 2026-12-23T14:00:00Z 〜 2026-12-23T15:00:00Z | p | t-a | cargo test | runs=1５']);
    };
    const r = gate.room('one');
    expect(r).toMatchObject({ kind: 'room', waitedMs: 60_000 });
    expect(state.printed[0]).toMatch(/^割り当ての記録（.*）の読めない行 1 つを飛ばして読む（初めの行: - 2026-12-23T14:00:00Z 〜 2026-12-23T15:00:00Z \| p \| t-a \| cargo test \| runs=1５）/);
    expect(state.printed[1]).toMatch(/^待つ: 他人の割り当て（t-e2e の/);
    expect(state.printed).toHaveLength(3);
  });

  test('長い読めない行は、初めの 120 字で切って出す', () => {
    const { gate, state, writeSlots } = fake();
    writeSlots([], [`- ${'x'.repeat(300)}`]);
    gate.room('one');
    expect(state.printed[0]).toContain(`（初めの行: - ${'x'.repeat(118)}…）`);
  });

  test('いつまでを書き違えた印の付いた割り当て（始まりから 60 分を越える行）は、読めない行と同じに飛ばす（local-32。前は 1 年先のいつまでまで延ばして待った）', () => {
    // 先に数で 10 分待たせ、その後に書き違えた枠が見える。
    const { gate, state, writeSlots } = fake(vitests(1));
    const wrong = slot({ from: at(5), until: '2027-12-27T12:00:00Z' });
    state.onSleep = () => {
      if (state.now === NOW + 10 * 60_000) {
        state.rows = [];
        writeSlots([wrong]);
      }
    };
    const r = gate.room('cli-test', 'vitest');
    expect(r).toMatchObject({ kind: 'room', waitedMs: 10 * 60_000 });
    expect(state.printed.filter(l => l.includes('読めない行'))).toEqual([expect.stringContaining(`の読めない行 1 つを飛ばして読む（初めの行: ${permitRow(wrong)}）`)]);
  });

  test('始まりからちょうど 60 分の印の付いた割り当ては読める枠で、待つ（local-32）', () => {
    const { gate, state, writeSlots } = fake([], [slot({ from: at(-10), until: at(50) })]);
    state.onSleep = () => {
      if (state.now >= NOW + 50 * 60_000) writeSlots([]);
    };
    const r = gate.room('one');
    expect(r).toMatchObject({ kind: 'room', waitedMs: 50 * 60_000 });
    expect(state.printed.some(l => l.includes('読めない行'))).toBe(false);
  });

  test('ps が読めない時は、push 1 回に 1 度だけそう出し、数えずに流す（割り当てと load は見る）', () => {
    const { gate, state } = fake();
    state.rows = undefined as unknown as ProcRow[];
    expect(gate.room('one', 'vitest').kind).toBe('room');
    expect(gate.room('two', 'cargo').kind).toBe('room');
    expect(state.printed).toEqual(['process を数えられなかった（ps が答えない）。vitest・cargo は数えずに、次の確かめ one を流す（push を待たせる割り当ては見る）']);
    expect(state.slept).toEqual([]);
  });

  test('前に時間切れの確かめが在れば、数えで待つ行に、その残り物かもしれないと添える（直前より前の物も。t-7pju の review-4 の提案）', () => {
    const { gate, state } = fake(vitests(1));
    state.onSleep = () => {
      state.rows = [];
    };
    gate.room('cli-test', 'vitest', ['cli-typecheck', 'cli-lint']);
    expect(state.printed[0]).toContain('vitest 1 本: pid 1000。vitest は環境で 1 本ずつ）（前の確かめ cli-typecheck・cli-lint は時間切れで止めた。止めきれなかった孫は親が替わるので、その残り物を数えていることがある。ps -p <pid> で見る）。次の確かめ cli-test の前');
  });

  test('load だけで待つ時は、時間切れの添え書きを付けない', () => {
    const { gate, state } = fake();
    state.load = 50;
    state.onSleep = () => {
      state.load = 1;
    };
    gate.room('cli-test', 'vitest', ['cli-lint']);
    expect(state.printed[0]).not.toContain('時間切れ');
  });
});

describe('線の値と protocol.md の字（替える時は同じ PR で。local-11）', () => {
  const protocol = readFileSync(join(import.meta.dirname, '..', '..', 'skill-sets', 'core', '.claude', 'skills', '_shared', 'protocol.md'), 'utf8');
  test('1 本ずつ・load 40・60 分', () => {
    expect(HEAVY_LIMIT).toEqual({ cargo: 1, vitest: 1 });
    expect(protocol).toContain('**cargo・vitest は環境で 1 本ずつ**');
    expect(protocol).toContain(`**1 分の load が ${PUSH_LOAD_LIMIT} 以上なら待つ**`);
    expect(protocol).toContain(`待ちは合わせて ${WAIT_LIMIT_MS / 60_000} 分まで`);
  });
});

describe('cargo run の binary の起きの見分け（binaryUnder。review-13 の指摘 1・2）', () => {
  const r = (pid: number, ppid: number, args: string): ProcRow => ({ pid, ppid, args });
  test('cargo が binary に exec で替わった時と、cargo の子に binary が居る時は起きた', () => {
    expect(binaryUnder([r(10, 1, '/w/target/debug/server --port 1')], 1)).toBe(true);
    expect(binaryUnder([r(10, 1, '/h/.cargo/bin/cargo run -p server'), r(11, 10, '/w/target/debug/server')], 1)).toBe(true);
  });
  test('cargo だけ・組む間（rustc・build script・その子の linker や cc）・取り寄せ（git）の間は起きていない', () => {
    expect(binaryUnder([], 1)).toBe(false);
    expect(binaryUnder([r(10, 1, 'cargo run -p server')], 1)).toBe(false);
    expect(binaryUnder([r(10, 1, 'cargo run'), r(11, 10, 'sccache /h/rustc --crate-name app'), r(12, 11, 'cc -o app'), r(13, 10, '/w/target/debug/build/x/build-script-build'), r(14, 13, 'cc -c x.c'), r(15, 10, 'git fetch')], 1)).toBe(false);
  });
  test('fork する前置き（timeout・time）の下も辿る。前置きそのものは binary と見ない（review-16 の指摘 1）', () => {
    expect(binaryUnder([r(10, 1, 'timeout 600 cargo run -p server')], 1)).toBe(false);
    expect(binaryUnder([r(10, 1, 'timeout 600 cargo run -p server'), r(11, 10, 'cargo run -p server'), r(12, 11, 'rustc --crate-name server')], 1)).toBe(false);
    expect(binaryUnder([r(10, 1, '/usr/bin/time cargo run'), r(11, 10, 'cargo run'), r(12, 11, '/w/target/debug/server')], 1)).toBe(true);
    expect(binaryUnder([r(10, 1, 'timeout 600 cargo run'), r(11, 10, '/w/target/debug/server')], 1)).toBe(true);
  });
  test('ほかの pid の下の binary は見ない', () => {
    expect(binaryUnder([r(10, 2, 'cargo run'), r(11, 10, '/w/target/debug/server')], 1)).toBe(false);
  });
});
