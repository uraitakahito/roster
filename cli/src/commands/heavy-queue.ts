// `roster heavy asks`・`roster heavy scope`・`roster heavy auto`: resource-scheduler の頼みの列を見る、自動の範囲を見る・置く、
// 自動を止める・戻す（AI-130 の段 11）。どれもサービスの道の間だけ使える。読むのは誰でも、置く・止める・戻すのは DevOps Engineer メンバーだけ
// （resource-scheduler は呼ぶ者を確かめないので、ここで守る）。
import type * as ResourceScheduler from '../../gen/resource-scheduler-client/dist-types/index.js';
import type { Context } from '../context.ts';
import { LIGHT_KINDS } from '../heavy.ts';
import { requireQueue } from '../heavy-queue.ts';
import { keyOf } from '../self.ts';
import { TpmError } from '../skill-sets.ts';
import { requireDevops } from './heavy.ts';

const stamp = (date: Date | undefined): string => date === undefined ? '?' : `${date.toISOString().slice(0, 19)}Z`;

/** 自動で割り当てなかった訳（HoldReason）の字。 */
const HOLD: Record<string, string> = {
  outside: '範囲の外',
  autoOff: '自動を止めている',
  patrolStale: 'サービスの見回りが固まっている',
  notHead: '列の前に、待っている頼みが在る',
  metrics: '計測の値が古いか、欠けている',
  load: 'load が範囲の線以上',
  busy: '時刻の重なる割り当てが在る',
  pairLoad: '軽い割り当ての 2 つ目で、load が線以上',
};

/** 範囲の外の訳（OutsideReason）の字。 */
const OUTSIDE: Record<string, string> = {
  notLight: '軽い割り当てで流せる形でない',
  kind: '種が無いか、範囲の種でない',
  minutes: '長さが上限を越える',
  runs: '回数が上限を越える',
  per30: '30 分の回数が上限を越える',
};

/** 頼みが待っている訳（判じ待ちか、列で待つか）の字。 */
export function askWhy(ask: Pick<ResourceScheduler.Ask, 'keeper' | 'hold' | 'outside'>): string {
  const hold = ask.hold === undefined ? '' : HOLD[ask.hold] ?? ask.hold;
  const outside = (ask.outside ?? []).map(o => OUTSIDE[o] ?? o).join('・');
  const why = [hold, outside === '' ? '' : `訳: ${outside}`].filter(s => s !== '').join('。');
  return `${ask.keeper === true ? 'DevOps の判じ待ち' : '列で待つ'}${why === '' ? '' : `（${why}）`}`;
}

/** 頼みの 1 行。 */
export function askRow(ask: ResourceScheduler.Ask): string {
  const shape = [ask.light === true ? '軽い' : '', (ask.kinds ?? []).length === 0 ? '' : `kind=${(ask.kinds ?? []).join(',')}`, ask.runs === undefined ? '' : `runs=${ask.runs}`, ask.per30 === undefined ? '' : `per30=${ask.per30}`].filter(s => s !== '').join(' ');
  return `- ${ask.id ?? '?'} | ${ask.project ?? '?'} | ${ask.key ?? '?'} | ${ask.what ?? '?'} | ${ask.minutes ?? '?'} 分${shape === '' ? '' : ` | ${shape}`} | ${askWhy(ask)} | 頼んだ ${stamp(ask.askedAt)}`;
}

/** `roster heavy asks`: 列で待つ頼み（頼んだ順。判じを待つ頼みも）を出す。読むだけ。 */
export async function heavyAsks(ctx: Context): Promise<string[]> {
  const queue = requireQueue(ctx, 'roster heavy asks');
  const asks = (await queue.asks()).filter(a => a.state === 'waiting');
  if (asks.length === 0) return ['待っている頼み: 無し'];
  return ['待っている頼み（頼んだ順。判じ待ちの頼みに割り当てる時は roster heavy permit <Key> … --ask <id>）:', ...asks.map(askRow)];
}

/** 範囲の字。 */
function scopeLines(scope: ResourceScheduler.Scope, auto: boolean): string[] {
  return [
    `自動: ${auto ? '効かせている（範囲の内の頼みには、空いていれば resource-scheduler が割り当てを置く）' : '止めている（どの頼みも DevOps の判じに回る）'}`,
    `範囲（自動で割り当ててよい頼みの形）: 種 ${(scope.kinds ?? []).join('・')}・長さ ${scope.maxMinutes ?? '?'} 分まで・回数 ${scope.maxRuns ?? '?'} 回まで・30 分に ${scope.maxPer30 ?? '?'} 回まで・割り当てる時の load ${scope.loadBelow ?? '?'} 未満`,
    `待ち方: 列で待つ頼みは ${scope.pollSeconds ?? '?'} 秒の内に聞き直す（来なければ列から外す）・判じを待つ頼みは ${scope.keeperWaitMinutes ?? '?'} 分で列から外す`,
  ];
}

