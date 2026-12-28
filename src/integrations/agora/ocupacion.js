import { normHost } from './registry.js';
import { horaAgora, primeraHora } from '../../modules/reservas/mesas.js';

const nombre = value => typeof value === 'string' ? value.trim() : '';
const centimos = value => {
  if ((typeof value !== 'number' && typeof value !== 'string') || String(value).trim() === '') return null;
  const numero = Math.round(Number(value) * 100);
  return Number.isSafeInteger(numero) ? numero : null;
};

function saldo(ticket) {
  const total = centimos(ticket.Totals?.GrossAmount);
  if (total === null || !Array.isArray(ticket.Payments)) return null;
  let pendiente = total;
  for (const pago of ticket.Payments) {
    if (pago?.Canceled === true || pago?.Cancelled === true) continue;
    const importe = centimos(pago?.Amount);
    // En la exportación documentada los prepagos reducen el saldo con Amount negativo.
    // Un importe positivo en un ticket abierto necesita contraste con el TPV.
    if (importe === null || importe > 0 || (total < 0 && importe !== 0)) return null;
    pendiente += importe;
  }
  // Una rectificación abierta sin pagos reduce el importe por cobrar.
  return total < 0 ? total : Math.max(0, pendiente);
}

function tipoUbicacion(centro, ubicacion) {
  const area = nombre(centro?.Name);
  if (centro?.StartTakeOutOrder || /delivery|llevar|takeaway/i.test(area)) return 'otras';
  if (/\bbarra\b/i.test(area) || /^barra\b/i.test(ubicacion)) return 'barra';
  if (ubicacion && (/\b(mesas?|sala|sal[oó]n|terraza|comedor)\b/i.test(area) || /^\d+$/.test(ubicacion))) return 'mesas';
  return 'otras';
}

/** Una mesa abierta desde hace tanto suele ser una cuenta que nadie ha cerrado (Uriel, 28 dic 2026). */
export const HORAS_OLVIDADA = 3;

export function resumirOcupacion(respuesta, maestro, ahora = Date.now()) {
  const reloj = Date.parse(horaAgora(new Date(ahora).toISOString()) + ':00Z');
  const origen = Array.isArray(respuesta) ? respuesta : respuesta?.Tickets;
  if (!Array.isArray(origen) || origen.some(t => !t || typeof t !== 'object' || Array.isArray(t))) return null;
  const centros = new Map(
    (Array.isArray(maestro?.SaleCenters) ? maestro.SaleCenters : [])
      .filter(c => c && !c.DeletionDate && c.Id != null)
      .map(c => [String(c.Id), c])
  );
  const ubicaciones = new Map();
  for (const [id, centro] of centros) {
    if (centro.StartTakeOutOrder) continue;
    for (const lugar of (Array.isArray(centro.SaleLocations) ? centro.SaleLocations : [])) {
      const ubicacion = nombre(lugar?.Name);
      if (ubicacion) ubicaciones.set(JSON.stringify([id, ubicacion]), tipoUbicacion(centro, ubicacion));
    }
  }
  const vistos = new Set();
  const ocupadas = new Map();
  const centrosActivos = new Map();
  const tickets = [];
  for (const t of origen) {
    if (t.Canceled === true || t.Cancelled === true || t.CancellationDate ||
       ['cancelled', 'canceled', 'voided'].includes(nombre(t.Status).toLowerCase())) continue;
    const uuid = nombre(t.GlobalId);
    if (uuid && vistos.has(uuid)) continue;
    if (uuid) vistos.add(uuid);
    const id = t.SaleCenter?.Id == null ? '' : String(t.SaleCenter.Id);
    const ubicacion = nombre(t.SaleCenter?.Location);
    const centro = centros.get(id) || t.SaleCenter;
    const clave = JSON.stringify([id, ubicacion]);
    const zona = ubicaciones.get(clave) ?? tipoUbicacion(centro, ubicacion);
    // «Cancelaciones superv» (Girona) es un cajón del TPV, no una mesa: su dinero cuenta, el sitio no.
    const cuentaUbicacion = id && ubicacion && !/cancelaci/i.test(ubicacion) && !centro?.StartTakeOutOrder
      && (!centros.has(id) || ubicaciones.has(clave));
    if (cuentaUbicacion) ocupadas.set(clave, zona);
    const nombreCentro = nombre(centro?.Name);
    const caja = centrosActivos.get(id) || { nombre:nombreCentro, ubicaciones:new Set(), tickets:[] };
    const ticket = { centro:nombreCentro, ubicacion:ubicaciones.has(clave) ? ubicacion : '',
      zona, pendienteCentimos:saldo(t) };
    const abierta = primeraHora(t), minutos = abierta ? Math.floor((reloj - Date.parse(abierta + ':00Z')) / 60000) : 0;
    if (minutos >= HORAS_OLVIDADA * 60) ticket.minutos = minutos;
    if (cuentaUbicacion) caja.ubicaciones.add(clave);
    caja.tickets.push(ticket);
    centrosActivos.set(id,caja);
    tickets.push(ticket);
  }
  const cuenta = (filas, zona) => [...filas.values()].filter(value => value === zona).length;
  const zonas = Object.fromEntries(['mesas', 'barra', 'otras'].map(zona => [zona, {
    ocupadas: cuenta(ocupadas, zona), total: ubicaciones.size ? cuenta(ubicaciones, zona) : null,
  }]));
  const saldos = filas => {
    const verificados = filas.filter(t => t.pendienteCentimos !== null);
    const ticketsSinSaldo = filas.length - verificados.length;
    const subtotal = verificados.reduce((importe, t) => importe + t.pendienteCentimos, 0);
    return {
      pendienteCentimos: ticketsSinSaldo ? null : subtotal,
      saldoVerificadoCentimos: verificados.length ? subtotal : null,
      ticketsSinSaldo,
    };
  };
  const porCentro = [...centrosActivos.values()].map(c=>({
    nombre:c.nombre, ocupadas:c.ubicaciones.size, ...saldos(c.tickets),
  }));
  return {
    ocupadas: ocupadas.size, capacidad: ubicaciones.size && [...ocupadas.keys()].every(k => ubicaciones.has(k)) ? ubicaciones.size : null,
    zonas, tickets, porCentro, ...saldos(tickets),
  };
}

