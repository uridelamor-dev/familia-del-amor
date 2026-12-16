import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { detectarConflictos, resumirConflictos, contratoVigente, contratosSolapados, BLOQUEA, AVISA } from "../../src/modules/horarios/conflictos.js";
import { transitar, puedeTransitar, validarPublicacion, construirSnapshot, versionVigenteEn, compararSnapshots } from "../../src/modules/horarios/versiones.js";
import { canonicalizar, serializarCanonico, hashCanonico } from "../../src/core/canonico.js";

const LUNES = "2026-08-10";
const EQUIPO = [{ id: 1, nombre: "KEVIN" }, { id: 2, nombre: "JUDIT" }];
const t = (o) => ({ tipo: "turno", area_id: 10, tramo_id: 1, fin_abierto: false, ...o });
const tipos = (c) => c.map((x) => x.tipo).sort();

describe("conflictos — lo que bloquea", () => {
  test("una persona en dos sitios a la vez", () => {
    const c = detectarConflictos({ lunes: LUNES, trabajadores: EQUIPO, asignaciones: [
      t({ id: 1, worker_id: 1, dia: "2026-08-10", inicio_min: 660, fin_min: 960 }),
      t({ id: 2, worker_id: 1, dia: "2026-08-10", inicio_min: 900, fin_min: 1200 }),
    ]});
    const s = c.find((x) => x.tipo === "solape");
    assert.equal(s.severidad, BLOQUEA);
    assert.match(s.mensaje, /KEVIN.*se pisan/);
  });

  test("turno durante unas vacaciones aprobadas", () => {
    const c = detectarConflictos({
      lunes: LUNES, trabajadores: EQUIPO,
      asignaciones: [t({ id: 1, worker_id: 2, dia: "2026-08-12", inicio_min: 660, fin_min: 960 })],
      ausencias: [{ worker_id: 2, tipo: "vacaciones", desde: "2026-08-10", hasta: "2026-08-16", estado: "aprobada" }],
    });
    const a = c.find((x) => x.tipo === "ausencia");
    assert.equal(a.severidad, BLOQUEA);
    assert.match(a.mensaje, /JUDIT.*vacaciones/);
  });

  test("una ausencia sin aprobar no bloquea", () => {
    const c = detectarConflictos({
      lunes: LUNES, trabajadores: EQUIPO,
      asignaciones: [t({ id: 1, worker_id: 2, dia: "2026-08-12", inicio_min: 660, fin_min: 960 })],
      ausencias: [{ worker_id: 2, tipo: "permiso", desde: "2026-08-12", hasta: "2026-08-12", estado: "pendiente" }],
    });
    assert.equal(c.filter((x) => x.tipo === "ausencia").length, 0);
  });

  test("EL TURNO PARTIDO NO ES UN CONFLICTO", () => {
    const c = detectarConflictos({ lunes: LUNES, trabajadores: EQUIPO, asignaciones: [
      t({ id: 1, worker_id: 1, dia: "2026-08-10", inicio_min: 660, fin_min: 900 }),
      t({ id: 2, worker_id: 1, dia: "2026-08-10", inicio_min: 1200, fin_min: 1500 }),
    ]});
    assert.deepEqual(tipos(c), [], "partir el turno es lo normal en hostelería");
  });
});

