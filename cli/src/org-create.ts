// roster の入口で組織を組む（AI-148）: 組織の無い folder で HUMAN が端末から roster start・roster setup を打つと、その folder を班にし、
// 隣に組織の folder（既定の名 engineering）を作る案を出して [y/N] を聞く。y なら、組織の設定（castlist と "org": true）と班の設定の director を、
// roster infra adopt と同じ形（書いた後の字を確かめる → 書く前の控え → 書く → 記録の行）で書く。N なら何も書かずに、手順の URL を出す。
// code の中に残る 1 班の形の処理（端末でない roster start が TPM メンバーの 1 行を出す所など）は、ここでは変えない（後の課題で取り除く）。
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { SUGGESTED_URL } from './castlist.ts';
import { OWNER_NAME, rawConfig, readRolesConfig, rolesConfigFile } from './config.ts';
import { actor } from './evidence.ts';
import { editRolesConfig } from './jsonc-edit.ts';
import { makeHistoryDir, ORG_HISTORY, writeAtomic } from './org-adopt.ts';
import { ORG_CHANGES, type InfraChange } from './org-infra.ts';
import { findOrg, isOrg, orgStateDir } from './org.ts';
import { TpmError } from './skill-sets.ts';
import { State } from './state.ts';
import type { YesNo } from './start-stopped.ts';

/** 組織の folder の既定の名（班の設定に director が無い時）。 */
export const DEFAULT_ORG_NAME = 'engineering';

/** 組織を組む手順（N の時と、組めない時に出す）。 */
export const ORG_STEPS_URL = 'https://uraitakahito.github.io/roster/getting-started/#組織を組む';

/** 書く前の控えの folder に写す、書く前の班の設定の file の名（組織の設定の控えは adopt と同じ config.jsonc）。 */
export const TEAM_HISTORY_FILE = 'team-config.jsonc';

/** 組織を組む案。 */
export interface OrgPlan {
  kind: 'make'
  /** 班になる folder（打った folder）。 */
  team: string
  /** 組織の folder（班の隣）。 */
  org: string
  /** 組織の folder の名。 */
  name: string
  /** 隣の folder が既に組織（org が真）で、班に director を足すだけか。 */
  linkOnly: boolean
  /** 班の設定の file と、書く前の字（file が無ければ undefined）。 */
  teamFile: string
  teamText: string | undefined
  /** 班の設定の castlist（無ければ undefined）と、組織の設定に書く castlist。 */
  teamCastlist: string | undefined
  castlist: string
  /** 班の設定の director の前の値（無ければ undefined）。同じ名なら班の設定は替えない。 */
  directorBefore: string | undefined
  /** 打った folder の前の 1 班の状態の folder（在れば。引き継がない）。 */
  oldState: string | undefined
  /** 組織の状態の folder（書く前の控えと記録の行を置く）。 */
  stateDir: string
}

/**
 * 案を出さない時: refuse は組めない所（断る。home そのもの・名のぶつかり・clone の中など）、skip は roster が組織を探さない所（home の外。
 * 訳を出して、今までどおり進む。home の外の一時の folder で起こす試験と、code の中に残る 1 班の形の処理は、後の課題で取り除く）。
 */
export interface OrgRefusal {
  kind: 'refuse' | 'skip'
  reason: string
}

/** 案を組む周り。 */
export interface OrgPlanOptions {
  /** --org-name の名（無ければ班の設定の director、それも無ければ engineering）。 */
  name?: string
  /** roster の repo（clone）の folder。 */
  root: string
  env: NodeJS.ProcessEnv
  home?: string
}

const realOr = (dir: string): string => resolve(dir);

/**
 * 打った folder（given。realpath 済み）から、組織を組む案を組む。組織が見つかる（findOrg が別の folder を返す・自分が組織）なら undefined。
 * 組めない所（home そのもの・home の外・roster の clone・読めない班の設定・隣の名がほかの物で使われている）は、訳を返す。
 */
