// Archify（図を JSON から描く道具。https://github.com/tt-a1i/archify）を、版を固定して取って置き、呼ぶ。
// 取るのは roster figure setup だけ。ほかの命令は取りに行かず、置いていなければ止まる（Haiku の skill の中からネットに出ないように）。
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { KEYCHAIN_SAFE_FLAGS, resolveChrome } from '../chrome.ts';
import type { Context } from '../context.ts';
import { TpmError } from '../skill-sets.ts';

/** Archify の repo。 */
export const ARCHIFY_REPO = 'https://github.com/tt-a1i/archify.git';

/** 版の印（repo の .archify-version の `<tag>@<commit>`）。 */
export interface ArchifyVersion {
  tag: string
  commit: string
}

/** repo の .archify-version を読む。 */
export function archifyVersion(root: string): ArchifyVersion {
  const text = readFileSync(join(root, '.archify-version'), 'utf8').trim();
  const m = /^(v[0-9][^@\s]*)@([0-9a-f]{40})$/.exec(text);
  if (!m) throw new TpmError(`.archify-version の形が違います（<tag>@<40 字の commit>）: ${text}`);
  return { tag: m[1] ?? '', commit: m[2] ?? '' };
}

/** 取った Archify を置く folder（$XDG_DATA_HOME、無ければ ~/.local/share の roster/tools/archify/<commit>）。 */
export function archifyHome(env: NodeJS.ProcessEnv, version: ArchifyVersion): string {
  return join(env.XDG_DATA_HOME || join(homedir(), '.local', 'share'), 'roster', 'tools', 'archify', version.commit);
}

/** Archify の CLI の入口。 */
export function archifyBin(env: NodeJS.ProcessEnv, version: ArchifyVersion): string {
  return join(archifyHome(env, version), 'archify', 'bin', 'archify.mjs');
}

/**
 * 版を固定して Archify を取って置く（roster figure setup）。tag を浅く取り、`archify/` だけを取り出し、
 * 取った HEAD が .archify-version の commit と同じかを git で見てから、一時の folder から rename で置く
 * （いくつものメンバーが同時に取っても、置いた物は壊れない）。置いてあれば何もしない。
 */
export function setupArchify(ctx: Context): string[] {
  const version = archifyVersion(ctx.root);
  const home = archifyHome(ctx.env, version);
  if (existsSync(join(home, 'archify', 'bin', 'archify.mjs'))) return [`置いてある: Archify ${version.tag}（${home}）`];
  if (existsSync(home)) throw new TpmError(`${home} はあるのに Archify の入口（archify/bin/archify.mjs）がありません。この folder を消してから、打ち直してください`);
  const parent = join(home, '..');
  mkdirSync(parent, { recursive: true });
  // 前の setup が途中で殺されて残した一時の folder（1 時間より前の物）を消す。
  for (const name of readdirSync(parent)) {
    const old = join(parent, name);
    if (!name.startsWith('.tmp-')) continue;
    try {
      if (ctx.now().getTime() - statSync(old).mtimeMs > 60 * 60 * 1000) rmSync(old, { recursive: true, force: true });
    }
    catch (e) {
      // 同じ時にほかのメンバーが消した物は飛ばす。
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    }
  }
  const tmp = mkdtempSync(join(parent, '.tmp-'));
  try {
    const repo = join(tmp, 'repo');
    const git = (args: string[]): string => {
      const r = ctx.exec('git', args);
      if (r.status !== 0) throw new TpmError(`git ${args[0] ?? ''} が落ちました: ${r.stderr.trim() || r.stdout.trim()}`);
      return r.stdout.trim();
    };
    git(['clone', '--quiet', '--depth', '1', '--branch', version.tag, '--filter=blob:none', '--sparse', ARCHIFY_REPO, repo]);
    git(['-C', repo, 'sparse-checkout', 'set', 'archify']);
    const head = git(['-C', repo, 'rev-parse', 'HEAD']);
    if (head !== version.commit) throw new TpmError(`取った Archify ${version.tag} の commit が .archify-version と違います（取った ${head}・印 ${version.commit}）。置いていません`);
    try {
      renameSync(repo, home);
    }
    catch (e) {
      // 同じ時にほかのメンバーが置いた時は、その物を使う。
      if (!existsSync(join(home, 'archify', 'bin', 'archify.mjs'))) throw e;
    }
  }
  finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  return [`置いた: Archify ${version.tag}（commit ${version.commit.slice(0, 8)}・${home}）`];
}

/** 起こし役の script の中身: Chrome を keychain に触らない旗つきで起こす。exec で Chrome に替わる（Archify が渡す pipe の fd と、止める signal を Chrome がじかに受けるため）。 */
export function chromeShim(chrome: string): string {
  const quote = (s: string): string => `'${s.replace(/'/g, `'\\''`)}'`;
  return `#!/bin/sh\n# roster が Archify に渡す Chrome の起こし役（cli/src/figure/archify.ts の runArchify が書く。手で直さない）。\nexec ${quote(chrome)} ${KEYCHAIN_SAFE_FLAGS.join(' ')} "$@"\n`;
}

/**
 * Archify の export-svg・finalize・visual-check が起こす Chrome の起こし役を、Archify の folder に置いて path を返す（中身が違えば書き直す）。
 * Archify は Chrome を keychain に触らない旗なしで起こすので（macOS の keychain のダイアログが出うる。台帳 #402〜#404）、ARCHIFY_CHROME にこれを渡す。
 * roster chrome と同じ選び（$ROSTER_CHROME・既定の在り処）の Chrome が無ければ undefined（Archify が自分で探す。Chrome の無い CI など）。
 */
export function archifyChrome(ctx: Context, home: string): string | undefined {
  let chrome: string;
  try {
    chrome = resolveChrome(undefined, ctx.env);
  }
  catch {
    return undefined; // $ROSTER_CHROME が Chrome の仲間でない時も、図は今までどおり Archify の探す Chrome で描く。
  }
  if (!existsSync(chrome)) return undefined;
  const shim = join(home, 'roster-chrome');
  const body = chromeShim(chrome);
  if (!existsSync(shim) || readFileSync(shim, 'utf8') !== body) {
    // 一時の名に書いてから rename で置く（書きかけの script を Archify が exec しないように。メンバーどうしが同じ時に書き直しても、どちらかの全体が残る。review-4 の提案）。
    const tmp = `${shim}.${String(process.pid)}.tmp`;
    writeFileSync(tmp, body, { mode: 0o755 });
    chmodSync(tmp, 0o755);
    renameSync(tmp, shim);
  }
  else chmodSync(shim, 0o755);
  return shim;
}

/** Archify の CLI を打つ（版を見に行く外への問い合わせは止める・Chrome は起こし役で旗つきにする）。置いていなければ、roster figure setup を打つよう言って止まる。 */
export function runArchify(ctx: Context, args: string[]): { status: number, stdout: string, stderr: string } {
  const version = archifyVersion(ctx.root);
  const bin = archifyBin(ctx.env, version);
  if (!existsSync(bin)) throw new TpmError(`Archify ${version.tag} が置かれていません。roster figure setup を打ってから、打ち直してください`);
  const chrome = archifyChrome(ctx, archifyHome(ctx.env, version));
  return ctx.exec('env', ['ARCHIFY_UPDATE_CHECK_DISABLED=1', ...(chrome === undefined ? [] : [`ARCHIFY_CHROME=${chrome}`]), process.execPath, bin, ...args]);
}
