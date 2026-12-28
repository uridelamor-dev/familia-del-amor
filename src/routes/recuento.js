// Inventarios → «Contar». Un recuento por local en el móvil. Las cuentas, en src/modules/inventario/recuento.js.
import * as R from "../modules/inventario/recuento.js";
import { claveProveedor } from "../modules/facturas/categorias.js";
import { claveCotejo, claveDeExistente } from "../modules/inventario/catalogo.js";
import { PRECIO_NETO_SQL, IMPORTE_NETO_SQL, ES_MERCANCIA_SQL } from "../modules/facturas/catalogo-precios.js";

export const RECUENTO_SCHEMA = `
ALTER TABLE inv_productos ADD COLUMN IF NOT EXISTS en_recuento BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE inv_productos ADD COLUMN IF NOT EXISTS contar JSONB;
CREATE TABLE IF NOT EXISTS inv_sitios (
 id SERIAL PRIMARY KEY, local TEXT NOT NULL, nombre TEXT NOT NULL, orden INTEGER NOT NULL DEFAULT 0, quitado BOOLEAN NOT NULL DEFAULT FALSE);
CREATE INDEX IF NOT EXISTS idx_inv_sitios_local ON inv_sitios(local);
CREATE TABLE IF NOT EXISTS inv_producto_sitios (
 producto_id INTEGER NOT NULL REFERENCES inv_productos(id) ON DELETE CASCADE, sitio_id INTEGER NOT NULL REFERENCES inv_sitios(id) ON DELETE CASCADE,
 orden INTEGER, PRIMARY KEY (producto_id, sitio_id));
CREATE TABLE IF NOT EXISTS inv_recuentos (
 id SERIAL PRIMARY KEY, local TEXT NOT NULL, estado TEXT NOT NULL DEFAULT 'abierto', autor TEXT, corte TEXT,
 creado_en TIMESTAMPTZ NOT NULL DEFAULT now(), cerrado_en TIMESTAMPTZ, cerrado_por TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS inv_recuento_abierto ON inv_recuentos(local) WHERE estado = 'abierto';
CREATE TABLE IF NOT EXISTS inv_recuento_lineas (
 recuento_id INTEGER NOT NULL REFERENCES inv_recuentos(id) ON DELETE CASCADE, producto_id INTEGER NOT NULL REFERENCES inv_productos(id) ON DELETE CASCADE,
 sitio_id INTEGER NOT NULL REFERENCES inv_sitios(id), cantidad NUMERIC, saltado BOOLEAN NOT NULL DEFAULT FALSE, vale BOOLEAN NOT NULL DEFAULT TRUE, autor TEXT, primera TIMESTAMPTZ NOT NULL DEFAULT now(), en TIMESTAMPTZ NOT NULL DEFAULT now(),
 PRIMARY KEY (recuento_id, producto_id, sitio_id));
ALTER TABLE inv_pedidos ADD COLUMN IF NOT EXISTS recuento_id INTEGER REFERENCES inv_recuentos(id) ON DELETE SET NULL;`;

class Mal extends Error { constructor(m, status = 400) { super(m); this.status = status; } }
const PROD = `SELECT i.id,i.local,i.nombre,i.unidad,i.contar,i.stock_objetivo::float AS stock_objetivo,i.multiplo_pedido::float AS multiplo_pedido,
  COALESCE('p:'||a.producto_id::text,i.clave_producto) AS clave,i.proveedor_id,p.nombre AS proveedor
  FROM inv_productos i JOIN inv_proveedores p ON p.id=i.proveedor_id LEFT JOIN producto_alias a ON a.clave=i.clave_producto AND a.producto_id IS NOT NULL AND NOT COALESCE(a.descartado,false)`;

