// roster start が起こす前に、組織の設定で start を書いた環境の container を container list と照らし、止まっている物を知らせる（AI-143）。
// 知らせて [y/N] を聞くだけで、起こさない（起こすのは今までどおり roster setup の段 9。PC を起こし直した後は、Apple Container に起き直しの決まりが無く、container は止まったまま）。
// 照らすのは container list 1 回（名ごとに inspect しない）。castlist は startTpm が先に見る（止まっていれば起こさずに止まる）。
import { createInterface } from 'node:readline';
import type { InfraEnv } from './config.ts';
import type { Context } from './context.ts';
import { touched } from './guard.ts';
import { shellQuote } from './shell.ts';

/** 照らした結果: 照らす物が無い（start を書いた環境が無い・container の命令が無い）・照らせた・container system が止まっている・読めない。 */
export type StoppedCheck =
  | { kind: 'none' }
  | { kind: 'ok', names: number, stopped: string[] }
  | { kind: 'system-down' }
  | { kind: 'unreadable', why: string };

/** container の命令を待つ上限（ミリ秒）。答えなければ「読めない」にして、起こすのは止めない。 */
const LIST_TIMEOUT = 5000;

/** start を書いた環境 1 つ: 環境の名と、`container start` で起こす 1 行が guard の守りの外になる container の名が在るか（setup の段 9 は、在ればその環境を起こさない）。 */
export interface StartEnv {
  env: string
  names: string[]
  outside: boolean
}

/**
 * 設定の infra のうち start を書いた環境（環境の名の順。setup の段 9 の並びと揃える）。守りの内かは、setup の declaredEnvs と同じ照らし
 * （打つ argv を shellQuote でつないだ字を touched に渡す）で見る。
 */
export function declaredStartEnvs(infra: Record<string, InfraEnv>): StartEnv[] {
  return Object.entries(infra)
    .filter(([, e]) => e.start !== undefined && e.start.length > 0)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([env, e]) => {
      const names = e.start ?? [];
      const outside = names.some(name => !touched(['container', 'start', name].map(shellQuote).join(' '), { [env]: e }).includes(env));
      return { env, names, outside };
    });
}

/** container list --all --format json の出力から、名 → 状態（running・stopped など）。読めなければ undefined。 */
function statesOf(stdout: string): Map<string, string> | undefined {
  try {
    const list = JSON.parse(stdout) as unknown;
    if (!Array.isArray(list)) return undefined;
    const states = new Map<string, string>();
    for (const item of list as Array<{ id?: unknown, configuration?: { id?: unknown }, status?: unknown }>) {
      const id = item?.configuration?.id ?? item?.id;
      const status = item?.status;
      // status は { state: 'running' } の形（前のバージョンの container は字 1 つ）。
      const state = typeof status === 'string' ? status : (status as { state?: unknown } | undefined)?.state;
      if (typeof id === 'string' && typeof state === 'string') states.set(id, state);
    }
    return states;
  }
  catch {
    return undefined;
  }
}

/**
 * 止まっている container を照らす（読むだけ）。名が在って running でない物を、止まっている物とする。
 * 「先に roster setup」で直る物だけを挙げる（setup の段 9 の declaredRow と揃える）: container の無い（作っていない）名が 1 つでも在る環境と、
 * 守りの外の名が在る環境は、setup がその環境の名を全て起こさないので、同じ環境のほかの名が止まっていても挙げない（作る・守りを直すのは DevOps Engineer メンバー）。
 */
export function checkStopped(ctx: Pick<Context, 'exec' | 'config'>): StoppedCheck {
  const envs = declaredStartEnvs(ctx.config.infra);
  const names = [...new Set(envs.flatMap(e => e.names))];
  if (names.length === 0) return { kind: 'none' };
  const r = ctx.exec('container', ['list', '--all', '--format', 'json'], { timeout: LIST_TIMEOUT });
  // container の命令が無い機械（Apple Container を入れていない）では、何も言わない。
  if (r.status === 127) return { kind: 'none' };
  if (r.status !== 0) {
    // 落ちた訳が、container system が止まっていることかを、setup の段 1 と同じ読み方で見る（status running の行が無ければ止まっている）。list か status を時間切れで打ち切った時は、読めないにする。
    const status = r.timedOut ? undefined : ctx.exec('container', ['system', 'status'], { timeout: LIST_TIMEOUT });
    if (status !== undefined && !status.timedOut && !/^\s*status\s+running\s*$/m.test(status.stdout)) return { kind: 'system-down' };
    return { kind: 'unreadable', why: `container list: ${(r.stderr || r.stdout).trim().split('\n')[0] ?? ''}` };
  }
  const states = statesOf(r.stdout);
  if (states === undefined) return { kind: 'unreadable', why: 'container list の出力が JSON の配列でない' };
  const stopped = envs
    .filter(e => !e.outside && e.names.every(n => states.has(n)))
    .flatMap(e => e.names.filter(n => states.get(n) !== 'running'));
  return { kind: 'ok', names: names.length, stopped: [...new Set(stopped)] };
}

/** 知らせる行（無ければ空）。[y/N] を聞くかは askable。 */
export function stoppedNotice(check: StoppedCheck): string[] {
  switch (check.kind) {
    case 'none':
      return [];
    case 'ok':
      return check.stopped.length === 0
        ? []
        : [
            `止まっている container が ${check.stopped.length} つあります（組織の設定で start を書いた物）:`,
            `  ${check.stopped.join('・')}`,
            '先に roster setup を打つと、まとめて起こします（roster start は起こしません）。',
          ];
    case 'system-down':
      return ['container system が止まっているので、container を照らせません（PC を起こし直した後なら、container も止まっています）。先に roster setup を打つと、container system から順に起こします。'];
    case 'unreadable':
      return [`止まっている container を照らせませんでした（${check.why}）。起こすのは止めません。`];
  }
}

/** [y/N] を聞くか: 止まっている物がある・container system が止まっている時だけ（読めない時は知らせるだけ）。 */
export function askable(check: StoppedCheck): boolean {
  return (check.kind === 'ok' && check.stopped.length > 0) || check.kind === 'system-down';
}

/** [y/N] の答え: y で起こす・ほか（空の Enter を含む）でやめる・Ctrl-C か入力の終わりで止める。 */
export type YesNo = 'yes' | 'no' | 'abort';

/** [y/N] を 1 度聞く（既定は N）。読み終えたら readline を閉じ、stdin を離す（後の問い（askLaunch）が同じ stdin を読めるように）。 */
export function askYesNo(prompt: string, input: NodeJS.ReadableStream = process.stdin, output: NodeJS.WritableStream = process.stderr): Promise<YesNo> {
  return new Promise((resolve) => {
    const rl = createInterface({ input, output });
    let done = false;
    const finish = (answer: YesNo): void => {
      if (done) return;
      done = true;
      rl.close();
      input.pause();
      resolve(answer);
    };
    rl.on('SIGINT', () => {
      output.write('\n');
      finish('abort');
    });
    rl.on('close', () => finish('abort'));
    rl.on('line', line => finish(/^y(es)?$/i.test(line.trim()) ? 'yes' : 'no'));
    rl.setPrompt(prompt);
    rl.prompt();
  });
}
