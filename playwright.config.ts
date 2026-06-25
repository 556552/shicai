import { defineConfig } from '@playwright/test'

const port = Number(process.env.E2E_PORT ?? 4186)
const serverTimeout = Number(process.env.E2E_SERVER_TIMEOUT ?? 45_000)

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 30_000,
  use: {
    baseURL: `http://127.0.0.1:${port}`,
  },
  webServer: {
    command: `MOBILE_PORT=${port} MOBILE_ACCESS_PASSWORD=e2e-test npm run mobile:server`,
    url: `http://127.0.0.1:${port}/api/health`,
    reuseExistingServer: !process.env.CI,
    timeout: serverTimeout,
  },
})
