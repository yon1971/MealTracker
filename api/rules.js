// Meal rules. Same behaviour as the website's server.js: when a rule changes there, change it here too.
// Nothing here is shown to people as is: errors are codes, and the app holds the texts in its translation files.
export const TYPES = ['breakfast', 'lunch', 'dinner'];
export const DEFAULTS = {
  gap: 240,
  second: '11:30',
  third: '17:00',
  breakfast: { from: '06:00', to: '23:59' },
  lunch: { from: '11:30', to: '23:59' },
  dinner: { from: '06:00', to: '23:59' },
};
export const MIN = 60000;

const pad = (n) => String(n).padStart(2, '0');
export const toMin = (s) => {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(s ?? '').trim());
  return m ? m[1] * 60 + +m[2] : null;
};
export const toClock = (n) => `${pad(Math.floor(n / 60))}:${pad(n % 60)}`;

// The process runs with TZ=Asia/Jerusalem, so local getters are Israel time
export const clockMin = (ms) => new Date(ms).getHours() * 60 + new Date(ms).getMinutes();
export const clock = (ms) => toClock(clockMin(ms));
export const dayStart = (ms) => new Date(ms).setHours(0, 0, 0, 0);
export const timeOn = (hhmm, day) => {
  const m = toMin(hhmm);
  return m === null ? null : new Date(day).setHours(Math.floor(m / 60), m % 60, 0, 0);
};

export const normalize = (raw) => {
  const src = raw && typeof raw === 'object' ? raw : {};
  const gap = parseInt(src.gap, 10);
  const out = { gap: gap >= 0 && gap <= 720 ? gap : DEFAULTS.gap };
  for (const k of ['second', 'third']) out[k] = toMin(src[k]) === null ? DEFAULTS[k] : toClock(toMin(src[k]));
  for (const t of TYPES) {
    const from = toMin(src[t]?.from);
    const to = toMin(src[t]?.to);
    out[t] = from !== null && to !== null && from < to ? { from: toClock(from), to: toClock(to) } : { ...DEFAULTS[t] };
  }
  return out;
};

export class Fail extends Error {
  constructor(code, params = {}, status = 400) {
    super(code);
    Object.assign(this, { code, params, status });
  }
}

const ordinalFrom = (s, n) => (n === 2 ? s.second : n === 3 ? s.third : null);

const checkHours = (s, type, start) => {
  const { from, to } = s[type];
  if (clockMin(start) < toMin(from)) throw new Fail('meal_too_early', { type, time: from });
  if (clockMin(start) > toMin(to)) throw new Fail('meal_too_late', { type, time: to });
};

// Everything the "today" screen needs. meals: today's meals by start; lastEnd: end of the last finished meal, any day
export const dayStatus = (s, meals, active, lastEnd, now) => {
  const count = meals.length;
  const firstFrom = toClock(Math.min(...TYPES.map((t) => toMin(s[t].from))));
  const buttons = {};
  for (const t of TYPES) {
    let note = null;
    if (meals.some((m) => m.type === t)) note = { code: 'eaten' };
    else if (clockMin(now) < toMin(s[t].from)) note = { code: 'from', time: s[t].from };
    else if (clockMin(now) > toMin(s[t].to)) note = { code: 'until', time: s[t].to };
    buttons[t] = note;
  }
  const out = { state: 'ready', count, firstFrom, buttons, wait: null };
  if (active) out.state = 'active';
  else if (clockMin(now) < toMin(firstFrom)) out.state = 'early';
  else if (count >= 3) out.state = 'max';
  else {
    const gapAt = lastEnd ? lastEnd + s.gap * MIN : 0;
    const hour = ordinalFrom(s, count + 1);
    const hourAt = hour ? timeOn(hour, now) : 0;
    const at = Math.max(gapAt, hourAt);
    if (now < at) {
      out.state = 'wait';
      out.wait = { from: lastEnd, at, fromClock: clock(lastEnd), atClock: clock(at), ordinal: hourAt > gapAt ? count + 1 : null };
    }
  }
  return out;
};

export const checkStart = (s, type, meals, active, lastEnd, now) => {
  if (!TYPES.includes(type)) throw new Fail('bad_type');
  checkHours(s, type, now);
  if (meals.length >= 3) throw new Fail('max_meals');
  if (meals.some((m) => m.type === type)) throw new Fail('already_eaten', { type });
  if (active) throw new Fail('meal_active');
  const hour = ordinalFrom(s, meals.length + 1);
  if (hour && clockMin(now) < toMin(hour)) throw new Fail('ordinal_early', { ordinal: meals.length + 1, time: hour });
  if (lastEnd && now < lastEnd + s.gap * MIN) throw new Fail('need_gap', { gap: s.gap, time: clock(lastEnd + s.gap * MIN) });
};

// Checks a meal with the given times (end null = still running) against the other meals of today
export const checkTimes = (s, { type, start, end, adding }, others, now) => {
  if (!TYPES.includes(type)) throw new Fail('bad_type');
  if (start > now) throw new Fail('start_future');
  if (end && end > now) throw new Fail('end_future');
  if (end && end <= start) throw new Fail('end_before_start');
  checkHours(s, type, start);
  if (adding && others.length >= 3) throw new Fail('max_meals');
  if (others.some((o) => o.type === type)) throw new Fail('already_eaten', { type });

  [...others, { start, me: true }]
    .sort((a, b) => a.start - b.start)
    .forEach((m, i) => {
      const from = ordinalFrom(s, i + 1);
      if (from && clockMin(m.start) < toMin(from)) {
        throw new Fail(m.me ? 'ordinal_early' : 'ordinal_shift', { ordinal: i + 1, time: from, start: clock(m.start) });
      }
    });

  const gap = s.gap * MIN;
  const myEnd = end || now;
  for (const o of others) {
    const oEnd = o.end || now;
    const other = { type: o.type, start: clock(o.start), end: o.end ? clock(o.end) : null, gap: s.gap };
    if (start < oEnd && o.start < myEnd) throw new Fail('overlap', other);
    if (o.start <= start && start - oEnd < gap) throw new Fail('gap_after', { ...other, time: clock(oEnd + gap) });
    if (o.start > start && o.start - myEnd < gap) throw new Fail('gap_before', { ...other, time: clock(o.start - gap) });
  }
};

// Settings form -> value to store
export const parseSettings = (b) => {
  const gap = Number(b.gap);
  if (!Number.isInteger(gap) || gap < 0 || gap > 720) throw new Fail('bad_gap');
  const out = { gap };
  for (const k of ['second', 'third']) {
    if (toMin(b[k]) === null) throw new Fail('bad_time');
    out[k] = toClock(toMin(b[k]));
  }
  if (toMin(out.second) > toMin(out.third)) throw new Fail('third_before_second');
  for (const type of TYPES) {
    const from = toMin(b[type]?.from);
    const to = toMin(b[type]?.to);
    if (from === null || to === null) throw new Fail('bad_time');
    if (from >= to) throw new Fail('range_order', { type });
    out[type] = { from: toClock(from), to: toClock(to) };
  }
  return out;
};
