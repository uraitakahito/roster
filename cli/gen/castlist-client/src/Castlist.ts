// smithy-typescript generated code
import { createAggregatedClient } from "@smithy/core/client";
import type {
  HttpHandlerOptions as __HttpHandlerOptions,
  MetricsRecorder as __MetricsRecorder,
  PaginationConfiguration,
  Paginator,
} from "@smithy/types";

import { CastlistClient } from "./CastlistClient";
import { type GetActorCommandInput, type GetActorCommandOutput, GetActorCommand } from "./commands/GetActorCommand";
import {
  type GetActorSettingAtCommandInput,
  type GetActorSettingAtCommandOutput,
  GetActorSettingAtCommand,
} from "./commands/GetActorSettingAtCommand";
import { type GetGraphCommandInput, type GetGraphCommandOutput, GetGraphCommand } from "./commands/GetGraphCommand";
import { type GetHealthCommandInput, type GetHealthCommandOutput, GetHealthCommand } from "./commands/GetHealthCommand";
import {
  type GetLineageCommandInput,
  type GetLineageCommandOutput,
  GetLineageCommand,
} from "./commands/GetLineageCommand";
import {
  type GetRequestIntervalFrameCommandInput,
  type GetRequestIntervalFrameCommandOutput,
  GetRequestIntervalFrameCommand,
} from "./commands/GetRequestIntervalFrameCommand";
import {
  type GetSessionCommandInput,
  type GetSessionCommandOutput,
  GetSessionCommand,
} from "./commands/GetSessionCommand";
import {
  type GetSessionLineageCommandInput,
  type GetSessionLineageCommandOutput,
  GetSessionLineageCommand,
} from "./commands/GetSessionLineageCommand";
import {
  type GetSessionSettingAtCommandInput,
  type GetSessionSettingAtCommandOutput,
  GetSessionSettingAtCommand,
} from "./commands/GetSessionSettingAtCommand";
import {
  type GetTimelineCommandInput,
  type GetTimelineCommandOutput,
  GetTimelineCommand,
} from "./commands/GetTimelineCommand";
import {
  type GetToolUseFrameCommandInput,
  type GetToolUseFrameCommandOutput,
  GetToolUseFrameCommand,
} from "./commands/GetToolUseFrameCommand";
import {
  type ListActorsCommandInput,
  type ListActorsCommandOutput,
  ListActorsCommand,
} from "./commands/ListActorsCommand";
import {
  type ListActorSettingsCommandInput,
  type ListActorSettingsCommandOutput,
  ListActorSettingsCommand,
} from "./commands/ListActorSettingsCommand";
import {
  type ListEventsCommandInput,
  type ListEventsCommandOutput,
  ListEventsCommand,
} from "./commands/ListEventsCommand";
import {
  type ListSessionsCommandInput,
  type ListSessionsCommandOutput,
  ListSessionsCommand,
} from "./commands/ListSessionsCommand";
import {
  type ListSessionSettingsCommandInput,
  type ListSessionSettingsCommandOutput,
  ListSessionSettingsCommand,
} from "./commands/ListSessionSettingsCommand";
import {
  type ListSettingsCommandInput,
  type ListSettingsCommandOutput,
  ListSettingsCommand,
} from "./commands/ListSettingsCommand";
import { type ListUsageCommandInput, type ListUsageCommandOutput, ListUsageCommand } from "./commands/ListUsageCommand";
import { type ListWorkCommandInput, type ListWorkCommandOutput, ListWorkCommand } from "./commands/ListWorkCommand";
import { type PutEventCommandInput, type PutEventCommandOutput, PutEventCommand } from "./commands/PutEventCommand";
import { type PutLinkCommandInput, type PutLinkCommandOutput, PutLinkCommand } from "./commands/PutLinkCommand";
import {
  type PutRequestIntervalCommandInput,
  type PutRequestIntervalCommandOutput,
  PutRequestIntervalCommand,
} from "./commands/PutRequestIntervalCommand";
import {
  type PutSettingCommandInput,
  type PutSettingCommandOutput,
  PutSettingCommand,
} from "./commands/PutSettingCommand";
import { type PutUsageCommandInput, type PutUsageCommandOutput, PutUsageCommand } from "./commands/PutUsageCommand";
import { type PutWorkCommandInput, type PutWorkCommandOutput, PutWorkCommand } from "./commands/PutWorkCommand";
import {
  type RegisterActorCommandInput,
  type RegisterActorCommandOutput,
  RegisterActorCommand,
} from "./commands/RegisterActorCommand";
import {
  type RegisterSessionCommandInput,
  type RegisterSessionCommandOutput,
  RegisterSessionCommand,
} from "./commands/RegisterSessionCommand";
import {
  type ResolveActorsCommandInput,
  type ResolveActorsCommandOutput,
  ResolveActorsCommand,
} from "./commands/ResolveActorsCommand";
import {
  type ResolveSessionsCommandInput,
  type ResolveSessionsCommandOutput,
  ResolveSessionsCommand,
} from "./commands/ResolveSessionsCommand";
import { paginateListActors } from "./pagination/ListActorsPaginator";
import { paginateListEvents } from "./pagination/ListEventsPaginator";
import { paginateListSessions } from "./pagination/ListSessionsPaginator";
import { paginateListSettings } from "./pagination/ListSettingsPaginator";
import { paginateListUsage } from "./pagination/ListUsagePaginator";
import { paginateListWork } from "./pagination/ListWorkPaginator";

