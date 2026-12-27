require('dotenv').config();
const express = require('express');
const session = require('express-session');
const pg = require('pg');
const pgSession = require('connect-pg-simple')(session);
const bcrypt = require('bcrypt');
const methodOverride = require('method-override');
const expressLayouts = require('express-ejs-layouts');
const path = require('path');
const { SAMPLE_RECIPES, SAMPLE_GROUPS, findSample } = require('./sample-recipes');

const app = express();
// Shown in the site footer; bump "version" in package.json with each release
app.locals.appVersion = require('./package.json').version;
// The Android app offered for download. For a new one: put the APK in public/downloads and change the version here
app.locals.androidApp = { version: '1.0.0', url: '/downloads/MealTracker-1.0.0.apk' };
// Inline icon from public/icons.svg, e.g. <%- icon('edit') %>
app.locals.icon = (name, cls = '') =>
  `<svg class="icon ${cls}" aria-hidden="true"><use href="/icons.svg?v=${app.locals.appVersion}#${name}"></use></svg>`;
const PORT = process.env.PORT || 3000;

// Render (and most hosts) terminate HTTPS at a proxy; trust it so secure session cookies work
app.set('trust proxy', 1);

// ---------- Database (Neon PostgreSQL) ----------
const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL ? { rejectUnauthorized: false } : false,
});

// ---------- Session store (PostgreSQL) ----------
app.use(
  session({
    store: new pgSession({
      pool,
      tableName: 'sessions',
      createTableIfMissing: true,
    }),
    secret: process.env.SESSION_SECRET || 'dev-secret-change-me',
    resave: false,
    saveUninitialized: false,
    cookie: {
      maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
    },
  })
);

// ---------- Middleware ----------
app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(methodOverride('_method'));
app.use(express.static(path.join(__dirname, 'public')));
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.set('layout', 'layout');
app.use(expressLayouts);

// One-time error message carried across a redirect (shown by the layout)
app.use((req, res, next) => {
  if (req.session.flashError) {
    res.locals.error = req.session.flashError;
    delete req.session.flashError;
  }
  next();
});
const flashAndRedirect = (req, res, msg, to = '/') => {
  req.session.flashError = msg;
  res.redirect(to);
};

// Clock time in Israel time, e.g. "16:51"
const formatClock = (date) =>
  date.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Jerusalem' });

const MEAL_TYPES = ['breakfast', 'lunch', 'dinner'];
const MEAL_TYPE_LABELS = { breakfast: 'ארוחת בוקר', lunch: 'ארוחת צהריים', dinner: 'ארוחת ערב', snack: 'נשנוש' };
app.locals.mealTypeLabel = (type) => MEAL_TYPE_LABELS[type] || type;

// ---------- Meal time settings (per user) ----------
// gap: minimum break between meals, in minutes. from/to: the hours in which each meal may start.
// Defaults are the rules the site always had: start from 06:00, lunch from 11:30, 4 hours apart, before midnight.
// second/third: the 2nd and 3rd meal of the day may start only from these hours, whatever the gap.
const DEFAULT_MEAL_SETTINGS = {
  gap: 240,
  second: '11:30',
  third: '17:00',
  breakfast: { from: '06:00', to: '23:59' },
  lunch: { from: '11:30', to: '23:59' },
  dinner: { from: '06:00', to: '23:59' },
};
const HHMM_RE = /^([01]?\d|2[0-3]):([0-5]\d)$/;
const hhmmToMin = (s) => {
  const m = HHMM_RE.exec(String(s || '').trim());
  return m ? parseInt(m[1], 10) * 60 + parseInt(m[2], 10) : null;
};
const minToHHMM = (n) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
// Minutes since midnight of a date, in the server time zone (same clock as timeToday)
const clockMin = (date) => date.getHours() * 60 + date.getMinutes();
// Merges what the user saved with the defaults, so missing or broken values fall back
const normalizeMealSettings = (raw) => {
  const out = { gap: DEFAULT_MEAL_SETTINGS.gap };
  const src = raw && typeof raw === 'object' ? raw : {};
  const gap = parseInt(src.gap, 10);
  if (Number.isFinite(gap) && gap >= 0 && gap <= 720) out.gap = gap;
  for (const k of ['second', 'third']) {
    const v = hhmmToMin(src[k]);
    out[k] = v !== null ? minToHHMM(v) : DEFAULT_MEAL_SETTINGS[k];
  }
  for (const t of MEAL_TYPES) {
    const r = src[t] || {};
    const from = hhmmToMin(r.from);
    const to = hhmmToMin(r.to);
    out[t] = from !== null && to !== null && from < to ? { from: minToHHMM(from), to: minToHHMM(to) } : { ...DEFAULT_MEAL_SETTINGS[t] };
  }
  return out;
};
// "4 שעות", "3 שעות ו-30 דקות", "45 דקות"
const formatGap = (min) => {
  const h = Math.floor(min / 60);
  const m = min % 60;
  const hs = h === 1 ? 'שעה' : h === 2 ? 'שעתיים' : `${h} שעות`;
  if (!h) return `${m} דקות`;
  return m ? `${hs} ו-${m} דקות` : hs;
};
app.locals.formatGap = formatGap;
const ORDINAL_LABELS = { 2: 'הארוחה השנייה', 3: 'הארוחה השלישית' };
// Earliest clock time ("HH:MM") for the n-th meal of the day, or null when there is no such rule
const ordinalFrom = (settings, n) => (n === 2 ? settings.second : n === 3 ? settings.third : null);
// Error message if a meal of this type may not start at this time, else null
const mealRangeError = (settings, type, start) => {
  const r = settings[type];
  const t = clockMin(start);
  if (t < hhmmToMin(r.from)) return `${MEAL_TYPE_LABELS[type]} אפשר להתחיל רק מ-${r.from}`;
  if (t > hhmmToMin(r.to)) return `${MEAL_TYPE_LABELS[type]} אפשר להתחיל רק עד ${r.to}`;
  return null;
};

