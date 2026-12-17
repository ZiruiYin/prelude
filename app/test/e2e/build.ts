/**
 * Opens a design in a real browser, presses Build (or sends MESSAGE to the agent),
 * waits for the agent to finish and prints the conversation. This calls the real agent,
 * so it uses your Claude account. Prelude stops afterwards, as its page is closed.
 *
 *   BASE=<the address open.mjs printed> DESIGN=<the design's folder name> npm run e2e:build
 *
 * MODEL picks the model; SHOTS is a folder for screenshots.
 */
import path from 'node:path';
import { chromium } from 'playwright-core';
import type { ProjectDetail } from '../../src/shared/protocol.js';

const base = process.env.BASE?.replace(/\/$/, '');
const project = process.env.DESIGN;
if (!base || !project) throw new Error('Set BASE to the address of Prelude, and DESIGN to the folder name of the design to build.');

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
page.on('pageerror', (error) => console.error('Page error:', error.message));
if (process.env.MODEL) {
  await page.addInitScript((model) => localStorage.setItem('prelude.model', model), process.env.MODEL);
}

try {
  await page.goto(`${base}/#/p/${project}`);
  await page.locator('svg.sheet').waitFor();
  // The agent rewrites the prototype's files as it works; none of that may reload this page.
  await page.evaluate(() => Object.assign(window, { stillHere: true }));
  const finished = page.locator('.entry-done, .entry-error');
  const before = await finished.count();
  if (process.env.MESSAGE) {
    await page.fill('.panel-form textarea', process.env.MESSAGE);
    await page.click('.panel-form button[type="submit"]');
  } else {
    await page.click('.titleblock-build button');
  }
  await page.waitForFunction((count) => document.querySelectorAll('.entry-done, .entry-error').length > count, before, { timeout: 15 * 60_000 });
  await page.waitForTimeout(1500);
  const survived = await page.evaluate(() => (window as { stillHere?: boolean }).stillHere === true);
  if (!survived) throw new Error('The page reloaded while the agent worked.');
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `build-${project}.png`) });

  const detail = (await (await fetch(`${base}/api/projects/${project}`)).json()) as ProjectDetail;
  for (const entry of detail.chat) {
    if (entry.kind === 'tool') console.log(`  ${entry.name} ${entry.detail}`);
    else if (entry.kind === 'done') console.log(`[done in ${entry.seconds} s]`);
    else console.log(`[${entry.kind}] ${entry.text}`);
  }
} finally {
  await browser.close();
}
