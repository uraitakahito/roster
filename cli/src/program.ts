// roster の命令の木。cli.ts がこれを動かし、試験が命令の一覧（protocol.ts の COMMANDS）と揃っているかを見る。
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { Command, CommanderError, Option } from 'commander';
import { castlistUrl, emphasize } from './castlist.ts';
import { startRole, startTpm, tpmSideName } from './command.ts';
import { afterCompact } from './commands/after-compact.ts';
import { registerAudit } from './commands/audit.ts';
import { registerEditor } from './commands/editor.ts';
import { sessionEnd, sessionStart } from './commands/castlist.ts';
import { sendCompacted } from './commands/compacted.ts';
import { castlistUpgrade, castlistUpgradeClear } from './commands/castlist-upgrade.ts';
import { codexLimit } from './commands/codex-limit.ts';
import { sweepUsage, usageCheck } from './commands/usage.ts';
import { flushWork } from './commands/work.ts';
import { workBackfill } from './commands/work-backfill.ts';
import { cacheBackfill } from './commands/cache-backfill.ts';
import { showReturned } from './commands/returned.ts';
import { castlistEvents, castlistFind, castlistLineage, castlistSettings, castlistShow, type EventsOptions, type FindOptions, type JsonOption, type LineageOptions, type SettingsOptions } from './commands/castlist-read.ts';
import { registerIncident } from './commands/incident.ts';
import { guard, infraApprove, infraList, infraRevoke, infraRun } from './commands/infra.ts';
import { backfill, sendStarted, startedOf } from './four-keys.ts';
import { issueClose, issueStart, issueView, type IssueStartOptions } from './commands/issue.ts';
import { messageRecordsSettled } from './commands/message-record.ts';
import { asksSettled } from './heavy-asks-mirror.ts';
import { mirrorDropped, mirrorSettled } from './heavy-mirror.ts';
import { fileDelete, fileList, filePath, filePut, type FileListOptions, type FilePutOptions } from './commands/file.ts';
import { readsShow, readsSync, type ReadsShowOptions } from './commands/reads.ts';
import { chromeShot, RESIZE_WAIT_SECONDS, SHOT_MAX, SHOT_SIZE_DEFAULT, SHOT_WAIT_DEFAULT, SHOT_WAIT_MAX } from './commands/chrome-shot.ts';
import { chromeExpire, chromeList, chromeRun, chromeStart, chromeStop, realChromeOps, RUN_TIMEOUT_SECONDS, startedChromeLines, START_MINUTES, START_MINUTES_MAX, type ChromeOptions } from './commands/chrome.ts';
import { figureCheck, figureDraft, figureEmbed, figureGuide, figureNudge, figureSetup, figureShot, figureSvg, figureValidate, type FigureCheckOptions, type FigureEmbedOptions, type FigureNudgeOptions, type FigureShotOptions, type FigureSvgOptions } from './commands/figure.ts';
import { PAGE_KINDS, pageDelete, pageImport, pageList, pagePath, pagePut, pageReply, type PageDeleteOptions, type PageListOptions, type PagePathOptions } from './commands/page.ts';
import { mailArm, mailCheck, mailClaim, mailGate, mailHookError, mailWaiterLeft, mailLeft, mailPrompt, mailRecopy, mailQueue, mailRelease, mailRewait, mailWait, WAIT_STEP, type StepResult, type WaitResult } from './commands/mail.ts';
import { registerMessages } from './commands/register.ts';
import { replyLanguageCheck } from './commands/reply-language.ts';
import { methodOf, registerPr, type MergeMethod } from './commands/pr.ts';
import { ship } from './commands/ship.ts';
import { LOG_LINES, watchLog } from './commands/watch-log.ts';
import { registerReview } from './commands/review.ts';
import { hello, inboxNow } from './commands/role-side.ts';
import { memberAdd, memberBrief, memberClose, memberDismiss, memberNotify } from './commands/member.ts';
import { requireSetupTerminal, setup } from './commands/setup.ts';
import { GAP_MINUTES, time } from './commands/time.ts';
import { imageDigest } from './commands/image.ts';
import { heavyWithdraw } from './commands/heavy-ask.ts';
import { heavyAsks, heavyAuto, heavyScope, type ScopeOptions } from './commands/heavy-queue.ts';
import { heavyPath } from './commands/heavy-path.ts';
import { heavyCancel, heavyDropBad, heavyEnd, heavyMirror, heavyHold, heavyList, heavyPermit, heavyReturn, heavyRuns } from './commands/heavy.ts';
import { LIGHT_RUN_SECONDS, LOAD_LIMIT } from './heavy.ts';
import { realProcs } from './mail.ts';
import { heavyRun, realGitRoot, realRepoOf, realLoad as realHeavyLoad, realRun, RUN_BUSY, RUN_NO_PERMIT, RUN_SPENT } from './commands/heavy-run.ts';
import { groupMembers } from './heavy-group.ts';
import { assertNotSharedKey, assign, close, newKey, roles, type AssignOptions, type KeyOptions } from './commands/tpm-side.ts';
import { push, PUSH_EXIT } from './commands/push.ts';
import { permitsDir } from './heavy.ts';
import { rereadPermits } from './heavy-service.ts';
import { outboundTagGate } from './outbound.ts';
import { allowSet, ownerNames, ownerStatus } from './commands/task-owner.ts';
import { type AddOptions, type ListOptions, type PairOptions, taskAdd, taskLink, taskList, taskLower, taskPair, taskRaise, taskRefresh, taskShow, taskStatus, taskUnlink } from './commands/task.ts';
import { findPushFlaky } from './commands/flaky.ts';
import { MAX_MINUTES, WATCH_MINUTES, watchGithub, watchMain, watchPr, watchRun, watchTag, type WatchResult } from './commands/watch.ts';
import { composeSkillSets, readConfigSources, skippedWarnings } from './config.ts';
import { composeFolderWithOrg, orgWarnings } from './org-infra.ts';
import { infraAdopt, infraDiff, infraDiffHead, infraHistoryDiff, infraLog, orgFileDenies } from './org-adopt.ts';
import { wordingDenies } from './wording.ts';
import { waitSendsSettled } from './wait-send.ts';
import { createContext, mailroomsClosed, type Context } from './context.ts';
import { findOrg, isOrg } from './org.ts';
import { exec } from './exec.ts';
import { pushGate } from './signature.ts';
import { readStdinSync } from './stdin.ts';
import { commandOf, writeLabel, writeOf, type Verdict } from './guard.ts';
import { recordUnreadableGuardStop } from './evidence.ts';
import { ASSIGNABLE_ROLES, CLIS, isTpmRole, type Cli, type RoleName } from './protocol.ts';
import { requireRole } from './roster.ts';
import { runRole, memberMcp, withOrgDenies } from './run-role.ts';
import { ledgerDir } from './incidents.ts';
import { pagesDir } from './commands/store.ts';
import { resolveSettings } from './settings.ts';
import { askLaunch, handOver, shouldRun, startFd } from './start-launch.ts';
import { askable, askYesNo, checkStopped, stoppedNotice } from './start-stopped.ts';
import { absentOptionalNames, copyPlan, extraSharedNames, findCopySource } from './shared-config.ts';
import { type TpmStart, waitAndCopy } from './start-copy.ts';
import { mcpCheckLines, probeAll, roleAllows } from './mcp.ts';
import { TpmError } from './skill-sets.ts';
import { explain } from './verbose.ts';
import { envOf, withEnv } from './env.ts';
import { formerOptions } from './renamed.ts';
import { roleOf, rowKeyOf } from './self.ts';
import { insideCli } from './session.ts';
import { DEFAULT_ORG_NAME, offerOrg, orgHint, orgPlanLines, planOrg, ORG_STEPS_URL } from './org-create.ts';

/** この file は <repo>/cli/src/program.ts にある。 */
const root = join(import.meta.dirname, '..', '..');

/** 使い方の誤りの終了コード（sh の慣わし）。 */
const EXIT_USAGE = 2;

function resolveFolder(folder: string): string {
  try {
    if (statSync(folder).isDirectory()) return realpathSync(folder);
  }
  catch {
    // 無い folder は下の誤りにまとめる。
  }
  throw new TpmError(`folder がありません: ${folder}`);
}

/** guard が見た命令の字（shell の命令か、書き替える道具と path）。読めなければ undefined。 */
function guardedCall(stdin: string): string | undefined {
  try {
    const write = writeOf(stdin);
    return write === undefined ? commandOf(stdin) : writeLabel(write);
  }
  catch {
    return undefined;
  }
}

