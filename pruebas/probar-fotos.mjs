// Fotos de tareas: subir, listar, calificar, vistas, permisos y borrado a los 14 días.
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import assert from 'node:assert';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const proyecto = process.argv[2] || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
createRequire(import.meta.url)(path.join(proyecto, 'js/logic.js'));
const L = globalThis.Logic;
const sql = readFileSync(path.join(proyecto, 'supabase/instalar.sql'), 'utf8');
const db = new PGlite({ extensions: { pgcrypto } });
await db.exec('create schema extensions; create role anon nologin; create role authenticated nologin; grant usage on schema public, extensions to anon;');
await db.exec(sql); await db.exec(sql);
const dueno = async (q) => { await db.exec('reset role'); await db.exec(q); await db.exec('set role anon'); };
const fijarHoy = (f) => dueno(`create or replace function public.ms_hoy() returns date language sql stable as $$ select date '${f}' $$;`);
await db.exec('set role anon');
const f = async (t, p) => (await db.query(`select ${t} as r`, p)).rows[0].r;
const niega = async (t) => { try { await db.query(t); return false; } catch (e) { return /permission denied/.test(e.message); } };

const estado = L.estadoInicial('2026-11-29', { ninos: [
  { nombre: 'Ana', sueldo: 40000, frecuencia: 'semanal', ahorroSugerido: 10000 },
  { nombre: 'Sofía', sueldo: 40000, frecuencia: 'semanal', ahorroSugerido: 10000 },
] });
const [jul, isa] = estado.ninos;
jul.tareas = [{ id: 'loza', nombre: 'Lavar la loza', criterios: ['Sin loza sucia', 'Mesón limpio'] }, { id: 'carro', nombre: 'Lavar el carro', bono: 5000 }];
isa.tareas = [{ id: 'patio', nombre: 'Patio' }];
assert.ok((await f('public.ms_crear($1,$2)', ['246810', estado])).ok);
const d = (await f('public.ms_dispositivo($1)', [null])).dispositivo;
const admin = (await f('public.ms_entrar($1,$2,$3)', [d, 'admin', '246810'])).token;
await f('public.ms_poner_pin($1,$2,$3,$4)', [admin, jul.id, '1111', null]);
await f('public.ms_poner_pin($1,$2,$3,$4)', [admin, isa.id, '2222', null]);
const nj = (await f('public.ms_entrar($1,$2,$3)', [d, jul.id, '1111'])).token;
const ni = (await f('public.ms_entrar($1,$2,$3)', [d, isa.id, '2222'])).token;
const FOTO = 'data:image/jpeg;base64,' + Buffer.alloc(3000, 7).toString('base64');

// tabla cerrada y funciones internas cerradas
assert.ok(await niega('select * from public.ms_evidencia'));
assert.ok(await niega('select public.ms_hoy()'));

// domingo: tarea normal no, extra sí
await fijarHoy('2026-11-29');
assert.equal((await f('public.ms_evidencia_subir($1,$2,$3)', [nj, 'loza', FOTO])).error, 'domingo');
assert.ok((await f('public.ms_evidencia_subir($1,$2,$3)', [nj, 'carro', FOTO])).ok);

// lunes
await fijarHoy('2026-11-30');
assert.equal((await f('public.ms_evidencia_subir($1,$2,$3)', [admin, 'loza', FOTO])).error, 'sesion', 'el admin no sube');
assert.equal((await f('public.ms_evidencia_subir($1,$2,$3)', [nj, 'patio', FOTO])).error, 'tarea', 'no la tarea de otra');
assert.equal((await f('public.ms_evidencia_subir($1,$2,$3)', [nj, 'loza', 'data:image/png;base64,AAAA'])).error, 'foto');
assert.equal((await f('public.ms_evidencia_subir($1,$2,$3)', [nj, 'loza', 'data:image/jpeg;base64,<script>'])).error, 'foto');
assert.equal((await f('public.ms_evidencia_subir($1,$2,$3)', [nj, 'loza', 'data:image/jpeg;base64,' + 'A'.repeat(700000)])).error, 'foto');
assert.ok((await f('public.ms_evidencia_subir($1,$2,$3)', [nj, 'loza', FOTO])).ok);
assert.ok((await f('public.ms_evidencia_subir($1,$2,$3)', [nj, 'loza', FOTO])).ok, 'repetir antes de calificar');
assert.ok((await f('public.ms_evidencia_subir($1,$2,$3)', [ni, 'patio', FOTO])).ok);

// listas: la niña solo ve lo suyo y sin la imagen
let r = await f('public.ms_evidencias($1,$2)', [nj, null]);
assert.equal(r.lista.length, 2); assert.ok(r.lista.every((e) => e.nino === jul.id)); assert.ok(!JSON.stringify(r).includes('base64'));
assert.equal(r.hoy, '2026-11-30');
const loza = r.lista.find((e) => e.tareaId === 'loza');
assert.equal(loza.pct, null); assert.equal(loza.conFoto, true); assert.equal(loza.tarea, 'Lavar la loza');
r = await f('public.ms_evidencias($1,$2)', [admin, '2026-11-01']);
assert.equal(r.lista.length, 3);
const patio = r.lista.find((e) => e.tareaId === 'patio');
// fotos: admin cualquiera, niña solo la suya
assert.equal((await f('public.ms_foto($1,$2)', [admin, patio.id])).foto, FOTO);
assert.equal((await f('public.ms_foto($1,$2)', [nj, patio.id])).error, 'id');
assert.equal((await f('public.ms_foto($1,$2)', [nj, loza.id])).foto, FOTO);
assert.equal((await f('public.ms_foto($1,$2)', ['x', loza.id])).error, 'sesion');

