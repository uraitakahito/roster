// 組織の守りを書く道（local-13 の段 2）: roster infra diff・adopt・log と、組織の設定・控え・記録への書き込みの守り。
// 組織の設定は git の repo の外にあるので、書く道を adopt 1 つにし、書くたびに書く前の控え（infra-history/）と記録の行（infra-changes.jsonl）を残す。
// 守りを減らすのは adopt --remove だけ（--note に訳を書く）。手で減らしても、org-infra.ts の控えが守る。
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, normalize, resolve, sep } from 'node:path';
import { composeRolesConfig, GITHUB_REPO, GUARDS, rawConfig, readRolesConfig, rolesConfigFile, sourceLabel, type FileConfig, type Guard, type InfraEnv } from './config.ts';
import type { Context } from './context.ts';
import { actor } from './evidence.ts';
import { replaceNamed } from './jsonc-edit.ts';
import { mcpGuardRaw, ORG_CHANGES, ORG_GOOD, type InfraChange } from './org-infra.ts';
import { roleOf, selfOf } from './self.ts';
import { scanCommand, splitCommands } from './shell.ts';
import { TpmError } from './skill-sets.ts';
import type { RoleName } from './protocol.ts';

/** 組織の状態の folder の中の、書く前の控えの folder（adopt のたびに 時刻の folder を作り、config.jsonc と infra-good.jsonc を写す）。 */
export const ORG_HISTORY = 'infra-history';

/** 組織の守りの file の在り処。 */
export interface OrgFiles {
  /** 組織の project の folder。 */
  org: string
  /** 組織の設定の file。 */
  config: string
  good: string
  changes: string
  history: string
}

/** 組織の守りの file（組織の守りを重ねて読んでいれば、その組織の物。無ければ project 自身を組織とみなす 1 班の形）。 */
export function orgFiles(ctx: Pick<Context, 'config' | 'project' | 'state'>): OrgFiles {
  const org = ctx.config.orgInfra?.project ?? ctx.project;
  return { org, config: rolesConfigFile(org), good: join(ctx.state.dir, ORG_GOOD), changes: join(ctx.state.dir, ORG_CHANGES), history: join(ctx.state.dir, ORG_HISTORY) };
}

/** CEO の terminal か（roster が起こしていない session: 名簿の Key も役も無い）。 */
const ceoTerminal = (env: NodeJS.ProcessEnv): boolean => selfOf(env).key === undefined && selfOf(env).roleText === undefined;

/** 組織の守りの持ち主の DevOps Engineer メンバーか（打った project の folder の名が、組織の folder の名と等しい）。 */
export const isOrgOwnerDevops = (env: NodeJS.ProcessEnv, project: string, org: string): boolean =>
  roleOf(env) === 'devops-engineer' && basename(project) === basename(org);

/** adopt を打てるか: 持ち主の DevOps Engineer メンバー。組織の無い 1 班の形（組織 = project）では、CEO の terminal も。打てなければ訳。 */
function refuseAdopt(ctx: Pick<Context, 'env' | 'project'>, files: OrgFiles): string | undefined {
  if (isOrgOwnerDevops(ctx.env, ctx.project, files.org)) return undefined;
  if (files.org === ctx.project && ceoTerminal(ctx.env)) return undefined;
  return `roster infra adopt を打てるのは、組織の守りの持ち主（${basename(files.org)}）の DevOps Engineer メンバーだけです${files.org === ctx.project ? '（組織の無い 1 班の形では、CEO の terminal も）' : ''}。守りを足したい時は、roster infra diff の出力を添えて roster ask tpm で頼んでください（TPM メンバーが roster ask director で持ち主の DevOps に回します）`;
}

/** 守りの宣言の 1 つの元（取り込む repo の設定）。 */
export interface DeclSource {
  /** 呼び名（folder の path か owner/repo）。 */
  label: string
  config: FileConfig
  /** 読んだ commit（読めなければ undefined）。 */
  commit?: string
  /** GitHub の repo（owner/repo。読めなければ undefined）。version.repo に書く。 */
  github?: string
}

