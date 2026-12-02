import { leerCSV, centimos } from '../bancos/importacion.js';

const normalizar = s => String(s || '').normalize('NFD').replace(/\p{M}/gu,'').toUpperCase().replace(/[^A-Z0-9 ]/g,'').trim();

export function leerDetalleRemesaCSV(texto){
  if(typeof texto!=='string'||texto.length>2*1024*1024)throw Error('Selecciona un CSV de detalle de remesa.');
  const filas=leerCSV(texto.replace(/^\ufeff/,''),';');
  const cabecera=filas.shift()?.map(normalizar)||[];
  const dato=claves=>cabecera.findIndex(c=>claves.includes(c));
  const iImporte=dato(['IMPORTE','IMPORTE EUR','LIQUIDO']);
  const iNif=dato(['NIF','DNI','NIE']);
  const iNombre=dato(['NOMBRE','BENEFICIARIO','TITULAR']);
  const iIban=dato(['IBAN']);
  if(iImporte<0 || [iNif,iNombre,iIban].every(i=>i<0) || !filas.length || filas.length>1000)
    throw Error('El CSV necesita Importe y alguna columna de identificación: NIF, IBAN o Beneficiario.');
  return filas.map((fila,i)=>{
    const importe=centimos(fila[iImporte],',');
    const nif=normalizar(fila[iNif]).replaceAll(' ','');
    const nombre=normalizar(fila[iNombre]);
    const iban=normalizar(fila[iIban]).replaceAll(' ','');
    if(!Number.isSafeInteger(importe)||importe<=0||!nif&&!nombre&&!iban)
      throw Error('Revisa el importe y el beneficiario en la fila '+(i+2)+'.');
    return {nif,nombre,iban,importe};
  });
}
export function leerDetalleNorma3414(texto) {
  const registros=texto.replace(/^\ufeff/,'').split(/\r?\n/).filter(f=>f.length);
  const total=registros.at(-1)||'';
  if(registros.length<5||registros.length>2000||registros.some(r=>r.length!==600)||
     !registros[0].startsWith('01ORD1')||!registros[1].startsWith('02SCT2')||!total.startsWith('99ORD')||
     !registros.at(-2).startsWith('04SCT')||registros.slice(2,-2).some(r=>!/^03SCT3414500[2345]/.test(r)))
    throw Error('Se necesita un fichero Norma 34.14 SEPA plano de un solo bloque.');
  const filas=registros.filter(r=>r.startsWith('03SCT34145002')).map(r=>{
    const importe=r.slice(83,94);
    const iban=r.slice(49,83).trim();
    const nombre=normalizar(r.slice(106,176));
    if(r[48]!=='A'||!/^ES\d{22}$/.test(iban)||!/^\d{11}$/.test(importe)||Number(importe)<=0||!nombre)
      throw Error('Hay un beneficiario, importe o cuenta no válido en el fichero.');
    return {nombre,iban,importe:Number(importe),nif:''};
  });
  const suma=filas.reduce((s,f)=>s+f.importe,0);
  const pie=registros.at(-2);
  if(!filas.length||suma!==Number(total.slice(5,22))||suma!==Number(pie.slice(5,22))||
     filas.length!==Number(total.slice(22,30))||Number(total.slice(30,40))!==registros.length)
    throw Error('El total o el número de registros del fichero no cuadra.');
  return filas;
}

export function leerDetalleRemesaPDF(paginas) {
  const texto=paginas.join('\n');
  if(!/REMESA|RELACI[ÓO]N DE TRANSFERENCIAS/i.test(texto))throw Error('El PDF no se reconoce como detalle de remesa.');
  const filas=texto.split(/\r?\n/).flatMap(f=>{
    const campo=f.match(/\b(ES\s*\d{2}(?:\s*\d{4}){5})\b/i);
    if(!campo)return [];
    const importe=f.slice(campo.index+campo[0].length).trim().match(/^(?:[\s\u00a0]*)([\d.]+,\d{2})(?:\s*€)?$/u);
    const nombre=normalizar(f.slice(0,campo.index));
    if(!nombre||!importe)return [];
    return [{nombre,iban:campo[1].replace(/\s/g,'').toUpperCase(),nif:'',importe:centimos(importe[1])}];
  });
  if(!filas.length||filas.length>1000||filas.some(f=>!Number.isSafeInteger(f.importe)||f.importe<=0))
    throw Error('Este PDF no separa beneficiario, IBAN e importe en cada línea. Usa CSV, Excel o Norma 34.14.');
  return filas;
}

