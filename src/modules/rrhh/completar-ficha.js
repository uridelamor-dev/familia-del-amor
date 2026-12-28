// «Completa tu ficha» (dic 2026). Desde la ficha del trabajador, RR. HH. o Dirección le mandan
// por WhatsApp un enlace personal (7 días) que abre una página con SOLO lo que le falta de lo que
// puede rellenar él: DNI, nacimiento, correo, dirección, cuenta y tallas. Lo de la empresa
// (jornada, contrato, categoría, local, horas) no se le pregunta nunca.
//
// Reglas que no se tocan:
//   · solo se rellenan HUECOS: lo que ya está en la ficha no se puede pisar desde el enlace;
//   · el enlace es un token de 32 bytes del que la base solo guarda el hash (igual que el alta);
//   · pedirlo otra vez anula el enlace anterior;
//   · el día que empezó NO cambia su fecha de alta: queda apuntado (`inicio_dicho`) y RR. HH. lo acepta
//     o deja la que había. De esa fecha salen la antigüedad y las vacaciones.

export const COMPLETAR_SCHEMA = `CREATE TABLE IF NOT EXISTS rrhh_completar (
  id SERIAL PRIMARY KEY, token_hash TEXT UNIQUE NOT NULL, worker_id INTEGER NOT NULL,
  campos JSONB NOT NULL, estado TEXT NOT NULL DEFAULT 'pendiente',
  creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(), vence_en TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '7 days',
  creado_por TEXT, hecho_en TIMESTAMPTZ, guardados JSONB
);
CREATE INDEX IF NOT EXISTS idx_rrhh_completar_worker ON rrhh_completar (worker_id, estado);`;
// El día que él dice que empezó, y cuándo lo miró RR. HH. Va aparte de `fecha_alta` a propósito.
export const INICIO_SCHEMA = `ALTER TABLE rrhh_datos_alta ADD COLUMN IF NOT EXISTS inicio_dicho TEXT, ADD COLUMN IF NOT EXISTS inicio_visto_en TEXT`;

// Lo que puede rellenar el propio trabajador, en el orden en que se le pregunta.
// `donde`: «users» o «alta» (rrhh_datos_alta).
export const CAMPOS_TRABAJADOR = [
  { k: "dni", corto: "DNI", label: "DNI o NIE", tipo: "text", donde: "users", ayuda: "Ej.: 12345678Z" },
  { k: "fecha_nac", corto: "fecha de nacimiento", label: "Fecha de nacimiento", tipo: "date", donde: "users" },
  { k: "email", corto: "correo", label: "Correo electrónico", tipo: "email", donde: "users" },
  { k: "inicio_dicho", corto: "primer día de trabajo", label: "¿Qué día empezaste a trabajar aquí?", tipo: "date", donde: "alta",
    ayuda: "Si has estado más de una vez, el día que empezaste esta última. Si no lo sabes seguro, míralo en tu contrato o déjalo en blanco." },
  { k: "direccion", corto: "dirección", label: "Dirección (calle, número, piso)", tipo: "text", donde: "alta" },
  { k: "codigo_postal", corto: "código postal", label: "Código postal", tipo: "text", donde: "alta" },
  { k: "poblacion", corto: "población", label: "Población", tipo: "text", donde: "alta" },
  { k: "pais", corto: "país", label: "País", tipo: "text", donde: "alta" },
  { k: "iban", corto: "cuenta bancaria", label: "Cuenta bancaria (IBAN) para la nómina", tipo: "text", donde: "alta", ayuda: "Empieza por ES y tiene 24 caracteres" },
  { k: "talla_camiseta", corto: "talla de camiseta", label: "Talla de camiseta", tipo: "talla", donde: "alta" },
  { k: "talla_sudadera", corto: "talla de sudadera", label: "Talla de sudadera", tipo: "talla", donde: "alta" },
];
const POR_CLAVE = Object.fromEntries(CAMPOS_TRABAJADOR.map((c) => [c.k, c]));
export const TALLAS = ["XS", "S", "M", "L", "XL", "XXL"];

/** El día que dice que empezó: un día real, no futuro y no antes de cumplir 14. Devuelve el error o null. */
export function errorInicio(v, { hoy, nacimiento = null } = {}) {
  const s = String(v ?? "").trim();
  const d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(s + "T00:00:00Z") : null;
  if (!d || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) return "Revisa el día en que empezaste.";
  if (s > hoy) return "El día en que empezaste no puede ser futuro.";
  const nac = String(nacimiento || "").slice(0, 10);
  if (s < "1960-01-01" || (/^\d{4}-/.test(nac) && Number(s.slice(0, 4)) - Number(nac.slice(0, 4)) < 14)) return "Revisa el año en que empezaste.";
  return null;
}

const vacio = (v) => v == null || String(v).trim() === "";

/** Las claves que le faltan y puede rellenar él, a partir de su ficha (users + datos de alta). */
export function queFalta(ficha = {}) {
  return CAMPOS_TRABAJADOR.filter((c) => vacio(ficha[c.k])).map((c) => c.k);
}

/** Lo que enseña la página: solo lo pedido que SIGUE vacío (si RR. HH. lo rellenó entre medias, ya no sale). */
export function camposParaPagina(pedidos = [], ficha = {}) {
  return pedidos.filter((k) => POR_CLAVE[k] && vacio(ficha[k])).map((k) => {
    const { label, tipo, ayuda } = POR_CLAVE[k];
    return { k, label, tipo, ...(ayuda ? { ayuda } : {}) };
  });
}

/**
 * Lo que se guarda de lo que manda el trabajador: solo claves pedidas, aún vacías y no vacías en
 * lo enviado. Devuelve { users: {...}, alta: {...} } ya separados por tabla (los valores se
 * validan aparte con `sanearDatosAlta`).
 */
export function repartir(validados = {}, pedidos = [], ficha = {}) {
  const users = {}, alta = {};
  for (const k of pedidos) {
    const c = POR_CLAVE[k];
    if (!c || !vacio(ficha[k]) || vacio(validados[k])) continue;
    (c.donde === "users" ? users : alta)[k] = validados[k];
  }
  return { users, alta };
}

/** «correo, cuenta bancaria y talla de sudadera» */
export function listaCorta(faltan = []) {
  const que = faltan.map((k) => POR_CLAVE[k]?.corto).filter(Boolean);
  return que.length > 1 ? `${que.slice(0, -1).join(", ")} y ${que[que.length - 1]}` : que[0] || "";
}
const textoFaltan = (faltan) => faltan.map((k) => POR_CLAVE[k]?.corto).filter(Boolean);

const capitalizar = (t) => t ? t.charAt(0).toLocaleUpperCase("es") + t.slice(1).toLocaleLowerCase("es") : t;

export function mensajeCompletar({ nombre, token, faltan = [], base = "https://familiadelamor.org" }) {
  const pila = capitalizar(String(nombre || "").trim().split(/\s+/)[0] || "");
  const que = textoFaltan(faltan);
  const lista = que.length > 1 ? `${que.slice(0, -1).join(", ")} y ${que[que.length - 1]}` : que[0] || "unos datos";
  return [
    `Hola${pila ? " " + pila : ""} 👋`,
    "",
    `Para tener tu ficha completa en Família de l'Amor nos falta: *${lista}*.`,
    "",
    "Rellénalo aquí, es un momento:",
    `${base}/completar-ficha.html#${token}`,
    "",
    "El enlace es personal y vale durante 7 días. ¡Gracias!",
  ].join("\n");
}