/** git の remote の URL から owner/repo を取る（GitHub の形でなければ undefined）。 */
export function githubOf(url: string): string | undefined {
  const m = /github\.com[:/]([^/\s]+\/[^/\s]+?)(?:\.git)?\/?$/.exec(url.trim());
  return m?.[1] !== undefined && GITHUB_REPO.test(m[1]) ? m[1] : undefined;
}

/**
 * 取り込みの元を読む。folder（clone の本体の checkout）ならその設定、owner/repo なら GitHub の既定の branch の設定（gh api）。
 * 設定が無い・読めなければ TpmError。
 */
export function readDeclSource(ctx: Pick<Context, 'exec' | 'project'>, from: string): DeclSource {
  const dir = isAbsolute(from) ? from : resolve(ctx.project, from);
  if (existsSync(dir) && statSync(dir).isDirectory()) {
    const file = rolesConfigFile(dir);
    if (!existsSync(file)) throw new TpmError(`取り込みの元 ${dir} に設定の file（${file}）がありません`);
    const commit = ctx.exec('git', ['-C', dir, 'rev-parse', 'HEAD']);
    const remote = ctx.exec('git', ['-C', dir, 'remote', 'get-url', 'origin']);
    const github = remote.status === 0 ? githubOf(remote.stdout) : undefined;
    return { label: realpathSync(dir), config: readRolesConfig(file), ...(commit.status === 0 ? { commit: commit.stdout.trim() } : {}), ...(github === undefined ? {} : { github }) };
  }
  if (!GITHUB_REPO.test(from)) throw new TpmError(`取り込みの元 ${from} は、在る folder（clone の本体の checkout）か、GitHub の owner/repo にしてください`);
  const body = ctx.exec('gh', ['api', `repos/${from}/contents/.claude/roles/config.jsonc`, '--jq', '.content']);
  if (body.status !== 0) throw new TpmError(`GitHub の ${from} の .claude/roles/config.jsonc を読めません: ${body.stderr.trim().split('\n')[0] ?? ''}`);
  const sha = ctx.exec('gh', ['api', `repos/${from}/commits/HEAD`, '--jq', '.sha']);
  // 読んだ字は一時の folder の設定として読む（headersHelper の path は、その folder の中に解く。守りの deny・protect だけを使う）。
  const tmp = mkdtempSync(join(tmpdir(), 'roster-adopt-'));
  try {
    const file = rolesConfigFile(tmp);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, Buffer.from(body.stdout.replaceAll(/\s/g, ''), 'base64').toString('utf8'));
    return { label: from, config: readRolesConfig(file), ...(sha.status === 0 ? { commit: sha.stdout.trim() } : {}), github: from };
  }
  finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

/** 環境の宣言の、設定の file に書く形（読んだ欄の名のまま。version は github を repo の欄に戻し、folder の repo は書かない）。 */
function declOf(env: InfraEnv): Record<string, unknown> {
  const out: Record<string, unknown> = { ...env };
  delete out.from;
  delete out.ownerIgnored;
  delete out.version;
  const { version } = env;
  if (version !== undefined) out.version = { container: version.container, docs: version.docs, ...(version.github === undefined ? {} : { repo: version.github }) };
  return out;
}

const strictest = (a: Guard, b: Guard): Guard => GUARDS.indexOf(a) >= GUARDS.indexOf(b) ? a : b;
const RUN_FIELDS = ['start', 'healthz', 'healthzSeconds', 'ready', 'version'] as const;

