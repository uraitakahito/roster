// herdr の口（動かす口と見せる口）。動かすのは herdr-core の `hc`、見せるのは Herdr.app の `herdr-app do`。
// 宛先は `herdr:<名>`。名は名簿の Key から作る（hc の名は 1〜32 字の a-z 0-9 - _）。core の番号（t4）は起こし直しで替わりうるので、宛先にしない。
// 居場所は、label `herdr.space`（と `herdr.tab`）を付けた terminal。Herdr.app の窓は、その label を読んで space と tab に並べる。
// どの core に頼むかは、命令を打った環境（HC_SESSION など）で決まる（hc が読む。roster は渡さない）。
// core が動いていなければ、hc は初めの命令で core を起こし、その時の環境が terminal みなに渡る。
// だから hc には、残すと決めた変数だけの環境（CORE_ENV。PATH は cmux の道具の欄を抜く）を渡し、打った居場所の印を渡さない。
import { createHash } from 'node:crypto';
import { delimiter } from 'node:path';
import type { Exec, ExecResult } from '../exec.ts';
import { TpmError } from '../skill-sets.ts';
import type { Display, Identity, LaunchSpec, Runtime, View, Workspace } from './types.ts';

/** 宛先の頭。 */
const HEAD = 'herdr:';
/** hc の名の長さの上限。 */
const NAME_LIMIT = 32;
/** 長くて切った名の尻に足す、Key の hash の字の数（切った先が同じ Key どうしを分ける）。 */
const HASH_LENGTH = 8;
/** HC_SESSION が無い時に hc が使う core の名（socket は `default.sock`。その core の terminal には HC_SESSION が渡らない）。 */
const DEFAULT_SESSION = 'default';
/**
 * core に渡す環境変数（ほかは渡さない）: 利用者と shell・言葉・一時の folder・ssh の鍵の口、hc と Herdr.app の変数、Claude Code の設定の在り処。
 * 残す物を挙げるのは、打った居場所の印（cmux と端末の変数・roster の受け持ち・Claude Code の session・版を決める道具の変数）が、
 * 道具が変数を足すたびに漏れないようにするため。terminal の中は login の shell が設定を読むので、足りない物は shell が足す。
 */
const CORE_ENV = /^(?:HOME|USER|LOGNAME|SHELL|LANG|LC_.+|TMPDIR|SSH_AUTH_SOCK|PATH|HC_.+|XDG_.+|HERDR_.+|CLAUDE_CONFIG_DIR)$/;
/** core に渡さない PATH の欄: cmux が居場所ごとに足す道具（claude の wrapper など）。 */
const SEAT_PATH = /\/\.cmuxterm\/|\/cmux\.app\//;
/** hc の終了コード: 名指した terminal が無い。 */
const NOT_FOUND = 3;
/** herdr-app の終了コード: 窓（Herdr.app）が起きていない。 */
const NO_WINDOW = 2;
/**
 * herdr-app の誤り: 名指した space・tab が窓にまだ無い。窓は、hc run の後に少し遅れて居場所を作るので、起こした直後に当たる
 * （AI-95 の段 4 の 1 人目で、起こした直後の印が `no space "<名>"` で落ちた）。
 */
const NO_PLACE = /"error":\s*"no (?:space|tab) \\"/;
/** 同じ名の、終わった terminal を片付ける回の上限（起こし直しのたびに 1 つ残るだけなので、ふつうは 1 回）。 */
const SWEEP_LIMIT = 8;
/** 題と印を持つ label（見せる口が、題を作り直す時に読む）。 */
const LABEL = { space: 'herdr.space', tab: 'herdr.tab', title: 'roster.title', mark: 'roster.mark' } as const;

/** hc が答えない・誤りを返した。 */
export class HerdrDown extends TpmError {}

/** `hc ls --json` の 1 行。 */
interface Listed {
  address: string
  name?: string
}

/** `hc get --json` の答えのうち、使う欄。 */
interface Terminal extends Listed {
  state: string
  labels?: Record<string, string>
}

/** 名簿の Key（か題）から、hc の名を作る。使えない字は `-` に替える。上限より長ければ切り、尻に Key の hash を足す（切った先が同じ別の Key と重ねない）。 */
export function herdrName(key: string): string {
  const name = key.toLowerCase().replaceAll(/[^a-z0-9_-]+/g, '-').replaceAll(/^-+|-+$/g, '');
  if (name === '') throw new TpmError(`herdr の居場所の名を「${key}」から作れません（a-z・0-9・-・_ の字が要る）`);
  if (name.length <= NAME_LIMIT) return name;
  const hash = createHash('sha256').update(key).digest('hex').slice(0, HASH_LENGTH);
  return `${name.slice(0, NAME_LIMIT - HASH_LENGTH - 1).replace(/-+$/, '')}-${hash}`;
}

