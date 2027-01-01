// roster audit …: Auditor を起こす（start。HUMAN が打つ）・監査を始める（begin。Auditor が打つ）・新しい文脈になった印を書く（fresh。hook が呼ぶ）。
// Auditor は TPM メンバーの回し方も見るので、TPM メンバーの手を通さない: 起こすのも閉じるのも HUMAN で、roster assign・dismiss・close は Auditor を断る。
// 報告と決定の命令（roster report audit・roster report decided）は messages.ts にある。
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Command } from 'commander';
import { appendAudit, daysSince, lastReport, pendingReports, readAudits, staleReport, type AuditEvent } from '../audits.ts';
import { createContext, type Context } from '../context.ts';
import { recordGateStop } from '../evidence.ts';
import { ledgerBlocked, readIncidents, requireIncident } from '../incidents.ts';
import { assertCliReady, cliFor } from '../codex.ts';
import { AUDIT_KEY, modelStatus, ROLES, WAIT } from '../protocol.ts';
import { HUMAN_BOSS, isAlive, readRole, topTpm, writeRole, type RoleRecord } from '../roster.ts';
import { resolveSettings } from '../settings.ts';
import { skillSetDir, TpmError } from '../skill-sets.ts';
import { presentLines, putWait } from '../status.ts';
import { numberOf } from './incident.ts';
import { launch } from './launch.ts';
import { busyMessage, castlistUrl, downMessage, HUMAN_REF, registerHuman, requireUp } from '../castlist.ts';
import { keyOf, roleOf } from '../self.ts';

/** core の skill セットの中の file（skill と、監査の手順・規程）。 */
const coreSkill = (ctx: Context, ...path: string[]): string => join(skillSetDir(ctx.root, 'core'), '.claude', 'skills', ...path);

/** MM-DD HH:MM（台帳の 1 行と同じ形）。 */
const stamp = (iso: string): string => iso.slice(5, 16).replace('T', ' ');

/** `roster audit start` の旗。 */
export interface StartOptions {
  model?: string
  effort?: string
  permissionMode?: string
  /** 自動の圧縮の窓（トークンの数。200000 以上の整数）。 */
  compactWindow?: string
  /** 起こした Auditor の roster hello を待つ秒。0 なら待たない。 */
  wait: number
}

/**
 * Auditor を起こす（HUMAN が自分の手で打つ）。名簿に Auditor の行を書き、居場所を作って、名乗るまで待つ。
 * Auditor は project に 1 人。もうあれば断る（その居場所で /clear → /audit を呼ぶ）。居場所が消えていれば起こし直す。
 * メンバーの居場所からは打てない。TPM メンバーとメンバーが道具として打つのは、guard が止める。
 */
export async function auditStart(ctx: Context, options: StartOptions): Promise<string[]> {
  if (keyOf(ctx.env)) throw new TpmError('Auditor を起こすのは HUMAN です。メンバーの居場所からは起こせません');
  if (!Number.isFinite(options.wait) || options.wait < 0) throw new TpmError('--wait は 0 以上の数にしてください（0 なら待たない）');
  // skill が無いまま起こすと、最初の入力が Unknown command になる。
  const skill = coreSkill(ctx, 'audit', 'SKILL.md');
  if (!existsSync(skill)) throw new TpmError(`skill /audit がまだありません（${skill}）。roster の repo を新しくしてから打ってください`);
  assertCliReady(cliFor(ctx.config.roles.auditor), 'auditor', ctx.env);
  const existing = readRole(ctx, AUDIT_KEY);
  if (existing?.address !== undefined && isAlive(ctx, existing.address)) {
    throw new TpmError(`Audit の居場所はもうあります（${existing.address}）。その居場所で /clear を打ってから、/audit を呼んでください`);
  }
  const record: RoleRecord = {
    key: AUDIT_KEY,
    role: 'auditor',
    title: ROLES.auditor.title(),
    cwd: ctx.project,
    // Auditor は HUMAN の直下で、組織の project の班（t-wr54）。写しと決定は、組織の上の TPM 側の行（Director）へ届く。
    team: ctx.project,
    boss: HUMAN_BOSS,
    addDirs: ['core', ...ctx.skillSets].map(s => skillSetDir(ctx.root, s)),
    ...resolveSettings('auditor', { flags: options, config: ctx.config.roles.auditor, env: ctx.env }),
  };
  // castlist を設定していれば、起きているかを見る（止まっていれば、メンバーを起こさずに止まる）。
  const done = 'Auditor は起こしていません。';
  const after = ['打ってから、もう 1 度 roster audit start を打ってください。'];
  const skew = await requireUp(ctx, done, after);
  // 起こした者（HUMAN のセッション）を、先に castlist に登録する（roster start と同じ。鍵を替えた後、HUMAN が roster start より先に
  // audit start を打つと、castlist に起こした者が無く「起こした」線が断られるため。local-78 の review-1 の指摘 3）。
  const url = castlistUrl(ctx);
  if (url !== undefined) {
    const registered = await registerHuman(ctx, url);
    if (registered.kind === 'busy') throw new TpmError(busyMessage(url, done));
    if (registered.kind === 'down') throw new TpmError(downMessage(ctx, url, done, after));
    if (registered.kind === 'refused') throw new TpmError(`castlist（${url}）が HUMAN の登録を断りました（${registered.code}: ${registered.error}）`);
  }
  const lines = await launch(ctx, record, existing !== undefined, options.wait, ['この居場所で /audit（定期の監査）か /audit <件の番号…>（臨時の監査）を呼ぶ。2 度目からは、先に /clear を打つ', ...skew], HUMAN_REF);
  appendAudit(ctx, { kind: 'start', address: record.address ?? '' });
  return lines;
}

