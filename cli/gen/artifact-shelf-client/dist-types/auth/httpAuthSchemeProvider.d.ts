import type { HandlerExecutionContext, HttpAuthScheme, HttpAuthSchemeParameters, HttpAuthSchemeParametersProvider, HttpAuthSchemeProvider, Provider } from "@smithy/types";
import type { ArtifactShelfClientResolvedConfig } from "../ArtifactShelfClient";
/**
 * @internal
 */
export interface ArtifactShelfHttpAuthSchemeParameters extends HttpAuthSchemeParameters {
}
/**
 * @internal
 */
export interface ArtifactShelfHttpAuthSchemeParametersProvider extends HttpAuthSchemeParametersProvider<ArtifactShelfClientResolvedConfig, HandlerExecutionContext, ArtifactShelfHttpAuthSchemeParameters, object> {
}
/**
 * @internal
 */
export declare const defaultArtifactShelfHttpAuthSchemeParametersProvider: (config: ArtifactShelfClientResolvedConfig, context: HandlerExecutionContext, input: object) => Promise<ArtifactShelfHttpAuthSchemeParameters>;
/**
 * @internal
 */
export interface ArtifactShelfHttpAuthSchemeProvider extends HttpAuthSchemeProvider<ArtifactShelfHttpAuthSchemeParameters> {
}
/**
 * @internal
 */
export declare const defaultArtifactShelfHttpAuthSchemeProvider: ArtifactShelfHttpAuthSchemeProvider;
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
    httpAuthSchemeProvider?: ArtifactShelfHttpAuthSchemeProvider;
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
    readonly httpAuthSchemeProvider: ArtifactShelfHttpAuthSchemeProvider;
}
/**
 * @internal
 */
export declare const resolveHttpAuthSchemeConfig: <T>(config: T & HttpAuthSchemeInputConfig) => T & HttpAuthSchemeResolvedConfig;
