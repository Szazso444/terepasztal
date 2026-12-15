// Attach to the running browser and evaluate snippet files (concatenated into one async function body) in the page.
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');
const args = process.argv.slice(2);
const shot = args.find((a) => a.startsWith('--shot='))?.slice(7);
const outFile = args.find((a) => a.startsWith('--out='))?.slice(6);
const files = args.filter((a) => !a.startsWith('--'));
const browser = await chromium.connectOverCDP('http://127.0.0.1:9222');
const page = browser.contexts().flatMap((c) => c.pages()).find((p) => p.url().includes('5173'));
const body = files.map((f) => readFileSync(f, 'utf8')).join('\n');
const out = await page.evaluate(`(async () => { ${body} })()`);
const text = out === undefined ? '' : typeof out === 'string' ? out : JSON.stringify(out, null, 1);
if (outFile) writeFileSync(outFile, text); else if (text) console.log(text);
if (shot) await page.screenshot({ path: shot });
await browser.close();
