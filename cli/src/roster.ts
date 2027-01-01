// 名簿: 課題の Key → メンバー（どの役割で・どこで動き・どの依頼書を受けているか）。状態の folder の roles/ に 1 人 1 ファイル。
// 名簿は「Key → 宛先」を覚えるだけで、動いているかは毎回、連携の道具に聞く（名簿だけを信じない）。
import { existsSync, renameSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import type { Context } from './context.ts';
import { recordGateStop } from './evidence.ts';
import { isTpmRole, type Cli, type RoleName, type RoleSettings } from './protocol.ts';
import { TpmError } from './skill-sets.ts';
import { NoPort } from './transport/ports.ts';
import type { Port } from './transport/types.ts';
import { keyOf, rowKeyOf, tpmRoleOf } from './self.ts';
import { WIRE_HUMAN } from './wire-names.ts';

/** 名簿の 1 行（`roles/` の 1 ファイル）。メンバー 1 人の役割・居場所・受けている依頼書。compactWindow（RoleSettings）は省ける欄で、前のバージョンで書いた行には無い。 */
export interface RoleRecord extends RoleSettings {
  key: string
  /**
   * 親の課題の Key。Staff Engineer メンバー（名簿の Key は `<課題の Key>.staff`。見ている課題）と、
   * Tech Lead メンバーが起こした repo のメンバー（名簿の Key は `<課題の Key>.<名>`。Tech Lead メンバーの課題）だけが持つ。ほかのメンバーは、名簿の Key が課題の Key。
   */
  subject?: string
  role: RoleName
  title: string
  cwd: string
  /** --add-dir で足す skill セットの folder。 */
  addDirs: string[]
  /** いちばん新しい依頼書の URL。 */
  brief?: string
  /** 起こしたときに渡した依頼書の URL（メンバーは roster hello で受ける）。前のバージョンで起こしたメンバーには、この欄が無い（そのメンバーの最初の依頼書は、済んでいない物に数えない）。 */
  firstBrief?: string
  /** 起こしたときに渡した依頼書と一言の PR の今の状態の 1 行（pr-now.ts。roster hello が出す。PR の URL が無ければ欄を書かない。続きの【brief】で消す）。 */
  prNow?: string
  /** 課題管理の課題の Key（あれば）。対の課題（local-12）は対の Jira・GitHub の Key（GitHub は gh-12 の形）。 */
  issue?: string
  /**
   * 外へ書く名（対の Jira の `ABC-12` か GitHub の `owner/repo#12`。branch の頭・PR と commit の題の頭に書く。out-name.ts）。roster assign が、
   * 自分の対か親をたどった対の Key を覚える（親を後で替えても、動いている課題の名は替えない）。どちらも無ければ欄を書かない（名簿の Key を書く。t-ga44）。
   */
  externalKey?: string
  /** 対の子の印（roster assign が作る 4 字。branch は `<対の頭>/sub-<印>-<段>`。local の番号から作らない。t-ga44）。 */
  subMark?: string
  /** いちばん新しい課題の写しのページの URL（roster assign が置く）。 */
  issuePage?: string
  /** 写しを作らずに振った訳（roster assign --no-issue-copy）。 */
  issueCopySkipped?: string
  /** 居場所の宛先。起こしたときに書く。 */
  address?: string
  /** メンバーが名乗った時刻。 */
  helloAt?: string
  /**
   * Code Mode で起こすメンバー（roster assign --code-mode）。真なら roster run-role が CLAUDE_CODE_EXPERIMENTAL_CODE_MODE=1 を渡す。
   * 偽のメンバーには欄を書かない（前のバージョンの行と同じ形）。castlist の印 tpm.code-mode は、この欄で on・off になる（AI-60）。
   */
  codeMode?: boolean
  /** 起こしの id（castlist を設定した時に、roster assign・roster audit start が起こすたびに作る UUID。roster run-role が $ROSTER_LAUNCH にする）。 */
  launch?: string
  /** 起こした者の、castlist の鍵の付随する id（roster assign は打った TPM メンバーの `claude.session:…`、roster audit start は HUMAN）。 */
  launchedBy?: string
  /**
   * この課題のレビューのメンバーを起こす CLI（TPM メンバーの roster review cli <Key> codex|claude。課題のメンバーの行に書く。
   * Staff Engineer メンバーの行は、初めの roster ask review まで無いため）。無ければ、設定の staff-engineer.cli（それも無ければ Claude Code）。
   * 次に Staff Engineer メンバーを起こす時から効く。claude と名指した行は、設定が codex でも Claude Code で起こす（AI-82）。
   */
  reviewCli?: Cli
  /** このメンバーを動かす CLI。無ければ Claude Code。roster run-role が、codex の行のメンバーを codex で起こす（AI-82）。 */
  cli?: Cli
  /** Codex CLI で起こす時の model（設定の codexModel）。無ければ Codex CLI の既定。 */
  codexModel?: string
  /** Codex CLI で起こす時の effort（設定の codexEffort。model_reasoning_effort）。無ければ Codex CLI の既定。 */
  codexEffort?: string
  /** 【dismiss】を送ったか。handover はメンバーの交代（課題は閉じない）。 */
  dismissed?: 'done' | 'handover'
  /** 許した MCP の server の名（設定の mcp 欄で optIn の物。roster assign --mcp）。roster run-role が、これらの server も渡す。 */
  mcp?: string[]
  /**
   * Tech Lead メンバーだけ: TPM メンバーが下げた、起こしてよい repo のメンバーの数の上限（roster assign --role tech-lead --members。1〜MAX_REPO_MEMBERS）。無ければ MAX_REPO_MEMBERS。
   */
  members?: number
  /**
   * 行が属する班（project の folder の realpath。t-wr54）。設定・課題管理・infra の持ち主は、この班の物を読む。
   * roster start と roster assign が書く。前のバージョンの行には無い（無ければ組織の project）。
   */
  team?: string
  /** じかの上の行の Key（内の名 ceo なら HUMAN の直下。wire-names.ts。roster start が ceo、roster assign が打った行の Key を書く。t-wr54）。前のバージョンの行には無い。 */
  boss?: string
  /** TPM 側の行だけ: 名乗った居場所の印（口が環境変数から読む物。herdr は `<session>/<terminal の番号>`）。 */
  seat?: string
}

/** HUMAN（利用者）の直下の行の boss の値（名簿と castlist のラベル tpm.boss。内の名なので前の値のまま。wire-names.ts）。 */
export const HUMAN_BOSS = WIRE_HUMAN;

const KEY = /^[A-Za-z0-9][A-Za-z0-9#._/-]*$/;

/** Key をファイルの名にする（<repo>#<PR> の # と / を替える）。 */
const fileOf = (key: string): string => `roles/${key.replaceAll(/[^A-Za-z0-9._-]/g, '_')}.jsonc`;

/**
 * 前の決まりの、課題管理の課題が無いときの Key の形（`t-` と英小文字・数字 4 文字。t-ga44 より前の roster key が作った）。
 * 新しい課題はローカルの課題の Key（local-12。local-issues.ts の LOCAL_KEY）で振る。今動く t- の課題は済むまでこの Key で回す（roster close が part_of のローカルの課題を済みにする）。
 */
export const OLD_TASK_KEY = /^t-[a-z0-9]{4}$/;

/** Staff Engineer メンバーの、名簿の Key の終わり。 */
const STAFF_SUFFIX = '.staff';

/** 課題の Key から、その課題の Staff Engineer メンバーの名簿の Key（名簿は Key 1 つに 1 行なので、課題のメンバーと並べるために別の Key にする）。 */
export const staffKey = (subject: string): string => `${subject}${STAFF_SUFFIX}`;

/** 名簿の Key が、Staff Engineer メンバーの形か。 */
export const isStaffKey = (key: string): boolean => key.endsWith(STAFF_SUFFIX);

/** Staff Engineer メンバーの名簿の Key から、見ている課題の Key（staffKey の逆）。 */
export const subjectOfStaffKey = (key: string): string => key.slice(0, -STAFF_SUFFIX.length);

/** Tech Lead メンバーの課題の Key とメンバーの名から、repo のメンバーの名簿の Key（`AI-36.pagetray`）。 */
export const repoMemberKey = (lead: string, name: string): string => `${lead}.${name}`;

/** 名簿の行が、Tech Lead メンバーの起こした repo のメンバーか（親の課題を持つメンバーのうち、Staff Engineer メンバーでない物。Key の形では見ない）。 */
export const isRepoMember = (record: Pick<RoleRecord, 'subject' | 'role'>): boolean => record.subject !== undefined && record.role !== 'staff-engineer';

/** 名簿の行の、課題の Key（Staff Engineer メンバーと repo のメンバーは親の課題、ほかは名簿の Key）。ページの folder と、名乗りに出す Key に使う。 */
export const subjectOf = (record: Pick<RoleRecord, 'key' | 'subject'>): string => record.subject ?? record.key;

/** 課題の Key が、使ってよい字（英数字と # . _ / -）だけかを見る。違えば止める。 */
export function assertKey(key: string): void {
  if (!KEY.test(key)) throw new TpmError(`課題の Key は英数字と # . _ / - だけにしてください: ${key}`);
}

/** Key のメンバーを名簿から読む。いなければ undefined。 */
export const readRole = (ctx: Pick<Context, 'state'>, key: string): RoleRecord | undefined => ctx.state.read<RoleRecord>(fileOf(key));

/** Key のメンバーを名簿から読む。いなければ止める。 */
export function requireRole(ctx: Context, key: string): RoleRecord {
  const record = readRole(ctx, key);
  if (record === undefined) throw new TpmError(`名簿にメンバーがいません: ${key}（roster roles で名簿を見る）`);
  return record;
}

/** 名簿の行を書く（あれば上書き）。 */
export const writeRole = (ctx: Pick<Context, 'state'>, record: RoleRecord): void => ctx.state.write(fileOf(record.key), record);
/** 名簿の行を消す。 */
export const removeRole = (ctx: Context, key: string): void => ctx.state.remove(fileOf(key));

/** 名簿の全員。 */
export function allRoles(ctx: Pick<Context, 'state'>): RoleRecord[] {
  return ctx.state.list('roles').map(name => ctx.state.read<RoleRecord>(`roles/${name}.jsonc`)).filter(r => r !== undefined);
}

/** その課題の Tech Lead メンバーが起こした repo のメンバー（名簿に居る物）。 */
export const repoMembers = (ctx: Context, lead: string): RoleRecord[] => allRoles(ctx).filter(r => r.subject === lead && isRepoMember(r));

/** Tech Lead メンバーが起こしてよい repo のメンバーの数の上限。数は Tech Lead メンバーが決め、命令がこれで縛る（名簿の members は、これより下げる時だけ）。 */
export const MAX_REPO_MEMBERS = 5;

/** 起こした repo のメンバーの控え（状態の folder の file。roster member add が 1 行ずつ足し、メンバーを閉じても消さない）。 */
const REPO_MEMBERS = 'repo-members.jsonl';
/** 控えの file の前の名（t-2gjz で替えた）。新しい file が無く、これが在れば、初めて控えに触る時に新しい名へ移す。 */
const LEGACY_REPO_MEMBERS = 'repo-seats.jsonl';

/** 控えの 1 行。 */
interface RepoMemberLine {
  at: string
  /** Tech Lead メンバーの課題の Key。 */
  lead: string
  /** repo のメンバーの名簿の Key。 */
  key: string
}

/**
 * 控えの file が前の名だけで在れば、新しい名へ移して 1 行出す（中身の行の形は同じ）。新しい名の file が在れば、前の名の file には触らない（新しい方を読む）。
 * ほかのメンバーが先に移した（ENOENT）時は、何もしない。
 */
function moveLegacyRepoMembers(ctx: Context): void {
  const file = join(ctx.state.dir, REPO_MEMBERS);
  const legacy = join(ctx.state.dir, LEGACY_REPO_MEMBERS);
  if (existsSync(file) || !existsSync(legacy)) return;
  try {
    renameSync(legacy, file);
  }
  catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw e;
  }
  process.stderr.write(`roster: 状態の file ${LEGACY_REPO_MEMBERS} を、新しい名 ${REPO_MEMBERS} に移した（${ctx.state.dir}）\n`);
}

/** repo のメンバーを起こしたことを控える（閉じた後も、そのメンバーの記録を親の課題にまとめて読めるように）。 */
export function noteRepoMember(ctx: Context, lead: string, key: string): void {
  moveLegacyRepoMembers(ctx);
  ctx.state.append(REPO_MEMBERS, { at: ctx.now().toISOString(), lead, key } satisfies RepoMemberLine);
}

/** その課題の Tech Lead メンバーが起こした repo のメンバーの Key（閉じたメンバーも。控えと、今の名簿から）。Key の形では見ない（点を含む別の課題の Key と取り違えない）。 */
export function repoMemberKeys(ctx: Context, lead: string): string[] {
  moveLegacyRepoMembers(ctx);
  return [...new Set([...ctx.state.lines<RepoMemberLine>(REPO_MEMBERS).filter(l => l.lead === lead).map(l => l.key), ...repoMembers(ctx, lead).map(r => r.key)])];
}

/** 組織の上の TPM 側の行（boss が HUMAN の行。Director か、Director の無い組織の TPM メンバー）。無ければ undefined。 */
export function topTpm(ctx: Pick<Context, 'state'>): RoleRecord | undefined {
  // 設定を替えた後や試しの行が残っても、名乗りの新しい行を選ぶ（並びで選ばない。review-5 の指摘 3）。
  const newest = (rows: RoleRecord[]): RoleRecord | undefined => [...rows].sort((a, b) => (b.helloAt ?? '').localeCompare(a.helloAt ?? ''))[0];
  const tpms = allRoles(ctx).filter(r => isTpmRole(r.role));
  return newest(tpms.filter(r => r.boss === HUMAN_BOSS)) ?? newest(tpms);
}

/**
 * 行の班の TPM 側の行: boss をたどって最初の TPM 側の行（TPM 側の行なら自分）。たどれない行（boss の無い前のバージョンの行・行の無い session）は、組織の上の TPM 側の行。
 * 無ければ undefined。
 */
export function teamTpmOf(ctx: Context, record?: Pick<RoleRecord, 'key' | 'role' | 'boss'>): RoleRecord | undefined {
  const seen = new Set<string>();
  let at: Pick<RoleRecord, 'key' | 'role' | 'boss'> | undefined = record;
  while (at !== undefined && !seen.has(at.key)) {
    if (isTpmRole(at.role)) return readRole(ctx, at.key);
    seen.add(at.key);
    at = at.boss === undefined || at.boss === HUMAN_BOSS ? undefined : readRole(ctx, at.boss);
  }
  return topTpm(ctx);
}

/**
 * 行が、この session の打てる班の物か（t-wr54 の決め事 11）。部下の TPM メンバー（役 tpm）には自分の班の行だけで、Director と、行の無い session（HUMAN の terminal）には、全ての行。
 * 行の班が無い（前のバージョンの行）時は打てる物と見る。
 */
export const inOwnTeam = (ctx: Context, record: Pick<RoleRecord, 'team'>): boolean =>
  record.team === undefined || tpmRoleOf(ctx.env) !== 'tpm' || resolve(record.team) === resolve(ctx.project);

/**
 * 部下の TPM メンバー（役 tpm）が打つ TPM 側の命令は、的の行が自分の班の時だけ通す（上の inOwnTeam）。
 */
export function assertOwnTeam(ctx: Context, record: Pick<RoleRecord, 'key' | 'team'> | undefined, command: string): void {
  if (record?.team === undefined || inOwnTeam(ctx, record)) return;
  recordGateStop(ctx, 'tpm-only', command);
  throw new TpmError(`${command} ${record.key}: ${record.key} は、ほかの班（${basename(record.team)}）の行です。部下の TPM メンバーは、自分の班（${basename(ctx.project)}）の行にだけ打てます。ほかの班のことは roster ask director で Director に頼んでください`);
}

/**
 * この session が組織の片付けをする者か（t-wr54 の決め事 11）: boss が HUMAN の TPM 側の行（Director か、Director の無い組織の TPM メンバー）か、行の無い session（HUMAN の terminal）。
 * 部下の TPM メンバーとメンバーは片付けない（名簿全体に掛かる片付けを 2 人が競らないように）。
 */
export function sweepsOrg(ctx: Context): boolean {
  const key = rowKeyOf(ctx.env);
  if (key === undefined) return true;
  const row = readRole(ctx, key);
  return row !== undefined && isTpmRole(row.role) && (row.boss === undefined || row.boss === HUMAN_BOSS);
}

/** 班の TPM メンバーの宛先（名乗った TPM 側の行）。名乗る前なら止める。 */
export function requireTpm(ctx: Context, record?: Pick<RoleRecord, 'key' | 'role' | 'boss'>): RoleRecord & { address: string } {
  const tpm = teamTpmOf(ctx, record);
  if (tpm?.address === undefined) throw new TpmError(`TPM メンバーの宛先がありません（${relaunchHint(tpm)}、名乗った（roster hello）後に打ち直す）`);
  return tpm as RoleRecord & { address: string };
}

/** HUMAN の roster start が起こす行（Director か、Director の無い組織の TPM メンバー）を起こし直す字。 */
const START_HINT = 'HUMAN が roster start で起こし直し';

/**
 * 宛先の無い TPM 側の行を、誰が起こし直すか（local-6）: 上の行（boss が HUMAN・boss の無い前のバージョンの行）は HUMAN の roster start、
 * Director の部下の班の TPM メンバーは Director の roster assign（tpm-side.ts の subordinateTeam と同じ形）。行が無ければ、どちらかを決められないので両方。
 */
export function relaunchHint(row: Pick<RoleRecord, 'key' | 'boss' | 'team' | 'cwd'> | undefined): string {
  if (row === undefined) return `組織の上の行なら ${START_HINT}、班の TPM メンバーなら Director が roster assign tpm/<班> --role tpm --cwd <班の folder> で起こし直し`;
  return row.boss === undefined || row.boss === HUMAN_BOSS ? START_HINT : `Director が ${subordinateAssign(row)} で起こし直し`;
}

/** 班の TPM メンバーを Director が起こし直す命令（roster roles の「消えた」と relaunchHint が同じ字を使う。local-6）。 */
export const subordinateAssign = (r: Pick<RoleRecord, 'key' | 'team' | 'cwd'>): string => `roster assign ${r.key} --role tpm --cwd ${r.team ?? r.cwd}`;

/**
 * TPM メンバーだけが打つ命令（メンバーに送る・メンバーを起こす・閉じる）を、メンバーの session（$ROSTER_KEY がある）から打ったら止める。
 * 送り手の名は命令が付けるので、メンバーが打つと TPM メンバーの名で相手に届いてしまう（台帳 #117）。止めた回は入口の検査の記録に残す。
 * message は、命令ごとの断りの字（無ければ、roster ask tpm で頼むよう言う字）。
 */
export function requireTpmSide(ctx: Context, command: string, message?: string): void {
  const key = keyOf(ctx.env);
  if (!key) return;
  recordGateStop(ctx, 'tpm-only', command);
  throw new TpmError(message ?? `${command} は TPM メンバーの命令です。メンバーの session（${key}）からは打てません。TPM メンバーに頼むことは、roster ask tpm で送ってください`);
}

/** 自分の名簿の行（メンバーだけ）。メンバーは起こされるときに $ROSTER_KEY を渡される。TPM 側の行（役 tpm・director）は、メンバーの命令を打たない。 */
export function requireSelf(ctx: Context): RoleRecord {
  const key = keyOf(ctx.env);
  if (!key) throw new TpmError(rowKeyOf(ctx.env) === undefined ? '$ROSTER_KEY がありません（この命令は、roster assign で起こされたメンバーが打つ）' : 'この命令はメンバーが打ちます（TPM メンバー・Director は打たない。思わぬ出来事は roster incident add で台帳に書く）');
  return requireRole(ctx, key);
}

/**
 * その宛先の居場所が今あるか（宛先の頭の口に、名指して聞く）。道具が答えない時は誤りで止まる。
 * 頭の口が表に無い宛先（外した道具で起こした、古い名簿の行）は「居ない」と読む（名簿を出す・その行を閉じて消す、が止まらないように）。
 */
export function isAlive(ctx: Context, address: string): boolean {
  try {
    return ctx.ports.of(address).runtime.alive(address);
  }
  catch (e) {
    if (e instanceof NoPort) return false;
    throw e;
  }
}

/**
 * 自分の居場所の宛先。名簿の行の宛先（メンバーは起こした時、TPM 側は名乗った時に書く）を読み、道具には聞かない
 * （道具が答えなくても、roster wait などが通るように）。どちらにも無い時（名乗る前の TPM メンバーなど）だけ、自分の居る道具（Ports の here）に聞く。
 */
export function ownAddress(ctx: Context): string {
  return ownRowAddress(ctx) ?? ctx.ports.here(ctx.env).runtime.self();
}

/**
 * 名簿の行に控えた自分の宛先。TPM 側の行は、名乗った時の居場所の印（seat）と、この session の印を照らし、違えば undefined
 * （起こし直した TPM が名乗る前に、前の居場所の宛先を自分と読まない。前の tpmSeat と同じ。review-5 の指摘 6）。
 */
function ownRowAddress(ctx: Context): string | undefined {
  const key = rowKeyOf(ctx.env);
  const row = key === undefined ? undefined : readRole(ctx, key);
  if (row?.address === undefined) return undefined;
  if (!isTpmRole(row.role) || row.seat === undefined) return row.address;
  try {
    const runtime = ctx.ports.of(row.address).runtime;
    const seat = runtime.seat(ctx.env);
    // この session の環境に印が無い時は、前の tpmSeat と同じく道具に聞いて照らす（印が無いのを、同じ居場所と読まない）。
    const same = seat === undefined ? runtime.self() === row.address : seat === row.seat;
    return same ? row.address : undefined;
  }
  catch {
    return undefined;
  }
}

/**
 * 自分の居場所の口。名簿の行の宛先の頭で選び、道具には聞かない。
 * 宛先がまだ無ければ（名乗る前の TPM メンバーなど）、この process が居る居場所の口（環境変数の印で選ぶ。Ports の here）。頭の口が表に無ければ undefined。
 * 道具ごとに違う所（セッションの台帳に登録する id・落ちた session の突き合わせ）は、設定の transport でなく、この口が持つかで決める
 * （設定の既定を別の道具に替えた後も、前の道具で起こしたメンバーの分が動くように）。
 */
export function ownPort(ctx: Context): Port | undefined {
  const address = ownRowAddress(ctx);
  if (address === undefined) return ctx.ports.here(ctx.env);
  try {
    return ctx.ports.of(address);
  }
  catch (e) {
    if (e instanceof NoPort) return undefined;
    throw e;
  }
}