describe("conflictos — lo que solo avisa", () => {
  test("descanso corto entre el cierre y la mañana siguiente", () => {
    // Cierra a las 02:00 del martes (1560, día de negocio lunes) y entra el martes a las 11:00.
    const c = detectarConflictos({ lunes: LUNES, trabajadores: EQUIPO, asignaciones: [
      t({ id: 1, worker_id: 1, dia: "2026-08-10", inicio_min: 1200, fin_min: 1560 }),
      t({ id: 2, worker_id: 1, dia: "2026-08-11", inicio_min: 660, fin_min: 960 }),
    ]});
    const d = c.find((x) => x.tipo === "descanso_insuficiente");
    assert.equal(d.severidad, AVISA, "a veces hay que hacerlo; se avisa, no se prohíbe");
    assert.match(d.mensaje, /descansa 9 h/);
  });

  test("con 12 horas justas ya no avisa", () => {
    const c = detectarConflictos({ lunes: LUNES, trabajadores: EQUIPO, asignaciones: [
      t({ id: 1, worker_id: 1, dia: "2026-08-10", inicio_min: 1200, fin_min: 1440 }), // hasta las 24:00
      t({ id: 2, worker_id: 1, dia: "2026-08-11", inicio_min: 720, fin_min: 960 }),   // entra a las 12:00
    ]});
    assert.equal(c.filter((x) => x.tipo === "descanso_insuficiente").length, 0);
  });

  test("días seguidos sin librar", () => {
    const asignaciones = ["10","11","12","13","14","15","16"].map((d, i) =>
      t({ id: i + 1, worker_id: 1, dia: `2026-08-${d}`, inicio_min: 660, fin_min: 900 }));
    const c = detectarConflictos({ lunes: LUNES, trabajadores: EQUIPO, asignaciones });
    const s = c.find((x) => x.tipo === "sin_libranza");
    assert.match(s.mensaje, /7 días seguidos/);
  });

  test("horas por encima del contrato", () => {
    const asignaciones = ["10","11","12","13","14"].map((d, i) =>
      t({ id: i + 1, worker_id: 1, dia: `2026-08-${d}`, inicio_min: 600, fin_min: 1080 })); // 8 h × 5 = 40
    const c = detectarConflictos({
      lunes: LUNES, trabajadores: EQUIPO, asignaciones,
      contratos: [{ worker_id: 1, desde: "2024-01-01", hasta: null, horas_semana: 30 }],
    });
    const e = c.find((x) => x.tipo === "exceso_semanal");
    assert.match(e.mensaje, /40 h y su contrato son 30/);
  });

  test("jornada muy larga en un día, aunque sea partida", () => {
    const c = detectarConflictos({ lunes: LUNES, trabajadores: EQUIPO, asignaciones: [
      t({ id: 1, worker_id: 1, dia: "2026-08-15", inicio_min: 600, fin_min: 960 }),   // 6 h
      t({ id: 2, worker_id: 1, dia: "2026-08-15", inicio_min: 1140, fin_min: 1500 }), // 6 h
    ]});
    assert.ok(c.find((x) => x.tipo === "jornada_larga"), "12 h en un día merece un aviso");
  });

  test("menos gente de la mínima en un turno", () => {
    const c = detectarConflictos({
      lunes: LUNES, trabajadores: EQUIPO,
      areas: [{ id: 10, nombre: "SALA" }], tramos: [{ id: 1, nombre: "MAÑANA" }],
      asignaciones: [t({ id: 1, worker_id: 1, dia: "2026-08-15", inicio_min: 660, fin_min: 960 })],
      necesidades: [{ dow: 5, area_id: 10, tramo_id: 1, minimo: 4 }],  // sábado
    });
    const b = c.find((x) => x.tipo === "bajo_minimo");
    assert.match(b.mensaje, /hay 1 y hacen falta 4/);
  });
});

describe("conflictos — resumen", () => {
  test("con un solape no se puede publicar", () => {
    const r = resumirConflictos([{ tipo: "solape", severidad: BLOQUEA }, { tipo: "sin_libranza", severidad: AVISA }]);
    assert.equal(r.puedePublicar, false);
    assert.equal(r.bloquean.length, 1);
    assert.equal(r.avisan.length, 1);
  });
  test("solo con avisos sí se puede", () => {
    assert.equal(resumirConflictos([{ tipo: "sin_libranza", severidad: AVISA }]).puedePublicar, true);
  });
});

