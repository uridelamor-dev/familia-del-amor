import {claveProveedor} from './categorias.js';
import {normNif, esNifPropio} from './emisor.js';

export const TICKETS_MENSUALES_SCHEMA = `
 ALTER TABLE facturas ADD COLUMN IF NOT EXISTS factura_mensual_id INTEGER REFERENCES facturas(id) ON DELETE SET NULL;
 ALTER TABLE facturas ADD COLUMN IF NOT EXISTS ticket_mensual_pendiente BOOLEAN NOT NULL DEFAULT FALSE;
 CREATE INDEX IF NOT EXISTS facturas_tickets_mensuales ON facturas(factura_mensual_id) WHERE factura_mensual_id IS NOT NULL;
`;

export const proveedorAgrupaTickets = (f, datos) => datos?.factura_tickets_mensual === 'si'
 || ['A25445131','A46103834'].includes(normNif(f.nif))
 || /^(?:bon ?area|guissona|corporacio alimentaria guissona|mercadona)$/.test(claveProveedor(f.proveedor));

export const esMesTickets = mes => typeof mes === 'string' && /^20\d{2}-(0[1-9]|1[0-2])$/.test(mes);
const disponible = f => f && !f.reservada && !['duda','duplicado'].includes(f.dup_estado);
export const admiteTickets = f => disponible(f) && (f.tipo || 'factura') === 'factura';

export function ticketDeFactura(f, ticket, mes) {
 if (!admiteTickets(f) || !disponible(ticket) || ticket.tipo !== 'ticket' || !esMesTickets(mes)) return false;
 const nif = normNif(f.nif);
 const nifTicket = normNif(ticket.nif);
 const emisor = nif && nifTicket ? nif === nifTicket :
   Boolean(claveProveedor(f.proveedor)) && claveProveedor(f.proveedor) === claveProveedor(ticket.proveedor);
 return Boolean(emisor && !esNifPropio(nif) && !esNifPropio(nifTicket)
   && f.local && f.local === ticket.local && f.empresa && f.empresa === ticket.empresa
   && ticket.fecha?.slice(0,7) === mes && (!f.periodo_facturado || f.periodo_facturado === mes)
   && f.total != null && ticket.total != null && ticket.fecha <= f.fecha && Math.sign(Number(f.total)) === Math.sign(Number(ticket.total))
   && (!ticket.factura_mensual_id || ticket.factura_mensual_id === f.id));
}
