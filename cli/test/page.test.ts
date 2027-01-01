import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { readAudits } from '../src/audits.ts';
import { castlistIssuer } from '../src/castlist.ts';
import { filePut } from '../src/commands/file.ts';
import { pageDelete, pageImport, pageList, pagePath, pagePut } from '../src/commands/page.ts';
import { isPageUrl, messagesUrl, pagesDir, pagesUrl } from '../src/commands/store.ts';
import type { Context } from '../src/context.ts';
import { writeRole } from '../src/roster.ts';
import { sourceBlock } from '../src/figure/review-copy.ts';
import { State } from '../src/state.ts';
import { world, writeTpmRow } from './helpers.ts';

const BASE = 'http://127.0.0.1:8801';
const HTML = '<title>試し</title><p>日本語</p>';
/** PNG の頭の 8 byte と、少しの中身。 */
const PNG = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.from('png')]);

/** 控えを一時の folder にし、偽の置き場に向けた、t-x7k2 の Software Engineer メンバー（居場所 file:1）と TPM メンバーの周り。 */
function setup() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'roster-pages-')));
  const w = world();
  const wire = (ctx: Context, env: NodeJS.ProcessEnv = {}): Context => ({ ...ctx, env: { ...ctx.env, ROSTER_PAGES_DIR: dir, ...env } });
  const role = wire(w.role('t-x7k2', 'file:1'), { ROSTER_ROLE: 'software-engineer' });
  const tpm = wire(w.tpm);
  writeRole(tpm, { key: 't-x7k2', role: 'software-engineer', title: 'SWE t-x7k2', cwd: w.project, addDirs: [], model: 'm', effort: 'e', permissionMode: 'p', address: 'file:1' });
  writeTpmRow(tpm, 'file:tpm');
  const project = basename(w.tpm.state.dir);
  const html = join(dir, '..', `${basename(dir)}-src.html`);
  writeFileSync(html, HTML);
  /** 置き場に頼んだ物（API と本文の curl）。 */
  const curls = (): string[] => w.asked();
  /** 置き場に入っているページの記録を、path から。 */
  const stored = (path: string) => w.store.pages.get(path)?.record;
  return { dir, w, store: w.store, role, tpm, project, html, curls, stored };
}

