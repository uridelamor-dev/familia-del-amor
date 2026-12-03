export const FACTURAS_PENDIENTES_SCHEMA=`
CREATE TABLE IF NOT EXISTS banco_facturas_pendientes (
 movimiento_id BIGINT PRIMARY KEY REFERENCES banco_movimientos(id),
 proveedor TEXT NOT NULL, tipo TEXT NOT NULL, periodo TEXT NOT NULL, local TEXT,
 estado TEXT NOT NULL CHECK(estado IN ('pendiente','reclamada','recibida','retirada')),
 actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS banco_facturas_pendientes_periodo ON banco_facturas_pendientes(periodo)
 WHERE estado IN ('pendiente','reclamada');
`;

export const tiposFacturaPendiente=['Electricidad','Gas','Agua','Telefonía e internet','Alquiler','Seguro','Otro gasto'];
export function tipoFacturaPendiente(proveedor) {
  return ({'Factor Energía':'Electricidad','A. Adrià Gas':'Gas','Yoigo':'Telefonía e internet'})[proveedor]||'';
}