export function planOrg(given: string, options: OrgPlanOptions): OrgPlan | OrgRefusal | undefined {
  const home = realOr(options.home ?? homedir());
  const team = realOr(given);
  if (findOrg(team, home) !== team || isOrg(team)) return undefined;
  if (team === home) return { kind: 'refuse', reason: `打った folder が home（${home}）そのものなので、隣に組織を作りません。班にする folder（例 ${join(home, 'work')}）を作り、そこで打ってください` };
  if (!team.startsWith(`${home}/`)) return { kind: 'skip', reason: `打った folder（${team}）が home（${home}）の外なので、組織を組みません（roster は home の外で組織を探しません）` };
  const clone = realOr(options.root);
  if (team === clone || team.startsWith(`${clone}/`)) return { kind: 'refuse', reason: `打った folder（${team}）は roster の clone${team === clone ? ' ' : ' の中'}です。clone の上の folder（${dirname(clone)}。班にする folder）で打ってください` };
  const teamFile = rolesConfigFile(team);
  const teamText = existsSync(teamFile) ? readFileSync(teamFile, 'utf8') : undefined;
  let teamConfig: ReturnType<typeof readRolesConfig>;
  try {
    teamConfig = readRolesConfig(teamFile);
  }
  catch (e) {
    return { kind: 'refuse', reason: `班の設定（${teamFile}）を読めないので、書きません: ${(e as Error).message}` };
  }
  // 上の folder に組織が 2 つ以上あると findOrg は選ばないので、名を決めずに作ると 3 つ目になりうる。どれにつなぐかを --org-name で選ばせる（review-1 の指摘 5）。
  if (options.name === undefined) {
    const orgs = readdirSync(dirname(team), { withFileTypes: true }).filter(e => e.isDirectory() && !e.name.startsWith('.') && isOrg(join(dirname(team), e.name))).map(e => e.name);
    if (orgs.length > 1) return { kind: 'refuse', reason: `上の folder（${dirname(team)}）に組織が ${orgs.length} つ（${orgs.join('・')}）在るので、どれにつなぐかを決められません。--org-name <名> で選んで打ち直してください` };
  }
  const name = options.name ?? teamConfig.director ?? DEFAULT_ORG_NAME;
  if (!OWNER_NAME.test(name) || name === '.' || name === '..') return { kind: 'refuse', reason: `組織の folder の名 ${JSON.stringify(name)} は使えません（英数字・.・_・- の 128 字まで）` };
  if (teamConfig.director !== undefined && teamConfig.director !== name) return { kind: 'refuse', reason: `班の設定の director は ${JSON.stringify(teamConfig.director)} です。別の名 ${name} で組むなら、先に班の設定（${teamFile}）の director を直してください` };
  const org = join(dirname(team), name);
  if (org === team) return { kind: 'refuse', reason: `組織の folder の名 ${name} が、打った folder の名と同じです。--org-name で別の名を選んでください` };
  let linkOnly = false;
  if (existsSync(org)) {
    if (isOrg(org)) linkOnly = true;
    else if (!statSync(org).isDirectory() || readdirSync(org).length > 0) {
      return { kind: 'refuse', reason: `隣の ${org} は、組織でない物がもう使っているので、書きません。別の名にするなら --org-name <名> を付けて打ち直してください` };
    }
  }
  const stateEnv = { ...options.env, ROSTER_STATE: undefined };
  const oldState = orgStateDir(team, stateEnv);
  return {
    kind: 'make',
    team,
    org,
    name,
    linkOnly,
    teamFile,
    teamText,
    teamCastlist: teamConfig.castlist,
    castlist: linkOnly ? readRolesConfig(rolesConfigFile(org)).castlist ?? SUGGESTED_URL : teamConfig.castlist ?? SUGGESTED_URL,
    directorBefore: teamConfig.director,
    oldState: existsSync(oldState) ? oldState : undefined,
    stateDir: orgStateDir(org, stateEnv),
  };
}

/** 班の設定に足す欄（director が違えば director、castlist が無ければ組織と同じ castlist。review-1 の指摘 2）。 */
const teamAdds = (plan: OrgPlan): [string, string][] => [
  ...(plan.directorBefore === plan.name ? [] : [['director', plan.name] as [string, string]]),
  ...(plan.teamCastlist === undefined ? [['castlist', plan.castlist] as [string, string]] : []),
];

/** 案の行（[y/N] の前に出す。setup --check も出す）。 */
export function orgPlanLines(plan: OrgPlan): string[] {
  return [
    `組織が見つかりません。この folder（${plan.team}）を班にし、${plan.linkOnly ? `隣の組織 ${plan.org} につなぐ` : `隣に組織の folder ${plan.org} を作る`}案:`,
    ...(plan.linkOnly ? [] : [`  組織の設定を作る: ${rolesConfigFile(plan.org)} に { "castlist": "${plan.castlist}", "org": true }（castlist は${plan.teamCastlist === undefined ? '班に無いので既定の値' : '班の設定の値を写す'}）`]),
    teamAdds(plan).length === 0
      ? `  班の設定は替えない（director はもう "${plan.name}"）`
      : `  班の設定に足す: ${plan.teamFile} に ${teamAdds(plan).map(([k, v]) => `"${k}": "${v}"`).join('・')}${plan.teamText === undefined ? '（file を作る）' : '（ほかの欄はそのまま）'}`,
    '  castlist は班の設定にも置く（班の TPM メンバーとメンバーは、班の設定の castlist だけを読む）',
    `  書く前の控えと記録の行: ${join(plan.stateDir, ORG_HISTORY)}・${ORG_CHANGES}（roster infra adopt と同じ形）`,
    `  この後、${dirname(plan.team)} の下のほかの folder で打つ roster start も、この組織で Director を起こす`,
    ...(plan.oldState === undefined ? [] : [`  前の 1 班の状態の folder（${plan.oldState}。名簿・ページ）は引き継がない。動いているメンバーがいれば、先に閉じる`]),
    `  名を替えるなら --org-name <名>。手で組むなら ${ORG_STEPS_URL}`,
  ];
}

