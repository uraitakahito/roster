// Blender につながない、作り物の Blender の MCP の stdio の server（AI-136 の段 2）。公式の server と同じ名の道具を 2 つ持つ
// （execute_blender_code・get_blendfile_summary_path_info）。届いた tools/call の道具の名だけを $FAKE_BLENDER_MCP_LOG の file に 1 行ずつ書き（code は書かない）、
// 決まった答えを返す。試験（guard-blender-mcp.test.ts）と、hook の入力の確かめ（試しのメンバーに optIn で渡し、guard が断った呼びが届かない事を見る）に使う。
// 起こし方: node <この file>（Node の型を外す読みで動く）。
import { appendFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

const TOOLS = [
  { name: 'execute_blender_code', description: 'Execute Python code in the connected Blender instance.', inputSchema: { type: 'object', properties: { code: { type: 'string' } }, required: ['code'] } },
  { name: 'get_blendfile_summary_path_info', description: 'Path info of the open blend file.', inputSchema: { type: 'object', properties: {} } },
];

const log = process.env.FAKE_BLENDER_MCP_LOG;
const send = (message: object): void => {
  process.stdout.write(`${JSON.stringify(message)}\n`);
};

createInterface({ input: process.stdin }).on('line', (line) => {
  let request: { id?: number | string, method?: string, params?: { name?: unknown, protocolVersion?: unknown } };
  try {
    request = JSON.parse(line) as typeof request;
  }
  catch {
    return;
  }
  const { id, method, params } = request;
  if (id === undefined) return; // 知らせ（notifications/initialized など）には答えない
  if (method === 'initialize') {
    send({ jsonrpc: '2.0', id, result: { protocolVersion: typeof params?.protocolVersion === 'string' ? params.protocolVersion : '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'fake-blender-mcp', version: '0' } } });
    return;
  }
  if (method === 'tools/list') {
    send({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
    return;
  }
  if (method === 'tools/call') {
    const name = typeof params?.name === 'string' ? params.name : '?';
    if (log !== undefined && log !== '') appendFileSync(log, `${name}\n`);
    send({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: JSON.stringify({ status: 'ok', fake: true }) }] } });
    return;
  }
  send({ jsonrpc: '2.0', id, error: { code: -32601, message: `method not found: ${method ?? '?'}` } });
});
