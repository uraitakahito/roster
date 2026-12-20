// cmux の adapter。連携の口を cmux の命令に写す。cmux の言葉（workspace・surface・サイドバー）はこのファイルの外に出さない。
import type { Exec, ExecResult } from '../exec.ts';
import { TpmError } from '../skill-sets.ts';
import type { Display, Identity, LaunchSpec, Runtime, View, Workspace } from './types.ts';

/** 状態の鍵ごとの見た目（protocol の「サイドバー」）。 */
const STATUS_STYLE: Record<'model' | 'wait', string[]> = {
  model: ['--icon', 'sparkle', '--priority', '90'],
  wait: ['--icon', 'hourglass', '--priority', '80'],
};

/** 起動の命令の上限（バイト）。超えると cmux は黙って実行しない。 */
const COMMAND_LIMIT = 1024;

/** 打ち直す前の待ち（ミリ秒）。長さが打ち直す回数の上限（初めの 1 度と合わせて 3 度まで）。 */
const RETRY_WAITS = [2_000, 5_000];

/** 打ち直す呼び 1 回の上限（ミリ秒）。ふだんの呼びは 0.03 秒ほど。過ぎたら切って、時間切れとして扱う。 */
const CALL_TIMEOUT = 10_000;

/** 1 つの CmuxTransport（1 process）が、打ち直しに使ってよい時間の合わせ（ミリ秒）: 落ちた呼びの長さ＋待ち＋次の呼びの見込み。 */
const RETRY_BUDGET = 30_000;

/** 落ちた呼びの出力から、打ち直してよい落ち方を見分ける。拒否は cmux に届いていない。時間切れは届いて終わったかもしれない。 */
function transient(r: ExecResult): 'refused' | 'timeout' | undefined {
  const text = `${r.stderr}\n${r.stdout}`;
  if (/Connection refused|Failed to connect to socket|ECONNREFUSED/.test(text)) return 'refused';
  // cmux の誤りの行そのものの字だけを見る（打った引数を写し返した字に当てない）。
  if (r.timedOut === true || /Command timed out/.test(text)) return 'timeout';
  return undefined;
}

/**
 * cmux が、cmux の外で起きた process を断った（cmux の既定。herdr の terminal など、cmux の子孫でない process から打った時）。
 * 居場所が在るかは答えていないので、「無い」と読まない。打ち直しても通らない。
 */
const outside = (r: ExecResult): boolean => /^(?:Error: )?ERROR: (?:Access denied|アクセスが拒否されました)/m.test(`${r.stderr}\n${r.stdout}`);

/** cmux が答えない（時間切れ・接続の拒否のまま打ち直しも尽きた・cmux の外から打って断られた）。 */
class CmuxDown extends TpmError {}

/** 打ち直しの差し替え（試験と、hook の中で打ち直さない時）。 */
export interface CmuxRetry {
  /** false なら打ち直さず、呼びの上限も付けない（cmux が終わりを待つ hook。roster banner）。既定は true。 */
  retry?: boolean
  /** 今の時刻（ミリ秒）。 */
  now?: () => number
  /** 待つ（同期）。 */
  sleep?: (ms: number) => void
}

const sleepSync = (ms: number): void => {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
};

/**
 * cmux で居場所（workspace）を作り、状態をサイドバーに出す adapter。
 * cmux が時間切れ・接続の拒否で落ちたら、間を空けて打ち直す（監査 3 の R20 (b)。負荷の高い時の短い揺れで、判定や頼みが止まらないように）。
 * 数分続く落ちは打ち直しでは通らず、今までどおり止まる。
 */
export class CmuxTransport implements Runtime, Display {
  readonly banner = 'cmux-hook';
  private readonly exec: Exec;
  private readonly retry: boolean;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => void;
  /** この process で、落ちた呼びと打ち直しの待ちに使った時間。 */
  private spent = 0;

