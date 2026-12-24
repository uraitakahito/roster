// 画面のサーバー（roster setup の段 7 が作って起こす container）の表。名・口・聞く先の環境変数の頭・入口の確かめ方を 1 か所に置く。
// 今は lightboard（callboard の作り直し。t-5f7p の P3 で BOARD を BOARDS.callboard から替えた）。
// callboard の行は、入れ替えの後 7 日は戻せるように残す（戻すのは P3 の revert。7 日の後の片付けで外す）。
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
  /** 通らない時に、段 9 の行の「状態」と番号の後ろに足す字（どの上流がつながらないか）。 */
  detail?: (r: EntranceAnswer) => string | undefined
  /** 通らない時の案内（在れば、前の名・DNS の案内の代わりに出す）。 */
  hint?: (r: EntranceAnswer) => string | undefined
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

/**
 * lightboard の /api/home の答えで、必ず要る上流のうち up でない物（`pagetray（down）`・`castlist（無い）` の形）。
 * four-keys・actions-stopwatch は見ない（unset も down も通す）。答えの形が違えば undefined。
 */
export function homeNotUp(body: string): string[] | undefined {
  let home: unknown;
  try {
    home = JSON.parse(body);
  }
  catch {
    return undefined;
  }
  const services = (home as { services?: unknown } | null)?.services;
  if (!Array.isArray(services)) return undefined;
  const state = (id: string): unknown => (services.find(s => (s as { id?: unknown } | null)?.id === id) as { status?: { state?: unknown } } | undefined)?.status?.state;
  return REQUIRED.flatMap((id) => {
    const now = state(id);
    return now === 'up' ? [] : [`${id}（${typeof now === 'string' ? now : '無い'}）`];
  });
}

/** lightboard の /api/home の答えで、必ず要る上流がみな up か（homeNotUp が空）。 */
export function homeUp(body: string): boolean {
  return homeNotUp(body)?.length === 0;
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
      /** 入口が 2 節（castlist・pagetray）とも「つながっています」で「届きません」が無いのは、CALLBOARD_ARTIFACT_SHELF_URL の無い（分ける前に作った）callboard（AI-59 の review-11）。 */
      hint: r => r.status === 200 && (r.body.match(/つながっています/g) ?? []).length === 2 && !r.body.includes('届きません')
        ? 'callboard の入口が 2 節だけで、どちらもつながっている。callboard に CALLBOARD_ARTIFACT_SHELF_URL が無い（分ける前に作った物）見込みが高い。運用の「前の画面のサーバー（callboard）」の「聞く先」のとおりに作り直す'
        : undefined,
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
      /** 通らない時に、up でない上流（homeNotUp）か、答えの形が違う事を添える。 */
      detail: (r) => {
        if (r.status !== 200) return undefined;
        const notUp = homeNotUp(r.body);
        return notUp === undefined ? '答えが /api/home の形でない' : notUp.length === 0 ? undefined : `up でない: ${notUp.join('・')}`;
      },
      /** /api/home が 404 なのは、口を lightboard でない物（入れ替えの前の callboard など）が持っている時（t-5f7p の P3。callboard は /api/home を持たない）。 */
      hint: r => r.status === 404
        ? 'lightboard の入口（/api/home）が 404。8803 番を lightboard でない物（前の画面のサーバー callboard など）が持っている見込みが高い。container list で 8803 番の container を見る'
        : undefined,
    },
    optional: true,
  },
} as const satisfies Record<string, Board>;

/** 今の画面のサーバー。 */
export const BOARD = BOARDS.lightboard;