describe('roster page put', () => {
  test('メンバーが置くと、置き場が番号を決め、役割と居場所が記録に入り、控えに写る。2 度目は -2', async () => {
    const s = setup();
    const path = join(s.dir, s.project, 't-x7k2', 'proposal-1.html');
    const url = `${BASE}/${s.project}/t-x7k2/proposal-1.html`;
    expect(await pagePut(s.role, s.html, { kind: 'proposal' })).toEqual([`置いた: ${path}`, `URL: ${url}`]);
    expect(readFileSync(path, 'utf8')).toBe(HTML);
    expect(s.stored(`/${s.project}/t-x7k2/proposal-1.html`)).toMatchObject({ role: 'software-engineer', workspace: 'file:1', title: '試し' });
    expect(s.store.pages.get(`/${s.project}/t-x7k2/proposal-1.html`)?.body.toString()).toBe(HTML);
    expect((await pagePut(s.role, s.html, { kind: 'proposal' }))[1]).toBe(`URL: ${BASE}/${s.project}/t-x7k2/proposal-2.html`);
  });

  test('TPM メンバーは --key で置き、役割は tpm、居場所は自分の宛先。メンバーと project の名が揃う', async () => {
    const s = setup();
    expect((await pagePut(s.tpm, s.html, { kind: 'brief', key: 't-x7k2' }))[1]).toBe(`URL: ${BASE}/${s.project}/t-x7k2/brief-1.html`);
    expect(s.stored(`/${s.project}/t-x7k2/brief-1.html`)).toMatchObject({ role: 'tpm', workspace: 'file:tpm' });
    expect((await pagePut(s.role, s.html, { kind: 'brief' }))[1]).toBe(`URL: ${BASE}/${s.project}/t-x7k2/brief-2.html`);
  });

  test('TPM メンバーが --key なしで置くと誤り', async () => {
    const s = setup();
    await expect(pagePut(s.tpm, s.html, { kind: 'brief' })).rejects.toThrow('--key');
  });

  test('<repo>#<PR> の Key（Sustaining Engineer メンバー・Dependabot の PR のレビュー）は、# と / を _ に替えた folder に置き、--key でも同じ folder を引く', async () => {
    const s = setup();
    const sustaining = { ...s.role, env: { ...s.role.env, ROSTER_KEY: 'roster#330', ROSTER_ROLE: 'sustaining-engineer' } };
    expect((await pagePut(sustaining, s.html, { kind: 'result' }))[1]).toBe(`URL: ${BASE}/${s.project}/roster_330/result-1.html`);
    expect((await pagePut(s.tpm, s.html, { kind: 'brief', key: 'uraitakahito/roster#330' }))[1]).toBe(`URL: ${BASE}/${s.project}/uraitakahito_roster_330/brief-1.html`);
    expect(await pageList(s.tpm, { key: 'roster#330' })).toEqual([expect.stringContaining('roster_330  result-1')]);
    // 替えても folder の名にならない字（空白など）は、今までどおり止める。
    await expect(pagePut(s.tpm, s.html, { kind: 'brief', key: 'roster 330' })).rejects.toThrow('課題の Key に使えない字があります: roster 330');
  });

  test('名簿に宛先が無くても置ける（居場所は空）', async () => {
    const s = setup();
    const other = { ...s.role, env: { ...s.role.env, ROSTER_KEY: 't-none' } };
    await pagePut(other, s.html, { kind: 'plan' });
    expect(s.stored(`/${s.project}/t-none/plan-1.html`)).toMatchObject({ workspace: '' });
  });

  test('置き場が応えなければ置けない。控えも書かず、DevOps に頼むよう言う', async () => {
    const s = setup();
    s.store.down = true;
    await expect(pagePut(s.role, s.html, { kind: 'result' })).rejects.toThrow(/置き場（http:\/\/127\.0\.0\.1:8801）が応えません。ページは置けていません.*roster ask devops/);
    expect(existsSync(join(s.dir, s.project))).toBe(false);
  });

  test('置き場が断れば、置き場の言う訳を出す', async () => {
    const s = setup();
    s.store.refuse = { code: 413, message: 'length limit exceeded' };
    await expect(pagePut(s.role, s.html, { kind: 'result' })).rejects.toThrow('置き場がページを受け取りませんでした（413）: length limit exceeded');
    s.store.refuse = { code: 400, message: '本文が空' };
    await expect(pagePut(s.role, s.html, { kind: 'result' })).rejects.toThrow('（400）: 本文が空');
  });

  test('控えに別の中身が残っていたら、消さずに退けてから写す', async () => {
    const s = setup();
    const folder = join(s.dir, s.project, 't-x7k2');
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'plan-1.html'), '置き場を通さずに置かれた物');
    await pagePut(s.role, s.html, { kind: 'plan' });
    expect(readFileSync(join(folder, 'plan-1.html'), 'utf8')).toBe(HTML);
    const aside = readdirSync(folder).filter(f => f.startsWith('plan-1.html.replaced-'));
    expect(aside).toHaveLength(1);
    expect(readFileSync(join(folder, aside[0] ?? ''), 'utf8')).toBe('置き場を通さずに置かれた物');
  });

  test('種類が表に無い・file が無い・Key に使えない字があれば、置き場に頼む前に誤り', async () => {
    const s = setup();
    await expect(pagePut(s.role, s.html, { kind: 'memo' })).rejects.toThrow('--kind');
    await expect(pagePut(s.role, join(s.dir, 'nope.html'), { kind: 'plan' })).rejects.toThrow('file がありません');
    await expect(pagePut(s.tpm, s.html, { kind: 'plan', key: '../x' })).rejects.toThrow('使えない字');
    expect(s.curls()).toEqual([]);
  });

  test('レビューのページの「見た人」の行に、時刻に替わっていない字（$ の字・`…`・ひな形の <時刻>）が残っていれば、置き場に頼む前に止める。本文の code の $(…) と、ほかの種類は止めない', async () => {
    const s = setup();
    const page = (seen: string, body = '') => {
      writeFileSync(s.html, `<h1>t-x7k2 レビュー: PR #1</h1>\n<ul>\n<li>判定: よい</li>\n<li>見た人: ${seen}</li>\n<li>見ていない所: なし</li>\n</ul>\n${body}`);
      return s.html;
    };
    for (const seen of ['t-x7k2-staff.1・$(date \'+%F %R %Z\')', 't-x7k2-staff.1・$NOW', 't-x7k2-staff.1・`date`', 't-x7k2-staff.1・<時刻>', 't-x7k2-staff.1・&lt;時刻&gt;']) {
      await expect(pagePut(s.role, page(seen), { kind: 'review' })).rejects.toThrow([
        'レビューのページの「見た人」の行に、時刻に替わっていない字が残っています。ページを置いていません。',
        `  見た人: ${seen}`,
        '時刻は、shell で date \'+%F %R %Z\' を打ち、出た字（例: 2026-12-23 21:32 JST）を file に書いてから、同じ命令を打ち直してください（file を書く道具は、$(…) を解かない）。',
      ].join('\n'));
    }
    expect(s.curls()).toEqual([]);
    // 結果のページは見ない（「見た人」の行は、レビューのページの決まり）
    expect((await pagePut(s.role, page('t-x7k2-swe.1・$(date \'+%F %R %Z\')'), { kind: 'result' }))[1]).toBe(`URL: ${BASE}/${s.project}/t-x7k2/result-1.html`);
    // 時刻が入っていれば置く。本文の code に書いた $(…) も、本文が同じ字を引いた行（この検査を論じるレビュー）も止めない
    expect((await pagePut(s.role, page('t-x7k2-staff.1・2026-12-23 21:32 JST', '<p>指摘: <code>$(date +%F)</code> は shell が解く</p>\n<table><tr><td>「見た人: x・$(date)」と載った</td></tr></table>'), { kind: 'review' }))[1]).toBe(`URL: ${BASE}/${s.project}/t-x7k2/review-1.html`);
  });

  test('#45 の形: メンバーは、TPM メンバーからの未読があれば、確認・提案・計画・結果のページを置く前に 1 度止まり、打ち直すと置く', async () => {
    const s = setup();
    s.w.hold('file:1');
    for (const [i, kind] of ['confirm', 'proposal', 'plan', 'result'].entries()) {
      const { id } = await s.w.send('file:1', 'Technical Program Manager', `【answer】案 B にする ${i}`);
      const before = s.curls().length;
      await expect(pagePut(s.role, s.html, { kind })).rejects.toThrow([
        '相手から、まだ読んでいないメッセージが 1 件あります。ページを置いていません。',
        `--- Technical Program Manager（id ${id}）`,
        `【answer】案 B にする ${i}`,
        '--- ここまで',
        '読んだうえで、同じ命令を打ち直せば置きます（事情が変わっていたら、ページを書き直して打つ）。',
      ].join('\n'));
      // 止まった回は、置き場に頼まない
      expect(s.curls()).toHaveLength(before);
      expect((await pagePut(s.role, s.html, { kind }))[1]).toBe(`URL: ${BASE}/${s.project}/t-x7k2/${kind}-1.html`);
    }
    expect(s.tpm.state.lines<{ gate: string }>('gate.jsonl').map(l => l.gate)).toEqual(['unread', 'unread', 'unread', 'unread']);
  });

  test('依頼書・課題の写し・時系列・監査のページは、未読があっても止めない', async () => {
    const s = setup();
    s.w.hold('file:1');
    await s.w.send('file:1', 'Technical Program Manager', '【notify】知らせ');
    for (const kind of ['brief', 'issue', 'timeline', 'audit']) expect((await pagePut(s.role, s.html, { kind }))[1]).toBe(`URL: ${BASE}/${s.project}/t-x7k2/${kind}-1.html`);
    // 見せていないので、次の確認のページでは止まる
    await expect(pagePut(s.role, s.html, { kind: 'confirm' })).rejects.toThrow(/1 件あります。ページを置いていません。/);
  });

  test('TPM メンバーは、--key のメンバーから来た未読だけで止まる', async () => {
    const s = setup();
    s.w.hold('tpm');
    await s.w.send('file:tpm', 'SWE t-b2c3', '【done】別の課題');
    expect((await pagePut(s.tpm, s.html, { kind: 'confirm', key: 't-x7k2' }))[1]).toContain('/t-x7k2/confirm-1.html');
    await s.w.send('file:tpm', 'SWE t-x7k2', '【ask-tpm】前提が変わった');
    await expect(pagePut(s.tpm, s.html, { kind: 'confirm', key: 't-x7k2' })).rejects.toThrow(/^t-x7k2 のメンバーから、まだ読んでいないメッセージが 1 件あります。ページを置いていません。[\s\S]*前提が変わった/);
    expect((await pagePut(s.tpm, s.html, { kind: 'confirm', key: 't-x7k2' }))[1]).toContain('/t-x7k2/confirm-2.html');
    // 名簿に無い Key では見ない
    await s.w.send('file:tpm', 'SWE t-x7k2', '【ask-tpm】もう 1 つ');
    expect((await pagePut(s.tpm, s.html, { kind: 'confirm', key: 't-zzzz' }))[1]).toContain('/t-zzzz/confirm-1.html');
  });

  test('roster を使う project でない folder（scratchpad など）からは、置き場に頼む前に止める', async () => {
    const s = setup();
    const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'roster-scratch-')));
    const stray = { ...s.tpm, project: scratch, state: new State(join(s.tpm.state.dir, '..', basename(scratch))) };
    await expect(pagePut(stray, s.html, { kind: 'brief', key: 't-x7k2' })).rejects.toThrow('$ROSTER_PROJECT');
    expect(s.curls()).toEqual([]);
    // TPM メンバーが起きた印があれば、設定の file が無くても置ける（設定を書く前の project）。
    writeTpmRow(stray, 'file:tpm');
    expect((await pagePut(stray, s.html, { kind: 'brief', key: 't-x7k2' }))[1]).toContain('/brief-1.html');
  });

  test('$ROSTER_PAGES_URL で置き場の URL を替えられる（末尾の / は落とす）', async () => {
    const s = setup();
    const ctx = { ...s.role, env: { ...s.role.env, ROSTER_PAGES_URL: 'http://127.0.0.1:9900/' } };
    expect((await pagePut(ctx, s.html, { kind: 'plan' }))[1]).toBe(`URL: http://127.0.0.1:9900/${s.project}/t-x7k2/plan-1.html`);
    expect(s.store.requests.map(r => `${r.origin ?? ''}${r.path}`)).toEqual([`http://127.0.0.1:9900/api/projects/${s.project}/keys/t-x7k2/kinds/plan/pages`]);
  });
});

