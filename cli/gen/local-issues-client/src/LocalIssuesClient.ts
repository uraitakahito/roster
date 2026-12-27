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
  defaultLocalIssuesHttpAuthSchemeParametersProvider,
  resolveHttpAuthSchemeConfig,
} from "./auth/httpAuthSchemeProvider";
import type { CheckOutboundCommandInput, CheckOutboundCommandOutput } from "./commands/CheckOutboundCommand";
import type { CreateIssueCommandInput, CreateIssueCommandOutput } from "./commands/CreateIssueCommand";
import type { GetAllowedOwnersCommandInput, GetAllowedOwnersCommandOutput } from "./commands/GetAllowedOwnersCommand";
import type { GetHealthCommandInput, GetHealthCommandOutput } from "./commands/GetHealthCommand";
import type { GetIssueCommandInput, GetIssueCommandOutput } from "./commands/GetIssueCommand";
import type { LinkIssueCommandInput, LinkIssueCommandOutput } from "./commands/LinkIssueCommand";
import type { ListIssuesCommandInput, ListIssuesCommandOutput } from "./commands/ListIssuesCommand";
import type { LowerIssueCommandInput, LowerIssueCommandOutput } from "./commands/LowerIssueCommand";
import type { PairIssueCommandInput, PairIssueCommandOutput } from "./commands/PairIssueCommand";
import type { PutExternalRefCommandInput, PutExternalRefCommandOutput } from "./commands/PutExternalRefCommand";
import type { RaiseIssueCommandInput, RaiseIssueCommandOutput } from "./commands/RaiseIssueCommand";
import type { SyncCounterpartCommandInput, SyncCounterpartCommandOutput } from "./commands/SyncCounterpartCommand";
import type { UnlinkIssueCommandInput, UnlinkIssueCommandOutput } from "./commands/UnlinkIssueCommand";
import type { UpdateIssueCommandInput, UpdateIssueCommandOutput } from "./commands/UpdateIssueCommand";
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
  | CheckOutboundCommandInput
  | CreateIssueCommandInput
  | GetAllowedOwnersCommandInput
  | GetHealthCommandInput
  | GetIssueCommandInput
  | LinkIssueCommandInput
  | ListIssuesCommandInput
  | LowerIssueCommandInput
  | PairIssueCommandInput
  | PutExternalRefCommandInput
  | RaiseIssueCommandInput
  | SyncCounterpartCommandInput
  | UnlinkIssueCommandInput
  | UpdateIssueCommandInput;

/**
 * @public
 */
export type ServiceOutputTypes =
  | CheckOutboundCommandOutput
  | CreateIssueCommandOutput
  | GetAllowedOwnersCommandOutput
  | GetHealthCommandOutput
  | GetIssueCommandOutput
  | LinkIssueCommandOutput
  | ListIssuesCommandOutput
  | LowerIssueCommandOutput
  | PairIssueCommandOutput
  | PutExternalRefCommandOutput
  | RaiseIssueCommandOutput
  | SyncCounterpartCommandOutput
  | UnlinkIssueCommandOutput
  | UpdateIssueCommandOutput;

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
export type LocalIssuesClientConfigType = Partial<__SmithyConfiguration<__HttpHandlerOptions>> &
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
 *  The configuration interface of LocalIssuesClient class constructor that set the region, credentials and other options.
 */
export interface LocalIssuesClientConfig extends LocalIssuesClientConfigType {}

/**
 * @public
 */
export type LocalIssuesClientResolvedConfigType = __SmithyResolvedConfiguration<__HttpHandlerOptions> &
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
 *  The resolved configuration interface of LocalIssuesClient class. This is resolved and normalized from the {@link LocalIssuesClientConfig | constructor configuration interface}.
 */
export interface LocalIssuesClientResolvedConfig extends LocalIssuesClientResolvedConfigType {}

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
export class LocalIssuesClient extends __Client<
  __HttpHandlerOptions,
  ServiceInputTypes,
  ServiceOutputTypes,
  LocalIssuesClientResolvedConfig
> {
  /**
   * The resolved configuration of LocalIssuesClient class. This is resolved and normalized from the {@link LocalIssuesClientConfig | constructor configuration interface}.
   */
  readonly config: LocalIssuesClientResolvedConfig;

  constructor(...[configuration]: __CheckOptionalClientConfig<LocalIssuesClientConfig>) {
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
        httpAuthSchemeParametersProvider: defaultLocalIssuesHttpAuthSchemeParametersProvider,
        identityProviderConfigProvider: async (config: LocalIssuesClientResolvedConfig) =>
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
