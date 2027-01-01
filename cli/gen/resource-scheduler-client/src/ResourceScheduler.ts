// smithy-typescript generated code
import { createAggregatedClient } from "@smithy/core/client";
import type { HttpHandlerOptions as __HttpHandlerOptions, MetricsRecorder as __MetricsRecorder } from "@smithy/types";

import { type AskPermitCommandInput, type AskPermitCommandOutput, AskPermitCommand } from "./commands/AskPermitCommand";
import { type BeatRunCommandInput, type BeatRunCommandOutput, BeatRunCommand } from "./commands/BeatRunCommand";
import { type BeginRunCommandInput, type BeginRunCommandOutput, BeginRunCommand } from "./commands/BeginRunCommand";
import { type BeginShotCommandInput, type BeginShotCommandOutput, BeginShotCommand } from "./commands/BeginShotCommand";
import { type EndRunCommandInput, type EndRunCommandOutput, EndRunCommand } from "./commands/EndRunCommand";
import {
  type ExportRecordsCommandInput,
  type ExportRecordsCommandOutput,
  ExportRecordsCommand,
} from "./commands/ExportRecordsCommand";
import { type GetHealthCommandInput, type GetHealthCommandOutput, GetHealthCommand } from "./commands/GetHealthCommand";
import { type GetLinesCommandInput, type GetLinesCommandOutput, GetLinesCommand } from "./commands/GetLinesCommand";
import { type GetManualCommandInput, type GetManualCommandOutput, GetManualCommand } from "./commands/GetManualCommand";
import { type GetScopeCommandInput, type GetScopeCommandOutput, GetScopeCommand } from "./commands/GetScopeCommand";
import { type GetStateCommandInput, type GetStateCommandOutput, GetStateCommand } from "./commands/GetStateCommand";
import {
  type ImportHandAsksCommandInput,
  type ImportHandAsksCommandOutput,
  ImportHandAsksCommand,
} from "./commands/ImportHandAsksCommand";
import {
  type ImportRecordsCommandInput,
  type ImportRecordsCommandOutput,
  ImportRecordsCommand,
} from "./commands/ImportRecordsCommand";
import { type ListAsksCommandInput, type ListAsksCommandOutput, ListAsksCommand } from "./commands/ListAsksCommand";
import {
  type ListHistoryCommandInput,
  type ListHistoryCommandOutput,
  ListHistoryCommand,
} from "./commands/ListHistoryCommand";
import {
  type ListNoticesCommandInput,
  type ListNoticesCommandOutput,
  ListNoticesCommand,
} from "./commands/ListNoticesCommand";
import {
  type ListPermitsCommandInput,
  type ListPermitsCommandOutput,
  ListPermitsCommand,
} from "./commands/ListPermitsCommand";
import { type ListRunsCommandInput, type ListRunsCommandOutput, ListRunsCommand } from "./commands/ListRunsCommand";
import {
  type PlacePermitCommandInput,
  type PlacePermitCommandOutput,
  PlacePermitCommand,
} from "./commands/PlacePermitCommand";
import { type PutLinesCommandInput, type PutLinesCommandOutput, PutLinesCommand } from "./commands/PutLinesCommand";
import { type PutScopeCommandInput, type PutScopeCommandOutput, PutScopeCommand } from "./commands/PutScopeCommand";
import {
  type RemovePermitCommandInput,
  type RemovePermitCommandOutput,
  RemovePermitCommand,
} from "./commands/RemovePermitCommand";
import {
  type ReplayHandAsksCommandInput,
  type ReplayHandAsksCommandOutput,
  ReplayHandAsksCommand,
} from "./commands/ReplayHandAsksCommand";
import {
  type ReportGoneCommandInput,
  type ReportGoneCommandOutput,
  ReportGoneCommand,
} from "./commands/ReportGoneCommand";
import { type SetAutoCommandInput, type SetAutoCommandOutput, SetAutoCommand } from "./commands/SetAutoCommand";
import { type SetManualCommandInput, type SetManualCommandOutput, SetManualCommand } from "./commands/SetManualCommand";
import {
  type TakeNoticeCommandInput,
  type TakeNoticeCommandOutput,
  TakeNoticeCommand,
} from "./commands/TakeNoticeCommand";
import {
  type WithdrawAskCommandInput,
  type WithdrawAskCommandOutput,
  WithdrawAskCommand,
} from "./commands/WithdrawAskCommand";
import { ResourceSchedulerClient } from "./ResourceSchedulerClient";

