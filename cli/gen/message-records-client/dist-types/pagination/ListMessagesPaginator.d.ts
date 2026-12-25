import type { Paginator } from "@smithy/types";
import { ListMessagesCommandInput, ListMessagesCommandOutput } from "../commands/ListMessagesCommand";
import type { MessageRecordsPaginationConfiguration } from "./Interfaces";
/**
 * @public
 */
export declare const paginateListMessages: (config: MessageRecordsPaginationConfiguration, input: ListMessagesCommandInput, ...rest: any[]) => Paginator<ListMessagesCommandOutput>;
