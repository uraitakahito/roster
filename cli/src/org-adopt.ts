// 組織の守りを書く道（local-13 の段 2）: roster infra diff・adopt・log と、組織の設定・控え・記録への書き込みの守り。
// 組織の設定は git の repo の外にあるので、書く道を adopt 1 つにし、書くたびに書く前の控え（infra-history/）と記録の行（infra-changes.jsonl）を残す。
// 守りを減らすのは adopt --remove だけ（--note に訳を書く）。手で減らしても、org-infra.ts の控えが守る。
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, normalize, resolve, sep } from 'node:path';
import { composeRolesConfig, GITHUB_REPO, GUARDS, rawConfig, readRolesConfig, rolesConfigFile, sourceLabel, type FileConfig, type Guard, type InfraEnv, type RolesConfig } from './config.ts';
import type { Context } from './context.ts';
import { actor } from './evidence.ts';
import { guardOnly } from './mcp.ts';
import { replaceNamed } from './jsonc-edit.ts';
import { guardGaps, mcpGuardRaw, ORG_CHANGES, ORG_GOOD, type InfraChange } from './org-infra.ts';
import { orgStateDir } from './org.ts';
import { roleOf, selfOf } from './self.ts';
import { scanCommand, splitCommands } from './shell.ts';
import { SETUP_INFRA } from './shared-config.ts';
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

/**
 * 組織の守りの file（組織の守りを重ねて読んでいれば、その組織の物）。重ねていなければ、状態の folder が project の物の時だけ、project 自身を組織とみなす（1 班の形）。
 * 組織の形で控えがまだ無い間（状態の folder が組織の物）は、組織を決められないので undefined（review-9 の指摘 3。開く側に倒さない）。
 */
export function orgFiles(ctx: Pick<Context, 'config' | 'project' | 'state' | 'env'>): OrgFiles | undefined {
  const org = ctx.config.orgInfra?.project ?? (basename(ctx.state.dir) === basename(orgStateDir(ctx.project, { ...ctx.env, ROSTER_STATE: undefined })) ? ctx.project : undefined);
  if (org === undefined) return undefined;
  return { org, config: rolesConfigFile(org), good: join(ctx.state.dir, ORG_GOOD), changes: join(ctx.state.dir, ORG_CHANGES), history: join(ctx.state.dir, ORG_HISTORY) };
}

/** orgFiles が組織を決められない時に止める。 */
function requireOrgFiles(ctx: Pick<Context, 'config' | 'project' | 'state' | 'env'>): OrgFiles {
  const files = orgFiles(ctx);
  if (files === undefined) throw new TpmError(`組織の守りの控えがまだ無いので、組織を決められません（状態の folder ${ctx.state.dir} は、この project ${ctx.project} の物でない）。先に何か roster の命令（roster infra list など）を打って控えを作ってから、打ち直してください`);
  return files;
}

/** HUMAN の terminal か（roster が起こしていない session: 名簿の Key も役も無い）。 */
const ceoTerminal = (env: NodeJS.ProcessEnv): boolean => selfOf(env).key === undefined && selfOf(env).roleText === undefined;

/** 組織の守りの持ち主の DevOps Engineer メンバーか（打った project の folder が、組織の folder そのもの。名だけで比べない。review-9 の提案 9）。 */
export const isOrgOwnerDevops = (env: NodeJS.ProcessEnv, project: string, org: string): boolean =>
  roleOf(env) === 'devops-engineer' && realOf(project) === realOf(org);

