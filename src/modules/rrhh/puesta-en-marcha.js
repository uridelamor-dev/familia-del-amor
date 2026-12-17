// Puesta en marcha de un local: ¿puede empezar a fichar y a trabajar con cuadrante el día X?
//
// Módulo PURO: recibe lo que el servidor ya ha leído (personas, tablets, semanas) y devuelve la
// lista de pasos con quién falta en cada uno. No guarda nada ni calcula nada que no esté ya en
// su tabla de siempre: el PIN en `users`, el contrato en `hor_contratos`, las áreas en
// `hor_worker_areas`, las tablets en `fic_dispositivos` y el cuadrante en `hor_semanas`.
//
// Dos niveles, y la diferencia importa:
//   - BLOQUEA: sin esto no se puede fichar ese día (no hay tablet, o la persona no tiene PIN).
//   - IMPORTANTE: se puede fichar, pero el reloj no tendrá con qué compararse o el cuadrante
//     no sabrá cuántas horas le tocan. Se trabaja, pero los números saldrán cojos.
//   - RECOMENDABLE: sin teléfono no le llega el cuadrante ni su PIN por WhatsApp.

const ORDEN = ["plantilla", "tablet", "pin", "contrato", "areas", "cuadrante", "telefono"];

const quien = (p) => ({ id: p.id, nombre: p.nombre });

/**
 * @param {object} a
 * @param {string} a.local
 * @param {string} a.fecha            YYYY-MM-DD, el día de arranque
 * @param {Array}  a.personas         [{id, nombre, tiene_pin, pin_temporal, telefono, areas, horas}]
 * @param {number} a.tablets          tablets activas (no revocadas) del centro
 * @param {Array}  a.semanas          [{lunes, estado}] de la semana del arranque (puede venir vacía)
 * @param {string} a.lunes            lunes de la semana del arranque
 */
export function evaluarArranque({ local, fecha, personas = [], tablets = 0, semanas = [], lunes = null }) {
  const total = personas.length;
  const pasos = [];
  const paso = (clave, nivel, titulo, faltan, ayuda, extra = {}) => pasos.push({
    clave, nivel, titulo,
    // Hecho, no se repite el sermón de para qué sirve: se dice que está.
    ayuda: faltan.length ? ayuda : "Completo: lo tiene todo el mundo.",
    ok: faltan.length === 0,
    hechos: total - faltan.length, total,
    faltan: faltan.map(quien),
    ...extra,
  });

  if (!total) {
    pasos.push({ clave: "plantilla", nivel: "bloquea", titulo: "Plantilla", ok: false, hechos: 0, total: 0, faltan: [],
      ayuda: "No hay nadie dado de alta en este local para esa fecha. Da de alta a su equipo o confirma que lo cubre otro local." });
  }

  pasos.push({
    clave: "tablet", nivel: "bloquea", titulo: "Tablet para fichar",
    ok: tablets > 0, hechos: tablets > 0 ? 1 : 0, total: 1, faltan: [],
    ayuda: tablets > 0
      ? `${tablets} tablet${tablets === 1 ? "" : "s"} dada${tablets === 1 ? "" : "s"} de alta.`
      : "Da de alta una tablet en Fichajes → Tablets y abre su enlace en la tablet del local.",
  });

  if (total) {
    paso("pin", "bloquea", "PIN de fichaje",
      personas.filter((p) => !p.tiene_pin),
      "Sin PIN no puede fichar. Se le da uno provisional y lo cambia él desde su perfil.",
      { provisionales: personas.filter((p) => p.tiene_pin && p.pin_temporal).length });

    paso("contrato", "importante", "Horas de contrato",
      personas.filter((p) => !(Number(p.horas) > 0)),
      "Sin horas de contrato el cuadrante no sabe cuántas le tocan y la bolsa no cuenta las de más o de menos.");

    paso("areas", "importante", "Áreas",
      personas.filter((p) => !(Number(p.areas) > 0)),
      "Sin área, el generador del cuadrante puede ponerle en cualquier puesto.");
  }

  const pub = semanas.find((s) => s.estado === "publicado");
  const borrador = semanas.find((s) => s.estado === "borrador");
  pasos.push({
    clave: "cuadrante", nivel: "importante", titulo: "Cuadrante publicado",
    ok: !!pub, hechos: pub ? 1 : 0, total: 1, faltan: [], lunes,
    ayuda: pub
      ? "La semana del arranque está publicada: el reloj tiene con qué compararse."
      : borrador
        ? "La semana del arranque está en borrador. Publícala para que el equipo la vea y el reloj tenga con qué compararse."
        : "La semana del arranque no tiene cuadrante. Se puede fichar igual, pero todo saldrá «sin turno».",
  });

  if (total) {
    paso("telefono", "recomendable", "Teléfono",
      personas.filter((p) => !String(p.telefono || "").trim()),
      "Sin teléfono no le llega el cuadrante ni su PIN por WhatsApp.");
  }

  pasos.sort((a, b) => ORDEN.indexOf(a.clave) - ORDEN.indexOf(b.clave));
  const bloquean = pasos.filter((p) => !p.ok && p.nivel === "bloquea").length;
  const importantes = pasos.filter((p) => !p.ok && p.nivel === "importante").length;
  return {
    local, fecha, total, pasos, bloquean, importantes,
    estado: bloquean ? "no_puede" : importantes ? "a_medias" : "listo",
  };
}

/** Resumen de una línea para la tabla de todos los locales. */
export function textoEstado(r) {
  if (r.estado === "listo") return "Listo";
  if (r.estado === "a_medias") return "Puede fichar, faltan datos";
  return "No puede fichar todavía";
}
