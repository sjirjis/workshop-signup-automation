const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/New_York';

let state = null;
let busy = false;
let current = null; // the signup the result card is about
let notice = null; // {kind, regId}
let chosen = 'circling';
const form = { name: 'Sam Rivera', email: 'sam.rivera@example.com' };

const fmt = (ms, opts, timeZone = TZ) => new Intl.DateTimeFormat('en-US', { timeZone, ...opts }).format(ms);
const dateTime = (ms, tz) => fmt(ms, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }, tz);
const stamp = (ms) => fmt(ms, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' });
const tab = () => (['inbox', 'host', 'how'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'workshops');
const ws = (id) => state.workshops.find((w) => w.id === id);
const reg = (id) => state.regs.find((r) => r.id === id);
const mine = () => state.regs.filter((r) => !r.sample);
const price = (w) => (w.price ? `$${w.price}` : 'Free');

async function api(path, body) {
  const res = await fetch(path, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json();
  if (res.status === 401) { current = null; notice = null; return api(`/api/state?tz=${encodeURIComponent(TZ)}`); }
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

async function act(path, body = {}) {
  if (busy) return null;
  busy = true;
  document.body.classList.add('busy');
  try {
    const data = await api(path, body);
    state = data;
    $('#alert').textContent = '';
    return data.result || null;
  } catch {
    $('#alert').textContent = 'That did not go through. Check the connection and try again.';
    return null;
  } finally {
    busy = false;
    document.body.classList.remove('busy');
    if (state) render();
  }
}

// ---------- shared pieces ----------
const STATUS = { active: 'Signed up', payment: 'Waiting for payment', waitlisted: 'On the waitlist', cancelled: 'Cancelled' };

function statusOf(r) {
  if (r.status === 'active' && r.missing) return ['bad', 'Missing a step'];
  return [{ active: 'good', payment: 'warn', waitlisted: 'warn', cancelled: 'off' }[r.status], STATUS[r.status]];
}
const pill = (r) => { const [c, t] = statusOf(r); return `<span class="pill ${c}">${t}</span>`; };

function checklist(r, animate) {
  return `<ol class="steps${animate ? ' animate' : ''}">${r.stepList.map((name, i) => {
    const s = r.steps[name];
    const kind = s?.s || 'wait';
    return `<li class="${kind}" style="--i:${i}"><span class="tick" aria-hidden="true">${kind === 'done' ? '✓' : kind === 'failed' ? '!' : ''}</span><span>${state.stepNames[name]}${kind === 'done' ? '' : kind === 'failed' ? ': failed' : ': not done yet'}</span>${s ? `<time>${fmt(s.at, { hour: 'numeric', minute: '2-digit', second: '2-digit' })}</time>` : ''}</li>`;
  }).join('')}</ol>`;
}

// ---------- the workshops page ----------
const ART = `<svg class="art" viewBox="0 0 400 340" role="img" aria-label="Drawing of a writing desk by an evening window, with a lamp, a notebook and a mug">
<path d="M70 320V130a130 118 0 0 1 260 0v190z" fill="#5b2a45"/><path d="M88 320V134a112 100 0 0 1 224 0v186z" fill="#f4c9a1"/>
<circle cx="252" cy="96" r="24" fill="#fff3d6"/><path d="M88 214q56-48 112-8t112-30v144H88z" fill="#8aa183"/><path d="M88 250q70-34 130-6t94-10v86H88z" fill="#4f6b52"/>
<path d="M200 36v284M88 160h224" stroke="#5b2a45" stroke-width="8" fill="none"/>
<rect x="20" y="272" width="360" height="18" rx="6" fill="#8a5233"/><path d="M44 290h14v44H44zM342 290h14v44h-14z" fill="#6f3f27"/>
<path d="M62 272l14-78 38-34" stroke="#2e2326" stroke-width="6" fill="none" stroke-linecap="round"/><path d="M96 142l44 8 6 34-62-12z" fill="#e9a93b"/><ellipse cx="62" cy="272" rx="28" ry="6" fill="#2e2326"/>
<path d="M150 272l12-24h56l6 24zM224 272l-6-24h56l16 24z" fill="#fffaf1" stroke="#2e2326" stroke-width="2"/><path d="M168 256h40M165 263h46M230 256h38M233 263h42" stroke="#b5a595" stroke-width="2"/>
<path d="M310 234h34v32a12 12 0 0 1-12 12h-10a12 12 0 0 1-12-12z" fill="#a8452a"/><path d="M344 244q16 0 14 12t-16 10" stroke="#a8452a" stroke-width="5" fill="none"/><path d="M320 224q-8-10 0-18M334 224q-8-10 0-18" stroke="#fffaf1" stroke-width="3" fill="none" stroke-linecap="round"/>
</svg>`;

function result() {
  const r = current && reg(current);
  if (!r) return '';
  const w = ws(r.ws);
  const first = esc(r.name.split(' ')[0]);
  let title, text, actions = '';
  if (r.status === 'cancelled') {
    title = 'Your seat is cancelled.';
    text = `No more reminders will be sent for it.${notice?.promoted ? ` ${esc(notice.promoted)} was next on the waitlist and has moved up.` : ''}`;
  } else if (r.status === 'waitlisted') {
    title = `${first}, you're on the waitlist.`;
    text = 'This one is full. If someone cancels, you move up automatically and get an email.';
    actions = `<a class="btn" href="#host">See the waitlist in the host view</a>`;
  } else if (r.status === 'payment') {
    const declined = r.steps.payment?.s === 'failed';
    title = declined ? 'That pretend card was declined.' : 'One step left: payment.';
    text = declined ? 'Nothing was charged and your details are still here. Try again when you are ready.' : 'Your details are saved. The seat is yours once the pretend payment goes through.';
    actions = `<button class="btn btn-solid" data-pay="${r.id}">${declined ? 'Try payment again' : 'Go to pretend checkout'}</button>`;
  } else if (r.missing) {
    title = `Your spot is saved, ${first}, but your joining link isn't ready.`;
    text = `${r.steps.payment ? 'Your pretend payment went through and will not be taken again. ' : ''}Zoom did not answer, so we have not emailed you yet. Retry finishes only the missing steps.`;
    actions = `<button class="btn btn-solid" data-retry="${r.id}">Retry the missing steps</button>${state.zoomFail ? '<label class="check"><input type="checkbox" data-zoom checked> Zoom is still set to fail. Untick to fix it.</label>' : ''}`;
  } else {
    title = notice?.kind === 'duplicate' ? `You're already signed up, ${first}.` : `You're in, ${first}.`;
    text = notice?.kind === 'duplicate' ? 'No second registration was made and no second email was sent.' : 'Nobody had to lift a finger. All of this just happened by itself:';
    actions = `<a class="btn btn-solid" href="#inbox">Open the email</a> <button class="btn" data-open-panel>Watch behind the scenes</button> <button class="linkbtn" data-cancel="${r.id}">Cancel my seat</button>`;
  }
  return `<section id="result" class="result ${r.missing ? 'bad' : ''}" tabindex="-1" aria-live="polite">
    <p class="kicker">${esc(w.title)} · ${dateTime(w.start)}</p><h2>${title}</h2><p>${text}</p>
    ${r.status === 'active' || r.status === 'payment' ? checklist(r, notice?.fresh) : ''}
    <div class="actions">${actions}</div></section>`;
}

function workshopsPage() {
  const local = TZ !== state.hostTz;
  return `
  <section class="hero">
    <div>
      <p class="hello">Hi, I'm Nora.</p>
      <h1>Small, kind writing workshops for people with a story waiting.</h1>
      <p class="lede">I teach online from my kitchen in Asheville. Bring your half-finished pages, or none at all. We'll write together.</p>
      <p><button class="btn btn-solid" data-jump>Save my seat</button></p>
      <p class="demo-tip"><strong>Try the demo:</strong> sign up with the sample details, then watch the payment, joining link, emails and reminders take care of themselves.</p>
    </div>
    ${ART}
  </section>
  ${result()}
  <section id="signup">
    <h2>January workshops</h2>
    <p class="soft">${local ? `Times are shown in your time zone. Nora hosts from Eastern Time.` : 'Times are in Eastern Time, yours and Nora\'s.'}</p>
    <form id="form" novalidate>
      <fieldset class="cards"><legend class="sr">Choose a workshop</legend>
      ${state.workshops.map((w) => `<label class="card"><input type="radio" name="ws" value="${w.id}" ${chosen === w.id ? 'checked' : ''}>
        <span class="card-date"><b>${fmt(w.start, { day: 'numeric' })}</b>${fmt(w.start, { month: 'short' })}</span>
        <span class="card-body"><span class="tags"><span class="tag ${w.price ? 'paid' : 'free'}">${price(w)}</span><span class="tag ${w.left ? '' : 'full'}">${w.left ? `${w.left} of ${w.seats} seats left` : 'Full · join the waitlist'}</span></span>
        <strong>${w.title}</strong><span>${w.blurb}</span>
        <span class="time">${dateTime(w.start)} · ${w.minutes} min${local ? `<br><small>Nora's time: ${dateTime(w.start, state.hostTz)}</small>` : ''}</span></span></label>`).join('')}
      </fieldset>
      <div class="fields">
        <h3>Your details <small>(sample filled in, no real ones needed)</small></h3>
        <label>Name<input name="name" value="${esc(form.name)}" autocomplete="off" maxlength="60"></label>
        <label>Email<input name="email" type="email" value="${esc(form.email)}" autocomplete="off" maxlength="100"></label>
        <button class="btn btn-solid big" type="submit">${ws(chosen).left === 0 ? 'Join the waitlist' : ws(chosen).price ? `Sign up and pay $${ws(chosen).price} (pretend)` : 'Save my free seat'}</button>
        <label class="check"><input type="checkbox" data-zoom ${state.zoomFail ? 'checked' : ''}> Test a bad day: make Zoom fail <em>(simulated)</em></label>
      </div>
    </form>
  </section>
  <section class="notes">
    <h2>Kind words <span class="tag">Sample reviews</span></h2>
    <div>
      <blockquote><p>I wrote more in ninety minutes than I had since spring.</p><cite>Priya N.</cite></blockquote>
      <blockquote><p>Nora reads your sentence back to you and suddenly you like it.</p><cite>Marcus T.</cite></blockquote>
      <blockquote><p>The reminder the night before is why I actually showed up.</p><cite>Elena V.</cite></blockquote>
    </div>
  </section>`;
}

// ---------- inbox ----------
function skipBox() {
  const n = state.next;
  return `<div class="skipbox"><div><strong>Skip ahead in time</strong><span>${n ? `Next to go out: ${n.label.toLowerCase()}, ${dateTime(n.due)}` : 'Nothing is waiting to be sent.'}</span></div>
    <button class="btn btn-solid" data-skip ${n ? '' : 'disabled'}>Skip to the next email</button></div>`;
}

const KIND = { confirm: 'Confirmation', day: '1-day reminder', hour: '1-hour reminder', followup: 'Follow-up', waitlist: 'Waitlist', cancel: 'Cancellation', claim: 'Seat opened' };

function emailLinks(e) {
  const r = reg(e.regId);
  const live = r.status !== 'cancelled';
  return e.links.map((l) => {
    if (l === 'ics') return live ? `<a class="btn" href="/api/ics/${r.id}" download>Add to calendar</a>` : '';
    if (l === 'join') return live ? `<a class="btn btn-solid" href="/join/${r.id}" target="_blank">Join on Zoom (simulated)</a>` : '';
    if (l === 'replay') return `<a class="btn btn-solid" href="/replay/${r.id}" target="_blank">Watch the replay (simulated)</a>`;
    if (l === 'claim') return r.status === 'payment' ? `<button class="btn btn-solid" data-pay="${r.id}">Claim my seat</button>` : '';
    const w = ws(r.ws);
    return (r.status === 'active' || r.status === 'waitlisted') && !w.started ? `<button class="linkbtn" data-cancel="${r.id}">${r.status === 'waitlisted' ? 'Leave the waitlist' : 'Cancel my seat'}</button>` : '';
  }).join(' ');
}

function inboxPage() {
  return `<section class="narrow"><h1>Your inbox <span class="sim">Simulated</span></h1>
    <p class="soft">These are the emails the system would send. Nothing leaves this page.</p>
    ${skipBox()}
    ${state.emails.length ? state.emails.map((e, i) => `<details class="mail" ${i === 0 ? 'open' : ''} data-mail="${e.id}">
      <summary><span class="tag">${KIND[e.type]}</span><strong>${esc(e.subject)}</strong><time>${dateTime(e.at)}</time></summary>
      <div class="mail-body"><p class="from">From Nora at Hearth &amp; Margin · to ${esc(e.to)}</p>
      ${e.lines.map((l) => `<p>${esc(l)}</p>`).join('')}
      ${e.type === 'cancel' ? '' : `<p class="when"><strong>${esc(e.workshop)}</strong><br>${esc(e.local)}${e.host ? `<br><span>Nora's time: ${esc(e.host)}</span>` : ''}</p>`}
      <div class="actions">${emailLinks(e)}</div>
      <p class="sign">Warmly, Nora</p></div></details>`).join('')
    : '<p class="empty">No emails yet. <a href="#workshops">Sign up for a workshop</a> and the confirmation lands here.</p>'}
  </section>`;
}

// ---------- host view ----------
function hostPage() {
  const active = state.regs.filter((r) => r.status === 'active');
  const paid = active.reduce((n, r) => n + (r.steps.payment?.s === 'done' ? ws(r.ws).price : 0), 0);
  const stuck = active.filter((r) => r.missing).length;
  const paidText = (r) => (!ws(r.ws).price ? 'Free' : r.steps.payment?.s !== 'done' ? 'Not paid' : r.status === 'cancelled' ? 'Refunded' : `Paid $${ws(r.ws).price}`);
  const rows = (w) => state.regs.filter((r) => r.ws === w.id).sort((a, b) => a.sample - b.sample).map((r) => `<tr class="${r.sample ? '' : 'you'}">
    <td data-l="Name"><strong>${esc(r.name)}</strong> <span class="tag ${r.sample ? '' : 'yours'}">${r.sample ? 'sample' : 'you'}</span><small>${esc(r.email)}</small></td>
    <td data-l="Status">${pill(r)}</td><td data-l="Payment">${paidText(r)}</td>
    <td data-l="Missing step">${r.missing ? `<strong class="miss">${state.stepNames[r.missing]}</strong>` : r.status === 'payment' ? 'Payment' : 'None'}</td>
    <td class="row-actions">${r.missing ? `<button class="btn btn-solid small" data-retry="${r.id}" aria-label="Retry ${esc(r.name)}">Retry</button>` : ''}${['active', 'waitlisted', 'payment'].includes(r.status) && !w.started ? `<button class="btn small" data-cancel="${r.id}" aria-label="Cancel ${esc(r.name)}">Cancel</button>` : ''}</td></tr>`).join('');
  return `<section><h1>What Nora sees</h1><p class="soft">Only your own demo copy. Try cancelling someone in the full circle to move the waitlist up.</p>
    <dl class="stats"><div><dt>Signed up</dt><dd>${active.length}</dd></div><div><dt>Pretend money taken</dt><dd>$${paid}</dd></div><div><dt>On a waitlist</dt><dd>${state.regs.filter((r) => r.status === 'waitlisted').length}</dd></div><div class="${stuck ? 'bad' : ''}"><dt>Missing a step</dt><dd>${stuck}</dd></div></dl>
    ${state.workshops.map((w) => `<h2>${w.title}</h2><p class="soft">${dateTime(w.start)} · ${price(w)} · ${w.seats - w.left} of ${w.seats} seats taken${w.waiting ? ` · ${w.waiting} waiting` : ''}</p>
      <table><thead><tr><th>Name</th><th>Status</th><th>Payment</th><th>Missing step</th><th><span class="sr">Actions</span></th></tr></thead><tbody>${rows(w)}</tbody></table>`).join('')}
  </section>`;
}

function howPage() {
  return `<section class="narrow prose"><h1>How it works</h1>
    <ol>
      <li><strong>Someone signs up.</strong> Their details are saved first, so nothing is lost if another service is down.</li>
      <li><strong>They pay</strong> (paid workshops only). Here it's pretend; for real, a payment provider's own secure page takes the card.</li>
      <li><strong>Kajabi gives them the course access</strong> (called an "offer"), so handouts and replays are waiting.</li>
      <li><strong>Zoom makes them a personal joining link</strong> (called "registering" them).</li>
      <li><strong>Emails go out by themselves:</strong> confirmation with a calendar file, a reminder a day before, another an hour before, and the replay afterwards.</li>
    </ol>
    <p>If someone signs up twice, nothing is doubled. If they cancel, their reminders stop and the next person on the waitlist moves up. If a service is down, the signup is kept and "Retry" finishes only what's missing.</p>
    <p><span class="sim">Simulated</span> In this demo Kajabi, Zoom, email and payment are all stand-ins. No accounts are connected.</p>
    <details><summary>Technical detail</summary>
      <p>Kajabi: each offer has an Activation URL (grant access) and a Deactivation URL (remove it). A real build would post the name, email and an ID to them.</p>
      <p>Zoom: the registrants API returns a registrant ID and a unique join link for each person. The host needs a paid (Licensed) Zoom user with registration turned on.</p>
      <p>Each step is recorded per signup, so a retry skips what is done, and an email of one kind is never sent twice for the same signup.</p>
    </details></section>`;
}

// ---------- panel ----------
function paintPanel() {
  const panel = $('#panel');
  if (panel.hidden) return;
  const latest = (current && reg(current)) || mine().at(-1);
  const scroll = panel.scrollTop;
  panel.innerHTML = `<div class="panel-head"><h2>Behind the scenes</h2><button class="btn small" data-close-panel>Close</button></div>
    <p class="sim-note"><span class="sim">Simulated</span> Kajabi, Zoom, email and payment</p>
    ${latest ? `<h3>${esc(latest.name)}: ${esc(ws(latest.ws).title)}</h3><p>${pill(latest)}</p>${latest.status === 'cancelled' || latest.status === 'waitlisted' ? '' : checklist(latest)}${latest.missing ? `<button class="btn btn-solid" data-retry="${latest.id}">Retry the missing steps</button>` : ''}` : '<p>Sign up and each step appears here.</p>'}
    <fieldset><legend>Try things</legend>
      <label class="check"><input type="checkbox" data-zoom ${state.zoomFail ? 'checked' : ''}> Make Zoom fail <em>(simulated)</em></label>
      ${skipBox()}
      <button class="linkbtn" data-reset>Reset this demo</button></fieldset>
    ${latest ? `<h3>Scheduled emails</h3><ul class="jobs">${state.jobs.filter((j) => j.regId === latest.id).map((j) => `<li class="${j.status}"><span>${j.label}<small>${dateTime(j.due)}</small></span><b>${{ scheduled: 'Waiting', sent: 'Sent', cancelled: 'Stopped', skipped: 'Too late to send' }[j.status]}</b></li>`).join('') || '<li><span>None yet</span></li>'}</ul>` : ''}
    <h3>What just happened</h3><ol class="log">${state.log.map((l) => `<li class="${l.level}"><time>${stamp(l.at)}</time><span>${esc(l.msg)}</span></li>`).join('') || '<li><span>Nothing yet.</span></li>'}</ol>`;
  panel.scrollTop = scroll;
}

function openPanel(open) {
  $('#panel').hidden = !open;
  $('#panelBtn').setAttribute('aria-expanded', String(open));
  document.body.classList.toggle('panel-open', open);
  paintPanel();
}

// ---------- paint ----------
// Re-drawing replaces the page, so put keyboard focus back on the same control.
function focusKey(el) {
  if (!el || el === document.body) return null;
  const inside = el.closest('#panel') ? '#panel ' : el.closest('#main') ? '#main ' : '';
  if (!inside) return null;
  for (const a of ['data-pay', 'data-retry', 'data-cancel', 'data-skip', 'data-zoom', 'data-reset', 'data-close-panel', 'data-open-panel', 'name']) {
    if (el.hasAttribute(a)) return `${inside}[${a}${el.getAttribute(a) ? `="${el.getAttribute(a)}"` : ''}]${el.type === 'radio' ? `[value="${el.value}"]` : ''}`;
  }
  return null;
}

let painted = '';
function render() {
  const key = focusKey(document.activeElement);
  const view = tab();
  const open = new Map([...document.querySelectorAll('[data-mail]')].map((d) => [d.dataset.mail, d.open]));
  $('#main').innerHTML = { workshops: workshopsPage, inbox: inboxPage, host: hostPage, how: howPage }[view]();
  if (painted === view && view === 'inbox') for (const d of document.querySelectorAll('[data-mail]')) if (open.has(d.dataset.mail)) d.open = open.get(d.dataset.mail);
  painted = view;
  for (const a of document.querySelectorAll('[data-tab]')) a.toggleAttribute('aria-current', a.dataset.tab === view);
  $('#count').hidden = !state.emails.length;
  $('#count').textContent = state.emails.length;
  $('#clockbar').hidden = !state.offset;
  $('#clockbar').innerHTML = state.offset ? `<span><strong>Demo clock:</strong> ${dateTime(state.now)} (skipped ahead)</span><button class="linkbtn" data-reset>Reset</button>` : '';
  $('#homeLink').href = state.links.home;
  $('#upworkLink').href = state.links.upwork;
  paintPanel();
  if (key) $(key)?.focus({ preventScroll: true });
}

function showResult(res) {
  if (!res) return;
  if (res.kind === 'error') { $('#alert').textContent = res.message; return; }
  current = res.regId;
  notice = { kind: res.kind, promoted: res.promoted, fresh: res.kind === 'signed' };
  if (tab() !== 'workshops') { history.pushState(null, '', '#workshops'); }
  render();
  notice.fresh = false;
  const el = $('#result');
  el?.scrollIntoView({ block: 'start' });
  el?.focus({ preventScroll: true });
}

// ---------- dialogs ----------
const dialog = $('#dialog');
function checkout(id) {
  const r = reg(id);
  const w = ws(r.ws);
  dialog.innerHTML = `<p class="sim">Simulated checkout</p><h2>${esc(w.title)}</h2><p class="amount">$${w.price}</p>
    <p>There are no card boxes here on purpose. Nothing is charged.</p>
    <p id="payMsg" class="paymsg" role="alert">${r.steps.payment?.s === 'failed' ? 'That card was declined. You have not been charged. You can try again.' : ''}</p>
    <button class="btn btn-solid big" data-outcome="ok" data-reg="${id}">Pay with pretend card</button>
    <button class="btn big" data-outcome="declined" data-reg="${id}">Try a card that gets declined</button>
    <button class="linkbtn" data-dismiss>Not now</button>`;
  if (!dialog.open) dialog.showModal();
}
function confirmCancel(id) {
  const r = reg(id);
  dialog.innerHTML = `<h2>Cancel ${r.sample ? `${esc(r.name)}'s` : 'your'} ${r.status === 'waitlisted' ? 'waitlist place' : 'seat'}?</h2><p>${esc(ws(r.ws).title)}. Reminders stop straight away.</p>
    <button class="btn btn-solid big" data-confirm-cancel="${id}">Yes, cancel it</button><button class="linkbtn" data-dismiss>Keep it</button>`;
  dialog.showModal();
}

async function doCancel(id) {
  const who = reg(id);
  const res = await act('/api/cancel', { regId: id });
  if (!res) return;
  if (res.kind === 'error') $('#alert').textContent = res.message;
  else if (!who.sample) { if (tab() === 'workshops') showResult(res); else { current = id; notice = res; render(); } }
  if (res.promoted) $('#alert').textContent = `${res.promoted} was next on the waitlist and moved up.`;
}

document.addEventListener('click', async (e) => {
  const t = e.target.closest('button, a');
  if (!t) return;
  const d = t.dataset;
  if (d.jump !== undefined) { $('#signup').scrollIntoView({ behavior: 'smooth' }); $('#form input[type=radio]:checked').focus({ preventScroll: true }); }
  else if (d.pay) checkout(d.pay);
  else if (d.retry) { const inPanel = !!t.closest('#panel'); const res = await act('/api/retry', { regId: d.retry }); if (tab() === 'workshops' && !inPanel) showResult(res); }
  else if (d.cancel) confirmCancel(d.cancel);
  else if (d.confirmCancel) { dialog.close(); await doCancel(d.confirmCancel); }
  else if (d.outcome) {
    for (const b of dialog.querySelectorAll('button')) b.disabled = true;
    const res = await act('/api/pay', { regId: d.reg, outcome: d.outcome });
    if (res?.kind === 'declined') { checkout(d.reg); current = d.reg; notice = res; render(); }
    else { dialog.close(); showResult(res); }
  }
  else if (d.dismiss !== undefined) dialog.close();
  else if (d.skip !== undefined) { const res = await act('/api/skip'); if (res?.kind === 'error') $('#alert').textContent = res.message; }
  else if (d.reset !== undefined || t.id === 'resetBtn') { current = null; notice = null; chosen = 'circling'; Object.assign(form, { name: 'Sam Rivera', email: 'sam.rivera@example.com' }); history.pushState(null, '', '#workshops'); await act('/api/reset'); scrollTo(0, 0); }
  else if (t.id === 'panelBtn') openPanel($('#panel').hidden);
  else if (d.openPanel !== undefined) { openPanel(true); $('[data-close-panel]').focus(); }
  else if (d.closePanel !== undefined) { openPanel(false); $('#panelBtn').focus(); }
});

$('.skip').addEventListener('click', (e) => { e.preventDefault(); $('#main').focus(); });
document.addEventListener('change', async (e) => {
  if (e.target.matches('[data-zoom]')) await act('/api/zoom', { on: e.target.checked });
  else if (e.target.name === 'ws') { chosen = e.target.value; render(); }
});
document.addEventListener('input', (e) => { if (e.target.name in form) form[e.target.name] = e.target.value; });

document.addEventListener('submit', async (e) => {
  e.preventDefault();
  const res = await act('/api/signup', { ws: chosen, ...form, tz: TZ });
  if (!res) return;
  showResult(res);
  if (res.kind === 'pay') checkout(res.regId);
  else if (res.kind !== 'error' && matchMedia('(min-width: 1200px)').matches) openPanel(true);
});

document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#panel').hidden && !dialog.open) { openPanel(false); $('#panelBtn').focus(); } });
addEventListener('hashchange', () => { $('#alert').textContent = ''; render(); scrollTo(0, 0); });
addEventListener('popstate', () => state && render());

state = await api(`/api/state?tz=${encodeURIComponent(TZ)}`);
render();
// Reminders that fall due in real time show up without a reload.
setInterval(async () => { if (!busy && !dialog.open && document.visibilityState === 'visible' && tab() === 'inbox') { state = await api('/api/state'); render(); } }, 30_000);
