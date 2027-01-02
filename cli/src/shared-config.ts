// この PC の共有の物（台帳・メッセージの通り道・ページの置き場・画面のサーバー・builder など）の守りを、ほかの project の設定へ写す（t-c36s）。
// roster start が、足りない・古い共有の宣言を警告し、HUMAN が w を押した時だけ、写す元（ふつうは ai の folder）の宣言をその project の設定に書き足す。
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { castlistUrl } from './castlist.ts';
import { composeRolesConfig, GUARDS, OWNER_GUARDS, readConfigSources, readRolesConfig, rolesConfigFile, strictest, type InfraEnv, type RolesConfig } from './config.ts';
import type { Context } from './context.ts';
import { editRolesConfig, type ConfigEdit, type InfraDecl } from './jsonc-edit.ts';
import { parseJsonc } from './jsonc.ts';

/**
 * 共有の物の環境の名。roster start が写すのは、この名の宣言だけ（ほかの名は、その project だけの物）。
 * roster setup が作る物（castlist・nats・artifact-shelf・メッセージの記録（環境の名は前の名の pagetray のまま。AI-110）・lightboard）を漏らさないかは、試験（shared-config.test.ts）が setup の一覧と照らす。
 * setup が作らない物（builder・review・container-system・castlist のバージョンを上げる作業と移行）の足し忘れは、roster start --verbose が extraSharedNames で挙げる。
 */
export const SHARED_INFRA = ['castlist', 'castlist-upgrade', 'castlist-migrate', 'nats', 'artifact-shelf', 'pagetray', 'lightboard', 'builder', 'review', 'container-system'] as const;

/**
 * 在れば写す共有の物の名（t-sgnw）。写す元の folders の repo の宣言から来る、持ち主の決まった環境。SHARED_INFRA と違い、無くても写す元を探すのを止めない
 * （ai の小さい repo 1 つが無い・名が替わるだけで、基盤の写しが全て止まらないように。t-sgnw の review-3 の指摘 2）。写す元に無い名は roster start --verbose が出す。
 */
export const OPTIONAL_SHARED_INFRA = ['heptascope', 'actions-stopwatch', 'four-keys', 'authzdesk', 'stopwatch-view', 'four-keys-view', 'token-usage-view', 'local-issues', 'local-issues-view'] as const;

/**
 * roster setup が作り、守りの宣言を組織の設定に書く名（local-27）: 基盤の名と、setup の段 8 が作るローカルの課題（local-issues）。
 * local-issues は OPTIONAL_SHARED_INFRA に残す（SHARED_INFRA に入れると、findCopySource が local-issues の無い folder を写す元と見なくなり、基盤の写しが止まる）。
 */
export const SETUP_INFRA = [...SHARED_INFRA, 'local-issues'] as const;

/**
 * roster setup が同梱の写し（cli/screen-infra.jsonc）から組織の設定に書く、画面とその聞く先の名（local-113）。組織の設定に無い名と、名は在るが start の無い名に、
 * 守りの欄と起動の設定の欄を書き、段 9 に並べる（setup は作らない。無い物は作る手順の URL を出し、作るのは roster が起きた後の DevOps Engineer メンバー）。
 * OPTIONAL_SHARED_INFRA（roster start が写す元の folder に在れば写す、持ち主の決まった共有の物）とは訳が違うので揃えない:
 * あちらは authzdesk（製品の開発の環境）と local-issues（段 8 が作る）を持ち、こちらは glossary-*・resource-scheduler-* を持つ。
 * machine-metrics（Prometheus）は version を書かない（元の repo の決め。公式の image で動かし、image のバージョンが repo の tag と合わない）ので、段 9 はバージョンの注を出さない（AI-143。
 * 前は「setup --check に足さない決め（t-vrwz の残り）」として入れていなかったが、t-vrwz が machine-metrics を外したのはバージョンを上げる 1 行からで、この一覧からではなかった）。
 */
export const SCREEN_INFRA = ['actions-stopwatch', 'four-keys', 'four-keys-view', 'glossary-server', 'glossary-view', 'heptascope', 'local-issues-view', 'machine-metrics', 'machine-metrics-view', 'resource-scheduler', 'resource-scheduler-view', 'stopwatch-view', 'token-usage-view'] as const;

