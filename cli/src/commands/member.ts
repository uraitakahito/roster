// Tech Lead メンバーが打つ命令: 自分の課題の repo のメンバー（Software Engineer メンバー）を起こす（memberAdd）・次の依頼書を送る（memberBrief）・
// 知らせる（memberNotify）・片付けの指示を送る（memberDismiss）・閉じる（memberClose）。repo のメンバーから見ると、Tech Lead メンバーは自分に仕事を振る者で、
// 届く見出し（【brief】【notify】【dismiss】）と数えは、TPM メンバーが振る時と同じ（messages.ts の同じ関数を、送り手を替えて使う）。
// repo のメンバーは、名簿の Key が `<課題の Key>.<名>` で、親の課題（Tech Lead メンバーの課題の Key）を持つ。メンバーを起こす・閉じる所は、
// TPM メンバーの roster assign・roster close と同じ関数（launch.ts の launch・tpm-side.ts の closeMember）を通す（hook と箱の片付けを受け継ぐ）。
import { assertSummary } from '../brief.ts';
import { requireUp } from '../castlist.ts';
import { currentSessionRef } from '../session.ts';
import type { Context } from '../context.ts';
import { assertCliReady, cliFor } from '../codex.ts';
import { ROLES, type RoleName } from '../protocol.ts';
import { isAlive, isRepoMember, MAX_REPO_MEMBERS, noteRepoMember, readRole, repoMemberKey, repoMembers, requireSelf, type RoleRecord } from '../roster.ts';
import { isMemberSession } from '../self.ts';
import { resolveSettings } from '../settings.ts';
import { skillSetDir, TpmError } from '../skill-sets.ts';
import { besidePort, launch, roleDefaults } from './launch.ts';
import { assertBriefAsks, assertRead, assertSettled, brief, dismissMember, issueCopyLine, notifyMember, recordLaunchAsk, type NotifyOptions } from './messages.ts';
import { openReviews, patchReview } from '../reviews.ts';
import { markWithdrawn } from './review-marks.ts';
import { closeWithChildren } from './tpm-side.ts';
import { sentLog } from '../renamed.ts';

/** repo のメンバーの役割。 */
const MEMBER_ROLE: RoleName = 'software-engineer';

/** repo のメンバーの名に使える形（英小文字・数字・`-`。名簿の Key と台帳の名に入る）。 */
const MEMBER_NAME = /^[a-z0-9][a-z0-9-]*$/;

/** Tech Lead メンバーだけが打つ命令の、自分の名簿の行。ほかの session からは止める。 */
function requireLead(ctx: Context, command: string): RoleRecord {
  if (!isMemberSession(ctx.env)) throw new TpmError(`${command} は Tech Lead メンバーが打ちます（自分の課題の repo のメンバーだけ）。TPM メンバーの session からは打てません`);
  const self = requireSelf(ctx);
  if (self.role !== 'tech-lead') throw new TpmError(`${command} は Tech Lead メンバーが打ちます（自分の課題の repo のメンバーだけ）。${ROLES[self.role].label} メンバーの session（${self.key}）からは打てません`);
  return self;
}

/** repo のメンバーの名を確かめ、名簿の Key を返す。`staff` は、Staff Engineer メンバーの Key とぶつかるので断る。 */
function memberKey(self: RoleRecord, name: string): string {
  if (!MEMBER_NAME.test(name)) throw new TpmError(`repo のメンバーの名は、英小文字・数字・- だけにしてください（受け持つ repo の名など）: ${name}`);
  if (name === 'staff') throw new TpmError('repo のメンバーの名 staff は使えません（Staff Engineer メンバーの Key とぶつかる）');
  return repoMemberKey(self.key, name);
}

/** `roster member add` の旗。 */
export interface MemberAddOptions {
  brief: string
  cwd?: string
  title?: string
  /** 起こしたメンバーの roster hello を待つ秒。0 なら待たない。 */
  wait: number
}

