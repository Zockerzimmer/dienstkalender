// Lokaler Testserver ohne Zusatzpakete: liefert web/ aus und führt worker.js aus.
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import worker from './worker.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const web = path.join(here, '..', 'web');
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };

export function d1(file = ':memory:') {
  const db = new DatabaseSync(file);
  db.exec(readFileSync(path.join(here, 'schema.sql'), 'utf8'));
  return {
    prepare(sql) {
      let args = [];
      const st = {
        bind(...a) { args = a; return st; },
        async first() { return db.prepare(sql).get(...args) ?? null; },
        async run() { db.prepare(sql).run(...args); return { success: true }; },
      };
      return st;
    },
    // wie bei D1: alles oder nichts
    async batch(statements) {
      db.exec('BEGIN');
      try {
        for (const st of statements) await st.run();
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
  };
}

export function start(port = 8787, file = ':memory:') {
  const env = { DB: d1(file), INVITE: process.env.INVITE };
  return createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const r = await worker.fetch(new Request(url, { method: req.method, headers: req.headers, body: chunks.length ? Buffer.concat(chunks) : undefined }), env);
      res.writeHead(r.status, Object.fromEntries(r.headers));
      return res.end(Buffer.from(await r.arrayBuffer()));
    }
    const file = path.join(web, url.pathname === '/' ? 'index.html' : url.pathname);
    if (!file.startsWith(web)) return res.writeHead(403).end();
    try {
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }).end(body);
    } catch { res.writeHead(404).end('nicht gefunden'); }
  }).listen(port, '127.0.0.1');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  start(Number(process.env.PORT) || 8787);
  console.log('http://localhost:' + (process.env.PORT || 8787));
}
