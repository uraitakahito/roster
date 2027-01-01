// smithy-typescript generated code
import {
  type HostHeaderInputConfig,
  type HostHeaderResolvedConfig,
  type UserAgentInputConfig,
  type UserAgentResolvedConfig,
  getHostHeaderPlugin,
  getLoggerPlugin,
  getRecursionDetectionPlugin,
  getUserAgentPlugin,
  resolveHostHeaderConfig,
  resolveUserAgentConfig,
} from "@aws-sdk/core/client";
import {
  DefaultIdentityProviderConfig,
  getHttpAuthSchemeEndpointRuleSetPlugin,
  getHttpSigningPlugin,
} from "@smithy/core";
import {
  type DefaultsMode as __DefaultsMode,
  type SmithyConfiguration as __SmithyConfiguration,
  type SmithyResolvedConfiguration as __SmithyResolvedConfiguration,
  Client as __Client,
} from "@smithy/core/client";
import {
  type EndpointInputConfig,
  type EndpointRequiredInputConfig,
  type EndpointRequiredResolvedConfig,
  type EndpointResolvedConfig,
  resolveEndpointConfig,
  resolveEndpointRequiredConfig,
} from "@smithy/core/endpoints";
import { type HttpHandlerUserInput as __HttpHandlerUserInput, getContentLengthPlugin } from "@smithy/core/protocols";
import {
  type RetryInputConfig,
  type RetryResolvedConfig,
  getRetryPlugin,
  resolveRetryConfig,
} from "@smithy/core/retry";
import { getSchemaSerdePlugin } from "@smithy/core/schema";
import type {
  BodyLengthCalculator as __BodyLengthCalculator,
  CheckOptionalClientConfig as __CheckOptionalClientConfig,
  ChecksumConstructor as __ChecksumConstructor,
  Decoder as __Decoder,
  Encoder as __Encoder,
  HashConstructor as __HashConstructor,
  HttpHandlerOptions as __HttpHandlerOptions,
  Logger as __Logger,
  Provider as __Provider,
  StreamCollector as __StreamCollector,
  UrlParser as __UrlParser,
  UserAgent as __UserAgent,
} from "@smithy/types";

