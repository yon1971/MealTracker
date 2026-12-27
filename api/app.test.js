// Needs an empty PostgreSQL database: TEST_DATABASE_URL=... npm test
process.env.TZ = 'Asia/Jerusalem';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import bcryptjs from 'bcryptjs';
import pg from 'pg';
import { createApp } from './app.js';

const pool = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL });
const query = async (s, p) => (await pool.query(s, p.map((x) => (x === null || x === undefined ? null : String(x))))).rows;
let now;
const at = (h, m = 0, day = 27) => (now = new Date(2026, 11, day, h, m).getTime());
const app = createApp({ query, secret: 'test', now: () => now });
const call = async (method, path, body, token) => {
  const r = await app(new Request(`http://x${path}`, { method, body: body && JSON.stringify(body), headers: token ? { authorization: `Bearer ${token}` } : {} }));
  return { status: r.status, ...(await r.json().then((d) => (Array.isArray(d) ? { list: d } : d))) };
};
const user = async (name, gender) => (await call('POST', '/register', { username: name, password: 'secret1', gender })).token;

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
  await pool.query(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
  // The columns the website adds when it starts
  await pool.query(`ALTER TABLE recipes ADD is_public BOOLEAN NOT NULL DEFAULT TRUE; ALTER TABLE users ADD is_admin BOOLEAN NOT NULL DEFAULT FALSE, ADD meal_settings JSONB`);
  at(8);
});
after(() => pool.end());

test('an account made by the website signs in, with a $2b$ hash', async () => {
  const hash = (await bcryptjs.hash('websitepw', 10)).replace(/^\$2.\$/, '$2b$');
  await query('INSERT INTO users (username, password_hash) VALUES ($1, $2)', ['site', hash]);
  assert.ok((await call('POST', '/login', { username: 'site ', password: 'websitepw' })).token);
  assert.equal((await call('POST', '/login', { username: 'site', password: 'nope' })).error, 'bad_login');
});

test('tokens: forged, expired and used after a password change', async () => {
  const t = await user('tok', 'female');
  assert.equal((await call('GET', '/me', null, t)).gender, 'female');
  assert.equal((await call('GET', '/me', null, t.replace(/^\d+/, '1'))).status, 401);
  assert.equal((await call('GET', '/me')).status, 401);
  at(9, 0, 29);
  assert.equal((await call('GET', '/me', null, t)).status, 401);
  at(8);
  assert.equal((await call('POST', '/me/password', { current: 'bad', password: 'secret2' }, t)).error, 'wrong_password');
  const { token } = await call('POST', '/me/password', { current: 'secret1', password: 'secret2' }, t);
  assert.equal((await call('GET', '/me', null, t)).status, 401);
  assert.equal((await call('GET', '/me', null, token)).status, 200);
});

test('recovery code works once; guessing is limited', async () => {
  const { code } = await call('POST', '/register', { username: 'rec', password: 'secret1' });
  const r = await call('POST', '/forgot', { username: 'rec', code: code.toLowerCase(), password: 'another1' });
  assert.ok(r.token && r.code !== code);
  assert.equal((await call('POST', '/forgot', { username: 'rec', code, password: 'another1' })).error, 'bad_code');
  assert.equal((await call('POST', '/register', { username: 'rec', password: 'secret1' })).error, 'name_taken');
  for (let i = 0; i < 9; i++) await call('POST', '/login', { username: 'rec', password: 'x' });
  assert.equal((await call('POST', '/login', { username: 'rec', password: 'another1' })).error, 'too_many');
});

