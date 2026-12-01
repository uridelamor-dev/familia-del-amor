import { vencimientoManualValido } from './vencimiento.js';

export const PAGOS_FASE1_SCHEMA = `
ALTER TABLE facturas ADD COLUMN IF NOT EXISTS pago_medio TEXT;
ALTER TABLE facturas ADD COLUMN IF NOT EXISTS pago_justificante TEXT;
ALTER TABLE facturas ADD COLUMN IF NOT EXISTS pago_registrado_por TEXT;
ALTER TABLE facturas ADD COLUMN IF NOT EXISTS pago_revision TEXT;
ALTER TABLE facturas ADD COLUMN IF NOT EXISTS pago_nota TEXT;
ALTER TABLE facturas ADD COLUMN IF NOT EXISTS albaran_pago_directo BOOLEAN NOT NULL DEFAULT FALSE;
`;

const medios = new Set(['banco', 'tarjeta', 'efectivo']);

export function datosPagoManual(body, hoy) {
  const medio = body.medio;
  const justificante = typeof body.justificante === 'string' ? body.justificante.trim() : '';
  const fecha = body.fecha;
  if (!medios.has(medio) || !fecha || !vencimientoManualValido(fecha) || fecha > hoy ||
      !justificante || justificante.length > 300) {
    throw new Error('Indica el medio, una fecha de pago válida y la referencia del justificante.');
  }
  return { medio, fecha, justificante };
}

export function documentoDePago(f) {
  if (f.dup_estado === 'duda' || f.reservada) return false;
  return f.tipo === 'factura' || (f.tipo === 'albaran' && f.albaran_pago_directo === true && !f.conciliado_con);
}

export function cargoPrevisible(f, condiciones) {
  if (condiciones?.modo==='efectivo' || !documentoDePago(f) || f.pago_revision || Number(f.pagado) || !(Number(f.total) > 0)) return false;
  // Al contado con vencimiento particular distinto conserva su condición individual.
  const contado = condiciones?.modo === 'dias' && condiciones.dias != null && Number(condiciones.dias) === 0;
  return !contado || Boolean(f.vencimiento && f.fecha && f.vencimiento !== f.fecha);
}
