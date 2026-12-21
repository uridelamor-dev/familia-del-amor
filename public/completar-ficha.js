(() => {
 // El token va en el # (no viaja en ninguna petición ni queda en registros) y se quita de la barra.
 const token = location.hash.slice(1); history.replaceState(null, '', location.pathname);
 const estado = document.querySelector('#estado'), form = document.querySelector('#form'), caja = document.querySelector('#campos');
 const h1 = document.querySelector('h1'), intro = document.querySelector('.bienvenida>p');
 async function api(ruta, body = {}) {
  const r = await fetch('/api/completar-ficha/' + ruta, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.ok) throw Error(j.error || 'No se pudo completar. Inténtalo de nuevo.');
  return j;
 }
 function pintar(campos, tallas) {
  caja.replaceChildren();
  for (const c of campos) {
   const d = document.createElement('div'); d.className = 'campo';
   const l = document.createElement('label'); l.htmlFor = 'c_' + c.k; l.textContent = c.label;
   let el;
   if (c.tipo === 'talla') {
    el = document.createElement('select');
    el.append(new Option('Elige tu talla', ''), ...tallas.map((t) => new Option(t, t)));
   } else {
    el = document.createElement('input'); el.type = c.tipo === 'date' ? 'date' : c.tipo === 'email' ? 'email' : 'text';
    if (c.k === 'iban' || c.k === 'dni') { el.autocapitalize = 'characters'; el.spellcheck = false; }
    if (c.k === 'codigo_postal') el.inputMode = 'numeric';
    if (c.k === 'email') el.autocomplete = 'email';
   }
   el.id = 'c_' + c.k; el.name = c.k;
   d.append(l, el);
   if (c.ayuda) { const p = document.createElement('p'); p.className = 'ayuda'; p.textContent = c.ayuda; d.append(p); }
   caja.append(d);
  }
 }
 let tallas = [];
 const terminar = (mensaje) => { form.hidden = true; estado.className = 'estado exito'; estado.textContent = mensaje; h1.textContent = '¡Gracias!'; intro.textContent = 'Ya puedes cerrar esta página.'; };
 api('ver').then((j) => {
  tallas = j.tallas || [];
  if (j.nombre) h1.textContent = `${j.nombre}, completa tu ficha.`;
  if (!j.campos.length) return terminar('Tu ficha ya está completa. No hace falta nada más.');
  pintar(j.campos, tallas);
  estado.textContent = 'Rellena lo que puedas. Si algo no lo tienes ahora, déjalo en blanco y vuelve luego con este mismo enlace.';
  form.hidden = false;
 }).catch((e) => { estado.className = 'estado error'; estado.textContent = e.message; h1.textContent = 'No podemos abrir este enlace.'; intro.textContent = ''; });
 form.onsubmit = async (e) => {
  e.preventDefault();
  const datos = {}; for (const el of form.querySelectorAll('input,select')) if (el.value.trim()) datos[el.name] = el.value.trim();
  if (!Object.keys(datos).length) { estado.className = 'estado error'; estado.textContent = 'No has rellenado nada todavía.'; return; }
  const b = form.querySelector('button'); b.disabled = true;
  try {
   const j = await api('guardar', datos);
   if (!j.quedan.length) return terminar(j.mensaje);
   const r = await api('ver'); pintar(r.campos, tallas);
   estado.className = 'estado exito'; estado.textContent = j.mensaje;
  } catch (err) { estado.className = 'estado error'; estado.textContent = err.message; }
  finally { b.disabled = false; window.scrollTo({ top: 0, behavior: 'smooth' }); }
 };
})();
