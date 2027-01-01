// やりとりの命令を commander に載せる。
import { Option, type Command } from 'commander';
import { createContext } from '../context.ts';
import { WAIT, type WaitKind } from '../protocol.ts';
import { TpmError } from '../skill-sets.ts';
import { INCIDENT_TYPES } from '../incidents.ts';
import { VERDICTS } from '../reviews.ts';
import { findFlakyMerged } from './flaky.ts';
import { askDirector, directorRouteList, directorRouteSwitch, instruct, reportDirector } from './director-route.ts';
import { askHeavy, ASK_WAIT_MAX, ASK_WAIT_MINUTES, type HeavyAskOptions, realHeavyAskDeps } from './heavy-ask.ts';
import { answer, askDevops, askHuman, askLead, askTpm, dismiss, DONE_KINDS, doneKind, notify, reportAudit, reportDecided, reportDependabot, reportDocFix, reportDone, reportEnd, reportIncident, reportMerged, reportNote, show, wait, waitHeavy } from './messages.ts';
import { askReview, reportReview } from './staff.ts';
import { askEditor, editorAnswer, editRequest } from './editor-desk.ts';
import { askWording, reportWording } from './wording.ts';
import { WORDING_VERDICTS } from '../wording.ts';
import { currentWaitKind, formerNameUsed, formerOptions, renamedOption } from '../renamed.ts';

const collect = (value: string, all: string[]): string[] => [...all, value];

/** HUMAN の決定を写す旗（--human-answer・--human-quote）と、隠した前の名（--ceo-answer・--ceo-quote。local-78 まで）を足す。 */
function humanQuoteOptions(command: Command): Command {
  return command
    .option('--human-answer <id>', 'HUMAN の決定を伝える時: その決定を写した【answer】の id（--human-quote と一緒に）')
    .option('--human-quote <text>', 'HUMAN の決定を伝える時: その【answer】の「」の中の字（まるごと）')
    .addOption(new Option('--ceo-answer <id>').hideHelp())
    .addOption(new Option('--ceo-quote <text>').hideHelp());
}

/** HUMAN の決定を写す旗の値（今の名と前の名を 1 つにし、前の名が使われたら記録する）。中の欄の名は ceoAnswer・ceoQuote のまま。 */
interface HumanQuoteFlags { humanAnswer?: string, humanQuote?: string, ceoAnswer?: string, ceoQuote?: string }
function humanQuote<T extends HumanQuoteFlags>(options: T): Omit<T, keyof HumanQuoteFlags> & { ceoAnswer?: string, ceoQuote?: string } {
  const { humanAnswer, humanQuote: quote, ceoAnswer, ceoQuote, ...rest } = options;
  const ctx = createContext();
  // 2 つの旗の食い違いを、どちらの記録よりも先に確かめる（断った回の記録を残さない。local-78 の review-2 の提案 3）。
  renamedOption('--human-answer', '--ceo-answer', humanAnswer, ceoAnswer);
  renamedOption('--human-quote', '--ceo-quote', quote, ceoQuote);
  const answer = formerOptions(ctx, '--human-answer', humanAnswer, [['--ceo-answer', ceoAnswer]]);
  const words = formerOptions(ctx, '--human-quote', quote, [['--ceo-quote', ceoQuote]]);
  return { ...rest, ...(answer === undefined ? {} : { ceoAnswer: answer }), ...(words === undefined ? {} : { ceoQuote: words }) };
}

/** HUMAN の言葉の旗（--human）の値。隠した前の名 --ceo も受ける。無ければ断る（director-route off・on）。 */
function humanWords(options: { human?: string, ceo?: string }): string {
  const words = formerOptions(createContext(), '--human', options.human, [['--ceo', options.ceo]]);
  if (words === undefined) throw new TpmError('--human <HUMAN の言葉>（原文のまま）を付けてください');
  return words;
}
/** 問いの命令の --needs-reply の説明（oneway-words.ts。t-9ncz）。 */
const NEEDS_REPLY_HELP = '本文に「返事は要らない」などの字が在っても、返事を待つ問いとして送る（字が引用や別の話の時。--no-reply（返事の先を付けない）とは別）';

