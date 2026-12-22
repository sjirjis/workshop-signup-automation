// A calendar file (RFC 5545). Times are written in UTC, so every calendar app shows them
// correctly in its own time zone.
const stamp = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const text = (s) => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

// Lines longer than 75 bytes are folded onto continuation lines that start with a space.
function fold(line) {
  const enc = new TextEncoder();
  let out = '', width = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    if (width + n > 75) { out += '\r\n '; width = 1; }
    out += ch;
    width += n;
  }
  return out;
}

export function calendarFile({ uid, start, end, title, description, url, now }) {
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Hearth and Margin demo//Workshops//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${uid}@workshop-demo.invalid`,
    `DTSTAMP:${stamp(now)}`,
    `DTSTART:${stamp(start)}`,
    `DTEND:${stamp(end)}`,
    `SUMMARY:${text(title)}`,
    `DESCRIPTION:${text(description)}`,
    `LOCATION:${text(url)}`,
    `URL:${url}`,
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Workshop starts soon', 'TRIGGER:-PT15M', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR', '',
  ].map(fold).join('\r\n');
}
