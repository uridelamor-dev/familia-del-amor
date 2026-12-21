// Usuarios — acceso: contraseña inicial y freno a los intentos de login. PURO.
//
// ┌──────────────────────────────────────────────────────────────────────────────┐
// │  LA CONTRASEÑA INICIAL DE UN TRABAJADOR ES SU USUARIO + EL AÑO, Y ESO SOLO   │
// │  VALE PORQUE: SOLO SIRVE PARA ELEGIR OTRA EN EL MISMO LOGIN, CADUCA A LOS 7  │
// │  DÍAS Y NO LA LLEVA NADIE CUYA CUENTA ABRA EL PANEL (encargados, oficina).   │
// │                                                                              │
// │  Entre que se pone y la persona entra por primera vez, cualquiera que sepa   │
// │  su usuario puede entrar. Es una ventana real y corta, y es el precio de     │
// │  poder repartir accesos a cuarenta personas sin ir de una en una (decisión   │
// │  de Uriel, dic 2026). Lo que NO se puede es quitar ninguna de las tres       │
// │  condiciones: sin ellas, esas cuentas quedan abiertas para siempre.          │
// └──────────────────────────────────────────────────────────────────────────────┘
//
// El freno al login funciona en dos capas, y son distintas a propósito:
//
//   · Por IP, en memoria: corta el barrido de miles de intentos desde un sitio.
//   · Por usuario, en la base: sobrevive a un reinicio y no se puede esquivar
//     cambiando de red. Es un RETRASO progresivo, no un bloqueo permanente, para que
//     nadie pueda dejar fuera a la dirección probando contraseñas a propósito.

export const MIN_PASSWORD = 6;

// Contraseña inicial (dic 2026, decisión de Uriel): el usuario seguido del año, «kevin.a2026».
// Se devuelve para poder decírsela a la persona, y la cuenta queda marcada como «tiene que
// cambiarla». Al ser adivinable, tres cosas la acotan:
//   · solo la llevan los TRABAJADORES. Encargados y oficina abren el panel con datos de todo
//     el equipo y llevan una al azar (`llevaPasswordPredecible`);
//   · quien entra con ella tiene que elegir otra en ese mismo momento (`esPasswordPredecible`);
//   · caduca a los DIAS_PROVISIONAL días si nadie la ha usado (`provisionalCaducada`).
export const DIAS_PROVISIONAL = 7;
export const passwordInicial = (username, anio) => `${String(username || "").trim()}${anio}`;

export function llevaPasswordPredecible({ rol, local } = {}) {
  return rol === "trabajador" && String(local || "").trim() !== "Oficina";
}

// ¿Es de las adivinables? El usuario tal cual (la inicial antigua) o el usuario + un año.
export function esPasswordPredecible(password, username) {
  const u = String(username || "").trim().toLowerCase();
  const p = String(password || "").toLowerCase();
  if (!u) return false;
  return p === u || (p.length === u.length + 4 && p.startsWith(u) && /^\d{4}$/.test(p.slice(u.length)));
}

export const caducidadProvisional = (ahoraMs = Date.now()) => new Date(ahoraMs + DIAS_PROVISIONAL * 864e5).toISOString();

export function provisionalCaducada(usuario = {}, ahoraMs = Date.now()) {
  if (!usuario.pass_temporal || !usuario.pass_prov_caduca) return false;
  const t = Date.parse(usuario.pass_prov_caduca);
  return Number.isFinite(t) && t < ahoraMs;
}

// ¿Vale como contraseña nueva? Deliberadamente laxo en composición y estricto en las dos
// cosas que importan: que tenga cuerpo y que no sea la que traía puesta.
// La contraseña de ejemplo está escrita en el código (y en la documentación): es pública. No
// deja entrar a nadie; quien la use tiene que elegir otra en el mismo login (dic 2026).
export const PASSWORD_EJEMPLO = "tapeta2024";

