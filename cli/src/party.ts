// メンバーの組（名簿の Key と、起こした回）。送った記録の送り手・受け手と、配りの受け手の名（mail.ts）の元。
import { envOf } from './env.ts';
import { keyOf } from './self.ts';

/**
 * 送り手・受け手のメンバー: 名簿の Key（TPM メンバーは tpm）と、起こしの id（$ROSTER_LAUNCH・名簿の launch。castlist を設定した時だけある）。
 * 配りの受け手の名（mail.ts の recipientName）は、この組から作る（起こしの id が入るので、前の session 宛ての物を、起こし直したメンバーは受け取らない）。
 */
export interface Party {
  key: string
  launch?: string
}

/** TPM メンバーの名（Party の key）。 */
export const TPM_PARTY = 'tpm';

/** 自分のメンバー（$ROSTER_KEY が無ければ TPM メンバー）。 */
export function selfParty(env: NodeJS.ProcessEnv): Party {
  const launch = envOf(env, 'LAUNCH');
  return { key: keyOf(env) || TPM_PARTY, ...(launch ? { launch } : {}) };
}
