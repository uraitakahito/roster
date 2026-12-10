// メンバーを起こす model・effort・permissionMode・compactWindow を決める。TPM メンバーの起こす 1 行・TPM メンバーの状態の表示・メンバーを起こす所が、どれもここを通る。
import { ROLES, TPM_SETTINGS, type RoleName, type RoleSettings } from './protocol.ts';
import { TpmError } from './skill-sets.ts';
import { type EnvName, envName, envOf } from './env.ts';

/** 人ごとの既定を書く環境変数（すべてのメンバーに効く。COMPACT_WINDOW は TPM メンバーには効かない）。 */
export const SETTINGS_ENV = { model: 'MODEL', effort: 'EFFORT', permissionMode: 'PERMISSION_MODE', compactWindow: 'COMPACT_WINDOW' } as const satisfies Record<keyof RoleSettings, EnvName>;

/** 1 つの層で決めた値（書かなかった欄は undefined）。 */
export type SettingsLayer = { [K in keyof RoleSettings]?: string | undefined };

/** 欄ごとの旗の名（どこから来た値かを誤りの字に添えるため）。 */
const FLAGS = { model: '--model', effort: '--effort', permissionMode: '--permission-mode', compactWindow: '--compact-window' } as const satisfies Record<keyof RoleSettings, string>;

/** env に書いてある（空でない）SETTINGS_ENV の名前と値。roster start が起こす claude の環境変数（--print の 1 行では頭）に写し、TPM メンバーとそのメンバーに届ける。 */
export function presentSettingsEnv(env: NodeJS.ProcessEnv): [string, string][] {
  return Object.values(SETTINGS_ENV).flatMap((name) => {
    const value = envOf(env, name);
    return value === undefined ? [] : [[envName(name), value] as [string, string]];
  });
}

/**
 * 欄ごとに、旗・config のメンバーの欄・環境変数（SETTINGS_ENV）・コードの既定 の順に、先に値がある物を使う。
 * role の 'tpm' は TPM メンバー（コードの既定は TPM_SETTINGS）。環境変数の空の字は書かなかったものとみなす。
 * model は claude- で始まる id だけを受け、別名なら、どこから来た値かを添えて止める。
 * compactWindow は、どこにも無ければ欄を持たない（コードの既定は空）。在れば 200000 以上の整数だけを受け、ほかは、どこから来た値かを添えて止める。
 * TPM メンバーは compactWindow を読まない（この段では TPM メンバーの窓を替えない。t-ytmq の plan-6）。
 */
export function resolveSettings(role: RoleName | 'tpm', layers: { flags?: SettingsLayer, config?: SettingsLayer | undefined, env: NodeJS.ProcessEnv }): RoleSettings {
  const defaults: RoleSettings = role === 'tpm' ? TPM_SETTINGS : ROLES[role].defaults;
  const layered = (field: keyof RoleSettings): string | undefined =>
    layers.flags?.[field] ?? layers.config?.[field] ?? envOf(layers.env, SETTINGS_ENV[field]);
  const where = (field: keyof RoleSettings): string =>
    layers.flags?.[field] !== undefined ? FLAGS[field] : layers.config?.[field] !== undefined ? `config.jsonc の ${role}.${field}` : `$${envName(SETTINGS_ENV[field])}`;
  const model = layered('model') ?? defaults.model;
  if (!model.startsWith(MODEL_ID)) {
    throw new TpmError(`${where('model')} の model「${model}」は、${MODEL_ID} で始まる id にしてください（opus・sonnet・haiku・opus[1m] などの別名は受けない。起こした model を castlist に残す時、別名では何の model か決まらないため）`);
  }
  const settings = { model, effort: layered('effort') ?? defaults.effort, permissionMode: layered('permissionMode') ?? defaults.permissionMode };
  if (role === 'tpm') return settings;
  const compactWindow = layered('compactWindow') ?? defaults.compactWindow;
  if (compactWindow === undefined) return settings;
  if (!WINDOW.test(compactWindow) || Number(compactWindow) < MIN_COMPACT_WINDOW) {
    throw new TpmError(`${where('compactWindow')} の compactWindow「${compactWindow}」は、${MIN_COMPACT_WINDOW} 以上の整数（数字だけ）にしてください（窓は 200k より下げない。Claude Code は使えない値を黙って無視するため、roster が断る）`);
  }
  return { ...settings, compactWindow };
}

/** model の id の頭。別名（opus など）を断るために見る。 */
const MODEL_ID = 'claude-';

/** 自動の圧縮の窓の下限（Claude Code の下限は 100000 だが、賢さを落とさないため 200k より下げない。t-ytmq の result-1）。 */
const MIN_COMPACT_WINDOW = 200000;

/** 窓の字（数字だけ。頭の 0 は書かない）。 */
const WINDOW = /^[1-9][0-9]*$/;
