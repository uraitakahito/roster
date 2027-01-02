// メンバー（TPM メンバーに起こされた Claude Code）が打つ命令。hello と inbox は TPM メンバーも打つ。
import type { Context } from '../context.ts';
import { isHumanDirect, memberModelStatus, ROLES, WAIT } from '../protocol.ts';
import { isRepoMember, ownPort, readRole, requireSelf, requireTpm, subjectOf, writeRole, type RoleRecord } from '../roster.ts';
import { auditorHello } from './audit.ts';
import { editorHello } from './editor.ts';
import { castlistHello, sweep } from './castlist.ts';
import { mcpWarning, probeAll, memberServers } from '../mcp.ts';
import { TpmError } from '../skill-sets.ts';
import { skippedWarnings } from '../config.ts';
import { orgWarnings } from '../org-infra.ts';
import { docMismatchLines } from '../doc-mismatch.ts';
import { issueTracker } from './issue.ts';
import { issueCopyLine, queueDown, isMember, showUnread, showWait } from './messages.ts';
import { recordingTo, tpmHello } from './tpm-side.ts';
import { codexHookSeen } from '../codex.ts';
import { currentSession } from '../session.ts';
import { claimNamed, ownName } from '../mail.ts';
import { peekInbox } from './mail.ts';
import { leadReviews } from '../reviews.ts';
import { presentLines } from '../status.ts';
import { keyOf } from '../self.ts';
import { isLocalKey } from '../local-issues.ts';
import { outNameLine, outNameOf } from '../out-name.ts';
import { readsSync } from './reads.ts';

/**
 * Codex CLI のメンバーは、guard の hook が動いた印（codexHookSeen）が在る会話からだけ名乗れる。無ければ名乗らずに止まる
 * （hook の束を読まずに起きた Codex CLI は、guard が命令を見ていないので、メンバーとして動かさない。AI-82）。
 */
function assertCodexHooked(ctx: Context, record: RoleRecord): void {
  if (record.cli !== 'codex') return;
  const session = currentSession(ctx.env);
  if (session?.cli === 'codex' && codexHookSeen(ctx.state, session.id)) return;
  throw new TpmError(`このメンバー（${record.key}）は Codex CLI で動かす行ですが、guard の hook が動いた印が、この会話にありません。名乗っていません。\n`
    + 'roster が起こした Codex CLI（roster run-role）の中から打っているかを確かめてください。何もせずに、このことを画面に書いて止まってください。');
}

/**
 * 名乗る。$ROSTER_KEY が無ければ TPM メンバーの名乗り（tpmHello）。
 * メンバーなら、状態を出し、名簿に自分の宛先と時刻を書き、受け持ちを返す。メンバーの model と effort は roster assign が決めたので、旗は受けない。
 * castlist を設定していれば、名乗りを castlist に送り、`セッション: <名>` の行を頭に出す（castlist が止まっていれば、名乗らずに止まる）。設定していなければ、警告の枠を頭に出す。
 * 設定の mcp 欄で宣言した MCP の server につながらなければ、その警告の枠も頭に出す（mcp.ts の mcpWarning。名乗りは止めない）。
 */