/** この命令を打ってよいのは Auditor（Audit の居場所）だけ。 */
function requireAuditor(ctx: Context, command: string): void {
  if (roleOf(ctx.env) !== 'auditor') throw new TpmError(`${command} は Auditor（Audit の居場所）が打ちます`);
}

/** 監査の材料のうち、いつも同じ所にある物と、前の監査（名乗った時と、監査を始めた時に出す）。 */
function materials(ctx: Context, events: AuditEvent[]): string[] {
  const file = (label: string, path: string): string => `${label}: ${existsSync(path) ? path : `無い（${path}）`}`;
  const last = lastReport(events);
  return [
    file('監査の規程', coreSkill(ctx, '_shared', 'audit-charter.md')),
    file('監査の手順', coreSkill(ctx, '_shared', 'audit.md')),
    last === undefined ? '前の監査: まだ無い（次が最初の監査）' : `前の監査: ${last.url}（${stamp(last.at)} に報告。${daysSince(last.at, ctx.now())} 日前）`,
    ...pendingReports(events).map(r => `答えの出ていない報告: ${r.url}（${stamp(r.at)} に報告。決めてほしいこと: ${r.items.join('、') || 'なし'}）。HUMAN に聞き直す`),
  ];
}

/**
 * Auditor が名乗る（roster hello から呼ばれる）。居場所の題と状態を出し、名簿に宛先と時刻を書き、監査の材料を返す。
 * TPM メンバーが起きていなくても名乗れる（Auditor は TPM メンバーに頼らない）。
 */
export function auditorHello(ctx: Context, record: RoleRecord): string[] {
  // HUMAN が手で起こした居場所のこともあるので、宛先は名乗る時に、自分の居る道具（環境変数の印で選ぶ）に聞く。
  record.address = ctx.ports.here(ctx.env).runtime.self();
  record.helloAt = ctx.now().toISOString();
  // HUMAN が手で起こした居場所でも、居場所の題が名簿の題と同じになるように、題をここで付ける（色も同じく付け直す）。
  const painted = presentLines(ctx, record.address, { title: record.title, color: ROLES[record.role].color, mark: ROLES[record.role].mark, model: modelStatus(record.model, record.effort) });
  putWait(ctx, record.address, WAIT.human('/audit'));
  writeRole(ctx, record);
  return [
    `役割: ${ROLES[record.role].label}`,
    `課題の Key: ${record.key}`,
    ...painted,
    ...materials(ctx, readAudits(ctx)),
    `TPM メンバーの宛先: ${topTpm(ctx)?.address ?? '無い（TPM メンバーが起きていない）'}`,
    `自分の宛先: ${record.address}`,
  ];
}

/**
 * 監査を始める（Auditor が、/audit の頭で打つ）。numbers は臨時の監査で名指された件の番号（無ければ定期）。
 * 前の報告の後に新しい文脈（メンバーを起こした・/clear した）になっていなければ、始めずに止まる。通れば、監査の材料を返す。
 */
