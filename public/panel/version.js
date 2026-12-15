(() => {
  const revisionCargada = () => document.querySelector('meta[name="panel-revision"]')?.content.trim().toLowerCase();
  const aviso = document.getElementById('panel-update');
  if (!revisionCargada() || !aviso) return;
  let revisando = false;
  async function comprobar() {
    if (revisando || document.visibilityState === 'hidden') return;
    revisando = true;
    try {
      const r = await fetch('/api/panel/version?t=' + Date.now(), {cache:'no-store'});
      if (!r.ok) return;
      const actual = String((await r.json()).revision || '').trim().toLowerCase();
      aviso.hidden = !/^[a-f0-9]{12}$/.test(actual) || actual === revisionCargada();
    } catch {
      // Si falla la red, volvemos a consultar al recuperar el foco.
    } finally { revisando = false; }
  }
  aviso.querySelector('button').onclick = () => {
    const url = new URL(location.href);
    url.searchParams.set('actualizar', String(Date.now()));
    location.replace(url.href);
  };
  window.addEventListener('focus', comprobar);
  window.addEventListener('pageshow', comprobar);
  document.addEventListener('visibilitychange', comprobar);
  setInterval(comprobar, 60000);
  comprobar();
})();