// ---------- Color themes ----------
const THEMES = [
  { id: 'night', name: 'לילה כחול', colors: ['#0f172a', '#1e293b', '#38bdf8'] },
  { id: 'light', name: 'בהיר', colors: ['#f1f5f9', '#ffffff', '#0274b0'] },
  { id: 'blush', name: 'ורוד בתיה', colors: ['#f7c6da', '#fde8f1', '#be185d'] },
  { id: 'lilac', name: 'לילך', colors: ['#f5f3ff', '#ffffff', '#7c4df0'] },
  { id: 'rosegold', name: 'רוז גולד', colors: ['#fbf3ef', '#fffaf7', '#a65a66'] },
  { id: 'peach', name: 'אפרסק', colors: ['#fff5ef', '#ffffff', '#f97366'] },
  { id: 'plum', name: 'שזיף לילי', colors: ['#1f1029', '#2d1a3b', '#f472b6'] },
  { id: 'mint', name: 'מנטה', colors: ['#effcf6', '#ffffff', '#0c7f75'] },
];
const THEME_IDS = THEMES.map((t) => t.id);
app.locals.themes = THEMES;

// ---------- Gender-aware Hebrew text ----------
// g(male, female, neutral): picks the text that matches the user's gender.
// neutral is used when the gender is not set (falls back to the male form if omitted).
const GENDERS = ['male', 'female'];
const pickGender = (gender, m, f, n) => (gender === 'female' ? f : gender === 'male' ? m : n === undefined ? m : n);
app.locals.gFor = pickGender; // for text about another user, e.g. on the admin page
app.locals.g = (m, f, n) => pickGender(null, m, f, n);
app.locals.gender = null;
const setGender = (res, gender) => {
  res.locals.gender = GENDERS.includes(gender) ? gender : null;
  res.locals.g = (m, f, n) => pickGender(res.locals.gender, m, f, n);
};

// Load the signed-in user on every request (theme, admin flag).
// If the account was deleted, the session is ended.
app.use(async (req, res, next) => {
  res.locals.user = null;
  req.isAdmin = false;
  req.mealSettings = normalizeMealSettings(null);
  if (req.session.userId) {
    try {
      const r = await pool.query('SELECT username, theme, is_admin, gender, meal_settings FROM users WHERE id = $1', [req.session.userId]);
      if (r.rows.length === 0) {
        return req.session.destroy(() => res.redirect('/login'));
      }
      const u = r.rows[0];
      req.session.theme = u.theme || null;
      req.isAdmin = !!u.is_admin;
      req.mealSettings = normalizeMealSettings(u.meal_settings);
      res.locals.user = { id: req.session.userId, username: u.username, isAdmin: req.isAdmin };
      setGender(res, u.gender);
    } catch (err) {
      console.error(err);
      res.locals.user = { id: req.session.userId, username: req.session.username, isAdmin: false };
    }
  }
  res.locals.theme = THEME_IDS.includes(req.session.theme) ? req.session.theme : 'night';
  res.locals.mealSettings = req.mealSettings;
  res.locals.mealTypes = MEAL_TYPES;
  res.locals.isAndroid = /Android/i.test(req.get('user-agent') || '');
  res.locals.currentPath = req.path; // marks the open page in the navigation
  next();
});

// ---------- Auth helpers ----------
const requireLogin = (req, res, next) => {
  if (!req.session.userId) return res.redirect('/login');
  next();
};

// Admin check reads the database on every request, so removing admin rights works at once
const requireAdmin = (req, res, next) => {
  if (!req.session.userId) return res.redirect('/login');
  if (!req.isAdmin) return res.status(403).send('אין לך הרשאה לדף הזה');
  next();
};

const hashPassword = (password) => bcrypt.hash(password, 10);
const comparePassword = (plain, hash) => bcrypt.compare(plain, hash);

// ---------- Recovery codes (password reset without email) ----------
const crypto = require('crypto');
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I
const normalizeCode = (code) => String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const generateRecoveryCode = () => {
  const bytes = crypto.randomBytes(16);
  let raw = '';
  for (let i = 0; i < 16; i++) raw += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return raw.match(/.{4}/g).join('-');
};
// Creates a new code for the user, stores only its hash, and returns the plain code to show once
const issueRecoveryCode = async (userId) => {
  const code = generateRecoveryCode();
  const hash = await bcrypt.hash(normalizeCode(code), 10);
  await pool.query('UPDATE users SET recovery_code_hash = $1 WHERE id = $2', [hash, userId]);
  return code;
};

// Small startup migrations for columns added after the first release
(async () => {
  const migrations = [
    'ALTER TABLE users ADD COLUMN IF NOT EXISTS recovery_code_hash VARCHAR(255)',
    'ALTER TABLE users ADD COLUMN IF NOT EXISTS theme VARCHAR(30)',
    'ALTER TABLE meals ADD COLUMN IF NOT EXISTS recipe_id INTEGER REFERENCES recipes(id) ON DELETE SET NULL',
    'ALTER TABLE recipes ADD COLUMN IF NOT EXISTS is_public BOOLEAN NOT NULL DEFAULT TRUE',
    'ALTER TABLE users ADD COLUMN IF NOT EXISTS is_admin BOOLEAN NOT NULL DEFAULT FALSE',
    'ALTER TABLE users ADD COLUMN IF NOT EXISTS gender VARCHAR(10)',
    'ALTER TABLE users ADD COLUMN IF NOT EXISTS meal_settings JSONB',
  ];
  for (const sql of migrations) {
    try {
      await pool.query(sql);
    } catch (err) {
      console.error('Migration failed:', sql, err.message);
    }
  }
})();

// Returns the recipe id if it belongs to the user, null for "no recipe", or undefined if invalid
const resolveRecipeId = async (userId, raw) => {
  if (raw === undefined || raw === null || raw === '') return null;
  const id = parseInt(raw, 10);
  if (!id) return undefined;
  const r = await pool.query('SELECT id FROM recipes WHERE id = $1 AND (user_id = $2 OR is_public)', [id, userId]);
  return r.rows.length ? id : undefined;
};

// ---------- Validation helpers ----------
// "HH:MM" today (server time zone, which is Israel time on Render) -> Date, or null
const timeToday = (hhmm, now = new Date()) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || '').trim());
  if (!m) return null;
  const h = parseInt(m[1], 10);
  const min = parseInt(m[2], 10);
  if (h > 23 || min > 59) return null;
  const d = new Date(now);
  d.setHours(h, min, 0, 0);
  return d;
};

