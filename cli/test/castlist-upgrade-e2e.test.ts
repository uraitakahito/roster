// roster castlist upgrade の手元の通しの試し（t-gbh2 plan-3 の 6 章）。$ROSTER_E2E_CASTLIST_UPGRADE が 1 の時だけ流す（CI には container が無いので流れない）。
// 本物の castlist（castlist.box・castlist-data-v1・8802）には触らない。別の名 upgrade-e2e.box・別の volume・空いた口で
// 前のバージョンを起こし、命令の段（写し・写しでの試し・作り直し・確かめ・名を待つ）を本物の container と HTTP と DNS で 1 度流し、終われば消す。
// container を起こすので、流す前に roster ask devops で許しを取る。流し方:
//   ROSTER_E2E_CASTLIST_UPGRADE=1 npx vitest run test/castlist-upgrade-e2e.test.ts
import { mkdtempSync, readdirSync, realpathSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { readUpgradeMark } from '../src/castlist.ts';
import { BACKUP_DIR, castlistUpgrade, realDeps, UPGRADE_EXIT } from '../src/commands/castlist-upgrade.ts';
import type { Context } from '../src/context.ts';
import { exec } from '../src/exec.ts';
import { writeApproval } from '../src/guard.ts';
import { readPinned } from '../src/images.ts';
import { world } from './helpers.ts';

const ON = process.env.ROSTER_E2E_CASTLIST_UPGRADE === '1';
const NAME = 'upgrade-e2e.box';
const VOLUME = 'upgrade-e2e-data';
/** 上げる前のバージョン（.castlist-version の 1 つ前の release）。 */
const OLD = 'ghcr.io/uraitakahito/castlist:v4.1.0';
const repo = join(import.meta.dirname, '..', '..');
const INFRA = {
  'castlist-upgrade': { guard: 'tpm', match: ['roster castlist upgrade'] },
  'castlist-migrate': { guard: 'human', match: ['roster castlist upgrade --migrate'] },
};

const freePort = (): Promise<number> => new Promise((resolve, reject) => {
  const server = createServer();
  server.once('error', reject);
  server.listen(0, '127.0.0.1', () => {
    const address = server.address();
    server.close(() => resolve(typeof address === 'object' && address !== null ? address.port : 0));
  });
});

const container = (...args: string[]) => exec('container', args, { timeout: 600_000 });

async function healthVersion(url: string): Promise<string | undefined> {
  const got = await realDeps.get(`${url}/healthz`, 5000);
  if (got.status !== 200) return undefined;
  return (JSON.parse(got.body.toString('utf8')) as { version?: string }).version;
}

describe.skipIf(!ON)('roster castlist upgrade の通しの試し（ROSTER_E2E_CASTLIST_UPGRADE）', () => {
  test(`${NAME} を前のバージョンから .castlist-version のバージョンに上げ、写し・記録・印の後片付けを見る`, { timeout: 900_000 }, async () => {
    const port = await freePort();
    const url = `http://127.0.0.1:${port}`;
    const home = realpathSync(mkdtempSync(join(tmpdir(), 'roster-upgrade-e2e-home-')));
    const w = world({ castlist: url, infra: INFRA }, { ROSTER_ROLE: 'devops-engineer', HOME: home });
    const ctx: Context = { ...w.tpm, root: repo, exec, now: () => new Date(), sleep: ms => new Promise(r => setTimeout(r, ms)) };
    const to = readPinned(repo, 'castlist').version;
    const out: string[] = [];
    try {
      // 前の残りを消してから、前のバージョンを起こす。
      container('stop', NAME);
      container('rm', NAME);
      container('volume', 'rm', VOLUME);
      expect(container('image', 'pull', OLD).status).toBe(0);
      expect(container('volume', 'create', VOLUME).status).toBe(0);
      const run = container('run', '-d', '--name', NAME, '-p', `127.0.0.1:${port}:8080`, '-v', `${VOLUME}:/data`, '-m', '200M', '-c', '1', OLD);
      expect(run.status, run.stderr).toBe(0);
      let before: string | undefined;
      for (let i = 0; i < 60 && before === undefined; i++) {
        before = await healthVersion(url);
        if (before === undefined) await ctx.sleep(1000);
      }
      expect(before).toBe('4.1.0');

      const target = { name: NAME, volume: VOLUME, url };
      const dry = await castlistUpgrade(ctx, { dryRun: true }, realDeps, target);
      out.push('$ --dry-run', ...dry.lines, `→ ${dry.status}`);
      let up;
      if (dry.status === UPGRADE_EXIT.needsApproval) {
        // 移行があるバージョン: 承認の 1 行の note で承認を書き、--migrate で当てる。
        const note = /--note "([^"]+)"/.exec(dry.lines.join('\n'))?.[1];
        expect(note).toBeDefined();
        writeApproval(ctx.state, ctx.project, 'castlist-migrate', { until: new Date(Date.now() + 3_600_000).toISOString(), note: note ?? '' });
        up = await castlistUpgrade(ctx, { migrate: true }, realDeps, target);
      }
      else {
        expect(dry.status).toBe(UPGRADE_EXIT.done);
        up = await castlistUpgrade(ctx, {}, realDeps, target);
      }
      out.push('$ upgrade', ...up.lines, `→ ${up.status}`);
      expect(up.status, out.join('\n')).toBe(UPGRADE_EXIT.done);
      expect(await healthVersion(url)).toBe(to.replace(/^v/, ''));
      expect(readUpgradeMark(ctx)).toBeUndefined();
      expect(readdirSync(join(home, BACKUP_DIR)).filter(f => f.startsWith('castlist-backup-')).length).toBeGreaterThanOrEqual(1);
      expect(readdirSync(join(home, BACKUP_DIR)).filter(f => f.endsWith('-after.db'))).toEqual([]);
      const infra = ctx.state.lines<{ command: string[], status: number }>('infra.jsonl');
      expect(infra.map(l => `${l.command.slice(0, 2).join(' ')} ${l.status}`)).toEqual(['container stop 0', 'container rm 0', 'container run 0']);
      // 試しの container は残らない。
      expect(container('inspect', 'upgrade-try.box').status).not.toBe(0);
    }
    finally {
      console.log(out.join('\n'));
      container('stop', NAME);
      container('rm', NAME);
      container('volume', 'rm', VOLUME);
    }
  });
});
