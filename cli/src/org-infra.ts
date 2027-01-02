// 組織の守りの層（local-13 の段 1）: 共有の環境の守りの宣言（infra と、mcp の deny・protect）の正を、環境の持ち主の project（組織）の設定に置き、
// 班の命令（guard を含む）が、班の設定と集めた設定に重ねて読む。clone が無くても、組織の設定にある守りは外れない。
//
// 閉じる側の守りの要は、組織の状態の folder の控え（infra-good.jsonc）。効く守りは「控え」と「今の組織の設定」を合わせた物（項は足し、手続きは厳しい方、
// 1 つしか取れない欄と持ち主は控えの物）なので、組織の設定を手で減らしても、読めない形に壊しても、守りは控えより弱まらない。
// - 控えを初めて作るのは、変更の記録（infra-changes.jsonl）にまだ守りの行が無い時だけ。守りの行があるのに控えが無い・控えが読めない時は、どの命令も止める
//   （roster の入口が組織を組んだ org-create の行は、守りの控えと関わらないので数えない。org-create.ts）。
// - 控えを替えるのは、段 2 で足す roster infra adopt だけ（読んだ時には替えない）。
// - 組織の在り処は、控えに書いた path（初めての時だけ findOrg の答え）。roster が起こしたメンバーは $ROSTER_STATE を受け取り findOrg を呼ばないので、
//   班の設定の director の欄を消しても、読む先は替わらない。
import { existsSync, linkSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { composeRolesConfig, declarationsConfig, GUARDS, rawConfig, rolesConfigFile, type ConfigSource, type FileConfig, type Guard, type OrgLayer, type RolesConfig } from './config.ts';
import { actor } from './evidence.ts';
import { envOf } from './env.ts';
import { findOrg, orgStateDir } from './org.ts';
import { State } from './state.ts';
import { TpmError } from './skill-sets.ts';

/** 組織の状態の folder の中の、守りの控え（最後に adopt の道を通った組織の守りの宣言）。 */
export const ORG_GOOD = 'infra-good.jsonc';
/** 組織の状態の folder の中の、組織の守りの変更の記録（1 行 1 件）。 */
export const ORG_CHANGES = 'infra-changes.jsonl';

/** 控えの中身。infra と mcp は設定の file と同じ形（mcp は守りだけの項の形）。 */
export interface GoodFile {
  /** 組織の project の folder（絶対の path）。 */
  org: string
  /** 控えを書いた時刻。 */
  at: string
  infra?: unknown
  mcp?: unknown
}

/** 変更の記録の種類: 控えを作った・手で足された・手で減らされた（控えで守る）・読めない（控えだけで守る）。段 2 の adopt は 'adopt' を書く。 */
export type InfraChangeKind = 'created' | 'manual-added' | 'manual-reduced' | 'unreadable' | 'adopt' | 'org-create';

/** 変更の記録の 1 行。 */
export interface InfraChange {
  at: string
  by: string
  role: string
  kind: InfraChangeKind
  /** 組織の project の folder。 */
  org: string
  /** 何がどう違うか（環境・項ごとの 1 行）。 */
  detail: string[]
  /** adopt の行だけ: 取り込みの元（folder か owner/repo）と、その commit・訳・書く前の控えの名（infra-history/ の下）。 */
  from?: string
  commit?: string
  note?: string
  history?: string
}

/** 控えと今の組織の設定の差。 */
export interface InfraDiff {
  /** 守りを弱める差（環境・項が無い・手続きが弱い・持ち主や 1 つしか取れない欄が違う・mcp の守りが欠けた）。控えの方で守る。 */
  reduced: string[]
  /** 守りを強める差（環境・項・mcp の守りが足された・手続きが厳しい）。足した物も効く。 */
  added: string[]
}

/** 設定の mcp の守り（渡す server の deny・protect と、守りだけの項）を、名ごとに守りだけの項の形にする。 */
export function mcpGuardRaw(config: Pick<FileConfig, 'mcp' | 'mcpGuard'>): Record<string, { deny: string[], protect?: string[] }> {
  const out: Record<string, { deny: string[], protect?: string[] }> = {};
  for (const [name, g] of [...Object.entries(config.mcp), ...Object.entries(config.mcpGuard)]) {
    const was = out[name];
    const protect = [...new Set([...was?.protect ?? [], ...g.protect ?? []])];
    out[name] = { deny: [...new Set([...was?.deny ?? [], ...g.deny])], ...(protect.length === 0 ? {} : { protect }) };
  }
  return out;
}

/** 組織の設定の file から、守りの宣言（infra と mcp の守り）だけを、設定の file と同じ形で取り出す（形の誤りは投げる）。 */
export function guardDeclarations(file: string): { infra?: unknown, mcp?: unknown } {
  const raw = rawConfig(file);
  const parsed = declarationsConfig(raw, file);
  const mcp = mcpGuardRaw(parsed);
  return { ...(raw.infra === undefined ? {} : { infra: raw.infra }), ...(Object.keys(mcp).length === 0 ? {} : { mcp }) };
}

/** 守りの宣言を持つか（infra か mcp の守りがある）。 */
const declares = (d: { infra?: unknown, mcp?: unknown }): boolean =>
  [d.infra, d.mcp].some(v => typeof v === 'object' && v !== null && Object.keys(v).length > 0);

/** 重ねて読む設定 1 つ（守りの宣言だけを持つ）。 */
const layerSource = (name: string, dir: string, file: string, config: FileConfig): ConfigSource => ({ name, dir, file, exists: true, written: ['infra', 'mcp'], config });

/** 控えの呼び名（infra list の「宣言:」に出る。控えだけが宣言する環境だけ）。 */
export const GOOD_LABEL = '組織の控え';
/** 今の組織の設定の呼び名（infra list の「宣言:」に出る）。 */
export const ORG_LABEL = '組織の設定';

/**
 * 運びの欄（起こす名・起きたかの見方・バージョン）。段 1 では控えで固めず、今の組織の設定（無ければ集めた設定）の値を効かせる
 * （控えを替える adopt は段 2 なので、固めると port などを直す道が無い。local-13 の review-6 の指摘 2）。控えには守りの欄（match・guard・owner）だけを効かせる。
 */
const RUN_FIELDS = ['start', 'healthz', 'healthzSeconds', 'ready', 'version'] as const;

/** 控えの宣言から、運びの欄を除く（守りの欄だけを効かせる）。 */
function guardOnlyInfra(config: FileConfig): FileConfig {
  const infra = Object.fromEntries(Object.entries(config.infra).map(([name, e]) => {
    const kept = { ...e };
    for (const field of RUN_FIELDS) delete kept[field];
    return [name, kept];
  }));
  return { ...config, infra };
}

/**
 * 控えと今の組織の設定の差を出す（守りを弱める差と、強める差）。
 * 弱める差: 環境が無い・match の項が無い・手続きが弱い・持ち主が違う・mcp の deny・protect が欠けた（運びの欄 RUN_FIELDS は比べない）。
 */
export function diffDeclarations(good: FileConfig, now: FileConfig): InfraDiff {
  const reduced: string[] = [];
  const added: string[] = [];
  for (const [name, g] of Object.entries(good.infra)) {
    const n = now.infra[name];
    if (n === undefined) {
      reduced.push(`${name}: 環境の宣言が無い`);
      continue;
    }
    const missing = g.match.filter(m => !n.match.includes(m));
    if (missing.length > 0) reduced.push(`${name}: match の項が ${missing.length} つ無い（${missing.map(m => JSON.stringify(m)).join(' ')}）`);
    if (GUARDS.indexOf(n.guard) < GUARDS.indexOf(g.guard)) reduced.push(`${name}: 手続きが弱い（${g.guard} → ${n.guard}）`);
    if (GUARDS.indexOf(n.guard) > GUARDS.indexOf(g.guard)) added.push(`${name}: 手続きが厳しい（${g.guard} → ${n.guard}）`);
    if (g.owner !== n.owner) reduced.push(`${name}: 持ち主が違う（${g.owner ?? '無し'} → ${n.owner ?? '無し'}）`);
    const extra = n.match.filter(m => !g.match.includes(m));
    if (extra.length > 0) added.push(`${name}: match の項が ${extra.length} つ足された`);
  }
  for (const name of Object.keys(now.infra)) {
    if (good.infra[name] === undefined) added.push(`${name}: 環境の宣言が足された`);
  }
  const g = mcpGuardRaw(good);
  const n = mcpGuardRaw(now);
  for (const [name, was] of Object.entries(g)) {
    const is = n[name];
    const deny = was.deny.filter(t => !(is?.deny ?? []).includes(t));
    if (deny.length > 0) reduced.push(`mcp.${name}: deny の道具が無い（${deny.join('・')}）`);
    const protect = (was.protect ?? []).filter(p => !(is?.protect ?? []).includes(p));
    if (protect.length > 0) reduced.push(`mcp.${name}: protect の file が無い（${protect.join('・')}）`);
  }
  for (const [name, is] of Object.entries(n)) {
    const was = g[name];
    if (is.deny.some(t => !(was?.deny ?? []).includes(t)) || (is.protect ?? []).some(p => !(was?.protect ?? []).includes(p))) added.push(`mcp.${name}: 守りが足された`);
  }
  return { reduced, added };
}

/** 変更の記録を読む（読めない行があれば、行があるとみなす。控えを作り直す判じを開く側に倒さない）。 */
function changes(state: State): InfraChange[] | 'unreadable' {
  try {
    return state.lines<InfraChange>(ORG_CHANGES);
  }
  catch {
    return 'unreadable';
  }
}

/** 変更の記録に 1 行足す。同じ種類のいちばん新しい行と同じ差なら書かない（読むたびに書かない）。書けなくても命令は止めない。 */
export function record(state: State, env: NodeJS.ProcessEnv, kind: InfraChangeKind, org: string, detail: string[], now: Date): void {
  try {
    const all = changes(state);
    const last = all === 'unreadable' ? undefined : all.filter(c => c.kind === kind).at(-1);
    if (last !== undefined && kind !== 'created' && JSON.stringify(last.detail) === JSON.stringify(detail)) return;
    state.append(ORG_CHANGES, { at: now.toISOString(), ...actor(env), kind, org, detail } satisfies InfraChange);
  }
  catch (e) {
    process.stderr.write(`roster: 組織の守りの変更の記録を書けませんでした（命令は続けます）: ${e instanceof Error ? e.message : String(e)}\n`);
  }
}

/**
 * 控えを初めて置く。一時の file に書き終えてから、在れば失敗する link で置く（書きかけを並べて動く guard に読ませない・上書きしない。review-6 の指摘 4）。
 * 先を越されたら false。
 */
function createGood(state: State, value: GoodFile): boolean {
  const file = join(state.dir, ORG_GOOD);
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`);
  try {
    linkSync(tmp, file);
    return true;
  }
  catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'EEXIST') return false;
    throw e;
  }
  finally {
    rmSync(tmp, { force: true });
  }
}

/**
 * $ROSTER_STATE を受け取った命令で、決めた組織の状態の folder の名が、受け取った folder の名と同じか（違えば控えを作らない。
 * 班の設定に director が無く組織を決められない時に、班の設定を組織として控えに書かないため。review-6 の指摘 6）。$ROSTER_STATE が無ければ真。
 */
function matchesState(state: State, org: string, env: NodeJS.ProcessEnv): boolean {
  if (!envOf(env, 'STATE')) return true;
  return basename(state.dir) === basename(orgStateDir(org, { ...env, ROSTER_STATE: undefined }));
}

/** 止める時に添える、HUMAN が Claude Code の外の terminal で直す手。 */
const restoreHint = (state: State): string =>
  `直すのは HUMAN が Claude Code の外の terminal で: 組織の設定が正しいのを確かめてから、${join(state.dir, ORG_CHANGES)} を別の名に移すと、次の命令が今の組織の設定から控えを作り直します（docs の設定の「組織の守り」）`;

/**
 * 組織が見つからなかった時、班の設定の director の欄が名指す兄弟に設定の file が在るのに読めなければ止める
 * （findOrg は読めない設定を組織と見ないので、初めての時に組織の設定が壊れていると、守りを重ねずに黙って進んでしまう）。
 */
function unreadableDirector(here: string): void {
  let director: unknown;
  try {
    director = rawConfig(rolesConfigFile(here)).director;
  }
  catch {
    return;
  }
  if (typeof director !== 'string' || director === '' || director.includes('/')) return;
  const file = rolesConfigFile(join(dirname(here), director));
  if (!existsSync(file)) return;
  try {
    if (rawConfig(file).org !== true) return;
    guardDeclarations(file);
  }
  catch (e) {
    throw new TpmError(`組織の設定（${file}）を読めず、守りの控えもまだ無いので、止めています: ${(e as Error).message}`);
  }
}

/**
 * 重ねて読む組織の守りを組む。読まない時（状態の folder が無い・組織の設定に守りの宣言が無く、控えも無い）は undefined。
 * hint は、findOrg を呼んだ命令（HUMAN の terminal など）の組織の project。控えの path と違えば、控えだけで守る。
 * 投げるのは、閉じる側に倒して止める時: 控えが読めない・記録の行があるのに控えが無い・初めての時に組織の設定が読めない。
 * write が偽なら、状態の folder に書かない（控えを作らず、記録の行を書かない。控えが無ければ、今の組織の設定から作るはずの控えを手元だけで組む）。
 * 見るだけの道（roster start が写す元を探す時）が使う（local-13 の review-13 の提案 3）。
 */
export function readOrgLayer(state: State, project: string, env: NodeJS.ProcessEnv, hint?: string, now: Date = new Date(), write = true): OrgLayer | undefined {
  if (!existsSync(state.dir)) return undefined;
  const log = (kind: InfraChangeKind, org: string, detail: string[]): void => {
    if (write) record(state, env, kind, org, detail, now);
  };
  const goodFile = join(state.dir, ORG_GOOD);
  let good: GoodFile | undefined;
  try {
    good = state.read<GoodFile>(ORG_GOOD);
  }
  catch (e) {
    throw new TpmError(`組織の守りの控え（${goodFile}）を読めないので、守りが外れないよう止めています: ${(e as Error).message}。${restoreHint(state)}`);
  }
  const here = resolve(project);
  if (good === undefined) {
    const had = changes(state);
    // 数えるのは守りの行だけ。org-create（roster の入口が組織を組んだ行。org-create.ts）は守りの控えと関わらず、控えの無い間にも書かれる（AI-148 の review-1 の指摘 1）。
    if (had === 'unreadable' || had.some(r => r.kind !== 'org-create')) {
      throw new TpmError(`組織の守りの変更の記録（${join(state.dir, ORG_CHANGES)}）に行があるのに、控え（${goodFile}）がありません。控えが消えた時に、減らされたかもしれない今の組織の設定から作り直さないよう、止めています。${restoreHint(state)}`);
    }
    const org = resolve(hint ?? findOrg(here));
    if (org === here) unreadableDirector(here);
    const file = rolesConfigFile(org);
    if (!existsSync(file)) return undefined;
    let decl: { infra?: unknown, mcp?: unknown };
    try {
      decl = guardDeclarations(file);
    }
    catch (e) {
      // 組織の folder 自身なら、自身の設定を読む所で同じ誤りが出て止まる。
      if (org === here) return undefined;
      throw new TpmError(`組織の設定（${file}）を読めず、守りの控えもまだ無いので、止めています: ${(e as Error).message}`);
    }
    if (!declares(decl)) return undefined;
    if (!matchesState(state, org, env)) return undefined;
    const made: GoodFile = { org, at: now.toISOString(), ...decl };
    if (!write) good = made;
    else {
      if (createGood(state, made)) record(state, env, 'created', org, [`控えを作った（${file} から）`], now);
      good = state.read<GoodFile>(ORG_GOOD);
      if (good === undefined) throw new TpmError(`組織の守りの控え（${goodFile}）を作ったのに読めません`);
    }
  }
  if (typeof good.org !== 'string' || !isAbsolute(good.org)) {
    throw new TpmError(`組織の守りの控え（${goodFile}）の org が、組織の project の絶対の path でないので、止めています。${restoreHint(state)}`);
  }
  let goodConfig: FileConfig;
  try {
    goodConfig = declarationsConfig({ infra: good.infra, mcp: good.mcp }, goodFile);
  }
  catch (e) {
    throw new TpmError(`組織の守りの控え（${goodFile}）の宣言の形が違うので、止めています: ${(e as Error).message}。${restoreHint(state)}`);
  }
  // 宣言の無い控えは、正しい道では作られない（declares が真の時だけ作る）。空にした控えで守りを回らせない（review-6 の指摘 3）。
  if (!declares({ infra: good.infra, mcp: good.mcp })) {
    throw new TpmError(`組織の守りの控え（${goodFile}）に守りの宣言が無いので、止めています。${restoreHint(state)}`);
  }
  const org = good.org;
  const goodSource = layerSource(GOOD_LABEL, state.dir, goodFile, guardOnlyInfra(goodConfig));
  const only = (note: string, detail: string): OrgLayer => {
    log('unreadable', org, [detail]);
    return { project: org, sources: [goodSource], notes: [note] };
  };
  if (hint !== undefined && resolve(hint) !== org) {
    return only(`⚠ この命令の組織（${resolve(hint)}）が、守りの控えの組織（${org}）と違います。控えだけで守っています`, `組織が控えと違う: ${resolve(hint)}`);
  }
  const file = rolesConfigFile(org);
  let nowConfig: FileConfig;
  try {
    nowConfig = declarationsConfig(guardDeclarations(file), file);
  }
  catch (e) {
    // 組織の folder 自身なら、自身の設定を読む所で同じ誤りが出て止まる（控えで守るのは、重ねて読む班の側）。
    if (org === here) return { project: org, sources: [goodSource], notes: [] };
    return only(`⚠ 組織の設定（${file}）を読めません（${(e as Error).message}）。最後に取り込んだ控えだけで守っています`, `読めない: ${(e as Error).message}`);
  }
  const diff = diffDeclarations(goodConfig, nowConfig);
  const notes: string[] = [];
  if (diff.reduced.length > 0) {
    notes.push(`⚠ 組織の設定（${file}）の守りが、控えより減っています（${diff.reduced.length} 件。roster infra list の頭）。減らした分は効かず、控えで守っています: ${diff.reduced.join('／')}`);
    log('manual-reduced', org, diff.reduced);
  }
  if (diff.added.length > 0) log('manual-added', org, diff.added);
  // 組織の folder 自身は、今の file を自身の設定として読むので、重ねるのは控えだけ。
  const sources = org === here ? [goodSource] : [goodSource, layerSource(ORG_LABEL, org, file, nowConfig)];
  return { project: org, sources, notes };
}

/**
 * 組織の守りを重ねて、project の設定を合わせる（createContext と、班を名指す命令が使う）。
 * 重ねる設定は守りの宣言だけを持ち、mcp は守りだけの項の形にしてあるので、url などの食い違いで合わせ損ねることは無い。
 */
export function composeWithOrg(project: string, state: State, env: NodeJS.ProcessEnv, hint?: string, now: Date = new Date()): RolesConfig {
  return composeRolesConfig(project, undefined, readOrgLayer(state, project, env, hint, now));
}

/**
 * folder を、その folder の組織の守りを重ねて合わせる（状態の folder は、その folder から探した組織の物）。roster start が写す元を探す時に使う
 * （段 5 から clone の infra を読まないので、写す元の共有の物の宣言は、組織の守りと写す元の folder 自身の設定から来る。local-13）。
 * 候補を見るだけなので、状態の folder に書かない読み方の層を渡す（控えを作らず、記録の行を書かない。review-13 の提案 3）。
 */
export function composeFolderWithOrg(dir: string, env: NodeJS.ProcessEnv, now: Date = new Date()): RolesConfig {
  const org = findOrg(dir);
  return composeRolesConfig(dir, undefined, readOrgLayer(new State(orgStateDir(org, env)), dir, env, org, now, false));
}

/** 照らす先の守り（環境ごとの宣言と、mcp の名ごとの守り）。 */
export interface GuardTarget {
  infra: Record<string, { guard: Guard, match: string[] }>
  mcp: Record<string, { deny: string[], protect?: string[] }>
}

/**
 * 設定 1 つの守りの宣言のうち、照らす先に足りない物の行（字下げ 2 つ）と数（roster infra diff と、層の無い形の ⚠ が使う。local-13）。
 * 照らす先に無い環境・無い match の項・照らす先より厳しい手続き・（mcp を見る時）無い mcp の deny・protect。
 */
export function guardGaps(config: Pick<FileConfig, 'infra' | 'mcp' | 'mcpGuard'>, target: GuardTarget, options: { mcp: boolean }): { lines: string[], count: number } {
  const lines: string[] = [];
  let count = 0;
  for (const [name, env] of Object.entries(config.infra)) {
    const o = target.infra[name];
    if (o === undefined) {
      lines.push(`  ${name}: 組織に宣言が無い（match ${env.match.length} 項・${env.guard}）`);
      count += env.match.length;
      continue;
    }
    const gone = env.match.filter(m => !o.match.includes(m));
    if (gone.length > 0) lines.push(`  ${name}: 組織に無い match ${gone.length} 項: ${gone.map(m => JSON.stringify(m)).join(' ')}`);
    count += gone.length;
    if (GUARDS.indexOf(env.guard) > GUARDS.indexOf(o.guard)) {
      lines.push(`  ${name}: 手続きが組織（${o.guard}）より厳しい: ${env.guard}`);
      count++;
    }
  }
  if (!options.mcp) return { lines, count };
  for (const [name, g] of Object.entries(mcpGuardRaw(config))) {
    const o = target.mcp[name];
    const deny = g.deny.filter(t => !(o?.deny ?? []).includes(t));
    const protect = (g.protect ?? []).filter(p => !(o?.protect ?? []).includes(p));
    if (deny.length > 0) lines.push(`  mcp.${name}: 組織に無い deny: ${deny.join('・')}`);
    if (protect.length > 0) lines.push(`  mcp.${name}: 組織に無い protect: ${protect.join('・')}`);
    count += deny.length + protect.length;
  }
  return { lines, count };
}

/**
 * 集めた folder（clone）の infra の宣言のうち、効いている守り（合わせた設定の infra。組織の守りと project の folder 自身）に無い項の数
 * （段 5 から clone の infra は読まないので、その分は効いていない。層の有無に依らない: 1 班で roster setup を打って層ができた後も、
 * 基盤でない clone の環境が残れば数える。local-13 の review-13・14 の指摘 1）。mcp の守りは、今までどおり clone から読むので数えない。
 */
export function cloneOnlyGuards(config: Pick<RolesConfig, 'infra' | 'sources'>): number {
  const target = { infra: config.infra, mcp: {} };
  return config.sources.slice(1).reduce((n, s) => n + guardGaps(s.config, target, { mcp: false }).count, 0);
}

/**
 * 組織の守りの ⚠ の行（roster hello・roster start・roster infra list の頭に出す）。clone にだけ守りの宣言があれば（効いていない）、その数と直し方の 1 行も
 * （前の「はじめる」の形で clone を並べた install を上げた時・組織の設定への取り込みの漏れ。local-13 の段 5）。
 */
export function orgWarnings(config: Pick<RolesConfig, 'orgInfra' | 'sources' | 'infra'>): string[] {
  const lost = cloneOnlyGuards(config);
  const own = config.sources[0]?.file ?? '.claude/roles/config.jsonc';
  return [
    ...config.orgInfra?.notes ?? [],
    ...(lost === 0 ? [] : [`⚠ 直下の folder（clone）の設定の infra の守りの宣言のうち、組織の守りにも ${own} にも無い ${lost} 項が効いていません（roster は clone の infra を守りに読まない）。基盤の環境と、clean な clone の守りの欄は roster setup（HUMAN の terminal）が書きます。ほかは roster infra diff で見て、roster infra adopt <環境> --from <clone の folder>（HUMAN の terminal か、この project の DevOps Engineer メンバー）で取り込みます`]),
  ];
}