/** 送り手の試験の castlist の URL（置き場に聞かせるだけで、roster からは送らない）と、Claude Code の session の id。 */
const CASTLIST = 'http://127.0.0.1:8802';
const SID = '5f0c2a8e-0000-4000-8000-000000000001';
/** castlist の設定（$ROSTER_CASTLIST_URL）と session の id を足した周り。 */
const withSession = (ctx: Context, env: NodeJS.ProcessEnv = {}): Context => ({ ...ctx, env: { ...ctx.env, ROSTER_CASTLIST_URL: CASTLIST, CLAUDE_CODE_SESSION_ID: SID, ...env } });

describe('roster page put の送り手（sessionIssuer・sessionRef）', () => {
  test('castlist の設定と session の id があれば、issuer と claude.session:<id> を、URL の引数に付ける', async () => {
    const s = setup();
    await pagePut(withSession(s.role), s.html, { kind: 'plan' });
    const issuer = castlistIssuer(s.w.tpm.state.dir);
    expect(issuer).toMatch(/^tpm\./);
    expect(s.store.posts.map(q => [q.get('sessionIssuer'), q.get('sessionRef')])).toEqual([[issuer, `claude.session:${SID}`]]);
    expect(s.stored(`/${s.project}/t-x7k2/plan-1.html`)).toMatchObject({ role: 'software-engineer', workspace: 'file:1' });
  });

  test('設定の castlist（config.jsonc）でも付ける。TPM メンバーが置く時も付ける。字はそのまま届く', async () => {
    const s = setup();
    const tpm: Context = { ...s.tpm, config: { ...s.tpm.config, castlist: CASTLIST }, env: { ...s.tpm.env, CLAUDE_CODE_SESSION_ID: 'a&b=c d' } };
    await pagePut(tpm, s.html, { kind: 'brief', key: 't-x7k2' });
    expect(s.store.posts[0]?.get('sessionRef')).toBe('claude.session:a&b=c d');
  });

  test('castlist の設定が無い・session の id が無い（空も）時は、今までどおり付けない', async () => {
    const s = setup();
    await pagePut({ ...s.role, env: { ...s.role.env, CLAUDE_CODE_SESSION_ID: SID } }, s.html, { kind: 'plan' });
    await pagePut(withSession(s.role, { CLAUDE_CODE_SESSION_ID: undefined }), s.html, { kind: 'plan' });
    await pagePut(withSession(s.role, { CLAUDE_CODE_SESSION_ID: '' }), s.html, { kind: 'plan' });
    expect(s.store.posts.map(q => [q.has('sessionIssuer'), q.has('sessionRef')])).toEqual([[false, false], [false, false], [false, false]]);
    expect(s.store.pages.size).toBe(3);
  });

  test('置き場が castlist に聞けない（503）と、ページを置かずに 1 行で止まる。castlist が起きてから打ち直し、続けば台帳に挙げるよう言う', async () => {
    const s = setup();
    s.store.sender = 'unreachable';
    let message = '';
    try {
      await pagePut(withSession(s.role), s.html, { kind: 'result' });
    }
    catch (e) {
      message = (e as Error).message;
    }
    expect(message).toMatch(/置き場（http:\/\/127\.0\.0\.1:8801）が castlist に送り手を聞けませんでした（503）。ページは置けていません。.*castlist が起きてから.*打ち直して.*roster report incident/);
    expect(message).not.toContain('\n');
    expect(s.store.pages.size).toBe(0);
    expect(existsSync(join(s.dir, s.project))).toBe(false);
    expect(s.store.posts).toHaveLength(1);
  });

  test('castlist のバージョンを上げる途中の印がある間の 503 は、打ち直しの代わりにバージョンを上げ終えるのを待つよう言う（t-gbh2）', async () => {
    const s = setup();
    s.store.sender = 'unreachable';
    const ctx = withSession(s.role);
    ctx.state.write('castlist-upgrade.json', { startedAt: '2026-11-20T12:00:00.000Z', until: '2026-11-20T12:05:00.000Z', from: 'v4.1.0', to: 'v4.1.1' });
    let message = '';
    try {
      await pagePut(ctx, s.html, { kind: 'result' });
    }
    catch (e) {
      message = (e as Error).message;
    }
    expect(message).toContain('（503）。ページは置けていません。DevOps Engineer メンバーが castlist のバージョンを上げています（v4.1.0 → v4.1.1。見込み 2026-11-20T12:05:00.000Z）。待って打ち直してください');
    expect(message).not.toContain('roster report incident');
  });

  test('置き場が、この session は castlist に登録が無いと答える（400 の fieldList に /sessionRef）と、ページを置かずに 1 行で止まる。打ち直し、続けば台帳に挙げるよう言う', async () => {
    const s = setup();
    s.store.sender = 'unregistered';
    let message = '';
    try {
      await pagePut(withSession(s.role), s.html, { kind: 'result' });
    }
    catch (e) {
      message = (e as Error).message;
    }
    expect(message).toMatch(new RegExp(`この session（claude\\.session:${SID}）は castlist に登録が無いと、置き場が答えました（400）。ページは置けていません。.*guard.*Bash.*打ち直して.*roster report incident`));
    expect(message).not.toContain('\n');
    expect(s.store.pages.size).toBe(0);
    expect(existsSync(join(s.dir, s.project))).toBe(false);
  });

  test('送り手を付けない時の 503 は、今までどおり置き場の訳を出す', async () => {
    const s = setup();
    s.store.refuse = { code: 503, message: '混んでいる' };
    await expect(pagePut(s.role, s.html, { kind: 'result' })).rejects.toThrow('置き場がページを受け取りませんでした（503）: 混んでいる');
  });

  test('取り込み（roster page import）は、送り手を付けない（置いたメンバーはわからない）', async () => {
    const s = setup();
    const folder = join(s.dir, s.project, 't-x7k2');
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'result-1.html'), HTML);
    await pageImport(withSession(s.tpm));
    expect(s.store.posts.map(q => q.has('sessionRef'))).toEqual([false]);
  });
});

