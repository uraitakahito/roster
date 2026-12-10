// four-keys（開発の Four Keys を数えるサーバー）に、手元で動き始めた container の image を送る（AI-55 の段 9・10）。
// roster infra run と roster setup が container を起こした後に、「どの image が・いつ動き始めたか」を PutDeployment で送る。
// 送れなければ state の four-keys-outbox/ に 1 件 1 file で溜め、次に送る時に先に送る。送りは命令を止めない（上限 2 秒・終了コードは替えない）。
// four-keys の URL は設定の four-keys の欄（無ければ何も送らない）。$ROSTER_FOUR_KEYS_URL が勝つ。
import type { HttpHandler } from '@smithy/core/protocols';
import type * as FourKeys from '../gen/four-keys-client/dist-types/index.js';
import { askingJapanese, clientConfig, fourKeysApi, sendOnce, withoutAwsMiddleware } from './clients.ts';
import type { Context } from './context.ts';
import { envOf } from './env.ts';
import { TpmError } from './skill-sets.ts';

/** 送る 1 回の全部の上限のミリ秒。命令を止めないため短くする（plan-2 の段 9）。 */
export const FOUR_KEYS_TIMEOUT_MS = 2000;

/** 溜めの folder（state の中。1 件 1 file）。 */
export const OUTBOX = 'four-keys-outbox';

/** 送る 1 件（PutDeployment の欄）。 */
export interface Started {
  /** デプロイの id（`roster:<記録の時刻>:<環境>`）。2 度送っても four-keys が 1 件にする。 */
  id: string
  imageRef: string
  /** 動き始めた時（infra.jsonl に書いた at と同じ）。 */
  startedAt: string
}

/** 送った結果。 */
export type Outcome = 'sent' | 'queued' | 'refused' | 'off';

/** four-keys の URL（無ければ送らない）。 */
export function fourKeysUrl(ctx: Pick<Context, 'env' | 'config'>): string | undefined {
  const url = envOf(ctx.env, 'FOUR_KEYS_URL') || ctx.config.fourKeys;
  return url === undefined || url === '' ? undefined : url.replace(/\/+$/, '');
}

/** 生成した four-keys の client を作る（作る所は、ここだけ。試験は ctx.clients で差し替える）。 */
export function fourKeysClient(url: string, requestHandler?: HttpHandler): FourKeys.FourKeysClient {
  const { FourKeysClient } = fourKeysApi();
  return askingJapanese(withoutAwsMiddleware(new FourKeysClient(clientConfig(url, FOUR_KEYS_TIMEOUT_MS, requestHandler))));
}

/** ghcr の image（`ghcr.io/<owner>/<名>` に `:<tag>` か `@sha256:<64 字>` が付く物）。 */
const GHCR_IMAGE = /^ghcr\.io\/[A-Za-z0-9._-]+\/[A-Za-z0-9._/-]+(?::[A-Za-z0-9._-]+)?(?:@sha256:[0-9a-f]{64})?$/;

/**
 * 送る container の起こし: `container run` で、`-d`（`--detach`）が在り `--rm` が無く、ghcr の image（tag か digest の付いた物）を起こす物。
 * 一度きりの run（`--rm`）と、ghcr でない image（nats・rust など）は送らない。送るなら image の参照を返す。
 */
export function startedImage(argv: readonly string[]): string | undefined {
  if (argv[0] !== 'container' || argv[1] !== 'run') return undefined;
  const rest = argv.slice(2);
  if (rest.includes('--rm')) return undefined;
  if (!rest.some(a => a === '-d' || a === '--detach')) return undefined;
  // tag か digest は、名の最後の / より後ろにある（`ghcr.io/o/n:v1.0.0`・`…@sha256:…`）。
  return rest.find(a => GHCR_IMAGE.test(a) && /[:@]/.test(a.slice(a.lastIndexOf('/'))));
}

/** デプロイの id。infra.jsonl に書く at（1 度だけ作る）と環境から作る（段 10 の backfill も同じ関数で作り、同じ起こしは 1 件になる）。 */
export function deploymentId(at: string, env: string): string {
  return `roster:${at}:${env}`;
}

