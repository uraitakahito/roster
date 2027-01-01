// roster の設定の mcp.blender と、それが起こす scripts/blender-mcp（AI-136 の段 3）。
import { spawnSync } from 'node:child_process';
import { accessSync, constants, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { readConfigSources } from '../src/config.ts';
import { mcpConfigJson } from '../src/mcp.ts';

const repo = join(import.meta.dirname, '..', '..');
const script = join(repo, 'scripts', 'blender-mcp');

describe('roster の設定の mcp.blender', () => {
  const blender = () => readConfigSources(repo)[0]?.config.mcp.blender;

  test('scripts/blender-mcp を起こす stdio の項で、--mcp blender で許した Visual Designer にだけ渡す', () => {
    expect(blender()).toMatchObject({ command: script, optIn: true, roles: ['visual-designer'] });
    expect(blender()?.url).toBeUndefined();
  });

  test('heavy run の外で Blender を起こす *_for_cli と、HUMAN の Blender で描く道具を消す', () => {
    expect([...(blender()?.deny ?? [])].sort()).toEqual([
      'execute_blender_code_for_cli',
      'get_blendfile_summary_datablocks_for_cli',
      'get_blendfile_summary_missing_files_for_cli',
      'get_blendfile_summary_of_linked_libraries_for_cli',
      'get_blendfile_summary_path_info_for_cli',
      'get_blendfile_summary_usage_guess_for_cli',
      'render_thumbnail_to_path',
      'render_viewport_to_path',
    ]);
  });

  test('メンバーの MCP の設定は stdio の 1 項になる', () => {
    const server = blender();
    if (server === undefined) throw new Error('mcp.blender が無い');
    expect(mcpConfigJson({ blender: server }).mcpServers.blender).toMatchObject({ type: 'stdio', command: script, args: [] });
  });
});

describe('scripts/blender-mcp', () => {
  /** UV_TOOL_DIR に作り物の blender-mcp を置く（python はバージョンを出し、blender-mcp は受けた env と引数を出す）。 */
  const tools = (version: string | undefined): string => {
    const dir = mkdtempSync(join(tmpdir(), 'blender-mcp-'));
    if (version === undefined) return dir;
    const bin = join(dir, 'blender-mcp', 'bin');
    mkdirSync(bin, { recursive: true });
    writeFileSync(join(bin, 'python'), `#!/bin/sh\necho ${version}\n`, { mode: 0o755 });
    writeFileSync(join(bin, 'blender-mcp'), '#!/bin/sh\necho "$BLENDER_MCP_HOST:$BLENDER_MCP_PORT $*"\n', { mode: 0o755 });
    return dir;
  };
  const run = (dir: string, env: NodeJS.ProcessEnv = {}) => spawnSync(script, [], { encoding: 'utf8', env: { PATH: process.env.PATH, HOME: dir, UV_TOOL_DIR: dir, ...env } });

  test('実行できる', () => {
    expect(() => accessSync(script, constants.X_OK)).not.toThrow();
    expect(readFileSync(script, 'utf8')).toMatch(/^#!\/bin\/sh\n/);
  });

  test('入っていなければ、訳を出して 1 で終わる', () => {
    const r = run(tools(undefined));
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('blender-mcp が入っていません');
    expect(r.stdout).toBe('');
  });

  test('バージョンが 1.0.2 でなければ、訳を出して 1 で終わる', () => {
    const r = run(tools('1.0.3'));
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('バージョンが 1.0.3 です（1.0.2 が要る');
    expect(r.stdout).toBe('');
  });

  test('1.0.2 なら、繋ぐ先を 127.0.0.1:9876 に決めて stdio で起こす（env で替えさせない）', () => {
    const r = run(tools('1.0.2'), { BLENDER_MCP_HOST: '0.0.0.0', BLENDER_MCP_PORT: '1234' });
    expect(r.stderr).toBe('');
    expect(r.status).toBe(0);
    expect(r.stdout).toBe('127.0.0.1:9876 --transport stdio\n');
  });
});
