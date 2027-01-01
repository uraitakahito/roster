// roster chrome shot: 頁を開いて待ってから撮る（描き続ける画面・WebGPU の図。local-102）。
// 1 つの Chrome を新しい process group で起こし、CDP（DevToolsActivePort の browser の道に WebSocket）で開く・待つ・大きさを替える・撮るをして、
// 撮り終えたら group ごと片付けて戻る。軽い割り当て（--kind shot ほか）・名指しの割り当ての内で通り、割り当ての外は口に依らず短い物の撮りとして数える。
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { normalizeChromeArgs, readDevToolsBrowser } from '../chrome.ts';
import type { Context } from '../context.ts';
import { LIGHT_RUN_SECONDS, LIGHT_STOP_LOAD, lightStop, type Permit } from '../heavy.ts';
import { holdOf } from '../heavy-hold.ts';
import { groupMembers } from '../heavy-group.ts';
import { beatLoadOnce, beating, beatSend, mirrorSend } from '../heavy-mirror.ts';
import { type RunEnd, stuckGuide, stuckText } from '../heavy-runs.ts';
import { beginShot, endShot } from '../heavy-shot.ts';
import { recordsOf } from '../heavy-records.ts';
import { rereadPermits } from '../heavy-service.ts';
import { shellQuote } from '../shell.ts';
import { TpmError } from '../skill-sets.ts';
import { keyOf } from '../self.ts';
import { type Cdp, openCdp } from '../cdp.ts';
import { type ChromeOps, type ChromeOptions, LIGHT_SHOT_WATCH_MS, precheck, prepare, realChromeOps, tidyUp, waitUntil } from './chrome.ts';

/** 1 回に撮る枚数の上限（URL×大きさ。共通の DevOps の「1 つの Chrome で数枚まで」）。 */
export const SHOT_MAX = 6;
/** 開いてからの待ちの既定と範囲（秒。共通の DevOps の「待ち 60 秒まで」）。 */
export const SHOT_WAIT_DEFAULT = 15;
/** 開いてからの待ちの上限（秒）。 */
export const SHOT_WAIT_MAX = 60;
/** 大きさを替えた後、撮るまでの待ち（秒。描き直しのため）。 */
export const RESIZE_WAIT_SECONDS = 2;
/** 既定の大きさ。 */
export const SHOT_SIZE_DEFAULT = '1280x800';
/** Chrome が DevToolsActivePort を書くのを待つ長さ（ms）。 */
const PORT_WAIT_MS = 10_000;
/** roster chrome shot の profile の名の頭（見回りが、親の居ない撮りの Chrome を見つけるのに使う）。`roster-shot-<Key>-<回の id>-`。 */
export const SHOT_PROFILE = 'roster-shot-';

/** roster chrome shot の求め。 */
// --profile は受けない（撮りだけの命令で profile を残す用が無く、渡すと profile の名が roster-shot- にならず見回りの外になる）。
export interface ShotOptions extends Pick<ChromeOptions, 'bin' | 'headed'> {
  /** 開いてからの待ち（秒）。 */
  wait?: number
  /** 大きさ（`<幅>x<高さ>`）。 */
  sizes?: string[]
  /** 写しを置く folder（無ければ一時の folder）。 */
  out?: string
  /** 1 回の上限（秒。LIGHT_RUN_SECONDS より短くだけできる）。 */
  timeout?: number
}

/** 撮る頁の種（口と path の頭。file は file）。始まりの行の pages に残す。 */
export function pageKind(url: string): string {
  try {
    const u = new URL(url);
    if (u.protocol === 'file:') return 'file';
    const head = u.pathname.split('/').find(s => s !== '');
    return `${u.port === '' ? u.hostname : u.port}${head === undefined ? '' : `/${head}`}`;
  }
  catch {
    return url.slice(0, 40);
  }
}

/** 大きさの字を読む（100〜4000 の幅と高さ）。 */
function sizeOf(spec: string): { width: number, height: number } {
  const m = /^(\d+)x(\d+)$/.exec(spec);
  const width = Number(m?.[1]);
  const height = Number(m?.[2]);
  if (m === null || width < 100 || width > 4000 || height < 100 || height > 4000) throw new TpmError(`--size は <幅>x<高さ>（100〜4000 の整数）: ${spec}`);
  return { width, height };
}

