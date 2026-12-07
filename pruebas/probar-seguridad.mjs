// Seguridad nueva: instalación sobre la base anterior (con datos y PIN corto) y ataques.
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
const nuevo = readFileSync(path.join(proyecto, 'supabase/instalar.sql'), 'utf8');
const anterior = readFileSync(path.join(proyecto, 'pruebas/instalar-anterior.sql'), 'utf8');
const PREPARA = 'create schema extensions; create role anon nologin; create role authenticated nologin; grant usage on schema public, extensions to anon;';
const db = new PGlite({ extensions: { pgcrypto } });
await db.exec(PREPARA);
const f = async (t, p) => (await db.query(`select ${t} as r`, p)).rows[0].r;
const niega = async (t) => { try { await db.query(t); return false; } catch (e) { return /permission denied|does not exist/.test(e.message); } };
const comoDueno = async (sql) => { await db.exec('reset role'); await db.exec(sql); await db.exec('set role anon'); };
const contar = async (tabla) => { await db.exec('reset role'); const n = (await db.query(`select count(*)::int as n from public.${tabla}`)).rows[0].n; await db.exec('set role anon'); return n; };

// --- base anterior con datos, PIN de admin de 4 números y una niña con PIN
await db.exec(anterior); await db.exec('set role anon');
const estado = L.estadoInicial('2026-11-23', { ninos: [
  { nombre: 'Ana', sueldo: 40000, frecuencia: 'semanal', ahorroSugerido: 10000, ahorroInicial: 60000 },
  { nombre: 'Sofía', sueldo: 40000, frecuencia: 'semanal', ahorroSugerido: 10000, ahorroInicial: 47000 },
  { nombre: 'Tomás', sueldo: 200000, frecuencia: 'cuatrisemanal', ahorroSugerido: 40000, ahorroInicial: 0 },
] });
const [jul, isa] = estado.ninos;
jul.tareas = [{ id: 't1', nombre: 'A' }];
assert.ok((await f('public.ms_crear($1,$2)', ['2468', estado])).ok);
assert.ok((await f('public.ms_poner_pin($1,$2,$3)', ['2468', jul.id, '2222'])).ok);

// --- actualización (dos veces: debe poder repetirse)
await comoDueno(nuevo); await comoDueno(nuevo);

// la API anterior ya no existe y lo interno no se puede llamar
const CERRADO = [
  "select public.ms_entrar('admin','2468')", 'select public.ms_perfiles()', "select public.ms_nino_accion('x','y','{}')",
  "select public.ms_verificar('admin','2468')", "select public.ms_sesion_perfil('x')", "select public.ms_estado_de('admin')",
  "select public.ms_sesion_nueva('admin', false)", 'select public.ms_dispositivo_nuevo()', 'select public.ms_respaldar()',
  "select public.ms_huella('x')", 'select public.ms_token()', 'select public.ms_codigo_puesto()', "select public.ms_dispositivo_ok('x')",
  "select public.ms_minutos_bloqueo('admin')",
  'select * from public.ms_sesion', 'select * from public.ms_dispositivo', 'select * from public.ms_historial',
  'select * from public.ms_pin', 'select * from public.ms_familia',
];
for (const q of CERRADO) assert.ok(await niega(q), 'debe estar cerrado: ' + q);
await db.exec('reset role'); await db.exec('set role authenticated');
assert.ok(await niega("select public.ms_leer('x')"), 'authenticated no debe poder llamar nada');
await db.exec('reset role'); await db.exec('set role anon');

// --- transición: sin código de familia, cualquier dispositivo se registra y ve los nombres
const d1 = (await f('public.ms_dispositivo($1)', [null])).dispositivo;
assert.match(d1, /^[0-9a-f]{64}$/);
assert.equal((await f('public.ms_perfiles($1)', [d1])).perfiles.length, 3);

