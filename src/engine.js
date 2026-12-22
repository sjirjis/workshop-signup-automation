// The automation itself. Kajabi, Zoom, email and payment are simulated: each step only
// records what the real call would have done. No outside service is contacted.
import { HOST, HOST_TZ, workshopsFor } from './workshops.js';
import { safeZone, when } from './times.js';

const HOUR = 3_600_000;
const MAX_REGS = 40;
export const STEP_NAMES = {
  saved: 'Signup saved', payment: 'Payment taken (pretend)', kajabi: 'Kajabi offer granted (simulated)',
  zoom: 'Zoom registration made (simulated)', email: 'Confirmation email sent (simulated)', reminders: 'Reminders scheduled',
};
const REMINDERS = [
  { type: 'day', label: '1-day reminder', due: (w) => w.start - 24 * HOUR },
  { type: 'hour', label: '1-hour reminder', due: (w) => w.start - HOUR },
  { type: 'followup', label: 'Replay and follow-up', due: (w) => w.end + 2 * HOUR },
];
const SAMPLES = ['Priya N.', 'Marcus T.', 'Elena V.', 'Jo Whitaker', 'Dee Okafor', 'Sol Marin', 'Hannah K.', 'Theo Brandt', 'Ana Luz', 'Ruth Penn', 'Kit Alvarez', 'Ben Osei', 'Mara Quinn', 'Lou Ferris', 'Ivy Chen'];

export const stepsFor = (w) => ['saved', ...(w.price ? ['payment'] : []), 'kajabi', 'zoom', 'email', 'reminders'];
export const missingStep = (reg, w) => stepsFor(w).find((s) => reg.steps[s]?.s !== 'done');
export const simNow = (box) => Date.now() + box.offset;
const workshop = (box, id) => workshopsFor(box.createdAt).find((w) => w.id === id);
export const seatsTaken = (box, id) => box.regs.filter((r) => r.ws === id && (r.status === 'active')).length;

function log(box, msg, level = 'info', regId) {
  box.log.push({ at: simNow(box), msg, level, regId });
  if (box.log.length > 150) box.log.shift();
}
const newId = (box) => `r${++box.seq}`;

export function newBox() {
  const createdAt = Date.now();
  const box = { createdAt, offset: 0, zoomFail: false, seq: 0, regs: [], emails: [], jobs: [], log: [] };
  let n = 0;
  for (const w of workshopsFor(createdAt)) {
    for (let i = 0; i < w.taken; i++) {
      const name = SAMPLES[n++ % SAMPLES.length];
      const at = createdAt - (n * 5 + 2) * HOUR;
      box.regs.push({
        id: newId(box), ws: w.id, name, email: `${name.split(' ')[0].toLowerCase()}@example.com`, tz: HOST_TZ, sample: true,
        status: 'active', createdAt: at, steps: Object.fromEntries(stepsFor(w).map((s) => [s, { s: 'done', at }])),
      });
    }
  }
  return box;
}

// ---------- email (simulated: it only lands in the on-screen inbox) ----------
function sendEmail(box, reg, type, extra = {}) {
  if (reg.sample || box.emails.some((e) => e.regId === reg.id && e.type === type)) return false;
  const w = workshop(box, reg.ws);
  const first = reg.name.split(' ')[0];
  const local = when(w.start, reg.tz);
  const host = reg.tz === HOST_TZ ? null : when(w.start, HOST_TZ);
  const join = `/join/${reg.id}`;
  const copy = {
    confirm: {
      subject: extra.promoted ? `A seat opened up. You're in: ${w.title}` : `You're in: ${w.title}`,
      lines: [extra.promoted ? `Good news, ${first}. Someone had to step back, you were next on the list, and the seat is yours.` : `Hi ${first}, I'm so glad you're coming. Your seat is saved.`,
        'Add it to your calendar now, so future you does not forget. Your joining link is below and in the calendar file.'],
      links: ['ics', 'join', 'cancel'],
    },
    day: { subject: `Tomorrow: ${w.title}`, lines: [`Hi ${first}, we meet tomorrow. Bring something warm to drink and whatever you write with. No preparation needed.`], links: ['join', 'ics', 'cancel'] },
    hour: { subject: `In one hour: ${w.title}`, lines: [`${first}, we start in an hour. The door opens ten minutes early if you want to settle in.`], links: ['join'] },
    followup: { subject: `Your replay: ${w.title}`, lines: [`Thank you for coming, ${first}. If you missed it, or want to hear that last exercise again, the replay is yours for two weeks.`, 'Hit reply and tell me one line you wrote. I read every one.'], links: ['replay'] },
    waitlist: { subject: `You're on the waitlist: ${w.title}`, lines: [`Hi ${first}, the table is full right now, so I have put you on the waitlist. If a seat opens, you will be moved up automatically and get an email.`], links: ['cancel'] },
    cancel: { subject: `Cancelled: ${w.title}`, lines: [`Hi ${first}, your seat is cancelled and you will not get any more reminders for it.`, ...(extra.refund ? [`Your pretend payment of $${w.price} is marked as refunded. No real money was ever involved.`] : []), 'If you added it to your calendar, you can delete that entry. I hope to see you another time.'], links: [] },
    claim: { subject: `A seat opened up: ${w.title}`, lines: [`Hi ${first}, a seat is open and you were next. Finish the pretend payment to take it.`], links: ['claim', 'cancel'] },
  }[type];
  box.emails.push({ id: `e${++box.seq}`, regId: reg.id, type, at: simNow(box), to: reg.email, workshop: w.title, local, host, price: w.price, ...copy });
  return true;
}

