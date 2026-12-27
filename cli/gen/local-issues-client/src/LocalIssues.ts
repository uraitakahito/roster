// smithy-typescript generated code
import { createAggregatedClient } from "@smithy/core/client";
import type {
  HttpHandlerOptions as __HttpHandlerOptions,
  MetricsRecorder as __MetricsRecorder,
  PaginationConfiguration,
  Paginator,
} from "@smithy/types";

import {
  type CheckOutboundCommandInput,
  type CheckOutboundCommandOutput,
  CheckOutboundCommand,
} from "./commands/CheckOutboundCommand";
import {
  type CreateIssueCommandInput,
  type CreateIssueCommandOutput,
  CreateIssueCommand,
} from "./commands/CreateIssueCommand";
import {
  type GetAllowedOwnersCommandInput,
  type GetAllowedOwnersCommandOutput,
  GetAllowedOwnersCommand,
} from "./commands/GetAllowedOwnersCommand";
import { type GetHealthCommandInput, type GetHealthCommandOutput, GetHealthCommand } from "./commands/GetHealthCommand";
import { type GetIssueCommandInput, type GetIssueCommandOutput, GetIssueCommand } from "./commands/GetIssueCommand";
import { type LinkIssueCommandInput, type LinkIssueCommandOutput, LinkIssueCommand } from "./commands/LinkIssueCommand";
import {
  type ListIssuesCommandInput,
  type ListIssuesCommandOutput,
  ListIssuesCommand,
} from "./commands/ListIssuesCommand";
import {
  type LowerIssueCommandInput,
  type LowerIssueCommandOutput,
  LowerIssueCommand,
} from "./commands/LowerIssueCommand";
import { type PairIssueCommandInput, type PairIssueCommandOutput, PairIssueCommand } from "./commands/PairIssueCommand";
import {
  type PutExternalRefCommandInput,
  type PutExternalRefCommandOutput,
  PutExternalRefCommand,
} from "./commands/PutExternalRefCommand";
import {
  type RaiseIssueCommandInput,
  type RaiseIssueCommandOutput,
  RaiseIssueCommand,
} from "./commands/RaiseIssueCommand";
import {
  type SyncCounterpartCommandInput,
  type SyncCounterpartCommandOutput,
  SyncCounterpartCommand,
} from "./commands/SyncCounterpartCommand";
import {
  type UnlinkIssueCommandInput,
  type UnlinkIssueCommandOutput,
  UnlinkIssueCommand,
} from "./commands/UnlinkIssueCommand";
import {
  type UpdateIssueCommandInput,
  type UpdateIssueCommandOutput,
  UpdateIssueCommand,
} from "./commands/UpdateIssueCommand";
import { LocalIssuesClient } from "./LocalIssuesClient";
import { paginateListIssues } from "./pagination/ListIssuesPaginator";

const commands = {
  CheckOutboundCommand,
  CreateIssueCommand,
  GetAllowedOwnersCommand,
  GetHealthCommand,
  GetIssueCommand,
  LinkIssueCommand,
  ListIssuesCommand,
  LowerIssueCommand,
  PairIssueCommand,
  PutExternalRefCommand,
  RaiseIssueCommand,
  SyncCounterpartCommand,
  UnlinkIssueCommand,
  UpdateIssueCommand,
};
const paginators = {
  paginateListIssues,
};

/**
 * @public
 */
export interface LocalIssuesRequestOptions extends __HttpHandlerOptions {
  metricsRecorder?: __MetricsRecorder<unknown>;
}

export interface LocalIssues {
  /**
   * @see {@link CheckOutboundCommand}
   */
  checkOutbound(
    args: CheckOutboundCommandInput,
    options?: LocalIssuesRequestOptions
  ): Promise<CheckOutboundCommandOutput>;
  checkOutbound(
    args: CheckOutboundCommandInput,
    cb: (err: any, data?: CheckOutboundCommandOutput) => void
  ): void;
  checkOutbound(
    args: CheckOutboundCommandInput,
    options: LocalIssuesRequestOptions,
    cb: (err: any, data?: CheckOutboundCommandOutput) => void
  ): void;

  /**
   * @see {@link CreateIssueCommand}
   */
  createIssue(
    args: CreateIssueCommandInput,
    options?: LocalIssuesRequestOptions
  ): Promise<CreateIssueCommandOutput>;
  createIssue(
    args: CreateIssueCommandInput,
    cb: (err: any, data?: CreateIssueCommandOutput) => void
  ): void;
  createIssue(
    args: CreateIssueCommandInput,
    options: LocalIssuesRequestOptions,
    cb: (err: any, data?: CreateIssueCommandOutput) => void
  ): void;

