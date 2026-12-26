/**
 * The whole of Prelude, in a made-up project and a real browser (Microsoft Edge, not shown):
 * opens it as the skill does, draws, builds with a stand-in for Claude, closes the page, and
 * checks that Prelude stops then and at no other time. It does not use your Claude account.
 *
 *   npm run e2e
 *
 * SHOTS is a folder for screenshots.
 */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { type Locator, type Page, chromium } from 'playwright-core';
import type { Draft, InstructionElement, ShapeElement } from '../../src/shared/draft.js';
import type { ChatEntry, ProjectDetail, ProjectMeta } from '../../src/shared/protocol.js';

const here = import.meta.dirname;
const plugin = path.resolve(here, '..', '..', '..');
const shots = process.env.SHOTS;
const started = Date.now();
const ok = (what: string): void => console.log(` ok  ${((Date.now() - started) / 1000).toFixed(1).padStart(5)} s  ${what}`);
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

async function until(what: string, test: () => boolean | Promise<boolean>, ms = 15_000): Promise<void> {
  const end = Date.now() + ms;
  while (!(await test())) {
    if (Date.now() > end) throw new Error(`Waited ${ms / 1000} s for: ${what}`);
    await sleep(100);
  }
}

// A project that would break a prototype following its settings: other React, broken TypeScript and CSS settings.
const temp = mkdtempSync(path.join(os.tmpdir(), 'prelude-test-'));
const project = path.join(temp, "Ann's Shöp app");
const put = (file: string, text: string): void => {
  mkdirSync(path.dirname(path.join(project, file)), { recursive: true });
  writeFileSync(path.join(project, file), text);
};
put('package.json', '{ "name": "shop", "type": "commonjs" }');
put('tsconfig.json', '{ "extends": "@not/installed", "compilerOptions": { "jsx": "preserve" } }');
put('postcss.config.js', 'module.exports = { plugins: { "not-installed": {} } };');
put('.env', 'VITE_SECRET=no');
put('node_modules/react/package.json', '{ "name": "react", "version": "1.0.0", "main": "index.js" }');
put('node_modules/react/index.js', 'throw new Error("This is the React of the project, not of Prelude.");');
// A project inside it, and code that one shares.
put('apps/web/package.json', '{ "name": "web" }');
put('packages/ui/colours.ts', 'export const brand = "#0a7";');

async function open(directory = ''): Promise<{ url: string; said: string }> {
  const env = { ...process.env, PRELUDE_NO_BROWSER: '1', CLAUDE_CODE_EXECPATH: path.join(here, 'stand-in-claude.mjs') };
  const { stdout } = await promisify(execFile)(process.execPath, [path.join(plugin, 'open.mjs'), project, directory], { env });
  const url = /http:\/\/127\.0\.0\.1:\d+\//.exec(stdout)?.[0];
  if (!url) throw new Error(stdout);
  return { url, said: stdout };
}

const isRunning = async (url: string): Promise<boolean> => {
  try {
    await fetch(`${url}api/info`);
    return true;
  } catch {
    return false;
  }
};

const isAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const problems: string[] = [];
const traffic: string[] = [];
const newPage = async (url: string): Promise<Page> => {
  const page = await context.newPage();
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text());
  });
  page.on('response', (response) => traffic.push(`${response.status()} ${response.url().slice(0, 150)}`));
  page.on('framenavigated', (frame) => traffic.push(`shows ${frame.url()}`));
  await page.goto(url);
  return page;
};
const sheetOf = (page: Page): Locator => page.locator('svg.sheet');
const shot = async (page: Page, name: string): Promise<void> => {
  if (shots) await page.screenshot({ path: path.join(shots, `${name}.png`) });
};

