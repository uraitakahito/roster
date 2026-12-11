"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.paginateListSessions = void 0;
// smithy-typescript generated code
const core_1 = require("@smithy/core");
const CastlistClient_1 = require("../CastlistClient");
const ListSessionsCommand_1 = require("../commands/ListSessionsCommand");
/**
 * @public
 */
exports.paginateListSessions = (0, core_1.createPaginator)(CastlistClient_1.CastlistClient, ListSessionsCommand_1.ListSessionsCommand, "nextToken", "nextToken", "maxResults");