/** 溜めの file の名（id の字のうち file の名に使えない物を _ にする）。 */
const outboxName = (id: string): string => `${OUTBOX}/${id.replaceAll(/[^A-Za-z0-9._-]/g, '_')}.jsonc`;

/** 1 件を送る（送り直さない）。sent・down（応えない・混んでいる）・refused（断った。送り直しても通らない）。 */
async function sendOne(ctx: Pick<Context, 'clients'>, url: string, s: Started): Promise<'sent' | 'down' | { refused: string }> {
  const sent = await sendOnce(
    () => ctx.clients.fourKeys(url),
    (client, options) => client.send(new (fourKeysApi().PutDeploymentCommand)({ id: s.id, imageRef: s.imageRef, startedAt: new Date(s.startedAt), source: 'roster' }), options),
    { server: 'four-keys', wait: FOUR_KEYS_TIMEOUT_MS, outdated: 'four-keys が PutDeployment を持たない（four-keys の版が古い）' },
  );
  if (sent.kind === 'ok') return 'sent';
  if (sent.kind === 'down' || sent.code === 503) return 'down';
  return { refused: `${sent.code} ${sent.message}` };
}

/**
 * 溜めを先に送り、続けて s（あれば）を送る。最初に応えなかった所でやめ、残りと s を溜める（命令は止めない）。
 * 断られた物（repo が無い 404・中身の違う 409 など）は溜めから外し、four-keys-refused.jsonl に残す。
 * 返すのは s の結果（s が無ければ溜めの結果の 'sent' か 'queued'）と、人に見せる 1 行（無ければ空）。
 */
export async function sendStarted(ctx: Pick<Context, 'env' | 'config' | 'state' | 'clients' | 'now'>, s?: Started): Promise<{ outcome: Outcome, note?: string }> {
  // 送りの道のどんな誤り（client を作れない・state の file の誤り）も投げない。投げると、container はもう起きているのに
  // 命令が誤りで終わり、メンバーが起こしが落ちたと読むため（review-17 の指摘 1）。
  try {
    return await deliver(ctx, s);
  }
  catch (e) {
    const reason = e instanceof Error ? e.message : String(e);
    if (s === undefined) return { outcome: 'queued', note: `four-keys への送りで誤り（${reason}）。溜めは残した` };
    try {
      ctx.state.create(outboxName(s.id), s);
      return { outcome: 'queued', note: `four-keys への送りで誤り（${reason}）。溜めて、次に送る` };
    }
    catch {
      return { outcome: 'refused', note: `four-keys への送りで誤り（${reason}）。溜められなかった（roster four-keys backfill で送り直せる）` };
    }
  }
}

/** sendStarted の中身（誤りは投げうる。sendStarted が受ける）。 */
async function deliver(ctx: Pick<Context, 'env' | 'config' | 'state' | 'clients' | 'now'>, s?: Started): Promise<{ outcome: Outcome, note?: string }> {
  const url = fourKeysUrl(ctx);
  if (url === undefined) return { outcome: 'off' };
  const refuse = (item: Partial<Started>, reason: string): void => {
    ctx.state.append('four-keys-refused.jsonl', { at: ctx.now().toISOString(), ...item, reason });
  };
  // 1. 溜めを、動き始めた順に送る。応えなかった所でやめる（残りは溜めたまま）。読めない溜めの file は、その 1 件だけを外す。
  const pending: { name: string, item: Started }[] = [];
  for (const base of ctx.state.list(OUTBOX)) {
    const name = `${OUTBOX}/${base}.jsonc`;
    let item: Started | undefined;
    try {
      item = ctx.state.read<Started>(name);
    }
    catch (e) {
      refuse({ id: base }, `溜めの file を読めない（${e instanceof Error ? e.message : String(e)}）`);
      ctx.state.remove(name);
      continue;
    }
    if (item === undefined) continue;
    // 形の合わない file（手で書いた・前の版の形）も、その 1 件だけを外す（送る時に毎回落ちないように。review-18 の提案）。
    if (typeof item.id !== 'string' || typeof item.imageRef !== 'string' || typeof item.startedAt !== 'string') {
      refuse({ id: base }, '溜めの file の形が違う（id・imageRef・startedAt の字が要る）');
      ctx.state.remove(name);
      continue;
    }
    pending.push({ name, item });
  }
  pending.sort((a, b) => a.item.startedAt.localeCompare(b.item.startedAt));
  let down = false;
  for (const p of pending) {
    const r = await sendOne(ctx, url, p.item);
    if (r === 'down') {
      down = true;
      break;
    }
    if (r !== 'sent') refuse(p.item, r.refused);
    ctx.state.remove(p.name);
  }
  if (s === undefined) return { outcome: down ? 'queued' : 'sent' };
  // 2. 新しい 1 件。溜めが送り切れていなければ、送らずに溜める（順を保つ）。
  const r = down ? 'down' : await sendOne(ctx, url, s);
  if (r === 'sent') return { outcome: 'sent' };
  if (r === 'down') {
    ctx.state.create(outboxName(s.id), s);
    return { outcome: 'queued', note: `four-keys に起こし直しを送れなかった（${url} が応えない）。溜めて、次に送る` };
  }
  refuse(s, r.refused);
  return { outcome: 'refused', note: `four-keys が起こし直しを受けなかった（${r.refused}）。four-keys-refused.jsonl に残した` };
}