/** adopt を打てるか: 持ち主の DevOps Engineer メンバー。組織の無い 1 班の形（組織 = project）では、HUMAN の terminal も。打てなければ訳。 */
function refuseAdopt(ctx: Pick<Context, 'env' | 'project'>, files: OrgFiles): string | undefined {
  if (isOrgOwnerDevops(ctx.env, ctx.project, files.org)) return undefined;
  if (files.org === ctx.project && ceoTerminal(ctx.env)) return undefined;
  return `roster infra adopt を打てるのは、組織の守りの持ち主（${basename(files.org)}）の DevOps Engineer メンバーだけです${files.org === ctx.project ? '（組織の無い 1 班の形では、HUMAN の terminal も）' : ''}。守りを足したい時は、roster infra diff の出力を添えて roster ask tpm で頼んでください（TPM メンバーが roster ask director で持ち主の DevOps に回します）`;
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
    // 読むのは作業の木の file なので、commit していない変更があれば、記録の commit と合わないと添える（review-9 の提案 10）。
    const dirty = ctx.exec('git', ['-C', dir, 'status', '--porcelain', '--', '.claude/roles/config.jsonc']);
    const unclean = dirty.status === 0 && dirty.stdout.trim() !== '';
    const remote = ctx.exec('git', ['-C', dir, 'remote', 'get-url', 'origin']);
    const github = remote.status === 0 ? githubOf(remote.stdout) : undefined;
    return { label: realpathSync(dir), config: readRolesConfig(file), ...(commit.status === 0 ? { commit: `${commit.stdout.trim()}${unclean ? '（commit していない変更あり）' : ''}` } : {}), ...(github === undefined ? {} : { github }) };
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
function adoptEnv(org: InfraEnv | undefined, src: InfraEnv, remove: boolean, github: string | undefined, guardsOnly = false): { env: InfraEnv, added: string[], removed: string[], runCopied: string[] } {
  const match = remove ? [...src.match] : [...new Set([...org?.match ?? [], ...src.match])];
  const guard = remove || org === undefined ? src.guard : strictest(org.guard, src.guard);
  const owner = org?.owner ?? src.owner;
  const env: InfraEnv = { guard, match, ...(owner === undefined ? {} : { owner }) };
  // 運びの欄は組で写す: 元が start を書いていれば、運びの欄は全て元の物（バージョンの比べの repo は元の GitHub の repo）、無ければ全て組織の物
  // （version.container と ready の名は start の名を指すので、欄ごとに混ぜない。review-9 の提案 7）。
  // guardsOnly（roster setup の clone の守りの書き込み。local-27）は、運びの欄を元から写さず、組織の物のまま（無ければ書かない）。
  const run = !guardsOnly && src.start !== undefined ? src : org;
  for (const field of RUN_FIELDS) {
    const value = run?.[field];
    if (value !== undefined) Object.assign(env, { [field]: value });
  }
  if (!guardsOnly && src.version !== undefined && src.version.github === undefined && github !== undefined) env.version = { ...src.version, github };
  const added = [
    ...match.filter(m => !(org?.match ?? []).includes(m)).map(m => `match ${JSON.stringify(m)}`),
    ...(org !== undefined && guard !== org.guard ? [`guard ${org.guard} → ${guard}`] : []),
    ...(org?.owner === undefined && owner !== undefined ? [`owner ${owner}（元の宣言から写した）`] : []),
  ];
  const removed = (org?.match ?? []).filter(m => !match.includes(m)).map(m => `match ${JSON.stringify(m)}`);
  // 運びの欄が替わったか（書く形で比べる。替わらない時に「写した」と出さない。local-13 の段 3 の数えの食い違い）。
  const was = org === undefined ? {} : declOf(org);
  const now = declOf(env);
  return { env, added, removed, runCopied: RUN_FIELDS.filter(f => JSON.stringify(was[f]) !== JSON.stringify(now[f])) };
}

/** 取り込みの答え。 */
export interface AdoptOptions {
  from: string
  note: string
  all?: boolean
  remove?: boolean
  /** 取り込む mcp の守りの名。 */
  mcp?: string[]
  /** 守りの欄（guard・match・owner と mcp の deny・protect）だけを足し、運びの欄（start・healthz・ready・version）は替えない（roster setup。local-27）。 */
  guardsOnly?: boolean
}

/** 時刻を file の名にする（: を - に）。 */
const stamp = (now: Date): string => now.toISOString().replaceAll(':', '-');

/**
 * 書く前の控えの時刻の folder を root の下に作り、その名を返す。同じ ms に続けて書いても（roster setup は clone ごとに書く）
 * 前の控えを上書きしないよう、在れば連番を足す（local-27 の review-7 の提案 1）。
 */
export function makeHistoryDir(root: string, now: Date): string {
  mkdirSync(root, { recursive: true });
  let history = stamp(now);
  for (let n = 2; ; n++) {
    try {
      mkdirSync(join(root, history));
      return history;
    }
    catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
      history = `${stamp(now)}-${n}`;
    }
  }
}

/** 一時の file に書いてから名を替える（並べて動く guard に書きかけを読ませない）。 */
export function writeAtomic(file: string, text: string): void {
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
  const files = requireOrgFiles(ctx);
  const refused = refuseAdopt(ctx, files);
  if (refused !== undefined) throw new TpmError(refused);
  if (options.note.trim() === '') throw new TpmError('--note に取り込む訳を書いてください（--remove なら、減らすと決めた Director の言葉。組織の無い 1 班の形では HUMAN の言葉）');
  if (!options.all && names.length === 0 && (options.mcp ?? []).length === 0) throw new TpmError('取り込む環境の名か --mcp <名>、または --all を書いてください');
  return adoptFrom(ctx, files, readDeclSource(ctx, options.from), names, options);
}

/**
 * 取り込みの本体（打てる者の確かめは呼ぶ側。infraAdopt と roster setup の基盤の宣言の書き込み）: 控えの守りを戻し、元の宣言を足し、
 * 書いた後の設定を確かめてから、書く前の控え・組織の設定・控え・記録の行の順に書く。
 */
