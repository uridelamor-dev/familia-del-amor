// El botón «Fichas repetidas» contra un Postgres de verdad: con texto no se vio que `baja` es un
// entero y no un sí/no, y la unificación fallaba SIEMPRE (24 dic 2026).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { conEsquema, disponible, motivoSalto } from "../helpers/pgtmp.js";
import * as DUP from "../../src/modules/clientes/duplicados.js";

const server = readFileSync(new URL("../../server.js", import.meta.url), "utf8");
const tabla = (n) => { const i = server.indexOf(`CREATE TABLE IF NOT EXISTS ${n} (`); return server.slice(i, server.indexOf("`", i)); };

test("juntar fichas: una por persona, con todos sus datos, sus permisos y su baja", async (t) => {
  if (!await disponible()) return t.skip(motivoSalto());
  const db = await conEsquema();
  try {
    await db.raw(tabla("leads")); await db.raw(tabla("marketing_prefs"));
    for (const c of ["genero", "fuente", "actualizado_en"]) await db.raw(`ALTER TABLE leads ADD COLUMN IF NOT EXISTS ${c} TEXT`);
    await db.raw(`INSERT INTO leads(nombre,apellidos,nacimiento,poblacion,telefono,correo,premio,creado_en,fuente) VALUES
      ('Ana','','','Blanes','600111222','','','2026-08-01','whatsapp'),('Ana','Gil','1990-01-02','','+34 600 111 222','ana@x.com','','2026-08-02','web'),
      ('Luis','','','','600111223','','','2026-08-01','web'),('Corto','','','','1234567','','','2026-08-01','web'),('Corto','','','','1234567','','','2026-08-01','web')`);
    await db.raw(`INSERT INTO marketing_prefs(telefono,opt_in_wa,baja,idioma) VALUES('600111222',1,0,NULL),('34600111222',0,1,'ca'),('600111223',1,NULL,NULL),('34600111223',0,0,NULL)`);
    for (const s of [...DUP.SQL_BACKUP("p"), ...DUP.SQL_APLICAR, ...DUP.SQL_APLICAR_PREFS]) await db.raw(s);
    const l = await db.all("SELECT nombre,apellidos,nacimiento,poblacion,correo,telefono FROM leads ORDER BY id");
    assert.equal(l.length, 4, "los teléfonos incompletos no se tocan");
    assert.deepEqual({ ...l[0] }, { nombre: "Ana", apellidos: "Gil", nacimiento: "1990-01-02", poblacion: "Blanes", correo: "ana@x.com", telefono: "600111222" });
    const p = await db.all("SELECT telefono,opt_in_wa,baja,idioma FROM marketing_prefs ORDER BY telefono");
    assert.deepEqual(p.map((x) => ({ ...x })), [{ telefono: "34600111222", opt_in_wa: 1, baja: 1, idioma: "ca" }, { telefono: "34600111223", opt_in_wa: 1, baja: 0, idioma: null }]);
    assert.equal(Number((await db.get("SELECT COUNT(*) c FROM leads_backup_p")).c), 5);
    assert.equal((await db.all(DUP.SQL_A_BORRAR)).length, 0);
  } finally { await db.fin(); }
});