/**
 * Tech Lead メンバーが、repo のメンバーを起こす: 名簿に `<課題の Key>.<名>` の行（役割は software-engineer・親の課題つき・課題管理の課題は親と同じ）を書き、
 * 居場所を作って、名乗るまで待つ。依頼書は名簿の行で渡す（起こしたメンバーは roster hello で受ける）。
 * 断る物: Tech Lead メンバーでない者・名の形・もう居るメンバー・上限（MAX_REPO_MEMBERS。TPM メンバーが --members で下げていればその数。名簿の古い値が MAX_REPO_MEMBERS を超えていても MAX_REPO_MEMBERS で縛る。
 * 今の名簿に居る repo のメンバーで数え、同じ名の起こし直しは数えない）を超える分。
 */
export async function memberAdd(ctx: Context, name: string, options: MemberAddOptions): Promise<string[]> {
  const self = requireLead(ctx, 'roster member add');
  if (!Number.isFinite(options.wait) || options.wait < 0) throw new TpmError('--wait は 0 以上の数にしてください（0 なら待たない）');
  const key = memberKey(self, name);
  const existing = readRole(ctx, key);
  if (existing !== undefined && !isRepoMember(existing)) throw new TpmError(`${key} は、名簿で別のメンバーの Key です（${existing.title}）。別の名にしてください`);
  const alive = existing?.address !== undefined && isAlive(ctx, existing.address);
  if (existing !== undefined && alive) throw new TpmError(`${key} のメンバーは、もう居ます（${existing.address}）。起こしていません。次の依頼書は roster member brief ${name} --brief <URL> で送ってください`);
  const limit = Math.min(self.members ?? MAX_REPO_MEMBERS, MAX_REPO_MEMBERS);
  const others = repoMembers(ctx, self.key).filter(r => r.key !== key);
  if (others.length >= limit) {
    const now = `今: ${others.map(r => r.key).join('・')}`;
    // 案内は縛った後の上限で分ける（--members 5 や古い値 6 の行で、もう増やせないのに頼む手を勧めない）。
    throw new TpmError(limit < MAX_REPO_MEMBERS
      ? `repo のメンバーは ${limit} 人までです（TPM メンバーが決めた上限。${now}）。起こしていません。数を増やすなら、roster ask tpm で頼んでください（${MAX_REPO_MEMBERS} 人まで）`
      : `repo のメンバーは ${MAX_REPO_MEMBERS} 人が上限です（${now}）。起こしていません。これより増やせません。今のメンバーの受け持ちを見直してください`);
  }
  // まだ渡っていない自分宛てがあれば、1 度止まる（メンバーを起こす前に読む）。
  await assertRead(ctx, '相手');
  await assertSummary(ctx, self.key, options.brief);
  const cwd = options.cwd ?? self.cwd;
  const defaults = roleDefaults(ctx, MEMBER_ROLE, cwd);
  const settings = resolveSettings(MEMBER_ROLE, { config: defaults, env: ctx.env });
  assertCliReady(cliFor(defaults), MEMBER_ROLE, ctx.env);
  // castlist を設定していれば、起きているかを、写しを置く前に見る（止まっていれば、メンバーを起こさずに止まる）。
  const skew = await requireUp(ctx, 'メンバーは起こしていません。', ['この 1 行は自分で打たない。roster ask tpm で、castlist が止まっていることを TPM メンバーに知らせ、起きた後にもう 1 度 roster member add を打ってください。']);
  // 課題の写しは、Tech Lead メンバーが受けた物（か、作らなかった訳）をそのまま渡す。メンバーごとに写し直さない
  // （課題を読めない時にもメンバーを起こせる。親の folder に、同じ写しがメンバーの数だけ増えない）。
  const copy: Pick<RoleRecord, 'issuePage' | 'issueCopySkipped'> = {
    ...(self.issuePage === undefined ? {} : { issuePage: self.issuePage }),
    ...(self.issueCopySkipped === undefined ? {} : { issueCopySkipped: self.issueCopySkipped }),
  };
  const record: RoleRecord = {
    key,
    subject: self.key,
    role: MEMBER_ROLE,
    // repo のメンバーの上は、起こした Tech Lead メンバー。班は Tech Lead メンバーの班（t-wr54）。
    boss: self.key,
    ...(self.team === undefined ? {} : { team: self.team }),
    title: ROLES[MEMBER_ROLE].title(`${self.key} ${name}`, options.title ?? '課題'),
    cwd,
    addDirs: ['core', ...ctx.skillSets].map(s => skillSetDir(ctx.root, s)),
    ...settings,
    brief: options.brief,
    firstBrief: options.brief,
    ...(self.issue === undefined ? {} : { issue: self.issue }),
    ...copy,
  };
  noteRepoMember(ctx, self.key, key);
  // 起こす時に渡した依頼書を、送った記録に残す（起こしたメンバーの最初の【done】の返事の先になる）。送り手は Tech Lead メンバー。
  const spawned = (member: RoleRecord): void => void recordLaunchAsk(ctx, 'brief', member.key, self.title, member, [options.brief, issueCopyLine(member)].filter(v => v !== undefined).join(' '));
  return await launch(ctx, record, existing !== undefined, options.wait, [`名簿の Key: ${key}`, ...skew], currentSessionRef(ctx.env), undefined, spawned, besidePort(ctx, self.address));
}

