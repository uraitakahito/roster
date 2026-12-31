"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.resolveHttpAuthSchemeConfig = exports.defaultResourceSchedulerHttpAuthSchemeProvider = exports.defaultResourceSchedulerHttpAuthSchemeParametersProvider = void 0;
// smithy-typescript generated code
const client_1 = require("@smithy/core/client");
/**
 * @internal
 */
const defaultResourceSchedulerHttpAuthSchemeParametersProvider = async (config, context, input) => {
    return {
        operation: (0, client_1.getSmithyContext)(context).operation,
    };
};
exports.defaultResourceSchedulerHttpAuthSchemeParametersProvider = defaultResourceSchedulerHttpAuthSchemeParametersProvider;
function createSmithyApiNoAuthHttpAuthOption(authParameters) {
    return {
        schemeId: "smithy.api#noAuth",
    };
}
/**
 * @internal
 */
const defaultResourceSchedulerHttpAuthSchemeProvider = (authParameters) => {
    const options = [];
    switch (authParameters.operation) {
        default: {
            options.push(createSmithyApiNoAuthHttpAuthOption(authParameters));
        }
    }
    return options;
};
exports.defaultResourceSchedulerHttpAuthSchemeProvider = defaultResourceSchedulerHttpAuthSchemeProvider;
/**
 * @internal
 */
const resolveHttpAuthSchemeConfig = (config) => {
    return Object.assign(config, {
        authSchemePreference: (0, client_1.normalizeProvider)(config.authSchemePreference ?? []),
    });
};
exports.resolveHttpAuthSchemeConfig = resolveHttpAuthSchemeConfig;
