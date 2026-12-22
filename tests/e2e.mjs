// Starts its own server on port 4350, drives it in one real browser (separate visitors run
// side by side), checks the calendar file, saves screenshots, then stops the server.
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import ICAL from 'ical.js';
import * as engine from '../src/engine.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const shots = join(root, 'screenshots');
const out = join(root, 'tests', 'out');
mkdirSync(shots, { recursive: true });
mkdirSync(out, { recursive: true });
const CLOUD = process.argv.includes('cloud'); // run on Cloudflare's local runtime instead of Node
const BASE = (process.env.TEST_URL || 'http://localhost:4350').replace(/\/$/, ''); // TEST_URL = check the published site
const LIVE = !!process.env.TEST_URL;
const HOME = LIVE || CLOUD ? 'https://steven-portfolio.steven-cc4.workers.dev/' : 'http://localhost:4310/';

if (!LIVE) try { await fetch(BASE); console.error('Port 4350 is already in use. Stop that server first.'); process.exit(1); } catch {}
const wrangler = join(root, 'node_modules/wrangler/bin/wrangler.js');
const server = LIVE ? null : spawn(process.execPath, CLOUD ? [wrangler, 'dev', '--port', '4350', '--log-level', 'warn'] : [join(root, 'server.mjs')], { cwd: root, env: { ...process.env, PORT: '4350' }, stdio: 'inherit' });
const errors = [];
let passed = 0;
const ok = (name) => { passed++; console.log('PASS', name); };
let browser;

async function open({ width = 1440, height = 900, timezoneId = 'America/Los_Angeles' } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, timezoneId, acceptDownloads: true });
  const page = await context.newPage();
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(BASE);
  await page.waitForSelector('#form');
  return page;
}
const state = (page) => page.evaluate(() => fetch('/api/state').then((r) => r.json()));
const mail = async (page, type) => (await state(page)).emails.filter((e) => !type || e.type === type);
const idle = (page) => page.waitForFunction(() => !document.body.classList.contains('busy'));
const click = async (page, selector) => { await page.locator(selector).first().click(); await idle(page); };
const go = async (page, tab) => { await click(page, `nav a[data-tab="${tab}"]`); await page.waitForSelector(`nav a[data-tab="${tab}"][aria-current]`); };
const choose = (page, id) => page.check(`input[name=ws][value=${id}]`);
const submit = async (page) => { await page.click('#form button[type=submit]'); await page.waitForSelector('#result'); await idle(page); };
const text = (page, sel) => page.locator(sel).first().innerText();
const noSideScroll = async (page, label) => {
  const [w, win] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  assert(w <= win, `${label}: page is ${w}px wide in a ${win}px window`);
};

async function freeSignupAndReminders() {
  const page = await open();
  await page.screenshot({ path: join(shots, 'desktop.png') });
  assert.equal(await page.inputValue('input[name=name]'), 'Sam Rivera');
  // keyboard only: Enter in the email box submits
  await page.focus('input[name=email]');
  await page.keyboard.press('Enter');
  await page.waitForSelector('#result');
  await page.waitForSelector('#panel:not([hidden])');
  await page.waitForTimeout(1800);
  await page.screenshot({ path: join(shots, 'panel.png') });
  assert.match(await text(page, '#result'), /You're in, Sam/);
  assert.equal(await page.locator('#result .steps li.done').count(), 5);
  assert.equal((await mail(page, 'confirm')).length, 1);
  ok('free signup runs all five steps (by keyboard)');

  await submit(page);
  await page.waitForSelector('#result:has-text("already signed up")');
  let s = await state(page);
  assert.equal(s.regs.filter((r) => !r.sample).length, 1);
  assert.equal(s.emails.length, 1);
  ok('signing up twice makes no second registration or email');

  await click(page, '#panel [data-close-panel]');
  await go(page, 'inbox');
  const body = await text(page, '.mail .when');
  assert.match(body, /January 9 at 8:00 AM PST/);
  assert.match(body, /Nora's time: .*11:00 AM EST/);
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('a:has-text("Add to calendar")')]);
  const file = join(out, download.suggestedFilename());
  await download.saveAs(file);
  assert.match(file, /\.ics$/);
  const raw = readFileSync(file, 'utf8');
  assert(raw.split('\r\n').every((l) => Buffer.byteLength(l) <= 75), 'calendar lines are folded');
  const event = new ICAL.Event(new ICAL.Component(ICAL.parse(raw)).getFirstSubcomponent('vevent'));
  const year = new Date(s.workshops[0].start).getUTCFullYear();
  assert.equal(event.startDate.toJSDate().toISOString(), `${year}-01-09T16:00:00.000Z`);
  assert.equal(event.endDate.toJSDate().toISOString(), `${year}-01-09T17:30:00.000Z`);
  assert.match(event.summary, /Find the Story You Keep Circling/);
  assert.equal(event.location.replace(/r\d+$/, 'r'), `${BASE}/join/r`);
  const joinPage = await page.context().newPage();
  await joinPage.goto(event.location);
  assert.match(await joinPage.innerText('body'), /Simulated[\s\S]*No Zoom account is connected/i);
  await joinPage.close();
  ok('calendar file downloads, parses, has the right time and a working link; times shown in both zones');

  for (const [type, count] of [['day', 2], ['hour', 3], ['followup', 4]]) {
    await click(page, '#main [data-skip]');
    assert.equal((await mail(page)).length, count);
    assert.equal((await mail(page))[0].type, type);
  }
  assert(await page.locator('#main [data-skip]').isDisabled());
  await page.screenshot({ path: join(out, 'inbox.png'), fullPage: true });
  await page.locator('.mail').first().locator('a:has-text("Watch the replay")').waitFor();
  ok('skip ahead delivers 1-day, 1-hour and replay emails in order');

  await click(page, '#resetBtn');
  await page.waitForSelector('#form');
  s = await state(page);
  assert.equal(s.emails.length, 0);
  assert.equal(s.offset, 0);
  assert.equal(s.regs.filter((r) => !r.sample).length, 0);
  ok('reset puts everything back');
}

