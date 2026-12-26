import type { HttpHandlerOptions as __HttpHandlerOptions, MetricsRecorder as __MetricsRecorder, PaginationConfiguration, Paginator } from "@smithy/types";
import { ArtifactShelfClient } from "./ArtifactShelfClient";
import { type AddReviewMarksCommandInput, type AddReviewMarksCommandOutput } from "./commands/AddReviewMarksCommand";
import { type CreateFileCommandInput, type CreateFileCommandOutput } from "./commands/CreateFileCommand";
import { type CreatePageCommandInput, type CreatePageCommandOutput } from "./commands/CreatePageCommand";
import { type DeleteFilesCommandInput, type DeleteFilesCommandOutput } from "./commands/DeleteFilesCommand";
import { type DeletePagesCommandInput, type DeletePagesCommandOutput } from "./commands/DeletePagesCommand";
import { type GetFileRulesCommandInput, type GetFileRulesCommandOutput } from "./commands/GetFileRulesCommand";
import { type GetHealthCommandInput, type GetHealthCommandOutput } from "./commands/GetHealthCommand";
import { type GetPageFacetsCommandInput, type GetPageFacetsCommandOutput } from "./commands/GetPageFacetsCommand";
import { type GetShrinkStatusCommandInput, type GetShrinkStatusCommandOutput } from "./commands/GetShrinkStatusCommand";
import { type ListFilesCommandInput, type ListFilesCommandOutput } from "./commands/ListFilesCommand";
import { type ListPagesCommandInput, type ListPagesCommandOutput } from "./commands/ListPagesCommand";
import { type ListReviewsCommandInput, type ListReviewsCommandOutput } from "./commands/ListReviewsCommand";
import { type SetReplyStateCommandInput, type SetReplyStateCommandOutput } from "./commands/SetReplyStateCommand";
/**
 * @public
 */
