import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { manifiestoKiosco, nombreCortoLocal } from "../src/modules/fichajes/manifiesto.js";

test("cada tablet tiene su manifiesto: se abre directa en su local, a pantalla completa", () => {
  const m = manifiestoKiosco({ token: "abc/123", local: "La Tapeta - Blanes" });
  assert.equal(m.start_url, "/fichar.html?t=abc%2F123");
  assert.equal(m.display, "standalone");
  assert.equal(m.name, "Fichar · Blanes");
  assert.ok(m.icons.some((i) => i.sizes === "512x512" && i.purpose === "maskable"));
  assert.ok(m.icons.some((i) => i.sizes === "192x192"));
  assert.equal(nombreCortoLocal("Tribeca"), "Tribeca");
});

test("sin token válido no hay manifiesto, y la tablet lo enlaza con su token", () => {
  const server = readFileSync(new URL("../server.js", import.meta.url), "utf8");
  const i = server.indexOf('app.get("/fichar.webmanifest"');
  assert.ok(i > 0);
  assert.match(server.slice(i, i + 600), /if \(!disp\) return res\.status\(404\)/);
  const tablet = readFileSync(new URL("../public/fichar.js", import.meta.url), "utf8");
  assert.match(tablet, /"\/fichar\.webmanifest\?t=" \+ encodeURIComponent\(TOKEN\)/);
});
