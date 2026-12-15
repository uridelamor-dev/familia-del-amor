import {datosNomina} from '../bancos/clasificacion.js';
const meses = 'ENERO FEBRERO MARZO ABRIL MAYO JUNIO JULIO AGOSTO SEPTIEMBRE OCTUBRE NOVIEMBRE DICIEMBRE'.split(' ');
const normalizar = valor => String(valor ?? '').normalize('NFD').replace(/\p{M}/gu, '').toUpperCase()
  .replace(/[^A-Z0-9]+/g, ' ').trim();
const identidadNombre = valor => normalizar(valor).split(' ').sort().join(' ');
export const beneficiarioTransferencia = concepto =>
 normalizar(concepto).match(/^(?:TRANSFERENCIA|TRANSF) A (?:FAVOR DE )?(.+)$/)?.[1] || null;
export function destinoTitularGrupo(movimiento, titulares) {
 const beneficiario = beneficiarioTransferencia(movimiento.concepto);
 if (!beneficiario || Number(movimiento.importe) >= 0) return null;
 const candidatos = [...new Set(titulares)].filter(nombre => identidadNombre(nombre) !== identidadNombre(movimiento.empresa));
 if (beneficiario === 'DEL AMOR URIEL LA CAIXA' && normalizar(movimiento.empresa) === 'DEL AMOR URIEL SLU')
  return candidatos.find(nombre => normalizar(nombre) === 'URIEL DEL AMOR AYLLON') || null;
 return candidatos.find(nombre => identidadNombre(nombre) === identidadNombre(beneficiario)) || null;
}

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
export function identificarNominasIndividuales(grupos,movimientos){
 const propuestas=new Map(), pagos=new Map();
 for(const m of movimientos){
  const dato=datosNomina(m);
  if(!dato||Number(m.importe)>=0||m.anulado||m.traspaso_con||m.factura_id)continue;
  const clave=JSON.stringify([m.empresa,dato.periodo,dato.nombre]);
  if(!pagos.has(clave))pagos.set(clave,{empresa:m.empresa,...dato,movimientos:[]});
  pagos.get(clave).movimientos.push(m);
 }
 for(const pago of pagos.values()){
  const grupo=grupos.find(g=>g.empresa===pago.empresa&&g.periodo===pago.periodo);
  const nombre=normalizar(pago.nombre);
  const abreviado=/^[A-Z]{2,3}$/.test(nombre);
  const candidatos=(grupo?.recibos||[]).filter(r=>{
   const persona=normalizar(r.nombre);
   const palabras=persona.split(' ').filter(Boolean);
   return persona&&(identidadNombre(persona)===identidadNombre(nombre)||abreviado&&
    (palabras.some(p=>p.startsWith(nombre))||palabras.map(p=>p[0]).join('').startsWith(nombre)));
  });
  const total=pago.movimientos.reduce((n,m)=>n-Number(m.importe),0);
  const unicos=candidatos.filter(r=>Number.isSafeInteger(r.liquido)&&r.liquido===total);
  if(unicos.length===1&&unicos[0].local)
   for(const m of pago.movimientos)propuestas.set(String(m.id),{periodo:pago.periodo,local:unicos[0].local,nombre:unicos[0].nombre,cuadreExacto:true});
 }
 return propuestas;
}

export function identificarTransferenciasNomina(grupos,movimientos) {
  const normalizarMes=(fecha,anterior)=>{
    const [ano,mes]=fecha.split('-').map(Number);
    return new Date(Date.UTC(ano,mes-(anterior?2:1),1)).toISOString().slice(0,7);
  };
  const propuestas=new Map(), pagos=new Map();
  for(const m of movimientos){
    const beneficiario=beneficiarioTransferencia(m.concepto);
    if(!beneficiario||!/^\d{4}-\d{2}-\d{2}$/.test(m.fecha||'')||!Number.isSafeInteger(Number(m.importe))||
      Number(m.importe)>=0||m.anulado||m.factura_id||m.traspaso_con||
      (m.revisado&&m.categoria!=='Sueldos y nóminas'))continue;
    const periodo=/^\d{4}-\d{2}$/.test(m.clasificacion_periodo||'')?m.clasificacion_periodo:
      normalizarMes(m.fecha,Number(m.fecha.slice(8,10))<=7);
    const fichas=new Map();
    const candidatas=grupos.filter(g=>g.empresa===m.empresa&&g.periodo<=normalizarMes(m.fecha,false))
      .sort((a,b)=>a.periodo.localeCompare(b.periodo));
    for(const g of candidatas)for(const r of g.recibos)if(r.nif&&r.nombre)fichas.set(r.nif,r);
    const candidatasNombre=[...fichas.values()].filter(r=>identidadNombre(r.nombre)===identidadNombre(beneficiario));
    if(candidatasNombre.length!==1)continue;
    const ficha=candidatasNombre[0], grupo=candidatas.find(g=>g.periodo===periodo);
    const recibos=grupo?.recibos.filter(r=>r.nif===ficha.nif)||[];
    const esperado=recibos.length&&recibos.every(r=>Number.isSafeInteger(r.liquido))
      ?recibos.reduce((sum,r)=>sum+r.liquido,0):null;
    const clave=[m.empresa,periodo,ficha.nif].join('|');
    let acumulado=pagos.get(clave);
    if(!acumulado){
      acumulado={nif:ficha.nif,nombre:ficha.nombre,local:recibos[0]?.local||ficha.local||null,periodo,esperado,total:0,ids:[]};
      pagos.set(clave,acumulado);
    }
    acumulado.total-=Number(m.importe);
    acumulado.ids.push(String(m.id));
    propuestas.set(String(m.id),acumulado);
  }
  return new Map([...propuestas].map(([id,p])=>[id,{...p,diferencia:p.esperado==null?null:p.total-p.esperado}]));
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
    const transferencia = beneficiarioTransferencia(concepto);
    if (individual ? individual[1] !== meses[mes - 1] : !transferencia) continue;
    const identificador = individual?.[2] || transferencia;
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
    const identificados = alias ? [porNif.get(alias)].filter(Boolean) : [...porNif.values()].filter(r =>
      r.nombre.length > 4 && identidadNombre(r.nombre) === identidadNombre(identificador),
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
