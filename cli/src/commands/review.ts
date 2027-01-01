// roster review list: レビューの頼みと判定を、数で読む（reviews.ts の記録）。読むだけなので、どのメンバーも打てる。
// roster review cli: 課題ごとに、レビューのメンバーを起こす CLI（Codex CLI か Claude Code）を名指す（役割の無い session だけ。AI-82）。
// roster review allow: メンバーが上げた「Needs changes」を、TPM メンバーが受けずに進めると決めた時に書く（役割の無い session だけ）。
import type { Command } from 'commander';
import { createContext, type Context } from '../context.ts';
import { patchReview, readReviews, recordHead, sameTarget, VERDICTS, type Review, type Verdict } from '../reviews.ts';
import { actor } from '../evidence.ts';
import { markAllowed } from './review-marks.ts';
import { checkoutPull, removePlace, reviewGit } from '../review-place.ts';
import { ensureImage, pruneReview, REVIEW_IMAGES, reviewRun, reviewServe, reviewStop, type ReviewImage, type RunOptions } from '../review-run.ts';
import { CLIS, isHumanDirect, ROLES } from '../protocol.ts';
import { assertOwnTeam, isAlive, isRepoMember, isStaffKey, readRole, repoMemberKeys, requireRole, staffKey, subjectOfStaffKey, writeRole } from '../roster.ts';
import { TpmError } from '../skill-sets.ts';
import { sentLog } from '../renamed.ts';
import { boxedIds, minutesSince } from './stale-mail.ts';
import { hasMemberRole, keyOf } from '../self.ts';

/** 時刻の字（ISO）を、月日と時分にする。 */
const short = (iso: string): string => iso.slice(5, 16).replace('T', ' ');
const minutes = (from: string, to: string): number => Math.round((Date.parse(to) - Date.parse(from)) / 60000);

/** 頼み 1 件の行。 */
function line(ctx: Context, r: Review, boxed: Map<string, string> = new Map()): string {
  // 見るメンバー: repo のメンバーの頼みは親の課題の Tech Lead メンバー、ほかは、その課題の Staff Engineer メンバー。
  const member = r.reviewer === 'tech-lead' ? (r.lead === undefined ? undefined : readRole(ctx, r.lead)) : readRole(ctx, staffKey(r.key));
  const lead = r.reviewer === 'tech-lead';
  // 渡した回と見るメンバーの今の回が違えば、頼みは前の回の受け箱に届いたまま（Tech Lead メンバーは、今の回の roster hello が並べる）。
  const earlier = member !== undefined && r.launch !== undefined && member.launch !== r.launch;
  const waiting = r.brief === undefined
    ? 'レビューのメンバーに渡していない'
    : member === undefined
      ? '渡したが、レビューのメンバーがもう居ない'
      : earlier
        ? (lead ? '前の回の Tech Lead メンバーに渡した。今の回には roster hello が並べる' : '前の回の Staff Engineer メンバーに渡した')
        : r.ask !== undefined && boxed.has(r.ask)
          // 頼みのメッセージが受け箱に残っている: 見るメンバーに届いていない（t-6294）。
          ? `${lead ? 'Tech Lead メンバー' : 'Staff Engineer メンバー'}に届いていない・${minutesSince(ctx, boxed.get(r.ask) ?? '')} 分`
          : lead ? 'Tech Lead メンバーが見ている' : 'Staff Engineer メンバーが見ている';
  const state = `${r.verdict !== undefined ? VERDICTS[r.verdict] : `まだ（${waiting}）`}${r.escalatedAt === undefined ? '' : '・TPM メンバーに上げた'}`;
  const when = `${short(r.askedAt)} に頼んだ${r.reviewedAt === undefined ? '' : `・${minutes(r.askedAt, r.reviewedAt)} 分で返った`}`;
  return [`#${r.n}`, r.key, state, r.url, when, ...(r.page === undefined ? [] : [r.page])].join('  ');
}

/** since より後に、結果のページ（result-N.html）を載せた【done】を出した課題の Key。 */
function resultKeys(ctx: Context, since: string): string[] {
  const done = sentLog(ctx.state).filter(l => l.at >= since && l.heading === 'done' && /\/result-[1-9]\d*\.html/.test(l.text));
  return [...new Set(done.map(l => l.key))];
}

/**
 * レビューの頼みごとの行（課題・判定・見る物・頼んでから返るまでの時間・レビューのページ）と、合わせた数。
 * 終わりに、初めての頼みより後に結果の【done】を出した課題のうち、レビューを 1 度も頼んでいない課題を数える（頼む時を見直す材料。
 * レビューの仕組みが入る前の課題は数えない）。key があれば、その課題の頼みだけ。
 */
