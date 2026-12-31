// 証拠: 後から「何が・いつ・誰の手で起きたか」を言えるように、roster が自分のした事を状態の folder に足していく記録。
// どれも 1 行 1 件の .jsonl（メンバーが同時に書いてもぶつからない）。書くだけで、命令の動きは変えない。
// 中身にはメッセージや命令の字が入るので、roster を動かす環境の外（課題のコメント・PR の本文）には写さない。
import { existsSync, realpathSync } from 'node:fs';
import type { Context } from './context.ts';
import { envOf } from './env.ts';
import { State } from './state.ts';
import { findOrg, orgStateDir } from './org.ts';
import { rowKeyOf, selfOf } from './self.ts';

/** 記録に書く「誰が」: メンバーは課題の Key と役割、TPM メンバー（と roster が起こしていない session）は tpm。 */
export const actor = (env: NodeJS.ProcessEnv): { by: string, role: string } => ({ by: rowKeyOf(env) || 'tpm', role: selfOf(env).roleText || 'tpm' });

/** guard が止めた命令に残す字の長さ（here-document などの長い命令を丸ごと残さない）。 */
const COMMAND_LIMIT = 300;

/** guard が止めた命令 1 件（guard.jsonl）。 */
export interface GuardStop {
  at: string
  by: string
  role: string
  /** 命令の頭（COMMAND_LIMIT 字まで）。 */
  command: string
  reason: string
}

/** guard が命令を止めたことを guard.jsonl に残す。 */
export function recordGuardStop(ctx: Context, command: string, reason: string): void {
  ctx.state.append('guard.jsonl', { at: ctx.now().toISOString(), ...actor(ctx.env), command: command.slice(0, COMMAND_LIMIT), reason } satisfies GuardStop);
}

/** blender の MCP の呼び 1 件（blender-mcp.jsonl。AI-136）。道具の名と欄の名だけ（code や作品の中身は残さない）。 */
export interface BlenderMcpRecord {
  at: string
  by: string
  role: string
  /** 道具の名（mcp__blender__ を外した物）。 */
  tool: string
  /** tool_input の欄の名。 */
  fields: string[]
  /** guard が通したか。 */
  allow: boolean
}

/** guard が見た blender の MCP の呼びを blender-mcp.jsonl に残す（通した呼びも。止めた呼びは guard.jsonl にも残る）。 */
export function recordBlenderMcpCall(ctx: Context, call: { tool: string, fields: string[] }, allow: boolean): void {
  ctx.state.append('blender-mcp.jsonl', { at: ctx.now().toISOString(), ...actor(ctx.env), tool: call.tool, fields: call.fields, allow } satisfies BlenderMcpRecord);
}

/**
 * 設定が読めず ctx を組めないまま guard が命令を止めた回を、guard.jsonl に残す（t-3sew・監査 3 の R17 の原因 (2)。今までは記録が無く、回数を数えられなかった）。
 * 状態の folder は project（$ROSTER_PROJECT か今の folder）から引き、既に在る時だけ書く（roster の project でない folder の名の状態の folder を作らない）。
 * 書けない時は何もしない（止める振る舞いは呼ぶ側のまま）。
 */
export function recordUnreadableGuardStop(env: NodeJS.ProcessEnv, cwd: string, command: string, reason: string, now: Date = new Date()): void {
  try {
    const here = realpathSync(envOf(env, 'PROJECT') || cwd);
    const dir = orgStateDir(envOf(env, 'STATE') ? here : findOrg(here), env);
    if (!existsSync(dir)) return;
    new State(dir).append('guard.jsonl', { at: now.toISOString(), ...actor(env), command: command.slice(0, COMMAND_LIMIT), reason } satisfies GuardStop);
  }
  catch {
    // 状態の folder を引けない・書けない時は、記録せずに止めるだけにする。
  }
}

/** レビューのメンバーの、通す側の表に無い命令 1 件（review-guard.jsonl。段 1a は止めずに記録するだけ。t-n4j9）。 */
export interface ReviewGuardHit {
  at: string
  by: string
  role: string
  /** 打った手: メンバーの主の会話なら main、subagent なら hook の入力の agent_type（無ければ agent_id）。 */
  agent: string
  /** 道具（Bash・Monitor）。 */
  tool: string
  command: string
  /** 表に無い形の訳。 */
  outside: string[]
  /** redirect の書く先（/dev/null を除く）。 */
  writes: string[]
}

/** レビューのメンバーの、表に無い命令を review-guard.jsonl に残す（guard.jsonl と分けるのは、止めた件の数に混ぜないため）。 */
export function recordReviewGuardHit(ctx: Context, hit: Omit<ReviewGuardHit, 'at' | 'by' | 'role'>): void {
  ctx.state.append('review-guard.jsonl', { at: ctx.now().toISOString(), ...actor(ctx.env), ...hit, command: hit.command.slice(0, COMMAND_LIMIT) } satisfies ReviewGuardHit);
}

/**
 * 入口の検査の種類: 読んでいないメッセージ・merge していない PR・状態を読めない PR・同じメッセージの 2 度送り・TPM メンバーが送って済んでいない物・
 * 前の監査の文脈が残ったまま始めようとした監査・メンバーの session から打った TPM メンバーだけの命令・
 * メッセージキュー（NATS）が応えない・写しが遅れている（queue）・hook がメッセージを渡した直後の送り（fresh）・
 * merge の後の main の workflow がまだ動いている（main-running）・main の workflow を読めない（main-unreadable）・
 * 【notify】の相手に、まだ応えていない問いがいくつもあり、どれへの返事かが決まらない（asks）。
 */
export type GateKind = 'unread' | 'not-merged' | 'pr-unreadable' | 'repeat' | 'unsettled' | 'stale-context' | 'tpm-only' | 'queue' | 'fresh' | 'main-running' | 'main-unreadable' | 'asks';

/** 入口の検査が送るのを止めた 1 件（gate.jsonl）。 */
export interface GateStop {
  at: string
  by: string
  role: string
  gate: GateKind
  /** 読んでいなかったメッセージの id、PR の URL と state、先に送った同じメッセージの id、前の監査の報告の URL、断った命令の名、main の workflow を見た PR の URL。 */
  detail: string
}

/** 入口の検査が送るのを止めたことを gate.jsonl に残す（多すぎないかを、後から数で見るため）。 */
export function recordGateStop(ctx: Context, gate: GateKind, detail: string): void {
  ctx.state.append('gate.jsonl', { at: ctx.now().toISOString(), ...actor(ctx.env), gate, detail } satisfies GateStop);
}

/** 状態 wait の移り 1 件（waits.jsonl）。`waits/<宛先>.jsonc` は最後の 1 つだけなので、移り変わりはここに残す。 */
export interface WaitChange {
  at: string
  by: string
  role: string
  address: string
  text: string
}

/** 状態 wait を替えたことを waits.jsonl に残す。 */
export function recordWait(ctx: Context, address: string, text: string): void {
  ctx.state.append('waits.jsonl', { at: ctx.now().toISOString(), ...actor(ctx.env), address, text } satisfies WaitChange);
}