/** hc に渡す環境: 残すと決めた変数だけで、PATH からは cmux の欄を抜く（core を起こす回でも、起こしたメンバーに TPM メンバーの居場所の変数が渡らない）。 */
export function coreEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const kept = Object.fromEntries(Object.entries(env).filter(([name]) => CORE_ENV.test(name)));
  return env.PATH === undefined ? kept : { ...kept, PATH: env.PATH.split(delimiter).filter(dir => !SEAT_PATH.test(dir)).join(delimiter) };
}

/** その環境の命令が頼む core の名。 */
const sessionOf = (env: NodeJS.ProcessEnv): string => env.HC_SESSION || DEFAULT_SESSION;

/** 宛先 `herdr:<名>` の名。 */
const nameOf = (address: string): string => address.startsWith(HEAD) ? address.slice(HEAD.length) : address;

/** hc の誤り（stderr の `{"error":{"kind":…}}`）の種類。読めなければ undefined。 */
function errorKind(result: ExecResult): string | undefined {
  try {
    return (JSON.parse(result.stderr) as { error?: { kind?: string } }).error?.kind;
  }
  catch {
    return undefined;
  }
}

export class HerdrTransport implements Runtime, Display {
  private readonly exec: Exec;
  private readonly env: NodeJS.ProcessEnv;

  constructor(exec: Exec, env: NodeJS.ProcessEnv) {
    this.exec = exec;
    this.env = env;
  }

  /** hc を打つ。落ちても止めない（終了コードは呼ぶ側が読む）。 */
  private hc(args: string[]): ExecResult {
    return this.exec('hc', args, { env: coreEnv(this.env) });
  }

  /** hc を打ち、落ちたら誤りで止まる。 */
  private run(args: string[]): ExecResult {
    const result = this.hc(args);
    if (result.status !== 0) throw new HerdrDown(`hc ${args.join(' ')} が失敗しました: ${result.stderr.trim() || result.stdout.trim()}`);
    return result;
  }

  private json<T>(args: string[]): T {
    const result = this.run(args);
    try {
      return JSON.parse(result.stdout) as T;
    }
    catch {
      throw new HerdrDown(`hc ${args.join(' ')} の答えを JSON として読めません`);
    }
  }

  /** 名指した terminal。無ければ undefined。hc が答えない時は誤りで止まる。 */
  private get(name: string): Terminal | undefined {
    const args = ['get', name, '--json'];
    const result = this.hc(args);
    if (result.status === NOT_FOUND && errorKind(result) === 'not_found') return undefined;
    if (result.status !== 0) throw new HerdrDown(`hc ${args.join(' ')} が失敗しました: ${result.stderr.trim() || result.stdout.trim()}`);
    try {
      return JSON.parse(result.stdout) as Terminal;
    }
    catch {
      throw new HerdrDown(`hc ${args.join(' ')} の答えを JSON として読めません`);
    }
  }

  /**
   * 居場所を作る。命令は login の対話 shell 越しに動かす: terminal に渡るのは core の環境で、打った側の環境ではないので、
   * shell の設定（PATH・CLAUDE_CONFIG_DIR など）を読ませる。
   * 同じ名の終わった terminal（前に起こしたメンバーの残り）は、先に片付ける。同じ名が生きていれば、hc が断る。
   */
  launch(spec: LaunchSpec): string {
    const name = herdrName(spec.name ?? spec.title);
    this.sweep(name);
    const args = [
      'run',
      '--bg',
      '--json',
      '--no-parent',
      '--name',
      name,
      '--cwd',
      spec.cwd,
      '--label',
      `${LABEL.space}=${name}`,
      '--label',
      `${LABEL.tab}=${name}`,
      '--label',
      `${LABEL.title}=${spec.title}`,
      '--',
      this.env.SHELL ?? '/bin/zsh',
      '-lic',
      spec.command,
    ];
    const result = this.hc(args);
    if (result.status !== 0 && errorKind(result) === 'name_taken') throw new TpmError(`herdr に、同じ名（${name}）の居場所がもう動いています。roster close で閉じてから起こし直してください`);
    if (result.status !== 0) throw new HerdrDown(`hc run（${name}）が失敗しました: ${result.stderr.trim() || result.stdout.trim()}`);
    return `${HEAD}${name}`;
  }

  /** 今の core（HC_SESSION。無ければ default）で生きている terminal。名の無い物は、core の番号を名の代わりにする。 */
  list(): Workspace[] {
    return this.json<{ terminals?: Listed[] }>(['ls', '--json']).terminals?.map(t => ({ address: `${HEAD}${t.name || t.address}`, title: t.name || t.address })) ?? [];
  }

  /** terminal の id（`<core の名>/<core の番号>`）→ 宛先。今の core の分だけ（ほかの core の分は sees が外す）。 */
  workspacesById(): Map<string, Workspace> {
    const session = sessionOf(this.env);
    const terminals = this.json<{ terminals?: Listed[] }>(['ls', '--json']).terminals ?? [];
    return new Map(terminals.map(t => [`${session}/${t.address}`, { address: `${HEAD}${t.name || t.address}`, title: t.name || t.address }]));
  }