export function crearLecturaOcupacion({ fetchFn = fetch, ahora = Date.now } = {}) {
  const cache = new Map();
  async function leer(cfg, base) {
    const opciones = () => ({
      headers: { 'Api-Token': cfg.token, Accept: 'application/json' },
      redirect: 'error', signal: AbortSignal.timeout(5000),
    });
    const json = async ruta => {
      const res = await fetchFn(base + ruta, opciones());
      if (!res.ok) throw Object.assign(new Error('Ágora no disponible'), { status:res.status });
      return res.json();
    };
    const entrada = cache.get(cfg.local);
    const anterior = entrada?.base === base && entrada.token === cfg.token ? entrada : null;
    const ts = ahora();
    if (anterior && ts - anterior.ts < 30000) return anterior.lectura;
    const actual = { base, token:cfg.token, ts, ultimaLectura:anterior?.ultimaLectura ?? null };
    const noDisponible = motivo => ({ disponible:false, motivo, ultimaLectura:actual.ultimaLectura });
    actual.lectura = Promise.all([
      json('/api/export/tickets/'),
      json('/api/export-master/?filter=SaleCenters').catch(() => null),
    ]).then(([tickets, maestro]) => {
      const datos = resumirOcupacion(tickets, maestro, ahora());
      if (!datos) return noDisponible('respuesta_invalida');
      actual.ultimaLectura = new Date(ahora()).toISOString();
      return { ...datos, disponible:true, actualizado:actual.ultimaLectura };
    }).catch(error => noDisponible([401,403].includes(error.status) ? 'token_rechazado' : 'tpv_sin_respuesta'));
    cache.set(cfg.local, actual);
    return actual.lectura;
  }
  return async (locales, configs) => {
    const porConfig = new Map(configs.map(cfg=>[cfg.local,{cfg,base:normHost(cfg.host)}]));
    const hosts = new Map();
    for (const {base} of porConfig.values()) hosts.set(base, (hosts.get(base) || 0) + 1);
    const porLocal = await Promise.all(locales.map(async local => {
      const {cfg,base} = porConfig.get(local) || {};
      // El listado de tickets no ofrece filtro por establecimiento de ACMS.
      const motivo = !base ? 'sin_configurar' : !cfg.token ? 'sin_token'
        : cfg.localId || hosts.get(base)>1 ? 'tpv_compartido' : null;
      if (motivo) {
        cache.delete(local);
        return {local,disponible:false,motivo};
      }
      return {local,...await leer(cfg,base)};
    }));
    const ocupacion = porLocal.filter(l => l.disponible);
    const saldos = ocupacion.filter(l => l.pendienteCentimos != null);
    return {
      porLocal, cobertura: { ocupacion: ocupacion.length, saldo: saldos.length, total: locales.length },
      actualizado: ocupacion.map(l => l.actualizado).sort()[0] ?? null,
      ocupadas: ocupacion.length ? ocupacion.reduce((sum, l) => sum + l.ocupadas, 0) : null,
      pendienteCentimos: saldos.length ? saldos.reduce((sum, l) => sum + l.pendienteCentimos, 0) : null,
    };
  };
}
