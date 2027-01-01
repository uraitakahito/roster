// Managing Editor と、組織の上の TPM 側の行（組織では Director、組織でない project では TPM メンバー。topTpm）の間の道（AI-141 の段 6）。
// 【edit-request】: Managing Editor → 上の TPM 側の行（文言の直しの頼み。いつもの課題として班に振る。返事は要らない）。
// 【ask-editor】: 上の TPM 側の行 → Managing Editor（相談。判定を受けない課題のメンバーの訳と案も、この道で届く。計画の上げ先 Y）。答えは【editor-answer】。
import type { Context } from '../context.ts';
import { isTpmRole } from '../protocol.ts';
import { isAlive, readRole, requireRole, topTpm, type RoleRecord } from '../roster.ts';
import { rowKeyOf, selfOf } from '../self.ts';
import { TpmError } from '../skill-sets.ts';
import { sender, toPeer } from './messages.ts';
import { EDITOR_KEY } from './wording.ts';

/** 相談の記録（状態の folder の wording/desk.jsonl。組織では全ての班で同じ folder）。 */
const DESK = 'wording/desk.jsonl';

/** 記録の行: 相談（ask）と、その答え（answer）。 */
export type DeskEvent =
  | { kind: 'ask', n: number, id: string, from: string, at: string, text: string }
  | { kind: 'answer', n: number, id: string, at: string };

/** 相談 1 件（答えの有無つき）。 */
export interface EditorAsk { n: number, id: string, from: string, at: string, text: string, answered?: string }

/** 相談の一覧（古い順）。 */
export function readEditorAsks(ctx: Pick<Context, 'state'>): EditorAsk[] {
  const events = ctx.state.lines<DeskEvent>(DESK);
  const answered = new Map(events.flatMap(e => e.kind === 'answer' ? [[e.n, e.at] as const] : []));
  return events.flatMap(e => e.kind === 'ask' ? [{ n: e.n, id: e.id, from: e.from, at: e.at, text: e.text, ...(answered.has(e.n) ? { answered: answered.get(e.n) } : {}) }] : []);
}

const firstLine = (text: string): string => (text.split('\n')[0] ?? '').slice(0, 80);

/** 本文の確かめ（空を断る）。 */
function bodyOf(text: string, command: string): string {
  const body = text.trim();
  if (body === '') throw new TpmError(`${command} の本文が空です。送っていません`);
  return body;
}

/** Managing Editor の行（名乗っていて、居場所が生きていること）。 */
function liveEditor(ctx: Context): RoleRecord {
  const editor = readRole(ctx, EDITOR_KEY);
  if (editor?.address === undefined || !isAlive(ctx, editor.address)) throw new TpmError('Managing Editor が起きていません。送っていません。HUMAN に roster editor start で起こしてもらってください（起こすのは HUMAN だけ）');
  return editor;
}

/** 打った者が Managing Editor か。 */
function assertEditor(ctx: Context, command: string): void {
  if (selfOf(ctx.env).roleText !== 'managing-editor') throw new TpmError(`${command} は、Managing Editor が打ちます`);
}

/** 上の TPM 側の行（名乗っていること）。 */
function liveTop(ctx: Context): RoleRecord {
  const top = topTpm(ctx);
  if (top?.address === undefined || !isAlive(ctx, top.address)) throw new TpmError('組織の上の TPM 側の行（Director か TPM メンバー）が起きていません。送っていません。HUMAN に roster start で起こしてもらってください');
  return top;
}

/** Managing Editor が、上の TPM 側の行へ、文言の直しを頼む（roster report edit-request）。返事は要らない（Director がいつもの課題として班に振る）。 */
export async function editRequest(ctx: Context, text: string): Promise<string[]> {
  assertEditor(ctx, 'roster report edit-request');
  const body = bodyOf(text, 'roster report edit-request');
  const self = await sender(ctx);
  const top = liveTop(ctx);
  const sent = await toPeer(ctx, self, top, 'edit-request', body);
  return [sent.note, `宛先: ${top.key}（組織の上の TPM 側の行。いつもの課題として班に振る）`];
}

/**
 * 上の TPM 側の行が、Managing Editor に相談する（roster ask editor）。打てるのは上の TPM 側の行だけ（部下の TPM メンバーは roster ask director で Director へ上げる。計画の上げ先 Y）。
 * 答えは【editor-answer】で届く。
 */
export async function askEditor(ctx: Context, text: string): Promise<string[]> {
  const command = 'roster ask editor';
  const me = rowKeyOf(ctx.env);
  const top = topTpm(ctx);
  if (!isTpmRole(selfOf(ctx.env).role) || me === undefined || top === undefined || top.key !== me) {
    throw new TpmError(`${command} は、組織の上の TPM 側の行（組織では Director、組織でない project では TPM メンバー）が打ちます。課題のメンバーは roster ask tpm、部下の TPM メンバーは roster ask director で上げてください`);
  }
  const body = bodyOf(text, command);
  const self = requireRole(ctx, me);
  const editor = liveEditor(ctx);
  const n = readEditorAsks(ctx).length + 1;
  const sent = await toPeer(ctx, self, editor, 'ask-editor', `${body}\n（相談 #${n}。答えは roster report editor-answer --request ${n} "<答え>"）`);
  ctx.state.append(DESK, { kind: 'ask', n, id: sent.id, from: me, at: ctx.now().toISOString(), text: body } satisfies DeskEvent);
  return [sent.note, `相談 #${n}（答えは【editor-answer】で届く）`];
}

/** Managing Editor が、相談に答える（roster report editor-answer）。--request が無ければ、答えていない相談が 1 つの時だけそれに答える。 */
export async function editorAnswer(ctx: Context, text: string, request?: number): Promise<string[]> {
  const command = 'roster report editor-answer';
  assertEditor(ctx, command);
  const body = bodyOf(text, command);
  const open = readEditorAsks(ctx).filter(a => a.answered === undefined);
  const ask = request === undefined ? (open.length === 1 ? open[0] : undefined) : readEditorAsks(ctx).find(a => a.n === request);
  if (ask === undefined) {
    throw new TpmError(request === undefined
      ? `答えていない相談が ${String(open.length)} つあります。--request <番号> で名指してください（${open.map(a => `#${a.n} ${firstLine(a.text)}`).join('／') || '無し'}）。送っていません`
      : `相談 #${request} がありません。送っていません`);
  }
  if (ask.answered !== undefined) throw new TpmError(`相談 #${ask.n} には、もう答えています（${ask.answered}）。送っていません`);
  const self = await sender(ctx);
  const asker = readRole(ctx, ask.from);
  if (asker === undefined) throw new TpmError(`相談 #${ask.n} を送った ${ask.from} が名簿にいません。送っていません`);
  const sent = await toPeer(ctx, self, asker, 'editor-answer', `${body}\n（相談 #${ask.n} への答え）`, ask.id);
  ctx.state.append(DESK, { kind: 'answer', n: ask.n, id: sent.id, at: ctx.now().toISOString() } satisfies DeskEvent);
  return [sent.note, `答えた: 相談 #${ask.n}`];
}

/** 答えていない相談の行（Managing Editor の名乗りに出す）。 */
export const openEditorAskLines = (ctx: Pick<Context, 'state'>): string[] =>
  readEditorAsks(ctx).filter(a => a.answered === undefined).map(a => `相談 #${a.n}（${a.from}・${a.at}）${firstLine(a.text)}`);