describe("contratoVigente", () => {
  const cs = [
    { worker_id: 1, desde: "2024-01-01", hasta: "2026-05-31", horas_semana: 20 },
    { worker_id: 1, desde: "2026-06-01", hasta: null, horas_semana: 30 },
  ];
  test("coge el que estaba vigente en esa fecha", () => {
    assert.equal(contratoVigente(cs, 1, "2026-03-01").horas_semana, 20);
    assert.equal(contratoVigente(cs, 1, "2026-08-10").horas_semana, 30);
  });
  test("antes del primero no hay contrato", () => {
    assert.equal(contratoVigente(cs, 1, "2023-01-01"), null);
  });
});

describe("versiones — máquina de estados", () => {
  test("el camino normal", () => {
    assert.equal(transitar("borrador", "publicar").estado, "publicado");
    assert.equal(transitar("publicado", "sustituir").estado, "sustituido");
    assert.equal(transitar("publicado", "cerrar").estado, "cerrado");
  });
  test("lo cerrado no se toca", () => {
    assert.ok(transitar("cerrado", "publicar").error);
    assert.equal(puedeTransitar("cerrado", "publicar"), false);
  });
  test("un borrador no se puede cerrar sin publicar", () => {
    assert.ok(transitar("borrador", "cerrar").error);
  });
  test("lo sustituido es terminal", () => {
    assert.ok(transitar("sustituido", "publicar").error);
  });
});

describe("versiones — publicar", () => {
  const solape = { tipo: "solape", severidad: "bloquea" };
  const aviso = { tipo: "sin_libranza", severidad: "avisa" };
  test("un solape lo impide", () => {
    const r = validarPublicacion({ estado: "borrador", conflictos: [solape] });
    assert.equal(r.ok, false);
    assert.equal(r.bloquean.length, 1);
  });
  test("los avisos piden confirmación, no impiden", () => {
    const r = validarPublicacion({ estado: "borrador", conflictos: [aviso] });
    assert.equal(r.ok, false);
    assert.equal(r.requiereConfirmacion, true);
    const r2 = validarPublicacion({ estado: "borrador", conflictos: [aviso], avisosAceptados: ["sin_libranza"] });
    assert.equal(r2.ok, true, "asumiéndolos sí se publica, y queda escrito");
  });
  test("sin nada que revisar se publica directamente", () => {
    assert.equal(validarPublicacion({ estado: "borrador", conflictos: [] }).ok, true);
  });
  test("no se republica lo ya publicado", () => {
    assert.equal(validarPublicacion({ estado: "publicado", conflictos: [] }).ok, false);
  });
});

describe("versiones — el snapshot y la pregunta de dentro de dos años", () => {
  const base = {
    semana: { local: "Blanes", lunes: LUNES, version: 1 },
    dias: ["2026-08-10"],
    areas: [{ id: 10, nombre: "SALA", orden: 1 }],
    tramos: [{ id: 1, nombre: "MAÑANA", orden: 1, inicio_min: 660, fin_min: 960 }],
    trabajadores: EQUIPO,
    asignaciones: [t({ id: 1, worker_id: 1, dia: "2026-08-10", inicio_min: 660, fin_min: 960 })],
  };

  test("EL SNAPSHOT GUARDA LOS NOMBRES: si mañana se da de baja, el horario sigue diciendo quién estaba", () => {
    const s = construirSnapshot(base);
    assert.equal(s.asignaciones[0].nombre, "KEVIN");
  });

  test("el hash no cambia aunque cambie el orden de las claves", () => {
    const sha = (txt) => [...txt].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7).toString(16);
    const a = { b: 2, a: 1, c: [{ y: 2, x: 1 }] };
    const b = { c: [{ x: 1, y: 2 }], a: 1, b: 2 };
    assert.equal(serializarCanonico(a), serializarCanonico(b));
    assert.equal(hashCanonico(a, sha), hashCanonico(b, sha));
  });

  test("undefined no se cuela en el JSON", () => {
    assert.equal(serializarCanonico({ a: 1, b: undefined }), '{"a":1}');
  });

  test("versionVigenteEn devuelve la que regía en ese instante", () => {
    const vs = [
      { version: 1, publicado_en: "2026-08-01T10:00:00+02:00", sustituido_en: "2026-08-05T09:00:00+02:00" },
      { version: 2, publicado_en: "2026-08-05T09:00:00+02:00", sustituido_en: null },
    ];
    assert.equal(versionVigenteEn(vs, "2026-08-03T12:00:00+02:00").version, 1);
    assert.equal(versionVigenteEn(vs, "2026-08-09T12:00:00+02:00").version, 2);
    assert.equal(versionVigenteEn(vs, "2026-07-30T12:00:00+02:00"), null, "antes de publicar nada");
  });

  test("cuenta los cambios respecto a lo publicado", () => {
    const antes = construirSnapshot(base);
    const despues = construirSnapshot({
      ...base,
      asignaciones: [
        t({ id: 1, worker_id: 1, dia: "2026-08-10", inicio_min: 660, fin_min: 900 }),  // cambia la hora
        t({ id: 2, worker_id: 2, dia: "2026-08-10", inicio_min: 660, fin_min: 960 }),  // uno nuevo
      ],
    });
    const d = compararSnapshots(antes, despues);
    assert.equal(d.anadidos.length, 2);
    assert.equal(d.quitados.length, 1);
  });
});

