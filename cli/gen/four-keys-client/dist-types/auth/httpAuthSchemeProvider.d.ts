import type { HandlerExecutionContext, HttpAuthScheme, HttpAuthSchemeParameters, HttpAuthSchemeParametersProvider, HttpAuthSchemeProvider, Provider } from "@smithy/types";
import type { FourKeysClientResolvedConfig } from "../FourKeysClient";
/**
 * @internal
 */
export interface FourKeysHttpAuthSchemeParameters extends HttpAuthSchemeParameters {
}
/**
 * @internal
 */
export interface FourKeysHttpAuthSchemeParametersProvider extends HttpAuthSchemeParametersProvider<FourKeysClientResolvedConfig, HandlerExecutionContext, FourKeysHttpAuthSchemeParameters, object> {
}
/**
 * @internal
 */
export declare const defaultFourKeysHttpAuthSchemeParametersProvider: (config: FourKeysClientResolvedConfig, context: HandlerExecutionContext, input: object) => Promise<FourKeysHttpAuthSchemeParameters>;
/**
 * @internal
 */
export interface FourKeysHttpAuthSchemeProvider extends HttpAuthSchemeProvider<FourKeysHttpAuthSchemeParameters> {
}
/**
 * @internal
 */
export declare const defaultFourKeysHttpAuthSchemeProvider: FourKeysHttpAuthSchemeProvider;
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
    httpAuthSchemeProvider?: FourKeysHttpAuthSchemeProvider;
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
    readonly httpAuthSchemeProvider: FourKeysHttpAuthSchemeProvider;
}
/**
 * @internal
 */
export declare const resolveHttpAuthSchemeConfig: <T>(config: T & HttpAuthSchemeInputConfig) => T & HttpAuthSchemeResolvedConfig;
