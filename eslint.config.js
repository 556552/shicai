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

const reactCompilerReadinessWarningRules = {
  // 当前 Vite 构建未启用 React Compiler：只把存量 effect 与手工备忘迁移信号降为告警。
  // refs、purity、immutability 等正确性规则继续全局阻断，新代码不能借迁移配置绕过。
  'react-hooks/preserve-manual-memoization': 'warn',
  'react-hooks/set-state-in-effect': 'warn',
}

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
    rules: {
      ...reactCompilerReadinessWarningRules,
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
    // 先让存量问题全部可见且不阻断交付；新代码应逐步消除告警，再按规则提升为 error。
    rules: typeCheckedWarningRules,
  },
  {
    // 这些文件已有明确的 ref 桥接或渲染遥测；仅对现存位置保留告警，其他文件仍由正确性规则阻断。
    files: ['src/MarkdownDisplay.tsx'],
    rules: { 'react-hooks/purity': 'warn', 'react-hooks/refs': 'warn' },
  },
  {
    files: ['src/modules/appGeneratorRoute.tsx', 'src/modules/materialDetailDialog.tsx'],
    rules: { 'react-hooks/immutability': 'warn', 'react-hooks/refs': 'warn' },
  },
  {
    files: ['src/modules/useFeedbackSystem.ts'],
    rules: { 'react-hooks/refs': 'warn' },
  },
  {
    // 仅这些既有入口有意同时导出组件与配套 helper，其他新文件继续由 Fast Refresh 规则阻断。
    files: [
      'src/modules/materialGraphCanvas.tsx',
      'src/modules/materialRelationsPanel.tsx',
      'src/ui/NativeToast.tsx',
      'src/ui/native.tsx',
    ],
    rules: { 'react-refresh/only-export-components': 'warn' },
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