import {
  type HttpAuthSchemeInputConfig,
  type HttpAuthSchemeResolvedConfig,
  defaultResourceSchedulerHttpAuthSchemeParametersProvider,
  resolveHttpAuthSchemeConfig,
} from "./auth/httpAuthSchemeProvider";
import type { AskPermitCommandInput, AskPermitCommandOutput } from "./commands/AskPermitCommand";
import type { BeatRunCommandInput, BeatRunCommandOutput } from "./commands/BeatRunCommand";
import type { BeginRunCommandInput, BeginRunCommandOutput } from "./commands/BeginRunCommand";
import type { BeginShotCommandInput, BeginShotCommandOutput } from "./commands/BeginShotCommand";
import type { EndRunCommandInput, EndRunCommandOutput } from "./commands/EndRunCommand";
import type { ExportRecordsCommandInput, ExportRecordsCommandOutput } from "./commands/ExportRecordsCommand";
import type { GetHealthCommandInput, GetHealthCommandOutput } from "./commands/GetHealthCommand";
import type { GetLinesCommandInput, GetLinesCommandOutput } from "./commands/GetLinesCommand";
import type { GetManualCommandInput, GetManualCommandOutput } from "./commands/GetManualCommand";
import type { GetScopeCommandInput, GetScopeCommandOutput } from "./commands/GetScopeCommand";
import type { GetStateCommandInput, GetStateCommandOutput } from "./commands/GetStateCommand";
import type { ImportHandAsksCommandInput, ImportHandAsksCommandOutput } from "./commands/ImportHandAsksCommand";
import type { ImportRecordsCommandInput, ImportRecordsCommandOutput } from "./commands/ImportRecordsCommand";
import type { ListAsksCommandInput, ListAsksCommandOutput } from "./commands/ListAsksCommand";
import type { ListHistoryCommandInput, ListHistoryCommandOutput } from "./commands/ListHistoryCommand";
import type { ListNoticesCommandInput, ListNoticesCommandOutput } from "./commands/ListNoticesCommand";
import type { ListPermitsCommandInput, ListPermitsCommandOutput } from "./commands/ListPermitsCommand";
import type { ListRunsCommandInput, ListRunsCommandOutput } from "./commands/ListRunsCommand";
import type { PlacePermitCommandInput, PlacePermitCommandOutput } from "./commands/PlacePermitCommand";
import type { PutLinesCommandInput, PutLinesCommandOutput } from "./commands/PutLinesCommand";
import type { PutScopeCommandInput, PutScopeCommandOutput } from "./commands/PutScopeCommand";
import type { RemovePermitCommandInput, RemovePermitCommandOutput } from "./commands/RemovePermitCommand";
import type { ReplayHandAsksCommandInput, ReplayHandAsksCommandOutput } from "./commands/ReplayHandAsksCommand";
import type { ReportGoneCommandInput, ReportGoneCommandOutput } from "./commands/ReportGoneCommand";
import type { SetAutoCommandInput, SetAutoCommandOutput } from "./commands/SetAutoCommand";
import type { SetManualCommandInput, SetManualCommandOutput } from "./commands/SetManualCommand";
import type { TakeNoticeCommandInput, TakeNoticeCommandOutput } from "./commands/TakeNoticeCommand";
import type { WithdrawAskCommandInput, WithdrawAskCommandOutput } from "./commands/WithdrawAskCommand";
import {
  type ClientInputEndpointParameters,
  type ClientResolvedEndpointParameters,
  type EndpointParameters,
  resolveClientEndpointParameters,
} from "./endpoint/EndpointParameters";
import { getRuntimeConfig as __getRuntimeConfig } from "./runtimeConfig";
import { type RuntimeExtension, type RuntimeExtensionsConfig, resolveRuntimeExtensions } from "./runtimeExtensions";

export { __Client };

/**
 * @public
 */
export type ServiceInputTypes =
  | AskPermitCommandInput
  | BeatRunCommandInput
  | BeginRunCommandInput
  | BeginShotCommandInput
  | EndRunCommandInput
  | ExportRecordsCommandInput
  | GetHealthCommandInput
  | GetLinesCommandInput
  | GetManualCommandInput
  | GetScopeCommandInput
  | GetStateCommandInput
  | ImportHandAsksCommandInput
  | ImportRecordsCommandInput
  | ListAsksCommandInput
  | ListHistoryCommandInput
  | ListNoticesCommandInput
  | ListPermitsCommandInput
  | ListRunsCommandInput
  | PlacePermitCommandInput
  | PutLinesCommandInput
  | PutScopeCommandInput
  | RemovePermitCommandInput
  | ReplayHandAsksCommandInput
  | ReportGoneCommandInput
  | SetAutoCommandInput
  | SetManualCommandInput
  | TakeNoticeCommandInput
  | WithdrawAskCommandInput;

/**
 * @public
 */
export type ServiceOutputTypes =
  | AskPermitCommandOutput
  | BeatRunCommandOutput
  | BeginRunCommandOutput
  | BeginShotCommandOutput
  | EndRunCommandOutput
  | ExportRecordsCommandOutput
  | GetHealthCommandOutput
  | GetLinesCommandOutput
  | GetManualCommandOutput
  | GetScopeCommandOutput
  | GetStateCommandOutput
  | ImportHandAsksCommandOutput
  | ImportRecordsCommandOutput
  | ListAsksCommandOutput
  | ListHistoryCommandOutput
  | ListNoticesCommandOutput
  | ListPermitsCommandOutput
  | ListRunsCommandOutput
  | PlacePermitCommandOutput
  | PutLinesCommandOutput
  | PutScopeCommandOutput
  | RemovePermitCommandOutput
  | ReplayHandAsksCommandOutput
  | ReportGoneCommandOutput
  | SetAutoCommandOutput
  | SetManualCommandOutput
  | TakeNoticeCommandOutput
  | WithdrawAskCommandOutput;

