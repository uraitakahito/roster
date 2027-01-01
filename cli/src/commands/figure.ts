// roster figure …: 文書の図を Archify で描いて整える（setup・draft・validate・embed・check・nudge・shot）。手順と決まりは _shared/figures.md の「Archify で描く」。
// 書き手の file には目印（<!-- figure: <JSON の path> -->）だけを書き、embed が整えた SVG を埋めた物を別の file（置く用）に出す。
// 書き手（高い model）が SVG の字を書き写さず、文書を直す時も SVG が書き手の文脈に戻らないように。
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromeArgs, resolveChrome } from '../chrome.ts';
import type { Context } from '../context.ts';
import { archifyVersion, runArchify, setupArchify } from '../figure/archify.ts';
import { CHECK_SCRIPT, flawLine, isAdvice, readFlaws } from '../figure/check.ts';
import { PLACEMENT_FIELDS } from '../figure/draft.ts';
import { PLACE_FIELDS } from '../figure/place.ts';
import { drawKind } from '../figure/draw.ts';
import { fitFigure, PAGE_WIDTH, scaleOf, viewBoxOf, type FigureJson } from '../figure/fit.ts';
import { meaningDiff, readDrafted, type Drafted } from '../figure/kinds.ts';
import { sourceBlock } from '../figure/review-copy.ts';
import { tidySvg } from '../figure/tidy.ts';
import { TpmError } from '../skill-sets.ts';

/** 目印の形（書き手の file に書く）。 */
export const MARKER = /<!--\s*figure:\s*(\S+?)\s*-->/g;
/** 箱の幅を決め直す回の上限。 */
const MAX_ROUNDS = 8;
/** これより小さく縮める図は、字が長すぎるとして止まる（映る字は大きいが、箱の外の線や余白が細かくなりすぎる）。 */
const MIN_SCALE = 0.3;
/** 文書に style が無い時の色の変数（_shared/figures.md の「色の変数」の写し。そちらを替えたら、ここも揃える）。 */
const DEFAULT_STYLE = ':root{--bg:#fff;--fg:#1f2328;--mute:#59636e;--line:#d1d9e0;--card:#f6f8fa;--a:#1f6feb;--ok:#1a7f37;--mid:#bf8700;--ng:#cf222e}@media (prefers-color-scheme: dark){:root{--bg:#0d1117;--fg:#e6edf3;--mute:#9198a1;--line:#3d444d;--card:#151b23;--a:#4493f8;--ok:#3fb950;--mid:#d29922;--ng:#f85149}}body{background:var(--bg);color:var(--fg)}svg text{fill:var(--fg);font-family:inherit}';

/** roster figure setup: Archify をバージョンを固定して取って置く。 */
export function figureSetup(ctx: Context): string[] {
  return setupArchify(ctx);
}

/**
 * roster figure guide: Archify の guide（場面を一言で渡すと、勧める図の種類・入れる物・書き方の手がかりを返す）を打つ。
 * Archify の guide は、日本語の場面を中国語で答えるので、英語（--lang en）で答えさせる。
 */
export function figureGuide(ctx: Context, scenario: string): string[] {
  const r = runArchify(ctx, ['guide', scenario, '--lang', 'en']);
  if (r.status !== 0) throw new TpmError(`Archify の guide が落ちました（終了コード ${r.status}）: ${(r.stderr || r.stdout).trim().split('\n')[0] ?? ''}`);
  return [r.stdout.trimEnd()];
}

