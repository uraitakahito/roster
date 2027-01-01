// 利用者（HUMAN）を指す、サービスの間の値（内の名）。利用者の役の名を CEO から HUMAN に替えた時（local-78）、人の目に出ない値は替えずに残した
// （castlist・artifact-shelf・message-records の release と移しを要らなくするため。local-78 の plan-2 の 1）。roster が書く今の値は human で、
// サービスへ送る所と、名簿の上の者の印を書く所だけが、ここの値を使う。読む所は renamed.ts の currentValue で human に寄せる。
// cli/src で、この値の字を持つのは、この file と renamed.ts と命令の別名の宣言だけ（試験が見る）。

/** 利用者を指す、サービスの間の値（castlist の待ちの種類・artifact-shelf の返事の相手・名簿の上の者の印 `boss` とラベル `tpm.boss`）。 */
export const WIRE_HUMAN = 'ceo';
