// メンバーの組（名簿の Key と、起こした回）。送った記録の送り手・受け手と、配りの受け手の名（mail.ts）の元。
import { envOf } from './env.ts';
import { isTpmRole, type RoleName } from './protocol.ts';
import { rowKeyOf, tpmRoleOf } from './self.ts';

/**
 * 送り手・受け手のメンバー: 名簿の Key と、起こしの id（$ROSTER_LAUNCH・名簿の launch。castlist を設定した時だけある）。
 * 配りの受け手の名（mail.ts の recipientName）は、この組から作る（起こしの id が入るので、前の session 宛ての物を、起こし直したメンバーは受け取らない）。
 * TPM 側の行（TPM メンバー・Director）は起こしの id を付けない: 起こし直した TPM メンバーが、前の回に宛てて届いていなかった物を受け取る（t-wr54）。
 */
export interface Party {
  key: string
  launch?: string
}

/** Director の無い組織の TPM メンバーの名簿の Key（roster start が書く）。roster が起こしていない session（HUMAN の terminal など）の組も、この名にする。 */
export const TPM_PARTY = 'tpm';

/** 名簿の行の組（TPM 側の行は起こしの id を付けない）。 */
export const partyOf = (record: { key: string, role: RoleName, launch?: string }): Party =>
  ({ key: record.key, ...(record.launch === undefined || isTpmRole(record.role) ? {} : { launch: record.launch }) });

/** 自分のメンバー（roster が起こしていない session は TPM_PARTY）。TPM 側の行は起こしの id を付けない。 */
export function selfParty(env: NodeJS.ProcessEnv): Party {
  const key = rowKeyOf(env);
  const launch = envOf(env, 'LAUNCH');
  return { key: key ?? TPM_PARTY, ...(launch && key !== undefined && tpmRoleOf(env) === undefined ? { launch } : {}) };
}
