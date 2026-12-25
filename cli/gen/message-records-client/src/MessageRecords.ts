// smithy-typescript generated code
import { createAggregatedClient } from "@smithy/core/client";
import type {
  HttpHandlerOptions as __HttpHandlerOptions,
  MetricsRecorder as __MetricsRecorder,
  PaginationConfiguration,
  Paginator,
} from "@smithy/types";

import { type GetHealthCommandInput, type GetHealthCommandOutput, GetHealthCommand } from "./commands/GetHealthCommand";
import {
  type GetMessageFacetsCommandInput,
  type GetMessageFacetsCommandOutput,
  GetMessageFacetsCommand,
} from "./commands/GetMessageFacetsCommand";
import {
  type ListMessagesCommandInput,
  type ListMessagesCommandOutput,
  ListMessagesCommand,
} from "./commands/ListMessagesCommand";
import {
  type PutMessageCommandInput,
  type PutMessageCommandOutput,
  PutMessageCommand,
} from "./commands/PutMessageCommand";
import { MessageRecordsClient } from "./MessageRecordsClient";
import { paginateListMessages } from "./pagination/ListMessagesPaginator";

const commands = {
  GetHealthCommand,
  GetMessageFacetsCommand,
  ListMessagesCommand,
  PutMessageCommand,
};
const paginators = {
  paginateListMessages,
};

/**
 * @public
 */
export interface MessageRecordsRequestOptions extends __HttpHandlerOptions {
  metricsRecorder?: __MetricsRecorder<unknown>;
}

export interface MessageRecords {
  /**
   * @see {@link GetHealthCommand}
   */
  getHealth(): Promise<GetHealthCommandOutput>;
  getHealth(
    args: GetHealthCommandInput,
    options?: MessageRecordsRequestOptions
  ): Promise<GetHealthCommandOutput>;
  getHealth(
    args: GetHealthCommandInput,
    cb: (err: any, data?: GetHealthCommandOutput) => void
  ): void;
  getHealth(
    args: GetHealthCommandInput,
    options: MessageRecordsRequestOptions,
    cb: (err: any, data?: GetHealthCommandOutput) => void
  ): void;

  /**
   * @see {@link GetMessageFacetsCommand}
   */
  getMessageFacets(): Promise<GetMessageFacetsCommandOutput>;
  getMessageFacets(
    args: GetMessageFacetsCommandInput,
    options?: MessageRecordsRequestOptions
  ): Promise<GetMessageFacetsCommandOutput>;
  getMessageFacets(
    args: GetMessageFacetsCommandInput,
    cb: (err: any, data?: GetMessageFacetsCommandOutput) => void
  ): void;
  getMessageFacets(
    args: GetMessageFacetsCommandInput,
    options: MessageRecordsRequestOptions,
    cb: (err: any, data?: GetMessageFacetsCommandOutput) => void
  ): void;

  /**
   * @see {@link ListMessagesCommand}
   */
  listMessages(): Promise<ListMessagesCommandOutput>;
  listMessages(
    args: ListMessagesCommandInput,
    options?: MessageRecordsRequestOptions
  ): Promise<ListMessagesCommandOutput>;
  listMessages(
    args: ListMessagesCommandInput,
    cb: (err: any, data?: ListMessagesCommandOutput) => void
  ): void;
  listMessages(
    args: ListMessagesCommandInput,
    options: MessageRecordsRequestOptions,
    cb: (err: any, data?: ListMessagesCommandOutput) => void
  ): void;

  /**
   * @see {@link PutMessageCommand}
   */
  putMessage(
    args: PutMessageCommandInput,
    options?: MessageRecordsRequestOptions
  ): Promise<PutMessageCommandOutput>;
  putMessage(
    args: PutMessageCommandInput,
    cb: (err: any, data?: PutMessageCommandOutput) => void
  ): void;
  putMessage(
    args: PutMessageCommandInput,
    options: MessageRecordsRequestOptions,
    cb: (err: any, data?: PutMessageCommandOutput) => void
  ): void;

  /**
   * @see {@link ListMessagesCommand}
   * @param args - command input.
   * @param paginationConfig - optional pagination config.
   * @returns AsyncIterable of {@link ListMessagesCommandOutput}.
   */
  paginateListMessages(
    args?: ListMessagesCommandInput,
    paginationConfig?: Omit<PaginationConfiguration, "client">
  ): Paginator<ListMessagesCommandOutput>;
}

/**
 * @public
 */
export class MessageRecords extends MessageRecordsClient implements MessageRecords {}
createAggregatedClient(commands, MessageRecords, { paginators });
