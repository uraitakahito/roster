// HUMAN の直下の役（Auditor・Managing Editor）を起こす。HUMAN が自分の手で打つ命令（roster audit start・roster editor start）の中身（AI-141）。
// 役は組織に 1 人で、名簿の上の者は HUMAN。TPM メンバー・Director・メンバーの居場所からは起こせない（guard も止める）。
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Context } from '../context.ts';
import { assertCliReady, cliFor } from '../codex.ts';
import { HUMAN_DIRECT, ROLES, type HumanDirectRole } from '../protocol.ts';
import { HUMAN_BOSS, isAlive, readRole, type RoleRecord } from '../roster.ts';
import { resolveSettings } from '../settings.ts';
import { skillSetDir, TpmError } from '../skill-sets.ts';
import { launch } from './launch.ts';
import { busyMessage, castlistUrl, downMessage, HUMAN_REF, registerHuman, requireUp } from '../castlist.ts';
import { keyOf } from '../self.ts';

/** HUMAN の直下の役を起こす命令の旗。 */
export interface StartOptions {
  model?: string
  effort?: string
  permissionMode?: string
  /** 自動の圧縮の窓（トークンの数。200000 以上の整数）。 */
  compactWindow?: string
  /** 起こしたメンバーの roster hello を待つ秒。0 なら待たない。 */
  wait: number
}

/** core の skill セットの中の file。 */
export const coreSkill = (ctx: Context, ...path: string[]): string => join(skillSetDir(ctx.root, 'core'), '.claude', 'skills', ...path);

/** 役の skill の名（ROLES の prompt の頭の `/<名>`）。 */
const skillName = (role: HumanDirectRole): string => ROLES[role].prompt.split(' ')[0]!.slice(1);

/**
 * HUMAN の直下の役を起こす。名簿に行を書き、居場所を作って、名乗るまで待つ。
 * 役は project に 1 人。居場所が生きていれば断る（その居場所で /clear して使い直す）。居場所が消えていれば起こし直す。
 * hints は、起こした後に出す案内（その居場所で何を呼ぶか）。
 */
export async function startHumanDirect(ctx: Context, role: HumanDirectRole, options: StartOptions, hints: string[]): Promise<{ lines: string[], record: RoleRecord }> {
  const { label } = ROLES[role];
  const { key, start } = HUMAN_DIRECT[role];
  if (keyOf(ctx.env)) throw new TpmError(`${label} を起こすのは HUMAN です。メンバーの居場所からは起こせません`);
  if (!Number.isFinite(options.wait) || options.wait < 0) throw new TpmError('--wait は 0 以上の数にしてください（0 なら待たない）');
  // skill が無いまま起こすと、最初の入力が Unknown command になる。
  const name = skillName(role);
  const skill = coreSkill(ctx, name, 'SKILL.md');
  if (!existsSync(skill)) throw new TpmError(`skill /${name} がまだありません（${skill}）。roster の repo を新しくしてから打ってください`);
  // Codex CLI で起こせるのは Staff Engineer メンバーだけ（assertCliReady が断る）。Managing Editor は、サブエージェントの守り（agent_id で見分ける）が Codex に無いので、Claude Code だけで起こす（AI-141 の plan-2 の 3-2）。
  assertCliReady(cliFor(ctx.config.roles[role]), role, ctx.env);
  const existing = readRole(ctx, key);
  if (existing?.address !== undefined && isAlive(ctx, existing.address)) {
    throw new TpmError(`${ROLES[role].title()} の居場所はもうあります（${existing.address}）。その居場所で /clear を打ってから、/${name} を呼んでください`);
  }
  const record: RoleRecord = {
    key,
    role,
    title: ROLES[role].title(),
    cwd: ctx.project,
    // HUMAN の直下で、組織の project の班（t-wr54）。知らせの先は、組織の上の TPM 側の行（組織では Director、ほかでは TPM メンバー。topTpm）。
    team: ctx.project,
    boss: HUMAN_BOSS,
    addDirs: ['core', ...ctx.skillSets].map(s => skillSetDir(ctx.root, s)),
    ...resolveSettings(role, { flags: options, config: ctx.config.roles[role], env: ctx.env }),
  };
  // castlist を設定していれば、起きているかを見る（止まっていれば、メンバーを起こさずに止まる）。
  const done = `${label} は起こしていません。`;
  const after = [`打ってから、もう 1 度 ${start} を打ってください。`];
  const skew = await requireUp(ctx, done, after);
  // 起こした者（HUMAN のセッション）を、先に castlist に登録する（roster start と同じ。鍵を替えた後、HUMAN が roster start より先に
  // この命令を打つと、castlist に起こした者が無く「起こした」線が断られるため。local-78 の review-1 の指摘 3）。
  const url = castlistUrl(ctx);
  if (url !== undefined) {
    const registered = await registerHuman(ctx, url);
    if (registered.kind === 'busy') throw new TpmError(busyMessage(url, done));
    if (registered.kind === 'down') throw new TpmError(downMessage(ctx, url, done, after));
    if (registered.kind === 'refused') throw new TpmError(`castlist（${url}）が HUMAN の登録を断りました（${registered.code}: ${registered.error}）`);
  }
  const lines = await launch(ctx, record, existing !== undefined, options.wait, [...hints, ...skew], HUMAN_REF);
  return { lines, record };
}