/** 引数を、Chrome の旗（- で始まる物）と URL に分ける。 */
function splitArgs(args: string[]): { flags: string[], urls: string[] } {
  const flags = normalizeChromeArgs(args.filter(a => a.startsWith('-')));
  const urls = args.filter(a => !a.startsWith('-'));
  return { flags, urls };
}

/** 求めを確かめる（Chrome を数える前に。打ち違えで短い物の数を使わない）。 */
function checkAsk(args: string[], options: ShotOptions): { flags: string[], urls: string[], sizes: { width: number, height: number }[], wait: number, seconds: number } {
  const { flags, urls } = splitArgs(args);
  if (urls.length === 0) throw new TpmError('撮る URL を 1 つ以上書いてください（roster chrome shot -- <Chrome の旗>… <URL>…）');
  for (const url of urls) {
    try {
      new URL(url);
    }
    catch {
      throw new TpmError(`URL として読めません: ${url}`);
    }
  }
  if (flags.some(f => f === '--remote-debugging-pipe' || f.startsWith('--remote-debugging-port'))) throw new TpmError('--remote-debugging-port・--remote-debugging-pipe は書けません（roster chrome shot が口 0 で起こし、DevToolsActivePort から繋ぐ）');
  const sizes = (options.sizes === undefined || options.sizes.length === 0 ? [SHOT_SIZE_DEFAULT] : options.sizes).map(sizeOf);
  const count = urls.length * sizes.length;
  if (count > SHOT_MAX) throw new TpmError(`1 回に撮るのは ${SHOT_MAX} 枚まで（URL ${urls.length}×大きさ ${sizes.length} = ${count} 枚）。URL か大きさを分けて打ってください`);
  const wait = options.wait ?? SHOT_WAIT_DEFAULT;
  if (!Number.isInteger(wait) || wait < 1 || wait > SHOT_WAIT_MAX) throw new TpmError(`--wait は 1 から ${SHOT_WAIT_MAX} の整数（秒）: ${String(options.wait)}`);
  const seconds = options.timeout ?? LIGHT_RUN_SECONDS;
  if (!Number.isInteger(seconds) || seconds < 1 || seconds > LIGHT_RUN_SECONDS) throw new TpmError(`--timeout は 1 から ${LIGHT_RUN_SECONDS} の整数（秒。1 回の上限は ${LIGHT_RUN_SECONDS / 60} 分）: ${String(options.timeout)}`);
  return { flags, urls, sizes, wait, seconds };
}

/** 撮った 1 枚。 */
interface Taken { path: string, width: number, height: number, url: string, wait: number }

/** 見張りで読んだ最大（load は始まりの load を含む）。 */
interface Peak { load: number, gpu?: number }

/**
 * roster chrome shot の中身。写しの行を stdout の字で返す。status は 0（全て撮れた）か 1。
 */
export async function chromeShot(ctx: Context, args: string[], options: ShotOptions, ops: ChromeOps = realChromeOps): Promise<{ status: number, stdout: string, stderr: string }> {
  const ask = checkAsk(args, options);
  if (ops.shot !== undefined) precheck(ctx, ask.flags, options, ops, 0);
  process.stderr.write('roster chrome shot: 2 分を越えうる撮り（URL×大きさが多い・待ちが長い）は、Bash の run_in_background で打つ\n');
  const shot = ops.shot === undefined ? undefined : await beginShot(ctx, 'roster chrome shot', args, ops.shot, { every: true, pages: [...new Set(ask.urls.map(pageKind))] });
  const peak: Peak = { load: shot?.load ?? ops.shot?.load() ?? 0 };
  let status = 1;
  let kept: Pick<RunEnd, 'stopped' | 'stuck'> = {};
  const stopBeat = shot === undefined ? (): void => undefined : beating(shot.dir, shot.id, mirrorSend(url => ctx.clients.resourceScheduler(url)), undefined, ctx.now, { beat: beatSend(url => ctx.clients.resourceScheduler(url)), idle: () => false });
  try {
    if (shot?.light !== undefined) {
      const stale = await rereadPermits(shot.dir, url => ctx.clients.resourceScheduler(url), ctx.now);
      if (stale !== undefined) process.stderr.write(`roster chrome: ${stale}\n`);
    }
    const r = await shoot(ctx, ask, options, ops, shot?.id ?? randomUUID(), peak, shot?.light === undefined ? undefined : { slot: shot.light, dir: shot.dir });
    status = r.status;
    kept = { ...(r.stopped === undefined ? {} : { stopped: r.stopped }), ...(r.stuck === undefined || r.stuck.length === 0 ? {} : { stuck: r.stuck }) };
    return { status: r.status, stdout: r.stdout, stderr: r.stderr };
  }
  finally {
    stopBeat();
    if (shot !== undefined) {
      // 見張りで読んだ最大の load を、終わりの行の前に 1 度だけ心拍で送る（サービスの runs.load_max を host の loadMax と揃える）。
      await beatLoadOnce(shot.dir, shot.id, beatSend(url => ctx.clients.resourceScheduler(url)), peak.load).catch(() => undefined);
      const note = await endShot(ctx, shot, status, { ...kept, loadMax: Number(peak.load.toFixed(2)), ...(peak.gpu === undefined ? {} : { gpuMax: peak.gpu }) }, ops.shot?.gpu);
      if (note !== undefined) process.stderr.write(`${note}\n`);
    }
  }
}

