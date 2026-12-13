// smithy-typescript generated code
import { createAggregatedClient } from "@smithy/core/client";
import type { HttpHandlerOptions as __HttpHandlerOptions, MetricsRecorder as __MetricsRecorder } from "@smithy/types";

import {
  type CloseIncidentCommandInput,
  type CloseIncidentCommandOutput,
  CloseIncidentCommand,
} from "./commands/CloseIncidentCommand";
import {
  type DismissGapCommandInput,
  type DismissGapCommandOutput,
  DismissGapCommand,
} from "./commands/DismissGapCommand";
import { type GetHealthCommandInput, type GetHealthCommandOutput, GetHealthCommand } from "./commands/GetHealthCommand";
import {
  type GetMetricsCommandInput,
  type GetMetricsCommandOutput,
  GetMetricsCommand,
} from "./commands/GetMetricsCommand";
import {
  type GetSyncStateCommandInput,
  type GetSyncStateCommandOutput,
  GetSyncStateCommand,
} from "./commands/GetSyncStateCommand";
import {
  type ListChangesCommandInput,
  type ListChangesCommandOutput,
  ListChangesCommand,
} from "./commands/ListChangesCommand";
import {
  type ListDeploymentsCommandInput,
  type ListDeploymentsCommandOutput,
  ListDeploymentsCommand,
} from "./commands/ListDeploymentsCommand";
import { type ListGapsCommandInput, type ListGapsCommandOutput, ListGapsCommand } from "./commands/ListGapsCommand";
import {
  type ListIncidentsCommandInput,
  type ListIncidentsCommandOutput,
  ListIncidentsCommand,
} from "./commands/ListIncidentsCommand";
import { type ListReposCommandInput, type ListReposCommandOutput, ListReposCommand } from "./commands/ListReposCommand";
import {
  type OpenIncidentCommandInput,
  type OpenIncidentCommandOutput,
  OpenIncidentCommand,
} from "./commands/OpenIncidentCommand";
import {
  type PutChangesCommandInput,
  type PutChangesCommandOutput,
  PutChangesCommand,
} from "./commands/PutChangesCommand";
import {
  type PutDeploymentCommandInput,
  type PutDeploymentCommandOutput,
  PutDeploymentCommand,
} from "./commands/PutDeploymentCommand";
import {
  type PutDeploymentCommitsCommandInput,
  type PutDeploymentCommitsCommandOutput,
  PutDeploymentCommitsCommand,
} from "./commands/PutDeploymentCommitsCommand";
import {
  type PutImageVersionsCommandInput,
  type PutImageVersionsCommandOutput,
  PutImageVersionsCommand,
} from "./commands/PutImageVersionsCommand";
import {
  type PutReleasesCommandInput,
  type PutReleasesCommandOutput,
  PutReleasesCommand,
} from "./commands/PutReleasesCommand";
import { type PutRepoCommandInput, type PutRepoCommandOutput, PutRepoCommand } from "./commands/PutRepoCommand";
import {
  type PutSyncRunCommandInput,
  type PutSyncRunCommandOutput,
  PutSyncRunCommand,
} from "./commands/PutSyncRunCommand";
import {
  type VoidDeploymentCommandInput,
  type VoidDeploymentCommandOutput,
  VoidDeploymentCommand,
} from "./commands/VoidDeploymentCommand";
import {
  type VoidIncidentCommandInput,
  type VoidIncidentCommandOutput,
  VoidIncidentCommand,
} from "./commands/VoidIncidentCommand";
import { FourKeysClient } from "./FourKeysClient";

const commands = {
  CloseIncidentCommand,
  DismissGapCommand,
  GetHealthCommand,
  GetMetricsCommand,
  GetSyncStateCommand,
  ListChangesCommand,
  ListDeploymentsCommand,
  ListGapsCommand,
  ListIncidentsCommand,
  ListReposCommand,
  OpenIncidentCommand,
  PutChangesCommand,
  PutDeploymentCommand,
  PutDeploymentCommitsCommand,
  PutImageVersionsCommand,
  PutReleasesCommand,
  PutRepoCommand,
  PutSyncRunCommand,
  VoidDeploymentCommand,
  VoidIncidentCommand,
};

