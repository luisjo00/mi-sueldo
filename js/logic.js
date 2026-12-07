// Reglas y cálculos de "Mi Sueldo". Sin DOM: se puede probar con Node.
(function (root) {
  'use strict';

  const DIEZMO = 0.10;

  // ---------- Fechas (siempre hora local, formato AAAA-MM-DD) ----------
  const iso = (d) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const parseFecha = (s) => {
    const [y, m, d] = s.split('-').map(Number);
    return new Date(y, m - 1, d);
  };
  const hoy = () => iso(new Date());
  const sumarDias = (s, n) => {
    const d = parseFecha(s);
    d.setDate(d.getDate() + n);
    return iso(d);
  };
  // El sábado de esa semana (el mismo día si ya es sábado).
  const proximoSabado = (s) => sumarDias(s, (6 - parseFecha(s).getDay() + 7) % 7);

  const redondear = (n, paso) => Math.round(n / paso) * paso;
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const diasFrecuencia = (nino) => (nino.frecuencia === 'cuatrisemanal' ? 28 : 7);

  // ---------- Estado inicial ----------
  const COLORES = ['#e0559a', '#8b5cf6', '#0ea5a4', '#f59e0b', '#3b82f6', '#ef4444'];

  // Agrega un niño. Si trae ahorroInicial, queda como su primer movimiento.
  function agregarNino(state, datos, fecha) {
    const f = fecha || hoy();
    const nino = {
      id: uid(), nombre: datos.nombre, color: COLORES[state.ninos.length % COLORES.length],
      sueldo: Number(datos.sueldo) || 0,
      frecuencia: datos.frecuencia === 'cuatrisemanal' ? 'cuatrisemanal' : 'semanal',
      ahorroSugerido: Number(datos.ahorroSugerido) || 0,
      proximoPago: proximoSabado(f), tareas: [], metas: [],
    };
    state.ninos.push(nino);
    if (Number(datos.ahorroInicial) > 0) {
      state.movimientos.push({
        id: uid(), ninoId: nino.id, fecha: f, tipo: 'saldo_inicial', monto: Number(datos.ahorroInicial),
        nota: 'Ahorro que ya tenía antes de usar la app',
      });
    }
    return nino;
  }

  // semilla (opcional): { adminNombre, ninos: [{ nombre, sueldo, frecuencia, ahorroSugerido, ahorroInicial }] }
  function estadoInicial(fecha, semilla) {
    const state = {
      version: 1,
      config: { adminNombre: (semilla && semilla.adminNombre) || 'Administrador', interesActivo: true, interesMensual: 2 },
      ninos: [], movimientos: [],
    };
    for (const d of (semilla && semilla.ninos) || []) agregarNino(state, d, fecha);
    return state;
  }

  const buscarNino = (state, id) => state.ninos.find((n) => n.id === id);
  // Del más reciente al más antiguo; en un mismo día, primero el último que se registró.
  const movimientosDe = (state, ninoId) =>
    state.movimientos
      .filter((m) => m.ninoId === ninoId)
      .reverse()
      .sort((a, b) => (a.fecha === b.fecha ? 0 : a.fecha < b.fecha ? 1 : -1));

  // ---------- Cálculo de un pago ----------
  // Tareas normales: reparten el sueldo. Tareas extra (con `bono`): pagan aparte y se hacen una vez.
  const esExtra = (t) => Number(t.bono) > 0;
  const sumar = (lista, campo) => lista.reduce((s, x) => s + (Number(x[campo]) || 0), 0);

  // cumplidasIds: ids de las tareas que sí cumplió. ahorroDeseado: lo que decide ahorrar.
  // Bonos y multas pendientes (nino.ajustes) entran en este pago. El diezmo sale de todo lo ganado.
  // Una multa nunca deja el pago por debajo de cero: lo que no alcanza a descontarse se pierde.
  //
  // Con `evid` (lista de fotos calificadas), las tareas se pagan por foto: cada tarea de cada día de
  // lunes a sábado vale sueldo ÷ (días del periodo × tareas), por el porcentaje que le diste. Un día
  // sin foto o sin calificar vale 0. Las tareas extra pagan su valor por el porcentaje.
  // ajustePago (lo elige el administrador al pagar): { modo: 'dias', dias } paga el sueldo por los días
  // trabajados (dias ÷ días del periodo); { modo: 'monto', monto } fija lo ganado a mano y reemplaza
  // tareas, extras, bonos y multas.
  function calcularPago(nino, cumplidasIds, ahorroDeseado, evid, ajustePago) {
    const hechas = cumplidasIds || [];
    const regulares = nino.tareas.filter((t) => !esExtra(t));
    // Los periodos que terminaron antes de empezar con fotos se pagan como antes (marcando tareas).
    const conFotos = Array.isArray(evid) && periodo(nino).fin >= FOTOS_DESDE;
    const total = conFotos ? regulares.length * periodo(nino).diasHabiles : regulares.length;
    let cumplidas, base, porExtras, extrasHechas;
    let porTarea = [];
    let extrasDetalle = [];
    let pendientes = 0;
    if (conFotos) {
      const f = fotosDelPeriodo(nino, evid);
      porTarea = f.porTarea; extrasDetalle = f.extras; pendientes = f.pendientes.length;
      cumplidas = f.normales.length;
      base = regulares.length === 0 ? nino.sueldo : redondear(sumar(porTarea, 'exacto'), 100);
      porExtras = sumar(extrasDetalle, 'valor');
      extrasHechas = extrasDetalle.length;
    } else {
      const extras = nino.tareas.filter(esExtra).filter((t) => hechas.includes(t.id));
      cumplidas = regulares.filter((t) => hechas.includes(t.id)).length;
      base = total === 0 ? nino.sueldo : redondear((nino.sueldo * cumplidas) / total, 100);
      porExtras = sumar(extras, 'bono');
      extrasHechas = extras.length;
    }
    const ajustes = nino.ajustes || [];
    const bonos = sumar(ajustes.filter((a) => a.tipo === 'bono'), 'monto');
    const multasPendientes = sumar(ajustes.filter((a) => a.tipo === 'multa'), 'monto');
    let porDias = null;
    let manual = false;
    let bonosAplicados = bonos;
    let multasAplicables = multasPendientes;
    if (ajustePago && ajustePago.modo === 'dias') {
      const totalDias = periodo(nino).diasHabiles;
      const dias = Math.max(0, Math.min(totalDias, Math.round(Number(ajustePago.dias) || 0)));
      base = redondear((nino.sueldo * dias) / totalDias, 100);
      porDias = { dias, total: totalDias };
    } else if (ajustePago && ajustePago.modo === 'monto') {
      base = Math.max(0, Math.round(Number(ajustePago.monto) || 0));
      porExtras = 0; bonosAplicados = 0; multasAplicables = 0; manual = true;
    }
    const bruto = base + porExtras + bonosAplicados;
    const multas = Math.min(multasAplicables, bruto);
    const ganado = bruto - multas;
    const diezmo = redondear(ganado * DIEZMO, 100);
    const maxAhorro = ganado - diezmo;
    // Sin monto explícito vale lo que el niño propuso y, si no propuso nada, lo sugerido.
    let ahorro = Number.isFinite(ahorroDeseado) ? ahorroDeseado
      : Number.isFinite(nino.ahorroPropuesto) ? nino.ahorroPropuesto : nino.ahorroSugerido;
    ahorro = Math.max(0, Math.min(Math.round(ahorro), maxAhorro));
    return {
      sueldoBase: nino.sueldo, tareasTotal: total, tareasCumplidas: cumplidas, extrasHechas,
      conFotos, porTarea, extrasDetalle, pendientes,
      base, porExtras, bonos: bonosAplicados, multas, multasPendientes, porDias, manual,
      ganado, diezmo, ahorro, maxAhorro, libre: ganado - diezmo - ahorro,
    };
  }

  // ---------- Tareas con foto ----------
  const DIAS_HABILES_SEMANA = 6;                            // lunes a sábado
  const FOTOS_DESDE = '2026-11-30';                         // primer día con tareas por foto
  const esHabil = (fecha) => parseFecha(fecha).getDay() !== 0;
  // El periodo que se paga en nino.proximoPago: los 7 (o 28) días que terminan ese sábado.
  function periodo(nino) {
    const dias = diasFrecuencia(nino);
    const fin = nino.proximoPago || hoy();
    return { inicio: sumarDias(fin, -(dias - 1)), fin, diasHabiles: (dias / 7) * DIAS_HABILES_SEMANA };
  }
  // Lo que vale una tarea normal en un día, al 100%.
  function valorTareaDia(nino) {
    const n = nino.tareas.filter((t) => !esExtra(t)).length;
    return n ? nino.sueldo / (periodo(nino).diasHabiles * n) : 0;
  }
  // Dinero que le da una foto calificada.
  function valorEvidencia(nino, e) {
    if (!e || e.pct == null) return 0;
    if (e.extra) {
      const t = nino.tareas.find((x) => x.id === e.tareaId);
      return t ? Math.round((Number(t.bono) * e.pct) / 100) : 0;
    }
    return Math.round((valorTareaDia(nino) * e.pct) / 100);
  }
  // Dinero que le dieron las fotos calificadas de un día.
  function dineroDelDia(nino, evid, fecha) {
    return (evid || []).filter((e) => e.nino === nino.id && e.fecha === fecha && e.pct != null)
      .filter((e) => e.extra || esHabil(fecha))
      .reduce((s, e) => s + valorEvidencia(nino, e), 0);
  }
  // Fotos del periodo actual, agrupadas para el pago.
  function fotosDelPeriodo(nino, evid) {
    const p = periodo(nino);
    const del = (evid || []).filter((e) => e.nino === nino.id && e.fecha >= p.inicio && e.fecha <= p.fin);
    const regulares = nino.tareas.filter((t) => !esExtra(t));
    const ids = new Set(regulares.map((t) => t.id));
    const valor = valorTareaDia(nino);
    const normales = del.filter((e) => !e.extra && e.pct != null && ids.has(e.tareaId) && esHabil(e.fecha));
    const porTarea = regulares.map((t) => {
      const es = normales.filter((e) => e.tareaId === t.id);
      const exacto = es.reduce((s, e) => s + (valor * e.pct) / 100, 0);
      return { id: t.id, nombre: t.nombre, dias: es.length, pct: Math.round(sumar(es, 'pct') / p.diasHabiles), exacto };
    });
    const extras = nino.tareas.filter(esExtra).map((t) => {
      const es = del.filter((e) => e.extra && e.tareaId === t.id && e.pct != null);
      if (!es.length) return null;
      const pct = Math.max(...es.map((e) => e.pct));
      return { id: t.id, nombre: t.nombre, bono: Number(t.bono), pct, valor: redondear((Number(t.bono) * pct) / 100, 100) };
    }).filter(Boolean);
    return { periodo: p, normales, porTarea, extras, pendientes: del.filter((e) => e.pct == null) };
  }

  // Días trabajados que el administrador fue marcando en el periodo actual (para pagar por días).
  function diasMarcados(nino) {
    const p = periodo(nino);
    return (nino.diasTrabajados || []).filter((f) => f >= p.inicio && f <= p.fin && esHabil(f));
  }
  // Días hábiles (lunes a sábado) del periodo actual.
  function diasDelPeriodo(nino) {
    const p = periodo(nino);
    const dias = [];
    for (let f = p.inicio; f <= p.fin; f = sumarDias(f, 1)) if (esHabil(f)) dias.push(f);
    return dias;
  }

  // ---------- Lo que un niño puede cambiar de su propia cuenta ----------
  const hechasDe = (nino) => nino.tareas.filter((t) => t.hecha).map((t) => t.id);

  // accion: { tipo: 'tarea', tareaId, hecha }, { tipo: 'ahorro', monto } (monto null = quitar la propuesta)
  // o { tipo: 'retiro', monto, motivo } (monto null = cancelar la solicitud).
  // Devuelve false si la acción no es válida. La misma regla está en supabase/instalar.sql (ms_nino_accion).
  function accionNino(estado, ninoId, accion) {
    const nino = buscarNino(estado, ninoId);
    if (!nino || !accion) return false;
    if (accion.tipo === 'tarea') {
      const t = nino.tareas.find((x) => x.id === accion.tareaId);
      if (!t || typeof accion.hecha !== 'boolean') return false;
      t.hecha = accion.hecha;
      return true;
    }
    if (accion.tipo === 'ahorro') {
      if (accion.monto === null) { nino.ahorroPropuesto = null; return true; }
      if (!Number.isInteger(accion.monto) || accion.monto < 0 || accion.monto > nino.sueldo) return false;
      nino.ahorroPropuesto = accion.monto;
      return true;
    }
    if (accion.tipo === 'retiro') {
      if (accion.monto === null) { nino.retiroSolicitado = null; return true; }
      const motivo = accion.motivo == null ? '' : accion.motivo;
      if (!Number.isInteger(accion.monto) || accion.monto <= 0 || accion.monto > resumen(estado, ninoId).ahorrado) return false;
      if (typeof motivo !== 'string' || motivo.length > 120) return false;
      nino.retiroSolicitado = { monto: accion.monto, motivo, fecha: hoy() };
      return true;
    }
    return false;
  }

  // ---------- Totales por niño ----------
  function resumen(state, ninoId) {
    const r = { ahorrado: 0, ganado: 0, diezmado: 0, enMano: 0, intereses: 0, retirado: 0, pagos: 0 };
    for (const m of state.movimientos) {
      if (m.ninoId !== ninoId) continue;
      if (m.tipo === 'pago') {
        r.ganado += m.ganado; r.diezmado += m.diezmo; r.enMano += m.libre;
        r.ahorrado += m.ahorro; r.pagos += 1;
      } else if (m.tipo === 'saldo_inicial' || m.tipo === 'abono') {
        r.ahorrado += m.monto;
      } else if (m.tipo === 'interes') {
        r.ahorrado += m.monto; r.intereses += m.monto;
      } else if (m.tipo === 'retiro') {
        r.ahorrado -= m.monto; r.retirado += m.monto;
      }
    }
    return r;
  }

  // ---------- Datos para las gráficas ----------
  // Ahorro acumulado al final de cada día con movimientos, del más antiguo al más reciente.
  // Termina siempre en `fecha` (hoy), para que se vea hasta dónde llega.
  function serieAhorro(state, ninoId, fecha) {
    const f = fecha || hoy();
    const movs = state.movimientos.filter((m) => m.ninoId === ninoId)
      .slice().sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0));
    const serie = [];
    let saldo = 0;
    for (const m of movs) {
      saldo += efectoAhorro(m);
      const ultimo = serie[serie.length - 1];
      if (ultimo && ultimo.fecha === m.fecha) ultimo.saldo = saldo;
      else serie.push({ fecha: m.fecha, saldo });
    }
    if (serie.length && serie[serie.length - 1].fecha < f) serie.push({ fecha: f, saldo });
    return serie;
  }

  // Los tres bolsillos de lo ganado: dar (diezmo), ahorrar y gastar (lo recibido en mano).
  // Devuelve el reparto de todos los pagos y el del último; null donde no hay pagos.
  function bolsillos(state, ninoId) {
    const pagos = state.movimientos.filter((m) => m.ninoId === ninoId && m.tipo === 'pago')
      .slice().sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0));
    const reparto = (lista) => {
      const t = { ganado: 0, dar: 0, ahorrar: 0, gastar: 0 };
      for (const m of lista) { t.ganado += m.ganado; t.dar += m.diezmo; t.ahorrar += m.ahorro; t.gastar += m.libre; }
      return t.ganado > 0 ? t : null;
    };
    return { total: reparto(pagos), ultimo: reparto(pagos.slice(-1)), pagos: pagos.length };
  }

  // ---------- Logros y rachas (se calculan de los movimientos; no se guardan) ----------
  // Un pago es "completo" cuando tenía tareas normales y las cumplió todas.
  function pagoCompleto(m) {
    const normales = (m.tareas || []).filter((t) => !t.extra);
    return normales.length > 0 && normales.every((t) => t.cumplida);
  }

  function logros(state, ninoId, fecha) {
    const f = fecha || hoy();
    const nino = buscarNino(state, ninoId);
    const movs = state.movimientos.filter((m) => m.ninoId === ninoId)
      .slice().sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0));
    const pagos = movs.filter((m) => m.tipo === 'pago');
    let racha = 0;
    for (let i = pagos.length - 1; i >= 0 && pagoCompleto(pagos[i]); i--) racha += 1;
    let mejor = 0;
    let seguidos = 0;
    for (const m of pagos) { seguidos = pagoCompleto(m) ? seguidos + 1 : 0; mejor = Math.max(mejor, seguidos); }
    const maxAhorro = Math.max(0, ...serieAhorro(state, ninoId, f).map((p) => p.saldo));
    const ahorrado = resumen(state, ninoId).ahorrado;
    const retiros = movs.filter((m) => m.tipo === 'retiro');
    const desde = retiros.length ? retiros[retiros.length - 1].fecha : movs.length ? movs[0].fecha : f;
    const diasSinRetiro = Math.round((parseFecha(f) - parseFecha(desde)) / 86400000);
    const metas = (nino && nino.metas) || [];
    const sugerido = (nino && nino.ahorroSugerido) || 0;
    const medallas = [
      ['primer-pago', '💵', 'Primer sueldo', 'Recibe tu primer pago.', pagos.length >= 1],
      ['perfecta', '⭐', 'Semana perfecta', 'Cumple todas tus tareas en un pago.', pagos.some(pagoCompleto)],
      ['racha-4', '🔥', 'Racha de 4', 'Cumple todas tus tareas en 4 pagos seguidos.', mejor >= 4],
      ['racha-10', '🏆', 'Racha de 10', 'Cumple todas tus tareas en 10 pagos seguidos.', mejor >= 10],
      ['extra', '💪', 'Trabajo extra', 'Haz una tarea extra.', pagos.some((m) => (m.tareas || []).some((t) => t.extra && t.cumplida))],
      ['mas', '🐷', 'Más de lo pedido', 'Ahorra más de lo sugerido en un pago.', pagos.some((m) => m.ahorro > sugerido)],
      ['meta', '🎯', 'Primera meta', 'Junta el dinero de una de tus metas.', metas.some((m) => m.precio <= maxAhorro)],
      ['cien', '💰', '$100.000 ahorrados', 'Llega a tener $100.000 ahorrados.', maxAhorro >= 100000],
      ['quinientos', '💎', '$500.000 ahorrados', 'Llega a tener $500.000 ahorrados.', maxAhorro >= 500000],
      ['paciencia', '🌱', 'Paciencia', 'Pasa 3 meses sin retirar de tu ahorro.', ahorrado > 0 && diasSinRetiro >= 90],
      ['fiel', '🙏', 'Fiel en lo poco', 'Diezma en 10 pagos.', pagos.filter((m) => m.diezmo > 0).length >= 10],
    ].map(([id, icono, nombre, como, ganada]) => ({ id, icono, nombre, como, ganada: Boolean(ganada) }));
    return { racha, mejor, medallas, ganadas: medallas.filter((m) => m.ganada).length };
  }

  // ---------- Día de pago ----------
  // Niños a los que les toca pago a más tardar el próximo sábado (o el de hoy), incluidos los atrasados.
  function pagosDeLaSemana(state, fecha) {
    const sabado = proximoSabado(fecha || hoy());
    return { sabado, ninos: state.ninos.filter((n) => n.proximoPago && n.proximoPago <= sabado) };
  }

  // Billetes y monedas colombianos para armar un monto: [[valor, cantidad], ...].
  const DENOMINACIONES = [100000, 50000, 20000, 10000, 5000, 2000, 1000, 500, 200, 100, 50];
  function billetes(monto) {
    let resto = Math.round(monto);
    const lista = [];
    for (const d of DENOMINACIONES) {
      const n = Math.floor(resto / d);
      if (n > 0) { lista.push([d, n]); resto -= n * d; }
    }
    return lista;
  }

  // Recordatorio semanal en formato de calendario (.ics): cada sábado a la hora dada, hora de Colombia.
  function recordatorioIcs(fecha, hora, url) {
    const sabado = proximoSabado(fecha || hoy()).replace(/-/g, '');
    const hh = String(hora).padStart(2, '0');
    return [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Mi Sueldo//ES', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
      'BEGIN:VTIMEZONE', 'TZID:America/Bogota', 'BEGIN:STANDARD', 'DTSTART:19700101T000000',
      'TZOFFSETFROM:-0500', 'TZOFFSETTO:-0500', 'TZNAME:-05', 'END:STANDARD', 'END:VTIMEZONE',
      'BEGIN:VEVENT', `UID:mi-sueldo-sabado@${sabado}`, `DTSTAMP:${sabado}T120000Z`,
      `DTSTART;TZID=America/Bogota:${sabado}T${hh}0000`, `DTEND;TZID=America/Bogota:${sabado}T${hh}3000`,
      'RRULE:FREQ=WEEKLY;BYDAY=SA', 'SUMMARY:Pagar sueldos (Mi Sueldo)',
      `DESCRIPTION:Abre la app para ver cuánto efectivo tener listo: ${url || ''}`,
      url ? `URL:${url}` : '',
      'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Hoy es día de pago', 'TRIGGER:PT0M', 'END:VALARM',
      'END:VEVENT', 'END:VCALENDAR',
    ].filter(Boolean).join('\r\n');
  }

  // ---------- Resumen del mes ----------
  // Meses (AAAA-MM) desde el primer movimiento del niño hasta el de `fecha`, del más reciente al más antiguo.
  function mesesDe(state, ninoId, fecha) {
    const actual = (fecha || hoy()).slice(0, 7);
    const fechas = state.movimientos.filter((m) => m.ninoId === ninoId).map((m) => m.fecha.slice(0, 7));
    let mes = fechas.length ? fechas.reduce((a, b) => (a < b ? a : b)) : actual;
    const lista = [];
    while (mes <= actual) {
      lista.unshift(mes);
      const [y, m] = mes.split('-').map(Number);
      mes = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
    }
    return lista;
  }
  const nombreMes = (mes) => {
    const [y, m] = mes.split('-').map(Number);
    return new Date(y, m - 1, 1).toLocaleDateString('es-CO', { month: 'long', year: 'numeric' });
  };

  function resumenMes(state, ninoId, mes) {
    const movs = state.movimientos.filter((m) => m.ninoId === ninoId);
    const antes = movs.filter((m) => m.fecha.slice(0, 7) < mes);
    const del = movs.filter((m) => m.fecha.slice(0, 7) === mes);
    const saldo = (lista) => lista.reduce((s, m) => s + efectoAhorro(m), 0);
    const pagos = del.filter((m) => m.tipo === 'pago');
    const normales = pagos.flatMap((m) => (m.tareas || []).filter((t) => !t.extra));
    const inicio = saldo(antes);
    return {
      mes, pagos: pagos.length, pagosCompletos: pagos.filter(pagoCompleto).length,
      ganado: sumar(pagos, 'ganado'), diezmo: sumar(pagos, 'diezmo'), ahorro: sumar(pagos, 'ahorro'),
      gastar: sumar(pagos, 'libre'), extras: sumar(pagos, 'porExtras'), bonos: sumar(pagos, 'bonos'),
      multas: sumar(pagos, 'multas'),
      tareasHechas: normales.filter((t) => t.cumplida).length, tareasTotal: normales.length,
      intereses: sumar(del.filter((m) => m.tipo === 'interes'), 'monto'),
      retiros: sumar(del.filter((m) => m.tipo === 'retiro'), 'monto'),
      otros: sumar(del.filter((m) => m.tipo === 'abono' || m.tipo === 'saldo_inicial'), 'monto'),
      saldoInicio: inicio, saldoFin: inicio + saldo(del),
    };
  }

  function textoResumenMes(state, ninoId, mes) {
    const n = buscarNino(state, ninoId);
    const r = resumenMes(state, ninoId, mes);
    const l = [`*Resumen de ${nombreMes(mes)} · ${n ? n.nombre : ''}*`, ''];
    if (!r.pagos && !r.intereses && !r.retiros && !r.otros) {
      l.push('Este mes no hubo movimientos.');
    } else {
      if (r.pagos) {
        l.push(`💵 Ganó ${dinero(r.ganado)} en ${r.pagos} ${r.pagos === 1 ? 'pago' : 'pagos'}`);
        const extra = [r.extras ? `tareas extra ${dinero(r.extras)}` : '', r.bonos ? `bonos ${dinero(r.bonos)}` : '',
          r.multas ? `multas −${dinero(r.multas)}` : ''].filter(Boolean);
        if (extra.length) l.push(`   (incluye ${extra.join(' · ')})`);
        if (r.tareasTotal) {
          l.push(`✅ Tareas: ${r.tareasHechas} de ${r.tareasTotal} cumplidas${r.pagosCompletos ? ` · ${r.pagosCompletos} ${r.pagosCompletos === 1 ? 'pago perfecto' : 'pagos perfectos'}` : ''}`);
        }
        l.push(`🙏 Diezmo para la iglesia: ${dinero(r.diezmo)}`);
        l.push(`🐷 Ahorró: ${dinero(r.ahorro)}`);
        l.push(`🛍️ Para gastar: ${dinero(r.gastar)}`);
      }
      if (r.intereses) l.push(`📈 Intereses ganados: ${dinero(r.intereses)}`);
      if (r.otros) l.push(`🎁 Otros ingresos al ahorro: ${dinero(r.otros)}`);
      if (r.retiros) l.push(`↩️ Retiró del ahorro: ${dinero(r.retiros)}`);
    }
    const cambio = r.saldoFin - r.saldoInicio;
    l.push('', `Ahorro: ${dinero(r.saldoInicio)} → ${dinero(r.saldoFin)} (${cambio >= 0 ? '+' : '−'}${dinero(Math.abs(cambio))})`);
    return l.join('\n');
  }

  // ---------- Operaciones (modifican el estado y devuelven el movimiento) ----------
  function registrarPago(state, ninoId, { fecha, cumplidasIds, ahorro, nota, evid, ajustePago }) {
    const nino = buscarNino(state, ninoId);
    const c = calcularPago(nino, cumplidasIds || [], ahorro, evid, ajustePago);
    const finPeriodo = periodo(nino).fin;
    const mov = {
      id: uid(), ninoId, fecha: fecha || hoy(), tipo: 'pago', nota: nota || '',
      sueldoBase: c.sueldoBase, ganado: c.ganado, diezmo: c.diezmo, ahorro: c.ahorro, libre: c.libre,
      base: c.base, porExtras: c.porExtras, bonos: c.bonos, multas: c.multas,
      ajustes: (nino.ajustes || []).map((a) => ({ tipo: a.tipo, monto: a.monto, motivo: a.motivo })),
      tareas: c.conFotos
        // Con fotos: el promedio de cada tarea en el periodo (un día sin foto cuenta 0%).
        ? c.porTarea.map((t) => ({ nombre: t.nombre, pct: t.pct, dias: t.dias, cumplida: t.pct >= 80 }))
          .concat(c.extrasDetalle.map((x) => ({ nombre: x.nombre, extra: x.bono, pct: x.pct, cumplida: x.pct >= 50 })))
        : nino.tareas.map((t) => Object.assign(
          { nombre: t.nombre, cumplida: (cumplidasIds || []).includes(t.id) }, esExtra(t) ? { extra: Number(t.bono) } : {})),
    };
    state.movimientos.push(mov);
    // Empieza un periodo nuevo: tareas sin marcar, sin ahorro propuesto y sin bonos ni multas pendientes.
    // Las tareas extra que ya se pagaron desaparecen; las que no se hicieron siguen disponibles.
    const extrasPagadas = c.conFotos ? c.extrasDetalle.map((x) => x.id) : (cumplidasIds || []);
    nino.tareas = nino.tareas.filter((t) => !(esExtra(t) && extrasPagadas.includes(t.id)));
    for (const t of nino.tareas) t.hecha = false;
    nino.ahorroPropuesto = null;
    nino.ajustes = [];
    if (c.porDias) mov.porDias = c.porDias;
    if (c.manual) mov.manual = true;
    // Pagado por días o a mano: el detalle por tarea no aplica (solo se dejan las extras).
    if (c.porDias || c.manual) mov.tareas = mov.tareas.filter((t) => t.extra);
    // Los días trabajados marcados de este periodo ya quedaron pagados.
    nino.diasTrabajados = (nino.diasTrabajados || []).filter((f) => f > finPeriodo);
    // El siguiente pago queda para la próxima fecha que todavía no ha pasado.
    let prox = nino.proximoPago || mov.fecha;
    while (prox <= mov.fecha) prox = sumarDias(prox, diasFrecuencia(nino));
    nino.proximoPago = prox;
    return mov;
  }

  function registrarRetiro(state, ninoId, { fecha, monto, nota }) {
    const saldo = resumen(state, ninoId).ahorrado;
    if (!(monto > 0)) throw new Error('Escribe un monto mayor que cero.');
    if (monto > saldo) throw new Error('No puede retirar más de lo que tiene ahorrado.');
    const mov = { id: uid(), ninoId, fecha: fecha || hoy(), tipo: 'retiro', monto, nota: nota || '' };
    state.movimientos.push(mov);
    return mov;
  }

  // El administrador responde la solicitud de retiro de un niño. Si aprueba, queda el retiro registrado.
  function resolverRetiro(state, ninoId, aprobar, nota) {
    const nino = buscarNino(state, ninoId);
    const s = nino && nino.retiroSolicitado;
    if (!s) throw new Error('No hay una solicitud de retiro pendiente.');
    if (aprobar) registrarRetiro(state, ninoId, { monto: s.monto, nota: s.motivo });
    nino.retiroRespuesta = {
      estado: aprobar ? 'aprobado' : 'rechazado', monto: s.monto, motivo: s.motivo, nota: nota || '', fecha: hoy(),
    };
    nino.retiroSolicitado = null;
  }

  // ---------- Simulador de ahorro (aproximado: interés una vez al mes sobre lo que haya) ----------
  const SEMANAS_MES = 52 / 12;
  function recorrerAhorro({ saldo, aporte, periodoSemanas, tasaMensual }, semanas, parar) {
    const r = { total: saldo, aportado: 0, intereses: 0, pagos: 0, semanas: 0 };
    let proximoInteres = SEMANAS_MES;
    for (let w = 1; w <= semanas; w++) {
      if (w % periodoSemanas === 0) { r.total += aporte; r.aportado += aporte; r.pagos += 1; }
      if (w >= proximoInteres) {
        const i = (r.total * tasaMensual) / 100;
        r.total += i; r.intereses += i; proximoInteres += SEMANAS_MES;
      }
      r.semanas = w;
      if (parar && parar(r)) return r;
    }
    return parar ? null : r;
  }
  // Cuánto habría después de `meses`.
  function simularAhorro(datos, meses) {
    const r = recorrerAhorro(datos, Math.round(meses * SEMANAS_MES));
    const intereses = redondear(r.intereses, 100); // cifras redondas: es una estimación
    return { total: datos.saldo + r.aportado + intereses, aportado: r.aportado, intereses, pagos: r.pagos };
  }
  // En cuántas semanas se llega a `precio` (0 si ya alcanza; null si no se llega en 10 años).
  function semanasParaMeta(datos, precio) {
    if (datos.saldo >= precio) return 0;
    const r = recorrerAhorro(datos, 520, (x) => x.total >= precio);
    return r ? r.semanas : null;
  }

  // WhatsApp de Colombia: 10 números que empiezan por 3. Devuelve el número limpio o null.
  function telefonoValido(texto) {
    const t = String(texto || '').replace(/[\s\-().]/g, '').replace(/^\+?57/, '');
    return /^3\d{9}$/.test(t) ? t : null;
  }

  // Corrige un pago, retiro o abono ya registrado. Valida todo antes de cambiar nada.
  // Pago: fecha, ganado (el diezmo se recalcula al 10%), ahorro y nota. Retiro/abono: fecha, monto y nota.
  const EDITABLES = ['pago', 'retiro', 'abono'];
  function editarMovimiento(state, id, cambios) {
    const m = state.movimientos.find((x) => x.id === id);
    if (!m) throw new Error('Ese movimiento ya no existe.');
    if (!EDITABLES.includes(m.tipo)) throw new Error('Este movimiento no se puede editar.');
    const vacio = (v) => v == null || v === '';
    const fecha = vacio(cambios.fecha) ? m.fecha : String(cambios.fecha);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) throw new Error('La fecha no es válida.');
    const nota = vacio(cambios.nota) ? '' : String(cambios.nota).trim().slice(0, 120);
    const saldo = resumen(state, m.ninoId).ahorrado;
    if (m.tipo === 'pago') {
      const ganado = vacio(cambios.ganado) ? m.ganado : Math.round(Number(cambios.ganado));
      if (!(ganado >= 0)) throw new Error('Lo ganado no puede ser negativo.');
      const diezmo = ganado === m.ganado ? m.diezmo : redondear(ganado * DIEZMO, 100);
      const ahorro = vacio(cambios.ahorro) ? m.ahorro : Math.round(Number(cambios.ahorro));
      if (!(ahorro >= 0)) throw new Error('El ahorro no puede ser negativo.');
      if (ahorro > ganado - diezmo) throw new Error(`Lo máximo que puede ahorrar es ${dinero(ganado - diezmo)}.`);
      if (saldo - m.ahorro + ahorro < 0) throw new Error('Con ese ahorro su saldo quedaría negativo, porque ya retiró parte.');
      if (ganado !== m.ganado) m.manual = true;   // ya no cuadra con el desglose de tareas
      Object.assign(m, { ganado, diezmo, ahorro, libre: ganado - diezmo - ahorro });
    } else {
      const monto = vacio(cambios.monto) ? m.monto : Math.round(Number(cambios.monto));
      if (!(monto > 0)) throw new Error('Escribe un monto mayor que cero.');
      const efecto = m.tipo === 'retiro' ? -1 : 1;
      if (saldo - efecto * m.monto + efecto * monto < 0) {
        throw new Error(m.tipo === 'retiro' ? 'No puede retirar más de lo que tiene ahorrado.' : 'Con ese monto su saldo quedaría negativo.');
      }
      m.monto = monto;
    }
    m.fecha = fecha; m.nota = nota; m.editado = hoy();
    return m;
  }

  function registrarAbono(state, ninoId, { fecha, monto, nota }) {
    if (!(monto > 0)) throw new Error('Escribe un monto mayor que cero.');
    const mov = { id: uid(), ninoId, fecha: fecha || hoy(), tipo: 'abono', monto, nota: nota || '' };
    state.movimientos.push(mov);
    return mov;
  }

  const mesDe = (fecha) => fecha.slice(0, 7);
  const interesYaAplicado = (state, ninoId, fecha) =>
    state.movimientos.some((m) => m.ninoId === ninoId && m.tipo === 'interes' && mesDe(m.fecha) === mesDe(fecha));

  // Paga el interés del mes sobre lo ahorrado. Una sola vez por niño y por mes.
  function aplicarInteres(state, fecha) {
    const f = fecha || hoy();
    const tasa = Number(state.config.interesMensual) || 0;
    const aplicados = [];
    if (!state.config.interesActivo || tasa <= 0) return aplicados;
    for (const n of state.ninos) {
      if (interesYaAplicado(state, n.id, f)) continue;
      const saldo = resumen(state, n.id).ahorrado;
      const monto = redondear((saldo * tasa) / 100, 50);
      if (monto <= 0) continue;
      const mov = {
        id: uid(), ninoId: n.id, fecha: f, tipo: 'interes', monto, tasa, base: saldo,
        nota: `Interés del ${tasa}% sobre ${dinero(saldo)}`,
      };
      state.movimientos.push(mov);
      aplicados.push(mov);
    }
    return aplicados;
  }

  function eliminarMovimiento(state, id) {
    state.movimientos = state.movimientos.filter((m) => m.id !== id);
  }

  // ---------- Textos ----------
  const dinero = (n) => '$' + Math.round(n || 0).toLocaleString('es-CO');
  const fechaLarga = (s) =>
    parseFecha(s).toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const fechaCorta = (s) =>
    parseFecha(s).toLocaleDateString('es-CO', { weekday: 'short', day: 'numeric', month: 'short' });

  const NOMBRES_TIPO = {
    pago: 'Pago de sueldo', retiro: 'Retiro de ahorro', abono: 'Abono extra al ahorro',
    interes: 'Interés ganado', saldo_inicial: 'Ahorro inicial',
  };
  const nombreTipo = (m) => NOMBRES_TIPO[m.tipo] || m.tipo;
  // Cuánto cambia el ahorro con este movimiento.
  const efectoAhorro = (m) => (m.tipo === 'pago' ? m.ahorro : m.tipo === 'retiro' ? -m.monto : m.monto);

  function textoComprobante(state, mov) {
    const nino = buscarNino(state, mov.ninoId);
    const saldo = resumen(state, mov.ninoId).ahorrado;
    const l = [`*Comprobante de pago · ${nino ? nino.nombre : ''}*`, fechaLarga(mov.fecha), ''];
    if (mov.tareas && mov.tareas.length) {
      l.push('Tareas:');
      for (const t of mov.tareas) l.push(`${t.pct != null ? `${t.pct}% ·` : t.cumplida ? '✅' : '❌'} ${t.nombre}${t.extra ? ` (extra ${dinero(t.extra)})` : ''}`);
      l.push('');
    }
    const ajustes = mov.ajustes || [];
    if (!mov.manual && (mov.porExtras || ajustes.length || mov.porDias)) {
      l.push(mov.porDias
        ? `Sueldo por días (${mov.porDias.dias} de ${mov.porDias.total}): ${dinero(mov.base)}`
        : `Sueldo por tareas: ${dinero(mov.base)}`);
      if (mov.porExtras) l.push(`Tareas extra: +${dinero(mov.porExtras)}`);
      for (const a of ajustes) l.push(`${a.tipo === 'bono' ? 'Bono' : 'Multa'}: ${a.tipo === 'bono' ? '+' : '−'}${dinero(a.monto)}${a.motivo ? ` (${a.motivo})` : ''}`);
      if (mov.multas < sumar(ajustes.filter((a) => a.tipo === 'multa'), 'monto')) l.push(`(se descontaron solo ${dinero(mov.multas)} de multas: el pago no baja de cero)`);
    }
    l.push(`Ganado: ${dinero(mov.ganado)}`);
    if (mov.manual) l.push('(corregido a mano)');
    else if (!ajustes.length && !mov.porExtras && mov.ganado !== mov.sueldoBase) l.push(`(sueldo completo: ${dinero(mov.sueldoBase)})`);
    l.push(`Ahorro (queda guardado): ${dinero(mov.ahorro)}`);
    l.push(`Recibes en mano: ${dinero(mov.diezmo + mov.libre)}`);
    l.push(`  · Diezmo (10%), para llevar a la iglesia: ${dinero(mov.diezmo)}`);
    l.push(`  · Para gastar: ${dinero(mov.libre)}`);
    l.push('', `Total ahorrado hoy: ${dinero(saldo)}`);
    if (mov.nota) l.push('', mov.nota);
    return l.join('\n');
  }

  root.Logic = {
    DIEZMO, hoy, sumarDias, proximoSabado, uid, diasFrecuencia, estadoInicial, agregarNino, buscarNino,
    movimientosDe, calcularPago, esExtra, logros, hechasDe, esHabil, periodo, valorTareaDia, valorEvidencia,
    dineroDelDia, fotosDelPeriodo, diasMarcados, diasDelPeriodo, pagosDeLaSemana, billetes, recordatorioIcs,
    mesesDe, nombreMes, resumenMes, textoResumenMes, accionNino, resumen, registrarPago, registrarRetiro, registrarAbono, editarMovimiento, telefonoValido,
    resolverRetiro, simularAhorro, semanasParaMeta, serieAhorro, bolsillos,
    aplicarInteres, interesYaAplicado, eliminarMovimiento, dinero, fechaLarga, fechaCorta,
    nombreTipo, efectoAhorro, textoComprobante,
  };
})(typeof window !== 'undefined' ? window : globalThis);
