import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';

export default [
  {
    ignores: ['dist/**/*', 'node_modules/**/*', 'desktop-app/**/*', 'cli/**/*', 'workspaces/**/*'],
  },
  firebaseRulesPlugin.configs['flat/recommended'],
];