const commands = {
  AskPermitCommand,
  BeatRunCommand,
  BeginRunCommand,
  BeginShotCommand,
  EndRunCommand,
  ExportRecordsCommand,
  GetHealthCommand,
  GetLinesCommand,
  GetManualCommand,
  GetScopeCommand,
  GetStateCommand,
  ImportHandAsksCommand,
  ImportRecordsCommand,
  ListAsksCommand,
  ListHistoryCommand,
  ListNoticesCommand,
  ListPermitsCommand,
  ListRunsCommand,
  PlacePermitCommand,
  PutLinesCommand,
  PutScopeCommand,
  RemovePermitCommand,
  ReplayHandAsksCommand,
  ReportGoneCommand,
  SetAutoCommand,
  SetManualCommand,
  TakeNoticeCommand,
  WithdrawAskCommand,
};

/**
 * @public
 */
export interface ResourceSchedulerRequestOptions extends __HttpHandlerOptions {
  metricsRecorder?: __MetricsRecorder<unknown>;
}

export interface ResourceScheduler {
  /**
   * @see {@link AskPermitCommand}
   */
  askPermit(
    args: AskPermitCommandInput,
    options?: ResourceSchedulerRequestOptions
  ): Promise<AskPermitCommandOutput>;
  askPermit(
    args: AskPermitCommandInput,
    cb: (err: any, data?: AskPermitCommandOutput) => void
  ): void;
  askPermit(
    args: AskPermitCommandInput,
    options: ResourceSchedulerRequestOptions,
    cb: (err: any, data?: AskPermitCommandOutput) => void
  ): void;

  /**
   * @see {@link BeatRunCommand}
   */
  beatRun(
    args: BeatRunCommandInput,
    options?: ResourceSchedulerRequestOptions
  ): Promise<BeatRunCommandOutput>;
  beatRun(
    args: BeatRunCommandInput,
    cb: (err: any, data?: BeatRunCommandOutput) => void
  ): void;
  beatRun(
    args: BeatRunCommandInput,
    options: ResourceSchedulerRequestOptions,
    cb: (err: any, data?: BeatRunCommandOutput) => void
  ): void;

  /**
   * @see {@link BeginRunCommand}
   */
  beginRun(
    args: BeginRunCommandInput,
    options?: ResourceSchedulerRequestOptions
  ): Promise<BeginRunCommandOutput>;
  beginRun(
    args: BeginRunCommandInput,
    cb: (err: any, data?: BeginRunCommandOutput) => void
  ): void;
  beginRun(
    args: BeginRunCommandInput,
    options: ResourceSchedulerRequestOptions,
    cb: (err: any, data?: BeginRunCommandOutput) => void
  ): void;

  /**
   * @see {@link BeginShotCommand}
   */
  beginShot(
    args: BeginShotCommandInput,
    options?: ResourceSchedulerRequestOptions
  ): Promise<BeginShotCommandOutput>;
  beginShot(
    args: BeginShotCommandInput,
    cb: (err: any, data?: BeginShotCommandOutput) => void
  ): void;
  beginShot(
    args: BeginShotCommandInput,
    options: ResourceSchedulerRequestOptions,
    cb: (err: any, data?: BeginShotCommandOutput) => void
  ): void;

  /**
   * @see {@link EndRunCommand}
   */
  endRun(
    args: EndRunCommandInput,
    options?: ResourceSchedulerRequestOptions
  ): Promise<EndRunCommandOutput>;
  endRun(
    args: EndRunCommandInput,
    cb: (err: any, data?: EndRunCommandOutput) => void
  ): void;
  endRun(
    args: EndRunCommandInput,
    options: ResourceSchedulerRequestOptions,
    cb: (err: any, data?: EndRunCommandOutput) => void
  ): void;

  /**
   * @see {@link ExportRecordsCommand}
   */
  exportRecords(): Promise<ExportRecordsCommandOutput>;
  exportRecords(
    args: ExportRecordsCommandInput,
    options?: ResourceSchedulerRequestOptions
  ): Promise<ExportRecordsCommandOutput>;
  exportRecords(
    args: ExportRecordsCommandInput,
    cb: (err: any, data?: ExportRecordsCommandOutput) => void
  ): void;
  exportRecords(
    args: ExportRecordsCommandInput,
    options: ResourceSchedulerRequestOptions,
    cb: (err: any, data?: ExportRecordsCommandOutput) => void
  ): void;

