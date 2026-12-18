// «POR PAGAR»: UNA SOLA DEFINICIÓN (auditoría final de contabilidad, 18 dic 2026, F-P1).
//
// Había tres cifras distintas para lo mismo: Compras no contaba las domiciliadas, el panel de
// inicio sí (y además los tickets agrupados en su mensual), y la previsión ponía las
// domiciliadas como «vencidas». Ahora las tres pantallas leen estas mismas condiciones:
//
// - POR PAGAR = facturas y tickets sueltos sin pagar, que NO se cobran solos por banco, que no
//   están en duda ni repetidos. Los abonos (importe negativo) restan.
// - DOMICILIADAS = lo mismo pero con cargo automático: no hay que hacer nada salvo comprobar que
//   el banco lo ha cobrado. Se enseñan aparte, nunca como vencidas.
//
// Son fragmentos SQL sin alias de tabla: se usan en consultas `FROM facturas` directas.

export const DOCUMENTO_CON_PAGO_PREVISTO =
  "COALESCE(tipo,'factura') IN ('factura','ticket') AND factura_mensual_id IS NULL AND NOT COALESCE(ticket_mensual_pendiente,FALSE)";
const SIN_DUDAS = "COALESCE(dup_estado,'') NOT IN ('duda','duplicado')";

export const POR_PAGAR_SQL =
  `${DOCUMENTO_CON_PAGO_PREVISTO} AND ${SIN_DUDAS} AND COALESCE(pagado,0) = 0 AND COALESCE(pago_automatico,0) = 0`;
export const DOMICILIADA_PENDIENTE_SQL =
  `${DOCUMENTO_CON_PAGO_PREVISTO} AND ${SIN_DUDAS} AND COALESCE(pagado,0) = 0 AND COALESCE(pago_automatico,0) = 1`;

/** Céntimos exactos: la cifra que se enseña no se redondea al euro (1.331,50 no es 1.332). */
export const importe2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