describe('roster page path', () => {
  test('控えにあるページは、置き場に聞かずに path を返す', async () => {
    const s = setup();
    const url = (await pagePut(s.role, s.html, { kind: 'confirm' }))[1]?.replace('URL: ', '') ?? '';
    const before = s.curls().length;
    s.store.down = true;
    expect(await pagePath(s.role, url)).toEqual([join(s.dir, s.project, 't-x7k2', 'confirm-1.html')]);
    expect(await pagePath(s.role, `${url}?x=1#top`)).toEqual([join(s.dir, s.project, 't-x7k2', 'confirm-1.html')]);
    expect(s.curls()).toHaveLength(before);
  });

  test('--review は、図を字に替えた写しを隣に書き、写し・元のページ・落ちた物を出す。ページを消すと写しも消える', async () => {
    const s = setup();
    const svg = '<svg role="img" data-fig="archify" aria-label="流れ"><text>push</text></svg>';
    writeFileSync(s.html, `${HTML}${svg}${sourceBlock('f1', '題: 流れ')}`);
    const url = (await pagePut(s.role, s.html, { kind: 'plan' }))[1]?.replace('URL: ', '') ?? '';
    const page = join(s.dir, s.project, 't-x7k2', 'plan-1.html');
    const copy = join(s.dir, s.project, 't-x7k2', 'plan-1.review.html');
    const out = await pagePath(s.role, url, { review: true });
    expect(out.slice(0, 2)).toEqual([copy, `元のページ: ${page}`]);
    expect(out[2]).toContain('図 1 枚を字に替えた（下書き 1・図の中の字と線の端 0・大きい手描きの図の字だけ 0）');
    expect(out[3]).toContain('写しに無い物:');
    expect(readFileSync(copy, 'utf8')).toContain('<pre>【図: 流れ】図の下書き\n題: 流れ</pre>');
    expect(readFileSync(page, 'utf8')).toContain(svg);
    // 旗が無ければ、今までどおり元のページだけ。
    expect(await pagePath(s.role, url)).toEqual([page]);
    await pageDelete(s.tpm, [url], { yes: true });
    expect([existsSync(page), existsSync(copy)]).toEqual([false, false]);
  });

  test('--review でも、替える図が無ければ写しを作らず、元のページを返す', async () => {
    const s = setup();
    const url = (await pagePut(s.role, s.html, { kind: 'plan' }))[1]?.replace('URL: ', '') ?? '';
    const out = await pagePath(s.role, url, { review: true });
    expect(out[0]).toBe(join(s.dir, s.project, 't-x7k2', 'plan-1.html'));
    expect(out[1]).toContain('写し: 作っていない');
    expect(existsSync(join(s.dir, s.project, 't-x7k2', 'plan-1.review.html'))).toBe(false);
  });

  test('控えに無ければ、置き場から取って控えに写す', async () => {
    const s = setup();
    const url = (await pagePut(s.role, s.html, { kind: 'plan' }))[1]?.replace('URL: ', '') ?? '';
    // ほかの環境の控えは無い、という形にする。
    const other = { ...s.role, env: { ...s.role.env, ROSTER_PAGES_DIR: join(s.dir, 'other') } };
    const path = join(s.dir, 'other', s.project, 't-x7k2', 'plan-1.html');
    expect(await pagePath(other, url)).toEqual([path]);
    expect(readFileSync(path, 'utf8')).toBe(HTML);
    expect(readdirSync(join(s.dir, 'other', s.project, 't-x7k2'))).toEqual(['plan-1.html']);
  });

  test('前の置き場（8800）の URL も、同じ控えの path になる', async () => {
    const s = setup();
    await pagePut(s.role, s.html, { kind: 'plan' });
    expect(await pagePath(s.role, `http://127.0.0.1:8800/${s.project}/t-x7k2/plan-1.html`)).toEqual([join(s.dir, s.project, 't-x7k2', 'plan-1.html')]);
    expect(isPageUrl(s.role.env, `http://127.0.0.1:8800/${s.project}/t-x7k2/plan-1.html`)).toBe(true);
    expect(isPageUrl(s.role.env, `${BASE}/x`)).toBe(true);
    expect(isPageUrl(s.role.env, 'https://claude.ai/artifact/x')).toBe(false);
  });

  test('置き場の外の URL・.. を含む URL・無いページは誤り。途中の file は残さない', async () => {
    const s = setup();
    await expect(pagePath(s.role, 'https://claude.ai/artifact/x')).rejects.toThrow('置き場');
    await expect(pagePath(s.role, `${BASE}/${s.project}/../x.html`)).rejects.toThrow('file を指す URL ではありません');
    await expect(pagePath(s.role, `${BASE}/${s.project}/t-x7k2/plan-9.html`)).rejects.toThrow('置き場にページがありません（404）');
    expect(readdirSync(join(s.dir, s.project, 't-x7k2'))).toEqual([]);
    // ページの形でない path は、置き場に聞かない。
    const before = s.curls().length;
    await expect(pagePath(s.role, `${BASE}/api/backup`)).rejects.toThrow('file がありません');
    await expect(pagePath(s.role, `${BASE}/${s.project}/t-x7k2/notes.txt`)).rejects.toThrow('file がありません');
    expect(s.curls()).toHaveLength(before);
  });

  test('控えに無く、置き場も応えなければ、DevOps に頼むよう言う', async () => {
    const s = setup();
    s.store.down = true;
    await expect(pagePath(s.role, `${BASE}/${s.project}/t-x7k2/plan-1.html`)).rejects.toThrow(/応えません。控え（.*plan-1\.html）もありません。.*roster ask devops/);
  });
});

