// 口の表を作る。宛先の頭（herdr:ai_ai-95 の herdr）で、頼む口を選ぶ。
import { TpmError } from '../skill-sets.ts';
import type { Port, Ports } from './types.ts';

/** 宛先の頭（`:` の前）。 */
const head = (address: string): string => address.split(':', 1)[0] ?? '';

/** 宛先の頭の口が、表に無い。 */
export class NoPort extends TpmError {}

/**
 * 口の表。table は、宛先の頭 → 口。launch は、新しい居場所を起こす口の頭（設定の transport で決まる）。
 * here は、環境変数に居場所の印（Runtime の seat）を持つ口がただ 1 つなら、その口
 * （設定の transport と違う道具の居場所で名乗る TPM メンバー・Auditor が、自分の居る道具に宛先を聞くように）。
 * 印が無い時と、2 つ以上立つ時は、起こす口。
 * 頭の口が無い宛先（外した道具で起こした居場所の、古い名簿の行など）は、誤りで止まる。
 */
export function portsOf(table: Record<string, Port>, launch: string): Ports {
  const of = (address: string): Port => {
    const port = table[head(address)];
    if (port === undefined) throw new NoPort(`宛先 ${address} の居場所の口がありません（今ある口: ${Object.keys(table).join('・')}）`);
    return port;
  };
  const launchPort = of(`${launch}:`);
  const here = (env: NodeJS.ProcessEnv): Port => {
    const seated = Object.values(table).filter(port => port.runtime.seat(env) !== undefined);
    return seated.length === 1 && seated[0] !== undefined ? seated[0] : launchPort;
  };
  return { launch: launchPort, here, of };
}

/** 動かす口と見せる口を 1 つの物が持つ時の、口の組。 */
export const both = <T extends Port['runtime'] & Port['display']>(port: T): Port => ({ runtime: port, display: port });
