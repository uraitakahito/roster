// 頼む命令（roster ask devops --heavy … --run "<流す命令の字>"）が、流す命令の字から、種と「軽い割り当てで流せる形か」を読む（AI-130 の段 11）。
// 読み方は roster heavy run と同じ関数（字を語に分ける rawCommands・頭の代入の splitAssigns・種の readRun・軽い形の lightShape）なので、
// 頼む時と流す時で読みが割れない（頼みが「軽い」と入ったのに、流す時に 76 で断られる、が起きない）。
// 撮りの命令（roster chrome run・shot）は heavy run の型に無いので、流す時の roster chrome の判じに合わせて、ここで直に読む（local-102）。
import { LIGHT_KINDS, type PERMIT_KINDS } from './heavy.ts';
import { readRun } from './heavy-kind.ts';
import { type LightFs, lightShape } from './heavy-light.ts';
import { rawCommands } from './shell.ts';

/** 流す命令の字の読み。light は軽い割り当てで流せる形か、kind は種（読めた時）、problem は軽い形でない訳。 */
export interface AskShape { light: boolean, kind?: (typeof PERMIT_KINDS)[number], problem?: string }

/** 語の名（path の最後の節）。 */
const nameOf = (word: string | undefined): string => (word ?? '').split('/').at(-1) ?? '';

/** 頭の `roster heavy run --`（流す時の包み）を外す。 */
function unwrap(words: string[]): string[] {
  const at = words.indexOf('--');
  const head = words.slice(0, at < 0 ? 0 : at);
  const name = (head[0] ?? '').split('/').at(-1);
  return name === 'roster' && head[1] === 'heavy' && head[2] === 'run' && head.length === 3 ? words.slice(at + 1) : words;
}

/**
 * 流す命令の字を読む。splitAssigns は頭の代入（NAME=値）を分ける関数（heavy-run.ts の物。向きの輪を避けて引数で受ける）、
 * env は今の env、cwd は打った folder。命令が 1 つでない（`&&`・`;`・pipe でつないだ）字は、軽い形でない。
 */
export function askShape(run: string, deps: { cwd: string, env: NodeJS.ProcessEnv, fs: (env: NodeJS.ProcessEnv) => LightFs, splitAssigns: (words: string[]) => { assigns: Record<string, string>, argv: string[] } }): AskShape {
  const commands = rawCommands(run);
  const [first] = commands;
  if (first === undefined || commands.length !== 1) return { light: false, problem: '--run の字が、命令 1 つでない（つないだ命令は、1 つずつ流す）' };
  // 頭の代入は、roster heavy run の前（CARGO_TARGET_DIR=… roster heavy run -- cargo test）にも、包みの後ろにも書ける。どちらも子の env に移して読む。
  const outer = deps.splitAssigns(first);
  const inner = deps.splitAssigns(unwrap(outer.argv));
  const argv = inner.argv;
  if (argv.length === 0) return { light: false, problem: '--run の字に、流す命令が無い' };
  // 撮り（roster chrome run・shot）は、撮りの軽い割り当て（種 shot）で流せる形（1 回の長さ・Chrome 1 つ・load は roster chrome が見る）。
  // start は裏で Chrome が動き続けるので、軽い割り当ての内では roster chrome が断る（軽い形でない。local-102）。
  if (nameOf(argv[0]) === 'roster' && argv[1] === 'chrome') {
    if (argv[2] === 'run' || argv[2] === 'shot') return { light: true, kind: 'shot' };
    return { light: false, problem: argv[2] === 'start' ? 'roster chrome start は裏で Chrome が動き続けるので、軽い割り当ての内では起こせない（待ってから撮るなら roster chrome shot）' : '--run の字が、撮りの命令（roster chrome run・shot）でない' };
  }
  const shape = readRun(argv, [], deps.cwd);
  const kind = shape.kind;
  if (kind === undefined) return { light: false, problem: '--run の字が、重い命令の型（cargo・vitest・playwright など）に当たらない' };
  if (!shape.simple) return { light: false, kind, problem: 'sh -c の中に命令を 2 つ以上つないでいる' };
  if (!(LIGHT_KINDS as readonly string[]).includes(kind)) return { light: false, kind, problem: `種 ${kind} は、軽い割り当ての種（${LIGHT_KINDS.join('・')}）でない` };
  const env = { ...deps.env, ...outer.assigns, ...inner.assigns };
  const light = lightShape(kind, shape.words, env, deps.cwd, deps.fs(env), shape.words !== argv);
  return light.problem === undefined ? { light: true, kind } : { light: false, kind, problem: light.problem };
}