/** 1 つの環境の取り込み: 今の組織の宣言（無ければ undefined）に、元の宣言を足す（remove なら元の守りの欄に揃える）。替わった項の字も返す。 */
function adoptEnv(org: InfraEnv | undefined, src: InfraEnv, remove: boolean, github: string | undefined): { env: InfraEnv, added: string[], removed: string[] } {
  const match = remove ? [...src.match] : [...new Set([...org?.match ?? [], ...src.match])];
  const guard = remove || org === undefined ? src.guard : strictest(org.guard, src.guard);
  const owner = org?.owner ?? src.owner;
  const env: InfraEnv = { guard, match, ...(owner === undefined ? {} : { owner }) };
  // 運びの欄は、元が書いていれば元の物（版の比べの repo は元の GitHub の repo）、無ければ組織の物を残す。
  for (const field of RUN_FIELDS) {
    const value = src[field] ?? org?.[field];
    if (value !== undefined) Object.assign(env, { [field]: value });
  }
  if (src.version !== undefined && src.version.github === undefined && github !== undefined) env.version = { ...src.version, github };
  const added = [
    ...match.filter(m => !(org?.match ?? []).includes(m)).map(m => `match ${JSON.stringify(m)}`),
    ...(org !== undefined && guard !== org.guard ? [`guard ${org.guard} → ${guard}`] : []),
  ];
  const removed = (org?.match ?? []).filter(m => !match.includes(m)).map(m => `match ${JSON.stringify(m)}`);
  return { env, added, removed };
}

/** 取り込みの答え。 */
export interface AdoptOptions {
  from: string
  note: string
  all?: boolean
  remove?: boolean
  /** 取り込む mcp の守りの名。 */
  mcp?: string[]
}

/** 時刻を file の名にする（: を - に）。 */
const stamp = (now: Date): string => now.toISOString().replaceAll(':', '-');

/** 一時の file に書いてから名を替える（並べて動く guard に書きかけを読ませない）。 */
function writeAtomic(file: string, text: string): void {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = join(dirname(file), `.${basename(file)}.${process.pid}.tmp`);
  writeFileSync(tmp, text);
  renameSync(tmp, file);
}

/**
 * roster infra adopt: 元の repo の宣言を、組織の設定に取り込む。書く前に、組織の設定と控えを infra-history/ の時刻の folder に写し、
 * 組織の設定（控えより減っていれば、控えの守りの欄を戻した上に）へ取り込み、控えを書いた後の守りに替え、記録に 1 行残す。
 * --remove が無ければ守りは足すだけ（項は足し、手続きは厳しい方）。--remove は元の守りの欄に揃える（元に無い環境は消す）。
 */