  constructor(exec: Exec, options: CmuxRetry = {}) {
    this.exec = exec;
    this.retry = options.retry ?? true;
    this.now = options.now ?? Date.now;
    this.sleep = options.sleep ?? sleepSync;
  }

  self(): string {
    const caller = (this.json(['identify']) as { caller?: { workspace_ref?: string } }).caller;
    if (!caller?.workspace_ref) throw new TpmError('cmux identify が自分の workspace を返しません（cmux の中で動かしてください）');
    return caller.workspace_ref;
  }

  /** cmux が terminal に渡す、居場所の UUID。 */
  seat(env: NodeJS.ProcessEnv): string | undefined {
    return env.CMUX_WORKSPACE_ID?.trim() || undefined;
  }

  /**
   * ref は cmux に 1 度だけ聞き（打ち直さない。session の登録の hook を待たせないため）、uuid は環境変数から読む。
   * cmux が答えない・cmux の外で動いている時は、ref が無い。
   */
  identity(env: NodeJS.ProcessEnv): Identity {
    const uuid = this.seat(env);
    let ref: string | undefined;
    try {
      const r = this.exec('cmux', ['--json', 'identify']);
      const got = r.status === 0 ? (JSON.parse(r.stdout) as { caller?: { workspace_ref?: unknown } }).caller?.workspace_ref : undefined;
      if (typeof got === 'string' && got !== '') ref = got;
    }
    catch {
      // 読めなければ ref は無い。
    }
    return { kind: 'cmux.workspace', ...(ref === undefined ? {} : { ref }), ...(uuid === undefined ? {} : { uuid }) };
  }

  launch(options: LaunchSpec): string {
    if (Buffer.byteLength(options.command) > COMMAND_LIMIT) {
      throw new TpmError(`起動の命令が ${COMMAND_LIMIT} バイトを超えています（cmux は黙って実行しません）: ${options.command}`);
    }
    const description = options.description === undefined ? [] : ['--description', options.description];
    // 作り終えてから時間切れになっていれば、打ち直すと居場所が 2 つになる。拒否の時だけ打ち直し、呼びの上限も付けない（名簿に載らない居場所を残さない）。
    const created = this.json(['workspace', 'create', '--name', options.title, '--cwd', options.cwd, '--command', options.command, '--focus', 'false', ...description], { once: true }) as { workspace_ref?: string };
    if (!created.workspace_ref) throw new TpmError('cmux workspace create が workspace を返しません');
    return created.workspace_ref;
  }

  list(): Workspace[] {
    const list = this.json(['workspace', 'list']) as { workspaces?: { ref: string, title: string }[] };
    return (list.workspaces ?? []).map(w => ({ address: w.ref, title: w.title }));
  }

  /** 居場所の UUID（cmux の通知の workspaceId）→ 宛先と題。通知の hook が、名簿の宛先と突き合わせるのに使う。 */
  workspacesById(): Map<string, Workspace> {
    const list = this.json(['workspace', 'list', '--id-format', 'both']) as { workspaces?: { id: string, ref: string, title: string }[] };
    return new Map((list.workspaces ?? []).map(w => [w.id, { address: w.ref, title: w.title }]));
  }

  /**
   * 宛先を名指して聞く（`workspace list` は窓 1 つぶんなので、別の窓の居場所は一覧では見えない）。出た字は読まない。
   * cmux が答えない（時間切れ・接続の拒否）時は、打ち直した後に誤りで止まる（無いとは決めない）。cmux の外から打って断られた時も同じ（打ち直さない）。ほかの落ち方（その居場所が無い）は false。
   */
  alive(address: string): boolean {
    try {
      this.run(['sidebar-state', '--workspace', address]);
      return true;
    }
    catch (e) {
      if (e instanceof CmuxDown) throw e;
      return false;
    }
  }

