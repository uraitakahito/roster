// 試験用の adapter。居場所・状態を、状態の folder の下のファイルに書くだけ（命令は動かさない）。
// cmux 無しで決まりの 1 周を試すためと、連携の口が cmux の形に寄りすぎていないかを確かめるためにある。
import type { State } from '../state.ts';
import type { Workspace, WorkspaceLabel, SpawnOptions, StatusKey, Transport } from './types.ts';

interface FileWorkspace extends Workspace {
  cwd: string
  command: string
  description?: string
  color?: string
}

/** 居場所の見た目（題・説明・色）。試験が読む。 */
export interface WorkspaceLook extends WorkspaceLabel {
  color?: string
}

const DIR = 'file-transport';
/** 居場所の記録の folder（1 つ 1 file）。folder の名は前の名 seats のまま替えない（状態の folder の名なので）。 */
const WORKSPACES = `${DIR}/seats`;
/** 宛先（file:3 など）をファイルの名に使える字にする。 */
const fileName = (address: string): string => address.replaceAll(/[^A-Za-z0-9._-]/g, '-');

/** 居場所・状態を、状態の folder の下のファイルに書く adapter（試験用）。 */
export class FileTransport implements Transport {
  private readonly state: State;
  private readonly self: string;

  /** self は自分の宛先。 */
  constructor(state: State, self: string) {
    this.state = state;
    this.self = self;
  }

  whoami(): string {
    return this.self;
  }

  spawn(options: SpawnOptions): string {
    const n = (this.state.read<number>(`${DIR}/next.jsonc`) ?? 1);
    this.state.write(`${DIR}/next.jsonc`, n + 1);
    const workspace: FileWorkspace = { address: `file:${n}`, ...options };
    this.state.write(`${WORKSPACES}/${fileName(workspace.address)}.jsonc`, workspace);
    return workspace.address;
  }

  /** 居場所で動かすはずだった命令（試験が読む）。 */
  command(address: string): string | undefined {
    return this.state.read<FileWorkspace>(`${WORKSPACES}/${fileName(address)}.jsonc`)?.command;
  }

  workspaces(): Workspace[] {
    return this.state.list(WORKSPACES)
      .map(name => this.state.read<FileWorkspace>(`${WORKSPACES}/${name}.jsonc`))
      .filter(s => s !== undefined)
      .map(s => ({ address: s.address, title: s.title }));
  }

  /** 起こした居場所か、状態を見せた居場所（起こされていない TPM メンバー）なら、在る。 */
  alive(address: string): boolean {
    return this.command(address) !== undefined || this.status(address) !== undefined;
  }

  /** 居場所に見せた状態（鍵 → 字。試験が読む）。居場所の口には無い。 */
  status(address: string): Record<string, string> | undefined {
    return this.state.read<Record<string, string>>(`${DIR}/status/${fileName(address)}.jsonc`);
  }

  setTitle(title: string): void {
    const file = `${WORKSPACES}/${fileName(this.self)}.jsonc`;
    const workspace = this.state.read<FileWorkspace>(file);
    // 起こされていない居場所（TPM メンバー）は一覧に載らないので、題を覚える先が無い。
    if (workspace !== undefined) this.state.write(file, { ...workspace, title });
  }

  relabel(address: string, label: WorkspaceLabel): void {
    const file = `${WORKSPACES}/${fileName(address)}.jsonc`;
    const workspace = this.state.read<FileWorkspace>(file);
    if (workspace === undefined) return;
    // 説明の無い label は、前の説明を消す。
    delete workspace.description;
    this.state.write(file, { ...workspace, ...label });
  }

  setColor(address: string, color: string): void {
    const file = `${WORKSPACES}/${fileName(address)}.jsonc`;
    const workspace = this.state.read<FileWorkspace>(file);
    if (workspace !== undefined) this.state.write(file, { ...workspace, color });
  }

  /** 居場所の見た目（試験が読む）。居場所が無ければ undefined。 */
  look(address: string): WorkspaceLook | undefined {
    const workspace = this.state.read<FileWorkspace>(`${WORKSPACES}/${fileName(address)}.jsonc`);
    if (workspace === undefined) return undefined;
    const { title, description, color } = workspace;
    return { title, ...(description === undefined ? {} : { description }), ...(color === undefined ? {} : { color }) };
  }

  setStatus(key: StatusKey, text: string): void {
    this.state.write(`${DIR}/status/${fileName(this.self)}.jsonc`, { ...this.status(this.self), [key]: text });
  }

  screen(): string {
    return '';
  }

  show(url: string): void {
    this.state.append(`${DIR}/shown.jsonl`, { at: this.self, url });
  }

  close(address: string): void {
    this.state.remove(`${WORKSPACES}/${fileName(address)}.jsonc`);
    this.state.remove(`${DIR}/status/${fileName(address)}.jsonc`);
  }
}