try {
  // Opening
  const first = await open();
  const { url } = first;
  const designs = path.join(project, 'design');
  assert.ok(existsSync(designs), 'the design folder was made');
  assert.match(first.said, /\(new\)/);
  const again = await open();
  assert.equal(again.url, url);
  assert.match(again.said, /already running/);
  ok('opens on a project, makes its design folder, and is not started twice');

  await assert.rejects(open('apps/wbe'), /There is no directory .*wbe\. Nothing was made/);
  await assert.rejects(open('package.json'), /There is no directory/);
  assert.deepEqual(readdirSync(path.join(project, 'apps')), ['web']);
  ok('does not open on a directory that is not there, and does not make it');

  const asWebsite = await fetch(`${url}api/info`, { headers: { Origin: 'https://example.com' } });
  assert.equal(asWebsite.status, 403);
  ok('refuses other websites');

  // Drawing
  let page = await newPage(url);
  await page.getByText("Designs for Ann's Shöp app").waitFor();
  assert.equal(await page.title(), "Ann's Shöp app - Prelude");
  const { version } = JSON.parse(readFileSync(path.join(plugin, '.claude-plugin', 'plugin.json'), 'utf8')) as { version: string };
  assert.equal(await page.locator('h1').textContent(), `Prelude v${version}`);
  await shot(page, '1-home');
  await page.fill('#new-project', 'Settings dialog');
  await page.click('text=Start drawing');
  const sheet = sheetOf(page);
  await sheet.waitFor();
  const origin = (await sheet.boundingBox())!;
  const at = (x: number, y: number): [number, number] => [origin.x + x, origin.y + y];
  const drag = async (x1: number, y1: number, x2: number, y2: number): Promise<void> => {
    await page.mouse.move(...at(x1, y1));
    await page.mouse.down();
    await page.mouse.move(...at((x1 + x2) / 2, (y1 + y2) / 2), { steps: 4 });
    await page.mouse.move(...at(x2, y2), { steps: 4 });
    await page.mouse.up();
  };
  const typeLine = async (text: string): Promise<void> => {
    await page.locator('textarea.text-editor').waitFor();
    await page.keyboard.type(text);
    await page.keyboard.press('Enter');
  };

  // A frame, a button with a label, a heading, an instruction about the button, and one about the sheet.
  await page.keyboard.press('r');
  await drag(200, 150, 760, 550);
  await page.keyboard.press('r');
  await drag(560, 472, 720, 520);
  await page.keyboard.press('Enter');
  await typeLine('Save');
  await page.keyboard.press('t');
  await page.mouse.click(...at(232, 182));
  await typeLine('Settings');
  await page.keyboard.press('i');
  await drag(640, 496, 840, 400);
  await typeLine('Saves the settings and closes this dialog');
  await page.keyboard.press('i');
  await page.mouse.click(...at(840, 180));
  await typeLine('Use a dark theme');
  await page.mouse.click(...at(562, 496));
  await page.click('[aria-label="Fill #FBE3A1"]');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.querySelector('[role="status"]')?.textContent === 'Saved');

  const id = page.url().split('#/p/')[1]!;
  const design = path.join(designs, id);
  const onDisk = (): Draft => JSON.parse(readFileSync(path.join(design, 'draft.json'), 'utf8')) as Draft;
  const button = onDisk().elements.find((el) => (el as ShapeElement).text === 'Save') as ShapeElement;
  const notes = onDisk().elements.filter((el) => el.type === 'instruction') as InstructionElement[];
  assert.equal(onDisk().elements.length, 5);
  assert.equal(button.fill, '#FBE3A1');
  assert.equal(notes.find((note) => note.text.startsWith('Saves'))?.target, button.id);
  assert.equal(notes.find((note) => note.text.startsWith('Use'))?.target, null);
  await page.keyboard.press('Control+z');
  await until('undo, and the file following it', () => (onDisk().elements.find((el) => el.id === button.id) as ShapeElement).fill === 'none');
  ok('draws, points instructions at parts, undoes, and saves it all in the design folder');

  // Building
  await page.evaluate(() => Object.assign(window, { stillHere: true }));
  await page.click('.titleblock-build button');
  const go = page.frameLocator('iframe').locator('.go');
  await go.filter({ hasText: 'First 0' }).waitFor({ timeout: 20_000 });
  await go.click();
  await go.filter({ hasText: 'First 1' }).waitFor();
  assert.deepEqual(readdirSync(path.join(design, 'revisions', 'r1')).sort(), ['brief.md', 'draft.json', 'snapshot.png']);
  await shot(page, '2-built');
  ok("builds a prototype that runs on Prelude's own React, whatever the project has");

  await page.fill('.panel-form textarea', 'Make it the second one');
  await page.click('.panel-form button[type="submit"]');
  await go.filter({ hasText: 'Second' }).waitFor();
  assert.ok(await page.evaluate(() => (window as { stillHere?: boolean }).stillHere), 'the page did not reload');
  ok('changes the prototype from a message, without reloading the page');

  // Staying and stopping
  await page.reload();
  await sheet.waitFor();
  const second = await newPage(url);
  await second.close();
  await sleep(6_500);
  assert.ok(await isRunning(url));
  ok('keeps running through a reload, and when one of two pages closes');
  assert.deepEqual(problems, [], 'the page logged no errors');

  await page.click('text=Draw');
  await page.keyboard.press('r');
  await drag(60, 600, 160, 660);
  await page.close({ runBeforeUnload: true });
  const closed = Date.now();
  await until('Prelude to stop after its page was closed', async () => !(await isRunning(url)));
  assert.equal(onDisk().elements.length, 6, 'a change made right before closing was saved');
  ok(`stops ${((Date.now() - closed) / 1000).toFixed(0)} s after the page is closed, with the last change saved`);

  const back = await open();
  assert.equal(back.url, url, 'the page keeps its address');
  page = await newPage(`${url}#/p/${id}`);
  await page.locator('.entry').getByText('Second version written.').waitFor();
  await page.frameLocator('iframe').locator('.go').filter({ hasText: 'Second 0' }).waitFor({ timeout: 20_000 });
  ok('opens again where it was left');

  await page.fill('.panel-form textarea', 'wait');
  await page.click('.panel-form button[type="submit"]');
  const pids = (): number[] => readFileSync(path.join(design, 'stand-ins.txt'), 'utf8').trim().split('\n').map(Number);
  await until('the third turn to start', () => pids().length === 3);
  await page.locator('.entry-working').waitFor();
  await page.close();
  await until('Prelude to stop in the middle of a build', async () => !(await isRunning(url)));
  await until('the agent to be gone', () => !pids().some(isAlive), 5_000);
  const chat = readFileSync(path.join(design, 'chat.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line) as ChatEntry);
  const last = chat.at(-1)!;
  assert.equal(last.kind === 'notice' && last.text, 'Stopped, because the page was closed.');
  ok('stops in the middle of a build too, with its agent, and says so in the conversation');

  const meta = JSON.parse(readFileSync(path.join(design, 'project.json'), 'utf8')) as ProjectMeta & Partial<ProjectDetail>;
  assert.equal(meta.revision, 1);
  assert.deepEqual(readdirSync(project).sort(), ['.env', 'apps', 'design', 'node_modules', 'package.json', 'packages', 'postcss.config.js', 'tsconfig.json']);
  ok('leaves the rest of the project alone');

  // A project inside the root
  const inside = await open('apps/web');
  assert.notEqual(inside.url, url);
  assert.deepEqual(readdirSync(path.join(project, 'apps', 'web')).sort(), ['design', 'package.json']);
  page = await newPage(inside.url);
  await page.getByText('Designs for web').waitFor();
  await page.fill('#new-project', 'Basket');
  await page.click('text=Start drawing');
  await sheetOf(page).waitFor();
  const mayRead = async (file: string): Promise<string> => {
    await page.fill('.panel-form textarea', `May you read ${file} ?`);
    await page.click('.panel-form button[type="submit"]');
    const answer = page.locator('.entry').getByText(`${file} is `);
    await answer.waitFor();
    await page.locator('.entry-working').waitFor({ state: 'detached' });
    return (await answer.textContent())!.trim();
  };
  // From the design's own folder, apps/web/design/basket.
  assert.match(await mayRead('../../package.json'), /is allowed/);
  assert.match(await mayRead('../../../../packages/ui/colours.ts'), /is allowed/);
  assert.match(await mayRead('../../../../../elsewhere.txt'), /is refused/);
  await page.close();
  await until('Prelude to stop on the project inside too', async () => !(await isRunning(inside.url)));
  ok('opens on a project inside the root, where its agent can read all of the root and nothing outside it');
  console.log('All passed.');
} catch (error) {
  console.log(`Failed: ${(error as Error).message}`);
  for (const page of context.pages()) {
    const frame = page.frames()[1];
    console.log(`Prototype shows: ${frame ? await frame.evaluate(() => document.body.innerText).catch(String) : 'no prototype'}`);
    await shot(page, 'failed');
  }
  console.log(`Page problems: ${problems.join(' | ') || 'none'}`);
  if (process.env.TRAFFIC) console.log(traffic.join('\n'));
  process.exitCode = 1;
} finally {
  await browser.close();
  if (!process.env.KEEP) rmSync(temp, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 });
  else console.log(`Kept ${temp}`);
}
