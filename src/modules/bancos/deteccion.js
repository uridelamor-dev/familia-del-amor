import {centimos,fechaBanco,hash,leerCSV,normalizarExtracto} from './importacion.js';
import {detectarPeriodoExtracto} from './formatos.js';

const limpiar=s=>String(s||'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const cuentasBanco = {
 '0081':'Sabadell','2100':'CaixaBank','0049':'Santander','0182':'BBVA','0128':'Bankinter',
 '2038':'CaixaBank','0487':'Banco Mare Nostrum','2103':'Unicaja','2080':'Abanca','2095':'Kutxabank',
 '2085':'Ibercaja','3058':'Cajamar','0237':'Cajasur','0073':'Openbank','0130':'CaixaBank',
};
export const bancosAdmitidos=[...new Set(Object.values(cuentasBanco)),'Otro banco'];
const aliases = {
 fecha:/^(fecha(?: (?:de )?(?:operacion|operativa|contable|movimiento))?|f operativa|f operacion|data(?: operacio)?)$/,
 fecha_valor:/^(f valor|fecha valor|fecha de valor|data valor)$/,
 concepto:/^(concepto|concepte|descripcion|descripcio|movimiento|moviment|detalle|detall|observaciones)$/,
 importe:/^(importe(?: (?:eur|euros|operacion))?|cantidad|import)$/,
 cargo:/^(cargo(?: eur)?|debe|debit|carrec)$/,
 abono:/^(abono(?: eur)?|haber|credit|abonament)$/,
 saldo:/^saldo(?: (?:eur|euros|actual|contable))?$/,
 referencia:/^(referencia|ref|n documento|no documento|num documento|numero documento)$/,
 auxiliar:/^(oficina|divisa|moneda|mas datos)$/,
};
const clases=fila=>fila.map(x=>Object.keys(aliases).find(k=>aliases[k].test(limpiar(x))));
const total=fila=>/^(total(?:es)?|saldo final|saldo inicial|total movimientos|total operaciones)$/.test(limpiar(fila.find(Boolean)));
const parse=(fn,valor,formato)=>{try{return fn(valor,formato);}catch{return null;}};
const titularClave = s => limpiar(s).split(' ').filter(x=>!['s','l','u','sl','slu','sa','sau'].includes(x)).sort().join(' ');