export interface ArtifactShelfRequestOptions extends __HttpHandlerOptions {
    metricsRecorder?: __MetricsRecorder<unknown>;
}
export interface ArtifactShelf {
    /**
     * @see {@link AddReviewMarksCommand}
     */
    addReviewMarks(args: AddReviewMarksCommandInput, options?: ArtifactShelfRequestOptions): Promise<AddReviewMarksCommandOutput>;
    addReviewMarks(args: AddReviewMarksCommandInput, cb: (err: any, data?: AddReviewMarksCommandOutput) => void): void;
    addReviewMarks(args: AddReviewMarksCommandInput, options: ArtifactShelfRequestOptions, cb: (err: any, data?: AddReviewMarksCommandOutput) => void): void;
    /**
     * @see {@link CreateFileCommand}
     */
    createFile(args: CreateFileCommandInput, options?: ArtifactShelfRequestOptions): Promise<CreateFileCommandOutput>;
    createFile(args: CreateFileCommandInput, cb: (err: any, data?: CreateFileCommandOutput) => void): void;
    createFile(args: CreateFileCommandInput, options: ArtifactShelfRequestOptions, cb: (err: any, data?: CreateFileCommandOutput) => void): void;
    /**
     * @see {@link CreatePageCommand}
     */
    createPage(args: CreatePageCommandInput, options?: ArtifactShelfRequestOptions): Promise<CreatePageCommandOutput>;
    createPage(args: CreatePageCommandInput, cb: (err: any, data?: CreatePageCommandOutput) => void): void;
    createPage(args: CreatePageCommandInput, options: ArtifactShelfRequestOptions, cb: (err: any, data?: CreatePageCommandOutput) => void): void;
    /**
     * @see {@link DeleteFilesCommand}
     */
    deleteFiles(args: DeleteFilesCommandInput, options?: ArtifactShelfRequestOptions): Promise<DeleteFilesCommandOutput>;
    deleteFiles(args: DeleteFilesCommandInput, cb: (err: any, data?: DeleteFilesCommandOutput) => void): void;
    deleteFiles(args: DeleteFilesCommandInput, options: ArtifactShelfRequestOptions, cb: (err: any, data?: DeleteFilesCommandOutput) => void): void;
    /**
     * @see {@link DeletePagesCommand}
     */
    deletePages(args: DeletePagesCommandInput, options?: ArtifactShelfRequestOptions): Promise<DeletePagesCommandOutput>;
    deletePages(args: DeletePagesCommandInput, cb: (err: any, data?: DeletePagesCommandOutput) => void): void;
    deletePages(args: DeletePagesCommandInput, options: ArtifactShelfRequestOptions, cb: (err: any, data?: DeletePagesCommandOutput) => void): void;
    /**
     * @see {@link GetFileRulesCommand}
     */
    getFileRules(): Promise<GetFileRulesCommandOutput>;
    getFileRules(args: GetFileRulesCommandInput, options?: ArtifactShelfRequestOptions): Promise<GetFileRulesCommandOutput>;
    getFileRules(args: GetFileRulesCommandInput, cb: (err: any, data?: GetFileRulesCommandOutput) => void): void;
    getFileRules(args: GetFileRulesCommandInput, options: ArtifactShelfRequestOptions, cb: (err: any, data?: GetFileRulesCommandOutput) => void): void;
    /**
     * @see {@link GetHealthCommand}
     */
    getHealth(): Promise<GetHealthCommandOutput>;
    getHealth(args: GetHealthCommandInput, options?: ArtifactShelfRequestOptions): Promise<GetHealthCommandOutput>;
    getHealth(args: GetHealthCommandInput, cb: (err: any, data?: GetHealthCommandOutput) => void): void;
    getHealth(args: GetHealthCommandInput, options: ArtifactShelfRequestOptions, cb: (err: any, data?: GetHealthCommandOutput) => void): void;
    /**
     * @see {@link GetPageFacetsCommand}
     */
    getPageFacets(): Promise<GetPageFacetsCommandOutput>;
    getPageFacets(args: GetPageFacetsCommandInput, options?: ArtifactShelfRequestOptions): Promise<GetPageFacetsCommandOutput>;
    getPageFacets(args: GetPageFacetsCommandInput, cb: (err: any, data?: GetPageFacetsCommandOutput) => void): void;
    getPageFacets(args: GetPageFacetsCommandInput, options: ArtifactShelfRequestOptions, cb: (err: any, data?: GetPageFacetsCommandOutput) => void): void;
    /**
     * @see {@link GetShrinkStatusCommand}
     */
    getShrinkStatus(): Promise<GetShrinkStatusCommandOutput>;
    getShrinkStatus(args: GetShrinkStatusCommandInput, options?: ArtifactShelfRequestOptions): Promise<GetShrinkStatusCommandOutput>;
    getShrinkStatus(args: GetShrinkStatusCommandInput, cb: (err: any, data?: GetShrinkStatusCommandOutput) => void): void;
    getShrinkStatus(args: GetShrinkStatusCommandInput, options: ArtifactShelfRequestOptions, cb: (err: any, data?: GetShrinkStatusCommandOutput) => void): void;
    /**
     * @see {@link ListFilesCommand}
     */
    listFiles(): Promise<ListFilesCommandOutput>;
    listFiles(args: ListFilesCommandInput, options?: ArtifactShelfRequestOptions): Promise<ListFilesCommandOutput>;
    listFiles(args: ListFilesCommandInput, cb: (err: any, data?: ListFilesCommandOutput) => void): void;
    listFiles(args: ListFilesCommandInput, options: ArtifactShelfRequestOptions, cb: (err: any, data?: ListFilesCommandOutput) => void): void;
    /**
     * @see {@link ListPagesCommand}
     */
    listPages(): Promise<ListPagesCommandOutput>;
    listPages(args: ListPagesCommandInput, options?: ArtifactShelfRequestOptions): Promise<ListPagesCommandOutput>;
    listPages(args: ListPagesCommandInput, cb: (err: any, data?: ListPagesCommandOutput) => void): void;
    listPages(args: ListPagesCommandInput, options: ArtifactShelfRequestOptions, cb: (err: any, data?: ListPagesCommandOutput) => void): void;
    /**
     * @see {@link ListReviewsCommand}
     */
    listReviews(args: ListReviewsCommandInput, options?: ArtifactShelfRequestOptions): Promise<ListReviewsCommandOutput>;
    listReviews(args: ListReviewsCommandInput, cb: (err: any, data?: ListReviewsCommandOutput) => void): void;
    listReviews(args: ListReviewsCommandInput, options: ArtifactShelfRequestOptions, cb: (err: any, data?: ListReviewsCommandOutput) => void): void;
    /**
     * @see {@link SetReplyStateCommand}
     */
    setReplyState(args: SetReplyStateCommandInput, options?: ArtifactShelfRequestOptions): Promise<SetReplyStateCommandOutput>;
    setReplyState(args: SetReplyStateCommandInput, cb: (err: any, data?: SetReplyStateCommandOutput) => void): void;
    setReplyState(args: SetReplyStateCommandInput, options: ArtifactShelfRequestOptions, cb: (err: any, data?: SetReplyStateCommandOutput) => void): void;
    /**
     * @see {@link ListFilesCommand}
     * @param args - command input.
     * @param paginationConfig - optional pagination config.
     * @returns AsyncIterable of {@link ListFilesCommandOutput}.
     */
    paginateListFiles(args?: ListFilesCommandInput, paginationConfig?: Omit<PaginationConfiguration, "client">): Paginator<ListFilesCommandOutput>;
    /**
     * @see {@link ListPagesCommand}
     * @param args - command input.
     * @param paginationConfig - optional pagination config.
     * @returns AsyncIterable of {@link ListPagesCommandOutput}.
     */
    paginateListPages(args?: ListPagesCommandInput, paginationConfig?: Omit<PaginationConfiguration, "client">): Paginator<ListPagesCommandOutput>;
}
/**
 * @public
 */
export declare class ArtifactShelf extends ArtifactShelfClient implements ArtifactShelf {
}