export function reviewList(ctx: Context, options: { key?: string, boxed?: Map<string, string> }): string[] {
  const all = readReviews(ctx);
  // 課題の Key で絞ると、その課題の Tech Lead メンバーが起こした repo のメンバー（閉じたメンバーも）の頼みも出す。
  const keys = options.key === undefined ? undefined : new Set([options.key, ...repoMemberKeys(ctx, options.key)]);
  const reviews = keys === undefined ? all : all.filter(r => keys.has(r.key));
  if (reviews.length === 0) return [options.key === undefined ? 'レビューの頼みは無い' : `${options.key} のレビューの頼みは無い`];
  const count = (v: Verdict): number => reviews.filter(r => r.verdict === v).length;
  const counts = (Object.keys(VERDICTS) as Verdict[]).map(v => `${VERDICTS[v]} ${count(v)}`).join('・');
  const lines = [...reviews.map(r => line(ctx, r, options.boxed)), `頼み ${reviews.length} 件: ${counts}・まだ ${reviews.filter(r => r.verdict === undefined).length}・TPM メンバーに上げた ${reviews.filter(r => r.escalatedAt !== undefined).length}`];
  if (options.key !== undefined) return lines;
  const asked = new Set(all.map(r => r.key));
  const results = resultKeys(ctx, all[0]?.askedAt ?? '');
  const without = results.filter(k => !asked.has(k));
  return [...lines, `結果の【done】を出した課題 ${results.length} 件のうち、レビューを頼んでいない課題: ${without.length} 件${without.length === 0 ? '' : `（${without.join('・')}）`}`];
}

/** その課題（と、その Tech Lead メンバーが起こした repo のメンバー）の、まだ判定の返っていない頼みの行（reviewList と同じ行の形。roster after-compact が出す）。 */
export function openReviewLines(ctx: Context, key: string): string[] {
  const keys = new Set([key, ...repoMemberKeys(ctx, key)]);
  return readReviews(ctx).filter(r => keys.has(r.key) && r.verdict === undefined).map(r => line(ctx, r));
}

/**
 * メンバーが roster ask tpm --review で上げた「Needs changes」を、TPM メンバーが受けずに進めると決めた事を、頼みの記録（allowed）に書き、
 * レビューのページの「上げた」を「決まった」にする（roster page reply --answered --on tpm と同じ）。roster pr merge は、これがあれば
 * 「Needs changes」でも通す（見た commit の確かめは残る）。打てるのは役割の無い session（TPM メンバー・HUMAN の terminal）だけ。
 */
export async function reviewAllow(ctx: Context, n: number, options: { note: string, url?: string }): Promise<string[]> {
  if (hasMemberRole(ctx.env)) throw new TpmError('roster review allow は、役割の無い session（TPM メンバー・HUMAN の terminal）だけが打ちます。メンバーは roster ask tpm --review <番号> で TPM メンバーに上げてください');
  const review = readReviews(ctx).find(r => r.n === n);
  if (review === undefined) throw new TpmError(`レビューの頼み #${n} はありません（roster review list で見る）`);
  if (review.verdict !== 'reject') throw new TpmError(`レビュー #${n} の判定は「${review.verdict === undefined ? 'まだ' : VERDICTS[review.verdict]}」です。roster review allow が受けるのは「Needs changes」だけです`);
  if (review.escalatedAt === undefined) throw new TpmError(`レビュー #${n} は、TPM メンバーに上げられていません。受けるのは、メンバーが roster ask tpm --review ${n} で上げた頼みだけです`);
  // 部下の TPM メンバーは、自分の班のメンバーの頼みだけを決める（t-wr54 の決め事 11）。
  assertOwnTeam(ctx, readRole(ctx, review.key), 'roster review allow');
  if (review.allowed !== undefined) throw new TpmError(`レビュー #${n} は、もう進めると決めてあります（${review.allowed.by}・${review.allowed.at}: ${review.allowed.note}）。書き替えていません`);
  // roster pr merge は、いちばん新しい頼みだけで判じる。古い頼みに書いても効かないので断る。
  const latest = readReviews(ctx).filter(r => sameTarget(r.url, review.url)).at(-1);
  if (latest !== undefined && latest.n !== n) throw new TpmError(`レビュー #${n} は、その見る物のいちばん新しい頼みではありません（いちばん新しいのは #${latest.n}）。roster pr merge は、いちばん新しい頼みで判じます`);
  const note = options.note.trim();
  if (note === '') throw new TpmError('--note に、決めたことを書いてください');
  const at = ctx.now().toISOString();
  patchReview(ctx, n, { allowed: { by: actor(ctx.env).by, at, note, ...(options.url === undefined ? {} : { page: options.url }) } });
  return [
    `レビュー #${n} の「Needs changes」を受けずに進めると書いた（${review.url}）。merge は roster pr merge で打つ（見た commit の後に commit が入れば止まる）`,
    ...(review.page === undefined ? [] : await markAllowed(ctx, review.page)),
  ];
}