/** 図の名（JSON の file の名から。id と class の頭・shot の png の名になる）。英字の無い名は fig-x。 */
export function figureName(jsonPath: string): string {
  const stem = basename(jsonPath).replace(/\.json$/i, '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
  return `fig-${stem || 'x'}`;
}

/** 1 つの文書の中で重ならない名にする（重なれば -2・-3 を足す）。 */
function uniqueName(name: string, used: Set<string>): string {
  let n = name;
  for (let i = 2; used.has(n); i++) n = `${name}-${i}`;
  used.add(n);
  return n;
}

/** Archify の診断 1 つ（--json の diagnostics）のうち、読む所。 */
export interface Diagnostic {
  code?: string
  severity?: string
  message?: string
  subject?: { path?: string }
  supportedFixes?: string[]
}

/** Archify の export-svg の答え（--json）のうち、読む所。 */
interface ExportReply {
  ok?: boolean
  outputs?: { path?: string }[]
  diagnostics?: Diagnostic[]
}

/** Archify が図を描けなかった（診断つき）。 */
class DrawFailed extends TpmError {
  /** Archify の診断。 */
  readonly diagnostics: Diagnostic[];
  constructor(message: string, diagnostics: Diagnostic[]) {
    super(message);
    this.diagnostics = diagnostics;
  }
}

/** 位置の欄を持つ種類（流れ図と置き場所）の、JSON の配列の名 → 位置の欄の名。 */
const ALL_PLACEMENT: Drafted['placement'] = { ...PLACEMENT_FIELDS, ...PLACE_FIELDS };

/** 直し方の path（`/nodes/2/col`・`/connections/0/via` など）。placement に無い欄なら undefined。 */
function placementPath(path: string, placement = ALL_PLACEMENT): { list: string, index: number, field: string } | undefined {
  const [, list = '', index, field = ''] = /^\/([a-z]+)\/([0-9]+)\/([A-Za-z]+)$/.exec(path) ?? [];
  return Object.hasOwn(placement, list) && placement[list]?.includes(field) === true ? { list, index: Number(index), field } : undefined;
}

/** JSON の配列の名を、人の読む字にする。 */
function itemName(list: string): string {
  return list === 'nodes' ? '箱' : '線';
}

/** 直し方が位置の欄（`/nodes/<n>/col`・`/edges/<n>/labelDy` など）を替える物か。位置でない直し（線の端・帯・字）は、図の意味を変える。 */
export function isPlacementFix(fix: string): boolean {
  const m = /^set (\/\S+)/.exec(fix);
  return m !== null && placementPath(m[1] ?? '') !== undefined;
}

/** 位置の直し方を、そのまま打てる roster figure nudge の 1 行にする（`set /nodes/2/col to verified free column 2` → `--set /nodes/2/col=2`）。値が読めなければ undefined。 */
export function nudgeLine(fix: string, target: string): string | undefined {
  const m = /^set (\/\S+) to .*?(-?[0-9]+(?:\.[0-9]+)?)\s*$/.exec(fix);
  if (m === null) return undefined;
  return `roster figure nudge ${target} --set ${m[1] ?? ''}=${m[2] ?? ''}`;
}

/**
 * 誤りの診断を、場所と直し方（[位置] を先に、3 つまで）の行にする。並べる診断が無ければ、そう 1 行書く。
 * target（下書きの path）があれば、[位置] の直しに、そのまま打てる nudge の 1 行を添える。fixed（下書きで \@ の列を決めた箱の id）の箱の列を動かす直しは [意味] と同じ扱い（直さない）。
 */
export function diagnosticLines(diagnostics: Diagnostic[], target?: { path: string, json: FigureJson, fixed: ReadonlySet<string> }): string[] {
  const errors = diagnostics.filter(d => d.severity === 'error' || (d.severity === undefined && d.code !== 'i18n/locale-fallback'));
  if (errors.length === 0) return ['- 誤りの診断が出なかった（Archify は描けないと答えた。JSON を見直す）'];
  const lines: string[] = [];
  for (const d of errors) {
    lines.push(`- ${d.code ?? ''}（${d.subject?.path ?? '場所なし'}）: ${(d.message ?? '').split('\n')[0] ?? ''}`);
    const movable = (fix: string): boolean => isPlacementFix(fix) && !fixedCol(fix, target);
    const fixes = [...(d.supportedFixes ?? [])].sort((a, b) => Number(movable(b)) - Number(movable(a)));
    if (fixes.length === 0) lines.push('  直し方: 無し（書き手が直す）');
    for (const fix of fixes.slice(0, 3)) {
      lines.push(`  直し方: [${movable(fix) ? '位置' : '意味'}] ${fix}`);
      const nudge = target !== undefined && movable(fix) ? nudgeLine(fix, target.path) : undefined;
      if (nudge !== undefined) lines.push(`    打つ: ${nudge}`);
    }
  }
  return lines;
}

/** 直し方が、下書きで \@ の列を決めた箱の列を動かす物か。 */
function fixedCol(fix: string, target: { json: FigureJson, fixed: ReadonlySet<string> } | undefined): boolean {
  const m = /^set \/nodes\/([0-9]+)\/col\b/.exec(fix);
  if (m === null || target === undefined) return false;
  const node = (target.json as { nodes?: { id?: unknown }[] }).nodes?.[Number(m[1])];
  return typeof node?.id === 'string' && target.fixed.has(node.id);
}

/** 下書き（*.draft）の隣の JSON の path。 */
export function jsonOfDraft(draftPath: string): string {
  return draftPath.replace(/\.draft$/, '.json');
}

/**
 * 名指された path（下書きか JSON）から、下書き（あれば）・JSON・図の印の組を決める（validate・check・nudge・embed と shot の --figure が共に使う。review-6 の提案 5）。
 * JSON でも、隣に同じ名の下書きがあれば下書きの図として扱う（印は下書きの path から）。
 */
export function figurePair(path: string): { draft?: string, json: string, id: string } {
  const p = resolve(path);
  if (p.endsWith('.draft')) return { draft: p, json: jsonOfDraft(p), id: figureId(p) };
  const d = p.replace(/\.json$/i, '.draft');
  if (/\.json$/i.test(p) && existsSync(d)) return { draft: d, json: p, id: figureId(d) };
  return { json: p, id: figureId(p) };
}

/** 下書きを読む（無い時は、名指して止まる）。 */
function readDraft(path: string): Drafted {
  if (!existsSync(path)) throw new TpmError(`下書きがありません: ${path}`);
  return readDrafted(readFileSync(path, 'utf8'));
}

/** 下書き（*.draft）の図の JSON を読み、意味が下書きと同じかを見る（違えば、違う所を並べて止まる）。 */
function readCheckedJson(draftPath: string): { json: FigureJson, draft: Drafted } {
  const draft = readDraft(draftPath);
  const jsonPath = jsonOfDraft(draftPath);
  if (!existsSync(jsonPath)) throw new TpmError(`下書きの JSON がありません: ${jsonPath}（roster figure draft ${draftPath} を先に打つ）`);
  const json = readFigureJson(jsonPath, jsonPath);
  const diff = meaningDiff(draft, json);
  if (diff.length > 0) throw new TpmError([`JSON の意味が下書きと違います（JSON を下書きから作り直す: roster figure draft ${draftPath}）:`, ...diff.map(d => `- ${d}`)].join('\n'));
  return { json, draft };
}

/** 図の JSON を読む（無い・読めない時は、目印か path を名指して止まる）。 */
function readFigureJson(path: string, label: string): FigureJson {
  if (!existsSync(path)) throw new TpmError(`JSON がありません: ${label}（${path}）`);
  let json: FigureJson;
  try {
    json = JSON.parse(readFileSync(path, 'utf8')) as FigureJson;
  }
  catch (e) {
    throw new TpmError(`JSON を読めません: ${label}（${(e as Error).message}）`);
  }
  if (typeof json.diagram_type !== 'string' || json.diagram_type === '') throw new TpmError(`JSON に diagram_type がありません: ${label}`);
  return json;
}

/**
 * 図の JSON 1 つを描き、整えた SVG を返す。workflow は、見立てた割合 s で箱の幅を決めて描き、実の割合（760 ÷ 描く幅）が s 以上なら決まり
 * （箱は s の時の字が入る幅なので、実の割合の字も入る）。s より小さければ、s を下げて描き直す（次の s は割線法で求め、前の s より小さくする）。
 * 整えた後に、帯の枠線に載る線の字と、枠線の際を走る線を離す（clear.ts。moved に動かした物）。
 * Archify が描けなければ、診断つきの DrawFailed で止まる（validate も、この同じ形で検査する）。
 */
function renderFigure(ctx: Context, json: FigureJson, name: string, work: string): { svg: string, scale: number, rounds: number, fitted: FigureJson, moved: string[] } {
  const type = json.diagram_type ?? '';
  const kind = drawKind(json);
  const version = archifyVersion(ctx.root);
  let scale = 1;
  let prev: { scale: number, gap: number } | undefined;
  for (let round = 1; round <= MAX_ROUNDS; round++) {
    const input = join(work, `${name}.json`);
    writeFileSync(input, JSON.stringify(fitFigure(json, scale), null, 2));
    const r = runArchify(ctx, ['export-svg', type, input, join(work, name), '--theme', 'light', '--quality', 'standard', '--json']);
    let reply: ExportReply;
    try {
      reply = JSON.parse(r.stdout) as ExportReply;
    }
    catch {
      throw new TpmError(`Archify の答えを読めません（終了コード ${r.status}）: ${(r.stderr || r.stdout).trim().split('\n')[0] ?? ''}`);
    }
    if (reply.ok !== true) {
      const diagnostics = reply.diagnostics ?? [];
      throw new DrawFailed(['Archify で描けません（JSON を直してから打ち直す）:', ...diagnosticLines(diagnostics)].join('\n'), diagnostics);
    }
    const path = reply.outputs?.[0]?.path;
    if (path === undefined || !existsSync(path)) throw new TpmError('Archify の SVG が出ませんでした');
    const svg = kind.prepare(readFileSync(path, 'utf8'), json);
    const next = scaleOf(svg);
    if (!kind.resizable && next < kind.least) throw new TpmError(`${type} の図は、Archify の描く幅が ${viewBoxOf(svg)[2] ?? '?'} で文書の幅（${PAGE_WIDTH}px）を超え、字が箱に収まりません（${kind.narrow}）`);
    if (!kind.resizable || next >= scale - 0.005) {
      const done = kind.finish(tidySvg(svg, { prefix: name, version: version.tag, notes: kind.notes(json), noteSlack: kind.noteSlack, tightMasks: kind.tightMasks, center: kind.center, ...(kind.style === undefined ? {} : { style: kind.style }) }), json);
      return { svg: done.svg, scale: next, rounds: round, fitted: fitFigure(json, scale), moved: done.moved };
    }
    // 実の割合と見立ての差（負）を 0 にする s を、前の回との割線で見立てる。前の回が無ければ、実の割合に下げる。
    const gap = next - scale;
    const secant = prev === undefined || gap === prev.gap ? next : scale - gap * (scale - prev.scale) / (gap - prev.gap);
    prev = { scale, gap };
    scale = Math.min(scale - 0.01, Math.max(secant, scale * 0.5));
    if (scale < MIN_SCALE) break;
  }
  throw new TpmError(`字が長く、文書の幅（${PAGE_WIDTH}px）に 13px の字で収まりません。箱の字（label・sublabel）を短くするか、箱を減らしてください`);
}

/**
 * roster figure validate: 図の JSON 1 つを、embed と同じ形（standard・凡例を消す・割合が決まるまで箱の幅と高さを決め直す）で Archify に描かせて検査する。
 * 通れば 1 行。描けなければ、誤りの診断ごとに、JSON の場所と、直し方（[位置] は箱の位置の直し、[意味] は図の意味を変える直し）を並べて止まる。
 */
export function figureValidate(ctx: Context, file: string): string[] {
  // 下書き（*.draft）か、隣に下書きのある JSON なら、意味が下書きと同じかも見る。
  const pair = figurePair(file);
  const draftPath = pair.draft;
  const path = pair.json;
  let json: FigureJson;
  let target: { path: string, json: FigureJson, fixed: ReadonlySet<string> } | undefined;
  if (draftPath === undefined) json = readFigureJson(path, path);
  else {
    try {
      const checked = readCheckedJson(draftPath);
      json = checked.json;
      target = { path: draftPath, json, fixed: checked.draft.fixed };
    }
    catch (e) {
      if (e instanceof TpmError) throw new TpmError(`落ちた: ${path}\n${e.message}`);
      throw e;
    }
  }
  const work = mkdtempSync(join(tmpdir(), 'roster-figure-'));
  try {
    const r = renderFigure(ctx, json, figureName(path), work);
    return [`通った: ${path}（縮める割合 ${r.scale.toFixed(2)}${draftPath === undefined ? '' : '・意味は下書きと同じ'}）`];
  }
  catch (e) {
    if (e instanceof DrawFailed) throw new TpmError([`落ちた: ${path}`, ...diagnosticLines(e.diagnostics, target)].join('\n'));
    if (e instanceof TpmError) throw new TpmError(`落ちた: ${path}\n- ${e.message}\n  直し方: 無し（書き手が直す）`);
    throw e;
  }
  finally {
    rmSync(work, { recursive: true, force: true });
  }
}

/** 書き手の file の置く用の file（名の拡張子の前に .out を足した物。plan.html → plan.out.html）。 */
export function outOf(src: string): string {
  const name = basename(src);
  const dot = name.lastIndexOf('.');
  return join(dirname(src), dot > 0 ? `${name.slice(0, dot)}.out${name.slice(dot)}` : `${name}.out`);
}

/** roster figure embed のオプション。 */
export interface FigureEmbedOptions {
  /** 図を埋めた物を書く file（置く用）。 */
  out: string
  /** 名指した図（JSON の path）。ほかの図が描けなくても、この図が埋まれば通る（ほかの図の訳は並べる）。 */
  figure?: string
}

/** 図の JSON の印（symlink を解いた path の hash の頭 12 字）。置く用の file の図の根に書き、shot が図を名指すのに使う（path そのものは書かない。置くページに roster を動かす環境の path を載せないため）。 */
export function figureId(jsonPath: string): string {
  const path = existsSync(jsonPath) ? realpathSync(jsonPath) : resolve(jsonPath);
  return createHash('sha256').update(path).digest('hex').slice(0, 12);
}

/**
 * roster figure embed: 書き手の file の目印ごとに図を描いて整え、埋めた物を置く用の file に出す（書き手の file は変えない）。
 * 描けない図があっても、ほかの図は埋めて書き、描けない図の目印は残して、図ごとの訳を並べる。--figure が無ければ、描けない図があれば止まる。
 * --figure があれば、その図が描けない時だけ止まり、ほかの図だけが描けない時は通る（置く用の file にその図が欠けていることを書く）。
 * 埋めた図の根には、JSON の印（data-src。figureId）を書く（shot が図を名指すため）。
 */
export function figureEmbed(ctx: Context, file: string, options: FigureEmbedOptions): string[] {
  const src = resolve(file);
  const out = resolve(options.out);
  if (out === src) throw new TpmError('--out に書き手の file と同じ path は書けません（書き手の file には目印だけを残す）');
  if (!existsSync(src)) throw new TpmError(`file がありません: ${src}`);
  if (out !== outOf(src)) throw new TpmError(`--out は ${outOf(src)}（書き手の file の名の拡張子の前に .out を足した物）だけを書けます`);
  const text = readFileSync(src, 'utf8');
  const marks = [...text.matchAll(MARKER)];
  if (marks.length === 0) throw new TpmError(`${file} に図の目印（<!-- figure: <JSON の path> -->）がありません`);
  const pathOf = (ref: string): string => resolve(isAbsolute(ref) ? ref : join(dirname(src), ref));
  const seen = new Set<string>();
  for (const m of marks) {
    const ref = m[1] ?? '';
    if (seen.has(pathOf(ref))) throw new TpmError(`同じ図の目印が 2 つあります: ${ref}（1 つの図は 1 か所に置く。2 か所に要るなら JSON を写して別の名にする）`);
    seen.add(pathOf(ref));
  }
  const target = options.figure === undefined ? undefined : figurePair(options.figure).id;
  if (target !== undefined && ![...seen].some(p => figurePair(p).id === target)) throw new TpmError(`${file} に、--figure の図の目印がありません: ${options.figure}`);
  const work = mkdtempSync(join(tmpdir(), 'roster-figure-'));
  const lines: string[] = [];
  const failed: { path: string, line: string }[] = [];
  const done = new Map<string, string>();
  try {
    const used = new Set<string>();
    for (const m of marks) {
      const ref = m[1] ?? '';
      const jsonPath = pathOf(ref);
      const isDraft = jsonPath.endsWith('.draft');
      const name = uniqueName(figureName(isDraft ? jsonOfDraft(jsonPath) : jsonPath), used);
      try {
        // 目印が下書き（*.draft）なら、下書きが無い・JSON が無い・意味が違う、のどれでも埋めない（t-p9s6）。
        const json = isDraft ? readCheckedJson(jsonPath).json : readFigureJson(jsonPath, ref);
        const r = renderFigure(ctx, json, name, work);
        const { id } = figurePair(jsonPath);
        const svg = r.svg.replace('data-fig="archify"', `data-fig="archify" data-kind="${json.diagram_type ?? ''}"${json.meta?.drafted === true ? ' data-drafted=""' : ''} data-src="${id}"`);
        // 下書きが在れば、図のすぐ後ろに残す（レビュー用の写しが、SVG の代わりにこれを出す）。大きさの行は SVG だけで数える。
        done.set(jsonPath, isDraft ? `${svg}${sourceBlock(id, readFileSync(jsonPath, 'utf8'))}` : svg);
        lines.push(`図 ${name}（${ref}）: ${Buffer.byteLength(svg)} byte・縮める割合 ${r.scale.toFixed(2)}・${r.rounds} 回で決まった`, ...r.moved.map(m => `  ずらした: ${m}`));
      }
      catch (e) {
        if (!(e instanceof TpmError)) throw e;
        failed.push({ path: jsonPath, line: `図 ${name}（${ref}）を埋められません: ${e.message}` });
      }
    }
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, text.replace(MARKER, (m: string, ref: string) => done.get(pathOf(ref)) ?? m));
  }
  finally {
    rmSync(work, { recursive: true, force: true });
  }
  const wrote = `書いた: ${out}（図 ${marks.length} つのうち ${done.size} つを埋めた）`;
  if (target === undefined) {
    if (failed.length > 0) throw new TpmError([...lines, ...failed.map(f => f.line), `${wrote}。埋められなかった図の目印は残した。JSON を直してから打ち直す`].join('\n'));
    return [...lines, wrote];
  }
  const mine = failed.find(f => figurePair(f.path).id === target);
  const others = failed.filter(f => figurePair(f.path).id !== target).map(f => `ほかの図: ${f.line}（置く用の file には、この図が欠けている。置く前に直す）`);
  if (mine !== undefined) throw new TpmError([mine.line, ...others, wrote].join('\n'));
  return [...lines.filter(l => !l.includes('を埋められません')), ...others, wrote];
}