const commands = {
  GetActorCommand,
  GetActorSettingAtCommand,
  GetGraphCommand,
  GetHealthCommand,
  GetLineageCommand,
  GetRequestIntervalFrameCommand,
  GetSessionCommand,
  GetSessionLineageCommand,
  GetSessionSettingAtCommand,
  GetTimelineCommand,
  GetToolUseFrameCommand,
  ListActorsCommand,
  ListActorSettingsCommand,
  ListEventsCommand,
  ListSessionsCommand,
  ListSessionSettingsCommand,
  ListSettingsCommand,
  ListUsageCommand,
  ListWorkCommand,
  PutEventCommand,
  PutLinkCommand,
  PutRequestIntervalCommand,
  PutSettingCommand,
  PutUsageCommand,
  PutWorkCommand,
  RegisterActorCommand,
  RegisterSessionCommand,
  ResolveActorsCommand,
  ResolveSessionsCommand,
};
const paginators = {
  paginateListActors,
  paginateListEvents,
  paginateListSessions,
  paginateListSettings,
  paginateListUsage,
  paginateListWork,
};

/**
 * @public
 */
export interface CastlistRequestOptions extends __HttpHandlerOptions {
  metricsRecorder?: __MetricsRecorder<unknown>;
}

export interface Castlist {
  /**
   * @see {@link GetActorCommand}
   */
  getActor(
    args: GetActorCommandInput,
    options?: CastlistRequestOptions
  ): Promise<GetActorCommandOutput>;
  getActor(
    args: GetActorCommandInput,
    cb: (err: any, data?: GetActorCommandOutput) => void
  ): void;
  getActor(
    args: GetActorCommandInput,
    options: CastlistRequestOptions,
    cb: (err: any, data?: GetActorCommandOutput) => void
  ): void;

  /**
   * @see {@link GetActorSettingAtCommand}
   */
  getActorSettingAt(
    args: GetActorSettingAtCommandInput,
    options?: CastlistRequestOptions
  ): Promise<GetActorSettingAtCommandOutput>;
  getActorSettingAt(
    args: GetActorSettingAtCommandInput,
    cb: (err: any, data?: GetActorSettingAtCommandOutput) => void
  ): void;
  getActorSettingAt(
    args: GetActorSettingAtCommandInput,
    options: CastlistRequestOptions,
    cb: (err: any, data?: GetActorSettingAtCommandOutput) => void
  ): void;

  /**
   * @see {@link GetGraphCommand}
   */
  getGraph(): Promise<GetGraphCommandOutput>;
  getGraph(
    args: GetGraphCommandInput,
    options?: CastlistRequestOptions
  ): Promise<GetGraphCommandOutput>;
  getGraph(
    args: GetGraphCommandInput,
    cb: (err: any, data?: GetGraphCommandOutput) => void
  ): void;
  getGraph(
    args: GetGraphCommandInput,
    options: CastlistRequestOptions,
    cb: (err: any, data?: GetGraphCommandOutput) => void
  ): void;

