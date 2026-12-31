import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { ANONYMOUS_CONFIG, DOCKER_TIMEOUT_MS, imageDigest, parseImageRef, tagDigest } from '../src/commands/image.ts';
import type { Exec, ExecOptions, ExecResult } from '../src/exec.ts';
import { TpmError } from '../src/skill-sets.ts';

const D1 = `sha256:${'1'.repeat(64)}`;
const D2 = `sha256:${'2'.repeat(64)}`;
const AMD = `sha256:${'a'.repeat(64)}`;
const ARM = `sha256:${'b'.repeat(64)}`;

/** docker manifest inspect --verbose が manifest 1 つに出す形。 */
const single = (digest: string): string => JSON.stringify({
  Ref: 'x',
  Descriptor: { mediaType: 'application/vnd.oci.image.manifest.v1+json', digest, size: 900, platform: { architecture: 'arm64', os: 'linux' } },
  OCIManifest: { config: { size: 1024 }, layers: [{ size: 1024 * 1024 }, { size: 1024 * 1024 }] },
});
const singlePlain = JSON.stringify({ schemaVersion: 2, mediaType: 'application/vnd.oci.image.manifest.v1+json', layers: [] });
const index = (arm: string): string => JSON.stringify({
  schemaVersion: 2,
  mediaType: 'application/vnd.oci.image.index.v1+json',
  manifests: [
    { digest: AMD, platform: { os: 'linux', architecture: 'amd64' } },
    { digest: arm, platform: { os: 'linux', architecture: 'arm', variant: 'v7' } },
    { digest: `sha256:${'c'.repeat(64)}`, platform: { os: 'unknown', architecture: 'unknown' } },
  ],
}, null, 3);

interface Call { args: string[], options?: ExecOptions, config?: string }

/** 参照（docker の最後の引数）と --verbose の有無で、返す物を決める偽の docker。 */
function fakeDocker(answers: Record<string, ExecResult>): { exec: Exec, calls: Call[] } {
  const calls: Call[] = [];
  const exec: Exec = (cmd, args, options) => {
    expect(cmd).toBe('docker');
    // docker に渡した設定の folder の config.json を、打った時に読んでおく（後で消える）。
    const dir = args[0] === '--config' ? args[1] : undefined;
    const config = dir === undefined ? undefined : readFileSync(join(dir, 'config.json'), 'utf8');
    calls.push({ args, ...(options === undefined ? {} : { options }), ...(config === undefined ? {} : { config }) });
    const target = args[args.length - 1] ?? '';
    const key = args.includes('--verbose') ? `v ${target}` : target;
    return answers[key] ?? { status: 1, stdout: '', stderr: `偽の docker が知らない: ${key}` };
  };
  return { exec, calls };
}
const ok = (stdout: string): ExecResult => ({ status: 0, stdout, stderr: '' });
const fail = (stderr: string, status = 1): ExecResult => ({ status, stdout: '', stderr });

describe('parseImageRef', () => {
  test('tag・digest・両方を分ける。port の : は tag にしない', () => {
    expect(parseImageRef('ghcr.io/o/x:v1.2.3')).toEqual({ repo: 'ghcr.io/o/x', tag: 'v1.2.3' });
    expect(parseImageRef(`nats@${D1}`)).toEqual({ repo: 'nats', digest: D1 });
    expect(parseImageRef(`ghcr.io/o/x:v1@${D1}`)).toEqual({ repo: 'ghcr.io/o/x', tag: 'v1', digest: D1 });
    expect(parseImageRef('reg.example:5000/o/x:v1')).toEqual({ repo: 'reg.example:5000/o/x', tag: 'v1' });
  });
  test('tag も digest も無い・digest の形が違う・@ が 2 つ・空の tag は止める', () => {
    expect(() => parseImageRef('nats')).toThrow(TpmError);
    expect(() => parseImageRef('reg.example:5000/o/x')).toThrow(/tag か digest/);
    expect(() => parseImageRef('nats:1@sha256:abc')).toThrow(/digest の形/);
    expect(() => parseImageRef(`nats:1@${D1}@${D2}`)).toThrow(/@ が 2 つ/);
    expect(() => parseImageRef('nats:')).toThrow(/空/);
  });
});