  /**
   * @see {@link GetHealthCommand}
   */
  getHealth(): Promise<GetHealthCommandOutput>;
  getHealth(
    args: GetHealthCommandInput,
    options?: ResourceSchedulerRequestOptions
  ): Promise<GetHealthCommandOutput>;
  getHealth(
    args: GetHealthCommandInput,
    cb: (err: any, data?: GetHealthCommandOutput) => void
  ): void;
  getHealth(
    args: GetHealthCommandInput,
    options: ResourceSchedulerRequestOptions,
    cb: (err: any, data?: GetHealthCommandOutput) => void
  ): void;

  /**
   * @see {@link GetLinesCommand}
   */
  getLines(): Promise<GetLinesCommandOutput>;
  getLines(
    args: GetLinesCommandInput,
    options?: ResourceSchedulerRequestOptions
  ): Promise<GetLinesCommandOutput>;
  getLines(
    args: GetLinesCommandInput,
    cb: (err: any, data?: GetLinesCommandOutput) => void
  ): void;
  getLines(
    args: GetLinesCommandInput,
    options: ResourceSchedulerRequestOptions,
    cb: (err: any, data?: GetLinesCommandOutput) => void
  ): void;

  /**
   * @see {@link GetManualCommand}
   */
  getManual(): Promise<GetManualCommandOutput>;
  getManual(
    args: GetManualCommandInput,
    options?: ResourceSchedulerRequestOptions
  ): Promise<GetManualCommandOutput>;
  getManual(
    args: GetManualCommandInput,
    cb: (err: any, data?: GetManualCommandOutput) => void
  ): void;
  getManual(
    args: GetManualCommandInput,
    options: ResourceSchedulerRequestOptions,
    cb: (err: any, data?: GetManualCommandOutput) => void
  ): void;

  /**
   * @see {@link GetScopeCommand}
   */
  getScope(): Promise<GetScopeCommandOutput>;
  getScope(
    args: GetScopeCommandInput,
    options?: ResourceSchedulerRequestOptions
  ): Promise<GetScopeCommandOutput>;
  getScope(
    args: GetScopeCommandInput,
    cb: (err: any, data?: GetScopeCommandOutput) => void
  ): void;
  getScope(
    args: GetScopeCommandInput,
    options: ResourceSchedulerRequestOptions,
    cb: (err: any, data?: GetScopeCommandOutput) => void
  ): void;

  /**
   * @see {@link GetStateCommand}
   */
  getState(): Promise<GetStateCommandOutput>;
  getState(
    args: GetStateCommandInput,
    options?: ResourceSchedulerRequestOptions
  ): Promise<GetStateCommandOutput>;
  getState(
    args: GetStateCommandInput,
    cb: (err: any, data?: GetStateCommandOutput) => void
  ): void;
  getState(
    args: GetStateCommandInput,
    options: ResourceSchedulerRequestOptions,
    cb: (err: any, data?: GetStateCommandOutput) => void
  ): void;

  /**
   * @see {@link ImportHandAsksCommand}
   */
  importHandAsks(
    args: ImportHandAsksCommandInput,
    options?: ResourceSchedulerRequestOptions
  ): Promise<ImportHandAsksCommandOutput>;
  importHandAsks(
    args: ImportHandAsksCommandInput,
    cb: (err: any, data?: ImportHandAsksCommandOutput) => void
  ): void;
  importHandAsks(
    args: ImportHandAsksCommandInput,
    options: ResourceSchedulerRequestOptions,
    cb: (err: any, data?: ImportHandAsksCommandOutput) => void
  ): void;

  /**
   * @see {@link ImportRecordsCommand}
   */
  importRecords(
    args: ImportRecordsCommandInput,
    options?: ResourceSchedulerRequestOptions
  ): Promise<ImportRecordsCommandOutput>;
  importRecords(
    args: ImportRecordsCommandInput,
    cb: (err: any, data?: ImportRecordsCommandOutput) => void
  ): void;
  importRecords(
    args: ImportRecordsCommandInput,
    options: ResourceSchedulerRequestOptions,
    cb: (err: any, data?: ImportRecordsCommandOutput) => void
  ): void;

  /**
   * @see {@link ListAsksCommand}
   */
  listAsks(): Promise<ListAsksCommandOutput>;
  listAsks(
    args: ListAsksCommandInput,
    options?: ResourceSchedulerRequestOptions
  ): Promise<ListAsksCommandOutput>;
  listAsks(
    args: ListAsksCommandInput,
    cb: (err: any, data?: ListAsksCommandOutput) => void
  ): void;
  listAsks(
    args: ListAsksCommandInput,
    options: ResourceSchedulerRequestOptions,
    cb: (err: any, data?: ListAsksCommandOutput) => void
  ): void;

