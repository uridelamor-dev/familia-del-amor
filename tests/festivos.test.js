import test from "node:test";
import assert from "node:assert/strict";
import { municipioDeLocal, festivosEnDias, motivoNoFestivo, FESTIVOS_BASE } from "../src/modules/horarios/festivos.js";

test("el municipio de un local es lo que va detrás del guion", () => {
  assert.equal(municipioDeLocal("La Tapeta - Lloret"), "Lloret");
  assert.equal(municipioDeLocal("Tribeca - Palafolls"), "Palafolls");
  assert.equal(municipioDeLocal("Oficina"), "");
});
test("en una semana salen los de Cataluña y los del municipio, no los de otro", () => {
  const filas = [{ dia: "2027-01-06", nombre: "Reyes", municipio: "" }, { dia: "2027-01-07", nombre: "X", municipio: "Girona" }, { dia: "2027-01-08", nombre: "Y", municipio: "Blanes" }];
  const dias = ["2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07", "2027-01-08", "2027-01-09", "2027-01-10"];
  assert.deepEqual(festivosEnDias(filas, "Girona", dias).map((f) => f.nombre), ["Reyes", "X"]);
});
test("los 12 festivos de Cataluña de 2027 están cargados", () => {
  assert.equal(FESTIVOS_BASE.filter(([d, , m]) => !m && d.startsWith("2027")).length, 12);
});
test("Navidad y Sant Esteve de 2026 también salen", () => {
  assert.deepEqual(FESTIVOS_BASE.filter(([d]) => d.startsWith("2026")).map(([d]) => d), ["2026-12-25", "2026-12-26"]);
});
test("no se guarda un festivo sin fecha o sin nombre", () => {
  assert.ok(motivoNoFestivo({ dia: "", nombre: "a" }));
  assert.ok(motivoNoFestivo({ dia: "2027-08-15", nombre: " " }));
  assert.equal(motivoNoFestivo({ dia: "2027-08-15", nombre: "Festa Major" }), null);
});