// calificar: solo admin, datos válidos
assert.equal((await f('public.ms_calificar($1,$2,$3,$4,$5)', [nj, loza.id, 100, [], ''])).error, 'sesion');
assert.equal((await f('public.ms_calificar($1,$2,$3,$4,$5)', [admin, loza.id, 101, [], ''])).error, 'datos');
assert.equal((await f('public.ms_calificar($1,$2,$3,$4,$5)', [admin, loza.id, 50, { a: 1 }, ''])).error, 'datos');
assert.equal((await f('public.ms_calificar($1,$2,$3,$4,$5)', [admin, 999999, 50, [], ''])).error, 'id');
assert.ok((await f('public.ms_calificar($1,$2,$3,$4,$5)', [admin, loza.id, 50, ['Sin loza sucia'], 'Faltó el mesón'])).ok);
assert.equal((await f('public.ms_evidencia_subir($1,$2,$3)', [nj, 'loza', FOTO])).error, 'calificada');
r = await f('public.ms_evidencias($1,$2)', [nj, null]);
let e = r.lista.find((x) => x.id === loza.id);
assert.deepEqual([e.pct, e.criterios, e.comentario, e.vista], [50, ['Sin loza sucia'], 'Faltó el mesón', false]);

// vistas: solo las propias
assert.equal((await f('public.ms_evidencia_vista($1,$2)', [admin, [loza.id]])).error, 'sesion');
await f('public.ms_evidencia_vista($1,$2)', [ni, [loza.id]]);
assert.equal((await f('public.ms_evidencias($1,$2)', [nj, null])).lista.find((x) => x.id === loza.id).vista, false, 'una no marca lo de la otra');
assert.equal((await f('public.ms_evidencia_vista($1,$2)', [nj, '"x"'])).error, 'datos');
assert.ok((await f('public.ms_evidencia_vista($1,$2)', [nj, [loza.id, 'malo', null]])).ok);
assert.equal((await f('public.ms_evidencias($1,$2)', [nj, null])).lista.find((x) => x.id === loza.id).vista, true);
// corregir calificación vuelve a avisar
assert.ok((await f('public.ms_calificar($1,$2,$3,$4,$5)', [admin, loza.id, 100, ['Sin loza sucia', 'Mesón limpio'], null])).ok);
e = (await f('public.ms_evidencias($1,$2)', [nj, null])).lista.find((x) => x.id === loza.id);
assert.deepEqual([e.pct, e.vista, e.comentario], [100, false, null]);

// borrado de fotos a los 14 días (al subir otra)
await dueno("update public.ms_evidencia set enviada = now() - interval '15 days' where tarea_id = 'patio'");
await fijarHoy('2026-12-01');
assert.ok((await f('public.ms_evidencia_subir($1,$2,$3)', [nj, 'loza', FOTO])).ok);
r = await f('public.ms_evidencias($1,$2)', [admin, '2026-11-01']);
assert.equal(r.lista.find((x) => x.tareaId === 'patio').conFoto, false);
assert.equal(r.lista.find((x) => x.id === loza.id).pct, 100, 'la calificación se conserva');
assert.equal((await f('public.ms_foto($1,$2)', [admin, patio.id])).foto, null);

// sesión vencida
assert.equal((await f('public.ms_evidencias($1,$2)', ['0'.repeat(64), null])).error, 'sesion');

// ---- cálculo del pago con fotos (logic.js)
jul.proximoPago = '2026-12-05';
const evid = [
  { nino: jul.id, tareaId: 'loza', fecha: '2026-11-30', pct: 100 },
  { nino: jul.id, tareaId: 'loza', fecha: '2026-12-01', pct: 50 },
  { nino: jul.id, tareaId: 'loza', fecha: '2026-12-02', pct: null },
  { nino: jul.id, tareaId: 'loza', fecha: '2026-11-28', pct: 100 },            // periodo anterior
  { nino: jul.id, tareaId: 'carro', fecha: '2026-11-29', pct: 80, extra: true },
  { nino: isa.id, tareaId: 'patio', fecha: '2026-11-30', pct: 100 },
];
assert.equal(L.periodo(jul).inicio, '2026-11-29'); assert.equal(L.periodo(jul).diasHabiles, 6);
assert.equal(Math.round(L.valorTareaDia(jul)), 6667);            // 40.000 ÷ 6 días ÷ 1 tarea
let c = L.calcularPago(jul, [], 10000, evid);
assert.deepEqual([c.base, c.porExtras, c.tareasCumplidas, c.tareasTotal, c.pendientes], [10000, 4000, 2, 6, 1]);
assert.equal(c.porTarea[0].pct, 25);                            // (100 + 50) ÷ 6
assert.equal(c.ganado, 14000); assert.equal(c.diezmo, 1400);
assert.equal(L.dineroDelDia(jul, evid, '2026-12-01'), 3333);
assert.equal(L.dineroDelDia(jul, evid, '2026-11-29'), 4000);    // domingo: solo la extra
const mov = L.registrarPago(estado, jul.id, { fecha: '2026-12-05', ahorro: 4000, evid });
assert.deepEqual(mov.tareas.map((t) => [t.nombre, t.pct]), [['Lavar la loza', 25], ['Lavar el carro', 80]]);
assert.deepEqual(jul.tareas.map((t) => t.id), ['loza'], 'la extra calificada se quita');
assert.equal(jul.proximoPago, '2026-12-12');
// pago cada 4 semanas: 24 días hábiles
const mat = { id: 'm', sueldo: 200000, frecuencia: 'cuatrisemanal', proximoPago: '2026-12-26', tareas: [{ id: 'a' }, { id: 'b' }] };
assert.equal(L.periodo(mat).diasHabiles, 24); assert.equal(Math.round(L.valorTareaDia(mat)), 4167);
console.log('FOTOS OK');
