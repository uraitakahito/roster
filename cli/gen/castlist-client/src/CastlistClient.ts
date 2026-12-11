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
  defaultCastlistHttpAuthSchemeParametersProvider,
  resolveHttpAuthSchemeConfig,
} from "./auth/httpAuthSchemeProvider";
import type { GetActorCommandInput, GetActorCommandOutput } from "./commands/GetActorCommand";
import type {
  GetActorSettingAtCommandInput,
  GetActorSettingAtCommandOutput,
} from "./commands/GetActorSettingAtCommand";
import type { GetGraphCommandInput, GetGraphCommandOutput } from "./commands/GetGraphCommand";
import type { GetHealthCommandInput, GetHealthCommandOutput } from "./commands/GetHealthCommand";
import type { GetLineageCommandInput, GetLineageCommandOutput } from "./commands/GetLineageCommand";
import type {
  GetRequestIntervalFrameCommandInput,
  GetRequestIntervalFrameCommandOutput,
} from "./commands/GetRequestIntervalFrameCommand";
import type { GetSessionCommandInput, GetSessionCommandOutput } from "./commands/GetSessionCommand";
import type {
  GetSessionLineageCommandInput,
  GetSessionLineageCommandOutput,
} from "./commands/GetSessionLineageCommand";
import type {
  GetSessionSettingAtCommandInput,
  GetSessionSettingAtCommandOutput,
} from "./commands/GetSessionSettingAtCommand";
import type { GetTimelineCommandInput, GetTimelineCommandOutput } from "./commands/GetTimelineCommand";
import type { GetToolUseFrameCommandInput, GetToolUseFrameCommandOutput } from "./commands/GetToolUseFrameCommand";
import type { ListActorsCommandInput, ListActorsCommandOutput } from "./commands/ListActorsCommand";
import type {
  ListActorSettingsCommandInput,
  ListActorSettingsCommandOutput,
} from "./commands/ListActorSettingsCommand";
import type { ListEventsCommandInput, ListEventsCommandOutput } from "./commands/ListEventsCommand";
import type { ListSessionsCommandInput, ListSessionsCommandOutput } from "./commands/ListSessionsCommand";
import type {
  ListSessionSettingsCommandInput,
  ListSessionSettingsCommandOutput,
} from "./commands/ListSessionSettingsCommand";
import type { ListSettingsCommandInput, ListSettingsCommandOutput } from "./commands/ListSettingsCommand";
import type { ListUsageCommandInput, ListUsageCommandOutput } from "./commands/ListUsageCommand";
import type { ListWorkCommandInput, ListWorkCommandOutput } from "./commands/ListWorkCommand";
import type { PutEventCommandInput, PutEventCommandOutput } from "./commands/PutEventCommand";
import type { PutLinkCommandInput, PutLinkCommandOutput } from "./commands/PutLinkCommand";
import type {
  PutRequestIntervalCommandInput,
  PutRequestIntervalCommandOutput,
} from "./commands/PutRequestIntervalCommand";
import type { PutSettingCommandInput, PutSettingCommandOutput } from "./commands/PutSettingCommand";
import type { PutUsageCommandInput, PutUsageCommandOutput } from "./commands/PutUsageCommand";
import type { PutWorkCommandInput, PutWorkCommandOutput } from "./commands/PutWorkCommand";
import type { RegisterActorCommandInput, RegisterActorCommandOutput } from "./commands/RegisterActorCommand";
import type { RegisterSessionCommandInput, RegisterSessionCommandOutput } from "./commands/RegisterSessionCommand";
import type { ResolveActorsCommandInput, ResolveActorsCommandOutput } from "./commands/ResolveActorsCommand";
import type { ResolveSessionsCommandInput, ResolveSessionsCommandOutput } from "./commands/ResolveSessionsCommand";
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
  | GetActorCommandInput
  | GetActorSettingAtCommandInput
  | GetGraphCommandInput
  | GetHealthCommandInput
  | GetLineageCommandInput
  | GetRequestIntervalFrameCommandInput
  | GetSessionCommandInput
  | GetSessionLineageCommandInput
  | GetSessionSettingAtCommandInput
  | GetTimelineCommandInput
  | GetToolUseFrameCommandInput
  | ListActorSettingsCommandInput
  | ListActorsCommandInput
  | ListEventsCommandInput
  | ListSessionSettingsCommandInput
  | ListSessionsCommandInput
  | ListSettingsCommandInput
  | ListUsageCommandInput
  | ListWorkCommandInput
  | PutEventCommandInput
  | PutLinkCommandInput
  | PutRequestIntervalCommandInput
  | PutSettingCommandInput
  | PutUsageCommandInput
  | PutWorkCommandInput
  | RegisterActorCommandInput
  | RegisterSessionCommandInput
  | ResolveActorsCommandInput
  | ResolveSessionsCommandInput;

/**
 * @public
 */
export type ServiceOutputTypes =
  | GetActorCommandOutput
  | GetActorSettingAtCommandOutput
  | GetGraphCommandOutput
  | GetHealthCommandOutput
  | GetLineageCommandOutput
  | GetRequestIntervalFrameCommandOutput
  | GetSessionCommandOutput
  | GetSessionLineageCommandOutput
  | GetSessionSettingAtCommandOutput
  | GetTimelineCommandOutput
  | GetToolUseFrameCommandOutput
  | ListActorSettingsCommandOutput
  | ListActorsCommandOutput
  | ListEventsCommandOutput
  | ListSessionSettingsCommandOutput
  | ListSessionsCommandOutput
  | ListSettingsCommandOutput
  | ListUsageCommandOutput
  | ListWorkCommandOutput
  | PutEventCommandOutput
  | PutLinkCommandOutput
  | PutRequestIntervalCommandOutput
  | PutSettingCommandOutput
  | PutUsageCommandOutput
  | PutWorkCommandOutput
  | RegisterActorCommandOutput
  | RegisterSessionCommandOutput
  | ResolveActorsCommandOutput
  | ResolveSessionsCommandOutput;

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
export type CastlistClientConfigType = Partial<__SmithyConfiguration<__HttpHandlerOptions>> &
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
 *  The configuration interface of CastlistClient class constructor that set the region, credentials and other options.
 */
export interface CastlistClientConfig extends CastlistClientConfigType {}

/**
 * @public
 */
export type CastlistClientResolvedConfigType = __SmithyResolvedConfiguration<__HttpHandlerOptions> &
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
 *  The resolved configuration interface of CastlistClient class. This is resolved and normalized from the {@link CastlistClientConfig | constructor configuration interface}.
 */
export interface CastlistClientResolvedConfig extends CastlistClientResolvedConfigType {}

/**
 * @public
 */
export class CastlistClient extends __Client<
  __HttpHandlerOptions,
  ServiceInputTypes,
  ServiceOutputTypes,
  CastlistClientResolvedConfig
> {
  /**
   * The resolved configuration of CastlistClient class. This is resolved and normalized from the {@link CastlistClientConfig | constructor configuration interface}.
   */
  readonly config: CastlistClientResolvedConfig;

  constructor(...[configuration]: __CheckOptionalClientConfig<CastlistClientConfig>) {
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
        httpAuthSchemeParametersProvider: defaultCastlistHttpAuthSchemeParametersProvider,
        identityProviderConfigProvider: async (config: CastlistClientResolvedConfig) =>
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
