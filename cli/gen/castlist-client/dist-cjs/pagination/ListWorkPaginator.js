"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.paginateListWork = void 0;
// smithy-typescript generated code
const core_1 = require("@smithy/core");
const CastlistClient_1 = require("../CastlistClient");
const ListWorkCommand_1 = require("../commands/ListWorkCommand");
/**
 * @public
 */
exports.paginateListWork = (0, core_1.createPaginator)(CastlistClient_1.CastlistClient, ListWorkCommand_1.ListWorkCommand, "nextToken", "nextToken", "maxResults");
