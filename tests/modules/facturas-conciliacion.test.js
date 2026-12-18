import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import {proponerConciliacion, propuestasParaAlbaranes, buscarCombinacion, resumenConciliacion, estadoConciliada } from "../../src/modules/facturas/conciliacion.js";

const P = { proveedor: "Grau Distribucions", nif: "B17972860" };
const alb = (total, fecha, n) => ({ ...P, id: n, tipo: "albaran", numero_factura: "ALB-" + n, fecha, total });
const FAC = { ...P, id: 100, tipo: "factura", numero_factura: "F-1", fecha: "2026-07-31", total: 1240 };

test("Seguimiento prioriza una referencia impresa aunque el OCR haya pegado la etiqueta de fecha",()=>{
  const a={...alb(25,"2026-07-05",2),numero_factura:"2617374"};
  const f={...FAC,total:30,referencias_albaranes:["2617374-DATA","16-07-2026CANTIDAD"]};
  const otra={...FAC,id:101,total:25};
  const propuestas=propuestasParaAlbaranes([f,otra],[a],()=>new Set());
  assert.deepEqual(propuestas.get(a.id).map(p=>p.id),[f.id]);
  assert.deepEqual(proponerConciliacion(f,[a]).referencias,["2617374"]);
  assert.equal(propuestasParaAlbaranes([f],[a],()=>new Set([String(a.id)])).size,0);
});

describe("el caso normal: una factura que agrupa varios albaranes", () => {
  const albaranes = [alb(400, "2026-07-05", 1), alb(500, "2026-07-12", 2), alb(340, "2026-07-25", 3)];
  const r = proponerConciliacion(FAC, albaranes);
  test("encuentra los tres que suman el total", () => {
    assert.equal(r.estado, "cuadra");
    assert.deepEqual(r.albaranes.map((a) => a.id).sort(), [1, 2, 3]);
  });
  test("y lo dice en palabras", () => {
    assert.match(r.motivos.join(" "), /suman exactamente el total/);
  });
});

describe("cuando NO cuadra, que es lo que interesa ver", () => {
  test("falta un albarán: los que hay suman menos que la factura", () => {
    const r = proponerConciliacion(FAC, [alb(400, "2026-07-05", 1), alb(500, "2026-07-12", 2)]);
    assert.equal(r.estado, "parcial");
    assert.equal(r.diferencia, -340);
    assert.match(r.motivos.join(" "), /340\.00 € MENOS/);
  });
  test("la factura cobra de menos: los albaranes suman más", () => {
    const r = proponerConciliacion({ ...FAC, total: 900 },
      [alb(400, "2026-07-05", 1), alb(500, "2026-07-12", 2), alb(340, "2026-07-25", 3)]);
    // 400+500 = 900 cuadra exacto, así que se propone eso y sobra uno.
    assert.equal(r.estado, "cuadra");
    assert.match(r.motivos.join(" "), /quedan 1 sin usar/);
  });
  test("sin albaranes del proveedor no es un error: hay quien no los deja", () => {
    const r = proponerConciliacion(FAC, [{ proveedor: "Otro", nif: "B1", tipo: "albaran", fecha: "2026-07-10", total: 400 }]);
    assert.equal(r.estado, "sin-albaranes");
  });
});

describe("qué albaranes se consideran suyos", () => {
  test("los de OTRO proveedor no entran, aunque cuadren de importe", () => {
    const r = proponerConciliacion(FAC, [{ proveedor: "Damm", nif: "B99", tipo: "albaran", fecha: "2026-07-10", total: 1240 }]);
    assert.equal(r.estado, "sin-albaranes");
  });
  test("el albarán va ANTES de la factura, no meses después", () => {
    const r = proponerConciliacion(FAC, [alb(1240, "2026-10-01", 9)]);
    assert.equal(r.estado, "sin-albaranes", "octubre es posterior: esa entrega no la factura julio");
  });
  test("pero se admiten unos días después: la factura se cierra antes de la última entrega", () => {
    const r = proponerConciliacion(FAC, [alb(1240, "2026-08-02", 9)]);
    assert.equal(r.estado, "cuadra");
  });
  test("y no se va más allá de la ventana", () => {
    const r = proponerConciliacion(FAC, [alb(1240, "2026-01-15", 9)]);
    assert.equal(r.estado, "sin-albaranes");
  });
});

