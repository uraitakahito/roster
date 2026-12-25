import type { HandlerExecutionContext, HttpAuthScheme, HttpAuthSchemeParameters, HttpAuthSchemeParametersProvider, HttpAuthSchemeProvider, Provider } from "@smithy/types";
import type { MessageRecordsClientResolvedConfig } from "../MessageRecordsClient";
/**
 * @internal
 */
export interface MessageRecordsHttpAuthSchemeParameters extends HttpAuthSchemeParameters {
}
/**
 * @internal
 */
export interface MessageRecordsHttpAuthSchemeParametersProvider extends HttpAuthSchemeParametersProvider<MessageRecordsClientResolvedConfig, HandlerExecutionContext, MessageRecordsHttpAuthSchemeParameters, object> {
}
/**
 * @internal
 */
export declare const defaultMessageRecordsHttpAuthSchemeParametersProvider: (config: MessageRecordsClientResolvedConfig, context: HandlerExecutionContext, input: object) => Promise<MessageRecordsHttpAuthSchemeParameters>;
/**
 * @internal
 */
export interface MessageRecordsHttpAuthSchemeProvider extends HttpAuthSchemeProvider<MessageRecordsHttpAuthSchemeParameters> {
}
/**
 * @internal
 */
export declare const defaultMessageRecordsHttpAuthSchemeProvider: MessageRecordsHttpAuthSchemeProvider;
/**
 * @public
 */
export interface HttpAuthSchemeInputConfig {
    /**
     * A comma-separated list of case-sensitive auth scheme names.
     * An auth scheme name is a fully qualified auth scheme ID with the namespace prefix trimmed.
     * For example, the auth scheme with ID aws.auth#sigv4 is named sigv4.
     * @public
     */
    authSchemePreference?: string[] | Provider<string[]>;
    /**
     * Configuration of HttpAuthSchemes for a client which provides default identity providers and signers per auth scheme.
     * @internal
     */
    httpAuthSchemes?: HttpAuthScheme[];
    /**
     * Configuration of an HttpAuthSchemeProvider for a client which resolves which HttpAuthScheme to use.
     * @internal
     */
    httpAuthSchemeProvider?: MessageRecordsHttpAuthSchemeProvider;
}
/**
 * @internal
 */
export interface HttpAuthSchemeResolvedConfig {
    /**
     * A comma-separated list of case-sensitive auth scheme names.
     * An auth scheme name is a fully qualified auth scheme ID with the namespace prefix trimmed.
     * For example, the auth scheme with ID aws.auth#sigv4 is named sigv4.
     * @public
     */
    readonly authSchemePreference: Provider<string[]>;
    /**
     * Configuration of HttpAuthSchemes for a client which provides default identity providers and signers per auth scheme.
     * @internal
     */
    readonly httpAuthSchemes: HttpAuthScheme[];
    /**
     * Configuration of an HttpAuthSchemeProvider for a client which resolves which HttpAuthScheme to use.
     * @internal
     */
    readonly httpAuthSchemeProvider: MessageRecordsHttpAuthSchemeProvider;
}
/**
 * @internal
 */
export declare const resolveHttpAuthSchemeConfig: <T>(config: T & HttpAuthSchemeInputConfig) => T & HttpAuthSchemeResolvedConfig;
