// smithy-typescript generated code
import { createPaginator } from "@smithy/core";
import type { Paginator } from "@smithy/types";

import { CastlistClient } from "../CastlistClient";
import { ListWorkCommand, ListWorkCommandInput, ListWorkCommandOutput } from "../commands/ListWorkCommand";
import type { CastlistPaginationConfiguration } from "./Interfaces";

/**
 * @public
 */
export const paginateListWork: (
  config: CastlistPaginationConfiguration,
  input: ListWorkCommandInput,
  ...rest: any[]
) => Paginator<ListWorkCommandOutput> = createPaginator<
  CastlistPaginationConfiguration,
  ListWorkCommandInput,
  ListWorkCommandOutput
>(CastlistClient, ListWorkCommand, "nextToken", "nextToken", "maxResults");