async function paidDeclineAndCancel() {
  const page = await open({ timezoneId: 'Europe/London' });
  await choose(page, 'chapter');
  await submit(page);
  await page.waitForSelector('#dialog[open]');
  assert.equal(await page.locator('#dialog input').count(), 0, 'checkout has no card fields');
  assert.match(await text(page, '#dialog'), /simulated checkout/i);
  await page.screenshot({ path: join(out, 'checkout.png') });
  await click(page, '#dialog [data-outcome=declined]');
  assert.match(await text(page, '#payMsg'), /declined/);
  await click(page, '#dialog [data-dismiss]');
  assert.match(await text(page, '#result'), /declined/);
  let s = await state(page);
  assert.equal(s.emails.length, 0);
  assert.equal(s.jobs.length, 0);
  assert(!s.regs.find((r) => !r.sample).steps.kajabi);
  await click(page, '#result [data-pay]');
  await click(page, '#dialog [data-outcome=ok]');
  await page.waitForSelector('#result:has-text("You\'re in")');
  assert.equal(await page.locator('#result .steps li.done').count(), 6);
  s = await state(page);
  assert.equal(s.regs.filter((r) => !r.sample).length, 1);
  assert.equal((await mail(page, 'confirm')).length, 1);
  assert.match((await mail(page))[0].local, /January 15 at 12:00 AM GMT/);
  ok('declined card recovers cleanly, then payment completes all six steps');

  await click(page, '#result [data-cancel]');
  await click(page, '[data-confirm-cancel]');
  s = await state(page);
  assert(s.jobs.every((j) => j.status === 'cancelled') && s.jobs.length === 3);
  assert.equal(s.next, null);
  assert.equal((await mail(page, 'cancel')).length, 1);
  await go(page, 'inbox');
  assert(await page.locator('#main [data-skip]').isDisabled());
  assert.equal(await page.locator('a:has-text("Add to calendar")').count(), 0);
  await go(page, 'host');
  assert.match(await text(page, 'tr.you'), /Cancelled[\s\S]*Refunded/);
  ok('cancelling stops every later reminder and records the pretend refund');
}