// --- admin con PIN corto: entra pero solo puede cambiar su PIN
let r = await f('public.ms_entrar($1,$2,$3)', [d1, 'admin', '2468']);
assert.equal(r.debePin, true); assert.equal(r.estado, undefined);
const limitada = r.token;
assert.equal((await f('public.ms_leer($1)', [limitada])).error, 'sesion');
assert.equal((await f('public.ms_guardar($1,$2,$3)', [limitada, estado, 2])).error, 'sesion');
assert.equal((await f('public.ms_poner_codigo($1,$2)', [limitada, 'familia1'])).error, 'sesion');
assert.equal((await f('public.ms_cerrar_todo($1)', [limitada])).error, 'sesion');
assert.equal((await f('public.ms_poner_pin($1,$2,$3,$4)', [limitada, jul.id, '9999', null])).error, 'sesion');
assert.equal((await f('public.ms_poner_pin($1,$2,$3,$4)', [limitada, null, '9999', null])).error, 'sesion');
assert.equal((await f('public.ms_poner_pin($1,$2,$3,$4)', [limitada, 'admin', '1234', '2468'])).error, 'formato');
assert.equal((await f('public.ms_poner_pin($1,$2,$3,$4)', [limitada, 'admin', '135790', '0000'])).error, 'pin');
assert.equal((await f('public.ms_poner_pin($1,$2,$3,$4)', [limitada, 'admin', '135790', null])).error, 'pin');
assert.ok((await f('public.ms_poner_pin($1,$2,$3,$4)', [limitada, 'admin', '135790', '2468'])).ok);
assert.equal((await f('public.ms_poner_pin($1,$2,$3,$4)', [limitada, 'admin', '111111', '135790'])).error, 'sesion', 'la sesión se cerró al cambiar');
assert.equal((await f('public.ms_entrar($1,$2,$3)', [d1, 'admin', '2468'])).error, 'pin');

// --- sesión normal de admin
r = await f('public.ms_entrar($1,$2,$3)', [d1, 'admin', '135790']);
assert.equal(r.rol, 'admin'); assert.equal(r.tieneCodigo, false); assert.deepEqual(r.conPin, [jul.id]);
assert.equal(r.estado.movimientos.length, 2);
const admin = r.token;
assert.equal((await f('public.ms_leer($1)', [admin])).estado.ninos.length, 3);
assert.equal((await f('public.ms_leer($1)', ['0'.repeat(64)])).error, 'sesion');
assert.equal((await f('public.ms_leer($1)', [null])).error, 'sesion');

// --- código de familia: olvida dispositivos y sesiones ajenas
const nina0 = (await f('public.ms_entrar($1,$2,$3)', [d1, jul.id, '2222'])).token;
for (const malo of ['abc', 'con espacio', 'ñandú12', '', null]) {
  assert.equal((await f('public.ms_poner_codigo($1,$2)', [admin, malo])).error, 'formato');
}
r = await f('public.ms_poner_codigo($1,$2)', [admin, '  FamiliaRR26 ']);
assert.ok(r.ok); const dAdmin = r.dispositivo;
assert.equal((await f('public.ms_leer($1)', [nina0])).error, 'sesion', 'las otras sesiones se cerraron');
assert.equal((await f('public.ms_leer($1)', [admin])).tieneCodigo, true, 'la del admin sigue');
// el dispositivo viejo ya no sirve: no ve nombres ni puede probar PIN
assert.deepEqual(await f('public.ms_perfiles($1)', [d1]), { configurada: true, requiereCodigo: true });
assert.deepEqual(await f('public.ms_perfiles($1)', [null]), { configurada: true, requiereCodigo: true });
assert.equal((await f('public.ms_entrar($1,$2,$3)', [d1, 'admin', '135790'])).error, 'dispositivo');
assert.equal((await f('public.ms_entrar($1,$2,$3)', [null, jul.id, '2222'])).error, 'dispositivo');
// un extraño no puede bloquear a nadie: sus intentos ni se cuentan
for (let i = 0; i < 8; i++) await f('public.ms_entrar($1,$2,$3)', ['f'.repeat(64), 'admin', '000000']);
assert.ok((await f('public.ms_entrar($1,$2,$3)', [dAdmin, 'admin', '135790'])).ok, 'el admin sigue entrando');
// registrar dispositivo con el código (sin distinguir mayúsculas); vacío no gasta intentos
for (let i = 0; i < 8; i++) assert.equal((await f('public.ms_dispositivo($1)', [null])).error, 'codigo');
assert.equal((await f('public.ms_dispositivo($1)', ['otracosa'])).error, 'codigo');
const d2 = (await f('public.ms_dispositivo($1)', ['familiarr26'])).dispositivo;
assert.equal((await f('public.ms_perfiles($1)', [d2])).perfiles.length, 3);
assert.equal((await f('public.ms_entrar($1,$2,$3)', [d2, '_codigo', 'familiarr26'])).error, 'pin', 'el código no sirve de perfil');

