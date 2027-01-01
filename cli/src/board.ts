// 画面のサーバー（roster setup の段 7 が作って起こす container）の表。名・口・聞く先の環境変数の頭・入口の確かめ方を 1 か所に置く。
// 今は lightboard（前の画面のサーバー callboard の作り直し。2026-12-24 に t-5f7p で入れ替え、callboard の行は片付けで外した）。
// 口は 8803 番を callboard から引き継いだので、roster が出す画面の URL（castlist.ts の callboardUrl・$ROSTER_CALLBOARD_URL）は替えない。
import type { PinnedName } from './images.ts';

/** 入口の答え（段 10 の確かめが読む）。 */
export interface EntranceAnswer {
  status: number
  body: string
}

/** 入口の確かめ。画面のサーバーが、castlist・artifact-shelf・メッセージの記録の置き場（message-records。前の名 pagetray）に container の名でつながるかを見る（setup が作る環境は、この 3 つだけ）。 */
export interface Entrance {
  /** 画面の URL の頭からの path。 */
  path: string
  /** 段 10 の行に出す「見たい物」。 */
  want: string
  /** 答えが通るか。 */
  pass: (r: EntranceAnswer) => boolean
  /** 通らない時に、段 10 の行の「状態」と番号の後ろに足す字（どの上流がつながらないか）。 */
  detail?: (r: EntranceAnswer) => string | undefined
  /** 通らない時の案内（在れば、前の名・DNS の案内の代わりに出す）。 */
  hint?: (r: EntranceAnswer) => string | undefined
}

/** 画面のサーバー 1 つ。 */
export interface Board {
  /** container の名。環境の名・バージョンの file（`.<名>-version`）の名・image の名も同じ。 */
  name: PinnedName
  /** host の口（127.0.0.1 の上）。 */
  port: string
  /** 聞く先の環境変数の頭（`<頭>_CASTLIST_URL` など）。 */
  envPrefix: string
  entrance: Entrance
}

/**
 * 入口で必ずつながっていてほしい上流（lightboard の /api/home の id）。
 * メッセージの記録の置き場の前の id pagetray は、AI-110 の片付けで外した（lightboard は v1.11.0 から message-records で答える）。
 */
const REQUIRED = ['castlist', 'artifact-shelf', 'message-records'] as const;

/**
 * lightboard の /api/home の答えで、必ず要る上流のうち up でない物（`message-records（down）`・`castlist（無い）` の形）。
 * 任意の actions-stopwatch は見ない（unset も down も通す）。lightboard 1.17.0 の上流は 4 つ（必ず要る 3 つと actions-stopwatch）で、
 * 1.16.1 までの four-keys も見ない（前のバージョンが答えに入れても通す。AI-114）。答えの形が違えば undefined。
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
  return REQUIRED.flatMap((id) => {
    const now = service(id)?.status?.state;
    return now === 'up' ? [] : [`${id}（${typeof now === 'string' ? now : '無い'}）`];
  });
}

/** lightboard の /api/home の答えで、必ず要る上流が全て up か（homeNotUp が空）。 */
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
      want: '/api/home の castlist・artifact-shelf・message-records（前の名 pagetray）が全て up',
      /** 200 で、必ず要る 3 つが全て up（homeUp）。 */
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

/** 前のバージョンの GitHub の mark の folder を、画面のサーバーの中で見せた所（t-c53r。lightboard 1.36.0 から渡さない。バージョンを上げる時に写さない行き先（upgrade-steps.ts）が使う）。 */
export const MARK_MOUNT = '/etc/lightboard-assets';

/** 前のバージョンの床の置物のモデルを、手で足した mount で見せた所（roster#839 の例。lightboard 1.36.0 で床の置物を外した。バージョンを上げる時に写さない行き先）。 */
export const MODEL_MOUNT = '/etc/lightboard-model';

/** 看板のモデルの file の在る folder を、画面のサーバーの中で見せる所（作る 1 行（setup.ts の boardRun）と、バージョンを上げる時に写さない行き先が使う）。 */
export const SIGN_MOUNT = '/etc/lightboard-sign';

/** スキンの folder を、画面のサーバーの中で見せる所（lightboard 1.36.0 から。作る 1 行と、バージョンを上げる時に写さない行き先が使う）。 */
export const SKINS_MOUNT = '/etc/lightboard-skins';