/**
 * 端末でない roster start（--print・script から）の 1 行: 聞かずに今までどおり TPM メンバーの 1 行を出すので、組める所だけ、端末で打つ道を知らせる。
 * 組織が在る・組めない所（home の外の試験の folder など）では出さない。
 */
export function orgHint(given: string, options: OrgPlanOptions): string[] {
  const plan = planOrg(given, options);
  if (plan?.kind !== 'make') return [];
  return [`組織が見つかりません。端末で roster start（か roster setup）を打つと、この folder を班にし、${plan.linkOnly ? `隣の組織 ${plan.org} につなぐ` : `隣に組織 ${plan.org} を組む`}案を出して [y/N] を聞きます（${ORG_STEPS_URL}）`];
}

/** 組織の設定の新しい字。 */
const orgText = (plan: OrgPlan, now: Date): string =>
  `// ${plan.name}: 組織（Director の project）の設定。roster の入口が組んだ（${now.toISOString().slice(0, 10)}・班 ${basename(plan.team)} から）\n{\n  "castlist": ${JSON.stringify(plan.castlist)},\n  "org": true\n}\n`;

/** 書く前の控えに写す、組織の設定の字（組織の設定は無かった）。 */
const NO_ORG_CONFIG = '// 組織の設定は無かった（roster の入口が組織を組む前）\n{}\n';

/** 2 つの字の設定の、一番外の欄のうち、足した欄（except）のほかで違う物の名。 */
function otherFields(before: Record<string, unknown>, after: Record<string, unknown>, except: Set<string>): string[] {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(k => !except.has(k) && JSON.stringify(before[k]) !== JSON.stringify(after[k]));
}

/**
 * 案のとおりに書く（roster infra adopt と同じ形）: 書いた後の字を一時の file で読めるか・班の設定のほかの欄が替わらないかを確かめ、
 * 組織の状態の folder の infra-history/ の時刻の folder に書く前の設定を写し、組織の設定・班の設定を書き、infra-changes.jsonl に 1 行足す。出す行を返す。
 */