/** `roster` の命令の木を組む。readStdin は hook の標準入力を読む（試験で替える。非同期の標準入力の EAGAIN の間は読み直す。台帳 #2866）。 */
export function buildProgram(readStdin: () => string = () => readStdinSync(0)): Command {
  const print = (lines: string[]): void => console.log(lines.join('\n'));
  const program = new Command()
    .name('roster')
    .description('メンバー（Claude Code）のあいだの決まりを受け持つ: メンバーを起こす・メッセージを送る・課題に記録する・共有の環境を守る')
    .exitOverride((err: CommanderError) => {
      process.exit(err.exitCode === 0 ? 0 : EXIT_USAGE);
    });

  program.command('start [folder]').description('その端末で、組織の Director（組織が無ければ TPM メンバー）の Claude Code を起こす（--print か、端末でない時は、起こす 1 行を出すだけ。castlist を設定していれば、起きているかを先に見る。設定の start に書いた container に止まっている物があれば知らせ、Director（組織が無ければ TPM メンバー）を起こす時は [y/N] を聞く。組織が見つからず端末で起こす時は、その folder を班にし隣に組織を組む案を出して [y/N] を聞く）')
    .option('-v, --verbose', '読んだ config・追加の skill セット・skill セットごとの skill を stderr に出す')
    .option('--print', '起こさずに、起こす 1 行を stdout に出す（別の terminal で打つ・中身を見る時）')
    .option('--org-name <名>', `組織が見つからず、組織を組む案を出して [y/N] を聞く時の、組織の folder の名（班の隣。既定は班の設定の director、無ければ ${DEFAULT_ORG_NAME}）`)
    .action(async (folder: string | undefined, options: { verbose?: boolean, print?: boolean, orgName?: string }) => {
      // どこで打っても、組織（設定の欄 org が真の project。無ければ打った folder）で TPM 側の行を起こす（org.ts。t-wr54）。
      const given = resolveFolder(folder ?? process.cwd());
      let dir = findOrg(given);
      const fd = startFd(process.env);
      const run = shouldRun({ print: options.print === true, stdin: process.stdin.isTTY === true, stdout: process.stdout.isTTY === true, stderr: process.stderr.isTTY === true, env: process.env });
      // 組織が見つからない時: 端末で起こすなら、この folder を班にし隣に組織を組む案を出して [y/N] を聞く（y で書いてから組織で起こす・N で断る）。
      // 端末でない時は聞かず、今までどおり TPM メンバーの 1 行を出す（code の中に残る 1 班の形の処理。後の課題で取り除く。AI-148）。
      if (dir === given && !isOrg(given)) {
        const planning = { ...(options.orgName === undefined ? {} : { name: options.orgName }), root, env: process.env };
        if (run && fd !== undefined) {
          const offered = await offerOrg({ ...planning, given, via: 'start', now: new Date(), ask: prompt => askYesNo(`roster: ${prompt}`), say: line => process.stderr.write(`roster: ${line}\n`) });
          if (offered === 'abort') process.exit(130);
          if (offered === 'declined' || offered === 'refused') process.exit(1);
          if (offered === 'made') {
            dir = findOrg(given);
            // 続く castlist の確かめ・止まった container の問い・共有の物の写し（w）で止まっても、組織は組めている（review-1 の指摘 9）。
            process.stderr.write(`roster: 続けて、組織の folder で Director を起こします（castlist などが起きていないと止まります。その時は roster setup を打ってから、もう 1 度 roster start）\n`);
          }
        }
        else for (const line of orgHint(given, planning)) process.stderr.write(`roster: ${line}\n`);
      }
      else if (options.orgName !== undefined) process.stderr.write(`roster: 組織 ${dir} が在るので、--org-name は使いません\n`);
      if (dir !== given) process.stderr.write(`roster: 組織の project ${dir} で起こします（${given} から探した。設定の欄 org が真の project）\n`);
      const sources = readConfigSources(dir);
      const skillSets = composeSkillSets(sources, root);
      if (options.verbose) {
        for (const line of explain({ given: folder, dir, root, configFiles: sources.map(s => s.file), skillSets })) process.stderr.write(`roster: ${line}\n`);
      }
      // 写す元（roster の repo の上の folder で、castlist の宛先と共有の物の宣言を持つ物。shared-config.ts）。
      const lookup = findCopySource(dirname(root), homedir(), d => composeFolderWithOrg(d, process.env));
      if (options.verbose && lookup.kind === 'found') {
        const extra = extraSharedNames(lookup.source);
        if (extra.length > 0) process.stderr.write(`roster: 写す元にあって、共有の物の一覧（shared-config.ts の SHARED_INFRA）に無い名（共有の物の repo の設定から）: ${extra.join('・')}\n`);
        const absent = absentOptionalNames(lookup.source);
        if (absent.length > 0) process.stderr.write(`roster: 在れば写す名（shared-config.ts の OPTIONAL_SHARED_INFRA）のうち、写す元に無いので写さない名: ${absent.join('・')}\n`);
      }
      // メンバーの居場所の中で打っても、そのメンバーの project と状態の folder を受け継がない（設定と状態は、渡した folder の物）。
      const contextOf = (): Context => createContext(withEnv(process.env, { PROJECT: dir, STATE: undefined, KEY: undefined, ROLE: undefined }), dir);
      let ctx = contextOf();
      // clone の repo の宣言のうち、組織の守りに足りない数（local-13 の段 4。足りなければだけ）。
      if (options.verbose) for (const line of infraDiffHead(ctx)) process.stderr.write(`roster: ${line}\n`);
      let start = await startTpm(ctx, lookup);
      const plan = copyPlan(ctx, lookup);
      // castlist と infra を設定していない警告と、MCP につながらない警告は、HUMAN の terminal で目立つよう強める（起こすのは止めない）。
      const prefixed = (lines: string[]): string[] => lines.map(l => `roster: ${l}`);
      const shownOf = (c: Context, s: TpmStart): string[] =>
        [...emphasize(prefixed([...s.alert, ...s.infra, ...s.mcp, ...orgWarnings(c.config), ...skippedWarnings(c.config)]), { isTTY: process.stderr.isTTY, env: process.env }), ...prefixed(s.warnings)];
      const shown = shownOf(ctx, start);
      for (const warning of shown) process.stderr.write(`${warning}\n`);
      // 組織の設定で start を書いた container のうち、止まっている物を知らせる（AI-143。起こすのは roster setup）。起こす時だけ [y/N] を聞き、既定の N でやめる。
      // 起こさない時（--print・端末でない・script から）は、知らせるだけで聞かず、起こす 1 行を出す。
      const began = performance.now();
      const stopped = checkStopped(ctx);
      if (options.verbose && stopped.kind !== 'none') process.stderr.write(`roster: 止まっている container の照らし: ${stopped.kind === 'ok' ? `${stopped.names} 個の名を` : ''}container list で見た（${Math.round(performance.now() - began)} ミリ秒）\n`);
      for (const line of emphasize(prefixed(stoppedNotice(stopped)), { isTTY: process.stderr.isTTY, env: process.env })) process.stderr.write(`${line}\n`);
      if (run && fd !== undefined && askable(stopped)) {
        const role = startRole(ctx.config);
        const answer = await askYesNo(`roster: このまま${tpmSideName(role, 'を')}起こしますか？ [y/N] `);
        if (answer !== 'yes') {
          process.stderr.write(`roster: ${tpmSideName(role, 'は')}起こしていません。roster setup を打ってから、もう 1 度 roster start を打ってください\n`);
          process.exit(answer === 'abort' ? 130 : 1);
        }
      }
      if (!run || fd === undefined) {
        // 起こせる形なのに起こさない時（cli/src/cli.ts を直に動かした）は、訳を添える。
        if (run) process.stderr.write('roster: cli/bin/roster から打つと、その場で起こします（今は 1 行を出すだけ）\n');
        console.log(start.line);
        return;
      }
      // 警告があれば、claude の画面が押し流す前に読めるよう 1 度待つ。足りない設定を写せれば、書く物を出して w を受ける（start-copy.ts）。
      if (shown.length > 0) {
        const role = startRole(ctx.config);
        const chosen = await waitAndCopy({ dir, lookup, plan, ctx, start, shown, ask: canWrite => askLaunch(canWrite, process.stdin, process.stderr, tpmSideName(role, 'を')), reload: contextOf, shownOf, say: line => process.stderr.write(`${line}\n`), now: new Date() });
        if (chosen === 'cancel') {
          process.stderr.write(`roster: ${tpmSideName(role, 'は')}起こしていません\n`);
          process.exit(130);
        }
        ({ ctx, start } = chosen);
      }
      const settings = resolveSettings('tpm', { env: ctx.env });
      process.stderr.write(`roster: ${tpmSideName(startRole(ctx.config), 'を')}起こします（${dir}・model ${settings.model}・effort ${settings.effort}）。起こさずに 1 行だけを出すなら roster start --print\n`);
      // 起こすのは cli/bin/roster（sh）: 打った shell の環境のまま、この 1 行を動かす（start-launch.ts）。
      handOver(fd, start.line);
    });

  program.command('roles').description('名簿を、動いている居場所と突き合わせて出す').action(async () => print(await roles(createContext())));
  program.command('key').description('ローカルの課題か、共有の課題（Jira・GitHub）の対を local-issues に作り、その Key（local-N）を出す（TPM 側だけ。名簿の行・前に使った Key と重なれば止まる。新しい t- の Key は作らない）')
    .option('--title <題>', 'ローカルの課題の短い題（local-issues の課題の題になる）')
    .option('--parent <local-N>', '親のローカルの課題（子の課題として作る）')
    .option('--pair <Key>', '共有の課題（Jira の ABC-12・GitHub の owner/repo#12・gh-12）の対を出す（無ければ作り、在ればその番号。題は Jira・GitHub の題）')
    .action(async (options: KeyOptions) => {
      const made = await newKey(createContext(), options);
      for (const note of made.notes) console.error(`roster: ${note}`);
      console.log(made.key);
    });
  program.command('assign <key>').description('課題をメンバーに振る（動いていれば【brief】を送る。いなければ起こし、名乗るまで待つ）')
    .requiredOption('--role <role>', ASSIGNABLE_ROLES.join('・'))
    .option('--title <短い題>', '居場所の題に付ける短い題')
    .option('--brief <URL>', '依頼書の URL')
    .option('--issue <課題>', '課題管理の課題の Key')
    .option('--cwd <folder>', 'メンバーを起こす folder（既定は project）')
    .option('--model <model>', 'メンバーの model（既定は config.jsonc のメンバーの欄・$ROSTER_MODEL・メンバーの既定の順）')
    .option('--effort <effort>', 'メンバーの effort（既定は config.jsonc のメンバーの欄・$ROSTER_EFFORT・メンバーの既定の順）')
    .option('--permission-mode <mode>', 'メンバーの permission mode（既定は config.jsonc のメンバーの欄・$ROSTER_PERMISSION_MODE・メンバーの既定の順）')
    .option('--compact-window <トークン数>', 'メンバーの自動の圧縮の窓（200000 以上の整数。既定は config.jsonc のメンバーの欄・$ROSTER_COMPACT_WINDOW の順。どれも無ければ渡さない）')
    .option('--code-mode', 'メンバーを Code Mode（CLAUDE_CODE_EXPERIMENTAL_CODE_MODE=1）で起こす（起こす時だけ効く。付けずに起こし直すと外れる）')
    .option('--note <一言>', '【brief】に添える一言（メンバーが動いているとき）')
    .option('--supersede', '続きの【brief】で、済んでいない前の依頼書を取り消す（本文に「取り消す: …」と載る）')
    .option('--after', '続きの【brief】で、済んでいない前の依頼書を済ませてから、これをさせる（本文に載る）')
    .option('--keep-open', '続きの【brief】で、まだ応えていない問いを結ばずに（開いたまま）依頼書を送る（問いが 2 つ以上・--supersede で 1 つ以上の時は、付けないと止まる。本当に別の話の時だけ）')
    .option('--no-issue-copy <訳>', '課題（Jira・GitHub の Issue の Key）の写しのページを作らずに振る。訳はメンバーに届く')
    .option('--members <数>', 'Tech Lead メンバーが起こしてよい repo のメンバーの数の上限を下げる（--role tech-lead だけ。1〜5。無ければ 5。戻すなら 5）')
    .option('--mcp <名...>', '許したメンバーにだけ渡す MCP の server（設定の mcp 欄で optIn の物）。名簿に残り、起こし直しでも続く')
    .option('--no-mcp', '名簿の MCP の許し（--mcp）を外す（用語の直しが済んだメンバーを別の課題に移す時）')
    .option('--wait <秒>', '起こしたメンバーの roster hello を待つ秒（0 なら待たない）', '90')
    .option('--for <id>', '元の頼み（この依頼書を出す元になった頼み）の id を名指す（道の記録。HUMAN の答えから出た依頼書など。命令は時刻では付けない）')
    .option('--no-cause', '使われていない問いが 1 つの時に、命令がそれを元の頼みに付けるのをやめる（どの問いからも出ていない依頼書）')
    .action(async (key: string, { issueCopy, members, cause, ...options }: Omit<AssignOptions, 'wait' | 'role' | 'noIssueCopy' | 'members' | 'noCause'> & { wait: string, role: string, issueCopy: true | string, members?: string, cause: boolean }) => {
      if (!(ASSIGNABLE_ROLES as string[]).includes(options.role)) throw new TpmError(`--role は ${ASSIGNABLE_ROLES.join('・')} のどれかにしてください（Director は roster start が起こす。tpm は Director だけ）`);
      // commander は --no-issue-copy <訳> を issueCopy（既定 true・付けたら訳の字）にする。--no-cause も同じ（cause の既定は true）。
      const skip = issueCopy === true ? {} : { noIssueCopy: issueCopy };
      const ctx = createContext();
      // 共有の課題の Key をそのまま新しく振るのは断る（対の local-N で振る。今動く共有の課題は通す。t-ga44）。
      assertNotSharedKey(ctx, key, options.role as RoleName);
      print(await assign(ctx, key, { ...options, ...skip, ...(cause ? {} : { noCause: true }), ...(members === undefined ? {} : { members: Number(members) }), role: options.role as RoleName, wait: Number(options.wait) }));
    });
  program.command('close <key>').description('メンバーの居場所を閉じ、名簿から消す（【dismiss】で終えた t- の課題なら、part_of で結んだローカルの課題を済みにする）').action(async (key: string) => print(await close(createContext(), key)));
  const member = program.command('member').description('Tech Lead メンバーが、自分の課題の repo のメンバーを起こす・依頼書と知らせを送る・片付けさせる・閉じる');
  {
    member.command('add <name>').description('repo のメンバー（Software Engineer メンバー）を起こし、依頼書を渡す（名簿の Key は <課題の Key>.<名>）')
      .requiredOption('--brief <URL>', '依頼書の URL（課題の概要の節が要る）')
      .option('--cwd <folder>', 'メンバーを起こす folder（受け持つ repo。既定は Tech Lead メンバーの folder）')
      .option('--title <短い題>', '居場所の題に付ける短い題')
      .option('--wait <秒>', '起こしたメンバーの roster hello を待つ秒（0 なら待たない）', '90')
      .action(async (name: string, options: { brief: string, cwd?: string, title?: string, wait: string }) => print(await memberAdd(createContext(), name, { ...options, wait: Number(options.wait) })));
    member.command('brief <name>').description('【brief】居る repo のメンバーに、次の依頼書を送る')
      .requiredOption('--brief <URL>', '依頼書の URL')
      .option('--note <一言>', '【brief】に添える一言')
      .option('--supersede', '済んでいない前の依頼書を取り消す（本文に「取り消す: …」と載る）')
      .option('--after', '済んでいない前の依頼書を済ませてから、これをさせる（本文に載る）')
      .option('--keep-open', 'まだ応えていない問いを結ばずに（開いたまま）依頼書を送る（問いが 2 つ以上・--supersede で 1 つ以上の時は、付けないと止まる。本当に別の話の時だけ）')
      .action(async (name: string, options: { brief: string, note?: string, supersede?: boolean, after?: boolean, keepOpen?: boolean }) => print(await memberBrief(createContext(), name, options)));
    member.command('notify <name> <text>').description('【notify】repo のメンバーに、知らせ・問いへの答えを送る（返事は要らない）。そのメンバーに、まだ応えていない【ask-lead】が 1 つあれば、それを返事の先にする')
      .option('--reply-to <id>', '返事の先のメッセージの id（まだ応えていない問いがいくつもある時に、名指す）')
      .option('--no-reply', '問いへの返事でない（返事の先を付けない）。まだ応えていない問いがあれば、送らずに止まる')
      .option('--keep-open', '問いへの返事でなく、まだ応えていない問いを開いたまま送る（本当に別の話の時だけ）')
      .action(async (name: string, text: string, options: { replyTo?: string, reply: boolean, keepOpen?: boolean }) => print(await memberNotify(createContext(), name, { text, ...(options.replyTo === undefined ? {} : { replyTo: options.replyTo }), ...(options.reply ? {} : { noReply: true }), ...(options.keepOpen === true ? { keepOpen: true } : {}) })));
    member.command('dismiss <name>').description('【dismiss】repo のメンバーに、片付けの指示を送る（受けたメンバーは【end】を返す。受けたら roster member close）')
      .option('--supersede', '済んでいない依頼書・まだ見ていないメッセージを取り消す')
      .action(async (name: string, options: { supersede?: boolean }) => print(await memberDismiss(createContext(), name, options)));
    member.command('close <name>').description('片付けの終わった（か、居場所の無い）repo のメンバーを閉じ、名簿から消す')
      .action(async (name: string) => print(await memberClose(createContext(), name)));
  }
  program.command('hello').description('名乗る（TPM メンバーは宛先を状態に書いて名簿を出す。メンバーは受け持ちを返す）')
    .option('--model <model>', 'TPM メンバーの model（既定は roster start が起こす model。$ROSTER_MODEL があればそれ）')
    .option('--effort <effort>', 'TPM メンバーの effort（既定は $CLAUDE_EFFORT、無ければ roster start が起こす effort）')
    .action(async (options: { model?: string, effort?: string }) => print(await hello(createContext(), options)));
  program.command('after-compact').description('文脈を圧縮した後に、読み直す skill と決まりの path・受け持ち・返していないレビューの頼み・開いた PR を出す（SessionStart の hook。読むだけで、送らない）')
    .action(() => print(afterCompact()));
  program.command('inbox').description('自分宛てで、まだ届いていないメッセージを出す（段の区切りに見る）').action(async () => print(await inboxNow(createContext())));
  registerMessages(program, print);
  registerReview(program, print);
  registerPr(program, print);
  program.command('time <key>').description('課題にかかった時間を、状態の移りの記録から分けて出す（メンバーごとの作業中・待ちの時間と、どのメンバーの記録も動かなかった長い空き）')
    .option('--gap <分>', `長い空きとみなす長さ（分。既定は ${GAP_MINUTES}）`)
    .action((key: string, options: { gap?: string }) => print(time(createContext(), key, options.gap === undefined ? {} : { gapMinutes: Number(options.gap) })));
  program.command('image').description('公開の image の digest・tag を registry から読む（curl でなく docker manifest inspect を、鍵を渡さない空の設定で打つ。読むだけ）')
    .command('digest <ref>').description('<image>:<tag> の digest・platform・大きさを出す。<image>:<tag>@sha256:… なら、tag が今その digest を指しているかを照らす（終了コード: 0 読めた・一致／10 違う／30 registry に無い／1 読めない）')
    .action((ref: string) => {
      const r = imageDigest(ref, exec);
      print(r.lines);
      process.exitCode = r.code;
    });
  const watching = program.command('watch').description('PR の CI・merge の後の main の workflow・tag の push で動いた workflow・名指した回 1 つ・GitHub の戻りを、model を使わずに見張る（裏で起こして手を止める。終わると起こされ、終了コードで結果が分かる: 0 通った・10 落ちた・20 まだ（長さを過ぎた）・30 付いていない・1 見張れない）');
  const watched = (r: WatchResult): void => {
    print(r.lines);
    process.exit(r.code);
  };
  const notMine: [string, string] = ['--not-mine <訳>', '自分の課題の物でない PR を、訳を書いて見張る（無ければ、PR の head の branch が <課題の Key>/ で始まらず題にも Key が無い PR と、状態の合わない PR は、見張らずに 1 で終わる）'];
  const timeout = (kind: keyof typeof WATCH_MINUTES): [string, string] => ['--timeout <分>', `見張る長さ（単位は分。秒ではない。既定は ${WATCH_MINUTES[kind]}、上限は ${MAX_MINUTES}。0 なら、今の様子を 1 回見て、待たずに終わる）`];
  watching.command('pr <url>').description('PR の今の head の commit の check が、全て終わるまで見張る（数では待たない。落ちた check が 1 つ分かれば、そこで終わる）')
    .option(timeout('pr')[0], `${timeout('pr')[1].slice(0, -1)}。読むだけのメンバー（Staff Engineer メンバー・Auditor・Managing Editor）は、書かなければ 0）`)
    .option(...notMine)
    .action(async (url: string, options: { timeout?: string, notMine?: string }) => watched(await watchPr(createContext(), url, { ...(options.timeout === undefined ? {} : { timeout: Number(options.timeout) }), ...(options.notMine === undefined ? {} : { notMine: options.notMine }) })));
  watching.command('main <url>').description('merge した PR の、merge の commit で main に動いた workflow が、全て終わるまで見張る（workflow ごとに、いちばん新しい回で判じる。落ちた物が分かっても、全て終わるまで待つ）')
    .option(...timeout('main'))
    .option(...notMine)
    .action(async (url: string, options: { timeout?: string, notMine?: string }) => watched(await watchMain(createContext(), url, { ...(options.timeout === undefined ? {} : { timeout: Number(options.timeout) }), ...(options.notMine === undefined ? {} : { notMine: options.notMine }) })));
  watching.command('tag <tag>').description('tag の push で動いた workflow（release・docs など）が、全て終わるまで見張る（tag の commit の回だけ。判じ方は main と同じ。落ちた物が分かっても、全て終わるまで待つ）')
    .requiredOption('--repo <owner/repo>', 'tag を打った repo')
    .option(...timeout('tag'))
    .action(async (tag: string, options: { repo: string, timeout?: string }) => watched(await watchTag(createContext(), tag, { repo: options.repo, ...(options.timeout === undefined ? {} : { timeout: Number(options.timeout) }) })));
  watching.command('run <run>').description('名指した workflow の回 1 つが終わるまで見張る（branch を ref に gh workflow run で起こした回など、PR・main・tag に付かない回。判じ方は main と同じ。後の回に替わった取り消しも落ちた）')
    .option('--repo <owner/repo>', '回の repo（回の URL を書けば要らない）')
    .option(...timeout('run'))
    .action(async (run: string, options: { repo?: string, timeout?: string }) => watched(await watchRun(createContext(), run, { ...(options.repo === undefined ? {} : { repo: options.repo }), ...(options.timeout === undefined ? {} : { timeout: Number(options.timeout) }) })));
  watching.command('github').description('GitHub が応えるようになるまで見張る（gh・git push が 5xx や繋がらない誤りで落ちた時。続けて 2 度応えたら「戻った」）')
    .option('--repo <owner/repo>', 'この repo を読めるかで見る（無ければ、API が応えるかで見る）')
    .option(...timeout('github'))
    .action(async (options: { repo?: string, timeout?: string }) => watched(await watchGithub(createContext(), { ...(options.repo === undefined ? {} : { repo: options.repo }), ...(options.timeout === undefined ? {} : { timeout: Number(options.timeout) }) })));
  watching.command('log <url> [side]').description('落ちた PR の check（side が pr。既定）か、merge の後の main の workflow（side が main）の job ごとに、落ちた step と log の終わりの N 行だけを出す（読むだけ。subagent（agent type ship-reader）が落ちた所を読むのに使う）')
    .option('--job <id>', 'この job だけを読む')
    .option('--lines <N>', `log の終わりから出す行の数（既定は ${LOG_LINES}）`)
    .action((url: string, side: string | undefined, options: { job?: string, lines?: string }) => {
      if (side !== undefined && side !== 'pr' && side !== 'main') throw new TpmError('side は pr か main にしてください');
      print(watchLog(createContext(), url, { ...(side === undefined ? {} : { side }), ...(options.job === undefined ? {} : { job: Number(options.job) }), ...(options.lines === undefined ? {} : { lines: Number(options.lines) }) }));
    });
  program.command('ship <url>').description('レビューの後の「PR の CI を待つ → 全て通った時だけ merge → main の workflow を待つ」を 1 つにまとめる（裏で起こして手を止める。待つ前と merge の直前に roster pr merge と同じ確かめを通す。方法の旗は、repo が方法をいくつも許す時に要る。終了コード: merge していない 1 断った（旗が要るのに無い時も）・10 CI が落ちた・20 長さを過ぎた・30 check が付いていない／merge した 0 main も通った・11 main が落ちた・12 main を見張れない・21 main が長さを過ぎた・31 main の workflow が無い／13 merge したか分からない）')
    .option('--timeout <分>', `全体の長さ（単位は分。秒ではない。既定は ${WATCH_MINUTES.ship}、上限は ${MAX_MINUTES}。PR の CI はそのうち ${WATCH_MINUTES.pr} 分まで、main の workflow は残りの全部）`)
    .option('--merge', 'merge の commit を作る')
    .option('--squash', 'squash して merge する')
    .option('--rebase', 'rebase して merge する')
    .option('--not-mine <訳>', '自分の課題の物でない PR を、訳を書いて見張り、merge する（無ければ、PR の head の branch が <課題の Key>/ で始まらず題にも Key が無い PR は止める）')
    .action(async (url: string, options: Partial<Record<MergeMethod, boolean>> & { timeout?: string, notMine?: string }) => {
      const method = methodOf(options);
      watched(await ship(createContext(), url, { ...(options.timeout === undefined ? {} : { timeout: Number(options.timeout) }), ...(method === undefined ? {} : { method }), ...(options.notMine === undefined ? {} : { notMine: options.notMine }) }));
    });
  program.command('push').description('repo に宣言した確かめ（push する commit の .claude/roles/config.jsonc の push の欄。branch が一覧を変えていれば、main と分かれた所からの差を出す）を全て流し、全て通った時だけ、確かめた commit を origin の同じ名の branch へ push する。確かめの受ける CARGO_TARGET_DIR が worktree の外を指す時は、外を指す初めの確かめの直前（待ちの後）に追われた file（submodule の中も）を全て touch する（共有の target の作り済みを使わせないため）。確かめ 1 つの前ごとに、cargo・vitest の確かめなら同じ種のほかの物が 1 本でも流れているか、1 分の load が 40 以上か、push を待たせる印の付いた他人の割り当てが始まっていれば、30 秒おきに見直して待つ。cargo・vitest・Playwright・image の build の確かめの回は roster heavy runs の記録にも残す（待つ行は 1 行ずつ出す。待ちは合わせて 60 分まで）（裏で起こして手を止める。終了コード: 0 push した・10 確かめが落ちた・1 断った・2 git fetch か git push が落ちた（fetch なら確かめは流していない）・20 待ちの上限を過ぎた（push していない。打ち直す））')
    .option('--tag <tag>', 'release の tag を push する（確かめは流さない。tag の commit が origin の既定の branch に在る時だけ）')
    .option('--force-with-lease', 'rebase した branch を、remote が動いていない時だけ上書きする（--force は受けない）')
    .option('--no-checks <訳>', 'push する commit に確かめの宣言が無い時に、確かめを流さずに push する訳（push する commit に宣言があれば断る。宣言が足される前に切った branch も断る。メンバーは自分で付けず、roster ask tpm で聞く）')
    .action(async (options: { tag?: string, forceWithLease?: boolean, checks?: string | boolean }) => {
      const noChecks = typeof options.checks === 'string' ? options.checks : undefined;
      const ctx = createContext();
      // push する commit の文と差分を、ローカルの課題に照らし、公開の repo なら commit の文の署名も当てる（outbound.ts。AI-119 段 5・signature.ts。local-36。tag は main に在る commit なので当てない）。
      const outbound = options.tag === undefined ? await pushGate(ctx, process.cwd()) : await outboundTagGate(ctx, process.cwd(), options.tag);
      // サービスの道の間は、待ちの門が読む割り当ての控えを、始める前に 1 度だけ読み直す（3 秒で切る。読み直せなくても push は止めない）。
      const stale = options.tag === undefined ? await rereadPermits(permitsDir(ctx), url => ctx.clients.resourceScheduler(url), ctx.now) : undefined;
      // 待ちの行より先に、その場で出す（古い控えで待っている間に、控えのまま判じていると分かるように）。
      if (stale !== undefined) print([stale]);
      const r = push(ctx, { cwd: process.cwd(), ...(options.tag === undefined ? {} : { tag: options.tag }), ...(options.forceWithLease === true ? { forceWithLease: true } : {}), ...(noChecks === undefined ? {} : { noChecks }), ...(outbound === undefined ? {} : { outbound }) });
      // push した時は、同じ commit の前の落ちと比べ、たまに落ちる試験を台帳に書く（終了コードは変えない。t-q49q）。
      print(r.lines);
      if (r.code === PUSH_EXIT.pushed && r.record !== undefined) print(await findPushFlaky(ctx, r.record));
      // 確かめの回の写しを resource-scheduler へ送る（写しの印が在る時だけ。process.exit の前に済ませる。終了コードは変えない。AI-130 の段 6）。
      await mirrorSettled();
      process.exit(r.code);
    });
  const task = program.command('task').description('ローカルの課題（local-issues。ほかの開発者に共有しない、HUMAN と AI だけの課題の置き場）');
  task.command('allow-owners <names...>').description('出してよい GitHub の owner の一覧（外へ出す字を当てずに通す的）を置き換える（HUMAN が自分の terminal で打つ。残す名を全て打つ。container exec で local-issues.box の中の口へ送る。session からは guard が止める）')
    .action(async (names: string[]) => {
      if (rowKeyOf(process.env) !== undefined || insideCli(process.env) !== undefined) {
        print(['断った: roster task allow-owners は、HUMAN が自分の terminal（Claude Code の外）で打ちます（守りを外す向きの変えを HUMAN の手に限るため）']);
        process.exit(1);
      }
      const r = await allowSet(createContext(), ownerNames(names));
      print(r.lines);
      process.exit(r.code);
    });
  task.command('add <title>').description('ローカルの課題を足す（番号 local-N は local-issues が採る）')
    .option('--body <本文>', '本文')
    .option('--status <状態>', 'todo（既定）・in_progress・waiting・done')
    .option('--wait <待ち>', '先回りして片付けられる課題の待ち（build:<分> か deploy:<分>）')
    .action(async (title: string, options: AddOptions) => print(await taskAdd(createContext(), title, options)));
  task.command('show <key>').description('ローカルの課題 1 つ（本文・結び・外の課題の写し）を出す')
    .action(async (key: string) => print(await taskShow(createContext(), key)));
  task.command('list').description('ローカルの課題を並べる（HUMAN が上げた物が上げた新しい順に頭。順は local-issues が決める）')
    .option('--status <状態>', '状態で絞る')
    .option('--linked-to <Key>', '結んだ相手（local-3・t-abcd・ABC-12・owner/repo#12）で絞る')
    .action(async (options: ListOptions) => print(await taskList(createContext(), options)));
  task.command('link <key> <target>').description('ローカルの課題を、ほかの課題（local-3・t-abcd・ABC-12・owner/repo#12）に結ぶ')
    .option('--kind <種類>', 'related（既定）・part_of・blocked_by')
    .action(async (key: string, target: string, options: { kind?: string }) => print(await taskLink(createContext(), key, target, options.kind)));
  task.command('unlink <key> <target>').description('結びを外す')
    .option('--kind <種類>', 'related（既定）・part_of・blocked_by')
    .action(async (key: string, target: string, options: { kind?: string }) => print(await taskUnlink(createContext(), key, target, options.kind)));
  task.command('status <key> <status>').description('状態を替える（todo・in_progress・waiting・done。対の課題は正本の Jira・GitHub で替えるので断る）')
    .option('--note <訳>', '読めない印の付いた対の課題を done にする時の訳（本文の終わりに足す）')
    .action(async (key: string, status: string, options: { note?: string }) => print(await taskStatus(createContext(), key, status, options.note)));
  task.command('pair [key]').description('共有の課題（Jira・GitHub）の対にする（TPM 側だけ）: <Key> --to <local-N> は在るローカルの課題を対にし、--roster は名簿の Jira・GitHub の課題管理の課題に全て対を作る')
    .option('--to <local-N>', '対にする在るローカルの課題')
    .option('--roster', '名簿の Jira・GitHub の課題管理の課題に、全て対を作る（在れば番号を出す。部下の TPM メンバーは自分の班の行だけ）')
    .action(async (key: string | undefined, options: PairOptions) => print(await taskPair(createContext(), key, options)));
  task.command('raise <key>').description('先に始める物として上げる（HUMAN の手。session からは HUMAN の言葉を --human で写す。guard も止める）')
    .option('--human <言葉>', 'HUMAN の言葉（そのまま）')
    // 前の名（local-78 まで）。help に出さず、--human と同じに動く。
    .addOption(new Option('--ceo <言葉>').hideHelp())
    .option('--reason <訳>', '訳')
    .action(async (key: string, { human, ceo, ...options }: { human?: string, ceo?: string, reason?: string }) => {
      const ctx = createContext();
      const words = formerOptions(ctx, '--human', human, [['--ceo', ceo]]);
      print(await taskRaise(ctx, key, { ...options, ...(words === undefined ? {} : { human: words }) }));
    });
  task.command('lower <key>').description('上げた印を外す（HUMAN の手。session からは HUMAN の言葉を --human で写す）')
    .option('--human <言葉>', 'HUMAN の言葉（そのまま）')
    .addOption(new Option('--ceo <言葉>').hideHelp())
    .action(async (key: string, { human, ceo }: { human?: string, ceo?: string }) => {
      const ctx = createContext();
      const words = formerOptions(ctx, '--human', human, [['--ceo', ceo]]);
      print(await taskLower(ctx, key, words === undefined ? {} : { human: words }));
    });
  task.command('refresh [key]').description('結んだ外の課題（Jira・GitHub）の Key・URL・題・状態だけを読んで写す（外へは書かない。Codex CLI の囲いの中では断る）')
    .action(async (key: string | undefined) => print(await taskRefresh(createContext(), key)));
  task.command('owners').description('出してよい GitHub の owner の一覧と、最後に変えた時刻・道を出す（誰でも打てる）')
    .action(async () => {
      print(await ownerStatus(createContext()));
    });
  registerIncident(program, print);
  registerAudit(program, print, readStdin);
  registerEditor(program, print);
  program.command('setup').description('新しい環境で、HUMAN が project の folder で 1 度打つ準備（container system・DNS の domain box・castlist・NATS・artifact-shelf・message-records・lightboard（画面のサーバー）の無い物だけを順に作り、名でつながるかを確かめる。sudo は box が無い時の 1 行だけ。終了コード: 0 全て在る・1 止まった・10 --check で作る物がある）')
    .option('--check', '見るだけ（読むだけの命令しか打たない。メンバーからも打てる）')
    .option('--org-name <名>', `組織が見つからず、組織を組む案を出して [y/N] を聞く時の、組織の folder の名（班の隣。既定は班の設定の director、無ければ ${DEFAULT_ORG_NAME}）`)
    .action(async (o: { check?: boolean, orgName?: string }) => {
      // 組織が見つからない folder: その folder を班にし、隣に組織を組む案を出す（--check は案を出して 10。HUMAN の端末なら [y/N] を聞き、y で書いてから組織で準備を続ける。AI-148）。
      // 聞くのは HUMAN の端末だけ（setup と同じ確かめ。そうでなければ書かずに断る）。
      const here = realpathSync(envOf(process.env, 'PROJECT') || process.cwd());
      const planning = { ...(o.orgName === undefined ? {} : { name: o.orgName }), root, env: process.env };
      const plan = planOrg(here, planning);
      if (plan?.kind === 'make' && o.check === true) {
        // castlist の在る folder（組織の無い形で動いている folder）は、案を出した後も今の --check を続ける（終了コードは 10 のまま。review-3 の提案 3）。
        const more = plan.teamCastlist !== undefined;
        print([...orgPlanLines(plan), `roster setup（--check を付けずに）が、この案を出して [y/N] を聞き、y で書いてから準備を続ける${more ? '' : '。組織を組むまで、ほかの物は見ていない'}`]);
        if (more) print((await setup(createContext(), { check: true })).lines);
        process.exitCode = 10;
        return;
      }
      // 組めない所の --check は、訳を出して今までどおり見る（見るだけなので止めない）。
      if ((plan?.kind === 'refuse' || plan?.kind === 'skip') && o.check === true) print([`注: 組織を組む案を出さない: ${plan.reason}。手順: ${ORG_STEPS_URL}`]);
      // home の外で --check でない時も、案を出さない訳を先に出す（後で出る断りの文の「組織を組む案」が、この場合には当てはまらないため。review-3 の提案 4）。
      if (plan?.kind === 'skip' && o.check !== true) print([`組織を組む案を出しません: ${plan.reason}`]);
      if (plan !== undefined && plan.kind !== 'skip' && o.check !== true) {
        requireSetupTerminal(process.env, () => process.stdin.isTTY === true);
        const offered = await offerOrg({ ...planning, given: here, via: 'setup', now: new Date(), ask: prompt => askYesNo(prompt, process.stdin, process.stdout), say: line => console.log(line) });
        if (offered !== 'made') {
          process.exitCode = offered === 'abort' ? 130 : 1;
          return;
        }
      }
      const r = await setup(createContext(), { check: o.check === true });
      print(r.lines);
      process.exitCode = r.status;
    });

  const mcp = program.command('mcp').description('メンバーに渡す MCP の server（設定の mcp 欄）');
  mcp.command('check').description('宣言した MCP の server に initialize を送り、つながるかを見る（http の server は headersHelper の header で送り、stdio の server は command を起こして送る。読むだけ。終了コード: 0 全てつながる・宣言が無い、1 つながらない物がある）')
    .option('--with-opt-in', '全ての項を確かめる（許したメンバーにだけ渡す server（optIn）と、打った人の役の限り（roles）の外の項も。headersHelper・command を動かす。書く利用者で login しうる。メンバーからは打てない）')
    .action(async (o: { withOptIn?: boolean }) => {
      const ctx = createContext();
      const role = roleOf(ctx.env);
      if (o.withOptIn === true && role !== undefined && role !== 'devops-engineer') throw new TpmError('--with-opt-in は、メンバーからは打てません（書く側の headersHelper が書く利用者で login するため）。確かめるのは HUMAN か DevOps Engineer メンバー');
      // ふだんは、打った人に渡す server だけを確かめる（optIn の項と、役の限り（roles）の外の項は起こさずに訳を出す）。--with-opt-in は全て。
      const held = o.withOptIn === true ? [] : Object.keys(ctx.config.mcp).filter(name => ctx.config.mcp[name]?.optIn === true);
      const outside = o.withOptIn === true ? [] : Object.keys(ctx.config.mcp).filter(name => !held.includes(name) && !roleAllows(ctx.config.mcp[name] ?? {}, isTpmRole(role) ? undefined : role));
      const probed = Object.fromEntries(Object.entries(ctx.config.mcp).filter(([name]) => !held.includes(name) && !outside.includes(name)));
      const r = mcpCheckLines(ctx.config.mcp, await probeAll(probed, ctx.env), held, outside);
      print(r.lines);
      process.exitCode = r.code;
    });

  const heavy = program.command('heavy').description('CPU の割り当て（CPU負荷が高い試しのため。前の名「許しの枠」。roster を動かす環境に 1 つの記録を、鍵の中で読み書きする。同時に 1 人。軽い割り当て（--light）だけは 2 つまで重ねてよい）');
  heavy.command('permit <key>').description('DevOps Engineer メンバーが、メンバーのCPU負荷が高い試しに CPU を割り当てる行を書く（時刻の重なる割り当てが在れば書かない。ただし --light の軽い割り当ては、別の Key の軽い割り当て 1 つと load 20 未満なら重ねて書く。先の割り当ても約束できる。頭の「答え:」の行を【done】に写す。終了コード: 0 割り当てた／10 待たせる／1 書けない）')
    .requiredOption('--what <何を>', '何を流すか（1 行）')
    .requiredOption('--minutes <分>', '割り当てる長さ（分。1〜60）')
    .option('--start <始まり>', '先の割り当てを約束する時の、割り当ての始まり（UTC。例 2026-12-23T14:00:00Z。無ければ今から）')
    .option('--raw', '素で打つ印を付ける（割り当ての間、guard はこのメンバーが素で打った重い命令を止めない。roster heavy run が落ちて流せない時の逃げ道。流した物は記録に残る）')
    .option('--holds-pushes', 'push を待たせる印を付ける（割り当てが始まってから終わるまで、ほかのメンバーの roster push は確かめを流さずに待つ。e2e 一式など、push を止めるべき割り当てに付ける。早く終えたら、流すメンバーが roster heavy return で返す）')
    .option('--light', '軽い割り当ての印を付ける（--kind が要り、種は cargo・vitest・playwright・shot（撮りだけ）だけ。別の Key の軽い割り当て 1 つと重ねてよい（shot と playwright の割り当ては重ねない）。--raw・--holds-pushes とは並べない）')
    .option('--pair', '名指しの割り当ての印を付ける（--kind が要り、種は --light と同じ。重なる間の回は軽い形で流す条件で、軽い割り当てか別の名指しの割り当て 1 つと重ねてよい。重なる間の回は 1 回 10 分まで。--light・--raw・--holds-pushes とは並べない）')
    .option('--kind <種>', '割り当ての内として流してよい種（cargo・vitest・playwright・image・script・blender・shot。shot は撮り（roster chrome run・roster chrome shot）だけの軽い割り当て。container は image と読む。繰り返すか , で並べる。無ければ種を問わない。外の種は、割り当てが無いものとして短い物の線で判じる）', (value: string, list: string[] = []) => [...list, ...value.split(',')])
    .option('--runs <回>', '割り当ての内の全部の回の上限（1〜99。打ち直し・落ちた回を含む。使い切ったら roster heavy run が 76 で断る）')
    .option('--per30 <回>', '流す時刻から 30 分さかのぼる窓の内の回の上限（1〜99・--runs 以下。使い切ったら 76 で断り、次に流せる時刻を出す）')
    .option('--ask <id>', 'サービスの道の間: 判じを待つ頼み（roster heavy asks の id）を名指して割り当てる（置けたら、頼みは列から外れる。書かなくても、その Key の判じを待つ頼みが 1 つだけなら命令が名指す）')
    .option('--no-ask', 'サービスの道の間: 頼みを名指さずに置く（列の頼みと別の中身の割り当てを、同じ Key に置く時。頼みは列に残る）')
    .action(async (key: string, options: { what: string, minutes: string, start?: string, holdsPushes?: boolean, raw?: boolean, light?: boolean, pair?: boolean, kind?: string[], runs?: string, per30?: string, ask?: string | false }) => {
      const r = await heavyPermit(createContext(), key, { ...options, minutes: Number(options.minutes) });
      print(r.lines);
      process.exitCode = r.code;
    });
  heavy.command('run <command...>').description(`手で流す重い命令（cargo の build を伴う命令・vitest・playwright test・image の build・設定に並べた script・--background の Blender）を、メンバーの側の線（自分の割り当ての内なら load ${LOAD_LIMIT} 未満、割り当ての外なら短い物。どちらもほかの同じ種が流れていない。playwright は Chrome を起こすほかの物（撮りの回・roster chrome start の Chrome）も流れていない。軽い割り当てが重なる間は相手の割り当てと 1 本ずつで、各回の前に load 20 未満・1 回 5 分まで）に当ててから流し、流した物を記録に残す（roster heavy run -- <命令>。終了コード: 子の物／${RUN_BUSY} ほかの同じ種・Chrome・load で断った／${RUN_SPENT} 割り当ての回数を使い切った・割り当てと種が合わず短い物でもないので断った／${RUN_NO_PERMIT} 割り当てが無く短い物でないので断った／1 受けない形。1 分を越えそうなら run_in_background で）`)
    .action(async (command: string[]) => {
      const ctx = createContext();
      process.exitCode = await heavyRun(ctx, command, { chromes: () => startedChromeLines(ctx, realChromeOps), load: realHeavyLoad, procs: { ...realProcs, group: groupMembers }, run: realRun(pid => realProcs.startedAt(pid)), cwd: process.cwd(), gitRoot: realGitRoot, repoOf: realRepoOf, print: line => process.stdout.write(`${line}\n`) });
    });
  heavy.command('runs').description('roster heavy run が流した記録を、Key ごとに読む（種・長さ・終了・流す前の load・割り当ての始まりと、割り当てごと・短い物の数。読むだけ。既定は 60 分の内）')
    .option('--key <Key>', 'この Key の回だけ')
    .option('--since <分>', '何分前からの回か（既定 60）')
    .option('--slot <始まり>', 'この始まりの割り当ての内の回だけ（UTC。--since は見ない）')
    .option('--json', '1 回を 1 行の JSON で出す')
    .action(async (options: { key?: string, since?: string, slot?: string, json?: boolean }) => print(await heavyRuns(createContext(), { ...(options.key === undefined ? {} : { key: options.key }), ...(options.slot === undefined ? {} : { slot: options.slot }), ...(options.json === true ? { json: true } : {}), ...(options.since === undefined ? {} : { since: Number(options.since) }) })));
  heavy.command('hold <key>').description('DevOps Engineer メンバーが、load が高くて待たせる時の「答え:」の行を作る（記録は書かない。待たせるかは DevOps Engineer メンバーが判じる）')
    .requiredOption('--what <何を>', '何を流す頼みか（1 行）')
    .requiredOption('--until <時刻>', '頼み直してよくなる時刻（UTC。例 2026-12-23T14:00:00Z）')
    .action((key: string, options: { what: string, until: string }) => print(heavyHold(createContext(), key, options)));
  heavy.command('list').description('過ぎていない割り当てと、今の 1 分の load を出す（読むだけ）').action(async () => print(await heavyList(createContext())));
  heavy.command('end <key>').description('DevOps Engineer メンバーが、メンバーの割り当ての行を消す（流すメンバーが早く止めた時。Key と始まりの両方が合う、始まった割り当てだけ）')
    .requiredOption('--from <始まり>', '消す割り当ての始まり（UTC。割り当てた時に命令が出し、答えと「止めた」の知らせに添えられた時刻）')
    .action(async (key: string, options: { from: string }) => print(await heavyEnd(createContext(), key, options)));
  heavy.command('cancel <key>').description('DevOps Engineer メンバーが、約束した先の割り当てを取り消す（Key と始まりの両方が合う、始まる前の割り当てだけ）')
    .requiredOption('--from <始まり>', '取り消す割り当ての始まり（UTC。約束した時に命令が出した時刻）')
    .action(async (key: string, options: { from: string }) => print(await heavyCancel(createContext(), key, options)));
  heavy.command('return').description('流すメンバーが、自分の CPU の割り当てを返す（早く終えた時・使わない時。自分の Key の割り当てだけ。内の回が流れている間は返せない）')
    .option('--from <始まり>', '返す割り当ての始まり（UTC。無ければ、始まった割り当てが 1 つの時にそれを返す。始まる前の割り当てを返す時は必ず書く）')
    .action(async (options: { from?: string }) => print(await heavyReturn(createContext(), options)));
  heavy.command('withdraw').description('サービスの道の間: 自分の Key の、待っている割り当ての頼み（resource-scheduler の列で待つ頼み・DevOps の判じを待つ頼み）を取り下げる').action(async () => print(await heavyWithdraw(createContext())));
  heavy.command('asks').description('サービスの道の間: resource-scheduler の頼みの列で待つ頼み（頼んだ順。DevOps の判じを待つ頼みも）を、id・Key・何を・訳つきで出す（読むだけ。誰でも打てる）').action(async () => print(await heavyAsks(createContext())));
  heavy.command('scope [action]').description('サービスの道の間: 自動で割り当ててよい頼みの形（範囲）と、自動を効かせているかを見る（何も書かない。誰でも打てる）。set は、書いた欄だけを替えて範囲を置く（DevOps Engineer メンバーだけ）')
    .option('--kinds <種>', 'set の時: 自動で割り当ててよい種（cargo・vitest・playwright・shot を , で並べる）')
    .option('--max-minutes <分>', 'set の時: 1 つの割り当ての長さの上限（分）')
    .option('--max-runs <回>', 'set の時: 割り当ての内の回数の上限')
    .option('--max-per30 <回>', 'set の時: 30 分の内の回数の上限')
    .option('--load-below <load>', 'set の時: 割り当てる時の 1 分の load の線（これ以上なら割り当てない）')
    .option('--poll-seconds <秒>', 'set の時: 列で待つ頼みが聞き直す間隔の上限（秒。来なければ列から外す）')
    .option('--keeper-wait-minutes <分>', 'set の時: 判じを待つ頼みを列に残す長さ（分）')
    .action(async (action: string | undefined, options: ScopeOptions) => print(await heavyScope(createContext(), action, options)));
  heavy.command('auto [action]').description('サービスの道の間: 自動の割り当てを効かせているかを見る（何も書かない。誰でも打てる）。on で戻し、off で止める（DevOps Engineer メンバーだけ。共有の環境の切り替え）').action(async (action: string | undefined) => print(await heavyAuto(createContext(), action)));
  heavy.command('mirror [action]').description('割り当てと流した回の記録の写しを、resource-scheduler（CPU の割り当てのサービス）へ送る印を置く・外す・今を見る（on・off は DevOps Engineer メンバーだけ。何も書かなければ、控えを送ってから、送った数・断られた数・残りを出す。誰でも打てる。正は今の file のままで、割り当ての判じは変わらない）')
    .option('--url <URL>', 'on の時の resource-scheduler の URL（無ければ http://127.0.0.1:8812。同じ host の中だけ）')
    .action(async (action: string | undefined, options: { url?: string }) => print(await heavyMirror(createContext(), action, options)));
  heavy.command('path [action]').description('CPU の割り当てと流した回を、誰が判じるか（道）を見る・切り替える。何も書かなければ今を見る（誰でも打てる）。service は手の道（host の file の仕組み）から、resource-scheduler が判じるサービスの道へ、manual はサービスの道から手の道へ切り替える（DevOps Engineer メンバーだけ。切り替えの間、ほかの命令は記録を書けない）')
    .option('--stopped', 'manual と一緒に: サービスが応えない時。container が止まっている事を確かめ、DB を「手の道の間」にして記録を出す 2 行を出す（何も替えない）')
    .option('--records <file>', 'manual --stopped と一緒に: 止めた container の DB から出した記録（resource-scheduler-server export の出力）で、手の道にする')
    .action(async (action: string | undefined, options: { stopped?: boolean, records?: string }) => print(await heavyPath(createContext(), action, {}, options)));
  heavy.command('drop-bad').description('DevOps Engineer メンバーが、割り当ての記録の読めない行を 1 つ、鍵の中で消す（file を手で書かない。字は roster heavy list の「読めない行」から写す）')
    .requiredOption('--line <行>', '消す読めない行の字（roster heavy list の「読めない行」の 1 行をそのまま）')
    .action(async (options: { line: string }) => print(await heavyDropBad(createContext(), options)));
  const infra = program.command('infra').description('インフラの環境の宣言と承認');
  infra.command('list').description('環境・手続き・承認を出す').action(() => print(infraList(createContext())));
  infra.command('diff').description('班の集めた設定の守りの宣言のうち、組織の守りに足りない物を出す（読むだけ。local-13）')
    .option('--history <時刻>', '書く前の控え（roster infra log の「書く前の控え」の名）と今の組織の設定の、守りの項の差を出す')
    .action((options: { history?: string }) => {
      const ctx = createContext();
      print(options.history === undefined ? infraDiff(ctx) : infraHistoryDiff(ctx, options.history));
    });
  infra.command('adopt [env...]').description('持ち主の DevOps Engineer メンバーが、repo の宣言を組織の設定に取り込む（書く前の控えと記録を残す。local-13）')
    .requiredOption('--from <repo>', '取り込みの元（clone の本体の checkout の folder か、GitHub の owner/repo）')
    .requiredOption('--note <訳>', '取り込む訳（--remove なら、減らすと決めた Director の言葉。組織の無い 1 班の形では HUMAN の言葉）')
    .option('--all', '元の環境と mcp の守りを、全て取り込む')
    .option('--remove', '守りを元の宣言に揃える（項を消す・手続きを弱める・元に無い名を消すのも通す）')
    .option('--mcp <名...>', '取り込む mcp の守り（deny・protect）の名')
    .action((env: string[], options: { from: string, note: string, all?: boolean, remove?: boolean, mcp?: string[] }) => print(infraAdopt(createContext(), env, options)));
  infra.command('log').description('組織の守りの変更の記録を出す（読むだけ。local-13）')
    .option('--since <時刻>', 'この時刻から後の行だけ（ISO 8601）')
    .action((options: { since?: string }) => print(infraLog(createContext(), options.since)));
  infra.command('approve <env>').description('TPM メンバーが、HUMAN の承認を時間付きで書く')
    .requiredOption('--minutes <分>', '承認が効く分')
    .option('--note <一言>', '何の承認か')
    .option('--team <班>', '承認を書く班（班の project の folder の名。Director と HUMAN の terminal だけがほかの班を名指せる。無ければ自分の班）')
    .action((name: string, options: { minutes: string, note?: string, team?: string }) => print(infraApprove(createContext(), name, { ...options, minutes: Number(options.minutes) })));
  infra.command('revoke <env>').description('TPM メンバーが承認を消す')
    .option('--team <班>', '承認を消す班（無ければ自分の班）')
    .action((name: string, options: { team?: string }) => print(infraRevoke(createContext(), name, options)));
  infra.command('run <env> <command...>').description('環境を名指して命令を打ち、記録を残す（roster infra run <env> -- <命令>）')
    .action(async (name: string, command: string[]) => {
      const ctx = createContext();
      const r = infraRun(ctx, name, command);
      // 子の標準出力は標準出力へ、標準エラーは標準エラーへ、字をそのまま出す（混ぜない。local-67）。
      process.stdout.write(r.stdout);
      process.stderr.write(r.stderr);
      // 動き始めた container の image を four-keys に送る（送れなければ溜める。命令の終了コードは替えない。four-keys.ts）。
      const started = startedOf({ at: r.at, env: name, command, status: r.status });
      if (started !== undefined) {
        const sent = await sendStarted(ctx, started);
        if (sent.note !== undefined) console.error(`roster: ${sent.note}`);
      }
      // process.exit でなく exitCode で終える（chrome run・castlist upgrade と同じく、pipe への書き出しを途中で切らないため。runProgram の後始末も走る）。
      process.exitCode = r.status;
    });

  const issue = program.command('issue').description('課題管理の課題（Jira・GitHub の Issue・ローカルの課題 local-N）を読む・進行中にする・閉じる');
  issue.command('view <key>').description('課題の題・状態・本文・コメントを出す（課題管理が none の project でも、Key の形で道具を選んで読む）')
    .action(async (key: string) => print(await issueView(createContext(), key)));
  issue.command('start [keys...]').description('TPM メンバーが課題を進行中にする（To Do・未着手の課題だけ。roster assign も、名乗りを受けた時と続きの【brief】の時にする。失敗の打ち直しと揃えに使う）')
    .option('--active', '名簿で動いているメンバー（【dismiss】を受けていない）の課題を全て見る')
    .option('--dry-run', '状態を読むだけで替えない（替える課題を並べる）')
    .action(async (keys: string[], options: IssueStartOptions) => print(await issueStart(createContext(), keys, options)));
  issue.command('close <keys...>').description('TPM メンバーが課題を済みにする（roster report end も【end】の時にする。【end】に「課題を閉じられなかった」と載った時の打ち直しに使う）')
    .action(async (keys: string[]) => print(await issueClose(createContext(), keys)));

  const page = program.command('page').description('依頼書と成果のページを、置き場（127.0.0.1 の artifact-shelf）に置く・読む・探す・消す');
  page.command('put <file>').description('ページを置き場に置き、控えを写して URL を出す（置き場が応えなければ置けない）')
    .requiredOption('--kind <種類>', PAGE_KINDS.join('・'))
    .option('--key <Key>', '課題の Key（メンバーは $ROSTER_KEY。TPM メンバーは要る）')
    .action(async (file: string, options: { kind: string, key?: string }) => print(await pagePut(createContext(), file, options)));
  page.command('path <url>').description('置き場の URL を控えの file の path にする（Read tool で読むため。控えに無ければ置き場から取る）')
    .option('--review', '図を字（下書き）に替えた写しを作り、その path を先に出す（レビューで読むため。元のページの path と、替えた物も出す）')
    .action(async (url: string, options: PagePathOptions) => print(await pagePath(createContext(), url, options)));
  page.command('list').description('置き場のページを絞って探す（今の project の新しい順）')
    .option('--key <Key>', '課題の Key')
    .option('--role <役割>', '置いたメンバーの役割（tpm・software-engineer など。前の置き場から入れた物は unknown）')
    .option('--workspace <宛先>', '置いたメンバーの居場所の宛先（workspace:12 など）')
    .option('--kind <種類>', PAGE_KINDS.join('・'))
    .option('--q <語>', '題と本文を探す')
    .option('--limit <件数>', '出す件数（1000 まで）', '50')
    .option('--oldest', '古い順に出す')
    .option('--all-projects', 'ほかの project のページも出す')
    .option('--reply <状態>', '返事の状態で絞る（waiting は返事待ち、answered は答えた物）')
    .option('--on <相手>', '--reply で絞る時の待ちの相手（human＝既定・review はレビューのメンバー・tpm は TPM メンバー）')
    .option('--json', '記録を JSON で出す')
    .action(async (options: PageListOptions) => print(await pageList(createContext(), options)));
  page.command('reply <urls...>').description('ページの返事の状態を手で直す（TPM メンバーだけ。いつもは roster ask human と roster answer が書く）')
    .option('--waiting', '返事待ちにする（既定は HUMAN の返事待ち）')
    .option('--answered', '答えたにする')
    .option('--on <相手>', '待ちの相手（human＝既定・review はレビューのメンバー・tpm は TPM メンバー。上げた件が決まったら --answered --on tpm）')
    .action(async (urls: string[], options: { waiting?: boolean, answered?: boolean, on?: string }) => print(await pageReply(createContext(), urls, options)));
  page.command('delete [urls...]').description('ページを置き場と控えから消す（TPM メンバーだけ。戻せない。一覧を見せ、--yes で消す）')
    .option('--key <key>', 'この Key のページを全て消す')
    .option('--project <name>', 'この project（状態の folder の名）のページを消す。--key が無ければ project のページを全て消す（既定は今の project）')
    .option('--yes', '一覧を見せるだけでなく、本当に消す')
    .option('--human <言葉>', 'Auditor が置いたページを消す訳（HUMAN の言葉。記録に残る）')
    // 前の名（--ceo は local-78 まで、--pm は t-pdu8 の C2 まで）。help に出さず、--human と同じに動く。
    .addOption(new Option('--ceo <言葉>').hideHelp())
    .addOption(new Option('--pm <言葉>').hideHelp())
    .action(async (urls: string[], { human, ceo, pm, ...options }: PageDeleteOptions & { ceo?: string, pm?: string }) => {
      const ctx = createContext();
      const words = formerOptions(ctx, '--human', human, [['--ceo', ceo], ['--pm', pm]]);
      print(await pageDelete(ctx, urls, { ...options, ...(words === undefined ? {} : { human: words }) }));
    });
  page.command('import').description('控えの folder にあって置き場に無いページと file を、同じ番号で置き場に入れる（切り替えと、DB を失った後）')
    .action(async () => print(await pageImport(createContext())));

  const reads = program.command('reads').description('メンバーが起動時に読んだ物（CLAUDE.md・SKILL.md・protocol.md・依頼書など）を、役ごとの読むはずの物と照らす');
  reads.command('show').description('照らした結果を出す（✓ 読んだ・◔ 一部・✗ 読んでいない・◐ 読んだ後に変わった・＋ 別の役の物）。置き場には送らない')
    .option('--key <Key>', '名簿の Key（TPM メンバーが、メンバーの物を見る。無ければ自分）')
    .option('--json', 'JSON で出す')
    .action((options: ReadsShowOptions) => print(readsShow(createContext(), options)));
  reads.command('sync').description('自分の会話の記録の増えた所を読んで照らし、結果（reads.json）と読んだ時の写しを置き場に置く（Stop の hook と roster hello が呼ぶ。誤りでも 0 で終わる）')
    .action(async () => {
      try {
        print(await readsSync(createContext()));
      }
      catch (e) {
        print([`照らし: 置けなかった（${(e as Error).message.split('\n')[0] ?? ''}）`]);
      }
    });
  const file = program.command('file').description('ページから参照する画像・PDF・字の file を、置き場（127.0.0.1 の artifact-shelf）に上げる・読む・探す・消す');
  file.command('put <file>').description('file を置き場に上げ、控えを写して URL とページからの参照を出す（画像・PDF は --reviewed が要る）')
    .option('--name <語.拡張子>', '置き場での名（無ければ元の file の名から作る）')
    .option('--reviewed', '画像・PDF の中身を Read tool で見て、秘密が写っていないと確かめた')
    .option('--allow-secret', '秘密の形に当たる字の file を、わかった上で上げる（記録に残る）')
    .option('--key <Key>', '課題の Key（メンバーは $ROSTER_KEY。TPM メンバーは要る）')
    .action(async (path: string, options: FilePutOptions) => print(await filePut(createContext(), path, options)));
  file.command('path <url>').description('置き場の file の URL を控えの file の path にする（Read tool で読むため。控えに無ければ置き場から取る）')
    .action(async (url: string) => print(await filePath(createContext(), url)));
  file.command('list').description('置き場の file を絞って探す（今の project の新しい順）')
    .option('--key <Key>', '課題の Key')
    .option('--role <役割>', '上げたメンバーの役割')
    .option('--q <語>', '名（<語>.<拡張子>）を探す')
    .option('--limit <件数>', '出す件数（1000 まで）', '50')
    .option('--all-projects', 'ほかの project の file も出す')
    .option('--json', '記録を JSON で出す')
    .action(async (options: FileListOptions) => print(await fileList(createContext(), options)));
  file.command('delete <urls...>').description('file を置き場と控えから消す（TPM メンバーだけ。戻せない。消す物と参照しているページを見せ、--yes で消す）')
    .option('--yes', '一覧を見せるだけでなく、本当に消す')
    .action(async (urls: string[], options: { yes?: boolean }) => print(await fileDelete(createContext(), urls, options)));

  const figure = program.command('figure').description('文書の図を Archify で描いて整える（手順は _shared/figures.md の「Archify で描く」）');
  figure.command('setup').description('Archify を、.archify-version のバージョンに固定して取って置く（置いてあれば何もしない）')
    .action(() => print(figureSetup(createContext())));
  figure.command('guide <scenario>').description('Archify の guide を打つ（場面を一言で渡すと、勧める図の種類・入れる物・書き方の手がかりを英語で返す）')
    .action((scenario: string) => print(figureGuide(createContext(), scenario)));
  figure.command('draft <draft>').description('図の下書き（*.draft）を読み、隣の同じ名の *.json に Archify の JSON を書く（種類の選び方と書き方は _shared/figures.md の「6. Archify で描く」。書き違いは行の番号つきで exit 1）')
    .action((path: string) => print(figureDraft(createContext(), path)));
  figure.command('validate <json>').description('図の JSON 1 つ（か下書き。下書きがあれば意味が同じかも見る）を、embed と同じ形にして Archify で検査する（落ちれば、診断ごとに直し方を [位置]・[意味] に分けて並べ、exit 1）')
    .action((path: string) => print(figureValidate(createContext(), path)));
  figure.command('embed <file>').description('書き手の file の目印（<!-- figure: <JSON> -->）ごとに図を描いて整え、埋めた物を --out の file に書く（書き手の file は変えない）')
    .requiredOption('--out <file>', '図を埋めた物を書く file（roster page put で置く用）')
    .option('--figure <json>', '名指した図（JSON の path）。ほかの図が描けなくても、この図が埋まれば通る')
    .action((path: string, options: FigureEmbedOptions) => print(figureEmbed(createContext(), path, options)));
  figure.command('svg <figure>').description('図 1 つ（下書きか JSON）を embed と同じ形で描いて整え、SVG の file 1 つに書く（docs-site の図。頭の注に元の file の hash を書く）')
    .requiredOption('--out <svg>', '整えた SVG を書く file（*.svg）')
    .action((path: string, options: FigureSvgOptions) => print(figureSvg(createContext(), path, options)));
  figure.command('check <figure>').description('図 1 つ（下書きか JSON）を、使い捨ての folder で Archify の finalize と visual-check に通し、測りの結果と、見る写し（1440×900 の明るい・暗い png）の path を出す（落ちれば exit 1）')
    .option('--round <n>', '直しの回（0 から。回ごとに別の folder で流す）', '0')
    .action((path: string, options: FigureCheckOptions) => print(figureCheck(createContext(), path, options)));
  figure.command('nudge <figure>').description('流れ図と置き場所の下書きから作った JSON の位置の欄（流れ図は箱の col・yOffset と線の labelDx・labelDy など、置き場所は線だけ）を書き替える・消す。意味の欄・schema の外の値・@ で決めた列・位置の欄の無い種類は断る')
    .option('--set <path=value>', '書く欄と値（例 /edges/3/labelDy=20。値は JSON の形。繰り返せる）', (v: string, all: string[]) => [...all, v], [] as string[])
    .option('--unset <path>', '消す欄（例 /edges/3/fromSide。前に無かった欄を戻す時。繰り返せる）', (v: string, all: string[]) => [...all, v], [] as string[])
    .option('--list', '箱と線の番号・名・線の端と字の表を出す')
    .action((path: string, options: FigureNudgeOptions) => print(figureNudge(createContext(), path, options)));
  figure.command('shot <file>').description('埋めた図ごとに、寸法の検査（字のはみ出し・重なり・小さい字）をし、明るい・暗いの png を撮る（傷があれば exit 1）')
    .option('--dir <folder>', 'png を書く folder（無ければ一時の folder）')
    .option('--figure <json>', '名指した図（JSON の path）だけを検査して撮る')
    .action((path: string, options: FigureShotOptions) => print(figureShot(createContext(), path, options)));

  const chrome = program.command('chrome').description('手元で Chrome を起こす、ただ 1 つの道（keychain を読ませない旗をいつも付け、profile は roster が作って片付ける。Chrome のバイナリを直に起こすと guard が止める）');
  const bin = ['--bin <path>', '起こす Chrome（実行の file か .app の path。for-testing（for-testing@156）なら puppeteer の置いた Chrome for Testing。既定は $ROSTER_CHROME、無ければ Google Chrome）'] as const;
  const headed = ['--headed', '窓を出す（headless にしない。窓は HUMAN の画面に出る）'] as const;
  const profile = ['--profile <dir>', '使う profile の folder（無ければ一時の folder を作り、終わりに消す）'] as const;
  /** 整数の旗を読む（範囲の外・数でなければ断る。review-3 の指摘 7）。 */
  const integer = (name: string, value: string, min: number, max: number): number => {
    const n = Number(value);
    if (!/^\d+$/.test(value) || n < min || n > max) throw new TpmError(`${name} は ${String(min)}〜${String(max)} の整数で書いてください: ${value}`);
    return n;
  };
  const chromeOptions = (o: { bin?: string, headed?: boolean, profile?: string, port?: string, timeout?: string, minutes?: string }): ChromeOptions => ({
    ...(o.bin === undefined ? {} : { bin: o.bin }),
    ...(o.headed === true ? { headed: true } : {}),
    ...(o.profile === undefined ? {} : { profile: o.profile }),
    ...(o.port === undefined ? {} : { port: integer('--port', o.port, 0, 65535) }),
    ...(o.timeout === undefined ? {} : { timeout: integer('--timeout', o.timeout, 1, 86400) }),
    ...(o.minutes === undefined ? {} : { minutes: integer('--minutes', o.minutes, 1, START_MINUTES_MAX) }),
  });
  chrome.command('run <args...>').description('前で動かし、終わるまで待つ（撮り・--dump-dom。roster chrome run -- --screenshot=<png> <URL>）。Chrome の出力と終了コードを返す')
    .option(...bin).option(...headed).option(...profile)
    .option('--timeout <秒>', `過ぎたら止める長さ（秒。既定は ${RUN_TIMEOUT_SECONDS}）`)
    .action(async (args: string[], o: { bin?: string, headed?: boolean, profile?: string, timeout?: string }) => {
      const r = await chromeRun(createContext(), args, chromeOptions(o));
      process.stdout.write(r.stdout);
      process.stderr.write(r.stderr);
      // process.exit で終えると、pipe への書き出しが書き切る前に切れうる（review-3 の指摘 8）。
      process.exitCode = r.status;
    });
  chrome.command('shot <args...>').description(`頁を開いて待ってから撮る（描き続ける画面・WebGPU の図。roster chrome shot [--wait <秒>] [--size <幅>x<高さ>]… -- <Chrome の旗>… <URL>…）。1 回 ${SHOT_MAX} 枚・${LIGHT_RUN_SECONDS / 60} 分まで。軽い割り当て（--kind shot ほか）・名指しの割り当ての内で通り、割り当ての外は口に依らず短い物の撮りに数える。写しの path を 1 枚 1 行で出す。2 分を越えうる撮りは run_in_background で`)
    .option(...bin).option(...headed)
    .option('--wait <秒>', `開いてから撮るまでの待ち（1〜${SHOT_WAIT_MAX} 秒。既定は ${SHOT_WAIT_DEFAULT}。大きさを替えた後は ${RESIZE_WAIT_SECONDS} 秒）`)
    .option('--size <幅>x<高さ>', `撮る大きさ（繰り返せる。既定は ${SHOT_SIZE_DEFAULT}）`, (value: string, list: string[] = []) => [...list, value])
    .option('--out <folder>', '写しを置く folder（既定は一時の folder）')
    .option('--timeout <秒>', `1 回の上限（秒。${LIGHT_RUN_SECONDS} より短くだけできる）`)
    .action(async (args: string[], o: { bin?: string, headed?: boolean, wait?: string, size?: string[], out?: string, timeout?: string }) => {
      const r = await chromeShot(createContext(), args, {
        ...chromeOptions({ ...(o.bin === undefined ? {} : { bin: o.bin }), ...(o.headed === true ? { headed: true } : {}) }),
        ...(o.wait === undefined ? {} : { wait: integer('--wait', o.wait, 1, SHOT_WAIT_MAX) }),
        ...(o.size === undefined ? {} : { sizes: o.size }),
        ...(o.out === undefined ? {} : { out: o.out }),
        ...(o.timeout === undefined ? {} : { timeout: integer('--timeout', o.timeout, 1, LIGHT_RUN_SECONDS) }),
      });
      process.stdout.write(r.stdout);
      process.stderr.write(r.stderr);
      process.exitCode = r.status;
    });
  chrome.command('start [args...]').description('裏で起こし、pid・CDP の URL・profile・log を出す（roster chrome start -- <Chrome の引数>）。止めるのは roster chrome stop <pid>。止め忘れても --minutes の後に roster が止める')
    .option(...bin).option(...headed).option(...profile)
    .option('--port <n>', 'CDP の口（既定は 0 で Chrome が選ぶ。TPM メンバーが口の帯を分けた時は、帯の中を書く）')
    .option('--minutes <分>', `この長さの後に roster が止める（既定は ${String(START_MINUTES)}・${String(START_MINUTES_MAX)} まで）`)
    .action(async (args: string[], o: { bin?: string, headed?: boolean, profile?: string, port?: string, minutes?: string }) => print(await chromeStart(createContext(), args, chromeOptions(o))));
  // start の時計が打つ内の命令（help に出さない）。
  chrome.command('expire <pid> <at>', { hidden: true }).description('start の時限が来た Chrome を止める（start の時計が打つ）')
    .action(async (pid: string, at: string) => print(await chromeExpire(createContext(), Number(pid), at)));
  chrome.command('list').description('自分の Key が roster chrome start で起こし、まだ動いている Chrome')
    .action(() => print(chromeList(createContext())));
  chrome.command('stop <pid...>').description('roster chrome start で起こした Chrome を止め、残りの子を止めて、roster の作った profile を消す')
    .action(async (pids: string[]) => print(await chromeStop(createContext(), pids.map(Number))));

  // Codex CLI の hook の命令が付ける（Codex CLI は、hook の命令に会話の id の変数を渡さないので、どの CLI の会話かを命令の字で渡す）。
  const cliOption = (): Option => new Option('--cli <cli>', '（Codex CLI の hook が付ける）会話を動かす CLI').choices([...CLIS]).hideHelp();
  program.command('guard').description('（hook が呼ぶ）標準入力の命令を通すか止めるかを決める')
    .addOption(cliOption())
    .action(async (options: { cli?: Cli }) => {
      // 設定を読めないときも止める（guard を素通りさせない）。止めた回は、状態の folder が在れば guard.jsonl に残す（t-3sew）。
      let verdict: Verdict;
      let stdin: string | undefined;
      try {
        stdin = readStdin();
        verdict = await guard(createContext(), stdin, options.cli);
      }
      catch (e) {
        verdict = { allow: false, reason: `guard が命令を見られません: ${(e as Error).message}` };
        const call = stdin === undefined ? undefined : guardedCall(stdin);
        recordUnreadableGuardStop(process.env, process.cwd(), call ?? '', verdict.reason);
      }
      if (verdict.allow) {
        // guard は、素で打つ印の割り当ての回を記録に書いて写しを控えても、ここでは送らない（Bash の前の hook を、網の待ちで遅くしない。
        // 控えは残り、次に送る命令が先に送る。止める時は、下の process.exit で終わるので送らない）。
        mirrorDropped();
        return;
      }
      process.stderr.write(`roster guard: ${verdict.reason}\n`);
      process.exit(2);
    });
  const returned = program.command('returned').description('届け違い（前のバージョンの記録）: 返った物の全文を読む（show）。check は、前のバージョンが起こしたメンバーの hook が呼ぶ（何もしない）');
  // 前のバージョンが起こしたメンバーの settings に、この hook が書いてある。命令を消すと、そのメンバーの session の始まりで hook が誤りを出すので、残す（何もせず・何も出さず、0 で終わる）。
  returned.command('check').description('前のバージョンが起こしたメンバーの hook が呼ぶ。何もしない').action(() => undefined);
  returned.command('show').description('返った物（前のバージョンの【returned】の id）の宛先と全文を、送った記録から出す（TPM メンバー。読むだけ）').argument('<id>', 'メッセージの id（頭の数字だけでもよい）')
    .action((id: string) => print(showReturned(createContext(), id)));
  // 返事の言葉を数える hook の命令（TPM メンバーの Stop にだけ付く。guard.ts の guardSettings）。どの誤りでも何も返さずに 0 で終わる。
  const replyLanguage = program.command('reply-language').description('TPM メンバーの返事の言葉を数える hook の命令（Claude Code の hook が呼ぶ。人は打たない）');
  replyLanguage.command('check').description('（TPM メンバーの Stop の hook が呼ぶ）最後の返事の仮名と漢字の割合を数え、2 割より少なければ 1 回だけ日本語で書き直させる')
    .action(() => {
      try {
        const out = replyLanguageCheck(createContext(), readStdin());
        if (out !== undefined) console.log(out);
      }
      catch (e) {
        process.stderr.write(`roster reply-language check: ${(e as Error).message}\n`);
      }
    });
  // メッセージを NATS で渡す hook の命令（どのメンバーにも付く。guard.ts の guardSettings）。
  // hook なので、どんな誤りでも何も出さずに 0 で終わる（Claude Code の作業を止めない）。
  // hook の命令の誤りを、待つ者の記録にも残す（stderr は誰も読まない。t-6294）。記録が書けなくても、hook は止めない。
  const hookError = (name: string, e: unknown): void => {
    try {
      mailHookError(createContext(), name, e);
    }
    catch {
      // 記録を見送る。
    }
  };
  const quiet = (name: string, run: () => void | Promise<void>) => async (): Promise<void> => {
    try {
      await run();
    }
    catch (e) {
      process.stderr.write(`roster mail ${name}: ${(e as Error).message}\n`);
      hookError(name, e);
    }
  };
  const mail = program.command('mail').description('メッセージを NATS JetStream で渡す hook の命令（Claude Code の hook が呼ぶ）');
  mail.command('claim').description('（SessionStart の hook が呼ぶ）この session が「渡す hook を持つ」と名乗る（Claude Code の pid が分からなければ名乗らない）')
    .option('--keep', '（Stop の hook が付ける）効いている名乗りがあれば何もしない。無い・効かない時だけ書き直す。pid が分からなくても前の名乗りを消さない')
    .action((options: { keep?: boolean }) => quiet('claim', () => mailClaim(createContext(), readStdin(), { keep: options.keep === true }))());
  mail.command('release').description('（SessionEnd の hook が呼ぶ）名乗りを外し、待つ命令を止める')
    .action(quiet('release', () => mailRelease(createContext(), readStdin())));
  mail.command('gate').description('（Bash の後の hook が呼ぶ。PostToolUse・PostToolUseFailure の両方）送る前の検査が止めた後に、自分宛ての本文を文脈に渡す（止めた印が無ければ、何もしない）')
    .action(quiet('gate', async () => {
      const out = await mailGate(createContext(), readStdin());
      if (out !== undefined) console.log(out);
    }));
  mail.command('prompt').description('（UserPromptSubmit の hook が呼ぶ）待つ命令を止め、自分宛てがあれば本文を文脈に渡す（決して exit 2 にしない）')
    .action(quiet('prompt', async () => {
      const out = await mailPrompt(createContext(), readStdin());
      if (out !== undefined) console.log(out);
    }));
  mail.command('wait').description('（Stop・SessionStart の hook が背景で呼ぶ）自分宛てが来るまで待ち、来たら本文を stderr に出して exit 2 で終わる（Claude Code が session を起こす。Codex CLI のメンバーでは、包みが本文を会話の列に積む）')
    // 軽い待ち方（roster を動かす環境に NATS の CLI がある時。cli/bin/roster-mail-wait が、この 2 つの段を呼ぶ）。人は打たない。
    .addOption(new Option('--arm', '（roster-mail-wait が呼ぶ）構える: 待つ者の印を書き、合図の在り処を出す').hideHelp())
    .addOption(new Option('--check', '（roster-mail-wait が呼ぶ）見る: 自分宛てがあれば渡して exit 2').hideHelp())
    .addOption(new Option('--rewait <since>', '（roster-mail-wait が呼ぶ）待ち直す: 自分宛てが無ければ、待ち直しの字で exit 2（since は sh が待ち始めた時刻。秒）').hideHelp())
    .addOption(new Option('--waiter <pid>', '（roster-mail-wait が渡す）待つ者（sh）の pid').hideHelp())
    .addOption(new Option('--left <why>', '（roster-mail-wait が呼ぶ）止める合図のほかで終わった訳を、待つ者の記録に残す').hideHelp())
    .addOption(new Option('--count <n>', '（roster-mail-wait が --left に添える）配りの口の誤りが続いた数').hideHelp())
    // Codex CLI のメンバーの待つ hook（cli/bin/roster が、cli/bin/roster-mail-wait-codex へ回す。node には来ない）と、その包みが呼ぶ段。
    .addOption(new Option('--cli <cli>', '（Codex CLI の hook が付ける）どの CLI の会話か').hideHelp())
    .addOption(new Option('--queue <file>', '（roster-mail-wait-codex が呼ぶ）file の字を、Codex CLI の会話の列に積む').hideHelp())
    .action(async (options: { arm?: boolean, check?: boolean, rewait?: string, waiter?: string, queue?: string, left?: string, count?: string }) => {
      if (options.queue !== undefined) {
        // 積む段も、どの誤りでも「何もせずに終わる」。
        try {
          await mailQueue(createContext(), readStdin(), readFileSync(options.queue, 'utf8'));
        }
        catch (e) {
          process.stderr.write(`roster mail wait: ${(e as Error).message}\n`);
        }
        await messageRecordsSettled();
        await waitSendsSettled();
        await mailroomsClosed();
        process.exit(0);
      }
      if (options.left !== undefined) {
        // 記録の段も、どの誤りでも「何もせずに終わる」。
        try {
          const waiter = Number(options.waiter);
          if (Number.isInteger(waiter) && waiter > 1) mailWaiterLeft(createContext(), readStdin(), waiter, options.left, options.count === undefined ? undefined : Number(options.count));
        }
        catch (e) {
          process.stderr.write(`roster mail wait: ${(e as Error).message}\n`);
        }
        process.exit(0);
      }
      if (options.arm === true || options.check === true || options.rewait !== undefined) {
        // 段は、どの誤りでも「何もせずに終わる」（hook を誤りにしない）。
        let step: StepResult = { code: WAIT_STEP.quit };
        try {
          const waiter = Number(options.waiter);
          if (Number.isInteger(waiter) && waiter > 1) {
            if (options.rewait !== undefined) step = await mailRewait(createContext(), readStdin(), waiter, Number(options.rewait));
            else step = await (options.arm === true ? mailArm : mailCheck)(createContext(), readStdin(), waiter);
          }
        }
        catch (e) {
          process.stderr.write(`roster mail wait: ${(e as Error).message}\n`);
          hookError('wait', e);
        }
        await messageRecordsSettled();
        await waitSendsSettled();
        await mailroomsClosed();
        // sh が読む 1 行は、書き終えてから終わる（pipe への書き込みは、書き切る前に process が終わると欠ける）。
        const line = step.stdout;
        if (line !== undefined) await new Promise<void>(resolve => void process.stdout.write(`${line}\n`, () => resolve()));
        const woke = step.stderr;
        if (woke !== undefined) await new Promise<void>(resolve => void process.stderr.write(`${woke}\n`, () => resolve()));
        process.exit(step.code);
      }
      // 止める合図（次の待つ命令・人の入力の時の hook が送る SIGTERM）で、取り置いた物を返して終わる。
      const stop = new AbortController();
      for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const) process.once(sig, () => stop.abort());
      let result: WaitResult = { code: 0 };
      try {
        result = await mailWait(createContext(), readStdin(), stop.signal);
      }
      catch (e) {
        process.stderr.write(`roster mail wait: ${(e as Error).message}\n`);
        hookError('wait', e);
      }
      await messageRecordsSettled();
      await waitSendsSettled();
      await mailroomsClosed();
      // exit 2 は、渡す本文がある時だけ。本文を書き終えてから終わる（待ちの timer が残るので、自分で終わる）。
      const text = result.code === 2 ? result.stderr : undefined;
      if (text !== undefined) await new Promise<void>(resolve => void process.stderr.write(`${text}\n`, () => resolve()));
      process.exit(text === undefined ? 0 : 2);
    });
  mail.command('left').description('（TPM メンバーが打つ）メッセージキュー（NATS）に残っている物を、受け手ごとに出す（読むだけ）')
    .action(async () => print(await mailLeft(createContext())));
  // help に出さない（退いた project の folder の記録を 1 度だけ打ち直す道。今の folder は片付けが打ち直す。t-w6aq）。
  mail.command('recopy', { hidden: true }).description('メッセージの記録（message-records）に写せなかった物を、名指した状態の folder の手元の記録から作り直して打ち直す')
    .requiredOption('--state <folder>', '状態の folder（退いた project の folder など）。記録は、その folder の名の project に置く')
    .option('--dry-run', '打つ物の一覧を出すだけ')
    .option('--id <id...>', '打つ物を、名指した id（メッセージの id）に絞る')
    .action(async (options: { state: string, dryRun?: boolean, id?: string[] }) => print(await mailRecopy(createContext(), options)));
  const fourKeys = program.command('four-keys').description('開発の Four Keys（four-keys）: 起こし直しを送る（infra run と setup が送る。four-keys を設定していなければ何もしない）');
  fourKeys.command('backfill').description('infra.jsonl の過去の起こし直しを four-keys に送る（生きた送りと同じ id なので、2 度打っても 1 件）')
    .option('--dry-run', '送らずに、送る物を並べる')
    .action(async (options: { dryRun?: boolean }) => {
      const r = await backfill(createContext(), { dryRun: options.dryRun === true });
      print(r.lines);
      process.exit(r.status);
    });

  const castlist = program.command('castlist').description('セッションの台帳（castlist）: session の始まりと終わりを送る（hook が呼ぶ。castlist を設定していなければ何もしない）・監査の検索を読む（find・show・lineage・events・settings。読むだけ）');
  castlist.command('session-start').description('（SessionStart の hook が呼ぶ）session を登録し、登場・再登場・要約・分身と、起こした・継いだ線を送る')
    .addOption(cliOption())
    .action(async (options: { cli?: Cli }) => {
      // hook なので、どんな誤りでも何も出さずに 0 で終わる（標準出力は、Claude Code が文脈に足してしまう）。
      try {
        await sessionStart(createContext(), readStdin(), options.cli);
      }
      catch (e) {
        process.stderr.write(`roster castlist session-start: ${(e as Error).message}\n`);
      }
    });
  castlist.command('compacted <name>').description('（SessionStart の compact の hook が起こす子）圧縮の印が写しに書かれるのを待って読み、要約（compacted）の出来事を送る（控えは compactions/<name>.jsonc）')
    .action(async (name: string) => {
      // hook の子なので、どんな誤りでも何も出さずに 0 で終わる（stdio は捨てられている）。
      try {
        await sendCompacted(createContext(), name);
      }
      catch (e) {
        process.stderr.write(`roster castlist compacted: ${(e as Error).message}\n`);
      }
    });
  castlist.command('upgrade').description('castlist のバージョンを .castlist-version のバージョンに上げる（DevOps Engineer メンバー。写しを取り、写しで試してから作り直す。終了コード 0 = 上げた・上げるバージョンが無い／1 = 断った／10 = 戻した／11 = 戻せない／12 = 名が引けない／20 = 移行があるのに --migrate が無い・環境 castlist-migrate の手続きを満たさない）')
    .option('--dry-run', '写しで試すまでで止める（移行が無ければ 0、あれば 20）')
    .option('--migrate', '移行を伴ってバージョンを上げるのを、環境 castlist-migrate の手続きで通す')
    .option('--clear', '戻せずに止まったバージョンを上げる作業の印を、リストアの後に消す（/healthz が 200 の時だけ）')
    .action(async (options: { dryRun?: boolean, migrate?: boolean, clear?: boolean }) => {
      if (options.clear === true && (options.dryRun === true || options.migrate === true)) throw new TpmError('--clear は --dry-run・--migrate と一緒に打てません');
      const ctx = createContext();
      const r = options.clear === true ? await castlistUpgradeClear(ctx) : await castlistUpgrade(ctx, options);
      print(r.lines);
      // process.exit で終えると、pipe への書き出しが書き切る前に切れうる（11 の写しの path が切れる。review-5 の指摘 3）。
      process.exitCode = r.status;
    });
  castlist.command('session-end').description('（SessionEnd の hook が呼ぶ）/clear なら交代、ほかは退場を送る')
    .action(async () => {
      try {
        await sessionEnd(createContext(), readStdin());
      }
      catch (e) {
        process.stderr.write(`roster castlist session-end: ${(e as Error).message}\n`);
      }
    });
  castlist.command('codex-limit').description('（Codex CLI の Stop の hook が呼ぶ）会話の記録の枠（5 時間・1 週）が尽きていたら、台帳に書いて TPM メンバーに知らせる（同じ枠では 1 度だけ。何も出さない）')
    .action(async () => {
      // hook なので、どんな誤りでも何も出さずに 0 で終わる（Stop の hook の標準出力は、Codex CLI が読みうる）。
      try {
        await codexLimit(createContext(), readStdin());
      }
      catch {
        // 何も出さない。
      }
    });
  castlist.command('usage').description('まだ送っていないセッションのトークンの使用量を、session の記録から数えて castlist へ送り、送れずに控えた仕事の出来事を送り直す（ふだんは、メンバーが閉じる時と、TPM メンバーの 1 時間に 1 度の片付けが送る。手で流す時に使う）')
    .action(async () => {
      const ctx = createContext();
      const url = castlistUrl(ctx);
      if (url === undefined) return print(['castlist を設定していないので、送る物が無い']);
      const swept = await sweepUsage(ctx, url, Number.POSITIVE_INFINITY);
      const work = await flushWork(ctx, url, Number.POSITIVE_INFINITY);
      print([
        `castlist へ送った行: ${swept.sent}${swept.stopped === undefined ? '' : `（途中でやめた: ${swept.stopped === 'old' ? 'castlist が、数の口を持たないバージョン' : 'castlist が応えない'}）`}`,
        `仕事の出来事: 送り直して通った ${work.sent}・断られた ${work.refused}・残り ${work.kept}（うち、頼んだメンバーの session を引けないレビュー ${work.unresolved}）`,
      ]);
    });
  castlist.command('work-backfill').description('生きた送りを始める前（work/live-since.jsonc の時刻より前）の仕事の出来事を、記録（reviews/・log.jsonl・台帳）から castlist へ 1 度だけ送る（TPM メンバーが、--dry-run の数を見てから --yes で打つ。生きた送りと同じ id なので、2 度打っても 1 行）')
    .option('--dry-run', 'by を引いて数を出すだけ（castlist は読むだけ。送らず、控えも書かない）')
    .option('--until <時刻>', '境（ISO 8601）。work/live-since.jsonc がまだ無い時に要る。在れば、早い方を境にする')
    .option('--yes', '本当に送る（無ければ、--dry-run と同じ数を出して止める。終了コード 2）')
    .action(async (options: { dryRun?: boolean, until?: string, yes?: boolean }) => {
      const r = await workBackfill(createContext(), { dryRun: options.dryRun === true, yes: options.yes === true, ...(options.until === undefined ? {} : { until: options.until }) });
      print(r.lines);
      process.exitCode = r.status;
    });
  const intervalBackfill = (name: string, hidden: boolean): Command => castlist.command(name, { hidden })
    .description('生きた数えを始める前（写しの file ごとの gapFrom より前）の、API リクエストごとの間隔と cache の行（request interval）を、roster のメンバーの写しから castlist へ 1 度だけ送る（--dry-run の数を見てから --yes で打つ。生きた送りと同じ id で、2 度打っても同じ行と送り手の時刻）')
    .option('--dry-run', '数を出すだけ（送らず、gapFrom も控えも書かない）')
    .option('--yes', '本当に送る（gapFrom の無い file には、鍵を取ってから gapFrom を書く。無ければ、--dry-run と同じ数を出して止める。終了コード 2）')
    .action(async (options: { dryRun?: boolean, yes?: boolean }) => {
      if (hidden) process.stderr.write('roster: castlist cache-backfill は castlist interval-backfill に名を替えた（castlist 4.0.0 に合わせて）。次からは roster castlist interval-backfill を打つ\n');
      const r = await cacheBackfill(createContext(), { dryRun: options.dryRun === true, yes: options.yes === true });
      print(r.lines);
      process.exitCode = r.status;
    });
  intervalBackfill('interval-backfill', false);
  // 前の名（castlist 4.0.0 の改名の前）。1 つのバージョンの間だけ、help に出さない別名で通し、新しい名を 1 行出す（t-wbzy）。次のバージョンで外す。
  intervalBackfill('cache-backfill', true);
  castlist.command('usage-check').description('トークンの使用量の突き合わせ: session の記録から直に数えた値と、castlist の行の合計を、セッションごとに並べる（読むだけ）')
    .option('--from <時刻>', '窓の始め（API リクエストの時刻。既定は --to の 31 日前）')
    .option('--to <時刻>', '窓の終わり（既定は 1 時間前）')
    .action(async (options: { from?: string, to?: string }) => print(await usageCheck(createContext(), options)));
  // 監査の検索を読む命令（GET だけ）。旗は castlist の引数にそのまま写す（時刻は RFC 3339。値を確かめて断るのは castlist）。
  const repeat = (value: string, previous: string[] | undefined): string[] => [...previous ?? [], value];
  castlist.command('find').description('セッションを探す（GET /api/sessions。条件は AND。行ごとに時系列の画面のパネルの URL を出す）')
    .option('--label <鍵:値>', 'そのラベルを持つ（何度でも。tpm.key:<Key>・tpm.role:<役割>・tpm.project:<folder> など）', repeat)
    .option('--binding <種類:値>', 'その付随する id を、--at の時（無ければ今）に最後に受けた者（herdr.terminal.ref:herdr:ai_ai-95 など）')
    .option('--at <時刻>', '--binding の時刻')
    .option('--active-from <時刻>', '居た間が、この時刻から後に掛かる')
    .option('--active-to <時刻>', '居た間が、この時刻までに掛かる')
    .option('--active <true|false>', 'true で今稼働中のセッション、false で停止したセッション')
    .option('--model <model>', 'その model で動いたことがある')
    .option('--effort <effort>', 'その effort で動いたことがある')
    .option('--launched-by <名か id>', 'その者が起こした')
    .option('--skewed', '送り手の時計がずれた行を持つ')
    .option('--kind <ai|human>', 'セッションの種類')
    .option('--sort <entered|exited>', '初めの登場（既定）か最後の退場で並べる')
    .option('--order <asc|desc>', '並べる向き（既定は asc）')
    .option('--limit <件数>', '1 頁の数（castlist の既定は 100・1000 まで）')
    .option('--after <next>', '前の答えの next（続きの頁）')
    .option('--json', 'castlist の答えを、前の API の形（欄の名は snake_case）で出す')
    .action(async (options: FindOptions) => print(await castlistFind(createContext(), options)));
  castlist.command('show <名か-id>').description('1 つのセッション: ラベル・付随する id・今の状態・最新の model と effort・線の要約（名は、この project の roster が登録して控えた物だけ引ける）')
    .option('--json', 'castlist の答え（GET /api/sessions/{id}）を、前の API の形（欄の名は snake_case）で出す')
    .action(async (target: string, options: JsonOption) => print(await castlistShow(createContext(), target, options)));
  castlist.command('lineage <名か-id>').description('誰が起こしたか・誰を起こしたか（GET /api/sessions/{id}/lineage。上は人まで、下は既定で 1 段）')
    .option('--direction <up|down|both>', '辿る向き（既定は both）')
    .option('--depth <段>', '辿る段（1〜20）')
    .option('--type <launched|continued>', 'その線だけを辿る')
    .option('--json', 'castlist の答えを、前の API の形（欄の名は snake_case）で出す')
    .action(async (target: string, options: LineageOptions) => print(await castlistLineage(createContext(), target, options)));
  castlist.command('events').description('出来事を、セッションをまたいで探す（GET /api/events。受けた順）')
    .option('--type <種類>', '出来事の種類（何度でも。どれか）', repeat)
    .option('--session <名か id>', 'そのセッションの物')
    .option('--from <時刻>', 'castlist が受けた時刻の窓の始め')
    .option('--to <時刻>', 'castlist が受けた時刻の窓の終わり')
    .option('--reason <訳>', 'detail.reason が、その値')
    .option('--source <きっかけ>', 'detail.source が、その値')
    .option('--skewed', '送り手の時計がずれた行')
    .option('--limit <件数>', '1 頁の数（1000 まで）')
    .option('--after <next>', '前の答えの next（続きの頁）')
    .option('--json', 'castlist の答えを、前の API の形（欄の名は snake_case）で出す')
    .action(async (options: EventsOptions) => print(await castlistEvents(createContext(), options)));
  castlist.command('settings').description('model と effort の行（--session が無ければ GET /api/settings、あれば GET /api/sessions/{id}/settings。--at も付ければ GET /api/sessions/{id}/settings/at）')
    .option('--session <名か id>', 'そのセッションの行（--at でその時に効いていた 1 行）')
    .option('--at <時刻>', '--session の時刻')
    .option('--model <model>', 'その model の行')
    .option('--effort <effort>', 'その effort の行')
    .option('--source <requested|observed>', '頼んだ行か、見た行')
    .option('--from <時刻>', 'castlist が受けた時刻の窓の始め')
    .option('--to <時刻>', 'castlist が受けた時刻の窓の終わり')
    .option('--mismatch', '見た行のうち、その前に頼んだ行と model か effort が違う物')
    .option('--skewed', '送り手の時計がずれた行')
    .option('--limit <件数>', '1 頁の数（1000 まで）')
    .option('--after <next>', '前の答えの next（続きの頁）')
    .option('--json', 'castlist の答えを、前の API の形（欄の名は snake_case）で出す')
    .action(async (options: SettingsOptions) => print(await castlistSettings(createContext(), options)));
  program.command('run-role <key>').description('（連携の道具が動かす）名簿を読んでメンバーの claude（名簿の cli が codex の行は codex）を起こす')
    .requiredOption('--project <folder>', '起こす行の班の project の folder（状態の folder は --state で渡す）')
    .requiredOption('--state <folder>', '状態の folder')
    .action((key: string, options: { project: string, state: string }) => {
      const ctx = createContext(withEnv(process.env, { PROJECT: options.project, STATE: options.state }));
      const record = requireRole(ctx, key);
      process.exit(runRole(record, ctx.project, ctx.state.dir, ctx.root, process.env, withOrgDenies(memberMcp(ctx.config, ctx.state, record.key, record.mcp, isTpmRole(record.role) ? undefined : record.role), [...orgFileDenies(ctx, isTpmRole(record.role) ? undefined : record.role), ...wordingDenies(ctx.state, isTpmRole(record.role) ? undefined : record.role)]), castlistUrl(ctx), [ctx.state.dir, dirname(ledgerDir(ctx)), pagesDir(ctx.env)]));
    });

  return program;
}