export function auditBegin(ctx: Context, numbers: string[]): string[] {
  requireAuditor(ctx, 'roster audit begin');
  const events = readAudits(ctx);
  const stale = staleReport(events);
  if (stale !== undefined) {
    recordGateStop(ctx, 'stale-context', stale.url);
    throw new TpmError([
      `前の監査の報告（${stale.url}・${stamp(stale.at)}）の後に、/clear していません。監査は始めていません。`,
      '前の監査の文脈が残ったままだと、自分の前の勧告を自分で追いかけることになります。',
      'HUMAN に「/clear を打ってから、もう 1 度 /audit を呼んでください」と頼んで、ここで止まってください。',
    ].join('\n'));
  }
  const blocked = ledgerBlocked(ctx);
  if (blocked !== undefined) throw new TpmError(`監査は始めていません。${blocked}`);
  const incidents = numbers.map(n => requireIncident(ctx, numberOf(ctx, n)).n);
  appendAudit(ctx, { kind: 'begin', incidents });
  const all = readIncidents(ctx);
  const open = all.filter(i => i.status === 'open');
  const last = lastReport(events);
  return [
    `監査を始めた: ${incidents.length === 0 ? '定期' : `臨時（${incidents.map(n => `#${n}`).join('・')}）`}`,
    ...materials(ctx, events),
    // 詳細のページの頭書きの「監査 N」に書く番号。roster は回の番号を持たないので、前の報告の数から数える（置き直したまとめを報告し直すと、1 つ多く数える）。
    `この監査: ${events.filter(e => e.kind === 'report').length + 1} 回目（勧告の詳細のページの頭書きに「監査 N」と書く）`,
    `台帳: 未決 ${open.length}（出来事 ${open.filter(i => i.type !== undefined).length}・残りと HUMAN の手 ${open.filter(i => i.type === undefined).length}）・振った ${all.filter(i => i.status === 'assigned').length}`,
    `見直す: roster incident review／追いかける: roster incident follow${last === undefined ? '' : ` --since ${last.at}`}`,
  ];
}

/**
 * 新しい文脈になった印を書く（Auditor の SessionStart の hook が呼ぶ）。数えるのは、メンバーを起こした時（startup）と /clear の時（clear）。
 * 続きから開いた時（resume）と文脈を要約した時（compact）は、前の監査が残っているので数えない。Auditor でなければ何もしない。
 */
export function auditFresh(ctx: Context, stdin: string): void {
  if (roleOf(ctx.env) !== 'auditor') return;
  const source = (JSON.parse(stdin) as { source?: unknown }).source;
  if (source === 'startup' || source === 'clear') appendAudit(ctx, { kind: 'fresh', source });
}

/** `roster audit` の命令を命令の木に足す。readStdin は hook の標準入力を読む。 */
export function registerAudit(program: Command, print: (lines: string[]) => void, readStdin: () => string): void {
  const audit = program.command('audit').description('Auditor（HUMAN が起こす）と、監査の始まり');
  audit.command('start').description('HUMAN が Auditor を起こす（居場所を作り、名乗るまで待つ。Auditor は project に 1 人）')
    .option('--model <model>', 'Auditor の model（既定は config.jsonc の auditor の欄・$ROSTER_MODEL・役割の既定の順）')
    .option('--effort <effort>', 'Auditor の effort（同じ順）')
    .option('--permission-mode <mode>', 'Auditor の permission mode（同じ順）')
    .option('--compact-window <トークン数>', 'Auditor の自動の圧縮の窓（200000 以上の整数。同じ順で $ROSTER_COMPACT_WINDOW。既定は空で、渡さない）')
    .option('--wait <秒>', '起こした Auditor の roster hello を待つ秒（0 なら待たない）', '90')
    .action(async (options: Omit<StartOptions, 'wait'> & { wait: string }) => print(await auditStart(createContext(), { ...options, wait: Number(options.wait) })));
  audit.command('begin [numbers...]').description('Auditor が監査を始める（番号があれば、その件の臨時の監査）。前の報告の後に /clear していなければ止まる')
    .action((numbers: string[]) => print(auditBegin(createContext(), numbers)));
  audit.command('fresh').description('（Auditor の hook が呼ぶ）メンバーを起こした・/clear した印を記録する')
    .action(() => {
      // hook なので、どんな誤りでも何も出さずに 0 で終わる（標準出力は、Claude Code が文脈に足してしまう）。
      try {
        auditFresh(createContext(), readStdin());
      }
      catch (e) {
        process.stderr.write(`roster audit fresh: ${(e as Error).message}\n`);
      }
    });
}