  /**
   * 説明と題、色、状態（model・wait）の順に見せる。初めに落ちた所で止まる（cmux が答えない時に、残りを 1 つずつ待たない）。
   * 題を先にするのは、通知のバナーの hook が居場所と名簿を突き合わせる鍵だから。状態は state が持つので、居場所の字は飾り。
   * 状態は、cmux が命令を打った居場所に出す（宛先は渡せない）。roster は、自分の居場所の状態だけを出す。
   */
  present(address: string, view: View): void {
    // 題は説明の後に替える（説明の命令が落ちたら題は前のまま。名簿の題と揃ったままにする）。
    if (view.description !== undefined) this.workspaceAction(address, view.description === null ? ['clear-description'] : ['set-description', '--description', view.description]);
    if (view.title !== undefined) this.run(['workspace', 'rename', address, '--title', view.title]);
    if (view.color !== undefined) this.workspaceAction(address, ['set-color', '--color', view.color]);
    if (view.model !== undefined) this.run(['set-status', 'model', view.model, ...STATUS_STYLE.model]);
    if (view.wait !== undefined) this.run(['set-status', 'wait', view.wait, ...STATUS_STYLE.wait]);
  }

  /** 居場所の右クリックの操作（色・説明）を、名指した居場所に打つ。 */
  private workspaceAction(address: string, action: string[]): void {
    this.run(['workspace-action', '--workspace', address, '--action', ...action]);
  }

  open(address: string, url: string): void {
    this.run(['open', url, '--workspace', address], { once: true });
  }

  read(address: string): string {
    return this.exec('cmux', ['read-screen', '--workspace', address]).stdout;
  }

  stop(address: string): void {
    // 中で Claude Code が動いているので --force が要る（無いと confirmation_required で断られる）。
    // 閉じ終えてから時間切れになっていれば、打ち直すと「居場所が無い」で落ちる。拒否の時だけ打ち直す。
    this.run(['workspace', 'close', address, '--force'], { once: true });
  }

  /**
   * cmux を打つ。時間切れ・接続の拒否なら、RETRY_WAITS を空けて打ち直す。
   * once（2 度打つと違う答えになる命令）は、拒否（cmux に届いていない）の時だけ打ち直し、呼びの上限も付けない。
   * 打ち直すのは、使った時間＋待ち＋次の呼びの見込みが RETRY_BUDGET に収まる時だけ。
   */
  private run(args: string[], options: { once?: boolean } = {}): ExecResult {
    const once = options.once === true;
    const limit = this.retry && !once ? { timeout: CALL_TIMEOUT } : {};
    for (let attempt = 1; ; attempt++) {
      const started = this.now();
      const r = this.exec('cmux', args, limit);
      if (r.status === 0) return r;
      const took = this.now() - started;
      this.spent += took;
      const kind = transient(r);
      const wait = RETRY_WAITS[attempt - 1];
      const next = once ? took : CALL_TIMEOUT;
      const again = this.retry && wait !== undefined && (kind === 'refused' || (kind === 'timeout' && !once))
        && this.spent + wait + next <= RETRY_BUDGET;
      if (!again) {
        const times = attempt > 1 ? `（${attempt} 度打ちました）` : '';
        const message = `cmux ${args.join(' ')} が失敗しました（${r.status}）: ${(r.stderr || r.stdout).trim()}${times}`;
        if (outside(r)) throw new CmuxDown(`${message}\ncmux の居場所には、cmux の中の session からしか届きません（この session は cmux の外）`);
        throw kind === undefined ? new TpmError(message) : new CmuxDown(message);
      }
      this.spent += wait;
      this.sleep(wait);
    }
  }

  private json(args: string[], options: { once?: boolean } = {}): unknown {
    const out = this.run(['--json', ...args], options).stdout;
    try {
      return JSON.parse(out);
    }
    catch {
      throw new TpmError(`cmux ${args.join(' ')} の出力を JSON として読めません: ${out.trim()}`);
    }
  }
}
