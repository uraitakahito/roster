import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, test } from 'vitest';
import { serviceRuns } from '../src/commands/setup.ts';
import { composeRolesConfig, readConfigSources, type InfraEnv } from '../src/config.ts';
import { parseJsonc } from '../src/jsonc.ts';
import { absentOptionalNames, type CopySource, copyLines, copyPlan, extraSharedNames, findCopySource, OPTIONAL_SHARED_INFRA, SETUP_INFRA, SHARED_INFRA, sharedGaps, sharedInfraWarning, writeCopy, type SourceLookup } from '../src/shared-config.ts';

const CASTLIST = 'http://127.0.0.1:8802';
// match の字は作り物（試験の字が、共有の物を止める命令に見えないように）。
const decl = (name: string, guard = 'tpm', match = [`stop fake-${name}`]) => ({ guard, match });
const allShared = (over: Record<string, unknown> = {}): Record<string, unknown> =>
  ({ ...Object.fromEntries(SHARED_INFRA.map(name => [name, decl(name)])), ...over });

/** 持ち主を入れた宣言（TPM に相談・HUMAN の承認の名だけに書く。写す元の宣言と、写しの両方に使う）。 */
const owned = (infra: Record<string, unknown>, owner = 'engineering'): Record<string, unknown> =>
  Object.fromEntries(Object.entries(infra).map(([name, d]) => [name, d !== undefined && ['tpm', 'human', 'ceo', 'pm'].includes((d as { guard: string }).guard) ? { ...d, owner } : d]));

let home: string;
const write = (dir: string, config: unknown): string => {
  mkdirSync(join(dir, '.claude', 'roles'), { recursive: true });
  const file = join(dir, '.claude', 'roles', 'config.jsonc');
  writeFileSync(file, typeof config === 'string' ? config : JSON.stringify(config, null, 2));
  return file;
};

beforeEach(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), 'roster-shared-')));
});

describe('findCopySource（写す元を上へ探す）', () => {
  test('castlist を持ち、合わせた設定で共有の物を全て宣言する、いちばん近い folder', () => {
    const ai = join(home, 'projects', 'ai');
    // 直下の repo（roster）の設定の宣言は、段 5 から infra に読まない（local-13）。組織の守りを重ねる合わせ（roster start が渡す）なら、そこから集まる。
    write(ai, { castlist: CASTLIST });
    write(join(ai, 'roster'), { infra: allShared() });
    expect(findCopySource(join(ai, 'roster-worktrees'), home).kind).toBe('none');
    // 組織の守りの層の代わりに、直下の folder の設定を層として重ねる（層の頭は控え。ここでは空の控えの代わりに project の folder 自身を置く）。
    const withLayer = (d: string) => {
      const sources = readConfigSources(d);
      return composeRolesConfig(d, undefined, { project: d, notes: [], sources: [sources[0]!, ...sources.slice(1)] });
    };
    const r = findCopySource(join(ai, 'roster-worktrees'), home, withLayer);
    expect(r.kind).toBe('found');
    if (r.kind !== 'found') return;
    expect(r.source.dir).toBe(ai);
    expect(r.source.castlist).toBe(CASTLIST);
    expect(Object.keys(r.source.infra).sort()).toEqual([...SHARED_INFRA].sort());
  });

  test('castlist が無い・名が足りない folder は飛ばして上へ', () => {
    const ai = join(home, 'projects', 'ai');
    write(ai, { castlist: CASTLIST, infra: allShared() });
    write(join(ai, 'sub'), { infra: allShared() });
    write(join(ai, 'sub', 'deeper'), { castlist: CASTLIST, infra: { nats: decl('nats') } });
    const r = findCopySource(join(ai, 'sub', 'deeper', 'x'), home);
    expect(r.kind === 'found' && r.source.dir).toBe(ai);
  });

  test('home 自身と home の外は見ない', () => {
    write(home, { castlist: CASTLIST, infra: allShared() });
    expect(findCopySource(join(home, 'projects'), home).kind).toBe('none');
    expect(findCopySource(tmpdir(), home).kind).toBe('none');
  });

  test('いちばん近い候補が読めなければ、投げずに unreadable', () => {
    const ai = join(home, 'ai');
    write(ai, { castlist: CASTLIST, infra: allShared() });
    const broken = write(join(ai, 'mid'), '{ "castlist": ');
    const r = findCopySource(join(ai, 'mid', 'x'), home);
    expect(r).toMatchObject({ kind: 'unreadable', file: broken });
  });
});

