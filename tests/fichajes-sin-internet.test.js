import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { construirJornada, MOTIVO_PIN_TABLET } from "../src/modules/fichajes/jornadas.js";

const server = readFileSync(new URL("../server.js", import.meta.url), "utf8");
const tablet = readFileSync(new URL("../public/fichar.js", import.meta.url), "utf8");
const ev = (id, tipo, min, extra = {}) => ({ id, tipo, minuto_local: min, epoch_ms: min * 60000, ...extra });

test("un fichaje con el PIN comprobado por la tablet pide revisión", () => {
  const j = construirJornada({ eventos: [ev(1, "entrada", 600, { motivo: MOTIVO_PIN_TABLET }), ev(2, "salida", 900)] });
  assert.equal(j.requiereRevision, true);
  assert.ok(j.incidencias.some((i) => i.tipo === "pin_en_tablet"));
  // Anulado ya no cuenta, y sin la marca tampoco.
  const k = construirJornada({ eventos: [ev(1, "entrada", 600, { motivo: MOTIVO_PIN_TABLET, anulado_por: 9 }), ev(3, "entrada", 600), ev(2, "salida", 900)] });
  assert.ok(!k.incidencias.some((i) => i.tipo === "pin_en_tablet"));
});

test("el servidor solo acepta el PIN de la tablet en diferido, sin ticket, y lo marca", () => {
  assert.match(server, /const pinEnTablet = enDiferido && !!req\.body\?\.pin_tablet && !req\.body\?\.ticket;/);
  assert.match(server, /if \(pinEnTablet && !worker\.pin_hash\)/);
  assert.match(server, /pinEnTablet \? \[MOTIVO_PIN_TABLET, motivoBase\]/);
  assert.match(server, /"pin_en_tablet", "kiosco"/);
  // La ventana de horas razonables (ni futuro ni más de 48 h) se sigue aplicando.
  assert.match(server, /clienteMs > ahora \+ 5 \* 60000 \|\| clienteMs < ahora - FIC_TICKET_OFFLINE_MS/);
});

test("la tablet nunca guarda el PIN: solo una huella PBKDF2, y la tira si el PIN cambia", () => {
  assert.match(tablet, /name: "PBKDF2"/);
  assert.match(tablet, /p\.pinVer !== x\.huella\.ver/);
  assert.doesNotMatch(tablet, /put\(\{[^}]*\bpin:\s*pin/);
  // Una sola sal por tablet: sin línea se calcula la huella UNA vez y se busca quién es.
  assert.match(tablet, /CLAVE_SAL = "__sal__"/);
  // Solo se recurre a la huella si NO hay línea (o el servidor está caído), nunca ante un «PIN incorrecto».
  assert.match(tablet, /if \(r\.http >= 500\) return pinSinConexion\(pin\);/);
  // Freno de intentos también sin línea.
  assert.match(tablet, /if \(frenoLocal\.n >= 5\)/);
});

test("la lista del kiosco da la versión del PIN pero nunca el resumen del PIN", () => {
  assert.match(server, /pinVer: w\.pin_hash \? crypto\.createHash\("sha256"\)/);
  const i = server.indexOf('equipo: equipo.map((w) => ({');
  assert.doesNotMatch(server.slice(i, i + 700), /pin_hash: w\.pin_hash|pinHash/);
});