export async function hello(ctx: Context, options: { model?: string, effort?: string } = {}): Promise<string[]> {
  if (!keyOf(ctx.env)) return await tpmHello(ctx, options);
  if (options.model !== undefined || options.effort !== undefined) {
    throw new TpmError('--model・--effort は TPM メンバーが名乗るときだけ使う（メンバーの model と effort は roster assign が決める）');
  }
  const record = requireSelf(ctx);
  assertCodexHooked(ctx, record);
  // HUMAN の直下の役（Auditor・Managing Editor）は TPM メンバーの下に居ないので、TPM メンバーが起きていなくても名乗れる。
  const tpm = isHumanDirect(record.role) ? undefined : requireTpm(ctx);
  // MCP は、このメンバーに渡す server だけを確かめる（許していない optIn の server の headersHelper は動かさない）。
  const given = memberServers(ctx.config.mcp, record.mcp, record.role);
  // folders に書いたのに設定が無いので読み飛ばした folder も、頭に出す（t-3sew）。
  const greeting = [...await castlistHello(ctx), ...mcpWarning(ctx.config.mcp, await probeAll(given.servers, ctx.env)), ...orgWarnings(ctx.config), ...skippedWarnings(ctx.config)];
  if (tpm === undefined) return [...greeting, ...(record.role === 'managing-editor' ? editorHello(ctx, record) : auditorHello(ctx, record))];
  // 名乗りだけは、宛先を道具に聞いて名簿を直す（道具を起こし直して居場所を復元すると、宛先が替わる）。聞くのは、起こした時の宛先の口（設定の口と違うことがある。roster assign --on）。
  // 道具が答えなければ、起こした時に名簿に書いた宛先のまま進む。
  try {
    record.address = (ownPort(ctx) ?? ctx.ports.here(ctx.env)).runtime.self();
  }
  catch (e) {
    if (record.address === undefined) throw e;
  }
  // 名乗った時刻は、今の起こしで初めて名乗った時刻のまま（打ち直しで上書きしない）。上書きすると、それより前の【done】・問いを、
  // 前のメンバーの物と読む（messages.ts の sentByThisMember。t-dpmf）。起こし直しは、名簿の行を新しく書くので、この欄も消える。
  record.helloAt ??= ctx.now().toISOString();
  // 起こす時の塗り（launch）が落ちたメンバー・前から居るメンバーも、名乗れば役割の色になる。
  const painted = presentLines(ctx, record.address, { color: ROLES[record.role].color, mark: ROLES[record.role].mark, model: memberModelStatus(record) });
  // 直した宛先を名簿に書いてから、待ちを見せる（showWait は、名簿の宛先の状態に書く）。
  writeRole(ctx, record);
  // 状態の移りの記録（waits.jsonl）にも残す（roster time が、名乗りから数え始められるように）。
  showWait(ctx, WAIT.work('依頼書を読む'));
  // 課題の Key が Jira か GitHub の Issue の形なら、課題管理の設定によらず中身を読める。
  const subject = subjectOf(record);
  const issueKey = record.issue ?? subject;
  // 外へ書く名（branch・PR と commit の題の頭）。ローカルの課題の Key か、外へ書く名を持つ行だけに出す（Staff Engineer メンバーは branch を作らない。t-ga44）。
  const out = outNameOf(ctx, record);
  const outName = record.role !== 'staff-engineer' && (out.externalKey !== undefined || isLocalKey(subject)) ? [outNameLine(subject, out)] : [];
  return [
    ...greeting,
    `役割: ${ROLES[record.role].label}`,
    `課題の Key: ${subject}`,
    ...painted,
    // Staff Engineer メンバーと repo のメンバーは、課題のメンバーと並ぶ別の名簿の行（この Key で名指される）。
    ...(record.subject === undefined ? [] : [`名簿の Key: ${record.key}`]),
    ...(isRepoMember(record) ? [`Tech Lead メンバー: ${readRole(ctx, subject)?.title ?? `${subject}（名簿に居ない）`}（このメンバーを起こし、依頼書を渡したメンバー）`] : []),
    `依頼書: ${record.brief ?? '無し（【brief】を待つ）'}`,
    ...(record.prNow === undefined ? [] : [`依頼書の ${record.prNow}`]),
    ...mcpMemberLines(given, record.mcp),
    `課題管理の課題: ${record.issue === undefined ? '無し（記録しない）' : `${record.issue}（道具: ${recordingTo(ctx, record.issue)}）`}`,
    ...outName,
    ...[issueCopyLine(record)].filter(v => v !== undefined),
    ...(issueTracker(ctx, issueKey) === undefined ? [] : [`課題の中身: roster issue view ${issueKey}`]),
    ...(record.role === 'tech-lead' ? leadReviewLines(ctx, record.key) : []),
    // 文書の食い違いを、repo ごとに直すか挙げるだけか（t-z82k。protocol.md の「文書の食い違い」はこの行に従う）。
    ...docMismatchLines(ctx.config),
    `TPM メンバーの宛先: ${tpm.address}`,
    `自分の宛先: ${record.address}`,
    // 落ちた session の推しの幕引き（castlist の設定があれば。Auditor は打たない）。
    ...await sweep(ctx),
    // 起動時に読んだ物を照らして置き場に置く（local-114。起動時の指示の読み込みは、最初の入力より前に記録に書かれている）。名乗りを止めない。
    ...await helloReads(ctx),
  ];
}

