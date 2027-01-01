// roster image digest <ref>: 公開の image の digest・tag を registry から読む（監査 4 の R27 (b)。t-3zmn）。
// registry（ghcr.io・ECR Public・Docker Hub）は、公開の image でも匿名の pull の token を Authorization に付けないと manifest を返さない。
// その curl は HUMAN の設定の hook（curl-loopback-only）が止めるので、HUMAN が【decided】で名指した
// docker manifest inspect で読む。docker には毎回作る設定の folder（--config）を渡し、keychain の鍵や login を使わせない
// （docker が取るのは匿名の pull の token だけ。私有の image は読めずに断る）。読むだけで、pull も push もしない。
// docker は roster の env を受け継ぎ、env の DOCKER_AUTH_CONFIG の鍵は --config の設定を回りうるので、それが立っていたら打たずに断る。
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Exec, ExecResult } from '../exec.ts';
import { TpmError } from '../skill-sets.ts';

/** docker 1 回を待つ上限（ミリ秒）。 */
export const DOCKER_TIMEOUT_MS = 60_000;

/**
 * docker に渡す設定。鍵の書き込み（auths・credsStore・credHelpers）が全て空だと、docker は OS の既定の鍵の置き場
 * （macOS なら docker-credential-osxkeychain）を探して使う（2026-12-20 t-3zmn で、偽の helper を置いて確かめた。台帳 #1641）。
 * どこにも無い名（.invalid）の host を 1 つだけ auths に書いて探させず、registry にはどれも鍵が無い＝匿名にする。
 */
export const ANONYMOUS_CONFIG = '{"auths":{"roster.invalid":{}}}\n';

/** 終了コード: 0 読めた（digest を付けたなら一致）・10 付けた digest と違う（tag と digest を両方付けて、その digest が repo に無い時も）・30 tag（digest だけなら digest）が registry に無い・1 読めない（index の tag に子の digest を付けた時・env に DOCKER_AUTH_CONFIG が立っている時も）。 */
export const IMAGE_EXIT = { ok: 0, differ: 10, missing: 30, unreadable: 1 } as const;

/** 結果の行と終了コード。 */
export interface ImageResult {
  lines: string[]
  code: number
}

/** 分けた参照。 */
export interface ImageRef {
  /** tag と digest を除いた名（`ghcr.io/o/x`・`nats`）。 */
  repo: string
  tag?: string
  /** `sha256:` の付いた digest。 */
  digest?: string
}

const DIGEST = /^sha256:[0-9a-f]{64}$/;

/** `<image>:<tag>`・`<image>@sha256:…`・`<image>:<tag>@sha256:…` を分ける。tag も digest も無ければ止める（latest を黙って読まない）。 */
export function parseImageRef(text: string): ImageRef {
  const [name = '', digest, ...rest] = text.split('@');
  if (rest.length > 0) throw new TpmError(`参照に @ が 2 つ以上あります: ${text}`);
  if (digest !== undefined && !DIGEST.test(digest)) throw new TpmError(`digest の形が違います（sha256: と 16 進の 64 字）: ${digest}`);
  // tag は、最後の / より後の : の後ろ（ghcr.io:443/o/x の : は port）。
  const slash = name.lastIndexOf('/');
  const colon = name.lastIndexOf(':');
  const tag = colon > slash ? name.slice(colon + 1) : undefined;
  const repo = tag === undefined ? name : name.slice(0, colon);
  if (repo === '' || tag === '') throw new TpmError(`image の名か tag が空です: ${text}`);
  if (tag === undefined && digest === undefined) throw new TpmError(`tag か digest を付けてください（<image>:<tag>・<image>@sha256:…・<image>:<tag>@sha256:…）: ${text}`);
  return { repo, ...(tag === undefined ? {} : { tag }), ...(digest === undefined ? {} : { digest }) };
}

/** docker が読めなかった訳。missing は registry がその manifest を知らないと答えた時。 */
type Failure = { kind: 'missing' | 'unreadable', why: string };

/** docker の失敗を分ける。 */
function failureOf(r: ExecResult): Failure {
  const err = r.stderr.trim();
  if (r.timedOut === true) return { kind: 'unreadable', why: `docker が ${DOCKER_TIMEOUT_MS / 1000} 秒で終わりませんでした（registry に届かない？）` };
  if (r.status === 127) return { kind: 'unreadable', why: `docker を起こせません（docker の CLI が要ります。daemon は要りません）: ${err}` };
  // docker と registry が「manifest を知らない」と答えた字だけ（proxy の「404 page not found」などは、無いでなく読めない）。
  if (/manifest unknown|no such manifest|manifest for \S+ not found/i.test(err)) return { kind: 'missing', why: err };
  if (/denied|unauthorized|authentication required/i.test(err)) return { kind: 'unreadable', why: `匿名では読めません（私有の image か、名が違う。鍵を付けては読まない）: ${err}` };
  return { kind: 'unreadable', why: `docker manifest inspect が ${r.status} で終わりました: ${err}` };
}