// Checks the meal rules for a meal with the given times (end null = still running).
// Returns an error message, or null when the times are fine.
const validateMealTimes = async (userId, settings, { type, start, end, excludeId, now }) => {
  if (start > now) return 'שעת ההתחלה לא יכולה להיות בעתיד';
  if (end && end > now) return 'שעת הסיום לא יכולה להיות בעתיד';
  if (end && end <= start) return 'שעת הסיום חייבת להיות אחרי שעת ההתחלה';
  const rangeErr = mealRangeError(settings, type, start);
  if (rangeErr) return rangeErr;
  const gapMs = settings.gap * 60000;
  const gapText = formatGap(settings.gap);

  const dayStart = new Date(now);
  dayStart.setHours(0, 0, 0, 0);
  const others = (
    await pool.query('SELECT * FROM meals WHERE user_id = $1 AND started_at >= $2 AND id <> $3', [
      userId,
      dayStart.toISOString(),
      excludeId || 0,
    ])
  ).rows;
  if (!excludeId && others.length >= 3) return 'הגעת למקסימום של 3 ארוחות ביום';
  if (others.some((o) => o.type === type)) return `כבר יש ${MEAL_TYPE_LABELS[type]} היום`;

  // The 2nd and 3rd meals of the day (by start time) may start only from their hours
  const starts = [...others.map((o) => ({ start: new Date(o.started_at), me: false })), { start, me: true }].sort(
    (a, b) => a.start - b.start
  );
  for (let i = 0; i < starts.length; i++) {
    const from = ordinalFrom(settings, i + 1);
    if (from && clockMin(starts[i].start) < hhmmToMin(from)) {
      return starts[i].me
        ? `${ORDINAL_LABELS[i + 1]} של היום אפשרית רק מ-${from}`
        : `בגלל השינוי ${ORDINAL_LABELS[i + 1]} של היום (${formatClock(starts[i].start)}) תהיה לפני ${from}, וזה לא אפשרי`;
    }
  }

  const myEnd = end || now;
  for (const o of others) {
    const oStart = new Date(o.started_at);
    const oEnd = o.ended_at ? new Date(o.ended_at) : now;
    const label = `${MEAL_TYPE_LABELS[o.type] || 'ארוחה'} (${formatClock(oStart)}–${o.ended_at ? formatClock(oEnd) : 'עכשיו'})`;
    if (start < oEnd && oStart < myEnd) return `השעות חופפות ל${label}`;
    if (oStart <= start && start - oEnd < gapMs) {
      return `צריך הפסקה של ${gapText} אחרי ${label}. אפשר להתחיל מ-${formatClock(new Date(oEnd.getTime() + gapMs))}`;
    }
    if (oStart > start && oStart - myEnd < gapMs) {
      return `צריך הפסקה של ${gapText} לפני ${label}. הארוחה צריכה להסתיים עד ${formatClock(new Date(oStart.getTime() - gapMs))}`;
    }
  }
  return null;
};

// ---------- Routes ----------

// Redirect /meals to dashboard
app.get('/meals', requireLogin, (req, res) => {
  res.redirect('/');
});

// Home / dashboard
app.get('/', requireLogin, async (req, res) => {
  const userId = req.session.userId;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const todayISO = today.toISOString();

  try {
    // Today's meals
    const mealsResult = await pool.query(
      `SELECT m.*, r.name AS recipe_name
       FROM meals m LEFT JOIN recipes r ON r.id = m.recipe_id
       WHERE m.user_id = $1 AND m.started_at >= $2 ORDER BY m.started_at ASC`,
      [userId, todayISO]
    );
    const meals = mealsResult.rows;
    const recipesResult = await pool.query(
      `SELECT r.id, r.name, CASE WHEN r.user_id = $1 THEN NULL ELSE u.username END AS author
       FROM recipes r JOIN users u ON u.id = r.user_id
       WHERE r.user_id = $1 OR r.is_public
       ORDER BY (r.user_id = $1) DESC, r.name`,
      [userId]
    );
    const recipes = recipesResult.rows;

    // Count meals today
    const mealCount = meals.length;

    // Active meal (started, not ended)
    const activeMeal = meals.find((m) => !m.ended_at);

    // Last ended meal (for 4-hour break calculation)
    const endedMeals = meals.filter((m) => m.ended_at);
    const lastEnded = endedMeals.length > 0 ? endedMeals[endedMeals.length - 1] : null;

    // Can start a new meal?
    const now = new Date();
    const settings = req.mealSettings;
    const gapMs = settings.gap * 60000;
    let canStart = true;
    let startBlockReason = '';
    let blockKind = null; // 'early' | 'max' | 'active' | 'wait'
    let waitInfo = null;
    const firstFrom = minToHHMM(Math.min(...MEAL_TYPES.map((t) => hhmmToMin(settings[t].from))));

    if (clockMin(now) < hhmmToMin(firstFrom)) {
      canStart = false;
      startBlockReason = `ניתן להתחיל לאכול רק מ-${firstFrom}`;
      blockKind = 'early';
    } else if (mealCount >= 3) {
      canStart = false;
      startBlockReason = 'הגעת למקסימום של 3 ארוחות ביום';
      blockKind = 'max';
    } else if (activeMeal) {
      canStart = false;
      startBlockReason = 'יש לך ארוחה פעילה כרגע, יש לסיים אותה קודם';
      blockKind = 'active';
    } else if (lastEnded) {
      const lastEnd = new Date(lastEnded.ended_at);
      let nextAtDate = new Date(lastEnd.getTime() + gapMs);
      // The next meal is meal number mealCount + 1; the 2nd and 3rd have an earliest hour
      const ordFrom = ordinalFrom(settings, mealCount + 1);
      const ordDate = ordFrom ? timeToday(ordFrom, now) : null;
      const byHour = !!(ordDate && ordDate > nextAtDate);
      if (byHour) nextAtDate = ordDate;
      if (now < nextAtDate) {
        canStart = false;
        const minLeft = Math.ceil((nextAtDate - now) / 60000);
        const nextAt = formatClock(nextAtDate);
        startBlockReason = byHour
          ? `${ORDINAL_LABELS[mealCount + 1]} של היום אפשרית רק מ-${nextAt}`
          : `יש להמתין הפסקה של ${formatGap(settings.gap)} לפחות בין ארוחות. ניתן להתחיל ארוחה מ-${nextAt}`;
        blockKind = 'wait';
        waitInfo = {
          nextAt,
          lastEndClock: formatClock(lastEnd),
          lastEndISO: lastEnd.toISOString(),
          nextAtISO: nextAtDate.toISOString(),
          minLeft,
          byHour,
          ordinalLabel: ORDINAL_LABELS[mealCount + 1] || null,
        };
      }
    }

    // Each meal button: locked once that meal was eaten today, or outside its hours
    const mealButtons = {};
    for (const t of MEAL_TYPES) {
      const r = settings[t];
      const eaten = meals.some((m) => m.type === t);
      let note = null;
      if (eaten) note = 'כבר נאכלה היום';
      else if (clockMin(now) < hhmmToMin(r.from)) note = `זמינה מ-${r.from}`;
      else if (clockMin(now) > hhmmToMin(r.to)) note = `אפשר היה עד ${r.to}`;
      mealButtons[t] = { disabled: !!note, eaten, note };
    }
    const anyMealOpen = MEAL_TYPES.some((t) => !mealButtons[t].disabled);

    res.render('index', {
      meals,
      activeMeal,
      mealCount,
      canStart,
      startBlockReason,
      blockKind,
      waitInfo,
      mealButtons,
      anyMealOpen,
      firstFrom,
      breakfastFrom: settings.breakfast.from,
      mealSettings: settings,
      formatClock,
      recipes,
      nowClock: formatClock(now),
    });
  } catch (err) {
    console.error(err);
    res.status(500).send('שגיאת שרת');
  }
});