/** 自分の課題の repo のメンバーの、名簿の行。無ければ止まる。 */
function ownMember(ctx: Context, self: RoleRecord, name: string): RoleRecord {
  const key = memberKey(self, name);
  const member = readRole(ctx, key);
  if (member === undefined || !isRepoMember(member) || member.subject !== self.key) throw new TpmError(`${key} のメンバーが名簿にいません（自分の課題の repo のメンバーだけに送れる・閉じられる。メンバーを起こすのは roster member add）`);
  return member;
}

/** 送る相手の repo のメンバー（居場所が在る物）。居場所が無ければ、Tech Lead メンバーの打てる手を案内して止まる（送っていない）。 */
function liveMember(ctx: Context, self: RoleRecord, name: string): RoleRecord {
  const member = ownMember(ctx, self, name);
  if (member.address === undefined || !isAlive(ctx, member.address)) {
    throw new TpmError(`${member.key} のメンバーの居場所がありません（落ちた・名乗らなかった）。送っていません。起こし直すなら roster member add ${name} --brief <URL>、要らなければ roster member close ${name} で名簿から消す`);
  }
  return member;
}

/** `roster member brief` の旗。 */
export interface MemberBriefOptions {
  brief: string
  /** 【brief】に添える一言。 */
  note?: string
  /** 済んでいない前の依頼書を取り消す。 */
  supersede?: boolean
  /** 済んでいない前の依頼書を済ませてから、これをさせる。 */
  after?: boolean
  /** まだ応えていない問いを結ばずに（開いたまま）送る（t-b6qd）。 */
  keepOpen?: boolean
}

/**
 * Tech Lead メンバーが、居る repo のメンバーに、次の依頼書を送る（【brief】）。済んでいない前の依頼書があれば止まる（--supersede か --after で進む）。
 * TPM メンバーの続きの roster assign と同じ検査と数え（assertSettled・brief）を通す。
 */
export async function memberBrief(ctx: Context, name: string, options: MemberBriefOptions): Promise<string[]> {
  const self = requireLead(ctx, 'roster member brief');
  const member = liveMember(ctx, self, name);
  if (options.supersede === true && options.after === true) throw new TpmError('--supersede と --after は、どちらか 1 つにしてください');
  await assertRead(ctx, `${member.key} のメンバー`, member.title);
  const choice = options.supersede === true ? 'supersede' : options.after === true ? 'after' : undefined;
  const settled = assertSettled(ctx, member, 'assign', choice, 'lead');
  // 問いを結ばずに依頼書を送る形は、送る前に止める（t-b6qd。messages.ts の assertBriefAsks）。
  assertBriefAsks(ctx, member, 'lead', choice === 'supersede', options.keepOpen === true, `roster member notify ${name}`);
  // 課題の写しは、Tech Lead メンバーが今持っている物を渡す（TPM メンバーの続きの依頼書で新しくなっていれば、新しい方。メンバーごとには作り直さない）。
  if (self.issuePage === undefined) delete member.issuePage;
  else member.issuePage = self.issuePage;
  if (self.issueCopySkipped === undefined) delete member.issueCopySkipped;
  else member.issueCopySkipped = self.issueCopySkipped;
  return await brief(ctx, member, options.brief, options.note, settled === undefined || choice === undefined ? undefined : { text: settled, choice }, self.title, undefined, options.keepOpen === true);
}

