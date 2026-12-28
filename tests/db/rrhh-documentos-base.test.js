import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { conEsquema, disponible, motivoSalto } from "../helpers/pgtmp.js";
import { BASE_SCHEMA, sembrarBase, registrarDocumentosBase } from "../../src/modules/rrhh/documentos-base.js";
import { DOCUMENTOS_BASE } from "../../src/modules/rrhh/documentos-base-textos.js";
import { FIRMAS_PANEL_SCHEMA, registrarFirmasPanel } from "../../src/modules/rrhh/firmas/panel.js";
import { MASIVOS_SCHEMA } from "../../src/modules/rrhh/documentos-masivos.js";
import { REPARTO_SCHEMA, crearRepartoNominas } from "../../src/modules/rrhh/nominas-repartir.js";
let hayPdf = true; try { const { PDFDocument } = await import("pdf-lib"); await PDFDocument.create(); } catch { hayPdf = false; }

describe("documentos base y nóminas de cada uno", { skip: !(await disponible()) ? motivoSalto() : hayPdf ? false : "falta pdf-lib" }, () => {
  let db, rutas = {}, reparto, gente; const pool = {};
  const pide = async (ruta, { user = { id: 1, username: "nerea" }, params = {}, body = {}, query = {} } = {}) => {
    let http = 200, dato; const res = { set() { return res; }, status(n) { http = n; return res; }, json(v) { dato = v; }, send(v) { dato = v; } };
    await rutas[ruta]({ user, params, body, query }, res); return { http, dato };
  };
  before(async () => {
    db = await conEsquema(); pool.query = db.raw; pool.connect = async () => ({ query: db.raw, release() {} });
    await db.raw("CREATE TABLE users(id SERIAL PRIMARY KEY,nombre TEXT,dni TEXT,local TEXT)");
    await db.raw("CREATE TABLE hr_documentos(id SERIAL PRIMARY KEY,worker_id INTEGER NOT NULL,tipo TEXT NOT NULL,nombre TEXT,url TEXT NOT NULL,sensible INTEGER,fecha_emision TEXT,fecha_caducidad TEXT,autor TEXT,creado_en TEXT NOT NULL)");
    await db.raw("INSERT INTO users(nombre,dni,local) VALUES('Ana Ñíguez','12345678Z','Blanes'),('Berta','X1234567L','Blanes'),('Sin local','',NULL)");
    for (const s of [MASIVOS_SCHEMA, FIRMAS_PANEL_SCHEMA, BASE_SCHEMA, BASE_SCHEMA, REPARTO_SCHEMA]) await db.raw(s);
    await sembrarBase(db.raw); await sembrarBase(db.raw);
    const app = {}; for (const m of ["get", "post", "put"]) app[m] = (r, ...f) => { rutas[m.toUpperCase() + " " + r] = f.at(-1); };
    gente = async () => (await db.raw("SELECT * FROM users ORDER BY id")).rows;
    registrarDocumentosBase(app, { auth: null, pool, upload: { single: () => () => {} }, personas: gente,
      empresas: async () => ({ porLocal: new Map([["Blanes", "SLU"]]), porDni: new Map([["X1234567L", "Otra"]]), nifs: new Map([["SLU", "B1"], ["Otra", "B2"]]) }) });
    reparto = crearRepartoNominas({ pool, archivo: { recibosAceptados: async () => [{ nif: "12345678Z", nombre: "A", archivoId: "7", pagina: 1, periodo: "2026-01" }, { nif: "X1234567L", nombre: "B", archivoId: "7", pagina: 2, periodo: "2026-01" }],
      reciboPdf: async (a, p) => Buffer.from(`recibo ${a}:${p}`) } });
    registrarFirmasPanel(app, { authAdmin: null, authUser: null, pool, puedeLocal: () => true, nominas: reparto,
      leerPdf: async (d) => (await db.raw("SELECT contenido FROM rrhh_doc_archivos WHERE id=$1", [d.url.slice(5)])).rows[0].contenido });
  });
  after(() => db?.fin());
  const lista = async () => (await pide("GET /api/rrhh/documentos-base")).dato;

  test("nada se reparte solo y se dice quién no tiene local", async () => {
    const l = await lista();
    assert.equal(l.data.length, DOCUMENTOS_BASE.length); assert.ok(l.data.every((d) => d.repartidos === 0 && d.faltan === 2));
    assert.deepEqual(l.sinEmpresa, ["Sin local"]);
    assert.equal((await db.get("SELECT count(*)::int n FROM hr_documentos")).n, 0);
  });
  test("se reparte una vez, cada uno ve el suyo y lo firma", async () => {
    const d = (await lista()).data[0], p = { params: { id: d.id }, body: { version: 1 } };
    assert.equal((await pide("POST /api/rrhh/documentos-base/:id/repartir", { ...p, body: { version: 9 } })).http, 409);
    assert.equal((await pide("POST /api/rrhh/documentos-base/:id/repartir", p)).dato.repartidos, 2);
    assert.equal((await pide("POST /api/rrhh/documentos-base/:id/repartir", p)).dato.repartidos, 0);
    const mios = (await pide("GET /api/mis-documentos", { user: { id: 1 } })).dato.data;
    assert.deepEqual(mios.map((x) => [x.tipo, x.estado]), [["normativa", "pendiente"]]);
    assert.equal((await pide("GET /api/mis-documentos/:id/archivo", { user: { id: 2 }, params: { id: mios[0].id } })).http, 404);
    const t = (await pide("GET /api/mis-documentos/:id/texto", { user: { id: 1 }, params: { id: mios[0].id } })).dato.texto;
    assert.match(t, /SLU, con NIF B1/); assert.doesNotMatch(t, /[{}]/);
    assert.equal((await pide("GET /api/mis-documentos/:id/texto", { user: { id: 2 }, params: { id: mios[0].id } })).dato.texto, null);
    const f = await pide("POST /api/mis-documentos/:id/firmar", { user: { id: 1 }, params: { id: mios[0].id }, body: { consentimiento: true, trazos: [[[.1, .5], [.3, .2], [.5, .8], [.7, .2], [.9, .6]]] } });
    assert.equal(f.dato.ok, true);
    const x = (await lista()).data[0]; assert.deepEqual([x.repartidos, x.firmados, x.pendientes], [2, 1, ["Berta"]]);
    const l = await lista(); // el resumen por persona, y sin quien está de baja
    assert.deepEqual(l.estado.map((p) => [p.nombre, l.porFirmar - p.faltan]), [["Ana Ñíguez", 1], ["Berta", 0]]);
  });
  test("cambiar un texto repartido es otra versión; lo firmado se conserva", async () => {
    const d = (await lista()).data[0];
    assert.equal((await pide("PUT /api/rrhh/documentos-base/:id", { params: { id: d.id }, body: { nombre: d.nombre, texto: d.texto + "\nMás", firma: true } })).dato.version, 2);
    assert.equal((await lista()).data[0].faltan, 2);
    await pide("POST /api/rrhh/documentos-base/:id/repartir", { params: { id: d.id }, body: { version: 2 } });
    const e = (await db.all("SELECT estado,count(*)::int n FROM rrhh_firmas_panel GROUP BY estado ORDER BY estado")).map((r) => [r.estado, r.n]);
    assert.deepEqual(e, [["cancelado", 1], ["firmado", 1], ["pendiente", 2]]);
  });
  test("nóminas: cada uno solo las suyas, una vez, y si cambia el DNI dejan de verse", async () => {
    const todas = (await reparto.plan(await gente())).nuevos.map((r) => `${r.archivo}:${r.pagina}`); assert.equal(todas.length, 2);
    for (const nada of [undefined, [], "todas"]) await assert.rejects(reparto.repartir(await gente(), "uriel", nada), /Marca las nóminas/);
    assert.equal((await db.all("SELECT 1 FROM nominas_repartidas")).length, 0, "sin marcar nada, no sale ninguna");
    assert.equal((await reparto.repartir(await gente(), "nerea", ["999:1"])).repartidas, 0);
    // Solo la marcada; retirarla la quita de Mi app en el acto y vuelve a esperar el visto bueno.
    assert.deepEqual(await reparto.repartir(await gente(), "nerea", [todas[0]]), { repartidas: 1, personas: 1, fuera: 0 });
    assert.equal((await reparto.enviadas()).length, 1);
    const dueño = (await db.all("SELECT worker_id FROM nominas_repartidas"))[0].worker_id, id = (await reparto.lista(dueño))[0].id;
    assert.deepEqual(await reparto.retirar([todas[0]], "nerea"), { retiradas: 1 });
    assert.equal((await reparto.lista(dueño)).length, 0); assert.equal(await reparto.abrir(dueño, id), null, "tampoco con el enlace de antes");
    const otra = (await reparto.plan(await gente())).nuevos; assert.equal(otra.length, 2); assert.equal(otra.find((r) => `${r.archivo}:${r.pagina}` === todas[0]).retirada, true);
    await assert.rejects(reparto.ver(await gente(), 999, 1, "nerea"), /no encontrado/);
    assert.equal((await reparto.repartir(await gente(), "uriel", todas)).repartidas, 2);
    assert.equal((await reparto.repartir(await gente(), "uriel", todas)).repartidas, 0);
    assert.deepEqual((await db.all("SELECT accion,actor FROM nominas_reparto_registro ORDER BY id")).map((r) => r.accion + " " + r.actor), ["enviar nerea", "retirar nerea", "enviar uriel", "enviar uriel"]);
    const de = async (id) => (await pide("GET /api/mis-documentos", { user: { id } })).dato.data.filter((x) => x.tipo === "nomina");
    const a = await de(1), b = await de(2);
    assert.equal(a.length, 1); assert.equal(b.length, 1); assert.ok(a[0].id < 0);
    assert.equal(String((await pide("GET /api/mis-documentos/:id/archivo", { user: { id: 1 }, params: { id: String(a[0].id) } })).dato), "recibo 7:1");
    assert.equal((await pide("GET /api/mis-documentos/:id/archivo", { user: { id: 1 }, params: { id: String(b[0].id) } })).http, 404);
    await db.raw("UPDATE users SET dni='00000000T' WHERE id=1");
    assert.equal((await de(1)).length, 0);
    assert.equal((await pide("GET /api/mis-documentos/:id/archivo", { user: { id: 1 }, params: { id: String(a[0].id) } })).http, 404);
  });
});
