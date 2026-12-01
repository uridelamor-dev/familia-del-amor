(() => {
  const revision = document.querySelector('meta[name="panel-revision"]')?.content;
  const aviso = document.getElementById('panel-update');
  if (!revision || !aviso) return;
  let revisando = false;
  async function comprobar() {
    if (revisando || !aviso.hidden || document.visibilityState === 'hidden') return;
    revisando = true;
    try {
      const r = await fetch('/api/panel/version?t=' + Date.now(), {cache:'no-store'});
      if (!r.ok) return;
      const actual = (await r.json()).revision;
      if (actual && actual !== revision) aviso.hidden = false;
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
