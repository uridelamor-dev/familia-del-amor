// La misma factura dos veces: la foto que hace el local al recibir la mercancía y el PDF que el
// proveedor manda por correo. El PDF se queda siempre (su texto es el del proveedor, sin errores de
// lectura) y la foto se aparta como duplicado, sin borrar nada.
//
// Reglas:
// · Son pareja si coinciden proveedor (NIF), local, empresa y total al céntimo, y las fechas están a
//   7 días o menos. El número NO hace falta: la foto suele leerse mal (338476 por 338689).
// · «Segura» si además coincide el número o coinciden todas las líneas. Solo esas se juntan solas,
//   y solo las que llegaron después de activar esto: lo de antes se enseña en una lista.
// · Se conserva el registro que ya se usa (conciliado en Bancos, con albaranes, en una factura
//   mensual o con un pago apuntado a mano) para no perder nada de eso. Si es el de la foto, se le
//   ponen los datos, las líneas y el documento del PDF intercambiándolos: es simétrico, así que
//   deshacer es volver a intercambiar.
// · Si las dos están usadas no se junta sola: se avisa y decide una persona.

export const FOTO_PDF_SCHEMA = `
CREATE TABLE IF NOT EXISTS facturas_foto_pdf(
  id BIGSERIAL PRIMARY KEY, pdf_id INTEGER NOT NULL, foto_id INTEGER NOT NULL,
  conservada_id INTEGER NOT NULL, apartada_id INTEGER NOT NULL, intercambio BOOLEAN NOT NULL,
  nivel TEXT NOT NULL, motivos JSONB NOT NULL, antes JSONB NOT NULL, autor TEXT NOT NULL,
  origen TEXT NOT NULL, creado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
  deshecho_en TIMESTAMPTZ, deshecho_por TEXT);
CREATE INDEX IF NOT EXISTS idx_foto_pdf_ids ON facturas_foto_pdf(pdf_id, foto_id);
CREATE TABLE IF NOT EXISTS facturas_foto_pdf_distintas(
  pdf_id INTEGER NOT NULL, foto_id INTEGER NOT NULL, autor TEXT NOT NULL,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY(pdf_id, foto_id));
INSERT INTO config(key,value) VALUES ('foto_pdf_auto_desde', to_char(now() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS')) ON CONFLICT (key) DO NOTHING;`;

// Lo que se intercambia cuando hay que conservar el registro de la foto. Nada de pagos ni de
// conciliaciones: eso se queda donde estaba.
export const CAMPOS_DOCUMENTO = ["tipo", "numero_factura", "fecha", "nif", "proveedor", "base_imponible",
  "porcentaje_iva", "cuota_iva", "iva_desglose", "recargo_equivalencia", "retencion", "otros_cargos",
  "cargos_base", "drive_url", "file_hash", "canal"];

const DIAS_MAX = 7;
const RESERVADAS = [3147, 3025];

export function origenDoc(mime, canal) {
  const m = String(mime || "").toLowerCase();
  if (m === "application/pdf") return "pdf";
  if (m.startsWith("image/")) return "foto";
  if (!m && String(canal || "").toLowerCase() === "email") return "pdf";
  return null;
}
export const normNif = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^ES/, "");
export const normNum = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^0+/, "");
const cent = (x) => (x == null || x === "" || !Number.isFinite(Number(x)) ? null : Math.round(Number(x) * 100));
const dia = (s) => Date.parse(String(s || "").slice(0, 10));

// Todas las líneas iguales: mismo número de líneas y los mismos importes (al céntimo), sin
// importar el orden. La descripción no se compara: la foto la lee peor que el importe.
export function lineasIguales(a = [], b = []) {
  if (a.length < 1 || a.length !== b.length) return false;
  const ia = a.map((l) => cent(l.importe)), ib = b.map((l) => cent(l.importe));
  if (ia.some((x) => x == null) || ib.some((x) => x == null)) return false;
  ia.sort((x, y) => x - y); ib.sort((x, y) => x - y);
  return ia.every((x, i) => x === ib[i]);
}

