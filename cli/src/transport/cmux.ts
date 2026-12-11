// cmux の adapter。連携の口を cmux の命令に写す。cmux の言葉（workspace・surface・サイドバー）はこのファイルの外に出さない。
import type { Exec, ExecResult } from '../exec.ts';
import { TpmError } from '../skill-sets.ts';
import type { Workspace, WorkspaceLabel, SpawnOptions, StatusKey, Transport } from './types.ts';

/** 状態の鍵ごとの見た目（protocol の「サイドバー」）。 */
const STATUS_STYLE: Record<StatusKey, string[]> = {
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
export class CmuxTransport implements Transport {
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

  whoami(): string {
    const caller = (this.json(['identify']) as { caller?: { workspace_ref?: string } }).caller;
    if (!caller?.workspace_ref) throw new TpmError('cmux identify が自分の workspace を返しません（cmux の中で動かしてください）');
    return caller.workspace_ref;
  }

  spawn(options: SpawnOptions): string {
    if (Buffer.byteLength(options.command) > COMMAND_LIMIT) {
      throw new TpmError(`起動の命令が ${COMMAND_LIMIT} バイトを超えています（cmux は黙って実行しません）: ${options.command}`);
    }
    const description = options.description === undefined ? [] : ['--description', options.description];
    // 作り終えてから時間切れになっていれば、打ち直すと居場所が 2 つになる。拒否の時だけ打ち直し、呼びの上限も付けない（名簿に載らない居場所を残さない）。
    const created = this.json(['workspace', 'create', '--name', options.title, '--cwd', options.cwd, '--command', options.command, '--focus', 'false', ...description], { once: true }) as { workspace_ref?: string };
    if (!created.workspace_ref) throw new TpmError('cmux workspace create が workspace を返しません');
    return created.workspace_ref;
  }

  workspaces(): Workspace[] {
    const list = this.json(['workspace', 'list']) as { workspaces?: { ref: string, title: string }[] };
    return (list.workspaces ?? []).map(w => ({ address: w.ref, title: w.title }));
  }

  /** 居場所の UUID（cmux の通知の workspaceId）→ 宛先と題。通知の hook が、名簿の宛先と突き合わせるのに使う。 */
  workspacesById(): Map<string, Workspace> {
    const list = this.json(['workspace', 'list', '--id-format', 'both']) as { workspaces?: { id: string, ref: string, title: string }[] };
    return new Map((list.workspaces ?? []).map(w => [w.id, { address: w.ref, title: w.title }]));
  }

  status(address: string): Record<string, string> | undefined {
    const r = this.exec('cmux', ['sidebar-state', '--workspace', address]);
    if (r.status !== 0) return undefined;
    const status: Record<string, string> = {};
    for (const line of r.stdout.split('\n')) {
      // 状態の行は「  wait=作業中: 読む icon=hourglass priority=80」の形（頭に空白 2 つ）。
      const m = /^ {2}([a-z_]+)=(.*)$/.exec(line);
      if (m?.[1] === undefined || m[2] === undefined) continue;
      const icon = m[2].lastIndexOf(' icon=');
      status[m[1]] = icon === -1 ? m[2] : m[2].slice(0, icon);
    }
    return status;
  }

  setTitle(title: string): void {
    this.run(['workspace', 'rename', this.whoami(), '--title', title]);
  }

  relabel(address: string, label: WorkspaceLabel): void {
    // 題は最後に替える（説明の命令が落ちたら題は前のまま。名簿の題と揃ったままにする）。
    this.workspaceAction(address, label.description === undefined ? ['clear-description'] : ['set-description', '--description', label.description]);
    this.run(['workspace', 'rename', address, '--title', label.title]);
  }

  setColor(address: string, color: string): void {
    this.workspaceAction(address, ['set-color', '--color', color]);
  }

  /** 居場所の右クリックの操作（色・説明）を、名指した居場所に打つ。 */
  private workspaceAction(address: string, action: string[]): void {
    this.run(['workspace-action', '--workspace', address, '--action', ...action]);
  }

  setStatus(key: StatusKey, text: string): void {
    this.run(['set-status', key, text, ...STATUS_STYLE[key]]);
  }

  screen(address: string): string {
    return this.exec('cmux', ['read-screen', '--workspace', address]).stdout;
  }

  show(url: string): void {
    this.run(['open', url, '--workspace', this.whoami()], { once: true });
  }

  close(address: string): void {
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
        throw new TpmError(`cmux ${args.join(' ')} が失敗しました（${r.status}）: ${(r.stderr || r.stdout).trim()}${times}`);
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