  /**
   * @see {@link GetAllowedOwnersCommand}
   */
  getAllowedOwners(): Promise<GetAllowedOwnersCommandOutput>;
  getAllowedOwners(
    args: GetAllowedOwnersCommandInput,
    options?: LocalIssuesRequestOptions
  ): Promise<GetAllowedOwnersCommandOutput>;
  getAllowedOwners(
    args: GetAllowedOwnersCommandInput,
    cb: (err: any, data?: GetAllowedOwnersCommandOutput) => void
  ): void;
  getAllowedOwners(
    args: GetAllowedOwnersCommandInput,
    options: LocalIssuesRequestOptions,
    cb: (err: any, data?: GetAllowedOwnersCommandOutput) => void
  ): void;

  /**
   * @see {@link GetHealthCommand}
   */
  getHealth(): Promise<GetHealthCommandOutput>;
  getHealth(
    args: GetHealthCommandInput,
    options?: LocalIssuesRequestOptions
  ): Promise<GetHealthCommandOutput>;
  getHealth(
    args: GetHealthCommandInput,
    cb: (err: any, data?: GetHealthCommandOutput) => void
  ): void;
  getHealth(
    args: GetHealthCommandInput,
    options: LocalIssuesRequestOptions,
    cb: (err: any, data?: GetHealthCommandOutput) => void
  ): void;

  /**
   * @see {@link GetIssueCommand}
   */
  getIssue(
    args: GetIssueCommandInput,
    options?: LocalIssuesRequestOptions
  ): Promise<GetIssueCommandOutput>;
  getIssue(
    args: GetIssueCommandInput,
    cb: (err: any, data?: GetIssueCommandOutput) => void
  ): void;
  getIssue(
    args: GetIssueCommandInput,
    options: LocalIssuesRequestOptions,
    cb: (err: any, data?: GetIssueCommandOutput) => void
  ): void;

  /**
   * @see {@link LinkIssueCommand}
   */
  linkIssue(
    args: LinkIssueCommandInput,
    options?: LocalIssuesRequestOptions
  ): Promise<LinkIssueCommandOutput>;
  linkIssue(
    args: LinkIssueCommandInput,
    cb: (err: any, data?: LinkIssueCommandOutput) => void
  ): void;
  linkIssue(
    args: LinkIssueCommandInput,
    options: LocalIssuesRequestOptions,
    cb: (err: any, data?: LinkIssueCommandOutput) => void
  ): void;

  /**
   * @see {@link ListIssuesCommand}
   */
  listIssues(): Promise<ListIssuesCommandOutput>;
  listIssues(
    args: ListIssuesCommandInput,
    options?: LocalIssuesRequestOptions
  ): Promise<ListIssuesCommandOutput>;
  listIssues(
    args: ListIssuesCommandInput,
    cb: (err: any, data?: ListIssuesCommandOutput) => void
  ): void;
  listIssues(
    args: ListIssuesCommandInput,
    options: LocalIssuesRequestOptions,
    cb: (err: any, data?: ListIssuesCommandOutput) => void
  ): void;

  /**
   * @see {@link LowerIssueCommand}
   */
  lowerIssue(
    args: LowerIssueCommandInput,
    options?: LocalIssuesRequestOptions
  ): Promise<LowerIssueCommandOutput>;
  lowerIssue(
    args: LowerIssueCommandInput,
    cb: (err: any, data?: LowerIssueCommandOutput) => void
  ): void;
  lowerIssue(
    args: LowerIssueCommandInput,
    options: LocalIssuesRequestOptions,
    cb: (err: any, data?: LowerIssueCommandOutput) => void
  ): void;

  /**
   * @see {@link PairIssueCommand}
   */
  pairIssue(
    args: PairIssueCommandInput,
    options?: LocalIssuesRequestOptions
  ): Promise<PairIssueCommandOutput>;
  pairIssue(
    args: PairIssueCommandInput,
    cb: (err: any, data?: PairIssueCommandOutput) => void
  ): void;
  pairIssue(
    args: PairIssueCommandInput,
    options: LocalIssuesRequestOptions,
    cb: (err: any, data?: PairIssueCommandOutput) => void
  ): void;

  /**
   * @see {@link PutExternalRefCommand}
   */
  putExternalRef(
    args: PutExternalRefCommandInput,
    options?: LocalIssuesRequestOptions
  ): Promise<PutExternalRefCommandOutput>;
  putExternalRef(
    args: PutExternalRefCommandInput,
    cb: (err: any, data?: PutExternalRefCommandOutput) => void
  ): void;
  putExternalRef(
    args: PutExternalRefCommandInput,
    options: LocalIssuesRequestOptions,
    cb: (err: any, data?: PutExternalRefCommandOutput) => void
  ): void;