// ── El descanso que cruza de una semana a otra ───────────────────────────────
// Es el salto que más se incumple en hostelería —cerrar el domingo a las 02:00 y abrir el
// lunes a las 08:00— y era justo el único que no se comprobaba, porque el detector solo
// miraba dentro de la semana que tenía delante.
describe("descanso entre el domingo y el lunes siguiente", () => {
  const EQUIPO = [{ id: 1, nombre: "Ana" }];
  const LUNES = "2026-08-17";          // semana del 17 al 23 de agosto de 2026
  const DOMINGO = "2026-08-23";
  const LUNES_SIG = "2026-08-24";

  test("cerrar el domingo y abrir el lunes siguiente demasiado pronto AVISA", () => {
    const c = detectarConflictos({
      lunes: LUNES, trabajadores: EQUIPO,
      asignaciones: [{ id: 10, worker_id: 1, dia: DOMINGO, inicio_min: 1200, fin_min: 1560 }],  // 20:00 → 02:00
      vecinas: [{ id: 99, worker_id: 1, dia: LUNES_SIG, inicio_min: 480, fin_min: 960 }],       // 08:00 → 16:00
    });
    const d = c.filter((x) => x.tipo === "descanso_insuficiente");
    assert.equal(d.length, 1, "6 h de descanso, el mínimo son 12");
    assert.equal(d[0].severidad, AVISA, "avisa, no bloquea: sigue siendo decisión del encargado");
    assert.equal(d[0].cruzaSemana, true);
    assert.match(d[0].mensaje, /entre dos semanas/);
  });

  test("con descanso suficiente no dice nada", () => {
    const c = detectarConflictos({
      lunes: LUNES, trabajadores: EQUIPO,
      asignaciones: [{ id: 10, worker_id: 1, dia: DOMINGO, inicio_min: 660, fin_min: 900 }],    // 11:00 → 15:00
      vecinas: [{ id: 99, worker_id: 1, dia: LUNES_SIG, inicio_min: 660, fin_min: 900 }],       // 20 h después
    });
    assert.equal(c.filter((x) => x.tipo === "descanso_insuficiente").length, 0);
  });

  test("también hacia atrás: el domingo ANTERIOR contra el lunes de esta semana", () => {
    const c = detectarConflictos({
      lunes: LUNES, trabajadores: EQUIPO,
      asignaciones: [{ id: 10, worker_id: 1, dia: LUNES, inicio_min: 480, fin_min: 960 }],
      vecinas: [{ id: 99, worker_id: 1, dia: "2026-08-16", inicio_min: 1200, fin_min: 1560 }],
    });
    assert.equal(c.filter((x) => x.tipo === "descanso_insuficiente").length, 1);
  });

  test("los turnos de fuera NO cuentan como horas ni como días seguidos de esta semana", () => {
    // Si contaran, publicar una semana normal empezaría a dar avisos de exceso semanal por
    // horas que pertenecen a otra semana y a otra nómina.
    const c = detectarConflictos({
      lunes: LUNES, trabajadores: EQUIPO,
      contratos: [{ worker_id: 1, desde: "2020-01-01", hasta: null, horas_semana: 8 }],
      asignaciones: [{ id: 10, worker_id: 1, dia: LUNES, inicio_min: 660, fin_min: 1140 }],   // 8 h justas
      vecinas: [{ id: 99, worker_id: 1, dia: "2026-08-16", inicio_min: 480, fin_min: 960 }],
    });
    assert.equal(c.filter((x) => x.tipo === "exceso_semanal").length, 0);
  });

  test("sin vecinas se comporta exactamente como antes", () => {
    const c = detectarConflictos({
      lunes: LUNES, trabajadores: EQUIPO,
      asignaciones: [{ id: 10, worker_id: 1, dia: DOMINGO, inicio_min: 1200, fin_min: 1560 }],
    });
    assert.equal(c.filter((x) => x.tipo === "descanso_insuficiente").length, 0);
  });
});

