// smithy-typescript generated code
import { createPaginator } from "@smithy/core";
import type { Paginator } from "@smithy/types";

import { CastlistClient } from "../CastlistClient";
import {
  ListSessionsCommand,
  ListSessionsCommandInput,
  ListSessionsCommandOutput,
} from "../commands/ListSessionsCommand";
import type { CastlistPaginationConfiguration } from "./Interfaces";

/**
 * @public
 */
export const paginateListSessions: (
  config: CastlistPaginationConfiguration,
  input: ListSessionsCommandInput,
  ...rest: any[]
) => Paginator<ListSessionsCommandOutput> = createPaginator<
  CastlistPaginationConfiguration,
  ListSessionsCommandInput,
  ListSessionsCommandOutput
>(CastlistClient, ListSessionsCommand, "nextToken", "nextToken", "maxResults");
