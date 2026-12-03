"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.paginateListPages = void 0;
// smithy-typescript generated code
const core_1 = require("@smithy/core");
const ArtifactShelfClient_1 = require("../ArtifactShelfClient");
const ListPagesCommand_1 = require("../commands/ListPagesCommand");
/**
 * @public
 */
exports.paginateListPages = (0, core_1.createPaginator)(ArtifactShelfClient_1.ArtifactShelfClient, ListPagesCommand_1.ListPagesCommand, "nextToken", "nextToken", "maxResults");