export function infraAdopt(ctx: Context, names: string[], options: AdoptOptions): string[] {
  const files = orgFiles(ctx);
  const refused = refuseAdopt(ctx, files);
  if (refused !== undefined) throw new TpmError(refused);
  if (options.note.trim() === '') throw new TpmError('--note に取り込む訳を書いてください（--remove なら、減らすと決めた Director の言葉。組織の無い 1 班の形では CEO の言葉）');
  if (!options.all && names.length === 0 && (options.mcp ?? []).length === 0) throw new TpmError('取り込む環境の名か --mcp <名>、または --all を書いてください');
  const source = readDeclSource(ctx, options.from);
  const envNames = options.all ? Object.keys(source.config.infra) : names;
  const srcMcp = mcpGuardRaw(source.config);
  const mcpNames = options.all ? Object.keys(srcMcp) : options.mcp ?? [];
  const missing = [...envNames.filter(n => source.config.infra[n] === undefined && !options.remove), ...mcpNames.filter(n => srcMcp[n] === undefined && !options.remove)];
  if (missing.length > 0) throw new TpmError(`取り込みの元（${source.label}）に宣言がありません: ${missing.join('・')}（元に無い名を組織から消すなら --remove）`);
  const text = existsSync(files.config) ? readFileSync(files.config, 'utf8') : '';
  const before = readRolesConfig(files.config);
  // 効いている守り: 控えの守りの欄を、今の組織の設定に戻してから取り込む（手で減らした分を、書く時に戻す）。
  const good = goodConfig(files);
  const now = ctx.now();
  const infraEdits: Record<string, unknown> = {};
  const detail: string[] = [];
  for (const [name, g] of Object.entries(good?.infra ?? {})) {
    const cur = before.infra[name];
    const restored: InfraEnv = cur === undefined ? { ...g } : { ...cur, match: [...new Set([...g.match, ...cur.match])], guard: strictest(g.guard, cur.guard), ...(g.owner === undefined ? {} : { owner: g.owner }) };
    if (JSON.stringify(declOf(restored)) !== JSON.stringify(cur === undefined ? undefined : declOf(cur))) {
      infraEdits[name] = declOf(restored);
      detail.push(`${name}: 手で減らされた守りを控えから戻した`);
    }
  }
  const effective = (name: string): InfraEnv | undefined => {
    const edited = infraEdits[name];
    return edited === undefined ? before.infra[name] : readInfraDecl(name, edited);
  };
  for (const name of envNames) {
    const src = source.config.infra[name];
    if (src === undefined) {
      if (effective(name) !== undefined) {
        infraEdits[name] = null;
        detail.push(`${name}: 環境の宣言を消した`);
      }
      continue;
    }
    const { env, added, removed } = adoptEnv(effective(name), src, options.remove === true, source.github);
    infraEdits[name] = declOf(env);
    detail.push(`${name}: ${[...added.map(a => `+${a}`), ...removed.map(r => `-${r}`)].join(' ') || '守りの欄は同じ（運びの欄を写した）'}`);
  }
  const mcpEdits: Record<string, unknown> = {};
  const orgMcp = mcpGuardRaw(before);
  const rawMcp = (existsSync(files.config) ? rawConfig(files.config).mcp ?? {} : {}) as Record<string, unknown>;
  const goodMcp = good === undefined ? {} : mcpGuardRaw(good);
  for (const [name, g] of Object.entries(goodMcp)) {
    const cur = orgMcp[name];
    if (g.deny.some(t => !(cur?.deny ?? []).includes(t)) || (g.protect ?? []).some(p => !(cur?.protect ?? []).includes(p))) {
      mcpEdits[name] = mergedMcp(rawMcp, name, g, false);
      detail.push(`mcp.${name}: 手で減らされた守りを控えから戻した`);
    }
  }
  for (const name of mcpNames) {
    const src = srcMcp[name];
    if (src === undefined) {
      if (orgMcp[name] !== undefined) {
        mcpEdits[name] = null;
        detail.push(`mcp.${name}: 守りを消した`);
      }
      continue;
    }
    mcpEdits[name] = mergedMcp(rawMcp, name, src, options.remove === true, mcpEdits[name]);
    detail.push(`mcp.${name}: deny ${src.deny.join('・') || '無し'}・protect ${(src.protect ?? []).join('・') || '無し'}`);
  }
  const next = replaceNamed(text, { ...(Object.keys(infraEdits).length === 0 ? {} : { infra: infraEdits }), ...(Object.keys(mcpEdits).length === 0 ? {} : { mcp: mcpEdits }) });
  // 書いた後の設定を確かめる: 読めて、組織の folder の設定として合わせられ、ほかの欄が替わらず、--remove が無ければ守りが減らない。
  const tmp = join(dirname(files.config), `.${basename(files.config)}.roster-${process.pid}.tmp`);
  mkdirSync(dirname(files.config), { recursive: true });
  writeFileSync(tmp, next);
  let after: FileConfig;
  try {
    after = readRolesConfig(tmp);
    composeRolesConfig(files.org, tmp);
    const changed = otherFieldChanged(text, next);
    if (changed !== undefined) throw new TpmError(`書くと組織の設定のほかの欄が替わる（${changed}）ので、書きません`);
    if (!options.remove) {
      const lost = lostGuards(before, after);
      if (lost !== undefined) throw new TpmError(`--remove の無い取り込みで、守りが減る（${lost}）ので、書きません`);
    }
  }
  catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
  // 書く前の控え: 組織の設定の字と控えを、そのまま写す（戻す時は CEO の terminal で 2 つとも戻す）。
  const history = stamp(now);
  const historyDir = join(files.history, history);
  mkdirSync(historyDir, { recursive: true });
  writeFileSync(join(historyDir, 'config.jsonc'), text);
  if (existsSync(files.good)) writeFileSync(join(historyDir, ORG_GOOD), readFileSync(files.good, 'utf8'));
  renameSync(tmp, existsSync(files.config) ? realpathSync(files.config) : files.config);
  const raw = rawConfig(files.config);
  const mcp = mcpGuardRaw(after);
  writeAtomic(files.good, `${JSON.stringify({ org: files.org, at: now.toISOString(), ...(raw.infra === undefined ? {} : { infra: raw.infra }), ...(Object.keys(mcp).length === 0 ? {} : { mcp }) }, null, 2)}\n`);
  const row: InfraChange = { at: now.toISOString(), ...actor(ctx.env), kind: 'adopt', org: files.org, detail, from: source.label, ...(source.commit === undefined ? {} : { commit: source.commit }), note: options.note, history };
  ctx.state.append(ORG_CHANGES, row);
  return [
    `取り込んだ（${options.remove ? '--remove: 元の守りに揃えた' : '足すだけ'}）: ${files.config}`,
    `  元: ${source.label}${source.commit === undefined ? '' : `（${source.commit.slice(0, 12)}）`}`,
    ...detail.map(d => `  ${d}`),
    `  書く前の控え: ${historyDir}`,
    `  戻す: CEO が Claude Code の外の terminal で、${join(historyDir, 'config.jsonc')} を ${files.config} へ、${join(historyDir, ORG_GOOD)} を ${files.good} へ写す（2 つとも）`,
  ];
}

