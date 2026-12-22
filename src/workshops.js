export const HOST_TZ = 'America/New_York';
export const HOST = { name: 'Nora Bellamy', brand: 'Hearth & Margin' };

const LIST = [
  { id: 'circling', title: 'Find the Story You Keep Circling', day: '09', time: '11:00', minutes: 90, price: 0, seats: 30, taken: 5,
    blurb: 'A gentle Saturday morning for people who keep almost starting. You will leave with one page and a next step.' },
  { id: 'chapter', title: 'Write the Messy First Chapter', day: '14', time: '19:00', minutes: 120, price: 45, seats: 12, taken: 4,
    blurb: 'Two hours, camera optional. We draft badly on purpose, then find the good sentence hiding in it.' },
  { id: 'circle', title: 'Kitchen Table Revision Circle', day: '23', time: '13:00', minutes: 90, price: 0, seats: 6, taken: 6,
    blurb: 'Six writers, one table, honest and kind notes on your pages. It is small on purpose, and it fills.' },
];

// The next January that is still ahead. January in New York is always UTC-5.
export function workshopsFor(createdAt) {
  let year = new Date(createdAt).getUTCFullYear();
  if (Date.parse(`${year}-01-07T00:00:00-05:00`) < createdAt) year += 1;
  return LIST.map((w) => {
    const start = Date.parse(`${year}-01-${w.day}T${w.time}:00-05:00`);
    return { ...w, start, end: start + w.minutes * 60_000 };
  });
}