/**
 * 図の元の file 全て（下書きの図は *.draft と *.json、ほかは JSON）の hash（sha256 の 16 進）。file の名の順に並べ、「名・改行・中身・改行」をつないだ物から取る。
 * docs-site/scripts/check-refs.mjs も同じ作り方で SVG の注と比べる（片方を変えたら、もう片方と試験の見本も揃える）。
 */
export function figureSourceHash(paths: readonly string[]): { names: string[], hash: string } {
  const files = paths.map(p => ({ name: basename(p), text: readFileSync(p, 'utf8') })).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const h = createHash('sha256');
  for (const f of files) h.update(`${f.name}\n${f.text}\n`);
  return { names: files.map(f => f.name), hash: h.digest('hex') };
}

/** roster figure svg のオプション。 */
export interface FigureSvgOptions {
  /** 整えた SVG を書く file（*.svg）。 */
  out: string
}

/**
 * roster figure svg: 図 1 つ（下書きか JSON）を embed と同じ形で描いて整え、SVG の file 1 つに書く（docs-site の図のため。site は build でこの SVG を埋める）。
 * 下書きの図は、JSON の意味が下書きと違えば描かずに止まる。SVG の頭の注に、元の file の名と hash を書く（check-refs.mjs が描き直し忘れを見る）。
 */
