// Codex CLI でメンバーを起こす時の決め（AI-82）: どの CLI で起こすかと、起こす前の置き場（$CODEX_HOME）の確かめ。
// この版では、Codex を選んでも起こさずに止まる（起こす口は後の段で足す）。設定の欄と名指し（roster review cli）だけを先に入れる。
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Cli, CliChoice, RoleName } from './protocol.ts';
import { TpmError } from './skill-sets.ts';

/** login の印の file（$CODEX_HOME の下。在るかだけを見る。中は読まない）。 */
const AUTH_FILE = 'auth.json';

/** メンバーを起こす CLI を決める: 名指し（課題ごと。roster review cli）→ 設定の cli → Claude Code。 */
export const cliFor = (config: CliChoice | undefined, named?: Cli): Cli => named ?? config?.cli ?? 'claude';

/**
 * Codex で起こす前の確かめ。Claude Code なら何もしない。
 * 置き場の環境変数 CODEX_HOME が無い・その下に login の印が無い時は、Product Manager の手を 1 行で出して止まる
 * （Codex は CODEX_HOME が無いと ~/.codex を読む。そこは別の login・鍵の置き場でありうるので、黙って落ちない）。
 * 置き場が揃っていても、この版では止まる（Codex で起こす口がまだ無い）。
 */
export function assertCliReady(cli: Cli, role: RoleName, env: NodeJS.ProcessEnv): void {
  if (cli === 'claude') return;
  const home = env.CODEX_HOME;
  if (home === undefined || home === '') {
    throw new TpmError(`${role} を Codex で起こす設定ですが、この命令を打った session の環境に CODEX_HOME がありません。メンバーは起こしていません（~/.codex は使いません）。Product Manager の手: shell の設定で CODEX_HOME を export し、この命令を打つ session（TPM メンバーか課題のメンバー）を起こし直してください`);
  }
  if (!existsSync(join(home, AUTH_FILE))) {
    throw new TpmError(`${role} を Codex で起こす設定ですが、Codex の置き場（${home}）に login の印（${AUTH_FILE}）がありません。メンバーは起こしていません。Product Manager の手: Claude Code の外の terminal で codex login を打ってください`);
  }
  throw new TpmError(`${role} を Codex で起こす設定ですが、この版の roster は、まだ Codex でメンバーを起こせません。メンバーは起こしていません。設定の ${role}.cli を消してください（課題を名指してあれば、roster review cli <課題の Key> claude で戻す）`);
}