export function cotejarRemesa(filas, personas, cargo){
  const pagos=new Map(), detalle=[];
  const importe=filas.reduce((s,f)=>s+f.importe,0);
  for(const [i,f] of filas.entries()){
    // Un IBAN propuesto o cambiado no se usa. Si consta en el fichero tiene que coincidir con uno vigente.
    const identidades=personas.filter(p=>{
      if(f.iban && f.iban!==p.iban)return false;
      if(f.nif)return f.nif===p.nif;
      if(f.iban)return true;
      return f.nombre && f.nombre===normalizar(p.nombre);
    });
    const persona=identidades.length===1?identidades[0]:null;
    if(persona)pagos.set(persona.nif,(pagos.get(persona.nif)||0)+f.importe);
    detalle.push({fila:i+2,nif:persona?.nif??null,importe:f.importe});
  }
  const totalCuadra=importe===cargo;
  const porIdentificar=detalle.filter(d=>!d.nif).length;
  const diferencias=[...pagos].filter(([nif,valor])=>personas.find(p=>p.nif===nif)?.liquido!==valor).length;
  return {detalle,importe,diferencia:importe-cargo,porIdentificar,diferencias,
    estado:totalCuadra&&porIdentificar===0&&diferencias===0?'propuesta de remesa':'por revisar'};
}

export function cotejarObligacion({esperado,movimientos,tolerancia=0}){
  const cargos=movimientos.filter(m=>Number.isSafeInteger(m.importe)&&m.importe<0);
  if(esperado==null)return {estado:'falta desglose de nómina',esperado};
  if(!cargos.length)return {estado:esperado===0?'sin obligación':'falta justificante bancario',esperado};
  const importe=cargos.reduce((s,m)=>s-m.importe,0);
  const diferencia=importe-esperado;
  return {estado:Math.abs(diferencia)<=tolerancia?'cuadra como propuesta':'por revisar',esperado,importe,diferencia};
}

export function obligacionesNomina(grupo, grupos, movimientos){
  const lineas=grupo.resumen.flatMap(r=>r.trabajadores);
  const suma=(filas,campo)=>filas.reduce((s,f)=>s+f[campo],0);
  const inicio=Math.floor((Number(grupo.periodo.slice(5,7))-1)/3)*3+1;
  const ano=grupo.periodo.slice(0,4);
  const meses=[inicio,inicio+1,inicio+2].map(m=>ano+'-'+String(m).padStart(2,'0'));
  const trimestre=meses.map(periodo=>grupos.find(g=>g.fiscal===grupo.fiscal&&g.periodo===periodo));
  const lineasIrpf=trimestre.flatMap(g=>g?.resumen.flatMap(r=>r.trabajadores)||[]);
  const validoIrpf=lineasIrpf.length&&lineasIrpf.every(l=>Number.isSafeInteger(l.irpf));
  const todas=validoIrpf&&trimestre.every(g=>g?.resumen.length);
  const acumulado=validoIrpf?suma(lineasIrpf,'irpf'):null;
  const seg=lineas.length&&lineas.every(l=>Number.isSafeInteger(l.importeTC))?suma(lineas,'importeTC'):
    lineas.length&&lineas.every(l=>Number.isSafeInteger(l.seguridadSocial))&&!grupo.recibos.some(r=>r.it?.some(x=>x>0))
      ? suma(lineas,'seguridadSocial')+suma(lineas,'cuotas'):null;
  const cantidadEmbargos=lineas.length&&lineas.every(l=>Number.isSafeInteger(l.embargos))?suma(lineas,'embargos'):null;
  const mismaEmpresa=movimientos.filter(m=>m.empresa===grupo.empresa && m.revisado && !m.anulado);
  const mes=mismaEmpresa.filter(m=>m.clasificacion_periodo===grupo.periodo);
  const mismoTrimestre=mismaEmpresa.filter(m=>m.clasificacion_periodo===ano+'-T'+Math.ceil(inicio/3));
  return {
    tgss:cotejarObligacion({esperado:seg,movimientos:mes.filter(m=>m.categoria==='Seguridad Social'),tolerancia:2}),
    irpf:{...cotejarObligacion({esperado:todas?acumulado:null,
      movimientos:mismoTrimestre.filter(m=>String(m.clasificacion_modelo)==='111')}),
      acumulado,meses:meses.filter((_,i)=>trimestre[i]?.resumen.length),
      mes:lineas.length&&lineas.every(l=>Number.isSafeInteger(l.irpf))?suma(lineas,'irpf'):null},
    embargos:cotejarObligacion({esperado:cantidadEmbargos,
      movimientos:mes.filter(m=>m.categoria==='Embargos y multas'&&/JUZGADO|EMBARGO|JUTJAT/i.test(m.concepto))}),
  };
}