export function figureSvg(ctx: Context, file: string, options: FigureSvgOptions): string[] {
  const out = resolve(options.out);
  if (!out.endsWith('.svg')) throw new TpmError(`--out は .svg の file にしてください: ${options.out}`);
  const pair = figurePair(file);
  const json = pair.draft === undefined ? readFigureJson(pair.json, pair.json) : readCheckedJson(pair.draft).json;
  const sources = figureSourceHash(pair.draft === undefined ? [pair.json] : [pair.draft, pair.json]);
  const name = figureName(basename(out).replace(/\.svg$/, '.json'));
  const work = mkdtempSync(join(tmpdir(), 'roster-figure-'));
  try {
    const r = renderFigure(ctx, json, name, work);
    const svg = r.svg.replace(/<svg\b[^>]*>/, root => `${root}<!-- 元: ${sources.names.join(' ')} sha256:${sources.hash} -->`);
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, `${svg}\n`);
    return [...r.moved.map(m => `ずらした: ${m}`), `書いた: ${out}（${Buffer.byteLength(svg)} byte・縮める割合 ${r.scale.toFixed(2)}・元 ${sources.names.join(' ')}）`];
  }
  finally {
    rmSync(work, { recursive: true, force: true });
  }
}

/** roster figure shot のオプション。 */
export interface FigureShotOptions {
  /** png を書く folder（無ければ一時の folder を作る）。 */
  dir?: string
  /** 名指した図（JSON の path）。この図だけを検査して撮る。 */
  figure?: string
}