describe('roster page path と、ページが参照する file', () => {
  /** 画像を t-x7k2 と t-y に上げ、それを参照するページを置いて、別の環境（控えが空）の周りを返す。 */
  async function referenced(body: (key: string) => string) {
    const s = setup();
    const png = join(s.dir, '..', `${basename(s.dir)}-shot.png`);
    writeFileSync(png, PNG);
    await filePut(s.role, png, { reviewed: true, name: 'shot.png' });
    await filePut(s.tpm, png, { reviewed: true, name: 'shot.png', key: 't-y' });
    writeFileSync(s.html, body('t-y'));
    const url = (await pagePut(s.role, s.html, { kind: 'result' }))[1]?.replace('URL: ', '') ?? '';
    const other = { ...s.role, env: { ...s.role.env, ROSTER_PAGES_DIR: join(s.dir, 'other') } };
    const at = (...parts: string[]) => join(s.dir, 'other', s.project, ...parts);
    return { ...s, url, other, at };
  }

  test('ページが相対で参照する file（同じ Key・別の Key）も、控えの同じ相対の所に取ってくる', async () => {
    const s = await referenced(key => `<title>結果</title><img src="files/shot-1.png"><img src='./files/shot-1.png?v=2'><a href=../${key}/files/shot-1.png>図</a>`);
    expect(await pagePath(s.other, s.url)).toEqual([
      s.at('t-x7k2', 'result-1.html'),
      `参照の file: ${s.at('t-x7k2', 'files', 'shot-1.png')}`,
      `参照の file: ${s.at('t-y', 'files', 'shot-1.png')}`,
    ]);
    expect(readFileSync(s.at('t-x7k2', 'files', 'shot-1.png')).equals(PNG)).toBe(true);
    expect(readFileSync(s.at('t-y', 'files', 'shot-1.png')).equals(PNG)).toBe(true);
    // 控えにある物は、もう取らない。
    const before = s.curls().length;
    await pagePath(s.other, s.url);
    expect(s.curls()).toHaveLength(before);
  });

  test('ページが控えにあっても、控えに無い参照の file は取る', async () => {
    const s = await referenced(() => '<img src="files/shot-1.png">');
    rmSync(join(s.dir, s.project, 't-x7k2', 'files'), { recursive: true });
    expect((await pagePath(s.role, s.url))[1]).toBe(`参照の file: ${join(s.dir, s.project, 't-x7k2', 'files', 'shot-1.png')}`);
    expect(existsSync(join(s.dir, s.project, 't-x7k2', 'files', 'shot-1.png'))).toBe(true);
  });

  test('取れない参照は注意の行にし、ページの path は返す。控えの外へ出る参照・形の違う参照は見ない', async () => {
    const s = await referenced(() => [
      '<img src="files/none-1.png">',
      '<img src="files/../../../etc/x-1.png"><img src="../../x/files/a-1.png"><img src="../../files/a-1.png">',
      '<img src="files/a-01.png"><img src="files/a-1.svg"><img src="/abs/files/a-1.png"><img src="https://example.com/files/a-1.png">',
    ].join(''));
    const lines = await pagePath(s.other, s.url);
    expect(lines[0]).toBe(s.at('t-x7k2', 'result-1.html'));
    expect(lines.slice(1)).toEqual([expect.stringMatching(/^注意: ページが参照する file を取れなかった（.*\/t-x7k2\/files\/none-1\.png）: 置き場に file がありません（404）/)]);
  });

  test('置き場が応えない時も、控えにあるページは読める（参照の file は注意の行）', async () => {
    const s = await referenced(() => '<img src="files/shot-1.png">');
    await pagePath(s.other, s.url);
    rmSync(s.at('t-x7k2', 'files'), { recursive: true });
    s.store.down = true;
    expect(await pagePath(s.other, s.url)).toEqual([s.at('t-x7k2', 'result-1.html'), expect.stringMatching(/^注意: .*応えません/)]);
  });
});

describe('roster page list', () => {
  /** 役割・Key・種類の違う 3 枚を置く。 */
  async function seeded() {
    const s = setup();
    await pagePut(s.tpm, s.html, { kind: 'brief', key: 't-x7k2' });
    await pagePut(s.role, s.html, { kind: 'plan' });
    await pagePut(s.tpm, s.html, { kind: 'brief', key: 't-other' });
    return s;
  }

  test('今の project のページを、新しい順に 1 行ずつ出す', async () => {
    const s = await seeded();
    expect(await pageList(s.role, {})).toEqual([
      `2026-11-20T12:00:02.000Z  t-other  brief-1  tpm  file:tpm  ${BASE}/${s.project}/t-other/brief-1.html  試し`,
      `2026-11-20T12:00:01.000Z  t-x7k2  plan-1  software-engineer  file:1  ${BASE}/${s.project}/t-x7k2/plan-1.html  試し`,
      `2026-11-20T12:00:00.000Z  t-x7k2  brief-1  tpm  file:tpm  ${BASE}/${s.project}/t-x7k2/brief-1.html  試し`,
    ]);
    expect(s.store.requests.at(-1)?.query).toEqual({ project: s.project, maxResults: '50' });
  });

  test('旗で絞り、並びを替える', async () => {
    const s = await seeded();
    expect(await pageList(s.role, { role: 'software-engineer' })).toHaveLength(1);
    expect(await pageList(s.role, { workspace: 'file:tpm', key: 't-x7k2' })).toEqual([expect.stringContaining('t-x7k2  brief-1')]);
    expect((await pageList(s.role, { kind: 'brief', oldest: true })).map(l => l.split('  ')[1])).toEqual(['t-x7k2', 't-other']);
    expect(await pageList(s.role, { q: '無い語' })).toEqual(['合うページは無い']);
    await pageList(s.role, { q: '試し', limit: '5', allProjects: true });
    expect(s.store.requests.at(-1)?.query).toEqual({ q: '試し', maxResults: '5' });
  });

  test('--json は、url を足した記録の配列を出す', async () => {
    const s = await seeded();
    const pages = JSON.parse((await pageList(s.role, { json: true, kind: 'plan' })).join('\n')) as Record<string, unknown>[];
    expect(pages).toEqual([expect.objectContaining({ key: 't-x7k2', kind: 'plan', n: 1, role: 'software-engineer', workspace: 'file:1', url: `${BASE}/${s.project}/t-x7k2/plan-1.html` })]);
  });

  test('置き場が応えなければ、DevOps に頼むよう言う', async () => {
    const s = await seeded();
    s.store.down = true;
    await expect(pageList(s.role, {})).rejects.toThrow('roster ask devops');
  });
});