// Start a meal
app.post('/meals/start', requireLogin, async (req, res) => {
  const userId = req.session.userId;
  const { type } = req.body;
  const now = new Date();
  const fail = (msg) => flashAndRedirect(req, res, msg);

  if (!MEAL_TYPES.includes(type)) {
    return fail('סוג ארוחה לא תקין');
  }

  // Validation: within the hours set for this meal
  const rangeErr = mealRangeError(req.mealSettings, type, now);
  if (rangeErr) return fail(rangeErr);

  try {
    // Count today's meals
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todayISO = today.toISOString();
    const todayTypes = (
      await pool.query('SELECT type FROM meals WHERE user_id = $1 AND started_at >= $2', [userId, todayISO])
    ).rows.map((r) => r.type);

    if (todayTypes.length >= 3) {
      return fail('הגעת למקסימום של 3 ארוחות ביום');
    }
    if (todayTypes.includes(type)) {
      return fail(`כבר אכלת ${MEAL_TYPE_LABELS[type]} היום`);
    }

    // Check active meal
    const activeResult = await pool.query(
      'SELECT * FROM meals WHERE user_id = $1 AND ended_at IS NULL ORDER BY started_at DESC LIMIT 1',
      [userId]
    );
    if (activeResult.rows.length > 0) {
      return fail('יש כבר ארוחה פעילה, יש לסיים אותה קודם');
    }

    // The 2nd and 3rd meals of the day may start only from their hours
    const ordFrom = ordinalFrom(req.mealSettings, todayTypes.length + 1);
    if (ordFrom && clockMin(now) < hhmmToMin(ordFrom)) {
      return fail(`${ORDINAL_LABELS[todayTypes.length + 1]} של היום אפשרית רק מ-${ordFrom}`);
    }

    // Check the break from the last ended meal
    const lastResult = await pool.query(
      'SELECT * FROM meals WHERE user_id = $1 AND ended_at IS NOT NULL ORDER BY ended_at DESC LIMIT 1',
      [userId]
    );
    if (lastResult.rows.length > 0) {
      const lastEnd = new Date(lastResult.rows[0].ended_at);
      const nextAtDate = new Date(lastEnd.getTime() + req.mealSettings.gap * 60000);
      if (now < nextAtDate) {
        return fail(`יש להמתין הפסקה של ${formatGap(req.mealSettings.gap)} לפחות בין סיום ארוחה לתחילת הארוחה הבאה. ניתן להתחיל ארוחה מ-${formatClock(nextAtDate)}`);
      }
    }

    const recipeId = await resolveRecipeId(userId, req.body.recipe_id);
    if (recipeId === undefined) return fail('המתכון לא נמצא');

    await pool.query(
      'INSERT INTO meals (user_id, type, started_at, recipe_id) VALUES ($1, $2, $3, $4)',
      [userId, type, now.toISOString(), recipeId]
    );

    res.redirect('/');
  } catch (err) {
    console.error(err);
    fail('שגיאת שרת');
  }
});

// Link a saved recipe to a meal (or clear it)
app.post('/meals/:id/recipe', requireLogin, async (req, res) => {
  const userId = req.session.userId;
  const mealId = parseInt(req.params.id, 10);
  const fail = (msg) => flashAndRedirect(req, res, msg);
  try {
    const recipeId = await resolveRecipeId(userId, req.body.recipe_id);
    if (recipeId === undefined) return fail('המתכון לא נמצא');
    const r = await pool.query('UPDATE meals SET recipe_id = $1 WHERE id = $2 AND user_id = $3', [
      recipeId,
      mealId,
      userId,
    ]);
    if (r.rowCount === 0) return fail('הארוחה לא נמצאה');
    res.redirect('/');
  } catch (err) {
    console.error(err);
    fail('שגיאת שרת');
  }
});

// End a meal
app.post('/meals/:id/end', requireLogin, async (req, res) => {
  const userId = req.session.userId;
  const mealId = parseInt(req.params.id, 10);
  const now = new Date();
  const fail = (msg) => flashAndRedirect(req, res, msg);

  // Must finish before 00:00 (midnight)
  if (now.getHours() === 0 && now.getMinutes() === 0 && now.getSeconds() === 0) {
    // exactly midnight - not allowed
    return fail('יש לסיים את הארוחה לפני חצות (00:00)');
  }

  try {
    const mealResult = await pool.query(
      'SELECT * FROM meals WHERE id = $1 AND user_id = $2 AND ended_at IS NULL',
      [mealId, userId]
    );
    if (mealResult.rows.length === 0) {
      return fail('הארוחה לא נמצאה או כבר הסתיימה');
    }

    const startedAt = new Date(mealResult.rows[0].started_at);

    // Optional: the user forgot to press "end" on time and gives the real end time
    let endedAt = now;
    if (req.body && req.body.end_time) {
      endedAt = timeToday(req.body.end_time, now);
      if (!endedAt) return fail('שעת סיום לא תקינה');
      if (endedAt > now) return fail('שעת הסיום לא יכולה להיות בעתיד');
      if (endedAt <= startedAt) return fail('שעת הסיום חייבת להיות אחרי שעת ההתחלה');
    }
    const durationMinutes = Math.round((endedAt - startedAt) / (1000 * 60));

    await pool.query(
      'UPDATE meals SET ended_at = $1, duration_minutes = $2 WHERE id = $3',
      [endedAt.toISOString(), durationMinutes, mealId]
    );

    res.redirect('/');
  } catch (err) {
    console.error(err);
    fail('שגיאת שרת');
  }
});

