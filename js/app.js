// Pantallas de "Mi Sueldo". Dónde se guardan los datos lo decide js/store.js.
(function () {
  'use strict';

  const L = window.Logic;
  const $app = document.getElementById('app');
  const $modal = document.getElementById('modal');

  // ---------- Datos ----------
  const S = window.Store;
  let state = null;   // los datos de quien entró (el administrador los ve todos; un niño, solo los suyos)
  let conPin = [];    // ids de los niños que ya tienen PIN (solo lo sabe el administrador)
  const ui = {
    cargando: true, fallo: false, portada: null, sesion: null,
    pantalla: 'inicio', ninoId: null, tab: 'movimientos', perfil: null, error: '', sim: {},
    debePin: false,     // el administrador entró con un PIN corto: solo puede cambiarlo
    pinAnterior: '',    // ese PIN corto, en memoria, para poder cambiarlo
    tieneCodigo: true,  // si ya existe el código de familia
  };
  let alConfirmar = null;
  let evid = [];        // fotos de tareas (sin la imagen) de los últimos 60 días
  const fotos = {};     // imágenes ya descargadas, por id
  let camara = null;    // cámara abierta
  let fotoTomada = null;
  const calc = (n, ahorro) => L.calcularPago(n, [], ahorro, evid);

  function cargarEvid() {
    if (!ui.sesion || ui.debePin) return Promise.resolve();
    return S.evidencias(L.sumarDias(L.hoy(), -60)).then((r) => {
      if (r.ok) { evid = r.lista; if (!$modal.innerHTML || !$modal.querySelector('video')) render(); }
    }).catch(() => {});
  }

  function guardar() {
    S.guardar(state).catch((e) => {
      if (e.message === 'version') {
        aviso('Los datos cambiaron desde otro dispositivo. Ya se actualizaron: repite tu último cambio.');
        arrancar();
      } else if (e.message === 'sesion') {
        aviso('Tu sesión venció. Vuelve a entrar.');
        acciones.salir();
      } else {
        aviso('No se pudo guardar. Revisa tu conexión a internet.');
      }
    });
  }

  function aplicarEntrada(r) {
    ui.sesion = { rol: r.rol, id: r.id };
    ui.debePin = Boolean(r.debePin);
    if (!ui.debePin) ui.pinAnterior = '';
    state = r.estado || null;
    conPin = r.conPin || [];
    if (r.rol === 'admin' && !r.debePin) ui.tieneCodigo = Boolean(r.tieneCodigo);
    tocar();
    cargarEvid();
  }

  // El administrador sale solo tras 10 minutos sin tocar la app.
  const MINUTOS_INACTIVO = 10;
  let ultimoToque = Date.now();
  function tocar() { ultimoToque = Date.now(); }
  function revisarInactividad() {
    if (ui.sesion && ui.sesion.rol === 'admin' && Date.now() - ultimoToque > MINUTOS_INACTIVO * 60000) {
      acciones.salir();
      aviso('Saliste por inactividad. Vuelve a entrar con tu PIN.');
    }
  }
  ['pointerdown', 'keydown'].forEach((e) => document.addEventListener(e, tocar, true));
  setInterval(revisarInactividad, 30000);

  // Un niño cambia algo de su cuenta. La pantalla ya muestra el cambio; al responder el servidor se
  // toma su versión (solo cuando no quedan envíos en camino, para no pisar toques más recientes).
  let enviosNino = 0;
  function enviarAccionNino(accion) {
    enviosNino += 1;
    S.accion(accion).then((r) => {
      enviosNino -= 1;
      if (enviosNino === 0) { aplicarEntrada(r); if (!$modal.innerHTML) render(); }
    }, (e) => {
      enviosNino -= 1;
      if (e.message === 'sesion') { aviso('Tu sesión venció. Vuelve a entrar.'); acciones.salir(); return; }
      aviso('No se pudo guardar. Revisa tu conexión a internet.');
      if (enviosNino === 0) arrancar();
    });
  }

  // Botón "Instalar" (el navegador avisa cuando la app se puede instalar).
  let instalar = null;
  window.addEventListener('beforeinstallprompt', (ev) => {
    ev.preventDefault();
    instalar = ev;
    if (!ui.cargando && !ui.sesion && !ui.perfil) render();
  });

  // Carga la portada (quiénes pueden entrar) y retoma la sesión abierta, si la hay.
  function arrancar() {
    ui.cargando = true; ui.fallo = false;
    render();
    return S.perfiles()
      .then((p) => { ui.portada = p; return p.configurada && !p.requiereCodigo ? S.reanudar() : null; })
      .then((r) => { if (r && r.ok) aplicarEntrada(r); else { ui.sesion = null; state = null; } })
      .catch(() => { ui.fallo = true; })
      .then(() => { ui.cargando = false; render(); });
  }

  // ---------- Utilidades ----------
  const esc = (s) =>
    String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = L.dinero;
  const esAdmin = () => Boolean(ui.sesion && ui.sesion.rol === 'admin');
  const avatar = (n, grande) =>
    `<span class="avatar${grande ? ' grande' : ''}" style="background:${esc(n.color)}">${esc(n.nombre.charAt(0))}</span>`;
  const pinValido = (p) => /^\d{4,6}$/.test(p);        // PIN de un niño
  const pinAdminValido = (p) => /^\d{6}$/.test(p);     // PIN del administrador
  const codigoValido = (c) => /^[a-z0-9]{6,20}$/i.test(c);
  const esperar = (r) => `Demasiados intentos. Espera ${r.minutos || 15} ${r.minutos === 1 ? 'minuto' : 'minutos'}.`;
  const nombreMes = (f) => new Date(f + 'T00:00').toLocaleDateString('es-CO', { month: 'long' });

  function aviso(texto) {
    const t = document.createElement('div');
    t.className = 'aviso';
    t.textContent = texto;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 2600);
  }

  // ---------- Entrada ----------
  function vistaCrearPin() {
    return `
    <main class="centro">
      <h1 class="marca">Mi Sueldo</h1>
      <p class="suave">Primero crea tu PIN de administrador. Con él entras tú; cada niño tendrá el suyo.</p>
      <form data-form="crear-pin" class="tarjeta formulario">
        <label>PIN (6 números)
          <input name="pin" type="password" inputmode="numeric" maxlength="6" autocomplete="new-password" required></label>
        <label>Repite el PIN
          <input name="pin2" type="password" inputmode="numeric" maxlength="6" autocomplete="new-password" required></label>
        ${ui.error ? `<p class="error">${esc(ui.error)}</p>` : ''}
        <button class="btn primario">Crear PIN</button>
      </form>
    </main>`;
  }

  // Dispositivo nuevo: pide el código de familia antes de mostrar a nadie.
  function vistaCodigo() {
    return `
    <main class="centro">
      <h1 class="marca">Mi Sueldo</h1>
      <p class="suave">Este dispositivo es nuevo. Escribe el código de familia para continuar; solo se pide una vez.</p>
      <form data-form="codigo" class="tarjeta formulario">
        <label>Código de familia
          <input name="codigo" maxlength="20" autocomplete="off" autocapitalize="none" spellcheck="false" autofocus required></label>
        ${ui.error ? `<p class="error">${esc(ui.error)}</p>` : ''}
        <button class="btn primario">Continuar</button>
      </form>
    </main>`;
  }

  // El administrador entró con un PIN de menos de 6 números: debe cambiarlo antes de seguir.
  function vistaPinNuevo() {
    return `
    <main class="centro">
      <h1 class="marca">PIN más seguro</h1>
      <p class="suave">Tu PIN de administrador ahora debe tener 6 números. Elige uno nuevo para continuar.</p>
      <form data-form="pin-nuevo" class="tarjeta formulario">
        <label>PIN nuevo (6 números)
          <input name="pin" type="password" inputmode="numeric" maxlength="6" autocomplete="new-password" autofocus required></label>
        <label>Repite el PIN nuevo
          <input name="pin2" type="password" inputmode="numeric" maxlength="6" autocomplete="new-password" required></label>
        ${ui.error ? `<p class="error">${esc(ui.error)}</p>` : ''}
        <button class="btn primario">Cambiar PIN</button>
      </form>
      <button class="btn plano" data-a="salir">Salir</button>
    </main>`;
  }

  // El administrador define el código de familia (obligatorio la primera vez).
  function vistaCrearCodigo() {
    return `
    <main class="centro">
      <h1 class="marca">Código de familia</h1>
      <p class="suave">Crea un código que solo conozca la familia. Cada celular o computador nuevo lo pedirá una vez; sin él nadie ve los nombres ni puede probar un PIN.</p>
      <form data-form="crear-codigo" class="tarjeta formulario">
        <label>Código (6 a 20 letras o números)
          <input name="codigo" maxlength="20" autocomplete="off" autocapitalize="none" spellcheck="false" autofocus required></label>
        ${ui.error ? `<p class="error">${esc(ui.error)}</p>` : ''}
        <button class="btn primario">Guardar código</button>
      </form>
      <p class="suave">Anótalo: lo vas a compartir con los niños para sus celulares.</p>
      <button class="btn plano" data-a="salir">Salir</button>
    </main>`;
  }

  function vistaPerfiles() {
    return `
    <main class="centro">
      <h1 class="marca">Mi Sueldo</h1>
      <p class="suave">¿Quién eres?</p>
      <div class="perfiles">
        ${ui.portada.perfiles.map((n) => `
          <button class="perfil" data-a="perfil" data-id="${n.id}">${avatar(n, true)}<span>${esc(n.nombre)}</span></button>`).join('')}
        <button class="perfil" data-a="perfil" data-id="admin">
          <span class="avatar grande admin">${esc(ui.portada.adminNombre.charAt(0))}</span><span>${esc(ui.portada.adminNombre)}</span>
        </button>
      </div>
      ${instalar ? '<button class="btn" data-a="instalar">Instalar en este dispositivo</button>' : ''}
    </main>`;
  }

  function vistaPin() {
    const admin = ui.portada.adminNombre;
    const nino = ui.perfil === 'admin' ? null : ui.portada.perfiles.find((n) => n.id === ui.perfil);
    const nombre = nino ? nino.nombre : admin;
    const sinPin = nino && !nino.tienePin;
    return `
    <main class="centro">
      <h1 class="marca">Hola, ${esc(nombre)}</h1>
      ${sinPin
        ? `<p class="suave">${esc(admin)} todavía no te ha creado un PIN. Pídele que te lo cree.</p>`
        : `<form data-form="entrar" class="tarjeta formulario">
            <label>Escribe tu PIN
              <input name="pin" type="password" inputmode="numeric" maxlength="6" autocomplete="off" autofocus required></label>
            ${ui.error ? `<p class="error">${esc(ui.error)}</p>` : ''}
            <button class="btn primario">Entrar</button>
          </form>`}
      <button class="btn plano" data-a="volver-perfiles">← Volver</button>
    </main>`;
  }

  // ---------- Administrador: inicio ----------
  function vistaInicio() {
    const f = L.hoy();
    const total = state.ninos.reduce((s, n) => s + L.resumen(state, n.id).ahorrado, 0);
    const pendientes = state.ninos.filter(
      (n) => L.resumen(state, n.id).ahorrado > 0 && !L.interesYaAplicado(state, n.id, f));
    const c = state.config;
    return `
    <header class="barra">
      <div><h1 class="marca chica">Mi Sueldo</h1><p class="suave">Hola, ${esc(c.adminNombre)}</p></div>
      <div class="fila"><button class="btn plano" data-a="ajustes">Ajustes</button><button class="btn plano" data-a="salir">Salir</button></div>
    </header>
    <main>
      ${bloqueRevisar()}
      ${bloqueDiaDePago()}
      <section class="tarjeta total">
        <p class="suave">Dinero que les tienes guardado</p>
        <p class="cifra">${$(total)}</p>
      </section>
      ${state.ninos.length ? '' : '<p class="suave">Todavía no hay niños. Agrégalos en Ajustes.</p>'}
      ${state.ninos.map((n) => {
        const r = L.resumen(state, n.id);
        const vencido = n.proximoPago && n.proximoPago <= f;
        return `
        <section class="tarjeta nino" style="--color:${esc(n.color)}">
          <div class="fila entre">
            <div class="fila">${avatar(n)}<div><h2>${esc(n.nombre)}</h2>
              <p class="suave">${$(n.sueldo)} ${n.frecuencia === 'semanal' ? 'cada semana' : 'cada 4 semanas'}</p></div></div>
            <div class="derecha"><p class="suave">Ahorrado</p><p class="cifra media">${$(r.ahorrado)}</p></div>
          </div>
          <p class="proximo${vencido ? ' vencido' : ''}">${vencido ? 'Pago pendiente desde' : 'Próximo pago:'} ${esc(L.fechaCorta(n.proximoPago))}</p>
          ${resumenSemana(n)}
          ${n.retiroSolicitado ? `
          <div class="solicitud">
            <p><strong>Pide retirar ${$(n.retiroSolicitado.monto)}</strong>${n.retiroSolicitado.motivo ? `: ${esc(n.retiroSolicitado.motivo)}` : ''}</p>
            <div class="fila">
              <button class="btn primario" data-a="aprobar-retiro" data-id="${n.id}">Aprobar</button>
              <button class="btn" data-a="rechazar-retiro" data-id="${n.id}">Rechazar</button>
            </div>
          </div>` : ''}
          <div class="fila">
            <button class="btn primario" data-a="pagar" data-id="${n.id}">Pagar</button>
            <button class="btn" data-a="ver-nino" data-id="${n.id}">Ver cuenta</button>
            <button class="btn${conPin.includes(n.id) ? ' plano' : ' falta'}" data-a="pin" data-id="${n.id}">${conPin.includes(n.id) ? 'Cambiar PIN' : 'Crear su PIN'}</button>
          </div>
          ${conPin.includes(n.id) ? '' : `<p class="suave">${esc(n.nombre)} no puede entrar hasta que le crees un PIN.</p>`}
        </section>`;
      }).join('')}
      ${c.interesActivo ? `
      <section class="tarjeta">
        <h2>Interés del mes (${esc(c.interesMensual)}%)</h2>
        ${pendientes.length
          ? `<p class="suave">Falta pagar el interés de ${esc(nombreMes(f))} a: ${pendientes.map((n) => esc(n.nombre)).join(', ')}.</p>
             <button class="btn" data-a="interes">Pagar interés de ${esc(nombreMes(f))}</button>`
          : `<p class="suave">No hay interés pendiente por pagar en ${esc(nombreMes(f))}.</p>`}
      </section>` : ''}
    </main>`;
  }

  // ---------- Fotos de las tareas ----------
  const horaDe = (iso) => new Date(iso).toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit' });
  function fotosDeHoy(n, normales) {
    const hoy = L.hoy();
    if (!L.esHabil(hoy)) return 'Domingo: sin tareas diarias';
    const hoyFotos = evid.filter((e) => e.nino === n.id && e.fecha === hoy && !e.extra).length;
    return `Fotos de hoy: ${hoyFotos} de ${normales.length}`;
  }

  // Aviso en el inicio del administrador: fotos que esperan calificación.
  function bloqueRevisar() {
    const pend = evid.filter((e) => e.pct == null);
    const hayTareas = state.ninos.some((n) => n.tareas.length);
    if (!pend.length) {
      if (!hayTareas) return '';
      return `<p class="suave centrado">📷 No hay fotos por revisar.${evid.length ? ' <button class="enlace" data-a="revisar">Ver las calificadas</button>' : ''}</p>`;
    }
    return `
      <section class="tarjeta revisar-aviso">
        <div class="fila entre"><strong>📷 ${pend.length} ${pend.length === 1 ? 'foto por revisar' : 'fotos por revisar'}</strong>
          <button class="btn primario" data-a="revisar">Revisar</button></div>
      </section>`;
  }

  // Pantalla de revisión: cada foto con sus criterios, el porcentaje y cuánto dinero representa.
  function tarjetaEvidencia(e) {
    const n = L.buscarNino(state, e.nino);
    if (!n) return '';
    const t = n.tareas.find((x) => x.id === e.tareaId);
    const criterios = (t && t.criterios) || [];
    const marcados = e.criterios || (e.pct == null ? criterios : []);
    const pct = e.pct != null ? e.pct : 100;
    const maximo = e.extra ? Number(t ? t.bono : 0) : L.valorTareaDia(n);
    return `
      <form data-form="calificar" data-id="${e.id}" class="tarjeta evidencia${e.pct != null ? ' calificada' : ''}" style="--color:${esc(n.color)}">
        <div class="fila entre">
          <div class="fila">${avatar(n)}<div><strong>${esc(n.nombre)}</strong>
            <p class="suave">${esc(e.tarea)}${e.extra ? ' <span class="extra">extra</span>' : ''}</p></div></div>
          <p class="suave derecha">${esc(L.fechaCorta(e.fecha))}<br>${esc(horaDe(e.enviada))}</p>
        </div>
        ${e.conFoto ? `<img class="foto" data-foto="${e.id}" alt="Foto de ${esc(e.tarea)} de ${esc(n.nombre)}">`
          : '<p class="suave">La foto ya se borró (se guardan 14 días).</p>'}
        ${criterios.length ? `
        <fieldset><legend>¿Qué cumple?</legend>
          ${criterios.map((c) => `<label class="casilla"><input type="checkbox" name="criterio" value="${esc(c)}"${marcados.includes(c) ? ' checked' : ''}> ${esc(c)}</label>`).join('')}
        </fieldset>` : '<p class="suave">Esta tarea no tiene criterios; puedes agregarlos en Ver cuenta → Tareas.</p>'}
        <label>Porcentaje
          <input name="pct" type="number" min="0" max="100" step="5" inputmode="numeric" value="${pct}" required></label>
        <p class="valor-foto" data-maximo="${maximo}">${valorTexto(maximo, pct)}</p>
        <label>Comentario para ${esc(n.nombre)} (opcional)<input name="comentario" maxlength="200" value="${esc(e.comentario || '')}"></label>
        <button class="btn primario">${e.pct != null ? 'Corregir calificación' : 'Calificar'}</button>
      </form>`;
  }
  const valorTexto = (maximo, pct) => `Vale hasta ${$(maximo)} · con ${pct}%: <strong>${$(Math.round((maximo * pct) / 100))}</strong>`;

  function vistaRevisar() {
    const pend = evid.filter((e) => e.pct == null).sort((a, b) => (a.enviada < b.enviada ? -1 : 1));
    const hechas = evid.filter((e) => e.pct != null).sort((a, b) => (a.calificada < b.calificada ? 1 : -1)).slice(0, 15);
    return `
    <header class="barra"><h1 class="marca chica">Revisar fotos</h1>
      <div class="fila"><button class="btn plano" data-a="actualizar">Actualizar</button><button class="btn plano" data-a="inicio">← Inicio</button></div></header>
    <main>
      ${pend.length ? pend.map(tarjetaEvidencia).join('') : '<p class="suave centrado">No hay fotos por revisar. 🎉</p>'}
      ${hechas.length ? `
      <details class="tarjeta">
        <summary>Calificadas hace poco (${hechas.length})</summary>
        <div class="lista-evidencias">${hechas.map(tarjetaEvidencia).join('')}</div>
      </details>` : ''}
    </main>`;
  }

  // Carga las imágenes que se ven en pantalla.
  function cargarFotos() {
    document.querySelectorAll('img[data-foto]:not([src])').forEach((img) => {
      const id = Number(img.dataset.foto);
      if (fotos[id]) { img.src = fotos[id]; return; }
      img.setAttribute('src', '');
      S.foto(id).then((r) => { if (r.ok && r.foto) { fotos[id] = r.foto; img.src = r.foto; } }).catch(() => {});
    });
  }

  // Niño: aviso de calificaciones nuevas.
  function bloqueNuevas(n) {
    const nuevas = evid.filter((e) => e.nino === n.id && e.pct != null && !e.vista);
    if (!nuevas.length) return '';
    return `
      <section class="tarjeta nuevas">
        <h2>🔔 ${nuevas.length === 1 ? 'Tienes una calificación nueva' : `Tienes ${nuevas.length} calificaciones nuevas`}</h2>
        <ul class="lista">${nuevas.map((e) => `
          <li><div class="fila entre"><span><strong>${esc(e.tarea)}</strong> <span class="suave">${esc(L.fechaCorta(e.fecha))}</span></span>
            <span><b>${e.pct}%</b> · <b class="monto mas">+${$(L.valorEvidencia(n, e))}</b></span></div>
            ${e.comentario ? `<p class="detalle">💬 ${esc(e.comentario)}</p>` : ''}</li>`).join('')}</ul>
        <button class="btn" data-a="vistas">Entendido</button>
      </section>`;
  }

  // Niño: sus tareas de hoy, con la cámara.
  function bloqueTareasHoy(n) {
    const hoy = L.hoy();
    const domingo = !L.esHabil(hoy);
    const normales = n.tareas.filter((t) => !L.esExtra(t));
    const extras = n.tareas.filter(L.esExtra);
    if (!n.tareas.length) return '<p class="suave">Todavía no hay tareas asignadas.</p>';
    const fila = (t) => {
      const e = evid.find((x) => x.nino === n.id && x.tareaId === t.id && x.fecha === hoy);
      const extra = L.esExtra(t);
      let estado;
      if (e && e.pct != null) {
        estado = `<p class="estado ok">✅ ${e.pct}% · +${$(L.valorEvidencia(n, e))}</p>${e.comentario ? `<p class="detalle">💬 ${esc(e.comentario)}</p>` : ''}`;
      } else if (e) {
        estado = `<p class="estado espera">⏳ Enviada a las ${esc(horaDe(e.enviada))} · esperando revisión</p>
          <button class="enlace" data-a="foto" data-id="${t.id}">Repetir la foto</button>`;
      } else if (domingo && !extra) {
        estado = '<p class="suave">Hoy descansas.</p>';
      } else {
        estado = `<button class="btn primario" data-a="foto" data-id="${t.id}">📷 Tomar foto</button>`;
      }
      return `<li class="tarea-hoy">
        <div class="fila entre"><strong>${esc(t.nombre)}</strong>${extra ? `<span class="extra">extra +${$(t.bono)}</span>` : ''}</div>
        ${(t.criterios || []).length ? `<p class="detalle">Se revisa: ${t.criterios.map(esc).join(' · ')}</p>` : ''}
        ${estado}</li>`;
    };
    return `
      <p class="suave">${domingo ? 'Hoy es domingo: no hay tareas diarias.' : `Cada tarea de hoy vale hasta ${$(L.valorTareaDia(n))}.`}
        Toma la foto cuando termines; la cámara se abre en ese momento (no se pueden subir fotos guardadas).</p>
      ${normales.length ? `<ul class="lista">${normales.map(fila).join('')}</ul>` : ''}
      ${extras.length ? `<h3 class="sub">Tareas extra</h3><ul class="lista">${extras.map(fila).join('')}</ul>` : ''}`;
  }

  // Tabla de la semana: porcentaje de cada tarea por día y el dinero de cada día.
  function bloqueSemana(n) {
    const normales = n.tareas.filter((t) => !L.esExtra(t));
    if (!normales.length) return '<p class="suave">Sin tareas diarias.</p>';
    const p = L.periodo(n);
    const hoy = L.hoy();
    const hasta = p.fin < hoy ? p.fin : hoy;
    let dias = [];
    for (let f = p.inicio; f <= hasta; f = L.sumarDias(f, 1)) if (L.esHabil(f)) dias.push(f);
    dias = dias.slice(-6);
    if (!dias.length) return '<p class="suave">La semana todavía no empieza.</p>';
    const celda = (t, f) => {
      const e = evid.find((x) => x.nino === n.id && x.tareaId === t.id && x.fecha === f);
      if (!e) return '<td class="nada" title="Sin foto">—</td>';
      if (e.pct == null) return '<td title="Esperando revisión">⏳</td>';
      return `<td class="${e.pct >= 80 ? 'bien' : e.pct >= 50 ? 'medio' : 'mal'}">${e.pct}%</td>`;
    };
    const c = calc(n);
    return `
      <div class="tabla-scroll"><table class="semana">
        <thead><tr><th>Día</th>${normales.map((t) => `<th title="${esc(t.nombre)}">${esc(t.nombre.split(' ').slice(0, 2).join(' '))}</th>`).join('')}<th>Dinero</th></tr></thead>
        <tbody>${dias.map((f) => `<tr><th>${esc(L.fechaCorta(f).split(',')[0])} ${f.slice(8)}</th>${normales.map((t) => celda(t, f)).join('')}<td class="dinero">${$(L.dineroDelDia(n, evid, f))}</td></tr>`).join('')}</tbody>
      </table></div>
      <p class="suave">Va ganando ${$(c.base)} por tareas en este periodo${c.pendientes ? ` · ${c.pendientes} ${c.pendientes === 1 ? 'foto espera' : 'fotos esperan'} revisión` : ''}. Un día sin foto cuenta 0%.</p>`;
  }

  // En la ventana de pago: cómo salieron las tareas del periodo.
  function resumenFotosPago(n, c) {
    if (!c.porTarea.length && !c.extrasDetalle.length && !c.pendientes) return '';
    return `
      <fieldset><legend>Tareas del periodo (por fotos)</legend>
        <ul class="lista chica">${c.porTarea.map((t) => `<li class="fila entre"><span>${esc(t.nombre)} <span class="suave">${t.dias} de ${L.periodo(n).diasHabiles} días</span></span><b>${t.pct}% · ${$(Math.round(t.exacto))}</b></li>`).join('')}
        ${c.extrasDetalle.map((x) => `<li class="fila entre"><span>${esc(x.nombre)} <span class="extra">extra</span></span><b>${x.pct}% · ${$(x.valor)}</b></li>`).join('')}</ul>
        ${c.pendientes ? `<p class="error">${c.pendientes} ${c.pendientes === 1 ? 'foto está' : 'fotos están'} sin calificar: si pagas ahora cuentan 0%. <button type="button" class="enlace" data-a="revisar">Revisar primero</button></p>` : ''}
      </fieldset>`;
  }

  // Cámara en vivo: solo deja tomar la foto en el momento.
  function detenerCamara() {
    if (camara) camara.getTracks().forEach((t) => t.stop());
    camara = null; fotoTomada = null;
  }
  function modalCamara(tareaId) {
    const n = state.ninos[0];
    const t = n.tareas.find((x) => x.id === tareaId);
    if (!t) return;
    abrirModal(`
      <h2>📷 ${esc(t.nombre)}</h2>
      <p class="suave">Muestra bien la tarea terminada. La foto lleva tu nombre, la fecha y la hora.</p>
      <div class="camara"><video id="video" autoplay playsinline muted></video><img id="vista-foto" alt="Foto tomada" hidden></div>
      <p class="error" id="error-camara"></p>
      <div class="fila fin">
        <button class="btn" data-a="cerrar">Cancelar</button>
        <button class="btn" data-a="repetir-foto" hidden>Repetir</button>
        <button class="btn primario" data-a="tomar-foto" data-id="${t.id}">Tomar foto</button>
        <button class="btn primario" data-a="enviar-foto" data-id="${t.id}" hidden>Enviar</button>
      </div>`);
    const error = (texto) => { document.getElementById('error-camara').textContent = texto; };
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      error('Este navegador no deja usar la cámara. Abre la app en Chrome o Safari.');
      return;
    }
    navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false })
      .then((s) => {
        const video = document.getElementById('video');
        if (!video) { s.getTracks().forEach((x) => x.stop()); return; }
        camara = s; video.srcObject = s;
      })
      .catch(() => error('Necesitas permitir la cámara para enviar la foto. Revisa los permisos del navegador.'));
  }
  function tomarFoto(tareaId) {
    const video = document.getElementById('video');
    if (!video || !camara || !video.videoWidth) return;
    const n = state.ninos[0];
    const t = n.tareas.find((x) => x.id === tareaId);
    const escala = Math.min(1, 960 / video.videoWidth);
    const lienzo = document.createElement('canvas');
    lienzo.width = Math.round(video.videoWidth * escala);
    lienzo.height = Math.round(video.videoHeight * escala);
    const g = lienzo.getContext('2d');
    g.drawImage(video, 0, 0, lienzo.width, lienzo.height);
    // Marca con nombre, tarea, fecha y hora.
    const alto = Math.max(28, Math.round(lienzo.height * 0.06));
    g.fillStyle = 'rgba(0,0,0,0.6)';
    g.fillRect(0, lienzo.height - alto, lienzo.width, alto);
    g.fillStyle = '#fff';
    g.font = `${Math.round(alto * 0.5)}px system-ui, sans-serif`;
    g.textBaseline = 'middle';
    const ahora = new Date().toLocaleString('es-CO', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
    g.fillText(`${n.nombre} · ${t ? t.nombre : ''} · ${ahora}`, 10, lienzo.height - alto / 2, lienzo.width - 20);
    let calidad = 0.7;
    fotoTomada = lienzo.toDataURL('image/jpeg', calidad);
    while (fotoTomada.length > 650000 && calidad > 0.3) { calidad -= 0.15; fotoTomada = lienzo.toDataURL('image/jpeg', calidad); }
    const vista = document.getElementById('vista-foto');
    vista.src = fotoTomada; vista.hidden = false; video.hidden = true;
    $modal.querySelector('[data-a="tomar-foto"]').hidden = true;
    $modal.querySelector('[data-a="repetir-foto"]').hidden = false;
    $modal.querySelector('[data-a="enviar-foto"]').hidden = false;
  }
  function repetirFoto() {
    fotoTomada = null;
    document.getElementById('vista-foto').hidden = true;
    document.getElementById('video').hidden = false;
    $modal.querySelector('[data-a="tomar-foto"]').hidden = false;
    $modal.querySelector('[data-a="repetir-foto"]').hidden = true;
    $modal.querySelector('[data-a="enviar-foto"]').hidden = true;
  }
  const ERRORES_FOTO = {
    domingo: 'Hoy es domingo: no hay tareas diarias.', calificada: 'Esta tarea ya fue calificada hoy.',
    foto: 'La foto no se pudo leer. Tómala otra vez.', tarea: 'Esa tarea ya no existe.', sesion: 'Tu sesión venció. Vuelve a entrar.',
  };
  function enviarFoto(tareaId) {
    if (!fotoTomada) return;
    const boton = $modal.querySelector('[data-a="enviar-foto"]');
    boton.disabled = true; boton.textContent = 'Enviando…';
    S.subirFoto(tareaId, fotoTomada).then((r) => {
      if (!r.ok) {
        boton.disabled = false; boton.textContent = 'Enviar';
        document.getElementById('error-camara').textContent = ERRORES_FOTO[r.error] || 'No se pudo enviar.';
        return;
      }
      cerrarModal(); aviso('Foto enviada. Te avisaremos cuando la califiquen.');
      cargarEvid();
    }, () => {
      boton.disabled = false; boton.textContent = 'Enviar';
      document.getElementById('error-camara').textContent = 'No hay conexión. Intenta de nuevo.';
    });
  }

  // Panel del día de pago: a quién le toca, cuánto efectivo tener listo y en qué billetes.
  // Se calcula con las tareas marcadas y el ahorro propuesto hasta ahora; al pagar se confirma.
  const textoBilletes = (monto) => L.billetes(monto).map(([d, c]) => `${c}×${$(d)}`).join(' + ') || '—';
  function bloqueDiaDePago() {
    const { sabado, ninos } = L.pagosDeLaSemana(state);
    const hoy = L.hoy();
    if (!ninos.length) {
      return `
      <section class="tarjeta dia-pago">
        <p class="suave">No hay pagos pendientes para el ${esc(L.fechaCorta(sabado))}.</p>
        <button class="enlace" data-a="recordatorio">Agregar recordatorio de los sábados a mi calendario</button>
      </section>`;
    }
    const filas = ninos.map((n) => {
      const c = calc(n);
      return { n, c, mano: c.diezmo + c.libre };
    });
    const total = filas.reduce((s, f) => s + f.mano, 0);
    return `
      <section class="tarjeta dia-pago">
        <h2>${sabado === hoy ? 'Hoy es día de pago' : `Día de pago: ${esc(L.fechaCorta(sabado))}`}</h2>
        <p class="suave">Efectivo para tener listo (con lo marcado hasta ahora):</p>
        <p class="cifra media">${$(total)}</p>
        <ul class="lista">${filas.map(({ n, c, mano }) => `
          <li>
            <div class="fila entre"><strong>${esc(n.nombre)}${n.proximoPago < hoy ? ' <span class="atrasado">atrasado</span>' : ''}</strong><b>${$(mano)}</b></div>
            <p class="detalle">Diezmo ${$(c.diezmo)}: ${textoBilletes(c.diezmo)}</p>
            <p class="detalle">Para gastar ${$(c.libre)}: ${textoBilletes(c.libre)}</p>
            <p class="detalle">Queda guardado: ${$(c.ahorro)}${c.tareasTotal ? ` · tareas ${c.tareasCumplidas} de ${c.tareasTotal}` : ''}</p>
          </li>`).join('')}</ul>
        <button class="enlace" data-a="recordatorio">Agregar recordatorio de los sábados a mi calendario</button>
      </section>`;
  }

  // Una línea con cómo va la semana: tareas, propuesta de ahorro, bonos, multas y racha.
  function resumenSemana(n) {
    const normales = n.tareas.filter((t) => !L.esExtra(t));
    const extras = n.tareas.filter(L.esExtra);
    const hechas = L.hechasDe(n);
    const ajustes = n.ajustes || [];
    const total = (tipo) => ajustes.filter((a) => a.tipo === tipo).reduce((s, a) => s + a.monto, 0);
    const racha = L.logros(state, n.id).racha;
    const partes = [
      normales.length ? fotosDeHoy(n, normales) : '',
      L.diasMarcados(n).length ? `Días trabajados: ${L.diasMarcados(n).length} de ${L.periodo(n).diasHabiles}` : '',
      extras.length ? `${extras.length} ${extras.length === 1 ? 'tarea extra' : 'tareas extra'}` : '',
      total('bono') ? `Bonos +${$(total('bono'))}` : '',
      total('multa') ? `Multas −${$(total('multa'))}` : '',
      Number.isFinite(n.ahorroPropuesto) ? `Propone ahorrar ${$(n.ahorroPropuesto)}` : '',
      racha ? `🔥 Racha de ${racha}` : '',
    ].filter(Boolean);
    return partes.length ? `<p class="suave">${partes.join(' · ')}</p>` : '';
  }

  // Desglose de un pago (el que se calcula ahora o uno ya registrado).
  function lineasPago(c, ajustes, etiquetaGanado, etiquetaMano) {
    const conDesglose = !c.manual && (c.porExtras || (ajustes && ajustes.length) || c.porDias);
    const multasPedidas = (ajustes || []).filter((a) => a.tipo === 'multa').reduce((s, a) => s + a.monto, 0);
    return `
      ${conDesglose ? `
      <div><span>${c.porDias ? `Sueldo por días (${c.porDias.dias} de ${c.porDias.total})` : `Sueldo por tareas${c.tareasTotal ? ` (${c.tareasCumplidas} de ${c.tareasTotal})` : ''}`}</span><b>${$(c.base)}</b></div>
      ${c.porExtras ? `<div><span>Tareas extra</span><b>+ ${$(c.porExtras)}</b></div>` : ''}
      ${(ajustes || []).map((a) => `<div><span>${a.tipo === 'bono' ? 'Bono' : 'Multa'}${a.motivo ? `: ${esc(a.motivo)}` : ''}</span><b>${a.tipo === 'bono' ? '+' : '−'} ${$(a.monto)}</b></div>`).join('')}
      ${c.multas < multasPedidas ? `<p class="suave">Las multas solo pueden descontar hasta ${$(c.multas)}: el pago no baja de cero.</p>` : ''}
      <div class="final"><span>${etiquetaGanado}</span><b>${$(c.ganado)}</b></div>`
      : `<div><span>${etiquetaGanado}${c.manual ? ' (monto a mano)' : c.tareasTotal ? ` (${c.tareasCumplidas} de ${c.tareasTotal} tareas)` : ''}</span><b>${$(c.ganado)}</b></div>`}
      <div><span>Ahorro (queda guardado)</span><b>− ${$(c.ahorro)}</b></div>
      <div class="final"><span>${etiquetaMano}</span><b>${$(c.diezmo + c.libre)}</b></div>
      <div class="parte"><span>Diezmo (10%), para llevar a la iglesia</span><b>${$(c.diezmo)}</b></div>
      <div class="parte"><span>Para gastar</span><b>${$(c.libre)}</b></div>`;
  }

  // ---------- Cuenta de un niño (la ve el admin y, en solo lectura, el niño) ----------
  function bloqueMetas(n, r, admin) {
    const lista = n.metas.map((m) => {
      const pct = Math.min(100, Math.round((r.ahorrado / m.precio) * 100));
      const falta = m.precio - r.ahorrado;
      return `
      <div class="meta">
        <div class="fila entre"><strong>${esc(m.nombre)}</strong><span>${$(m.precio)}</span></div>
        <div class="progreso"><i style="width:${pct}%"></i></div>
        <div class="fila entre"><span class="suave">${falta > 0 ? `Te faltan ${$(falta)}` : '¡Ya la alcanzaste! 🎉'}</span>
          ${admin ? `<button class="enlace peligro" data-a="borrar-meta" data-id="${m.id}">Quitar</button>` : `<span class="suave">${pct}%</span>`}</div>
      </div>`;
    }).join('');
    return `
      ${lista || '<p class="suave">Todavía no hay metas de ahorro.</p>'}
      ${admin ? `
      <form data-form="meta" class="fila agregar">
        <input name="nombre" placeholder="Meta (ej. tenis)" required>
        <input name="precio" type="number" min="100" step="100" inputmode="numeric" placeholder="Precio" required>
        <button class="btn">Agregar</button>
      </form>` : ''}`;
  }

  function filaTarea(t, admin) {
    const criterios = t.criterios || [];
    return `
      <li>
        <div class="fila entre"><strong>${esc(t.nombre)}</strong>
          <span class="fila">${L.esExtra(t) ? `<span class="extra">+${$(t.bono)}</span>` : ''}
          ${admin ? `<button class="enlace peligro" data-a="borrar-tarea" data-id="${t.id}">Quitar</button>` : ''}</span></div>
        ${criterios.length || admin ? `<div class="criterios">${criterios.map((c, i) => `<span class="chip">${esc(c)}${admin ? `<button type="button" class="quitar" data-a="borrar-criterio" data-id="${t.id}|${i}" aria-label="Quitar criterio ${esc(c)}">×</button>` : ''}</span>`).join('')}</div>` : ''}
        ${admin ? `<form data-form="criterio" data-id="${t.id}" class="fila agregar chica">
          <input name="texto" maxlength="60" placeholder="Criterio (ej. sin hojas)" required><button class="btn">+</button></form>` : ''}
      </li>`;
  }

  function bloqueTareas(n, admin) {
    const normales = n.tareas.filter((t) => !L.esExtra(t));
    const extras = n.tareas.filter(L.esExtra);
    return `
      ${normales.length
        ? `<p class="suave">De lunes a sábado, con foto. Cada tarea de cada día vale hasta ${$(L.valorTareaDia(n))} (sueldo ÷ ${L.periodo(n).diasHabiles} días ÷ ${normales.length} ${normales.length === 1 ? 'tarea' : 'tareas'}). Los criterios son los que revisas en cada foto.</p>
           <ul class="lista">${normales.map((t) => filaTarea(t, admin)).join('')}</ul>`
        : `<p class="suave">${admin ? 'Sin tareas: se paga el sueldo completo. Agrega tareas para pagar según las fotos.' : 'Todavía no hay tareas asignadas.'}</p>`}
      ${admin ? `
      <form data-form="tarea" class="formulario agregar">
        <input name="nombre" placeholder="Nueva tarea (ej. barrer el patio)" required>
        <input name="criterios" placeholder="Criterios separados por coma (ej. sin hojas, sin basura)">
        <button class="btn">Agregar tarea</button>
      </form>` : ''}
      ${extras.length || admin ? `<h3 class="sub">Tareas extra</h3>` : ''}
      ${extras.length
        ? `<p class="suave">Pagan aparte del sueldo, también con foto, y desaparecen cuando se pagan.</p>
           <ul class="lista">${extras.map((t) => filaTarea(t, admin)).join('')}</ul>`
        : admin ? '<p class="suave">Opcionales: pagan aparte del sueldo y desaparecen cuando se pagan.</p>' : ''}
      ${admin ? `
      <form data-form="tarea-extra" class="fila agregar">
        <input name="nombre" placeholder="Tarea extra (ej. lavar el carro)" required>
        <input name="bono" type="number" min="100" step="100" inputmode="numeric" placeholder="Paga" required>
        <button class="btn">Agregar</button>
      </form>` : ''}`;
  }

  // Bonos y multas que entran en el próximo pago.
  function bloqueAjustes(n, admin) {
    const ajustes = n.ajustes || [];
    const lista = ajustes.length
      ? `<ul class="lista">${ajustes.map((a) => `
          <li class="fila entre">
            <span><strong>${a.tipo === 'bono' ? 'Bono' : 'Multa'}</strong>${a.motivo ? ` <span class="suave">${esc(a.motivo)}</span>` : ''}</span>
            <span class="fila"><b class="monto ${a.tipo === 'bono' ? 'mas' : 'menos'}">${a.tipo === 'bono' ? '+' : '−'}${$(a.monto)}</b>
              ${admin ? `<button class="enlace peligro" data-a="borrar-ajuste" data-id="${a.id}">Quitar</button>` : ''}</span>
          </li>`).join('')}</ul>`
      : `<p class="suave">${admin ? 'No hay bonos ni multas pendientes.' : ''}</p>`;
    if (!admin) return ajustes.length ? `<h3 class="sub">Bonos y multas de este pago</h3>${lista}` : '';
    return `
      ${lista}
      <form data-form="ajuste" class="formulario agregar-ajuste">
        <div class="fila">
          <select name="tipo" aria-label="Tipo"><option value="bono">Bono</option><option value="multa">Multa</option></select>
          <input name="monto" type="number" min="100" step="100" inputmode="numeric" placeholder="Monto" required>
        </div>
        <input name="motivo" maxlength="80" placeholder="Motivo (ej. buena nota, dejó la luz prendida)" required>
        <button class="btn">Agregar al próximo pago</button>
      </form>
      <p class="suave">Se suman o descuentan en el próximo pago, y el diezmo sale de lo que quede. Una multa nunca deja el pago por debajo de cero.</p>`;
  }

  // Racha actual y medallas.
  function bloqueLogros(n, admin) {
    const g = L.logros(state, n.id);
    const unidad = n.frecuencia === 'semanal' ? 'semanas' : 'pagos';
    return `
      <p class="racha">${g.racha
        ? `🔥 <strong>${g.racha} ${g.racha === 1 ? (n.frecuencia === 'semanal' ? 'semana' : 'pago') : unidad}</strong> seguid${g.racha === 1 ? 'a' : 'as'} con todas las tareas`
        : `${admin ? 'Sin racha activa' : 'Todavía no tienes racha'}: se cuenta cada pago con todas las tareas cumplidas.`}</p>
      ${g.mejor > g.racha ? `<p class="suave">Mejor racha: ${g.mejor}.</p>` : ''}
      <p class="suave">${g.ganadas} de ${g.medallas.length} medallas.</p>
      <ul class="medallas">${g.medallas.map((m) => `
        <li class="medalla${m.ganada ? '' : ' bloqueada'}" title="${esc(m.como)}">
          <span class="icono" aria-hidden="true">${m.ganada ? m.icono : '🔒'}</span>
          <span><strong>${esc(m.nombre)}</strong><span class="suave">${m.ganada ? 'Lograda' : esc(m.como)}</span></span>
        </li>`).join('')}</ul>`;
  }

  // Lo que el niño va ganando esta semana y cuánto decide ahorrar.
  function bloqueProximoPago(n) {
    const c = calc(n);
    const tope = n.sueldo - Math.round((n.sueldo * L.DIEZMO) / 100) * 100;
    const eligio = Number.isFinite(n.ahorroPropuesto);
    return `
      <p class="suave">${esc(L.fechaCorta(n.proximoPago))}. Así va tu pago con las tareas que llevas marcadas:</p>
      <div class="calculo">${lineasPago(c, n.ajustes, 'Vas ganando', 'Recibes en mano')}</div>
      <form data-form="ahorro" class="formulario">
        <label>¿Cuánto quieres ahorrar en este pago?
          <input name="monto" type="number" min="0" max="${tope}" step="100" inputmode="numeric" value="${eligio ? n.ahorroPropuesto : n.ahorroSugerido}" required></label>
        <p class="suave">${eligio ? `Elegiste ahorrar ${$(n.ahorroPropuesto)}.` : 'Todavía no has elegido.'} ${esc(state.config.adminNombre)} te sugiere al menos ${$(n.ahorroSugerido)}; puedes ahorrar hasta ${$(tope)}.</p>
        ${ui.error ? `<p class="error">${esc(ui.error)}</p>` : ''}
        <button class="btn primario">Guardar mi ahorro</button>
      </form>`;
  }

  // Gráfica de línea: cómo ha crecido el ahorro. Un solo dato por fecha; al pasar el dedo o el
  // cursor se lee cada punto en la línea de texto de abajo.
  function bloqueGrafica(n) {
    const serie = L.serieAhorro(state, n.id);
    if (serie.length < 2) return '<p class="suave">La gráfica aparece cuando haya movimientos en dos días distintos.</p>';
    const W = 320, H = 170, izq = 10, der = 14, arriba = 26, abajo = 24;
    const dia = (s) => Math.round(new Date(s + 'T00:00').getTime() / 86400000);
    const d0 = dia(serie[0].fecha);
    const dias = Math.max(1, dia(serie[serie.length - 1].fecha) - d0);
    const maximo = Math.max(...serie.map((p) => p.saldo), 1);
    const paso = Math.pow(10, Math.floor(Math.log10(maximo)));
    const tope = Math.ceil(maximo / (paso / 2)) * (paso / 2); // techo "redondo" del eje
    const x = (p) => izq + ((dia(p.fecha) - d0) / dias) * (W - izq - der);
    const y = (v) => arriba + (1 - v / tope) * (H - arriba - abajo);
    const pts = serie.map((p) => ({ x: +x(p).toFixed(1), y: +y(p.saldo).toFixed(1), t: `${L.fechaCorta(p.fecha)}: ${$(p.saldo)}` }));
    const linea = pts.map((p) => `${p.x},${p.y}`).join(' ');
    const base = y(0).toFixed(1);
    const fin = pts[pts.length - 1];
    const cambio = serie[serie.length - 1].saldo - serie[0].saldo;
    return `
      <svg class="grafica" viewBox="0 0 ${W} ${H}" role="img" data-grafica="${esc(JSON.stringify(pts))}"
           aria-label="Ahorro de ${esc(n.nombre)}: de ${$(serie[0].saldo)} a ${$(serie[serie.length - 1].saldo)}">
        ${[0, 0.5, 1].map((k) => `<line class="guia" x1="${izq}" x2="${W - der}" y1="${y(tope * k).toFixed(1)}" y2="${y(tope * k).toFixed(1)}"/>
          ${k ? `<text class="eje" x="${izq}" y="${(y(tope * k) - 4).toFixed(1)}">${$(tope * k)}</text>` : ''}`).join('')}
        <polygon class="area" points="${pts[0].x},${base} ${linea} ${fin.x},${base}"/>
        <polyline class="trazo" points="${linea}"/>
        <line class="cursor" x1="${fin.x}" x2="${fin.x}" y1="${arriba}" y2="${base}"/>
        ${pts.map((p) => `<circle class="punto" cx="${p.x}" cy="${p.y}" r="4"/>`).join('')}
        <circle class="punto activo" cx="${fin.x}" cy="${fin.y}" r="5.5"/>
        <text class="eje" x="${izq}" y="${H - 6}">${esc(L.fechaCorta(serie[0].fecha))}</text>
        <text class="eje" x="${W - der}" y="${H - 6}" text-anchor="end">${esc(L.fechaCorta(serie[serie.length - 1].fecha))}</text>
      </svg>
      <p class="lectura" data-lectura>${esc(fin.t)}</p>
      <p class="suave">${cambio > 0 ? `Ha crecido ${$(cambio)} desde ${esc(L.fechaCorta(serie[0].fecha))}.`
        : cambio < 0 ? `Ha bajado ${$(-cambio)} desde ${esc(L.fechaCorta(serie[0].fecha))}.` : 'Está igual que al comienzo.'} Toca la gráfica para ver cada fecha.</p>`;
  }

  // Los tres bolsillos: cómo se ha repartido lo ganado.
  const BOLSILLOS = [['dar', 'Dar', 'diezmo a la iglesia'], ['ahorrar', 'Ahorrar', 'guardado'], ['gastar', 'Gastar', 'para gastar']];
  // Porcentajes enteros que suman 100 (lo que sobra del redondeo va al que más decimales tenía).
  function porcentajes(t) {
    const exactos = BOLSILLOS.map(([k]) => (t[k] / t.ganado) * 100);
    const enteros = exactos.map(Math.floor);
    const orden = exactos.map((v, i) => [v - enteros[i], i]).sort((a, b) => b[0] - a[0]);
    for (let j = 0; j < 100 - enteros.reduce((a, b) => a + b, 0); j++) enteros[orden[j % orden.length][1]] += 1;
    return Object.fromEntries(BOLSILLOS.map(([k], i) => [k, `${enteros[i]}%`]));
  }
  function barraBolsillos(t) {
    const p = porcentajes(t);
    return `<div class="barra-bolsillos" role="img" aria-label="${BOLSILLOS.map(([k, nombre]) => `${nombre} ${p[k]}`).join(', ')}">
      ${BOLSILLOS.filter(([k]) => t[k] > 0).map(([k]) => `<i class="b-${k}" style="flex-grow:${t[k]}"></i>`).join('')}</div>`;
  }
  function bloqueBolsillos(n) {
    const b = L.bolsillos(state, n.id);
    if (!b.total) return '<p class="suave">Aquí se verá cómo se reparte cada pago entre dar, ahorrar y gastar.</p>';
    const pct = (t, k) => porcentajes(t)[k];
    return `
      <p class="suave">De ${$(b.total.ganado)} ganados en ${b.pagos} ${b.pagos === 1 ? 'pago' : 'pagos'}:</p>
      ${barraBolsillos(b.total)}
      <ul class="lista bolsillos">${BOLSILLOS.map(([k, nombre, detalle]) => `
        <li class="fila entre">
          <span class="fila"><i class="muestra b-${k}"></i><span><strong>${nombre}</strong> <span class="suave">${detalle}</span></span></span>
          <span class="derecha"><b>${pct(b.total, k)}</b> <span class="suave">${$(b.total[k])}</span></span>
        </li>`).join('')}</ul>
      ${b.pagos > 1 ? `<p class="suave">Último pago (${$(b.ultimo.ganado)}): dar ${pct(b.ultimo, 'dar')} · ahorrar ${pct(b.ultimo, 'ahorrar')} · gastar ${pct(b.ultimo, 'gastar')}</p>
      ${barraBolsillos(b.ultimo)}` : ''}`;
  }

  // El niño pide retirar parte de su ahorro; el administrador responde desde su inicio.
  function bloqueRetiro(n, r) {
    const s = n.retiroSolicitado;
    const u = n.retiroRespuesta;
    const admin = esc(state.config.adminNombre);
    const ultimo = u ? `<p class="suave">Tu última solicitud (${$(u.monto)}) fue <strong>${u.estado === 'aprobado' ? 'aprobada' : 'rechazada'}</strong>${u.nota ? `: ${esc(u.nota)}` : '.'}</p>` : '';
    if (s) {
      return `
      <p>Pediste retirar <strong>${$(s.monto)}</strong>${s.motivo ? ` para: ${esc(s.motivo)}` : ''}.</p>
      <p class="suave">Esperando la respuesta de ${admin}.</p>
      <button class="btn" data-a="cancelar-retiro">Cancelar solicitud</button>`;
    }
    if (r.ahorrado <= 0) return `<p class="suave">Todavía no tienes ahorro para retirar.</p>${ultimo}`;
    return `
      ${ultimo}
      <form data-form="pedir-retiro" class="formulario">
        <label>¿Cuánto quieres retirar? (tienes ${$(r.ahorrado)})
          <input name="monto" type="number" min="100" max="${r.ahorrado}" step="100" inputmode="numeric" required></label>
        <label>¿Para qué lo quieres?
          <input name="motivo" maxlength="120" required></label>
        <button class="btn">Pedir retiro a ${admin}</button>
      </form>`;
  }

  // Simulador: cuánto habría ahorrando lo mismo en cada pago. Solo calcula; no guarda nada.
  function datosSimulador(n, r) {
    const aporte = Number.isFinite(ui.sim.aporte) ? Math.max(0, ui.sim.aporte)
      : Number.isFinite(n.ahorroPropuesto) ? n.ahorroPropuesto : n.ahorroSugerido;
    const c = state.config;
    return {
      meses: ui.sim.meses || 3,
      base: {
        saldo: r.ahorrado, aporte, periodoSemanas: L.diasFrecuencia(n) / 7,
        tasaMensual: c.interesActivo ? Number(c.interesMensual) || 0 : 0,
      },
    };
  }
  const duracion = (semanas) => (semanas < 9 ? `${semanas} ${semanas === 1 ? 'semana' : 'semanas'}`
    : `unos ${Math.round(semanas / (52 / 12))} meses`);

  function resultadoSimulador(n, r) {
    const { meses, base } = datosSimulador(n, r);
    const s = L.simularAhorro(base, meses);
    const metas = n.metas.filter((m) => m.precio > r.ahorrado).map((m) => {
      const w = L.semanasParaMeta(base, m.precio);
      return `<p class="suave"><strong>${esc(m.nombre)}</strong> (${$(m.precio)}): ${w === null
        ? 'con este ahorro no se alcanza en 10 años.' : `se alcanza en ${duracion(w)}.`}</p>`;
    }).join('');
    return `
      <div class="calculo">
        <div><span>Ahorro de hoy</span><b>${$(base.saldo)}</b></div>
        <div><span>Ahorro nuevo (${s.pagos} ${s.pagos === 1 ? 'pago' : 'pagos'})</span><b>+ ${$(s.aportado)}</b></div>
        ${base.tasaMensual ? `<div><span>Intereses (${base.tasaMensual}% al mes)</span><b>+ ${$(s.intereses)}</b></div>` : ''}
        <div class="final"><span>En ${meses} ${meses === 1 ? 'mes' : 'meses'}</span><b>${$(s.total)}</b></div>
      </div>
      ${metas}
      <p class="suave">Es un cálculo aproximado, sin contar retiros.</p>`;
  }

  function bloqueSimulador(n, r) {
    const { meses, base } = datosSimulador(n, r);
    return `
      <div class="formulario">
        <label>Si en cada pago se ahorra
          <input data-sim="aporte" type="number" min="0" step="1000" inputmode="numeric" value="${base.aporte}"></label>
        <label>durante
          <select data-sim="meses">${[1, 3, 6, 12].map((m) => `<option value="${m}"${m === meses ? ' selected' : ''}>${m} ${m === 1 ? 'mes' : 'meses'}</option>`).join('')}</select></label>
        <div id="simulador">${resultadoSimulador(n, r)}</div>
      </div>`;
  }

  function bloqueMovimientos(n, admin) {
    const movs = L.movimientosDe(state, n.id);
    if (!movs.length) return '<p class="suave">Todavía no hay movimientos.</p>';
    return `<ul class="lista movimientos">${movs.map((m) => {
      const e = L.efectoAhorro(m);
      return `
      <li>
        <div class="fila entre">
          <div><strong>${esc(L.nombreTipo(m))}</strong><p class="suave">${esc(L.fechaCorta(m.fecha))}${m.editado ? ' · editado' : ''}</p></div>
          <div class="derecha"><span class="monto ${e < 0 ? 'menos' : 'mas'}">${e < 0 ? '−' : '+'}${$(Math.abs(e))}</span><p class="suave">al ahorro</p></div>
        </div>
        ${m.tipo === 'pago' ? `<p class="detalle">Ganó ${$(m.ganado)} · en mano ${$(m.diezmo + m.libre)} (diezmo ${$(m.diezmo)} + para gastar ${$(m.libre)})</p>` : ''}
        ${m.nota ? `<p class="detalle">${esc(m.nota)}</p>` : ''}
        <div class="fila">
          ${m.tipo === 'pago' ? `<button class="enlace" data-a="comprobante" data-id="${m.id}">Ver comprobante</button>` : ''}
          ${admin && ['pago', 'retiro', 'abono'].includes(m.tipo) ? `<button class="enlace" data-a="editar-mov" data-id="${m.id}">Editar</button>` : ''}
          ${admin ? `<button class="enlace peligro" data-a="borrar-mov" data-id="${m.id}">Eliminar</button>` : ''}
        </div>
      </li>`;
    }).join('')}</ul>`;
  }

  function bloqueDatos(n) {
    return `
    <form data-form="datos" class="formulario">
      <label>Nombre<input name="nombre" value="${esc(n.nombre)}" required></label>
      <label>Sueldo<input name="sueldo" type="number" min="0" step="100" inputmode="numeric" value="${n.sueldo}" required></label>
      <label>Se le paga
        <select name="frecuencia">
          <option value="semanal"${n.frecuencia === 'semanal' ? ' selected' : ''}>Cada semana</option>
          <option value="cuatrisemanal"${n.frecuencia === 'cuatrisemanal' ? ' selected' : ''}>Cada 4 semanas</option>
        </select></label>
      <label>Ahorro sugerido por pago<input name="ahorroSugerido" type="number" min="0" step="100" inputmode="numeric" value="${n.ahorroSugerido}" required></label>
      <label>Próximo pago<input name="proximoPago" type="date" value="${esc(n.proximoPago)}" required></label>
      <label>WhatsApp de ${esc(n.nombre)} (10 números, opcional)
        <input name="telefono" type="tel" inputmode="tel" maxlength="16" value="${esc(n.telefono || '')}" placeholder="3001234567"></label>
      <label>PIN de ${esc(n.nombre)} (${conPin.includes(n.id) ? 'ya tiene; déjalo vacío para no cambiarlo' : 'todavía no tiene'})
        <input name="pin" type="password" inputmode="numeric" maxlength="6" autocomplete="new-password" placeholder="4 a 6 números"></label>
      ${ui.error ? `<p class="error">${esc(ui.error)}</p>` : ''}
      <button class="btn primario">Guardar</button>
    </form>`;
  }

  function vistaNino(id, admin) {
    const n = L.buscarNino(state, id);
    if (!n) { ui.pantalla = 'inicio'; return vistaInicio(); }
    const r = L.resumen(state, id);
    const tabs = [['movimientos', 'Movimientos'], ['tareas', 'Tareas'], ['metas', 'Metas'], ['datos', 'Datos']];
    const contenido = {
      movimientos: (x) => `<button class="btn ancho" data-a="resumen-mes" data-id="${x.id}">📅 Resumen del mes</button><h2 class="aparte">Cómo crece su ahorro</h2>${bloqueGrafica(x)}<h2 class="aparte">Sus tres bolsillos</h2>${bloqueBolsillos(x)}<h2 class="aparte">Movimientos</h2>${bloqueMovimientos(x, true)}`,
      tareas: (x) => `<h2>Días trabajados</h2>${bloqueDiasTrabajados(x)}<h2 class="aparte">Esta semana</h2>${bloqueSemana(x)}<h2 class="aparte">Tareas</h2>${bloqueTareas(x, true)}<h2 class="aparte">Bonos y multas</h2>${bloqueAjustes(x, true)}`,
      metas: (x) => `${bloqueMetas(x, r, true)}<h2 class="aparte">Logros</h2>${bloqueLogros(x, true)}<h2 class="aparte">Simulador de ahorro</h2>${bloqueSimulador(x, r)}`,
      datos: bloqueDatos,
    };
    return `
    <header class="barra">
      <div class="fila">${avatar(n)}<div><h1 class="marca chica">${esc(n.nombre)}</h1>
        <p class="suave">Próximo pago: ${esc(L.fechaCorta(n.proximoPago))}</p></div></div>
      ${admin ? '<button class="btn plano" data-a="inicio">← Inicio</button>' : '<button class="btn plano" data-a="salir">Salir</button>'}
    </header>
    <main style="--color:${esc(n.color)}">
      <section class="tarjeta heroe">
        <p>${admin ? 'Tiene ahorrado' : 'Tienes ahorrado'}</p>
        <p class="cifra">${$(r.ahorrado)}</p>
      </section>
      <section class="datos">
        <div><span>Ganado en total</span><b>${$(r.ganado)}</b></div>
        <div><span>Diezmado</span><b>${$(r.diezmado)}</b></div>
        <div><span>Recibido para gastar</span><b>${$(r.enMano)}</b></div>
        <div><span>Intereses ganados</span><b>${$(r.intereses)}</b></div>
        <div><span>Retirado del ahorro</span><b>${$(r.retirado)}</b></div>
        <div><span>Pagos recibidos</span><b>${r.pagos}</b></div>
      </section>
      ${admin ? `
      <div class="fila acciones">
        <button class="btn primario" data-a="pagar" data-id="${n.id}">Pagar</button>
        <button class="btn" data-a="retiro" data-id="${n.id}">Retiro</button>
        <button class="btn" data-a="abono" data-id="${n.id}">Abono extra</button>
      </div>
      <nav class="tabs">${tabs.map(([k, t]) => `<button class="${ui.tab === k ? 'activo' : ''}" data-a="tab" data-id="${k}">${t}</button>`).join('')}</nav>
      <section class="tarjeta">${contenido[ui.tab](n, true)}</section>`
      : `
      ${bloqueNuevas(n)}
      <section class="tarjeta"><h2>Mis tareas de hoy</h2>${bloqueTareasHoy(n)}</section>
      <section class="tarjeta"><h2>Mi semana</h2>${bloqueSemana(n)}</section>
      <section class="tarjeta"><h2>Cómo crece mi ahorro</h2>${bloqueGrafica(n)}</section>
      <section class="tarjeta"><h2>Mi próximo pago</h2>${bloqueProximoPago(n)}${bloqueAjustes(n, false)}</section>
      <section class="tarjeta"><h2>Mis logros</h2>${bloqueLogros(n, false)}</section>
      <section class="tarjeta"><h2>Mis tres bolsillos</h2>${bloqueBolsillos(n)}</section>
      <section class="tarjeta"><h2>Mis metas</h2>${bloqueMetas(n, r, false)}</section>
      <section class="tarjeta"><h2>Simulador de ahorro</h2>${bloqueSimulador(n, r)}</section>
      <section class="tarjeta"><h2>Retirar de mi ahorro</h2>${bloqueRetiro(n, r)}</section>
      <section class="tarjeta"><h2>Mi resumen del mes</h2>
        <p class="suave">Lo que ganaste, diste, ahorraste y gastaste cada mes.</p>
        <button class="btn ancho" data-a="resumen-mes" data-id="${n.id}">📅 Ver mi resumen</button></section>
      <section class="tarjeta"><h2>Mis movimientos</h2>${bloqueMovimientos(n, false)}</section>`}
    </main>`;
  }

  // ---------- Ajustes ----------
  function vistaAjustes() {
    const c = state.config;
    return `
    <header class="barra"><h1 class="marca chica">Ajustes</h1><button class="btn plano" data-a="inicio">← Inicio</button></header>
    <main>
      <form data-form="ajustes" class="tarjeta formulario">
        <label>Tu nombre<input name="adminNombre" value="${esc(c.adminNombre)}" required></label>
        <label class="casilla"><input name="interesActivo" type="checkbox"${c.interesActivo ? ' checked' : ''}> Pagar interés mensual sobre el ahorro</label>
        <label>Interés mensual (%)<input name="interesMensual" type="number" min="0" max="20" step="0.5" value="${esc(c.interesMensual)}"></label>
        ${ui.error ? `<p class="error">${esc(ui.error)}</p>` : ''}
        <button class="btn primario">Guardar</button>
      </form>
      <section class="tarjeta formulario">
        <h2>Seguridad</h2>
        <form data-form="cambiar-pin" class="formulario">
          <label>Tu PIN actual
            <input name="actual" type="password" inputmode="numeric" maxlength="6" autocomplete="current-password" required></label>
          <label>PIN nuevo (6 números)
            <input name="pin" type="password" inputmode="numeric" maxlength="6" autocomplete="new-password" required></label>
          <label>Repite el PIN nuevo
            <input name="pin2" type="password" inputmode="numeric" maxlength="6" autocomplete="new-password" required></label>
          <p class="error" id="error-cambiar-pin"></p>
          <button class="btn">Cambiar mi PIN</button>
        </form>
        <form data-form="cambiar-codigo" class="formulario aparte">
          <label>Código de familia nuevo (6 a 20 letras o números)
            <input name="codigo" maxlength="20" autocomplete="off" autocapitalize="none" spellcheck="false" required></label>
          <p class="suave">Al cambiarlo, los demás dispositivos tendrán que escribir el código nuevo y volver a entrar.</p>
          <p class="error" id="error-cambiar-codigo"></p>
          <button class="btn">Cambiar el código</button>
        </form>
        <div class="aparte">
          <p class="suave">Si se perdió un celular o alguien entró donde no debía: cierra todas las demás sesiones y haz que cada dispositivo vuelva a pedir el código.</p>
          <button class="btn peligro" data-a="cerrar-todo">Cerrar sesión en los demás dispositivos</button>
        </div>
      </section>
      <form data-form="nino" class="tarjeta formulario">
        <h2>Agregar niño</h2>
        <label>Nombre<input name="nombre" maxlength="40" required></label>
        <label>Sueldo<input name="sueldo" type="number" min="0" step="100" inputmode="numeric" required></label>
        <label>Se le paga
          <select name="frecuencia"><option value="semanal">Cada semana</option><option value="cuatrisemanal">Cada 4 semanas</option></select></label>
        <label>Ahorro sugerido por pago<input name="ahorroSugerido" type="number" min="0" step="100" inputmode="numeric" value="0" required></label>
        <label>Ahorro que ya tiene (opcional)<input name="ahorroInicial" type="number" min="0" step="100" inputmode="numeric"></label>
        <button class="btn">Agregar</button>
      </form>
      <section class="tarjeta">
        <h2>Respaldo</h2>
        <p class="suave">Los datos se guardan en la nube, con una copia automática diaria. Un respaldo tuyo de vez en cuando sirve como segunda copia; guárdalo en un lugar privado.</p>
        <div class="fila">
          <button class="btn" data-a="respaldo">Descargar respaldo</button>
          <label class="btn">Restaurar respaldo<input type="file" accept="application/json,.json" data-restaurar hidden></label>
        </div>
      </section>
    </main>`;
  }

  // ---------- Ventanas ----------
  function abrirModal(html) {
    $modal.innerHTML = `<div class="fondo" data-a="cerrar-fondo"><div class="ventana" role="dialog" aria-modal="true">${html}</div></div>`;
  }
  function cerrarModal() { detenerCamara(); $modal.innerHTML = ''; alConfirmar = null; }

  function confirmar(texto, boton, accion) {
    alConfirmar = accion;
    abrirModal(`
      <p>${esc(texto)}</p>
      <div class="fila fin"><button class="btn" data-a="cerrar">Cancelar</button>
        <button class="btn peligro" data-a="confirmar">${esc(boton)}</button></div>`);
  }

  function modalPagar(id) {
    const n = L.buscarNino(state, id);
    const c = calc(n);
    abrirModal(`
      <h2>Pagar a ${esc(n.nombre)}</h2>
      <form data-form="pagar" data-id="${n.id}" class="formulario">
        <label>Fecha<input name="fecha" type="date" value="${L.hoy()}" required></label>
        ${c.conFotos ? resumenFotosPago(n, c) : n.tareas.length ? `
        <fieldset><legend>Tareas cumplidas</legend>
          <p class="suave">Este periodo es de antes de las fotos: marca las tareas que cumplió.</p>
          ${n.tareas.map((t) => `<label class="casilla"><input type="checkbox" name="tarea" value="${t.id}"${t.hecha ? ' checked' : ''}> ${esc(t.nombre)}${L.esExtra(t) ? ` <span class="extra">extra +${$(t.bono)}</span>` : ''}</label>`).join('')}
          <button type="button" class="enlace" data-a="marcar-todas">Marcar todas</button>
        </fieldset>` : ''}
        ${modoDePago(n, c)}
        <label>¿Cuánto decide ahorrar? (${Number.isFinite(n.ahorroPropuesto) ? `${esc(n.nombre)} propuso ${$(n.ahorroPropuesto)}; ` : ''}sugerido ${$(n.ahorroSugerido)})
          <input name="ahorro" type="number" min="0" step="100" inputmode="numeric" value="${c.ahorro}" required></label>
        <div class="calculo" id="calculo"></div>
        <label>Nota (opcional)<input name="nota" maxlength="120"></label>
        <div class="fila fin"><button type="button" class="btn" data-a="cerrar">Cancelar</button>
          <button class="btn primario">Registrar pago</button></div>
      </form>`);
    recalcular();
  }

  function leerPago(form) {
    const n = L.buscarNino(state, form.dataset.id);
    const cumplidasIds = [...form.querySelectorAll('input[name=tarea]:checked')].map((i) => i.value);
    const valor = form.elements.ahorro.value;
    const ahorro = valor === '' ? 0 : Number(valor);
    const modo = (form.querySelector('input[name=modo]:checked') || {}).value || 'auto';
    const ajustePago = modo === 'dias' ? { modo, dias: form.elements.dias.value }
      : modo === 'monto' ? { modo, monto: form.elements.monto.value } : null;
    return { n, cumplidasIds, ahorro, ajustePago, c: L.calcularPago(n, cumplidasIds, ahorro, evid, ajustePago) };
  }

  function recalcular() {
    const form = $modal.querySelector('form[data-form=pagar]');
    if (!form) return;
    const { n, c, ahorro } = leerPago(form);
    const tope = ahorro > c.maxAhorro;
    document.getElementById('calculo').innerHTML = `
      ${lineasPago(c, n.ajustes, 'Ganado', 'Le entregas en mano')}
      ${tope ? `<p class="error">Lo máximo que puede ahorrar en este pago es ${$(c.maxAhorro)}.</p>` : ''}`;
  }

  function modalMonto(tipo, id) {
    const n = L.buscarNino(state, id);
    const saldo = L.resumen(state, id).ahorrado;
    const retiro = tipo === 'retiro';
    abrirModal(`
      <h2>${retiro ? 'Retiro del ahorro de' : 'Abono extra al ahorro de'} ${esc(n.nombre)}</h2>
      <p class="suave">${retiro ? `Tiene ${$(saldo)} ahorrados.` : 'Para dinero que quiere guardar aparte del sueldo (un regalo, por ejemplo).'}</p>
      <form data-form="${tipo}" data-id="${n.id}" class="formulario">
        <label>Fecha<input name="fecha" type="date" value="${L.hoy()}" required></label>
        <label>Monto<input name="monto" type="number" min="100" step="100" inputmode="numeric" ${retiro ? `max="${saldo}"` : ''} required></label>
        <label>${retiro ? '¿Para qué lo retira?' : 'Nota'} (opcional)<input name="nota" maxlength="120"></label>
        <p class="error" id="error-monto"></p>
        <div class="fila fin"><button type="button" class="btn" data-a="cerrar">Cancelar</button>
          <button class="btn primario">${retiro ? 'Registrar retiro' : 'Registrar abono'}</button></div>
      </form>`);
  }

  function modalPin(id) {
    const n = L.buscarNino(state, id);
    abrirModal(`
      <h2>PIN de ${esc(n.nombre)}</h2>
      <p class="suave">Con este PIN ${esc(n.nombre)} entra a ver su cuenta. Elígelo con ${esc(n.nombre)} y que no lo comparta.</p>
      <form data-form="pin" data-id="${n.id}" class="formulario">
        <label>PIN nuevo (4 a 6 números)
          <input name="pin" type="password" inputmode="numeric" maxlength="6" autocomplete="new-password" required></label>
        <label>Repite el PIN
          <input name="pin2" type="password" inputmode="numeric" maxlength="6" autocomplete="new-password" required></label>
        <p class="error" id="error-pin"></p>
        <div class="fila fin"><button type="button" class="btn" data-a="cerrar">Cancelar</button>
          <button class="btn primario">Guardar PIN</button></div>
      </form>`);
  }

  function modalRechazar(id) {
    const n = L.buscarNino(state, id);
    if (!n.retiroSolicitado) return;
    abrirModal(`
      <h2>Rechazar el retiro de ${esc(n.nombre)}</h2>
      <p class="suave">Pidió ${$(n.retiroSolicitado.monto)}${n.retiroSolicitado.motivo ? ` para: ${esc(n.retiroSolicitado.motivo)}` : ''}. ${esc(n.nombre)} verá tu respuesta en su cuenta.</p>
      <form data-form="rechazar" data-id="${n.id}" class="formulario">
        <label>¿Por qué? (opcional)<input name="nota" maxlength="120"></label>
        <div class="fila fin"><button type="button" class="btn" data-a="cerrar">Cancelar</button>
          <button class="btn peligro">Rechazar retiro</button></div>
      </form>`);
  }

  // Resumen de un mes: se elige el mes y se puede copiar o mandar por WhatsApp.
  function modalResumenMes(ninoId, mes) {
    const n = L.buscarNino(state, ninoId);
    if (!n) return;
    const meses = L.mesesDe(state, ninoId);
    const elegido = mes && meses.includes(mes) ? mes : meses[0];
    const texto = L.textoResumenMes(state, ninoId, elegido);
    abrirModal(`
      <h2>Resumen del mes · ${esc(n.nombre)}</h2>
      <label>Mes
        <select data-mes="${n.id}">${meses.map((m) => `<option value="${m}"${m === elegido ? ' selected' : ''}>${esc(L.nombreMes(m))}</option>`).join('')}</select></label>
      <pre class="resumen-mes">${esc(texto.replace(/\*/g, ''))}</pre>
      <div class="fila fin">
        <button class="btn" data-a="cerrar">Cerrar</button>
        <button class="btn" data-a="copiar-resumen" data-id="${n.id}|${elegido}">Copiar</button>
        <a class="btn primario" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(texto)}">Enviar por WhatsApp</a>
      </div>`);
  }

  // En la ventana de pago: según las fotos/tareas, por días trabajados o un monto a mano.
  function modoDePago(n, c) {
    const p = L.periodo(n);
    const marcados = L.diasMarcados(n).length;
    const porDias = marcados > 0;
    return `
      <fieldset class="modo-pago"><legend>¿Cómo se paga este periodo?</legend>
        <label class="casilla"><input type="radio" name="modo" value="auto"${porDias ? '' : ' checked'}> ${c.conFotos ? 'Según las fotos calificadas' : 'Según las tareas marcadas'}</label>
        <label class="casilla"><input type="radio" name="modo" value="dias"${porDias ? ' checked' : ''}> Por días trabajados:
          <input class="corto" name="dias" type="number" min="0" max="${p.diasHabiles}" inputmode="numeric" value="${porDias ? marcados : p.diasHabiles}"> de ${p.diasHabiles}</label>
        ${porDias ? `<p class="suave">Marcaste ${marcados} ${marcados === 1 ? 'día trabajado' : 'días trabajados'} en este periodo.</p>` : ''}
        <label class="casilla"><input type="radio" name="modo" value="monto"> Monto a mano:
          <input class="corto" name="monto" type="number" min="0" step="100" inputmode="numeric" value="${n.sueldo}"></label>
        <p class="suave">Por días se suman los bonos, las extras y las multas; el monto a mano los reemplaza. El diezmo y lo demás se recalculan solos.</p>
      </fieldset>`;
  }

  // Días trabajados del periodo, para ir marcándolos (sirve sobre todo para el pago de cada 4 semanas).
  function bloqueDiasTrabajados(n) {
    const dias = L.diasDelPeriodo(n);
    const marcados = L.diasMarcados(n);
    const hoy = L.hoy();
    const semanas = [];
    for (let i = 0; i < dias.length; i += 6) semanas.push(dias.slice(i, i + 6));
    return `
      <p class="suave">Toca cada día que trabajó (${esc(L.fechaCorta(dias[0]))} al ${esc(L.fechaCorta(dias[dias.length - 1]))}). Al pagar se usa este número.</p>
      <p><strong>${marcados.length} de ${dias.length} días</strong> · ${$(Math.round((n.sueldo * marcados.length) / dias.length / 100) * 100)}</p>
      ${semanas.map((s) => `<div class="dias">${s.map((f) => `
        <button type="button" class="dia${marcados.includes(f) ? ' si' : ''}${f > hoy ? ' futuro' : ''}" data-a="dia-trabajado" data-id="${f}" aria-pressed="${marcados.includes(f) ? 'true' : 'false'}">
          <span>${esc(L.fechaCorta(f).split(',')[0])}</span><b>${f.slice(8)}</b></button>`).join('')}</div>`).join('')}
      <div class="fila"><button class="enlace" data-a="dias-hasta-hoy">Marcar todos hasta hoy</button>
        <button class="enlace peligro" data-a="dias-ninguno">Quitar todos</button></div>`;
  }

  // Corregir un pago, retiro o abono.
  function modalEditar(id) {
    const m = state.movimientos.find((x) => x.id === id);
    if (!m) return;
    const n = L.buscarNino(state, m.ninoId);
    const pago = m.tipo === 'pago';
    abrirModal(`
      <h2>Editar: ${esc(L.nombreTipo(m))} de ${esc(n ? n.nombre : '')}</h2>
      <form data-form="editar" data-id="${m.id}" class="formulario">
        <label>Fecha<input name="fecha" type="date" value="${esc(m.fecha)}" required></label>
        ${pago ? `
        <label>Ganado<input name="ganado" type="number" min="0" step="100" inputmode="numeric" value="${m.ganado}" required></label>
        <label>Ahorro (queda guardado)<input name="ahorro" type="number" min="0" step="100" inputmode="numeric" value="${m.ahorro}" required></label>
        <div class="calculo" id="calculo-editar"></div>
        <p class="suave">Si cambias lo ganado, el diezmo se recalcula al 10% y el comprobante dirá "corregido a mano".</p>`
        : `<label>Monto<input name="monto" type="number" min="100" step="100" inputmode="numeric" value="${m.monto}" required></label>`}
        <label>Nota (opcional)<input name="nota" maxlength="120" value="${esc(m.nota || '')}"></label>
        <p class="error" id="error-editar"></p>
        <div class="fila fin"><button type="button" class="btn" data-a="cerrar">Cancelar</button>
          <button class="btn primario">Guardar cambios</button></div>
      </form>`);
    recalcularEdicion();
  }
  function recalcularEdicion() {
    const form = $modal.querySelector('form[data-form="editar"]');
    const caja = document.getElementById('calculo-editar');
    if (!form || !caja) return;
    const m = state.movimientos.find((x) => x.id === form.dataset.id);
    const ganado = Math.max(0, Math.round(Number(form.elements.ganado.value) || 0));
    const diezmo = ganado === m.ganado ? m.diezmo : Math.round((ganado * L.DIEZMO) / 100) * 100;
    const ahorro = Math.max(0, Math.round(Number(form.elements.ahorro.value) || 0));
    const libre = ganado - diezmo - ahorro;
    caja.innerHTML = `
      <div class="final"><span>En mano</span><b>${$(diezmo + Math.max(0, libre))}</b></div>
      <div class="parte"><span>Diezmo (10%)</span><b>${$(diezmo)}</b></div>
      <div class="parte"><span>Para gastar</span><b>${$(Math.max(0, libre))}</b></div>
      ${libre < 0 ? `<p class="error">Lo máximo que puede ahorrar es ${$(ganado - diezmo)}.</p>` : ''}`;
  }

  // ---------- Comprobante como imagen ----------
  // Las filas del comprobante (las mismas cuentas que lineasPago) para dibujarlas.
  function filasComprobante(m) {
    const filas = [];
    const ajustes = m.ajustes || [];
    for (const t of m.tareas || []) {
      const marca = t.pct != null ? `${t.pct}%` : t.cumplida ? '✓' : '✗';
      filas.push({ tipo: 'tarea', izq: `${marca}  ${t.nombre}${t.extra ? ` (extra ${$(t.extra)})` : ''}`, bien: t.pct != null ? t.pct >= 80 : t.cumplida });
    }
    if ((m.tareas || []).length) filas.push({ tipo: 'espacio' });
    if (!m.manual && (m.porExtras || ajustes.length || m.porDias)) {
      filas.push({ izq: m.porDias ? `Sueldo por días (${m.porDias.dias} de ${m.porDias.total})` : 'Sueldo por tareas', der: $(m.base) });
      if (m.porExtras) filas.push({ izq: 'Tareas extra', der: `+ ${$(m.porExtras)}` });
      for (const a of ajustes) filas.push({ izq: `${a.tipo === 'bono' ? 'Bono' : 'Multa'}${a.motivo ? `: ${a.motivo}` : ''}`, der: `${a.tipo === 'bono' ? '+' : '−'} ${$(a.monto)}` });
    }
    filas.push({ izq: `Ganado${m.manual ? ' (corregido a mano)' : ''}`, der: $(m.ganado), fuerte: true, raya: true });
    filas.push({ izq: 'Ahorro (queda guardado)', der: `− ${$(m.ahorro)}` });
    filas.push({ izq: 'Recibes en mano', der: $(m.diezmo + m.libre), grande: true, raya: true });
    filas.push({ izq: '· Diezmo (10%), para la iglesia', der: $(m.diezmo), suave: true });
    filas.push({ izq: '· Para gastar', der: $(m.libre), suave: true });
    return filas;
  }

  function dibujarComprobante(m) {
    const n = L.buscarNino(state, m.ninoId);
    const filas = filasComprobante(m);
    const ancho = 1080;
    const margen = 72;
    const altoFila = (f) => (f.tipo === 'espacio' ? 18 : f.grande ? 78 : f.tipo === 'tarea' ? 50 : 60);
    const alto = 330 + filas.reduce((s, f) => s + altoFila(f), 0) + 170 + (m.nota ? 70 : 0);
    const lienzo = document.createElement('canvas');
    lienzo.width = ancho; lienzo.height = alto;
    const g = lienzo.getContext('2d');
    const fuente = (peso, tam) => `${peso} ${tam}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
    const recortar = (texto, max) => {
      let t = texto;
      while (t.length > 1 && g.measureText(t).width > max) t = t.slice(0, -2);
      return t === texto ? t : `${t}…`;
    };
    // Fondo y cabecera con el color del niño
    g.fillStyle = '#f4f5f9'; g.fillRect(0, 0, ancho, alto);
    g.fillStyle = n.color || '#2f6fed'; g.fillRect(0, 0, ancho, 230);
    g.fillStyle = '#fff';
    g.font = fuente(600, 34); g.fillText('Comprobante de pago · Mi Sueldo', margen, 78);
    g.font = fuente(800, 76); g.fillText(recortar(n.nombre, ancho - 2 * margen), margen, 160);
    g.font = fuente(500, 32); g.fillText(L.fechaLarga(m.fecha), margen, 208);
    // Filas
    let y = 300;
    for (const f of filas) {
      const h = altoFila(f);
      if (f.tipo === 'espacio') { y += h; continue; }
      if (f.raya) { g.fillStyle = '#d5d9e3'; g.fillRect(margen, y - 6, ancho - 2 * margen, 2); y += 10; }
      const base = y + h * 0.62;
      if (f.tipo === 'tarea') {
        g.font = fuente(500, 34);
        g.fillStyle = f.bien ? '#12805c' : '#b42318';
        g.fillText(recortar(f.izq, ancho - 2 * margen), margen, base);
      } else {
        g.font = fuente(f.grande ? 800 : f.fuerte ? 700 : 500, f.grande ? 50 : f.suave ? 32 : 38);
        g.fillStyle = f.suave ? '#667085' : '#1f2a44';
        g.textAlign = 'right';
        const anchoDer = g.measureText(f.der).width;
        g.fillText(f.der, ancho - margen, base);
        g.textAlign = 'left';
        g.fillText(recortar(f.izq, ancho - 2 * margen - anchoDer - 30), margen + (f.suave ? 24 : 0), base);
      }
      y += h;
    }
    // Pie: total ahorrado y nota
    y += 30;
    g.fillStyle = '#fff'; g.fillRect(margen - 20, y, ancho - 2 * (margen - 20), 100);
    g.fillStyle = '#667085'; g.font = fuente(500, 32); g.fillText('Total ahorrado hoy', margen + 10, y + 62);
    g.fillStyle = '#1f2a44'; g.font = fuente(800, 44); g.textAlign = 'right';
    g.fillText($(L.resumen(state, n.id).ahorrado), ancho - margen - 10, y + 66); g.textAlign = 'left';
    y += 130;
    if (m.nota) { g.fillStyle = '#667085'; g.font = fuente(500, 30); g.fillText(recortar(m.nota, ancho - 2 * margen), margen, y + 20); }
    return lienzo;
  }

  let imagenComprobante = null; // { file, url } del comprobante abierto
  function modalComprobante(movId) {
    const m = state.movimientos.find((x) => x.id === movId);
    if (!m) return;
    const n = L.buscarNino(state, m.ninoId);
    const lienzo = dibujarComprobante(m);
    const url = lienzo.toDataURL('image/png');
    const corto = `Comprobante de pago de ${n.nombre} · ${L.fechaLarga(m.fecha)}: recibes ${$(m.diezmo + m.libre)} (diezmo ${$(m.diezmo)} + para gastar ${$(m.libre)}) y ahorraste ${$(m.ahorro)}.`;
    imagenComprobante = { url, file: null, texto: corto };
    lienzo.toBlob((b) => {
      if (b && imagenComprobante && imagenComprobante.url === url) {
        imagenComprobante.file = new File([b], `comprobante-${n.nombre}-${m.fecha}.png`.replace(/\s+/g, '-'), { type: 'image/png' });
      }
    }, 'image/png');
    const tel = esAdmin() && n.telefono;
    abrirModal(`
      <img class="imagen-comprobante" src="${url}" alt="Comprobante de pago de ${esc(n.nombre)} del ${esc(L.fechaLarga(m.fecha))}">
      <div class="fila fin acciones-comprobante">
        <button class="btn" data-a="cerrar">Cerrar</button>
        <button class="btn" data-a="descargar-comprobante">Descargar</button>
        <button class="btn primario" data-a="compartir-comprobante">Enviar imagen</button>
      </div>
      ${tel ? `<p class="suave">Para mandarla a ${esc(n.nombre)}: toca <strong>Enviar imagen</strong> y elige WhatsApp y su chat, o
        <a class="enlace" target="_blank" rel="noopener" href="https://wa.me/57${esc(n.telefono)}?text=${encodeURIComponent(corto)}">abre su chat</a> y pega la imagen descargada.</p>`
        : esAdmin() ? `<p class="suave">Guarda el WhatsApp de ${esc(n.nombre)} en Ver cuenta → Datos para abrir su chat desde aquí.</p>` : ''}
      <button class="enlace" data-a="copiar" data-id="${m.id}">Copiar como texto</button>`);
  }

  function descargarComprobante() {
    if (!imagenComprobante) return;
    const a = document.createElement('a');
    a.href = imagenComprobante.url;
    a.download = imagenComprobante.file ? imagenComprobante.file.name : 'comprobante.png';
    a.click();
  }
  function compartirComprobante() {
    const c = imagenComprobante;
    if (!c) return;
    // En el celular abre el menú de compartir (WhatsApp, etc.); si no se puede, se descarga.
    if (c.file && navigator.canShare && navigator.canShare({ files: [c.file] })) {
      navigator.share({ files: [c.file], text: c.texto }).catch(() => {});
    } else {
      descargarComprobante();
      aviso('Imagen descargada: adjúntala en WhatsApp');
    }
  }

  // ---------- Dibujar ----------
  function render() {
    let html;
    if (!S.configurada) html = '<main class="centro"><h1 class="marca">Mi Sueldo</h1><p class="suave">Falta configurar la conexión en js/config.js.</p></main>';
    else if (ui.cargando) html = '<main class="centro"><h1 class="marca">Mi Sueldo</h1><p class="suave">Cargando…</p></main>';
    else if (ui.fallo) {
      html = `<main class="centro"><h1 class="marca">Mi Sueldo</h1>
        <p class="suave">No se pudo conectar. Revisa tu conexión a internet.</p>
        <button class="btn primario" data-a="reintentar">Reintentar</button></main>`;
    } else if (!ui.portada.configurada) html = vistaCrearPin();
    else if (ui.portada.requiereCodigo) html = vistaCodigo();
    else if (!ui.sesion) html = ui.perfil ? vistaPin() : vistaPerfiles();
    else if (ui.debePin) html = vistaPinNuevo();
    else if (ui.sesion.rol === 'admin' && !ui.tieneCodigo) html = vistaCrearCodigo();
    else if (ui.sesion.rol === 'nino') html = vistaNino(ui.sesion.id, false);
    else if (ui.pantalla === 'nino') html = vistaNino(ui.ninoId, true);
    else if (ui.pantalla === 'ajustes') html = vistaAjustes();
    else if (ui.pantalla === 'revisar') html = vistaRevisar();
    else html = vistaInicio();
    $app.innerHTML = html;
    ui.error = '';
    const foco = $app.querySelector('[autofocus]');
    if (foco) foco.focus();
    cargarFotos();
  }
  const ninoActual = () => L.buscarNino(state, ui.ninoId);

  // ---------- Clics ----------
  const acciones = {
    perfil: (id) => { ui.perfil = id; },
    'volver-perfiles': () => { ui.perfil = null; },
    salir: () => {
      S.salir(); ui.sesion = null; state = null; ui.perfil = null; ui.pantalla = 'inicio'; ui.sim = {}; evid = [];
      ui.debePin = false; ui.pinAnterior = '';
      cerrarModal(); arrancar();
      return false;
    },
    reintentar: () => { arrancar(); return false; },
    'cerrar-todo': () => {
      confirmar('¿Cerrar la sesión en todos los demás dispositivos? Tendrán que escribir el código de familia y su PIN otra vez.', 'Cerrar sesiones', () => {
        S.cerrarTodo().then(
          (r) => aviso(r.ok ? 'Listo: solo este dispositivo sigue dentro' : 'No se pudo. Vuelve a entrar e inténtalo.'),
          () => aviso('No hay conexión. Intenta de nuevo.'));
      });
      return false;
    },
    inicio: () => { ui.pantalla = 'inicio'; },
    ajustes: () => { ui.pantalla = 'ajustes'; },
    'ver-nino': (id) => { ui.pantalla = 'nino'; ui.ninoId = id; ui.tab = 'movimientos'; ui.sim = {}; },
    tab: (id) => { ui.tab = id; },
    pagar: (id) => { modalPagar(id); return false; },
    retiro: (id) => { modalMonto('retiro', id); return false; },
    abono: (id) => { modalMonto('abono', id); return false; },
    pin: (id) => { modalPin(id); return false; },
    'marcar-tarea': (id) => {
      const n = esAdmin() ? ninoActual() : state.ninos[0];
      const t = n && n.tareas.find((x) => x.id === id);
      if (!t) return false;
      t.hecha = !t.hecha;
      if (esAdmin()) guardar(); else enviarAccionNino({ tipo: 'tarea', tareaId: id, hecha: t.hecha });
    },
    'aprobar-retiro': (id) => {
      try { L.resolverRetiro(state, id, true); } catch (e) { aviso(e.message); return false; }
      guardar(); aviso('Retiro aprobado y registrado');
    },
    'rechazar-retiro': (id) => { modalRechazar(id); return false; },
    'cancelar-retiro': () => {
      state.ninos[0].retiroSolicitado = null;
      enviarAccionNino({ tipo: 'retiro', monto: null });
    },
    'marcar-todas': () => {
      $modal.querySelectorAll('input[name=tarea]').forEach((i) => { i.checked = true; });
      recalcular();
      return false;
    },
    instalar: () => { if (instalar) instalar.prompt(); instalar = null; },
    comprobante: (id) => { modalComprobante(id); return false; },
    cerrar: () => { cerrarModal(); return false; },
    confirmar: () => { const f = alConfirmar; cerrarModal(); if (f) f(); },
    'compartir-comprobante': () => { compartirComprobante(); return false; },
    'descargar-comprobante': () => { descargarComprobante(); return false; },
    copiar: (id) => {
      const m = state.movimientos.find((x) => x.id === id);
      navigator.clipboard.writeText(L.textoComprobante(state, m)).then(
        () => aviso('Comprobante copiado'), () => aviso('No se pudo copiar'));
      return false;
    },
    interes: () => {
      const hechos = L.aplicarInteres(state);
      guardar();
      aviso(hechos.length ? `Interés pagado a ${hechos.length} ${hechos.length === 1 ? 'cuenta' : 'cuentas'}` : 'No había interés por pagar');
    },
    'editar-mov': (id) => { modalEditar(id); return false; },
    'borrar-mov': (id) => {
      confirmar('¿Eliminar este movimiento? Los totales se recalculan.', 'Eliminar', () => {
        L.eliminarMovimiento(state, id); guardar(); render();
      });
      return false;
    },
    'borrar-tarea': (id) => { const n = ninoActual(); n.tareas = n.tareas.filter((t) => t.id !== id); guardar(); },
    'borrar-ajuste': (id) => { const n = ninoActual(); n.ajustes = (n.ajustes || []).filter((a) => a.id !== id); guardar(); },
    'borrar-meta': (id) => { const n = ninoActual(); n.metas = n.metas.filter((m) => m.id !== id); guardar(); },
    'resumen-mes': (id) => { modalResumenMes(esAdmin() ? id : state.ninos[0].id); return false; },
    'copiar-resumen': (id) => {
      const [ninoId, mes] = String(id).split('|');
      if (!esAdmin() && ninoId !== state.ninos[0].id) return false;
      navigator.clipboard.writeText(L.textoResumenMes(state, ninoId, mes)).then(
        () => aviso('Resumen copiado'), () => aviso('No se pudo copiar'));
      return false;
    },
    recordatorio: () => {
      const url = location.origin + location.pathname;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([L.recordatorioIcs(L.hoy(), 8, url)], { type: 'text/calendar' }));
      a.download = 'mi-sueldo-sabados.ics';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      aviso('Abre el archivo descargado para agregarlo a tu calendario');
      return false;
    },
    revisar: () => { cerrarModal(); ui.pantalla = 'revisar'; window.scrollTo(0, 0); },
    actualizar: () => { cargarEvid().then(() => aviso('Actualizado')); return false; },
    foto: (id) => { modalCamara(id); return false; },
    'tomar-foto': (id) => { tomarFoto(id); return false; },
    'repetir-foto': () => { repetirFoto(); return false; },
    'enviar-foto': (id) => { enviarFoto(id); return false; },
    vistas: () => {
      const ids = evid.filter((e) => e.nino === ui.sesion.id && e.pct != null && !e.vista).map((e) => e.id);
      evid.forEach((e) => { if (ids.includes(e.id)) e.vista = true; });
      if (ids.length) S.marcarVistas(ids).catch(() => {});
    },
    'dia-trabajado': (fecha) => {
      const n = ninoActual();
      const lista = n.diasTrabajados || [];
      n.diasTrabajados = lista.includes(fecha) ? lista.filter((f) => f !== fecha) : lista.concat(fecha).sort();
      guardar();
    },
    'dias-hasta-hoy': () => {
      const n = ninoActual();
      const hoy = L.hoy();
      const nuevos = L.diasDelPeriodo(n).filter((f) => f <= hoy);
      n.diasTrabajados = [...new Set((n.diasTrabajados || []).concat(nuevos))].sort();
      guardar();
    },
    'dias-ninguno': () => {
      const n = ninoActual();
      const delPeriodo = new Set(L.diasDelPeriodo(n));
      n.diasTrabajados = (n.diasTrabajados || []).filter((f) => !delPeriodo.has(f));
      guardar();
    },
    'borrar-criterio': (id) => {
      const [tareaId, i] = String(id).split('|');
      const t = ninoActual().tareas.find((x) => x.id === tareaId);
      if (t && t.criterios) { t.criterios.splice(Number(i), 1); guardar(); }
    },
    respaldo: () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' }));
      a.download = `mi-sueldo-respaldo-${L.hoy()}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
      return false;
    },
  };
  // Lo que un niño puede tocar en su sesión; el resto es solo del administrador.
  const PERMITIDO_NINO = ['salir', 'comprobante', 'cerrar', 'copiar', 'compartir-comprobante', 'descargar-comprobante', 'marcar-tarea', 'cancelar-retiro', 'resumen-mes', 'copiar-resumen',
    'foto', 'tomar-foto', 'repetir-foto', 'enviar-foto', 'vistas'];
  const SOLO_NINO = ['cancelar-retiro', 'foto', 'tomar-foto', 'repetir-foto', 'enviar-foto', 'vistas'];
  const SIN_SESION = ['perfil', 'volver-perfiles', 'reintentar', 'instalar'];

  document.addEventListener('click', (ev) => {
    const el = ev.target.closest('[data-a]');
    if (!el) return;
    const a = el.dataset.a;
    if (a === 'cerrar-fondo') { if (ev.target === el) cerrarModal(); return; }
    if (!acciones[a]) return;
    if (!ui.sesion && !SIN_SESION.includes(a)) return;
    if (ui.sesion && !esAdmin() && !PERMITIDO_NINO.includes(a)) return;
    if (esAdmin() && SOLO_NINO.includes(a)) return;
    if (acciones[a](el.dataset.id) !== false) render();
  });

  $modal.addEventListener('input', (ev) => {
    const nombre = ev.target.name;
    if ((nombre === 'dias' || nombre === 'monto') && ev.target.closest('form[data-form="pagar"]')) {
      const radio = ev.target.closest('form').querySelector(`input[name=modo][value="${nombre}"]`);
      if (radio) radio.checked = true;
    }
  });
  $modal.addEventListener('input', recalcular);
  $modal.addEventListener('input', recalcularEdicion);
  // Revisión: al marcar criterios se propone el porcentaje; el dinero se actualiza al escribir.
  $app.addEventListener('input', (ev) => {
    const form = ev.target.closest('form[data-form="calificar"]');
    if (!form) return;
    if (ev.target.name === 'criterio') {
      const todos = form.querySelectorAll('input[name=criterio]');
      const si = form.querySelectorAll('input[name=criterio]:checked');
      form.elements.pct.value = Math.round((si.length / todos.length) * 100);
    }
    const p = form.querySelector('.valor-foto');
    const pct = Math.max(0, Math.min(100, Number(form.elements.pct.value) || 0));
    p.innerHTML = valorTexto(Number(p.dataset.maximo), pct);
  });

  // Cambiar de mes en el resumen.
  $modal.addEventListener('change', (ev) => {
    const sel = ev.target.closest('select[data-mes]');
    if (sel && ui.sesion) modalResumenMes(sel.dataset.mes, sel.value);
  });

  // ---------- Formularios ----------
  const formularios = {
    codigo: (d) => S.conCodigo(d.codigo.trim()).then((r) => {
      if (!r.ok) return r.error === 'bloqueado' ? esperar(r) : 'Ese no es el código de familia.';
      arrancar();
      return false;
    }),
    'pin-nuevo': (d) => {
      if (!pinAdminValido(d.pin)) return 'El PIN debe tener exactamente 6 números.';
      if (d.pin !== d.pin2) return 'Los dos PIN no coinciden.';
      return S.ponerPin('admin', d.pin, ui.pinAnterior).then((r) => {
        if (!r.ok) return r.error === 'bloqueado' ? esperar(r) : 'No se pudo cambiar. Sal y vuelve a entrar.';
        return S.entrar('admin', d.pin).then((e) => {
          if (!e.ok) { acciones.salir(); return false; }
          aplicarEntrada(e); aviso('PIN cambiado');
        });
      });
    },
    'crear-codigo': (d) => {
      if (!codigoValido(d.codigo.trim())) return 'Usa de 6 a 20 letras o números, sin espacios ni tildes.';
      return S.ponerCodigo(d.codigo.trim()).then((r) => {
        if (!r.ok) return r.error === 'sesion' ? 'Tu sesión venció. Sal y vuelve a entrar.' : 'No se pudo guardar el código.';
        ui.tieneCodigo = true; aviso('Código de familia guardado');
      });
    },
    'cambiar-codigo': (d, form) => {
      const error = (texto) => { document.getElementById('error-cambiar-codigo').textContent = texto; return false; };
      if (!codigoValido(d.codigo.trim())) return error('Usa de 6 a 20 letras o números, sin espacios ni tildes.');
      return S.ponerCodigo(d.codigo.trim()).then((r) => {
        if (!r.ok) return error('No se pudo cambiar. Vuelve a entrar e inténtalo.');
        form.reset(); aviso('Código cambiado. Los demás dispositivos lo pedirán de nuevo.');
        return false;
      }, () => error('No hay conexión. Intenta de nuevo.'));
    },
    'cambiar-pin': (d) => {
      const error = (texto) => { document.getElementById('error-cambiar-pin').textContent = texto; return false; };
      if (!pinAdminValido(d.pin)) return error('El PIN nuevo debe tener exactamente 6 números.');
      if (d.pin !== d.pin2) return error('Los dos PIN nuevos no coinciden.');
      return S.ponerPin('admin', d.pin, d.actual).then((r) => {
        if (!r.ok) return error(r.error === 'bloqueado' ? esperar(r) : r.error === 'pin' ? 'Tu PIN actual no es ese.' : 'No se pudo cambiar. Vuelve a entrar e inténtalo.');
        // Cambiar el PIN cierra todas las sesiones del administrador: se entra de nuevo con el PIN nuevo.
        return S.entrar('admin', d.pin).then((e) => {
          if (!e.ok) { acciones.salir(); return false; }
          aplicarEntrada(e); ui.pantalla = 'ajustes'; aviso('PIN cambiado');
        });
      }, () => error('No hay conexión. Intenta de nuevo.'));
    },
    'crear-pin': (d) => {
      if (!pinAdminValido(d.pin)) return 'El PIN debe tener exactamente 6 números.';
      if (d.pin !== d.pin2) return 'Los dos PIN no coinciden.';
      return S.crear(d.pin).then((r) => {
        if (!r.ok) return r.error === 'existe' ? 'Esta app ya tiene administrador. Recarga la página.' : 'No se pudo crear el PIN.';
        aplicarEntrada(r);
        return S.perfiles().then((p) => { ui.portada = p; });
      });
    },
    entrar: (d) => S.entrar(ui.perfil, d.pin).then((r) => {
      if (r.error === 'dispositivo') { arrancar(); return false; } // este dispositivo dejó de ser de confianza
      if (!r.ok) return r.error === 'bloqueado' ? esperar(r) : 'PIN incorrecto.';
      aplicarEntrada(r);
      if (r.debePin) ui.pinAnterior = d.pin;
      ui.perfil = null;
    }),
    pagar: (d, form) => {
      const { n, cumplidasIds, ahorro, ajustePago, c } = leerPago(form);
      if (ahorro > c.maxAhorro) return false; // el aviso ya está en pantalla
      const mov = L.registrarPago(state, n.id, { fecha: d.fecha, cumplidasIds, ahorro, nota: d.nota.trim(), evid, ajustePago });
      guardar(); render(); modalComprobante(mov.id);
      return false;
    },
    'pedir-retiro': (d) => {
      const n = state.ninos[0];
      const monto = Number(d.monto);
      const motivo = d.motivo.trim();
      if (!L.accionNino(state, n.id, { tipo: 'retiro', monto, motivo })) {
        aviso('Revisa el monto: no puede ser mayor que tu ahorro.');
        return false;
      }
      enviarAccionNino({ tipo: 'retiro', monto, motivo });
      aviso('Solicitud enviada');
    },
    rechazar: (d, form) => {
      try { L.resolverRetiro(state, form.dataset.id, false, d.nota.trim()); } catch (e) { aviso(e.message); }
      guardar(); cerrarModal(); aviso('Retiro rechazado');
    },
    ahorro: (d) => {
      const n = state.ninos[0];
      const monto = Number(d.monto);
      if (!Number.isInteger(monto) || monto < 0 || monto > n.sueldo) return 'Escribe un monto entre 0 y tu sueldo.';
      n.ahorroPropuesto = monto;
      enviarAccionNino({ tipo: 'ahorro', monto });
      aviso('Ahorro guardado');
    },
    pin: (d, form) => {
      const error = (texto) => { document.getElementById('error-pin').textContent = texto; return false; };
      if (!pinValido(d.pin)) return error('El PIN debe tener de 4 a 6 números.');
      if (d.pin !== d.pin2) return error('Los dos PIN no coinciden.');
      const id = form.dataset.id;
      return S.ponerPin(id, d.pin).then((r) => {
        if (!r.ok) return error(r.error === 'sesion' ? 'Tu sesión venció. Sal y vuelve a entrar.' : 'No se pudo guardar el PIN. Intenta de nuevo.');
        if (!conPin.includes(id)) conPin.push(id);
        cerrarModal(); aviso('PIN guardado');
      }, () => error('No hay conexión. Intenta de nuevo.'));
    },
    retiro: (d, form) => movimientoMonto(L.registrarRetiro, d, form, 'Retiro registrado'),
    abono: (d, form) => movimientoMonto(L.registrarAbono, d, form, 'Abono registrado'),
    nino: (d) => {
      L.agregarNino(state, Object.assign({}, d, { nombre: d.nombre.trim() }));
      guardar(); ui.pantalla = 'inicio'; aviso('Niño agregado. Créale su PIN en Ver cuenta → Datos.');
    },
    editar: (d, form) => {
      try {
        L.editarMovimiento(state, form.dataset.id, d);
      } catch (e) {
        document.getElementById('error-editar').textContent = e.message;
        return false;
      }
      guardar(); cerrarModal(); aviso('Movimiento actualizado');
    },
    tarea: (d) => {
      const criterios = String(d.criterios || '').split(',').map((c) => c.trim()).filter(Boolean).slice(0, 10);
      ninoActual().tareas.push({ id: L.uid(), nombre: d.nombre.trim(), criterios });
      guardar();
    },
    criterio: (d, form) => {
      const t = ninoActual().tareas.find((x) => x.id === form.dataset.id);
      const texto = d.texto.trim();
      if (!t || !texto) return false;
      t.criterios = (t.criterios || []).concat(texto).slice(0, 10);
      guardar();
    },
    calificar: (d, form) => {
      const pct = Math.round(Number(d.pct));
      if (!(pct >= 0 && pct <= 100)) { aviso('El porcentaje va de 0 a 100.'); return false; }
      const criterios = [...form.querySelectorAll('input[name=criterio]:checked')].map((i) => i.value);
      return S.calificar(Number(form.dataset.id), pct, criterios, d.comentario.trim()).then((r) => {
        if (!r.ok) { aviso(r.error === 'sesion' ? 'Tu sesión venció. Vuelve a entrar.' : 'No se pudo guardar la calificación.'); return false; }
        aviso(`Calificada con ${pct}%`);
        return cargarEvid().then(() => false);
      });
    },
    'tarea-extra': (d) => {
      const bono = Number(d.bono);
      if (!(bono > 0)) { aviso('Escribe cuánto paga la tarea extra.'); return false; }
      ninoActual().tareas.push({ id: L.uid(), nombre: d.nombre.trim(), bono });
      guardar();
    },
    ajuste: (d) => {
      const monto = Number(d.monto);
      if (!(monto > 0) || !['bono', 'multa'].includes(d.tipo)) { aviso('Escribe un monto mayor que cero.'); return false; }
      const n = ninoActual();
      n.ajustes = (n.ajustes || []).concat({ id: L.uid(), tipo: d.tipo, monto, motivo: d.motivo.trim(), fecha: L.hoy() });
      guardar(); aviso(d.tipo === 'bono' ? 'Bono agregado al próximo pago' : 'Multa agregada al próximo pago');
    },
    meta: (d) => {
      ninoActual().metas.push({ id: L.uid(), nombre: d.nombre.trim(), precio: Number(d.precio) }); guardar();
    },
    datos: (d) => {
      if (d.pin && !pinValido(d.pin)) return 'El PIN debe tener de 4 a 6 números.';
      const telefono = d.telefono.trim() ? L.telefonoValido(d.telefono) : '';
      if (telefono === null) return 'El WhatsApp debe tener 10 números y empezar por 3 (por ejemplo 3001234567).';
      const n = ninoActual();
      Object.assign(n, {
        nombre: d.nombre.trim(), sueldo: Number(d.sueldo), frecuencia: d.frecuencia,
        ahorroSugerido: Number(d.ahorroSugerido), proximoPago: d.proximoPago, telefono,
      });
      guardar();
      if (!d.pin) { aviso('Datos guardados'); return; }
      return S.ponerPin(n.id, d.pin).then((r) => {
        if (!r.ok) return 'Los datos se guardaron, pero no se pudo guardar el PIN.';
        if (!conPin.includes(n.id)) conPin.push(n.id);
        aviso('Datos y PIN guardados');
      });
    },
    ajustes: (d) => {
      const c = state.config;
      c.adminNombre = d.adminNombre.trim() || c.adminNombre;
      c.interesActivo = d.interesActivo === 'on';
      c.interesMensual = Number(d.interesMensual) || 0;
      guardar(); aviso('Ajustes guardados');
    },
  };
  const FORMULARIOS_LIBRES = ['crear-pin', 'entrar', 'codigo'];
  const FORMULARIOS_NINO = ['ahorro', 'pedir-retiro'];

  function movimientoMonto(operacion, d, form, mensaje) {
    try {
      operacion(state, form.dataset.id, { fecha: d.fecha, monto: Number(d.monto), nota: d.nota.trim() });
    } catch (e) {
      document.getElementById('error-monto').textContent = e.message;
      return false;
    }
    guardar(); cerrarModal(); aviso(mensaje);
  }

  document.addEventListener('submit', (ev) => {
    const form = ev.target.closest('form[data-form]');
    if (!form) return;
    ev.preventDefault();
    const nombre = form.dataset.form;
    const deNino = Boolean(ui.sesion) && !esAdmin() && FORMULARIOS_NINO.includes(nombre);
    if (!FORMULARIOS_LIBRES.includes(nombre) && !esAdmin() && !deNino) return;
    if (esAdmin() && FORMULARIOS_NINO.includes(nombre)) return;
    if (!formularios[nombre]) return;
    const datos = Object.fromEntries(new FormData(form));
    const boton = form.querySelector('button:not([type=button])');
    if (boton) boton.disabled = true;
    Promise.resolve()
      .then(() => formularios[nombre](datos, form))
      .catch((e) => (/^nube [45]/.test(e && e.message) ? 'El servidor rechazó la operación. Intenta de nuevo; si sigue pasando, avisa para revisarlo.' : 'No hay conexión. Intenta de nuevo.'))
      .then((resultado) => {
        if (boton) boton.disabled = false;
        if (resultado === false) return;
        if (typeof resultado === 'string') ui.error = resultado;
        render();
      });
  });

  // Restaurar un respaldo (solo el administrador ve este control).
  document.addEventListener('change', (ev) => {
    if (!ev.target.matches('[data-restaurar]') || !esAdmin()) return;
    const archivo = ev.target.files[0];
    if (!archivo) return;
    archivo.text().then((texto) => {
      let datos;
      try { datos = JSON.parse(texto); } catch (e) { datos = null; }
      if (!datos || !Array.isArray(datos.ninos) || !Array.isArray(datos.movimientos) || !datos.config) {
        aviso('Ese archivo no es un respaldo válido'); return;
      }
      confirmar('¿Reemplazar todos los datos actuales por los del respaldo?', 'Reemplazar', () => {
        state = datos; guardar(); render(); aviso('Respaldo restaurado (los PIN no cambian)');
      });
    });
  });

  // Gráfica: al pasar el cursor o tocar, se marca el punto más cercano y se lee abajo.
  function leerGrafica(ev) {
    const svg = ev.target.closest && ev.target.closest('svg[data-grafica]');
    if (!svg) return;
    const pts = JSON.parse(svg.dataset.grafica);
    const caja = svg.getBoundingClientRect();
    const px = ((ev.clientX - caja.left) / caja.width) * svg.viewBox.baseVal.width;
    const p = pts.reduce((a, b) => (Math.abs(b.x - px) < Math.abs(a.x - px) ? b : a));
    const cursor = svg.querySelector('.cursor');
    const activo = svg.querySelector('.punto.activo');
    cursor.setAttribute('x1', p.x); cursor.setAttribute('x2', p.x);
    activo.setAttribute('cx', p.x); activo.setAttribute('cy', p.y);
    const lectura = svg.parentElement.querySelector('[data-lectura]');
    if (lectura) lectura.textContent = p.t;
  }
  $app.addEventListener('pointermove', leerGrafica);
  $app.addEventListener('pointerdown', leerGrafica);

  // El simulador se recalcula al escribir, sin redibujar la pantalla (para no perder el cursor).
  $app.addEventListener('input', (ev) => {
    const campo = ev.target.dataset.sim;
    if (!campo || !ui.sesion) return;
    ui.sim[campo] = Number(ev.target.value);
    const n = esAdmin() ? ninoActual() : state.ninos[0];
    const destino = document.getElementById('simulador');
    if (n && destino) destino.innerHTML = resultadoSimulador(n, L.resumen(state, n.id));
  });

  // Al volver a la app, un niño ve su cuenta al día.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    revisarInactividad();
    if (!ui.sesion || esAdmin() || $modal.innerHTML) return;
    S.reanudar().then((r) => { if (r && r.ok) { aplicarEntrada(r); render(); } }).catch(() => {});
  });

  arrancar();
})();
