import {createHash} from 'node:crypto';
import {fechaCercaDelCargo} from './clasificacion.js';
export const hash=v=>createHash('sha256').update(v).digest('hex');
export const categorias=['Por revisar','Pago a proveedor','Cobro de tarjeta','Ingreso','Comisión bancaria','Impuestos','Nóminas','Transferencia entre cuentas','Otros'];
export function leerCSV(texto,separador=';',{conservarVacias=false}={}) {
 if(typeof texto!=='string'||Buffer.byteLength(texto)>2000000)throw Error('El CSV debe ocupar como máximo 2 MB.');
 if(![';',',','\t'].includes(separador))throw Error('Separador no válido.');
 texto=texto.replace(/^\uFEFF/,'');const filas=[];let fila=[],valor='',entre=false;
 for(let i=0;i<texto.length;i++){
  const c=texto[i];
  if(c==='"'){if(entre&&texto[i+1]==='"'){valor+='"';i++;}else if(entre||valor==='')entre=!entre;else throw Error('Comillas no válidas en el CSV.');}
  else if(!entre&&(c===separador||c==='\n'||c==='\r')){
   fila.push(valor.trim());valor='';if(c!==separador){if(conservarVacias||fila.some(Boolean))filas.push(fila);fila=[];if(c==='\r'&&texto[i+1]==='\n')i++;}
  }else valor+=c;
 }
 if(entre)throw Error('El CSV tiene comillas sin cerrar.');
 fila.push(valor.trim());if(fila.some(Boolean))filas.push(fila);
 if(filas.length>10002)throw Error('Máximo 10.000 movimientos por archivo.');return filas;
}
export function centimos(valor,decimal=',') {
 let s=String(valor??'').trim().replace(/[€\s\u00a0]/g,'');if(!s)return null;
 if(/^\(.*\)$/.test(s))s='-'+s.slice(1,-1);
 const re=decimal===','?/^[+-]?(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/:/^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/;
 if(!re.test(s))throw Error('Importe no válido: '+String(valor).slice(0,30));
 s=s.replaceAll(decimal===','?'.':',','').replace(decimal,'.');
 const n=Math.round(Number(s)*100);if(!Number.isSafeInteger(n)||Math.abs(n)>1e12)throw Error('Importe fuera de rango.');return n;
}
export function fechaBanco(valor,formato='dmy') {
 const s=String(valor||'').trim();let y,m,d;
 if(formato==='ymd'){const v=/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(s);if(v)[,y,m,d]=v;}
 else {const v=/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(s);if(v)[,d,m,y]=v;}
 const iso=`${y}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
 if(!y||+y<2000||+y>2100||!Number.isFinite(Date.parse(iso))||new Date(iso).toISOString().slice(0,10)!==iso)throw Error('Fecha no válida: '+s.slice(0,30));return iso;
}
const conceptoExtracto = concepto => concepto.normalize('NFKC').replace(/\s+/g,' ').toUpperCase();
const claveMovimiento = m => JSON.stringify([m.fecha,conceptoExtracto(m.concepto),Number(m.importe)]);

export function huellasYaImportadas(movimientos, existentes) {
 const porHuella=new Map(existentes.map(m=>[m.huella,m]));
 const porDatos=new Map(), usados=new Set(), repetidas=new Set();
 for(const m of existentes){
  const k=claveMovimiento(m);
  if(!porDatos.has(k))porDatos.set(k,[]);
  porDatos.get(k).push(m);
 }
 for(const m of movimientos){
  const anterior=porHuella.get(m.huella);
  if(anterior){usados.add(anterior.huella);repetidas.add(m.huella);}
 }
 for(const m of movimientos){
  if(repetidas.has(m.huella))continue;
  const anterior=porDatos.get(claveMovimiento(m))?.find(x=>!usados.has(x.huella)&&(
   (m.saldo!=null&&x.saldo!=null&&m.saldo===Number(x.saldo))||
   (m.referencia&&m.referencia===x.referencia)
  ));
  if(anterior){usados.add(anterior.huella);repetidas.add(m.huella);}
 }
 return repetidas;
}

export function normalizarExtracto(texto,mapa) {
 const filas=leerCSV(texto,mapa.separador,{conservarVacias:mapa.conservarVacias===true}),cab=Number(mapa.cabecera??0);
 if(!Number.isInteger(cab)||cab<0||cab>30||!filas[cab])throw Error('Selecciona la fila de cabeceras.');
 const headers=filas[cab],idx=k=>Number.isInteger(mapa[k])&&mapa[k]>=0&&mapa[k]<headers.length?mapa[k]:null;
 if(idx('fecha')===null||idx('concepto')===null||(idx('importe')===null&&(idx('cargo')===null||idx('abono')===null)))throw Error('Selecciona fecha, concepto e importe (o cargo y abono).');
 const ocurrencias=new Map(),movimientos=[],errores=[];
 const fin=Number.isInteger(mapa.fin)&&mapa.fin>cab&&mapa.fin<=filas.length?mapa.fin:filas.length;
 for(let n=cab+1;n<fin;n++){
  try{
   const f=filas[n];if(f.length!==headers.length)throw Error('El número de columnas no coincide con la cabecera.');
   const get=k=>idx(k)===null?'':f[idx(k)];
   const fecha=fechaBanco(get('fecha'),mapa.formatoFecha),concepto=get('concepto').trim();
   if(!concepto||concepto.length>2000)throw Error('Falta el concepto o supera 2.000 caracteres.');
   let importe;
   if(idx('importe')!==null)importe=centimos(get('importe'),mapa.decimal);
   else {const cargo=centimos(get('cargo'),mapa.decimal)||0,abono=centimos(get('abono'),mapa.decimal)||0;if(cargo&&abono)throw Error('Hay cargo y abono en la misma fila.');importe=Math.abs(abono)-Math.abs(cargo);}
   if(importe===null||importe===0)throw Error('Importe vacío o cero: revisa la fila.');
   const saldo=centimos(get('saldo'),mapa.decimal),referencia=get('referencia').trim();
   const fecha_valor=get('fecha_valor')?fechaBanco(get('fecha_valor'),mapa.formatoFecha):null;
   const base=hash(JSON.stringify([fecha,conceptoExtracto(concepto),importe,saldo,referencia]));
   const ocurrencia=(ocurrencias.get(base)||0)+1;ocurrencias.set(base,ocurrencia);
   movimientos.push({fecha,...(fecha_valor?{fecha_valor}:{}),concepto,importe,saldo,referencia,huella:hash(base+':'+ocurrencia),fila:n+1});
  }catch(e){errores.push({fila:n+1,error:e.message});}
 }
 if(!movimientos.length&&!errores.length)throw Error('No hay movimientos después de las cabeceras.');
 return {movimientos,errores,repetidos:[...ocurrencias.values()].filter(n=>n>1).reduce((a,b)=>a+b,0)};
}
const norm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]/g,'');
// Igual que PAGO_SIN_JUSTIFICAR en servicio.js: pagada «de oficio» no es pagada con prueba.
export const pagoSinJustificar = f => !Number(f.pagado) || f.pago_origen==='migracion_historico' || Number(f.pago_automatico)===1;
const duplicadoPendiente = f => f.dup_de && !['distinta','informativa'].includes(f.dup_estado);
export function propuestas(m, facturas, {incluirPagadas=false}={}) {
 if(Number(m.importe)>=0)return [];
 return facturas.filter(f=>f.empresa===m.empresa&&f.tipo!=='albaran'&&!['duda','duplicado'].includes(f.dup_estado)&&!f.reservada&&!duplicadoPendiente(f)&&f.pago_origen!=='banco'&&f.pago_medio!=='efectivo'&&(incluirPagadas||pagoSinJustificar(f))&&fechaCercaDelCargo(m,f)&&
  (f.tipo!=='ticket'||Math.abs(Date.parse(m.fecha)-Date.parse(f.fecha))<=3*86400000)&&Math.round(Number(f.total)*100)===-Number(m.importe))
 .map(f=>{const texto=norm(m.concepto),numero=norm(f.numero_factura);
 const referencia=numero.length>=4&&texto.includes(numero),proveedor=proveedorEnConcepto(m,f);
 return {...f,motivo:referencia?'Coinciden importe y número de factura':proveedor?'Coinciden importe y proveedor':'Solo coincide el importe',puntuacion:referencia?3:proveedor?2:1};})
 .sort((a,b)=>b.puntuacion-a.puntuacion).slice(0,10);
}

export const normalizarBusqueda = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();

export function grupoElegido(m, facturas, {incluirPagadas=false}={}) {
 if(Number(m.importe)>=0 || facturas.length<2) return false;
 const proveedores=new Set(facturas.map(claveProveedor));
 return proveedores.size===1 && !proveedores.has('') && facturas.every(f=>
  f.empresa===m.empresa && f.tipo==='factura' && Number(f.total)>0 &&
  !['duda','duplicado'].includes(f.dup_estado) && !f.reservada && !duplicadoPendiente(f) &&
  f.pago_origen!=='banco' && f.pago_medio!=='efectivo' && (incluirPagadas||pagoSinJustificar(f)) && fechaCercaDelCargo(m,f)
 ) && Math.abs(diferenciaGrupo(facturas,-Number(m.importe)))<=1;
}

const diaBanco = 86400000;
export function diasHabilesEntre(desde,hasta) {
 const inicio=Date.parse(desde),fin=Date.parse(hasta);
 if(!Number.isFinite(inicio)||!Number.isFinite(fin)||fin<inicio||fin-inicio>90*diaBanco)return Infinity;
 let dias=0;
 for(let n=inicio+diaBanco;n<=fin;n+=diaBanco){
  const semana=new Date(n).getUTCDay();if(semana!==0&&semana!==6)dias++;
 }
 return dias;
}

export function diasDeCargoAprendidos(historial) {
 const grupos=new Map(),resultado=new Map();
 for(const h of historial){
  const k=JSON.stringify([h.empresa,nifProveedor(h.nif)||norm(h.proveedor)]);
  if(!grupos.has(k))grupos.set(k,new Map());
  const porMovimiento=grupos.get(k),id=String(h.movimiento_id);
  const dias=diasHabilesEntre(h.vencimiento,h.fecha);
  if(!Number.isFinite(dias)||dias>3){porMovimiento.set(id,null);continue;}
  if(porMovimiento.has(id)&&porMovimiento.get(id)!==dias){porMovimiento.set(id,null);continue;}
  porMovimiento.set(id,dias);
 }
 for(const [k,observados] of grupos){
  const repeticiones=[0,0,0,0];
  for(const n of observados.values())if(n!=null)repeticiones[n]++;
  const frecuencia=Math.max(...repeticiones),dias=repeticiones.indexOf(frecuencia);
  if(dias&&frecuencia>=3&&frecuencia/observados.size>=.75)resultado.set(k,dias);
 }
 return f=>resultado.get(JSON.stringify([f.empresa,nifProveedor(f.nif)||norm(f.proveedor)]))||0;
}

export function cargoPrevistoEn(f,dias){
 if(!dias||!/^\d{4}-\d{2}-\d{2}$/.test(f.vencimiento||''))return null;
 let fecha=Date.parse(f.vencimiento);
 if(!Number.isFinite(fecha))return null;
 while(dias>0){
  fecha+=diaBanco;const semana=new Date(fecha).getUTCDay();
  if(semana!==0&&semana!==6)dias--;
 }
 return new Date(fecha).toISOString().slice(0,10);
}

const palabrasProveedor = s => String(s||'').normalize('NFD').replace(/\p{M}/gu,'').toUpperCase()
 .match(/[A-Z0-9]+/g)||[];
const nifProveedor = nif => norm(nif).replace(/^ES(?=[A-Z0-9]{9}$)/,'');
const claveProveedor = f => nifProveedor(f.nif)||norm(f.proveedor);
const comerciosAbreviados = [
 [/^AGUISSONA(?:LLORE)?$/, /GUISSONA/],
 [/^FOLDERLLORET$/, /OFI?ARTSUBMINISTRAMENTS/],
 [/^DAVIDTERUELHOLG$/, /GRUPOCARNICOTTT|DAVIDTERUELHOLGADO/],
 [/^VINSILICORSGR$/, /VINSILICORSGRAU/],
 [/^SERHSDISTRLOGIS$/, /SERHSDISTRIBUCIOILOGISTICA/],
 [/^TRANSGOURMETIBER$/, /TRANSGOURMETIBERICA/],
];
export function proveedorEnConcepto(m,f) {
 const texto=norm(m.concepto),nif=nifProveedor(f.nif),nombre=palabrasProveedor(f.proveedor);
 if(f.tipo==='ticket'&&/^CONDIS(?:EXPRESS|580BLANES)$/.test(texto)&&/^CONDIS/.test(norm(f.proveedor)))return true;
 if(nif.length>=8&&texto.includes(nif))return true;
 if(comerciosAbreviados.some(([banco,proveedor])=>banco.test(texto)&&proveedor.test(norm(f.proveedor))))return true;
 const nucleo=norm(nombre.join('')).replace(/(?:SLU|SAU|SL|SA)$/,'');
 if(nucleo.length>=6&&texto.includes(nucleo))return true;
 if(nucleo==='FRUITESIVERDURESSANTIAGO'&&/^FRUITESI?VERDUR(?:E|ES)?$/.test(texto))return true;
 const distintivas=nombre.filter(p=>p.length>=4&&!['GRUPO','COMERCIAL','SERVICIOS','DISTRIBUCIONES','FRUITES','VERDURES','ALIMENTACION','IBERICA'].includes(p));
 if(distintivas[0]?.length>=7&&palabrasProveedor(m.concepto).includes(distintivas[0]))return true;
 // El banco puede truncar la razón social al final de su campo de concepto.
 return nucleo.length>=12&&texto.length>=12&&nucleo.startsWith(texto);
}

function referenciasDelCargo(concepto) {
 return String(concepto||'').toUpperCase().split(/\b(?:FACTURAS?|FRAS?|FTAS?)\.?\s*/).slice(1)
  .flatMap(t=>t.match(/\b(?=[A-Z0-9/-]*\d)[A-Z0-9]+(?:[/-][A-Z0-9]+)*\b/g)||[])
  .map(norm).filter(n=>n.length>=3&&!/^\d{8}$/.test(n));
}
const importeFactura = f => Math.round(Number(f.total)*100);
const diferenciaGrupo = (fs,objetivo) => fs.reduce((s,f)=>s+importeFactura(f),0)-objetivo;

function combinacionesImporte(fs,objetivo) {
 // Conserva dos combinaciones por suma para detectar empates sin enumerarlos todos.
 const sumas=new Map([[0,[[]]]]);
 const orden=[...fs].sort((a,b)=>a.id-b.id);
 for(const f of orden){
  const valor=importeFactura(f);
  for(const [acumulado,grupos] of [...sumas.entries()].reverse()){
   const suma=acumulado+valor;
   if(suma>objetivo+1)continue;
   const nuevas=[...(sumas.get(suma)||[])];
   for(const g of grupos){
    if(nuevas.length>=2)break;
    nuevas.push([...g,f]);
   }
   sumas.set(suma,nuevas);
  }
  if(sumas.size>30000)return {grupos:[],incompleta:true};
 }
 return {grupos:[0,-1,1].flatMap(d=>(sumas.get(objetivo+d)||[]).filter(g=>g.length>1)),incompleta:false};
}

export function gruposRecibo(m,facturas) {
 const objetivo=-Number(m.importe), fecha=Date.parse(m.fecha);
 if(!(objetivo>0)||!Number.isFinite(fecha))return [];
 const grupos=new Map(),refs=new Set(referenciasDelCargo(m.concepto));
 for(const f of facturas){
  if(f.empresa!==m.empresa||f.tipo!=='factura'||['duda','duplicado'].includes(f.dup_estado)||
   f.reservada||duplicadoPendiente(f)||!(Number(f.total)>0)||f.pago_origen==='banco'||f.pago_medio==='efectivo'||
   Number(f.pagado)||!fechaCercaDelCargo(m,f)||Date.parse(f.fecha)>fecha||importeFactura(f)>objetivo+1)continue;
  const explicitada=refs.has(norm(f.numero_factura));
  if(!explicitada&&!proveedorEnConcepto(m,f))continue;
  const k=claveProveedor(f);
  if(!k)continue;
  if(!grupos.has(k))grupos.set(k,[]);
  grupos.get(k).push(f);
 }
 const resultados=new Map();
 function anotar(fs,rango,motivo){
  const ids=fs.map(f=>Number(f.id)).sort((a,b)=>a-b),key=ids.join(',');
  if(m.gruposDescartados?.has(key)||resultados.has(key)&&resultados.get(key).rango<=rango)return;
  resultados.set(key,{ids,proveedor:fs[0].proveedor,importe:(objetivo+diferenciaGrupo(fs,objetivo))/100,
   motivo,diferencia:diferenciaGrupo(fs,objetivo),rango});
 }
 for(const fs of grupos.values()){
  const porReferencia=fs.filter(f=>refs.has(norm(f.numero_factura)));
  if(porReferencia.length>1&&Math.abs(diferenciaGrupo(porReferencia,objetivo))<=1)
   anotar(porReferencia,0,'Números de factura indicados en el cargo');
  const ventanas=new Map();
  fs.forEach(f=>{
   const vence=diasHabilesEntre(f.vencimiento,m.fecha);
   const gruposFactura=[];
   if(vence<=3)gruposFactura.push({k:'vence:'+f.vencimiento,rango:1+vence,
    motivo:vence?'Vence '+vence+' día'+(vence===1?' hábil':'s hábiles')+' antes':'Mismo día de vencimiento'});
   const mes=String(f.periodo_facturado||f.fecha).slice(0,7);
   if(/^\d{4}-\d{2}$/.test(mes))gruposFactura.push({k:'mes:'+mes,rango:5,motivo:'Mismo mes de consumo'});
   if(fecha-Date.parse(f.fecha)<=60*diaBanco)gruposFactura.push({k:'60',rango:6,motivo:'Facturas de los 60 días anteriores'});
   for(const llave of gruposFactura){
    if(!ventanas.has(llave.k))ventanas.set(llave.k,{...llave,fs:[]});
    ventanas.get(llave.k).fs.push(f);
   }
  });
  const ordenadas=[...ventanas.values()].sort((a,b)=>a.rango-b.rango);
  for(const v of ordenadas){
   if(v.fs.length<2)continue;
   if([...resultados.values()].some(g=>g.proveedor===fs[0].proveedor&&g.diferencia===0&&g.rango<v.rango))break;
   const {grupos:combinaciones}=combinacionesImporte(v.fs,objetivo);
   for(const g of combinaciones)anotar(g,v.rango,v.motivo);
  }
 }
 return [...resultados.values()].sort((a,b)=>Math.abs(a.diferencia)-Math.abs(b.diferencia)||a.rango-b.rango).slice(0,10);
}

// `abonos`: función opcional (recibo-abonos.js) para recibos que descuentan abonos. Solo se mira
// cuando no hay otra coincidencia, y pasa por el mismo filtro de «una factura, un solo recibo».
export function propuestasAltaConfianza(movimientos,facturas,abonos=null) {
 const porFactura=new Map(),candidatas=[];
 for(const m of movimientos){
  const fs=facturas.filter(f=>f.empresa===m.empresa&&!m.descartadas?.has(Number(f.id)));
  const simples=propuestas(m,fs).filter(f=>proveedorEnConcepto(m,f)&&
   (f.tipo!=='ticket'||f.fecha===m.fecha)).map(f=>({ids:[Number(f.id)],proveedor:f.proveedor,diferencia:0,rango:2,motivo:'Importe exacto y proveedor'}));
  const grupos=gruposRecibo(m,fs).filter(g=>g.diferencia===0);
  const coincidencias=[...simples,...grupos].sort((a,b)=>a.rango-b.rango);
  if(!coincidencias.length){const g=abonos?.(m);if(g)coincidencias.push(g);}
  if(!coincidencias.length||coincidencias[1]?.rango===coincidencias[0].rango)continue;
  const propuesta={...coincidencias[0],movimiento_id:Number(m.id),fecha:m.fecha,concepto:m.concepto,importe:m.importe};
  for(const id of propuesta.ids)porFactura.set(id,(porFactura.get(id)||0)+1);
  candidatas.push(propuesta);
 }
 return candidatas.filter(p=>p.ids.every(id=>porFactura.get(id)===1));
}
