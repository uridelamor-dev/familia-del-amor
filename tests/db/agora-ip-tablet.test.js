import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { conEsquema, disponible, motivoSalto } from "../helpers/pgtmp.js";
import { crearIpTablet, ensureSchemaIpTablet, ipDeTablet, ipDeHost, hostConIp, mismasVentas } from "../../src/modules/agora/ip-tablet.js";

test("la IP de la tablet: la última pública que no es del balanceador, nunca lo que escriba el cliente", () => {
  assert.equal(ipDeTablet("213.195.118.161"), "213.195.118.161");
  assert.equal(ipDeTablet("1.2.3.4, 213.195.118.161, 34.111.179.208"), "213.195.118.161");
  assert.equal(ipDeTablet("213.195.118.161, 35.191.0.4, 10.0.0.3"), "213.195.118.161");
  assert.equal(ipDeTablet("::ffff:213.195.118.161"), "213.195.118.161");
  for (const x of ["", undefined, "10.0.0.1", "127.0.0.1", "2a02::1", "213.1.1.1, 2a02::1", "999.1.1.1", "100.64.0.1"]) assert.equal(ipDeTablet(x), null);
});
test("el host: solo se cambia la IP; con nombre no hay IP que cambiar", () => {
  assert.equal(ipDeHost("http://213.195.118.161:8984"), "213.195.118.161");
  assert.equal(ipDeHost("213.195.118.161:8984"), "213.195.118.161");
  assert.equal(ipDeHost("latapeta.chickenkiller.com:8984"), null);
  assert.equal(hostConIp("http://213.195.118.161:8984", "5.6.7.8"), "http://5.6.7.8:8984");
});
test("mismo TPV: importe y tickets de algún día", () => {
  const g = [{ dia: "2026-12-22", ventas: 100.5, tickets: 9 }];
  assert.equal(mismasVentas(g, [{ dia: "2026-12-22", ventas: 100.5, tickets: 9 }]), true);
  assert.equal(mismasVentas(g, [{ dia: "2026-12-22", ventas: 100.5, tickets: 8 }]), false);
  assert.equal(mismasVentas(g, [{ dia: "2026-12-22", ventas: 100.52, tickets: 9 }]), false);
  assert.equal(mismasVentas([{ dia: "2026-12-22", ventas: 0, tickets: 0 }], [{ dia: "2026-12-22", ventas: 0, tickets: 0 }]), false);
});

