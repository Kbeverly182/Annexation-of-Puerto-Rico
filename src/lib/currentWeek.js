import { useState, useEffect } from 'react';
import { defaultSeasonYear } from './utils';

// "The current week" is decided purely by the calendar — nobody has to press anything.
//
// NFL Week 1 always kicks off on the Thursday after Labor Day (first Monday of September), and every
// week after that is exactly 7 days later. A new week becomes "current" on the Tuesday morning after the
// previous week's Monday-night game: Tuesday 6:00 AM Eastern. (Change FLIP_HOUR_ET to move that moment.)
// Week 1 is current from the Tuesday before the opener; before that (offseason) it shows Week 1;
// after Week 18 it stays on Week 18.
export const FLIP_HOUR_ET = 6;
export const LAST_WEEK = 18;

const etHour = new Intl.DateTimeFormat('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone: 'America/New_York' });

// The exact moment (ms since 1970) of `hour`:00 Eastern on the given calendar date, daylight-saving safe.
function etInstant(y, m, d, hour) {
  for (const offset of [5, 4]) { // EST is UTC-5, EDT is UTC-4
    const t = Date.UTC(y, m - 1, d, hour + offset);
    if (Number(etHour.format(t)) === hour) return t;
  }
  return Date.UTC(y, m - 1, d, hour + 5);
}

const cache = {};
// ms timestamps when Week 1..18 become current, for a season (the year its September falls in).
export function weekStarts(seasonYear) {
  if (cache[seasonYear]) return cache[seasonYear];
  const sep1 = new Date(Date.UTC(seasonYear, 8, 1)).getUTCDay(); // 0 = Sunday … 6 = Saturday
  const laborDay = 1 + ((1 - sep1 + 7) % 7);                     // first Monday of September
  const starts = [];
  for (let n = 1; n <= LAST_WEEK; n++) {
    const dt = new Date(Date.UTC(seasonYear, 8, laborDay + 1 + 7 * (n - 1))); // the Tuesday that opens week n
    starts.push(etInstant(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate(), FLIP_HOUR_ET));
  }
  return (cache[seasonYear] = starts);
}

export function nflCurrentWeek(now = Date.now(), seasonYear = defaultSeasonYear()) {
  const t = typeof now === 'number' ? now : now.getTime();
  const starts = weekStarts(seasonYear);
  let week = 1;
  for (let i = 0; i < starts.length; i++) if (t >= starts[i]) week = i + 1;
  return week;
}

// React hook: the current week, re-checked every minute so it flips by itself while a page is open.
export function useNflCurrentWeek() {
  const [week, setWeek] = useState(() => nflCurrentWeek());
  useEffect(() => {
    const id = setInterval(() => setWeek(w => { const n = nflCurrentWeek(); return n === w ? w : n; }), 60000);
    return () => clearInterval(id);
  }, []);
  return week;
}