export function writeOrg(plan: OrgPlan, o: { env: NodeJS.ProcessEnv, now: Date, via: 'start' | 'setup' }): string[] {
  const note = `roster ${o.via} の入口で組織を組んだ（${o.now.toISOString().slice(0, 10)}）`;
  const adds = teamAdds(plan);
  const added = new Set(adds.map(([k]) => k));
  const teamNext = adds.length === 0 ? undefined : editRolesConfig(plan.teamText ?? '', { add: {}, merge: {}, ...(added.has('director') ? { director: plan.name } : {}), ...(added.has('castlist') ? { castlist: plan.castlist } : {}) }, note);
  const orgNext = plan.linkOnly ? undefined : orgText(plan, o.now);
  // 書いた後の字を確かめる（一時の file。読めない・班のほかの欄が替わるなら、何も書かない）。
  const checks: [string, string][] = [...(teamNext === undefined ? [] : [[plan.teamFile, teamNext] as [string, string]]), ...(orgNext === undefined ? [] : [[rolesConfigFile(plan.org), orgNext] as [string, string]])];
  for (const [file, text] of checks) {
    // 隣に置ける時は隣に（設定の中の相対の path を同じ folder で読む。adopt と同じ）、まだ folder が無ければ一時の folder に（確かめる前に folder を作らない）。
    const scratch = existsSync(dirname(file)) ? undefined : mkdtempSync(join(tmpdir(), 'roster-org-'));
    const tmp = join(scratch ?? dirname(file), `.${basename(file)}.roster-${process.pid}.tmp`);
    writeFileSync(tmp, text);
    try {
      readRolesConfig(tmp);
      if (file === plan.teamFile) {
        const changed = otherFields(plan.teamText === undefined ? {} : rawConfig(plan.teamFile), rawConfig(tmp), added);
        if (changed.length > 0) throw new TpmError(`書くと班の設定のほかの欄が替わる（${changed.join('・')}）ので、書きません`);
      }
    }
    finally {
      rmSync(scratch ?? tmp, { recursive: true, force: true });
    }
  }
  const state = new State(plan.stateDir);
  const historyRoot = join(state.dir, ORG_HISTORY);
  const history = makeHistoryDir(historyRoot, o.now);
  const historyDir = join(historyRoot, history);
  writeFileSync(join(historyDir, 'config.jsonc'), plan.linkOnly ? readFileSync(rolesConfigFile(plan.org), 'utf8') : NO_ORG_CONFIG);
  if (plan.teamText !== undefined) writeFileSync(join(historyDir, TEAM_HISTORY_FILE), plan.teamText);
  // 班の設定を先に、組織の設定を後に書く（班だけが書けた時は、班の director が名指す隣の folder がまだ組織でないので、打ち直すと同じ案がまた出る）。
  // 組織の設定が書けなければ、班の設定を書く前の字に戻して投げる（組織だけ・班だけが残り、記録から追えない形にしない。review-3 の指摘 2）。
  if (teamNext !== undefined) writeAtomic(plan.teamFile, teamNext);
  if (orgNext !== undefined) {
    try {
      writeAtomic(rolesConfigFile(plan.org), orgNext);
    }
    catch (e) {
      if (teamNext !== undefined) {
        if (plan.teamText === undefined) rmSync(plan.teamFile, { force: true });
        else writeAtomic(plan.teamFile, plan.teamText);
      }
      throw new TpmError(`組織の設定（${rolesConfigFile(plan.org)}）を書けなかったので、班の設定を書く前の字に戻した: ${(e as Error).message}`);
    }
  }
  const detail = [
    plan.linkOnly ? `組織の設定は替えていない（${rolesConfigFile(plan.org)} はもう組織）` : `組織の設定を作った: castlist ${plan.castlist}・org true（組織の前の値: 設定が無かった）`,
    `castlist: 組織 ${plan.castlist}・班 ${plan.teamCastlist ?? plan.castlist}（班の前の値: ${plan.teamCastlist ?? '無し。組織と同じ値を書いた'}。班の欄は残す: 班の TPM メンバーとメンバーは班の設定の castlist だけを読む）`,
    `director: 班 ${plan.team} の設定${plan.directorBefore === plan.name ? `は替えていない（もう ${plan.name}）` : `に ${plan.name} を足した（前の値: ${plan.directorBefore ?? '無し'}）`}・file ${plan.teamText === undefined ? 'を作った' : 'のほかの欄はそのまま'}`,
  ];
  const row: InfraChange = { at: o.now.toISOString(), ...actor(o.env), kind: 'org-create', org: plan.org, detail, from: plan.team, note, history };
  state.append(ORG_CHANGES, row);
  return [
    `組織を組んだ: ${plan.org}`,
    ...detail.map(d => `  ${d}`),
    `  書く前の控え: ${historyDir}`,
    `  戻す: HUMAN が Claude Code の外の terminal で、${plan.linkOnly ? '' : `${rolesConfigFile(plan.org)} を消し、`}${plan.teamText === undefined ? `${plan.teamFile} を消す` : `${join(historyDir, TEAM_HISTORY_FILE)} を ${plan.teamFile} へ写す`}`,
  ];
}

/** 問いの流れの答え: none = 組織がもう在る（何もしない）・made = 組んだ・declined = N・refused = 組めない・abort = Ctrl-C。 */
export type OrgOffer = 'none' | 'made' | 'declined' | 'refused' | 'abort';

/** 問いの流れに渡す物。 */
export interface OrgOfferOptions extends OrgPlanOptions {
  given: string
  via: 'start' | 'setup'
  now: Date
  /** [y/N] を聞く。 */
  ask: (prompt: string) => Promise<YesNo>
  /** 1 行を出す（stderr。頭の「roster: 」は呼ぶ側が付ける）。 */
  say: (line: string) => void
}

/** 組織が見つからなければ案を出して [y/N] を聞き、y なら書く（HUMAN の端末で打った roster start・roster setup だけが呼ぶ）。 */
export async function offerOrg(o: OrgOfferOptions): Promise<OrgOffer> {
  const plan = planOrg(o.given, o);
  if (plan === undefined) return 'none';
  if (plan.kind === 'skip') {
    o.say(`組織を組む案を出しません: ${plan.reason}`);
    return 'none';
  }
  if (plan.kind !== 'make') {
    o.say(`${plan.reason}。手順: ${ORG_STEPS_URL}`);
    return 'refused';
  }
  for (const line of orgPlanLines(plan)) o.say(line);
  const answer = await o.ask(`この案で組織を組みますか？ [y/N] `);
  if (answer !== 'yes') {
    o.say(`何も書いていません${o.via === 'start' ? '（Director も TPM メンバーも起こしていません）' : ''}。組織を組んでから、もう 1 度打ってください。手順: ${ORG_STEPS_URL}`);
    return answer === 'abort' ? 'abort' : 'declined';
  }
  try {
    for (const line of writeOrg(plan, o)) o.say(line);
  }
  catch (e) {
    o.say(`書けませんでした（${(e as Error).message}）。手順: ${ORG_STEPS_URL}`);
    return 'refused';
  }
  return 'made';
}