/**
 * @public
 */
export interface FourKeysRequestOptions extends __HttpHandlerOptions {
  metricsRecorder?: __MetricsRecorder<unknown>;
}

export interface FourKeys {
  /**
   * @see {@link CloseIncidentCommand}
   */
  closeIncident(
    args: CloseIncidentCommandInput,
    options?: FourKeysRequestOptions
  ): Promise<CloseIncidentCommandOutput>;
  closeIncident(
    args: CloseIncidentCommandInput,
    cb: (err: any, data?: CloseIncidentCommandOutput) => void
  ): void;
  closeIncident(
    args: CloseIncidentCommandInput,
    options: FourKeysRequestOptions,
    cb: (err: any, data?: CloseIncidentCommandOutput) => void
  ): void;

  /**
   * @see {@link DismissGapCommand}
   */
  dismissGap(
    args: DismissGapCommandInput,
    options?: FourKeysRequestOptions
  ): Promise<DismissGapCommandOutput>;
  dismissGap(
    args: DismissGapCommandInput,
    cb: (err: any, data?: DismissGapCommandOutput) => void
  ): void;
  dismissGap(
    args: DismissGapCommandInput,
    options: FourKeysRequestOptions,
    cb: (err: any, data?: DismissGapCommandOutput) => void
  ): void;

  /**
   * @see {@link GetHealthCommand}
   */
  getHealth(): Promise<GetHealthCommandOutput>;
  getHealth(
    args: GetHealthCommandInput,
    options?: FourKeysRequestOptions
  ): Promise<GetHealthCommandOutput>;
  getHealth(
    args: GetHealthCommandInput,
    cb: (err: any, data?: GetHealthCommandOutput) => void
  ): void;
  getHealth(
    args: GetHealthCommandInput,
    options: FourKeysRequestOptions,
    cb: (err: any, data?: GetHealthCommandOutput) => void
  ): void;

  /**
   * @see {@link GetMetricsCommand}
   */
  getMetrics(): Promise<GetMetricsCommandOutput>;
  getMetrics(
    args: GetMetricsCommandInput,
    options?: FourKeysRequestOptions
  ): Promise<GetMetricsCommandOutput>;
  getMetrics(
    args: GetMetricsCommandInput,
    cb: (err: any, data?: GetMetricsCommandOutput) => void
  ): void;
  getMetrics(
    args: GetMetricsCommandInput,
    options: FourKeysRequestOptions,
    cb: (err: any, data?: GetMetricsCommandOutput) => void
  ): void;

  /**
   * @see {@link GetSyncStateCommand}
   */
  getSyncState(
    args: GetSyncStateCommandInput,
    options?: FourKeysRequestOptions
  ): Promise<GetSyncStateCommandOutput>;
  getSyncState(
    args: GetSyncStateCommandInput,
    cb: (err: any, data?: GetSyncStateCommandOutput) => void
  ): void;
  getSyncState(
    args: GetSyncStateCommandInput,
    options: FourKeysRequestOptions,
    cb: (err: any, data?: GetSyncStateCommandOutput) => void
  ): void;

  /**
   * @see {@link ListChangesCommand}
   */
  listChanges(): Promise<ListChangesCommandOutput>;
  listChanges(
    args: ListChangesCommandInput,
    options?: FourKeysRequestOptions
  ): Promise<ListChangesCommandOutput>;
  listChanges(
    args: ListChangesCommandInput,
    cb: (err: any, data?: ListChangesCommandOutput) => void
  ): void;
  listChanges(
    args: ListChangesCommandInput,
    options: FourKeysRequestOptions,
    cb: (err: any, data?: ListChangesCommandOutput) => void
  ): void;

  /**
   * @see {@link ListDeploymentsCommand}
   */
  listDeployments(): Promise<ListDeploymentsCommandOutput>;
  listDeployments(
    args: ListDeploymentsCommandInput,
    options?: FourKeysRequestOptions
  ): Promise<ListDeploymentsCommandOutput>;
  listDeployments(
    args: ListDeploymentsCommandInput,
    cb: (err: any, data?: ListDeploymentsCommandOutput) => void
  ): void;
  listDeployments(
    args: ListDeploymentsCommandInput,
    options: FourKeysRequestOptions,
    cb: (err: any, data?: ListDeploymentsCommandOutput) => void
  ): void;