/** ¿Son la misma factura? Devuelve null si no son pareja, o {nivel, motivos}. */
export function compararFotoPdf(pdf, foto, { lineasPdf = [], lineasFoto = [] } = {}) {
  if (!pdf || !foto || Number(pdf.id) === Number(foto.id)) return null;
  const tipos = ["factura", "ticket"];
  if (!tipos.includes(pdf.tipo || "factura") || !tipos.includes(foto.tipo || "factura")) return null;
  if (pdf.local !== foto.local || (pdf.empresa || "") !== (foto.empresa || "")) return null;
  const n1 = normNif(pdf.nif), n2 = normNif(foto.nif);
  if (!n1 || n1 !== n2) return null;
  const t1 = cent(pdf.total), t2 = cent(foto.total);
  if (!t1 || t1 <= 0 || t1 !== t2) return null;
  const d1 = dia(pdf.fecha), d2 = dia(foto.fecha);
  if (!Number.isFinite(d1) || !Number.isFinite(d2)) return null;
  const dias = Math.round(Math.abs(d1 - d2) / 86400000);
  if (dias > DIAS_MAX) return null;
  const motivos = ["Mismo proveedor", "Mismo total al céntimo"];
  motivos.push(dias === 0 ? "Misma fecha" : `Fechas a ${dias} ${dias === 1 ? "día" : "días"}`);
  const mismoNumero = normNum(pdf.numero_factura) && normNum(pdf.numero_factura) === normNum(foto.numero_factura);
  const mismasLineas = lineasIguales(lineasPdf, lineasFoto);
  if (mismoNumero) motivos.push("Mismo número");
  else motivos.push(`Número distinto (PDF ${pdf.numero_factura || "sin número"} · foto ${foto.numero_factura || "sin número"})`);
  if (mismasLineas) motivos.push(`Las ${lineasPdf.length} líneas coinciden`);
  else if (lineasPdf.length && lineasFoto.length) motivos.push("Las líneas no coinciden del todo");
  return { nivel: mismoNumero || mismasLineas ? "segura" : "dudosa", motivos };
}

// Un pago apuntado por una persona (no el de la migración ni el automático por regla).
export const pagoManual = (f) => Number(f.pagado || 0) !== 0 && f.pago_origen !== "banco" &&
  f.pago_origen !== "migracion_historico" && !Number(f.pago_automatico);
const ocupada = (f) => !!(f.conciliada_banco || Number(f.n_albaranes) || f.factura_mensual_id || f.pago_origen === "banco");

/** Qué registro se conserva: 'pdf', 'foto' o null (las dos usadas: decide una persona). */
export function queConservar(pdf, foto) {
  const usoPdf = ocupada(pdf) || pagoManual(pdf), usoFoto = ocupada(foto) || pagoManual(foto);
  if (usoPdf && usoFoto) return { conservar: null, porque: "Las dos tienen pago o conciliación. Deshaz una en Bancos y vuelve a intentarlo." };
  if (usoFoto) return { conservar: "foto", porque: "Se mantiene el registro de la foto, que ya tiene pago o conciliación, con los datos y el documento del PDF." };
  return { conservar: "pdf", porque: "Se queda el PDF y la foto se aparta." };
}

// ── Base de datos ──────────────────────────────────────────────────────────────────────
const SELECT_FAC = `SELECT f.id,f.local,f.empresa,f.tipo,f.fecha,f.numero_factura,f.proveedor,f.nif,f.total,
  f.pagado,f.pago_origen,f.pago_automatico,f.factura_mensual_id,f.drive_url,f.creado_en,f.dup_estado,f.dup_de,
  EXISTS(SELECT 1 FROM banco_conciliaciones b WHERE b.factura_id=f.id) AS conciliada_banco,
  (SELECT count(*) FROM facturas a WHERE a.conciliado_con=f.id::text OR a.factura_mensual_id=f.id) AS n_albaranes,
  COALESCE((SELECT r.mime FROM facturas_recepciones r WHERE r.resultado->>'facturaId'=f.id::text ORDER BY r.id DESC LIMIT 1),
           (SELECT r.mime FROM facturas_recepciones r WHERE r.hash=f.file_hash ORDER BY r.id DESC LIMIT 1)) AS mime,
  f.canal
 FROM facturas f`;
