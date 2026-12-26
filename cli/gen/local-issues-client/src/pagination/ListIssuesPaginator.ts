// smithy-typescript generated code
import { createPaginator } from "@smithy/core";
import type { Paginator } from "@smithy/types";

import { ListIssuesCommand, ListIssuesCommandInput, ListIssuesCommandOutput } from "../commands/ListIssuesCommand";
import { LocalIssuesClient } from "../LocalIssuesClient";
import type { LocalIssuesPaginationConfiguration } from "./Interfaces";

/**
 * @public
 */
export const paginateListIssues: (
  config: LocalIssuesPaginationConfiguration,
  input: ListIssuesCommandInput,
  ...rest: any[]
) => Paginator<ListIssuesCommandOutput> = createPaginator<
  LocalIssuesPaginationConfiguration,
  ListIssuesCommandInput,
  ListIssuesCommandOutput
>(LocalIssuesClient, ListIssuesCommand, "nextToken", "nextToken", "maxResults");
