// La tablet de fichar como app instalable («Añadir a pantalla de inicio»).
//
// El manifiesto es DISTINTO PARA CADA TABLET: su `start_url` lleva el token del dispositivo,
// que es lo que dice de qué local es. Con un manifiesto fijo, la app instalada se abriría sin
// token y no sabría dónde está. Por eso lo sirve el servidor y no un archivo de `public/`.
//
// `display: standalone`: a pantalla completa y sin barra de direcciones, pero sin bloquear la
// tablet — en la misma tablet hay Spotify y otras cosas (decisión de dirección, dic 2026).

/** Nombre corto del local para el icono: «La Tapeta - Blanes» → «Blanes». */
export function nombreCortoLocal(local) {
  const s = String(local || "").trim();
  const corto = s.replace(/^la\s+tapeta\s*[-–·]\s*/i, "").trim();
  return corto || s || "Local";
}

export function manifiestoKiosco({ token, local }) {
  const lugar = nombreCortoLocal(local);
  const t = encodeURIComponent(String(token || ""));
  return {
    name: `Fichar · ${lugar}`,
    short_name: `Fichar ${lugar}`.slice(0, 24),
    description: `Fichaje del personal de ${String(local || "").trim() || lugar}`,
    // Un id propio por tablet: si en el mismo aparato se instalaran dos locales, son dos apps.
    id: `/fichar.html?t=${t}`,
    start_url: `/fichar.html?t=${t}`,
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#101c17",
    theme_color: "#2c4a3e",
    lang: "es",
    icons: [
      { src: "/assets/fichar/icono-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/assets/fichar/icono-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/assets/fichar/icono-512-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