// Fix the start time of a running meal (user forgot to press "start")
app.post('/meals/:id/start-time', requireLogin, async (req, res) => {
  const userId = req.session.userId;
  const mealId = parseInt(req.params.id, 10);
  const now = new Date();
  const fail = (msg) => flashAndRedirect(req, res, msg);
  try {
    const mealResult = await pool.query(
      'SELECT * FROM meals WHERE id = $1 AND user_id = $2 AND ended_at IS NULL',
      [mealId, userId]
    );
    if (mealResult.rows.length === 0) return fail('הארוחה לא נמצאה או כבר הסתיימה');
    const meal = mealResult.rows[0];
    const start = timeToday(req.body.start_time, now);
    if (!start) return fail('שעת התחלה לא תקינה');
    const err = await validateMealTimes(userId, req.mealSettings, { type: meal.type, start, end: null, excludeId: meal.id, now });
    if (err) return fail(err);
    await pool.query('UPDATE meals SET started_at = $1 WHERE id = $2', [start.toISOString(), meal.id]);
    res.redirect('/');
  } catch (err) {
    console.error(err);
    fail('שגיאת שרת');
  }
});

// ---------- Edit / delete a logged meal (today's meals) ----------
const loadTodayMeal = async (userId, mealId) => {
  const dayStart = new Date();
  dayStart.setHours(0, 0, 0, 0);
  const r = await pool.query('SELECT * FROM meals WHERE id = $1 AND user_id = $2 AND started_at >= $3', [
    mealId,
    userId,
    dayStart.toISOString(),
  ]);
  return r.rows[0] || null;
};

app.get('/meals/:id/edit', requireLogin, async (req, res) => {
  const userId = req.session.userId;
  try {
    const meal = await loadTodayMeal(userId, parseInt(req.params.id, 10));
    if (!meal) return flashAndRedirect(req, res, 'אפשר לערוך רק ארוחות של היום');
    const recipes = (
      await pool.query(
        `SELECT r.id, r.name, CASE WHEN r.user_id = $1 THEN NULL ELSE u.username END AS author
         FROM recipes r JOIN users u ON u.id = r.user_id
         WHERE r.user_id = $1 OR r.is_public
         ORDER BY (r.user_id = $1) DESC, r.name`,
        [userId]
      )
    ).rows;
    res.render('meal-edit', { meal, recipes, formatClock, nowClock: formatClock(new Date()) });
  } catch (err) {
    console.error(err);
    flashAndRedirect(req, res, 'שגיאת שרת');
  }
});

app.post('/meals/:id/edit', requireLogin, async (req, res) => {
  const userId = req.session.userId;
  const mealId = parseInt(req.params.id, 10);
  const now = new Date();
  const fail = (msg) => flashAndRedirect(req, res, msg, `/meals/${mealId}/edit`);
  try {
    const meal = await loadTodayMeal(userId, mealId);
    if (!meal) return flashAndRedirect(req, res, 'אפשר לערוך רק ארוחות של היום');
    const { type } = req.body;
    if (!MEAL_TYPES.includes(type)) return fail('סוג ארוחה לא תקין');
    const start = timeToday(req.body.start_time, now);
    if (!start) return fail('שעת התחלה לא תקינה');
    let end = null;
    if (req.body.end_time) {
      end = timeToday(req.body.end_time, now);
      if (!end) return fail('שעת סיום לא תקינה');
    } else if (meal.ended_at) {
      return fail('יש למלא שעת סיום');
    }
    const err = await validateMealTimes(userId, req.mealSettings, { type, start, end, excludeId: meal.id, now });
    if (err) return fail(err);
    const recipeId = await resolveRecipeId(userId, req.body.recipe_id);
    if (recipeId === undefined) return fail('המתכון לא נמצא');
    await pool.query(
      `UPDATE meals SET type = $1, started_at = $2, ended_at = $3, duration_minutes = $4, recipe_id = $5
       WHERE id = $6 AND user_id = $7`,
      [
        type,
        start.toISOString(),
        end ? end.toISOString() : null,
        end ? Math.round((end - start) / 60000) : null,
        recipeId,
        meal.id,
        userId,
      ]
    );
    res.redirect('/');
  } catch (err) {
    console.error(err);
    fail('שגיאת שרת');
  }
});

app.post('/meals/:id/delete', requireLogin, async (req, res) => {
  try {
    await pool.query('DELETE FROM meals WHERE id = $1 AND user_id = $2', [
      parseInt(req.params.id, 10),
      req.session.userId,
    ]);
    res.redirect('/');
  } catch (err) {
    console.error(err);
    flashAndRedirect(req, res, 'שגיאת שרת');
  }
});

