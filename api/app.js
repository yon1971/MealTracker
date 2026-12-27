import bcrypt from 'bcryptjs';
import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { DEFAULTS, Fail, MIN, checkStart, checkTimes, clock, dayStart, dayStatus, normalize, parseSettings, timeOn } from './rules.js';

const THEMES = ['night', 'light', 'blush', 'lilac', 'rosegold', 'peach', 'plum', 'mint'];
const GENDERS = ['male', 'female'];
const DAY = 24 * 60 * MIN;
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, content-type',
  'access-control-allow-methods': 'GET, POST, DELETE',
  'access-control-max-age': '86400',
};
// Times leave the database as epoch milliseconds
const MEAL = `m.id, m.type, m.recipe_id AS "recipeId", m.duration_minutes AS minutes,
  (EXTRACT(EPOCH FROM m.started_at) * 1000)::float8 AS start, (EXTRACT(EPOCH FROM m.ended_at) * 1000)::float8 AS "end"`;
const RECIPE = `SELECT r.id, r.name, r.description, r.ingredients, r.instructions, r.is_public AS "isPublic", u.username AS author,
  r.user_id = $1 AS mine, (EXTRACT(EPOCH FROM r.created_at) * 1000)::float8 AS created,
  (SELECT AVG(rating)::float8 FROM recipe_ratings WHERE recipe_id = r.id) AS avg,
  (SELECT COUNT(*)::int FROM recipe_ratings WHERE recipe_id = r.id) AS ratings,
  (SELECT rating FROM recipe_ratings WHERE recipe_id = r.id AND user_id = $1) AS "myRating"
  FROM recipes r JOIN users u ON u.id = r.user_id WHERE (r.user_id = $1 OR r.is_public)`;
const iso = (ms) => (ms ? new Date(ms).toISOString() : null);
const text = (v, max = 20000) => String(v ?? '').slice(0, max);