/** `roster heavy scope set` の旗。 */
export interface ScopeOptions {
  kinds?: string
  maxMinutes?: string
  maxRuns?: string
  maxPer30?: string
  loadBelow?: string
  pollSeconds?: string
  keeperWaitMinutes?: string
}

const FLAGS: [keyof ScopeOptions, Exclude<keyof ResourceScheduler.Scope, 'kinds'>, string][] = [
  ['maxMinutes', 'maxMinutes', '--max-minutes'],
  ['maxRuns', 'maxRuns', '--max-runs'],
  ['maxPer30', 'maxPer30', '--max-per30'],
  ['loadBelow', 'loadBelow', '--load-below'],
  ['pollSeconds', 'pollSeconds', '--poll-seconds'],
  ['keeperWaitMinutes', 'keeperWaitMinutes', '--keeper-wait-minutes'],
];

/**
 * `roster heavy scope [set]`: 何も書かなければ、範囲と自動の今を出す（誰でも）。set は、書いた欄だけを替えて置く（DevOps Engineer メンバーだけ。
 * 書かない欄は今の値のまま。値の確かめは resource-scheduler もする）。
 */
export async function heavyScope(ctx: Context, action: string | undefined, options: ScopeOptions = {}): Promise<string[]> {
  const given = Object.values(options).some(v => v !== undefined);
  if (action === undefined) {
    if (given) throw new TpmError('範囲を替えるなら roster heavy scope set <旗…> と打ってください（何も書かない roster heavy scope は、今を見るだけ）');
    const now = await requireQueue(ctx, 'roster heavy scope').scope();
    return scopeLines(now.scope, now.auto);
  }
  if (action !== 'set') throw new TpmError(`roster heavy scope の後ろは set だけです（今を見るなら何も書かない）: ${JSON.stringify(action)}`);
  requireDevops(ctx, 'roster heavy scope set');
  if (!given) throw new TpmError('替える欄を 1 つは書いてください（--kinds・--max-minutes・--max-runs・--max-per30・--load-below・--poll-seconds・--keeper-wait-minutes）');
  const queue = requireQueue(ctx, 'roster heavy scope set');
  const now = await queue.scope();
  const next: ResourceScheduler.Scope = { ...now.scope };
  if (options.kinds !== undefined) {
    const kinds = options.kinds.split(',').map(k => k.trim()).filter(k => k !== '');
    const heavy = kinds.filter(k => !(LIGHT_KINDS as readonly string[]).includes(k));
    if (kinds.length === 0 || heavy.length > 0) throw new TpmError(`--kinds には、軽い割り当ての種（${LIGHT_KINDS.join('・')}）を , で並べてください${heavy.length === 0 ? '' : `（${heavy.join('・')} は自動で割り当てない種）`}`);
    next.kinds = kinds as ResourceScheduler.Kind[];
  }
  for (const [flag, field, name] of FLAGS) {
    const text = options[flag];
    if (text === undefined) continue;
    const value = Number(text);
    if (!/^\d+$/.test(text) || value < 1) throw new TpmError(`${name} は 1 以上の整数にしてください: ${JSON.stringify(text)}`);
    next[field] = value;
  }
  const put = await queue.putScope(next, keyOf(ctx.env) ?? 'devops');
  return ['範囲を置いた（自動を効かせるか・止めるかは替えていない: roster heavy auto）', ...scopeLines(put, now.auto)];
}

/**
 * `roster heavy auto [on|off]`: 何も書かなければ今を出す（誰でも）。on は自動を戻し、off は止める（DevOps Engineer メンバーだけ）。
 * 止めている間は、どの頼みも DevOps の判じに回る（今までの道）。
 */
export async function heavyAuto(ctx: Context, action: string | undefined): Promise<string[]> {
  if (action === undefined) {
    const now = await requireQueue(ctx, 'roster heavy auto').scope();
    return scopeLines(now.scope, now.auto);
  }
  if (action !== 'on' && action !== 'off') throw new TpmError(`roster heavy auto の後ろは on か off です（今を見るなら何も書かない）: ${JSON.stringify(action)}`);
  requireDevops(ctx, `roster heavy auto ${action}`);
  const queue = requireQueue(ctx, `roster heavy auto ${action}`);
  const before = await queue.scope();
  if (before.auto === (action === 'on')) return [`もう自動を${action === 'on' ? '効かせて' : '止めて'}います（何も替えていない）`, ...scopeLines(before.scope, before.auto)];
  const auto = await queue.setAuto(action === 'on', keyOf(ctx.env) ?? 'devops');
  return [
    auto
      ? '自動を効かせた: これから、範囲の内の頼み（roster ask devops --heavy … --run …）には、空いていれば resource-scheduler が割り当てを置く。止めていた事だけを訳に判じ待ちだった頼みは、列から外れた（頼んだメンバーが頼み直す）'
      : '自動を止めた: これから、どの頼みも DevOps の判じに回る（置いてある割り当ては、そのまま）',
    ...scopeLines(before.scope, auto),
  ];
}
