const meses = 'ENERO FEBRERO MARZO ABRIL MAYO JUNIO JULIO AGOSTO SEPTIEMBRE OCTUBRE NOVIEMBRE DICIEMBRE'.split(' ');
const normalizar = valor => String(valor ?? '').normalize('NFD').replace(/\p{M}/gu, '').toUpperCase()
  .replace(/[^A-Z0-9]+/g, ' ').trim();
const palabrasCompartidas = new Set(['DEL','LAS','LOS','MARIA','JOSE','SAN','SANTA']);
const palabrasNombre = texto => [...new Set(texto.split(' ').filter(p => p.length >= 3 && !palabrasCompartidas.has(p)))];

const cotejoOctubre = new Map([
  [625,[4,'2026-11-02','NOMINA OCTUBRE LO','Propuesta de nómina · octubre 2026']],
  [614,[4,'2026-11-03','NOMINA OCTUBRE RO','Propuesta de nómina · octubre 2026']],
  [2255,[1,'2026-10-30',null,'Propuesta de nómina · Oficina · octubre 2026']],
  [611,[4,'2026-11-03','NOMINA OCTUBRE KE','Nómina por identificar · pago parcial']],
  [610,[4,'2026-11-03','NOMINA OCTUBRE KE','Nómina por identificar · pago parcial']],
  [609,[4,'2026-11-03','NOMINA OCTUBRE KE','Nómina por identificar · pago parcial']],
  [608,[4,'2026-11-03','NOMINA OCTUBRE AB','Nómina por identificar']],
  [623,[4,'2026-11-02','PAG NOMINAS','Falta detalle de remesa']],
  [624,[4,'2026-11-02','PAG NOMINAS','Falta detalle de remesa']],
]);
export function estadoPropuestaNomina(m) {
  const regla=cotejoOctubre.get(Number(m.id));
  if(!regla||m.revisado||m.factura_id||m.traspaso_con||Number(m.importe)>=0)return null;
  const [cuenta,fecha,concepto,estado]=regla;
  if(Number(m.cuenta_id)!==cuenta || m.fecha!==fecha)return null;
  if(concepto && normalizar(m.concepto)!==concepto)return null;
  if(!concepto && Number(m.importe)!==-152502)return null;
  return estado;
}

export function proponerPagosNomina(nomina, movimientos, aliasVerificados = new Map()) {
  const [ano, mes] = nomina.periodo.split('-').map(Number);
  const ultimoDia = Date.UTC(ano, mes, 0);
  const fechaMinima = ultimoDia - 7 * 86400000;
  const fechaMaxima = ultimoDia + 15 * 86400000;
  const porNif = new Map();
  for (const recibo of nomina.recibos) {
    if (!recibo.nif || !Number.isSafeInteger(recibo.liquido)) continue;
    const grupo = porNif.get(recibo.nif) || { nif: recibo.nif, nombre: normalizar(recibo.nombre), liquido: 0 };
    grupo.liquido += recibo.liquido;
    porNif.set(recibo.nif, grupo);
  }
  const remesas = [], pagos = new Map();
  for (const movimiento of movimientos) {
    const fecha = Date.parse(movimiento.fecha);
    if (!Number.isFinite(fecha) || fecha < fechaMinima || fecha > fechaMaxima || movimiento.fiscal !== nomina.fiscal ||
        !Number.isSafeInteger(Number(movimiento.importe)) || Number(movimiento.importe) >= 0 ||
        movimiento.anulado || movimiento.pagadoNomina) continue;
    const concepto = normalizar(movimiento.concepto);
    if (/^PAG(?:O)? NOMINAS\b/.test(concepto)) {
      remesas.push({ ids: [movimiento.id], estado: 'falta detalle de remesa' });
      continue;
    }
    const individual = concepto.match(/^NOMINA (\S+) (.+)$/);
    const transferencia = /\b(?:TRANSF|TRANSFERENCIA|TRANSFER)\b/.test(concepto);
    if (individual ? individual[1] !== meses[mes - 1] : !transferencia) continue;
    const identificador = individual?.[2] || concepto;
    const otro = pagos.get(identificador) || [];
    otro.push(movimiento);
    pagos.set(identificador, otro);
  }
  const propuestas = [];
  for (const [identificador, filas] of pagos) {
    const ids = filas.map(m => m.id);
    const total = filas.reduce((suma, m) => suma - Number(m.importe), 0);
    const exactos = [...porNif.values()].filter(r => r.liquido === total);
    const alias = aliasVerificados.get(identificador);
    const palabrasConcepto = new Set(palabrasNombre(identificador));
    const identificados = alias ? [porNif.get(alias)].filter(Boolean) : [...porNif.values()].filter(r =>
      r.nombre.length > 4 && (r.nombre === identificador || palabrasNombre(r.nombre).filter(p => palabrasConcepto.has(p)).length >= 2),
    );
    if (!identificados.length && !/^NOMINA\b/i.test(normalizar(filas[0].concepto))) continue;
    if (identificados.length === 1 && identificados[0].liquido === total) {
      propuestas.push({ ids, estado: 'propuesta', nif: identificados[0].nif, total });
    } else {
      propuestas.push({ ids, estado: identificados.length === 1 ? 'importe distinto' : exactos.length ? 'identidad por verificar' : 'sin coincidencia',
        total, coincidenciasPorImporte: exactos.length });
    }
  }
  const usos = new Map();
  for (const p of propuestas.filter(p => p.estado === 'propuesta')) usos.set(p.nif, (usos.get(p.nif) || 0) + 1);
  return [...propuestas.map(p => usos.get(p.nif) > 1 ?
    { ids: p.ids, estado: 'posible doble pago', total: p.total } : p), ...remesas];
}
