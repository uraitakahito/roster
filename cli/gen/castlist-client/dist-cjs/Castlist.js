"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Castlist = void 0;
// smithy-typescript generated code
const client_1 = require("@smithy/core/client");
const CastlistClient_1 = require("./CastlistClient");
const GetGraphCommand_1 = require("./commands/GetGraphCommand");
const GetHealthCommand_1 = require("./commands/GetHealthCommand");
const GetRequestIntervalFrameCommand_1 = require("./commands/GetRequestIntervalFrameCommand");
const GetSessionCommand_1 = require("./commands/GetSessionCommand");
const GetSessionLineageCommand_1 = require("./commands/GetSessionLineageCommand");
const GetSessionSettingAtCommand_1 = require("./commands/GetSessionSettingAtCommand");
const GetTimelineCommand_1 = require("./commands/GetTimelineCommand");
const GetToolUseFrameCommand_1 = require("./commands/GetToolUseFrameCommand");
const GetUsageFrameCommand_1 = require("./commands/GetUsageFrameCommand");
const ListEventsCommand_1 = require("./commands/ListEventsCommand");
const ListSessionsCommand_1 = require("./commands/ListSessionsCommand");
const ListSessionSettingsCommand_1 = require("./commands/ListSessionSettingsCommand");
const ListSettingsCommand_1 = require("./commands/ListSettingsCommand");
const ListUsageCommand_1 = require("./commands/ListUsageCommand");
const ListWorkCommand_1 = require("./commands/ListWorkCommand");
const PutEventCommand_1 = require("./commands/PutEventCommand");
const PutLinkCommand_1 = require("./commands/PutLinkCommand");
const PutRequestIntervalCommand_1 = require("./commands/PutRequestIntervalCommand");
const PutSettingCommand_1 = require("./commands/PutSettingCommand");
const PutUsageCommand_1 = require("./commands/PutUsageCommand");
const PutWaitCommand_1 = require("./commands/PutWaitCommand");
const PutWorkCommand_1 = require("./commands/PutWorkCommand");
const RegisterSessionCommand_1 = require("./commands/RegisterSessionCommand");
const ResolveSessionsCommand_1 = require("./commands/ResolveSessionsCommand");
const ListEventsPaginator_1 = require("./pagination/ListEventsPaginator");
const ListSessionsPaginator_1 = require("./pagination/ListSessionsPaginator");
const ListSettingsPaginator_1 = require("./pagination/ListSettingsPaginator");
const ListUsagePaginator_1 = require("./pagination/ListUsagePaginator");
const ListWorkPaginator_1 = require("./pagination/ListWorkPaginator");
const commands = {
    GetGraphCommand: GetGraphCommand_1.GetGraphCommand,
    GetHealthCommand: GetHealthCommand_1.GetHealthCommand,
    GetRequestIntervalFrameCommand: GetRequestIntervalFrameCommand_1.GetRequestIntervalFrameCommand,
    GetSessionCommand: GetSessionCommand_1.GetSessionCommand,
    GetSessionLineageCommand: GetSessionLineageCommand_1.GetSessionLineageCommand,
    GetSessionSettingAtCommand: GetSessionSettingAtCommand_1.GetSessionSettingAtCommand,
    GetTimelineCommand: GetTimelineCommand_1.GetTimelineCommand,
    GetToolUseFrameCommand: GetToolUseFrameCommand_1.GetToolUseFrameCommand,
    GetUsageFrameCommand: GetUsageFrameCommand_1.GetUsageFrameCommand,
    ListEventsCommand: ListEventsCommand_1.ListEventsCommand,
    ListSessionsCommand: ListSessionsCommand_1.ListSessionsCommand,
    ListSessionSettingsCommand: ListSessionSettingsCommand_1.ListSessionSettingsCommand,
    ListSettingsCommand: ListSettingsCommand_1.ListSettingsCommand,
    ListUsageCommand: ListUsageCommand_1.ListUsageCommand,
    ListWorkCommand: ListWorkCommand_1.ListWorkCommand,
    PutEventCommand: PutEventCommand_1.PutEventCommand,
    PutLinkCommand: PutLinkCommand_1.PutLinkCommand,
    PutRequestIntervalCommand: PutRequestIntervalCommand_1.PutRequestIntervalCommand,
    PutSettingCommand: PutSettingCommand_1.PutSettingCommand,
    PutUsageCommand: PutUsageCommand_1.PutUsageCommand,
    PutWaitCommand: PutWaitCommand_1.PutWaitCommand,
    PutWorkCommand: PutWorkCommand_1.PutWorkCommand,
    RegisterSessionCommand: RegisterSessionCommand_1.RegisterSessionCommand,
    ResolveSessionsCommand: ResolveSessionsCommand_1.ResolveSessionsCommand,
};
const paginators = {
    paginateListEvents: ListEventsPaginator_1.paginateListEvents,
    paginateListSessions: ListSessionsPaginator_1.paginateListSessions,
    paginateListSettings: ListSettingsPaginator_1.paginateListSettings,
    paginateListUsage: ListUsagePaginator_1.paginateListUsage,
    paginateListWork: ListWorkPaginator_1.paginateListWork,
};
/**
 * @public
 */
class Castlist extends CastlistClient_1.CastlistClient {
}
exports.Castlist = Castlist;
(0, client_1.createAggregatedClient)(commands, Castlist, { paginators });