describe("buscar la combinación", () => {
  test("prefiere la que usa MENOS albaranes: es más creíble", () => {
    // 600 se puede formar con [600] o con [200+400].
    const r = buscarCombinacion([{ total: 200 }, { total: 400 }, { total: 600 }], 60000);
    assert.equal(r.indices.length, 1);
    assert.deepEqual(r.indices, [2]);
  });
  test("aguanta los céntimos sin arrastrar restos", () => {
    const r = buscarCombinacion([{ total: 33.33 }, { total: 33.33 }, { total: 33.34 }], 10000);
    assert.equal(r.dif, 0, "33,33 + 33,33 + 33,34 = 100,00 exacto");
  });
  test("si no hay ninguna, lo dice en vez de inventarse una", () => {
    const r = buscarCombinacion([{ total: 10 }, { total: 20 }], 100000);
    assert.equal(r.indices.length, 0);
  });
  test("con demasiadas combinaciones avisa de que no las ha probado todas", () => {
    // «No la he encontrado» y «no existe» no son lo mismo.
    const muchos = Array.from({ length: 40 }, (_, i) => ({ total: 100 + i * 0.07 }));
    const r = buscarCombinacion(muchos, 999999, { maxCombinacion: 12 });
    assert.equal(r.indices.length, 0);
    assert.equal(r.acotado, true);
  });
});

describe("el resumen de la pantalla", () => {
  test("cuenta cada estado y el dinero que hay en juego", () => {
    const r = resumenConciliacion([
      { estado: "cuadra", factura: { total: 100 } },
      { estado: "parcial", factura: { total: 250 } },
      { estado: "parcial", factura: { total: 50 } },
      { estado: "sin-albaranes", factura: { total: 900 } },
    ]);
    assert.equal(r.cuadran, 1);
    assert.equal(r.parciales, 2);
    assert.equal(r.sinAlbaranes, 1);
    assert.equal(r.importeParcial, 300, "lo que hay por revisar");
  });
});

