import type { Paginator } from "@smithy/types";
import { ListPagesCommandInput, ListPagesCommandOutput } from "../commands/ListPagesCommand";
import type { ArtifactShelfPaginationConfiguration } from "./Interfaces";
/**
 * @public
 */
export declare const paginateListPages: (config: ArtifactShelfPaginationConfiguration, input: ListPagesCommandInput, ...rest: any[]) => Paginator<ListPagesCommandOutput>;
