// Runs the real speech and translation models: node tools/test-speech.mjs [more arguments for Playwright]
// It downloads up to 1.7 GB the first time, into .speech-models/ or the folder that NOVACUT_MODELS names.
// NOVACUT_RECORD=1 also writes what they answered to tests/speech/heard.json, which the ordinary tests use.
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { status } = spawnSync(process.execPath, [join(root, 'node_modules/@playwright/test/cli.js'), 'test', 'tests/real-speech.spec.js', '--project=desktop', '--workers=1', ...process.argv.slice(2)],
  { cwd: root, stdio: 'inherit', env: { NOVACUT_MODELS: join(root, '.speech-models'), ...process.env } });
process.exit(status ?? 1);