  sees(uuid: string): boolean {
    return uuid.startsWith(`${sessionOf(this.env)}/`);
  }

  alive(address: string): boolean {
    return this.get(nameOf(address))?.state === 'live';
  }

  read(address: string): string {
    return this.hc(['read', nameOf(address)]).stdout;
  }

  /** 居場所を閉じる（止めて、一覧から消す）。もう無ければ何もしない。 */
  stop(address: string): void {
    const name = nameOf(address);
    for (const verb of ['kill', 'rm']) {
      const result = this.hc([verb, name, '--json']);
      if (result.status === NOT_FOUND && errorKind(result) === 'not_found') return;
      if (result.status !== 0) throw new HerdrDown(`hc ${verb} ${name} が失敗しました: ${result.stderr.trim() || result.stdout.trim()}`);
    }
  }

  clear(address: string): boolean {
    return this.sweep(nameOf(address)) > 0;
  }

  /** 同じ名の、終わった terminal を一覧から消す。消した数を返す。 */
  private sweep(name: string): number {
    let swept = 0;
    for (; swept < SWEEP_LIMIT && this.get(name)?.state === 'finished'; swept++) this.run(['rm', name, '--json']);
    return swept;
  }

  self(): string {
    const id = this.env.HC_TERMINAL_ID;
    if (id === undefined || id === '') throw new TpmError('herdr の terminal の中で実行してください（HC_TERMINAL_ID がありません）');
    const terminal = this.get(id);
    if (terminal === undefined) throw new TpmError(`herdr に、この terminal（${id}）がありません`);
    return `${HEAD}${terminal.name || terminal.address}`;
  }

  seat(env: NodeJS.ProcessEnv): string | undefined {
    return env.HC_TERMINAL_ID === undefined || env.HC_TERMINAL_ID === '' ? undefined : `${sessionOf(env)}/${env.HC_TERMINAL_ID}`;
  }

  /** uuid は `<HC_SESSION（無ければ default）>/<core の番号>`（core ごとに分ける）、ref は今の宛先（hc に 1 度聞く。答えなければ無い）。 */
  identity(env: NodeJS.ProcessEnv): Identity {
    const kind = 'herdr.terminal';
    const id = env.HC_TERMINAL_ID;
    if (id === undefined || id === '') return { kind };
    const uuid = `${sessionOf(env)}/${id}`;
    try {
      const terminal = this.get(id);
      return terminal === undefined ? { kind, uuid } : { kind, ref: `${HEAD}${terminal.name || terminal.address}`, uuid };
    }
    catch {
      return { kind, uuid };
    }
  }

  /**
   * herdr-app do を打つ。窓（Herdr.app）が起きていない時と、窓に居場所（space・tab）がまだ無い時は、見せる先が無いだけなので何もしない
   * （題と印は label に持ってあり、起こされたメンバーが名乗る時にもう 1 度写す）。
   */
  private app(command: string, values: Record<string, string>): void {
    const args = ['do', command, ...Object.entries(values).flatMap(([k, v]) => [`--${k}`, v])];
    const result = this.exec('herdr-app', args);
    if (result.status === 0 || (result.status === NO_WINDOW && result.stderr.includes('no Herdr window'))) return;
    if (NO_PLACE.test(result.stderr) || NO_PLACE.test(result.stdout)) return;
    throw new TpmError(`herdr-app do ${command} が失敗しました: ${result.stderr.trim() || result.stdout.trim()}`);
  }

  /**
   * 題と印（役割の絵文字）は label に持ち、space の名（`<印> <題>`）に写す。待ちの字は tab の名に写す。
   * 色・説明・状態 model は、herdr に出す先が無いので何もしない（役割は、題の頭の印で見分ける）。
   * roster が起こしていない terminal（space の label が無い）には、窓に出す先が無いので、label に持つだけ。
   */
  present(address: string, view: View): void {
    const name = nameOf(address);
    const labels = [...(view.title === undefined ? [] : [`${LABEL.title}=${view.title}`]), ...(view.mark === undefined ? [] : [`${LABEL.mark}=${view.mark}`])];
    if (labels.length === 0 && view.wait === undefined) return;
    if (labels.length > 0) this.run(['label', name, ...labels, '--json']);
    const now = this.get(name)?.labels ?? {};
    const space = now[LABEL.space];
    if (space === undefined) return;
    if (labels.length > 0) this.app('space.rename', { id: space, name: [now[LABEL.mark], now[LABEL.title] ?? name].filter(Boolean).join(' ') });
    const tab = now[LABEL.tab];
    if (view.wait !== undefined && tab !== undefined) this.app('tab.rename', { id: tab, name: view.wait });
  }

  /** ページは、OS の既定の browser で開く（herdr の居場所の中では開かない）。 */
  open(_address: string, url: string): void {
    const result = this.exec('open', [url]);
    if (result.status !== 0) throw new TpmError(`open ${url} が失敗しました: ${result.stderr.trim()}`);
  }
}