describe('sharedGaps', () => {
  const source = allShared({ nats: decl('nats', 'pm', ['a', 'b']) }) as Record<string, InfraEnv>;
  test('無い名と、写す元より match が足りない・手続きが弱い名', () => {
    const now = allShared({ nats: decl('nats', 'pm', ['a']), castlist: decl('castlist', 'free') }) as Record<string, InfraEnv>;
    delete now.builder;
    expect(sharedGaps(now, source)).toEqual({ missing: ['builder'], stale: ['castlist', 'nats'] });
  });
  test('写す元が無ければ、名だけを見る', () => {
    expect(sharedGaps({}, undefined)).toEqual({ missing: [...SHARED_INFRA], stale: [] });
    expect(sharedGaps(allShared() as Record<string, InfraEnv>, undefined)).toEqual({ missing: [], stale: [] });
  });
  test('自分で足した項目と、厳しくした手続きは古いと見ない', () => {
    const now = allShared({ nats: decl('nats', 'pm-only', ['a', 'b', 'mine']) }) as Record<string, InfraEnv>;
    expect(sharedGaps(now, source).stale).toEqual([]);
  });
});

describe('copyPlan と writeCopy', () => {
  let ai: string;
  let project: string;
  const lookup = (): SourceLookup => findCopySource(join(ai, 'roster'), home);
  const sourceOf = (): CopySource => {
    const r = lookup();
    if (r.kind !== 'found') throw new Error(`写す元が無い: ${r.kind}`);
    return r.source;
  };
  const ctxOf = (env: NodeJS.ProcessEnv = {}) => ({ env, config: composeRolesConfig(project), project });

  beforeEach(() => {
    ai = join(home, 'ai');
    write(ai, { castlist: CASTLIST, infra: allShared({ nats: decl('nats', 'pm', ['a', 'b']) }) });
    mkdirSync(join(ai, 'roster'));
    project = join(home, 'work', 'app');
  });

  test('自分の file に無い名は足し、在る古い名は合わせる。castlist の宛先も書く', () => {
    write(project, { infra: { nats: { guard: 'free', match: ['a', 'mine'] }, box: decl('box') } });
    const plan = copyPlan(ctxOf(), lookup())!;
    expect(Object.keys(plan.edit.add).sort()).toEqual(SHARED_INFRA.filter(n => n !== 'nats').sort());
    expect(plan.edit.merge).toEqual({ nats: { guard: 'human', match: ['b'] } });
    expect(plan.edit.castlist).toBe(CASTLIST);
    expect(copyLines(plan).join('\n')).toContain('合わせる名（match の項目を足し、手続きは厳しい方）: nats');
  });

  test('$ROSTER_CASTLIST_URL があれば castlist の宛先は書かない。書く物が無ければ undefined', () => {
    write(project, { infra: owned(allShared({ nats: decl('nats', 'pm', ['a', 'b']) })) });
    expect(copyPlan(ctxOf({ ROSTER_CASTLIST_URL: CASTLIST }), lookup())).toBeUndefined();
    expect(copyPlan(ctxOf(), lookup())?.edit).toEqual({ castlist: CASTLIST, add: {}, merge: {} });
    expect(copyPlan(ctxOf(), { kind: 'none' })).toBeUndefined();
  });

  test('古い名が直下の folder の設定にだけ在れば、写す元の値で自分の file に足す', () => {
    write(project, { castlist: CASTLIST, infra: owned(allShared({ nats: undefined })) });
    write(join(project, 'repo'), { infra: { nats: decl('nats', 'free', ['a']) } });
    const plan = copyPlan(ctxOf(), lookup())!;
    expect(plan.edit).toEqual({ add: { nats: { guard: 'human', match: ['a', 'b'] } }, merge: {} });
  });

  test('書くと、足りない名が消え、mode と元の欄とコメントが残る。一時の file は残らない', () => {
    const file = write(project, '{\n  // 自分の設定\n  "skill-sets": ["core"]\n}\n');
    chmodSync(file, 0o600);
    const plan = copyPlan(ctxOf(), lookup())!;
    const r = writeCopy(project, plan, new Date(2026, 11, 14, 0, 30));
    expect(r).toMatchObject({ ok: true, file });
    const text = readFileSync(file, 'utf8');
    expect(text).toContain('// 自分の設定');
    expect(text).toContain('// roster start が写した（2026-12-14）');
    expect((parseJsonc(text) as Record<string, unknown>)['skill-sets']).toEqual(['core']);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(sharedGaps(composeRolesConfig(project).infra, sourceOf().infra)).toEqual({ missing: [], stale: [] });
    expect(readdirSync(join(project, '.claude', 'roles'))).toEqual(['config.jsonc']);
  });

  test('設定の file が無ければ作る。symlink なら link の先に書く', () => {
    expect(writeCopy(project, copyPlan(ctxOf0(project), lookup())!, new Date()).ok).toBe(true);
    expect(composeRolesConfig(project).castlist).toBe(CASTLIST);
    const other = join(home, 'work', 'linked');
    const real = write(join(home, 'dotfiles'), '{}');
    mkdirSync(join(other, '.claude', 'roles'), { recursive: true });
    symlinkSync(real, join(other, '.claude', 'roles', 'config.jsonc'));
    const r = writeCopy(other, copyPlan({ env: {}, config: composeRolesConfig(other), project: other }, lookup())!, new Date());
    expect(r).toMatchObject({ ok: true, file: real });
    expect(composeRolesConfig(other).castlist).toBe(CASTLIST);
  });

  test('書けなければ（infra が object でない）、file は元のままで訳を返す', () => {
    const file = write(project, '{ "infra": { "nats": { "guard": "free", "match": "x" } } }');
    const plan = { source: sourceOf(), owners: [], file, edit: { add: {}, merge: { nats: { guard: 'tpm' as const, match: ['a'] } } } };
    const r = writeCopy(project, plan, new Date());
    expect(r.ok).toBe(false);
    expect(readFileSync(file, 'utf8')).toBe('{ "infra": { "nats": { "guard": "free", "match": "x" } } }');
    expect(readdirSync(join(project, '.claude', 'roles'))).toEqual(['config.jsonc']);
  });
});