  /**
   * @see {@link ListGapsCommand}
   */
  listGaps(): Promise<ListGapsCommandOutput>;
  listGaps(
    args: ListGapsCommandInput,
    options?: FourKeysRequestOptions
  ): Promise<ListGapsCommandOutput>;
  listGaps(
    args: ListGapsCommandInput,
    cb: (err: any, data?: ListGapsCommandOutput) => void
  ): void;
  listGaps(
    args: ListGapsCommandInput,
    options: FourKeysRequestOptions,
    cb: (err: any, data?: ListGapsCommandOutput) => void
  ): void;

  /**
   * @see {@link ListIncidentsCommand}
   */
  listIncidents(): Promise<ListIncidentsCommandOutput>;
  listIncidents(
    args: ListIncidentsCommandInput,
    options?: FourKeysRequestOptions
  ): Promise<ListIncidentsCommandOutput>;
  listIncidents(
    args: ListIncidentsCommandInput,
    cb: (err: any, data?: ListIncidentsCommandOutput) => void
  ): void;
  listIncidents(
    args: ListIncidentsCommandInput,
    options: FourKeysRequestOptions,
    cb: (err: any, data?: ListIncidentsCommandOutput) => void
  ): void;

  /**
   * @see {@link ListReposCommand}
   */
  listRepos(): Promise<ListReposCommandOutput>;
  listRepos(
    args: ListReposCommandInput,
    options?: FourKeysRequestOptions
  ): Promise<ListReposCommandOutput>;
  listRepos(
    args: ListReposCommandInput,
    cb: (err: any, data?: ListReposCommandOutput) => void
  ): void;
  listRepos(
    args: ListReposCommandInput,
    options: FourKeysRequestOptions,
    cb: (err: any, data?: ListReposCommandOutput) => void
  ): void;

  /**
   * @see {@link OpenIncidentCommand}
   */
  openIncident(
    args: OpenIncidentCommandInput,
    options?: FourKeysRequestOptions
  ): Promise<OpenIncidentCommandOutput>;
  openIncident(
    args: OpenIncidentCommandInput,
    cb: (err: any, data?: OpenIncidentCommandOutput) => void
  ): void;
  openIncident(
    args: OpenIncidentCommandInput,
    options: FourKeysRequestOptions,
    cb: (err: any, data?: OpenIncidentCommandOutput) => void
  ): void;

  /**
   * @see {@link PutChangesCommand}
   */
  putChanges(
    args: PutChangesCommandInput,
    options?: FourKeysRequestOptions
  ): Promise<PutChangesCommandOutput>;
  putChanges(
    args: PutChangesCommandInput,
    cb: (err: any, data?: PutChangesCommandOutput) => void
  ): void;
  putChanges(
    args: PutChangesCommandInput,
    options: FourKeysRequestOptions,
    cb: (err: any, data?: PutChangesCommandOutput) => void
  ): void;

  /**
   * @see {@link PutDeploymentCommand}
   */
  putDeployment(
    args: PutDeploymentCommandInput,
    options?: FourKeysRequestOptions
  ): Promise<PutDeploymentCommandOutput>;
  putDeployment(
    args: PutDeploymentCommandInput,
    cb: (err: any, data?: PutDeploymentCommandOutput) => void
  ): void;
  putDeployment(
    args: PutDeploymentCommandInput,
    options: FourKeysRequestOptions,
    cb: (err: any, data?: PutDeploymentCommandOutput) => void
  ): void;