/**
 * `libre` (trabajadores, dic 2026, decisión de Uriel): sin mínimo de largo ni de símbolos, para
 * que puedan poner lo que quieran, también el mismo número que el PIN. Solo se les impide lo que
 * anularía el cambio: dejarla vacía o volver a poner la provisional que conoce todo el mundo
 * (su usuario, usuario + año o la de ejemplo). Encargados, oficina y Dirección siguen con mínimo.
 */
export function validarPassword(nueva, { username = "", libre = false } = {}) {
  const p = String(nueva || "");
  if (!p.trim()) return { ok: false, error: "Escribe una contraseña." };
  if (p === PASSWORD_EJEMPLO) return { ok: false, error: "Esa es la contraseña de ejemplo: elige otra." };
  if (!libre && p.length < MIN_PASSWORD) return { ok: false, error: `La contraseña necesita al menos ${MIN_PASSWORD} caracteres.` };
  if (p.toLowerCase() === String(username || "").trim().toLowerCase()) {
    return { ok: false, error: "No puede ser igual que tu usuario: esa es justo la que hay que cambiar." };
  }
  if (esPasswordPredecible(p, username)) {
    return { ok: false, error: "No puede ser tu usuario con un año: así es la provisional y cualquiera la adivina." };
  }
  if (/^\s+$/.test(p)) return { ok: false, error: "La contraseña no puede ser solo espacios." };
  return { ok: true };
}

// ── Freno por usuario ────────────────────────────────────────────────────────
// Tras 5 fallos empieza a costar, y sube hasta 15 minutos. No pasa de ahí: un bloqueo
// permanente por usuario permitiría que alguien dejara fuera al encargado a propósito.
export const FALLOS_ANTES_DE_FRENAR = 5;
export const ESPERAS_SEG = [30, 120, 300, 900];

export function esperaTrasFallo(intentos) {
  const n = Number(intentos) || 0;
  if (n < FALLOS_ANTES_DE_FRENAR) return 0;
  const escalon = Math.min(n - FALLOS_ANTES_DE_FRENAR, ESPERAS_SEG.length - 1);
  return ESPERAS_SEG[escalon];
}

export function estadoFreno(usuario = {}, ahoraMs = Date.now()) {
  const hasta = usuario.login_bloqueado_hasta ? Date.parse(usuario.login_bloqueado_hasta) : 0;
  if (!hasta || !Number.isFinite(hasta) || hasta <= ahoraMs) return { frenado: false, segundos: 0 };
  const segundos = Math.ceil((hasta - ahoraMs) / 1000);
  return {
    frenado: true, segundos,
    mensaje: `Demasiados intentos fallidos. Prueba otra vez en ${textoEspera(segundos)}.`,
  };
}

export function textoEspera(segundos) {
  if (segundos < 60) return `${segundos} segundos`;
  const min = Math.ceil(segundos / 60);
  return min === 1 ? "1 minuto" : `${min} minutos`;
}

export function trasFalloLogin(usuario = {}, ahoraMs = Date.now()) {
  const intentos = Number(usuario.login_intentos || 0) + 1;
  const espera = esperaTrasFallo(intentos);
  return {
    login_intentos: intentos,
    login_bloqueado_hasta: espera ? new Date(ahoraMs + espera * 1000).toISOString() : null,
    segundos: espera,
  };
}

export const trasLoginCorrecto = () => ({ login_intentos: 0, login_bloqueado_hasta: null });

// ── Qué pasa con la contraseña sin estrenar ─────────────────────────────────
// NO bloquea. Se probó a cortar el paso hasta cambiarla y el resultado fue gente sin poder
// trabajar por un formulario: el encargado que abre el local a las siete no puede quedarse
// fuera del panel por esto. Se marca la cuenta, se avisa, y se puede posponer.
//
// La marca sigue sirviendo para dos cosas: enseñar el aviso, y que dirección vea de un vistazo
// qué cuentas siguen con la contraseña que les dieron.