async function zoomFailure() {
  const page = await open();
  await page.check('#form [data-zoom]');
  await idle(page);
  await choose(page, 'chapter');
  await submit(page);
  await click(page, '#dialog [data-outcome=ok]');
  await page.waitForSelector('#result.bad');
  assert.match(await text(page, '#result'), /joining link isn't ready[\s\S]*will not be taken again/i);
  assert.equal((await mail(page)).length, 0);
  await click(page, '#result [data-retry]'); // still failing
  await page.waitForSelector('#result.bad');
  await page.screenshot({ path: join(out, 'zoom-fail.png'), fullPage: true });
  await go(page, 'host');
  assert.match(await text(page, 'tr.you'), /Missing a step[\s\S]*Zoom registration/);
  await go(page, 'workshops');
  await page.uncheck('#form [data-zoom]');
  await idle(page);
  await click(page, '#result [data-retry]');
  await page.waitForSelector('#result:has-text("You\'re in")');
  const s = await state(page);
  assert.equal((await mail(page, 'confirm')).length, 1);
  assert.equal(s.jobs.length, 3);
  for (const once of [/Pretend payment of/, /Kajabi: offer/, /Zoom: Sam/, /Confirmation email/]) assert.equal(s.log.filter((l) => once.test(l.msg)).length, 1, `${once} happened once`);
  ok('Zoom failure keeps the signup; Retry finishes only the missing steps, no duplicates');
}

async function waitlist() {
  const page = await open();
  await choose(page, 'circle');
  assert.match(await text(page, '#form button[type=submit]'), /waitlist/i);
  await submit(page);
  assert.match(await text(page, '#result'), /on the waitlist/);
  assert.equal((await mail(page, 'waitlist')).length, 1);
  await go(page, 'host');
  await click(page, 'table:nth-of-type(3) tbody tr:not(.you) [data-cancel]');
  await click(page, '[data-confirm-cancel]');
  assert.match(await text(page, '#alert'), /Sam Rivera was next on the waitlist/);
  const s = await state(page);
  const me = s.regs.find((r) => !r.sample);
  assert.equal(me.status, 'active');
  assert.equal(me.missing, null);
  assert.equal(s.workshops.find((w) => w.id === 'circle').left, 0);
  assert.match((await mail(page, 'confirm'))[0].subject, /seat opened/i);
  assert.equal(s.emails.length, 2);
  await page.screenshot({ path: join(out, 'host.png'), fullPage: true });
  ok('full workshop takes a waitlist; a cancellation moves the next person up');
}

// A full paid workshop is hard to reach by hand (12 seats), so check that rule directly.
async function paidWaitlist() {
  const box = engine.newBox();
  const join = (n) => engine.signup(box, { ws: 'chapter', name: `P${n}`, email: `p${n}@example.com`, tz: 'America/Chicago' });
  const ids = [];
  for (let n = 0; n < 8; n++) { const r = join(n); ids.push(r.regId); engine.pay(box, box.regs.find((x) => x.id === r.regId), 'ok'); }
  const last = join(8);
  const waiting = box.regs.find((x) => x.id === last.regId);
  assert.equal(waiting.status, 'waitlisted');
  engine.cancel(box, box.regs.find((x) => x.id === ids[0]));
  assert.equal(waiting.status, 'payment');
  assert(box.emails.some((e) => e.regId === waiting.id && e.type === 'claim'));
  engine.pay(box, waiting, 'ok');
  assert.equal(waiting.status, 'active');
  assert.equal(engine.seatsTaken(box, 'chapter'), 12);
  ok('paid waitlist: the next person is offered the seat and gets it after paying');
}

async function privacy() {
  const [one, two] = [await open(), await open()];
  await submit(one);
  assert.equal((await state(two)).regs.filter((r) => !r.sample).length, 0);
  assert.equal((await state(two)).emails.length, 0);
  const id = (await state(one)).regs.find((r) => !r.sample).id;
  assert.equal((await fetch(`${BASE}/api/ics/${id}`, { headers: { Cookie: `wsid=${(await two.context().cookies())[0].value}` } })).status, 404);
  const foreign = await fetch(`${BASE}/api/reset`, { method: 'POST', headers: { Origin: 'http://elsewhere.example', Cookie: `wsid=${(await one.context().cookies())[0].value}` } });
  assert.equal(foreign.status, 403);
  assert([400, 404].includes((await fetch(`${BASE}/..%2fpackage.json`)).status)); // Cloudflare itself answers 400
  assert.equal(await one.getAttribute('#homeLink', 'href'), HOME);
  assert.equal(await one.getAttribute('#upworkLink', 'href'), 'https://www.upwork.com/freelancers/~01fefd062f114e8558');
  ok('each visitor has their own data; foreign pages cannot change it; links come from config');
}

async function phone() {
  const page = await open({ width: 390, height: 844 });
  await noSideScroll(page, 'workshops');
  await page.screenshot({ path: join(shots, 'mobile.png') });
  await page.screenshot({ path: join(out, 'mobile-full.png'), fullPage: true });
  await choose(page, 'chapter');
  await submit(page);
  await noSideScroll(page, 'checkout');
  await page.screenshot({ path: join(out, 'mobile-checkout.png') });
  await click(page, '#dialog [data-outcome=ok]');
  await page.waitForTimeout(1900);
  await page.screenshot({ path: join(out, 'mobile-result.png') });
  await noSideScroll(page, 'result');
  for (const tab of ['inbox', 'host', 'how']) {
    await go(page, tab);
    await noSideScroll(page, tab);
    await page.screenshot({ path: join(out, `mobile-${tab}.png`), fullPage: true });
  }
  await click(page, '#panelBtn');
  await noSideScroll(page, 'panel');
  await page.screenshot({ path: join(out, 'mobile-panel.png') });
  await page.keyboard.press('Escape');
  assert(await page.locator('#panel').isHidden());
  ok('390px: no sideways scrolling on any screen; Escape closes the panel');
}

try {
  for (let i = 0; ; i++) { try { await fetch(BASE); break; } catch { assert(i < 300, 'server did not start'); await new Promise((r) => setTimeout(r, 100)); } }
  browser = await chromium.launch().catch(() => chromium.launch({ channel: 'msedge' }));
  const results = await Promise.allSettled([freeSignupAndReminders(), paidDeclineAndCancel(), zoomFailure(), waitlist(), paidWaitlist(), privacy(), phone()]);
  for (const r of results) if (r.status === 'rejected') { console.error(r.reason); process.exitCode = 1; }
  if (errors.length) { console.error('Console errors:', errors); process.exitCode = 1; }
  console.log(`${passed} checks passed, ${results.filter((r) => r.status === 'rejected').length} groups failed, ${errors.length} console errors.`);
} finally {
  await browser?.close();
  server?.kill();
}
