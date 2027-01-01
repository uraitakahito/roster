// 台帳: 思わぬ出来事（信頼性・安全性・効率性が落ちた時）を 1 件 1 ファイルで覚える。
// roster を動かす環境に 1 つ: 状態の folder の親（~/.local/state/roster）の ledger/incidents/<番号>.jsonc。どの project のメンバーも同じ台帳に書き、件は project の欄を持つ（AI-61）。
// 前は project ごとの状態の folder の incidents/ にあった。roster incident migrate が 1 度だけ ledger/ に移す（ledger-migrate.ts）。
// 書くのは事実だけ（何が起きたか）。原因は、後で監査のメンバーが調べる。中身は roster を動かす環境の外に写さない。
import { existsSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import type { Context } from './context.ts';
import { actor } from './evidence.ts';
import { TpmError } from './skill-sets.ts';
import { projectStateDirsIn, State } from './state.ts';
import { currentValue } from './renamed.ts';

/** 出来事の種類（`--type` の値）と、出す字。 */
export const INCIDENT_TYPES = { reliability: '信頼性', safety: '安全性', efficiency: '効率性' } as const;
/** 出来事の種類の名前。 */
export type IncidentType = keyof typeof INCIDENT_TYPES;

/** `--type` の値を読む。日本語で打ったら、替わりの値を案内して止まる。 */
export function incidentType(value: string): IncidentType {
  if (Object.hasOwn(INCIDENT_TYPES, value)) return value as IncidentType;
  const english = Object.entries(INCIDENT_TYPES).find(([, label]) => label === value)?.[0];
  if (english !== undefined) throw new TpmError(`--type ${value} は ${english} と書いてください（--type ${english}）`);
  throw new TpmError(`--type は ${Object.entries(INCIDENT_TYPES).map(([k, v]) => `${k}（${v}）`).join('・')} のどれかにしてください`);
}

/**
 * 件がどこから入ったか。add は TPM メンバーが書いた、report はメンバーが書いた（【incident】）、
 * remaining は【done】の「残り」・【end】の「残っている物」、human-hand は HUMAN に頼んだ手の操作（`roster wait human --hand`。前のバージョンの件は前の値 ceo-hand・pm-hand）、
 * watch は命令が見つけたたまに落ちる試験（roster watch・roster report merged。t-q49q）。
 */
export type IncidentSource = 'add' | 'report' | 'remaining' | 'human-hand' | 'watch';

/** たまに落ちる試験の tag（メンバーが手で書く時も、命令が書く時も、この字。protocol.md の「たまに落ちる試験」）。 */
export const FLAKY_TAG = 'たまに落ちる試験';

/** 命令が見つけた揺れの印（同じ揺れを 2 度書かないため）。where は ci（GitHub Actions）か push（roster push の確かめ）。 */
export interface FlakyMark {
  where: 'ci' | 'push'
  repo: string
  /** CI は workflow の名、push は確かめの名。 */
  workflow: string
  /** CI は落ちた job の名、push は落ちた試験の名（拾えなければ確かめの名）。 */
  jobs: string[]
  sha: string
  /** 落ちた回の id（CI だけ）。 */
  runIds?: number[]
}

/** 件の扱い。open は未決、assigned は調べを振った、dropped は調べないと決めた、closed は改善が済んだ。 */
export type IncidentStatus = 'open' | 'assigned' | 'dropped' | 'closed';

/** 扱いの字。 */
export const STATUS_LABEL: Record<IncidentStatus, string> = { open: '未決', assigned: '振った', dropped: '調べない', closed: '済み' };

/** 台帳の 1 件。 */
export interface Incident {
  n: number
  at: string
  /** 件の project の状態の folder の名（-Users-me-projects-ai など。basename(ctx.state.dir)）。件の記録は、台帳の隣のこの folder にある。 */
  project: string
  /**
   * 件を書いた行の班（project の folder の名。名簿の行の team。t-wr54）。組織に班がいくつもあると、project（組織の状態の folder）だけでは
   * どの班の件かが分からないので足した。前のバージョンの件には無い。
   */
  team?: string
  /** 移した時に番号が替わった件の、元の project と番号（roster incident migrate が書く）。 */
  was?: { project: string, n: number }
  /** 出来事のあった課題の Key（TPM メンバーの手の操作などは tpm）。 */
  key: string
  /** 書いたメンバーの課題の Key（TPM メンバーは tpm）と役割。 */
  by: string
  role: string
  source: IncidentSource
  /** remaining と human-hand は種類を書かなくてよい。 */
  type?: IncidentType
  /** 起きた事実。 */
  text: string
  tags: string[]
  /** 引き金になったメッセージの id（時系列の真ん中にする）。 */
  msg?: string
  /** すぐ止めないと害が広がる物。TPM メンバーは見直しを待たずに振る。 */
  severe: boolean
  status: IncidentStatus
  /** 調べを振った先の課題の Key（assigned）。 */
  to?: string
  /** 改善の PR（closed）。 */
  pr?: string
  /** 改善を入れた教訓（closed）。 */
  lesson?: string
  /** 調べない訳（dropped）・PR も教訓も無く済んだ訳（closed）。 */
  why?: string
  /** 時系列のページの URL（roster incident timeline が置いた、いちばん新しい物）。 */
  timeline?: string
  /** 扱いを替えた時刻。 */
  decidedAt?: string
  /** 扱いを替えたメンバー（課題の Key と役割。TPM メンバーは tpm）。この欄ができる前に決めた件には無い。 */
  decidedBy?: { by: string, role: string }
  /** 命令が見つけた揺れの印（source が watch の件）。 */
  flaky?: FlakyMark
  /** 命令が書いた件を、TPM メンバーにまだ送れていない（次に同じ揺れを見つけた時に送り直す）。送れた件には無い。 */
  unsent?: true
}

const fileOf = (n: number): string => `incidents/${n}.jsonc`;

/** 台帳の folder: 状態の folder の親の ledger（本番は ~/.local/state/roster/ledger）。$ROSTER_STATE を一時の folder にした試験は、台帳も一時の folder に閉じる。 */
export const ledgerDir = (ctx: Pick<Context, 'state'>): string => join(dirname(ctx.state.dir), 'ledger');

/** 台帳の folder を読み書きする State。 */
export const ledger = (ctx: Pick<Context, 'state'>): State => new State(ledgerDir(ctx));

/** 自分の project の名（状態の folder の名）。件の project の欄に書く。 */
export const projectName = (ctx: Pick<Context, 'state'>): string => basename(ctx.state.dir);

/** 件の project の状態の folder（台帳の隣）。 */
export const projectStateOf = (ctx: Pick<Context, 'state'>, project: string): State => new State(join(dirname(ctx.state.dir), project));

/**
 * 件の記録が読めるか: 件の project の状態の folder が在るか（今の project の件は在る）。移しで前の状態の folder を退けた件は、記録が無い（t-wr54）。
 * 時系列と追いかけは、無ければ「記録は退けた」と出す。
 */
export const recordsKept = (ctx: Pick<Context, 'state'>, project: string): boolean => project === projectName(ctx) || existsSync(projectStateOf(ctx, project).dir);

/** 記録を退けた件の字（時系列と追いかけが出す）。 */
export const retiredRecords = (project: string): string => `記録は退けた（件の状態の folder ${project} が無い。移しで退けた前の project の件）`;

/** 移しの印（ledger/migrated.jsonc）。done は済み、undoing は戻している（書く命令を断る）。 */
export interface LedgerMark {
  status: 'done' | 'undoing'
  at: string
  by: { by: string, role: string }
  /** 番号を残した project。 */
  keep: string
  /** 番号を振り直した件の、初めの番号（振り直した件が無ければ無い）。 */
  start?: number
  /** project ごとの、移した件数。 */
  counts: Record<string, number>
  /** 番号を振り直した件: 元の project と番号 → 新しい番号。 */
  renumbered: { project: string, was: number, n: number }[]
  /** 移した時の、古い folder の件ごとの中身の hash（`<project>#<番号>` → sha256）。roster incident migrate --check と --undo が比べる。 */
  hashes: Record<string, string>
  /** --undo が古い folder に書き戻した、印の後の件（台帳の番号 → 件の project の古い folder の番号）。打ち直しで 2 度書かないため。 */
  undone?: { n: number, project: string, to: number }[]
  /** --retire が古い folder（incidents/）を incidents.retired/ に名を替えて退けた時と、退けた project。--undo が戻す。 */
  retired?: { at: string, by: { by: string, role: string }, projects: string[] }
}

/** 移しの印。無ければ undefined。 */
export const readMark = (ctx: Pick<Context, 'state'>): LedgerMark | undefined => ledger(ctx).read<LedgerMark>('migrated.jsonc');

/** 古い台帳を退けた folder の名（状態の folder の中。roster incident migrate --retire が incidents/ の名を替える）。 */
export const RETIRED = 'incidents.retired';

/** 移す前の、project ごとの古い台帳（状態の folder の incidents/。folder を名指せば、退けた incidents.retired/ も）に件がある project の状態の folder。 */
export function legacyLedgers(ctx: Pick<Context, 'state'>, folder = 'incidents'): string[] {
  return projectStateDirsIn(dirname(ctx.state.dir)).filter(d => new State(d).list(folder).length > 0);
}

/** 移しの最中の文（鍵が在り、済みの印がまだ無い）。 */
export const MIGRATING = '台帳を 1 つの folder（ledger/）に移しています（済みの印がまだ無い）。数分待って、同じ命令を打ち直してください';
/** 移しがまだの文（印も鍵も無い。roster のバージョンを上げたが、まだ誰も移していない）。 */
export const NOT_MIGRATED = '台帳の移し（roster incident migrate）がまだです。何も書いていません。roster ask tpm で TPM メンバーに知らせ、移した後に同じ命令を打ち直してください';
/** 戻している最中の文（印が undoing）。 */
export const UNDOING = '台帳を戻しています（roster incident migrate --undo の後）。TPM メンバーの知らせを待ってから、同じ命令を打ち直してください';

/**
 * 台帳が使えない訳。使えれば undefined。
 * 印が undoing の時と、印が無く、古い台帳（状態の folder の incidents/）に件がある時（移す前・移しの最中）。
 * 古い件の無い環境（新しく入れた環境・試験の一時の folder）は、移す物が無いので印無しで使える。
 */
export function ledgerBlocked(ctx: Pick<Context, 'state'>): string | undefined {
  const mark = readMark(ctx);
  if (mark?.status === 'undoing') return UNDOING;
  if (mark === undefined && legacyLedgers(ctx).length > 0) return ledger(ctx).read('migrating.lock') === undefined ? NOT_MIGRATED : MIGRATING;
  return undefined;
}

/** 台帳に書く命令の入口で打つ: 使えなければ、何も書かずに止める（課題管理・状態・送り・台帳のどれより前に打つ）。 */
export function requireLedger(ctx: Pick<Context, 'state'>): void {
  const blocked = ledgerBlocked(ctx);
  if (blocked !== undefined) throw new TpmError(blocked);
}

/** 件の源と tag の前の名（ceo-hand・pm-hand）を今の名（human-hand）に寄せる（台帳は project をまたいで 1 つ。t-pdu8）。 */
const currentIncident = (i: Incident): Incident => ({ ...i, source: currentValue(i.source) as IncidentSource, ...(i.tags === undefined ? {} : { tags: i.tags.map(currentValue) }) });

/**
 * 台帳の全件（どの project の物も）を番号の順に、書いたままの値で返す（前の名の値を寄せない）。
 * 読んだ件を丸ごと書き戻す・元の file と比べる所（台帳の移し）は、これで読む（寄せた値を書き戻すと、過去の件の値が替わる。t-pdu8）。
 */
export function readIncidentsAsWritten(ctx: Pick<Context, 'state'>): Incident[] {
  const l = ledger(ctx);
  return l.list('incidents')
    .map(name => l.read<Incident>(`incidents/${name}.jsonc`))
    .filter(i => i !== undefined)
    .sort((a, b) => a.n - b.n);
}

/** 台帳の全件（どの project の物も）を番号の順に返す。前の名の値は新しい名に寄せる（読んで見せる・比べる所はこれで読む。書き替えは updateIncident）。 */
export const readIncidents = (ctx: Pick<Context, 'state'>): Incident[] => readIncidentsAsWritten(ctx).map(currentIncident);

/** 自分の project の件だけ。 */
export const ownIncidents = (ctx: Pick<Context, 'state'>): Incident[] => readIncidents(ctx).filter(i => i.project === projectName(ctx));

/** 番号の件を読む。無ければ止まる。 */
export function requireIncident(ctx: Pick<Context, 'state'>, n: number): Incident {
  const incident = ledger(ctx).read<Incident>(fileOf(n));
  if (incident === undefined) throw new TpmError(`台帳に #${n} はありません（roster incident review --all --all-projects で見る）`);
  return incident;
}

/**
 * 件の番号の字を、今の番号にする: `7`・`#7`、移した時に番号が替わった件の元の番号 `web-capture#3`（`<project の名の終わり>#<元の番号>`）。
 * project の名は、状態の folder の名の全体か、その終わりの語（`-` の後）。2 つ以上の project に当たれば、名の全体を求めて止める。
 */
export function incidentNumber(ctx: Pick<Context, 'state'>, value: string): number {
  const plain = /^#?([1-9]\d*)$/.exec(value);
  if (plain?.[1] !== undefined) return Number(plain[1]);
  const old = /^(.+)#([1-9]\d*)$/.exec(value);
  if (old?.[1] === undefined || old[2] === undefined) throw new TpmError(`件の番号を書いてください（7・#7、移す前の番号なら web-capture#3）: ${value}`);
  const projects = oldProjects(ctx, old[1]);
  if (projects.length > 1) throw new TpmError(`${old[1]} は 2 つ以上の project に当たります: ${projects.join('・')}。名の全体で書いてください（${projects[0] ?? ''}#${old[2]}）`);
  const hit = oldNumber(ctx, value);
  if (hit === undefined) throw new TpmError(`移す前の番号 ${value} に当たる件がありません（番号を振り直したのは、番号を残した project の外の件だけ。残した project の件は、番号のまま #${old[2]}）`);
  return hit;
}

/** 移す前の番号の project の名（全体か終わりの語）に当たる、番号を振り直した project。 */
function oldProjects(ctx: Pick<Context, 'state'>, name: string): string[] {
  const renumbered = readMark(ctx)?.renumbered ?? [];
  return [...new Set(renumbered.map(r => r.project))].filter(p => p === name || p.endsWith(`-${name}`));
}

/** `<project>#<元の番号>` が、移した時に振り直した件にただ 1 つ当たれば、その今の番号。当たらなければ（Key の `roster#330` など）undefined。 */
export function oldNumber(ctx: Pick<Context, 'state'>, value: string): number | undefined {
  const old = /^(.+)#([1-9]\d*)$/.exec(value);
  if (old?.[1] === undefined || old[2] === undefined) return undefined;
  const projects = oldProjects(ctx, old[1]);
  if (projects.length !== 1) return undefined;
  const was = Number(old[2]);
  return readMark(ctx)?.renumbered.find(r => r.project === projects[0] && r.was === was)?.n;
}

/** 件を書き直す。渡す件は、書いたままの値で読んだ物（requireIncident・readIncidentsAsWritten）か、作ったばかりの物にする。 */
export const writeIncident = (ctx: Pick<Context, 'state'>, incident: Incident): void => ledger(ctx).write(fileOf(incident.n), incident);

/**
 * 番号の件を書いたままの値で読み直し、change で触る欄だけを替えて書く。書いた後の件（前の名の値は新しい名に寄せた物）を返す。
 * readIncidents で読んだ件（前の名の値を寄せた物）を丸ごと書き戻すと、C2 より前の件の源と tag（pm-hand）が書き換わるので、件の書き替えはこれを通す（t-pdu8）。
 */
export function updateIncident(ctx: Pick<Context, 'state'>, n: number, change: (written: Incident) => Incident): Incident {
  const next = change(requireIncident(ctx, n));
  writeIncident(ctx, next);
  return currentIncident(next);
}

/**
 * 扱いを決める（tag・振る・調べない・済み）のは、件の project の TPM メンバーか Auditor だけ。ほかの project のメンバーなら止める。
 * Auditor は 1 つの project でだけ起こす決まりなので、どの project の件も決められる。
 */
export function requireOwnIncident(ctx: Pick<Context, 'state' | 'env'>, incidents: Incident[], isAuditor: boolean): void {
  if (isAuditor) return;
  const others = incidents.filter(i => i.project !== projectName(ctx));
  if (others.length > 0) throw new TpmError(`ほかの project の件です: ${others.map(i => `#${i.n}（${i.project}）`).join('・')}。どれも書き替えていません。扱いを決めるのは、件の project の TPM メンバーか Auditor です`);
}

/** tag の字。空白と , を含まない短い字にする（一覧で 1 語に見えるように）。 */
export function assertTags(tags: string[]): string[] {
  for (const tag of tags) {
    if (!/^[^\s,]{1,24}$/u.test(tag)) throw new TpmError(`tag は空白と , を含まない 24 字までにしてください: ${tag}`);
  }
  return [...new Set(tags)];
}

/** 台帳に書く物（番号・時刻・書いたメンバー・扱いは命令が決める）。 */
export type NewIncident = Pick<Incident, 'key' | 'source' | 'text'> & Partial<Pick<Incident, 'type' | 'tags' | 'msg' | 'severe' | 'flaky'>>;

/**
 * 台帳に 1 件足す。番号は、今の最大＋1 から、無い番号の file を「在れば失敗」で作って決める
 * （メンバーが同時に書いても同じ番号にならない）。
 */
export function addIncident(ctx: Context, fields: NewIncident): Incident {
  if (fields.text.trim() === '') throw new TpmError('起きた事実を 1 行で書いてください');
  requireLedger(ctx);
  const base = {
    at: ctx.now().toISOString(),
    project: projectName(ctx),
    team: basename(ctx.project),
    key: fields.key,
    ...actor(ctx.env),
    source: fields.source,
    ...(fields.type === undefined ? {} : { type: fields.type }),
    text: fields.text,
    tags: assertTags(fields.tags ?? []),
    ...(fields.msg === undefined ? {} : { msg: fields.msg }),
    severe: fields.severe ?? false,
    status: 'open' as const,
    ...(fields.flaky === undefined ? {} : { flaky: fields.flaky }),
  };
  const l = ledger(ctx);
  for (let n = Math.max(0, ...readIncidents(ctx).map(i => i.n)) + 1; ; n++) {
    const incident: Incident = { n, ...base };
    if (l.create(fileOf(n), incident)) return incident;
  }
}

/**
 * 未決の件に、同じ中身の続き（【end】の「残っている物」・`roster wait human --hand` の打ち直し）を寄せ、新しい件を作らない。
 * 続きの字（body）が件の事実にもう入っていれば、足さない。寄せた後の件を返す。
 */
export function foldIntoIncident(ctx: Context, incident: Incident, more: string, body: string): Incident {
  if (incident.text.includes(body.trim())) return incident;
  return updateIncident(ctx, incident.n, written => ({ ...written, text: `${written.text} ／ ${more}` }));
}

/** 件の 1 行（`#7 [深刻] 効率性 t-8zuk 11-21 09:53「…」tag: 権限`）。寄せない読みの件も、前の値（pm-hand）を今の値に寄せて出す（t-pdu8）。 */
export function incidentLine(written: Incident, here?: string): string {
  const i = currentIncident(written);
  const kind = i.type !== undefined ? INCIDENT_TYPES[i.type] : i.source === 'human-hand' ? 'HUMAN の手' : '残り';
  const extra = [
    ...(i.tags.length === 0 ? [] : [`tag: ${i.tags.join('・')}`]),
    ...(i.msg === undefined ? [] : [`msg: ${i.msg}`]),
    ...(i.timeline === undefined ? [] : [`時系列: ${i.timeline}`]),
    // ほかの project の件が混じる一覧（--all-projects・Auditor）では、件の記録をどの project の folder で読むかを出す。
    ...(here === undefined || i.project === here ? [] : [`project: ${i.project}`]),
    ...(i.status === 'open' ? [] : [`${STATUS_LABEL[i.status]}${[i.to, i.pr, i.lesson, i.why].filter(v => v !== undefined).map(v => `: ${v}`).join('')}`]),
  ];
  return `#${i.n}${i.severe ? ' [深刻]' : ''} ${kind} ${i.key} ${i.at.slice(5, 16).replace('T', ' ')}「${i.text}」${extra.map(e => ` ${e}`).join('')}`;
}

/** 同じ tag の、この件より前の件（「権限: これで 4 件目」を返すため）。 */
export function earlierWithTag(ctx: Context, incident: Incident, tag: string): Incident[] {
  return readIncidents(ctx).filter(i => i.n !== incident.n && i.tags.includes(tag));
}

/** tag ごとの件数の行（`権限: これで 4 件目（前: #2 t-8zuk・#4 t-3m36）`）。tag が無ければ空。寄せない読みの件も、tag を今の値に寄せて数える（t-pdu8）。 */
export function tagLines(ctx: Context, written: Incident): string[] {
  const incident = currentIncident(written);
  return incident.tags.map((tag) => {
    const before = earlierWithTag(ctx, incident, tag);
    return before.length === 0 ? `${tag}: 初めて` : `${tag}: これで ${before.length + 1} 件目（前: ${before.map(i => `#${i.n} ${i.key}`).join('・')}）`;
  });
}

/** 未決の件数の 1 行（TPM メンバーの名簿の終わりに出す。自分の project の件だけ）。未決が無ければ空。台帳が使えない間は、その訳の 1 行。 */
export function openLine(ctx: Context): string[] {
  const blocked = ledgerBlocked(ctx);
  if (blocked !== undefined) return [`台帳: ${blocked}`];
  const open = ownIncidents(ctx).filter(i => i.status === 'open');
  if (open.length === 0) return [];
  const severe = open.filter(i => i.severe).length;
  return [`台帳: 未決 ${open.length} 件${severe === 0 ? '' : `（深刻 ${severe}）`}。roster incident review で見る`];
}