describe('roster image digest', () => {
  test('manifest 1 つ: digest・platform・大きさを出す。docker には、鍵の置き場を探させない設定の一時の folder と時間の上限を渡し、後で folder を消す', () => {
    const { exec, calls } = fakeDocker({ 'ghcr.io/o/x:v1': ok(singlePlain), 'v ghcr.io/o/x:v1': ok(single(D1)) });
    const r = imageDigest('ghcr.io/o/x:v1', exec);
    expect(r.code).toBe(0);
    expect(r.lines).toEqual(['image: ghcr.io/o/x:v1（manifest 1 つ）', `digest: ${D1}`, 'platform: linux/arm64', '大きさ: 2.0 MiB（config と layer の和。圧縮した大きさ）']);
    expect(calls.map(c => c.args.slice(2))).toEqual([['manifest', 'inspect', 'ghcr.io/o/x:v1'], ['manifest', 'inspect', '--verbose', 'ghcr.io/o/x:v1']]);
    const config = calls[0]?.args[1] ?? '';
    expect(calls.every(c => c.args[0] === '--config' && c.args[1] === config && c.options?.timeout === DOCKER_TIMEOUT_MS)).toBe(true);
    expect(config).toMatch(/roster-image-/);
    expect(calls.map(c => c.config)).toEqual([ANONYMOUS_CONFIG, ANONYMOUS_CONFIG]);
    expect(JSON.parse(ANONYMOUS_CONFIG)).toEqual({ auths: { 'roster.invalid': {} } });
    expect(existsSync(config)).toBe(false);
  });

  test('manifest 1 つで digest を付けた: 一致なら 0、違えば 10 で今の digest を出す', () => {
    const answers = { 'ghcr.io/o/x:v1': ok(singlePlain), 'v ghcr.io/o/x:v1': ok(single(D1)) };
    const same = imageDigest(`ghcr.io/o/x:v1@${D1}`, fakeDocker(answers).exec);
    expect(same.code).toBe(0);
    expect(same.lines.at(-1)).toBe(`照らし: 一致（v1 は今 ${D1} を指しています）`);
    const differ = imageDigest(`ghcr.io/o/x:v1@${D2}`, fakeDocker(answers).exec);
    expect(differ.code).toBe(10);
    expect(differ.lines.at(-1)).toBe(`照らし: 違う（v1 は今 ${D1} を指しています。付けた digest は ${D2}）`);
  });

  test('index: platform ごとの digest を出し、attestation は数だけ。digest を付けなければ、照らし方を出して 0', () => {
    const { exec, calls } = fakeDocker({ 'nats:2': ok(index(ARM)) });
    const r = imageDigest('nats:2', exec);
    expect(r.code).toBe(0);
    expect(r.lines).toEqual([
      'image: nats:2（index。platform 2 つ。attestation の 1 つは出さない）',
      `  linux/amd64  ${AMD}`,
      `  linux/arm/v7  ${ARM}`,
      'index の digest: docker manifest inspect は出しません。照らす時は nats:2@sha256:<digest> の形で打ってください',
    ]);
    expect(calls).toHaveLength(1);
  });

  test('index で digest を付けた: 子の並びが同じなら 0（字の並びが違っても）、違えば 10、digest が repo に無ければ 10', () => {
    const compact = JSON.stringify(JSON.parse(index(ARM)));
    const same = imageDigest(`nats:2@${D1}`, fakeDocker({ 'nats:2': ok(index(ARM)), [`nats@${D1}`]: ok(compact) }).exec);
    expect(same.code).toBe(0);
    expect(same.lines.at(-1)).toBe(`照らし: 一致（2 の指す index の子が、${D1} の index の子と全て同じ。index の上の annotations は見ていない）`);
    const moved = imageDigest(`nats:2@${D1}`, fakeDocker({ 'nats:2': ok(index(ARM)), [`nats@${D1}`]: ok(index(`sha256:${'d'.repeat(64)}`)) }).exec);
    expect(moved.code).toBe(10);
    expect(moved.lines.at(-1)).toMatch(/^照らし: 違う（2 の指す index の子と/);
    const gone = imageDigest(`nats:2@${D1}`, fakeDocker({ 'nats:2': ok(index(ARM)), [`nats@${D1}`]: fail(`manifest unknown`) }).exec);
    expect(gone.code).toBe(10);
    expect(gone.lines.at(-1)).toBe(`照らし: 違う（${D1} は nats に在りません）`);
  });

  test('index の tag に子（platform）の digest を付けた: 照らさずに 1 で、tag の index の子に在るかを出す', () => {
    const child = imageDigest(`nats:2@${ARM}`, fakeDocker({ 'nats:2': ok(index(ARM)), [`nats@${ARM}`]: ok(singlePlain) }).exec);
    expect(child.code).toBe(1);
    expect(child.lines.at(-1)).toBe(`照らせません: ${ARM} は index でなく、manifest 1 つ（platform の子）です。2 の index の子に在ります。index と照らす時は、index の digest を付けてください`);
    const stranger = imageDigest(`nats:2@${D2}`, fakeDocker({ 'nats:2': ok(index(ARM)), [`nats@${D2}`]: ok(singlePlain) }).exec);
    expect(stranger.lines.at(-1)).toMatch(/2 の index の子には在りません/);
  });

  test('digest だけで index を読んだ: その digest を index の digest として出す', () => {
    const r = imageDigest(`nats@${D1}`, fakeDocker({ [`nats@${D1}`]: ok(index(ARM)) }).exec);
    expect(r.code).toBe(0);
    expect(r.lines.at(-1)).toBe(`index の digest: ${D1}（この digest で読んだ）`);
  });

  test('tag が無いと 30。匿名で断られた・docker が無い・時間切れ・digest の照らしで読めないは 1', () => {
    const missing = imageDigest('nats:9', fakeDocker({ 'nats:9': fail('no such manifest: docker.io/library/nats:9') }).exec);
    expect(missing.code).toBe(30);
    expect(missing.lines[0]).toMatch(/^無い: nats:9 は registry に在りません/);
    const denied = imageDigest('ghcr.io/o/secret:v1', fakeDocker({ 'ghcr.io/o/secret:v1': fail('Get "https://ghcr.io/v2/o/secret/manifests/v1": denied') }).exec);
    expect(denied.code).toBe(1);
    expect(denied.lines[1]).toMatch(/^匿名では読めません/);
    const noDocker = imageDigest('nats:2', fakeDocker({ 'nats:2': fail('spawnSync docker ENOENT', 127) }).exec);
    expect(noDocker.code).toBe(1);
    expect(noDocker.lines[1]).toMatch(/^docker を起こせません/);
    const slow = imageDigest('nats:2', fakeDocker({ 'nats:2': { status: 124, stdout: '', stderr: '', timedOut: true } }).exec);
    expect(slow.code).toBe(1);
    expect(slow.lines[1]).toMatch(/秒で終わりませんでした/);
    const net = imageDigest(`nats:2@${D1}`, fakeDocker({ 'nats:2': ok(index(ARM)), [`nats@${D1}`]: fail('dial tcp: i/o timeout') }).exec);
    expect(net.code).toBe(1);
    expect(net.lines.at(-1)).toMatch(/manifest inspect が 1 で終わりました/);
  });

  test('registry が manifest を知らないと答えた字でない「not found」（proxy の 404 など）は、無い（30）でなく読めない（1）', () => {
    const proxy = imageDigest('nats:2', fakeDocker({ 'nats:2': fail('error parsing HTTP 404 response body: 404 page not found') }).exec);
    expect(proxy.code).toBe(1);
    const hub = imageDigest('nats:9', fakeDocker({ 'nats:9': fail('manifest for docker.io/library/nats:9 not found: manifest unknown') }).exec);
    expect(hub.code).toBe(30);
  });

  test('env に DOCKER_AUTH_CONFIG が立っていたら、docker を打たずに 1。空なら打つ', () => {
    const { exec, calls } = fakeDocker({ 'nats:2': ok(singlePlain), 'v nats:2': ok(single(D1)) });
    const r = imageDigest('nats:2', exec, { DOCKER_AUTH_CONFIG: '{"auths":{}}' });
    expect(r.code).toBe(1);
    expect(r.lines[0]).toMatch(/DOCKER_AUTH_CONFIG が立っています/);
    expect(calls).toEqual([]);
    expect(imageDigest('nats:2', exec, { DOCKER_AUTH_CONFIG: '' }).code).toBe(0);
  });

  test('manifest が JSON でない・verbose から digest を読めない時は 1', () => {
    expect(imageDigest('nats:2', fakeDocker({ 'nats:2': ok('not json') }).exec).code).toBe(1);
    expect(imageDigest('nats:2', fakeDocker({ 'nats:2': ok(singlePlain), 'v nats:2': ok('{"Descriptor":{}}') }).exec).code).toBe(1);
  });
});

