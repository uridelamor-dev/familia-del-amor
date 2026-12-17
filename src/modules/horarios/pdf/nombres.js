// En el cuadrante se usa el nombre de pila («Ana»), igual que en la pantalla de Horarios. Si
// dos personas del equipo se llaman igual, se añade la inicial del apellido («Maria P.»).
// Espejo de `nombre()` en public/panel/horarios-cuadrante.js: el PDF y la pantalla dicen lo mismo.
const completo = (w) => String(w?.nombre || w?.username || "—").trim();
const pila = (t) => String(t || "").trim().split(/\s+/)[0] || "—";

export function nombresCortos(equipo = []) {
  return equipo.map((w) => {
    const n = completo(w), p = pila(n);
    const iguales = equipo.filter((x) => pila(completo(x)).toLowerCase() === p.toLowerCase());
    if (iguales.length < 2) return { ...w, nombre: p };
    const resto = n.split(/\s+/).slice(1).find((x) => /^[\p{L}]/u.test(x) && x.length > 2);
    return { ...w, nombre: resto ? `${p} ${resto[0].toUpperCase()}.` : n };
  });
}
