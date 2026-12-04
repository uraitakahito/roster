// 試験の時間の限り（AI-68。Product Manager が決めた案 A）。
// 限りは、止まった試験を見つけるための物。速さを測る物ではない。
// 実の process（git・roster の命令・Chrome）を起こして終わりを待つ試験は、機械が重い時（10 コアに load 60〜116）、
// CPU の順番待ちだけで既定の 5 秒（Chrome の試験は 60 秒）を越えて落ちた。試験の中からは除けない。
// そういう試験の file だけ、頭で vi.setConfig({ testTimeout: PROCESS_TIMEOUT }) を打ち、訳を注に書く。
// process を起こさない試験は 5 秒のまま（遅くなれば、それは試験かコードの誤り）。

/** 実の git・roster の process を起こして待つ試験の限り（ミリ秒）。重い時の測りで、空いている時の数倍（2.5〜6.6 秒）になった。 */
export const PROCESS_TIMEOUT = 30_000;

/** 本物の Chrome を起こす試験の限り（ミリ秒）。figureShot は図 1 つに Chrome を 3 度起こし、重い時は 1 度に 6〜50 秒かかった。 */
export const CHROME_TIMEOUT = 180_000;