/** 文書の style（色の変数）を、明るい画面か暗い画面に決めた形にする。 */
function themed(style: string, theme: 'light' | 'dark'): string {
  return style.replace(/@media\s*\(\s*prefers-color-scheme\s*:\s*dark\s*\)/g, theme === 'dark' ? '@media all' : '@media (max-width:1px)');
}

/**
 * roster figure shot: 置く用の file の、Archify で描いた図ごとに、寸法の検査をし、明るい・暗いの png（2 倍の細かさ）を撮る。
 * --figure があれば、その図だけ。寸法の検査で傷があれば、png を撮った上で止まる（終了コード 1）。助言（帯の枠線との傷。check.ts の ADVICE_KINDS）は並べるが止めない。
 * png は figure-fix の skill（Haiku）が画像の検査に使う。
 */
export function figureShot(ctx: Context, file: string, options: FigureShotOptions = {}): string[] {
  const path = resolve(file);
  if (!existsSync(path)) throw new TpmError(`file がありません: ${path}`);
  const text = readFileSync(path, 'utf8');
  // 文書の色の変数は、最初の図より前の <style>（図の中の style は図ごとの物なので使わない）。
  const style = /<style>([\s\S]*?)<\/style>/.exec(text.slice(0, Math.max(0, text.search(/<svg\b/))))?.[1] ?? DEFAULT_STYLE;
  const all = [...text.matchAll(/<svg\b[^>]*data-fig="archify"[\s\S]*?<\/svg>/g)].map(m => m[0]);
  if (all.length === 0) throw new TpmError(`${file} に Archify で描いた図（data-fig="archify" の svg）がありません。先に roster figure embed を打つ`);
  const srcOf = (svg: string): string => /\bdata-src="([^"]*)"/.exec(/<svg\b[^>]*>/.exec(svg)?.[0] ?? '')?.[1] ?? '';
  const target = options.figure === undefined ? undefined : figurePair(options.figure).id;
  const svgs = target === undefined ? all : all.filter(svg => srcOf(svg) === target);
  if (svgs.length === 0) throw new TpmError(`${file} に、--figure の図がありません（roster figure embed で埋められていない）: ${options.figure ?? ''}`);
  // Chrome の選びも roster chrome と同じ（$ROSTER_CHROME の .app も中の実行の file に読む。review-3 の指摘 10）。
  const chrome = resolveChrome(undefined, ctx.env);
  const dir = options.dir === undefined ? mkdtempSync(join(tmpdir(), 'roster-figure-shot-')) : resolve(options.dir);
  mkdirSync(dir, { recursive: true });
  const lines: string[] = [];
  let flawed = 0;
  const shotNames = new Set<string>();
  for (const svg of svgs) {
    const name = uniqueName(/\bclass="([^"]+)"/.exec(svg)?.[1] ?? 'fig', shotNames);
    const label = options.figure === undefined ? name : `${name}（${options.figure}）`;
    const box = viewBoxOf(svg);
    const vb = box.length === 4 ? box : [0, 0, PAGE_WIDTH, 280];
    const shown = Math.min(PAGE_WIDTH, vb[2] ?? PAGE_WIDTH);
    const height = Math.ceil(shown * (vb[3] ?? 280) / (vb[2] ?? PAGE_WIDTH)) + 16;
    const page = (theme: 'light' | 'dark', script = ''): string => `<!doctype html><html lang="ja"><head><meta charset="utf-8"><style>${themed(style, theme)}body{margin:0;padding:8px;width:${PAGE_WIDTH}px}</style></head><body>${svg}${script === '' ? '' : `<script>${script}</script>`}</body></html>`;
    // 旗の組みは roster chrome と同じ（keychain を読ませない旗・headless・profile。src/chrome.ts）。
    const base = chromeArgs({ args: ['--disable-gpu', '--hide-scrollbars'], profile: join(dir, '.chrome') });
    // 寸法の検査（明るい画面で。色は寸法に効かない）。
    const checkHtml = join(dir, `${name}.check.html`);
    writeFileSync(checkHtml, page('light', CHECK_SCRIPT));
    const dumped = ctx.exec(chrome, [...base, `--window-size=${PAGE_WIDTH + 16},${height}`, '--virtual-time-budget=2000', '--dump-dom', pathToFileURL(checkHtml).href]);
    const found = readFlaws(dumped.stdout);
    if (found === undefined) throw new TpmError(`図 ${label} の寸法の検査を読めません（Chrome: ${chrome}。在り処が違えば $ROSTER_CHROME に書く）: ${dumped.stderr.trim().split('\n')[0] ?? ''}`);
    // 助言（帯の枠線との傷）は数えて並べるが、止めない（t-69tc）。
    const flaws = found.filter(f => !isAdvice(f));
    const advice = found.filter(isAdvice);
    flawed += flaws.length;
    lines.push(`図 ${label}: 寸法の検査 ${flaws.length} 件${advice.length === 0 ? '' : `・助言 ${advice.length} 件`}`, ...[...flaws, ...advice].map(f => `  - ${flawLine(f)}`));
    for (const theme of ['light', 'dark'] as const) {
      const html = join(dir, `${name}.${theme}.html`);
      const png = join(dir, `${name}.${theme}.png`);
      writeFileSync(html, page(theme));
      const r = ctx.exec(chrome, [...base, '--force-device-scale-factor=2', `--window-size=${PAGE_WIDTH + 16},${height}`, `--screenshot=${png}`, pathToFileURL(html).href]);
      if (!existsSync(png)) throw new TpmError(`図 ${label} の ${theme} の png を撮れません: ${r.stderr.trim().split('\n')[0] ?? ''}`);
      lines.push(`  ${theme}: ${png}`);
    }
  }
  if (flawed > 0) throw new TpmError([...lines, `寸法の検査で ${flawed} 件の傷があります。図の元（字を短くする・位置を替える・描く物を減らす）を直して、roster figure embed から打ち直してください`].join('\n'));
  return lines;
}