/** 設定の file が無い project の context。 */
function ctxOf0(project: string) {
  mkdirSync(project, { recursive: true });
  return { env: {}, config: composeRolesConfig(project), project };
}

describe('持ち主の写し（t-sgnw）', () => {
  let ai: string;
  let project: string;
  const lookup = (): SourceLookup => findCopySource(join(ai, 'roster'), home);
  const ctxOf = (dir = project) => ({ env: { ROSTER_CASTLIST_URL: CASTLIST }, config: composeRolesConfig(dir), project: dir });

  beforeEach(() => {
    ai = join(home, 'ai');
    // 写す元: 基盤の 10 個と、在れば写す名のうち heptascope（自由と HUMAN だけの名も混ぜる）。持ち主は engineering（写す元の ai とは別の folder。plan-13）。
    write(ai, { castlist: CASTLIST, infra: owned(allShared({ review: decl('review', 'free'), castlist: decl('castlist', 'pm-only'), heptascope: decl('heptascope') })) });
    mkdirSync(join(ai, 'roster'));
    project = join(home, 'work', 'web-capture');
  });

  test('写す元の宣言の owner を、TPM に相談・HUMAN の承認の名にだけ持ち主として書く。在れば写す名も写す', () => {
    write(project, {});
    const plan = copyPlan(ctxOf(), lookup())!;
    expect(plan.owners).toEqual(['engineering']);
    expect(plan.edit.add.nats).toEqual({ ...decl('nats'), owner: 'engineering' });
    expect(plan.edit.add.heptascope).toEqual({ ...decl('heptascope'), owner: 'engineering' });
    expect(plan.edit.add.review).toEqual(decl('review', 'free'));
    expect(plan.edit.add.castlist).toEqual(decl('castlist', 'human-only'));
    expect(Object.keys(plan.edit.add)).not.toContain('four-keys');
    expect(copyLines(plan).join('\n')).toContain('持ち主: engineering');
  });

  test('repo の宣言で名が在り、自身の設定に行が無い時も、持ち主の違いで古いと見て行を足す（review-4 の提案 1）', () => {
    write(project, { infra: owned(allShared({ review: decl('review', 'free'), castlist: decl('castlist', 'pm-only') })) });
    write(join(project, 'heptascope'), { infra: { heptascope: decl('heptascope') } });
    const plan = copyPlan(ctxOf(), lookup())!;
    expect(plan.edit).toEqual({ add: { heptascope: { ...decl('heptascope'), owner: 'engineering' } }, merge: {} });
    const r = writeCopy(project, plan, new Date(2026, 11, 26));
    expect(r).toMatchObject({ ok: true });
    expect(composeRolesConfig(project).infra.heptascope).toMatchObject({ owner: 'engineering', match: decl('heptascope').match });
    expect(copyPlan(ctxOf(), lookup())).toBeUndefined();
  });

  test('写しの持ち主を手で替えても、古いと見て写す元の宣言の持ち主に戻す', () => {
    write(project, { infra: { ...owned(allShared({ review: decl('review', 'free'), castlist: decl('castlist', 'pm-only'), heptascope: decl('heptascope') })), nats: { ...decl('nats'), owner: 'web-capture' } } });
    const plan = copyPlan(ctxOf(), lookup())!;
    expect(plan.edit).toEqual({ add: {}, merge: { nats: { guard: 'tpm', match: [], owner: 'engineering' } } });
    expect(writeCopy(project, plan, new Date(2026, 11, 26))).toMatchObject({ ok: true });
    expect(composeRolesConfig(project).infra.nats?.owner).toBe('engineering');
  });

  test('写す元そのもの（ai の folder）では、書く物が無い', () => {
    expect(copyPlan(ctxOf(ai), lookup())).toBeUndefined();
  });

  test('写す元の宣言に owner が無ければ、持ち主を書かない', () => {
    write(ai, { castlist: CASTLIST, infra: allShared({ heptascope: decl('heptascope') }) });
    write(project, {});
    const plan = copyPlan(ctxOf(), lookup())!;
    expect(plan.owners).toEqual([]);
    expect(plan.edit.add.nats).toEqual(decl('nats'));
    expect(copyLines(plan).join('\n')).not.toContain('持ち主:');
  });

  test('写す先が HUMAN だけに厳しくした名にも、写す元の手続きで持ち主を書き、書いた後は古いと見ない（review-7 の指摘 1）', () => {
    write(project, { infra: { ...owned(allShared({ review: decl('review', 'free'), castlist: decl('castlist', 'pm-only'), heptascope: decl('heptascope') })), nats: decl('nats', 'pm-only') } });
    const plan = copyPlan(ctxOf(), lookup())!;
    expect(plan.edit).toEqual({ add: {}, merge: { nats: { guard: 'human-only', match: [], owner: 'engineering' } } });
    expect(writeCopy(project, plan, new Date(2026, 11, 26))).toMatchObject({ ok: true });
    expect(composeRolesConfig(project).infra.nats).toMatchObject({ guard: 'human-only', owner: 'engineering' });
    expect(copyPlan(ctxOf(), lookup())).toBeUndefined();
  });

  test('写す元に four-keys-view の宣言が在れば、持ち主を付けて写す（AI-114）', () => {
    write(ai, { castlist: CASTLIST, infra: owned(allShared({ 'review': decl('review', 'free'), 'castlist': decl('castlist', 'pm-only'), 'four-keys-view': decl('four-keys-view') })) });
    write(project, {});
    const plan = copyPlan(ctxOf(), lookup())!;
    expect(plan.edit.add['four-keys-view']).toEqual({ ...decl('four-keys-view'), owner: 'engineering' });
  });

  test('写す元に token-usage-view の宣言が在れば、持ち主を付けて写す（AI-118）', () => {
    write(ai, { castlist: CASTLIST, infra: owned(allShared({ 'review': decl('review', 'free'), 'castlist': decl('castlist', 'pm-only'), 'token-usage-view': decl('token-usage-view') })) });
    write(project, {});
    const plan = copyPlan(ctxOf(), lookup())!;
    expect(plan.edit.add['token-usage-view']).toEqual({ ...decl('token-usage-view'), owner: 'engineering' });
  });

  test('写す元に local-issues の宣言が在れば、持ち主を付けて写す（AI-119）', () => {
    write(ai, { castlist: CASTLIST, infra: owned(allShared({ 'review': decl('review', 'free'), 'castlist': decl('castlist', 'pm-only'), 'local-issues': decl('local-issues') })) });
    write(project, {});
    const plan = copyPlan(ctxOf(), lookup())!;
    expect(plan.edit.add['local-issues']).toEqual({ ...decl('local-issues'), owner: 'engineering' });
  });

  test('写す元に local-issues-view の宣言が在れば、持ち主を付けて写す（AI-121）', () => {
    write(ai, { castlist: CASTLIST, infra: owned(allShared({ 'review': decl('review', 'free'), 'castlist': decl('castlist', 'pm-only'), 'local-issues-view': decl('local-issues-view') })) });
    write(project, {});
    const plan = copyPlan(ctxOf(), lookup())!;
    expect(plan.edit.add['local-issues-view']).toEqual({ ...decl('local-issues-view'), owner: 'engineering' });
  });

  test('在れば写す名が写す元に無くても、基盤の 10 個は写る（review-3 の指摘 2）', () => {
    const r = lookup();
    expect(r.kind).toBe('found');
    if (r.kind !== 'found') return;
    expect(absentOptionalNames(r.source)).toEqual(OPTIONAL_SHARED_INFRA.filter(n => n !== 'heptascope'));
    write(project, {});
    expect(Object.keys(copyPlan(ctxOf(), r)!.edit.add).sort()).toEqual([...SHARED_INFRA, 'heptascope'].sort());
  });
});

