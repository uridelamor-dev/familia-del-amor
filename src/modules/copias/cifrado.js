// Una copia sale de aquí comprimida y cifrada: lleva nóminas, DNI y clientes, y va a un Drive que abre más gente.
//
//   FDACOPIA1\n · kid (12) · iv (12) · gzip cifrado con AES-256-GCM · sello (16)
//
// La clave sale de DATA_ENC_KEY (HKDF, con su propio nombre), para que solo haya que guardar una fuera de Replit.
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { createGunzip, createGzip } from "node:zlib";
import { Readable } from "node:stream";

export const MAGIA = Buffer.from("FDACOPIA1\n");
const CABECERA = MAGIA.length + 12 + 12, SELLO = 16;
export const claveCopia = (clave) => Buffer.from(hkdfSync("sha256", clave, "familia-del-amor", "copia-de-seguridad-v1", 32));

export async function* sellar(trozos, { clave, kid }) {
  const iv = randomBytes(12), cab = Buffer.concat([MAGIA, Buffer.from(kid.padEnd(12).slice(0, 12)), iv]);
  const c = createCipheriv("aes-256-gcm", claveCopia(clave), iv);
  c.setAAD(cab);
  yield cab;
  const origen = Readable.from(trozos, { objectMode: false }), gz = createGzip({ level: 6 });
  // `pipe` no pasa los errores: sin esto, un fallo de la base dejaría la copia esperando para siempre.
  origen.on("error", (e) => gz.destroy(e));
  origen.pipe(gz);
  for await (const b of gz) yield c.update(b);
  c.final();
  yield c.getAuthTag();
}

/** Lo contrario. Lanza si la clave no es esa o si al archivo le falta o le sobra un solo byte. */
export async function* abrir(trozos, { claves }) {
  let cola = Buffer.alloc(0), d = null;
  async function* claro() {
    for await (const b of trozos) {
      cola = Buffer.concat([cola, b]);
      if (!d) {
        if (cola.length < CABECERA) continue;
        const cab = cola.subarray(0, CABECERA);
        if (!cab.subarray(0, MAGIA.length).equals(MAGIA)) throw new Error("Este archivo no es una copia del panel.");
        const kid = cab.subarray(MAGIA.length, MAGIA.length + 12).toString().trim(), k = claves.find((x) => x.kid === kid);
        if (!k) throw new Error(`Esta copia se cerró con otra clave (kid ${kid}).`);
        d = createDecipheriv("aes-256-gcm", claveCopia(k.clave), cab.subarray(MAGIA.length + 12));
        d.setAAD(cab); cola = cola.subarray(CABECERA);
      }
      if (cola.length > SELLO) { const n = cola.length - SELLO; const parte = d.update(cola.subarray(0, n)); cola = Buffer.from(cola.subarray(n)); yield parte; }
    }
    if (!d || cola.length !== SELLO) throw new Error("La copia está incompleta.");
    d.setAuthTag(cola);
    try { d.final(); } catch { throw new Error("La copia está dañada: el sello no coincide."); }
  }
  const origen = Readable.from(claro(), { objectMode: false }), gz = createGunzip();
  origen.on("error", (e) => gz.destroy(e));
  origen.pipe(gz);
  yield* gz;
}
