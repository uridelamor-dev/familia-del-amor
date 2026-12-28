import { test } from "node:test";
import assert from "node:assert/strict";
import { conEsquema, disponible, motivoSalto } from "../helpers/pgtmp.js";
import { ATENCION_SCHEMA } from "../../src/modules/messaging/atencion.js";
import { cargarAvisosFuente } from "../../src/modules/avisos/fuentes.js";
import { AVISOS_SCHEMA, quienLleva, comoVaElMonton } from "../../src/modules/avisos/bandeja.js";

test("campana: clientes esperando, quejas, preguntas del banco y quién lleva cada cosa", async (t) => {
  if (!await disponible()) return t.skip(motivoSalto()); const db = await conEsquema();
  try {
    await db.raw(ATENCION_SCHEMA + AVISOS_SCHEMA);
    await db.raw(`CREATE TABLE wa_clientes(jid TEXT PRIMARY KEY,nombre TEXT,telefono TEXT,estado_ia TEXT,pausa_motivo TEXT,pausado_en TEXT,pausado_por TEXT);
      CREATE TABLE wa_bandeja_chats(jid TEXT PRIMARY KEY,nombre TEXT,telefono_jid TEXT,interno BOOLEAN);
      CREATE TABLE whatsapp_messages(id SERIAL,jid TEXT,tipo TEXT);
      CREATE TABLE leads(id SERIAL,nombre TEXT,apellidos TEXT,telefono TEXT);
      CREATE TABLE users(nombre TEXT,rol TEXT,local TEXT,locales_extra TEXT,activo INT);
      CREATE TABLE banco_movimientos(id BIGINT,concepto TEXT,importe BIGINT,fecha DATE,anulado BOOLEAN DEFAULT false);
      CREATE TABLE banco_preguntas(movimiento_id BIGINT,creado_en TIMESTAMPTZ DEFAULT now(),resuelta_en TIMESTAMPTZ);
      INSERT INTO leads(nombre,apellidos,telefono) VALUES('Anna','Farré','600 111 222');
      INSERT INTO wa_bandeja_chats VALUES('1@lid','Anna wa','34600111222@s.whatsapp.net',false),('7@s.whatsapp.net','Equipo',NULL,true);
      INSERT INTO wa_atencion(jid,motivo,resumen,estado) VALUES('1@lid','consulta','Queja de la visita a Girona: tardaron','pendiente'),('34600111222@s.whatsapp.net','sin_respuesta','','pendiente'),
        ('34600333444@s.whatsapp.net','consulta','Pide factura','en_curso'),('34600555666@s.whatsapp.net','consulta','x','resuelta'),('7@s.whatsapp.net','consulta','x','pendiente'),('9-9@g.us','consulta','x','pendiente');
      INSERT INTO wa_clientes(jid,estado_ia,pausa_motivo,pausado_en,pausado_por) VALUES('34600111222@s.whatsapp.net','pausada','manual','2026-12-01T10:00:00.000Z','laura'),
        ('34600777888@s.whatsapp.net','pausada','consulta','2026-12-01T10:00:00.000Z','sara'),('34600999000@s.whatsapp.net','pausada','pidio_persona','','sara');
      INSERT INTO banco_movimientos VALUES(5,'RECIBO GAS',-12345,'2026-12-03'),(6,'YA',-1,'2026-12-03'); INSERT INTO banco_preguntas VALUES(5,now(),NULL),(6,now(),now());
      INSERT INTO users VALUES('Contabilidad','contabilidad','',NULL,1),('Silvia Perez','contabilidad','A','["B","C"]',1),('Laura','marketing','A',NULL,1);
      INSERT INTO panel_avisos_historial VALUES('[]','facturas','a',now()-interval '20 days',now(),NULL),('[]','facturas','b',now()-interval '20 days',now(),now()-interval '3 days'),('[]','pendientes','c',now()-interval '2 days',now(),NULL),('["X"]','facturas','z',now(),now(),NULL)`);
    const c = { query: db.raw }, leer = (f) => cargarAvisosFuente(c, f, { locales: [], hoy: "2026-12-28", whatsappConnected: true });
    const l = (await leer("clientes")).sort((a, b) => a.jid.localeCompare(b.jid));
    // Los dos nombres de Anna (número y @lid) son una sola fila y se abre por su teléfono, que es como la conoce Conversaciones.
    assert.deepEqual(l.map((a) => [a.jid, a.titulo, a.queja]), [["34600111222@s.whatsapp.net", "Anna Farré", true], ["34600333444@s.whatsapp.net", "+34600333444", false], ["34600999000@s.whatsapp.net", "+34600999000", false]]);
    assert.match(l[2].detalle, /hablar con una persona/);
    const p = await leer("preguntas"); assert.equal(p.length, 1); assert.match(p[0].detalle, /-123,45 € · 03\/12\/2026/);
    assert.deepEqual(await quienLleva(c), { contabilidad: "Silvia" });
    assert.deepEqual(await comoVaElMonton(c, "[]"), { ahora: 2, antes: 2 });
  } finally { await db.fin(); }
});