describe("un albarán no es gasto: no puede sumar dos veces", () => {
  const server = readFileSync(new URL("../../server.js", import.meta.url), "utf8");
  const dash = readFileSync(new URL("../../src/modules/dashboard/dashboard.service.js", import.meta.url), "utf8");
  const panel = readFileSync(new URL("../../public/panel/app.js", import.meta.url), "utf8");

  test("cuentan las compras con importe, excluidos albaranes, tickets vinculados y duplicados", () => {
    assert.match(server, /const SIN_ALBARANES = "COALESCE\(tipo,'factura'\) <> 'albaran' AND factura_mensual_id IS NULL AND COALESCE\(dup_estado,''\) NOT IN \('duda','duplicado'\)/);
  });

  test("las cifras de Compras lo excluyen", () => {
    const i = server.indexOf("count(*) FILTER (WHERE ${SIN_ALBARANES})::int AS docs");
    assert.notEqual(i, -1, "los totales tienen que filtrar los albaranes");
  });

  test("conserva el desglose contable sin el chip de albaranes retirado", () => {
    assert.match(server, /count\(\*\) FILTER \(WHERE tipo='albaran'\)::int AS albaranes/);
    for (const campo of ['total','base_imponible','cuota_iva']) {
      assert.ok(server.includes(`SUM(${campo}) FILTER (WHERE \${SIN_ALBARANES})`), `${campo} excluye albaranes`);
    }
    const inicio=panel.indexOf('function facKpisHtml()');
    const fin=panel.indexOf('/** Los avisos de coherencia',inicio);
    const ctx=vm.createContext({FAC_TOT:{docs:2,total:121,base:100,iva:21,albaranes:5,albaranesImporte:500},
      FACTAB:'facturas',FACF:{tipo:'factura'},facFiltrosActivos:()=>[],num:String,esc:String,eur2:v=>`${v} €`});
    vm.runInContext(panel.slice(inicio,fin),ctx);
    const html=vm.runInContext('facKpisHtml()',ctx);
    assert.match(html,/>2<\/b> facturas/);
    assert.match(html,/121 €/);assert.match(html,/100 €/);assert.match(html,/21 €/);
    assert.doesNotMatch(html,/500 €|albaranes aparte/);
    assert.doesNotMatch(html,/fchips/);
    ctx.FAC_TOT.albaranes=100;ctx.FAC_TOT.albaranesImporte=99999;
    const nuevo=vm.runInContext('facKpisHtml()',ctx);
    assert.match(nuevo,/Total de compras del periodo <b class="tnum">121 €<\/b>/);
    assert.doesNotMatch(nuevo,/99999 €|albaranes aparte/);
  });

  test("el dashboard también los excluye, en TODAS sus consultas de dinero", () => {
    const sumas = (dash.match(/FROM facturas WHERE/g) || []).length;
    // POR_PAGAR_SQL y DOMICILIADA_PENDIENTE_SQL (src/modules/facturas/por-pagar.js) empiezan por
    // DOCUMENTO_CON_PAGO_PREVISTO, que solo admite facturas y tickets: tampoco suman albaranes.
    const filtradas = (dash.match(/FROM facturas WHERE (COALESCE\(tipo,'factura'\) <> 'albaran' AND|\$\{POR_PAGAR_SQL\}|\$\{DOMICILIADA_PENDIENTE_SQL\})/g) || []).length;
    assert.equal(filtradas, sumas, `${sumas - filtradas} consultas del dashboard siguen sumando albaranes`);
  });

  test("y los gráficos del año", () => {
    const i = server.indexOf("const andLocal = local");
    const bloque = server.slice(i, i + 2200);
    // Cada consulta anual tiene que llevar SIN_ALBARANES en su WHERE. Se mira por trozos y no
    // con un patrón pegado, porque entre medias puede haber otras condiciones —el gasto de
    // empresa, por ejemplo— y lo que importa es que el filtro esté, no dónde.
    const anuales = bloque.split("TO_CHAR(fecha::date, 'YYYY') = ?").slice(0, -1);
    for (const trozo of anuales) {
      const where = trozo.slice(trozo.lastIndexOf("WHERE"));
      assert.match(where, /\$\{SIN_ALBARANES\}/, "una consulta anual no excluye albaranes: " + where.slice(0, 80));
    }
  });

  test("pero el albarán SÍ se sigue viendo en la lista", () => {
    // Excluirlo del dinero no es esconderlo: hay que poder verlo y conciliarlo.
    const i = server.indexOf('app.get("/api/facturas", requireAuth');
    const bloque = server.slice(i, i + 700);
    assert.ok(!/SIN_ALBARANES/.test(bloque.split("const t = await")[0]),
      "la consulta de la LISTA no debe filtrar por tipo");
  });
});

describe("conciliar a medias: lo que ya ha llegado cuenta", () => {
  const F100 = { ...P, id: 50, tipo: "factura", fecha: "2026-07-31", total: 100 };
  test("una factura de 100 con un albarán de 40 queda a medias, con 60 esperando", () => {
    const r = estadoConciliada(F100, [alb(40, "2026-07-10", 1)]);
    assert.equal(r.estado, "conciliada-parcial");
    assert.equal(r.ligado, 40);
    assert.equal(r.falta, 60);
  });
  test("cuando llega el resto, pasa a conciliada del todo", () => {
    const r = estadoConciliada(F100, [alb(40, "2026-07-10", 1), alb(60, "2026-07-20", 2)]);
    assert.equal(r.estado, "conciliada");
    assert.equal(r.falta, 0);
  });
  test("un céntimo de diferencia no la deja a medias", () => {
    assert.equal(estadoConciliada(F100, [alb(99.99, "2026-07-10", 1)]).estado, "conciliada");
  });
  test("si se ligan de más, también se dice: falta en negativo", () => {
    const r = estadoConciliada(F100, [alb(140, "2026-07-10", 1)]);
    assert.equal(r.estado, "conciliada-parcial");
    assert.equal(r.falta, -40);
  });
  test("el resumen cuenta aparte lo que está a medias y lo que aún falta", () => {
    const r = resumenConciliacion([
      { estado: "conciliada", factura: { total: 100 } },
      { estado: "conciliada-parcial", factura: { total: 100 }, falta: 60 },
      { estado: "parcial", factura: { total: 250 } },
    ]);
    assert.equal(r.cuadran, 1);
    assert.equal(r.aMedias, 1);
    assert.equal(r.importeAMedias, 60, "lo que se sigue esperando, no el total de la factura");
    assert.equal(r.parciales, 1);
  });
});

test("no propone entregas de otro local o empresa aunque cuadren", () => {
  const f = {...FAC, local:"Lloret", empresa:"Empresa A"};
  for (const scope of [{local:"Girona",empresa:"Empresa A"},{local:"Lloret",empresa:"Empresa B"}]) {
    assert.equal(proponerConciliacion(f,[{...alb(1240,"2026-07-20",4),...scope}]).estado,"sin-albaranes");
  }
  assert.equal(proponerConciliacion(f,[{...alb(1240,"2026-07-20",4),local:"LLORET",empresa:"Empresa A"}]).estado,"cuadra");
});

test("referencias explícitas prevalecen sobre una coincidencia falsa de importe", () => {
  const f = { ...FAC, total: 706.81, concepto: "Albarà 2026-AL-68934\nALBARÁN nº 2026-AL-66706" };
  const r = proponerConciliacion(f, [
    { ...alb(306.52, "2026-07-23", 1), numero_factura: "2026-AL-68934" },
    alb(706.81, "2026-07-15", 2),
  ]);
  assert.equal(r.estado, "parcial");
  assert.deepEqual(r.albaranes.map(a => a.id), [1]);
  assert.deepEqual(r.faltantes, ["2026-AL-66706"]);
  assert.deepEqual(r.preseleccion, []);
  assert.equal(r.diferencia, -400.29);
});

test("solo se premarcan referencias únicas, completas y con suma exacta", () => {
  const f = { ...FAC, total: 186.57, referencias_albaranes: ["M26/048188", "M26/048446", "M26/049283"] };
  const filas = [44.12, 38.61, 103.84].map((total, i) => ({
    ...alb(total, "2026-07-20", i + 1), numero_factura: f.referencias_albaranes[i],
  }));
  assert.deepEqual(proponerConciliacion(f, filas).preseleccion, [1, 2, 3]);
  assert.deepEqual(proponerConciliacion({ ...f, total: 186.58 }, filas).preseleccion, []);
  const conflicto = proponerConciliacion(f, [{...filas[0], id: 9}, ...filas]);
  assert.deepEqual(conflicto.ambiguas, ["M26/048188"]);
  assert.deepEqual(conflicto.preseleccion, []);
  const ocupado = proponerConciliacion(f, [{...filas[0], conciliado_con: 99}, ...filas.slice(1)]);
  assert.deepEqual(ocupado.noDisponibles, ["M26/048188"]);
});

test("el periodo acreditado filtra la búsqueda por importe y aparta repetidos y ceros", () => {
  const f = { ...FAC, total: 100, fecha: "2026-08-02", periodo_facturado: "2026-07" };
  const r = proponerConciliacion(f, [
    alb(100, "2026-08-01", 1), alb(0, "2026-07-19", 2),
    alb(50, "2026-07-19", 3), {...alb(50, "2026-07-19", 4), numero_factura: "ALB-3"},
    alb(100, "2026-07-19", 9),
  ]);
  assert.deepEqual(r.albaranes.map(a => a.id), [9]);
});

test("las referencias conservan prefijo, separadores y ceros, incluso tras Nº", () => {
  const f = { ...FAC, total: 42, concepto: "ALBARÁN nº 000550\nAlbarà: N001 / 07\nNº PEDIDO 07904" };
  const filas = [
    { ...alb(21, "2026-07-20", 1), numero_factura: "000550" },
    { ...alb(21, "2026-07-20", 2), numero_factura: "N001/07" },
    { ...alb(42, "2026-07-20", 3), numero_factura: "550" },
  ];
  const r = proponerConciliacion(f, filas);
  assert.deepEqual(r.referencias, ["000550","N001/07"]);
  assert.deepEqual(r.preseleccion, [1,2]);
});

test("la definición común de «por pagar» no admite albaranes y aparta domiciliadas y repetidas", async () => {
  const { POR_PAGAR_SQL, DOMICILIADA_PENDIENTE_SQL } = await import("../../src/modules/facturas/por-pagar.js");
  for (const sql of [POR_PAGAR_SQL, DOMICILIADA_PENDIENTE_SQL]) {
    assert.match(sql, /COALESCE\(tipo,'factura'\) IN \('factura','ticket'\)/);
    assert.match(sql, /NOT IN \('duda','duplicado'\)/);
  }
  assert.match(POR_PAGAR_SQL, /pago_automatico,0\) = 0/);
  assert.match(DOMICILIADA_PENDIENTE_SQL, /pago_automatico,0\) = 1/);
});