export function registrarRecuento(app, { auth, pool, hoy, momento, puede, barrasInv, barrasCompras, barrasVentas, auditar }) {
  const raiz = "/api/inventario/recuento";
  const all = async (s, p = [], c = pool) => (await c.query(s, p)).rows, one = async (s, p, c) => (await all(s, p, c))[0];
  const quien = (req) => req.user?.username || null, veDinero = (req) => req.user?.rol !== "encargado";
  const ruta = (hacer) => async (req, res) => {
    res.set("Cache-Control", "no-store");
    try { res.json({ ok: true, ...await hacer(req) }); }
    catch (e) {
      if (e instanceof Mal) return res.status(e.status).json({ ok: false, error: e.message });
      console.error("[recuento]", e.message); res.status(500).json({ ok: false, error: "No se ha podido hacer. Prueba otra vez." });
    }
  };
  const enTransaccion = async (hacer) => {
    const c = await pool.connect();
    try { await c.query("BEGIN"); const r = await hacer(c); await c.query("COMMIT"); return r; }
    catch (e) { await c.query("ROLLBACK").catch(() => {}); throw e; } finally { c.release(); }
  };
  const elLocal = (req, l) => { const local = String(l || "").trim(); if (!local || !puede(req, local)) throw new Mal("Sin acceso a este local", 403); return local; };
  const soloGestion = (req) => { if (!veDinero(req)) throw new Mal("La lista la cambian Dirección o Contabilidad.", 403); };
  const lista = (local, c) => all(`${PROD} WHERE i.local=ANY($1) AND i.en_recuento AND i.activo ORDER BY i.id`, [barrasInv(local)], c);
  // Los sitios son de cada local, y un producto puede estar en más de uno: se cuenta en cada sitio y se suma.
  const sitiosDe = (local, c) => all(`SELECT id,nombre FROM inv_sitios WHERE local=ANY($1) AND NOT quitado ORDER BY orden,id`, [barrasInv(local)], c);
  const puestosDe = (local, c) => all(`SELECT ps.producto_id,ps.sitio_id,ps.orden FROM inv_producto_sitios ps JOIN inv_sitios s ON s.id=ps.sitio_id AND NOT s.quitado
    JOIN inv_productos i ON i.id=ps.producto_id WHERE i.local=ANY($1) AND i.en_recuento AND i.activo ORDER BY s.orden,s.id,ps.orden NULLS LAST,ps.producto_id`, [barrasInv(local)], c);
  const elRecuento = async (req, id, c) => {
    const r = await one(`SELECT id,local,estado,autor,corte,creado_en,cerrado_en,cerrado_por FROM inv_recuentos WHERE id=$1`, [Number(id) || 0], c);
    if (!r || !puede(req, r.local)) throw new Mal("Ese recuento no está.", 404); return r;
  };
  const lineasDe = (id, c) => all(`SELECT producto_id,sitio_id,cantidad::float AS cantidad,saltado,primera FROM inv_recuento_lineas WHERE recuento_id=$1 AND vale`, [id], c);
  const contadoDe = async (id) => R.sumarSitios(await lineasDe(id));
  const ultimos = (local, n = 1, antesDe = null) => all(`SELECT id,corte,autor,cerrado_por,cerrado_en FROM inv_recuentos WHERE local=ANY($1) AND estado='cerrado' AND ($2::int IS NULL OR id<$2) ORDER BY id DESC LIMIT ${n}`, [barrasInv(local), antesDe]);
  // Los albaranes y tiques van con la factura que los recoge (`de`): cuál de los dos vale lo decide `entradas`.
  const compras = (local, desde, hasta) => all(`SELECT * FROM (SELECT f.id AS factura_id,COALESCE(f.tipo,'factura') AS tipo,f.fecha,f.proveedor,l.unidad,COALESCE(l.dudosa,false) AS dudosa,l.cantidad::float AS cantidad,l.importe::float AS importe,
      l.precio_unitario::float AS precio_leido,(${PRECIO_NETO_SQL})::float AS precio,COALESCE('p:'||a.producto_id::text,l.clave) AS clave,COALESCE(p.nombre,l.descripcion) AS nombre,
      CASE WHEN COALESCE(f.tipo,'factura')='albaran' AND f.conciliado_con IS NOT NULL THEN NULLIF(regexp_replace(f.conciliado_con,'[^0-9]','','g'),'')::bigint ELSE f.factura_mensual_id END AS de
    FROM factura_lineas l JOIN facturas f ON f.id=l.factura_id LEFT JOIN producto_alias a ON a.clave=l.clave LEFT JOIN productos_canonicos p ON p.id=a.producto_id
    WHERE f.local=ANY($1) AND f.fecha>=$2 AND f.fecha<=$3 AND COALESCE(l.clave,'')<>'' AND ${ES_MERCANCIA_SQL} AND NOT COALESCE(a.descartado,false)
      AND COALESCE(f.dup_estado,'') NOT IN ('duda','duplicado','duplicada')) x`, [barrasCompras(local), desde, hasta])
    .then((l) => l.map((x) => ({ ...x, de: x.de == null ? null : Number(x.de), factura_id: Number(x.factura_id) })));
  // Ventas entre dos días. null si falta alguno: con un día de menos, todo parecería gasto de más.
  const ventasDe = async (local, desde, hasta, minimo) => {
    const r = await one(`SELECT COALESCE(sum(ventas),0)::float AS v,count(DISTINCT dia)::int AS n FROM ventas_diarias WHERE local=ANY($1) AND dia>=$2 AND dia<=$3 AND ventas>0`, [barrasVentas(local), desde, hasta]);
    return r.n >= minimo ? r.v : null;
  };

  // ── Inicio: la lista, si hay un recuento a medias y cómo fue el último ─────
  app.get(raiz, auth, ruta(async (req) => {
    const local = elLocal(req, req.query.local), b = barrasInv(local);
    const [productos, sitios, puestos, abierto, [ultimo]] = await Promise.all([lista(local), sitiosDe(local), puestosDe(local), one(`SELECT id,autor,creado_en FROM inv_recuentos WHERE local=ANY($1) AND estado='abierto' ORDER BY id DESC LIMIT 1`, [b]), ultimos(local)]);
    const [lineas, antes] = await Promise.all([abierto ? lineasDe(abierto.id) : [], ultimo ? lineasDe(ultimo.id) : []]);
    let semana = {};
    if (productos.length) {
      const h = hoy(), ent = R.entradas(await compras(local, R.sumaDias(h, -100), h)).lineas;
      semana = Object.fromEntries(productos.map((p) => [p.id, R.gastoSemanal(p, ent, h)]));
    }
    return { local, gestiona: veDinero(req), hoy: hoy(), sitios, puestos: puestos.map((x) => ({ producto: x.producto_id, sitio: x.sitio_id, ultimo: antes.find((l) => l.producto_id === x.producto_id && l.sitio_id === x.sitio_id && !l.saltado)?.cantidad ?? null })), abierto: abierto ? { ...abierto, lineas } : null, ultimo: ultimo || null,
      productos: productos.map((p) => ({ id: p.id, nombre: p.nombre, unidad: p.unidad, contar: p.contar, proveedor: p.proveedor, tope: p.stock_objetivo || null, semana: semana[p.id] ?? null })) };
  }));

  // ── La lista: sale de las facturas ─────────────────────────────────────────
  const propuesta = async (local) => { const h = hoy(); return R.proponerLista(await compras(local, R.sumaDias(h, -R.DIAS_LISTA), h), { hoy: h }); };
  app.get(raiz + "/propuesta", auth, ruta(async (req) => {
    const local = elLocal(req, req.query.local); soloGestion(req);
    const [p, ya] = await Promise.all([propuesta(local), lista(local)]), puestos = new Set(ya.map((x) => claveCotejo(x.clave || x.nombre)));
    const marca = (x) => ({ ...x, ya: puestos.has(claveCotejo(x.clave)) });
    return { lista: p.lista.map(marca), otros: p.otros.map(marca), parte: p.parte, tiene: ya.length };
  }));
  // El navegador solo dice QUÉ claves; nombre, proveedor, unidad y formato los pone el servidor, de las facturas.
  app.post(raiz + "/lista", auth, ruta(async (req) => {
    const local = elLocal(req, req.body?.local); soloGestion(req);
    const claves = new Set((Array.isArray(req.body?.claves) ? req.body.claves : []).map(String).slice(0, 120)); if (!claves.size) throw new Mal("Marca al menos un producto.");
    const p = await propuesta(local), elegidos = [...p.lista, ...p.otros].filter((x) => claves.has(x.clave)); if (!elegidos.length) throw new Mal("Esa lista ha cambiado. Vuelve a abrirla.", 409);
    const n = await enTransaccion(async (c) => {
      await c.query("SELECT pg_advisory_xact_lock(hashtext($1))", ["recuento lista:" + local]);
      const provs = await all(`SELECT id,nombre,factura_proveedor FROM inv_proveedores WHERE local=$1`, [local], c);
      const hay = await all(`SELECT id,nombre,clave_producto,proveedor_id,activo FROM inv_productos WHERE local=$1`, [local], c), ahora = new Date().toISOString();
      for (const x of elegidos) {
        const k = claveProveedor(x.proveedor); let prov = provs.find((v) => claveProveedor(v.factura_proveedor || v.nombre) === k);
        if (!prov) {
          prov = { nombre: x.proveedor, factura_proveedor: x.proveedor };
          prov.id = (await one(`INSERT INTO inv_proveedores(local,nombre,factura_proveedor,creado_en) VALUES($1,$2,$2,$3) ON CONFLICT(local,nombre) DO UPDATE SET activo=TRUE RETURNING id`, [local, x.proveedor, ahora], c)).id; provs.push(prov);
        }
        const mio = hay.find((h) => claveDeExistente(h) === claveCotejo(x.clave)) || hay.find((h) => h.proveedor_id === prov.id && claveCotejo(h.nombre) === claveCotejo(x.nombre));
        // El que ya estaba conserva lo que alguien puso a mano (sitio, tope, nombre); la unidad pasa a ser la de las facturas.
        if (mio) await c.query(`UPDATE inv_productos SET en_recuento=TRUE,activo=TRUE,unidad=$2,contar=COALESCE(contar,$3::jsonb),clave_producto=$4 WHERE id=$1`, [mio.id, R.plural(x.medida), x.contar ? JSON.stringify(x.contar) : null, x.clave]);
        else await c.query(`INSERT INTO inv_productos(proveedor_id,local,nombre,unidad,clave_producto,contar,en_recuento,creado_en) VALUES($1,$2,$3,$4,$5,$6::jsonb,TRUE,$7)`, [prov.id, local, x.nombre, R.plural(x.medida), x.clave, x.contar ? JSON.stringify(x.contar) : null, ahora]);
      }
      return elegidos.length;
    });
    await auditar("recuento_lista", local, quien(req), { productos: n }); return { puestos: n };
  }));
  // Los sitios del local, enteros y en orden. Quien cuenta es quien los conoce: también el encargado.
  app.put(raiz + "/sitios", auth, ruta(async (req) => {
    const local = elLocal(req, req.body?.local);
    const sitios = await enTransaccion(async (c) => {
      await c.query("SELECT pg_advisory_xact_lock(hashtext($1))", ["recuento sitios:" + local]);
      const hay = await sitiosDe(local, c), r = R.sanearSitios(req.body?.sitios, hay); if (r.error) throw new Mal(r.error);
      const quedan = new Set(r.sitios.map((s) => s.id).filter(Boolean));
      // El que se quita no se borra (los recuentos de antes lo nombran): deja de salir, y lo que solo estaba ahí se vuelve a preguntar.
      for (const s of hay) if (!quedan.has(s.id)) { await c.query(`UPDATE inv_sitios SET quitado=TRUE WHERE id=$1`, [s.id]); await c.query(`DELETE FROM inv_producto_sitios WHERE sitio_id=$1`, [s.id]); }
      for (let i = 0; i < r.sitios.length; i++) {
        const s = r.sitios[i];
        if (s.id) await c.query(`UPDATE inv_sitios SET nombre=$2,orden=$3 WHERE id=$1`, [s.id, s.nombre, i + 1]);
        else await c.query(`INSERT INTO inv_sitios(local,nombre,orden) VALUES($1,$2,$3)`, [local, s.nombre, i + 1]);
      }
      return sitiosDe(local, c);
    });
    await auditar("recuento_sitios", local, quien(req), { sitios: sitios.map((s) => s.nombre) }); return { sitios };
  }));
  // Dónde está, cómo se cuenta (cualquiera que cuente) y si sigue en la lista o qué tope tiene (gestión).
  app.put(raiz + "/producto/:id", auth, ruta(async (req) => {
    const p = await one(`SELECT id,local FROM inv_productos WHERE id=$1 AND en_recuento`, [Number(req.params.id) || 0]); if (!p || !puede(req, p.local)) throw new Mal("Ese producto no está en la lista.", 404);
    const b = req.body || {}, pon = [], v = [p.id], set = (col, x, cast = "") => { v.push(x); pon.push(`${col}=$${v.length}${cast}`); };
    let sitios = null;
    if (b.sitios !== undefined) {
      const suyos = new Set((await sitiosDe(p.local)).map((s) => s.id)); sitios = [...new Set((Array.isArray(b.sitios) ? b.sitios : []).map(Number))];
      if (!sitios.length || sitios.some((s) => !suyos.has(s))) throw new Mal("Di dónde está.");
    }
    if (b.contar !== undefined) { const c = R.sanearContar(b.contar); if (c === undefined) throw new Mal("Di cuántos vienen dentro."); set("contar", c ? JSON.stringify(c) : null, "::jsonb"); }
    if (b.nombre !== undefined) { const n = String(b.nombre).trim().slice(0, 120); if (n.length < 2) throw new Mal("Falta el nombre."); set("nombre", n); }
    if (b.tope !== undefined) { soloGestion(req); const t = b.tope === null || b.tope === "" ? 0 : Number(b.tope); if (!(t >= 0 && t < 1e6)) throw new Mal("Esa cantidad no vale."); set("stock_objetivo", t); }
    if (b.quitar === true) { soloGestion(req); set("en_recuento", false); }
    if (!pon.length && !sitios) throw new Mal("No hay nada que cambiar.");
    await enTransaccion(async (c) => {
      if (pon.length) await c.query(`UPDATE inv_productos SET ${pon.join(",")} WHERE id=$1`, v);
      if (sitios) {
        await c.query(`DELETE FROM inv_producto_sitios WHERE producto_id=$1 AND NOT (sitio_id=ANY($2))`, [p.id, sitios]);
        for (const s of sitios) await c.query(`INSERT INTO inv_producto_sitios(producto_id,sitio_id) VALUES($1,$2) ON CONFLICT DO NOTHING`, [p.id, s]);
      }
    });
    return {};
  }));

  // ── Contar ─────────────────────────────────────────────────────────────────
  app.post(raiz + "/empezar", auth, ruta(async (req) => {
    const local = elLocal(req, req.body?.local); if (!(await lista(local)).length) throw new Mal("Primero hay que preparar la lista.", 409);
    await pool.query(`INSERT INTO inv_recuentos(local,autor) VALUES($1,$2) ON CONFLICT (local) WHERE estado='abierto' DO NOTHING`, [local, quien(req)]);
    return { id: (await one(`SELECT id FROM inv_recuentos WHERE local=$1 AND estado='abierto'`, [local])).id };
  }));
  // Se puede repetir sin miedo: el móvil lo reenvía si se quedó sin cobertura.
  app.put(raiz + "/:id/linea", auth, ruta(async (req) => {
    const r = await elRecuento(req, req.params.id); if (r.estado !== "abierto") throw new Mal("Este recuento ya está terminado.", 409);
    const saltado = req.body?.saltado === true, raw = req.body?.cantidad, cant = saltado ? null : Number(raw);
    if (!saltado && (raw === null || raw === "" || typeof raw === "boolean" || !Number.isFinite(cant) || cant < 0 || cant > 1e6)) throw new Mal("Esa cantidad no vale.");
    const p = await one(`SELECT i.id,s.id AS sitio FROM inv_productos i JOIN inv_producto_sitios ps ON ps.producto_id=i.id JOIN inv_sitios s ON s.id=ps.sitio_id AND NOT s.quitado
      WHERE i.id=$1 AND s.id=$3 AND i.local=ANY($2) AND i.en_recuento`, [Number(req.body?.producto_id) || 0, barrasInv(r.local), Number(req.body?.sitio_id) || 0]); if (!p) throw new Mal("Ese producto ya no está en ese sitio.", 404);
    await pool.query(`INSERT INTO inv_recuento_lineas(recuento_id,producto_id,sitio_id,cantidad,saltado,autor) VALUES($1,$2,$3,$4,$5,$6)
      ON CONFLICT(recuento_id,producto_id,sitio_id) DO UPDATE SET cantidad=excluded.cantidad,saltado=excluded.saltado,autor=excluded.autor,en=now()`, [r.id, p.id, p.sitio, cant, saltado, quien(req)]);
    return {};
  }));
  app.post(raiz + "/:id/descartar", auth, ruta(async (req) => {
    const r = await elRecuento(req, req.params.id); if (r.estado !== "abierto") throw new Mal("Este recuento ya está terminado.", 409);
    await pool.query(`UPDATE inv_recuentos SET estado='descartado',cerrado_en=now(),cerrado_por=$2 WHERE id=$1`, [r.id, quien(req)]); await auditar("recuento_descartado", r.local, quien(req), { recuento: r.id }); return {};
  }));
  app.post(raiz + "/:id/cerrar", auth, ruta(async (req) => {
    const r = await elRecuento(req, req.params.id); if (r.estado === "cerrado") return { id: r.id }; if (r.estado !== "abierto") throw new Mal("Este recuento ya no está abierto.", 409);
    await enTransaccion(async (c) => {
      await c.query(`SELECT id FROM inv_recuentos WHERE id=$1 FOR UPDATE`, [r.id]);
      const prods = await lista(r.local, c), puestos = await puestosDe(r.local, c), k = (x) => `${x.producto_id}:${x.sitio_id}`, valen = new Set(puestos.map(k)), todas = await lineasDe(r.id, c);
      // Lo contado en un sitio que después se quitó, o donde ese producto ya no está, no suma.
      for (const l of todas) if (!valen.has(k(l))) await c.query(`UPDATE inv_recuento_lineas SET vale=FALSE WHERE recuento_id=$1 AND producto_id=$2 AND sitio_id=$3`, [r.id, l.producto_id, l.sitio_id]);
      const lin = todas.filter((l) => valen.has(k(l))), hechas = new Set(lin.map(k)), conSitio = new Set(puestos.map((x) => x.producto_id));
      const faltan = puestos.filter((x) => !hechas.has(k(x))).length + prods.filter((p) => !conSitio.has(p.id)).length; if (faltan) throw new Mal(`Faltan ${faltan} por contar.`, 409);
      if (!lin.some((l) => l.cantidad != null)) throw new Mal("No has contado nada todavía.", 409);
      // De qué día es: por la hora a la que se EMPEZÓ a contar, no por cuándo se pulsa «Terminar».
      const m = momento(new Date(Math.min(...lin.filter((l) => l.cantidad != null).map((l) => +new Date(l.primera))))), corte = R.corteDe(m.fecha, m.hora);
      await c.query(`UPDATE inv_recuentos SET estado='cerrado',cerrado_en=now(),cerrado_por=$2,corte=$3 WHERE id=$1`, [r.id, quien(req), corte]);
      // La próxima vez sale en el orden en que se ha recorrido hoy.
      const orden = lin.filter((l) => l.cantidad != null).sort((a, b) => +new Date(a.primera) - +new Date(b.primera));
      for (let i = 0; i < orden.length; i++) await c.query(`UPDATE inv_producto_sitios SET orden=$3 WHERE producto_id=$1 AND sitio_id=$2`, [orden[i].producto_id, orden[i].sitio_id, i + 1]);
      // Y vale como inventario del mes en Contabilidad, si toca. Un mes ya cerrado no se toca.
      const mes = R.mesQueCierra(corte);
      if (mes) {
        const datos = JSON.stringify(R.sumarSitios(lin));
        await c.query("SAVEPOINT mes");
        try { await c.query(`INSERT INTO inv_cierres_recuento(local,mes,lineas,autor,fecha) VALUES($1,$2,$3,$4,$5) ON CONFLICT(local,mes) ${corte.startsWith(mes) ? "DO UPDATE SET lineas=excluded.lineas,autor=excluded.autor,fecha=excluded.fecha" : "DO NOTHING"}`, [r.local, mes, datos, quien(req), new Date().toISOString()]); }
        catch (e) { await c.query("ROLLBACK TO SAVEPOINT mes"); if (e.code !== "P3001") throw e; }
      }
    });
    await auditar("recuento_cerrado", r.local, quien(req), { recuento: r.id }); return { id: r.id };
  }));

  // ── El resultado ───────────────────────────────────────────────────────────
  async function resultado(req, id) {
    const r = await elRecuento(req, id); if (r.estado !== "cerrado") throw new Mal("Termina primero el recuento.", 409);
    const [prev] = await ultimos(r.local, 1, r.id), contado = await contadoDe(r.id);
    const ids = Object.keys(contado).map(Number), productos = await all(`${PROD} WHERE i.id=ANY($1) ORDER BY i.id`, [ids]), h = r.corte;
    const lineas = await compras(r.local, R.sumaDias(h, -130), hoy()), ent = R.entradas(lineas).lineas;
    const camino = Object.fromEntries((await all(`SELECT l.producto_id AS id,sum(l.cantidad_final)::float AS n FROM inv_pedido_lineas l JOIN inv_pedidos p ON p.id=l.pedido_id
      WHERE p.local=ANY($1) AND p.estado='APPROVED' AND p.recuento_id IS DISTINCT FROM $2 AND left(p.creado_en,10)>=$3 AND left(p.creado_en,10)<=$4 GROUP BY 1`, [barrasInv(r.local), r.id, R.sumaDias(h, -3), R.sumaDias(h, 1)])).map((x) => [x.id, x.n]));
    const pedir = R.quePedir(productos, contado, ent, { hoy: h, pedidos: camino });
    let gasto = null;
    if (prev?.corte && prev.corte < r.corte) {
      const dias = Math.round((Date.parse(r.corte) - Date.parse(prev.corte)) / 86400000), mes = (n) => { const d = new Date(h.slice(0, 7) + "-15T12:00:00Z"); d.setUTCMonth(d.getUTCMonth() - n); return d.toISOString().slice(0, 7); };
      const v1 = await ventasDe(r.local, mes(1) + "-01", mes(1) + "-31", 20), v2 = await ventasDe(r.local, mes(2) + "-01", mes(2) + "-31", 20), base = [v1, v2].filter((x) => x != null);
      const ventas = await ventasDe(r.local, R.sumaDias(prev.corte, 1), r.corte, Math.max(1, dias - 2));
      const filas = R.queSeHaGastado(productos, { corte: prev.corte, contado: await contadoDe(prev.id) }, { corte: r.corte, contado }, lineas, { ventas, ventasBase: base.length ? base.reduce((a, b) => a + b, 0) / base.length : null, hoy: h });
      gasto = { dias, desde: prev.corte, ventas, filas, demas: R.llamaLaAtencion(filas), faltan: filas.filter((f) => f.falta) };
    }
    return { r, productos, contado, pedir, gasto };
  }
  const telefonos = async (nombres) => new Map((await all(`SELECT clave,datos->>'telefono_pedidos' AS t FROM facturas_proveedor_fichas WHERE clave=ANY($1)`, [nombres.map(claveProveedor)]).catch(() => [])).map((x) => [x.clave, String(x.t || "").replace(/\D/g, "")]));
  app.get(raiz + "/:id/resultado", auth, ruta(async (req) => {
    const x = await resultado(req, req.params.id), dinero = veDinero(req), prod = new Map(x.productos.map((p) => [p.id, p]));
    const hechos = await all(`SELECT id,proveedor_id FROM inv_pedidos WHERE recuento_id=$1 AND estado<>'CANCELLED'`, [x.r.id]), tel = await telefonos([...new Set(x.productos.map((p) => p.proveedor))]);
    const provs = new Map();
    for (const f of x.pedir) {
      const p = prod.get(f.id); if (!provs.has(p.proveedor_id)) provs.set(p.proveedor_id, { id: p.proveedor_id, nombre: p.proveedor, telefono: tel.get(claveProveedor(p.proveedor)) || null, pedido: hechos.find((h) => h.proveedor_id === p.proveedor_id)?.id || null, productos: [] });
      provs.get(p.proveedor_id).productos.push({ id: p.id, nombre: p.nombre, unidad: p.unidad, contar: p.contar, hay: f.hay, necesario: f.necesario, pedir: f.pedir, camino: f.camino });
    }
    const fila = (f) => { const p = prod.get(f.id); return { id: f.id, nombre: p.nombre, unidad: p.unidad, contar: p.contar, antes: f.antes, entrado: f.entrado, ahora: f.ahora, gastado: f.gastado, normal: f.normal ?? null, demas: f.demas ?? null, ...(dinero ? { euros: f.eurosDemas ?? null } : {}) }; };
    let valor = null;
    if (dinero) {
      const precio = new Map(R.queSeHaGastado(x.productos, { corte: R.sumaDias(x.r.corte, -1), contado: x.contado }, { corte: x.r.corte, contado: x.contado }, await compras(x.r.local, R.sumaDias(x.r.corte, -130), x.r.corte), { ventas: null, ventasBase: null, hoy: x.r.corte }).map((f) => [f.id, f.precio]));
      const con = x.productos.filter((p) => precio.get(p.id) != null); valor = { euros: Math.round(con.reduce((s, p) => s + precio.get(p.id) * x.contado[p.id], 0)), sin: x.productos.length - con.length };
    }
    return { id: x.r.id, local: x.r.local, corte: x.r.corte, autor: x.r.cerrado_por, contados: x.productos.length, valor,
      proveedores: [...provs.values()].sort((a, b) => b.productos.filter((p) => p.pedir > 0).length - a.productos.filter((p) => p.pedir > 0).length),
      gasto: x.gasto && { dias: x.gasto.dias, desde: x.gasto.desde, comparados: x.gasto.filas.length, conVentas: x.gasto.ventas != null, demas: x.gasto.demas.map(fila), faltan: x.gasto.faltan.map(fila), ...(dinero ? { euros: Math.round(x.gasto.filas.filter((f) => !f.falta && f.precio != null).reduce((s, f) => s + f.gastado * f.precio, 0)) } : {}) } };
  }));
  // «Pedido»: queda apuntado como hecho. Lo manda la persona desde su WhatsApp; el panel no escribe a nadie.
  app.post(raiz + "/:id/pedido", auth, ruta(async (req) => {
    const r = await elRecuento(req, req.params.id); if (r.estado !== "cerrado") throw new Mal("Termina primero el recuento.", 409);
    const prov = await one(`SELECT id,nombre FROM inv_proveedores WHERE id=$1 AND local=ANY($2)`, [Number(req.body?.proveedor_id) || 0, barrasInv(r.local)]); if (!prov) throw new Mal("Ese proveedor no está.", 404);
    const pedidas = new Map((Array.isArray(req.body?.lineas) ? req.body.lineas : []).map((l) => [Number(l.id), Number(l.cantidad)]).filter(([, c]) => c > 0 && c < 1e5)), contado = await contadoDe(r.id);
    const prods = (await all(`${PROD} WHERE i.id=ANY($1) AND i.proveedor_id=$2 ORDER BY i.id`, [[...pedidas.keys()], prov.id])); if (!prods.length) throw new Mal("Pon cuánto pedir de algo.");
    const lineas = prods.map((p) => ({ nombre: p.nombre, unidad: p.unidad, contar: p.contar, cantidad: pedidas.get(p.id), id: p.id }));
    const id = await enTransaccion(async (c) => {
      await c.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`recuento pedido:${r.id}:${prov.id}`]);
      const ahora = new Date().toISOString(); let ped = await one(`SELECT id,estado FROM inv_pedidos WHERE recuento_id=$1 AND proveedor_id=$2 AND estado<>'CANCELLED'`, [r.id, prov.id], c);
      if (ped && !["APPROVED", "DRAFT"].includes(ped.estado)) throw new Mal("Ese pedido ya se ha recibido.", 409);
      if (ped) { await c.query(`DELETE FROM inv_pedido_lineas WHERE pedido_id=$1`, [ped.id]); await c.query(`UPDATE inv_pedidos SET actualizado_en=$2,usuario=$3 WHERE id=$1`, [ped.id, ahora, quien(req)]); }
      else ped = await one(`INSERT INTO inv_pedidos(local,proveedor_id,recuento_id,estado,usuario,creado_en,actualizado_en) VALUES($1,$2,$3,'APPROVED',$4,$5,$5) RETURNING id`, [r.local, prov.id, r.id, quien(req), ahora], c);
      for (const l of lineas) await c.query(`INSERT INTO inv_pedido_lineas(pedido_id,producto_id,nombre,unidad,stock_contado,cantidad_sugerida,cantidad_final) VALUES($1,$2,$3,$4,$5,$6,$6)`, [ped.id, l.id, l.nombre, l.unidad, contado[l.id] ?? null, l.cantidad]);
      return ped.id;
    });
    await auditar("recuento_pedido", r.local, quien(req), { recuento: r.id, pedido: id }); return { id, texto: R.textoPedido({ local: r.local, lineas }) };
  }));
  app.get(raiz + "/historial", auth, ruta(async (req) => {
    const local = elLocal(req, req.query.local);
    return { data: await all(`SELECT r.id,r.corte,r.cerrado_por,(SELECT count(DISTINCT l.producto_id)::int FROM inv_recuento_lineas l WHERE l.recuento_id=r.id AND l.vale AND l.cantidad IS NOT NULL) AS contados FROM inv_recuentos r WHERE r.local=ANY($1) AND r.estado='cerrado' ORDER BY r.id DESC LIMIT 60`, [barrasInv(local)]) };
  }));
}