describe('roster page import', () => {
  /** 前の置き場の形（控えの folder に file だけがある）を作る。 */
  function legacy() {
    const s = setup();
    const folder = join(s.dir, '-Users-me-projects-x', 'AI-14');
    mkdirSync(folder, { recursive: true });
    const files = { 'brief-1.html': '<title>依頼書</title>', 'issue-1.html': '<title>写し</title>', 'plan-2.html': '<title>計画</title>' };
    for (const [name, html] of Object.entries(files)) {
      writeFileSync(join(folder, name), html);
      utimesSync(join(folder, name), new Date('2026-11-19T01:02:03.456Z'), new Date('2026-11-19T01:02:03.456Z'));
    }
    // ページでない物は入れない。
    writeFileSync(join(folder, 'notes.txt'), 'x');
    writeFileSync(join(folder, 'plan-1.html.replaced-2026'), 'x');
    writeFileSync(join(folder, 'plan-01.html'), 'x');
    writeFileSync(join(s.dir, 'brief-1.html'), 'x');
    return { ...s, folder };
  }

  test('控えのページを、同じ番号と file の時刻で入れる。役割は依頼書と課題の写しだけ tpm', async () => {
    const s = legacy();
    const lines = await pageImport(s.tpm);
    expect(lines[0]).toBe(`入れた: 3 枚・もう入っていた: 0 枚・消したページ: 0 枚・ぶつかった: 0 枚（控えの folder: ${s.dir}）`);
    expect(lines.slice(1).sort()).toEqual([
      `+ ${BASE}/-Users-me-projects-x/AI-14/brief-1.html`,
      `+ ${BASE}/-Users-me-projects-x/AI-14/issue-1.html`,
      `+ ${BASE}/-Users-me-projects-x/AI-14/plan-2.html`,
    ]);
    expect(s.stored('/-Users-me-projects-x/AI-14/plan-2.html')).toMatchObject({ n: 2, role: 'unknown', workspace: '', created_at: '2026-11-19T01:02:03.456Z', title: '計画' });
    expect(s.stored('/-Users-me-projects-x/AI-14/brief-1.html')).toMatchObject({ role: 'tpm' });
    expect(s.stored('/-Users-me-projects-x/AI-14/issue-1.html')).toMatchObject({ role: 'tpm' });
    expect(s.store.pages.size).toBe(3);
  });

  test('何度打っても同じ。後から控えに増えた分だけが入る', async () => {
    const s = legacy();
    await pageImport(s.tpm);
    writeFileSync(join(s.folder, 'result-1.html'), '<title>結果</title>');
    expect(await pageImport(s.tpm)).toEqual([
      `入れた: 1 枚・もう入っていた: 3 枚・消したページ: 0 枚・ぶつかった: 0 枚（控えの folder: ${s.dir}）`,
      `+ ${BASE}/-Users-me-projects-x/AI-14/result-1.html`,
    ]);
    expect(readdirSync(s.folder).filter(f => f.includes('.check-'))).toEqual([]);
  });

  test('同じ番号に別の中身があれば、入れずに知らせる', async () => {
    const s = legacy();
    await pageImport(s.tpm);
    writeFileSync(join(s.folder, 'plan-2.html'), '<title>別の計画</title>');
    const lines = await pageImport(s.tpm);
    expect(lines[0]).toContain('入れた: 0 枚・もう入っていた: 2 枚・消したページ: 0 枚・ぶつかった: 1 枚');
    expect(lines[1]).toBe(`! 同じ番号に別の中身がある（入れていない。要るなら roster page put で置き直す）: ${join(s.folder, 'plan-2.html')}`);
    expect(s.store.pages.get('/-Users-me-projects-x/AI-14/plan-2.html')?.body.toString()).toBe('<title>計画</title>');
  });

  test('消したページは、控えに残っていても入れない（生き返らない）', async () => {
    const s = legacy();
    await pageImport(s.tpm);
    s.store.pages.delete('/-Users-me-projects-x/AI-14/plan-2.html');
    s.store.removed.add('/-Users-me-projects-x/AI-14/plan-2.html');
    expect(await pageImport(s.tpm)).toEqual([`入れた: 0 枚・もう入っていた: 2 枚・消したページ: 1 枚・ぶつかった: 0 枚（控えの folder: ${s.dir}）`]);
    expect(s.store.pages.has('/-Users-me-projects-x/AI-14/plan-2.html')).toBe(false);
  });

  test('置き場が応えなければ止まる', async () => {
    const s = legacy();
    s.store.down = true;
    await expect(pageImport(s.tpm)).rejects.toThrow('roster ask devops');
  });

  test('控えの <Key>/files/ の file も、同じ番号と時刻で入れる。打ち直しても増えず、ぶつかった物・消した物は入れない', async () => {
    const s = legacy();
    mkdirSync(join(s.folder, 'files'));
    for (const [name, body] of [['shot-2.png', PNG], ['log-1.txt', 'ログ'], ['bad-01.png', PNG], ['x.svg', '<svg/>']] as const) {
      writeFileSync(join(s.folder, 'files', name), body);
      utimesSync(join(s.folder, 'files', name), new Date('2026-11-19T01:02:03.456Z'), new Date('2026-11-19T01:02:03.456Z'));
    }
    const lines = await pageImport(s.tpm);
    expect(lines.slice(4)).toEqual([
      'file: 入れた: 2 個・もう入っていた: 0 個・置き場で縮めてあった: 0 個・消した file: 0 個・ぶつかった: 0 個',
      `+ ${BASE}/-Users-me-projects-x/AI-14/files/log-1.txt`,
      `+ ${BASE}/-Users-me-projects-x/AI-14/files/shot-2.png`,
    ]);
    expect(s.store.files.get('/-Users-me-projects-x/AI-14/files/shot-2.png')?.record).toMatchObject({ n: 2, role: 'unknown', workspace: '', created_at: '2026-11-19T01:02:03.456Z', type: 'image/png' });
    expect(s.store.files.get('/-Users-me-projects-x/AI-14/files/log-1.txt')?.body.toString()).toBe('ログ');
    expect((await pageImport(s.tpm)).at(-1)).toBe('file: 入れた: 0 個・もう入っていた: 2 個・置き場で縮めてあった: 0 個・消した file: 0 個・ぶつかった: 0 個');
    writeFileSync(join(s.folder, 'files', 'log-1.txt'), '別のログ');
    s.store.files.delete('/-Users-me-projects-x/AI-14/files/shot-2.png');
    s.store.removedFiles.add('/-Users-me-projects-x/AI-14/files/shot-2.png');
    expect((await pageImport(s.tpm)).slice(-2)).toEqual([
      'file: 入れた: 0 個・もう入っていた: 0 個・置き場で縮めてあった: 0 個・消した file: 1 個・ぶつかった: 1 個',
      `! 同じ番号に別の中身がある（入れていない。要るなら roster file put で上げ直す）: ${join(s.folder, 'files', 'log-1.txt')}`,
    ]);
  });

  test('置き場が縮めた file（artifact-shelf 2.3.0）: 縮めた印のある物は控えと比べずに飛ばし、控えの中身が WebP なら縮めた物として入れる', async () => {
    const s = legacy();
    mkdirSync(join(s.folder, 'files'));
    const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 '), Buffer.from('webp')]);
    // 置き場では縮めてあり、控えは元の png（縮める前に取った物）。
    writeFileSync(join(s.folder, 'files', 'old-1.png'), PNG);
    s.store.files.set('/-Users-me-projects-x/AI-14/files/old-1.png', {
      record: { project: '-Users-me-projects-x', key: 'AI-14', name: 'old', ext: 'png', n: 1, type: 'image/webp', size: webp.length, sha256: '0'.repeat(64), role: 'unknown', workspace: '', created_at: '2026-11-01T00:00:00.000Z', path: '/-Users-me-projects-x/AI-14/files/old-1.png', shrunk_at: '2026-11-20T00:00:00.000Z', original_size: PNG.length },
      body: webp,
    });
    // 控えが縮めた後に取った物（中身が WebP）で、置き場には無い。
    writeFileSync(join(s.folder, 'files', 'shot-1.png'), webp);
    const lines = await pageImport(s.tpm);
    expect(lines.slice(4)).toEqual([
      'file: 入れた: 1 個・もう入っていた: 0 個・置き場で縮めてあった: 1 個・消した file: 0 個・ぶつかった: 0 個',
      `+ ${BASE}/-Users-me-projects-x/AI-14/files/shot-1.png（縮めた物）`,
    ]);
    expect(s.store.files.get('/-Users-me-projects-x/AI-14/files/shot-1.png')?.record).toMatchObject({ n: 1, type: 'image/webp', shrunk_at: '2026-11-20T13:30:00.000Z' });
    expect(s.store.posts.at(-1)?.get('shrunk')).toBe('true');
    // 打ち直すと、どちらも縮めた物として飛ばす（中身を取って比べない）。
    const asked = s.curls().length;
    expect((await pageImport(s.tpm)).at(-1)).toBe('file: 入れた: 0 個・もう入っていた: 0 個・置き場で縮めてあった: 2 個・消した file: 0 個・ぶつかった: 0 個');
    expect(s.curls().slice(asked).filter(r => r.startsWith('GET ') && r.includes('/files/'))).toEqual([]);
  });

  test('控えに file が無ければ、file のエンドポイントに聞かない', async () => {
    const s = legacy();
    expect((await pageImport(s.tpm))[0]).toContain('入れた: 3 枚');
    expect(s.store.requests.filter(r => r.path.endsWith('/files'))).toEqual([]);
  });
});

