import type { HttpHandlerOptions as __HttpHandlerOptions, MetricsRecorder as __MetricsRecorder, PaginationConfiguration, Paginator } from "@smithy/types";
import { type GetHealthCommandInput, type GetHealthCommandOutput } from "./commands/GetHealthCommand";
import { type GetMessageFacetsCommandInput, type GetMessageFacetsCommandOutput } from "./commands/GetMessageFacetsCommand";
import { type ListMessagesCommandInput, type ListMessagesCommandOutput } from "./commands/ListMessagesCommand";
import { type PutMessageCommandInput, type PutMessageCommandOutput } from "./commands/PutMessageCommand";
import { PagetrayClient } from "./PagetrayClient";
/**
 * @public
 */
export interface PagetrayRequestOptions extends __HttpHandlerOptions {
    metricsRecorder?: __MetricsRecorder<unknown>;
}
export interface Pagetray {
    /**
     * @see {@link GetHealthCommand}
     */
    getHealth(): Promise<GetHealthCommandOutput>;
    getHealth(args: GetHealthCommandInput, options?: PagetrayRequestOptions): Promise<GetHealthCommandOutput>;
    getHealth(args: GetHealthCommandInput, cb: (err: any, data?: GetHealthCommandOutput) => void): void;
    getHealth(args: GetHealthCommandInput, options: PagetrayRequestOptions, cb: (err: any, data?: GetHealthCommandOutput) => void): void;
    /**
     * @see {@link GetMessageFacetsCommand}
     */
    getMessageFacets(): Promise<GetMessageFacetsCommandOutput>;
    getMessageFacets(args: GetMessageFacetsCommandInput, options?: PagetrayRequestOptions): Promise<GetMessageFacetsCommandOutput>;
    getMessageFacets(args: GetMessageFacetsCommandInput, cb: (err: any, data?: GetMessageFacetsCommandOutput) => void): void;
    getMessageFacets(args: GetMessageFacetsCommandInput, options: PagetrayRequestOptions, cb: (err: any, data?: GetMessageFacetsCommandOutput) => void): void;
    /**
     * @see {@link ListMessagesCommand}
     */
    listMessages(): Promise<ListMessagesCommandOutput>;
    listMessages(args: ListMessagesCommandInput, options?: PagetrayRequestOptions): Promise<ListMessagesCommandOutput>;
    listMessages(args: ListMessagesCommandInput, cb: (err: any, data?: ListMessagesCommandOutput) => void): void;
    listMessages(args: ListMessagesCommandInput, options: PagetrayRequestOptions, cb: (err: any, data?: ListMessagesCommandOutput) => void): void;
    /**
     * @see {@link PutMessageCommand}
     */
    putMessage(args: PutMessageCommandInput, options?: PagetrayRequestOptions): Promise<PutMessageCommandOutput>;
    putMessage(args: PutMessageCommandInput, cb: (err: any, data?: PutMessageCommandOutput) => void): void;
    putMessage(args: PutMessageCommandInput, options: PagetrayRequestOptions, cb: (err: any, data?: PutMessageCommandOutput) => void): void;
    /**
     * @see {@link ListMessagesCommand}
     * @param args - command input.
     * @param paginationConfig - optional pagination config.
     * @returns AsyncIterable of {@link ListMessagesCommandOutput}.
     */
    paginateListMessages(args?: ListMessagesCommandInput, paginationConfig?: Omit<PaginationConfiguration, "client">): Paginator<ListMessagesCommandOutput>;
}
/**
 * @public
 */
export declare class Pagetray extends PagetrayClient implements Pagetray {
}
