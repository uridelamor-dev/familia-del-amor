// El «ojo» de las contraseñas: un botón al lado de cada campo de contraseña para verla o
// esconderla mientras se escribe. Vale para el login, el cambio de contraseña y cualquier
// formulario que aparezca después (lo vigila). Sin dependencias.
(function () {
  const OJO = '<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>';
  const TACHADO = '<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M4 20L20 4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
  function poner(input) {
    if (input.dataset.ojo) return;
    input.dataset.ojo = "1";
    const caja = document.createElement("span");
    caja.style.cssText = "position:relative;display:block;width:100%";
    input.parentNode.insertBefore(caja, input);
    caja.appendChild(input);
    input.style.paddingRight = "46px";
    input.style.width = input.style.width || "100%";
    input.style.boxSizing = "border-box";
    const b = document.createElement("button");
    b.type = "button";
    b.setAttribute("aria-label", "Ver la contraseña");
    b.setAttribute("aria-pressed", "false");
    b.innerHTML = OJO;
    b.style.cssText = "position:absolute;right:4px;top:50%;transform:translateY(-50%);width:40px;height:40px;display:grid;place-items:center;border:0;background:none;color:inherit;opacity:.6;cursor:pointer;padding:0";
    b.addEventListener("click", () => {
      const ver = input.type === "password";
      input.type = ver ? "text" : "password";
      b.innerHTML = ver ? TACHADO : OJO;
      b.setAttribute("aria-pressed", String(ver));
      b.setAttribute("aria-label", ver ? "Esconder la contraseña" : "Ver la contraseña");
      input.focus();
    });
    caja.appendChild(b);
  }
  function repasar(raiz) { (raiz.querySelectorAll ? raiz : document).querySelectorAll('input[type="password"]:not([data-ojo])').forEach(poner); }
  function arrancar() {
    repasar(document);
    new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1) { if (n.matches?.('input[type="password"]')) poner(n); else repasar(n); } })
      .observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", arrancar); else arrancar();
})();
