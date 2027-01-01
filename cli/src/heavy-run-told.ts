// roster heavy run が断る時の訳（終了コードと字）。判じの道は 2 つ在る（手の道は host の記録の鍵の中の判じ、サービスの道は
// resource-scheduler の BeginRun の答え。AI-130 の段 9b）ので、どちらの道も訳をこの形（Told）にして、同じ関数から字を出す。
import { HAND_LIMIT, LIGHT_LOAD, LOAD_LIMIT, PER30_MINUTES, type Permit, SHORT_COUNT, SHORT_LOAD, SHORT_SECONDS, SHORT_WINDOW_MINUTES } from './heavy.ts';
import type { RunKind } from './heavy-kind.ts';
import { shellQuote } from './shell.ts';

/** 断った時（ほかの同じ種が流れている・load が線を越えている）の終了コード。 */
export const RUN_BUSY = 75;
/** 断った時（枠が無く、短い物でない）の終了コード。 */
export const RUN_NO_PERMIT = 77;
/** 断った時（枠の回数を使い切った・枠と種が合わず短い物の線にも当たらない）の終了コード（t-mjns 段 2）。 */
export const RUN_SPENT = 76;
/** ほかの同じ種が流れている時に、数え直す間（ms。roster push の RECOUNT_MS と同じ）。 */
export const BUSY_RECHECK_MS = 30_000;
/** ほかの同じ種が流れている時に、断るまで待つ長さ（ms。DevOps の答えの (b)）。 */
export const BUSY_WAIT_MS = 10 * 60_000;

/** 割り当ての、字に出す欄。 */
export type Slot = Pick<Permit, 'key' | 'from' | 'until' | 'kinds'>;

/** 断りの訳。 */
export type Told =
  /** 軽い割り当ての内では流せない形。 */
  | { why: 'lightShape', slot: Slot, problem: string, pair?: true }
  /** 名指しの割り当ての内で、重ならない時に軽い形の外の回を始めるが、後に重なる相手の始まりまで 1 分も無い（local-91 の C）。 */
  | { why: 'pairSoon', slot: Slot, partner: { key: string, from: string } }
  /** 重なる軽い割り当ての回が、同じ worktree か出力先を使った。used は、同じだった物の字（worktree か出力先の path）。 */
  | { why: 'lightClash', partner: { key: string, from: string }, sameWorktree: boolean, used: string, at: string, command: string }
  /** 割り当ての回数を使い切った。 */
  | { why: 'runsSpent', slot: Slot, total: number, limit: number }
  /** ほかの同じ種が流れている（lines は相手の行）。 */
  | { why: 'busyKind', count: number, lines: string[] }
  /** playwright の前に、Chrome を起こすほかの物（撮りの回・roster chrome start の Chrome）が動いている（lines は相手の行。local-102）。 */
  | { why: 'chromeBusy', lines: string[] }
  /** 前の割り当てが、いつまでを過ぎても空いていない（free は、遅くても空く時刻）。 */
  | { why: 'heldOver', before: { key: string, what: string, from: string, until: string, free: string }[] }
  /** 30 分の回数を使い切った（next は次に流せる時刻の ms）。 */
  | { why: 'per30Spent', slot: Slot, window: number, limit: number, next?: number }
  /** 軽い割り当てが重なる間の load の線以上。 */
  | { why: 'lightLoad', load: number, partner: { key: string, from: string } }
  /** 割り当ての内で、load の線以上。 */
  | { why: 'loadLimit', load: number, slot: Slot }
  /** 軽い割り当てが 2 つ重なる間（until まで）の、割り当ての外。 */
  | { why: 'lightPair', until: string, offKind?: Slot }
  /** 割り当てが無く、短い物でもない。count は窓の内の回数（線以上の時だけ）、fresh は作り物の無い初回の訳。 */
  | { why: 'notShort', count?: number, long: boolean, unknown: boolean, fresh?: string, loadOver: boolean, render: boolean, load: number, offKind?: Slot };

/** 断りの答え。busy が在る物は、呼ぶ側が見直しながら待ってよい（head は待つ間の頭の行）。 */
export interface Refused { go: false, code: number, lines: string[], busy?: string, head?: string }

/** 字に要る、命令の側の物。 */
export interface ToldFor {
  kind: RunKind
  /** 打った命令の字。 */
  what: string
  /** 待ち直しの時刻の目安。 */
  retry: string
  /** 時刻の字（秒まで・UTC）。 */
  stamp: (ms: number) => string
}