/** roster figure draft: 下書き（*.draft）を読み、隣の同じ名の *.json に、その種類の JSON を書く（書く先は選べない。t-p9s6）。 */
export function figureDraft(_ctx: Context, file: string): string[] {
  const path = resolve(file);
  if (!path.endsWith('.draft')) throw new TpmError(`下書きの file の名は .draft で終える: ${path}`);
  const draft = readDraft(path);
  const out = jsonOfDraft(path);
  writeFileSync(out, `${JSON.stringify(draft.json, null, 2)}\n`);
  return [`書いた: ${out}（${draft.summary}）`];
}

/** Archify の診断: 図が画面 1 枚に入らない。 */
const TALL_CODE = 'viewer/viewport-overflow';

/** 落ちた訳が、縦に長くて画面 1 枚に入らないことだけか。文書では傷でなく、流れ図のほかは位置の直しで低くもできないので、数えない（幅は embed が見る）。 */
function onlyTall(json: FigureJson, diagnostics: readonly Diagnostic[] = []): boolean {
  const errors = diagnostics.filter(d => d.severity !== 'warning');
  return json.diagram_type !== 'workflow' && errors.length > 0 && errors.every(d => d.code === TALL_CODE);
}

/** Archify の visual-check の答え（--summary）のうち、読む所。 */
interface VisualReply {
  status?: string
  checks?: Record<string, string>
  diagnostics?: Diagnostic[]
  error?: string
  evidence?: { screenshots?: { path?: string, width?: number, theme?: string }[] }
}

/** roster figure check のオプション。 */
export interface FigureCheckOptions {
  /** 直しの回（0 から）。回ごとに別の folder で流す（Archify の決まり: 変えた図は新しい folder）。 */
  round?: string
}

/**
 * roster figure check: 図 1 つを、使い捨ての folder（$TMPDIR の下）で Archify の finalize と visual-check に通し、測りの結果と、
 * 見る写し（1440×900 の明るい・暗い png）の path を出す。下書き（*.draft）を名指せば、意味が下書きと同じかも見る。
 * finalize が落ちた・測りが落ちた・Chrome が無い時は止まる（exit 1）。HTML は消し、png は返りの path で読めるよう残す。
 */