/** 名乗りの終わりの照らし（roster reads sync）。誤りでも名乗りを止めず、1 行だけ出す。 */
async function helloReads(ctx: Context): Promise<string[]> {
  try {
    return await readsSync(ctx);
  }
  catch (e) {
    return [`照らし: 置けなかった（${(e as Error).message.split('\n')[0] ?? ''}）。次に手を止めた時に置き直す`];
  }
}

/** 名乗りに出す、許した MCP の server の行（許していなければ無し）。宣言から消えた名は、渡していないと知らせる。 */
function mcpMemberLines(given: { missing: string[] }, allowed: string[] | undefined): string[] {
  const ok = (allowed ?? []).filter(name => !given.missing.includes(name));
  return [
    ...(ok.length === 0 ? [] : [`書く MCP: ${ok.join('・')}（TPM メンバーが許した。道具は mcp__<名>__*）`]),
    ...(given.missing.length === 0 ? [] : [`書く MCP: ${given.missing.join('・')} は許されているが、設定の mcp 欄に optIn の宣言が無いか、その roles にこの役が無いので渡していない（TPM メンバーに伝える）`]),
  ];
}

/**
 * Tech Lead メンバーの名乗りに、返していない repo のメンバーの頼みを並べる。【ask-review】は起こした回の受け箱へ届くので、
 * 起こし直したメンバーは、前の回に届いた頼みを受け取らない。頼みの記録（reviews/）から引き直して見せる。
 */
function leadReviewLines(ctx: Context, lead: string): string[] {
  const open = leadReviews(ctx, lead);
  if (open.length === 0) return [];
  return [
    `返していないレビューの頼み: ${open.length} 件（前の回のメンバーに届いた物も。/tech-lead の 6 のとおり見て、roster report review --review <番号> で返す）`,
    ...open.map(r => `  #${r.n} ${r.key} 見る物: ${r.url} 依頼書: ${r.brief ?? ''}${r.focus === undefined ? '' : ` 見てほしい所: ${r.focus}`}`),
  ];
}

/**
 * roster inbox: 自分宛てで、まだ届いていない（配りの口に残っている）メッセージを出す。届くのは手が空いた時なので、段の区切り（PR を出す前・merge を頼む前）に見る。
 * 自分の受け手の名が作れなければ（長い組）、無いと答える。
 * - 自分（この session）の名乗りが効いている時: 取り置かずに出すだけ（届いたとは記録しない。hook が後で渡す。commands/mail.ts の peekInbox）。
 * - 名乗りが効いていない時（渡す hook を持たない session）: 出した物に「検査では止めない」の印を付け、渡した記録に output と残す
 *   （commands/messages.ts の showUnread。ここで見せた物では、送る前の検査（assertRead）は止まらない）。
 */
export async function inboxNow(ctx: Context): Promise<string[]> {
  const none = ['まだ届いていないメッセージは無い'];
  const name = ownName(ctx);
  if (name === undefined) return none;
  try {
    // 名乗っている session と、roster のメンバーでない Claude Code の session（$ROSTER_KEY が無く、TPM メンバーの居場所でもない）は、出すだけ（印を付けない）。
    if (claimNamed(ctx, name) !== undefined || !isMember(ctx)) {
      const left = await peekInbox(ctx, name);
      return left.length === 0 ? none : left;
    }
    const unread = await showUnread(ctx, name);
    return unread.length === 0 ? none : [...unread, '--- ここまで'];
  }
  catch (e) {
    // 配りの口が応えない時は、決まりの字で止まる（メンバーの状態と gate.jsonl にも出す）。
    throw queueDown(ctx, '見ていません', e);
  }
}