/**
 * 命令の木を動かす（cli.ts の入口）。命令は非同期に動くので、parseAsync で終わりまで待つ。
 * 決まりの誤り（TpmError）は、命令が同期に投げても非同期に投げても、`roster: <文>` の 1 行を stderr に出して exit 1。ほかの誤りはそのまま投げる。
 * 送った記録の置き場への写し（commands/message-record.ts。送る命令は待たずに始める）は、ここで済むのを待つ（どの誤りで終わる時も）。
 */
export async function runProgram(argv: string[], program: Command = buildProgram()): Promise<void> {
  let failed = false;
  try {
    await program.parseAsync(argv);
  }
  catch (e) {
    if (!(e instanceof TpmError)) throw e;
    process.stderr.write(`roster: ${e.message}\n`);
    failed = true;
  }
  finally {
    // 止まる前に送った物の、置き場への写しと、castlist への待ちの送り（替えた時から 1 秒まで）を待つ（process.exit も、ほかの誤りで落ちる時も、途中の写しを切る）。
    await messageRecordsSettled();
    await waitSendsSettled();
    // 割り当てと流した回の写しを、resource-scheduler へ送る（この命令が記録を書き、写しの印が在る時だけ。誤りは投げない。AI-130 の段 6）。
    await mirrorSettled();
    // 頼みと答えの記録の写しも送る（この命令が行を足し、写しの印が在る時だけ。誤りは投げない。AI-130 の段 8）。
    await asksSettled();
    // 配りの口（NATS との繋ぎ）を閉じる。取り置いたままの物は返る。
    await mailroomsClosed();
  }
  if (failed) process.exit(1);
}

/** 命令の木を「ask human」のような名前の並びにする（下に命令を持つ物は、下の命令だけを数える）。 */
export function commandPaths(command: Command, prefix: string[] = []): string[] {
  // help に出さない命令（前の名の別名）は数えない（COMMANDS は今の名だけ。docs が前の名を書けば check-refs が止める）。
  const shown = new Set(command.createHelp().visibleCommands(command));
  return command.commands.filter(c => shown.has(c)).flatMap((c) => {
    const path = [...prefix, c.name()];
    return c.commands.length > 0 ? commandPaths(c, path) : [path.join(' ')];
  });
}
