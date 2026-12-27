// Entry point on Neon Functions. Neon provides DATABASE_URL.
import { createHash } from 'node:crypto';
import { createApp } from './app.js';

process.env.TZ = 'Asia/Jerusalem';
const url = process.env.DATABASE_URL;
const endpoint = `https://${new URL(url).hostname.replace(/^[^.]+\./, 'api.')}/sql`;

// Neon's SQL-over-HTTP endpoint, the one @neondatabase/serverless uses. Keeps the bundle small.
const query = async (sql, params) => {
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Neon-Connection-String': url },
    body: JSON.stringify({ query: sql, params: params.map((p) => (p === null || p === undefined ? null : String(p))) }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`database ${res.status}: ${data.message}`);
  return data.rows;
};

// Tokens are signed with a key made from the database credentials, so there is no extra secret to keep
export default { fetch: createApp({ query, secret: createHash('sha256').update(`mealtracker-app:${url}`).digest('hex') }) };
