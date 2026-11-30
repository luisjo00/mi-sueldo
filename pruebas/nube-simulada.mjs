// Sirve la app con una "nube" de mentira: mismas rutas que Supabase, sobre un Postgres en memoria.
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { readFileSync, existsSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const proyecto = process.argv[2] || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUERTO = 5174;
const db = new PGlite({ extensions: { pgcrypto } });
await db.exec('create schema extensions; create role anon nologin; create role authenticated nologin; grant usage on schema public, extensions to anon;');
await db.exec(readFileSync(path.join(proyecto, 'supabase/instalar.sql'), 'utf8'));
await db.exec('set role anon');

const TIPOS = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
};

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const rpc = url.pathname.match(/^\/rest\/v1\/rpc\/(ms_\w+)$/);
  if (rpc) {
    if (req.headers.apikey !== 'clave-de-prueba') { res.writeHead(401).end('{}'); return; }
    let cuerpo = '';
    for await (const trozo of req) cuerpo += trozo;
    const datos = JSON.parse(cuerpo || '{}');
    const nombres = Object.keys(datos).filter((k) => /^p_\w+$/.test(k));
    const marcas = nombres.map((n, i) => `${n} => $${i + 1}`).join(', ');
    try {
      const r = await db.query(`select public.${rpc[1]}(${marcas}) as r`, nombres.map((n) => datos[n]));
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(r.rows[0].r));
    } catch (e) {
      res.writeHead(404, { 'Content-Type': 'application/json' }).end(JSON.stringify({ message: e.message }));
    }
    return;
  }
  // Solo para pruebas: ejecutar SQL como dueño de la base (adelantar relojes, sembrar datos).
  if (url.pathname === '/_prueba') {
    await db.exec('reset role'); await db.exec(url.searchParams.get('sql')); await db.exec('set role anon');
    res.writeHead(200).end('ok');
    return;
  }
  if (url.pathname === '/js/config.js') {
    res.writeHead(200, { 'Content-Type': 'text/javascript' })
      .end(`window.MI_SUELDO_NUBE = { url: 'http://localhost:${PUERTO}', clave: 'clave-de-prueba' };`);
    return;
  }
  const archivo = path.join(proyecto, url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname));
  if (!archivo.startsWith(proyecto) || !existsSync(archivo)) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'Content-Type': TIPOS[path.extname(archivo)] || 'text/plain', 'Cache-Control': 'no-store' })
    .end(readFileSync(archivo));
}).listen(PUERTO, '127.0.0.1', () => console.log('listo en', PUERTO));
