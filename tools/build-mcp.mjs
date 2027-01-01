// Writes mcp/tools.json: the tools of the editor as an agent sees them. They are read from the editor itself, in Chromium.
// A test fails when the file is out of date. Usage: npm run build:mcp
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const browser = await chromium.launch({ executablePath: process.env.PW_CHROMIUM_PATH || undefined });
const page = await browser.newPage();
await page.goto(pathToFileURL(join(root, 'app/index.html')).href);
const tools = await page.evaluate(() => agentTools());
await browser.close();
writeFileSync(join(root, 'mcp/tools.json'), `[\n${tools.map(tool => JSON.stringify(tool)).join(',\n')}\n]\n`);
console.log(`mcp/tools.json: ${tools.length} tools`);