describe('sharedInfraWarning', () => {
  const config = (infra: Record<string, unknown>) => ({ project: '/s', config: { infra, sources: [] } as unknown as ReturnType<typeof composeRolesConfig> });
  test('全て在れば出さない', () => {
    expect(sharedInfraWarning(config(allShared()), { kind: 'none' })).toEqual([]);
  });
  test('写す元が無ければ、手で写す手順を添える。読めなければ訳も', () => {
    const none = sharedInfraWarning(config({}), { kind: 'none' }).join('\n');
    expect(none).toContain('⚠ 警告: この project の設定に、共有の物の守り（infra の宣言）が足りません');
    expect(none).toContain('写す元が見つかりません。roster setup を打つ（組織の設定に無い基盤の環境の守りの宣言を書く）');
    expect(sharedInfraWarning(config({}), { kind: 'unreadable', file: '/x/config.jsonc', reason: '壊れている' }).join('\n')).toContain('写す元を読めません（/x/config.jsonc: 壊れている）');
  });
  test('写す元が在れば、古い名も挙げ、w を案内する', () => {
    const source = { dir: '/s', file: '/s/.claude/roles/config.jsonc', castlist: CASTLIST, infra: allShared({ nats: decl('nats', 'human') }) as Record<string, InfraEnv> };
    const lines = sharedInfraWarning(config(allShared()), { kind: 'found', source }).join('\n');
    expect(lines).toContain('古い名（写す元より match の項目が足りないか、手続きが弱いか、持ち主が写す元と違う）: nats');
    expect(lines).toContain('w を押すと');
  });
});