/** 1 つの platform の manifest（docker manifest inspect --verbose が出す形）。 */
interface Verbose {
  Descriptor?: { digest?: string, platform?: Platform }
  SchemaV2Manifest?: Layers
  OCIManifest?: Layers
}
interface Platform { 'os'?: string, 'architecture'?: string, 'variant'?: string, 'os.version'?: string }
interface Layers { config?: { size?: number }, layers?: { size?: number }[] }
/** index（manifest の一覧）の形。 */
interface Child { digest?: string, mediaType?: string, size?: number, platform?: Platform }
interface Index { manifests?: Child[] }

/** index の子を比べる形（digest・mediaType・大きさ・platform）。docker は -v 無しの index を子から組み直して出すので、字の丸ごとでなく子の並びで比べる。 */
const childrenKey = (manifests: Child[]): string => JSON.stringify(manifests.map(m => [m.digest, m.mediaType, m.size, m.platform?.os, m.platform?.architecture, m.platform?.variant, m.platform?.['os.version']]));

const platformOf = (p: Platform | undefined): string => [p?.os, p?.architecture, p?.variant].filter(s => s !== undefined && s !== '').join('/') || '（platform 無し）';

/** 大きさを読みやすく（圧縮した layer の和。1024 で割る）。 */
function sizeOf(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MiB`;
}

/** registry の index に混じる、platform が unknown の物（build の attestation）。 */
const isAttestation = (p: Platform | undefined): boolean => p?.os === 'unknown' && p.architecture === 'unknown';

/**
 * 参照の digest を registry から読む。digest を付けたら、tag が今その digest を指しているかを照らす。
 * manifest が 1 つなら digest を比べる（docker が registry の字から求めた digest）。index（multi-arch）の digest は
 * docker manifest inspect が出さないので、tag と digest でそれぞれ読んだ index の子の並びが同じかで照らす。
 * 照らせるのは「子が全て同じ」までで、index の上の annotations などは見ない（digest で読んだ側は docker が registry の値と照らす）。
 */
export function imageDigest(text: string, exec: Exec, env: NodeJS.ProcessEnv = process.env): ImageResult {
  const ref = parseImageRef(text);
  if ((env.DOCKER_AUTH_CONFIG ?? '') !== '') return { code: IMAGE_EXIT.unreadable, lines: ['読めません: env に DOCKER_AUTH_CONFIG が立っています（docker がその鍵を registry に送りうるので、打ちません）', 'その変数を外した shell で打ち直してください'] };
  const byTag = ref.tag === undefined ? undefined : `${ref.repo}:${ref.tag}`;
  const byDigest = ref.digest === undefined ? undefined : `${ref.repo}@${ref.digest}`;
  // 先に読む物: tag があれば tag（照らすのは tag の今の値）、無ければ digest。
  const first = byTag ?? byDigest ?? '';
  return withAnonymousDocker(exec, (inspect) => {
    const failed = (target: string, r: ExecResult): ImageResult => {
      const f = failureOf(r);
      if (f.kind === 'missing') return { code: IMAGE_EXIT.missing, lines: [`無い: ${target} は registry に在りません（${f.why}）`] };
      return { code: IMAGE_EXIT.unreadable, lines: [`読めません: ${target}`, f.why] };
    };
    const plain = inspect(first, false);
    if (plain.status !== 0) return failed(first, plain);
    const parsed = parseJson<Index & { mediaType?: string }>(plain.stdout);
    if (parsed === undefined) return { code: IMAGE_EXIT.unreadable, lines: [`読めません: ${first} の manifest が JSON でありません`] };

    if (Array.isArray(parsed.manifests)) {
      const entries = parsed.manifests.filter(m => !isAttestation(m.platform));
      const skipped = parsed.manifests.length - entries.length;
      const lines = [
        `image: ${first}（index。platform ${entries.length} つ${skipped > 0 ? `。attestation の ${skipped} つは出さない` : ''}）`,
        ...entries.map(m => `  ${platformOf(m.platform)}  ${m.digest ?? '（digest 無し）'}`),
      ];
      if (byTag === undefined) return { code: IMAGE_EXIT.ok, lines: [...lines, `index の digest: ${ref.digest}（この digest で読んだ）`] };
      if (byDigest === undefined) return { code: IMAGE_EXIT.ok, lines: [...lines, `index の digest: docker manifest inspect は出しません。照らす時は ${ref.repo}:${ref.tag}@sha256:<digest> の形で打ってください`] };
      const other = inspect(byDigest, false);
      if (other.status !== 0) {
        const f = failureOf(other);
        if (f.kind === 'unreadable') return { code: IMAGE_EXIT.unreadable, lines: [...lines, `読めません: ${byDigest}`, f.why] };
        return { code: IMAGE_EXIT.differ, lines: [...lines, `照らし: 違う（${ref.digest} は ${ref.repo} に在りません）`] };
      }
      const theirs = parseJson<Index>(other.stdout);
      if (theirs === undefined) return { code: IMAGE_EXIT.unreadable, lines: [...lines, `読めません: ${byDigest} の manifest が JSON でありません`] };
      if (!Array.isArray(theirs.manifests)) {
        const inIndex = parsed.manifests.some(m => m.digest === ref.digest);
        return { code: IMAGE_EXIT.unreadable, lines: [...lines, `照らせません: ${ref.digest} は index でなく、manifest 1 つ（platform の子）です。${inIndex ? `${ref.tag} の index の子に在ります` : `${ref.tag} の index の子には在りません`}。index と照らす時は、index の digest を付けてください`] };
      }
      if (childrenKey(theirs.manifests) === childrenKey(parsed.manifests)) return { code: IMAGE_EXIT.ok, lines: [...lines, `照らし: 一致（${ref.tag} の指す index の子が、${ref.digest} の index の子と全て同じ。index の上の annotations は見ていない）`] };
      return { code: IMAGE_EXIT.differ, lines: [...lines, `照らし: 違う（${ref.tag} の指す index の子と、${ref.digest} の index の子が違います。tag が打ち直されたか、digest が別の物）`] };
    }

    const detail = inspect(first, true);
    if (detail.status !== 0) return failed(first, detail);
    const v = parseJson<Verbose>(detail.stdout);
    const digest = v?.Descriptor?.digest;
    if (v === undefined || digest === undefined || !DIGEST.test(digest)) return { code: IMAGE_EXIT.unreadable, lines: [`読めません: ${first} の manifest から digest を読めません`] };
    const body = v.OCIManifest ?? v.SchemaV2Manifest;
    const bytes = body === undefined ? undefined : (body.config?.size ?? 0) + (body.layers ?? []).reduce((sum, l) => sum + (l.size ?? 0), 0);
    const lines = [
      `image: ${first}（manifest 1 つ）`,
      `digest: ${digest}`,
      `platform: ${platformOf(v.Descriptor?.platform)}`,
      ...(bytes === undefined ? [] : [`大きさ: ${sizeOf(bytes)}（config と layer の和。圧縮した大きさ）`]),
    ];
    if (byTag === undefined || ref.digest === undefined) return { code: IMAGE_EXIT.ok, lines };
    if (digest === ref.digest) return { code: IMAGE_EXIT.ok, lines: [...lines, `照らし: 一致（${ref.tag} は今 ${ref.digest} を指しています）`] };
    return { code: IMAGE_EXIT.differ, lines: [...lines, `照らし: 違う（${ref.tag} は今 ${digest} を指しています。付けた digest は ${ref.digest}）`] };
  });
}

/** docker manifest inspect を 1 回打つ手（verbose なら --verbose）。 */
type Inspect = (target: string, verbose: boolean) => ExecResult;

/** 毎回作る匿名の設定の folder で docker manifest inspect を打てるようにし、終わったら folder を消す（keychain の鍵や login を使わせない）。 */
function withAnonymousDocker<T>(exec: Exec, body: (inspect: Inspect) => T): T {
  const config = mkdtempSync(join(tmpdir(), 'roster-image-'));
  try {
    writeFileSync(join(config, 'config.json'), ANONYMOUS_CONFIG, { mode: 0o600 });
    return body((target, verbose) => exec('docker', ['--config', config, 'manifest', 'inspect', ...(verbose ? ['--verbose'] : []), target], { timeout: DOCKER_TIMEOUT_MS }));
  }
  finally {
    rmSync(config, { recursive: true, force: true });
  }
}

/** tag の digest を読んだ結び（roster setup --check の段 9 の 1 行が使う。t-vrwz）。 */
export type TagDigest =
  | { kind: 'ok', digest: string }
  /** index（multi-arch）は、docker manifest inspect が index の digest を出さないので読めない。 */
  | { kind: 'index' }
  | { kind: 'missing' | 'unreadable', why: string };

/** `<repo>:<tag>` が今指す digest を registry から読む（読むだけ。imageDigest と同じ匿名の docker）。manifest が 1 つの時だけ digest を返す。 */
export function tagDigest(repo: string, tag: string, exec: Exec, env: NodeJS.ProcessEnv = process.env): TagDigest {
  if ((env.DOCKER_AUTH_CONFIG ?? '') !== '') return { kind: 'unreadable', why: 'env に DOCKER_AUTH_CONFIG が立っている（docker がその鍵を registry に送りうるので、打たない）' };
  const target = `${repo}:${tag}`;
  return withAnonymousDocker(exec, (inspect): TagDigest => {
    const plain = inspect(target, false);
    if (plain.status !== 0) return failureOf(plain);
    const parsed = parseJson<Index>(plain.stdout);
    if (parsed === undefined) return { kind: 'unreadable', why: `${target} の manifest が JSON でない` };
    if (Array.isArray(parsed.manifests)) return { kind: 'index' };
    const detail = inspect(target, true);
    if (detail.status !== 0) return failureOf(detail);
    const digest = parseJson<Verbose>(detail.stdout)?.Descriptor?.digest;
    return digest !== undefined && DIGEST.test(digest) ? { kind: 'ok', digest } : { kind: 'unreadable', why: `${target} の manifest から digest を読めない` };
  });
}

function parseJson<T>(text: string): T | undefined {
  try {
    const v: unknown = JSON.parse(text);
    return typeof v === 'object' && v !== null ? v as T : undefined;
  }
  catch {
    return undefined;
  }
}