// query(sql, params) -> rows. secret signs the sign-in tokens.
export const createApp = ({ query, secret, now: clockNow = Date.now }) => {
  const mac = (s) => createHmac('sha256', secret).update(s).digest('base64url');
  // The token holds a fingerprint of the password hash, so changing the password signs out every device
  const issue = (u, remember) => {
    const body = `${u.id}.${clockNow() + (remember ? 365 : 1) * DAY}.${mac(u.password_hash).slice(0, 12)}`;
    return `${body}.${mac(body)}`;
  };
  const authenticate = async (req) => {
    const token = (req.headers.get('authorization') || '').replace(/^Bearer /, '');
    const cut = token.lastIndexOf('.');
    const body = token.slice(0, Math.max(cut, 0));
    const given = Buffer.from(token.slice(cut + 1));
    const good = Buffer.from(mac(body));
    const [id, exp, print] = body.split('.');
    if (given.length === good.length && timingSafeEqual(given, good) && +exp > clockNow()) {
      const [u] = await query('SELECT * FROM users WHERE id = $1', [id]);
      if (u && mac(u.password_hash).slice(0, 12) === print) return { ...u, settings: normalize(u.meal_settings) };
    }
    throw new Fail('signed_out', {}, 401);
  };

  // Slows down password guessing: 10 failures per name and address in 15 minutes
  const failures = new Map();
  const guard = async (req, name, check) => {
    const key = `${name}|${req.headers.get('x-forwarded-for') || ''}`;
    if (failures.size > 5000) failures.clear();
    const f = failures.get(key);
    const live = f && f.until > clockNow() ? f : { n: 0, until: clockNow() + 15 * MIN };
    if (live.n >= 10) throw new Fail('too_many', {}, 429);
    const user = await check();
    if (user) return failures.delete(key), user;
    live.n++;
    failures.set(key, live);
    return null;
  };

  const profile = (u) => ({
    id: u.id,
    username: u.username,
    gender: GENDERS.includes(u.gender) ? u.gender : null,
    theme: THEMES.includes(u.theme) ? u.theme : 'night',
    isAdmin: !!u.is_admin,
    settings: normalize(u.meal_settings),
    defaults: DEFAULTS,
  });
  const newPassword = (p) => {
    if (typeof p !== 'string' || p.length < 6) throw new Fail('short_password');
    return bcrypt.hash(p, 10);
  };
  const plainCode = (c) => String(c ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const recoveryCode = async (id) => {
    const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const code = Array.from({ length: 16 }, () => abc[randomInt(abc.length)]).join('');
    await query('UPDATE users SET recovery_code_hash = $1 WHERE id = $2', [await bcrypt.hash(code, 10), id]);
    return code.match(/.{4}/g).join('-');
  };
  const needPassword = async (u, p) => {
    if (!(await bcrypt.compare(String(p ?? ''), u.password_hash))) throw new Fail('wrong_password');
  };

  const load = async (u, now) => {
    const rows = await query(
      `SELECT ${MEAL}, r.name AS recipe FROM meals m LEFT JOIN recipes r ON r.id = m.recipe_id
       WHERE m.user_id = $1 AND (m.started_at >= $2 OR m.ended_at IS NULL) ORDER BY m.started_at`,
      [u.id, iso(dayStart(now))]
    );
    const [last] = await query(
      'SELECT (EXTRACT(EPOCH FROM MAX(ended_at)) * 1000)::float8 AS "end" FROM meals WHERE user_id = $1',
      [u.id]
    );
    return {
      meals: rows.filter((m) => m.start >= dayStart(now)),
      active: rows.findLast((m) => !m.end) || null,
      lastEnd: last.end,
    };
  };
  const today = async (u) => {
    const now = clockNow();
    const { meals, active, lastEnd } = await load(u, now);
    const recipes = await query(
      `SELECT r.id, r.name, CASE WHEN r.user_id = $1 THEN NULL ELSE u.username END AS author
       FROM recipes r JOIN users u ON u.id = r.user_id WHERE r.user_id = $1 OR r.is_public
       ORDER BY (r.user_id = $1) DESC, r.name`,
      [u.id]
    );
    const show = (m) => m && { ...m, startClock: clock(m.start), endClock: m.end ? clock(m.end) : null };
    return { now, nowClock: clock(now), ...dayStatus(u.settings, meals, active, lastEnd, now), meals: meals.map(show), active: show(active), recipes };
  };
  const recipeId = async (u, raw) => {
    if (!raw) return null;
    const [r] = await query('SELECT id FROM recipes WHERE id = $1 AND (user_id = $2 OR is_public)', [parseInt(raw, 10) || 0, u.id]);
    if (!r) throw new Fail('no_recipe', {}, 404);
    return r.id;
  };
  const recipeFields = (b) => {
    const name = text(b.name, 1000).trim();
    if (!name) throw new Fail('need_name');
    if (name.length > 100) throw new Fail('long_name');
    return [name, text(b.description), text(b.ingredients), text(b.instructions), b.isPublic !== false];
  };
  const recipe = async (u, id) => {
    const [r] = await query(`${RECIPE} AND r.id = $2`, [u.id, id]);
    if (!r) throw new Fail('no_recipe', {}, 404);
    return r;
  };
  const admin = (u) => {
    if (!u.is_admin) throw new Fail('not_admin', {}, 403);
  };

  // Routes anyone may call: ({ b: body, req })
  const open = {
    'GET /health': async () => (await query('SELECT 1 AS ok', []))[0],
    'POST /login': async ({ b, req }) => {
      const name = text(b.username, 100);
      const u = await guard(req, name, async () => {
        // Phone keyboards add a trailing space, so the trimmed name works too
        const [row] = await query('SELECT * FROM users WHERE username IN ($1, $2) ORDER BY (username = $1) DESC LIMIT 1', [name, name.trim()]);
        return row && (await bcrypt.compare(String(b.password ?? ''), row.password_hash)) ? row : null;
      });
      if (!u) throw new Fail('bad_login');
      return { token: issue(u, b.remember), user: profile(u) };
    },
    'POST /register': async ({ b }) => {
      const name = text(b.username, 100).trim();
      if (!name) throw new Fail('need_username');
      if (name.length > 50) throw new Fail('long_username');
      const [u] = await query(
        'INSERT INTO users (username, password_hash, gender) VALUES ($1, $2, $3) ON CONFLICT (username) DO NOTHING RETURNING *',
        [name, await newPassword(b.password), GENDERS.includes(b.gender) ? b.gender : null]
      );
      if (!u) throw new Fail('name_taken');
      return { token: issue(u, b.remember), user: profile(u), code: await recoveryCode(u.id) };
    },
    'POST /forgot': async ({ b, req }) => {
      const name = text(b.username, 100).trim();
      const hash = await newPassword(b.password);
      const u = await guard(req, name, async () => {
        const [row] = await query('SELECT * FROM users WHERE username = $1', [name]);
        return row?.recovery_code_hash && (await bcrypt.compare(plainCode(b.code), row.recovery_code_hash)) ? row : null;
      });
      if (!u) throw new Fail('bad_code');
      await query('UPDATE users SET password_hash = $1 WHERE id = $2', [hash, u.id]);
      // Each code works once: a new one replaces it right away
      return { token: issue({ ...u, password_hash: hash }, b.remember !== false), user: profile(u), code: await recoveryCode(u.id) };
    },
  };

  // Routes for a signed-in user: ({ u: user, id: number in the path, b: body })
  const signedIn = {
    'GET /me': ({ u }) => profile(u),
    'GET /today': ({ u }) => today(u),
    'POST /meals/start': async ({ u, b }) => {
      const now = clockNow();
      const { meals, active, lastEnd } = await load(u, now);
      checkStart(u.settings, b.type, meals, active, lastEnd, now);
      const rid = await recipeId(u, b.recipeId);
      const added = await query(
        `INSERT INTO meals (user_id, type, started_at, recipe_id) SELECT $1::int, $2, $3::timestamptz, $4::int
         WHERE NOT EXISTS (SELECT 1 FROM meals WHERE user_id = $1::int AND ended_at IS NULL) RETURNING id`,
        [u.id, b.type, iso(now), rid]
      );
      if (!added.length) throw new Fail('meal_active');
      return today(u);
    },
    'POST /meals/past': async ({ u, b }) => {
      const now = clockNow();
      const start = timeOn(b.start, now);
      const end = timeOn(b.end, now);
      if (start === null || end === null) throw new Fail('need_times');
      checkTimes(u.settings, { type: b.type, start, end, adding: true }, (await load(u, now)).meals, now);
      await query(
        'INSERT INTO meals (user_id, type, started_at, ended_at, duration_minutes, recipe_id) VALUES ($1, $2, $3, $4, $5, $6)',
        [u.id, b.type, iso(start), iso(end), Math.round((end - start) / MIN), await recipeId(u, b.recipeId)]
      );
      return today(u);
    },
    'POST /meals/:id/recipe': async ({ u, id, b }) => {
      const done = await query('UPDATE meals SET recipe_id = $1 WHERE id = $2 AND user_id = $3 RETURNING id', [await recipeId(u, b.recipeId), id, u.id]);
      if (!done.length) throw new Fail('no_meal', {}, 404);
      return today(u);
    },
    'POST /meals/:id/end': async ({ u, id, b }) => {
      const now = clockNow();
      const [m] = await query(`SELECT ${MEAL} FROM meals m WHERE m.id = $1 AND m.user_id = $2 AND m.ended_at IS NULL`, [id, u.id]);
      if (!m) throw new Fail('no_active_meal', {}, 404);
      // An optional time, for someone who forgot to press "end", belongs to the day the meal started
      const end = b.end ? timeOn(b.end, m.start) : now;
      if (end === null) throw new Fail('bad_time');
      if (end > now) throw new Fail('end_future');
      if (end <= m.start) throw new Fail('end_before_start');
      await query('UPDATE meals SET ended_at = $1, duration_minutes = $2 WHERE id = $3 AND ended_at IS NULL', [iso(end), Math.round((end - m.start) / MIN), id]);
      return today(u);
    },
    'POST /meals/:id': async ({ u, id, b }) => {
      const now = clockNow();
      const { meals } = await load(u, now);
      const m = meals.find((x) => x.id === id);
      if (!m) throw new Fail('only_today', {}, 404);
      const start = timeOn(b.start, now);
      const end = b.end ? timeOn(b.end, now) : null;
      if (start === null || (b.end && end === null)) throw new Fail('bad_time');
      if (!end && m.end) throw new Fail('need_end');
      checkTimes(u.settings, { type: b.type, start, end }, meals.filter((x) => x !== m), now);
      await query('UPDATE meals SET type = $1, started_at = $2, ended_at = $3, duration_minutes = $4, recipe_id = $5 WHERE id = $6 AND user_id = $7', [
        b.type, iso(start), iso(end), end ? Math.round((end - start) / MIN) : null, await recipeId(u, b.recipeId), id, u.id,
      ]);
      return today(u);
    },
    'DELETE /meals/:id': async ({ u, id }) => {
      await query('DELETE FROM meals WHERE id = $1 AND user_id = $2', [id, u.id]);
      return today(u);
    },

    'GET /recipes': ({ u }) => query(`${RECIPE} ORDER BY r.created_at DESC`, [u.id]),
    'GET /recipes/:id': ({ u, id }) => recipe(u, id),
    'POST /recipes': async ({ u, b }) => {
      const [r] = await query(
        'INSERT INTO recipes (user_id, name, description, ingredients, instructions, is_public) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
        [u.id, ...recipeFields(b)]
      );
      return recipe(u, r.id);
    },
    'POST /recipes/:id': async ({ u, id, b }) => {
      const done = await query(
        'UPDATE recipes SET name = $3, description = $4, ingredients = $5, instructions = $6, is_public = $7 WHERE id = $1 AND user_id = $2 RETURNING id',
        [id, u.id, ...recipeFields(b)]
      );
      if (!done.length) throw new Fail('no_recipe', {}, 404);
      return recipe(u, id);
    },
    'DELETE /recipes/:id': async ({ u, id }) => {
      const done = await query('DELETE FROM recipes WHERE id = $1 AND user_id = $2 RETURNING id', [id, u.id]);
      if (!done.length) throw new Fail('no_recipe', {}, 404);
      return {};
    },
    'POST /recipes/:id/rate': async ({ u, id, b }) => {
      if (![1, 2, 3, 4, 5].includes(b.rating)) throw new Fail('bad_rating');
      await recipe(u, id);
      await query(
        `INSERT INTO recipe_ratings (recipe_id, user_id, rating) VALUES ($1, $2, $3)
         ON CONFLICT (recipe_id, user_id) DO UPDATE SET rating = EXCLUDED.rating, created_at = NOW()`,
        [id, u.id, b.rating]
      );
      return recipe(u, id);
    },

    // Theme, gender and meal hours; only the keys that were sent change
    'POST /me': async ({ u, b }) => {
      const next = { ...u };
      if ('theme' in b) {
        if (!THEMES.includes(b.theme)) throw new Fail('bad_theme');
        next.theme = b.theme;
      }
      if ('gender' in b) next.gender = GENDERS.includes(b.gender) ? b.gender : null;
      if ('settings' in b) next.meal_settings = b.settings ? parseSettings(b.settings) : null;
      await query('UPDATE users SET theme = $1, gender = $2, meal_settings = $3::jsonb WHERE id = $4', [
        next.theme, next.gender, next.meal_settings && JSON.stringify(next.meal_settings), u.id,
      ]);
      return profile(next);
    },
    'POST /me/password': async ({ u, b }) => {
      const hash = await newPassword(b.password);
      await needPassword(u, b.current);
      await query('UPDATE users SET password_hash = $1 WHERE id = $2', [hash, u.id]);
      return { token: issue({ ...u, password_hash: hash }, b.remember !== false) };
    },
    'POST /me/code': async ({ u, b }) => {
      await needPassword(u, b.current);
      return { code: await recoveryCode(u.id) };
    },

    'GET /users': ({ u }) => {
      admin(u);
      return query(
        `SELECT u.id, u.username, u.is_admin AS "isAdmin", u.gender, (EXTRACT(EPOCH FROM u.created_at) * 1000)::float8 AS created,
         (SELECT COUNT(*)::int FROM meals WHERE user_id = u.id) AS meals, (SELECT COUNT(*)::int FROM recipes WHERE user_id = u.id) AS recipes,
         (SELECT (EXTRACT(EPOCH FROM MAX(started_at)) * 1000)::float8 FROM meals WHERE user_id = u.id) AS "lastMeal"
         FROM users u ORDER BY u.created_at`,
        []
      );
    },
    'POST /users/:id': async ({ u, id, b }) => {
      admin(u);
      // Nobody can remove their own admin right, so at least one admin always stays
      if (id === u.id) throw new Fail('not_self');
      await query('UPDATE users SET is_admin = $1 WHERE id = $2', [b.isAdmin === true, id]);
      return signedIn['GET /users']({ u });
    },
    'DELETE /users/:id': async ({ u, id }) => {
      admin(u);
      if (id === u.id) throw new Fail('not_self');
      await query('DELETE FROM users WHERE id = $1', [id]);
      return signedIn['GET /users']({ u });
    },
  };

  const handle = async (req) => {
    let id = 0;
    const path = new URL(req.url).pathname.replace(/\/(\d{1,9})(?=\/|$)/, (_, n) => ((id = +n), '/:id'));
    const key = `${req.method} ${path}`;
    if (!Object.hasOwn(open, key) && !Object.hasOwn(signedIn, key)) throw new Fail('not_found', {}, 404);
    let b = {};
    if (req.method === 'POST') {
      const raw = await req.text();
      if (raw.length > 100000) throw new Fail('too_long', {}, 413);
      try {
        b = JSON.parse(raw || '{}') ?? {};
      } catch {
        throw new Fail('bad_request');
      }
    }
    if (Object.hasOwn(open, key)) return open[key]({ b, req });
    return signedIn[key]({ u: await authenticate(req), id, b });
  };

  return async (req) => {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    try {
      return Response.json(await handle(req), { headers: CORS });
    } catch (e) {
      if (!(e instanceof Fail)) console.error(req.method, new URL(req.url).pathname, e.message);
      const { code, params, status } = e instanceof Fail ? e : { code: 'server', params: {}, status: 500 };
      return Response.json({ error: code, params }, { status, headers: CORS });
    }
  };
};