/** Chrome を起こして撮る（数えの内側）。light は軽い・名指しの割り当ての内（後の割り当てなら load 40 で止める）。 */
async function shoot(ctx: Context, ask: ReturnType<typeof checkAsk>, options: ShotOptions, ops: ChromeOps, id: string, peak: Peak, light?: { slot: Permit, dir: string }): Promise<{ status: number, stdout: string, stderr: string, stopped?: string, stuck?: { pid: number, started?: string, group?: true }[] }> {
  if (ops.runWatched === undefined) throw new TpmError('roster chrome shot は、process group で起こす口が要ります');
  const key = (keyOf(ctx.env) ?? 'x').replaceAll(/[^A-Za-z0-9.-]/g, '-');
  // 写しの folder は、profile を作る前に作る（落ちた時に空の profile を残さない）。
  const out = options.out === undefined ? mkdtempSync(join(tmpdir(), 'roster-shot-out-')) : resolve(options.out);
  mkdirSync(out, { recursive: true });
  const { exe, profile, own, full } = prepare(ctx, ask.flags, options, ops, 0, `${SHOT_PROFILE}${key}-${id}-`);
  const done = new AbortController();
  let stopLoad: { load: number, partner: { key: string, from: string } } | undefined;
  const since = ctx.now().getTime();
  try {
    const group = ops.runWatched(exe, [...full, 'about:blank'], ask.seconds * 1000, { everyMs: LIGHT_SHOT_WATCH_MS, done: done.signal, check: () => {
      const load = ops.shot?.load();
      if (load !== undefined) peak.load = Math.max(peak.load, load);
      const gpu = ops.shot?.gpu?.();
      if (gpu !== undefined) peak.gpu = Math.max(peak.gpu ?? 0, gpu);
      if (light === undefined || ops.shot === undefined) return undefined;
      const shotDeps = ops.shot;
      stopLoad = lightStop(recordsOf(light.dir).host.readPermits().permits, light.slot, ctx.now(), () => load ?? shotDeps.load(), holdOf(light.dir, ctx.now, { ...ctx.procs, group: groupMembers }));
      return stopLoad === undefined ? undefined : `load ${stopLoad.load.toFixed(2)} が ${LIGHT_STOP_LOAD} を越えた（後から始まった軽い割り当て）`;
    } });
    let ended = false;
    const settled = group.then((r) => {
      ended = true;
      return r;
    });
    // 待つ間に group が終われば（上限・load の止め・Chrome が落ちた）、待ちを切る。
    const pause = (seconds: number): Promise<void> => Promise.race([ctx.sleep(seconds * 1000), settled.then(() => undefined)]);
    const taken: Taken[] = [];
    let failure: string | undefined;
    try {
      await capture(ctx, ask, ops, profile, since, out, pause, () => ended, taken);
    }
    catch (e) {
      failure = e instanceof Error ? e.message : String(e);
    }
    done.abort();
    const r = await settled;
    const lines = taken.map(t => `写し: ${t.path}（${t.width}x${t.height}・${t.url}・待ち ${t.wait} 秒）`);
    if (taken.length > 0) lines.push('写しは載せる前に Read で見て、秘密が写っていないか確かめる（上げるのは roster file put --reviewed）');
    const left = r.stuck.length === 0 ? '' : `roster chrome: 止めきれない process が残っています（${stuckText(r.stuck)}）。居る間は撮りが流れていると数えます。${stuckGuide(r.stuck)}\n`;
    const kept = { ...(r.stopped === undefined ? {} : { stopped: r.stopped }), ...(r.stuck.length === 0 ? {} : { stuck: r.stuck }) };
    const stdout = lines.length === 0 ? '' : `${lines.join('\n')}\n`;
    if (r.stopped !== undefined && stopLoad !== undefined && light !== undefined) {
      const what = `止めた: roster chrome shot（軽い割り当てが重なる間に load ${stopLoad.load.toFixed(2)} が ${LIGHT_STOP_LOAD} を越え、後から始まった割り当てなので止めた。重なる割り当て: ${stopLoad.partner.key} の ${stopLoad.partner.from} から）。受けた割り当ての始まり: ${light.slot.from}`;
      return { status: 1, stdout, stderr: `roster chrome: ${r.stopped}ので止めました。知らせてください: roster ask devops --what ${shellQuote(what)} --why "軽い割り当ての止め（protocol.md の「roster を動かす環境の負荷」）"\n${left}`, ...kept };
    }
    if (r.stopped !== undefined) return { status: 1, stdout, stderr: `roster chrome: ${r.stopped}ので止めました（roster chrome shot は 1 回 ${ask.seconds} 秒まで。撮れた ${taken.length} 枚は上の行）\n${left}`, ...kept };
    if (failure !== undefined) return { status: 1, stdout, stderr: `roster chrome: 撮れなかった（${failure}）。撮れた ${taken.length} 枚は上の行\n${left}`, ...kept };
    return { status: r.stuck.length === 0 ? 0 : 1, stdout, stderr: left, ...kept };
  }
  finally {
    done.abort();
    await tidyUp(ctx, ops, profile, own);
  }
}