describe('共有の物の一覧の漏れ', () => {
  test('roster setup が作る物は、全て SETUP_INFRA に在る（local-issues は OPTIONAL_SHARED_INFRA に残す。local-27）', () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'roster-shared-setup-')));
    const root = join(import.meta.dirname, '..', '..');
    const runs = serviceRuns({ root, now: () => new Date(), project: dir, config: composeRolesConfig(dir) }, CASTLIST);
    // メッセージの記録の環境の名は、前の名の物を片付けるまで pagetray のまま（AI-110）。
    const envOf = (name: string): string => name === 'message-records' ? 'pagetray' : name;
    expect(Object.keys(runs).map(envOf).filter(name => !(SETUP_INFRA as readonly string[]).includes(name))).toEqual([]);
    // setup の作る名でも、local-issues は基盤の名（写す元を探す時に、全て要る名）に入れない。入れると local-issues の無い folder を写す元と見なくなる。
    expect(SETUP_INFRA.filter(name => !(SHARED_INFRA as readonly string[]).includes(name))).toEqual(['local-issues']);
    expect(OPTIONAL_SHARED_INFRA).toContain('local-issues');
  });

  test('local-issues の宣言の無い写す元も、findCopySource は見つける（local-27）', () => {
    const dir = join(home, 'no-local-issues');
    write(dir, { castlist: CASTLIST, infra: allShared() });
    const r = findCopySource(join(dir, 'roster-worktrees'), home);
    expect(r.kind).toBe('found');
  });

  test('extraSharedNames: 写す元の直下の、共有の物の repo の設定が宣言して一覧に無い名（repo の設定を直に読む。local-13 の段 5）', () => {
    const dir = join(home, 'extra');
    write(dir, { castlist: CASTLIST, infra: { ...allShared(), own: decl('own') } });
    write(join(dir, 'roster'), { infra: { 'mail-relay': decl('x'), 'nats': decl('nats') } });
    write(join(dir, 'app'), { infra: { mine: decl('y') } });
    const source = { dir, file: join(dir, '.claude', 'roles', 'config.jsonc'), castlist: CASTLIST, infra: allShared() as Record<string, InfraEnv> };
    expect(extraSharedNames(source)).toEqual(['mail-relay']);
    // 読めなければ何も挙げない（roster start --verbose を止めない）。
    writeFileSync(join(dir, 'roster', '.claude', 'roles', 'config.jsonc'), '{ "infra": ');
    expect(extraSharedNames(source)).toEqual([]);
  });
});
