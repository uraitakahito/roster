// TPM メンバーが打つ命令: 名乗る（tpmHello。roster hello から呼ばれる）・名簿を見る（roles）・Key を作る（newKey。ローカルの課題と、共有の課題の対）・課題をメンバーに振る（assign）・閉じる（close）。
import { docMismatchLines, DOC_MISMATCH_LABEL } from '../doc-mismatch.ts';
import { existsSync, realpathSync } from 'node:fs';
import { basename } from 'node:path';
import { assertSummary, briefPrNow } from '../brief.ts';
import { requireUp } from '../castlist.ts';
import { currentSessionRef } from '../session.ts';
import { composeSkillSets, describeTrackers, OWN_LABEL, readConfigSources, readRolesConfig, rolesConfigFile, trackerNote, skippedWarnings, sourceLabel, type ConfigSource } from '../config.ts';
import { subordinateTeams } from '../org.ts';
import { orgWarnings } from '../org-infra.ts';
import type { Context } from '../context.ts';
import { envOf, legacyEnvNotice } from '../env.ts';
import { DIRECTOR_TITLE, HUMAN_DIRECT, humanDirectOfKey, isHumanDirect, isTpmRole, modelStatus, TPM_ROLES, ROLES, TPM_COLOR, TPM_MARK, TPM_TITLE, WAIT, type RoleName, type TpmRole } from '../protocol.ts';
import { lastAuditLine } from '../audits.ts';
import { assertCliReady, cliFor } from '../codex.ts';
import { openLine } from '../incidents.ts';
import { openReviews } from '../reviews.ts';
import { resolveSettings } from '../settings.ts';
import { removePlace } from '../review-place.ts';
import { reviewStop } from '../review-run.ts';
import { actorOf, callLocalIssues, isLocalKey, LOCAL_KEY } from '../local-issues.ts';
import { allRoles, assertKey, assertOwnTeam, sweepsOrg, topTpm, isAlive, isRepoMember, isStaffKey, MAX_REPO_MEMBERS, OLD_TASK_KEY, readRole, removeRole, repoMembers, requireTpmSide, staffKey, subjectOfStaffKey, subordinateAssign, writeRole, HUMAN_BOSS, type RoleRecord } from '../roster.ts';
import { readSkillSets, skillSetDir, TpmError } from '../skill-sets.ts';
import { tpmKey } from '../command.ts';
import { rowKeyOf, tpmRoleOf } from '../self.ts';
import { forgetStatus, presentLines, putWait, shownWait, sweepStatus } from '../status.ts';
import { insideJiraFence } from '../tracker/outside.ts';
import { route } from '../tracker/routed.ts';
import { NoPort } from '../transport/ports.ts';
import { castlistHello, closeLaunch, sweep } from './castlist.ts';
import { MCP_ROLES, MCP_ROLES_FIELD, mcpWarning, probeAll, memberServers, optInAllows } from '../mcp.ts';
import { startIssue } from './issue.ts';
import { issueCopy, launch, roleDefaults } from './launch.ts';
import { clearMember, nameOfRole, seenOfRole, tidyMail } from './mail.ts';
import { stopChromesOf } from './chrome.ts';
import { chromePatrol } from './chrome-patrol.ts';
import { hourMinute, minutesSince, staleMail, stuckByName } from './stale-mail.ts';
import { reviveStoppedStaff } from './codex-stopped.ts';
import { claudeStopped } from './claude-stopped.ts';
import { heavyNotices } from './heavy-notices.ts';
import { doneParts, makePair, type MadePair, openParts, pairKeyOf, syncPairOf, trackerIssueOf } from './task.ts';
import { newSubMark, outNameLine, type OutName } from '../out-name.ts';
import { pushLaunch, tidyUsage } from './usage.ts';
import { assertBriefAsks, assertRead, assertSettled, brief, briefCause, issueCopyLine, recordLaunchAsk } from './messages.ts';
import { chooseCause, openCauses, type CauseFlags } from './route.ts';
import { pageFolder } from './page.ts';
import { markBrief } from './review-marks.ts';
import { launchStaff, markBriefed, markDelivered, putStaffBrief, relabelStaff, STAFF, staffSubject } from './staff.ts';

/**
 * TPM 側の行の居場所に見せる題（`<project の folder の名>｜Technical Program Manager`）。
 * project をいくつも動かすと、居場所の一覧に TPM メンバーが並ぶので、頭に project の名を出して見分ける（一覧は題の尻を切るので、名は頭に置く。t-kt2v）。
 * Director は、尻を Director of Engineering にする（t-sgnw）。見せる字だけに足す: メッセージの差出人の名（TPM_TITLE）と宛先は変えない。
 */
export const tpmShownTitle = (project: string, role: TpmRole = 'tpm'): string => `${basename(project)}｜${role === 'director' ? DIRECTOR_TITLE : TPM_TITLE}`;

/** 名乗った TPM 側の行の題（名簿の行の title。行が無ければ、project から既定の題を組む）。Director との道の送り手の名に使う。 */
export const recordedPaneTitle = (record: { project: string, title?: string }): string => record.title ?? tpmShownTitle(record.project);

/**
 * TPM 側の行が名乗る（役が tpm・director の roster hello。roster start が $ROSTER_KEY・$ROSTER_ROLE を渡す）: 居場所の題と状態を出し、
 * 自分の名簿の行に宛先・居場所の印・名乗った時刻を書く（行が無ければ作る。t-wr54）。続けて名簿を出す。
 * 状態の model は、旗が無ければ起こす 1 行と同じ決め方（resolveSettings）。effort は、旗が無ければ Claude Code が入れる $CLAUDE_EFFORT（実際の effort）を旗と同じに扱う。
 * castlist を設定していれば、名乗りを送り、`セッション: <名>` の行を頭に出す（castlist が止まっていれば、名乗らずに止まる）。設定していなければ、警告の枠を頭に出す。
 * 設定の mcp 欄で宣言した MCP の server につながらなければ、その警告の枠も頭に出す（mcp.ts の mcpWarning）。
 */
export async function tpmHello(ctx: Context, options: { model?: string, effort?: string } = {}): Promise<string[]> {
  const key = rowKeyOf(ctx.env);
  const role = tpmRoleOf(ctx.env);
  if (key === undefined || role === undefined) throw new TpmError('Director と 1 班の TPM メンバーは HUMAN の roster start で、班の TPM メンバーは Director の roster assign tpm/<班> --role tpm --cwd <班の folder> で起こします（$ROSTER_KEY と、役 tpm・director の $ROSTER_ROLE が無い session は、TPM メンバーとして名乗れません）');
  const settings = resolveSettings('tpm', { flags: { model: options.model, effort: options.effort ?? ctx.env.CLAUDE_EFFORT }, env: ctx.env });
  const greeting = [...await castlistHello(ctx), ...mcpWarning(ctx.config.mcp, await probeAll(memberServers(ctx.config.mcp).servers, ctx.env)), ...orgWarnings(ctx.config), ...skippedWarnings(ctx.config), ...trackerNote(ctx.config)];
  // TPM メンバーの居場所は利用者が作るので、宛先は名乗る時に、自分の居る道具（環境変数の印で選ぶ。設定の transport ではない）に聞き、居場所の印と一緒に覚える（後の命令は道具に聞かない）。
  const runtime = ctx.ports.here(ctx.env).runtime;
  const address = runtime.self();
  const seat = runtime.seat(ctx.env);
  // 題・色も、名乗る時に自分で付ける。
  const title = tpmShownTitle(ctx.project, role);
  const painted = presentLines(ctx, address, { title, color: TPM_COLOR, mark: TPM_MARK, model: modelStatus(settings.model, settings.effort) });
  putWait(ctx, address, WAIT.work('起動'));
  const had = readRole(ctx, key);
  const launch = envOf(ctx.env, 'LAUNCH');
  writeRole(ctx, {
    key,
    role,
    title,
    cwd: had?.cwd ?? ctx.project,
    team: had?.team ?? ctx.project,
    boss: had?.boss ?? HUMAN_BOSS,
    addDirs: had?.addDirs ?? [],
    model: settings.model,
    effort: settings.effort,
    permissionMode: settings.permissionMode,
    address,
    ...(seat === undefined ? {} : { seat }),
    helloAt: ctx.now().toISOString(),
    ...(launch === undefined ? {} : { launch }),
  } satisfies RoleRecord);
  const legacy = legacyEnvNotice(ctx.env).map(line => `${line}（HUMAN に伝える）`);
  // 渡せない物・期限切れを記録して出し、名簿に無い受け手の取り口を掃く。
  // 組織の片付けは、組織の上の TPM 側の行だけがする（部下の TPM メンバーと競らないように。t-wr54 の決め事 11）。
  const sweeps = sweepsOrg(ctx);
  const mail = sweeps ? [...await tidyMail(ctx, { sweep: true }), ...sweepStatus(ctx)] : [];
  // 届かない頼みの見回り（部下の TPM メンバーは自分の班の行だけ、Director は組織の全て。名乗る時はいつも見る。t-6294・台帳 #2708）。
  const stale = await staleMail(ctx, { sweep: true });
  // 残った Chrome の見回り（同じ範囲。t-qsn6・台帳 #2723）。
  const chrome = await chromePatrol(ctx, { sweep: true });
  // Claude Code の枠・credits が切れて止まったメンバーと、model が自分で替わったメンバーの見回り（同じ範囲。AI-131）。
  const claude = await claudeStopped(ctx, { sweep: true });
  // resource-scheduler の知らせの見回り（同じ範囲。サービスの道の間だけ。AI-130 の段 12）。
  const notices = await heavyNotices(ctx, { sweep: true });
  // まだ送っていないセッションのトークンの数を、castlist へ取り込む（1 時間に 1 度。誤りでも止めない）。Codex CLI の会話の記録の読めない所を台帳に書いたら、その行を出す。
  const usage = sweeps ? await tidyUsage(ctx) : [];
  // Codex の枠切れで止まったレビューのメンバーを起こし直す（t-a7ub）。
  const revived = await reviveStoppedStaff(ctx);
  return [...greeting, `TPM メンバーの宛先: ${address}`, ...painted, ...configLines(ctx), ...legacy, ...mail, ...stale, ...chrome, ...claude, ...notices, ...usage, ...revived, ...await roles(ctx)];
}

