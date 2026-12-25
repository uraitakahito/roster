// uraitakahito/hello-typescript-vitest の設定をもとにする。
import eslint from '@eslint/js';
import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';
import stylistic from '@stylistic/eslint-plugin';
import globals from 'globals';
import tsdoc from 'eslint-plugin-tsdoc';

export default defineConfig(
  // gen/ は cli/gen/gen.sh が作った client（生成した TS と build した JS）。手で直さないので見ない。
  {
    ignores: ['node_modules/**', 'eslint.config.mjs', 'gen/**'],
  },

  eslint.configs.recommended,
  tseslint.configs.recommendedTypeChecked,
  stylistic.configs.recommended,

  {
    languageOptions: {
      globals: {
        ...globals.node,
      },
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },

  {
    rules: {
      '@stylistic/semi': ['error', 'always'],
      // 生成した client（cli/gen/）は、castlist・置き場・メッセージの記録の前の名（「アクター」）の操作と欄に @deprecated を付ける。
      // 前の名は、それぞれの次の版（castlist 5.0.0・artifact-shelf 2.0.0・pagetray 4.0.0）で消えるので、呼ばない（t-2gjz）。
      '@typescript-eslint/no-deprecated': 'error',
    },
  },

  // この session の Key と役（$ROSTER_KEY・$ROSTER_ROLE）は src/self.ts だけで読む（t-wr54）。ほかの file は self.ts の
  // selfOf・keyOf・roleOf を使う。読む所を 1 つにして、判じを替える時に漏れが出ないようにする。
  {
    files: ['src/**/*.ts'],
    ignores: ['src/self.ts'],
    rules: {
      'no-restricted-syntax': ['error',
        {
          selector: "CallExpression[callee.name='envOf'][arguments.1.value=/^(KEY|ROLE)$/]",
          message: '$ROSTER_KEY・$ROSTER_ROLE は src/self.ts の selfOf・keyOf・roleOf で読む',
        },
        {
          selector: "MemberExpression[property.name=/^ROSTER_(KEY|ROLE)$/], MemberExpression[property.value=/^ROSTER_(KEY|ROLE)$/]",
          message: '$ROSTER_KEY・$ROSTER_ROLE は src/self.ts の selfOf・keyOf・roleOf で読む',
        },
        // 名を作る envName('KEY'|'ROLE')（env[envName('KEY')] で読む書き方）と、分ける書き方（const { ROSTER_KEY } = env）も止める。
        // 渡す側（roster start の 1 行・Codex の環境）は、行の上の eslint-disable-next-line で外す（PR 1 の review-4）。
        {
          selector: "CallExpression[callee.name='envName'][arguments.0.value=/^(KEY|ROLE)$/]",
          message: '$ROSTER_KEY・$ROSTER_ROLE は src/self.ts の selfOf・keyOf・roleOf で読む（渡す側は行の上で外す）',
        },
        {
          selector: "Property[key.name=/^ROSTER_(KEY|ROLE)$/], Property[key.value=/^ROSTER_(KEY|ROLE)$/]",
          message: '$ROSTER_KEY・$ROSTER_ROLE は src/self.ts の selfOf・keyOf・roleOf で読む',
        },
      ],
    },
  },

  // /** */ のコメントが TSDoc の形かを見る。字の中の <…> や @ は HTML や TSDoc の tag と読まれるので、`…` で囲む。
  {
    files: ['src/**/*.ts'],
    plugins: { tsdoc },
    rules: {
      'tsdoc/syntax': 'error',
    },
  },
);