describe('roster page delete', () => {
  /** t-x7k2 に 3 枚、t-y に 1 枚、ほかの project に 1 枚を置いた周り。 */
  async function placed() {
    const s = setup();
    for (const kind of ['proposal', 'proposal', 'plan']) await pagePut(s.role, s.html, { kind });
    await pagePut(s.tpm, s.html, { kind: 'brief', key: 't-y' });
    const other = { ...s.tpm, state: new State(join(s.tpm.state.dir, '..', '-other')) };
    await pagePut(other, s.html, { kind: 'brief', key: 't-z' });
    const url = (key: string, file: string, project = s.project) => `${BASE}/${project}/${key}/${file}`;
    const cachedFile = (key: string, file: string, project = s.project) => join(s.dir, project, key, file);
    return { ...s, url, cachedFile };
  }

  test('メンバーの居場所からは消せない。TPM メンバーに頼むよう言い、置き場に頼まない', async () => {
    const s = await placed();
    const before = s.curls().length;
    await expect(pageDelete(s.role, [s.url('t-x7k2', 'plan-1.html')], { yes: true })).rejects.toThrow('roster ask tpm');
    expect(s.curls()).toHaveLength(before);
    expect(s.store.pages.size).toBe(5);
  });

  test('Auditor が置いたページは、HUMAN の言葉（--pm）が無ければ消せない。消した事は記録に残る', async () => {
    const s = await placed();
    const auditor = { ...s.role, env: { ...s.role.env, ROSTER_KEY: 'audit', ROSTER_ROLE: 'auditor' } };
    await pagePut(auditor, s.html, { kind: 'audit' });
    await pagePut(auditor, s.html, { kind: 'audit' });
    const audit = (n: number): string => s.url('audit', `audit-${n}.html`);
    const before = s.curls().filter(c => c.includes('DELETE')).length;
    // URL を名指しても、Key ごとでも、project ごとでも、--yes が無くても止まる。
    for (const run of [
      () => pageDelete(s.tpm, [audit(1)], { yes: true }),
      () => pageDelete(s.tpm, [audit(1)], {}),
      () => pageDelete(s.tpm, [], { key: 'audit', yes: true }),
      () => pageDelete(s.tpm, [], { project: s.project, yes: true }),
      () => pageDelete(s.tpm, [audit(1)], { yes: true, human: ' ' }),
    ]) await expect(run).rejects.toThrow(/Auditor が置いたページが \d 枚あります。消していません。/);
    expect(s.curls().filter(c => c.includes('DELETE'))).toHaveLength(before);
    expect(s.store.pages.size).toBe(7);
    // Auditor のページが入っていなければ、今までどおり消せる。
    expect((await pageDelete(s.tpm, [s.url('t-x7k2', 'plan-1.html')], { yes: true }))[0]).toBe('消した: 1 枚（控えも消した）');
    expect(await pageDelete(s.tpm, [audit(1)], { yes: true, human: '秘密が写っていたので消して' })).toEqual(['消した: 1 枚（控えも消した）', `- ${audit(1)}`]);
    expect(readAudits(s.tpm)).toEqual([{ at: '2026-11-20T12:00:00.000Z', kind: 'page-deleted', url: audit(1), by: 'tpm', ceo: '秘密が写っていたので消して' }]);
    await expect(pagePath(s.tpm, audit(2))).resolves.toBeDefined();
  });

  test('--yes が無ければ、消す物を出すだけで消さない', async () => {
    const s = await placed();
    expect(await pageDelete(s.tpm, [s.url('t-x7k2', 'proposal-2.html')], {})).toEqual([
      '消すページ（1 枚。戻せない）:',
      `${s.url('t-x7k2', 'proposal-2.html')}  試し`,
      '消すには、同じ命令に --yes を付けて打ってください',
    ]);
    expect(s.store.pages.size).toBe(5);
    expect(existsSync(s.cachedFile('t-x7k2', 'proposal-2.html'))).toBe(true);
  });

  test('URL の 1 枚を消すと、置き場と控えから消え、URL は 410、番号は使い回されない', async () => {
    const s = await placed();
    expect(await pageDelete(s.tpm, [s.url('t-x7k2', 'proposal-2.html')], { yes: true })).toEqual([
      '消した: 1 枚（控えも消した）',
      `- ${s.url('t-x7k2', 'proposal-2.html')}`,
    ]);
    const sent = s.store.requests.at(-1);
    expect([sent?.method, sent?.path, sent?.query]).toEqual(['DELETE', '/api/pages', { project: s.project, key: 't-x7k2', kind: 'proposal', n: '2' }]);
    expect(existsSync(s.cachedFile('t-x7k2', 'proposal-2.html'))).toBe(false);
    expect(existsSync(s.cachedFile('t-x7k2', 'proposal-1.html'))).toBe(true);
    expect(s.store.pages.size).toBe(4);
    await expect(pagePath(s.tpm, s.url('t-x7k2', 'proposal-2.html'))).rejects.toThrow('410');
    expect((await pagePut(s.role, s.html, { kind: 'proposal' }))[1]).toBe(`URL: ${s.url('t-x7k2', 'proposal-3.html')}`);
  });

  test('--key は今の project のその Key のページを全て消し、控えの folder も消す。ほかの Key は残る', async () => {
    const s = await placed();
    const lines = await pageDelete(s.tpm, [], { key: 't-x7k2', yes: true });
    expect(lines[0]).toBe('消した: 3 枚（控えも消した）');
    expect(existsSync(join(s.dir, s.project, 't-x7k2'))).toBe(false);
    expect(existsSync(s.cachedFile('t-y', 'brief-1.html'))).toBe(true);
    // 両方を sort して比べる（s.project は tmpdir の path から作るので、-other との前後は tmpdir で変わる。t-8xns）。
    expect([...s.store.pages.keys()].sort()).toEqual([`/-other/t-z/brief-1.html`, `/${s.project}/t-y/brief-1.html`].sort());
  });

  test('--project だけなら、その project のページを全て消し、控えの project の folder も消す', async () => {
    const s = await placed();
    expect((await pageDelete(s.tpm, [], { project: '-other' }))[0]).toBe('消すページ（1 枚。戻せない）:');
    expect((await pageDelete(s.tpm, [], { project: '-other', yes: true }))[0]).toBe('消した: 1 枚（控えも消した）');
    expect(existsSync(join(s.dir, '-other'))).toBe(false);
    expect(existsSync(s.dir)).toBe(true);
    expect(s.store.pages.size).toBe(4);
  });

  test('合うページが無ければそう言う。名指しの誤りは置き場に頼む前に止める', async () => {
    const s = await placed();
    expect(await pageDelete(s.tpm, [], { key: 't-none', yes: true })).toEqual(['置き場に、消すページは無い']);
    await expect(pageDelete(s.tpm, [], {})).rejects.toThrow('--key');
    await expect(pageDelete(s.tpm, [s.url('t-x7k2', 'plan-1.html')], { key: 't-x7k2' })).rejects.toThrow('一緒に書けません');
    for (const bad of ['https://example.com/p/k/plan-1.html', `${BASE}/p/k/plan-01.html`, `${BASE}/p/k/x/plan-1.html`, `${BASE}/../k/plan-1.html`]) {
      await expect(pageDelete(s.tpm, [bad], {}), bad).rejects.toThrow('URL ではありません');
    }
    await expect(pageDelete(s.tpm, [], { key: '../x' })).rejects.toThrow('使えない字');
  });

  test('--key・--project は、合う file も一緒に出して消す。URL の名指しは file を消さない', async () => {
    const s = await placed();
    const png = join(s.dir, '..', `${basename(s.dir)}-a.png`);
    writeFileSync(png, PNG);
    await filePut(s.role, png, { reviewed: true, name: 'a.png' });
    await filePut(s.tpm, png, { reviewed: true, name: 'a.png', key: 't-y' });
    expect(await pageDelete(s.tpm, [s.url('t-x7k2', 'plan-1.html')], { yes: true })).toEqual(['消した: 1 枚（控えも消した）', `- ${s.url('t-x7k2', 'plan-1.html')}`]);
    expect(s.store.files.size).toBe(2);
    expect(await pageDelete(s.tpm, [], { key: 't-x7k2' })).toEqual([
      '消すページ（2 枚。戻せない）:',
      `${s.url('t-x7k2', 'proposal-2.html')}  試し`,
      `${s.url('t-x7k2', 'proposal-1.html')}  試し`,
      '消す file（1 個。戻せない）:',
      `${s.url('t-x7k2', 'files/a-1.png')}  ${PNG.length} byte`,
      '消すには、同じ命令に --yes を付けて打ってください',
    ]);
    expect(await pageDelete(s.tpm, [], { key: 't-x7k2', yes: true })).toEqual([
      '消した: 2 枚（控えも消した）',
      `- ${s.url('t-x7k2', 'proposal-1.html')}`,
      `- ${s.url('t-x7k2', 'proposal-2.html')}`,
      '消した file: 1 個',
      `- ${s.url('t-x7k2', 'files/a-1.png')}`,
    ]);
    expect(existsSync(join(s.dir, s.project, 't-x7k2'))).toBe(false);
    expect(s.store.removedFiles.has(`/${s.project}/t-x7k2/files/a-1.png`)).toBe(true);
    // ページの無い Key でも、file だけ消せる。
    await pageDelete(s.tpm, [], { key: 't-y', yes: true });
    expect(await pageDelete(s.tpm, [], { project: s.project })).toEqual(['置き場に、消すページは無い']);
    expect(s.store.files.size).toBe(0);
  });

  test('置き場が応えなければ、消さずに DevOps に頼むよう言う', async () => {
    const s = await placed();
    s.store.down = true;
    await expect(pageDelete(s.tpm, [], { key: 't-x7k2', yes: true })).rejects.toThrow('roster ask devops');
    expect(existsSync(join(s.dir, s.project, 't-x7k2'))).toBe(true);
  });
});

