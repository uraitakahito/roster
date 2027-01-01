// 命令が動くときの周り: どの project の設定と状態を使い、どの道具の adapter を使うか。
import { existsSync, realpathSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { ArtifactShelfClient } from '../gen/artifact-shelf-client/dist-types/index.js';
import type { CastlistClient } from '../gen/castlist-client/dist-types/index.js';
import type { FourKeysClient } from '../gen/four-keys-client/dist-types/index.js';
import type { LocalIssuesClient } from '../gen/local-issues-client/dist-types/index.js';
import type { MessageRecordsClient } from '../gen/message-records-client/dist-types/index.js';
import type { ResourceSchedulerClient } from '../gen/resource-scheduler-client/dist-types/index.js';
import { castlistClient } from './castlist.ts';
import { artifactShelfClient, messageRecordsClient } from './commands/store.ts';
import { composeSkillSets, type RolesConfig } from './config.ts';
import { composeWithOrg } from './org-infra.ts';
import { settleConfigFolders } from './config-folders.ts';
import { fourKeysClient } from './four-keys.ts';
import { localIssuesClient } from './local-issues.ts';
import { resourceSchedulerClient } from './resource-scheduler.ts';
import { actor } from './evidence.ts';
import { exec as realExec, type Exec } from './exec.ts';
import { realProcs, type Procs } from './mail.ts';
import type { Mailroom } from './mailroom/types.ts';
import { migrateLegacyJson, State } from './state.ts';
import { findOrg, orgStateDir } from './org.ts';
import type { RoleRecord } from './roster.ts';
import { rowKeyOf } from './self.ts';
import { LocalTracker } from './tracker/local.ts';
import { jiraTracker } from './tracker/outside.ts';
import { RecordedTracker } from './tracker/recorded.ts';
import { RoutedTracker } from './tracker/routed.ts';
import type { Tracker } from './tracker/types.ts';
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
  /** メッセージの記録の URL から、生成した message-records の client を作る（commands/store.ts の messageRecordsClient）。 */
  messageRecords: (url: string) => MessageRecordsClient
  /** four-keys の URL から、生成した four-keys の client を作る（four-keys.ts の fourKeysClient）。 */
  fourKeys: (url: string) => FourKeysClient
  /** local-issues の URL から、生成した local-issues の client を作る（local-issues.ts の localIssuesClient）。 */
  localIssues: (url: string) => LocalIssuesClient
  /** resource-scheduler の URL から、生成した resource-scheduler の client を作る（resource-scheduler.ts の resourceSchedulerClient）。 */
  resourceScheduler: (url: string) => ResourceSchedulerClient
}