/** 写す名: 基盤の名と、在れば写す名のうち写す元に在る物。 */
const copiedNames = (source: Record<string, InfraEnv> | undefined): string[] =>
  [...SHARED_INFRA, ...OPTIONAL_SHARED_INFRA.filter(name => source?.[name] !== undefined)];

/** 在れば写す名のうち、写す元に無い物（roster start --verbose が出す）。 */
export const absentOptionalNames = (source: CopySource): string[] => OPTIONAL_SHARED_INFRA.filter(name => source.infra[name] === undefined);

/**
 * 写しに書く持ち主（t-sgnw の plan-13）: 写す元の宣言の owner（共有の環境の持ち主は engineering で、写す元の ai とは別の folder）。
 * 持ち主が効く手続き（TPM に相談・HUMAN の承認）の環境だけに書く。手続きは写す元の物で決める（写す先が厳しくした手続きでは決めない。
 * 決め方が sharedGaps と copyPlan で割れると、写す先が HUMAN だけに厳しくした環境で、w が書かないのに古いと見続ける。review-7 の指摘 1）。
 */
const wantOwner = (want: InfraEnv): string | undefined =>
  want.owner !== undefined && OWNER_GUARDS.includes(want.guard) ? want.owner : undefined;

/** w で写しに書く持ち主（重ねを除き、名の順）。 */
const ownersOf = (decls: Record<string, InfraDecl>): string[] =>
  [...new Set(Object.values(decls).flatMap(d => d.owner === undefined ? [] : [d.owner]))].sort();

/** 共有の物を宣言する repo の folder の名（--verbose が、一覧に無い名を挙げる時に見る）。 */
const SHARED_REPOS = ['roster', 'artifact-shelf', 'castlist', 'lightboard', 'message-records'];

/** 写す元: castlist の宛先と、共有の物の宣言を全て持つ folder。 */
export interface CopySource {
  dir: string
  /** 写す元の設定の file（出力に書く）。 */
  file: string
  castlist: string
  /** 写す元の合わせた設定の infra（組織の守りと写す元の folder 自身の宣言。段 5 から集める folder の宣言は入らない。local-13）。 */
  infra: Record<string, InfraEnv>
}

/** 写す元を探した結果。unreadable は、探す途中の設定が読めなかった時（w を出さない）。 */
export type SourceLookup =
  | { kind: 'found', source: CopySource }
  | { kind: 'none' }
  | { kind: 'unreadable', file: string, reason: string };

/** dir が home より下か（home 自身は入れない）。 */
const below = (home: string, dir: string): boolean => {
  const rel = relative(home, dir);
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
};

/**
 * 写す元を探す: from（roster の repo の在り処の上の folder）から上へ順に見て、自分の設定に castlist の宛先を持ち、
 * 合わせた設定で SHARED_INFRA の名を全て宣言する、いちばん近い folder。上るのは home の 1 つ下まで（home を合わせると、直下の folder を全て読むため）。
 * 途中の設定が読めなければ（壊れた file・集める folder の誤り）、投げずに unreadable を返す（ほかの repo の設定の誤りで roster start を止めない）。
 * compose は folder の合わせ方（roster start は、組織の守りを重ねる org-infra.ts の composeFolderWithOrg を渡す。既定は重ねない合わせ）。
 */
export function findCopySource(from: string, home: string, compose: (dir: string) => RolesConfig = composeRolesConfig): SourceLookup {
  const top = resolve(home);
  for (let dir = resolve(from); below(top, dir); dir = dirname(dir)) {
    const roles = join(dir, '.claude', 'roles');
    if (!existsSync(join(roles, 'config.jsonc')) && !existsSync(join(roles, 'config.json'))) continue;
    const file = join(roles, 'config.jsonc');
    try {
      const castlist = readRolesConfig(rolesConfigFile(dir)).castlist;
      if (castlist === undefined) continue;
      const { infra } = compose(dir);
      if (!SHARED_INFRA.every(name => infra[name] !== undefined)) continue;
      return { kind: 'found', source: { dir, file, castlist, infra } };
    }
    catch (e) {
      return { kind: 'unreadable', file, reason: (e as Error).message };
    }
  }
  return { kind: 'none' };
}