// --- sesión de niña: solo lo suyo, sin poderes de admin
r = await f('public.ms_entrar($1,$2,$3)', [d2, jul.id, '2222']);
const nina = r.token;
assert.equal(r.rol, 'nino'); assert.equal(r.estado.ninos.length, 1); assert.ok(!JSON.stringify(r).includes(isa.id));
assert.equal(r.tieneCodigo, undefined); assert.equal(r.conPin, undefined);
assert.equal((await f('public.ms_guardar($1,$2,$3)', [nina, estado, r.version])).error, 'sesion');
assert.equal((await f('public.ms_poner_pin($1,$2,$3,$4)', [nina, jul.id, '0000', null])).error, 'sesion');
assert.equal((await f('public.ms_poner_pin($1,$2,$3,$4)', [nina, 'admin', '000000', '135790'])).error, 'sesion');
assert.equal((await f('public.ms_poner_codigo($1,$2)', [nina, 'hackeado1'])).error, 'sesion');
assert.equal((await f('public.ms_cerrar_todo($1)', [nina])).error, 'sesion');
assert.equal((await f('public.ms_nino_accion($1,$2)', [admin, { tipo: 'tarea', tareaId: 't1', hecha: true }])).error, 'sesion');
r = await f('public.ms_nino_accion($1,$2)', [nina, { tipo: 'tarea', tareaId: 't1', hecha: true }]);
assert.equal(r.estado.ninos[0].tareas[0].hecha, true);
assert.equal((await f('public.ms_nino_accion($1,$2)', [nina, { tipo: 'retiro', monto: 60001, motivo: 'x' }])).error, 'datos');
// copia diaria: una sola aunque haya varios cambios
await f('public.ms_nino_accion($1,$2)', [nina, { tipo: 'ahorro', monto: 12000 }]);
assert.equal(await contar('ms_historial'), 1);

// --- guardar como admin, con control de versión
r = await f('public.ms_leer($1)', [admin]);
assert.equal(r.estado.ninos[0].ahorroPropuesto, 12000);
assert.equal((await f('public.ms_guardar($1,$2,$3)', [admin, r.estado, r.version - 1])).error, 'version');
assert.equal((await f('public.ms_guardar($1,$2,$3)', [admin, { ninos: [] }, r.version])).error, 'datos');
assert.ok((await f('public.ms_guardar($1,$2,$3)', [admin, r.estado, r.version])).ok);

// --- cambiar el PIN de la niña cierra su sesión
assert.equal((await f('public.ms_poner_pin($1,$2,$3,$4)', [admin, jul.id, '123', null])).error, 'formato');
assert.equal((await f('public.ms_poner_pin($1,$2,$3,$4)', [admin, 'nadie', '1234', null])).error, 'perfil');
assert.equal((await f('public.ms_poner_pin($1,$2,$3,$4)', [admin, '_codigo', '1234', null])).error, 'perfil');
assert.ok((await f('public.ms_poner_pin($1,$2,$3,$4)', [admin, jul.id, '4321', null])).ok);
assert.equal((await f('public.ms_leer($1)', [nina])).error, 'sesion');

// --- bloqueo progresivo: 15 min, 1 h, 4 h, 4 h
const bloqueoTras5 = async () => {
  for (let i = 0; i < 5; i++) assert.equal((await f('public.ms_entrar($1,$2,$3)', [d2, jul.id, '0000'])).error, 'pin');
  const b = await f('public.ms_entrar($1,$2,$3)', [d2, jul.id, '4321']);
  assert.equal(b.error, 'bloqueado');
  await comoDueno("update public.ms_pin set bloqueado_hasta = now() - interval '1 second' where bloqueado_hasta is not null");
  return b.minutos;
};
assert.deepEqual([await bloqueoTras5(), await bloqueoTras5(), await bloqueoTras5(), await bloqueoTras5()], [15, 60, 240, 240]);
assert.ok((await f('public.ms_entrar($1,$2,$3)', [d2, jul.id, '4321'])).ok, 'al acertar se reinicia');
assert.equal(await bloqueoTras5(), 15);
// el código de familia también se bloquea, sin afectar a los dispositivos ya registrados
for (let i = 0; i < 5; i++) await f('public.ms_dispositivo($1)', ['malo' + i + 'xx']);
assert.equal((await f('public.ms_dispositivo($1)', ['familiarr26'])).error, 'bloqueado');
assert.ok((await f('public.ms_entrar($1,$2,$3)', [d2, 'admin', '135790'])).ok, 'los dispositivos ya registrados no se afectan');