/** 既定で埋めた値には「（既定）」を付ける（設定に書いた値と見分けるため）。 */
const orDefault = (source: ConfigSource, field: string, value: string): string => source.written.includes(field) ? value : `${value}（既定）`;

/** 設定 1 つに書いてある物（「課題管理: jira・infra: pagetray」）。file が無ければ、その path と「無い」。 */
function sourceSummary(ctx: Context, source: ConfigSource): string {
  if (!source.exists) return `${source.file}（無い）`;
  const roles = Object.keys(source.config.roles);
  const skillSets = readSkillSets(source.file, ctx.root);
  const parts = [
    ...(source.written.includes('tracker') ? [`課題管理: ${source.config.tracker}`] : []),
    // 直下の folder の infra は守りに読まない（守りの宣言の正は組織の設定。local-13 の段 5）。
    ...(Object.keys(source.config.infra).length === 0 ? [] : [`infra: ${Object.keys(source.config.infra).join('・')}${source.name === '' ? '' : '（読まない。守りは組織の設定とこの folder の設定で決まる。差は roster infra diff）'}`]),
    ...(skillSets.length === 0 ? [] : [`skill-sets: ${skillSets.join('・')}`]),
    ...(source.config.onDocMismatch === undefined ? [] : [`食い違い: ${DOC_MISMATCH_LABEL[source.config.onDocMismatch]}`]),
    // TPM メンバーの居場所の題は project の folder の設定で 1 つ。直下の folder の値は読まない。
    ...(source.name === '' || source.config.org === undefined ? [] : [`組織: ${source.config.org ? 'はい' : 'いいえ'}（読まない。組織はこの folder の設定で決まる）`]),
    ...(source.name === '' || source.config.director === undefined ? [] : [`上司の Director: ${source.config.director}（読まない。この folder の設定で決まる）`]),
    ...(roles.length === 0 ? [] : [`メンバーの既定: ${roles.join('・')}`]),
    // 連携は project の folder の設定で 1 つ。直下の folder に違う値があっても読まない。
    ...(source.name !== '' && source.written.includes('transport') && source.config.transport !== ctx.config.transport ? [`連携: ${source.config.transport}（読まない。連携はこの folder の設定で決まる）`] : []),
  ];
  return parts.join('・') || '道具の欄は無い';
}

/**
 * TPM メンバーの名乗りに出す設定の行。どの値がどの設定から来たかを出す（値だけを出すと、設定が無いための既定を「設定の値」と読み違える）。
 * 直下の folder の設定を合わせていなければ、設定の file と値の 2 行。合わせていれば、設定ごとの中身と、Key の形ごとの記録の先。
 */
export function configLines(ctx: Context): string[] {
  const { sources, trackers, transport, infra } = ctx.config;
  const [own, ...folders] = sources;
  if (own === undefined) return [];
  const transportLine = `連携: ${orDefault(own, 'transport', transport)}`;
  // TPM メンバーの居場所の題は、書いた時だけ出す（t-sgnw）。
  const title = [
    ...(ctx.config.org === undefined ? [] : [`組織: ${ctx.config.org ? 'はい（roster start が Director を起こす）' : 'いいえ'}（org）`]),
    // 上司の Director の project（t-pdu8 の C2）。ここでは読んで出すだけ（組織を探す時と、部下の TPM を起こす時の判じには使う。config.ts の director の注釈）。
    ...(ctx.config.director === undefined ? [] : [`上司の Director: ${ctx.config.director} の project の TPM メンバー（director。指示は tpm/SKILL.md の「上司の指示」で読む）`]),
  ];
  if (folders.length === 0) {
    return [`設定: ${own.file}${own.exists ? '' : '（無いので既定）'}`, `課題管理: ${orDefault(own, 'tracker', own.config.tracker)}・${transportLine}`, ...title, ...docMismatchLines(ctx.config)];
  }
  const declared = (found: ConfigSource[], tool: string): string => found.length === 0 ? '宣言した設定が無い（記録しない）' : `${tool}（${found.map(sourceLabel).join('・')}）`;
  const github = trackers.github.length > 1
    ? `決まらない（github の設定が 2 つ以上: ${trackers.github.map(sourceLabel).join('・')}。この folder の設定の folders で 1 つに絞る。HUMAN に伝える）`
    : declared(trackers.github, 'github');
  const envs = Object.entries(infra).map(([name, env]) => `${name}（${(env.from ?? []).join('・')}）`);
  return [
    '設定（この folder と直下の folder を合わせた物）:',
    ...sources.map(s => `- ${sourceLabel(s)}  ${sourceSummary(ctx, s)}`),
    `課題管理: Jira の Key（AI-12 の形）→ ${declared(trackers.jira, 'jira')}／gh- の Key → ${github}／local- の Key → local（local-issues。記録は書かない）／t- の Key → 記録しない`,
    transportLine,
    ...title,
    ...(envs.length === 0 ? [] : [`infra: ${envs.join('・')}（手続きは roster infra list）`]),
    ...docMismatchLines(ctx.config),
  ];
}

/** 課題の記録の先（「jira（roster の設定）」）。project の folder 自身の設定なら道具の名だけ。 */
export function recordingTo(ctx: Context, issue: string): string {
  const to = route(ctx.config.trackers, ctx.exec, issue);
  if (to === undefined) return 'none';
  if (to.tool === 'local') return 'local';
  return sourceLabel(to.source) === OWN_LABEL ? to.tool : `${to.tool}（${sourceLabel(to.source)} の設定）`;
}

/**
 * Director の名簿の頭の行: 部下の班（組織の隣の folder のうち、設定の欄 director が組織を名指す物。org.ts の subordinateTeams）。
 * Director の名乗り（tpmHello）も終わりに名簿を出すので、同じ行が出る。Director が班を自分で探さないように（AI-151）。
 */
function teamsLines(ctx: Context): string[] {
  if (tpmRoleOf(ctx.env) !== 'director') return [];
  const teams = subordinateTeams(ctx.project);
  return [`部下の班: ${teams.length === 0 ? `無し（班の設定に "director": "${basename(ctx.project)}" を書く）` : teams.join('・')}`];
}