describe("dos contratos vigentes a la vez", () => {
  test("con el mismo «desde» gana el último escrito, y siempre el mismo", () => {
    // Antes dependía del orden en que Postgres devolviera las filas: «cuántas horas tiene
    // contratadas» podía contestar 20 o 30 en dos peticiones seguidas.
    const cs = [
      { id: 1, worker_id: 7, desde: "2026-01-01", hasta: null, horas_semana: 20 },
      { id: 2, worker_id: 7, desde: "2026-01-01", hasta: null, horas_semana: 30 },
    ];
    assert.equal(contratoVigente(cs, 7, "2026-06-01").horas_semana, 30);
    assert.equal(contratoVigente([...cs].reverse(), 7, "2026-06-01").horas_semana, 30, "da igual el orden de entrada");
  });

  test("contratosSolapados los encuentra y NO los arregla", () => {
    // Con dos contratos pisándose no se puede saber cuál se quiso poner. Elegir por el
    // usuario escribiría en una nómina una cifra que nadie ha decidido.
    const cs = [
      { id: 1, worker_id: 7, desde: "2026-01-01", hasta: null, horas_semana: 20 },
      { id: 2, worker_id: 7, desde: "2026-06-01", hasta: null, horas_semana: 30 },
      { id: 3, worker_id: 8, desde: "2026-01-01", hasta: "2026-05-31", horas_semana: 15 },
      { id: 4, worker_id: 8, desde: "2026-06-01", hasta: null, horas_semana: 25 },
    ];
    const sol = contratosSolapados(cs);
    assert.equal(sol.length, 1, "solo los de la persona 7");
    assert.equal(sol[0].worker_id, "7");
    assert.deepEqual(sol[0].ids, [1, 2]);
  });

  test("una sucesión bien cerrada no se marca", () => {
    assert.equal(contratosSolapados([
      { id: 1, worker_id: 7, desde: "2026-01-01", hasta: "2026-05-31", horas_semana: 20 },
      { id: 2, worker_id: 7, desde: "2026-06-01", hasta: null, horas_semana: 30 },
    ]).length, 0);
  });
});

describe("solo una ausencia aprobada impide publicar", () => {
  const EQUIPO = [{ id: 1, nombre: "Ana" }];
  const LUNES = "2026-08-17";
  const TURNO = [{ id: 5, worker_id: 1, dia: "2026-08-19", inicio_min: 960, fin_min: 1440 }];
  const con = (estado) => detectarConflictos({
    lunes: LUNES, trabajadores: EQUIPO, asignaciones: TURNO,
    ausencias: [{ worker_id: 1, tipo: "vacaciones", desde: "2026-08-18", hasta: "2026-08-21", estado }],
  }).filter((c) => c.tipo === "ausencia");

  test("aprobada BLOQUEA: no puede estar trabajando durante sus vacaciones", () => {
    const c = con("aprobada");
    assert.equal(c.length, 1);
    assert.equal(c[0].severidad, BLOQUEA);
  });
  test("pendiente no bloquea: pedirlas no es tenerlas", () => {
    assert.equal(con("pendiente").length, 0);
  });
  test("rechazada ni cancelada tampoco", () => {
    assert.equal(con("rechazada").length, 0);
    assert.equal(con("cancelada").length, 0);
  });
  test("una fila antigua sin estado se sigue tratando como aprobada", () => {
    // Es lo que eran todas antes de que existiera el circuito de solicitudes.
    const c = detectarConflictos({
      lunes: LUNES, trabajadores: EQUIPO, asignaciones: TURNO,
      ausencias: [{ worker_id: 1, tipo: "baja", desde: "2026-08-18", hasta: "2026-08-21" }],
    }).filter((x) => x.tipo === "ausencia");
    assert.equal(c.length, 1);
    assert.equal(c[0].severidad, BLOQUEA);
  });
});