/**
 * 起こしの記録 1 行（infra.jsonl の形）から、送る 1 件を作る（送らない起こしなら undefined）。
 * at は infra.jsonl に書いた時刻（生きた送りと backfill で同じ id になる）。
 */
export function startedOf(entry: { at: string, env: string, command: readonly string[], status: number }): Started | undefined {
  if (entry.status !== 0) return undefined;
  const imageRef = startedImage(entry.command);
  return imageRef === undefined ? undefined : { id: deploymentId(entry.at, entry.env), imageRef, startedAt: entry.at };
}

/** infra.jsonl の 1 行（infra run と setup が書く）。command は前の版で字のこともある。 */
interface InfraLine {
  at: string
  env: string
  command: readonly string[] | string
  status: number
}

/**
 * 過去の起こし直しを送る（`roster four-keys backfill`。段 10）。infra.jsonl の行を、生きた送りと同じ絞り（startedOf）と同じ id で送るので、
 * 生きた送りの後に打っても、2 度打っても 1 件。溜めには入れず、four-keys が応えなくなった所で止まる（送った所までは残る。起こしてから打ち直す）。
 * 断られた物（repo を足していない 404 など）は数えて続け、four-keys-refused.jsonl に残す。dryRun は送らずに並べる。
 */
export async function backfill(ctx: Pick<Context, 'env' | 'config' | 'state' | 'clients' | 'now'>, options: { dryRun?: boolean } = {}): Promise<{ lines: string[], status: number }> {
  const url = fourKeysUrl(ctx);
  if (url === undefined) throw new TpmError('four-keys の URL がありません（project の folder の設定の four-keys か $ROSTER_FOUR_KEYS_URL）');
  const items = ctx.state.lines<InfraLine>('infra.jsonl')
    .map(l => startedOf({ ...l, command: typeof l.command === 'string' ? l.command.split(/\s+/) : l.command }))
    .filter((s): s is Started => s !== undefined);
  if (options.dryRun === true) return { lines: [...items.map(s => `${s.startedAt}  ${s.id}  ${s.imageRef}`), `送る物 ${items.length} 件（送っていない）`], status: 0 };
  let sent = 0;
  let refused = 0;
  for (const s of items) {
    const r = await sendOne(ctx, url, s);
    if (r === 'sent') sent += 1;
    else if (r === 'down') {
      return { lines: [`four-keys（${url}）が応えない。${items.length} 件のうち ${sent} 件を送り、${refused} 件を断られた所で止めた。起こしてから打ち直す（送った物は同じ id で 1 件のまま）`], status: 1 };
    }
    else {
      refused += 1;
      ctx.state.append('four-keys-refused.jsonl', { at: ctx.now().toISOString(), ...s, reason: r.refused });
    }
  }
  return { lines: [`送った ${sent} 件・断られた ${refused} 件（four-keys-refused.jsonl）・infra.jsonl の起こし ${items.length} 件`], status: 0 };
}