export function detectarCuentaBanco(filas, cuentas, seleccion, bancosPorCodigo=cuentasBanco) {
 const cabecera=filas.map(f=>f.join(' ')).join('\n');
 let codigo=null,ultimos4=null;
 const iban=cabecera.match(/\bES\s*\d{2}(?:[\s.-]*\d){20}(?!\d)/i);
 const ccc=cabecera.match(/\b(?:CCC|CUENTA)\s*[:(]?\s*(\d{4}(?:[\s.-]*\d){16})(?!\d)/i);
 if(iban||ccc){
  const cuenta=(iban?iban[0].replace(/\D/g,'').slice(2):ccc[1].replace(/\D/g,''));
  codigo=cuenta.slice(0,4);ultimos4=cuenta.slice(-4);
 }
 const banco=bancosPorCodigo[codigo]||null;
 const titular=cabecera.match(/(?:^|\n)\s*(?:titular(?: de la cuenta)?|titularidad)\s*[:;]?\s*([^\n]+?)(?=\s+NIF\b|\s+DNI\b|$|\n)/i)?.[1]?.trim()||null;
 const mismaTitular=c=>!titular||titularClave(c.empresa)===titularClave(titular);
 const candidatas=ultimos4?cuentas.filter(c=>c.ultimos4===ultimos4&&(!banco||limpiar(c.banco)===limpiar(banco))):[];
 const manual=cuentas.find(c=>String(c.id)===String(seleccion));
 if(manual&&ultimos4&&(manual.ultimos4!==ultimos4||banco&&limpiar(manual.banco)!==limpiar(banco)))
  return {estado:'conflicto',banco,ultimos4,titular};
 const coinciden=candidatas.filter(mismaTitular);
 const cuenta=manual||(coinciden.length===1?coinciden[0]:null);
 if(titular&&(cuenta&&!mismaTitular(cuenta)||candidatas.length&&!coinciden.length))
  return {estado:'titular_distinto',banco,ultimos4,titular};
 return {estado:cuenta?'identificada':ultimos4&&!candidatas.length?'sin_alta':'elegir',cuenta:cuenta||null,banco,ultimos4,titular};
}

export function comprobarSaldos(movimientos) {
 if(!movimientos.length||movimientos.every(m=>m.saldo==null))return null;
 const asc=movimientos.every((m,i)=>m.saldo!=null&&(!i||movimientos[i-1].saldo+m.importe===m.saldo));
 const desc=movimientos.every((m,i)=>m.saldo!=null&&(!i||m.saldo+movimientos[i-1].importe===movimientos[i-1].saldo));
 if(!asc&&!desc)return {cuadra:false};
 const primero=asc?movimientos[0]:movimientos.at(-1), ultimo=asc?movimientos.at(-1):movimientos[0];
 return {cuadra:true,inicial:primero.saldo-primero.importe,final:ultimo.saldo};
}

function mapaColumnas(fila,muestra,separador,cabecera,fin) {
 const tipos=clases(fila), pos=k=>tipos.indexOf(k);
 const formatoFecha=['dmy','ymd'].sort((a,b)=>muestra.filter(f=>parse(fechaBanco,f[pos('fecha')],b)).length-
   muestra.filter(f=>parse(fechaBanco,f[pos('fecha')],a)).length)[0];
 const fecha=pos('fecha')>=0?pos('fecha'):fila.findIndex((_,i)=>muestra.every(f=>parse(fechaBanco,f[i],formatoFecha)));
 const valor=pos('fecha_valor');
 const indicesNumericos=['importe','cargo','abono','saldo'].map(pos).filter(i=>i>=0);
 const decimal=['.',','].toSorted((a,b)=>{
  const puntua=x=>muestra.reduce((n,f)=>n+indicesNumericos.reduce((s,i)=>s+(parse(centimos,f[i],x)!=null?1:0),0),0);
  return puntua(b)-puntua(a)||(a===','?-1:1);
 })[0];
 let concepto=pos('concepto');
 if(concepto<0){
  const texto=fila.map((_,i)=>({i,score:muestra.reduce((n,f)=>n+(String(f[i]||'').match(/[a-zá-ü]/gi)?.length||0),0)}))
   .filter(x=>!indicesNumericos.includes(x.i)&&![fecha,valor,pos('referencia')].includes(x.i)).sort((a,b)=>b.score-a.score);
  concepto=texto[0]?.score>0?texto[0].i:-1;
 }
 const columnas={fecha,fecha_valor:valor,concepto,importe:pos('importe'),cargo:pos('cargo'),abono:pos('abono'),
  saldo:pos('saldo'),referencia:pos('referencia'),separador,formatoFecha,decimal,cabecera,fin,conservarVacias:true};
 if(columnas.importe>=0){columnas.cargo=-1;columnas.abono=-1;}
 if(columnas.saldo<0){
  const candidatos=fila.map((_,i)=>i).filter(i=>![fecha,valor,concepto,columnas.importe,columnas.cargo,columnas.abono,columnas.referencia].includes(i));
  for(const i of candidatos){
   if(muestra.length<3||muestra.some(f=>parse(centimos,f[i],decimal)==null))continue;
   const movimientos=muestra.map(f=>({saldo:parse(centimos,f[i],decimal),
    importe:columnas.importe>=0?parse(centimos,f[columnas.importe],decimal):
     Math.abs(parse(centimos,f[columnas.abono],decimal)||0)-Math.abs(parse(centimos,f[columnas.cargo],decimal)||0)}));
   if(movimientos.every(m=>Number.isSafeInteger(m.importe))&&comprobarSaldos(movimientos)?.cuadra){columnas.saldo=i;break;}
  }
 }
 return columnas;
}

export function detectarExtracto(texto, {cuentas=[],cuentaId=null,formato='csv',plantillas=[]}={}) {
 const candidatos=[], alternativas=[];
 for(const separador of [';',',','\t']){
  let filas;
  try {filas=leerCSV(texto,separador,{conservarVacias:true});} catch {continue;}
  filas.slice(0,30).forEach((fila,cabecera)=>{
   const tipos=clases(fila), puntos=new Set(tipos.filter(Boolean)).size;
   if(fila.length>2&&fila.filter(Boolean).length>2)alternativas.push({filas,cabecera,puntos,separador});
   if(puntos>=2&&tipos.includes('fecha')&&(tipos.some(x=>['importe','cargo','abono'].includes(x))))
    candidatos.push({filas,cabecera,puntos,separador});
  });
 }
 const ordenar=(a,b)=>b.puntos-a.puntos||a.cabecera-b.cabecera;
 const encontrado=candidatos.sort(ordenar)[0];
 const mejor=encontrado||alternativas.sort(ordenar)[0];
 if(!mejor){
  const filas=leerCSV(texto,';',{conservarVacias:true});
  return {confianza:false,dudas:['Fila de títulos'],cuenta:detectarCuentaBanco(filas.slice(0,30),cuentas,cuentaId)};
 }
 const {filas,cabecera,separador}=mejor;
 const datos=filas.slice(cabecera+1);
 const corta=datos.findIndex(f=>!f.some(Boolean)||total(f));
 const fin=corta>=0?cabecera+1+corta:filas.length;
 const muestra=filas.slice(cabecera+1,Math.min(fin,cabecera+26));
 const cuenta=detectarCuentaBanco(filas.slice(0,encontrado?cabecera:30),cuentas,cuentaId);
 const huella=hash(JSON.stringify([formato,filas[cabecera].map(limpiar)]));
 const plantilla=plantillas.find(t=>t.banco===cuenta.cuenta?.banco&&t.formato===formato&&t.huella===huella);
 const detectado=mapaColumnas(filas[cabecera],muestra,separador,cabecera,fin);
 function probar(mapa){
  try{
   const r=normalizarExtracto(texto,mapa);
   const fechas=r.movimientos.map(m=>m.fecha).sort();
   const saldo=comprobarSaldos(r.movimientos);
   return {mapa,r,saldo,desde:fechas[0],hasta:fechas.at(-1)};
  }catch(error){return {mapa,r:{movimientos:[],errores:[{error:error.message}]},saldo:null};}
 }
 let prueba=plantilla?probar({...plantilla.mapa,cabecera,fin,separador,conservarVacias:true}):null;
 if(!prueba||prueba.r.errores.length||prueba.saldo?.cuadra===false)prueba=probar(detectado);
 const {mapa,r,saldo,desde,hasta}=prueba;
 const dudas=encontrado?[]:['Fila de títulos'];
 if(r.errores.length||!r.movimientos.length)dudas.push('Fechas, conceptos o importes');
 if(mapa.saldo>=0&&saldo?.cuadra!==true)dudas.push('Saldo');
 if(cuenta.estado!=='identificada')dudas.push('Cuenta o titular');
 const periodoDeclarado=detectarPeriodoExtracto(filas.slice(0,cabecera).map(f=>f.join(' ')).join('\n'));
 return {confianza:!dudas.length,dudas,filas:filas.slice(0,35),mapa,cuenta,huella,formato,desde,hasta,saldo,periodoDeclarado};
}
