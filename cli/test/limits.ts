// 試験の時間の限り（AI-68。HUMAN が決めた案 A）。
// 限りは、止まった試験を見つけるための物。速さを測る物ではない。
// 実の process（git・bin/roster・node・sh・Chrome）を起こして終わりを待つ試験は、負荷が高い時（10 コアに load 60〜116）、
// CPU の順番待ちだけで既定の 5 秒（Chrome の試験は 60 秒）を越えて落ちた。試験の中からは除けない。
// そういう試験を 1 つでも持つ file は、頭で vi.setConfig({ testTimeout: PROCESS_TIMEOUT }) を打ち、何の process を起こすかを注に書く。
// 持たない file には打たない（5 秒を越えたら、試験かコードの誤りを探す）。
// 試験の中でわざと待つ（間を空けて試し直す・切れるのを待つ）試験は、待つ長さに合わせた限りを試験ごとに書く。
// file に PROCESS_TIMEOUT を打った file では、試験ごとの限りをそれより短くしない。
// file の書き込みの待ちは、限りを延ばさずに除く: CI（.github/workflows/test.yml）は一時の物を tmpfs（TMPDIR=/dev/shm）に置く。
// disk に置いた回に、file を多く書く試験（1 試験で 113〜242 回）が 5 秒を越えて落ちた。disk の詰まりと見立てた（t-8xns）。

/** 実の git・roster の process を起こして待つ試験の限り（ミリ秒）。環境が混んでいる時の測りで、空いている時の数倍（2.5〜6.6 秒）になった。 */
export const PROCESS_TIMEOUT = 30_000;

/** 本物の Chrome を起こす試験の限り（ミリ秒）。figureShot は図 1 つに Chrome を 3 度起こし、環境が混んでいる時は 1 度に 6〜50 秒かかった。 */
export const CHROME_TIMEOUT = 180_000;