export function figureCheck(ctx: Context, file: string, options: FigureCheckOptions = {}): string[] {
  const pair = figurePair(file);
  const round = Number(options.round ?? '0');
  if (!Number.isInteger(round) || round < 0) throw new TpmError(`--round は 0 からの整数: ${options.round ?? ''}`);
  const json = pair.draft !== undefined ? readCheckedJson(pair.draft).json : readFigureJson(pair.json, pair.json);
  const dir = join(tmpdir(), `roster-figure-check-${pair.id}`, `round-${String(round)}`);
  rmSync(dir, { recursive: true, force: true }); // この命令が作った回の folder（同じ回を流し直す時は作り直す）。
  mkdirSync(dir, { recursive: true });
  const input = join(dir, 'fig.json');
  const html = join(dir, 'fig.html');
  try {
    // embed と同じ縮める割合で箱の幅と高さを決めてから写す（文書に埋める図と同じ形を見せる。review-6 の指摘 3）。
    let drawn: { scale: number, fitted: FigureJson };
    try {
      // 割合を決める作業の file は、visual-check の証の folder と分ける（review-9 の提案）。
      const draw = join(dir, 'draw');
      mkdirSync(draw, { recursive: true });
      drawn = renderFigure(ctx, json, 'fig', draw);
    }
    catch (e) {
      if (e instanceof DrawFailed) throw new TpmError(['Archify で描けません（先に roster figure validate を通す）:', ...diagnosticLines(e.diagnostics)].join('\n'));
      throw e;
    }
    writeFileSync(input, JSON.stringify(drawn.fitted, null, 2));
    const fin = runArchify(ctx, ['finalize', json.diagram_type ?? '', input, html, '--quality', 'standard', '--out-dir', dir, '--json']);
    let finReply: { status?: string, diagnostics?: Diagnostic[] };
    try {
      finReply = JSON.parse(fin.stdout) as { status?: string, diagnostics?: Diagnostic[] };
    }
    catch {
      throw new TpmError(`Archify の finalize の答えを読めません（終了コード ${fin.status}）: ${(fin.stderr || fin.stdout).trim().split('\n')[0] ?? ''}`);
    }
    if (finReply.status !== 'pass' && !onlyTall(json, finReply.diagnostics)) throw new TpmError(['Archify の finalize が落ちました（先に roster figure validate を通す）:', ...diagnosticLines(finReply.diagnostics ?? [])].join('\n'));
    const vc = runArchify(ctx, ['visual-check', html, '--out-dir', dir, '--summary', '--require-provenance']);
    let reply: VisualReply;
    try {
      reply = JSON.parse(vc.stdout) as VisualReply;
    }
    catch {
      throw new TpmError(`Archify の visual-check の答えを読めません（終了コード ${vc.status}）: ${(vc.stderr || vc.stdout).trim().split('\n')[0] ?? ''}`);
    }
    if (reply.status === 'skipped') throw new TpmError(`visual-check を流せません（Chrome が無いなど）: ${reply.error ?? ''}（Chrome の在り処が違えば $ROSTER_CHROME に書く）`);
    const shots = (reply.evidence?.screenshots ?? []).filter(s => s.width === 1440);
    const tall = reply.status !== 'pass' && onlyTall(json, reply.diagnostics);
    const lines = [
      `visual-check（回 ${String(round)}・縮める割合 ${drawn.scale.toFixed(2)}）: ${tall ? 'pass。縦に長く画面 1 枚に入らないのは、文書では傷に数えない' : reply.status ?? '?'}（${Object.entries(reply.checks ?? {}).map(([k, v]) => `${k} ${v}`).join('・')}）`,
      ...(reply.diagnostics ?? []).filter(d => !tall || d.code !== TALL_CODE).map(d => `- ${d.code ?? ''}: ${(d.message ?? '').split('\n')[0] ?? ''}`),
      ...shots.map(s => `  ${s.theme === 'dark' ? '暗い' : '明るい'}: ${s.path ?? ''}`),
    ];
    if (reply.status !== 'pass' && !tall) throw new TpmError([...lines, '測りが落ちました（はみ出し・小さい字など）。位置を直すか、下書きの字を短くする'].join('\n'));
    return lines;
  }
  finally {
    rmSync(html, { force: true });
  }
}

/** roster figure nudge のオプション。 */
export interface FigureNudgeOptions {
  /** 書く欄と値（`/edges/3/labelDy=20`。値は JSON の形）。 */
  set?: string[]
  /** 消す欄（`/edges/3/fromSide`。前に無かった欄を、直しの後に戻す時。review-10 の指摘 1）。 */
  unset?: string[]
  /** 箱と線の番号の表を出す。 */
  list?: boolean
}

/** 位置の欄の値が Archify の schema（v3.3.2 の workflow。list が connections なら architecture）に合うか。合わなければ訳。 */
export function placementValueError(field: string, value: unknown, list = 'edges'): string | undefined {
  const x = typeof value === 'number' && Number.isFinite(value) ? value : Number.NaN;
  const num = !Number.isNaN(x);
  const point = (v: unknown): boolean => Array.isArray(v) && v.length === 2 && v.every(x => typeof x === 'number' && Number.isFinite(x));
  const sides = ['left', 'right', 'top', 'bottom'];
  const routes = list === 'connections' ? ['auto', 'straight', 'orthogonal-h', 'orthogonal-v'] : ['auto', 'straight', 'drop', 'outside-right', 'return-left', 'bottom-channel', 'up-channel'];
  switch (field) {
    case 'col': return Number.isInteger(x) && x >= 0 && x <= 5 ? undefined : '0 から 5 の整数';
    case 'labelSegment': return Number.isInteger(x) && x >= 0 ? undefined : '0 からの整数';
    case 'bias': return num && x >= 0 && x <= 1 ? undefined : '0 から 1 の数';
    case 'fromSide':
    case 'toSide': return sides.includes(value as string) ? undefined : `${sides.join('・')} のどれか（"left" のように "" で囲む）`;
    case 'route': return routes.includes(value as string) ? undefined : `${routes.join('・')} のどれか（"" で囲む）`;
    case 'labelAt': return point(value) ? undefined : '点 [x,y]';
    case 'via': return Array.isArray(value) && value.length > 0 && value.every(point) ? undefined : '点の並び [[x,y],…]';
    default: return num ? undefined : '数';
  }
}

