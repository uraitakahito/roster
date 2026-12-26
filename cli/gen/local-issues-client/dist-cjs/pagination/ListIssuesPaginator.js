"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.paginateListIssues = void 0;
// smithy-typescript generated code
const core_1 = require("@smithy/core");
const ListIssuesCommand_1 = require("../commands/ListIssuesCommand");
const LocalIssuesClient_1 = require("../LocalIssuesClient");
/**
 * @public
 */
exports.paginateListIssues = (0, core_1.createPaginator)(LocalIssuesClient_1.LocalIssuesClient, ListIssuesCommand_1.ListIssuesCommand, "nextToken", "nextToken", "maxResults");