function adoptFrom(ctx: Context, files: OrgFiles, source: DeclSource, names: string[], options: Omit<AdoptOptions, 'from'>): string[] {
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
    const { env, added, removed, runCopied } = adoptEnv(effective(name), src, options.remove === true, source.github, options.guardsOnly === true);
    infraEdits[name] = declOf(env);
    const guards = [...added.map(a => `+${a}`), ...removed.map(r => `-${r}`)].join(' ');
    detail.push(`${name}: ${guards === '' ? '守りの欄は同じ' : guards}${runCopied.length === 0 ? '' : `（運びの欄 ${runCopied.join('・')} を写した）`}`);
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
      if (orgMcp[name] === undefined) continue;
      // 渡す server の項（url・headersHelper・command のどれかを持つ。stdio の server も）は、守りの欄だけを空にし、項は残す（server の宣言ごと消さない。review-9 の指摘 4・AI-136 の review-6 の指摘 3）。
      const entry = rawMcp[name] as Record<string, unknown> | undefined;
      if (entry !== undefined && !guardOnly(entry)) {
        mcpEdits[name] = { ...Object.fromEntries(Object.entries(entry).filter(([k]) => k !== 'protect')), deny: [] };
        detail.push(`mcp.${name}: 渡す server の守り（deny・protect）を消した`);
      }
      else {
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
  // 書く前の控え: 組織の設定の字と控えを、そのまま写す（戻す時は HUMAN の terminal で 2 つとも戻す）。
  const history = makeHistoryDir(files.history, now);
  const historyDir = join(files.history, history);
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
    `  戻す: HUMAN が Claude Code の外の terminal で、${join(historyDir, 'config.jsonc')} を ${files.config} へ、${join(historyDir, ORG_GOOD)} を ${files.good} へ写す（2 つとも）`,
  ];
}

/** roster setup が組織の設定に書く、基盤の container の守りの宣言の同梱の file（roster の repo の設定に無い物。local-13 の段 4）。 */
export const sharedInfraFile = (root: string): string => join(root, 'cli', 'shared-infra.jsonc');

/**
 * setup が作る container（SETUP_INFRA。基盤とローカルの課題）の守りの宣言の元: roster の repo の設定のうち SETUP_INFRA の名と、同梱の file（cli/shared-infra.jsonc）を合わせた物。
 * どの名も、どちらか一方だけが宣言する（試験が見る）。
 */
export function sharedInfraSource(ctx: Pick<Context, 'exec' | 'root'>): DeclSource {
  const own = readRolesConfig(rolesConfigFile(ctx.root));
  const bundled = readRolesConfig(sharedInfraFile(ctx.root));
  const infra = Object.fromEntries((SETUP_INFRA as readonly string[]).flatMap((name) => {
    const env = own.infra[name] ?? bundled.infra[name];
    return env === undefined ? [] : [[name, env]];
  }));
  const commit = ctx.exec('git', ['-C', ctx.root, 'rev-parse', 'HEAD']);
  return { label: `roster の同梱の宣言（${rolesConfigFile(ctx.root)} と ${sharedInfraFile(ctx.root)}）`, config: { ...bundled, infra, mcp: {} }, ...(commit.status === 0 ? { commit: commit.stdout.trim() } : {}) };
}

/** 組織の設定に無い基盤の container の守りの宣言（roster setup が書く名）。組織を決められなければ undefined。 */
export function missingSharedInfra(ctx: Pick<Context, 'config' | 'project' | 'state' | 'env'>): { files: OrgFiles, names: string[] } | undefined {
  const files = orgFiles(ctx);
  if (files === undefined) return undefined;
  const declared = existsSync(files.config) ? readRolesConfig(files.config).infra : {};
  return { files, names: SETUP_INFRA.filter(name => declared[name] === undefined) };
}

/**
 * roster setup（HUMAN の terminal。打てる者は setup が確かめる）が、組織の設定に無い基盤の container の守りの宣言を、adopt と同じ道で書く
 * （足すだけ。記録の行と書く前の控えが残る。local-13 の段 4）。
 */
export function writeSharedInfra(ctx: Context, names: string[]): string[] {
  return adoptFrom(ctx, requireOrgFiles(ctx), sharedInfraSource(ctx), names, { note: 'roster setup: 組織の設定に無い基盤の container の守りの宣言を書いた（無い名だけ）' });
}

/** roster の repo が持つ画面の宣言の写し（cli/screen-infra.jsonc）の path（local-113）。 */
export const screenInfraFile = (root: string): string => join(root, 'cli', 'screen-infra.jsonc');

/**
 * 画面の宣言の元（local-113）: 同梱の file（cli/screen-infra.jsonc）。file が無ければ undefined（画面の行も重ねも出さない。roster の repo には必ず在り、試験が見る）。
 */
export function screenInfraSource(ctx: Pick<Context, 'exec' | 'root'>): DeclSource | undefined {
  const file = screenInfraFile(ctx.root);
  if (!existsSync(file)) return undefined;
  const bundled = readRolesConfig(file);
  const commit = ctx.exec('git', ['-C', ctx.root, 'rev-parse', 'HEAD']);
  return { label: `roster の同梱の画面の宣言（${file}）`, config: { ...bundled, mcp: {} }, ...(commit.status === 0 ? { commit: commit.stdout.trim() } : {}) };
}