/** 箱と線の番号・名・今の位置の欄の表。動かせない箱は、名だけを出す。 */
function placementList(placement: Drafted['placement'], itemsOf: (list: string) => Record<string, unknown>[]): string[] {
  const [boxes, links] = Object.hasOwn(placement, 'connections') ? ['components', 'connections'] : ['nodes', 'edges'];
  const labelOf = (id: unknown): string => String(itemsOf(boxes).find(n => n.id === id)?.label ?? id);
  return [
    ...(boxes === 'nodes'
      ? ['箱（/nodes/<番号>）:', ...itemsOf(boxes).map((n, i) => `  ${String(i)}: ${String(n.label)}（帯 ${String(n.lane)}・列 ${String(n.col)}${n.yOffset === undefined ? '' : `・yOffset ${JSON.stringify(n.yOffset)}`}）`)]
      : ['箱（動かせない。場所は下書きの順で決まる）:', ...itemsOf(boxes).map(n => `  ${String(n.label)}`)]),
    `線（/${links}/<番号>）:`,
    ...itemsOf(links).map((e, i) => `  ${String(i)}: ${labelOf(e.from)} -> ${labelOf(e.to)}${e.label === undefined ? '' : `「${typeof e.label === 'string' ? e.label : JSON.stringify(e.label)}」`}${(placement[links] ?? []).filter(f => e[f] !== undefined).map(f => `・${f} ${JSON.stringify(e[f])}`).join('')}`),
  ];
}

/**
 * roster figure nudge: 下書きから作った JSON の位置の欄（流れ図は箱と線、置き場所は線）だけを書き替え、前と後の値を出す（t-p9s6）。
 * 意味の欄・知らない欄・知らない番号・schema の外の値・下書きで \@ の列を決めた箱の列・下書きの無い JSON は断り、JSON を変えない。
 * --list は、箱と線の番号・名・線の端と字の表を出す（写しの字から番号を引くため）。
 */
export function figureNudge(_ctx: Context, file: string, options: FigureNudgeOptions): string[] {
  const pair = figurePair(file);
  const draftPath = pair.draft ?? resolve(file).replace(/\.json$/i, '.draft');
  if (pair.draft === undefined || !existsSync(draftPath)) throw new TpmError(`下書き（${draftPath}）がありません。nudge は、下書きから roster figure draft で作った JSON だけを書く`);
  const { json, draft } = readCheckedJson(draftPath);
  if (Object.values(draft.placement).every(fields => fields.length === 0)) throw new TpmError('この種類に位置の欄は無い（場所は、下書きから命令が決める。傷は、書き手が下書きを直す）');
  const j = json as Record<string, unknown>;
  const itemsOf = (list: string): Record<string, unknown>[] => (j[list] ?? []) as Record<string, unknown>[];
  if (options.list === true || [...(options.set ?? []), ...(options.unset ?? [])].length === 0) return placementList(draft.placement, itemsOf);
  const fixed = draft.fixed;
  const changes: { item: Record<string, unknown>, field: string, value: unknown, line: string }[] = [];
  for (const path of options.unset ?? []) {
    if (changes.some(c => c.line.startsWith(`${path}: `))) throw new TpmError(`同じ欄を 2 度名指しています: ${path}（1 回の nudge で 1 度だけ）`);
    const at = placementPath(path, draft.placement);
    if (at === undefined) throw new TpmError(`位置の欄ではありません（図の意味を変える欄か、知らない欄）: ${path}`);
    if (at.list === 'nodes' && at.field === 'col') throw new TpmError(`箱の列（${path}）は消せません（--set で列を書く）`);
    const item = itemsOf(at.list)[at.index];
    if (item === undefined) throw new TpmError(`${itemName(at.list)}の番号 ${String(at.index)} がありません（--list で見る）`);
    changes.push({ item, field: at.field, value: undefined, line: `${path}: ${item[at.field] === undefined ? '（無し）' : JSON.stringify(item[at.field])} → （無し）` });
  }
  for (const spec of options.set ?? []) {
    const eq = spec.indexOf('=');
    if (eq < 0) throw new TpmError(`--set は <path>=<JSON の値>（例 /edges/3/labelDy=20）: ${spec}`);
    const path = spec.slice(0, eq);
    if (changes.some(c => c.line.startsWith(`${path}: `))) throw new TpmError(`同じ欄を 2 度名指しています: ${path}（1 回の nudge で 1 度だけ）`);
    const at = placementPath(path, draft.placement);
    if (at === undefined) throw new TpmError(`位置の欄ではありません（図の意味を変える欄か、知らない欄）: ${path}。書ける欄: ${Object.entries(draft.placement).map(([list, fields]) => `${itemName(list)} ${fields.join('・')}`).join('／')}`);
    const item = itemsOf(at.list)[at.index];
    if (item === undefined) throw new TpmError(`${itemName(at.list)}の番号 ${String(at.index)} がありません（--list で見る）`);
    if (at.list === 'nodes' && at.field === 'col' && fixed.has(String(item.id))) throw new TpmError(`箱「${String(item.label)}」の列は下書きで @ で決めてある（前と後で揃えた列）ので動かせません`);
    let value: unknown;
    try {
      value = JSON.parse(spec.slice(eq + 1));
    }
    catch {
      throw new TpmError(`値が JSON の形ではありません: ${spec.slice(eq + 1)}（字は "bottom-channel" のように "" で囲む）`);
    }
    const why = placementValueError(at.field, value, at.list);
    if (why !== undefined) throw new TpmError(`${path} の値 ${JSON.stringify(value)} は ${why}`);
    changes.push({ item, field: at.field, value, line: `${path}: ${item[at.field] === undefined ? '（無し）' : JSON.stringify(item[at.field])} → ${JSON.stringify(value)}` });
  }
  for (const c of changes) {
    if (c.value === undefined) delete c.item[c.field];
    else c.item[c.field] = c.value;
  }
  const jsonPath = jsonOfDraft(draftPath);
  writeFileSync(jsonPath, `${JSON.stringify(json, null, 2)}\n`);
  return [...changes.map(c => c.line), `書いた: ${jsonPath}`];
}
