// 画面のサーバー（roster setup の段 7 が作って起こす container）の表。名・口・聞く先の環境変数の頭・入口の確かめ方を 1 か所に置く。
// 今は callboard。lightboard（callboard の作り直し）へ入れ替える日に、BOARD を BOARDS.lightboard に替える（t-5f7p の計画の P3）。
// 口は 8803 番を引き継ぐので、roster が出す画面の URL（castlist.ts の callboardUrl・$ROSTER_CALLBOARD_URL）は替えない。
import type { PinnedName } from './images.ts';

/** 入口の答え（段 9 の確かめが読む）。 */
export interface EntranceAnswer {
  status: number
  body: string
}

/** 入口の確かめ。画面のサーバーが、castlist・artifact-shelf・pagetray に container の名でつながるかを見る（setup が作る環境は、この 3 つだけ）。 */
export interface Entrance {
  /** 画面の URL の頭からの path。 */
  path: string
  /** 段 9 の行に出す「見たい物」。 */
  want: string
  /** 答えが通るか。 */
  pass: (r: EntranceAnswer) => boolean
}

/** 画面のサーバー 1 つ。 */
export interface Board {
  /** container の名。環境の名・版の file（`.<名>-version`）の名・image の名も同じ。 */
  name: PinnedName
  /** host の口（127.0.0.1 の上）。 */
  port: string
  /** 聞く先の環境変数の頭（`<頭>_CASTLIST_URL` など）。 */
  envPrefix: string
  entrance: Entrance
  /** 任意の聞く先（four-keys・actions-stopwatch）を設定から渡すか。 */
  optional: boolean
}

/** 入口で必ずつながっていてほしい上流（lightboard の /api/home の id）。 */
const REQUIRED = ['castlist', 'artifact-shelf', 'pagetray'] as const;

/** lightboard の /api/home の答えで、必ず要る上流がみな up か（four-keys・actions-stopwatch は見ない。unset も down も通す）。 */
export function homeUp(body: string): boolean {
  let home: unknown;
  try {
    home = JSON.parse(body);
  }
  catch {
    return false;
  }
  const services = (home as { services?: unknown } | null)?.services;
  if (!Array.isArray(services)) return false;
  const state = (id: string): unknown => (services.find(s => (s as { id?: unknown } | null)?.id === id) as { status?: { state?: unknown } } | undefined)?.status?.state;
  return REQUIRED.every(id => state(id) === 'up');
}

/** 画面のサーバーの表（名 → 行）。 */
export const BOARDS = {
  callboard: {
    name: 'callboard',
    port: '8803',
    envPrefix: 'CALLBOARD',
    // 入口の HTML の「つながっています」を数える（callboard の入口は、上流ごとに 1 節）。
    // 任意の聞く先を渡すと、任意の節も数に入り、必ず要る 1 つが落ちても 3 になりうるので、callboard には任意の聞く先を渡さない（t-5f7p の review-1 の指摘 4）。
    entrance: {
      path: '/',
      want: '「つながっています」が 3 つ（castlist・artifact-shelf・pagetray）',
      /** 200 で、「つながっています」が 3 つ以上。 */
      pass: r => r.status === 200 && (r.body.match(/つながっています/g) ?? []).length >= 3,
    },
    optional: false,
  },
  lightboard: {
    name: 'lightboard',
    port: '8803',
    envPrefix: 'LIGHTBOARD',
    // 入口は canvas なので、JSON の /api/home を読み、必ず要る 3 つを 1 つずつ見る（/healthz は上流に聞かないので、名でつながるかを見られない）。
    entrance: {
      path: '/api/home',
      want: '/api/home の castlist・artifact-shelf・pagetray がみな up',
      /** 200 で、必ず要る 3 つがみな up（homeUp）。 */
      pass: r => r.status === 200 && homeUp(r.body),
    },
    optional: true,
  },
} as const satisfies Record<string, Board>;

/** 今の画面のサーバー。 */
export const BOARD = BOARDS.callboard;