/** 命令が動くときの周り。命令は全てこれを受け取り、試験では偽物の道具を入れて組む。 */
export interface Context {
  /** 自分の班の project の folder（名簿の行の team。無ければ $ROSTER_PROJECT か組織の project。createContext）。設定（ここと直下の folder の .claude/roles/config.jsonc）はここで決まる。状態の folder は組織の物（state）。 */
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
  /** 生成した client を作る関数（castlist・artifact-shelf・message-records に送る物は、全てこれで作った client で送る。試験は偽の HTTP を差し込む）。 */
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
export const LAUNCH_HEAD: Record<Transport, string> = { herdr: 'herdr', file: 'file' };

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

/** 作った配りの口を全て閉じる（取り置いたままの物は返る）。命令の終わりに呼ぶ。誤りは投げない。 */
export async function mailroomsClosed(): Promise<void> {
  const rooms = [...opened];
  opened.clear();
  await Promise.all(rooms.map(room => room.close().catch(() => undefined)));
}

/**
 * 周りの課題管理: Key の形で道具を選び（tracker/routed.ts）、書き込みを tracker.jsonl に残す（tracker/recorded.ts）。
 * ローカルの課題の道具（tracker/local.ts）は、渡した clients の local-issues の client で送る（試験は clients を替えて、この関数で組み直す）。
 */
export function trackerOf(ctx: Pick<Context, 'config' | 'exec' | 'env' | 'state' | 'clients'>): Tracker {
  const { config, exec, env, state, clients } = ctx;
  return new RecordedTracker(new RoutedTracker(config.trackers, exec, () => jiraTracker(exec, env, state), () => new LocalTracker({ env, clients })), state, actor(env));
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => {
  setTimeout(resolve, ms);
});

/**
 * 周りを組む（t-wr54 の PR 3）。状態の folder は組織に 1 つ: $ROSTER_STATE（起こされたメンバーは、起こした側と同じ folder を受け取る）、
 * 無ければ $ROSTER_PROJECT か今いる folder から組織を探して選ぶ（org.ts。HUMAN の terminal の命令・roster が起こしていない session）。
 * project（設定・課題管理・infra の持ち主を読む班）は、自分の名簿の行の team。行が無ければ $ROSTER_PROJECT、それも無ければ組織の project。
 * file の連携での自分の宛先は $ROSTER_ADDRESS（無ければ file:tpm）。
 */
export function createContext(env: NodeJS.ProcessEnv = process.env, cwd: string = process.cwd(), exec: Exec = realExec): Context {
  assertNoLegacyWorkspace(env);
  const given = envOf(env, 'PROJECT');
  const here = realpathSync(given || cwd);
  const org = envOf(env, 'STATE') ? undefined : findOrg(here);
  const state = new State(orgStateDir(org ?? here, env));
  const key = rowKeyOf(env);
  const team = key === undefined ? undefined : state.read<Pick<RoleRecord, 'team'>>(`roles/${key.replaceAll(/[^A-Za-z0-9._-]/g, '_')}.jsonc`)?.team;
  const project = team !== undefined && existsSync(team) ? realpathSync(team) : given ? here : org ?? here;
  const root = join(import.meta.dirname, '..', '..');
  // 組織の守り（infra と mcp の守り）を重ねて読む。org は findOrg を呼んだ時だけ（メンバーは $ROSTER_STATE を受け取り、控えに書いた組織を読む。local-13）。
  const config = composeWithOrg(project, state, env, org);
  migrateLegacyJson(state.dir);
  // folders に書いた folder の控え: 初めての読み飛ばしを guard.jsonl に残す（t-3sew。前に読めた設定が消えても、local-13 の段 5 から止めない）。
  settleConfigFolders(config, state, env);
  // 居場所の口の表（宛先の頭 → 口）。herdr の口は、いつも持つ。試験の口（file）は、設定で選んだ時だけ持つ。
  // 新しい居場所は、設定の transport の口で起こす。前のバージョンの口（cmux。宛先の頭は workspace）は外した: 名簿に残るその宛先は、口が無いので「居ない」と読む。
  const ports = portsOf({
    herdr: both(new HerdrTransport(exec, env)),
    ...(config.transport === 'file' ? { file: both(new FileTransport(state, envOf(env, 'ADDRESS') || 'file:tpm')) } : {}),
  }, LAUNCH_HEAD[config.transport]);
  const clients: Clients = { castlist: url => castlistClient(url), artifactShelf: url => artifactShelfClient(url), messageRecords: url => messageRecordsClient(url), fourKeys: url => fourKeysClient(url), localIssues: url => localIssuesClient(url), resourceScheduler: url => resourceSchedulerClient(url) };
  // 課題管理への書き込みは tracker.jsonl に残す。
  const tracker = trackerOf({ config, exec, env, state, clients });
  let room: Promise<Mailroom> | undefined;
  const natsUrl = envOf(env, 'NATS_URL') || DEFAULT_NATS_URL;
  const mailroom = (): Promise<Mailroom> => room ??= openMailroom(natsUrl, basename(state.dir)).catch((e: unknown) => {
    room = undefined;
    throw e;
  });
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
    clients,
    // 作るのに失敗した時（NATS の client を読めない）は、失敗を覚えたままにしない（次に呼ばれた時に、作り直す）。
    mailroom,
    procs: realProcs,
    print: lines => console.log(lines.join('\n')),
  };
}