// ---------- the signup steps. Safe to run again: finished steps are skipped ----------
export function runSteps(box, reg, { promoted = false } = {}) {
  const w = workshop(box, reg.ws);
  for (const step of stepsFor(w)) {
    if (reg.steps[step]?.s === 'done') continue;
    if (step === 'payment') return { ok: false, needsPayment: true };
    if (step === 'zoom' && box.zoomFail) {
      reg.steps.zoom = { s: 'failed', at: simNow(box) };
      log(box, `Zoom did not answer (simulated error). ${reg.name}'s signup${reg.steps.payment ? ' and payment are' : ' is'} kept. Waiting for Retry.`, 'bad', reg.id);
      return { ok: false, failed: 'zoom' };
    }
    if (step === 'kajabi') log(box, `Kajabi: offer "${w.title}" granted to ${reg.email} (simulated).`, 'good', reg.id);
    if (step === 'zoom') log(box, `Zoom: ${reg.name} added as a registrant, personal join link received (simulated).`, 'good', reg.id);
    if (step === 'email' && sendEmail(box, reg, 'confirm', { promoted })) log(box, `Confirmation email with calendar file sent to ${reg.email} (simulated).`, 'good', reg.id);
    if (step === 'reminders') {
      for (const r of REMINDERS) {
        if (box.jobs.some((j) => j.regId === reg.id && j.type === r.type)) continue;
        const due = r.due(w);
        box.jobs.push({ regId: reg.id, type: r.type, label: r.label, due, status: due > simNow(box) ? 'scheduled' : 'skipped' });
      }
      const count = box.jobs.filter((j) => j.regId === reg.id && j.status === 'scheduled').length;
      log(box, `${count} reminder email${count === 1 ? '' : 's'} scheduled for ${reg.name}.`, 'good', reg.id);
    }
    reg.steps[step] = { s: 'done', at: simNow(box) };
  }
  return { ok: true };
}

export function processDue(box) {
  const due = box.jobs.filter((j) => j.status === 'scheduled' && j.due <= simNow(box)).sort((a, b) => a.due - b.due);
  for (const job of due) {
    const reg = box.regs.find((r) => r.id === job.regId);
    if (reg.status !== 'active') { job.status = 'cancelled'; continue; }
    job.status = 'sent';
    if (sendEmail(box, reg, job.type)) log(box, `${job.label} sent to ${reg.email} (simulated).`, 'good', reg.id);
  }
}

export function signup(box, { ws, name, email, tz }) {
  const w = workshop(box, ws);
  name = String(name || '').trim().replace(/\s+/g, ' ').slice(0, 60);
  email = String(email || '').trim().toLowerCase().slice(0, 100);
  if (!w) return { kind: 'error', message: 'Pick a workshop.' };
  if (!name) return { kind: 'error', message: 'Add a name (any made-up one is fine).' };
  if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)) return { kind: 'error', message: 'That email address does not look right. The sample one is fine.' };

  const existing = box.regs.find((r) => r.ws === ws && r.email === email && r.status !== 'cancelled');
  if (existing) {
    log(box, `Duplicate check: ${email} already signed up for "${w.title}". No second registration made.`, 'warn', existing.id);
    if (existing.status === 'payment') return { kind: 'pay', regId: existing.id };
    return { kind: 'duplicate', regId: existing.id };
  }
  if (simNow(box) >= w.start) return { kind: 'error', message: 'On the demo clock, that workshop has already started. Press Reset to start over.' };
  if (box.regs.length >= MAX_REGS) return { kind: 'error', message: 'That is a lot of signups for one demo. Press Reset to start over.' };

  const reg = { id: newId(box), ws, name, email, tz: safeZone(tz), sample: false, status: 'active', createdAt: simNow(box), steps: { saved: { s: 'done', at: simNow(box) } } };
  const full = seatsTaken(box, ws) >= w.seats;
  box.regs.push(reg);
  log(box, `Signup saved: ${name} for "${w.title}".`, 'good', reg.id);
  if (full) {
    reg.status = 'waitlisted';
    sendEmail(box, reg, 'waitlist');
    log(box, `Workshop is full. ${name} added to the waitlist and emailed (simulated).`, 'warn', reg.id);
    return { kind: 'waitlist', regId: reg.id };
  }
  if (w.price) {
    reg.status = 'payment';
    return { kind: 'pay', regId: reg.id };
  }
  runSteps(box, reg);
  return { kind: 'signed', regId: reg.id };
}