describe('置き場の既定', () => {
  test('控えの folder は $ROSTER_PAGES_DIR、無ければ $XDG_DATA_HOME/roster/pages。URL は既定 127.0.0.1:8801', () => {
    expect(pagesDir({ ROSTER_PAGES_DIR: '/p' })).toBe('/p');
    expect(pagesDir({ XDG_DATA_HOME: '/d' })).toBe('/d/roster/pages');
    expect(pagesUrl({})).toBe(BASE);
    // 送った記録の写しの先は message-records（127.0.0.1:8806）。ページの置き場（artifact-shelf）の URL には倣わない（AI-59）。
    expect(messagesUrl({})).toBe('http://127.0.0.1:8806');
    expect(messagesUrl({ ROSTER_PAGES_URL: 'http://127.0.0.1:9000/' })).toBe('http://127.0.0.1:8806');
    expect(messagesUrl({ ROSTER_MESSAGES_URL: 'http://127.0.0.1:9006/' })).toBe('http://127.0.0.1:9006');
  });

  test('古い在り処（.local/share/tpm）が本物の folder なら止め、symlink なら新しい在り処を使う', () => {
    const data = realpathSync(mkdtempSync(join(tmpdir(), 'roster-data-')));
    mkdirSync(join(data, 'tpm'));
    // 印（pages/）の無い share/tpm は roster の物でないので、触らない。
    expect(pagesDir({ XDG_DATA_HOME: data })).toBe(join(data, 'roster', 'pages'));
    mkdirSync(join(data, 'tpm', 'pages'));
    expect(() => pagesDir({ XDG_DATA_HOME: data })).toThrow(/古い在り処です.*mv /);
    renameSync(join(data, 'tpm'), join(data, 'roster'));
    symlinkSync('roster', join(data, 'tpm'));
    expect(pagesDir({ XDG_DATA_HOME: data })).toBe(join(data, 'roster', 'pages'));
  });
});