  /**
   * @see {@link GetHealthCommand}
   */
  getHealth(): Promise<GetHealthCommandOutput>;
  getHealth(
    args: GetHealthCommandInput,
    options?: CastlistRequestOptions
  ): Promise<GetHealthCommandOutput>;
  getHealth(
    args: GetHealthCommandInput,
    cb: (err: any, data?: GetHealthCommandOutput) => void
  ): void;
  getHealth(
    args: GetHealthCommandInput,
    options: CastlistRequestOptions,
    cb: (err: any, data?: GetHealthCommandOutput) => void
  ): void;

  /**
   * @see {@link GetLineageCommand}
   */
  getLineage(
    args: GetLineageCommandInput,
    options?: CastlistRequestOptions
  ): Promise<GetLineageCommandOutput>;
  getLineage(
    args: GetLineageCommandInput,
    cb: (err: any, data?: GetLineageCommandOutput) => void
  ): void;
  getLineage(
    args: GetLineageCommandInput,
    options: CastlistRequestOptions,
    cb: (err: any, data?: GetLineageCommandOutput) => void
  ): void;

  /**
   * @see {@link GetRequestIntervalFrameCommand}
   */
  getRequestIntervalFrame(
    args: GetRequestIntervalFrameCommandInput,
    options?: CastlistRequestOptions
  ): Promise<GetRequestIntervalFrameCommandOutput>;
  getRequestIntervalFrame(
    args: GetRequestIntervalFrameCommandInput,
    cb: (err: any, data?: GetRequestIntervalFrameCommandOutput) => void
  ): void;
  getRequestIntervalFrame(
    args: GetRequestIntervalFrameCommandInput,
    options: CastlistRequestOptions,
    cb: (err: any, data?: GetRequestIntervalFrameCommandOutput) => void
  ): void;

  /**
   * @see {@link GetSessionCommand}
   */
  getSession(
    args: GetSessionCommandInput,
    options?: CastlistRequestOptions
  ): Promise<GetSessionCommandOutput>;
  getSession(
    args: GetSessionCommandInput,
    cb: (err: any, data?: GetSessionCommandOutput) => void
  ): void;
  getSession(
    args: GetSessionCommandInput,
    options: CastlistRequestOptions,
    cb: (err: any, data?: GetSessionCommandOutput) => void
  ): void;

  /**
   * @see {@link GetSessionLineageCommand}
   */
  getSessionLineage(
    args: GetSessionLineageCommandInput,
    options?: CastlistRequestOptions
  ): Promise<GetSessionLineageCommandOutput>;
  getSessionLineage(
    args: GetSessionLineageCommandInput,
    cb: (err: any, data?: GetSessionLineageCommandOutput) => void
  ): void;
  getSessionLineage(
    args: GetSessionLineageCommandInput,
    options: CastlistRequestOptions,
    cb: (err: any, data?: GetSessionLineageCommandOutput) => void
  ): void;

  /**
   * @see {@link GetSessionSettingAtCommand}
   */
  getSessionSettingAt(
    args: GetSessionSettingAtCommandInput,
    options?: CastlistRequestOptions
  ): Promise<GetSessionSettingAtCommandOutput>;
  getSessionSettingAt(
    args: GetSessionSettingAtCommandInput,
    cb: (err: any, data?: GetSessionSettingAtCommandOutput) => void
  ): void;
  getSessionSettingAt(
    args: GetSessionSettingAtCommandInput,
    options: CastlistRequestOptions,
    cb: (err: any, data?: GetSessionSettingAtCommandOutput) => void
  ): void;

  /**
   * @see {@link GetTimelineCommand}
   */
  getTimeline(): Promise<GetTimelineCommandOutput>;
  getTimeline(
    args: GetTimelineCommandInput,
    options?: CastlistRequestOptions
  ): Promise<GetTimelineCommandOutput>;
  getTimeline(
    args: GetTimelineCommandInput,
    cb: (err: any, data?: GetTimelineCommandOutput) => void
  ): void;
  getTimeline(
    args: GetTimelineCommandInput,
    options: CastlistRequestOptions,
    cb: (err: any, data?: GetTimelineCommandOutput) => void
  ): void;