/** 名簿を、実際に動いている居場所と突き合わせて出す。状態の字は、roster の state から読む（道具から読み返さない）。 */
export async function roles(ctx: Context): Promise<string[]> {
  // 落ちた session の推しの幕引き（castlist があり、居場所の口が id を持てば）。
  const swept = await sweep(ctx);
  // 自分の行（名乗った TPM 側の行）は出さない（名簿は、自分が受け持つ者の一覧）。
  const own = rowKeyOf(ctx.env);
  const records = allRoles(ctx).filter(r => r.key !== own);
  // 台帳に未決の件があれば、名簿の終わりに 1 行出す（見直しを忘れないため）。
  const teams = teamsLines(ctx);
  if (records.length === 0) return [...teams, '名簿: メンバーはいない', ...swept, ...lastAuditLine(ctx), ...openLine(ctx)];
  // 居場所の一覧を 1 度聞き、載っていない宛先だけを名指して聞く（一覧は、道具によっては自分の窓の分しか返さない）。
  // 道具が答えなくても、名簿は出す（道具を 2 つ使う間、片方が落ちても、もう片方のメンバーを見られるように）: 一覧は早道なので、落ちたら空として続ける。
  // 名指して聞いた道具が答えなければ、その道具の行だけ「分からない」と出し、同じ道具の残りの行は聞き直さない（打ち直しの待ちを行の数だけ重ねない）。
  const listed = new Set<string>();
  const down = new Map<string, string>();
  try {
    for (const s of ctx.ports.launch.runtime.list()) listed.add(s.address);
  }
  catch (e) {
    if (!(e instanceof TpmError)) throw e;
  }
  // 受け箱に 15 分より長く残っている物（届いていない）を、行ごとに出す（t-6294）。配りの口が応えなければ出さない。
  const stuck = await stuckByName(ctx);
  return [...teams, '名簿:', ...records.map((r) => {
    const tool = r.address?.split(':', 1)[0] ?? '';
    if (r.address !== undefined && !listed.has(r.address) && !down.has(tool)) {
      try {
        if (isAlive(ctx, r.address)) listed.add(r.address);
      }
      catch (e) {
        if (!(e instanceof TpmError)) throw e;
        down.set(tool, e.message.split('\n', 1)[0] ?? '');
      }
    }
    const alive = r.address !== undefined && listed.has(r.address);
    const unknown = alive ? undefined : down.get(tool);
    const wait = alive && r.address !== undefined ? shownWait(ctx, r.address) : undefined;
    const gone = isHumanDirect(r.role)
      ? `消えた（居場所が無い。起こし直すのは HUMAN: ${HUMAN_DIRECT[r.role].start}）`
      : isTpmRole(r.role)
        ? (r.boss === undefined || r.boss === HUMAN_BOSS ? '消えた（居場所が無い。起こし直すのは HUMAN: roster start）' : `消えた（居場所が無い。起こし直すのは Director: ${subordinateAssign(r)}）`)
        : isRepoMember(r)
          ? `消えた（居場所が無い。${r.subject ?? ''} の Tech Lead メンバーが roster member add で起こし直すか、roster member close で名簿から消す）`
          : '消えた（居場所が無い。roster assign で起こし直すか、roster close で名簿から消す）';
    const where = alive ? `${r.address}（${wait ?? '状態なし'}）` : unknown === undefined ? gone : `${r.address}（居るか分からない。道具が答えない: ${unknown}）`;
    const name = nameOfRole(r);
    const box = name === undefined ? undefined : stuck.get(name);
    const late = box === undefined ? '' : `  届いていない ${box.n} 通（最も古い ${hourMinute(box.oldest)}・${minutesSince(ctx, box.oldest)} 分）`;
    return `- ${r.key}  ${r.title}  ${where}${late}${r.dismissed ? `  dismiss 済み（${r.dismissed === 'handover' ? '交代' : '終わり'}）` : ''}${r.brief ? `  依頼書: ${r.brief}` : ''}${r.issuePage ? `  課題の写し: ${r.issuePage}` : ''}`;
  }), ...swept, ...lastAuditLine(ctx), ...openLine(ctx)];
}

/** ローカルの課題の Key なら小文字にする（ほかの Key はそのまま）。 */
const lowerLocal = (key: string): string => (isLocalKey(key) ? key.toLowerCase() : key);

/** `roster key` の旗（--title か --pair のどちらか 1 つ）。 */
export interface KeyOptions {
  /** ローカルの課題の題（local-issues の課題の題）。 */
  title?: string
  /** 親のローカルの課題（local-12 の形）。 */
  parent?: string
  /** 対を作る共有の課題（Jira の ABC-12・GitHub の owner/repo#12・gh-12。t-ga44）。 */
  pair?: string
}

/** roster key の答え: 作った Key と、添える行（stderr に出す。Key だけを stdout に出し、$(roster key …) で受けられるようにする）。 */
export interface NewKey {
  key: string
  notes: string[]
}

/**
 * ローカルの課題を local-issues に作り（CreateIssue。状態 todo・本文は空・書いた人は名簿の Key）、その Key（local-12）を返す（TPM 側だけ。t-ga44 の plan-7 の「2.」）。
 * 番号は local-issues が採るので選べない。名簿の行・置き場のページの folder（前に使った Key）と重なれば止まる（local-issues の DB を作り直すと、番号が 1 から振り直されるため）。
 * 応えない時は、作れていないかを見てから打ち直すよう出す（CreateIssue は送り直すと 2 つできうる）。
 */
export async function newKey(ctx: Context, options: KeyOptions): Promise<NewKey> {
  requireTpmSide(ctx, 'roster key');
  if (options.pair !== undefined) {
    if (options.title !== undefined || options.parent !== undefined) throw new TpmError('--pair には --title・--parent を付けません（対の題は Jira・GitHub の題。対は親を持たずに作る）');
    return await pairKey(ctx, options.pair);
  }
  const title = (options.title ?? '').trim();
  if (title === '') throw new TpmError('--title にローカルの課題の短い題を書いてください（local-issues の課題の題になる）');
  const parent = options.parent?.toLowerCase();
  if (parent !== undefined && !LOCAL_KEY.test(parent)) throw new TpmError(`--parent はローカルの課題の Key（local-12 の形）にしてください: ${options.parent}`);
  const out = await callLocalIssues(ctx, 'CreateIssue', (c, api, o) => c.send(new api.CreateIssueCommand({ title, actor: actorOf(ctx.env), ...(parent === undefined ? {} : { parent }) }), o), '打ち直す前に、roster task list で作れていないかを見る（CreateIssue は送り直すと 2 つできうる）');
  const key = out.issue?.key ?? '';
  if (!LOCAL_KEY.test(key)) throw new TpmError(`local-issues の答えの番号が local-12 の形ではありません（${key === '' ? '無い' : key}）。roster task list で作れたかを見て、roster ask tpm で知らせてください`);
  if (readRole(ctx, key) !== undefined || existsSync(pageFolder(ctx, key))) {
    throw new TpmError(`${key} を作りましたが、名簿の行か置き場のページの folder（前に使った Key）と重なります（local-issues の DB を作り直して、番号が 1 から振り直された時に起きる）。${key} では振らずに roster task status ${key} done で閉じ、HUMAN に知らせてください`);
  }
  // local-issues のバージョンが古い（0.3.0 より前）と、親の欄を黙って捨てる。
  const notes = parent !== undefined && out.issue?.parent !== parent ? [`親を付けられなかった: ${key}（local-issues の答えに親 ${parent} が無い。local-issues のバージョンが 0.3.0 より古いかを roster task show ${key} で見る）`] : [];
  return { key, notes };
}

/**
 * 共有の課題（Jira・GitHub）の対を出す（roster key --pair。t-ga44 の plan-7 の「2.」）: Jira・GitHub を読み（acli・gh。読めなければ作らない）、対が無ければ作り
 * （題は外の題の頭の 200 字）、在ればその番号を出す（同じ Key に 2 つ作らない）。TPM メンバーは出た local-N で roster assign を打つ。
 * 番号が名簿の行か置き場のページの folder と重なれば止まる（newKey と同じ。在った番号は、今動く対の課題の行なら通す。clashes）。
 */
async function pairKey(ctx: Context, key: string): Promise<NewKey> {
  if (insideJiraFence(ctx.env)) throw new TpmError('Codex CLI の囲いの中では、外の課題を読めないので対を作れません（TPM メンバーが打つ）');
  const counterpart = await pairKeyOf(ctx, key);
  const made = await makePair(ctx, counterpart);
  if (await clashes(ctx, made)) {
    throw new TpmError(`${made.key} は ${made.counterpart} の対${made.made ? 'として作りました' : 'としてもう在りました'}が、名簿の行か置き場のページの folder（前に使った Key）と重なります（local-issues の DB を作り直して、番号が 1 から振り直された時に起きる）。${made.key} では振らずに HUMAN に知らせてください`);
  }
  return { key: made.key, notes: [made.made ? `対を作った: ${made.key} ↔ ${made.counterpart}` : `対はもう在った: ${made.key} ↔ ${made.counterpart}`, ...made.lines] };
}

