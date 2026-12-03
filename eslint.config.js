import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['packages/sdk/template/**', '**/dist/**', '**/coverage/**', 'node_modules/**', '.tmp-test*/**'] },
  ...tseslint.configs.recommended,
);