/**
 * @public
 */
export interface ClientDefaults extends Partial<__SmithyConfiguration<__HttpHandlerOptions>> {
  /**
   * The HTTP handler to use or its constructor options. Fetch in browser and Https in Nodejs.
   */
  requestHandler?: __HttpHandlerUserInput;

  /**
   * A constructor for a class implementing the {@link @smithy/types#ChecksumConstructor} interface
   * that computes the SHA-256 HMAC or checksum of a string or binary buffer.
   * @internal
   */
  sha256?: __ChecksumConstructor | __HashConstructor;

  /**
   * The function that will be used to convert strings into HTTP endpoints.
   * @internal
   */
  urlParser?: __UrlParser;

  /**
   * A function that can calculate the length of a request body.
   * @internal
   */
  bodyLengthChecker?: __BodyLengthCalculator;

  /**
   * A function that converts a stream into an array of bytes.
   * @internal
   */
  streamCollector?: __StreamCollector;

  /**
   * The function that will be used to convert a base64-encoded string to a byte array.
   * @internal
   */
  base64Decoder?: __Decoder;

  /**
   * The function that will be used to convert binary data to a base64-encoded string.
   * @internal
   */
  base64Encoder?: __Encoder;

  /**
   * The function that will be used to convert a UTF8-encoded string to a byte array.
   * @internal
   */
  utf8Decoder?: __Decoder;

  /**
   * The function that will be used to convert binary data to a UTF-8 encoded string.
   * @internal
   */
  utf8Encoder?: __Encoder;

  /**
   * The runtime environment.
   * @internal
   */
  runtime?: string;

  /**
   * Disable dynamically changing the endpoint of the client based on the hostPrefix
   * trait of an operation.
   */
  disableHostPrefix?: boolean;

  /**
   * Value for how many times a request will be made at most in case of retry.
   */
  maxAttempts?: number | __Provider<number>;

  /**
   * Specifies which retry algorithm to use.
   * Accepted values are "standard" and "adaptive".
   * @see https://docs.aws.amazon.com/sdkref/latest/guide/feature-retry-behavior.html
   *
   */
  retryMode?: string | __Provider<string>;

  /**
   * Optional logger for logging debug/info/warn/error.
   */
  logger?: __Logger;

  /**
   * Optional extensions
   */
  extensions?: RuntimeExtension[];

  /**
   * The {@link @smithy/smithy-client#DefaultsMode} that will be used to determine how certain default configuration options are resolved in the SDK.
   */
  defaultsMode?: __DefaultsMode | __Provider<__DefaultsMode>;
  /**
   * Setting a client profile is similar to setting a value for the
   * AWS_PROFILE environment variable. Setting a profile on a client
   * in code only affects the single client instance, unlike AWS_PROFILE.
   *
   * When set, and only for environments where an AWS configuration
   * file exists, fields configurable by this file will be retrieved
   * from the specified profile within that file.
   * Conflicting code configuration and environment variables will
   * still have higher priority.
   *
   * For client credential resolution that involves checking the AWS
   * configuration file, the client's profile (this value) will be
   * used unless a different profile is set in the credential
   * provider options.
   *
   */
  profile?: string;

  /**
   * The provider populating default tracking information to be sent with `user-agent`, `x-amz-user-agent` header
   * @internal
   */
  defaultUserAgentProvider?: __Provider<__UserAgent>;

}

/**
 * @public
 */