/**
 * 対の番号が、名簿の行か置き場のページの folder（前に使った Key）と重なるか。新しく作った番号は、どちらかが在れば重なる。
 * 在った番号（409）は、名簿の行の課題管理の課題が対の Key（trackerIssueOf の値）なら、今動く対の課題を引き直しただけなので重ならない。
 * 行が違う課題を持つか、行が無くページの folder だけが在れば重なる。
 */
async function clashes(ctx: Context, made: MadePair): Promise<boolean> {
  const row = readRole(ctx, made.key);
  if (made.made || row === undefined) return row !== undefined || existsSync(pageFolder(ctx, made.key));
  const issue = await trackerIssueOf(ctx, made.counterpart).catch((e: unknown) => {
    if (!(e instanceof TpmError)) throw e;
    return undefined;
  });
  return issue === undefined || row.issue !== issue;
}

/** Jira・GitHub の共有の課題の Key の形か（Jira の ABC-12・GitHub の gh-12・owner/repo#12。ローカルの課題の LOCAL-12 は除く）。 */
const isSharedKey = (key: string): boolean => (!isLocalKey(key) && /^[A-Z][A-Z0-9]+-[1-9][0-9]*$/.test(key)) || /^gh-[1-9][0-9]*$/i.test(key) || /^[A-Za-z0-9_-]+\/[A-Za-z0-9._-]+#[1-9][0-9]*$/.test(key);

/**
 * 共有の課題の Key（Jira・GitHub）をそのまま名簿の Key にして新しく振るのを断る（roster assign の入口。t-ga44 の plan-7 の「2.」: 新しい課題は対の local-N で振る）。
 * 今動く共有の課題（名簿に行が在るか、置き場にページの folder が在る。前に使った Key）は、Key を替えずに済むまで回すので通す。
 * Staff Engineer メンバー・部下の TPM メンバー・Sustaining Engineer メンバー（Key は `<repo>#<番号>`）は見ない。
 */
export function assertNotSharedKey(ctx: Context, key: string, role: RoleName): void {
  if (role === STAFF || role === 'tpm' || role === 'sustaining-engineer' || !isSharedKey(key)) return;
  if (readRole(ctx, key) !== undefined || existsSync(pageFolder(ctx, key))) return;
  throw new TpmError(`${key} は Jira・GitHub の共有の課題の Key です。新しい課題は対の課題の Key で振ります: roster key --pair ${key} で対（local-N）を出し、roster assign <local-N> で振ってください（名簿の課題管理の課題は ${key} になる）`);
}

/** ローカルの課題の対と、親をたどった対（local-issues を読む）。 */
interface PairedOf {
  /** 自分の対の Key。 */
  own?: string
  /** 親をたどった最初の対の Key（自分の対が無い時だけ）。 */
  inherited?: string
}

/** 親をたどる深さの上限（local-issues が輪を断るので、ふつうは届かない）。 */
const MAX_DEPTH = 20;

/** ローカルの課題（local-12）の対と、親をたどった対を読む。読めなければ止める。 */
async function pairedOf(ctx: Context, key: string): Promise<PairedOf> {
  const read = (k: string): Promise<{ counterpart?: string, parent?: string }> => callLocalIssues(ctx, 'GetIssue', (c, api, o) => c.send(new api.GetIssueCommand({ key: k }), o))
    .then(out => ({ ...(out.issue?.counterpart === undefined ? {} : { counterpart: out.issue.counterpart }), ...(out.issue?.parent === undefined ? {} : { parent: out.issue.parent }) }));
  let at = await read(key);
  if (at.counterpart !== undefined) return { own: at.counterpart };
  for (let depth = 0; at.parent !== undefined && depth < MAX_DEPTH; depth++) {
    at = await read(at.parent);
    if (at.counterpart !== undefined) return { inherited: at.counterpart };
  }
  return {};
}

/** 対の子の印を作る（同じ外へ書く名を持つ名簿の行の印と重ならない物）。 */
function freshSubMark(ctx: Context, externalKey: string): string {
  const used = new Set(allRoles(ctx).filter(r => r.externalKey === externalKey).map(r => r.subMark));
  for (let i = 0; i < 100; i++) {
    const mark = newSubMark();
    if (!used.has(mark)) return mark;
  }
  throw new TpmError(`${externalKey} の子の印を 100 回で作れませんでした`);
}

/**
 * ローカルの課題を新しく振る時の、課題管理の課題と外へ書く名（t-ga44）。自分の対が在れば、課題管理の課題は対の Key（違う --issue は断る）、外へ書く名も対の Key。
 * 対が無く親をたどった対が在れば（対の子）、課題管理の課題は自分（--issue が在ればそれ）、外へ書く名は親の対の Key と子の印。どれも無ければ外へ書く名を持たない。
 * 起こし直し（名簿に前の行が在る）は、前の行の外へ書く名を受け継ぐ（動いている課題の名は替えない）。
 */
async function localIssueOf(ctx: Context, key: string, given: string | undefined, before: RoleRecord | undefined): Promise<{ issue: string, out: OutName }> {
  let paired: PairedOf;
  try {
    paired = await pairedOf(ctx, key);
  }
  catch (e) {
    if (!(e instanceof TpmError)) throw e;
    throw new TpmError(`${key} を local-issues から読めません（${e.message}）。対を持つかが分からないので、メンバーは起こしていません`);
  }
  const kept: OutName = before?.externalKey === undefined ? {} : { externalKey: before.externalKey, ...(before.subMark === undefined ? {} : { subMark: before.subMark }) };
  if (paired.own !== undefined) {
    const issue = await trackerIssueOf(ctx, paired.own);
    if (given !== undefined && given !== issue) throw new TpmError(`${key} は ${paired.own} の対の課題なので、課題管理の課題は ${issue} です（--issue ${given} と食い違う）。--issue を外して打ち直してください`);
    return { issue, out: before?.externalKey === undefined ? { externalKey: paired.own } : kept };
  }
  const issue = given ?? key;
  if (before?.externalKey !== undefined) return { issue, out: kept };
  return { issue, out: paired.inherited === undefined ? {} : { externalKey: paired.inherited, subMark: freshSubMark(ctx, paired.inherited) } };
}

/**
 * 続きの【brief】で、ローカルの課題が後から対になっていれば（roster task pair）、名簿の課題管理の課題を対の Key に替え、外へ書く名が無ければ対の Key にする
 * （t-ga44 の plan-7 の「ローカルの課題が先の時」。在る外へ書く名は替えない）。違う --issue は断る。local-issues を読めない時・対の Key を課題管理の課題に
 * できない時は替えずに 1 行出す（続きの依頼書は止めない）。替えた行・出す行を返す。
 */
async function repairLocal(ctx: Context, existing: RoleRecord, given: string | undefined): Promise<string[]> {
  let paired: PairedOf;
  try {
    paired = await pairedOf(ctx, existing.key);
  }
  catch (e) {
    if (!(e instanceof TpmError)) throw e;
    return [`対を確かめられなかった: ${existing.key}（${e.message}）。名簿の課題管理の課題は替えていない`];
  }
  if (paired.own === undefined) return [];
  let issue: string;
  try {
    issue = await trackerIssueOf(ctx, paired.own);
  }
  catch (e) {
    if (!(e instanceof TpmError)) throw e;
    return [`対の Key を課題管理の課題にできなかった: ${existing.key}（${e.message}）。名簿の課題管理の課題と外へ書く名は替えていない`];
  }
  if (given !== undefined && given !== issue) throw new TpmError(`${existing.key} は ${paired.own} の対の課題なので、課題管理の課題は ${issue} です（--issue ${given} と食い違う）。--issue を外して打ち直してください`);
  // 外へ書く名がもう在る行（対の子だった・外の課題が移った）は、名を替えない（開いた PR の branch の頭と食い違わないように）。
  const kept = existing.externalKey;
  if (existing.issue === issue && kept !== undefined) return [];
  const before = existing.issue;
  existing.issue = issue;
  if (kept === undefined) {
    existing.externalKey = paired.own;
    delete existing.subMark;
  }
  return [
    `課題管理の課題を替えた: ${existing.key}（${before ?? '無し'} → ${issue}。対にしたため）`,
    kept === undefined ? outNameLine(existing.key, { externalKey: paired.own }) : `  外へ書く名 ${kept} は替えていない（動いている課題の名）`,
  ];
}

