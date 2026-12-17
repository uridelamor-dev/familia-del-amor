// La página del panel no se desplaza nunca: el que se desplaza es su contenido. Pero en iPad
// Safari (100vh más alto que lo visible, un foco, un scrollIntoView…) a veces la página entera
// se queda subida unos píxeles y, como el body es overflow:hidden, no hay forma de bajarla:
// la barra de arriba queda cortada. Si eso pasa y no se está escribiendo, se devuelve a su sitio.
(() => {
  const escribiendo = () => { const a = document.activeElement; return !!a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || !!a?.isContentEditable; };
  const recolocar = () => {
    if (escribiendo()) return;
    if (window.scrollY || window.scrollX) window.scrollTo(0, 0);
    const se = document.scrollingElement || document.documentElement;
    if (se.scrollTop) se.scrollTop = 0;
    if (document.body.scrollTop) document.body.scrollTop = 0;
  };
  window.addEventListener("scroll", () => requestAnimationFrame(recolocar), { passive: true });
  document.addEventListener("focusout", () => setTimeout(recolocar, 120));
  window.visualViewport?.addEventListener("resize", () => setTimeout(recolocar, 120));
  window.addEventListener("orientationchange", () => setTimeout(recolocar, 300));
})();
