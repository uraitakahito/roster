"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Castlist = void 0;
// smithy-typescript generated code
const client_1 = require("@smithy/core/client");
const CastlistClient_1 = require("./CastlistClient");
const GetActorCommand_1 = require("./commands/GetActorCommand");
const GetActorSettingAtCommand_1 = require("./commands/GetActorSettingAtCommand");
const GetGraphCommand_1 = require("./commands/GetGraphCommand");
const GetHealthCommand_1 = require("./commands/GetHealthCommand");
const GetLineageCommand_1 = require("./commands/GetLineageCommand");
const GetRequestIntervalFrameCommand_1 = require("./commands/GetRequestIntervalFrameCommand");
const GetSessionCommand_1 = require("./commands/GetSessionCommand");
const GetSessionLineageCommand_1 = require("./commands/GetSessionLineageCommand");
const GetSessionSettingAtCommand_1 = require("./commands/GetSessionSettingAtCommand");
const GetTimelineCommand_1 = require("./commands/GetTimelineCommand");
const GetToolUseFrameCommand_1 = require("./commands/GetToolUseFrameCommand");
const ListActorsCommand_1 = require("./commands/ListActorsCommand");
const ListActorSettingsCommand_1 = require("./commands/ListActorSettingsCommand");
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
const PutWorkCommand_1 = require("./commands/PutWorkCommand");
const RegisterActorCommand_1 = require("./commands/RegisterActorCommand");
const RegisterSessionCommand_1 = require("./commands/RegisterSessionCommand");
const ResolveActorsCommand_1 = require("./commands/ResolveActorsCommand");
const ResolveSessionsCommand_1 = require("./commands/ResolveSessionsCommand");
const ListActorsPaginator_1 = require("./pagination/ListActorsPaginator");
const ListEventsPaginator_1 = require("./pagination/ListEventsPaginator");
const ListSessionsPaginator_1 = require("./pagination/ListSessionsPaginator");
const ListSettingsPaginator_1 = require("./pagination/ListSettingsPaginator");
const ListUsagePaginator_1 = require("./pagination/ListUsagePaginator");
const ListWorkPaginator_1 = require("./pagination/ListWorkPaginator");
const commands = {
    GetActorCommand: GetActorCommand_1.GetActorCommand,
    GetActorSettingAtCommand: GetActorSettingAtCommand_1.GetActorSettingAtCommand,
    GetGraphCommand: GetGraphCommand_1.GetGraphCommand,
    GetHealthCommand: GetHealthCommand_1.GetHealthCommand,
    GetLineageCommand: GetLineageCommand_1.GetLineageCommand,
    GetRequestIntervalFrameCommand: GetRequestIntervalFrameCommand_1.GetRequestIntervalFrameCommand,
    GetSessionCommand: GetSessionCommand_1.GetSessionCommand,
    GetSessionLineageCommand: GetSessionLineageCommand_1.GetSessionLineageCommand,
    GetSessionSettingAtCommand: GetSessionSettingAtCommand_1.GetSessionSettingAtCommand,
    GetTimelineCommand: GetTimelineCommand_1.GetTimelineCommand,
    GetToolUseFrameCommand: GetToolUseFrameCommand_1.GetToolUseFrameCommand,
    ListActorsCommand: ListActorsCommand_1.ListActorsCommand,
    ListActorSettingsCommand: ListActorSettingsCommand_1.ListActorSettingsCommand,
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
    PutWorkCommand: PutWorkCommand_1.PutWorkCommand,
    RegisterActorCommand: RegisterActorCommand_1.RegisterActorCommand,
    RegisterSessionCommand: RegisterSessionCommand_1.RegisterSessionCommand,
    ResolveActorsCommand: ResolveActorsCommand_1.ResolveActorsCommand,
    ResolveSessionsCommand: ResolveSessionsCommand_1.ResolveSessionsCommand,
};
const paginators = {
    paginateListActors: ListActorsPaginator_1.paginateListActors,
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
