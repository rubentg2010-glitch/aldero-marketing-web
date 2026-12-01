/* Panel del equipo de Aldero Marketing. */
(function () {
  "use strict";
  var API = "/api/equipo";
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var st = { yo: null, op: null, vista: "hoy", filtros: { resultado: "", q: "", usuario: "", estado: "" }, resumen: null, usuarios: [] };

  var CLASE = { "Cita agendada": "cita", "Volver a llamar": "volver", "No contesta": "nocontesta", "No interesa": "nointeresa", "Ya tiene quien se la haga": "yatiene" };
  var CLASE_CITA = { "Pendiente": "pendiente", "Venta": "venta", "No compra": "nocompra", "No se presentó": "noshow" };
  var ICO = {
    hoy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>',
    nueva: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
    llamadas: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2Z"/></svg>',
    citas: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>',
    equipo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><circle cx="17" cy="9" r="2.6"/><path d="M16 14.2a5 5 0 0 1 5.5 5.8"/></svg>',
    buscar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/></svg>',
    resumen: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M5 20V11M12 20V5M19 20v-6"/></svg>'
  };

  // ---------- Utilidades ----------
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function api(ruta, opt) {
    opt = opt || {};
    var init = { method: opt.method || "GET", credentials: "same-origin", headers: {} };
    if (opt.body !== undefined) { init.headers["Content-Type"] = "application/json"; init.body = JSON.stringify(opt.body); }
    return fetch(API + ruta, init).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (r.status === 401 && ruta !== "/entrar") { mostrarLogin(); }
        j._status = r.status; j._ok = r.ok; return j;
      });
    }, function () { return { _ok: false, _status: 0, error: "Sin conexión. Revisa tu internet." }; });
  }
  function toast(t) {
    var el = $("#toast"); el.textContent = t; el.hidden = false;
    clearTimeout(toast._t); toast._t = setTimeout(function () { el.hidden = true; }, 2600);
  }
  function hoy() { var d = new Date(); return iso(d); }
  function iso(d) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
  function masDias(n) { var d = new Date(); d.setDate(d.getDate() + n); return iso(d); }
  function lunesQueViene() { var d = new Date(); var n = (8 - d.getDay()) % 7 || 7; d.setDate(d.getDate() + n); return iso(d); }
  function fecha(f) {
    if (!f) return "";
    var p = f.split("-").map(Number); var d = new Date(p[0], p[1] - 1, p[2]);
    var h = hoy(), m = masDias(1), a = masDias(-1);
    if (f === h) return "hoy"; if (f === m) return "mañana"; if (f === a) return "ayer";
    return d.toLocaleDateString("es-ES", { weekday: "short", day: "numeric", month: "short" });
  }
  function hace(ts) {
    var s = (Date.now() - ts) / 1000;
    if (s < 60) return "ahora"; if (s < 3600) return "hace " + Math.floor(s / 60) + " min";
    if (s < 86400) return "hace " + Math.floor(s / 3600) + " h";
    return new Date(ts).toLocaleDateString("es-ES", { day: "numeric", month: "short" });
  }
  function euros(n) { return Number(n || 0).toLocaleString("es-ES", { style: "currency", currency: "EUR" }); }
  function tel(t) { return "tel:" + String(t).replace(/[^\d+]/g, ""); }
  function admin() { return st.yo && st.yo.rol === "admin"; }
  function pillRes(r) { return '<span class="pill p-' + (CLASE[r] || "") + '">' + esc(r) + "</span>"; }
  function pillCita(e) { e = e || "Pendiente"; return '<span class="pill p-' + (CLASE_CITA[e] || "") + '">' + (e === "Pendiente" ? "Cita pendiente" : esc(e)) + "</span>"; }

  // ---------- Arranque ----------
  document.addEventListener("click", function (e) {
    if (e.target.closest("[data-cerrar]")) cerrarModal();
  });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !$("#modal").hidden) cerrarModal(); });

  $("#f-login").addEventListener("submit", function (e) {
    e.preventDefault();
    var f = e.target, err = $("#login-error"), b = f.querySelector("button");
    err.hidden = true; b.disabled = true; b.textContent = "Entrando…";
    api("/entrar", { method: "POST", body: { nombre: f.nombre.value, pin: f.pin.value } }).then(function (r) {
      b.disabled = false; b.textContent = "Entrar";
      if (!r._ok) { err.textContent = r.error || "No se ha podido entrar."; err.hidden = false; f.pin.value = ""; f.pin.focus(); return; }
      f.pin.value = "";
      iniciar();
    });
  });
  $("#salir").addEventListener("click", function () {
    api("/salir", { method: "POST" }).then(mostrarLogin);
  });

  function mostrarLogin() {
    st.yo = null;
    if (latidoT) { clearInterval(latidoT); latidoT = null; }
    $("#arranque").hidden = true; $("#app").hidden = true; $("#login").hidden = false;
    cerrarModal();
    setTimeout(function () { var i = $("#f-login").nombre; if (!i.value) i.focus(); else $("#f-login").pin.focus(); }, 50);
  }

  function iniciar() {
    api("/yo").then(function (r) {
      $("#arranque").hidden = true;
      if (!r._ok) { if (r._status !== 401) mostrarLogin(); return; }
      st.yo = r.yo; st.op = r.opciones;
      $("#login").hidden = true; $("#app").hidden = false;
      $("#yo-nombre").textContent = st.yo.nombre + (admin() ? " · admin" : "");
      var h = (location.hash || "").replace("#", "");
      ir(vistas()[h] ? h : (admin() ? "citas" : "hoy"));
      cargarResumen();
      if (!admin()) latir();
    });
  }

  var latidoT = null;
  function latir() {
    if (latidoT) return;
    var enviar = function () { if (st.yo && document.visibilityState === "visible") api("/latido", { method: "POST", body: {} }); };
    enviar();
    latidoT = setInterval(enviar, 60000);
    document.addEventListener("visibilitychange", function () { if (document.visibilityState === "visible") enviar(); });
  }

  function vistas() {
    var v = { hoy: "Para hoy", buscar: "Buscar", nueva: "Nueva", llamadas: "Llamadas", citas: "Citas" };
    if (admin()) { v.equipo = "Equipo"; v.resumen = "Resumen"; }
    return v;
  }

  function pintarTabs() {
    var v = vistas(), html = "";
    Object.keys(v).forEach(function (k) {
      var badge = "";
      if (k === "hoy" && st.resumen) { var n = misFilas().reduce(function (a, f) { return a + (f.pendientes || 0); }, 0); if (n) badge = '<span class="badge">' + n + "</span>"; }
      if (k === "citas" && admin() && st.resumen && st.resumen.citasPendientes) badge = '<span class="badge">' + st.resumen.citasPendientes + "</span>";
      if (k === "nueva") html += '<button class="tab tab--nueva" data-ir="nueva"' + (st.vista === k ? ' aria-current="page"' : "") + '><span class="ico">' + ICO.nueva + "</span>Nueva</button>";
      else html += '<button class="tab" data-ir="' + k + '"' + (st.vista === k ? ' aria-current="page"' : "") + ">" + ICO[k] + v[k] + badge + "</button>";
    });
    $("#tabs").innerHTML = html;
    $("#tabs").onclick = function (e) { var b = e.target.closest("[data-ir]"); if (!b) return; if (b.dataset.ir === "nueva") return abrirFormulario(null); ir(b.dataset.ir); };
  }

  function misFilas() {
    if (!st.resumen) return [];
    return admin() ? st.resumen.filas.filter(function (f) { return f.id === st.yo.id; }) : st.resumen.filas;
  }

  function cargarResumen() {
    return api("/resumen").then(function (r) {
      if (!r._ok) return;
      st.resumen = r;
      pintarKpis(); pintarTabs();
      if (st.vista === "resumen") vistaResumen();
    });
  }

  function pintarKpis() {
    var f = st.resumen.filas, tot = function (k, filas) { return (filas || f).reduce(function (a, x) { return a + (x[k] || 0); }, 0); };
    var html;
    if (admin()) {
      var setters = f.filter(function (x) { return x.rol !== "admin"; });
      html = kpi(tot("hoy"), "llamadas hoy (todos)") + kpi(tot("citas_mes"), "citas este mes") + kpi(st.resumen.citasPendientes || 0, "citas por cerrar", true) + kpi(euros(tot("comision_pendiente", setters)), "comisiones por pagar");
    } else {
      var yo = f[0] || {};
      html = kpi(yo.hoy || 0, "llamadas hoy") + kpi(yo.citas_mes || 0, "citas este mes", true) + kpi(yo.ventas || 0, "ventas") + kpi(euros(yo.comision_pendiente), "por cobrar");
    }
    $("#kpis").innerHTML = html;
  }
  function kpi(n, t, azul) { return '<div class="kpi' + (azul ? " kpi--azul" : "") + '"><b>' + esc(n) + "</b><span>" + esc(t) + "</span></div>"; }

  function ir(v) {
    st.vista = v;
    if (location.hash !== "#" + v) history.replaceState(null, "", "#" + v);
    pintarTabs();
    var fn = { hoy: vistaHoy, buscar: vistaBuscar, llamadas: vistaLlamadas, citas: vistaCitas, equipo: vistaEquipo, resumen: vistaResumen }[v];
    if (fn) fn();
    window.scrollTo(0, 0);
  }

  // ---------- Tarjetas ----------
  function tarjeta(l, modo) {
    var vencida = l.resultado === "Volver a llamar" && l.volver && l.volver < hoy();
    var meta = [];
    if (l.persona) meta.push(esc(l.persona));
    meta.push('<a href="' + tel(l.telefono) + '">' + esc(l.telefono) + "</a>");
    if (l.sector) meta.push(esc(l.sector));
    if (l.zona) meta.push(esc(l.zona));
    if (admin() && !l.mia) meta.push("<span>Setter: <b>" + esc(l.setter) + "</b></span>");
    var estado = l.resultado === "Cita agendada" ? pillCita(l.estado_cita) : pillRes(l.resultado);
    var cuando = "";
    if (l.resultado === "Volver a llamar" && l.volver) cuando = '<div class="meta"><span>Volver a llamar: <b>' + fecha(l.volver) + "</b>" + (vencida ? " (atrasada)" : "") + "</span></div>";
    if (l.resultado === "Cita agendada" && l.cita_fecha) cuando = '<div class="meta"><span>Cita con Adrián: <b>' + fecha(l.cita_fecha) + " · " + esc(l.cita_hora || "") + "</b></span></div>";
    var com = "";
    if (l.comision != null && (admin() || l.mia)) com = '<div class="meta"><span>' + (l.importe != null ? "Venta de " + euros(l.importe) : "Cita realizada") + (admin() && !l.mia ? " · comisión " + esc(l.setter) : " · tu comisión") + ": <b>" + euros(l.comision) + "</b> " + (l.comision_pagada ? "✓ pagada" : "· pendiente") + "</span></div>";
    var acc = '<div class="item__acc">';
    if (modo !== "lectura") acc += '<a class="btn btn--sm btn--azul" href="' + tel(l.telefono) + '">Llamar</a>';
    acc += '<button class="btn btn--sm" data-editar="' + l.id + '">' + (modo === "hoy" ? "Apuntar resultado" : "Abrir") + "</button>";
    if (admin() && l.resultado === "Cita agendada") acc += '<button class="btn btn--sm" data-copiar="' + l.id + '">Copiar para Adrián</button>';
    acc += "</div>";
    return '<article class="item' + (vencida ? " item--vencida" : "") + '"><div class="item__cab"><h3>' + esc(l.negocio) + "</h3>" + estado + '</div><div class="meta">' + meta.join("<span>·</span>") + "</div>" + cuando + com + (l.notas ? '<p class="notas">' + esc(l.notas) + "</p>" : "") + '<div class="meta" style="font-size:12.5px">Actualizado ' + hace(l.actualizado) + "</div>" + acc + "</article>";
  }

  function conectarLista(cont, lista) {
    cont.onclick = function (e) {
      var b = e.target.closest("[data-editar]");
      if (b) { var l = lista.find(function (x) { return x.id === +b.dataset.editar; }); if (l) abrirFormulario(l); return; }
      var c = e.target.closest("[data-copiar]");
      if (c) { var x = lista.find(function (y) { return y.id === +c.dataset.copiar; }); if (x) copiar(textoAdrian(x)); }
    };
  }

  function textoAdrian(l) {
    return "Nueva cita para ti 👇\n\n" +
      "Negocio: " + l.negocio + "\n" +
      "Contacto: " + (l.persona || "—") + "\n" +
      "Teléfono: " + l.telefono + "\n" +
      "Cuándo: " + (l.cita_fecha ? new Date(l.cita_fecha + "T12:00").toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long" }) : "—") + (l.cita_hora ? " a las " + l.cita_hora : "") + "\n" +
      (l.sector ? "Sector: " + l.sector + "\n" : "") + (l.zona ? "Zona: " + l.zona + "\n" : "") +
      (l.notas ? "\nNotas: " + l.notas + "\n" : "") + "\nCita conseguida por " + l.setter + ".";
  }
  function copiar(t) {
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(function () { toast("Copiado. Pégalo en WhatsApp."); }, function () { prompt("Copia el texto:", t); });
    else prompt("Copia el texto:", t);
  }

  // ---------- Vistas ----------
  function cargando() { $("#vista").innerHTML = '<p class="intro">Cargando…</p>'; }

  function vistaHoy() {
    cargando();
    var q = admin() ? "?hoy=1&mias=1" : "?hoy=1";
    api("/llamadas" + q).then(function (r) {
      if (st.vista !== "hoy") return;
      var l = r.llamadas || [];
      var v = $("#vista");
      v.innerHTML = "<h2>Para hoy</h2><p class=\"intro\">" + (l.length ? "Negocios a los que te toca volver a llamar. Empieza por arriba." : "") + "</p>" +
        (l.length ? '<div class="lista">' + l.map(function (x) { return tarjeta(x, "hoy"); }).join("") + "</div>"
          : '<div class="vacio"><b>No tienes llamadas pendientes</b>Cuando apuntes un «Volver a llamar», aparecerá aquí el día que toque.<br><br><button class="btn btn--azul" data-nueva>+ Apuntar una llamada</button></div>');
      conectarLista(v, l);
      var n = v.querySelector("[data-nueva]"); if (n) n.onclick = function () { abrirFormulario(null); };
    });
  }

  function vistaLlamadas() {
    var f = st.filtros;
    var v = $("#vista");
    var opsRes = ['<button class="chip" data-res="" aria-pressed="' + (!f.resultado) + '">Todas</button>'].concat(st.op.resultados.map(function (r) { return '<button class="chip" data-res="' + esc(r) + '" aria-pressed="' + (f.resultado === r) + '">' + esc(r) + "</button>"; })).join("");
    v.innerHTML = "<h2>" + (admin() ? "Todas las llamadas" : "Mis llamadas") + '</h2><p class="intro">Busca un negocio o filtra por cómo fue la llamada.</p>' +
      '<div class="filtros"><div class="fila"><input type="search" id="q" placeholder="Buscar negocio o teléfono" value="' + esc(f.q) + '">' +
      (admin() ? '<select id="fu"><option value="">Todo el equipo</option></select>' : "") + '</div><div class="chips" id="chips-res">' + opsRes + "</div></div><div id=\"res\"></div>";
    if (admin()) {
      var sel = $("#fu");
      (st.resumen ? st.resumen.filas : []).forEach(function (u) { var o = document.createElement("option"); o.value = u.id; o.textContent = u.nombre; if (String(u.id) === f.usuario) o.selected = true; sel.appendChild(o); });
      sel.onchange = function () { f.usuario = sel.value; cargarLlamadas(); };
    }
    $("#chips-res").onclick = function (e) { var b = e.target.closest("[data-res]"); if (!b) return; f.resultado = b.dataset.res; this.querySelectorAll(".chip").forEach(function (c) { c.setAttribute("aria-pressed", c === b); }); cargarLlamadas(); };
    var t; $("#q").oninput = function (e) { clearTimeout(t); t = setTimeout(function () { f.q = e.target.value.trim(); cargarLlamadas(); }, 300); };
    cargarLlamadas();
  }
  function cargarLlamadas() {
    var f = st.filtros, p = new URLSearchParams();
    if (f.resultado) p.set("resultado", f.resultado);
    if (f.q) p.set("q", f.q);
    if (admin() && f.usuario) p.set("usuario", f.usuario);
    var res = $("#res"); if (!res) return;
    res.innerHTML = '<p class="intro">Cargando…</p>';
    api("/llamadas?" + p).then(function (r) {
      if (st.vista !== "llamadas") return;
      var l = r.llamadas || [];
      res.innerHTML = l.length ? '<p class="intro">' + l.length + (l.length === 500 ? "+" : "") + " " + (l.length === 1 ? "llamada" : "llamadas") + '</p><div class="lista lista--doble">' + l.map(function (x) { return tarjeta(x); }).join("") + "</div>"
        : '<div class="vacio"><b>No hay llamadas' + (f.q || f.resultado ? " con ese filtro" : " todavía") + "</b>" + (f.q || f.resultado ? "Prueba a quitar el filtro." : "Pulsa «Nueva» para apuntar la primera.") + "</div>";
      conectarLista(res, l);
    });
  }

  function vistaCitas() {
    var f = st.filtros, v = $("#vista");
    var estados = ["", "Pendiente", "Venta", "No compra", "No se presentó"];
    v.innerHTML = "<h2>" + (admin() ? "Citas del equipo" : "Mis citas") + '</h2><p class="intro">' + (admin() ? "Pásaselas a Adrián y marca cómo acaba cada una. Al marcar «Venta» con el importe se calcula la comisión." : "Las reuniones que has conseguido y cómo han ido. Cuando una acaba en venta, verás aquí tu comisión.") + "</p>" +
      '<div class="filtros"><div class="chips" id="chips-est">' + estados.map(function (e) { return '<button class="chip" data-est="' + e + '" aria-pressed="' + (f.estado === e) + '">' + (e || "Todas") + "</button>"; }).join("") + '</div></div><div id="res"></div>';
    $("#chips-est").onclick = function (e) { var b = e.target.closest("[data-est]"); if (!b) return; f.estado = b.dataset.est; this.querySelectorAll(".chip").forEach(function (c) { c.setAttribute("aria-pressed", c === b); }); cargarCitas(); };
    cargarCitas();
  }
  function cargarCitas() {
    var p = new URLSearchParams({ resultado: "Cita agendada" });
    if (st.filtros.estado) p.set("estado", st.filtros.estado);
    var res = $("#res"); res.innerHTML = '<p class="intro">Cargando…</p>';
    api("/llamadas?" + p).then(function (r) {
      if (st.vista !== "citas") return;
      var l = r.llamadas || [];
      res.innerHTML = l.length ? '<div class="lista lista--doble">' + l.map(function (x) { return tarjeta(x, "cita"); }).join("") + "</div>"
        : '<div class="vacio"><b>Sin citas' + (st.filtros.estado ? " en este estado" : " todavía") + "</b>" + (admin() ? "Cuando un setter consiga una, te llegará un aviso por email y aparecerá aquí." : "Cuando consigas una reunión con Adrián, márcala como «Cita agendada».") + "</div>";
      conectarLista(res, l);
    });
  }

  function vistaResumen() {
    var v = $("#vista");
    if (!st.resumen) { cargando(); return; }
    var filas = st.resumen.filas;
    v.innerHTML = '<h2>Resumen del equipo</h2><p class="intro">Llamadas, citas y comisiones de cada persona. Las comisiones son ' + euros(st.op.porCita || 0) + " por cada cita realizada (Venta o No compra) más el " + Math.round(st.op.comision * 100) + " % de las ventas que marques con importe.</p>" +
      '<h2 style="font-size:22px;margin-top:6px">Hoy</h2><p class="intro">Tiempo que cada setter ha tenido el panel abierto, de qué hora a qué hora, y cuántas llamadas ha apuntado.</p><div id="act-hoy" class="lista lista--doble" style="margin-bottom:22px"><p class="intro">Cargando…</p></div>' +
      '<h2 style="font-size:22px">Últimos 7 días</h2><div id="act-semana" style="margin-bottom:26px"></div>' +
      '<h2 style="font-size:22px">Totales</h2><div class="tabla-wrap"><table><thead><tr><th>Persona</th><th>Hoy</th><th>7 días</th><th>Total</th><th>Citas</th><th>Ventas</th><th>Por volver a llamar</th><th>Comisión pendiente</th><th>Pagada</th></tr></thead><tbody>' +
      filas.map(function (f) {
        return "<tr><td><b>" + esc(f.nombre) + "</b>" + (f.rol === "admin" ? " (tú)" : "") + "</td><td>" + (f.hoy || 0) + "</td><td>" + (f.semana || 0) + "</td><td>" + (f.total || 0) + "</td><td>" + (f.citas || 0) + "</td><td>" + (f.ventas || 0) + "</td><td>" + (f.pendientes || 0) + "</td><td><b>" + (f.rol === "admin" ? "—" : euros(f.comision_pendiente)) + "</b></td><td>" + (f.rol === "admin" ? "—" : euros(f.comision_pagada)) + "</td></tr>";
      }).join("") + "</tbody></table></div>";
    cargarActividad();
  }

  function durac(min) { if (!min) return "0 min"; var h = Math.floor(min / 60), m = min % 60; return (h ? h + " h " : "") + (m || !h ? m + " min" : ""); }
  function cargarActividad() {
    api("/actividad").then(function (r) {
      if (st.vista !== "resumen" || !r._ok) return;
      var p = r.personas || [];
      var hoyB = $("#act-hoy"), sem = $("#act-semana");
      if (!p.length) { hoyB.innerHTML = '<div class="vacio"><b>Aún no hay setters activos</b>Dalos de alta en Equipo.</div>'; sem.innerHTML = ""; return; }
      hoyB.innerHTML = p.map(function (x) {
        var d = x.dias[0];
        return '<article class="item"><div class="item__cab"><h3>' + esc(x.nombre) + "</h3>" + (d.enLinea ? '<span class="pill p-cita">Conectado ahora</span>' : d.minutos ? '<span class="pill p-nocontesta">Desconectado</span>' : '<span class="pill p-nointeresa">Hoy no ha entrado</span>') + "</div>" +
          '<div class="meta"><span>Tiempo: <b>' + durac(d.minutos) + "</b></span>" + (d.desde ? "<span>De <b>" + d.desde + "</b> a <b>" + d.hasta + "</b></span>" : "") + "</div>" +
          '<div class="meta"><span>Llamadas apuntadas: <b>' + d.llamadas + "</b></span><span>Citas: <b>" + d.citas + "</b></span></div></article>";
      }).join("");
      var cab = r.dias.map(function (d) { return "<th>" + (d === r.dias[0] ? "Hoy" : new Date(d + "T12:00").toLocaleDateString("es-ES", { weekday: "short", day: "numeric" })) + "</th>"; }).join("");
      sem.innerHTML = '<div class="tabla-wrap"><table><thead><tr><th>Persona</th>' + cab + "</tr></thead><tbody>" + p.map(function (x) {
        return "<tr><td><b>" + esc(x.nombre) + "</b></td>" + x.dias.map(function (d) { return "<td>" + (d.minutos ? "<b>" + durac(d.minutos) + "</b><br>" : "—<br>") + '<span style="color:var(--muted);font-size:12.5px">' + d.llamadas + " llam.</span></td>"; }).join("") + "</tr>";
      }).join("") + "</tbody></table></div>" + '<p class="intro" style="font-size:13px;margin-top:8px">El tiempo cuenta los minutos con el panel abierto y a la vista en su pantalla. Si lo dejan abierto sin hacer nada, también suma: compáralo siempre con las llamadas apuntadas.</p>';
    });
  }

  function vistaEquipo() {
    var v = $("#vista"); cargando();
    api("/usuarios").then(function (r) {
      if (st.vista !== "equipo") return;
      var u = r.usuarios || [];
      v.innerHTML = '<h2>Equipo</h2><p class="intro">Da de alta a un setter y pásale su PIN. Si alguien deja de colaborar, desactívalo: no podrá entrar, pero sus llamadas se quedan.</p>' +
        '<form class="form" id="f-alta" style="margin-bottom:18px"><div class="fila"><input name="nombre" placeholder="Nombre del setter (ej. Emmanuela)" maxlength="40" required><button class="btn btn--azul" type="submit">Dar de alta</button></div></form>' +
        '<div class="lista">' + u.map(function (x) {
          return '<article class="item"><div class="item__cab"><h3>' + esc(x.nombre) + "</h3>" + (x.rol === "admin" ? '<span class="pill p-pendiente">Administrador</span>' : x.activo ? '<span class="pill p-cita">Activo</span>' : '<span class="pill p-nocontesta">Desactivado</span>') + '</div><div class="item__acc">' +
            '<button class="btn btn--sm" data-pin="' + x.id + '">Nuevo PIN</button>' +
            (x.rol === "admin" ? "" : x.activo ? '<button class="btn btn--sm btn--peligro" data-off="' + x.id + '">Desactivar</button>' : '<button class="btn btn--sm" data-on="' + x.id + '">Reactivar</button>') + "</div></article>";
        }).join("") + "</div>";
      $("#f-alta").onsubmit = function (e) {
        e.preventDefault(); var n = e.target.nombre.value.trim(); if (!n) return;
        api("/usuarios", { method: "POST", body: { nombre: n } }).then(function (r) {
          if (!r._ok) return toast(r.error || "No se ha podido crear.");
          mostrarPin(r.nombre, r.pin, true); vistaEquipo(); cargarResumen();
        });
      };
      v.querySelector(".lista").onclick = function (e) {
        var b = e.target.closest("button"); if (!b) return;
        var id = b.dataset.pin || b.dataset.off || b.dataset.on;
        var x = u.find(function (y) { return String(y.id) === id; }); if (!x) return;
        if (b.dataset.pin) {
          if (!confirm("¿Generar un PIN nuevo para " + x.nombre + "? El anterior dejará de funcionar" + (x.id === st.yo.id ? "." : " y se le cerrará la sesión."))) return;
          api("/usuarios/" + id, { method: "PATCH", body: { accion: "pin" } }).then(function (r) { if (r._ok) mostrarPin(r.nombre, r.pin, x.id !== st.yo.id); else toast(r.error); });
        } else {
          var acc = b.dataset.off ? "desactivar" : "activar";
          if (acc === "desactivar" && !confirm("¿Desactivar a " + x.nombre + "? No podrá entrar más.")) return;
          api("/usuarios/" + id, { method: "PATCH", body: { accion: acc } }).then(function (r) { if (r._ok) { toast(acc === "desactivar" ? "Desactivado" : "Reactivado"); vistaEquipo(); } else toast(r.error); });
        }
      };
    });
  }

  function mostrarPin(nombre, pin, paraEnviar) {
    var msg = "¡Hola " + nombre + "! Ya tienes acceso al panel del equipo de Aldero Marketing, donde apuntarás las llamadas y verás tus citas y comisiones.\n\nEntra aquí: https://aldero.es/equipo/\nNombre: " + nombre + "\nPIN: " + pin + "\n\nGuárdalo y no se lo pases a nadie.";
    abrirModal("PIN de " + esc(nombre),
      '<div class="form"><p class="intro" style="margin:0">Apúntalo ahora: por seguridad no se vuelve a mostrar.</p><div class="pin">' + esc(pin) + "</div>" +
      (paraEnviar ? '<button class="btn btn--azul btn--xl" id="cp-msg">Copiar mensaje para enviárselo</button>' : "") +
      '<button class="btn btn--xl" data-cerrar>Hecho</button></div>');
    var b = $("#cp-msg"); if (b) b.onclick = function () { copiar(msg); };
  }

  // ---------- Buscador de negocios ----------
  var BUSCA_SECTOR = { "Taller": "taller mecánico", "Reformas / fontanería": "reformas", "Clínica": "clínica dental", "Restaurante / bar": "restaurante", "Peluquería / belleza": "peluquería" };
  var bus = { que: "", donde: "", sector: "", todos: false, negocios: [], siguiente: null, quedan: null, cargando: false };
  try { var g = JSON.parse(localStorage.getItem("aldero-busqueda") || "null"); if (g) { bus.que = g.que || ""; bus.donde = g.donde || ""; bus.sector = g.sector || ""; } } catch (e) {}

  function vistaBuscar() {
    var v = $("#vista");
    v.innerHTML = '<h2>Buscar negocios</h2><p class="intro">Elige el tipo de negocio y la ciudad. Te salen los que están abiertos y <b>no tienen web</b> o solo tienen redes sociales.</p>' +
      '<form class="form" id="f-buscar" novalidate>' +
      '<div class="grupo"><span>Tipo de negocio</span><div class="sectores">' + Object.keys(BUSCA_SECTOR).map(function (s) { return '<button type="button" class="chip" data-bsector="' + esc(s) + '" aria-pressed="' + (bus.sector === s) + '">' + esc(s) + "</button>"; }).join("") + "</div></div>" +
      '<div class="dos"><label>O escribe otro<input name="que" maxlength="80" value="' + esc(bus.que) + '" placeholder="Ej. fisioterapeuta" autocomplete="off"></label>' +
      '<label>Ciudad o barrio<input name="donde" maxlength="80" value="' + esc(bus.donde) + '" placeholder="Ej. Getafe" autocomplete="off"></label></div>' +
      '<label class="check"><input type="checkbox" name="todos"' + (bus.todos ? " checked" : "") + '> Ver también los que ya tienen web (para buscar webs viejas)</label>' +
      '<p class="error" id="b-error" role="alert" hidden></p>' +
      '<button class="btn btn--azul btn--xl" type="submit">Buscar</button></form><div id="b-res"></div>';
    var f = $("#f-buscar");
    f.onclick = function (e) {
      var c = e.target.closest("[data-bsector]"); if (!c) return;
      bus.sector = bus.sector === c.dataset.bsector ? "" : c.dataset.bsector;
      f.querySelectorAll("[data-bsector]").forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.bsector === bus.sector)); });
      if (bus.sector) f.que.value = BUSCA_SECTOR[bus.sector];
    };
    f.todos.onchange = function () { bus.todos = f.todos.checked; pintarResultados(); };
    f.onsubmit = function (e) {
      e.preventDefault();
      bus.que = f.que.value.trim(); bus.donde = f.donde.value.trim();
      if (bus.sector && bus.que !== BUSCA_SECTOR[bus.sector]) bus.sector = "";
      var err = $("#b-error"); err.hidden = true;
      if (bus.que.length < 2) { err.textContent = "Elige un tipo de negocio o escribe uno."; err.hidden = false; return; }
      if (bus.donde.length < 2) { err.textContent = "Escribe la ciudad o el barrio."; err.hidden = false; f.donde.focus(); return; }
      try { localStorage.setItem("aldero-busqueda", JSON.stringify({ que: bus.que, donde: bus.donde, sector: bus.sector })); } catch (x) {}
      bus.negocios = []; bus.siguiente = null;
      pedir(null);
    };
    pintarResultados();
  }

  function pedir(pagina) {
    if (bus.cargando) return;
    bus.cargando = true; pintarResultados();
    api("/buscar", { method: "POST", body: { que: bus.que, donde: bus.donde, pagina: pagina || "" } }).then(function (r) {
      bus.cargando = false;
      if (!r._ok) { var err = $("#b-error"); if (err) { err.textContent = r.error || "No se ha podido buscar."; err.hidden = false; } pintarResultados(); return; }
      bus.negocios = bus.negocios.concat(r.negocios || []);
      bus.siguiente = r.siguiente; bus.quedan = r.quedan;
      pintarResultados();
    });
  }

  function pintarResultados() {
    var cont = $("#b-res"); if (!cont) return;
    if (!bus.negocios.length) { cont.innerHTML = bus.cargando ? '<p class="intro">Buscando…</p>' : ""; return; }
    var lista = bus.negocios.filter(function (n) { return bus.todos || n.tipo !== "web"; });
    var sin = bus.negocios.filter(function (n) { return n.tipo !== "web"; }).length;
    var html = '<p class="intro" style="margin-top:18px"><b>' + sin + "</b> de " + bus.negocios.length + " negocios sin web o solo con redes." + (bus.quedan != null ? " Te quedan " + bus.quedan + " búsquedas hoy." : "") + "</p>";
    html += lista.length ? '<div class="lista">' + lista.map(tarjetaNegocio).join("") + "</div>" : '<div class="vacio"><b>Todos tienen web</b>Prueba con otro barrio o pueblo cercano, o marca «Ver también los que ya tienen web» para buscar webs viejas.</div>';
    if (bus.siguiente) html += '<button class="btn btn--xl" id="b-mas" style="width:100%;margin-top:14px"' + (bus.cargando ? " disabled" : "") + ">" + (bus.cargando ? "Cargando…" : "Cargar más negocios") + "</button>";
    else if (bus.cargando) html += '<p class="intro">Buscando…</p>';
    html += '<p class="intro" style="font-size:12px;margin-top:14px">Datos de Google Maps</p>';
    cont.innerHTML = html;
    var mas = $("#b-mas"); if (mas) mas.onclick = function () { pedir(bus.siguiente); };
    cont.onclick = function (e) {
      var a = e.target.closest("[data-apuntar]"); if (!a) return;
      var n = bus.negocios.find(function (x) { return x.id === a.dataset.apuntar; }); if (!n) return;
      abrirFormulario(null, { negocio: n.nombre, telefono: n.telefono, sector: bus.sector || "", notas: n.direccion });
    };
  }

  function tarjetaNegocio(n) {
    var etiqueta = n.tipo === "sin" ? '<span class="pill p-cita">Sin web</span>' : n.tipo === "redes" ? '<span class="pill p-volver">Solo ' + esc(n.host.split(".")[0]) + "</span>" : '<span class="pill p-nocontesta">Tiene web</span>';
    var meta = [];
    if (n.telefono) meta.push('<a href="' + tel(n.telefono) + '">' + esc(n.telefono) + "</a>"); else meta.push("<span>Sin teléfono en Maps</span>");
    if (n.valoracion) meta.push("<span>★ " + String(n.valoracion).replace(".", ",") + " (" + n.opiniones + ")</span>");
    var aviso = "";
    if (n.enPanel) aviso = '<div class="meta"><span><b>Ya está en el panel</b>' + (n.enPanel.setter ? " · " + esc(n.enPanel.setter) + (n.enPanel.resultado ? " · " + esc(n.enPanel.resultado) : "") : " · lo tiene otra persona del equipo") + "</span></div>";
    var acc = '<div class="item__acc">';
    if (n.telefono && !n.enPanel) acc += '<a class="btn btn--sm btn--azul" href="' + tel(n.telefono) + '">Llamar</a><button class="btn btn--sm" data-apuntar="' + esc(n.id) + '">Apuntar llamada</button>';
    if (n.maps) acc += '<a class="btn btn--sm" href="' + esc(n.maps) + '" target="_blank" rel="noopener">Ver en Maps</a>';
    if (n.web) acc += '<a class="btn btn--sm" href="' + esc(n.web) + '" target="_blank" rel="noopener nofollow">Ver ' + (n.tipo === "redes" ? "perfil" : "web") + "</a>";
    acc += "</div>";
    return '<article class="item' + (n.enPanel ? " item--usado" : "") + '"><div class="item__cab"><h3>' + esc(n.nombre) + "</h3>" + etiqueta + '</div><div class="meta">' + meta.join("<span>·</span>") + '</div><div class="meta" style="font-size:13px"><span>' + esc(n.direccion) + "</span></div>" + aviso + acc + "</article>";
  }

  // ---------- Formulario de llamada ----------
  function abrirFormulario(l, pre) {
    var nueva = !l;
    l = l || Object.assign({ resultado: "", sector: "" }, pre || {});
    var esCita = l.resultado === "Cita agendada";
    var html = '<form class="form" id="f-llamada" novalidate>' +
      '<label>Negocio<input name="negocio" required maxlength="120" value="' + esc(l.negocio) + '" placeholder="Ej. Talleres López" autocomplete="off"></label>' +
      '<label>Teléfono<input name="telefono" type="tel" inputmode="tel" required maxlength="40" value="' + esc(l.telefono) + '" placeholder="600 000 000" autocomplete="off"></label>' +
      '<div class="grupo"><span>Sector</span><div class="sectores">' + st.op.sectores.map(function (s) { return '<button type="button" class="chip" data-sector="' + esc(s) + '" aria-pressed="' + (l.sector === s) + '">' + esc(s) + "</button>"; }).join("") + "</div></div>" +
      '<div class="grupo"><span>¿Cómo ha ido la llamada?</span><div class="opciones">' + st.op.resultados.map(function (r) { return '<button type="button" class="op op--' + CLASE[r] + '" data-resultado="' + esc(r) + '" aria-pressed="' + (l.resultado === r) + '"><i></i>' + esc(r) + "</button>"; }).join("") + "</div></div>" +
      '<div class="bloque" id="b-volver" hidden><label>¿Cuándo vuelves a llamar?<input type="date" name="volver" value="' + esc(l.volver || masDias(1)) + '"></label><div class="rapidos">' +
        '<button type="button" class="chip" data-dia="' + masDias(1) + '">Mañana</button><button type="button" class="chip" data-dia="' + masDias(3) + '">En 3 días</button><button type="button" class="chip" data-dia="' + lunesQueViene() + '">El lunes</button><button type="button" class="chip" data-dia="' + masDias(14) + '">En 2 semanas</button></div></div>' +
      '<div class="bloque" id="b-cita" hidden><label>¿Con quién es la cita?<input name="persona" maxlength="80" value="' + esc(l.persona) + '" placeholder="Nombre del dueño o encargado"></label>' +
        '<div class="dos"><label>Día<input type="date" name="cita_fecha" value="' + esc(l.cita_fecha || "") + '" min="' + (nueva ? hoy() : "") + '"></label><label>Hora<input type="time" name="cita_hora" value="' + esc(l.cita_hora || "") + '" step="900"></label></div>' +
        (admin() ? "" : '<p class="intro" style="margin:0;font-size:14px">Al guardar, a Rubén le llega un aviso para pasársela a Adrián.</p>') + '</div>' +
      '<label>Notas<textarea name="notas" maxlength="2000" placeholder="Lo que te ha contado: si tiene web, qué le preocupa, si preguntó el precio…">' + esc(l.notas) + "</textarea></label>";
    if (!nueva && admin() && esCita) {
      html += '<div class="admin-cita"><h3>Resultado de la cita (solo tú lo ves y lo cambias)</h3>' +
        '<div class="chips" id="estados">' + st.op.estadosCita.map(function (e) { return '<button type="button" class="chip" data-estado="' + esc(e) + '" aria-pressed="' + ((l.estado_cita || "Pendiente") === e) + '">' + esc(e) + "</button>"; }).join("") + "</div>" +
        '<div id="b-venta"' + (l.estado_cita === "Venta" ? "" : " hidden") + ' class="form"><label>Importe de la venta (€)<input name="importe" inputmode="decimal" value="' + esc(l.importe != null ? String(l.importe).replace(".", ",") : "") + '" placeholder="350"></label>' +
        '<div class="rapidos"><button type="button" class="chip" data-imp="290">Web · 290 €</button><button type="button" class="chip" data-imp="350">Web + SEO · 350 €</button></div></div>' +
        (l.setter && l.usuario !== st.yo.id ? '<label class="check" id="b-pagada"' + (l.estado_cita === "Venta" || l.estado_cita === "No compra" ? "" : " hidden") + '><input type="checkbox" name="comision_pagada"' + (l.comision_pagada ? " checked" : "") + "> Comisión de " + esc(l.setter) + ' pagada <span id="com-calc" style="color:var(--muted)"></span></label>' : "") + "</div>";
    }
    html += '<p class="error" id="f-error" role="alert" hidden></p><p class="aviso" id="f-aviso" hidden></p><div class="form__pie"><button class="btn btn--azul btn--xl" type="submit">' + (nueva ? "Guardar llamada" : "Guardar cambios") + "</button>" +
      (!nueva && admin() ? '<button class="btn btn--peligro" type="button" id="borrar">Borrar esta llamada</button>' : "") + "</div></form>";
    abrirModal(nueva ? "Nueva llamada" : esc(l.negocio), html);

    var f = $("#f-llamada"), datos = { sector: l.sector || "", resultado: l.resultado || "", estado_cita: l.estado_cita || "Pendiente" };
    function refrescar() {
      $("#b-volver").hidden = datos.resultado !== "Volver a llamar";
      $("#b-cita").hidden = datos.resultado !== "Cita agendada";
      var cc = $("#com-calc"); if (cc) { var n = f.importe ? parseFloat(String(f.importe.value).replace(",", ".")) : 0; var real = datos.estado_cita === "Venta" || datos.estado_cita === "No compra"; cc.textContent = real ? "(" + euros((datos.estado_cita === "Venta" && n > 0 ? n * st.op.comision : 0) + (st.op.porCita || 0)) + ")" : ""; }
    }
    f.querySelectorAll("[data-sector]").forEach(function (b) { b.onclick = function () { datos.sector = datos.sector === b.dataset.sector ? "" : b.dataset.sector; f.querySelectorAll("[data-sector]").forEach(function (c) { c.setAttribute("aria-pressed", c.dataset.sector === datos.sector); }); }; });
    f.querySelectorAll("[data-resultado]").forEach(function (b) { b.onclick = function () { datos.resultado = b.dataset.resultado; f.querySelectorAll("[data-resultado]").forEach(function (c) { c.setAttribute("aria-pressed", c === b); }); refrescar(); if (datos.resultado === "Cita agendada") f.persona.focus(); }; });
    f.querySelectorAll("[data-dia]").forEach(function (b) { b.onclick = function () { f.volver.value = b.dataset.dia; }; });
    f.querySelectorAll("[data-estado]").forEach(function (b) { b.onclick = function () { datos.estado_cita = b.dataset.estado; f.querySelectorAll("[data-estado]").forEach(function (c) { c.setAttribute("aria-pressed", c === b); }); $("#b-venta").hidden = datos.estado_cita !== "Venta"; var bp = $("#b-pagada"); if (bp) bp.hidden = !(datos.estado_cita === "Venta" || datos.estado_cita === "No compra"); refrescar(); }; });
    f.querySelectorAll("[data-imp]").forEach(function (b) { b.onclick = function () { f.importe.value = b.dataset.imp; refrescar(); }; });
    if (f.importe) f.importe.oninput = refrescar;
    refrescar();
    if (nueva) setTimeout(function () { f.negocio.focus(); }, 80);

    var borrar = $("#borrar");
    if (borrar) borrar.onclick = function () {
      if (!confirm("¿Borrar «" + l.negocio + "»? No se puede deshacer.")) return;
      api("/llamadas/" + l.id, { method: "DELETE" }).then(function (r) { if (r._ok) { cerrarModal(); toast("Borrada"); ir(st.vista); cargarResumen(); } else toast(r.error); });
    };

    f.onsubmit = function (e) {
      e.preventDefault();
      var err = $("#f-error"), av = $("#f-aviso"); err.hidden = true; av.hidden = true;
      var body = {
        negocio: f.negocio.value, telefono: f.telefono.value, zona: l.zona || "", notas: f.notas.value,
        sector: datos.sector, resultado: datos.resultado, volver: f.volver.value,
        persona: f.persona.value, cita_fecha: f.cita_fecha.value, cita_hora: f.cita_hora.value
      };
      if (!body.negocio.trim()) return fallo("Falta el nombre del negocio.", f.negocio);
      if (body.telefono.replace(/\D/g, "").length < 9) return fallo("Revisa el teléfono.", f.telefono);
      if (!body.resultado) return fallo("Elige cómo ha ido la llamada.");
      if (body.resultado === "Cita agendada" && (!body.persona.trim() || !body.cita_fecha || !body.cita_hora)) return fallo("Para la cita necesitas el nombre, el día y la hora.", f.persona);
      if (!nueva && admin() && $("#estados")) {
        body.estado_cita = datos.estado_cita;
        if (f.importe) body.importe = f.importe.value.trim() === "" ? null : f.importe.value.replace(",", ".");
        if (f.comision_pagada) body.comision_pagada = f.comision_pagada.checked;
        if (datos.estado_cita === "Venta" && !body.importe) return fallo("Pon el importe de la venta para calcular la comisión.", f.importe);
      }
      var btn = f.querySelector("[type=submit]"); btn.disabled = true; btn.textContent = "Guardando…";
      api(nueva ? "/llamadas" : "/llamadas/" + l.id, { method: nueva ? "POST" : "PATCH", body: body }).then(function (r) {
        btn.disabled = false; btn.textContent = nueva ? "Guardar llamada" : "Guardar cambios";
        if (r._status === 409 && r.duplicado === "tuyo" && r.llamada) {
          err.innerHTML = esc(r.error) + ' <button type="button" class="link" id="abrir-dup">Abrir</button>'; err.hidden = false;
          $("#abrir-dup").onclick = function () { abrirFormulario(r.llamada); };
          return;
        }
        if (!r._ok) return fallo(r.error || "No se ha podido guardar.");
        cerrarModal();
        toast(body.resultado === "Cita agendada" && (nueva || l.resultado !== "Cita agendada") ? "¡Cita apuntada! Rubén ya tiene el aviso." : "Guardado");
        if (r.aviso) setTimeout(function () { toast(r.aviso); }, 2700);
        ir(st.vista === "equipo" || st.vista === "resumen" ? st.vista : st.vista);
        cargarResumen();
      });
      function fallo(t, campo) { err.textContent = t; err.hidden = false; if (campo) campo.focus(); }
    };
    function fallo(t, campo) { var err = $("#f-error"); err.textContent = t; err.hidden = false; if (campo) campo.focus(); }
  }

  // ---------- Modal ----------
  var antesModal = null;
  function abrirModal(titulo, html) {
    antesModal = document.activeElement;
    $("#modal-titulo").innerHTML = titulo;
    $("#modal-cuerpo").innerHTML = html;
    $("#modal").hidden = false;
    document.body.style.overflow = "hidden";
  }
  function cerrarModal() {
    if ($("#modal").hidden) return;
    $("#modal").hidden = true; $("#modal-cuerpo").innerHTML = "";
    document.body.style.overflow = "";
    if (antesModal && antesModal.focus) antesModal.focus();
  }

  iniciar();
})();