  /**
   * @see {@link PutDeploymentCommitsCommand}
   */
  putDeploymentCommits(
    args: PutDeploymentCommitsCommandInput,
    options?: FourKeysRequestOptions
  ): Promise<PutDeploymentCommitsCommandOutput>;
  putDeploymentCommits(
    args: PutDeploymentCommitsCommandInput,
    cb: (err: any, data?: PutDeploymentCommitsCommandOutput) => void
  ): void;
  putDeploymentCommits(
    args: PutDeploymentCommitsCommandInput,
    options: FourKeysRequestOptions,
    cb: (err: any, data?: PutDeploymentCommitsCommandOutput) => void
  ): void;

  /**
   * @see {@link PutImageVersionsCommand}
   */
  putImageVersions(
    args: PutImageVersionsCommandInput,
    options?: FourKeysRequestOptions
  ): Promise<PutImageVersionsCommandOutput>;
  putImageVersions(
    args: PutImageVersionsCommandInput,
    cb: (err: any, data?: PutImageVersionsCommandOutput) => void
  ): void;
  putImageVersions(
    args: PutImageVersionsCommandInput,
    options: FourKeysRequestOptions,
    cb: (err: any, data?: PutImageVersionsCommandOutput) => void
  ): void;

  /**
   * @see {@link PutReleasesCommand}
   */
  putReleases(
    args: PutReleasesCommandInput,
    options?: FourKeysRequestOptions
  ): Promise<PutReleasesCommandOutput>;
  putReleases(
    args: PutReleasesCommandInput,
    cb: (err: any, data?: PutReleasesCommandOutput) => void
  ): void;
  putReleases(
    args: PutReleasesCommandInput,
    options: FourKeysRequestOptions,
    cb: (err: any, data?: PutReleasesCommandOutput) => void
  ): void;

  /**
   * @see {@link PutRepoCommand}
   */
  putRepo(
    args: PutRepoCommandInput,
    options?: FourKeysRequestOptions
  ): Promise<PutRepoCommandOutput>;
  putRepo(
    args: PutRepoCommandInput,
    cb: (err: any, data?: PutRepoCommandOutput) => void
  ): void;
  putRepo(
    args: PutRepoCommandInput,
    options: FourKeysRequestOptions,
    cb: (err: any, data?: PutRepoCommandOutput) => void
  ): void;

  /**
   * @see {@link PutSyncRunCommand}
   */
  putSyncRun(
    args: PutSyncRunCommandInput,
    options?: FourKeysRequestOptions
  ): Promise<PutSyncRunCommandOutput>;
  putSyncRun(
    args: PutSyncRunCommandInput,
    cb: (err: any, data?: PutSyncRunCommandOutput) => void
  ): void;
  putSyncRun(
    args: PutSyncRunCommandInput,
    options: FourKeysRequestOptions,
    cb: (err: any, data?: PutSyncRunCommandOutput) => void
  ): void;

  /**
   * @see {@link VoidDeploymentCommand}
   */
  voidDeployment(
    args: VoidDeploymentCommandInput,
    options?: FourKeysRequestOptions
  ): Promise<VoidDeploymentCommandOutput>;
  voidDeployment(
    args: VoidDeploymentCommandInput,
    cb: (err: any, data?: VoidDeploymentCommandOutput) => void
  ): void;
  voidDeployment(
    args: VoidDeploymentCommandInput,
    options: FourKeysRequestOptions,
    cb: (err: any, data?: VoidDeploymentCommandOutput) => void
  ): void;

  /**
   * @see {@link VoidIncidentCommand}
   */
  voidIncident(
    args: VoidIncidentCommandInput,
    options?: FourKeysRequestOptions
  ): Promise<VoidIncidentCommandOutput>;
  voidIncident(
    args: VoidIncidentCommandInput,
    cb: (err: any, data?: VoidIncidentCommandOutput) => void
  ): void;
  voidIncident(
    args: VoidIncidentCommandInput,
    options: FourKeysRequestOptions,
    cb: (err: any, data?: VoidIncidentCommandOutput) => void
  ): void;
}

/**
 * 開発の Four Keys（デプロイの頻度・変更のリードタイム・変更障害率・復元時間）を数えるサーバー。
 * 受けるのは、`Host` が 127.0.0.1・localhost の要求だけ。
 * @public
 */
export class FourKeys extends FourKeysClient implements FourKeys {}
createAggregatedClient(commands, FourKeys);