export type ResourceSchedulerClientConfigType = Partial<__SmithyConfiguration<__HttpHandlerOptions>> &
  ClientDefaults &
  RetryInputConfig &
  HostHeaderInputConfig &
  EndpointInputConfig<EndpointParameters> &
  EndpointRequiredInputConfig &
  UserAgentInputConfig &
  HttpAuthSchemeInputConfig &
  ClientInputEndpointParameters;
/**
 * @public
 *
 *  The configuration interface of ResourceSchedulerClient class constructor that set the region, credentials and other options.
 */
export interface ResourceSchedulerClientConfig extends ResourceSchedulerClientConfigType {}

/**
 * @public
 */
export type ResourceSchedulerClientResolvedConfigType = __SmithyResolvedConfiguration<__HttpHandlerOptions> &
  Required<ClientDefaults> &
  RuntimeExtensionsConfig &
  RetryResolvedConfig &
  HostHeaderResolvedConfig &
  EndpointResolvedConfig<EndpointParameters> &
  EndpointRequiredResolvedConfig &
  UserAgentResolvedConfig &
  HttpAuthSchemeResolvedConfig &
  ClientResolvedEndpointParameters;
/**
 * @public
 *
 *  The resolved configuration interface of ResourceSchedulerClient class. This is resolved and normalized from the {@link ResourceSchedulerClientConfig | constructor configuration interface}.
 */
export interface ResourceSchedulerClientResolvedConfig extends ResourceSchedulerClientResolvedConfigType {}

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
export class ResourceSchedulerClient extends __Client<
  __HttpHandlerOptions,
  ServiceInputTypes,
  ServiceOutputTypes,
  ResourceSchedulerClientResolvedConfig
> {
  /**
   * The resolved configuration of ResourceSchedulerClient class. This is resolved and normalized from the {@link ResourceSchedulerClientConfig | constructor configuration interface}.
   */
  readonly config: ResourceSchedulerClientResolvedConfig;

  constructor(...[configuration]: __CheckOptionalClientConfig<ResourceSchedulerClientConfig>) {
    const _config_0 = __getRuntimeConfig(configuration || {});
    super(_config_0 as any);
    this.initConfig = _config_0;
    const _config_1 = resolveClientEndpointParameters(_config_0);
    const _config_2 = resolveRetryConfig(_config_1);
    const _config_3 = resolveHostHeaderConfig(_config_2);
    const _config_4 = resolveEndpointConfig(_config_3);
    const _config_5 = resolveEndpointRequiredConfig(_config_4);
    const _config_6 = resolveUserAgentConfig(_config_5);
    const _config_7 = resolveHttpAuthSchemeConfig(_config_6);
    const _config_8 = resolveRuntimeExtensions(_config_7, configuration?.extensions || []);
    this.config = _config_8;
    this.middlewareStack.use(getSchemaSerdePlugin(this.config));
    this.middlewareStack.use(getRetryPlugin(this.config));
    this.middlewareStack.use(getContentLengthPlugin(this.config));
    this.middlewareStack.use(getHttpSigningPlugin(this.config));
    this.middlewareStack.use(getHostHeaderPlugin(this.config));
    this.middlewareStack.use(getLoggerPlugin(this.config));
    this.middlewareStack.use(getRecursionDetectionPlugin(this.config));
    this.middlewareStack.use(getUserAgentPlugin(this.config));
    this.middlewareStack.use(
      getHttpAuthSchemeEndpointRuleSetPlugin(this.config, {
        httpAuthSchemeParametersProvider: defaultResourceSchedulerHttpAuthSchemeParametersProvider,
        identityProviderConfigProvider: async (config: ResourceSchedulerClientResolvedConfig) =>
          new DefaultIdentityProviderConfig({}),
      })
    );
  }

  /**
   * Destroy underlying resources, like sockets. It's usually not necessary to do this.
   * However in Node.js, it's best to explicitly shut down the client's agent when it is no longer needed.
   * Otherwise, sockets might stay open for quite a long time before the server terminates them.
   */
  destroy(): void {
    super.destroy();
  }
}