/**
 * 写す元の集める folder のうち、共有の物の repo（SHARED_REPOS）の設定が宣言して、SHARED_INFRA に無い名（一覧への足し忘れの見つけ。roster start --verbose が出す）。
 * 段 5 から clone の infra は守りに読まないので、写す元の合わせた設定でなく、repo の設定を直に読む（local-13）。読めなければ何も挙げない。
 */
export function extraSharedNames(source: CopySource): string[] {
  try {
    const names = readConfigSources(source.dir).filter(s => s.name !== '' && SHARED_REPOS.includes(basename(s.dir))).flatMap(s => Object.keys(s.config.infra));
    return [...new Set(names)].filter(name => !(SHARED_INFRA as readonly string[]).includes(name));
  }
  catch {
    return [];
  }
}

/** 足りない名（宣言が無い）と古い名（写す元の match の項目が無いか、手続きが写す元より弱いか、持ち主が写す元の宣言の owner と違う）。 */
export interface SharedGaps {
  missing: string[]
  stale: string[]
}

/**
 * 合わせた設定の infra を、共有の物の一覧と写す元（無ければ名だけ）に照らす。持ち主は、写す元の宣言の owner（wantOwner）。
 * 持ち主は、合わせた設定の欄（project の folder 自身の設定の物だけ。config.ts の composeRolesConfig）と比べる。lightboard・heptascope のように
 * repo の宣言で名が在っても、自身の設定に持ち主が無ければ古いと見て、写しを足す（t-sgnw の review-4 の提案 1）。
 */
export function sharedGaps(infra: Record<string, InfraEnv>, source?: Record<string, InfraEnv>): SharedGaps {
  const names = copiedNames(source);
  const missing = names.filter(name => infra[name] === undefined);
  const stale = names.filter((name) => {
    const now = infra[name];
    const want = source?.[name];
    if (now === undefined || want === undefined) return false;
    const ownerWanted = wantOwner(want);
    return want.match.some(m => !now.match.includes(m)) || GUARDS.indexOf(now.guard) < GUARDS.indexOf(want.guard)
      || (ownerWanted !== undefined && now.owner !== ownerWanted);
  });
  return { missing, stale };
}

/** w で書く物。 */
export interface CopyPlan {
  source: CopySource
  /** 写しに書く持ち主（写す元の宣言の owner。書く物に無ければ空）。 */
  owners: string[]
  /** 書く file（project の folder の設定。symlink なら書く時に link の先を引く）。 */
  file: string
  edit: ConfigEdit
}

/**
 * w で書く物を決める（写す元が無い・書く物が無ければ undefined）。
 * 足りない名と、project の folder の設定に無い古い名（集める folder にだけ在る）は写す元の守りを足す。project の folder の設定に在る古い名は、
 * match に写す元の項目を足し、手続きを厳しい方にする（その project で足した項目と、厳しくした手続きは消さない）。
 * castlist の宛先は、台帳の警告が出る時だけ（$ROSTER_CASTLIST_URL で済ませていれば書かない）。
 */
export function copyPlan(ctx: Pick<Context, 'env' | 'config' | 'project'>, lookup: SourceLookup): CopyPlan | undefined {
  if (lookup.kind !== 'found') return undefined;
  const { source } = lookup;
  const own = ctx.config.sources[0];
  const ownInfra = own?.config.infra ?? {};
  const { missing, stale } = sharedGaps(ctx.config.infra, source.infra);
  const add: Record<string, InfraDecl> = {};
  const merge: Record<string, InfraDecl> = {};
  for (const name of [...missing, ...stale]) {
    const want = source.infra[name]!;
    const had = ownInfra[name];
    const guard = had === undefined ? want.guard : strictest(had.guard, want.guard);
    const ownerOf = wantOwner(want);
    const withOwner = ownerOf === undefined ? {} : { owner: ownerOf };
    if (had === undefined) add[name] = { guard, match: [...want.match], ...withOwner };
    else merge[name] = { guard, match: want.match.filter(m => !had.match.includes(m)), ...withOwner };
  }
  const castlist = castlistUrl(ctx) === undefined ? source.castlist : undefined;
  if (castlist === undefined && Object.keys(add).length === 0 && Object.keys(merge).length === 0) return undefined;
  return { source, owners: ownersOf({ ...add, ...merge }), file: own?.file ?? rolesConfigFile(ctx.project), edit: { ...(castlist === undefined ? {} : { castlist }), add, merge } };
}

