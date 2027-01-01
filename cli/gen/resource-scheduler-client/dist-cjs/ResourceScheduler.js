"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ResourceScheduler = void 0;
// smithy-typescript generated code
const client_1 = require("@smithy/core/client");
const AskPermitCommand_1 = require("./commands/AskPermitCommand");
const BeatRunCommand_1 = require("./commands/BeatRunCommand");
const BeginRunCommand_1 = require("./commands/BeginRunCommand");
const BeginShotCommand_1 = require("./commands/BeginShotCommand");
const EndRunCommand_1 = require("./commands/EndRunCommand");
const ExportRecordsCommand_1 = require("./commands/ExportRecordsCommand");
const GetHealthCommand_1 = require("./commands/GetHealthCommand");
const GetLinesCommand_1 = require("./commands/GetLinesCommand");
const GetManualCommand_1 = require("./commands/GetManualCommand");
const GetScopeCommand_1 = require("./commands/GetScopeCommand");
const GetStateCommand_1 = require("./commands/GetStateCommand");
const ImportHandAsksCommand_1 = require("./commands/ImportHandAsksCommand");
const ImportRecordsCommand_1 = require("./commands/ImportRecordsCommand");
const ListAsksCommand_1 = require("./commands/ListAsksCommand");
const ListHistoryCommand_1 = require("./commands/ListHistoryCommand");
const ListNoticesCommand_1 = require("./commands/ListNoticesCommand");
const ListPermitsCommand_1 = require("./commands/ListPermitsCommand");
const ListRunsCommand_1 = require("./commands/ListRunsCommand");
const PlacePermitCommand_1 = require("./commands/PlacePermitCommand");
const PutLinesCommand_1 = require("./commands/PutLinesCommand");
const PutScopeCommand_1 = require("./commands/PutScopeCommand");
const RemovePermitCommand_1 = require("./commands/RemovePermitCommand");
const ReplayHandAsksCommand_1 = require("./commands/ReplayHandAsksCommand");
const ReportGoneCommand_1 = require("./commands/ReportGoneCommand");
const SetAutoCommand_1 = require("./commands/SetAutoCommand");
const SetManualCommand_1 = require("./commands/SetManualCommand");
const TakeNoticeCommand_1 = require("./commands/TakeNoticeCommand");
const WithdrawAskCommand_1 = require("./commands/WithdrawAskCommand");
const ResourceSchedulerClient_1 = require("./ResourceSchedulerClient");
const commands = {
    AskPermitCommand: AskPermitCommand_1.AskPermitCommand,
    BeatRunCommand: BeatRunCommand_1.BeatRunCommand,
    BeginRunCommand: BeginRunCommand_1.BeginRunCommand,
    BeginShotCommand: BeginShotCommand_1.BeginShotCommand,
    EndRunCommand: EndRunCommand_1.EndRunCommand,
    ExportRecordsCommand: ExportRecordsCommand_1.ExportRecordsCommand,
    GetHealthCommand: GetHealthCommand_1.GetHealthCommand,
    GetLinesCommand: GetLinesCommand_1.GetLinesCommand,
    GetManualCommand: GetManualCommand_1.GetManualCommand,
    GetScopeCommand: GetScopeCommand_1.GetScopeCommand,
    GetStateCommand: GetStateCommand_1.GetStateCommand,
    ImportHandAsksCommand: ImportHandAsksCommand_1.ImportHandAsksCommand,
    ImportRecordsCommand: ImportRecordsCommand_1.ImportRecordsCommand,
    ListAsksCommand: ListAsksCommand_1.ListAsksCommand,
    ListHistoryCommand: ListHistoryCommand_1.ListHistoryCommand,
    ListNoticesCommand: ListNoticesCommand_1.ListNoticesCommand,
    ListPermitsCommand: ListPermitsCommand_1.ListPermitsCommand,
    ListRunsCommand: ListRunsCommand_1.ListRunsCommand,
    PlacePermitCommand: PlacePermitCommand_1.PlacePermitCommand,
    PutLinesCommand: PutLinesCommand_1.PutLinesCommand,
    PutScopeCommand: PutScopeCommand_1.PutScopeCommand,
    RemovePermitCommand: RemovePermitCommand_1.RemovePermitCommand,
    ReplayHandAsksCommand: ReplayHandAsksCommand_1.ReplayHandAsksCommand,
    ReportGoneCommand: ReportGoneCommand_1.ReportGoneCommand,
    SetAutoCommand: SetAutoCommand_1.SetAutoCommand,
    SetManualCommand: SetManualCommand_1.SetManualCommand,
    TakeNoticeCommand: TakeNoticeCommand_1.TakeNoticeCommand,
    WithdrawAskCommand: WithdrawAskCommand_1.WithdrawAskCommand,
};
/**
 * CPU 負荷の高い命令に資源の割り当てを出す、手元のサーバー。
 *
 * - URL は `http://127.0.0.1:8812/`。
 * - 受けるのは、`Host` が 127.0.0.1・localhost の要求だけ。`Origin` の付いた書く要求も断る（どちらも 403）。
 * - 本文を読めない時は、どの操作も 400（型は `SerializationException`）。
 * - 本文は 4 MiB まで（413）。5 秒で答えられなければ 503。書く操作の 503 は、書けたか分からない（送り直す前に読んで確かめる）。
 * - 誤りの答えは、header `X-Amzn-Errortype` に型の名、本文に `\{"message": …\}`。
 * @public
 */
class ResourceScheduler extends ResourceSchedulerClient_1.ResourceSchedulerClient {
}
exports.ResourceScheduler = ResourceScheduler;
(0, client_1.createAggregatedClient)(commands, ResourceScheduler);
