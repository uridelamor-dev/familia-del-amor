// Saber quién es por su PIN (quiosco estilo Skello: Llegada/Salida y el PIN, sin lista de
// nombres). Dos piezas puras:
//
//  · `huellaBusqueda`: HMAC-SHA256 del PIN con una clave del servidor. Va en
//    `users.pin_busqueda` y se busca por igualdad. NO sustituye al bcrypt: tras encontrar a
//    alguien por aquí se comprueba igual su `pin_hash`, que sigue siendo la credencial.
//  · `elegirPorPin`: con los candidatos del centro, decide si el PIN es de una persona, de
//    varias (dos con el mismo PIN, de antes de exigir que sea único) o de nadie.
//
// Con un espacio de 10.000 PIN, el índice no protege el número frente a quien tenga la base
// (tampoco lo hacía el bcrypt de 4 cifras): protege frente a mirar la base de reojo.
import crypto from "node:crypto";

export function huellaBusqueda(pin, clave) {
  return crypto.createHmac("sha256", String(clave)).update("pin:" + String(pin)).digest("hex");
}

export async function elegirPorPin(pin, candidatos, { clave, comparar }) {
  const h = huellaBusqueda(pin, clave);
  const porIndice = candidatos.filter((c) => c.pin_busqueda === h);
  // Los que aún no tienen índice (PIN de antes, sin copia cifrada) se comprueban con bcrypt.
  const sinIndice = candidatos.filter((c) => !c.pin_busqueda && c.pin_hash);
  const encontrados = [];
  for (const c of porIndice) if (c.pin_hash && await comparar(pin, c.pin_hash)) encontrados.push({ ...c, rellenar: false });
  const res = await Promise.all(sinIndice.map(async (c) => (await comparar(pin, c.pin_hash)) ? c : null));
  for (const c of res) if (c) encontrados.push({ ...c, rellenar: true });
  return { huella: h, encontrados };
}