const RULE = '━'.repeat(40);
// 段 5 から clone の infra は読まないので、clone を並べた前の形では写す元が見つからない。基盤の名は roster setup が書き、ほかは adopt で取り込む（local-13 の review-13 の指摘 1）。
const MANUAL = 'roster setup を打つ（組織の設定に無い基盤の環境の守りの宣言を書く）。ほかの環境は roster infra diff で見て roster infra adopt で取り込むか、写す元の folder で roster infra list を打って写す（docs の運用の「ほかの project で使う」）。';

/**
 * 共有の物の守りが足りない・古い時に、roster start が出す警告の枠（無ければ空）。止めはしない。
 * 宣言が無いと、共有の物を止める命令を guard が止めない（ほかの project で TPM メンバーを起こした時に起きる。AI-61）。
 * 写す元を読めない時・見つからない時は、名が無いことだけで出し、手で写す手順を添える。
 */
export function sharedInfraWarning(ctx: Pick<Context, 'config' | 'project'>, lookup: SourceLookup): string[] {
  const { missing, stale } = lookup.kind === 'found'
    ? sharedGaps(ctx.config.infra, lookup.source.infra)
    : sharedGaps(ctx.config.infra);
  if (missing.length === 0 && stale.length === 0) return [];
  const own = ctx.config.sources[0]?.file ?? '.claude/roles/config.jsonc';
  const how = lookup.kind === 'found'
    ? `  写す元: ${lookup.source.file}。下の問いで w を押すと、写して書いてから起こします（書く物は下に出します）。`
    : lookup.kind === 'unreadable'
      ? `  写す元を読めません（${lookup.file}: ${lookup.reason}）。${MANUAL}`
      : `  写す元が見つかりません。${MANUAL}`;
  return [
    RULE,
    '⚠ 警告: この project の設定に、共有の物の守り（infra の宣言）が足りません',
    ...(missing.length === 0 ? [] : [`  無い名: ${missing.join('・')}`]),
    ...(stale.length === 0 ? [] : [`  古い名（写す元より match の項目が足りないか、手続きが弱いか、持ち主が写す元と違う）: ${stale.join('・')}`]),
    `  ${own} と、集める folder（folders。無ければ直下）の設定を合わせても足りないので、`,
    '  共有の台帳・NATS・ページの置き場・画面のサーバー・builder などを止める命令を、guard が止めません。',
    how,
    '  （写すかは HUMAN が決める。メンバーは何もしなくてよい。TPM メンバーが伝える）',
    RULE,
  ];
}

/** w で書く物を、書く前に出す行。 */
export function copyLines(plan: CopyPlan): string[] {
  const add = Object.keys(plan.edit.add);
  const merge = Object.keys(plan.edit.merge);
  return [
    `w で書く物（写す元: ${plan.source.file}）`,
    `  書く file: ${plan.file}`,
    ...(plan.edit.castlist === undefined ? [] : [`  castlist の宛先: ${plan.edit.castlist}（書いた後は、この台帳が起きていないと起こせません。roster start も台帳が起きるまで止まる）`]),
    ...(add.length === 0 ? [] : [`  足す名: ${add.join('・')}`]),
    ...(merge.length === 0 ? [] : [`  合わせる名（match の項目を足し、手続きは厳しい方）: ${merge.join('・')}`]),
    ...(plan.owners.length === 0 ? [] : [`  持ち主: ${plan.owners.join('・')}（TPM に相談・HUMAN の承認の名に書く。持ち主でない project の DevOps の手は、guard が見る）`]),
  ];
}

/** 書いた結果。 */
export type CopyWritten = { ok: true, file: string, git: boolean } | { ok: false, reason: string };