/** 控えを、守りの宣言の設定として読む（無ければ undefined）。 */
function goodConfig(files: OrgFiles): FileConfig | undefined {
  if (!existsSync(files.good)) return undefined;
  const raw = rawConfig(files.good);
  return readDeclarations({ infra: raw.infra, mcp: raw.mcp }, files.good);
}

/** 守りの宣言（infra と mcp）だけを読む。 */
function readDeclarations(raw: { infra?: unknown, mcp?: unknown }, label: string): FileConfig {
  const dir = mkdtempSync(join(tmpdir(), 'roster-decl-'));
  try {
    const file = rolesConfigFile(dir);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ ...(raw.infra === undefined ? {} : { infra: raw.infra }), ...(raw.mcp === undefined ? {} : { mcp: raw.mcp }) }));
    return readRolesConfig(file);
  }
  catch (e) {
    throw new TpmError(`${label} の守りの宣言を読めません: ${(e as Error).message}`);
  }
  finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** 環境 1 つの書く形を読み直す。 */
const readInfraDecl = (name: string, decl: unknown): InfraEnv | undefined => readDeclarations({ infra: { [name]: decl } }, `infra.${name}`).infra[name];

/** 組織の mcp の項に、守り（deny・protect）を足した書く形（渡す server ならその欄に足し、url などは残す。無ければ守りだけの項）。remove なら守りを g に揃える。 */
function mergedMcp(rawMcp: Record<string, unknown>, name: string, g: { deny: string[], protect?: string[] }, remove: boolean, already?: unknown): Record<string, unknown> {
  const entry = already ?? rawMcp[name];
  const raw = typeof entry === 'object' && entry !== null && !Array.isArray(entry) ? entry as Record<string, unknown> : undefined;
  const deny = remove ? g.deny : [...new Set([...(raw?.deny as string[] | undefined) ?? [], ...g.deny])];
  const protect = remove ? g.protect ?? [] : [...new Set([...(raw?.protect as string[] | undefined) ?? [], ...g.protect ?? []])];
  return { ...raw, deny, ...(protect.length === 0 ? {} : { protect }) };
}

/** infra と mcp のほかの一番外の欄が替わったか（替わった欄の名）。 */
function otherFieldChanged(before: string, after: string): string | undefined {
  const a = before.trim() === '' ? {} : rawObject(before);
  const b = rawObject(after);
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (key === 'infra' || key === 'mcp') continue;
    if (JSON.stringify(a[key]) !== JSON.stringify(b[key])) return key;
  }
  return undefined;
}