/** `roster assign` の旗。 */
export interface AssignOptions {
  role: RoleName
  /** 居場所の題に付ける短い題（Software Engineer メンバーだけが使う）。 */
  title?: string
  brief?: string
  issue?: string
  cwd?: string
  model?: string
  effort?: string
  permissionMode?: string
  /** 自動の圧縮の窓（トークンの数。200000 以上の整数）。 */
  compactWindow?: string
  /** Code Mode で起こす（--code-mode）。起こすたびに決める（付けずに起こし直すと外れる）。 */
  codeMode?: boolean
  /** 【brief】に添える一言。 */
  note?: string
  /** 続きの【brief】で、済んでいない前の依頼書を取り消す。 */
  supersede?: boolean
  /** 続きの【brief】で、済んでいない前の依頼書を済ませてから、これをさせる。 */
  after?: boolean
  /** 続きの【brief】で、メンバーのまだ応えていない問いを結ばずに（開いたまま）送る（t-b6qd）。 */
  keepOpen?: boolean
  /** 課題の写しを作らずに振る訳（--no-issue-copy の訳）。 */
  noIssueCopy?: string
  /** Tech Lead メンバーが起こしてよい repo のメンバーの数の上限を下げる（--role tech-lead だけ。1〜MAX_REPO_MEMBERS）。 */
  members?: number
  /** 許したメンバーにだけ渡す MCP の server の名（設定の mcp 欄で optIn の物）。false は許しを外す（--no-mcp）。 */
  mcp?: string[] | false
  /** 起こしたメンバーの roster hello を待つ秒。0 なら待たない。 */
  wait: number
  /** 依頼書の元の頼みの id を名指す（--for。route.ts の chooseCause）。 */
  for?: string
  /** 命令が使われていない問いを選んで元の頼みにするのをやめる（--no-cause）。 */
  noCause?: boolean
}

/**
 * 課題をメンバーに振る。同じ Key のメンバーが動いていれば、そのメンバーに【brief】で新しい依頼書を送る（背景を知っているため）。
 * いなければ（居場所が消えていても）起こし、名乗るまで待つ。
 * Staff Engineer メンバー（--role staff-engineer）は、課題のメンバーと並べるために、名簿の Key を `<課題の Key>.staff` にして起こす（subjectKey は、どの役割でも課題の Key）。
 * その依頼書は、課題のメンバーのレビューの頼み（roster ask review）から命令が作る（--brief は受けない）。いつもは roster ask review がメンバーを起こし、じかに頼みを届けるので、
 * TPM メンバーがこの形で打つのは、返っていない頼みがあるのにメンバーが落ちた時の起こし直し。
 */
export async function assign(ctx: Context, subjectKey: string, options: AssignOptions): Promise<string[]> {
  // ローカルの課題の Key は小文字にそろえる（LOCAL-12 は Jira の形に当たり、macOS の file system では名簿の file が大小で重なりうる。t-ga44）。
  const issue = options.issue === undefined ? {} : { issue: lowerLocal(options.issue) };
  const lines = await assignMember(ctx, lowerLocal(subjectKey), { ...options, ...issue });
  // 落ちた session の推しの幕引き（castlist があり、居場所の口が id を持てば）。
  return [...lines, ...await sweep(ctx)];
}

/**
 * roster assign --mcp の名を確かめる: 設定に optIn で宣言した名か・役割が許せる物か。
 * 役は mcp.ts の optInAllows（roles の在る項は roles の役、無い項は MCP_ROLES の課題のメンバー。visual-designer は roles の在る項だけ。AI-136）。
 * 起こす時も memberServers が同じ optInAllows で照らし直す（名簿に引き継いだ古い許しを、設定の roles を狭めた・消した時に渡さないため）。
 */
function assertMcpOptIn(ctx: Context, role: RoleName, names: string[]): void {
  const bad = names.filter(name => ctx.config.mcp[name]?.optIn !== true);
  if (bad.length > 0) {
    const optIn = Object.keys(ctx.config.mcp).filter(name => ctx.config.mcp[name]?.optIn === true);
    throw new TpmError(`--mcp に書けるのは、設定の mcp 欄で optIn の server だけです: ${bad.join('・')}（今の optIn: ${optIn.length === 0 ? '無し' : optIn.join('・')}）`);
  }
  if (!MCP_ROLES_FIELD.includes(role)) throw new TpmError(`--mcp は、課題のメンバー（${MCP_ROLES.join('・')}）と、server の roles に名指した Visual Designer メンバーにだけ付けられます（${role} には付けない）`);
  const refused = names.filter(name => !optInAllows(ctx.config.mcp[name] ?? {}, role));
  if (refused.length > 0) {
    throw new TpmError(`--mcp ${refused.join('・')} は ${role} には付けられません（${refused.map(name => `${name} の roles: ${ctx.config.mcp[name]?.roles?.join('・') ?? `無し（${MCP_ROLES.join('・')} だけ）`}`).join('／')}）`);
  }
}

/**
 * 部下の TPM メンバー（`roster assign tpm/<班> --role tpm --cwd <班の folder>`）の班の folder。打てるのは Director だけで、
 * 班の folder の設定の欄 director が組織（Director の班の folder の名）を名指し、Key が `tpm/<班の folder の名>` の時だけ通す（t-wr54）。
 */
function subordinateTeam(ctx: Context, key: string, options: Pick<AssignOptions, 'cwd' | 'brief'>): string {
  if (tpmRoleOf(ctx.env) !== 'director') throw new TpmError('部下の TPM メンバー（--role tpm）を起こせるのは Director だけです');
  if (options.cwd === undefined) throw new TpmError('部下の TPM メンバーは --cwd <班の project の folder> を付けて起こします');
  if (!existsSync(options.cwd)) throw new TpmError(`--cwd の folder がありません: ${options.cwd}`);
  const team = realpathSync(options.cwd);
  const org = basename(ctx.project);
  const named = readRolesConfig(rolesConfigFile(team)).director;
  if (named !== org) throw new TpmError(`${team} の設定の欄 director が、この組織（${org}）を名指していません（${named ?? '無し'}）。部下の班の設定に "director": "${org}" を書いてから起こしてください`);
  const want = `tpm/${basename(team)}`;
  if (key !== want) throw new TpmError(`部下の TPM メンバーの Key は ${want} にしてください（班の folder の名から作る）: ${key}`);
  if (options.brief !== undefined) throw new TpmError('部下の TPM メンバーには依頼書を渡しません。起こした後に roster instruct で指示を送ってください');
  return team;
}