// Add a meal that already happened (user forgot to press start and end)
app.post('/meals/past', requireLogin, async (req, res) => {
  const userId = req.session.userId;
  const now = new Date();
  const fail = (msg) => flashAndRedirect(req, res, msg);
  const { type } = req.body;
  if (!MEAL_TYPES.includes(type)) return fail('סוג ארוחה לא תקין');
  const start = timeToday(req.body.start_time, now);
  const end = timeToday(req.body.end_time, now);
  if (!start || !end) return fail('יש למלא שעת התחלה ושעת סיום');
  try {
    const err = await validateMealTimes(userId, req.mealSettings, { type, start, end, excludeId: null, now });
    if (err) return fail(err);
    const recipeId = await resolveRecipeId(userId, req.body.recipe_id);
    if (recipeId === undefined) return fail('המתכון לא נמצא');
    await pool.query(
      `INSERT INTO meals (user_id, type, started_at, ended_at, duration_minutes, recipe_id)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [userId, type, start.toISOString(), end.toISOString(), Math.round((end - start) / 60000), recipeId]
    );
    res.redirect('/');
  } catch (err) {
    console.error(err);
    fail('שגיאת שרת');
  }
});

// ---------- Auth routes ----------

app.get('/login', (req, res) => {
  if (req.session.userId) return res.redirect('/');
  res.render('login', { error: null });
});

app.post('/login', async (req, res) => {
  const { username, password } = req.body;
  try {
    const result = await pool.query('SELECT * FROM users WHERE username = $1', [username]);
    if (result.rows.length === 0) {
      return res.render('login', { error: 'שם משתמש או סיסמה שגויים' });
    }
    const user = result.rows[0];
    const match = await comparePassword(password, user.password_hash);
    if (!match) {
      return res.render('login', { error: 'שם משתמש או סיסמה שגויים' });
    }
    req.session.userId = user.id;
    req.session.username = user.username;
    req.session.theme = user.theme || null;
    res.redirect('/');
  } catch (err) {
    console.error(err);
    res.render('login', { error: 'שגיאת שרת' });
  }
});

app.get('/register', (req, res) => {
  if (req.session.userId) return res.redirect('/');
  res.render('register', { error: null });
});

app.post('/register', async (req, res) => {
  const { username, password, gender } = req.body;
  setGender(res, gender);
  if (!username || !password) {
    return res.render('register', { error: 'יש למלא שם משתמש וסיסמה' });
  }
  if (!GENDERS.includes(gender)) {
    return res.render('register', { error: 'יש לבחור מין' });
  }
  if (password.length < 6) {
    return res.render('register', { error: 'הסיסמה צריכה להיות באורך 6 תווים לפחות' });
  }
  try {
    const existing = await pool.query('SELECT id FROM users WHERE username = $1', [username]);
    if (existing.rows.length > 0) {
      return res.render('register', { error: 'שם משתמש זה תפוס כבר' });
    }
    const hash = await hashPassword(password);
    const inserted = await pool.query(
      'INSERT INTO users (username, password_hash, gender) VALUES ($1, $2, $3) RETURNING id',
      [username, hash, gender]
    );
    const userId = inserted.rows[0].id;
    const code = await issueRecoveryCode(userId);
    req.session.userId = userId;
    req.session.username = username;
    res.locals.user = { id: userId, username };
    res.render('recovery-code', { code, intro: gender === 'female' ? 'ברוכה הבאה! החשבון נוצר בהצלחה' : 'ברוך הבא! החשבון נוצר בהצלחה', next: '/' });
  } catch (err) {
    console.error(err);
    res.render('register', { error: 'שגיאת שרת' });
  }
});

// ---------- Change password (signed-in users) ----------
app.get('/account/password', requireLogin, (req, res) => {
  const mealNotice = req.session.flashSuccess || null;
  delete req.session.flashSuccess;
  res.render('change-password', { error: res.locals.error || null, success: null, mealNotice });
});

app.post('/account/password', requireLogin, async (req, res) => {
  const { currentPassword, newPassword, confirmPassword } = req.body;
  const fail = (error) => res.render('change-password', { error, success: null });
  if (!currentPassword || !newPassword) return fail('יש למלא את כל השדות');
  if (newPassword.length < 6) return fail('הסיסמה צריכה להיות באורך 6 תווים לפחות');
  if (newPassword !== confirmPassword) return fail('הסיסמאות החדשות אינן תואמות');
  try {
    const result = await pool.query('SELECT password_hash FROM users WHERE id = $1', [req.session.userId]);
    if (result.rows.length === 0) return res.redirect('/login');
    const ok = await comparePassword(currentPassword, result.rows[0].password_hash);
    if (!ok) return fail('הסיסמה הנוכחית שגויה');
    const hash = await hashPassword(newPassword);
    await pool.query('UPDATE users SET password_hash = $1 WHERE id = $2', [hash, req.session.userId]);
    res.render('change-password', { error: null, success: 'הסיסמה עודכנה בהצלחה' });
  } catch (err) {
    console.error(err);
    fail('שגיאת שרת');
  }
});

// New recovery code for a signed-in user (needs current password)
app.post('/account/recovery-code', requireLogin, async (req, res) => {
  const fail = (error) => res.render('change-password', { error, success: null });
  try {
    const result = await pool.query('SELECT password_hash FROM users WHERE id = $1', [req.session.userId]);
    if (result.rows.length === 0) return res.redirect('/login');
    const ok = await comparePassword(req.body.currentPassword || '', result.rows[0].password_hash);
    if (!ok) return fail('הסיסמה הנוכחית שגויה');
    const code = await issueRecoveryCode(req.session.userId);
    res.render('recovery-code', { code, intro: 'נוצר קוד שחזור חדש. הקוד הקודם כבר לא תקף.', next: '/' });
  } catch (err) {
    console.error(err);
    fail('שגיאת שרת');
  }
});

// ---------- Forgot password (username + recovery code) ----------
app.get('/forgot-password', (req, res) => {
  if (req.session.userId) return res.redirect('/account/password');
  res.render('forgot-password', { error: null });
});

app.post('/forgot-password', async (req, res) => {
  const { username, code, newPassword, confirmPassword } = req.body;
  const fail = (error) => res.render('forgot-password', { error });
  if (!username || !code || !newPassword) return fail('יש למלא את כל השדות');
  if (newPassword.length < 6) return fail('הסיסמה צריכה להיות באורך 6 תווים לפחות');
  if (newPassword !== confirmPassword) return fail('הסיסמאות החדשות אינן תואמות');
  try {
    const result = await pool.query('SELECT id, username, recovery_code_hash, gender FROM users WHERE username = $1', [username]);
    const user = result.rows[0];
    const ok = user && user.recovery_code_hash && (await bcrypt.compare(normalizeCode(code), user.recovery_code_hash));
    if (!ok) return fail('שם משתמש או קוד שחזור שגויים');
    const hash = await hashPassword(newPassword);
    await pool.query('UPDATE users SET password_hash = $1 WHERE id = $2', [hash, user.id]);
    // The used code is replaced right away, so each code works only once
    const nextCode = await issueRecoveryCode(user.id);
    req.session.userId = user.id;
    req.session.username = user.username;
    res.locals.user = { id: user.id, username: user.username };
    setGender(res, user.gender);
    res.render('recovery-code', {
      code: nextCode,
      intro: 'הסיסמה אופסה בהצלחה. הקוד שהשתמשת בו כבר לא תקף, הנה קוד שחזור חדש:',
      next: '/',
    });
  } catch (err) {
    console.error(err);
    fail('שגיאת שרת');
  }
});

// ---------- Admin: manage users ----------
app.get('/admin/users', requireAdmin, async (req, res) => {
  try {
    const users = (
      await pool.query(
        `SELECT u.id, u.username, u.is_admin, u.gender, u.created_at,
                (SELECT COUNT(*)::int FROM meals m WHERE m.user_id = u.id) AS meals_count,
                (SELECT COUNT(*)::int FROM recipes r WHERE r.user_id = u.id) AS recipes_count,
                (SELECT MAX(m.started_at) FROM meals m WHERE m.user_id = u.id) AS last_meal
         FROM users u
         ORDER BY u.created_at ASC`
      )
    ).rows;
    res.render('admin-users', { users, meId: req.session.userId });
  } catch (err) {
    console.error(err);
    res.status(500).send('שגיאת שרת');
  }
});

app.post('/admin/users/:id/admin', requireAdmin, async (req, res) => {
  const targetId = parseInt(req.params.id, 10);
  const makeAdmin = req.body.is_admin === 'true';
  const fail = (msg) => flashAndRedirect(req, res, msg, '/admin/users');
  try {
    if (!makeAdmin && targetId === req.session.userId) return fail('אי אפשר להסיר את הרשאת המנהל מעצמך');
    if (!makeAdmin) {
      const admins = (await pool.query('SELECT COUNT(*)::int AS n FROM users WHERE is_admin')).rows[0].n;
      if (admins <= 1) return fail('חייב להישאר לפחות מנהל אחד');
    }
    await pool.query('UPDATE users SET is_admin = $1 WHERE id = $2', [makeAdmin, targetId]);
    res.redirect('/admin/users');
  } catch (err) {
    console.error(err);
    fail('שגיאת שרת');
  }
});

app.post('/admin/users/:id/delete', requireAdmin, async (req, res) => {
  const targetId = parseInt(req.params.id, 10);
  const fail = (msg) => flashAndRedirect(req, res, msg, '/admin/users');
  if (targetId === req.session.userId) return fail('אי אפשר למחוק את החשבון של עצמך');
  try {
    // Meals, recipes and ratings of the user are removed with it (ON DELETE CASCADE)
    await pool.query('DELETE FROM users WHERE id = $1', [targetId]);
    res.redirect('/admin/users');
  } catch (err) {
    console.error(err);
    fail('שגיאת שרת');
  }
});

// ---------- Gender (for addressing the user in Hebrew) ----------
app.post('/account/gender', requireLogin, async (req, res) => {
  const gender = req.body.gender;
  if (!GENDERS.includes(gender)) return flashAndRedirect(req, res, 'יש לבחור מין', '/account/password');
  try {
    await pool.query('UPDATE users SET gender = $1 WHERE id = $2', [gender, req.session.userId]);
    res.redirect('/account/password');
  } catch (err) {
    console.error(err);
    flashAndRedirect(req, res, 'שגיאת שרת', '/account/password');
  }
});

// ---------- Meal time settings ----------
app.post('/account/meal-times', requireLogin, async (req, res) => {
  const fail = (msg) => flashAndRedirect(req, res, msg, '/account/password#meal-times');
  let value = null; // null = back to defaults
  if (req.body.reset !== 'true') {
    const gapHours = parseInt(req.body.gap_hours, 10) || 0;
    const gapMinutes = parseInt(req.body.gap_minutes, 10) || 0;
    const gap = gapHours * 60 + gapMinutes;
    if (gapHours < 0 || gapMinutes < 0 || gapMinutes > 59 || gap > 720) return fail('זמן ההפסקה צריך להיות בין 0 ל-12 שעות');
    value = { gap };
    for (const [k, label] of [['second', 'הארוחה השנייה'], ['third', 'הארוחה השלישית']]) {
      const v = hhmmToMin(req.body[`${k}_from`]);
      if (v === null) return fail(`יש למלא שעה תקינה ל${label}`);
      value[k] = minToHHMM(v);
    }
    if (hhmmToMin(value.second) > hhmmToMin(value.third)) return fail('השעה של הארוחה השלישית צריכה להיות אחרי השעה של השנייה');
    for (const t of MEAL_TYPES) {
      const from = hhmmToMin(req.body[`${t}_from`]);
      const to = hhmmToMin(req.body[`${t}_to`]);
      if (from === null || to === null) return fail(`יש למלא שעות תקינות ל${MEAL_TYPE_LABELS[t]}`);
      if (from >= to) return fail(`ב${MEAL_TYPE_LABELS[t]} שעת ההתחלה צריכה להיות לפני שעת הסיום`);
      value[t] = { from: minToHHMM(from), to: minToHHMM(to) };
    }
  }
  try {
    await pool.query('UPDATE users SET meal_settings = $1 WHERE id = $2', [value ? JSON.stringify(value) : null, req.session.userId]);
    req.session.flashSuccess = value ? 'זמני הארוחות נשמרו' : 'זמני הארוחות חזרו לברירת המחדל';
    res.redirect('/account/password#meal-times');
  } catch (err) {
    console.error(err);
    fail('שגיאת שרת');
  }
});

// ---------- Color theme ----------
app.get('/account', requireLogin, (req, res) => res.redirect('/account/password'));

app.post('/account/theme', requireLogin, async (req, res) => {
  const theme = req.body.theme;
  if (!THEME_IDS.includes(theme)) return flashAndRedirect(req, res, 'ערכת צבעים לא קיימת', '/account/password');
  try {
    await pool.query('UPDATE users SET theme = $1 WHERE id = $2', [theme, req.session.userId]);
    req.session.theme = theme;
    res.redirect('/account/password');
  } catch (err) {
    console.error(err);
    flashAndRedirect(req, res, 'שגיאת שרת', '/account/password');
  }
});

app.post('/logout', (req, res) => {
  req.session.destroy(() => {
    res.redirect('/login');
  });
});

// ---------- Recipes ----------

app.get('/recipes', requireLogin, async (req, res) => {
  const userId = req.session.userId;
  try {
    const recipesResult = await pool.query(
      `SELECT r.*, u.username AS author,
              COALESCE(AVG(rr.rating), 0)::float AS avg_rating,
              COUNT(rr.id)::int AS ratings_count
       FROM recipes r
       JOIN users u ON u.id = r.user_id
       LEFT JOIN recipe_ratings rr ON rr.recipe_id = r.id
       WHERE r.user_id = $1 OR r.is_public
       GROUP BY r.id, u.username
       ORDER BY r.created_at DESC`,
      [userId]
    );
    const all = recipesResult.rows;
    res.render('recipes', {
      myRecipes: all.filter((r) => r.user_id === userId),
      sharedRecipes: all.filter((r) => r.user_id !== userId),
      sampleGroups: SAMPLE_GROUPS.map((grp) => ({
        ...grp,
        recipes: SAMPLE_RECIPES.filter((r) => r.group === grp.key),
      })),
    });
  } catch (err) {
    console.error(err);
    res.status(500).send('שגיאת שרת');
  }
});

app.get('/recipes/new', requireLogin, (req, res) => {
  res.render('recipe-form', { recipe: null, error: null });
});

app.post('/recipes', requireLogin, async (req, res) => {
  const userId = req.session.userId;
  const { name, description, ingredients, instructions } = req.body;
  const isPublic = req.body.is_public === 'on';
  if (!name) {
    return res.render('recipe-form', { recipe: req.body, error: 'יש למלא שם מתכון' });
  }
  try {
    await pool.query(
      'INSERT INTO recipes (user_id, name, description, ingredients, instructions, is_public) VALUES ($1, $2, $3, $4, $5, $6)',
      [userId, name, description, ingredients, instructions, isPublic]
    );
    res.redirect('/recipes');
  } catch (err) {
    console.error(err);
    res.render('recipe-form', { recipe: req.body, error: 'שגיאת שרת' });
  }
});

// Built-in sample recipes (see sample-recipes.js)
app.get('/recipes/samples/:slug', requireLogin, (req, res) => {
  const recipe = findSample(req.params.slug);
  if (!recipe) return res.status(404).send('המתכון לא נמצא');
  const group = SAMPLE_GROUPS.find((grp) => grp.key === recipe.group);
  res.render('sample-recipe', { recipe, groupTitle: group ? group.title : '' });
});

// Copy a sample recipe into the user's own recipes (private), so it can be edited and linked to meals
app.post('/recipes/samples/:slug/copy', requireLogin, async (req, res) => {
  const userId = req.session.userId;
  const recipe = findSample(req.params.slug);
  if (!recipe) return res.status(404).send('המתכון לא נמצא');
  try {
    const r = await pool.query(
      'INSERT INTO recipes (user_id, name, description, ingredients, instructions, is_public) VALUES ($1, $2, $3, $4, $5, FALSE) RETURNING id',
      [userId, recipe.name, recipe.description, recipe.ingredients, recipe.instructions]
    );
    res.redirect(`/recipes/${r.rows[0].id}`);
  } catch (err) {
    console.error(err);
    res.status(500).send('שגיאת שרת');
  }
});

app.get('/recipes/:id', requireLogin, async (req, res) => {
  const userId = req.session.userId;
  const recipeId = parseInt(req.params.id, 10);
  try {
    const recipeResult = await pool.query(
      `SELECT r.*, u.username AS author,
              COALESCE(AVG(rr.rating), 0)::float AS avg_rating,
              COUNT(rr.id)::int AS ratings_count
       FROM recipes r
       JOIN users u ON u.id = r.user_id
       LEFT JOIN recipe_ratings rr ON rr.recipe_id = r.id
       WHERE r.id = $1 AND (r.user_id = $2 OR r.is_public)
       GROUP BY r.id, u.username`,
      [recipeId, userId]
    );
    if (recipeResult.rows.length === 0) {
      return res.status(404).send('מתכון לא נמצא');
    }
    const recipe = recipeResult.rows[0];

    // Did current user rate this recipe?
    const ratingResult = await pool.query(
      'SELECT rating FROM recipe_ratings WHERE recipe_id = $1 AND user_id = $2',
      [recipeId, userId]
    );
    const userRating = ratingResult.rows.length > 0 ? ratingResult.rows[0].rating : null;

    res.render('recipe-detail', { recipe, userRating, isOwner: recipe.user_id === userId });
  } catch (err) {
    console.error(err);
    res.status(500).send('שגיאת שרת');
  }
});

app.post('/recipes/:id/rate', requireLogin, async (req, res) => {
  const userId = req.session.userId;
  const recipeId = parseInt(req.params.id, 10);
  const { rating } = req.body;
  const r = parseInt(rating, 10);
  if (!r || r < 1 || r > 5) {
    return res.status(400).json({ error: 'דירוג חייב להיות בין 1 ל-5' });
  }
  try {
    const visible = await pool.query('SELECT id FROM recipes WHERE id = $1 AND (user_id = $2 OR is_public)', [
      recipeId,
      userId,
    ]);
    if (visible.rows.length === 0) return res.status(404).json({ error: 'מתכון לא נמצא' });
    await pool.query(
      `INSERT INTO recipe_ratings (recipe_id, user_id, rating) VALUES ($1, $2, $3)
       ON CONFLICT (recipe_id, user_id) DO UPDATE SET rating = $3, created_at = NOW()`,
      [recipeId, userId, r]
    );
    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'שגיאת שרת' });
  }
});

// Share / unshare a recipe with everyone (owner only)
app.post('/recipes/:id/share', requireLogin, async (req, res) => {
  const userId = req.session.userId;
  const recipeId = parseInt(req.params.id, 10);
  try {
    await pool.query('UPDATE recipes SET is_public = $1 WHERE id = $2 AND user_id = $3', [
      req.body.is_public === 'true',
      recipeId,
      userId,
    ]);
    res.redirect(`/recipes/${recipeId}`);
  } catch (err) {
    console.error(err);
    res.status(500).send('שגיאת שרת');
  }
});

// Delete a recipe
app.delete('/recipes/:id', requireLogin, async (req, res) => {
  const userId = req.session.userId;
  const recipeId = parseInt(req.params.id, 10);
  try {
    const result = await pool.query(
      'DELETE FROM recipes WHERE id = $1 AND user_id = $2 RETURNING id',
      [recipeId, userId]
    );
    if (result.rows.length === 0) {
      return res.status(404).send('מתכון לא נמצא');
    }
    res.redirect('/recipes');
  } catch (err) {
    console.error(err);
    res.status(500).send('שגיאת שרת');
  }
});

// ---------- Start server ----------
app.listen(PORT, () => {
  console.log(`MealTracker running on http://localhost:${PORT}`);
});
