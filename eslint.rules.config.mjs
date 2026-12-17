import securityRules from '@firebase/eslint-plugin-security-rules';

export default [
  { ignores: ['dist/**/*'] },
  securityRules.configs['flat/recommended'],
];
