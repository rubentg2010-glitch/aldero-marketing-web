// Panel del equipo comercial de Aldero Marketing (aldero.es/equipo/).
// Los setters entran con su nombre y un PIN, apuntan las llamadas que hacen
// y ven las suyas. El administrador (Rubén) ve todo, gestiona el equipo y
// marca cómo acaba cada cita. Datos en D1 (tablas eq_*), sesión con cookie
// HttpOnly. Al marcar una cita se manda un aviso por email.
import { EmailMessage } from "cloudflare:email";

const COOKIE = "aldero_eq";
const SESION_DIAS = 30;
const COMISION = 0.15;
const POR_CITA = 8; // € por cita realizada (el cliente se presentó: Venta o No compra)
const REALIZADA = "l.estado_cita IN ('Venta','No compra')";
const ORIGEN = "https://aldero.es";
const RESULTADOS = ["Cita agendada", "Volver a llamar", "No contesta", "No interesa", "Ya tiene quien se la haga"];
const SECTORES = ["Taller", "Reformas / fontanería", "Clínica", "Restaurante / bar", "Peluquería / belleza", "Otro"];
const ESTADOS_CITA = ["Pendiente", "Venta", "No compra", "No se presentó"];
const PROTEGE_DIAS = 60;

export async function equipo(request, env, url) {
  if (!env.DB) return json({ error: "No disponible" }, 503);
  const path = url.pathname.replace(/^\/api\/equipo/, "") || "/";
  const m = request.method;
  try {
    if (m !== "GET" && !origenValido(request)) return json({ error: "Petición no permitida" }, 403);
    if (path === "/entrar" && m === "POST") return entrar(request, env);
    if (path === "/salir" && m === "POST") return salir(request, env);

    const yo = await sesion(request, env);
    if (!yo) return json({ error: "Sesión caducada. Vuelve a entrar." }, 401);

    if (path === "/yo" && m === "GET") return json({ yo: publico(yo), opciones: { resultados: RESULTADOS, sectores: SECTORES, estadosCita: ESTADOS_CITA, comision: COMISION, porCita: POR_CITA } });
    if (path === "/llamadas" && m === "GET") return listar(env, yo, url);
    if (path === "/llamadas" && m === "POST") return crear(request, env, yo);
    const mm = path.match(/^\/llamadas\/(\d+)$/);
    if (mm && m === "PATCH") return editar(request, env, yo, +mm[1]);
    if (mm && m === "DELETE") return borrar(env, yo, +mm[1]);
    if (path === "/resumen" && m === "GET") return resumen(env, yo);
    if (path === "/latido" && m === "POST") return latido(env, yo);
    if (path === "/buscar" && m === "POST") return buscar(request, env, yo);

    if (yo.rol !== "admin") return json({ error: "Solo para el administrador" }, 403);
    if (path === "/actividad" && m === "GET") return actividad(env);
    if (path === "/usuarios" && m === "GET") return usuarios(env);
    if (path === "/usuarios" && m === "POST") return nuevoUsuario(request, env);
    const mu = path.match(/^\/usuarios\/(\d+)$/);
    if (mu && m === "PATCH") return editarUsuario(request, env, yo, +mu[1]);
    return json({ error: "No encontrado" }, 404);
  } catch (err) {
    console.error("equipo", err);
    return json({ error: "Error del servidor. Inténtalo de nuevo." }, 500);
  }
}