  /**
   * @see {@link GetToolUseFrameCommand}
   */
  getToolUseFrame(
    args: GetToolUseFrameCommandInput,
    options?: CastlistRequestOptions
  ): Promise<GetToolUseFrameCommandOutput>;
  getToolUseFrame(
    args: GetToolUseFrameCommandInput,
    cb: (err: any, data?: GetToolUseFrameCommandOutput) => void
  ): void;
  getToolUseFrame(
    args: GetToolUseFrameCommandInput,
    options: CastlistRequestOptions,
    cb: (err: any, data?: GetToolUseFrameCommandOutput) => void
  ): void;

  /**
   * @see {@link ListActorsCommand}
   */
  listActors(): Promise<ListActorsCommandOutput>;
  listActors(
    args: ListActorsCommandInput,
    options?: CastlistRequestOptions
  ): Promise<ListActorsCommandOutput>;
  listActors(
    args: ListActorsCommandInput,
    cb: (err: any, data?: ListActorsCommandOutput) => void
  ): void;
  listActors(
    args: ListActorsCommandInput,
    options: CastlistRequestOptions,
    cb: (err: any, data?: ListActorsCommandOutput) => void
  ): void;

  /**
   * @see {@link ListActorSettingsCommand}
   */
  listActorSettings(
    args: ListActorSettingsCommandInput,
    options?: CastlistRequestOptions
  ): Promise<ListActorSettingsCommandOutput>;
  listActorSettings(
    args: ListActorSettingsCommandInput,
    cb: (err: any, data?: ListActorSettingsCommandOutput) => void
  ): void;
  listActorSettings(
    args: ListActorSettingsCommandInput,
    options: CastlistRequestOptions,
    cb: (err: any, data?: ListActorSettingsCommandOutput) => void
  ): void;

  /**
   * @see {@link ListEventsCommand}
   */
  listEvents(): Promise<ListEventsCommandOutput>;
  listEvents(
    args: ListEventsCommandInput,
    options?: CastlistRequestOptions
  ): Promise<ListEventsCommandOutput>;
  listEvents(
    args: ListEventsCommandInput,
    cb: (err: any, data?: ListEventsCommandOutput) => void
  ): void;
  listEvents(
    args: ListEventsCommandInput,
    options: CastlistRequestOptions,
    cb: (err: any, data?: ListEventsCommandOutput) => void
  ): void;

  /**
   * @see {@link ListSessionsCommand}
   */
  listSessions(): Promise<ListSessionsCommandOutput>;
  listSessions(
    args: ListSessionsCommandInput,
    options?: CastlistRequestOptions
  ): Promise<ListSessionsCommandOutput>;
  listSessions(
    args: ListSessionsCommandInput,
    cb: (err: any, data?: ListSessionsCommandOutput) => void
  ): void;
  listSessions(
    args: ListSessionsCommandInput,
    options: CastlistRequestOptions,
    cb: (err: any, data?: ListSessionsCommandOutput) => void
  ): void;

  /**
   * @see {@link ListSessionSettingsCommand}
   */
  listSessionSettings(
    args: ListSessionSettingsCommandInput,
    options?: CastlistRequestOptions
  ): Promise<ListSessionSettingsCommandOutput>;
  listSessionSettings(
    args: ListSessionSettingsCommandInput,
    cb: (err: any, data?: ListSessionSettingsCommandOutput) => void
  ): void;
  listSessionSettings(
    args: ListSessionSettingsCommandInput,
    options: CastlistRequestOptions,
    cb: (err: any, data?: ListSessionSettingsCommandOutput) => void
  ): void;

  /**
   * @see {@link ListSettingsCommand}
   */
  listSettings(): Promise<ListSettingsCommandOutput>;
  listSettings(
    args: ListSettingsCommandInput,
    options?: CastlistRequestOptions
  ): Promise<ListSettingsCommandOutput>;
  listSettings(
    args: ListSettingsCommandInput,
    cb: (err: any, data?: ListSettingsCommandOutput) => void
  ): void;
  listSettings(
    args: ListSettingsCommandInput,
    options: CastlistRequestOptions,
    cb: (err: any, data?: ListSettingsCommandOutput) => void
  ): void;

  /**
   * @see {@link ListUsageCommand}
   */
  listUsage(
    args: ListUsageCommandInput,
    options?: CastlistRequestOptions
  ): Promise<ListUsageCommandOutput>;
  listUsage(
    args: ListUsageCommandInput,
    cb: (err: any, data?: ListUsageCommandOutput) => void
  ): void;
  listUsage(
    args: ListUsageCommandInput,
    options: CastlistRequestOptions,
    cb: (err: any, data?: ListUsageCommandOutput) => void
  ): void;

