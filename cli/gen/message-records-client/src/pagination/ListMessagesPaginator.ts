// smithy-typescript generated code
import { createPaginator } from "@smithy/core";
import type { Paginator } from "@smithy/types";

import {
  ListMessagesCommand,
  ListMessagesCommandInput,
  ListMessagesCommandOutput,
} from "../commands/ListMessagesCommand";
import { MessageRecordsClient } from "../MessageRecordsClient";
import type { MessageRecordsPaginationConfiguration } from "./Interfaces";

/**
 * @public
 */
export const paginateListMessages: (
  config: MessageRecordsPaginationConfiguration,
  input: ListMessagesCommandInput,
  ...rest: any[]
) => Paginator<ListMessagesCommandOutput> = createPaginator<
  MessageRecordsPaginationConfiguration,
  ListMessagesCommandInput,
  ListMessagesCommandOutput
>(MessageRecordsClient, ListMessagesCommand, "nextToken", "nextToken", "maxResults");
