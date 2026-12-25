// 画面のサーバー（roster setup の段 7 が作って起こす container）の表。名・口・聞く先の環境変数の頭・入口の確かめ方を 1 か所に置く。
// 今は lightboard（前の画面のサーバー callboard の作り直し。2026-12-24 に t-5f7p で入れ替え、callboard の行は片付けで外した）。
// 口は 8803 番を callboard から引き継いだので、roster が出す画面の URL（castlist.ts の callboardUrl・$ROSTER_CALLBOARD_URL）は替えない。
import type { PinnedName } from './images.ts';

/** 入口の答え（段 9 の確かめが読む）。 */
export interface EntranceAnswer {
  status: number
  body: string
}

/** 入口の確かめ。画面のサーバーが、castlist・artifact-shelf・メッセージの記録の置き場（message-records。前の名 pagetray）に container の名でつながるかを見る（setup が作る環境は、この 3 つだけ）。 */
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
}

/**
 * 入口で必ずつながっていてほしい上流（lightboard の /api/home の id）。1 つの上流に id が 2 つある物は、前に在る方を見る。
 * メッセージの記録の置き場は、名を pagetray から message-records に替える間（AI-110）、lightboard の版によって、どちらの id でも答える。
 * 前の名の id は、AI-110 の片付け（段 7）で外す。
 */
const REQUIRED: readonly (readonly string[])[] = [['castlist'], ['artifact-shelf'], ['message-records', 'pagetray']];

/**
 * lightboard の /api/home の答えで、必ず要る上流のうち up でない物（`pagetray（down）`・`castlist（無い）` の形。
 * id が 2 つある上流が、どちらの id でも無ければ `message-records か pagetray（無い）`）。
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
  const service = (id: string): { status?: { state?: unknown } } | undefined => services.find(s => (s as { id?: unknown } | null)?.id === id) as { status?: { state?: unknown } } | undefined;
  return REQUIRED.flatMap((ids) => {
    const id = ids.find(one => service(one) !== undefined);
    if (id === undefined) return [`${ids.join(' か ')}（無い）`];
    const now = service(id)?.status?.state;
    return now === 'up' ? [] : [`${id}（${typeof now === 'string' ? now : '無い'}）`];
  });
}

/** lightboard の /api/home の答えで、必ず要る上流がみな up か（homeNotUp が空）。 */
export function homeUp(body: string): boolean {
  return homeNotUp(body)?.length === 0;
}

/** 画面のサーバーの表（名 → 行）。 */
export const BOARDS = {
  lightboard: {
    name: 'lightboard',
    port: '8803',
    envPrefix: 'LIGHTBOARD',
    // 入口は canvas なので、JSON の /api/home を読み、必ず要る 3 つを 1 つずつ見る（/healthz は上流に聞かないので、名でつながるかを見られない）。
    entrance: {
      path: '/api/home',
      want: '/api/home の castlist・artifact-shelf・message-records（前の名 pagetray）がみな up',
      /** 200 で、必ず要る 3 つがみな up（homeUp）。 */
      pass: r => r.status === 200 && homeUp(r.body),
      /** 通らない時に、up でない上流（homeNotUp）か、答えの形が違う事を添える。 */
      detail: (r) => {
        if (r.status !== 200) return undefined;
        const notUp = homeNotUp(r.body);
        return notUp === undefined ? '答えが /api/home の形でない' : notUp.length === 0 ? undefined : `up でない: ${notUp.join('・')}`;
      },
      /** /api/home が 404 なのは、口を lightboard でない物が持っている時（t-5f7p の P3。前の画面のサーバー callboard は /api/home を持たなかった）。 */
      hint: r => r.status === 404
        ? 'lightboard の入口（/api/home）が 404。8803 番を lightboard でない物が持っている見込みが高い。container list で 8803 番の container を見る'
        : undefined,
    },
  },
} as const satisfies Record<string, Board>;

/** 今の画面のサーバー。 */
export const BOARD = BOARDS.lightboard;
