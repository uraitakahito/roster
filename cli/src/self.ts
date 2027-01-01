// この session は誰か: roster が起こす時に渡す Key と役を、ここだけで読む（t-wr54）。
// ほかの file は $ROSTER_KEY・$ROSTER_ROLE を直に読まない（cli/eslint.config.mjs の規則が止める）。
// TPM メンバーと Director も名簿の行で、Key（tpm・director など）と役（tpm・director）を持つ（PR 2）。
// 「メンバーか TPM 側か」は役で決める: keyOf・roleOf はメンバーの Key と役だけを返し、TPM 側では undefined を返す。
import { envOf } from './env.ts';
import { isTpmRole, ROLE_NAMES, type RoleName, type TpmRole } from './protocol.ts';

/** この session の名乗り（roster が起こした時に渡した Key と役）。 */
export interface Self {
  /** 名簿の Key（$ROSTER_KEY。空の字は無し）。TPM 側の行の Key も入る。無ければ roster が起こしていない session（HUMAN の terminal など）。 */
  readonly key: string | undefined
  /** 役（$ROSTER_ROLE が役の名の時だけ）。TPM 側の役（tpm・director）も入る。 */
  readonly role: RoleName | undefined
  /** $ROSTER_ROLE の字そのまま（役の名でない字も。記録に写す時に使う）。 */
  readonly roleText: string | undefined
}

/** 環境から、この session の名乗りを読む。 */
export function selfOf(env: NodeJS.ProcessEnv): Self {
  const key = envOf(env, 'KEY');
  const roleText = envOf(env, 'ROLE');
  const role = (ROLE_NAMES as string[]).includes(roleText ?? '') ? roleText as RoleName : undefined;
  return { key, role, roleText };
}

/** TPM 側の役（tpm・director）。メンバーと、roster が起こしていない session では undefined。 */
export const tpmRoleOf = (env: NodeJS.ProcessEnv): TpmRole | undefined => {
  const { role } = selfOf(env);
  return isTpmRole(role) ? role : undefined;
};

/** 打ったメンバーの役。TPM 側（TPM メンバー・Director）と、roster が起こしていない session では undefined。 */
export const roleOf = (env: NodeJS.ProcessEnv): RoleName | undefined => tpmRoleOf(env) === undefined ? selfOf(env).role : undefined;

/** メンバーの名簿の Key。TPM 側（TPM メンバー・Director）と、roster が起こしていない session では undefined。 */
export const keyOf = (env: NodeJS.ProcessEnv): string | undefined => tpmRoleOf(env) === undefined ? selfOf(env).key : undefined;

/** 自分の名簿の行の Key（メンバーも TPM 側も）。roster が起こしていない session では undefined。 */
export const rowKeyOf = (env: NodeJS.ProcessEnv): string | undefined => selfOf(env).key;

/** メンバーの session か（メンバーの Key がある）。 */
export const isMemberSession = (env: NodeJS.ProcessEnv): boolean => keyOf(env) !== undefined;

/** メンバーの役が付いているか（役の名でない字も、TPM 側の役でなければ付いていると読む）。roster review allow など、TPM 側と HUMAN の terminal だけが打つ命令が見る。 */
export const hasMemberRole = (env: NodeJS.ProcessEnv): boolean => {
  const { roleText } = selfOf(env);
  return roleText !== undefined && !isTpmRole(roleText);
};
