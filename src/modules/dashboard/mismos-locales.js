// Dos periodos se comparan con LOS MISMOS locales. Si a uno le falta Tribeca (su TPV no
// contesta: le cambia la IP), restar los totales daría una bajada que no existe; y no enseñar nada
// dejaba el comparador sin diferencia por un solo local. Se quita de los dos lados y se dice.
import { variacion } from './periodos.js';

const centimos = (n) => Math.round((Number(n) || 0) * 100);
const completo = (f) => !!f && f.disponible !== false && !f.parcial;

/** → { actual, anterior, diferencia, variacion, sin:[locales] } o null si no queda ninguno en común. */
export function compararMismosLocales(actual, anterior) {
  const a = new Map((actual?.porLocal || []).map((f) => [f.local, f]));
  const b = new Map((anterior?.porLocal || []).map((f) => [f.local, f]));
  const todos = [...new Set([...a.keys(), ...b.keys()])];
  const comunes = todos.filter((l) => completo(a.get(l)) && completo(b.get(l)));
  if (!comunes.length) return null;
  const suma = (m) => comunes.reduce((s, l) => s + centimos(m.get(l).total), 0);
  const x = suma(a), y = suma(b);
  return {
    actual: x / 100, anterior: y / 100, diferencia: (x - y) / 100, variacion: variacion(x, y),
    sin: todos.filter((l) => !comunes.includes(l)),
  };
}
