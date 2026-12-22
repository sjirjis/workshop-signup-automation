// Standard fetch handler (Request in, Response out). No Node-only APIs.
import { config } from './config.js';
import { memoryStore } from './store.js';
import { calendarFile } from './ics.js';
import { HOST, HOST_TZ, workshopsFor } from './workshops.js';
import { when } from './times.js';
import * as engine from './engine.js';

const memory = memoryStore();
const HEADERS = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
const json = (body, status = 200, headers = {}) => Response.json(body, { status, headers: { ...HEADERS, ...headers } });
export const cookieSid = (req) => /(?:^|;\s*)wsid=([0-9a-f-]{36})/.exec(req.headers.get('Cookie') || '')?.[1];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function view(box, env) {
  const now = engine.simNow(box);
  const workshops = workshopsFor(box.createdAt).map(({ taken, ...w }) => ({
    ...w,
    left: Math.max(0, w.seats - engine.seatsTaken(box, w.id)),
    waiting: box.regs.filter((r) => r.ws === w.id && r.status === 'waitlisted').length,
    started: now >= w.start,
  }));
  const regs = box.regs.map((r) => {
    const w = workshops.find((x) => x.id === r.ws);
    return { ...r, stepList: engine.stepsFor(w), missing: r.status === 'active' ? engine.missingStep(r, w) || null : null };
  });
  const next = box.jobs.filter((j) => j.status === 'scheduled').sort((a, b) => a.due - b.due)[0] || null;
  return {
    now, offset: box.offset, zoomFail: box.zoomFail, hostTz: HOST_TZ, stepNames: engine.STEP_NAMES,
    workshops, regs, emails: [...box.emails].reverse(), jobs: box.jobs, log: [...box.log].reverse(), next, links: config(env),
  };
}

function standInPage(title, body) {
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)} (simulated)</title><link rel="stylesheet" href="/styles.css"></head><body class="standin"><main><p class="sim">Simulated</p><h1>${esc(title)}</h1>${body}<p><a class="btn btn-solid" href="/#inbox">Back to the demo</a></p></main></body></html>`,
    { headers: { ...HEADERS, 'Content-Type': 'text/html; charset=utf-8' } });
}

export const isDynamic = (request) => /^\/(api|join|replay)\//.test(new URL(request.url).pathname);

// `newSid` is the id to give a first-time visitor; cloud.js picks it so it matches their storage.
export async function handle(request, env, store, newSid) {
  const url = new URL(request.url);
  const path = url.pathname;
  let sid = cookieSid(request);
  let box = sid ? await store.load(sid) : null;
  let setCookie;
  if (!box) {
    if (!(request.method === 'GET' && path === '/api/state')) return json({ error: 'Your demo session ended. Reload the page.' }, 401);
    sid = newSid || crypto.randomUUID();
    box = engine.newBox();
    setCookie = `wsid=${sid}; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400${url.protocol === 'https:' ? '; Secure' : ''}`;
  }
  engine.processDue(box);

  const file = /^\/(api\/ics|join|replay)\/(r\d+)$/.exec(path);
  if (request.method === 'GET' && file) {
    const reg = box.regs.find((r) => r.id === file[2] && !r.sample);
    const w = reg && workshopsFor(box.createdAt).find((x) => x.id === reg.ws);
    if (!w || reg.steps.zoom?.s !== 'done') return new Response('Not found', { status: 404 });
    if (reg.status === 'cancelled') return standInPage('This signup was cancelled', `<p>The link for ${esc(w.title)} no longer works.</p>`);
    if (file[1] === 'join') return standInPage('The Zoom waiting room would open here', `<p><strong>${esc(w.title)}</strong> with ${esc(HOST.name)}</p><p>${esc(when(w.start, reg.tz))}</p><p>No Zoom account is connected to this demo.</p>`);
    if (file[1] === 'replay') return standInPage('The replay would play here', `<p><strong>${esc(w.title)}</strong></p><p>Nothing was recorded. This page stands in for the replay.</p>`);
    const join = `${url.origin}/join/${reg.id}`;
    const body = calendarFile({
      uid: `${sid}-${reg.id}`, start: w.start, end: w.end, now: Date.now(), url: join,
      title: `${w.title} (demo workshop)`,
      description: `With ${HOST.name}, ${HOST.brand}.\nJoin: ${join}\nThis is a demo: the business is made up and the joining link is simulated.`,
    });
    return new Response(body, { headers: { ...HEADERS, 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': `attachment; filename="${w.id}-workshop.ics"` } });
  }

  let result;
  if (request.method === 'POST') {
    // Changes must come from this site's own pages.
    const origin = request.headers.get('Origin');
    if (origin && new URL(origin).host !== url.host) return json({ error: 'Not allowed' }, 403);
    const body = (await request.json().catch(() => null)) || {};
    const reg = box.regs.find((r) => r.id === body.regId);
    if (['/api/pay', '/api/cancel', '/api/retry'].includes(path) && !reg) return json({ error: 'Signup not found. Reload the page.' }, 404);
    if (path === '/api/signup') result = engine.signup(box, body);
    else if (path === '/api/pay') result = engine.pay(box, reg, body.outcome);
    else if (path === '/api/cancel') result = engine.cancel(box, reg);
    else if (path === '/api/retry') result = engine.retry(box, reg);
    else if (path === '/api/skip') result = engine.skipAhead(box);
    else if (path === '/api/zoom') { box.zoomFail = !!body.on; result = { kind: 'zoom' }; }
    else if (path === '/api/reset') { box = engine.newBox(); result = { kind: 'reset' }; }
    else return json({ error: 'Not found' }, 404);
  } else if (!(request.method === 'GET' && path === '/api/state')) {
    return json({ error: 'Not found' }, 404);
  }
  await store.save(sid, box);
  return json({ ...view(box, env), result }, 200, setCookie ? { 'Set-Cookie': setCookie } : {});
}

export default {
  async fetch(request, env) {
    if (!isDynamic(request)) return env.ASSETS.fetch(request);
    try {
      return await handle(request, env, memory);
    } catch (err) {
      console.error(err);
      return json({ error: 'Something went wrong in the demo. Try again.' }, 500);
    }
  },
};