export function pay(box, reg, outcome) {
  const w = workshop(box, reg.ws);
  if (reg.status !== 'payment') return { kind: 'duplicate', regId: reg.id };
  if (outcome === 'declined') {
    reg.steps.payment = { s: 'failed', at: simNow(box) };
    log(box, `Pretend card declined for ${reg.name}. Nothing granted, nothing charged.`, 'bad', reg.id);
    return { kind: 'declined', regId: reg.id };
  }
  if (seatsTaken(box, w.id) >= w.seats) return { kind: 'error', message: 'That seat has just gone. Nothing was charged.' };
  reg.status = 'active';
  reg.steps.payment = { s: 'done', at: simNow(box) };
  log(box, `Pretend payment of $${w.price} succeeded for ${reg.name}.`, 'good', reg.id);
  runSteps(box, reg);
  return { kind: 'signed', regId: reg.id };
}

export function cancel(box, reg) {
  if (reg.status === 'cancelled') return { kind: 'cancelled', regId: reg.id };
  const w = workshop(box, reg.ws);
  if (simNow(box) >= w.start) return { kind: 'error', message: 'That workshop has already started on the demo clock, so it cannot be cancelled.' };
  const heldSeat = reg.status === 'active';
  const refund = reg.steps.payment?.s === 'done';
  reg.status = 'cancelled';
  const stopped = box.jobs.filter((j) => j.regId === reg.id && j.status === 'scheduled');
  stopped.forEach((j) => (j.status = 'cancelled'));
  log(box, `${reg.name} cancelled "${w.title}". ${stopped.length} reminder${stopped.length === 1 ? '' : 's'} stopped.`, 'warn', reg.id);
  if (reg.steps.zoom?.s === 'done') log(box, `Zoom: registration cancelled for ${reg.email} (simulated).`, 'info', reg.id);
  if (reg.steps.kajabi?.s === 'done') log(box, `Kajabi: offer removed for ${reg.email} (simulated).`, 'info', reg.id);
  if (refund) log(box, `Pretend $${w.price} marked as refunded.`, 'info', reg.id);
  sendEmail(box, reg, 'cancel', { refund });

  let promoted;
  if (heldSeat && seatsTaken(box, w.id) < w.seats) {
    const next = box.regs.find((r) => r.ws === w.id && r.status === 'waitlisted');
    if (next) {
      promoted = next.name;
      log(box, `A seat opened. ${next.name} was next on the waitlist and moves up.`, 'good', next.id);
      if (w.price) {
        next.status = 'payment';
        sendEmail(box, next, 'claim');
      } else {
        next.status = 'active';
        runSteps(box, next, { promoted: true });
      }
    }
  }
  return { kind: 'cancelled', regId: reg.id, promoted };
}

export function retry(box, reg) {
  if (reg.status !== 'active') return { kind: 'error', message: 'Nothing to retry for this signup.' };
  if (!missingStep(reg, workshop(box, reg.ws))) return { kind: 'signed', regId: reg.id };
  log(box, `Retry for ${reg.name}: running only the missing steps.`, 'info', reg.id);
  runSteps(box, reg);
  return { kind: 'signed', regId: reg.id };
}

export function skipAhead(box) {
  const next = box.jobs.filter((j) => j.status === 'scheduled').sort((a, b) => a.due - b.due)[0];
  if (!next) return { kind: 'error', message: 'No emails are waiting to go out. Sign up for a workshop first.' };
  box.offset = next.due + 1000 - Date.now();
  log(box, `Demo clock skipped ahead to when the ${next.label.toLowerCase()} is due.`, 'info');
  processDue(box);
  return { kind: 'skipped' };
}
