// PR の今の状態を、送る本文に足す（roster notify・roster member notify・roster answer・roster assign。監査 3 の R24 の (b)。t-8fbx）。
// TPM メンバーが覚えで書いた PR の状態（merge 済みか・main とぶつかるか）が古いまま届かないように、命令が送る時に GitHub から読んで足す。
// 読めない時も送りは止めない（GitHub の障害の間に、知らせや答えを止めない）。読めなかったと書けば、受け手が自分で見る。
import type { Context } from './context.ts';
import { githubDown, parsePr } from './watch.ts';

/** 足す行の頭（2 度送りの見張りが、足した本文も同じと見るのに使う）。 */
export const PR_NOW_HEAD = 'PR の今（';

/** 読む PR の数の上限（送るたびに打つ gh の数を抑える）。 */
export const PR_NOW_MAX = 5;

/** gh pr view 1 回を待つ上限（ミリ秒）。 */
export const PR_NOW_TIMEOUT_MS = 10_000;

/** 字の中の GitHub の PR の URL の頭（番号まで。後ろの /files・#…・続く字は見ない）。owner と repo の名は GitHub が許す字だけ。 */
const PR_URLS = /https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+/g;

/** 字の中の PR の URL を、出た順に、重なりを除いて返す（同じ PR の付き物の違う URL も 1 つ）。 */
export function prUrlsIn(text: string): string[] {
  const urls = (text.match(PR_URLS) ?? []).flatMap(u => parsePr(u)?.url ?? []);
  return [...new Set(urls)];
}

interface PrNowView {
  state?: string
  mergeable?: string
  mergedAt?: string
}

/** UTC の時刻を「12-19 09:08Z」の形にする（読めなければ、そのまま）。 */
const shortTime = (iso: string): string => {
  const m = /^\d{4}-(\d{2}-\d{2})T(\d{2}:\d{2})/.exec(iso);
  return m === null ? iso : `${m[1] ?? ''} ${m[2] ?? ''}Z`;
};

/** gh pr view の答えを、1 つの PR の字にする。 */
function describe(view: PrNowView): string {
  if (view.state === 'MERGED') return view.mergedAt === undefined ? 'MERGED' : `MERGED（${shortTime(view.mergedAt)}）`;
  if (view.state !== 'OPEN') return view.state ?? '状態を読めない';
  const conflict = view.mergeable === 'CONFLICTING' ? 'main と衝突' : view.mergeable === 'MERGEABLE' ? '衝突なし' : '衝突は未判定';
  return `OPEN・${conflict}`;
}

/** 誤りの字の最後の行（長ければ切る）。 */
const reason = (text: string): string => {
  const last = text.trim().split('\n').at(-1)?.trim() ?? '';
  return last.length > 80 ? `${last.slice(0, 80)}…` : last;
};

/**
 * 字（本文・依頼書のページ）の中の PR の、今の状態の 1 行を返す。PR の URL が無ければ、gh を打たずに undefined。
 * 出た順に PR_NOW_MAX まで、1 つに gh pr view を 1 回打つ。時間切れか GitHub が応えない時は、残りを読まない（送りを遅らせない）。
 */
export function prNow(ctx: Context, ...texts: (string | undefined)[]): string | undefined {
  const urls = prUrlsIn(texts.filter(t => t !== undefined).join('\n'));
  if (urls.length === 0) return undefined;
  const parts: string[] = [];
  let down = false;
  for (const url of urls.slice(0, PR_NOW_MAX)) {
    if (down) {
      parts.push(`${url} 読んでいない`);
      continue;
    }
    const r = ctx.exec('gh', ['pr', 'view', url, '--json', 'state,mergeable,mergedAt'], { timeout: PR_NOW_TIMEOUT_MS });
    if (r.status !== 0) {
      down = r.timedOut === true || githubDown(r.stderr);
      parts.push(`${url} 読めなかった（${r.timedOut === true ? '時間切れ' : reason(r.stderr) || `gh の終了コード ${r.status}`}）`);
      continue;
    }
    let view: PrNowView | undefined;
    try {
      view = JSON.parse(r.stdout) as PrNowView;
    }
    catch {
      view = undefined;
    }
    parts.push(`${url} ${view === undefined ? '読めなかった（gh の答えを読めない）' : describe(view)}`);
  }
  const rest = urls.length - PR_NOW_MAX;
  const time = ctx.now().toISOString().slice(11, 16);
  return `${PR_NOW_HEAD}roster が ${time}Z に gh で読んだ）: ${parts.join('・')}${rest > 0 ? `・ほか ${rest} 件は読んでいない` : ''}`;
}