  /**
   * @see {@link ListHistoryCommand}
   */
  listHistory(
    args: ListHistoryCommandInput,
    options?: ResourceSchedulerRequestOptions
  ): Promise<ListHistoryCommandOutput>;
  listHistory(
    args: ListHistoryCommandInput,
    cb: (err: any, data?: ListHistoryCommandOutput) => void
  ): void;
  listHistory(
    args: ListHistoryCommandInput,
    options: ResourceSchedulerRequestOptions,
    cb: (err: any, data?: ListHistoryCommandOutput) => void
  ): void;

  /**
   * @see {@link ListNoticesCommand}
   */
  listNotices(): Promise<ListNoticesCommandOutput>;
  listNotices(
    args: ListNoticesCommandInput,
    options?: ResourceSchedulerRequestOptions
  ): Promise<ListNoticesCommandOutput>;
  listNotices(
    args: ListNoticesCommandInput,
    cb: (err: any, data?: ListNoticesCommandOutput) => void
  ): void;
  listNotices(
    args: ListNoticesCommandInput,
    options: ResourceSchedulerRequestOptions,
    cb: (err: any, data?: ListNoticesCommandOutput) => void
  ): void;

  /**
   * @see {@link ListPermitsCommand}
   */
  listPermits(): Promise<ListPermitsCommandOutput>;
  listPermits(
    args: ListPermitsCommandInput,
    options?: ResourceSchedulerRequestOptions
  ): Promise<ListPermitsCommandOutput>;
  listPermits(
    args: ListPermitsCommandInput,
    cb: (err: any, data?: ListPermitsCommandOutput) => void
  ): void;
  listPermits(
    args: ListPermitsCommandInput,
    options: ResourceSchedulerRequestOptions,
    cb: (err: any, data?: ListPermitsCommandOutput) => void
  ): void;

  /**
   * @see {@link ListRunsCommand}
   */
  listRuns(): Promise<ListRunsCommandOutput>;
  listRuns(
    args: ListRunsCommandInput,
    options?: ResourceSchedulerRequestOptions
  ): Promise<ListRunsCommandOutput>;
  listRuns(
    args: ListRunsCommandInput,
    cb: (err: any, data?: ListRunsCommandOutput) => void
  ): void;
  listRuns(
    args: ListRunsCommandInput,
    options: ResourceSchedulerRequestOptions,
    cb: (err: any, data?: ListRunsCommandOutput) => void
  ): void;

  /**
   * @see {@link PlacePermitCommand}
   */
  placePermit(
    args: PlacePermitCommandInput,
    options?: ResourceSchedulerRequestOptions
  ): Promise<PlacePermitCommandOutput>;
  placePermit(
    args: PlacePermitCommandInput,
    cb: (err: any, data?: PlacePermitCommandOutput) => void
  ): void;
  placePermit(
    args: PlacePermitCommandInput,
    options: ResourceSchedulerRequestOptions,
    cb: (err: any, data?: PlacePermitCommandOutput) => void
  ): void;

  /**
   * @see {@link PutLinesCommand}
   */
  putLines(
    args: PutLinesCommandInput,
    options?: ResourceSchedulerRequestOptions
  ): Promise<PutLinesCommandOutput>;
  putLines(
    args: PutLinesCommandInput,
    cb: (err: any, data?: PutLinesCommandOutput) => void
  ): void;
  putLines(
    args: PutLinesCommandInput,
    options: ResourceSchedulerRequestOptions,
    cb: (err: any, data?: PutLinesCommandOutput) => void
  ): void;

  /**
   * @see {@link PutScopeCommand}
   */
  putScope(
    args: PutScopeCommandInput,
    options?: ResourceSchedulerRequestOptions
  ): Promise<PutScopeCommandOutput>;
  putScope(
    args: PutScopeCommandInput,
    cb: (err: any, data?: PutScopeCommandOutput) => void
  ): void;
  putScope(
    args: PutScopeCommandInput,
    options: ResourceSchedulerRequestOptions,
    cb: (err: any, data?: PutScopeCommandOutput) => void
  ): void;

  /**
   * @see {@link RemovePermitCommand}
   */
  removePermit(
    args: RemovePermitCommandInput,
    options?: ResourceSchedulerRequestOptions
  ): Promise<RemovePermitCommandOutput>;
  removePermit(
    args: RemovePermitCommandInput,
    cb: (err: any, data?: RemovePermitCommandOutput) => void
  ): void;
  removePermit(
    args: RemovePermitCommandInput,
    options: ResourceSchedulerRequestOptions,
    cb: (err: any, data?: RemovePermitCommandOutput) => void
  ): void;

