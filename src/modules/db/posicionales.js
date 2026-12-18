// Convierte los marcadores `?` de una consulta en `$1, $2, …` (lo que entiende PostgreSQL).
//
// SOLO cuenta los `?` de la consulta de verdad. Se salta los que van dentro de:
//   · textos entre comillas simples ('…', con '' como comilla escapada, y E'…' con \')
//   · identificadores entre comillas dobles ("…")
//   · textos con dólar ($$…$$, $tag$…$tag$)
//   · comentarios (-- hasta fin de línea, /* … */)
//
// Antes se cambiaban todos, también el de una expresión regular como 'uds?' o el de un
// comentario: eso numeraba mal los parámetros (la consulta de paquetes de Productos fallaba
// siempre) o cambiaba el patrón sin avisar ('ous?' pasaba a 'ous$1' y nunca coincidía).
export function aPosicionales(sql) {
  let salida = "", n = 0, i = 0;
  const len = sql.length;
  while (i < len) {
    const c = sql[i], sig = sql[i + 1];
    // Comentario de línea
    if (c === "-" && sig === "-") {
      const fin = sql.indexOf("\n", i);
      const hasta = fin === -1 ? len : fin;
      salida += sql.slice(i, hasta); i = hasta; continue;
    }
    // Comentario de bloque (PostgreSQL los anida)
    if (c === "/" && sig === "*") {
      let prof = 0, j = i;
      while (j < len) {
        if (sql[j] === "/" && sql[j + 1] === "*") { prof++; j += 2; continue; }
        if (sql[j] === "*" && sql[j + 1] === "/") { prof--; j += 2; if (prof === 0) break; continue; }
        j++;
      }
      salida += sql.slice(i, j); i = j; continue;
    }
    // Texto entre comillas simples, con E'…' admitiendo barra invertida
    if (c === "'") {
      const conBarra = i > 0 && /[eE]/.test(sql[i - 1]) && !/[A-Za-z0-9_]/.test(sql[i - 2] || "");
      let j = i + 1;
      while (j < len) {
        if (conBarra && sql[j] === "\\") { j += 2; continue; }
        if (sql[j] === "'") { if (sql[j + 1] === "'") { j += 2; continue; } j++; break; }
        j++;
      }
      salida += sql.slice(i, j); i = j; continue;
    }
    // Identificador entre comillas dobles
    if (c === '"') {
      let j = i + 1;
      while (j < len) {
        if (sql[j] === '"') { if (sql[j + 1] === '"') { j += 2; continue; } j++; break; }
        j++;
      }
      salida += sql.slice(i, j); i = j; continue;
    }
    // Texto con dólar: $$…$$ o $etiqueta$…$etiqueta$ (no $1, que es un parámetro)
    if (c === "$") {
      const m = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(sql.slice(i));
      if (m) {
        const marca = m[0];
        const fin = sql.indexOf(marca, i + marca.length);
        const hasta = fin === -1 ? len : fin + marca.length;
        salida += sql.slice(i, hasta); i = hasta; continue;
      }
    }
    if (c === "?") { salida += "$" + (++n); i++; continue; }
    salida += c; i++;
  }
  return salida;
}
