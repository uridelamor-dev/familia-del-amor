// Abre una copia de seguridad y escribe el .sql.
//   DATA_ENC_KEY=… node scripts/abrir-copia.mjs "Panel 2027-01-02 04-00.copia" > copia.sql
//   createdb recuperada && psql -v ON_ERROR_STOP=1 -1 -q -d recuperada -f copia.sql
// No escribe en ninguna base: cargarla es el segundo paso, a mano y en una base VACÍA.
import { createReadStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import { cargarLlavero } from "../src/modules/seguridad/clave-datos.js";
import { abrir } from "../src/modules/copias/cifrado.js";
const ll = cargarLlavero({ env: process.env });
if (!process.argv[2] || !ll.actual) { console.error(ll.actual ? "Falta el archivo de la copia." : "Falta DATA_ENC_KEY, la clave con la que se cerró."); process.exit(1); }
try { await pipeline(abrir(createReadStream(process.argv[2]), { claves: [ll.actual, ll.anterior].filter(Boolean) }), process.stdout); }
catch (e) { console.error(e.message); process.exit(1); }
