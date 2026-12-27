// Runs the API on this computer against any PostgreSQL: DATABASE_URL=... npm run local
import http from 'node:http';
import pg from 'pg';
import { createApp } from './app.js';

process.env.TZ = 'Asia/Jerusalem';
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const query = async (sql, params) => (await pool.query(sql, params.map((p) => (p === null || p === undefined ? null : String(p))))).rows;
const shift = Number(process.env.CLOCK_SHIFT_MINUTES || 0) * 60000; // for trying the rules at another hour
const handler = createApp({ query, secret: 'local', now: () => Date.now() + shift });

http
  .createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = ['GET', 'HEAD', 'DELETE', 'OPTIONS'].includes(req.method) ? undefined : Buffer.concat(chunks);
    const r = await handler(new Request(`http://localhost${req.url}`, { method: req.method, headers: req.headers, body }));
    res.writeHead(r.status, Object.fromEntries(r.headers));
    res.end(await r.text());
  })
  .listen(process.env.PORT || 4000, () => console.log('API ready'));
