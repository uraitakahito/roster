"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.paginateListFiles = void 0;
// smithy-typescript generated code
const core_1 = require("@smithy/core");
const ArtifactShelfClient_1 = require("../ArtifactShelfClient");
const ListFilesCommand_1 = require("../commands/ListFilesCommand");
/**
 * @public
 */
exports.paginateListFiles = (0, core_1.createPaginator)(ArtifactShelfClient_1.ArtifactShelfClient, ListFilesCommand_1.ListFilesCommand, "nextToken", "nextToken", "maxResults");