/** 組織の設定を今の disk から読んだ infra（setup が同じ回で書いた後も、書いた物を読む）。無ければ空。 */
function diskOrgInfra(files: OrgFiles): Record<string, InfraEnv> {
  return existsSync(files.config) ? readRolesConfig(files.config).infra : {};
}

/**
 * 組織の設定に書く画面の名（roster setup の「宣言. 画面の宣言」の行。local-113）: 同梱の名のうち、組織の設定に無い名と、名は在るが start の無い名。
 * start の在る名は替えない（adoptEnv は元の start で組織の運びの欄を上書きするので、ここで外す）。組織を決められなければ undefined。
 */
export function missingScreenInfra(ctx: Pick<Context, 'config' | 'project' | 'state' | 'env' | 'exec' | 'root'>): { files: OrgFiles, names: string[] } | undefined {
  const files = orgFiles(ctx);
  if (files === undefined) return undefined;
  const source = screenInfraSource(ctx);
  if (source === undefined) return { files, names: [] };
  const declared = diskOrgInfra(files);
  return { files, names: Object.keys(source.config.infra).filter(name => declared[name]?.start === undefined) };
}

/** roster setup（HUMAN の terminal）が、画面の宣言を adopt と同じ道で書く（守りは足すだけ・起動の設定の欄は同梱の物。記録の行と書く前の控えが残る。local-113）。 */
export function writeScreenInfra(ctx: Context, names: string[]): string[] {
  const source = screenInfraSource(ctx);
  if (source === undefined) throw new TpmError(`同梱の画面の宣言（${screenInfraFile(ctx.root)}）が無い`);
  return adoptFrom(ctx, requireOrgFiles(ctx), source, names, { note: 'roster setup: 組織の設定に無い画面の宣言（名が無いか、start が無い物）を書いた' });
}

/**
 * 段 9 が読む infra（local-113）: 読んだ時の設定の infra に、画面の宣言を重ねた物。画面の名ごとに、読んだ時の設定に start が在ればそのまま、
 * 無ければ今の disk の組織の設定の物（setup が同じ回で書いた後。container system を起こした後の 2 回目の一覧のため）、それも start が無ければ同梱の物を、
 * adoptEnv と同じ決まり（守りは足す・起動の設定の欄は組で写す）で重ねる。--check（書かない）と y のどの回でも、同じ形で並ぶ。
 */
