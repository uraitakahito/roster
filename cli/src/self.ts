// この session は誰か: roster が起こす時に渡す Key と役を、ここだけで読む（t-wr54 の PR 1）。
// ほかの file は $ROSTER_KEY・$ROSTER_ROLE を直に読まない（cli/eslint.config.mjs の規則が止める）。読む所を 1 つにして、
// TPM メンバーも名簿の行にする時（PR 2）に、判じを替える所をここだけにする。
import { envOf } from './env.ts';
import { ROLE_NAMES, type RoleName } from './protocol.ts';

/** この session の名乗り（roster が起こした時に渡した Key と役）。 */
export interface Self {
  /** 名簿の Key（$ROSTER_KEY。空の字は無し）。無ければ TPM メンバーか、roster が起こしていない session。 */
  readonly key: string | undefined
  /** 役（$ROSTER_ROLE が役の名の時だけ）。無ければ TPM メンバーか、roster が起こしていない session。 */
  readonly role: RoleName | undefined
  /** $ROSTER_ROLE の字そのまま（役の名でない字も。記録に写す時と、何かの役が付いているかを見る時に使う）。 */
  readonly roleText: string | undefined
}

/** 環境から、この session の名乗りを読む。 */
export function selfOf(env: NodeJS.ProcessEnv): Self {
  const key = envOf(env, 'KEY');
  const roleText = envOf(env, 'ROLE');
  const role = (ROLE_NAMES as string[]).includes(roleText ?? '') ? roleText as RoleName : undefined;
  return { key, role, roleText };
}

/** 打ったメンバーの役。$ROSTER_ROLE が役の名でなければ、TPM メンバーか、roster が起こしていない session。 */
export const roleOf = (env: NodeJS.ProcessEnv): RoleName | undefined => selfOf(env).role;

/** 名簿の Key（$ROSTER_KEY）。無ければ TPM メンバーか、roster が起こしていない session。 */
export const keyOf = (env: NodeJS.ProcessEnv): string | undefined => selfOf(env).key;

/** メンバーの session か（$ROSTER_KEY がある）。 */
export const isMemberSession = (env: NodeJS.ProcessEnv): boolean => keyOf(env) !== undefined;