  /**
   * @see {@link ListWorkCommand}
   */
  listWork(
    args: ListWorkCommandInput,
    options?: CastlistRequestOptions
  ): Promise<ListWorkCommandOutput>;
  listWork(
    args: ListWorkCommandInput,
    cb: (err: any, data?: ListWorkCommandOutput) => void
  ): void;
  listWork(
    args: ListWorkCommandInput,
    options: CastlistRequestOptions,
    cb: (err: any, data?: ListWorkCommandOutput) => void
  ): void;

  /**
   * @see {@link PutEventCommand}
   */
  putEvent(
    args: PutEventCommandInput,
    options?: CastlistRequestOptions
  ): Promise<PutEventCommandOutput>;
  putEvent(
    args: PutEventCommandInput,
    cb: (err: any, data?: PutEventCommandOutput) => void
  ): void;
  putEvent(
    args: PutEventCommandInput,
    options: CastlistRequestOptions,
    cb: (err: any, data?: PutEventCommandOutput) => void
  ): void;

  /**
   * @see {@link PutLinkCommand}
   */
  putLink(
    args: PutLinkCommandInput,
    options?: CastlistRequestOptions
  ): Promise<PutLinkCommandOutput>;
  putLink(
    args: PutLinkCommandInput,
    cb: (err: any, data?: PutLinkCommandOutput) => void
  ): void;
  putLink(
    args: PutLinkCommandInput,
    options: CastlistRequestOptions,
    cb: (err: any, data?: PutLinkCommandOutput) => void
  ): void;

  /**
   * @see {@link PutRequestIntervalCommand}
   */
  putRequestInterval(
    args: PutRequestIntervalCommandInput,
    options?: CastlistRequestOptions
  ): Promise<PutRequestIntervalCommandOutput>;
  putRequestInterval(
    args: PutRequestIntervalCommandInput,
    cb: (err: any, data?: PutRequestIntervalCommandOutput) => void
  ): void;
  putRequestInterval(
    args: PutRequestIntervalCommandInput,
    options: CastlistRequestOptions,
    cb: (err: any, data?: PutRequestIntervalCommandOutput) => void
  ): void;

  /**
   * @see {@link PutSettingCommand}
   */
  putSetting(
    args: PutSettingCommandInput,
    options?: CastlistRequestOptions
  ): Promise<PutSettingCommandOutput>;
  putSetting(
    args: PutSettingCommandInput,
    cb: (err: any, data?: PutSettingCommandOutput) => void
  ): void;
  putSetting(
    args: PutSettingCommandInput,
    options: CastlistRequestOptions,
    cb: (err: any, data?: PutSettingCommandOutput) => void
  ): void;

  /**
   * @see {@link PutUsageCommand}
   */
  putUsage(
    args: PutUsageCommandInput,
    options?: CastlistRequestOptions
  ): Promise<PutUsageCommandOutput>;
  putUsage(
    args: PutUsageCommandInput,
    cb: (err: any, data?: PutUsageCommandOutput) => void
  ): void;
  putUsage(
    args: PutUsageCommandInput,
    options: CastlistRequestOptions,
    cb: (err: any, data?: PutUsageCommandOutput) => void
  ): void;

  /**
   * @see {@link PutWorkCommand}
   */
  putWork(
    args: PutWorkCommandInput,
    options?: CastlistRequestOptions
  ): Promise<PutWorkCommandOutput>;
  putWork(
    args: PutWorkCommandInput,
    cb: (err: any, data?: PutWorkCommandOutput) => void
  ): void;
  putWork(
    args: PutWorkCommandInput,
    options: CastlistRequestOptions,
    cb: (err: any, data?: PutWorkCommandOutput) => void
  ): void;

  /**
   * @see {@link RegisterActorCommand}
   */
  registerActor(
    args: RegisterActorCommandInput,
    options?: CastlistRequestOptions
  ): Promise<RegisterActorCommandOutput>;
  registerActor(
    args: RegisterActorCommandInput,
    cb: (err: any, data?: RegisterActorCommandOutput) => void
  ): void;
  registerActor(
    args: RegisterActorCommandInput,
    options: CastlistRequestOptions,
    cb: (err: any, data?: RegisterActorCommandOutput) => void
  ): void;