const rawObject = (text: string): Record<string, unknown> => {
  const dir = mkdtempSync(join(tmpdir(), 'roster-raw-'));
  try {
    const file = join(dir, 'c.jsonc');
    writeFileSync(file, text);
    return rawConfig(file);
  }
  finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

/** before の守り（項・手続き・持ち主・mcp の deny・protect）のうち、after で減った物の字（無ければ undefined）。 */
function lostGuards(before: FileConfig, after: FileConfig): string | undefined {
  for (const [name, b] of Object.entries(before.infra)) {
    const a = after.infra[name];
    if (a === undefined) return `${name} の宣言`;
    const gone = b.match.find(m => !a.match.includes(m));
    if (gone !== undefined) return `${name} の match ${gone}`;
    if (GUARDS.indexOf(a.guard) < GUARDS.indexOf(b.guard)) return `${name} の手続き`;
    if (b.owner !== undefined && a.owner !== b.owner) return `${name} の持ち主`;
  }
  const bm = mcpGuardRaw(before);
  const am = mcpGuardRaw(after);
  for (const [name, g] of Object.entries(bm)) {
    if (g.deny.some(t => !(am[name]?.deny ?? []).includes(t)) || (g.protect ?? []).some(p => !(am[name]?.protect ?? []).includes(p))) return `mcp.${name} の守り`;
  }
  return undefined;
}

/**
 * roster infra diff: 班の集めた設定（project の folder 自身と、集めた folder の repo）の宣言のうち、組織の守り（控えと今の組織の設定を合わせた物）に足りない物。
 * 組織に無い環境・組織に無い match の項・組織より厳しい手続き・組織に無い mcp の deny・protect を、宣言した設定ごとに出す。
 */
export function infraDiff(ctx: Pick<Context, 'config' | 'project' | 'state'>): string[] {
  const layer = ctx.config.orgInfra === undefined ? { infra: {}, mcp: {} } : layerInfra(ctx);
  const orgInfra = layer.infra;
  const orgMcp = layer.mcp;
  const lines: string[] = [];
  let count = 0;
  for (const s of ctx.config.sources) {
    const out: string[] = [];
    for (const [name, env] of Object.entries(s.config.infra)) {
      const o = orgInfra[name];
      if (o === undefined) {
        out.push(`  ${name}: 組織に宣言が無い（match ${env.match.length} 項・${env.guard}）`);
        count += env.match.length;
        continue;
      }
      const gone = env.match.filter(m => !o.match.includes(m));
      if (gone.length > 0) out.push(`  ${name}: 組織に無い match ${gone.length} 項: ${gone.map(m => JSON.stringify(m)).join(' ')}`);
      count += gone.length;
      if (GUARDS.indexOf(env.guard) > GUARDS.indexOf(o.guard)) {
        out.push(`  ${name}: 手続きが組織（${o.guard}）より厳しい: ${env.guard}`);
        count++;
      }
    }
    for (const [name, g] of Object.entries(mcpGuardRaw(s.config))) {
      const o = orgMcp[name];
      const deny = g.deny.filter(t => !(o?.deny ?? []).includes(t));
      const protect = (g.protect ?? []).filter(p => !(o?.protect ?? []).includes(p));
      if (deny.length > 0) out.push(`  mcp.${name}: 組織に無い deny: ${deny.join('・')}`);
      if (protect.length > 0) out.push(`  mcp.${name}: 組織に無い protect: ${protect.join('・')}`);
      count += deny.length + protect.length;
    }
    if (out.length > 0) lines.push(`${sourceLabel(s)}（${s.file}）`, ...out);
  }
  const files = orgFiles(ctx);
  return [
    count === 0 ? `組織の守り（${files.config}）に足りない宣言は無い` : `組織の守り（${files.config}）に足りない宣言: ${count} 件`,
    ...lines,
    ...(count === 0 ? [] : ['取り込むのは持ち主の DevOps Engineer メンバー: roster infra adopt <環境> --from <repo の folder か owner/repo> --note "<訳>"（頼む時は、この出力を添えて roster ask tpm）']),
  ];
}

/** 組織の層（控え・今の組織の設定）だけを合わせた infra と mcp の守り。 */
function layerInfra(ctx: Pick<Context, 'config' | 'project' | 'state'>): { infra: Record<string, InfraEnv>, mcp: Record<string, { deny: string[], protect?: string[] }> } {
  const infra: Record<string, InfraEnv> = {};
  const mcp: Record<string, { deny: string[], protect?: string[] }> = {};
  const files = orgFiles(ctx);
  const configs = [goodConfig(files), existsSync(files.config) ? safeRead(files.config) : undefined].filter((c): c is FileConfig => c !== undefined);
  for (const c of configs) {
    for (const [name, e] of Object.entries(c.infra)) {
      const had = infra[name];
      infra[name] = had === undefined ? e : { ...had, match: [...new Set([...had.match, ...e.match])], guard: strictest(had.guard, e.guard) };
    }
    for (const [name, g] of Object.entries(mcpGuardRaw(c))) {
      const had = mcp[name];
      const protect = [...new Set([...had?.protect ?? [], ...g.protect ?? []])];
      mcp[name] = { deny: [...new Set([...had?.deny ?? [], ...g.deny])], ...(protect.length === 0 ? {} : { protect }) };
    }
  }
  return { infra, mcp };
}

function safeRead(file: string): FileConfig | undefined {
  try {
    return readRolesConfig(file);
  }
  catch {
    return undefined;
  }
}

/** roster infra diff --history（時刻）: 書く前の控え（infra-history/（時刻）/config.jsonc）と今の組織の設定の、守りの項の差。 */
export function infraHistoryDiff(ctx: Pick<Context, 'config' | 'project' | 'state'>, at: string): string[] {
  const files = orgFiles(ctx);
  const dir = join(files.history, at.replaceAll(':', '-'));
  const old = join(dir, 'config.jsonc');
  if (!existsSync(old)) throw new TpmError(`書く前の控え ${old} がありません（roster infra log の history の名を書く）`);
  const was = readDeclarations(rawConfig(old), old);
  const now = readRolesConfig(files.config);
  const lines: string[] = [];
  for (const name of new Set([...Object.keys(was.infra), ...Object.keys(now.infra)])) {
    const a = was.infra[name];
    const b = now.infra[name];
    if (a === undefined) lines.push(`  + ${name}（match ${b!.match.length} 項・${b!.guard}）`);
    else if (b === undefined) lines.push(`  - ${name}（match ${a.match.length} 項・${a.guard}）`);
    else {
      const plus = b.match.filter(m => !a.match.includes(m));
      const minus = a.match.filter(m => !b.match.includes(m));
      const guard = a.guard === b.guard ? [] : [`guard ${a.guard} → ${b.guard}`];
      if (plus.length + minus.length + guard.length > 0) lines.push(`  ${name}: ${[...plus.map(m => `+${JSON.stringify(m)}`), ...minus.map(m => `-${JSON.stringify(m)}`), ...guard].join(' ')}`);
    }
  }
  return [`${old} → ${files.config}`, ...(lines.length === 0 ? ['  守りの項の差は無い'] : lines)];
}

/** roster infra log（--since 時刻）: 組織の守りの変更の記録の行。 */
export function infraLog(ctx: Pick<Context, 'state'>, since?: string): string[] {
  const from = since === undefined ? undefined : Date.parse(since);
  if (from !== undefined && Number.isNaN(from)) throw new TpmError(`--since の ${since} を時刻として読めません（ISO 8601 で書く）`);
  const rows = ctx.state.lines<InfraChange>(ORG_CHANGES).filter(r => from === undefined || Date.parse(r.at) >= from);
  if (rows.length === 0) return ['組織の守りの変更の記録は無い'];
  return rows.flatMap(r => [
    `${r.at}  ${r.kind}  ${r.by}（${r.role}）${r.from === undefined ? '' : `  元: ${r.from}${r.commit === undefined ? '' : `@${r.commit.slice(0, 12)}`}`}${r.history === undefined ? '' : `  書く前の控え: ${r.history}`}`,
    ...(r.note === undefined ? [] : [`  訳: ${r.note}`]),
    ...r.detail.map(d => `  ${d}`),
  ]);
}

/** guard が書き込み・消しを止める組織の守りの file（組織の設定・控え・記録と、書く前の控えの folder）。 */
export const guardedOrgPaths = (files: OrgFiles): { files: string[], dirs: string[] } => ({ files: [files.config, files.good, files.changes], dirs: [files.history] });

/** permissions.deny に足す、組織の守りの file への Edit・Write（持ち主の DevOps Engineer メンバーには付けない）。 */
export function orgFileDenies(ctx: Pick<Context, 'config' | 'project' | 'state'>, role: RoleName | undefined): string[] {
  const files = orgFiles(ctx);
  if (ctx.config.orgInfra === undefined || (role === 'devops-engineer' && basename(ctx.project) === basename(files.org))) return [];
  const rule = (p: string): string => `/${p}`;
  const { files: paths, dirs } = guardedOrgPaths(files);
  return [...paths.flatMap(p => [`Edit(${rule(p)})`, `Write(${rule(p)})`]), ...dirs.flatMap(d => [`Edit(${rule(d)}/**)`, `Write(${rule(d)}/**)`])];
}

/** 書く・消す・移す命令（的の語を書き込み・消しとみなす）。 */
const WRITERS = new Set(['rm', 'unlink', 'rmdir', 'mv', 'cp', 'tee', 'truncate', 'install', 'ln', 'shred', 'chmod', 'touch']);

/** 語を path として読む（~/ は home、相対は cwd から）。変数・置き換え・glob を含む語は読まない。 */
function pathOf(word: string, cwd: string): string | undefined {
  if (word === '' || word.startsWith('-') || /[$`*?[\]{}]/.test(word)) return undefined;
  const expanded = word === '~' ? homedir() : word.startsWith('~/') ? join(homedir(), word.slice(2)) : word;
  return normalize(isAbsolute(expanded) ? expanded : resolve(cwd, expanded));
}

/** a が b そのものか、b を含む folder か。 */
const coversPath = (a: string, b: string): boolean => a === b || b.startsWith(a.endsWith(sep) ? a : `${a}${sep}`);

/**
 * 命令が、組織の守りの file を書く・消す・移すか（当たった path。無ければ undefined）。字で見るので、包んだ命令は止めきれない（うっかりの守り）。
 * 書き出し（redirect）・tee・sed -i・cp の先などは file そのもの（と書く前の控えの folder の中）に、rm・mv・rmdir などは、それらを含む folder にも当てる。
 */
export function touchesOrgFiles(command: string, cwd: string, files: OrgFiles): string | undefined {
  const { files: paths, dirs } = guardedOrgPaths(files);
  const real = (p: string): string => {
    try {
      return realpathSync(p);
    }
    catch {
      return p;
    }
  };
  const fileTargets = paths.map(real);
  const dirTargets = dirs.map(real);
  const targets = [...fileTargets, ...dirTargets];
  // 書く命令の的: file そのものか、書く前の控えの folder の中。
  const exact = (p: string): string | undefined => {
    const r = real(p);
    return fileTargets.find(t => t === r) ?? dirTargets.find(d => coversPath(d, r));
  };
  const scanned = scanCommand(command);
  for (const w of scanned.writes) {
    const p = pathOf(w, cwd);
    const hit = p === undefined ? undefined : exact(p);
    if (hit !== undefined) return hit;
  }
  for (const words of splitCommands(command)) {
    const [name, ...args] = words;
    if (name === undefined) continue;
    const sedInPlace = name === 'sed' && args.some(a => a === '--in-place' || /^-[a-zA-Z]*i/.test(a));
    if (!WRITERS.has(name) && !sedInPlace && name !== 'dd') continue;
    const words2 = name === 'dd' ? args.filter(a => a.startsWith('of=')).map(a => a.slice(3)) : args;
    for (const a of words2) {
      const p = pathOf(a, cwd);
      if (p === undefined) continue;
      const r = real(p);
      // 消す・移す命令は、守りの file を含む folder にも当てる。書く命令は file そのものと書く前の控えの folder の中。
      const removes = name === 'rm' || name === 'rmdir' || name === 'mv' || name === 'unlink' || name === 'shred';
      const hit = removes ? targets.find(t => coversPath(r, t) || coversPath(t, r)) : exact(p);
      if (hit !== undefined) return hit;
    }
  }
  return undefined;
}

/** 組織の守りの file を書く手を止める時の訳。 */
export const orgWriteReason = (hit: string, files: OrgFiles): string =>
  `組織の守りの file（${hit}）は、roster infra adopt だけで書きます（書く前の控えと記録を残すため。local-13）。守りを足したい時は、roster infra diff の出力を添えて roster ask tpm で頼んでください。直すのは持ち主（${basename(files.org)}）の DevOps Engineer メンバーか、CEO が Claude Code の外の terminal で。`;
