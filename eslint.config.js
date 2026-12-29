import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

const typeCheckedWarningRules = Object.fromEntries(
  tseslint.configs.recommendedTypeCheckedOnly
    .flatMap((config) => Object.entries(config.rules ?? {}))
    .map(([name, rule]) => {
      const [severity, ...options] = Array.isArray(rule) ? rule : [rule]
      return [name, severity === 'off' || severity === 0 ? rule : ['warn', ...options]]
    }),
)

export default defineConfig([
  globalIgnores(['dist', 'playwright-report', 'server-data', 'test-results', 'src-tauri/target']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      globals: globals.browser,
    },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    extends: [tseslint.configs.recommendedTypeCheckedOnly],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    // 仅测试替身保留存量类型告警，未处理的 Promise 在测试中也要阻断。
    files: ['src/**/*.test.{ts,tsx}'],
    rules: { ...typeCheckedWarningRules, '@typescript-eslint/no-floating-promises': 'error' },
  },
  {
    // 纯重导出入口没有组件状态；Fast Refresh 的组件边界规则在 barrel 文件上属于误报。
    files: ['src/ui/native.tsx'],
    rules: {
      'react-refresh/only-export-components': 'off',
    },
  },
  {
    files: ['server/**/*.mjs', 'shared/**/*.mjs', 'scripts/**/*.mjs'],
    extends: [js.configs.recommended],
    languageOptions: {
      globals: globals.node,
    },
    rules: {
      // 中文注释：先保留服务端潜在运行时错误的阻断检查，历史风格问题以警告渐进治理。
      'no-regex-spaces': 'warn',
      'no-unused-vars': 'warn',
      'no-useless-assignment': 'warn',
      'preserve-caught-error': 'warn',
    },
  },
])