/** 断りの訳を、終了コードと字にする。 */
export function refusedOf(told: Told, { kind, what, retry, stamp }: ToldFor): Refused {
  const ask = `割り当てを頼み直してください: roster ask devops --heavy ${shellQuote(what)} --minutes <分> --why "<なぜ>"（回数も書く）`;
  const wait = (how: '--queue' | '--load', until: string): string => `待つ間の状態: roster wait heavy ${shellQuote(what)} ${how} --until ${until}`;
  const every = `${BUSY_RECHECK_MS / 1000} 秒おきに見直して待つ（${Math.round(BUSY_WAIT_MS / 60_000)} 分まで）:`;
  const kindsOf = (slot: Slot): string => (slot.kinds ?? []).join('・');
  switch (told.why) {
    case 'lightShape':
      return told.pair === true
        ? { go: false, code: RUN_SPENT, lines: [`この割り当て（${told.slot.from} から ${told.slot.until} まで）は名指しの割り当てで、重なる相手の割り当てが始まっている間は軽い形だけを流します。この形は流せません: ${told.problem}`, `重なりが終わってから打ち直すか、軽い形で打ってください（roster heavy list で相手の割り当ての終わりを見る）`] }
        : { go: false, code: RUN_SPENT, lines: [`この割り当て（${told.slot.from} から ${told.slot.until} まで）は軽い割り当てで、この形は流せません: ${told.problem}`, `重い形を流すなら、${ask}`] };
    case 'pairSoon':
      return { go: false, code: RUN_SPENT, lines: [
        `この割り当て（${told.slot.from} から ${told.slot.until} まで）は名指しの割り当てで、重なる相手（${told.partner.key} の ${told.partner.from} から）が 1 分の内に始まります。軽い形の外の回は、相手の始まりまでに終わる長さでしか流せません`,
        '軽い形で打つか、重なりが終わってから打ってください',
      ] };
    case 'lightClash':
      return { go: false, code: RUN_SPENT, lines: [
        `重なる軽い割り当て（${told.partner.key} の ${told.partner.from} から）の回が、同じ ${told.sameWorktree ? `worktree（${told.used}）` : `cargo の出力先（${told.used}）`}を使いました（${told.at.slice(0, 19)}Z の ${told.command}）。重なる 2 つの割り当てで同じ worktree・出力先は使いません`,
        '別の worktree か出力先（--target-dir）で打ち直すか、相手の割り当てが終わってから打ってください',
      ] };
    case 'runsSpent':
      return { go: false, code: RUN_SPENT, lines: [
        `この割り当て（${told.slot.from} から ${told.slot.until} まで）の回数を使い切った（${told.total}/${told.limit}。打ち直し・落ちた回も数える）。この割り当てではもう流せません（短い物の線にも回しません）`,
        `続けるなら、${ask}`,
      ] };
    case 'busyKind':
      return { go: false, code: RUN_BUSY, lines: [
        `ほかの ${kind} が ${told.count} 本流れています（手で流す同じ種は同時に ${HAND_LIMIT} 本まで）:`,
        ...told.lines,
        `終わってから打ち直してください。${wait('--queue', retry)}`,
      ], busy: told.lines.join('\n') };
    case 'chromeBusy':
      return { go: false, code: RUN_BUSY, head: `roster heavy run: Chrome を起こすほかの物が動いているので、${every}`, lines: [
        'Chrome を起こすほかの物が動いています（Chrome は撮りと playwright を通じて同時に 1 つ）:',
        ...told.lines,
        `終わってから打ち直してください。${wait('--queue', retry)}`,
      ], busy: told.lines.join('\n') };
    case 'heldOver': {
      const lines = told.before.map(p => `  ${p.key} の「${p.what}」（${p.from} 〜 ${p.until}。内の回が流れている。遅くても ${p.free} に空く）`);
      return { go: false, code: RUN_BUSY, busy: lines.join('\n'), head: `roster heavy run: 前の割り当てが、いつまでを過ぎても空いていない（内の回が流れている）ので、${every}`, lines: [
        '前の割り当てが、いつまでを過ぎても空いていません（内の回が流れている間は、次の割り当ての回を始めません）:',
        ...lines,
        `空いてから打ち直してください。${wait('--queue', retry)}`,
      ] };
    }
    case 'per30Spent': {
      const next = told.next === undefined ? undefined : stamp(told.next);
      const inSlot = told.next !== undefined && told.next < Date.parse(told.slot.until);
      return { go: false, code: RUN_SPENT, lines: [
        `この割り当て（${told.slot.from} から ${told.slot.until} まで）の${PER30_MINUTES} 分の回数を使い切った（${told.window}/${told.limit}）。流していません（短い物の線にも回しません）`,
        inSlot && next !== undefined
          ? `次に流せる時刻: ${next}（${PER30_MINUTES} 分の内のいちばん古い回が窓を出る時）。${wait('--queue', next)}`
          : `次に流せる時刻が割り当ての終わり（${told.slot.until}）より後なので、この割り当てではもう流せません。続けるなら、${ask}`,
      ] };
    }
    case 'lightLoad': {
      const why = `  load（1 分）${told.load.toFixed(2)} が、軽い割り当てを重ねる間の線（${LIGHT_LOAD}）以上（重なる割り当て: ${told.partner.key} の ${told.partner.from} から）`;
      return { go: false, code: RUN_BUSY, busy: why, head: `roster heavy run: 軽い割り当てが重なっていて load が線（${LIGHT_LOAD}）以上なので、${every}`, lines: [
        why.trim(),
        `下がってから打ち直してください。${wait('--load', retry)}`,
      ] };
    }
    case 'loadLimit':
      return { go: false, code: RUN_BUSY, lines: [
        `load（1 分）が ${told.load.toFixed(2)} で、線（${LOAD_LIMIT}）以上です。CPU の割り当て（${told.slot.from} から ${told.slot.until} まで）の内でも、${LOAD_LIMIT} 以上では始めません`,
        `下がってから打ち直してください。${wait('--load', retry)}`,
      ] };
    case 'lightPair':
      return { go: false, code: RUN_BUSY, lines: [
        `軽い割り当てが 2 つ重なっている間（${told.until} まで）は、割り当ての外の短い物を流しません${told.offKind === undefined ? '' : `（この割り当ては種 ${kindsOf(told.offKind)} だけで、この命令は ${kind}）`}`,
        `${told.until} の後に打ち直してください。${wait('--queue', told.until)}`,
      ] };
    case 'notShort': {
      const { offKind } = told;
      const why = [
        ...(told.count === undefined ? [] : [`${SHORT_WINDOW_MINUTES} 分の内に、割り当ての外で ${told.count} 回流しています（短い物は種を合わせて ${SHORT_COUNT} 回まで。撮りも数える）`]),
        ...(told.long ? [`この命令（この folder・lock）は、前に ${SHORT_SECONDS} 秒以上かかった回があり、短い物でありません`] : []),
        ...(told.unknown ? [told.fresh === undefined ? 'この命令（この folder・lock）の、0 で終わった前の回の長さを知りません（初回・lock や toolchain を替えた後・前の回が落ちた。同じ repo のほかの worktree から引き継ぐのは vitest と worktree の内の target の cargo の短い回だけ）' : `${told.fresh}、長さを知らない初回とみなします`] : []),
        ...(told.loadOver ? [`load（1 分）が ${told.load.toFixed(2)} で、短い物の線（${SHORT_LOAD}）以上です`] : []),
        ...(told.render ? ['Blender の render（-f・-a・--render-* の旗か、--python・--python-text の名か --python-expr の字に render を含む回）は、CPU の割り当ての内だけで流します（短い物は .glb を書き出すだけの回）'] : []),
      ];
      // load だけの越えは、枠と種が合わない時も 75（待てば流れる。review-17 の提案 1）。
      const busyLoad = told.count === undefined && !told.long && !told.unknown && !told.render;
      return { go: false, code: busyLoad ? RUN_BUSY : offKind === undefined ? RUN_NO_PERMIT : RUN_SPENT, lines: [
        offKind === undefined
          ? `CPU の割り当てが無く、短い物として流せません:`
          : `この割り当て（${offKind.from} から ${offKind.until} まで）は種 ${kindsOf(offKind)} だけで（この命令は ${kind}）、割り当てが無いものとして短い物の線で見ても流せません:`,
        ...why.map(w => `  ${w}`),
        busyLoad
          ? `load が下がってから打ち直してください。${wait('--load', retry)}`
          : offKind === undefined ? `CPU の割り当てを頼んでください: roster ask devops --heavy ${shellQuote(what)} --minutes <分> --why "<なぜ>"（回数も書く）` : ask,
      ] };
    }
  }
}
