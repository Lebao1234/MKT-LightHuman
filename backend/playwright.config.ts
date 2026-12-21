import { defineConfig } from '@playwright/test';
import { API_PORT, BASE_URL } from './tests/api/support/env';

/**
 * Test API (không dùng trình duyệt): `npm run test:api` trong thư mục backend.
 * Cần Postgres test đang chạy — xem tests/api/README.md.
 */
export default defineConfig({
  testDir: './tests/api',
  // Dùng chung một DB nên chạy tuần tự cho kết quả ổn định
  workers: 1,
  fullyParallel: false,
  timeout: 30_000,
  reporter: [['list'], ['html', { outputFolder: 'tests/api/.report', open: 'never' }]],
  outputDir: 'tests/api/.results',
  use: { baseURL: BASE_URL },
  webServer: {
    command: 'npx ts-node --transpile-only tests/api/support/start-server.ts',
    url: `${BASE_URL}/`,
    timeout: 180_000,
    reuseExistingServer: false,
    stdout: 'pipe',
    stderr: 'pipe',
    env: { TEST_API_PORT: String(API_PORT) },
  },
});
