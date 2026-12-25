"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MessageRecords = void 0;
// smithy-typescript generated code
const client_1 = require("@smithy/core/client");
const GetHealthCommand_1 = require("./commands/GetHealthCommand");
const GetMessageFacetsCommand_1 = require("./commands/GetMessageFacetsCommand");
const ListMessagesCommand_1 = require("./commands/ListMessagesCommand");
const PutMessageCommand_1 = require("./commands/PutMessageCommand");
const MessageRecordsClient_1 = require("./MessageRecordsClient");
const ListMessagesPaginator_1 = require("./pagination/ListMessagesPaginator");
const commands = {
    GetHealthCommand: GetHealthCommand_1.GetHealthCommand,
    GetMessageFacetsCommand: GetMessageFacetsCommand_1.GetMessageFacetsCommand,
    ListMessagesCommand: ListMessagesCommand_1.ListMessagesCommand,
    PutMessageCommand: PutMessageCommand_1.PutMessageCommand,
};
const paginators = {
    paginateListMessages: ListMessagesPaginator_1.paginateListMessages,
};
/**
 * @public
 */
class MessageRecords extends MessageRecordsClient_1.MessageRecordsClient {
}
exports.MessageRecords = MessageRecords;
(0, client_1.createAggregatedClient)(commands, MessageRecords, { paginators });