describe("poner a alguien en un área para la que no está habilitado", () => {
  const cfg = (w) => ({ ...w, areas_configuradas_en: "2026-08-01T10:00:00+02:00" });
  const EQUIPO = [cfg({ id: 1, nombre: "Juan" }), { id: 2, nombre: "Nuevo" }];
  const AREAS = [{ id: 10, nombre: "SALA" }, { id: 12, nombre: "COCINA" }];
  const CAPS = new Map([["1", new Set(["10"])]]);      // Juan solo sala
  const LUNES = "2026-08-17";
  const enCocina = (worker_id) => [{ id: 5, worker_id, dia: "2026-08-19", inicio_min: 960, fin_min: 1440, area_id: 12, tramo_id: 20 }];

  test("AVISA, no bloquea: un sábado a las once puede hacer falta", () => {
    // Un sistema que se lo impida al encargado acaba con el cuadrante hecho en un papel.
    const c = detectarConflictos({ lunes: LUNES, trabajadores: EQUIPO, areas: AREAS,
      asignaciones: enCocina(1), capacidades: CAPS }).filter((x) => x.tipo === "area_no_habilitada");
    assert.equal(c.length, 1);
    assert.equal(c[0].severidad, AVISA);
    assert.match(c[0].mensaje, /Juan no está habilitado para COCINA/);
  });

  test("a quien no está configurado no se le avisa de nada", () => {
    const c = detectarConflictos({ lunes: LUNES, trabajadores: EQUIPO, areas: AREAS,
      asignaciones: enCocina(2), capacidades: CAPS }).filter((x) => x.tipo === "area_no_habilitada");
    assert.equal(c.length, 0);
  });

  test("en su área no dice nada", () => {
    const c = detectarConflictos({ lunes: LUNES, trabajadores: EQUIPO, areas: AREAS,
      asignaciones: [{ id: 5, worker_id: 1, dia: "2026-08-19", inicio_min: 960, fin_min: 1440, area_id: 10 }],
      capacidades: CAPS }).filter((x) => x.tipo === "area_no_habilitada");
    assert.equal(c.length, 0);
  });

  test("sin capacidades, ni se comprueba", () => {
    const c = detectarConflictos({ lunes: LUNES, trabajadores: EQUIPO, areas: AREAS, asignaciones: enCocina(1) });
    assert.equal(c.filter((x) => x.tipo === "area_no_habilitada").length, 0);
  });
});

