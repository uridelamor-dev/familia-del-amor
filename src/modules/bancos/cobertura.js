import { fechaBanco } from "./importacion.js";

export const INICIO_HISTORIAL = "2026-11-01";
const moverDia = (fecha, n) => new Date(Date.parse(fecha + "T00:00:00Z") + n * 86400000).toISOString().slice(0,10);

export function validarPeriodoExtracto(desde, hasta) {
  if (!/^20\d{2}-\d{2}-\d{2}$/.test(desde || "") || !/^20\d{2}-\d{2}-\d{2}$/.test(hasta || ""))
    throw Error("Indica la fecha de inicio y fin del extracto.");
  if (fechaBanco(desde,"ymd") > fechaBanco(hasta,"ymd"))
    throw Error("El inicio del extracto debe ser anterior o igual al fin.");
  return { desde, hasta };
}

export function coberturaExtractos(periodos, desde, hasta, { desdeHistorial = INICIO_HISTORIAL } = {}) {
  if (hasta < desde) return [];
  const cubiertos = [];
  for (const p of periodos.filter(p => p.desde && p.hasta && p.desde <= hasta && p.hasta >= desde)
    .toSorted((a,b) => a.desde.localeCompare(b.desde))) {
    const inicio = p.desde < desde ? desde : p.desde, fin = p.hasta > hasta ? hasta : p.hasta;
    const previo = cubiertos.at(-1);
    if (previo && inicio <= moverDia(previo.hasta,1)) {
      if (fin > previo.hasta) previo.hasta = fin;
    } else cubiertos.push({ desde:inicio, hasta:fin, cubierto:true });
  }
  const resultado = [];
  let cursor = desde < desdeHistorial ? desdeHistorial : desde;
  for (const periodo of cubiertos) {
    if (cursor < periodo.desde) resultado.push({desde:cursor,hasta:moverDia(periodo.desde,-1),cubierto:false});
    resultado.push(periodo);
    const siguiente=moverDia(periodo.hasta,1);
    if (siguiente>cursor) cursor=siguiente;
  }
  if (cursor <= hasta) resultado.push({desde:cursor,hasta,cubierto:false});
  return resultado;
}

export function finMesExtracto(mes) {
  const [y,m] = mes.split("-").map(Number);
  return new Date(Date.UTC(y,m,0)).toISOString().slice(0,10);
}

export async function alertasCoberturaBancaria(dbAll, mes, hoy, empresas, {acumular=false}={}) {
  const hasta = [finMesExtracto(mes),hoy].sort()[0];
  const desde = acumular ? INICIO_HISTORIAL : mes+"-01";
  const cuentas = await dbAll(`SELECT c.id,c.nombre,c.ultimos4,i.periodo_inicio::text AS desde,i.periodo_fin::text AS hasta
    FROM banco_cuentas c LEFT JOIN banco_importaciones i ON i.cuenta_id=c.id AND i.estado='confirmada'
    AND i.periodo_inicio<=?::date AND i.periodo_fin>=?::date
    ${empresas.length?"WHERE c.empresa=ANY(?)":""} ORDER BY c.nombre,c.id`, [hasta,desde,...(empresas.length?[empresas]:[])]);
  const porCuenta = new Map();
  for (const fila of cuentas) {
    if (!porCuenta.has(fila.id)) porCuenta.set(fila.id,{cuentaId:fila.id,cuenta:fila.nombre,ultimos4:fila.ultimos4,periodos:[]});
    porCuenta.get(fila.id).periodos.push(fila);
  }
  return [...porCuenta.values()].flatMap(({cuentaId,cuenta,ultimos4,periodos}) => coberturaExtractos(periodos,desde,hasta)
    .filter(p=>!p.cubierto).map(({desde,hasta})=>({cuentaId,cuenta,ultimos4,desde,hasta})));
}