describe("buscar la IP con la tablet", { skip: await disponible() ? false : motivoSalto() }, () => {
  const VIEJA = "http://81.1.1.1:8984", NUEVA = "http://81.2.2.2:8984", XFF = "81.2.2.2, 34.111.179.208", disp = { id: 1, local: "Tribeca" };
  let db, red, llamadas, reloj, cambiados, ip;
  before(async () => {
    db = await conEsquema();
    await db.run(`CREATE TABLE agora_locales (local TEXT PRIMARY KEY, host TEXT NOT NULL, updated_at TEXT)`);
    await db.run(`CREATE TABLE fic_dispositivos (id INTEGER PRIMARY KEY, local TEXT, revocado_en TEXT)`);
    await db.run(`CREATE TABLE ventas_diarias (local TEXT, dia TEXT, ventas NUMERIC, tickets INTEGER)`);
    await ensureSchemaIpTablet(db); await ensureSchemaIpTablet(db);
    await db.run(`INSERT INTO fic_dispositivos (id, local) VALUES (1,'Tribeca')`);
    await db.run(`INSERT INTO ventas_diarias VALUES ('Tribeca','2026-12-22',850.4,61),('Tribeca','2026-12-23',10,1)`);
  });
  after(async () => { if (db) await db.fin(); });
  beforeEach(async () => {
    await db.run(`DELETE FROM agora_locales`); await db.run(`DELETE FROM agora_ip_busquedas`);
    await db.run(`INSERT INTO agora_locales (local, host, ip_auto) VALUES ('Tribeca','${VIEJA}',TRUE),('Blanes','http://blanes.example.com:8984',FALSE)`);
    llamadas = []; cambiados = []; reloj = 1e12;
    red = { [NUEVA]: { ventas: [{ dia: "2026-12-22", ventas: 850.4, tickets: 61 }] } };
    ip = crearIpTablet({ get: db.get, all: db.all, run: db.run, hoy: () => "2026-12-23", ahora: () => reloj, alCambiar: (l) => cambiados.push(l),
      resolver: async () => red.dns || "81.9.9.9",
      configs: async () => (await db.all(`SELECT local, host FROM agora_locales`)).map((c) => ({ ...c, usuario: "u", password: "p" })),
      crearCliente: (c) => ({ pingInfo: async () => { llamadas.push("ping " + c.host); return { alive: !!red[c.host] }; },
        getVentasRango: async (a, b) => { llamadas.push(`ventas ${c.host} ${a} ${b}`); if (red[c.host].cierra) throw new Error("login_401"); return red[c.host].ventas; } }) });
  });
  const host = async () => (await db.get(`SELECT host FROM agora_locales WHERE local='Tribeca'`)).host;

  test("la vieja no contesta y la nueva es el mismo TPV: se guarda y queda apuntado", async () => {
    assert.equal(await ip.visto(disp, XFF), "cambiada");
    assert.equal(await host(), NUEVA);
    assert.deepEqual(cambiados, ["Tribeca"]);
    assert.ok(llamadas.includes(`ventas ${NUEVA} 2026-12-22 2026-12-23`), "hoy no se compara: está a medias");
    const e = (await ip.estado()).Tribeca;
    assert.equal(e.ultima.resultado, "cambiada"); assert.equal(e.tablet.ip, "81.2.2.2");
    assert.equal((await ip.estado()).Blanes.conNombre, true);
  });
  test("si la de siempre contesta no se toca, venga de donde venga la tablet", async () => {
    red[VIEJA] = { ventas: [] };
    assert.equal(await ip.visto(disp, XFF), null);
    assert.equal(await host(), VIEJA); assert.deepEqual(llamadas, ["ping " + VIEJA]);
  });
  test("apagado, no se pregunta a ningún TPV", async () => {
    await ip.activar("Tribeca", false);
    assert.equal(await ip.visto(disp, XFF), null); assert.deepEqual(llamadas, []);
  });
  test("otro TPV, sin permiso, sin Ágora o la IP de otro local: no cambia nada", async () => {
    const casos = [["no_coincide", () => { red[NUEVA].ventas = [{ dia: "2026-12-22", ventas: 1200, tickets: 61 }]; }],
      ["no_entra", () => { red[NUEVA].cierra = true; }], ["no_contesta", () => { delete red[NUEVA]; }], ["otro_local", () => { red.dns = "81.2.2.2"; }]];
    for (const [que, poner] of casos) {
      red = { [NUEVA]: { ventas: [] } }; poner(); reloj += 6 * 60000; llamadas = [];
      assert.equal(await ip.visto(disp, XFF), que); assert.equal(await host(), VIEJA);
      if (que === "no_contesta" || que === "otro_local") assert.ok(!llamadas.some((l) => l.startsWith("ventas")), "sin mandar la contraseña");
    }
  });
  test("no insiste antes de cinco minutos ni repite el mismo apunte", async () => {
    delete red[NUEVA];
    assert.equal(await ip.visto(disp, XFF), "no_contesta");
    reloj += 60000; assert.equal(await ip.visto(disp, XFF), null);
    reloj += 5 * 60000; assert.equal(await ip.visto(disp, XFF), "no_contesta");
    assert.equal((await db.all(`SELECT 1 FROM agora_ip_busquedas`)).length, 1);
  });
  test("si alguien la cambia a mano mientras tanto, manda la suya", async () => {
    const v = red[NUEVA].ventas;
    Object.defineProperty(red[NUEVA], "ventas", { get: () => { db.run(`UPDATE agora_locales SET host='http://81.3.3.3:8984' WHERE local='Tribeca'`); return v; } });
    assert.equal(await ip.visto(disp, XFF), null);
    assert.equal(await host(), "http://81.3.3.3:8984");
  });
});