export function screenLayer(ctx: Pick<Context, 'config' | 'project' | 'state' | 'env' | 'exec' | 'root'>): Record<string, InfraEnv> {
  const infra = { ...ctx.config.infra };
  const files = orgFiles(ctx);
  const source = screenInfraSource(ctx);
  if (files === undefined || source === undefined) return infra;
  const disk = diskOrgInfra(files);
  for (const [name, bundled] of Object.entries(source.config.infra)) {
    if (infra[name]?.start !== undefined) continue;
    const fromDisk = disk[name];
    infra[name] = adoptEnv(infra[name], fromDisk?.start !== undefined ? fromDisk : bundled, false, undefined).env;
  }
  return infra;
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
  const whole = typeof entry === 'object' && entry !== null && !Array.isArray(entry) ? entry as Record<string, unknown> : undefined;
  // remove なら、元に無い protect を残さない（review-9 の指摘 4 の (b)）。
  const raw = whole === undefined ? undefined : remove ? Object.fromEntries(Object.entries(whole).filter(([k]) => k !== 'protect')) : whole;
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
 * 組織に無い環境・組織に無い match の項・組織より厳しい手続き・組織に無い mcp の deny・protect を、宣言した設定ごとに出す（org-infra.ts の guardGaps）。
 * 組織の層の無い形（1 班の形で、自身の設定が守りを宣言していない物）では、project の folder 自身の設定を組織とみなして照らす（local-13 の review-13 の指摘 1）。
 */
export function infraDiff(ctx: Pick<Context, 'config' | 'project' | 'state' | 'env'>): string[] {
  const own = ctx.config.sources[0];
  const bare = ctx.config.orgInfra === undefined;
  const { target, sources } = diffTarget(ctx);
  const lines: string[] = [];
  let count = 0;
  for (const s of sources) {
    const gaps = guardGaps(s.config, target, { mcp: true });
    count += gaps.count;
    if (gaps.lines.length > 0) lines.push(`${sourceLabel(s)}（${s.file}）`, ...gaps.lines);
  }
  const where = bare ? (own?.file ?? '組織の控えがまだ無い') : orgFiles(ctx)?.config ?? '組織の控えがまだ無い';
  return [
    count === 0 ? `組織の守り（${where}）に足りない宣言は無い` : `組織の守り（${where}）に足りない宣言: ${count} 件`,
    ...lines,
    ...(count === 0 ? [] : ['取り込むのは持ち主の DevOps Engineer メンバー: roster infra adopt <環境> --from <repo の folder か owner/repo> --note "<訳>"（頼む時は、この出力を添えて roster ask tpm）']),
  ];
}

/** 照らす先（組織の守り。組織の層の無い形では project の folder 自身の設定）と、照らす設定（infraDiff と roster setup の clone の守り）。 */
function diffTarget(ctx: Pick<Context, 'config' | 'project' | 'state' | 'env'>): { target: { infra: Record<string, InfraEnv>, mcp: Record<string, { deny: string[], protect?: string[] }> }, sources: RolesConfig['sources'] } {
  const own = ctx.config.sources[0];
  if (ctx.config.orgInfra === undefined) {
    // 読み直す（roster setup が同じ回で書いた後も、書いた物と照らす）。読めなければ、読んだ時の物。
    const config = own?.exists === true && existsSync(own.file) ? safeRead(own.file) ?? own.config : own?.config;
    return { target: { infra: config?.infra ?? {}, mcp: config === undefined ? {} : mcpGuardRaw(config) }, sources: ctx.config.sources.slice(1) };
  }
  return { target: layerInfra(ctx), sources: ctx.config.sources };
}

/** clone 1 つの、組織の守りに足りない宣言（roster setup が書く。local-27）。 */
export interface CloneGap {
  /** clone の folder。 */
  dir: string
  /** 足りない環境: 名・足す match の数・組織より厳しい手続き（あれば）。 */
  envs: Array<{ name: string, match: number, guard?: Guard }>
  /** 足りない mcp の守り: 名・足す deny と protect の数。 */
  mcp: Array<{ name: string, count: number }>
  /** 項の数（roster infra diff の数え方と同じ）。 */
  count: number
  /** 書かない訳（clean な既定の branch でない）。書けるなら undefined。 */
  unclean?: string
}

/**
 * clone が、書く元にしてよい形か（local-27 の plan-3 の review-2 の指摘 1）: 既定の branch に居て、commit していない変更が無く、
 * HEAD が origin の既定の branch と同じかその祖先。fetch はしない（手元の origin の印で見る）。よければ undefined、だめなら訳。
 */
export function uncleanClone(ctx: Pick<Context, 'exec'>, dir: string): string | undefined {
  const git = (...args: string[]) => ctx.exec('git', ['-C', dir, ...args]);
  const head = git('symbolic-ref', '--short', 'refs/remotes/origin/HEAD');
  const base = head.stdout.trim();
  if (head.status !== 0 || !base.startsWith('origin/')) return '既定の branch を読めない（git remote set-head origin --auto で印を付けられる）';
  const name = base.slice('origin/'.length);
  const branch = git('rev-parse', '--abbrev-ref', 'HEAD');
  if (branch.status !== 0) return 'git の作業の木として読めない';
  if (branch.stdout.trim() !== name) return `既定の branch（${name}）でない（今 ${branch.stdout.trim()}）`;
  const status = git('status', '--porcelain');
  if (status.status !== 0 || status.stdout.trim() !== '') return 'commit していない変更がある';
  if (git('merge-base', '--is-ancestor', 'HEAD', base).status !== 0) return `${base} に無い commit がある（push していない）`;
  return undefined;
}

/**
 * 集めた clone の宣言のうち、組織の守りに足りない物（roster setup の「宣言」の行。local-27）。skip の名（setup が同梱の元から書く基盤の名）は数えない。
 * 照らす先と照らす設定は roster infra diff と同じ。組織を決められない・読めない時は空。
 */
export function cloneGaps(ctx: Pick<Context, 'config' | 'project' | 'state' | 'env' | 'exec'>, skip: readonly string[] = []): CloneGap[] {
  let found: ReturnType<typeof diffTarget>;
  try {
    found = diffTarget(ctx);
  }
  catch {
    return [];
  }
  const { target, sources } = found;
  const gaps: CloneGap[] = [];
  // project の folder 自身（組織の形の班の設定）の宣言は、班の命令に効いているので数えない（clone の物だけ）。
  for (const s of sources.filter(s => s.name !== '')) {
    const envs: CloneGap['envs'] = [];
    for (const [name, env] of Object.entries(s.config.infra)) {
      if (skip.includes(name)) continue;
      const o = target.infra[name];
      const match = env.match.filter(m => !(o?.match ?? []).includes(m)).length;
      const guard = o !== undefined && GUARDS.indexOf(env.guard) > GUARDS.indexOf(o.guard) ? env.guard : undefined;
      if (match > 0 || guard !== undefined) envs.push({ name, match, ...(guard === undefined ? {} : { guard }) });
    }
    const mcp: CloneGap['mcp'] = [];
    for (const [name, g] of Object.entries(mcpGuardRaw(s.config))) {
      const o = target.mcp[name];
      const count = g.deny.filter(t => !(o?.deny ?? []).includes(t)).length + (g.protect ?? []).filter(p => !(o?.protect ?? []).includes(p)).length;
      if (count > 0) mcp.push({ name, count });
    }
    if (envs.length === 0 && mcp.length === 0) continue;
    const count = envs.reduce((n, e) => n + e.match + (e.guard === undefined ? 0 : 1), 0) + mcp.reduce((n, m) => n + m.count, 0);
    const unclean = uncleanClone(ctx, s.dir);
    gaps.push({ dir: s.dir, envs, mcp, count, ...(unclean === undefined ? {} : { unclean }) });
  }
  return gaps;
}

/**
 * 集めた clone の宣言のうち、運びの欄（start）を持つのに、組織の宣言に無い環境の名（roster setup が書かない物。段 9 は起こさない。local-27 の plan-3 の review-2 の指摘 2）。
 * setup が作る名（skip）は除く。
 */
export function runGaps(ctx: Pick<Context, 'config'>, skip: readonly string[] = []): string[] {
  const names = ctx.config.sources.slice(1).flatMap(s => Object.entries(s.config.infra).filter(([name, e]) => e.start !== undefined && !skip.includes(name) && ctx.config.infra[name]?.start === undefined).map(([name]) => name));
  return [...new Set(names)].sort();
}

/**
 * roster setup（HUMAN の terminal。打てる者は setup が確かめる）が、clean な clone の宣言の、組織の守りに足りない守りの欄だけを、adopt と同じ道で書く
 * （足すだけ。運びの欄は書かない。clone ごとに記録の行と書く前の控えが残る。local-27）。
 */
export function writeCloneGuards(ctx: Context, gaps: CloneGap[]): string[] {
  const files = requireOrgFiles(ctx);
  return gaps.filter(g => g.unclean === undefined).flatMap(g => adoptFrom(ctx, files, readDeclSource(ctx, g.dir), g.envs.map(e => e.name), {
    note: 'roster setup: clone の宣言の、組織の守りに足りない守りの欄を足した（運びの欄は書かない。local-27）',
    mcp: g.mcp.map(m => m.name),
    guardsOnly: true,
  }));
}

/**
 * roster infra diff の 1 行目を、足りない時だけ（roster setup --check の注と roster start --verbose の 1 行。local-13 の段 4）。
 * 読めない時は出さない（組織の層の無い形では、project の folder 自身の設定と照らす。infraDiff）。
 */
export function infraDiffHead(ctx: Pick<Context, 'config' | 'project' | 'state' | 'env'>): string[] {
  try {
    const [head = ''] = infraDiff(ctx);
    return /足りない宣言: \d+ 件/.test(head) ? [`${head}（roster infra diff で見る。取り込むのは持ち主の DevOps Engineer メンバー）`] : [];
  }
  catch {
    return [];
  }
}

/** 組織の層（控え・今の組織の設定）だけを合わせた infra と mcp の守り。 */
function layerInfra(ctx: Pick<Context, 'config' | 'project' | 'state' | 'env'>): { infra: Record<string, InfraEnv>, mcp: Record<string, { deny: string[], protect?: string[] }> } {
  const infra: Record<string, InfraEnv> = {};
  const mcp: Record<string, { deny: string[], protect?: string[] }> = {};
  const files = requireOrgFiles(ctx);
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
export function infraHistoryDiff(ctx: Pick<Context, 'config' | 'project' | 'state' | 'env'>, at: string): string[] {
  const files = requireOrgFiles(ctx);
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
export const guardedOrgPaths = (files: OrgFiles): GuardedPaths => ({ files: [files.config, files.good, files.changes], dirs: [files.history] });

/**
 * permissions.deny に足す、組織の守りの file への Edit の rule（持ち主の DevOps Engineer メンバーには付けない）。
 * Claude Code は file を書く道具（Edit・Write・NotebookEdit）の手を、全て Edit(path) の rule で照らす。Write(path) の rule は当たらず、起こす時に
 * 「Deny rule Write(…) never matches · use Edit(…)」と出る（docs の permissions の「Write(path), Glob(path), and Grep(path) rules don't match」。local-26）。
 */
export function orgFileDenies(ctx: Pick<Context, 'config' | 'project' | 'state' | 'env'>, role: RoleName | undefined): string[] {
  const files = orgFiles(ctx);
  if (ctx.config.orgInfra === undefined || files === undefined || (role === 'devops-engineer' && realOf(ctx.project) === realOf(files.org))) return [];
  const rule = (p: string): string => `/${p}`;
  const { files: paths, dirs } = guardedOrgPaths(files);
  return [...paths.map(p => `Edit(${rule(p)})`), ...dirs.map(d => `Edit(${rule(d)}/**)`)];
}

/** 消す・移す命令（的が守りの file を含む folder でも当てる）。 */
const REMOVERS = new Set(['rm', 'unlink', 'rmdir', 'mv', 'shred']);
/** 引数のどれもを書く的とみなす命令。 */
const WRITERS = new Set(['tee', 'truncate', 'chmod', 'touch']);
/** 終わりの語（と -t の値）だけを書く的とみなす命令（前の語は読み出す元。review-9 の提案 8）。 */
const COPIERS = new Set(['cp', 'install', 'ln']);

/** 語の中の、よく使う環境変数（$HOME・$ROSTER_STATE など。波括弧付きも）を、guard の process の値に開く（review-9 の指摘 2）。開けない変数が残れば undefined。 */
function expandVars(word: string, env: NodeJS.ProcessEnv): string | undefined {
  const out = word.replaceAll(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}|\$([A-Za-z_][A-Za-z0-9_]*)/g, (_m, a: string | undefined, b: string | undefined) => {
    const name = a ?? b ?? '';
    const value = name === 'HOME' ? env.HOME ?? homedir() : env[name];
    return value === undefined || value === '' ? '\u0000' : value;
  });
  return out.includes('\u0000') || /[$`]/.test(out) ? undefined : out;
}

/** 語を path として読む（変数を開き、~/ は home、相対は cwd から）。glob はそのまま残す（照らす側が型として読む）。読めなければ undefined。 */
function pathOf(word: string, cwd: string, env: NodeJS.ProcessEnv): string | undefined {
  if (word === '' || word.startsWith('-')) return undefined;
  const opened = expandVars(word, env);
  if (opened === undefined) return undefined;
  const expanded = opened === '~' ? homedir() : opened.startsWith('~/') ? join(homedir(), opened.slice(2)) : opened;
  return normalize(isAbsolute(expanded) ? expanded : resolve(cwd, expanded));
}

/** glob の字（* ? [ ] と波括弧）を含むか。 */
const hasGlob = (path: string): boolean => /[*?[\]{}]/.test(path);

/** glob の path を、path 全体に当てる型にする（* と ? は / を越えない。波括弧の a,b は選び）。 */
function globRegex(glob: string): RegExp {
  let out = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]!;
    if (c === '*') out += '[^/]*';
    else if (c === '?') out += '[^/]';
    else if (c === '[') {
      const end = glob.indexOf(']', i + 1);
      if (end < 0) out += '\\[';
      else {
        out += `[${glob.slice(i + 1, end).replace(/^!/, '^')}]`;
        i = end;
      }
    }
    else if (c === '{') {
      const end = glob.indexOf('}', i + 1);
      if (end < 0) out += '\\{';
      else {
        out += `(?:${glob.slice(i + 1, end).split(',').map(x => x.replaceAll(/[.+^$()|\\]/g, '\\$&')).join('|')})`;
        i = end;
      }
    }
    else out += c.replaceAll(/[.+^$()|\\]/g, '\\$&');
  }
  return new RegExp(`^${out}$`);
}

/** a が b そのものか、b を含む folder か。 */
const coversPath = (a: string, b: string): boolean => a === b || b.startsWith(a.endsWith(sep) ? a : `${a}${sep}`);

/** path とその親の folder（/ まで）。 */
const selfAndParents = (path: string): string[] => {
  const out = [path];
  for (let d = dirname(path); d !== out.at(-1); d = dirname(d)) out.push(d);
  return out;
};

/**
 * path の本当の字（symlink を解く）。まだ無い path は、在る親まで上って解き、残りを足す（/var → /private/var のような symlink の下で、
 * まだ無い file と在る folder を同じ字で比べるため。初めて書く文言の方針の file で当たらなかった。AI-141 の review-4 の提案 1）。
 */
const realOf = (p: string): string => {
  const rest: string[] = [];
  for (let d = p; ; d = dirname(d)) {
    try {
      return join(realpathSync(d), ...rest.reverse());
    }
    catch {
      if (dirname(d) === d) return p;
      rest.push(basename(d));
    }
  }
};

/** 書く・消す的の語を、命令ごとに取り出す（removes は消す・移す的）。 */
function targetsOf(name: string, args: string[]): { words: string[], removes: boolean } | undefined {
  if (REMOVERS.has(name)) return { words: args, removes: true };
  if (WRITERS.has(name)) return { words: args, removes: false };
  if (COPIERS.has(name)) {
    const t = args.findIndex(a => a === '-t' || a === '--target-directory');
    const given = t >= 0 ? args[t + 1] : args.find(a => a.startsWith('--target-directory='))?.slice('--target-directory='.length);
    const last = args.filter(a => !a.startsWith('-')).at(-1);
    return { words: [given ?? last].filter((w): w is string => w !== undefined), removes: false };
  }
  // sed・perl の書き替え（-i・--in-place・--in-place=.bak・-pi など）は、引数のどれもを的とみなす。
  if ((name === 'sed' || name === 'perl') && args.some(a => a.startsWith('--in-place') || /^-[a-zA-Z]*i/.test(a))) return { words: args, removes: false };
  if (name === 'dd') return { words: args.filter(a => a.startsWith('of=')).map(a => a.slice(3)), removes: false };
  // find の -delete・-exec（rm など）は、探す元の folder を消す的とみなす。
  if (name === 'find' && args.some(a => a === '-delete' || a === '-exec' || a === '-execdir' || a === '-ok')) {
    const roots: string[] = [];
    for (const a of args) {
      if (a.startsWith('-') || a === '!' || a === '(') break;
      roots.push(a);
    }
    return { words: roots.length === 0 ? ['.'] : roots, removes: true };
  }
  return undefined;
}

/** 命令が、組織の守りの file を書く・消す・移すか（当たった path。無ければ undefined）。見方は touchesGuarded。 */
export const touchesOrgFiles = (command: string, cwd: string, files: OrgFiles, env: NodeJS.ProcessEnv = process.env): string | undefined =>
  touchesGuarded(command, cwd, guardedOrgPaths(files), env);

/** guard が書き込み・消しを止める file と folder（folder は中の物も守る）。 */
export interface GuardedPaths {
  files: string[]
  dirs: string[]
}

/**
 * 命令が、守りの file（と守りの folder の中）を書く・消す・移すか（当たった path。無ければ undefined）。字で見るので、包んだ命令は止めきれない（うっかりの守り）。
 * 書き出し（redirect）・tee・sed -i・perl -i・cp の先などは file そのもの（と守りの folder の中）に、rm・mv・rmdir・find -delete などは、それらを含む folder にも当てる。
 * 語の中のよく使う環境変数は開き、glob は守りの file（とその親）に照らす。同じ行の cd は追う（review-9 の指摘 2）。組織の守りの file（local-13）と、文言の方針の folder（AI-141）が使う。
 */
export function touchesGuarded(command: string, cwd: string, guarded: GuardedPaths, env: NodeJS.ProcessEnv = process.env): string | undefined {
  const hit = guardedHit(guarded);
  let here = cwd;
  const scanned = scanCommand(command);
  for (const w of scanned.writes) {
    const p = pathOf(w, here, env);
    const found = p === undefined ? undefined : hit(p, false);
    if (found !== undefined) return found;
  }
  for (const words of splitCommands(command)) {
    const [name, ...args] = words;
    if (name === undefined) continue;
    if (name === 'cd') {
      const to = args.find(a => !a.startsWith('-'));
      const p = to === undefined ? homedir() : pathOf(to, here, env);
      if (p !== undefined) here = p;
      continue;
    }
    const t = targetsOf(name, args);
    if (t === undefined) continue;
    for (const a of t.words) {
      const p = pathOf(a, here, env);
      const found = p === undefined ? undefined : hit(p, t.removes);
      if (found !== undefined) return found;
    }
  }
  // redirect の的は、cd の後の folder からも読む（cd <状態の folder> && echo x > infra-good.jsonc）。
  if (here !== cwd) {
    for (const w of scanned.writes) {
      const p = pathOf(w, here, env);
      const found = p === undefined ? undefined : hit(p, false);
      if (found !== undefined) return found;
    }
  }
  return undefined;
}

/** path（glob も）が守りの file に当たるか（当たった的）を見る関数。removes なら、守りの file を含む folder にも当てる。 */
function guardedHit({ files: paths, dirs }: GuardedPaths): (path: string, removes: boolean) => string | undefined {
  const fileTargets = paths.map(realOf);
  const dirTargets = dirs.map(realOf);
  const targets = [...fileTargets, ...dirTargets];
  return (path, removes) => {
    if (hasGlob(path)) {
      const re = globRegex(path);
      return removes
        ? targets.find(t => selfAndParents(t).some(p => re.test(p)) || dirTargets.some(d => coversPath(d, t) && re.test(t)))
        : fileTargets.find(t => re.test(t)) ?? dirTargets.find(d => re.test(d) || globUnder(re, d));
    }
    const r = realOf(path);
    if (removes) return targets.find(t => coversPath(r, t) || coversPath(t, r));
    return fileTargets.find(t => t === r) ?? dirTargets.find(d => coversPath(d, r));
  };
}

/** glob の型が、folder d の中の path に当たりうるか（型の頭の固い字が d の下か）。 */
function globUnder(re: RegExp, d: string): boolean {
  return re.source.startsWith(`^${d.replaceAll(/[.+^$()|\\]/g, '\\$&')}/`);
}

/** 書く道具（Edit・Write・apply_patch）の書く先が、組織の守りの file に当たるか（当たった path）。 */
export const writesOrgFiles = (paths: string[], cwd: string, files: OrgFiles): string | undefined => writesGuarded(paths, cwd, guardedOrgPaths(files));

/** 書く道具（Edit・Write・apply_patch）の書く先が、守りの file（と守りの folder の中）に当たるか（当たった path）。 */
export function writesGuarded(paths: string[], cwd: string, guarded: GuardedPaths): string | undefined {
  const hit = guardedHit(guarded);
  for (const p of paths) {
    const found = hit(normalize(isAbsolute(p) ? p : resolve(cwd, p)), false);
    if (found !== undefined) return found;
  }
  return undefined;
}

/** 組織の守りの file を書く手を止める時の訳。 */
export const orgWriteReason = (hit: string, files: OrgFiles): string =>
  `組織の守りの file（${hit}）は、roster infra adopt だけで書きます（書く前の控えと記録を残すため。local-13）。守りを足したい時は、roster infra diff の出力を添えて roster ask tpm で頼んでください。直すのは持ち主（${basename(files.org)}）の DevOps Engineer メンバーか、HUMAN が Claude Code の外の terminal で。`;