/** roster assign の本体（上の assign が、終わりに落ちた session の突き合わせを足す）。 */
async function assignMember(ctx: Context, subjectKey: string, options: AssignOptions): Promise<string[]> {
  requireTpmSide(ctx, 'roster assign');
  assertKey(subjectKey);
  if (!Number.isFinite(options.wait) || options.wait < 0) throw new TpmError('--wait は 0 以上の数にしてください（0 なら待たない）');
  // HUMAN の直下の役（Auditor・Managing Editor）は、TPM メンバーの手では起こさない・依頼書も送らない（Auditor は TPM メンバーの回し方も見る。AI-141）。
  const direct = isHumanDirect(options.role) ? options.role : humanDirectOfKey(subjectKey);
  if (direct !== undefined) throw new TpmError(`${ROLES[direct].label}（Key ${HUMAN_DIRECT[direct].key}）は、HUMAN が ${HUMAN_DIRECT[direct].start} で起こします。roster assign では起こせません・依頼書も送れません`);
  // Visual Designer メンバーは Director の班の共通のメンバーで、Director だけが作品ごとの課題に振る（local-33）。部下の TPM メンバーが打つと、その班の行になるため。
  if (options.role === 'visual-designer' && tpmRoleOf(ctx.env) !== 'director') throw new TpmError('Visual Designer メンバー（--role visual-designer）を振れるのは Director だけです（Director の居る組織の役）。部下の TPM メンバーは、作品が要る時に roster ask director で Director に頼んでください');
  // TPM 側の行の Key（名簿の tpm・director と、行が TPM 側の役の Key）は、居場所が死んでいても上書きしない（review-5 の指摘 2）。
  // ただし、打った Director を boss に持つ部下の TPM メンバーの行（役 tpm）は、--role tpm で起こし直せる（落ちた部下の起こし直し。review-7 の指摘 3）。
  const had = readRole(ctx, subjectKey);
  const relaunch = options.role === 'tpm' && had?.role === 'tpm' && had.boss !== undefined && had.boss === rowKeyOf(ctx.env);
  if (!relaunch && (TPM_ROLES.some(r => tpmKey(r) === subjectKey) || isTpmRole(had?.role))) throw new TpmError(`${subjectKey} は TPM 側の行（TPM メンバー・Director）の Key です。roster assign では使えません。別の Key で振ってください`);
  if (isStaffKey(subjectKey)) throw new TpmError(`${subjectKey} は Staff Engineer メンバーの Key です。メンバーを起こす・依頼書を送るのは roster assign <課題の Key> --role staff-engineer`);
  // repo のメンバー（Tech Lead メンバーが起こす）は、名簿の行で見分ける（Key の形では見ない。点を含む課題の Key を断らないため）。
  const row = readRole(ctx, subjectKey);
  if (row !== undefined && isRepoMember(row)) throw new TpmError(`${subjectKey} は、${row.subject ?? ''} の Tech Lead メンバーが起こした repo のメンバーです。メンバーを起こす・依頼書を渡すのは Tech Lead メンバー（roster member）。Tech Lead メンバーに伝えることは roster notify ${row.subject ?? ''}`);
  if (options.members !== undefined) {
    if (options.role !== 'tech-lead') throw new TpmError('--members は --role tech-lead だけに付ける（Tech Lead メンバーが起こしてよい repo のメンバーの数の上限）');
    if (!Number.isInteger(options.members) || options.members < 1 || options.members > MAX_REPO_MEMBERS) throw new TpmError(`--members は 1〜${MAX_REPO_MEMBERS} の整数にしてください（repo のメンバーの数の上限を下げる時だけ付ける。無ければ ${MAX_REPO_MEMBERS}。戻すなら --members ${MAX_REPO_MEMBERS}）`);
  }
  if (options.mcp !== undefined && options.mcp !== false) assertMcpOptIn(ctx, options.role, options.mcp);
  // 部下の TPM メンバー（--role tpm）は Director だけが起こす（t-wr54）。
  const sub = options.role === 'tpm' ? subordinateTeam(ctx, subjectKey, options) : undefined;
  const subject = options.role === STAFF ? staffSubject(ctx, subjectKey) : undefined;
  // 名簿の Key。Staff Engineer メンバーだけ、課題の Key と違う。
  const key = subject === undefined ? subjectKey : staffKey(subjectKey);
  const existing = readRole(ctx, key);
  // 部下の TPM メンバーは、自分の班の行にだけ打てる（決め事 11）。ほかの班の Key と重なる時も、ここで断る（決め事 12）。
  assertOwnTeam(ctx, existing, 'roster assign');
  const alive = existing?.address !== undefined && isAlive(ctx, existing.address);
  // --keep-open は、動いているメンバーへの続きの【brief】だけ（起こす時の依頼書は、問いへの返事にならない。Staff Engineer メンバーの依頼書は、レビューの頼みから作る）。
  if (options.keepOpen === true && (!alive || subject !== undefined || sub !== undefined)) throw new TpmError('--keep-open は、動いているメンバーへの続きの【brief】だけに付けます（メンバーを起こす時・Staff Engineer メンバー・部下の TPM メンバーには付けない）。--keep-open を外して打ち直してください');
  if (sub !== undefined && existing !== undefined && alive) throw new TpmError(`${key} の TPM メンバーはもう動いています（${existing.address}）。指示は roster instruct ${key} で送ってください`);
  // Staff に渡す頼み: まだ依頼書にしていない物。メンバーが居ない時（消えたら、起こし直して渡し直す）と、前の依頼書を取り消す時（--supersede）は、依頼書にしたが返っていない物も。
  const asks = subject === undefined ? [] : openReviews(ctx, subjectKey).filter(r => r.brief === undefined || !alive || options.supersede === true);
  if (subject !== undefined) {
    if (options.brief !== undefined) throw new TpmError('Staff Engineer メンバーへの依頼書は、レビューの頼み（roster ask review）から命令が作ります。--brief は書かないでください');
    if (options.title !== undefined) throw new TpmError('Staff Engineer メンバーの題は、レビューの頼みから命令が作ります。--title は書かないでください');
    // Code Mode の比べは、課題のメンバー（Software Engineer メンバーなど）だけ。Staff Engineer メンバーの起こし方（launchStaff）は名簿に残さないので、黙って外れないよう断る（AI-60 の review-6）。
    if (options.codeMode === true) throw new TpmError('Staff Engineer メンバーは Code Mode で起こせません（--code-mode は課題のメンバーにだけ付けます）。--code-mode を外して打ち直してください');
    if (asks.length === 0) throw new TpmError(`${subjectKey} に、まだ依頼書にしていないレビューの頼みがありません。頼むのは課題のメンバー（roster ask review）。今の頼みは roster review list --key ${subjectKey}`);
  }
  // 名簿にあるメンバー（前の決まりの長い Key を含む）は、そのまま動き続けられるよう形を問わない。roster key はもう t- を作らない（ローカルの課題は local-N。t-ga44）。
  if (existing === undefined && subject === undefined && key.startsWith('t-') && !OLD_TASK_KEY.test(key)) {
    throw new TpmError(`t- の Key は、前の決まりの t- と英小文字・数字 4 文字だけです: ${key}。新しい課題は roster key --title "<題>" でローカルの課題の Key（local-N）を作って振ってください`);
  }
  if (existing !== undefined && alive) {
    if (options.brief === undefined && subject === undefined) throw new TpmError(`${key} のメンバーはもう動いています（${existing.address}）。新しい依頼書を --brief で渡してください`);
    // 動いているメンバーと違う役割で振っても、名簿は Key 1 つに 1 行なので、依頼書は今のメンバーに届く。役割を替えるつもりの取り違えを止める。
    if (existing.role !== options.role) throw new TpmError(`${key} には、${ROLES[existing.role].label} メンバーがもう動いています（${existing.address}）。--role ${options.role} では起こせません・依頼書も送っていません。役割を替えるなら、roster dismiss ${key} --handover で今のメンバーを外し、【end】を受けて roster close ${key} で閉じてから振る。今のメンバーに依頼書を送るなら、--role ${existing.role}`);
    if (options.supersede === true && options.after === true) throw new TpmError('--supersede と --after は、どちらか 1 つにしてください');
    // ローカルの課題が後から対になっていれば、課題管理の課題と外へ書く名を対の Key に替える（写しの前に。名簿には下の brief が書く。t-ga44）。
    const repaired = subject === undefined && LOCAL_KEY.test(key) ? await repairLocal(ctx, existing, options.issue) : [];
    // 写しを置く前に、送る前の検査を通す（止まった回に写しだけが増えないように）。
    await assertRead(ctx, `${existing.key} のメンバー`, existing.title);
    const choice = options.supersede === true ? 'supersede' : options.after === true ? 'after' : undefined;
    const settled = assertSettled(ctx, existing, 'assign', choice);
    // 問いを結ばずに依頼書を送る形（問いが 2 つ以上・--supersede で 1 つ以上）も、写しを置く前に止める（t-b6qd）。Staff Engineer メンバーへの依頼書は見ない。
    if (subject === undefined) assertBriefAsks(ctx, existing, 'tpm', choice === 'supersede', options.keepOpen === true, `roster notify ${existing.key}`);
    // 依頼書の元の頼み（route.ts）も、写しを置く前に決める（選べずに止まる回に、写しだけが増えないように）。Staff Engineer メンバーへの頼みは決めない。
    const caused = subject === undefined ? briefCause(ctx, existing, causeFlags(options), choice === 'supersede', options.keepOpen === true) : undefined;
    // 続きのときも写しを作り直す（コメントが増えているため）。
    Object.assign(existing, await issueCopy(ctx, existing.issue ?? subjectKey, subjectKey, options.noIssueCopy));
    // メンバーの数の上限は、続きの依頼書でも替えられる（HUMAN が少なくしたい時に下げる。戻すなら 5）。名簿には、下の brief が書く。
    if (options.members !== undefined) existing.members = options.members;
    // 許す MCP の server も、続きの依頼書で足せる。動いているメンバーには、起こし直すまで出ない。
    const mcpNote = options.mcp === undefined
      ? []
      : options.mcp === false
        ? ['書く MCP: 許しを外した（名簿から消した。動いているメンバーは、起こし直すまで道具が残る）']
        : [`書く MCP: ${options.mcp.join('・')} を許した（名簿に残した。動いているメンバーには、起こし直すまで道具が出ない）`];
    // Code Mode は起こす時だけ決まる（環境変数で渡すため）。動いているメンバーには効かないことを出す（AI-60）。
    if (options.codeMode === true && existing.codeMode !== true) mcpNote.push('Code Mode: 動いているメンバーには効かない（名簿も替えていない）。Code Mode にするなら、閉じてから --code-mode で起こし直す');
    if (options.mcp === false) delete existing.mcp;
    else if (options.mcp !== undefined) existing.mcp = [...new Set([...existing.mcp ?? [], ...options.mcp])];
    // 送る前の検査を通ってから、頼みを依頼書にする（止まった回に、渡した事にしない）。
    const url = subject === undefined ? options.brief ?? '' : await putStaffBrief(ctx, subject, asks);
    const sent = await brief(ctx, existing, url, options.note, settled === undefined || choice === undefined ? undefined : { text: settled, choice }, TPM_TITLE, caused, options.keepOpen === true);
    const previous = markBriefed(ctx, asks, url);
    markDelivered(ctx, asks, existing);
    // 続きの【brief】でも、課題がまだ To Do なら進行中にする（入れる前から進んでいる課題も、ここで揃う）。Staff Engineer メンバーは替えない。
    return subject === undefined ? [...sent, ...repaired, ...mcpNote, ...await startIssue(ctx, existing.issue)] : [...sent, ...relabelStaff(ctx, existing, subjectKey, asks), ...await markBrief(ctx, url, asks, previous)];
  }
  if (options.issue !== undefined && !ctx.tracker.owns(options.issue)) {
    throw new TpmError(`${options.issue} に記録を書く課題管理が、どの設定にもありません（読んだ設定: ${describeTrackers(ctx.config.sources)}）。記録するなら、その課題を扱う repo の .claude/roles/config.jsonc に "tracker"（jira・github）を書いてください`);
  }
  const castlistHint = [`この 1 行を HUMAN に頼み、roster wait human "castlist を起こす" --hand で待ってから、もう 1 度 roster assign を打ってください。`];
  // Staff Engineer メンバーの起こし直し（返っていない頼みがあるのにメンバーが落ちた時）。いつもは、課題のメンバーの roster ask review が起こす。
  if (subject !== undefined) {
    return await launchStaff(ctx, subject, asks, {
      flags: options,
      wait: options.wait,
      again: existing !== undefined,
      castlistHint,
      more: issue => issue === undefined ? [] : [`課題の記録: ${recordingTo(ctx, issue)}`],
      ...(options.cwd === undefined ? {} : { cwd: options.cwd }),
      ...(options.issue === undefined ? {} : { issue: options.issue }),
      ...(options.noIssueCopy === undefined ? {} : { noIssueCopy: options.noIssueCopy }),
    });
  }
  // 新しいメンバー（交代を含む）は背景を知らないので、依頼書に課題の概要の節を求める。続きの【brief】には求めない。
  if (options.brief !== undefined) await assertSummary(ctx, key, options.brief);
  // 依頼書の元の頼み（route.ts）。選べない（使われていない問いが 2 つ以上）なら、写しを置く前・起こす前に止める。
  const caused = options.brief === undefined || subject !== undefined ? { lines: [] } : chooseCause(ctx, causeFlags(options), () => openCauses(ctx, options.role === 'devops-engineer'));
  // ローカルの課題（local-12）は、それ自身が課題管理の課題（道具 local）。--issue が無ければ Key で埋める（写し・名簿・進行中が全てこれを使う。t-ga44）。
  // 対の課題は対の Jira・GitHub の Key で埋め（記録・進行中・済みが今の道を通る）、外へ書く名を覚える（対の子は親の対の Key と子の印）。
  const local = sub === undefined && LOCAL_KEY.test(subjectKey) ? await localIssueOf(ctx, subjectKey, options.issue, existing) : undefined;
  const issue = local?.issue ?? options.issue;
  const cwd = sub ?? options.cwd ?? ctx.project;
  const defaults = roleDefaults(ctx, options.role, cwd);
  const settings = resolveSettings(options.role, { flags: options, config: defaults, env: ctx.env });
  assertCliReady(cliFor(defaults), options.role, ctx.env);
  // castlist を設定していれば、起きているかを、写しを置く前に見る（止まっていれば、メンバーを起こさずに止まる）。
  const skew = await requireUp(ctx, 'メンバーは起こしていません。', castlistHint);
  // 居場所を作る前に読む（読めなければ、メンバーを起こさずに止まる）。
  const copy = sub === undefined ? await issueCopy(ctx, issue ?? subjectKey, subjectKey, options.noIssueCopy) : {};
  const briefUrl = options.brief;
  // 依頼書の中の PR の今の状態（R24 の (b)）。新しいメンバーにはメッセージが無いので、名簿の行に残し、roster hello が出す。
  const prs = briefUrl === undefined ? undefined : await briefPrNow(ctx, briefUrl);
  // Tech Lead メンバーの起こし直しで --members が無ければ、前の行の上限を受け継ぐ（TPM メンバーが下げた数を、起こし直しで失わない）。
  const members = options.members ?? (options.role === 'tech-lead' && existing?.role === 'tech-lead' ? existing.members : undefined);
  // 起こし直しで --mcp が無ければ、前の行の許しを受け継ぐ（同じ役割の時だけ）。
  const mcp = options.mcp === false ? undefined : options.mcp ?? (existing?.role === options.role ? existing?.mcp : undefined);
  const record: RoleRecord = {
    key,
    role: options.role,
    title: sub === undefined ? ROLES[options.role].title(subjectKey, options.title ?? '課題') : tpmShownTitle(sub, 'tpm'),
    cwd,
    // 部下の TPM メンバーの skill セットは、その班の設定の物（t-wr54）。
    addDirs: ['core', ...(sub === undefined ? ctx.skillSets : composeSkillSets(readConfigSources(sub), ctx.root))].map(s => skillSetDir(ctx.root, s)),
    // 行の班と上（t-wr54）: 部下の TPM メンバーは --cwd の班、ほかは打った者の班。上は打った行（行の無い HUMAN の terminal なら組織の上の TPM 側の行）。
    team: sub ?? ctx.project,
    boss: rowKeyOf(ctx.env) ?? topTpm(ctx)?.key ?? HUMAN_BOSS,
    ...settings,
    ...(options.codeMode === true ? { codeMode: true } : {}),
    ...(briefUrl === undefined ? {} : { brief: briefUrl, firstBrief: briefUrl }),
    ...(prs === undefined ? {} : { prNow: prs }),
    ...(issue === undefined ? {} : { issue }),
    ...local?.out,
    ...(members === undefined ? {} : { members }),
    ...(mcp === undefined || mcp.length === 0 ? {} : { mcp }),
    // 課題の名指し（roster review cli）は、落ちた課題のメンバーを起こし直しても受け継ぐ（名指しは課題の物で、メンバーの物でない。roster close で閉じた後は、名簿の行ごと消えている。AI-82）。
    ...(existing?.reviewCli === undefined ? {} : { reviewCli: existing.reviewCli }),
    ...copy,
  };
  // メンバーを起こした folder と、記録の先を出す（上の folder から振ると、どちらも 1 つに決まっていないため）。
  // 前のメンバーが Code Mode で、今度は付けずに起こす時は、外れたことを出す（同じ課題の途中で on と off が混ざるのに、打った TPM メンバーが気づけるように。AI-60 の review-6）。
  const codeModeOff = existing?.codeMode === true && options.codeMode !== true ? ['Code Mode: 外して起こした（前のメンバーは Code Mode だった。続けるなら、閉じてから --code-mode で振り直す）'] : [];
  const more = [...(issue === undefined ? [] : [`課題の記録: ${recordingTo(ctx, issue)}`]), ...(local?.out.externalKey === undefined ? [] : [outNameLine(key, local.out)]), ...(mcp === undefined || mcp.length === 0 ? [] : [`書く MCP: ${mcp.join('・')}（許した。このメンバーにだけ渡す）`]), ...codeModeOff, ...(prs === undefined ? [] : [`依頼書の ${prs}（roster hello で渡す）`]), ...skew];
  // 起こす時に渡した依頼書を、送った記録に残す（最初の【done】の返事の先になる）。
  const spawned = briefUrl === undefined ? undefined : (member: RoleRecord): void => void recordLaunchAsk(ctx, 'brief', member.key, TPM_TITLE, member, [briefUrl, issueCopyLine(member)].filter(v => v !== undefined).join(' '), undefined, undefined, caused.route);
  const launched = await launch(ctx, record, existing !== undefined, options.wait, more, currentSessionRef(ctx.env), undefined, spawned);
  // 名乗ったメンバーの課題を進行中にする（名乗らずに止まれば launch が投げるので、替えない。--wait 0 なら起こした後に替える）。
  return [...launched, ...caused.lines, ...await startIssue(ctx, issue)];
}

