import type { Paginator } from "@smithy/types";
import { ListFilesCommandInput, ListFilesCommandOutput } from "../commands/ListFilesCommand";
import type { ArtifactShelfPaginationConfiguration } from "./Interfaces";
/**
 * @public
 */
export declare const paginateListFiles: (config: ArtifactShelfPaginationConfiguration, input: ListFilesCommandInput, ...rest: any[]) => Paginator<ListFilesCommandOutput>;
