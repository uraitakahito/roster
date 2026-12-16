// 取り消された回の材料（AI-91）。公開の repo から 2026-12-17 に引いた本物の応答の形で、読む欄だけを残し、repo を o/r に替えてある（人の名は書き替えた）。「混ぜた物」と書いた回は、その形を組み合わせて作った。
import type { ExecResult } from '../src/exec.ts';

interface Job {
  id: number
  name: string
  conclusion: string
  /** 無ければ、runner が付いていない（GitHub は、空の字か null を返す）。 */
  runner?: string
  steps?: number
  /** annotation の字。書かなければ、読んだら試験を落とす（読まなくてよい job を読んだ）。 */
  notes?: string[]
}

const CANCELED = 'The operation was canceled.';
const replacedBy = (group: string): string => `Canceling since a higher priority waiting request for ${group} exists`;

export const RUNS = {
  /** 上限で切れた（vitejs/vite 37418649670。runner は付いたが、step は 0 で返る）。 */
  timeout: [
    { id: 101, name: 'Build&Test: node-24, windows-latest', conclusion: 'cancelled', runner: 'GitHub Actions 1000468704', steps: 0, notes: ['The job has exceeded the maximum execution time of 20m0s'] },
    { id: 102, name: 'Lint: node-24, ubuntu-latest', conclusion: 'success', runner: 'GitHub Actions 1000468705', steps: 12 },
  ],
  /** 上限で切れた job と、落ちた門番の job（rust-lang/mdBook 32234594810。それでも回の結びは cancelled）。 */
  timeoutAndFailure: [
    { id: 111, name: 'aarch64-cross-builds', conclusion: 'cancelled', runner: 'GitHub Actions 1', steps: 14, notes: ['The job has exceeded the maximum execution time of 6h0m0s', CANCELED] },
    { id: 112, name: 'Success gate', conclusion: 'failure', runner: 'GitHub Actions 2', steps: 3 },
  ],
  /** 動いている間に、後の回に替わった（withastro/astro 49814655617 の字）。 */
  replaced: [
    { id: 121, name: 'Build', conclusion: 'cancelled', runner: 'GitHub Actions 1', steps: 9, notes: [replacedBy('CI-refs/heads/main'), CANCELED] },
    { id: 122, name: 'Test', conclusion: 'cancelled' },
    { id: 123, name: 'Changes', conclusion: 'success', runner: 'GitHub Actions 2', steps: 5 },
  ],
  /** 始まる前に、後の回に替わった（facebook/docusaurus 49544117749 の docs の公開。連れの job の annotation は空）。 */
  replacedBeforeStart: [
    { id: 131, name: 'deploy', conclusion: 'cancelled', notes: [] },
    { id: 132, name: 'build', conclusion: 'cancelled', runner: '', notes: [replacedBy('pages build and deployment @ gh-pages')] },
    { id: 133, name: 'report-build-status', conclusion: 'cancelled' },
  ],
  /** 固まった回を人が止めた（hexascope 49842490880 の 1 回目の形。runner が付いて動いていた。AI-91 の元の回）。 */
  stoppedWhileRunning: [
    { id: 145, name: 'test', conclusion: 'cancelled', runner: 'GitHub Actions 8', steps: 13, notes: ['The run was canceled by @someone.'] },
    { id: 146, name: 'lint', conclusion: 'success', runner: 'GitHub Actions 9', steps: 6 },
  ],
  /** 始まる前に人が止めた（browserhive 46117071438）。 */
  stopped: [{ id: 141, name: 'e2e', conclusion: 'cancelled', runner: '', notes: ['The run was canceled by @someone.'] }],
  /** runner が付かなかった（本物の回の結びは failure だが、cancelled で返っても同じに扱う）。 */
  stranded: [
    { id: 151, name: 'check-cli', conclusion: 'cancelled', runner: '', notes: ['The job was not acquired by Runner of type hosted even after multiple attempts'] },
    { id: 152, name: 'push', conclusion: 'skipped' },
  ],
  /** 動いた job が取り消されたが、annotation が無い（actions/runner 45222893730）。 */
  unexplained: [{ id: 161, name: 'build', conclusion: 'cancelled', runner: 'GitHub Actions 3', steps: 10, notes: [] }],
  /** 1 つが上限で切れ、残りが後の回に替わった（混ぜた物）。 */
  timeoutThenReplaced: [
    { id: 171, name: 'Build', conclusion: 'cancelled', runner: 'GitHub Actions 4', steps: 9, notes: [replacedBy('CI-refs/heads/main'), CANCELED] },
    { id: 172, name: 'e2e', conclusion: 'cancelled', runner: 'GitHub Actions 5', steps: 7, notes: ['The job has exceeded the maximum execution time of 30m0s', CANCELED] },
  ],
  /** 後の回に替わった job と、訳の分からない動いた job（混ぜた物）。 */
  replacedAndUnexplained: [
    { id: 181, name: 'Build', conclusion: 'cancelled', runner: 'GitHub Actions 6', steps: 9, notes: [replacedBy('CI-refs/heads/main'), CANCELED] },
    { id: 182, name: 'e2e', conclusion: 'cancelled', runner: 'GitHub Actions 7', steps: 7, notes: [CANCELED] },
  ],
  /** 1 つは runner が付かず、1 つは人が止めた（混ぜた物）。 */
  strandedAndStopped: [
    { id: 191, name: 'macos', conclusion: 'cancelled', runner: '', notes: ['The job was not acquired by Runner of type hosted even after multiple attempts'] },
    { id: 192, name: 'linux', conclusion: 'cancelled', runner: '', notes: ['The run was canceled by @someone.'] },
  ],
  /** job が 1 つも作られる前に取り消された。 */
  noJobs: [],
} satisfies Record<string, Job[]>;

export type RunName = keyof typeof RUNS;
const NAMES = Object.keys(RUNS) as RunName[];

/** 回の id と URL（どの回も別の id）。 */
export const runId = (name: RunName): number => 9000 + NAMES.indexOf(name);
export const runUrl = (name: RunName): string => `https://github.com/o/r/actions/runs/${runId(name)}`;
export const jobUrl = (name: RunName, job: number): string => `${runUrl(name)}/job/${job}`;

const ok = (value: unknown): ExecResult => ({ status: 0, stdout: JSON.stringify(value), stderr: '' });

/** gh api の path（`repos/o/r/…`）への答え。取り消された回の job の一覧・annotation のほかは undefined。 */
export function cancelledApi(path: string): ExecResult | undefined {
  const listed = /^repos\/o\/r\/actions\/runs\/(\d+)\/jobs\?per_page=100$/.exec(path)?.[1];
  const name = NAMES.find(n => String(runId(n)) === listed);
  if (name !== undefined) {
    const jobs: Job[] = RUNS[name];
    return ok({ total_count: jobs.length, jobs: jobs.map(j => ({ id: j.id, run_id: runId(name), run_attempt: 1, name: j.name, status: 'completed', conclusion: j.conclusion, runner_name: j.runner ?? null, steps: Array.from({ length: j.steps ?? 0 }, () => ({})), html_url: jobUrl(name, j.id) })) });
  }
  const noted = /^repos\/o\/r\/check-runs\/(\d+)\/annotations(?:\?per_page=100)?$/.exec(path)?.[1];
  const job = (Object.values(RUNS).flat() as Job[]).find(j => String(j.id) === noted);
  return job?.notes === undefined ? undefined : ok(job.notes.map(message => ({ annotation_level: 'failure', message })));
}
