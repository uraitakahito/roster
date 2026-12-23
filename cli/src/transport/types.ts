// 居場所の口。メンバーが動く居場所を、道具（herdr など）に頼む時の形。
// 口は 2 つに分ける: 動かす口（Runtime。起こす・生き死に・画面を読む・閉じる）と、見せる口（Display。題・説明・色・状態）。
// 動かす口が落ちたら命令は止まる。見せる口は飾りなので、落ちても命令を止めない（呼ぶ側は status.ts の present を通す）。
// 宛先は「<口の名>:<道具の中の名>」（herdr は herdr:ai_ai-95、試験の口は file:3）。どの口に頼むかは、宛先の頭で選ぶ（Ports）。
import { TpmError } from '../skill-sets.ts';

/**
 * 起こそうとした居場所と同じ名の居場所が、もう動いている（居場所を名で指す口が投げる。居場所は作っていない）。
 * 道具が答えない・起こした後に落ちた、とは分ける（起こす側が、起こす前に書いた名簿の行を戻してよいのは、この時だけ）。
 */
export class NameTaken extends TpmError {}

/** 居場所。address は宛先（口が決める字。herdr:ai_ai-95 など）。 */
export interface Workspace {
  address: string
  title: string
}

/** 起こす居場所。 */
export interface LaunchSpec {
  title: string
  /** 居場所の名の元（名簿の Key）。居場所を名で指す口（herdr）が、宛先を作るのに使う。 */
  name?: string
  /** project の folder の path。居場所を名で指す口（herdr）が、名の頭に folder の名を足す（同じ道具を使う別の project の、同じ Key のメンバーと名を分ける）。 */
  project?: string
  cwd: string
  /** 居場所で動かす命令。 */
  command: string
  /** 題の下に出す説明（頼みの中身など）。 */
  description?: string
}

/** 居場所を動かす口。 */
export interface Runtime {
  /** 居場所を作り、命令を動かす。宛先を返す。 */
  launch(spec: LaunchSpec): string
  /** 居場所の一覧（道具によっては、見える範囲だけ）。名指した 1 つが在るかは alive で聞く。 */
  list(): Workspace[]
  /** 居場所の UUID → 宛先と題。持たない口もある。 */
  workspacesById?(): Map<string, Workspace>
  /** その UUID の居場所が、workspacesById の見る範囲に入るか。持たない口は、みな入る（herdr は、今の core の分だけを見る）。 */
  sees?(uuid: string): boolean
  /** その宛先の居場所が今あるか。道具が答えない時は、無いと決めずに誤りで止まる（在る居場所を、無いとして名簿から消さないため）。 */
  alive(address: string): boolean
  /** 居場所の画面の字。 */
  read(address: string): string
  /** 居場所を閉じる。 */
  stop(address: string): void
  /**
   * 終わった居場所の残りを片付ける（道具が、終わった居場所を一覧に残す時だけ持つ。herdr は、窓で閉じた・命令が終わった terminal を残す）。
   * 生きている居場所には触れない。片付けた物があれば true。
   */
  clear?(address: string): boolean
  /**
   * この process が居る居場所の宛先を、道具に聞く。
   * roster が起こさないメンバー（TPM メンバー・Auditor）が名乗る時と、名簿に自分の宛先が無い時だけ使う（ふだんは名簿の宛先を読む。messages.ts の ownAddress）。
   */
  self(): string
  /** この process が居る居場所の印を、環境変数から読む（道具には聞かない）。無ければ undefined。名乗った居場所と同じかを、後の命令が照らす。 */
  seat(env: NodeJS.ProcessEnv): string | undefined
  /**
   * この process が居る居場所の、セッションの台帳（castlist）に登録する id。持たない口もある（登録に居場所を足さず、落ちた session の突き合わせもしない）。
   * 道具が答えなくても誤りにしない（読めた物だけを返す。session の登録を止めないため）。
   */
  identity?(env: NodeJS.ProcessEnv): Identity
}

/**
 * セッションの台帳に登録する、居場所の id。kind は道具ごとの種類（付随する id の種類の頭。herdr は `herdr.terminal`）。
 * ref は今の宛先（道具の起こし直しで替わりうる）、uuid は居場所を復元しても残る id。読めなかった物は無い。
 */
export interface Identity {
  kind: string
  ref?: string
  uuid?: string
}

/**
 * 居場所に見せる物。書いた欄だけを替える。
 * description は、string なら替え、null なら消す（書かなければ触らない）。
 */
export interface View {
  title?: string
  description?: string | null
  /** 左の端の帯の色。役割の色の名（`Amber` など）で渡る。口ごとに、出せる形へ写す。 */
  color?: string
  /** 役割の印（絵文字。`🛠` など）。色を出せない口（herdr）が、題の頭に付ける。 */
  mark?: string
  /** 状態の字（model と effort）。 */
  model?: string
  /** 状態の字（誰が何を待っているか）。 */
  wait?: string
}

/** 居場所に見せる口。 */
export interface Display {
  /** 居場所に見せる。見せられなければ誤りで止まる（止めないのは呼ぶ側）。状態（model・wait）を、自分の居場所にしか出せない口もある。 */
  present(address: string, view: View): void
  /** URL を、名指した居場所で開いて人に見せる。 */
  open(address: string, url: string): void
}

/** 口 1 つ（動かす口と見せる口の組）。 */
export interface Port {
  runtime: Runtime
  display: Display
}

/** 口の表。 */
export interface Ports {
  /** 新しい居場所を起こす口（設定の transport で決まる）。 */
  launch: Port
  /**
   * この process が居る居場所の口。名簿・tpm.jsonc に自分の宛先がまだ無い時（名乗る TPM メンバー・Auditor）に、自分の宛先を聞く先。
   * 環境変数の印（Runtime の seat）で選び、設定の transport では決めない（印で選べない時だけ、起こす口）。
   */
  here(env: NodeJS.ProcessEnv): Port
  /** 宛先の頭（herdr:・file:）で口を選ぶ。その頭の口が無ければ誤りで止まる。 */
  of(address: string): Port
}