describe('tagDigest（setup の段 9 の 1 行。t-vrwz）', () => {
  test('manifest 1 つなら digest を返す。打つのは imageDigest と同じ匿名の docker', () => {
    const { exec, calls } = fakeDocker({ 'ghcr.io/o/x:v1': ok(singlePlain), 'v ghcr.io/o/x:v1': ok(single(D1)) });
    expect(tagDigest('ghcr.io/o/x', 'v1', exec, {})).toEqual({ kind: 'ok', digest: D1 });
    expect(calls.every(c => c.args[0] === '--config' && c.config === ANONYMOUS_CONFIG)).toBe(true);
  });

  test('index・無い・読めない・DOCKER_AUTH_CONFIG を分ける', () => {
    expect(tagDigest('nats', '2', fakeDocker({ 'nats:2': ok(index(ARM)) }).exec, {})).toEqual({ kind: 'index' });
    expect(tagDigest('ghcr.io/o/x', 'v9', fakeDocker({ 'ghcr.io/o/x:v9': fail('manifest unknown') }).exec, {}).kind).toBe('missing');
    expect(tagDigest('ghcr.io/o/x', 'v1', fakeDocker({ 'ghcr.io/o/x:v1': fail('denied') }).exec, {}).kind).toBe('unreadable');
    const { exec, calls } = fakeDocker({});
    expect(tagDigest('ghcr.io/o/x', 'v1', exec, { DOCKER_AUTH_CONFIG: '{}' }).kind).toBe('unreadable');
    expect(calls).toEqual([]);
  });
});