/**
 * roster review cli: その課題のレビューのメンバー（Staff Engineer メンバー）を起こす CLI を名指す（AI-82）。課題のメンバーの名簿の行（reviewCli）に書き、
 * 次に Staff Engineer メンバーを起こす時から効く（動いているメンバーは替えない）。名指しは設定の staff-engineer.cli に勝つ（claude と名指せば、設定が codex でも Claude Code）。
 * 打てるのは役割の無い session（TPM メンバー・HUMAN の terminal）だけ（どの課題で Codex を使うかは、HUMAN が決める）。
 */
export function reviewCli(ctx: Context, key: string, cli: string): string[] {
  if (hasMemberRole(ctx.env)) throw new TpmError('roster review cli は、役割の無い session（TPM メンバー・HUMAN の terminal）だけが打ちます。メンバーは roster ask tpm で TPM メンバーに頼んでください');
  const named = CLIS.find(c => c === cli);
  if (named === undefined) throw new TpmError(`CLI は ${CLIS.join('・')} のどれかにしてください（${cli}）`);
  if (isStaffKey(key)) throw new TpmError(`課題の Key を書いてください（${subjectOfStaffKey(key)}）。名指しは、課題のメンバーの行に書きます`);
  const member = requireRole(ctx, key);
  if (isRepoMember(member)) throw new TpmError(`${key} は repo のメンバーです（レビューは Tech Lead メンバーが見ます）。親の課題の Key を書いてください`);
  if (isHumanDirect(member.role)) throw new TpmError(`${ROLES[member.role].label} には、レビューのメンバーが付きません`);
  member.reviewCli = named;
  writeRole(ctx, member);
  const staff = readRole(ctx, staffKey(key));
  const running = staff?.address !== undefined && isAlive(ctx, staff.address);
  return [
    `${key} のレビューのメンバーを ${named === 'codex' ? 'Codex' : 'Claude Code'} で起こすと名簿に書いた（設定の staff-engineer.cli より先に効く）`,
    running
      ? `今のレビューのメンバー（${staff?.address}）は替えていない。次に起こす時から効く（替えるなら roster close ${staffKey(key)} で閉じる）`
      : '次に Staff Engineer メンバーを起こす時（roster ask review）から効く',
  ];
}

/**
 * roster review checkout: 課題のレビューの場所に PR の head を出す。Staff Engineer メンバーが打った時だけ、出した head を見た commit の表に書く
 * （課題のメンバーも打てるが、メンバーが push の後に出した head を、Staff Engineer メンバーが見た commit にしない）。
 */
export function reviewCheckout(ctx: Context, url: string): string[] {
  const key = placeKey(ctx);
  const { tree, head } = checkoutPull(ctx, key, url);
  const self = keyOf(ctx.env) ?? '';
  if (isStaffKey(self)) recordHead(ctx, key, url, head, self);
  return [`PR の head を出した: ${tree}（${head.slice(0, 7)}）`];
}