  /**
   * @see {@link ReplayHandAsksCommand}
   */
  replayHandAsks(
    args: ReplayHandAsksCommandInput,
    options?: ResourceSchedulerRequestOptions
  ): Promise<ReplayHandAsksCommandOutput>;
  replayHandAsks(
    args: ReplayHandAsksCommandInput,
    cb: (err: any, data?: ReplayHandAsksCommandOutput) => void
  ): void;
  replayHandAsks(
    args: ReplayHandAsksCommandInput,
    options: ResourceSchedulerRequestOptions,
    cb: (err: any, data?: ReplayHandAsksCommandOutput) => void
  ): void;

  /**
   * @see {@link ReportGoneCommand}
   */
  reportGone(
    args: ReportGoneCommandInput,
    options?: ResourceSchedulerRequestOptions
  ): Promise<ReportGoneCommandOutput>;
  reportGone(
    args: ReportGoneCommandInput,
    cb: (err: any, data?: ReportGoneCommandOutput) => void
  ): void;
  reportGone(
    args: ReportGoneCommandInput,
    options: ResourceSchedulerRequestOptions,
    cb: (err: any, data?: ReportGoneCommandOutput) => void
  ): void;

  /**
   * @see {@link SetAutoCommand}
   */
  setAuto(
    args: SetAutoCommandInput,
    options?: ResourceSchedulerRequestOptions
  ): Promise<SetAutoCommandOutput>;
  setAuto(
    args: SetAutoCommandInput,
    cb: (err: any, data?: SetAutoCommandOutput) => void
  ): void;
  setAuto(
    args: SetAutoCommandInput,
    options: ResourceSchedulerRequestOptions,
    cb: (err: any, data?: SetAutoCommandOutput) => void
  ): void;

  /**
   * @see {@link SetManualCommand}
   */
  setManual(
    args: SetManualCommandInput,
    options?: ResourceSchedulerRequestOptions
  ): Promise<SetManualCommandOutput>;
  setManual(
    args: SetManualCommandInput,
    cb: (err: any, data?: SetManualCommandOutput) => void
  ): void;
  setManual(
    args: SetManualCommandInput,
    options: ResourceSchedulerRequestOptions,
    cb: (err: any, data?: SetManualCommandOutput) => void
  ): void;

  /**
   * @see {@link TakeNoticeCommand}
   */
  takeNotice(
    args: TakeNoticeCommandInput,
    options?: ResourceSchedulerRequestOptions
  ): Promise<TakeNoticeCommandOutput>;
  takeNotice(
    args: TakeNoticeCommandInput,
    cb: (err: any, data?: TakeNoticeCommandOutput) => void
  ): void;
  takeNotice(
    args: TakeNoticeCommandInput,
    options: ResourceSchedulerRequestOptions,
    cb: (err: any, data?: TakeNoticeCommandOutput) => void
  ): void;

  /**
   * @see {@link WithdrawAskCommand}
   */
  withdrawAsk(
    args: WithdrawAskCommandInput,
    options?: ResourceSchedulerRequestOptions
  ): Promise<WithdrawAskCommandOutput>;
  withdrawAsk(
    args: WithdrawAskCommandInput,
    cb: (err: any, data?: WithdrawAskCommandOutput) => void
  ): void;
  withdrawAsk(
    args: WithdrawAskCommandInput,
    options: ResourceSchedulerRequestOptions,
    cb: (err: any, data?: WithdrawAskCommandOutput) => void
  ): void;
}

/**
 * CPU 負荷の高い命令に資源の割り当てを出す、手元のサーバー。
 *
 * - URL は `http://127.0.0.1:8812/`。
 * - 受けるのは、`Host` が 127.0.0.1・localhost の要求だけ。`Origin` の付いた書く要求も断る（どちらも 403）。
 * - 本文を読めない時は、どの操作も 400（型は `SerializationException`）。
 * - 本文は 4 MiB まで（413）。5 秒で答えられなければ 503。書く操作の 503 は、書けたか分からない（送り直す前に読んで確かめる）。
 * - 誤りの答えは、header `X-Amzn-Errortype` に型の名、本文に `\{"message": …\}`。
 * @public
 */
export class ResourceScheduler extends ResourceSchedulerClient implements ResourceScheduler {}
createAggregatedClient(commands, ResourceScheduler);
