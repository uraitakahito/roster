import type { Paginator } from "@smithy/types";
import { ListWorkCommandInput, ListWorkCommandOutput } from "../commands/ListWorkCommand";
import type { CastlistPaginationConfiguration } from "./Interfaces";
/**
 * @public
 */
export declare const paginateListWork: (config: CastlistPaginationConfiguration, input: ListWorkCommandInput, ...rest: any[]) => Paginator<ListWorkCommandOutput>;