const LIBRE = (a) => `COALESCE(${a}.dup_estado,'') NOT IN ('duda','duplicado','duplicada','informativa')
  AND ${a}.id <> ALL($1::int[]) AND COALESCE(${a}.tipo,'factura') IN ('factura','ticket')`;

/** Parejas foto+PDF pendientes. `desde` (YYYY-MM-DD) limita por fecha de factura. */
export async function buscarParejas(q, { desde = "2000-01-01", ids = null, locales = null } = {}) {
  const params = [RESERVADAS, desde];
  let extra = "";
  if (ids) { params.push(ids.map(Number)); extra += ` AND (p.id = ANY($${params.length}::int[]) OR o.id = ANY($${params.length}::int[]))`; }
  if (locales) { params.push(locales); extra += ` AND p.local = ANY($${params.length}::text[])`; }
  // Primero el cruce barato (mismo NIF, local, empresa y total); el origen y las líneas, después.
  const cruces = (await q(`SELECT p.id AS a, o.id AS b FROM facturas p JOIN facturas o ON o.id<>p.id
     AND o.local=p.local AND COALESCE(o.empresa,'')=COALESCE(p.empresa,'') AND o.total=p.total
     AND upper(regexp_replace(o.nif,'[^A-Za-z0-9]','','g'))=upper(regexp_replace(p.nif,'[^A-Za-z0-9]','','g'))
    WHERE ${LIBRE("p")} AND ${LIBRE("o")} AND p.total>0 AND NULLIF(trim(p.nif),'') IS NOT NULL
      AND p.fecha >= $2 AND p.id < o.id ${extra}
      AND p.fecha ~ '^\\d{4}-\\d{2}-\\d{2}' AND o.fecha ~ '^\\d{4}-\\d{2}-\\d{2}'
      AND abs(left(p.fecha,10)::date - left(o.fecha,10)::date) <= ${DIAS_MAX}
    LIMIT 400`, params)).rows;
  if (!cruces.length) return [];
  const todos = [...new Set(cruces.flatMap((c) => [Number(c.a), Number(c.b)]))];
  const filas = (await q(`${SELECT_FAC} WHERE f.id = ANY($1::int[])`, [todos])).rows;
  const porId = new Map(filas.map((f) => [Number(f.id), { ...f, origen: origenDoc(f.mime, f.canal) }]));
  const lineas = (await q(`SELECT factura_id, importe FROM factura_lineas WHERE factura_id = ANY($1::int[])`, [todos])).rows;
  const linPor = new Map();
  for (const l of lineas) { const k = Number(l.factura_id); if (!linPor.has(k)) linPor.set(k, []); linPor.get(k).push(l); }
  const distintas = new Set((await q(`SELECT pdf_id, foto_id FROM facturas_foto_pdf_distintas
     WHERE pdf_id = ANY($1::int[]) OR foto_id = ANY($1::int[])`, [todos])).rows.map((d) => `${d.pdf_id}|${d.foto_id}`));
  const out = [];
  for (const c of cruces) {
    const x = porId.get(Number(c.a)), y = porId.get(Number(c.b));
    if (!x || !y || x.origen === y.origen || !x.origen || !y.origen) continue;
    const pdf = x.origen === "pdf" ? x : y, foto = x.origen === "pdf" ? y : x;
    if (distintas.has(`${pdf.id}|${foto.id}`)) continue;
    const cmp = compararFotoPdf(pdf, foto, { lineasPdf: linPor.get(Number(pdf.id)) || [], lineasFoto: linPor.get(Number(foto.id)) || [] });
    if (!cmp) continue;
    // Una foto con dos PDF posibles (o al revés) no es «segura» para nadie.
    const clave = [pdf.id, foto.id];
    out.push({ pdf, foto, ...cmp, ...queConservar(pdf, foto), clave });
  }
  for (const p of out) {
    const rivales = out.filter((o) => o !== p && (o.pdf.id === p.pdf.id || o.foto.id === p.foto.id));
    if (rivales.length) { p.nivel = "dudosa"; p.motivos.push("Hay otra factura que también encaja"); }
  }
  return out.sort((a, b) => (a.nivel === "segura" ? 0 : 1) - (b.nivel === "segura" ? 0 : 1) || String(b.pdf.fecha).localeCompare(String(a.pdf.fecha)));
}

