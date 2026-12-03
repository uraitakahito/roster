// smithy-typescript generated code
import { createPaginator } from "@smithy/core";
import type { Paginator } from "@smithy/types";

import { ArtifactShelfClient } from "../ArtifactShelfClient";
import { ListPagesCommand, ListPagesCommandInput, ListPagesCommandOutput } from "../commands/ListPagesCommand";
import type { ArtifactShelfPaginationConfiguration } from "./Interfaces";

/**
 * @public
 */
export const paginateListPages: (
  config: ArtifactShelfPaginationConfiguration,
  input: ListPagesCommandInput,
  ...rest: any[]
) => Paginator<ListPagesCommandOutput> = createPaginator<
  ArtifactShelfPaginationConfiguration,
  ListPagesCommandInput,
  ListPagesCommandOutput
>(ArtifactShelfClient, ListPagesCommand, "nextToken", "nextToken", "maxResults");
