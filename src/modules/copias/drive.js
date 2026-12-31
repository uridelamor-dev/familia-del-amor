// Subir a Drive un archivo del que todavía no se sabe el tamaño, sin tenerlo entero en memoria ni en disco.
import { createHash } from "node:crypto";
const API = "https://www.googleapis.com/drive/v3", TROZO = 8 * 1024 * 1024;
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

export function crearDrive({ token, fetch: pedir = fetch, pausa = 2000 }) {
  const cab = async (x = {}) => ({ Authorization: `Bearer ${await token()}`, ...x });
  const json = async (r) => { if (!r.ok) throw new Error(`Drive ha contestado ${r.status}`); return r.json(); };
  return {
    async cuota() { return (await json(await pedir(`${API}/about?fields=storageQuota(limit,usage)`, { headers: await cab(), signal: AbortSignal.timeout(30000) }))).storageQuota || {}; },
    async carpeta(nombre, actual) {
      if (actual) { const r = await pedir(`${API}/files/${actual}?fields=id,trashed`, { headers: await cab(), signal: AbortSignal.timeout(30000) }); if (r.ok) { const j = await r.json(); if (!j.trashed) return actual; } else if (r.status !== 404) throw new Error(`Drive ha contestado ${r.status}`); }
      return (await json(await pedir(`${API}/files?fields=id`, { method: "POST", headers: await cab({ "Content-Type": "application/json" }), body: JSON.stringify({ name: nombre, mimeType: "application/vnd.google-apps.folder" }), signal: AbortSignal.timeout(30000) }))).id;
    },
    async subir(trozos, { nombre, carpeta }) {
      const ini = await pedir("https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,size,md5Checksum", { method: "POST", headers: await cab({ "Content-Type": "application/json; charset=UTF-8", "X-Upload-Content-Type": "application/octet-stream" }), body: JSON.stringify({ name: nombre, parents: [carpeta] }), signal: AbortSignal.timeout(30000) });
      const url = ini.headers.get("location"); if (!ini.ok || !url) throw new Error(`Drive no ha dejado empezar la subida (${ini.status})`);
      const md5 = createHash("md5"); let hecho = 0, fin = null;
      const mandar = async (b, ultimo) => {
        const desde = hecho, total = ultimo ? desde + b.length : "*"; let va = 0;
        for (let i = 0; ; i++) {
          try {
            const parte = b.subarray(va), rango = parte.length ? `bytes ${desde + va}-${desde + b.length - 1}/${total}` : `bytes */${total}`;
            const r = await pedir(url, { method: "PUT", headers: { "Content-Range": rango }, body: parte, signal: AbortSignal.timeout(180000) });
            if (r.status === 200 || r.status === 201) { fin = await r.json(); break; }
            if (r.status === 308) { const v = Number(/-(\d+)$/.exec(r.headers.get("range") || "")?.[1] ?? -1) + 1 - desde; if (v >= b.length && !ultimo) break; if (v > va) { va = v; i = 0; continue; } }
            else if (r.status < 500 && r.status !== 429 && r.status !== 408) throw Object.assign(new Error(`Drive ha cortado la subida (${r.status})`), { definitivo: true });
            throw new Error(`Drive ha contestado ${r.status}`);
          } catch (e) {
            if (e.definitivo || i >= 5) throw e;
            await espera(pausa * 2 ** i);
            // Tras un corte se pregunta hasta dónde llegó: repetir a ciegas podría descuadrar el archivo.
            const p = await pedir(url, { method: "PUT", headers: { "Content-Range": "bytes */*" }, signal: AbortSignal.timeout(30000) }).catch(() => null);
            if (p?.status === 200 || p?.status === 201) { fin = await p.json(); break; }
            if (p?.status === 308) { va = Math.max(0, Number(/-(\d+)$/.exec(p.headers.get("range") || "")?.[1] ?? -1) + 1 - desde); if (va >= b.length && !ultimo) break; }
          }
        }
        hecho += b.length;
      };
      let cola = [], n = 0;
      for await (const t of trozos) {
        md5.update(t); cola.push(t); n += t.length;
        if (n > TROZO) { const b = Buffer.concat(cola), k = Math.floor((b.length - 1) / TROZO) * TROZO; for (let i = 0; i < k; i += TROZO) await mandar(b.subarray(i, i + TROZO), false); cola = [Buffer.from(b.subarray(k))]; n = b.length - k; }
      }
      await mandar(Buffer.concat(cola), true);
      if (!fin?.id) throw new Error("Drive no ha confirmado el archivo");
      const huella = md5.digest("hex");
      if (fin.md5Checksum !== huella || Number(fin.size) !== hecho) { await this.borrar(fin.id).catch(() => {}); throw new Error("Lo que hay en Drive no es lo que se ha mandado"); }
      return { id: fin.id, bytes: hecho, md5: huella };
    },
    async bajar(id) { const r = await pedir(`${API}/files/${id}?alt=media`, { headers: await cab(), signal: AbortSignal.timeout(30 * 60000) }); if (!r.ok) throw new Error(`Drive ha contestado ${r.status}`); return r.body; },
    async borrar(id) { const r = await pedir(`${API}/files/${id}`, { method: "DELETE", headers: await cab(), signal: AbortSignal.timeout(30000) }); if (!r.ok && r.status !== 404) throw new Error(`Drive ha contestado ${r.status}`); },
  };
}