/** 元の欄を壊していないか（infra と castlist のほかは同じ・infra の前の名は残り、match は前の項目を持つ）。壊していれば訳。 */
function damage(before: Record<string, unknown>, after: Record<string, unknown>): string | undefined {
  const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
  for (const key of Object.keys(before)) {
    if (key === 'infra') continue;
    if (!same(before[key], after[key])) return `${key} の欄が変わる`;
  }
  const extra = Object.keys(after).filter(k => !(k in before) && k !== 'infra' && k !== 'castlist');
  if (extra.length > 0) return `思わぬ欄が増える: ${extra.join('・')}`;
  const was = (before.infra ?? {}) as Record<string, Record<string, unknown>>;
  const now = (after.infra ?? {}) as Record<string, Record<string, unknown>>;
  for (const [name, env] of Object.entries(was)) {
    const next = now[name];
    if (next === undefined) return `infra.${name} が消える`;
    for (const key of Object.keys(env)) {
      // 手続きは厳しい方へ、持ち主は写す元の宣言の owner へ書き替える（t-sgnw）。
      if (key === 'guard' || key === 'owner') continue;
      if (key === 'match') {
        if (!(env.match as string[]).every(m => (next.match as string[]).includes(m))) return `infra.${name}.match の項目が消える`;
      }
      else if (!same(env[key], next[key])) return `infra.${name}.${key} が変わる`;
    }
  }
  return undefined;
}

const readObject = (text: string): Record<string, unknown> => (text.trim() === '' ? {} : parseJsonc(text) ?? {}) as Record<string, unknown>;

/** 手元の日付（YYYY-MM-DD）。注の日付は写した日の目安なので、UTC でなく打った所の日付にする（review-3 の指摘 5）。 */
const localDay = (now: Date): string =>
  `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

/**
 * plan を project の設定に書く。壊さない手順: 書く先を realpath で引き（symlink なら link の先）、同じ folder の一時の file に書いた後の text を置き、
 * その file を project の folder の設定として合わせ直して、足りない・古い名が消え、castlist の宛先が入り、元の欄を壊していないかを見る。
 * 通った時だけ、元の file の mode を写して rename で置き換える（途中で落ちても半分の file を残さない）。通らなければ一時の file を消し、書かない。
 */
export function writeCopy(project: string, plan: CopyPlan, now: Date): CopyWritten {
  let tmp: string | undefined;
  try {
    const target = plan.file;
    let real = target;
    let mode = 0o644;
    let original = '';
    if (lstatExists(target)) {
      real = realpathSync(target);
      mode = statSync(real).mode & 0o7777;
      original = readFileSync(real, 'utf8');
    }
    else {
      mkdirSync(dirname(target), { recursive: true });
    }
    const text = editRolesConfig(original, plan.edit, `roster start が写した（${localDay(now)}）`);
    tmp = join(dirname(real), `.${basename(real)}.roster-${process.pid}.tmp`);
    writeFileSync(tmp, text, { mode });
    chmodSync(tmp, mode);
    const config = composeRolesConfig(project, tmp);
    const left = sharedGaps(config.infra, plan.source.infra);
    if (left.missing.length > 0 || left.stale.length > 0) throw new Error(`書いた後も足りない名が残る: ${[...left.missing, ...left.stale].join('・')}`);
    if (plan.edit.castlist !== undefined && config.castlist === undefined) throw new Error('書いた後も castlist の宛先が読めない');
    const broken = damage(readObject(original), readObject(text));
    if (broken !== undefined) throw new Error(`書くと元の設定が変わる（${broken}）`);
    renameSync(tmp, real);
    tmp = undefined;
    const git = spawnSync('git', ['-C', dirname(real), 'rev-parse', '--is-inside-work-tree'], { encoding: 'utf8' });
    return { ok: true, file: real, git: git.status === 0 && git.stdout.trim() === 'true' };
  }
  catch (e) {
    return { ok: false, reason: (e as Error).message };
  }
  finally {
    if (tmp !== undefined) rmSync(tmp, { force: true });
  }
}

/** path が在るか（壊れた symlink も在ると見る。realpath が訳を出す）。 */
function lstatExists(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  }
  catch {
    return false;
  }
}