  /**
   * @see {@link RaiseIssueCommand}
   */
  raiseIssue(
    args: RaiseIssueCommandInput,
    options?: LocalIssuesRequestOptions
  ): Promise<RaiseIssueCommandOutput>;
  raiseIssue(
    args: RaiseIssueCommandInput,
    cb: (err: any, data?: RaiseIssueCommandOutput) => void
  ): void;
  raiseIssue(
    args: RaiseIssueCommandInput,
    options: LocalIssuesRequestOptions,
    cb: (err: any, data?: RaiseIssueCommandOutput) => void
  ): void;

  /**
   * @see {@link SyncCounterpartCommand}
   */
  syncCounterpart(
    args: SyncCounterpartCommandInput,
    options?: LocalIssuesRequestOptions
  ): Promise<SyncCounterpartCommandOutput>;
  syncCounterpart(
    args: SyncCounterpartCommandInput,
    cb: (err: any, data?: SyncCounterpartCommandOutput) => void
  ): void;
  syncCounterpart(
    args: SyncCounterpartCommandInput,
    options: LocalIssuesRequestOptions,
    cb: (err: any, data?: SyncCounterpartCommandOutput) => void
  ): void;

  /**
   * @see {@link UnlinkIssueCommand}
   */
  unlinkIssue(
    args: UnlinkIssueCommandInput,
    options?: LocalIssuesRequestOptions
  ): Promise<UnlinkIssueCommandOutput>;
  unlinkIssue(
    args: UnlinkIssueCommandInput,
    cb: (err: any, data?: UnlinkIssueCommandOutput) => void
  ): void;
  unlinkIssue(
    args: UnlinkIssueCommandInput,
    options: LocalIssuesRequestOptions,
    cb: (err: any, data?: UnlinkIssueCommandOutput) => void
  ): void;

  /**
   * @see {@link UpdateIssueCommand}
   */
  updateIssue(
    args: UpdateIssueCommandInput,
    options?: LocalIssuesRequestOptions
  ): Promise<UpdateIssueCommandOutput>;
  updateIssue(
    args: UpdateIssueCommandInput,
    cb: (err: any, data?: UpdateIssueCommandOutput) => void
  ): void;
  updateIssue(
    args: UpdateIssueCommandInput,
    options: LocalIssuesRequestOptions,
    cb: (err: any, data?: UpdateIssueCommandOutput) => void
  ): void;

  /**
   * @see {@link ListIssuesCommand}
   * @param args - command input.
   * @param paginationConfig - optional pagination config.
   * @returns AsyncIterable of {@link ListIssuesCommandOutput}.
   */
  paginateListIssues(
    args?: ListIssuesCommandInput,
    paginationConfig?: Omit<PaginationConfiguration, "client">
  ): Paginator<ListIssuesCommandOutput>;
}

/**
 * CEO と AI だけが使う、手元の課題の置き場のサーバー。
 *
 * - URL は `http://127.0.0.1:8811/`。
 * - 受けるのは、`Host` が 127.0.0.1・localhost の要求だけ。`Origin` の付いた書く要求も断る（どちらも 403）。
 * - 本文を読めない時は、どの操作も 400（型は `SerializationException`）。
 * - 本文は 4 MiB まで（413）。5 秒で答えられなければ 503。
 * - 誤りの答えは、header `X-Amzn-Errortype` に型の名、本文に `\{"message": …\}`。
 * - 課題の番号は `local-<数>`。受ける時は大文字・小文字を問わず、返す時はいつも小文字。
 * - 書く操作の `actor` は、書いた人の名（roster が送る CEO・メンバーのセッションの名）。local-issues は名を確かめない
 *   （CEO だけに許す操作の見分けは roster がする）。
 * - local-issues は外（Jira・GitHub）へつながらない。外の課題の写しは roster が読んで送る（`PutExternalRef`・`SyncCounterpart`）。
 * - 対の課題: Jira・GitHub の共有の課題 1 つに、ローカルの課題 1 つを対にする（`counterpart`）。正本は Jira・GitHub で、
 *   対の課題の題と状態は roster の読み直し（`SyncCounterpart`）が書く（`UpdateIssue` では替えない）。
 * - 子の課題: ローカルの課題は、ローカルの課題 1 つを親に持てる（`parent`）。親が済んでも子は閉じない。
 * @public
 */
export class LocalIssues extends LocalIssuesClient implements LocalIssues {}
createAggregatedClient(commands, LocalIssues, { paginators });