/** Tech Lead メンバーが、repo のメンバーに、返事の要らないメッセージ（知らせ・【ask-lead】への答え）を送る（【notify】）。 */
export async function memberNotify(ctx: Context, name: string, options: NotifyOptions): Promise<string[]> {
  const self = requireLead(ctx, 'roster member notify');
  return await notifyMember(ctx, self, liveMember(ctx, self, name), options);
}

/** Tech Lead メンバーが、repo のメンバーに、片付けの指示を送る（【dismiss】）。repo のメンバーは【end】を Tech Lead メンバーへ返す。受けたら roster member close で閉じる。 */
export async function memberDismiss(ctx: Context, name: string, options: { supersede?: boolean }): Promise<string[]> {
  const self = requireLead(ctx, 'roster member dismiss');
  return await dismissMember(ctx, self, liveMember(ctx, self, name), options);
}

/**
 * そのメンバー（今の居場所）が、片付けの終わり（【end】）を送ったか。名乗っていないメンバー（起こし直したばかり）は、まだ送っていないとする
 * （同じ Key の前の回の【end】を、今の回の物に数えない）。
 */
const hasEnded = (ctx: Context, member: RoleRecord): boolean => {
  const since = member.helloAt;
  return since !== undefined && sentLog(ctx.state).some(l => l.key === member.key && l.heading === 'end' && l.at >= since);
};

/**
 * Tech Lead メンバーが、自分の課題の repo のメンバーを閉じ、名簿から消す。閉じられるのは、居場所の無いメンバー（落ちた・名乗らなかった）か、
 * 片付けの終わり（【end】）を送ったメンバーだけ（片付けの前に閉じると、worktree や開いた PR が残る）。
 * その repo のメンバーを見る Staff Engineer メンバーが残っていれば、一緒に閉じる（roster close と同じ）。
 */
export async function memberClose(ctx: Context, name: string): Promise<string[]> {
  const self = requireLead(ctx, 'roster member close');
  const member = ownMember(ctx, self, name);
  const key = member.key;
  const alive = member.address !== undefined && isAlive(ctx, member.address);
  if (alive && !hasEnded(ctx, member)) throw new TpmError(`${key} のメンバーは、まだ片付けの終わり（【end】）を送っていません。閉じていません。roster member dismiss ${name} で片付けの指示を送り、【end】を受けてから閉じてください`);
  // そのメンバーが頼んで、まだ返っていないレビュー。居るメンバーは、返してから閉じる。居場所の無いメンバーの頼みは、返す相手が居ないので取り下げる
  // （判定「Not assessed」と訳を書く。残すと、誰も返せない頼みが、数と置き場の印に残り続ける）。
  const pending = openReviews(ctx, key);
  if (alive && pending.length > 0) throw new TpmError(`${key} のメンバーが頼んだレビューが、まだ返っていません（${pending.map(r => `#${r.n}`).join('・')}）。閉じていません。roster report review で返してから閉じてください`);
  const reviewedAt = ctx.now().toISOString();
  for (const r of pending) patchReview(ctx, r.n, { verdict: 'not-assessed', summary: '頼んだメンバーを閉じたので、返していない', reviewedAt });
  const withdrawn = pending.length === 0 ? [] : [`返っていなかったレビューの頼みを取り下げた: ${pending.map(r => `#${r.n}`).join('・')}`, ...await markWithdrawn(ctx, pending)];
  return [...await closeWithChildren(ctx, member), ...withdrawn];
}
