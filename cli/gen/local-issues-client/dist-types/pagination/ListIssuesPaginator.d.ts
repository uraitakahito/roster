import type { Paginator } from "@smithy/types";
import { ListIssuesCommandInput, ListIssuesCommandOutput } from "../commands/ListIssuesCommand";
import type { LocalIssuesPaginationConfiguration } from "./Interfaces";
/**
 * @public
 */
export declare const paginateListIssues: (config: LocalIssuesPaginationConfiguration, input: ListIssuesCommandInput, ...rest: any[]) => Paginator<ListIssuesCommandOutput>;