/** assign の旗の、元の頼みの決め（route.ts）。 */
const causeFlags = (options: Pick<AssignOptions, 'for' | 'noCause'>): CauseFlags => ({
  ...(options.for === undefined ? {} : { for: options.for }),
  ...(options.noCause === true ? { noCause: true } : {}),
});

/** 終わった居場所の残りを片付けたか。片付けを持たない口・表に無い頭の口（外した道具で起こした古い行）は、何もしない。 */
function clearEnded(ctx: Context, address: string): boolean {
  try {
    return ctx.ports.of(address).runtime.clear?.(address) === true;
  }
  catch (e) {
    if (e instanceof NoPort) return false;
    throw e;
  }
}

/**
 * 名簿の行のメンバーを 1 人閉じる: castlist に幕引きを送り、居場所を閉じ、その受け手の取り口と残りを消して、名簿から消す。
 * 子のメンバーも閉じる closeWithChildren が使う。
 */
export async function closeMember(ctx: Context, record: RoleRecord): Promise<string[]> {
  const alive = record.address !== undefined && isAlive(ctx, record.address);
  // 居場所を閉じる前に、名乗りと待つ者の印の中身を控える（閉じると Claude Code が止まり、名乗りも消えうる。残っていた物の記録に添える。t-6294）。
  const seen = seenOfRole(ctx, record);
  // 居場所を閉じる前に、castlist に幕引きを送る（閉じた後の SessionEnd の hook が届くかは、閉じ方による）。
  // 閉じる前に、そのメンバーのトークンの数を取り込む（閉じた後の hook が届くかは、閉じ方による）。
  await pushLaunch(ctx, record);
  const castlist = await closeLaunch(ctx, record);
  // 居場所がもう無いメンバーの宛先は、別の者が使っていることがある。その者の状態の字を消さないように、閉じた時だけ消す
  // （残った字は、その宛先に次の居場所を作る時に launch が消す）。
  if (alive && record.address !== undefined) {
    ctx.ports.of(record.address).runtime.stop(record.address);
    forgetStatus(ctx, record.address);
  }
  // 終わった居場所を一覧に残す道具（herdr）では、残り（終わった terminal と、その状態の字）も片付ける。残りは同じ名の終わった物だけなので、別の者の物ではない。
  else if (record.address !== undefined && clearEnded(ctx, record.address)) forgetStatus(ctx, record.address);
  // この受け手の取り口と残りを消し、残っていた物を記録する。
  const mail = await clearMember(ctx, record, seen);
  // そのメンバーが roster chrome start で起こして残した Chrome を止める（止め忘れ。止められなくても閉じる。t-qsn6・台帳 #2723）。
  const chrome = await stopChromesOf(ctx, record.key);
  removeRole(ctx, record.key);
  // レビューのメンバーの場所（clone）も消す（t-n4j9 の段 2）。
  const review = record.role === 'staff-engineer' && isStaffKey(record.key) ? closeReviewPlace(ctx, subjectOfStaffKey(record.key)) : [];
  return [`閉じた: ${record.title}${alive ? `（${record.address}）` : '（居場所はもう無かった）'}`, ...castlist, ...mail, ...chrome, ...review];
}

