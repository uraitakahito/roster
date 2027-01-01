// 課題管理の口。課題を読む（題・状態・本文・コメント）・課題に記録（コメント）を書く・課題を進行中にする・課題を閉じる、の 4 つを、道具（Jira・GitHub の Issue・local-issues の課題）ごとの形に写す。
// 誰が・いつ・どの種類を書くかは、この上の層（決まり）が持つ。

/** 記録の種類（1 行目の【】の中）。 */
export const NOTE_KINDS = ['提案', '計画', '結果', '監査', 'レビュー', '文書の修正', '確認', '決定'] as const;
/** 記録の種類の 1 つ。 */
export type NoteKind = typeof NOTE_KINDS[number];

/** 記録に載せるリンク 1 つ（`label: URL` の 1 段落になる）。 */
export interface NoteLink {
  label: string
  url: string
}

/**
 * 記録 1 件。1 行目は`【<種類>】<メンバー>: <一言>`。続けてリンク（label: URL）、要点（1 点 1 段落・3 つまで）。
 * 中身はページに書き、記録には写さない。
 */
export interface Note {
  kind: NoteKind
  /** 書いたメンバー（Software Engineer・TPM・DevOps Engineer）。書き手のアカウントはいつも HUMAN なので、字で書く。 */
  role: string
  summary: string
  links: NoteLink[]
  points: string[]
}

/** 課題から読んだコメント 1 件（view が返す）。 */
export interface TrackerComment {
  id: string
  /** 段落を改行でつないだ字。 */
  text: string
  /** 書いた人（読めたときだけ）。 */
  author?: string
  /** 書いた時刻（道具が返す字のまま）。 */
  created?: string
}

/** 課題 1 件の中身（roster issue view が出す）。 */
export interface TrackerIssue {
  key: string
  /** 道具の名（Jira・GitHub の Issue）。 */
  tool: string
  title: string
  status: string
  /** 課題のページ（道具が返すときだけ）。 */
  url?: string
  /** 本文。段落を改行でつないだ字。 */
  body: string
  comments: TrackerComment[]
  /** 写しを読んだ時だけ: 囲いの外で課題を読んだ時刻（今の中身ではない。tracker/outside.ts）。 */
  copiedAt?: string
}

/** start が替えなかった訳: 進行中・済み・状態の種類が読めない・道具が「進行中」を持たない（GitHub の Issue）。 */
export type StartSkip = 'started' | 'done' | 'unknown' | 'unsupported';

/** start の結果。 */
export interface StartResult {
  /** 前の状態の名（読めなければ空）。 */
  from: string
  /** 替えた（dryRun なら、替えるはずだった）か。 */
  changed: boolean
  /** 替えなかった訳（changed が false の時）。 */
  skipped?: StartSkip
}

/** close の結果。済んだ課題（Jira の状態の種類が done・GitHub の closed）は替えない（打ち直しを何度打っても同じ結果にする）。 */
export interface CloseResult {
  /** 前の状態の名（読めなければ空）。 */
  from: string
  /** 替えたか（false はもう済み）。 */
  changed: boolean
}

/**
 * 課題管理の口。道具ごとの adapter（`jira.ts`・`github.ts`・`local.ts`）と、Key の形でそれを選ぶ `routed.ts` がこの形を持つ。
 * 読む・書く手は Promise を返す（local-issues の課題（道具 local）は、生成した client で送るため。t-ga44）。owns は Key の形を見るだけなので同期のまま。
 */
export interface Tracker {
  /** この道具の課題の Key か。 */
  owns(key: string): boolean
  /** 課題の題・状態・本文・コメントを読む。 */
  view(key: string): Promise<TrackerIssue>
  /**
   * 記録（コメント）を持つ道具の Key か。持たない道具（local-issues の課題）は false を返し、記録を書く側（commands/messages.ts の record）が書かない。
   * 持たなければ、持つとみなす。
   */
  keepsNotes?(key: string): boolean
  /** 課題に記録を 1 件書く。 */
  comment(key: string, note: Note): Promise<void>
  /**
   * 記録を GitHub の repo（会社の物でありうる）へ書く道具なら、書く先の repo（`owner/repo`。comment はこの repo へ `-R` で書く）。書く前に、記録の字を
   * この repo を的にしてローカルの課題に照らす（commands/messages.ts の record。AI-119 の段 8・t-24xf）。GitHub へ書かない道具（Jira）は持たないか undefined。
   * 書く先を読めない時は誤りにする（書かない）。
   */
  githubRepo?(key: string): Promise<string | undefined>
  /**
   * 課題を進行中にする。まだ始まっていない課題（Jira の To Do・未着手）だけを替え、進行中・済みの課題は替えない。
   * dryRun なら、状態を読むだけで替えない（替えるはずだったかを返す）。
   */
  start(key: string, dryRun?: boolean): Promise<StartResult>
  /** 課題を済みにする。もう済んだ課題は替えない。 */
  close(key: string): Promise<CloseResult>
}

/** 同期の手（acli・gh を打つ adapter）を Promise にする。投げた誤りは reject にする（呼ぶ側の await と catch でそろえて受ける）。 */
export const settle = <T>(run: () => T): Promise<T> => new Promise<T>(resolve => resolve(run()));

/** 要点の数の上限。 */
export const MAX_POINTS = 3;

/** 記録の 1 行目。 */
export const noteHead = (note: Note): string => `【${note.kind}】${note.role}: ${note.summary}`;
