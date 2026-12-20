// 命令が動くときの周り: どの project の設定と状態を使い、どの道具の adapter を使うか。
import { realpathSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { ArtifactShelfClient } from '../gen/artifact-shelf-client/dist-types/index.js';
import type { CastlistClient } from '../gen/castlist-client/dist-types/index.js';
import type { FourKeysClient } from '../gen/four-keys-client/dist-types/index.js';
import type { PagetrayClient } from '../gen/pagetray-client/dist-types/index.js';
import { castlistClient } from './castlist.ts';
import { artifactShelfClient, pagetrayClient } from './commands/store.ts';
import { composeRolesConfig, composeSkillSets, type RolesConfig } from './config.ts';
import { settleConfigFolders } from './config-folders.ts';
import { fourKeysClient } from './four-keys.ts';
import { actor } from './evidence.ts';
import { exec as realExec, type Exec } from './exec.ts';
import { realProcs, type Procs } from './mail.ts';
import type { Mailroom } from './mailroom/types.ts';
import { migrateLegacyJson, State, stateDir } from './state.ts';
import { RecordedTracker } from './tracker/recorded.ts';
import { RoutedTracker } from './tracker/routed.ts';
import type { Tracker } from './tracker/types.ts';
import { CmuxTransport } from './transport/cmux.ts';
import { FileTransport } from './transport/file.ts';
import { HerdrTransport } from './transport/herdr.ts';
import { both, portsOf } from './transport/ports.ts';
import type { Ports } from './transport/types.ts';
import type { Transport } from './config.ts';
import { assertNoLegacyWorkspace, envOf } from './env.ts';

/** 生成した client を作る関数（server ごと。試験は偽の HTTP の handler を持つ client を作る物に替える）。 */
export interface Clients {
  /** castlist の URL から、生成した castlist の client を作る（castlist.ts の castlistClient）。 */
  castlist: (url: string) => CastlistClient
  /** 置き場（ページと file）の URL から、生成した artifact-shelf の client を作る（commands/store.ts の artifactShelfClient）。 */
  artifactShelf: (url: string) => ArtifactShelfClient
  /** メッセージの記録の URL から、生成した pagetray の client を作る（commands/store.ts の pagetrayClient）。 */
  pagetray: (url: string) => PagetrayClient
  /** four-keys の URL から、生成した four-keys の client を作る（four-keys.ts の fourKeysClient）。 */
  fourKeys: (url: string) => FourKeysClient
}

/** 命令が動くときの周り。命令はみなこれを受け取り、試験では偽物の道具を入れて組む。 */
export interface Context {
  /** TPM メンバーを起こした folder。設定（ここと直下の folder の .claude/roles/config.jsonc）と状態はここで決まる。 */
  project: string
  /** project の folder とその直下の folder の設定を合わせた物。 */
  config: RolesConfig
  state: State
  /** 居場所の口の表（宛先の頭で口を選ぶ。起こす・生き死に・閉じる・見せる）。 */
  ports: Ports
  tracker: Tracker
  env: NodeJS.ProcessEnv
  exec: Exec
  /** この roster の repo（<root>/cli/src/context.ts にある）。 */
  root: string
  /** core のほかに足す skill セット（合わせた設定の skill-sets）。 */
  skillSets: string[]
  /** 待つ（試験で替える）。 */
  sleep: (ms: number) => Promise<void>
  /** 今の時刻（試験で替える）。 */
  now: () => Date
  /** 生成した client を作る関数（castlist・artifact-shelf・pagetray に送る物は、みなこれで作った client で送る。試験は偽の HTTP を差し込む）。 */
  clients: Clients
  /**
   * 配りの口（NATS JetStream。メンバーどうしのメッセージは、いつもこれで運ぶ）。要る時に 1 度だけ作る（使わない命令は、NATS の client を読まない）。
   * 試験は、試験用の口（mailroom/memory.ts）を返す物に替える。
   */
  mailroom: () => Promise<Mailroom>
  /** process を見る・止める口（名乗りが効いているか・待つ命令を止める。試験で替える）。 */
  procs: Procs
  /** 命令の結果に、返す行のほかに出す字（送る前の検査が、通す時に本文を出す。試験で替える）。 */
  print: (lines: string[]) => void
}

/** 設定の transport → 新しい居場所を起こす口の、宛先の頭。 */
export const LAUNCH_HEAD: Record<Transport, string> = { cmux: 'workspace', herdr: 'herdr', file: 'file' };

/** NATS の URL の既定（roster と同じ host の中）。 */
export const DEFAULT_NATS_URL = 'nats://127.0.0.1:4222';

/** 作った配りの口（命令の終わりに閉じる）。 */
const opened = new Set<Mailroom>();

/** NATS の口を作る。NATS の client は、ここで初めて読む。space は、同じ NATS を使う project を分ける名（状態の folder の名）。 */
async function openMailroom(url: string, space: string): Promise<Mailroom> {
  const { NatsMailroom } = await import('./mailroom/nats.ts');
  const room = new NatsMailroom(url, space);
  opened.add(room);
  return room;
}

/** 作った配りの口をみな閉じる（取り置いたままの物は返る）。命令の終わりに呼ぶ。誤りは投げない。 */
export async function mailroomsClosed(): Promise<void> {
  const rooms = [...opened];
  opened.clear();
  await Promise.all(rooms.map(room => room.close().catch(() => undefined)));
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => {
  setTimeout(resolve, ms);
});

/**
 * 周りを組む。project は $ROSTER_PROJECT（メンバーは起こされるときに渡される）、無ければ今いる folder。
 * file の連携での自分の宛先は $ROSTER_ADDRESS（無ければ file:tpm）。
 */
export function createContext(env: NodeJS.ProcessEnv = process.env, cwd: string = process.cwd(), exec: Exec = realExec): Context {
  assertNoLegacyWorkspace(env);
  const project = realpathSync(envOf(env, 'PROJECT') || cwd);
  const root = join(import.meta.dirname, '..', '..');
  const config = composeRolesConfig(project);
  const state = new State(stateDir(project, env));
  migrateLegacyJson(state.dir);
  // folders に書いた folder の控え: 前に読めた設定が消えたら止め、初めての読み飛ばしを guard.jsonl に残す（t-3sew）。
  settleConfigFolders(config, state, env);
  // 居場所の口の表（宛先の頭 → 口）。cmux と herdr の口は、いつも持つ（設定が cmux のままでも、roster assign --on herdr で起こしたメンバーの宛先を引ける）。
  // 試験の口（file）は、設定で選んだ時だけ持つ。新しい居場所は、設定の transport の口で起こす（roster assign --on で、起こすたびに替えられる）。
  const ports = portsOf({
    workspace: both(new CmuxTransport(exec)),
    herdr: both(new HerdrTransport(exec, env)),
    ...(config.transport === 'file' ? { file: both(new FileTransport(state, envOf(env, 'ADDRESS') || 'file:tpm')) } : {}),
    // herdr の terminal は、cmux の居場所で起こした core から cmux の変数を受け継ぎうる（逆は無い）。印が 2 つ立てば、herdr の中に居る。
  }, LAUNCH_HEAD[config.transport], 'herdr');
  // 課題管理への書き込みは tracker.jsonl に残す。
  const tracker = new RecordedTracker(new RoutedTracker(config.trackers, exec), state, actor(env));
  let room: Promise<Mailroom> | undefined;
  return {
    project,
    config,
    state,
    ports,
    tracker,
    env,
    exec,
    root,
    skillSets: composeSkillSets(config.sources, root),
    sleep,
    now: () => new Date(),
    clients: { castlist: url => castlistClient(url), artifactShelf: url => artifactShelfClient(url), pagetray: url => pagetrayClient(url), fourKeys: url => fourKeysClient(url) },
    // 作るのに失敗した時（NATS の client を読めない）は、失敗を覚えたままにしない（次に呼ばれた時に、作り直す）。
    mailroom: () => room ??= openMailroom(envOf(env, 'NATS_URL') || DEFAULT_NATS_URL, basename(state.dir)).catch((e: unknown) => {
      room = undefined;
      throw e;
    }),
    procs: realProcs,
    print: lines => console.log(lines.join('\n')),
  };
}
