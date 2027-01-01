// 外の container の image のバージョンと digest。repo の一番上のバージョンの file（`.castlist-version`・`.nats-version`・`.artifact-shelf-version`・`.message-records-version`・`.lightboard-version`・`.local-issues-version`・`.heptascope-version`・`.glossary-view-version`）が、ただ 1 つの在り処。
// 形は `v<バージョン>@sha256:<digest>`。起こす 1 行は、tag と digest を並べた参照（`<image>:<tag>@sha256:…`）で書く: digest の確かめが起こす手そのものになり、バージョンは目で読める。
// Apple Container は、この参照で pull・run し、digest が合わなければ取りに行って落ちる（2026-12-03 t-85wv で、roster を動かす環境の 1.7.1 で確かめた）。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TpmError } from './skill-sets.ts';

/** バージョンの file の中身。 */
export interface Pinned {
  /** 頭に v の付いたバージョン（`v2.2.2`）。 */
  version: string
  /** `sha256:` の付いた digest。 */
  digest: string
}

/** バージョンの file の名（`.<名>-version`）を持つ image。 */
export type PinnedName = 'castlist' | 'artifact-shelf' | 'message-records' | 'lightboard' | 'local-issues' | 'nats' | 'heptascope' | 'glossary-view';

const FORM = /^(v[0-9][0-9A-Za-z.+-]*)@(sha256:[0-9a-f]{64})$/;

/** root（roster の repo）のバージョンの file を読む。形が違えば止める（違う image を起こさない）。 */
export function readPinned(root: string, name: PinnedName): Pinned {
  const file = join(root, `.${name}-version`);
  const text = readFileSync(file, 'utf8').trim();
  const m = FORM.exec(text);
  if (m === null) throw new TpmError(`${file} の形が違います（v<バージョン>@sha256:<digest> の 1 行）: ${text}`);
  return { version: m[1] ?? '', digest: m[2] ?? '' };
}

/** image の名（tag の前）。nats は Docker Hub の公式の image で、tag に v が付かない。 */
const REPOS: Record<PinnedName, string> = {
  'castlist': 'ghcr.io/uraitakahito/castlist',
  'artifact-shelf': 'ghcr.io/uraitakahito/artifact-shelf',
  'message-records': 'ghcr.io/uraitakahito/message-records',
  'lightboard': 'ghcr.io/uraitakahito/lightboard',
  // ローカルの課題（setup の段 8 が作る。local-27）。
  'local-issues': 'ghcr.io/uraitakahito/local-issues',
  // setup の段 9（設定が宣言した container）で起こす物。バージョンを上げる 1 行の目当てのバージョンと digest をここから取る（t-vrwz）。
  'heptascope': 'ghcr.io/uraitakahito/heptascope',
  // 用語集の画面（段 9。GLOSSARY-3）。
  'glossary-view': 'ghcr.io/uraitakahito/glossary-view',
  'nats': 'nats',
};

/** バージョンの file を持つ名か（setup の段 9 は、container の名がこれに当たる時だけバージョンの file で上げる。file が在るかでは決めない。t-vrwz）。 */
export const isPinnedName = (name: string): name is PinnedName => Object.hasOwn(REPOS, name);

/** 起こす 1 行に書く image の参照（`<image>:<tag>@sha256:…`）。 */
export function pinnedImage(root: string, name: PinnedName): string {
  const p = readPinned(root, name);
  const tag = name === 'nats' ? p.version.replace(/^v/, '') : p.version;
  return `${REPOS[name]}:${tag}@${p.digest}`;
}

/** container が使っている image の参照（`container inspect` の configuration.image.reference）が、バージョンの file と同じ物か（tag か digest が合えば同じと読む）。 */
export function sameImage(root: string, name: PinnedName, reference: string): boolean {
  const p = readPinned(root, name);
  const tag = name === 'nats' ? p.version.replace(/^v/, '') : p.version;
  return reference.includes(`@${p.digest}`) || reference.endsWith(`:${tag}`);
}