/** CDP で、URL ごとに開いて待ち、大きさごとに撮る（撮れた物は taken に足していく。途中で落ちても、撮れた物は残る）。 */
async function capture(ctx: Context, ask: ReturnType<typeof checkAsk>, ops: ChromeOps, profile: string, since: number, out: string, pause: (seconds: number) => Promise<void>, ended: () => boolean, taken: Taken[]): Promise<void> {
  let where: { port: number, path: string } | undefined;
  await waitUntil(ctx, PORT_WAIT_MS, () => {
    where = readDevToolsBrowser(profile, since);
    return where !== undefined || ended();
  });
  if (where === undefined) throw new Error(`Chrome が ${PORT_WAIT_MS / 1000} 秒の内に CDP の口（${profile} の DevToolsActivePort）を書かなかった`);
  const url = `ws://127.0.0.1:${where.port}${where.path}`;
  const cdp: Cdp = await (ops.cdp === undefined ? openCdp(url) : ops.cdp(url));
  try {
    const targets = await cdp.send('Target.getTargets');
    const infos = Array.isArray(targets.targetInfos) ? targets.targetInfos as { targetId?: string, type?: string }[] : [];
    let target = infos.find(t => t.type === 'page')?.targetId;
    if (target === undefined) target = (await cdp.send('Target.createTarget', { url: 'about:blank' })).targetId as string | undefined;
    if (target === undefined) throw new Error('撮る page を作れなかった');
    const session = (await cdp.send('Target.attachToTarget', { targetId: target, flatten: true })).sessionId as string | undefined;
    if (session === undefined) throw new Error('撮る page に繋げなかった');
    await cdp.send('Page.enable', {}, session);
    for (const [u, url] of ask.urls.entries()) {
      for (const [s, size] of ask.sizes.entries()) {
        if (ended()) throw new Error('Chrome が先に終わった');
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: size.width, height: size.height, deviceScaleFactor: 1, mobile: false }, session);
        if (s === 0) {
          // 繋げない頁（ERR_CONNECTION_REFUSED・名の引けない host など）は、CDP の誤りでなく答えの errorText で返る（誤りの頁を撮って 0 で終えない）。
          const went = await cdp.send('Page.navigate', { url }, session);
          if (typeof went.errorText === 'string' && went.errorText !== '') throw new Error(`${url} を開けなかった（${went.errorText}）`);
        }
        const wait = s === 0 ? ask.wait : RESIZE_WAIT_SECONDS;
        await pause(wait);
        if (ended()) throw new Error('Chrome が先に終わった');
        const png = (await cdp.send('Page.captureScreenshot', { format: 'png' }, session)).data;
        if (typeof png !== 'string') throw new Error('撮った絵が返らなかった');
        const path = join(out, `shot-${String(u + 1)}-${String(size.width)}x${String(size.height)}.png`);
        writeFileSync(path, Buffer.from(png, 'base64'));
        taken.push({ path, width: size.width, height: size.height, url, wait });
      }
    }
  }
  finally {
    cdp.close();
  }
}