test('a full day of meals follows the rules', async () => {
  const t = await user('eater', 'male');
  const start = (type) => call('POST', '/meals/start', { type }, t);
  at(5, 30);
  assert.equal((await call('GET', '/today', null, t)).state, 'early');
  at(8);
  assert.deepEqual((await start('lunch')).params, { type: 'lunch', time: '11:30' });
  let d = await start('breakfast');
  assert.equal(d.state, 'active');
  assert.equal((await start('dinner')).error, 'meal_active');
  at(8, 20);
  d = await call('POST', `/meals/${d.active.id}/end`, {}, t);
  assert.equal(d.state, 'wait');
  assert.equal(d.wait.atClock, '12:20');
  assert.equal(d.meals[0].minutes, 20);
  at(12);
  assert.deepEqual((await start('lunch')).params, { gap: 240, time: '12:20' });
  at(12, 30);
  assert.equal((await start('breakfast')).error, 'already_eaten');
  d = await start('lunch');
  at(12, 45);
  d = await call('POST', `/meals/${d.active.id}/end`, { end: '12:40' }, t);
  assert.deepEqual([d.wait.atClock, d.wait.ordinal], ['17:00', 3]);
  at(16, 50);
  assert.equal((await start('dinner')).error, 'ordinal_early');
  assert.equal((await call('POST', '/meals/past', { type: 'dinner', start: '14:00', end: '14:10' }, t)).error, 'ordinal_early');
  assert.equal((await call('POST', `/meals/${d.meals[1].id}`, { type: 'lunch', start: '12:00', end: '12:40' }, t)).error, 'gap_after');
  d = await call('POST', `/meals/${d.meals[1].id}`, { type: 'lunch', start: '12:25', end: '12:40' }, t);
  assert.equal(d.meals[1].minutes, 15);
  at(18);
  d = await call('POST', '/meals/past', { type: 'dinner', start: '17:10', end: '17:30' }, t);
  assert.equal(d.state, 'max');
  d = await call('DELETE', `/meals/${d.meals[2].id}`, null, t);
  assert.equal(d.meals.length, 2);
});

test('a meal left running past midnight can still be ended', async () => {
  const t = await user('late', 'male');
  at(20);
  await call('POST', '/meals/start', { type: 'dinner' }, t);
  at(7, 0, 28);
  let d = await call('GET', '/today', null, t);
  assert.deepEqual([d.state, d.count], ['active', 0]);
  d = await call('POST', `/meals/${d.active.id}/end`, { end: '20:30' }, t);
  assert.equal(d.state, 'ready');
  at(8);
});

test('people only reach their own meals and private recipes', async () => {
  const a = await user('ann');
  const b = await user('bob');
  const mine = await call('POST', '/recipes', { name: 'Soup', isPublic: false }, a);
  assert.equal((await call('GET', `/recipes/${mine.id}`, null, b)).status, 404);
  await call('POST', `/recipes/${mine.id}`, { name: 'Soup 2', isPublic: true }, a);
  assert.equal((await call('POST', `/recipes/${mine.id}/rate`, { rating: 4 }, b)).avg, 4);
  assert.equal((await call('POST', `/recipes/${mine.id}`, { name: 'Hacked' }, b)).status, 404);
  assert.equal((await call('DELETE', `/recipes/${mine.id}`, null, b)).status, 404);
  const d = await call('POST', '/meals/start', { type: 'breakfast', recipeId: mine.id }, a);
  assert.equal(d.active.recipe, 'Soup 2');
  assert.equal((await call('POST', `/meals/${d.active.id}/end`, {}, b)).status, 404);
  await call('DELETE', `/meals/${d.active.id}`, null, b);
  assert.equal((await call('GET', '/today', null, a)).count, 1);
  assert.equal((await call('GET', '/users', null, b)).status, 403);
  assert.equal((await call('DELETE', '/users/1', null, b)).status, 403);
});

test('settings and admin', async () => {
  const t = await user('boss');
  const s = { gap: 180, second: '11:00', third: '16:00', breakfast: { from: '05:00', to: '10:00' }, lunch: { from: '11:00', to: '15:00' }, dinner: { from: '16:00', to: '22:00' } };
  let me = await call('POST', '/me', { settings: s, theme: 'mint' }, t);
  assert.deepEqual([me.settings, me.theme, me.gender], [s, 'mint', null]);
  assert.equal((await call('POST', '/me', { settings: { ...s, third: '10:00' } }, t)).error, 'third_before_second');
  me = await call('POST', '/me', { gender: 'female' }, t);
  assert.deepEqual([me.settings.gap, me.gender], [180, 'female']);
  assert.equal((await call('POST', '/me', { settings: null }, t)).settings.gap, 240);
  await query('UPDATE users SET is_admin = TRUE WHERE username = $1', ['boss']);
  const { list } = await call('GET', '/users', null, t);
  const bob = list.find((u) => u.username === 'bob');
  assert.equal((await call('DELETE', `/users/${me.id}`, null, t)).error, 'not_self');
  assert.equal((await call('POST', `/users/${bob.id}`, { isAdmin: true }, t)).list.find((u) => u.id === bob.id).isAdmin, true);
  assert.equal((await call('DELETE', `/users/${bob.id}`, null, t)).list.length, list.length - 1);
});

test('unknown paths and broken bodies', async () => {
  assert.equal((await call('GET', '/constructor')).status, 404);
  const r = await app(new Request('http://x/login', { method: 'POST', body: '{' }));
  assert.equal(r.status, 400);
});
