"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.LocalIssues = void 0;
// smithy-typescript generated code
const client_1 = require("@smithy/core/client");
const CheckOutboundCommand_1 = require("./commands/CheckOutboundCommand");
const CreateIssueCommand_1 = require("./commands/CreateIssueCommand");
const GetAllowedOwnersCommand_1 = require("./commands/GetAllowedOwnersCommand");
const GetHealthCommand_1 = require("./commands/GetHealthCommand");
const GetIssueCommand_1 = require("./commands/GetIssueCommand");
const LinkIssueCommand_1 = require("./commands/LinkIssueCommand");
const ListIssuesCommand_1 = require("./commands/ListIssuesCommand");
const LowerIssueCommand_1 = require("./commands/LowerIssueCommand");
const PairIssueCommand_1 = require("./commands/PairIssueCommand");
const PutExternalRefCommand_1 = require("./commands/PutExternalRefCommand");
const RaiseIssueCommand_1 = require("./commands/RaiseIssueCommand");
const SyncCounterpartCommand_1 = require("./commands/SyncCounterpartCommand");
const UnlinkIssueCommand_1 = require("./commands/UnlinkIssueCommand");
const UpdateIssueCommand_1 = require("./commands/UpdateIssueCommand");
const LocalIssuesClient_1 = require("./LocalIssuesClient");
const ListIssuesPaginator_1 = require("./pagination/ListIssuesPaginator");
const commands = {
    CheckOutboundCommand: CheckOutboundCommand_1.CheckOutboundCommand,
    CreateIssueCommand: CreateIssueCommand_1.CreateIssueCommand,
    GetAllowedOwnersCommand: GetAllowedOwnersCommand_1.GetAllowedOwnersCommand,
    GetHealthCommand: GetHealthCommand_1.GetHealthCommand,
    GetIssueCommand: GetIssueCommand_1.GetIssueCommand,
    LinkIssueCommand: LinkIssueCommand_1.LinkIssueCommand,
    ListIssuesCommand: ListIssuesCommand_1.ListIssuesCommand,
    LowerIssueCommand: LowerIssueCommand_1.LowerIssueCommand,
    PairIssueCommand: PairIssueCommand_1.PairIssueCommand,
    PutExternalRefCommand: PutExternalRefCommand_1.PutExternalRefCommand,
    RaiseIssueCommand: RaiseIssueCommand_1.RaiseIssueCommand,
    SyncCounterpartCommand: SyncCounterpartCommand_1.SyncCounterpartCommand,
    UnlinkIssueCommand: UnlinkIssueCommand_1.UnlinkIssueCommand,
    UpdateIssueCommand: UpdateIssueCommand_1.UpdateIssueCommand,
};
const paginators = {
    paginateListIssues: ListIssuesPaginator_1.paginateListIssues,
};
/**
 * CEO と AI だけが使う、手元の課題の置き場のサーバー。
 *
 * - URL は `http://127.0.0.1:8811/`。
 * - 受けるのは、`Host` が 127.0.0.1・localhost の要求だけ。`Origin` の付いた書く要求も断る（どちらも 403）。
 * - 本文を読めない時は、どの操作も 400（型は `SerializationException`）。
 * - 本文は 4 MiB まで（413）。5 秒で答えられなければ 503。
 * - 誤りの答えは、header `X-Amzn-Errortype` に型の名、本文に `\{"message": …\}`。
 * - 課題の番号は `local-<数>`。受ける時は大文字・小文字を問わず、返す時はいつも小文字。
 * - 書く操作の `actor` は、書いた人の名（roster が送る CEO・メンバーのセッションの名）。local-issues は名を確かめない
 *   （CEO だけに許す操作の見分けは roster がする）。
 * - local-issues は外（Jira・GitHub）へつながらない。外の課題の写しは roster が読んで送る（`PutExternalRef`・`SyncCounterpart`）。
 * - 対の課題: Jira・GitHub の共有の課題 1 つに、ローカルの課題 1 つを対にする（`counterpart`）。正本は Jira・GitHub で、
 *   対の課題の題と状態は roster の読み直し（`SyncCounterpart`）が書く（`UpdateIssue` では替えない）。
 * - 子の課題: ローカルの課題は、ローカルの課題 1 つを親に持てる（`parent`）。親が済んでも子は閉じない。
 * @public
 */
class LocalIssues extends LocalIssuesClient_1.LocalIssuesClient {
}
exports.LocalIssues = LocalIssues;
(0, client_1.createAggregatedClient)(commands, LocalIssues, { paginators });
