// smithy-typescript generated code
import { createPaginator } from "@smithy/core";
import type { Paginator } from "@smithy/types";

import { ArtifactShelfClient } from "../ArtifactShelfClient";
import { ListFilesCommand, ListFilesCommandInput, ListFilesCommandOutput } from "../commands/ListFilesCommand";
import type { ArtifactShelfPaginationConfiguration } from "./Interfaces";

/**
 * @public
 */
export const paginateListFiles: (
  config: ArtifactShelfPaginationConfiguration,
  input: ListFilesCommandInput,
  ...rest: any[]
) => Paginator<ListFilesCommandOutput> = createPaginator<
  ArtifactShelfPaginationConfiguration,
  ListFilesCommandInput,
  ListFilesCommandOutput
>(ArtifactShelfClient, ListFilesCommand, "nextToken", "nextToken", "maxResults");
