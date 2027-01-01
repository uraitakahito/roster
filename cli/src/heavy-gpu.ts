// 撮りの描きの重さの測り（local-91 の B-2）。Chrome の GPU の重さは 1 分の load に出ないので、sudo 無しで読める GPU の使用率
// （ioreg の IOAccelerator の "Device Utilization %"）を、撮りの回の始まりと終わりに記録へ残す。線には使わない（DevOps が後で線を決める測り）。
import { execFileSync } from 'node:child_process';

/** ioreg の出力から、GPU の使用率（%）を読む。いくつもの GPU があれば大きい方。読めなければ undefined。 */
export function gpuOf(text: string): number | undefined {
  const values = [...text.matchAll(/"Device Utilization %"=(\d+)/g)].map(m => Number(m[1]));
  return values.length === 0 ? undefined : Math.max(...values);
}

/** 今の GPU の使用率（%）。macOS で ioreg が 1 秒の内に読めた時だけ（ほかは undefined。測れないだけで、撮りは止めない。記録の鍵の外で読む）。 */
export function readGpu(): number | undefined {
  if (process.platform !== 'darwin') return undefined;
  try {
    return gpuOf(execFileSync('ioreg', ['-r', '-d', '1', '-c', 'IOAccelerator'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 1000 }));
  }
  catch {
    return undefined;
  }
}