// --- vencimiento de sesiones
const adm2 = (await f('public.ms_entrar($1,$2,$3)', [d2, 'admin', '135790'])).token;
const nin2 = (await f('public.ms_entrar($1,$2,$3)', [d2, jul.id, '4321'])).token;
await comoDueno("update public.ms_sesion set usada = now() - interval '31 minutes'");
assert.ok((await f('public.ms_leer($1)', [adm2])).ok, 'la del admin no vence por inactividad');
assert.ok((await f('public.ms_leer($1)', [nin2])).ok, 'la del niño sigue');
await comoDueno("update public.ms_sesion set usada = now() - interval '31 days'");
assert.equal((await f('public.ms_leer($1)', [nin2])).error, 'sesion');
assert.ok((await f('public.ms_leer($1)', [adm2])).ok, 'la del admin sigue tras 31 días sin uso');
await f('public.ms_entrar($1,$2,$3)', [d2, jul.id, '4321']);   // crear otra sesión limpia las viejas de niños, no la del admin
assert.ok((await f('public.ms_leer($1)', [adm2])).ok);
const adm3 = (await f('public.ms_entrar($1,$2,$3)', [d2, 'admin', '135790'])).token;
await comoDueno("update public.ms_sesion set creada = now() - interval '400 days'");
assert.ok((await f('public.ms_leer($1)', [adm3])).ok, 'la del admin no tiene máximo');

// --- salir y cerrar todo
const a4 = (await f('public.ms_entrar($1,$2,$3)', [d2, 'admin', '135790'])).token;
const a5 = (await f('public.ms_entrar($1,$2,$3)', [d2, 'admin', '135790'])).token;
const n5 = (await f('public.ms_entrar($1,$2,$3)', [d2, jul.id, '4321'])).token;
await f('public.ms_salir($1)', [a5]);
assert.equal((await f('public.ms_leer($1)', [a5])).error, 'sesion');
r = await f('public.ms_cerrar_todo($1)', [a4]);
assert.ok(r.ok);
assert.equal((await f('public.ms_leer($1)', [n5])).error, 'sesion');
assert.ok((await f('public.ms_leer($1)', [a4])).ok);
assert.equal((await f('public.ms_perfiles($1)', [d2])).requiereCodigo, true);
assert.equal((await f('public.ms_perfiles($1)', [r.dispositivo])).perfiles.length, 3);

// --- nada sensible en claro
await db.exec('reset role');
const filas = JSON.stringify([
  (await db.query('select * from public.ms_pin')).rows, (await db.query('select * from public.ms_sesion')).rows,
  (await db.query('select * from public.ms_dispositivo')).rows,
]);
for (const secreto of ['135790', '4321', 'familiarr26', a4, r.dispositivo]) assert.ok(!filas.includes(secreto), 'en claro: ' + secreto.slice(0, 8));

// --- instalación desde cero
const db2 = new PGlite({ extensions: { pgcrypto } });
await db2.exec(PREPARA);
await db2.exec(nuevo); await db2.exec('set role anon');
const g = async (t, p) => (await db2.query(`select ${t} as r`, p)).rows[0].r;
assert.deepEqual(await g('public.ms_perfiles($1)', [null]), { configurada: false });
assert.equal((await g('public.ms_crear($1,$2)', ['2468', estado])).error, 'formato');
assert.ok((await g('public.ms_crear($1,$2)', ['246810', estado])).ok);
const dn = (await g('public.ms_dispositivo($1)', [null])).dispositivo;
r = await g('public.ms_entrar($1,$2,$3)', [dn, 'admin', '246810']);
assert.equal(r.rol, 'admin'); assert.equal(r.debePin, undefined); assert.equal(r.tieneCodigo, false);
console.log('SEGURIDAD OK');