async function intercambiar(q, aId, bId) {
  const filas = (await q(`SELECT id, ${CAMPOS_DOCUMENTO.join(",")} FROM facturas WHERE id = ANY($1::int[])`, [[aId, bId]])).rows;
  const a = filas.find((x) => Number(x.id) === Number(aId)), b = filas.find((x) => Number(x.id) === Number(bId));
  if (!a || !b) throw Error("Falta una de las dos facturas.");
  // El hash es único: se suelta el de los dos antes de cruzarlos.
  await q(`UPDATE facturas SET file_hash=NULL WHERE id = ANY($1::int[])`, [[aId, bId]]);
  const set = CAMPOS_DOCUMENTO.map((c, i) => `${c}=$${i + 2}`).join(",");
  await q(`UPDATE facturas SET ${set}, sheet_synced=0 WHERE id=$1`, [aId, ...CAMPOS_DOCUMENTO.map((c) => b[c])]);
  await q(`UPDATE facturas SET ${set}, sheet_synced=0 WHERE id=$1`, [bId, ...CAMPOS_DOCUMENTO.map((c) => a[c])]);
  await q(`UPDATE factura_lineas SET factura_id = CASE WHEN factura_id=$1 THEN $2 ELSE $1 END WHERE factura_id IN ($1,$2)`, [aId, bId]);
}

