import { LOCALES } from '../facturas/local-canonico.js';
import { localesDe } from './locales.js';
import { puedeAccederModulo } from './permisos.js';

// Proveedores y reglas de asignación forman un catálogo compartido del grupo.
// El rol Contabilidad lo administra aunque tenga Oficina como local principal.
// Se usa únicamente tras requireAuth, que sigue comprobando el módulo permitido;
// no altera el alcance de facturas individuales ni permisos de otros apartados.
export function contabilidadGlobal(user) {
  return Boolean(user && ['direccion', 'contabilidad'].includes(user.rol));
}

// Las fichas y los originales usan el mismo ámbito global que el listado de Compras.
export function puedeAccederComprasGrupo(user) {
  if (user?.rol !== "contabilidad" || !puedeAccederModulo("facturas", user)) return false;
  const locales = localesDe(user);
  return !locales.length || LOCALES.every(local => locales.includes(local));
}

// Quien decide en Contabilidad: Dirección y, por decisión de Uriel (23 dic 2026), quien lleva la
// contabilidad de TODO el grupo (Silvia). Reglas de local y de pago, aviso de precio, registro
// automático, albaranes históricos, cierre y reglas de Bancos, y reabrir un mes cerrado.
// Una cuenta de contabilidad con solo algunos locales sigue sin poder.
export function mandaEnContabilidad(user) {
  return user?.rol === 'direccion' || (puedeAccederComprasGrupo(user) && puedeAccederBancos(user));
}

// Silvia lleva la contabilidad bancaria del grupo y tiene todos los centros asignados.
export function puedeAccederBancos(user) {
  if (!user || !puedeAccederModulo('bancos', user)) return false;
  const locales = localesDe(user);
  return !locales.length || (user.rol === 'contabilidad' && user.username?.toLowerCase() === 'silvia'
    && LOCALES.every(local => locales.includes(local)));
}
