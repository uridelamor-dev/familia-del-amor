import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { modulosDeRol } from "../src/modules/usuarios/permisos.js";
import { registrarComunicados } from "../src/routes/comunicados.js";

const lee = (f) => readFileSync(new URL("../" + f, import.meta.url), "utf8");
describe("Laura en Reservas y Nerea en Comunicados", () => {
  test("cada una tiene su pantalla y no la de la otra", () => {
    assert.ok(modulosDeRol("marketing").includes("reservas")); assert.ok(!modulosDeRol("marketing").includes("comunicados"));
    assert.ok(modulosDeRol("rrhh").includes("comunicados")); assert.ok(!modulosDeRol("rrhh").includes("reservas"));
  });
  test("ver, cancelar, gestionar la sala y unir la mesa: todas las puertas de Reservas dejan a Marketing", () => {
    const s = lee("server.js");
    for (const r of ['get("/api/reservas"', 'delete("/api/reservas/:id"', 'get("/api/reservas/export.csv"'])
      assert.match(s.slice(s.indexOf("app." + r)).split("\n")[0], /"marketing"/, r);
    assert.match(lee("src/routes/reservas-sala.js"), /'marketing'/);
    assert.match(lee("src/routes/reservas-mesas.js"), /dePanel = .*"marketing"/);
    assert.match(lee("src/routes/reservas-mesas.js"), /reservas-cuentas", requireAuth\(\["direccion"\]\)/, "el gasto total sigue siendo de Dirección");
  });
  test("RR. HH. sin elegir local ve los comunicados de todos los suyos y solo de los suyos", async () => {
    const rutas = {}; let visto;
    const app = { get: (r, ...h) => { rutas["GET " + r] = h.at(-1); }, post: (r, ...h) => { rutas["POST " + r] = h.at(-1); } };
    registrarComunicados(app, { requireAuth: () => null, dbAll: async (q, p) => { visto = [q, p]; return []; }, localScope: (req, l) => l === "Tribeca" ? "Oficina" : l || "Oficina", hoyISO: () => "2026-12-24", canonizarLocal: (l) => l });
    const user = { id: 9, rol: "rrhh", local: "Oficina", locales: ["Oficina", "La Tapeta - Blanes"], locales_extra: ["La Tapeta - Blanes"] };
    await rutas["GET /api/announcements"]({ user, query: {} }, { json() {} });
    assert.match(visto[0], /a\.local = ANY/); assert.deepEqual(visto[1][1], ["Oficina", "La Tapeta - Blanes"]);
    let cod; const res = { status(c) { cod = c; return this; }, json() {} };
    await rutas["POST /api/announcements"]({ user, query: {}, body: { local: "Tribeca", rol: "trabajadores", mensaje: "Hola equipo" } }, res);
    assert.equal(cod, 403);
  });
});