/** やりとりの命令（状態を替える `wait`・人に見せる `show`・メッセージを送る `ask`・`report`・TPM メンバーの `answer`・`notify`・`dismiss`）を命令の木に足す。print は命令の出す行を書き出す。 */
export function registerMessages(program: Command, print: (lines: string[]) => void): void {
  program.command('wait <kind> <what>').description(`状態 wait を替える（kind は ${Object.keys(WAIT).join('・')}。CPU負荷が高い試しの「待つ」の答えの後は heavy）`)
    .option('--hand', '（wait human）HUMAN に手の操作（画面の操作・! の 1 行）を頼んだ。頼んだ手を台帳に数える', false)
    .option('--queue', '（wait heavy）答えが順番待ち（前の割り当てと重なる）', false)
    .option('--load', '（wait heavy）答えが環境が混んでいる（load が線の上）', false)
    .option('--until <時刻>', '（wait heavy）頼み直してよくなる時刻（答えに在った UTC の字のまま）')
    .action((name: string, what: string, options: { hand: boolean, queue: boolean, load: boolean, until?: string }) => {
      const heavy = options.queue || options.load || options.until !== undefined;
      if (name === 'heavy') {
        if (options.hand) throw new TpmError('--hand は roster wait human だけに付ける（HUMAN に手の操作を頼んだ回）');
        if (options.queue === options.load || options.until === undefined) throw new TpmError('roster wait heavy には、--queue（順番待ち）か --load（環境が混んでいる）のどちらか 1 つと、--until <頼み直す時刻> を付けてください');
        print(waitHeavy(createContext(), what, { reason: options.queue ? 'queue' : 'load', until: options.until }));
        return;
      }
      if (heavy) throw new TpmError('--queue・--load・--until は roster wait heavy に付けます');
      // 前の名の kind（ceo・pm）は、今の名（human）と同じに動く（書く状態の字は今の名。t-pdu8・local-78）。
      const kind = currentWaitKind(name);
      if (!(kind in WAIT)) throw new TpmError(`kind は ${Object.keys(WAIT).join('・')} のどれかにしてください`);
      const ctx = createContext();
      if (kind !== name) formerNameUsed(ctx, `roster wait ${name}`, `roster wait ${kind}`);
      print(wait(ctx, kind as WaitKind, what, options));
    });
  program.command('show <url>').description('URL を自分の居場所で開いて人に見せる').action((url: string) => print(show(createContext(), url)));

  const ask = program.command('ask').description('メンバーが TPM メンバーに頼む');
  ask.command('tpm <text>').description('【ask-tpm】困っていること・試したこと・案とお勧め')
    .requiredOption('--waiting-for <何を>', '状態に出す、待っている物')
    .option('--reply-to <id>', '返事の先のメッセージの id')
    .option('--review <番号>', 'レビューの判定（Needs changes など）を受けずに上げる時の、頼みの番号（roster review list で見る）。レビューのページの URL が本文に付く')
    .option('--wording <番号>', '文言の判定（Needs changes）を受けずに上げる時の、文言の確認の依頼の番号（roster wording list で見る）。判定のページと PR の URL が本文に付く')
    .option('--needs-reply', NEEDS_REPLY_HELP, false)
    .action(async (text: string, options: { waitingFor: string, replyTo?: string, review?: string, wording?: string, needsReply: boolean }) => {
      const { review, wording, ...rest } = options;
      if (review !== undefined && !/^[1-9]\d*$/.test(review)) throw new TpmError('--review は、レビューの頼みの番号（1 以上の数）にしてください');
      if (wording !== undefined && !/^[1-9]\d*$/.test(wording)) throw new TpmError('--wording は、文言の確認の依頼の番号（1 以上の数）にしてください');
      print(await askTpm(createContext(), { text, ...rest, ...(review === undefined ? {} : { review: Number(review) }), ...(wording === undefined ? {} : { wording: Number(wording) }) }));
    });
  const askHumanCommand = (name: string, hidden: boolean): Command => ask.command(name, { hidden }).description('【ask-human】確認のページを送る（課題に「確認」の記録も書く）')
    .requiredOption('--url <URL>', '確認のページ（roster page put で置いた URL）')
    .requiredOption('--item <題>', '決めてほしい項目の題（繰り返せる）', collect, [] as string[])
    .requiredOption('--waiting-for <何を>', '状態に出す、待っている物')
    .option('--supersede <URL>', 'この確認で置き換える古い確認（同じ Key の返事待ち。繰り返せる）。送った後、その返事待ちの印を外す', collect, [] as string[])
    .option('--needs-reply', NEEDS_REPLY_HELP, false)
    .action(async (options: { url: string, item: string[], waitingFor: string, supersede: string[], needsReply: boolean }) => {
      const ctx = createContext();
      if (hidden) formerNameUsed(ctx, `roster ask ${name}`, 'roster ask human');
      print(await askHuman(ctx, { url: options.url, items: options.item, waitingFor: options.waitingFor, supersede: options.supersede, needsReply: options.needsReply }));
    });
  askHumanCommand('human', false);
  // 前の名（ceo は local-78 まで、pm は t-pdu8 の C2 まで）。help に出さない別名で、今の名と同じに動く（送る見出しは【ask-human】）。
  askHumanCommand('ceo', true);
  askHumanCommand('pm', true);
  ask.command('devops').description('【ask-devops】共有の環境で DevOps Engineer メンバーの手が要る')
    .option('--what <何を>', '頼む事（CPU の割り当ては --heavy）')
    .option('--heavy <何を>', 'CPU の割り当ての頼み: 何を流すか（1 行）。本文を決まった形で作り、状態を割り当て待ち（返事待ち）にする')
    .option('--minutes <分>', '（--heavy）流す長さの見込み（1〜60 の分）')
    .option('--stops <止まる物>', '（--heavy）待つ間に止まる物（無ければ書かない。「無し」になる）')
    .option('--run <流す命令の字>', '（--heavy）流す命令の字 1 つ（roster heavy run -- の後ろに書く字。例 "npx vitest run --maxWorkers=4 test/x.test.ts"）。サービスの道の間、命令がここから種と軽い割り当てで流せる形かを読み、自動の範囲の内なら resource-scheduler が割り当てを置く（列で待つ間は聞き直し続けるので、run_in_background で打つ）')
    .option('--runs <回>', '（--heavy）流す回数（打ち直しも数える）')
    .option('--per30 <回>', '（--heavy）30 分の内に流す回数')
    .option('--wait <分>', `（--heavy）resource-scheduler の列で待つ上限（既定 ${ASK_WAIT_MINUTES}・${ASK_WAIT_MAX} まで。過ぎたら取り下げて 20 で終わる）`)
    .requiredOption('--why <なぜ>').option('--urgent', '急ぎ', false)
    .option('--needs-reply', NEEDS_REPLY_HELP, false)
    .action(async ({ minutes, ...given }: Omit<HeavyAskOptions, 'minutes'> & { minutes?: string }) => {
      const options = { ...given, ...(minutes === undefined ? {} : { minutes: Number(minutes) }) };
      if (options.heavy === undefined) {
        const { run, runs, per30, wait, ...plain } = options;
        if (run !== undefined || runs !== undefined || per30 !== undefined || wait !== undefined) throw new TpmError('--run・--runs・--per30・--wait は --heavy（CPU の割り当ての頼み）に付けます');
        print(await askDevops(createContext(), plain));
        return;
      }
      process.exitCode = await askHeavy(createContext(), options, realHeavyAskDeps());
    });
  ask.command('lead <text>').description('【ask-lead】repo のメンバーが、Tech Lead メンバーに問いを送る（答えは【notify】で来る）')
    .requiredOption('--waiting-for <何を>', '状態に出す、待っている物')
    .option('--needs-reply', NEEDS_REPLY_HELP, false)
    .action(async (text: string, options: { waitingFor: string, needsReply: boolean }) => print(await askLead(createContext(), { text, ...options })));
  // 部下の TPM メンバーから、上の Director（名簿の行の boss）への道（t-pdu8 の C2-D。t-wr54 で組織の中の送りにした）。
  humanQuoteOptions(ask.command('director <text>').description('【ask-director】部下の TPM メンバーが、上の Director に頼む・問う（返事を待つ。答えは【director-notify】で来る）。宛先は名簿の行の boss')
    .requiredOption('--waiting-for <what>', '何を待つか（状態に出す）')
    .option('--key <key>', '関わる課題の Key（無ければ自分の名簿の Key）'))
    .option('--for <id>', '元の頼み（この送りを出す元になった頼み）の id を名指す（道の記録）')
    .option('--needs-reply', NEEDS_REPLY_HELP, false)
    .action(async (text: string, options: HumanQuoteFlags & { waitingFor: string, key?: string, for?: string, needsReply: boolean }) => print(await askDirector(createContext(), { text, ...humanQuote(options) })));
  ask.command('review').description('【ask-review】計画・提案のページか PR のレビューを頼む（Staff Engineer メンバーへじかに届く。居なければ起こす。レビューは助言）')
    .requiredOption('--url <URL>', '見る物（置き場のページか PR の URL）。PR なら繰り返せる（PR ごとに頼み 1 件。依頼書と【ask-review】は 1 つ）', collect, [] as string[])
    .option('--focus <見てほしい所>', '特に見てほしい所')
    .option('--light', '軽い見方でよい（バージョンを上げる変更・CHANGELOG・文書・lock だけの差分）', false)
    .option('--not-mine <訳>', '自分の課題の物でない PR を、訳を書いて名指す（無ければ、PR の head の branch が <課題の Key>/ で始まらず題にも Key が無い PR と、開いていない PR は止める）')
    .option('--needs-reply', NEEDS_REPLY_HELP, false)
    .action(async (options: { url: string[], focus?: string, light: boolean, notMine?: string, needsReply: boolean }) => print(await askReview(createContext(), options)));
  ask.command('editor').description('【ask-editor】（組織の上の TPM 側の行）Managing Editor に相談する。判定を受けない課題のメンバーの訳と案も、この道で渡す。答えは【editor-answer】で届く')
    .argument('<本文>')
    .action(async (text: string) => print(await askEditor(createContext(), text)));
  ask.command('wording').description('【ask-wording】PR の文言の確認を Managing Editor に頼む（じかに届く。命令が PR の head を読み、その head の差分を file に書いて渡す。見直しは前の head からの差分だけ）')
    .requiredOption('--url <URL>', '確かめる PR の URL')
    .option('--not-mine <訳>', '自分の課題の物でない PR を、訳を書いて名指す')
    .action(async (options: { url: string, notMine?: string }) => print(await askWording(createContext(), options)));

  const report = program.command('report').description('メンバーが TPM メンバーに知らせる');
  humanQuoteOptions(report.command('director <text>').description('【report-director】部下の TPM メンバーが、上の Director へ、【instruct】への答え・知らせを送る（返事は要らない）。答えていない【instruct】が 1 つあれば、それを返事の先にする')
    .option('--reply-to <id>', '答える【instruct】の id（まだ答えていない指示・問いがいくつもある時に、名指す）')
    .option('--no-reply', '答えでない知らせ（返事の先を付けない）')
    .option('--key <key>', '関わる課題の Key（無ければ TPM メンバーの Key）'))
    .option('--for <id>', '元の頼み（この送りを出す元になった頼み）の id を名指す（道の記録）')
    .action(async (text: string, options: HumanQuoteFlags & { replyTo?: string, reply: boolean, key?: string, for?: string }) => {
      const { reply, ...rest } = humanQuote(options);
      print(await reportDirector(createContext(), { text, ...rest, ...(reply ? {} : { noReply: true }) }));
    });
  report.command('note <text>').description('【note】返事の要らない知らせを、班の TPM メンバーへ送る（状態は替えない。repo のメンバーからも TPM メンバーへ。済んだ事は done・merged、思わぬ出来事は incident）')
    .action(async (text: string) => print(await reportNote(createContext(), { text })));
  report.command('merged').description('【merged】自分の PR を 1 本 merge した（PR が merge 済みでなければ送らない）')
    .requiredOption('--pr <URL>').requiredOption('--note <一言>')
    .option('--unchecked <訳>', 'PR が merge 済みかを gh で確かめずに送る（gh で読めない PR。確かめた方法を書く）')
    .option('--not-mine <訳>', '自分の課題の物でない PR を、訳を書いて名指す（無ければ、PR の head の branch が <課題の Key>/ で始まらず題にも Key が無い PR は止める）')
    .action(async (options: { pr: string, note: string, unchecked?: string, notMine?: string }) => {
      const ctx = createContext();
      // 送った行を先に出す（探す所が何を返しても、【merged】を送ったことが画面に残るように）。
      print(await reportMerged(ctx, options));
      print(await findFlakyMerged(ctx, options.pr, options.unchecked));
    });
  report.command('doc-fix').description('【doc-fix】文書の食い違いを直した PR を merge した（挙げるだけの repo では断り、台帳に書く）')
    .requiredOption('--pr <URL>').requiredOption('--note <一言>')
    .option('--unchecked <訳>', 'PR が merge 済みかを gh で確かめずに送る（gh で読めない PR。確かめた方法を書く）')
    .option('--not-mine <訳>', '自分の課題の物でない PR を、訳を書いて名指す（無ければ、PR の head の branch が <課題の Key>/ で始まらず題にも Key が無い PR は止める）')
    .action(async (options: { pr: string, note: string, unchecked?: string, notMine?: string }) => {
      const ctx = createContext();
      print(await reportDocFix(ctx, options));
      print(await findFlakyMerged(ctx, options.pr, options.unchecked));
    });
  report.command('done').description('【done】依頼書 1 つの成果を出した')
    .option('--url <URL>', '成果のページ（roster page put で置いた URL）')
    .option('--kind <種類>', `成果の種類（${Object.keys(DONE_KINDS).join('・')}。課題には ${Object.values(DONE_KINDS).join('・')} の記録を書く）`, 'result')
    .requiredOption('--summary <要点>')
    .option('--remaining <残り>', '依頼の外で直すとよい物・やらなかった物・merge していない PR（無ければ「なし」。直すのを勧める物には「確かめた: <方法>」か「確かめていない」を添える）')
    .option('--decisions <決めてほしいこと>', '【ask-human】で送った項目の題（無ければ「なし」）')
    .option('--point <要点>', '課題の記録に書く要点（3 つまで・繰り返せる）', collect, [] as string[])
    .option('--briefs <依頼書>', '1 通で済ませた依頼書（brief-2,brief-3 のように名か URL を「,」で並べる。無ければ、見ていた依頼書のいちばん古い 1 つを済ませる）')
    .action(async (options: { url?: string, kind: string, summary: string, remaining?: string, decisions?: string, point: string[], briefs?: string }) => {
      const kind = doneKind(options.kind);
      const { briefs, ...rest } = options;
      print(await reportDone(createContext(), { ...rest, kind, points: options.point, ...(briefs === undefined ? {} : { briefs: briefs.split(',').map(b => b.trim()).filter(b => b !== '') }) }));
    });
  report.command('end').description('【end】【dismiss】を受けて片付けた（課題を閉じる）')
    .option('--url <URL>', '成果のページ（roster page put で置いた URL）')
    .option('--pr <URL>', 'merge した PR（繰り返せる）', collect, [] as string[])
    .option('--removed <worktree>', '消した worktree（繰り返せる）', collect, [] as string[])
    .option('--left <残っている物>', '残っている物（無ければ「なし」）')
    .option('--unchecked <訳>', 'PR が merge 済みかを gh で確かめずに送る（gh で読めない PR。確かめた方法を書く）')
    .action(async (options: { url?: string, pr: string[], removed: string[], left?: string, unchecked?: string }) => print(await reportEnd(createContext(), { ...options, prs: options.pr })));
  report.command('incident <text>').description('【incident】思わぬ出来事（起きた事実）を台帳に書き、TPM メンバーに知らせる')
    .requiredOption('--type <種類>', Object.keys(INCIDENT_TYPES).join('・'))
    .option('--tag <tag>', '同じ種の出来事を数える印（繰り返せる。権限で断られた命令は 権限）', collect, [] as string[])
    .option('--severe', 'すぐ止めないと害が広がる', false)
    .action(async (text: string, options: { type: string, tag: string[], severe: boolean }) => print(await reportIncident(createContext(), { ...options, text, tags: options.tag })));
  report.command('audit').description('【audit】（Auditor）監査のページを HUMAN へじかに報告した。記録を残し、TPM メンバーに写しを送る')
    .requiredOption('--url <URL>', '監査のまとめのページ（roster page put --kind audit で置いた URL）')
    .requiredOption('--summary <要点>')
    .option('--item <題>', 'HUMAN に決めてほしい項目の題か、勧告の詳細のページ（--kind finding）の URL（繰り返せる。字が詳細の URL で始まれば、命令が題を頭に付ける）', collect, [] as string[])
    .action(async (options: { url: string, summary: string, item: string[] }) => print(await reportAudit(createContext(), { url: options.url, summary: options.summary, items: options.item })));
  report.command('decided').description('【decided】（Auditor）HUMAN の決定を TPM メンバーに渡す')
    .requiredOption('--url <URL>', '監査のまとめのページ（roster report audit の --url と同じ）')
    .option('--do <勧告の題>', 'する（TPM メンバーが課題にして振る。繰り返せる）。題か、勧告の詳細のページの URL で始まる字（題を頭に付ける。--accept・--later も）', collect, [] as string[])
    .option('--accept <勧告の題>', '受け入れる（直さない。繰り返せる）', collect, [] as string[])
    .option('--later <勧告の題>', '見送る（今は決めない。繰り返せる）', collect, [] as string[])
    .action(async (options: { url: string, do: string[], accept: string[], later: string[] }) => print(await reportDecided(createContext(), { url: options.url, adopted: options.do, accepted: options.accept, later: options.later })));
  report.command('wording').description('【wording】（Managing Editor）判定のページと文言の判定を、頼んだメンバーへじかに返す（判定と見た head を記録する）')
    .requiredOption('--request <番号>', '判定を返す依頼の番号（roster wording list --open で見る）')
    .requiredOption('--verdict <判定>', Object.entries(WORDING_VERDICTS).map(([id, label]) => `${id}（${label}）`).join('・'))
    .requiredOption('--url <URL>', '判定のページ（roster page put で置いた URL）')
    .requiredOption('--summary <一言>')
    .action(async (options: { request: string, verdict: string, url: string, summary: string }) => {
      if (!/^[1-9]\d*$/.test(options.request)) throw new TpmError('--request は、文言の確認の依頼の番号（1 以上の数）にしてください');
      print(await reportWording(createContext(), { ...options, request: Number(options.request) }));
    });
  report.command('edit-request').description('【edit-request】（Managing Editor）文言の直しを、組織の上の TPM 側の行（組織では Director、ほかでは TPM メンバー）に頼む（返事は要らない。いつもの課題として班に振られる）')
    .argument('<本文>')
    .action(async (text: string) => print(await editRequest(createContext(), text)));
  report.command('editor-answer').description('【editor-answer】（Managing Editor）相談（【ask-editor】）に答える。相談した上の TPM 側の行へじかに届く')
    .argument('<本文>')
    .option('--request <番号>', '答える相談の番号（答えていない相談が 1 つなら要らない）')
    .action(async (text: string, options: { request?: string }) => {
      if (options.request !== undefined && !/^[1-9]\d*$/.test(options.request)) throw new TpmError('--request は、相談の番号（1 以上の数）にしてください');
      print(await editorAnswer(createContext(), text, options.request === undefined ? undefined : Number(options.request)));
    });
  report.command('review').description('【review】（Staff Engineer メンバー。repo のメンバーの頼みは Tech Lead メンバー）レビューのページと判定を、頼んだメンバーへじかに返す（課題に「レビュー」の記録も書く）')
    .requiredOption('--url <URL>', 'レビューのページ（roster page put --kind review で置いた URL）')
    .requiredOption('--verdict <判定>', Object.entries(VERDICTS).map(([id, label]) => `${id}（${label}）`).join('・'))
    .requiredOption('--summary <一言>')
    .option('--review <番号>', '判定を返す頼みの番号（その頼みだけに書く）。Tech Lead メンバーは返していない頼みがいくつもある時、Staff Engineer メンバーはまとめた頼みの PR ごとに返す時に名指す（roster review list で見る）')
    .action(async (options: { url: string, verdict: string, summary: string, review?: string }) => {
      const { review, ...rest } = options;
      if (review !== undefined && !/^[1-9]\d*$/.test(review)) throw new TpmError('--review は、レビューの頼みの番号（1 以上の数）にしてください');
      print(await reportReview(createContext(), { ...rest, ...(review === undefined ? {} : { review: Number(review) }) }));
    });
  for (const [id, description] of [
    ['merge-request', '【merge-request】（Dependabot）PR の merge を頼む'],
    ['not-yet', '【not-yet】（Dependabot）まだ対象でない・rebase に応じない'],
    ['recreated', '【recreated】（Dependabot）PR が新しい番号で作り直された'],
  ] as const) {
    report.command(`${id} <text>`).description(description)
      .option('--title <題>', '（recreated）新しい番号の居場所の題')
      .action(async (text: string, options: { title?: string }) => print(await reportDependabot(createContext(), id, { text, ...options })));
  }

  program.command('answer <key> [text]').description('TPM メンバーが【answer】を返す（課題に「決定」の記録も書き、置き場の返事待ちのページを答えたにする）')
    .option('--reply-to <id>', '返事の先のメッセージの id')
    .option('--url <URL>', '答えた確認のページ（何度でも。その Key の返事待ちが 2 枚以上ある時に、どれへの答えかを書く）', collect, [] as string[])
    .option('--all', 'その Key の返事待ちのページの、全てへの答え')
    .action(async (key: string, text: string | undefined, options: { replyTo?: string, url: string[], all?: boolean }) => {
      if (text === undefined || text.trim() === '') throw new TpmError('答えの本文を書いてください。答えは送っていません');
      print(await answer(createContext(), key, { text, urls: options.url, ...(options.replyTo === undefined ? {} : { replyTo: options.replyTo }), ...(options.all ? { all: true } : {}) }));
    });
  program.command('notify <key...>').usage('<key...> <text> [options]').description('TPM メンバーが【notify】を送る（返事は要らない）。相手に、まだ応えていない問いが 1 つあれば、それを返事の先にする。Key をいくつも書けば、終わりの 1 つを本文として、同じ本文を Key ごとに送る（全て確かめてから送り、1 つでも止まればどこにも送らない）')
    .option('--reply-to <id>', '返事の先のメッセージの id（まだ応えていない問いがいくつもある時に、名指す。Key が 1 つの時だけ）')
    .option('--no-reply', '問いへの返事でない（返事の先を付けない）。まだ応えていない問いがあれば、送らずに止まる')
    .option('--keep-open', '問いへの返事でなく、まだ応えていない問いを開いたまま送る（本当に別の話の時だけ）')
    .option('--for <id>', '元の頼み（この送りを出す元になった頼み）の id を名指す（道の記録。HUMAN の答えから出た送りなど。知らせでは、命令は元の頼みを選ばず、時刻でも付けない）')
    .action(async (args: string[], options: { replyTo?: string, reply: boolean, keepOpen?: boolean, for?: string }) => {
      // commander の可変の引数は終わりにしか置けないので、終わりの 1 つを本文と読む（t-b6qd）。
      const text = args.at(-1);
      if (args.length < 2 || text === undefined) throw new TpmError('Key と本文を書いてください（roster notify <Key>… "<本文>"）。送っていません');
      print(await notify(createContext(), args.slice(0, -1), {
        text,
        ...(options.replyTo === undefined ? {} : { replyTo: options.replyTo }),
        ...(options.reply ? {} : { noReply: true }),
        ...(options.keepOpen === true ? { keepOpen: true } : {}),
        ...(options.for === undefined ? {} : { cause: { for: options.for } }),
      }));
    });
  // 見る・止める・戻すは、Director と部下の TPM メンバーの 2 人ごと（roster director-route。前の roster cross-project は t-wr54 で替えた）。
  const route = program.command('director-route').description('Director と部下の TPM メンバーの道を見る・止める・戻す（2 人ごと。戻すのは HUMAN の言葉）');
  route.command('list [key]').description('2 人の間のやりとり（止めの印・答えの無い頼み・届かなかった物・直近・2 週の数え）を出す。Director は Key を書かなければ部下を全て出す')
    .action((key: string | undefined) => print(directorRouteList(createContext(), key)));
  route.command('off <key>').description('HUMAN の言葉で、その相手との間の送りを、両向きとも止める')
    .option('--human <words>', 'HUMAN の言葉（原文のまま。要る）')
    .addOption(new Option('--ceo <words>').hideHelp())
    .action((key: string, options: { human?: string, ceo?: string }) => print(directorRouteSwitch(createContext(), key, false, humanWords(options))));
  route.command('on <key>').description('HUMAN の言葉で、止めた送りを戻す')
    .option('--human <words>', 'HUMAN の言葉（原文のまま。要る）')
    .addOption(new Option('--ceo <words>').hideHelp())
    .action((key: string, options: { human?: string, ceo?: string }) => print(directorRouteSwitch(createContext(), key, true, humanWords(options))));
  const instructCommand = program.command('instruct <key> <text>').description('Director が、部下の TPM メンバー（名簿の Key。tpm/<班>）へ送る。--waiting-for 在りは【instruct】（指示・問い。返事を待つ。答えは【report-director】で来る）、無しは【director-notify】（【ask-director】への答え・知らせ）')
    .option('--waiting-for <what>', '指示・問いで、何を待つか（状態に出す）。無ければ答え・知らせ')
    .option('--question', '（--waiting-for と一緒に）指示でなく問い。頭の字を「問い。指示ではない」にする', false)
    .option('--reply-to <id>', '（答え）答える【ask-director】の id（まだ答えていない頼みがいくつもある時に、名指す）')
    .option('--no-reply', '（--waiting-for 無し）答えでない知らせ（返事の先を付けない）')
    .option('--key <key>', '関わる課題の Key（無ければ TPM メンバーの Key）')
    .option('--for <id>', '元の頼み（この送りを出す元になった頼み）の id を名指す（道の記録）')
    .option('--needs-reply', `（--waiting-for と一緒に）${NEEDS_REPLY_HELP}`, false);
  humanQuoteOptions(instructCommand)
    .action(async (target: string, text: string, options: HumanQuoteFlags & { waitingFor?: string, question: boolean, replyTo?: string, reply: boolean, key?: string, for?: string, needsReply: boolean }) => {
      const { reply, question, needsReply, ...rest } = humanQuote(options);
      if (needsReply && rest.waitingFor === undefined) throw new TpmError('--needs-reply は、返事を待つ --waiting-for と一緒に書きます。送っていません');
      print(await instruct(createContext(), target, { text, ...rest, ...(question ? { question: true } : {}), ...(needsReply ? { needsReply: true } : {}), ...(reply ? {} : { noReply: true }) }));
    });
  program.command('dismiss <key>').description('TPM メンバーが【dismiss】を送る')
    .option('--handover', 'メンバーの交代のため（メンバーは課題を閉じない）', false)
    .option('--supersede', '済んでいない依頼書・まだ見ていないメッセージを取り消して送る（本文に「取り消す: …」と載る）', false)
    .action(async (key: string, options: { handover: boolean, supersede: boolean }) => print(await dismiss(createContext(), key, options)));
}
