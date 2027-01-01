// Los casos que dejaban un PDF entero sin leer (1 ene 2027). Las muestras tienen la misma colocación que las de la gestoría
// (pdftotext -layout sobre un PDF dibujado en las mismas coordenadas), con personas e importes inventados.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { leerNominas, cotejarNominas } from "../../src/modules/rrhh/nominas-lectura.js";
import { EMPRESA_EVENTOS } from "../../src/modules/facturas/imputacion-compras.js";
const hojas = (n) => readFileSync(new URL(`../fixtures/nominas/${n}.txt`, import.meta.url), "utf8").split("\f").filter((p) => p.trim());

test("un recibo en blanco (permiso de nacimiento todo el mes) es una nómina de 0 €, no un fallo", () => {
  const { documentos: [d], avisos } = leerNominas(hojas("recibo"), "");
  assert.deepEqual(avisos, []);
  assert.deepEqual([d.periodo, d.nif, d.liquido, d.devengado, d.deducciones, d.coste, d.enBlanco], ["2026-11", "12345678Z", 0, 0, 0, 55762, true]);
});
test("si hay algún importe suelto pero no se lee el líquido, sigue siendo un fallo: no se inventa un 0", () => {
  const roto = hojas("recibo")[0].replace("      Salario Base", "      Salario Base          1.200,00");
  assert.match(leerNominas([roto], "").avisos[0].motivo, /Faltan datos del recibo/);
});
test("resumen con un hueco en blanco: cada importe va a su columna y el hueco es 0", () => {
  const { documentos: [d], avisos } = leerNominas(hojas("blanco"), "");
  assert.deepEqual(avisos, []);
  assert.deepEqual(d.trabajadores.map((t) => [t.empleado, t.devengado, t.deducciones, t.liquido, t.coste, t.embargos]),
    [["4", 100000, 20000, 80000, 130000, 0], ["5", 0, 0, 0, 55762, 0], ["6", 50000, 15000, 35000, 66000, 5000]]);
  assert.deepEqual(d.subtotal.liquido, 115000);
  const { resultados: [g] } = cotejarNominas([{ documentos: [d], avisos: [] }]);
  assert.deepEqual(g.avisos, ["Faltan recibos"]);
});
test("el recibo en blanco casa con su hueco del resumen", () => {
  const r = leerNominas(hojas("recibo"), ""), s = leerNominas(hojas("blanco"), "");
  const g = cotejarNominas([r, s]).resultados[0];
  assert.equal(g.avisos.some((a) => /código 5\b/.test(a)), false);
  assert.equal(g.recibos[0].local, "Lloret");
});
test("un importe que no cae en ninguna columna no se coloca a ojo", () => {
  const torcida = hojas("blanco")[0].split("\n").map((l) => /TOTAL LÍQUIDO/.test(l) ? l.replace("       350,00", "350,00       ") : l).join("\n");
  assert.match(leerNominas([torcida], "").avisos[0].motivo, /Faltan totales/);
});
test("un resumen partido en dos hojas se lee como uno, y se cuenta una vez", () => {
  const { documentos, avisos } = leerNominas(hojas("doshojas"), "");
  assert.deepEqual(avisos, []); assert.equal(documentos.length, 1);
  assert.deepEqual(documentos[0].trabajadores.map((t) => t.coste), [130000, 29141, 66000]);
  assert.match(leerNominas([hojas("doshojas")[0]], "").avisos[0].motivo, /Faltan totales/);
});
test("Viva la Pepa: el resumen sin centros de trabajo también se lee; una empresa que no es nuestra, no", () => {
  const otras = [{ nif: "B13834312", nombre: EMPRESA_EVENTOS }];
  const { documentos: [d], avisos } = leerNominas(hojas("sincentro"), "", { otrasEmpresas: otras });
  assert.deepEqual(avisos, []); assert.equal(d.empresa, EMPRESA_EVENTOS); assert.equal(d.acumulado.liquido, 20000);
  assert.deepEqual(cotejarNominas([{ documentos: [d], avisos: [] }]).resultados[0].avisos, ["Faltan recibos"]);
  assert.match(leerNominas(hojas("sincentro"), "").avisos[0].motivo, /Titular/);
});