// ---------- Sesión ----------
async function entrar(request, env) {
  const ip = request.headers.get("CF-Connecting-IP") || "";
  const clave = await sha(`eq|${ip}`);
  const ahora = Date.now();
  await env.DB.prepare("DELETE FROM eq_intentos WHERE ts < ?").bind(ahora - 3600e3).run();
  const fallos = await env.DB.prepare("SELECT COUNT(*) n FROM eq_intentos WHERE clave = ? AND ts > ?").bind(clave, ahora - 15 * 60e3).first();
  if (fallos && fallos.n >= 8) return json({ error: "Demasiados intentos. Espera 15 minutos." }, 429);

  const b = await cuerpo(request);
  const nombre = texto(b.nombre, 40);
  const pin = String(b.pin || "").replace(/\D/g, "");
  const u = nombre && pin ? await env.DB.prepare("SELECT * FROM eq_usuarios WHERE nombre_k = ? AND activo = 1").bind(clave_nombre(nombre)).first() : null;
  if (!u || (await hashPin(pin, u.pin_sal)) !== u.pin_hash) {
    await env.DB.prepare("INSERT INTO eq_intentos (clave, ts) VALUES (?, ?)").bind(clave, ahora).run();
    return json({ error: "Nombre o PIN incorrectos." }, 401);
  }
  await env.DB.prepare("DELETE FROM eq_intentos WHERE clave = ?").bind(clave).run();
  await env.DB.prepare("DELETE FROM eq_sesiones WHERE expira < ?").bind(ahora).run();
  const token = aleatorio(32);
  await env.DB.prepare("INSERT INTO eq_sesiones (token_hash, usuario, expira) VALUES (?, ?, ?)").bind(await sha(token), u.id, ahora + SESION_DIAS * 864e5).run();
  return json({ yo: publico(u) }, 200, { "Set-Cookie": `${COOKIE}=${token}; Path=/; Max-Age=${SESION_DIAS * 86400}; HttpOnly; Secure; SameSite=Strict` });
}

async function salir(request, env) {
  const t = leerCookie(request);
  if (t) await env.DB.prepare("DELETE FROM eq_sesiones WHERE token_hash = ?").bind(await sha(t)).run();
  return json({ ok: true }, 200, { "Set-Cookie": `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict` });
}

async function sesion(request, env) {
  const t = leerCookie(request);
  if (!t) return null;
  return env.DB.prepare("SELECT u.* FROM eq_sesiones s JOIN eq_usuarios u ON u.id = s.usuario WHERE s.token_hash = ? AND s.expira > ? AND u.activo = 1").bind(await sha(t), Date.now()).first();
}

// ---------- Llamadas ----------
async function listar(env, yo, url) {
  const p = url.searchParams;
  const where = [];
  const args = [];
  if (yo.rol !== "admin" || p.get("mias") === "1") { where.push("l.usuario = ?"); args.push(yo.id); }
  else if (p.get("usuario")) { where.push("l.usuario = ?"); args.push(+p.get("usuario")); }
  if (p.get("resultado") && RESULTADOS.includes(p.get("resultado"))) { where.push("l.resultado = ?"); args.push(p.get("resultado")); }
  if (p.get("hoy") === "1") { where.push("l.resultado = 'Volver a llamar' AND (l.volver IS NULL OR l.volver <= ?)"); args.push(hoyMadrid()); }
  if (p.get("estado") && ESTADOS_CITA.includes(p.get("estado"))) { where.push("l.resultado = 'Cita agendada' AND COALESCE(l.estado_cita,'Pendiente') = ?"); args.push(p.get("estado")); }
  const q = texto(p.get("q"), 60);
  if (q) { where.push("(l.negocio LIKE ? OR l.tel_norm LIKE ? OR l.zona LIKE ? OR l.persona LIKE ?)"); const like = `%${q}%`; args.push(like, `%${normTel(q) || q}%`, like, like); }
  const orden = p.get("hoy") === "1" ? "l.volver ASC, l.actualizado ASC" : p.get("resultado") === "Cita agendada" ? "l.cita_fecha DESC, l.cita_hora DESC" : "l.actualizado DESC";
  const sql = `SELECT l.*, u.nombre AS setter FROM eq_llamadas l JOIN eq_usuarios u ON u.id = l.usuario ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY ${orden} LIMIT 500`;
  const r = await env.DB.prepare(sql).bind(...args).all();
  return json({ llamadas: (r.results || []).map((l) => salida(l, yo)) });
}