/** レビューのメンバーの container を止め、場所を消す（t-n4j9 の段 2・3）。container を止められなくても、場所は消す。出す行。 */
function closeReviewPlace(ctx: Context, key: string): string[] {
  const out: string[] = [];
  try {
    out.push(...reviewStop(ctx, key, undefined).map(n => `レビューの container を止めた: ${n}`));
  }
  catch (e) {
    out.push(`レビューの container を止められなかった: ${e instanceof Error ? e.message : String(e)}`);
  }
  const place = removePlace(ctx, key);
  return [...out, ...(place === undefined ? [] : [`レビューの場所を消した: ${place}`])];
}

/**
 * メンバーの居場所を閉じ、名簿から消す。課題のメンバーを閉じる時は、その課題の Staff Engineer メンバーと、
 * Tech Lead メンバーが起こした repo のメンバーが残っていれば、一緒に閉じる。今動く t- の課題なら、part_of で結んだローカルの課題も済みにする（closeParts）。
 */
export async function close(ctx: Context, key: string): Promise<string[]> {
  requireTpmSide(ctx, 'roster close');
  const record = readRole(ctx, key);
  // TPM 側の行（t-wr54）: Director は部下の TPM メンバー（役 tpm・boss が Director）を閉じられる。ほかの TPM 側の行は、
  // 居場所が無い時だけ名簿から消せる（設定を替えた後や試しの行の片付け。review-5 の指摘 3）。居る行は閉じない（閉じるのは HUMAN）。
  const subordinate = record?.role === 'tpm' && record.boss !== HUMAN_BOSS && tpmRoleOf(ctx.env) === 'director';
  if (record !== undefined && isTpmRole(record.role) && !subordinate) {
    if (record.address !== undefined && isAlive(ctx, record.address)) throw new TpmError(`${key} は TPM 側の行（TPM メンバー・Director）で、居場所が在ります。roster close で閉じられるのは、Director が部下の TPM メンバーを閉じる時だけです（ほかは HUMAN が居場所を閉じる）`);
    removeRole(ctx, key);
    return [`名簿から消した: ${record.title}（TPM 側の行。居場所はもう無かった）`];
  }
  assertOwnTeam(ctx, record, 'roster close');
  if (record === undefined) throw new TpmError(`名簿にメンバーがいません: ${key}`);
  // 部下の TPM メンバーを閉じる前に、その班の課題を閉じる（メンバーの上が居なくなり、送りの宛先が組織の上へ落ちないように。review-7 の指摘 4）。
  const under = isTpmRole(record.role) ? allRoles(ctx).filter(r => r.boss === record.key) : [];
  if (under.length > 0) throw new TpmError(`${key} の下に、まだメンバーが居ます（${under.map(r => r.key).join('・')}）。先にその課題を閉じてから（${key} が roster dismiss と roster close で片付ける）、${key} を閉じてください`);
  if (isHumanDirect(record.role)) throw new TpmError(`${ROLES[record.role].label} は、HUMAN が起こし、閉じます。roster close では閉じられません（居場所が消えていたら、HUMAN が ${HUMAN_DIRECT[record.role].start} で起こし直す）`);
  const out = await closeWithChildren(ctx, record);
  // 課題管理の課題（Jira・GitHub）に対が在れば、今の外の状態を写す（人が Jira・GitHub で閉じた時の済みも、ここで対へ。t-ga44）。
  const pair = record.issue === undefined || isRepoMember(record) || isStaffKey(record.key) ? [] : await syncPairOf(ctx, record.issue);
  return [...out, ...await closeParts(ctx, record), ...pair];
}

/**
 * 今動く t- の課題を閉じる時、その t- に part_of で結んだローカルの課題を済みにする（t-ga44 の plan-7 の「6.」。TPM の手にしないので忘れが無い）。
 * 済みにするのは【dismiss】で終えた時だけ。交代の【dismiss】は課題が続くので見ない。【dismiss】の前に閉じた時は、済んだか分からないので替えず、
 * 結んだ課題が在れば 1 行で知らせる（引けなければ黙る。閉じるのは止めない）。
 */
async function closeParts(ctx: Context, record: RoleRecord): Promise<string[]> {
  if (!OLD_TASK_KEY.test(record.key) || record.dismissed === 'handover') return [];
  if (record.dismissed === 'done') return await doneParts(ctx, record.key);
  const open = await openParts(ctx, record.key);
  if (!('keys' in open) || open.keys.length === 0) return [];
  return [`ローカルの課題は済みにしていない: ${open.keys.join('・')}（${record.key} の分けた一部。【dismiss】の前に閉じたので、済んだか分からない）。済んだなら roster task status <番号> done`];
}

/**
 * メンバーを閉じ、その子のメンバー（そのメンバーの Staff Engineer メンバー・Tech Lead メンバーが起こした repo のメンバー。repo のメンバーの Staff Engineer メンバーも）が
 * 名簿に残っていれば、一緒に閉じる。roster close と roster member close が使う。
 */
export async function closeWithChildren(ctx: Context, record: RoleRecord): Promise<string[]> {
  const out = await closeMember(ctx, record);
  const staff = isStaffKey(record.key) ? undefined : readRole(ctx, staffKey(record.key));
  for (const child of [...(staff === undefined ? [] : [staff]), ...repoMembers(ctx, record.key)]) out.push(...await closeWithChildren(ctx, child));
  return out;
}