  /**
   * @see {@link RegisterSessionCommand}
   */
  registerSession(
    args: RegisterSessionCommandInput,
    options?: CastlistRequestOptions
  ): Promise<RegisterSessionCommandOutput>;
  registerSession(
    args: RegisterSessionCommandInput,
    cb: (err: any, data?: RegisterSessionCommandOutput) => void
  ): void;
  registerSession(
    args: RegisterSessionCommandInput,
    options: CastlistRequestOptions,
    cb: (err: any, data?: RegisterSessionCommandOutput) => void
  ): void;

  /**
   * @see {@link ResolveActorsCommand}
   */
  resolveActors(
    args: ResolveActorsCommandInput,
    options?: CastlistRequestOptions
  ): Promise<ResolveActorsCommandOutput>;
  resolveActors(
    args: ResolveActorsCommandInput,
    cb: (err: any, data?: ResolveActorsCommandOutput) => void
  ): void;
  resolveActors(
    args: ResolveActorsCommandInput,
    options: CastlistRequestOptions,
    cb: (err: any, data?: ResolveActorsCommandOutput) => void
  ): void;

  /**
   * @see {@link ResolveSessionsCommand}
   */
  resolveSessions(
    args: ResolveSessionsCommandInput,
    options?: CastlistRequestOptions
  ): Promise<ResolveSessionsCommandOutput>;
  resolveSessions(
    args: ResolveSessionsCommandInput,
    cb: (err: any, data?: ResolveSessionsCommandOutput) => void
  ): void;
  resolveSessions(
    args: ResolveSessionsCommandInput,
    options: CastlistRequestOptions,
    cb: (err: any, data?: ResolveSessionsCommandOutput) => void
  ): void;

  /**
   * @see {@link ListActorsCommand}
   * @param args - command input.
   * @param paginationConfig - optional pagination config.
   * @returns AsyncIterable of {@link ListActorsCommandOutput}.
   */
  paginateListActors(
    args?: ListActorsCommandInput,
    paginationConfig?: Omit<PaginationConfiguration, "client">
  ): Paginator<ListActorsCommandOutput>;

  /**
   * @see {@link ListEventsCommand}
   * @param args - command input.
   * @param paginationConfig - optional pagination config.
   * @returns AsyncIterable of {@link ListEventsCommandOutput}.
   */
  paginateListEvents(
    args?: ListEventsCommandInput,
    paginationConfig?: Omit<PaginationConfiguration, "client">
  ): Paginator<ListEventsCommandOutput>;

  /**
   * @see {@link ListSessionsCommand}
   * @param args - command input.
   * @param paginationConfig - optional pagination config.
   * @returns AsyncIterable of {@link ListSessionsCommandOutput}.
   */
  paginateListSessions(
    args?: ListSessionsCommandInput,
    paginationConfig?: Omit<PaginationConfiguration, "client">
  ): Paginator<ListSessionsCommandOutput>;

  /**
   * @see {@link ListSettingsCommand}
   * @param args - command input.
   * @param paginationConfig - optional pagination config.
   * @returns AsyncIterable of {@link ListSettingsCommandOutput}.
   */
  paginateListSettings(
    args?: ListSettingsCommandInput,
    paginationConfig?: Omit<PaginationConfiguration, "client">
  ): Paginator<ListSettingsCommandOutput>;

  /**
   * @see {@link ListUsageCommand}
   * @param args - command input.
   * @param paginationConfig - optional pagination config.
   * @returns AsyncIterable of {@link ListUsageCommandOutput}.
   */
  paginateListUsage(
    args: ListUsageCommandInput,
    paginationConfig?: Omit<PaginationConfiguration, "client">
  ): Paginator<ListUsageCommandOutput>;

  /**
   * @see {@link ListWorkCommand}
   * @param args - command input.
   * @param paginationConfig - optional pagination config.
   * @returns AsyncIterable of {@link ListWorkCommandOutput}.
   */
  paginateListWork(
    args: ListWorkCommandInput,
    paginationConfig?: Omit<PaginationConfiguration, "client">
  ): Paginator<ListWorkCommandOutput>;
}

/**
 * @public
 */
export class Castlist extends CastlistClient implements Castlist {}
createAggregatedClient(commands, Castlist, { paginators });
