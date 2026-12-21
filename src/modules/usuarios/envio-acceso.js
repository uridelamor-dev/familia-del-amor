// Mandar a alguien su usuario y su contraseña por WhatsApp, con un botón desde su ficha (dic 2026).
//
// Solo se puede mandar una contraseña PROVISIONAL: la que la persona ya eligió no la sabe nadie
// (se guarda cifrada sin vuelta atrás). Por eso:
//   · si tiene una provisional vigente y legible → se manda esa, sin tocar nada;
//   · si ya eligió la suya, o la provisional caducó o no se puede leer → hace falta una nueva, y
//     eso le cambia la contraseña. Se pide confirmación antes (`necesitaNueva`).
// La contraseña nunca se guarda en ningún registro ni sale en la respuesta: solo viaja en el WhatsApp.

const ROLES_PANEL = ["direccion", "encargado", "rrhh", "marketing", "contabilidad", "mantenimiento"];

/** ¿Se puede mandar la que tiene, o hace falta una nueva? */
export function queMandar({ passTemporal, provisional, coincide, caducada }) {
  if (passTemporal && provisional && coincide && !caducada) return { reusar: true };
  const motivo = !passTemporal
    ? "Ya ha elegido su propia contraseña y esa no la sabe nadie."
    : caducada ? "Su contraseña provisional ha caducado."
    : "Su contraseña provisional no se puede recuperar.";
  return { reusar: false, motivo };
}

const fecha = (iso) => {
  const d = new Date(iso);
  return Number.isFinite(d.getTime()) ? d.toLocaleDateString("es-ES", { day: "numeric", month: "long", timeZone: "Europe/Madrid" }) : null;
};

const capitalizar = (t) => t ? t.charAt(0).toLocaleUpperCase("es") + t.slice(1).toLocaleLowerCase("es") : t;

export function mensajeAcceso({ nombre, username, password, pin, rol, caduca, bienvenida = false, base = "https://familiadelamor.org" }) {
  // Solo el nombre de pila y sin gritar: «NEREA DEL AMOR AYLLÓN» → «Nerea».
  const pila = capitalizar(String(nombre || "").trim().split(/\s+/)[0] || "");
  const hasta = caduca ? fecha(caduca) : null;
  const lineas = [
    `Hola${pila ? " " + pila : ""} 👋`,
    ...(bienvenida ? ["", "*¡Bienvenido/a a Família de l'Amor!* Tus datos ya están confirmados."] : []),
    "",
    "Estos son tus datos para entrar en *Mi app* de Família de l'Amor (tu horario, tus horas y tus vacaciones):",
    "",
    `📱 ${base}/mi/`,
    `👤 *Usuario:* ${username}`,
    `🔑 *Contraseña provisional:* ${password}`,
  ];
  if (pin) lineas.push(`⏱️ *PIN para fichar:* ${pin}`);
  if (ROLES_PANEL.includes(String(rol))) lineas.push("", `🖥️ Con el mismo usuario entras también al panel: ${base}/panel/`);
  lineas.push("", `Al entrar te pedirá elegir tu propia contraseña${hasta ? ` (esta provisional vale hasta el ${hasta})` : ""}.`,
    "No compartas estos datos con nadie.");
  return lineas.join("\n");
}

/** El número, solo con los últimos 3 dígitos a la vista, para confirmar a quién se mandó. */
export const telefonoOculto = (t) => {
  const d = String(t || "").replace(/\D/g, "");
  return d.length > 3 ? "···" + d.slice(-3) : d;
};