describe("bajo_minimo con refuerzos", () => {
  // Una necesidad de refuerzo no tiene tramo: lo que la cubre es un turno de la duración
  // pedida dentro de su ventana. Comparando `tramo_id` no se comprobaba de verdad.
  const LUNES = "2026-08-17", LUN = "2026-08-17";
  const AREAS = [{ id: 10, nombre: "SALA" }];
  const REFUERZO = [{ area_id: 10, tramo_id: null, dow: 0, minimo: 1,
    duracion_min: 240, ventana_inicio_min: 960, ventana_fin_min: 1440, etiqueta: "Refuerzo cena" }];

  test("un turno de la duración pedida dentro de la ventana LO CUBRE", () => {
    const c = detectarConflictos({ lunes: LUNES, areas: AREAS, necesidades: REFUERZO,
      asignaciones: [{ id: 1, worker_id: 1, dia: LUN, inicio_min: 1080, fin_min: 1320, area_id: 10, tramo_id: null }],
    }).filter((x) => x.tipo === "bajo_minimo");
    assert.equal(c.length, 0);
  });

  test("y si no hay ninguno, se avisa con la etiqueta del refuerzo", () => {
    const c = detectarConflictos({ lunes: LUNES, areas: AREAS, necesidades: REFUERZO, asignaciones: [] })
      .filter((x) => x.tipo === "bajo_minimo");
    assert.equal(c.length, 1);
    assert.match(c[0].mensaje, /Refuerzo cena/);
  });

  test("un turno de otra duración NO lo cubre", () => {
    const c = detectarConflictos({ lunes: LUNES, areas: AREAS, necesidades: REFUERZO,
      asignaciones: [{ id: 1, worker_id: 1, dia: LUN, inicio_min: 960, fin_min: 1440, area_id: 10, tramo_id: null }],
    }).filter((x) => x.tipo === "bajo_minimo");
    assert.equal(c.length, 1, "8 h no son el refuerzo de 4 h que se pedía");
  });

  test("ni uno que se sale de la ventana", () => {
    const c = detectarConflictos({ lunes: LUNES, areas: AREAS, necesidades: REFUERZO,
      asignaciones: [{ id: 1, worker_id: 1, dia: LUN, inicio_min: 600, fin_min: 840, area_id: 10, tramo_id: null }],
    }).filter((x) => x.tipo === "bajo_minimo");
    assert.equal(c.length, 1);
  });

  test("las necesidades de tramo siguen comprobándose igual", () => {
    const c = detectarConflictos({ lunes: LUNES, areas: AREAS,
      necesidades: [{ area_id: 10, tramo_id: 20, dow: 0, minimo: 1 }],
      tramos: [{ id: 20, nombre: "TARDE" }],
      asignaciones: [{ id: 1, worker_id: 1, dia: LUN, inicio_min: 960, fin_min: 1440, area_id: 10, tramo_id: 20 }],
    }).filter((x) => x.tipo === "bajo_minimo");
    assert.equal(c.length, 0);
  });
});

describe("bajo_minimo dice en qué casilla falta gente", () => {
  // El cuadrante táctil pinta «falta 1» y «falta 1R» en la casilla: necesita el área, el tramo
  // y cuánta gente falta, además del mensaje de siempre.
  const LUNES = "2026-08-17", LUN = "2026-08-17";
  const AREAS = [{ id: 10, nombre: "SALA" }];
  const TRAMOS = [{ id: 1, nombre: "MAÑANA", inicio_min: 480, fin_min: 960 }];
  test("un turno bajo mínimo lleva área, tramo y cuántos faltan", () => {
    const c = detectarConflictos({ lunes: LUNES, areas: AREAS, tramos: TRAMOS, asignaciones: [],
      necesidades: [{ area_id: 10, tramo_id: 1, dow: 0, minimo: 2 }] }).find((x) => x.tipo === "bajo_minimo");
    assert.equal(c.area_id, 10); assert.equal(c.tramo_id, 1); assert.equal(c.falta, 2); assert.equal(c.refuerzo, null);
  });
  test("un refuerzo sin cubrir lleva su duración y su horquilla", () => {
    const c = detectarConflictos({ lunes: LUNES, areas: AREAS, asignaciones: [],
      necesidades: [{ area_id: 10, tramo_id: null, dow: 0, minimo: 1, duracion_min: 180, ventana_inicio_min: 780, ventana_fin_min: 960 }] })
      .find((x) => x.tipo === "bajo_minimo");
    assert.equal(c.tramo_id, null); assert.equal(c.falta, 1);
    assert.deepEqual(c.refuerzo, { duracion_min: 180, ventana_inicio_min: 780, ventana_fin_min: 960 });
    assert.equal(c.dia, LUN);
  });
});