async function crear(request, env, yo) {
  const b = await cuerpo(request);
  const d = validar(b, true);
  if (d.error) return json({ error: d.error }, 400);
  const ahora = Date.now();
  const previas = (await env.DB.prepare("SELECT l.*, u.nombre AS setter FROM eq_llamadas l JOIN eq_usuarios u ON u.id = l.usuario WHERE l.tel_norm = ? ORDER BY l.actualizado DESC").bind(d.tel_norm).all()).results || [];
  const mia = previas.find((l) => l.usuario === yo.id);
  if (mia && !b.forzar) return json({ duplicado: "tuyo", llamada: salida(mia, yo), error: "Ya tienes este negocio apuntado. Ábrelo y actualízalo." }, 409);
  const ajena = previas.find((l) => l.usuario !== yo.id && ["Cita agendada", "Volver a llamar"].includes(l.resultado) && l.actualizado > ahora - PROTEGE_DIAS * 864e5);
  if (ajena && yo.rol !== "admin") return json({ duplicado: "otro", error: `Este negocio ya lo está trabajando ${ajena.setter}. Pasa al siguiente.` }, 409);
  const r = await env.DB.prepare(`INSERT INTO eq_llamadas (usuario, negocio, telefono, tel_norm, sector, zona, resultado, volver, persona, cita_fecha, cita_hora, notas, estado_cita, cita_ts, creado, actualizado)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(yo.id, d.negocio, d.telefono, d.tel_norm, d.sector, d.zona, d.resultado, d.volver, d.persona, d.cita_fecha, d.cita_hora, d.notas, d.resultado === "Cita agendada" ? "Pendiente" : null, d.resultado === "Cita agendada" ? ahora : null, ahora, ahora).run();
  const id = r.meta.last_row_id;
  const nueva = await una(env, id);
  if (d.resultado === "Cita agendada") await avisarCita(env, nueva);
  const aviso = previas.length && !mia ? `Ojo: este negocio ya lo llamó ${previas[0].setter} (${previas[0].resultado}).` : null;
  return json({ llamada: salida(nueva, yo), aviso }, 201);
}

async function editar(request, env, yo, id) {
  const l = await una(env, id);
  if (!l || (yo.rol !== "admin" && l.usuario !== yo.id)) return json({ error: "No encontrada" }, 404);
  const b = await cuerpo(request);
  const d = validar({ ...l, ...b }, false);
  if (d.error) return json({ error: d.error }, 400);
  let estado = l.estado_cita, importe = l.importe, pagada = l.comision_pagada;
  if (d.resultado === "Cita agendada" && !estado) estado = "Pendiente";
  if (d.resultado !== "Cita agendada") estado = null;
  if (yo.rol === "admin" && d.resultado === "Cita agendada") {
    if (b.estado_cita !== undefined && ESTADOS_CITA.includes(b.estado_cita)) estado = b.estado_cita;
    if (b.importe !== undefined) { const n = Number(String(b.importe).replace(",", ".")); importe = b.importe === "" || b.importe === null ? null : (isFinite(n) && n >= 0 && n < 100000 ? Math.round(n * 100) / 100 : importe); }
    if (b.comision_pagada !== undefined) pagada = b.comision_pagada ? 1 : 0;
  }
  if (estado !== "Venta" && estado !== "No compra") pagada = 0;
  const citaTs = d.resultado !== "Cita agendada" ? null : (l.resultado === "Cita agendada" && l.cita_ts ? l.cita_ts : Date.now());
  await env.DB.prepare(`UPDATE eq_llamadas SET negocio=?, telefono=?, tel_norm=?, sector=?, zona=?, resultado=?, volver=?, persona=?, cita_fecha=?, cita_hora=?, notas=?, estado_cita=?, importe=?, comision_pagada=?, cita_ts=?, actualizado=? WHERE id=?`)
    .bind(d.negocio, d.telefono, d.tel_norm, d.sector, d.zona, d.resultado, d.volver, d.persona, d.cita_fecha, d.cita_hora, d.notas, estado, importe, pagada, citaTs, Date.now(), id).run();
  const nueva = await una(env, id);
  if (d.resultado === "Cita agendada" && l.resultado !== "Cita agendada") await avisarCita(env, nueva);
  return json({ llamada: salida(nueva, yo) });
}

async function borrar(env, yo, id) {
  const l = await una(env, id);
  if (!l) return json({ error: "No encontrada" }, 404);
  if (yo.rol !== "admin") return json({ error: "Solo el administrador puede borrar" }, 403);
  await env.DB.prepare("DELETE FROM eq_llamadas WHERE id = ?").bind(id).run();
  return json({ ok: true });
}

async function resumen(env, yo) {
  const hoy = hoyMadrid();
  const ini = inicioDiaMadrid();
  const inicioMes = ini - (+hoy.slice(8, 10) - 1) * 864e5;
  const filtro = yo.rol === "admin" ? "" : "WHERE l.usuario = ?";
  const args = yo.rol === "admin" ? [] : [yo.id];
  const r = await env.DB.prepare(`SELECT u.id, u.nombre, u.rol,
      SUM(CASE WHEN l.creado >= ? THEN 1 ELSE 0 END) AS hoy,
      SUM(CASE WHEN l.creado >= ? THEN 1 ELSE 0 END) AS semana,
      COUNT(l.id) AS total,
      SUM(CASE WHEN l.resultado = 'Cita agendada' THEN 1 ELSE 0 END) AS citas,
      SUM(CASE WHEN l.resultado = 'Cita agendada' AND l.cita_ts >= ? THEN 1 ELSE 0 END) AS citas_mes,
      SUM(CASE WHEN l.estado_cita = 'Venta' THEN 1 ELSE 0 END) AS ventas,
      SUM(CASE WHEN l.resultado = 'Volver a llamar' AND (l.volver IS NULL OR l.volver <= ?) THEN 1 ELSE 0 END) AS pendientes,
      SUM(CASE WHEN l.estado_cita = 'Venta' AND l.comision_pagada = 0 AND u.rol <> 'admin' THEN COALESCE(l.importe,0) ELSE 0 END) AS base_pendiente,
      SUM(CASE WHEN l.estado_cita = 'Venta' AND l.comision_pagada = 1 AND u.rol <> 'admin' THEN COALESCE(l.importe,0) ELSE 0 END) AS base_pagada,
      SUM(CASE WHEN ${REALIZADA} AND l.comision_pagada = 0 AND u.rol <> 'admin' THEN 1 ELSE 0 END) AS realizadas_pendientes,
      SUM(CASE WHEN ${REALIZADA} AND l.comision_pagada = 1 AND u.rol <> 'admin' THEN 1 ELSE 0 END) AS realizadas_pagadas
    FROM eq_usuarios u LEFT JOIN eq_llamadas l ON l.usuario = u.id ${filtro ? filtro.replace("l.usuario", "u.id") : ""}
    GROUP BY u.id ORDER BY (u.rol = 'admin') DESC, u.activo DESC, u.nombre`).bind(ini, ini - 6 * 864e5, inicioMes, hoy, ...args).all();
  const filas = (r.results || []).map((x) => ({ ...x, comision_pendiente: red(x.base_pendiente * COMISION + (x.realizadas_pendientes || 0) * POR_CITA), comision_pagada: red(x.base_pagada * COMISION + (x.realizadas_pagadas || 0) * POR_CITA) }));
  const citasPend = yo.rol === "admin" ? (await env.DB.prepare("SELECT COUNT(*) n FROM eq_llamadas WHERE resultado = 'Cita agendada' AND COALESCE(estado_cita,'Pendiente') = 'Pendiente'").first()).n : null;
  return json({ filas, citasPendientes: citasPend, hoy });
}

// ---------- Tiempo con el panel abierto ----------
// ---------- Buscador de negocios (Google Places API) ----------
// Busca "tipo de negocio + ciudad" en Google Maps y devuelve los que están
// abiertos, marcando si tienen web, solo redes o nada, y si ya están en el
// panel. Necesita el secreto GOOGLE_PLACES_KEY. Cada página de resultados es
// una petición a Google (de pago pasado el uso gratis), así que hay límite
// diario por persona.
const BUSQUEDAS_DIA = { setter: 25, admin: 150 };
const SOLO_REDES = /(^|\.)(facebook\.com|fb\.com|instagram\.com|linktr\.ee|wa\.me|whatsapp\.com|tiktok\.com|twitter\.com|x\.com|business\.site|negocio\.site|google\.com|goo\.gl|g\.page)$/i;

async function buscar(request, env, yo) {
  const clave = env.GOOGLE_PLACES_KEY;
  if (!clave) return json({ error: "El buscador aún no está activado. Falta la clave de Google Maps." }, 503);
  const b = await cuerpo(request);
  const que = texto(b.que, 80), donde = texto(b.donde, 80);
  const pagina = typeof b.pagina === "string" ? b.pagina.slice(0, 2000) : "";
  if (!que || que.length < 2) return json({ error: "Escribe qué tipo de negocio buscas." }, 400);
  if (!donde || donde.length < 2) return json({ error: "Escribe la ciudad o el barrio." }, 400);

  await env.DB.prepare("CREATE TABLE IF NOT EXISTS eq_busquedas (id INTEGER PRIMARY KEY, usuario INTEGER NOT NULL, ts INTEGER NOT NULL)").run();
  const desde = Date.now() - 24 * 3600e3;
  const hechas = await env.DB.prepare("SELECT COUNT(*) n FROM eq_busquedas WHERE usuario = ? AND ts > ?").bind(yo.id, desde).first();
  const limite = BUSQUEDAS_DIA[yo.rol] || BUSQUEDAS_DIA.setter;
  if (hechas && hechas.n >= limite) return json({ error: `Has llegado al límite de ${limite} búsquedas en 24 horas. Mañana puedes seguir.` }, 429);

  const cuerpoG = { textQuery: `${que} en ${donde}`, languageCode: "es", regionCode: "ES", pageSize: 20 };
  if (pagina) cuerpoG.pageToken = pagina;
  let r;
  try { r = await fetch("https://places.googleapis.com/v1/places:searchText", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": clave,
      "X-Goog-FieldMask": "places.id,places.displayName,places.formattedAddress,places.nationalPhoneNumber,places.internationalPhoneNumber,places.websiteUri,places.businessStatus,places.googleMapsUri,places.rating,places.userRatingCount,nextPageToken",
    },
    body: JSON.stringify(cuerpoG),
  }); } catch (e) {
    console.error("places fetch", e);
    return json({ error: "Google no responde ahora mismo. Prueba en un momento." }, 502);
  }
  await env.DB.prepare("INSERT INTO eq_busquedas (usuario, ts) VALUES (?, ?)").bind(yo.id, Date.now()).run();
  if (!r.ok) {
    const t = await r.text();
    console.error("places", r.status, t.slice(0, 500));
    return json({ error: r.status === 403 || r.status === 400 ? "Google ha rechazado la búsqueda. Revisa que la clave y la API (Places API New) estén activadas." : "Google no responde ahora mismo. Prueba en un momento." }, 502);
  }
  const d = await r.json();
  const lugares = (d.places || []).filter((p) => !p.businessStatus || p.businessStatus === "OPERATIONAL");

  const tels = lugares.map((p) => normTel(p.nationalPhoneNumber || p.internationalPhoneNumber)).filter((t) => t.length >= 9);
  const ya = new Map();
  if (tels.length) {
    const q = `SELECT l.tel_norm, l.usuario, l.resultado, u.nombre FROM eq_llamadas l JOIN eq_usuarios u ON u.id = l.usuario WHERE l.tel_norm IN (${tels.map(() => "?").join(",")}) ORDER BY l.actualizado DESC`;
    for (const f of (await env.DB.prepare(q).bind(...tels).all()).results || []) if (!ya.has(f.tel_norm)) ya.set(f.tel_norm, f);
  }

  const negocios = lugares.map((p) => {
    const web = p.websiteUri || "";
    let host = "";
    try { host = web ? new URL(web).hostname.replace(/^www\./, "") : ""; } catch {}
    const tipo = !web ? "sin" : SOLO_REDES.test(host) ? "redes" : "web";
    const tn = normTel(p.nationalPhoneNumber || p.internationalPhoneNumber);
    const prev = ya.get(tn);
    return {
      id: p.id,
      nombre: p.displayName?.text || "",
      direccion: p.formattedAddress || "",
      telefono: p.nationalPhoneNumber || p.internationalPhoneNumber || "",
      web, host, tipo,
      maps: p.googleMapsUri || "",
      valoracion: p.rating || null,
      opiniones: p.userRatingCount || 0,
      enPanel: prev ? { mia: prev.usuario === yo.id, setter: yo.rol === "admin" || prev.usuario === yo.id ? prev.nombre : null, resultado: yo.rol === "admin" || prev.usuario === yo.id ? prev.resultado : null } : null,
    };
  });
  return json({ negocios, siguiente: d.nextPageToken || null, quedan: Math.max(0, limite - (hechas?.n || 0) - 1) });
}

// La página manda un latido cada minuto mientras está abierta y a la vista.
// Cada latido suma un minuto al día de esa persona (como mucho uno por minuto).
async function latido(env, yo) {
  if (yo.rol === "admin") return json({ ok: true });
  const ahora = Date.now();
  const dia = hoyMadrid();
  await env.DB.prepare(`INSERT INTO eq_actividad (usuario, dia, minutos, primera, ultima) VALUES (?, ?, 1, ?, ?)
    ON CONFLICT (usuario, dia) DO UPDATE SET minutos = minutos + CASE WHEN ? - ultima >= 50000 THEN 1 ELSE 0 END,
    ultima = CASE WHEN ? - ultima >= 50000 THEN ? ELSE ultima END`).bind(yo.id, dia, ahora, ahora, ahora, ahora, ahora).run();
  return json({ ok: true });
}

async function actividad(env) {
  const dias = [];
  for (let i = 0; i < 7; i++) { const p = partesMadrid(new Date(Date.now() - i * 864e5)); dias.push(`${p.year}-${p.month}-${p.day}`); }
  const act = (await env.DB.prepare("SELECT usuario, dia, minutos, primera, ultima FROM eq_actividad WHERE dia >= ?").bind(dias[6]).all()).results || [];
  const lls = (await env.DB.prepare("SELECT usuario, creado, resultado FROM eq_llamadas WHERE creado >= ?").bind(Date.now() - 8 * 864e5).all()).results || [];
  const us = (await env.DB.prepare("SELECT id, nombre FROM eq_usuarios WHERE rol <> 'admin' AND activo = 1 ORDER BY nombre").all()).results || [];
  const hora = (ts) => { const p = partesMadrid(new Date(ts)); return `${p.hour}:${p.minute}`; };
  const diaDe = (ts) => { const p = partesMadrid(new Date(ts)); return `${p.year}-${p.month}-${p.day}`; };
  const personas = us.map((u) => ({
    id: u.id, nombre: u.nombre,
    dias: dias.map((d) => {
      const a = act.find((x) => x.usuario === u.id && x.dia === d);
      const mias = lls.filter((l) => l.usuario === u.id && diaDe(l.creado) === d);
      return {
        dia: d, minutos: a ? a.minutos : 0,
        desde: a ? hora(a.primera) : null, hasta: a ? hora(a.ultima) : null,
        llamadas: mias.length, citas: mias.filter((l) => l.resultado === "Cita agendada").length,
        enLinea: !!(a && d === dias[0] && Date.now() - a.ultima < 3 * 60e3),
      };
    }),
  }));
  return json({ dias, personas });
}

// ---------- Equipo (admin) ----------
async function usuarios(env) {
  const r = await env.DB.prepare("SELECT id, nombre, rol, activo, creado FROM eq_usuarios ORDER BY activo DESC, rol DESC, nombre").all();
  return json({ usuarios: r.results || [] });
}

async function nuevoUsuario(request, env) {
  const b = await cuerpo(request);
  const nombre = texto(b.nombre, 40);
  if (!nombre || nombre.length < 2) return json({ error: "Escribe el nombre." }, 400);
  const k = clave_nombre(nombre);
  const existe = await env.DB.prepare("SELECT id, activo FROM eq_usuarios WHERE nombre_k = ?").bind(k).first();
  if (existe) return json({ error: existe.activo ? "Ya hay alguien con ese nombre. Añade la inicial del apellido." : "Ese nombre está desactivado. Reactívalo desde la lista." }, 409);
  const pin = pinNuevo(6);
  const sal = aleatorio(16);
  await env.DB.prepare("INSERT INTO eq_usuarios (nombre, nombre_k, rol, pin_hash, pin_sal, activo, creado) VALUES (?, ?, 'setter', ?, ?, 1, ?)").bind(nombre, k, await hashPin(pin, sal), sal, Date.now()).run();
  return json({ nombre, pin }, 201);
}

async function editarUsuario(request, env, yo, id) {
  const u = await env.DB.prepare("SELECT * FROM eq_usuarios WHERE id = ?").bind(id).first();
  if (!u) return json({ error: "No encontrado" }, 404);
  const b = await cuerpo(request);
  if (b.accion === "pin") {
    const pin = pinNuevo(u.rol === "admin" ? 8 : 6);
    const sal = aleatorio(16);
    await env.DB.prepare("UPDATE eq_usuarios SET pin_hash = ?, pin_sal = ? WHERE id = ?").bind(await hashPin(pin, sal), sal, id).run();
    if (u.id !== yo.id) await env.DB.prepare("DELETE FROM eq_sesiones WHERE usuario = ?").bind(id).run();
    return json({ nombre: u.nombre, pin });
  }
  if (b.accion === "desactivar" || b.accion === "activar") {
    if (u.id === yo.id) return json({ error: "No puedes desactivarte a ti mismo." }, 400);
    await env.DB.prepare("UPDATE eq_usuarios SET activo = ? WHERE id = ?").bind(b.accion === "activar" ? 1 : 0, id).run();
    if (b.accion === "desactivar") await env.DB.prepare("DELETE FROM eq_sesiones WHERE usuario = ?").bind(id).run();
    return json({ ok: true });
  }
  return json({ error: "Acción no válida" }, 400);
}

// ---------- Aviso por email ----------
async function avisarCita(env, l) {
  if (!env.CONTACTO || !env.CONTACTO_DESTINO) return;
  const fecha = l.cita_fecha ? fechaLarga(l.cita_fecha) : "sin fecha";
  const cuerpoTxt = [
    `${l.setter} ha conseguido una cita.`,
    "",
    `Negocio: ${l.negocio}`,
    `Contacto: ${l.persona || "—"}`,
    `Teléfono: ${l.telefono}`,
    `Cita: ${fecha}${l.cita_hora ? " a las " + l.cita_hora : ""}`,
    l.sector ? `Sector: ${l.sector}` : null,
    l.zona ? `Zona: ${l.zona}` : null,
    l.notas ? `\nNotas:\n${l.notas}` : null,
    "",
    "—",
    "Panel del equipo: https://aldero.es/equipo/",
  ].filter((x) => x !== null).join("\r\n");
  const raw = [
    `From: "Equipo Aldero" <web@aldero.es>`,
    `To: ${env.CONTACTO_DESTINO}`,
    `Subject: =?UTF-8?B?${b64(`Nueva cita: ${l.negocio} · ${fecha}${l.cita_hora ? " " + l.cita_hora : ""} (${l.setter})`.replace(/[\r\n]/g, ""))}?=`,
    `Date: ${new Date().toUTCString().replace("GMT", "+0000")}`,
    `Message-ID: <${crypto.randomUUID()}@aldero.es>`,
    "MIME-Version: 1.0",
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
  ].join("\r\n") + "\r\n\r\n" + b64(cuerpoTxt).replace(/.{1,76}/g, "$&\r\n").trimEnd() + "\r\n";
  try { await env.CONTACTO.send(new EmailMessage("web@aldero.es", env.CONTACTO_DESTINO, raw)); }
  catch (err) { console.error("Aviso de cita no enviado", err); }
}

// ---------- Utilidades ----------
function validar(b, nueva) {
  const negocio = texto(b.negocio, 120);
  const telefono = texto(b.telefono, 40);
  const tel_norm = normTel(telefono);
  if (!negocio) return { error: "Falta el nombre del negocio." };
  if (!tel_norm || tel_norm.length < 9) return { error: "Revisa el teléfono." };
  const resultado = RESULTADOS.includes(b.resultado) ? b.resultado : null;
  if (!resultado) return { error: "Elige cómo ha ido la llamada." };
  const sector = SECTORES.includes(b.sector) ? b.sector : null;
  const zona = texto(b.zona, 60) || null;
  const notas = texto(b.notas, 2000, true) || null;
  let volver = null, persona = texto(b.persona, 80) || null, cita_fecha = null, cita_hora = null;
  if (resultado === "Volver a llamar") {
    volver = fechaValida(b.volver) || manana();
  }
  if (resultado === "Cita agendada") {
    cita_fecha = fechaValida(b.cita_fecha);
    cita_hora = /^\d{2}:\d{2}$/.test(String(b.cita_hora || "")) ? b.cita_hora : null;
    if (!persona) return { error: "Apunta con quién es la cita." };
    if (!cita_fecha || !cita_hora) return { error: "Pon el día y la hora de la cita." };
  }
  void nueva;
  return { negocio, telefono, tel_norm, sector, zona, resultado, volver, persona, cita_fecha, cita_hora, notas };
}

function salida(l, yo) {
  const o = {
    id: l.id, negocio: l.negocio, telefono: l.telefono, sector: l.sector, zona: l.zona, resultado: l.resultado,
    volver: l.volver, persona: l.persona, cita_fecha: l.cita_fecha, cita_hora: l.cita_hora, notas: l.notas,
    estado_cita: l.estado_cita, creado: l.creado, actualizado: l.actualizado, setter: l.setter, usuario: l.usuario,
    mia: l.usuario === yo.id,
  };
  if (l.estado_cita === "Venta" || l.estado_cita === "No compra") {
    const venta = l.estado_cita === "Venta" && l.importe != null;
    if (venta) o.importe = l.importe;
    o.porCita = POR_CITA;
    o.comision = red((venta ? l.importe * COMISION : 0) + POR_CITA);
    o.comision_pagada = !!l.comision_pagada;
  }
  return o;
}

async function una(env, id) {
  return env.DB.prepare("SELECT l.*, u.nombre AS setter FROM eq_llamadas l JOIN eq_usuarios u ON u.id = l.usuario WHERE l.id = ?").bind(id).first();
}

function publico(u) { return { id: u.id, nombre: u.nombre, rol: u.rol }; }
function red(n) { return Math.round((n || 0) * 100) / 100; }
function texto(v, max, multilinea) {
  if (v === null || v === undefined) return "";
  let s = String(v);
  s = multilinea ? s.replace(/\r/g, "") : s.replace(/[\r\n\t]+/g, " ");
  return s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim().slice(0, max);
}
function clave_nombre(n) { return n.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim(); }
function normTel(t) {
  let d = String(t || "").replace(/\D/g, "");
  if (d.startsWith("0034")) d = d.slice(4);
  else if (d.length === 11 && d.startsWith("34")) d = d.slice(2);
  return d;
}
function fechaValida(f) { return /^\d{4}-\d{2}-\d{2}$/.test(String(f || "")) && !isNaN(Date.parse(f)) ? f : null; }
function partesMadrid(d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d).map((x) => [x.type, x.value]));
  return p;
}
function hoyMadrid() { const p = partesMadrid(); return `${p.year}-${p.month}-${p.day}`; }
function manana() { const p = partesMadrid(new Date(Date.now() + 864e5)); return `${p.year}-${p.month}-${p.day}`; }
function inicioDiaMadrid() { const p = partesMadrid(); return Date.now() - (+p.hour * 3600e3 + +p.minute * 60e3) - (Date.now() % 60e3); }
function fechaLarga(f) {
  const [y, mo, d] = f.split("-").map(Number);
  return new Intl.DateTimeFormat("es-ES", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(Date.UTC(y, mo - 1, d)));
}
function pinNuevo(n) {
  const a = crypto.getRandomValues(new Uint32Array(n));
  return Array.from(a, (x) => x % 10).join("");
}
function aleatorio(n) {
  const a = crypto.getRandomValues(new Uint8Array(n));
  return btoa(String.fromCharCode(...a)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
async function sha(s) {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function hashPin(pin, sal) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: new TextEncoder().encode(sal), iterations: 100000 }, k, 256);
  return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function b64(s) {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}
function leerCookie(request) {
  const c = request.headers.get("Cookie") || "";
  const m = c.match(new RegExp(`(?:^|;\\s*)${COOKIE}=([A-Za-z0-9_-]{20,})`));
  return m ? m[1] : null;
}
function origenValido(request) {
  const o = request.headers.get("Origin");
  if (!o) return false;
  if (o === ORIGEN) return true;
  try { return new URL(o).host === new URL(request.url).host; } catch { return false; }
}
async function cuerpo(request) {
  const t = await request.text();
  if (t.length > 20000) return {};
  try { const j = JSON.parse(t); return j && typeof j === "object" ? j : {}; } catch { return {}; }
}
function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "X-Robots-Tag": "noindex", ...extra },
  });
}

// Para crear el primer administrador desde fuera (no se usa en las rutas).
export { hashPin, aleatorio, pinNuevo };
