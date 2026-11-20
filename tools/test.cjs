const {spawnSync} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const files = fs.readdirSync(path.join(root, 'tests')).filter(f => f.endsWith('.test.mjs')).map(f => 'tests/' + f);
const testEnv = {...process.env};
for (const key of ['FILINGS_RETRY_POLICY','FILINGS_PROVIDER','DEEPSEEK_MODEL','DEEPSEEK_BASE_URL','DEEPSEEK_API_KEY','MIMO_MODEL','MIMO_BASE_URL','MIMO_API_KEY','APP_ORIGIN']) delete testEnv[key];
const result = spawnSync(process.execPath, ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', '--test', ...files], {
  cwd: root, stdio: 'inherit', windowsHide: true,
  env: {...testEnv, NODE_ENV: 'test', ENABLE_ZAI: 'false', NODE_OPTIONS: [process.env.NODE_OPTIONS, '--import=tsx'].filter(Boolean).join(' ')}
});
if (result.error) throw result.error;
process.exit(result.status ?? 1);
