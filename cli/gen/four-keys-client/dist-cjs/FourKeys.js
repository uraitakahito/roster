"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.FourKeys = void 0;
// smithy-typescript generated code
const client_1 = require("@smithy/core/client");
const CloseIncidentCommand_1 = require("./commands/CloseIncidentCommand");
const DismissGapCommand_1 = require("./commands/DismissGapCommand");
const GetHealthCommand_1 = require("./commands/GetHealthCommand");
const GetMetricsCommand_1 = require("./commands/GetMetricsCommand");
const GetSyncStateCommand_1 = require("./commands/GetSyncStateCommand");
const ListChangesCommand_1 = require("./commands/ListChangesCommand");
const ListDeploymentsCommand_1 = require("./commands/ListDeploymentsCommand");
const ListGapsCommand_1 = require("./commands/ListGapsCommand");
const ListIncidentsCommand_1 = require("./commands/ListIncidentsCommand");
const ListReposCommand_1 = require("./commands/ListReposCommand");
const OpenIncidentCommand_1 = require("./commands/OpenIncidentCommand");
const PutChangesCommand_1 = require("./commands/PutChangesCommand");
const PutDeploymentCommand_1 = require("./commands/PutDeploymentCommand");
const PutDeploymentCommitsCommand_1 = require("./commands/PutDeploymentCommitsCommand");
const PutImageVersionsCommand_1 = require("./commands/PutImageVersionsCommand");
const PutReleasesCommand_1 = require("./commands/PutReleasesCommand");
const PutRepoCommand_1 = require("./commands/PutRepoCommand");
const PutSyncRunCommand_1 = require("./commands/PutSyncRunCommand");
const VoidDeploymentCommand_1 = require("./commands/VoidDeploymentCommand");
const VoidIncidentCommand_1 = require("./commands/VoidIncidentCommand");
const FourKeysClient_1 = require("./FourKeysClient");
const commands = {
    CloseIncidentCommand: CloseIncidentCommand_1.CloseIncidentCommand,
    DismissGapCommand: DismissGapCommand_1.DismissGapCommand,
    GetHealthCommand: GetHealthCommand_1.GetHealthCommand,
    GetMetricsCommand: GetMetricsCommand_1.GetMetricsCommand,
    GetSyncStateCommand: GetSyncStateCommand_1.GetSyncStateCommand,
    ListChangesCommand: ListChangesCommand_1.ListChangesCommand,
    ListDeploymentsCommand: ListDeploymentsCommand_1.ListDeploymentsCommand,
    ListGapsCommand: ListGapsCommand_1.ListGapsCommand,
    ListIncidentsCommand: ListIncidentsCommand_1.ListIncidentsCommand,
    ListReposCommand: ListReposCommand_1.ListReposCommand,
    OpenIncidentCommand: OpenIncidentCommand_1.OpenIncidentCommand,
    PutChangesCommand: PutChangesCommand_1.PutChangesCommand,
    PutDeploymentCommand: PutDeploymentCommand_1.PutDeploymentCommand,
    PutDeploymentCommitsCommand: PutDeploymentCommitsCommand_1.PutDeploymentCommitsCommand,
    PutImageVersionsCommand: PutImageVersionsCommand_1.PutImageVersionsCommand,
    PutReleasesCommand: PutReleasesCommand_1.PutReleasesCommand,
    PutRepoCommand: PutRepoCommand_1.PutRepoCommand,
    PutSyncRunCommand: PutSyncRunCommand_1.PutSyncRunCommand,
    VoidDeploymentCommand: VoidDeploymentCommand_1.VoidDeploymentCommand,
    VoidIncidentCommand: VoidIncidentCommand_1.VoidIncidentCommand,
};
/**
 * 開発の Four Keys（デプロイの頻度・変更のリードタイム・変更障害率・復元時間）を数えるサーバー。
 * 受けるのは、`Host` が 127.0.0.1・localhost の要求だけ。
 * @public
 */
class FourKeys extends FourKeysClient_1.FourKeysClient {
}
exports.FourKeys = FourKeys;
(0, client_1.createAggregatedClient)(commands, FourKeys);
