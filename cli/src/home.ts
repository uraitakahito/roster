// 家の folder の path を縮める（外へ送る字・画面に出す字に、HUMAN の名の入った path を出さないため）。

/** `/Users/<名>`・`/home/<名>` を `~` にする。 */
export const shortenHome = (text: string): string => text.replaceAll(/\/(?:Users|home)\/[^/\s]+(?=\/|$|\s)/g, '~');