/** Junta una pareja. Comprueba otra vez que siguen siendo pareja con los datos de ahora. */
export async function juntarPareja(q, { pdfId, fotoId, autor, origen = "manual", soloSegura = false, puedeAcceder = () => true }) {
  pdfId = Number(pdfId); fotoId = Number(fotoId);
  await q(`SELECT id FROM facturas WHERE id = ANY($1::int[]) ORDER BY id FOR UPDATE`, [[pdfId, fotoId]]);
  const [p] = (await buscarParejas(q, { ids: [pdfId, fotoId] })).filter((x) => Number(x.pdf.id) === pdfId && Number(x.foto.id) === fotoId);
  if (!p) throw Error("Estas dos ya no encajan como la misma factura. Actualiza la lista.");
  if (!puedeAcceder(p.pdf) || !puedeAcceder(p.foto)) throw Error("Sin acceso a este local.");
  if (soloSegura && p.nivel !== "segura") throw Error("No es segura: la decide una persona.");
  if (!p.conservar) throw Error(p.porque);
  const antes = (await q(`SELECT * FROM facturas WHERE id = ANY($1::int[])`, [[pdfId, fotoId]])).rows;
  const intercambio = p.conservar === "foto";
  const conservada = intercambio ? fotoId : pdfId, apartada = intercambio ? pdfId : fotoId;
  if (intercambio) await intercambiar(q, fotoId, pdfId);
  const ahora = new Date().toISOString();
  await q(`UPDATE facturas SET dup_estado='duplicado', dup_de=$1, dup_resuelto_por=$2, dup_resuelto_en=$3, sheet_synced=0 WHERE id=$4`,
    [conservada, autor, ahora, apartada]);
  const r = (await q(`INSERT INTO facturas_foto_pdf(pdf_id,foto_id,conservada_id,apartada_id,intercambio,nivel,motivos,antes,autor,origen)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
    [pdfId, fotoId, conservada, apartada, intercambio, p.nivel, JSON.stringify(p.motivos), JSON.stringify(antes), autor, origen])).rows[0];
  await q(`INSERT INTO config(key,value) VALUES ('facturas_anuales_reintentar',$1) ON CONFLICT(key) DO UPDATE SET value=excluded.value`, [ahora]);
  return { id: Number(r.id), conservada, apartada, intercambio, afectadas: antes };
}

export async function deshacerJuntado(q, { id, autor, puedeAcceder = () => true }) {
  const j = (await q(`SELECT * FROM facturas_foto_pdf WHERE id=$1 FOR UPDATE`, [id])).rows[0];
  if (!j) throw Error("No se encuentra.");
  if (j.deshecho_en) throw Error("Ya estaba deshecho.");
  const filas = (await q(`SELECT * FROM facturas WHERE id = ANY($1::int[]) ORDER BY id FOR UPDATE`, [[j.conservada_id, j.apartada_id]])).rows;
  if (filas.length !== 2) throw Error("Falta una de las dos facturas.");
  if (filas.some((f) => !puedeAcceder(f))) throw Error("Sin acceso a este local.");
  const apartada = filas.find((f) => Number(f.id) === Number(j.apartada_id));
  if (apartada.dup_estado !== "duplicado" || Number(apartada.dup_de) !== Number(j.conservada_id))
    throw Error("La factura apartada ha cambiado desde entonces. Revísala a mano.");
  const previa = (j.antes || []).find((f) => Number(f.id) === Number(j.apartada_id)) || {};
  if (j.intercambio) await intercambiar(q, j.foto_id, j.pdf_id);
  await q(`UPDATE facturas SET dup_estado=$1, dup_de=$2, dup_resuelto_por=$3, dup_resuelto_en=$4, sheet_synced=0 WHERE id=$5`,
    [previa.dup_estado ?? null, previa.dup_de ?? null, previa.dup_resuelto_por ?? null, previa.dup_resuelto_en ?? null, j.apartada_id]);
  await q(`UPDATE facturas_foto_pdf SET deshecho_en=now(), deshecho_por=$1 WHERE id=$2`, [autor, id]);
  // Que no se vuelva a juntar sola: si alguien la deshizo es que no eran la misma.
  await q(`INSERT INTO facturas_foto_pdf_distintas(pdf_id,foto_id,autor) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`, [j.pdf_id, j.foto_id, autor]);
  return { afectadas: filas };
}

export async function marcarDistintas(q, { pdfId, fotoId, autor }) {
  await q(`INSERT INTO facturas_foto_pdf_distintas(pdf_id,foto_id,autor) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`, [Number(pdfId), Number(fotoId), autor]);
}

/** Lo automático: solo seguras y solo de facturas que llegaron después de activarlo. */
export async function juntarSolas(transaccion, q) {
  const desde = (await q(`SELECT value FROM config WHERE key='foto_pdf_auto_desde'`)).rows[0]?.value;
  if (!desde) return [];
  const desdeMs = Date.parse(String(desde).slice(0, 19) + "Z");
  const creado = (f) => Date.parse(String(f.creado_en || "").replace(" ", "T").replace(/(\.\d+)?([+-]\d\d)$/, "$1$2:00"));
  const desdeFecha = new Date(desdeMs - 40 * 86400000).toISOString().slice(0, 10);
  const parejas = (await buscarParejas(q, { desde: desdeFecha }))
    .filter((p) => p.nivel === "segura" && p.conservar && creado(p.pdf) >= desdeMs && creado(p.foto) >= desdeMs);
  const hechas = [];
  for (const p of parejas) {
    try {
      hechas.push(await transaccion((tq) => juntarPareja(tq, { pdfId: p.pdf.id, fotoId: p.foto.id, autor: "Registro automático", origen: "automatico", soloSegura: true })));
    } catch (e) { /* ya no encaja o cambió: se queda en la lista */ }
  }
  return hechas;
}

export async function ultimasJuntadas(q, { locales = null, limite = 40 } = {}) {
  const r = (await q(`SELECT j.*, c.proveedor, c.total, c.numero_factura, c.fecha, c.local FROM facturas_foto_pdf j
     JOIN facturas c ON c.id=j.conservada_id ${locales ? "WHERE c.local = ANY($2::text[])" : ""}
     ORDER BY j.id DESC LIMIT $1`, locales ? [limite, locales] : [limite])).rows;
  return r.map(({ antes, ...x }) => x);
}