/** `roster review` の命令を命令の木に足す。 */
export function registerReview(program: Command, print: (lines: string[]) => void): void {
  const review = program.command('review').description('レビューの頼みと判定を読む（頼むのは roster ask review、返すのは roster report review）');
  review.command('list').description('頼みごとの行と、合わせた数（頼んだ回数・判定ごとの数・レビューを頼んでいない課題）')
    .option('--key <Key>', 'その課題の頼みだけ')
    .action(async (options: { key?: string }) => {
      const ctx = createContext();
      // 判定の返っていない頼みがあれば、受け箱に残っている id を 1 度読む（届いていない頼みを見分ける。t-6294）。
      const open = readReviews(ctx).some(r => r.verdict === undefined && r.ask !== undefined);
      print(reviewList(ctx, { ...options, boxed: open ? await boxedIds(ctx) : new Map() }));
    });
  review.command('allow <番号>').description('（役割の無い session）メンバーが上げた「Needs changes」を、受けずに進めると決めた事を書き、レビューのページを「決まった」にする（roster pr merge が通す）')
    .requiredOption('--note <決めたこと>', '決めたこと')
    .option('--url <ページ>', '決めたことを書いたページ')
    .action(async (n: string, options: { note: string, url?: string }) => {
      if (!/^[1-9]\d*$/.test(n)) throw new TpmError('番号は、レビューの頼みの番号（1 以上の数）にしてください');
      print(await reviewAllow(createContext(), Number(n), options));
    });
  review.command('cli <Key> <cli>').description('（役割の無い session）その課題のレビューのメンバーを起こす CLI を名指す（codex か claude。次に起こす時から効く）')
    .action((key: string, cli: string) => print(reviewCli(createContext(), key, cli)));
  // レビューのメンバーの自分の場所（t-n4j9 の段 2。review-place.ts）。
  review.command('checkout <url>').description('課題のレビューの場所に、PR の head を出す（clone が無ければ作る。見直しでは新しい head に替える）')
    .action((url: string) => print(reviewCheckout(createContext(), url)));
  review.command('git <args...>').description('レビューの場所の clone（--main なら GitHub から取り直した main）を、読むだけの git で読む（roster review git -- log --oneline -3）')
    .option('--repo <名>', 'clone が 2 つ以上ある時の repo の名')
    .option('--main <名>', 'GitHub から取り直した main を読む（<repo> は場所の clone の origin から。clone が無ければ <owner>/<repo>）')
    .action((args: string[], options: { repo?: string, main?: string }) => {
      const ctx = createContext();
      const r = reviewGit(ctx, placeKey(ctx), options, args);
      process.stdout.write(r.stdout);
      process.stderr.write(r.stderr);
      process.exit(r.status);
    });
  // 使い捨ての container で流す（t-n4j9 の段 3。review-run.ts）。
  const runOptions = (c: Command): Command => c
    .option('--repo <名>', 'clone が 2 つ以上ある時の repo の名')
    .option('--image <種類>', `image の種類（${Object.keys(REVIEW_IMAGES).join('・')}。既定は作業の木の file で決める）`)
    .option('--memory <量>', 'container のメモリ（既定 4G）');
  const opts = (o: { repo?: string, image?: string, memory?: string }): RunOptions => ({
    ...(o.repo === undefined ? {} : { repo: o.repo }),
    ...(o.image === undefined ? {} : { image: imageOption(o.image) }),
    ...(o.memory === undefined ? {} : { memory: o.memory }),
  });
  runOptions(review.command('run <command...>').description('レビューの場所の clone を、使い捨ての container の中で試す（roster review run -- pnpm test）。mount は作業の木と課題の cache と、git の folder（読むだけ）だけ'))
    .action((command: string[], o: { repo?: string, image?: string, memory?: string }) => {
      const ctx = createContext();
      const r = reviewRun(ctx, placeKey(ctx), opts(o), command);
      print(r.lines);
      process.exit(r.status);
    });
  runOptions(review.command('serve <command...>').description('container を起こしたままにして、名と IP を出す（動かして試す。止めるのは roster review stop）'))
    .action((command: string[], o: { repo?: string, image?: string, memory?: string }) => {
      const ctx = createContext();
      print(reviewServe(ctx, placeKey(ctx), opts(o), command));
    });
  review.command('stop [name]').description('この課題の container を止める（名を書かなければ、全て）')
    .action((name: string | undefined) => {
      const ctx = createContext();
      const stopped = reviewStop(ctx, placeKey(ctx), name);
      print(stopped.length === 0 ? ['止める container は無い'] : stopped.map(n => `止めた: ${n}`));
    });
  review.command('build [kind]').description('レビューの container の image を作る（無ければ。既定は全て）')
    .action((kind: string | undefined) => {
      const ctx = createContext();
      const kinds = kind === undefined ? Object.keys(REVIEW_IMAGES) as ReviewImage[] : [imageOption(kind) as ReviewImage];
      const out = kinds.flatMap(k => ensureImage(ctx, k));
      print(out.length === 0 ? ['image はもうある'] : out);
    });
  review.command('clean [key]').description('課題のレビューの場所を消す（Key を書かなければ、名簿に居ない課題の場所のうち 1 時間より古い物）')
    .action((key: string | undefined) => {
      const ctx = createContext();
      if (key !== undefined) {
        const removed = removePlace(ctx, key);
        print([removed === undefined ? `${key} のレビューの場所は無い` : `消した: ${removed}`]);
        return;
      }
      const out = pruneReview(ctx, k => readRole(ctx, staffKey(k)) !== undefined);
      print(out.length === 0 ? ['消す場所は無い'] : out);
    });
}

/** --image の値を確かめる。 */
function imageOption(value: string | undefined): ReviewImage | undefined {
  if (value === undefined) return undefined;
  if (!(value in REVIEW_IMAGES)) throw new TpmError(`--image は ${Object.keys(REVIEW_IMAGES).join('・')} のどれか: ${value}`);
  return value as ReviewImage;
}

/** 打ったメンバーの、レビューの場所の Key（Staff Engineer メンバーなら、見ている課題の Key）。 */
function placeKey(ctx: Context): string {
  const key = keyOf(ctx.env);
  if (key === undefined) throw new TpmError('レビューの場所は、課題のメンバーと Staff Engineer メンバーから使います（$ROSTER_KEY がありません）');
  return isStaffKey(key) ? subjectOfStaffKey(key) : key;
}
