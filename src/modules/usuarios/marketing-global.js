import { LOCALES } from "../facturas/local-canonico.js";
import { localesDe } from "./locales.js";

// Quien manda en Marketing: Dirección y, por decisión de Uriel (24 dic 2026: «debe poder gestionarlo
// entero y en todos los locales»), quien lleva el marketing de TODO el grupo (Laura). Una cuenta de
// marketing con solo algunos locales hace el día a día, pero no lo que afecta a todos.
//
// Siguen siendo solo de Dirección, porque no son marketing: las claves de los TPV (Sistema → Ágora),
// los certificados de Apple y Google, la cuenta bancaria de la Tienda y repartir permisos.
export function mandaEnMarketing(user) {
  if (user?.rol === "direccion") return true;
  if (user?.rol !== "marketing") return false;
  const locales = localesDe(user);
  return !locales.length || LOCALES.every((l) => locales.includes(l));
}
