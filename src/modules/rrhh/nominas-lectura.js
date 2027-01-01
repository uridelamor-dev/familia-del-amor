import {EMPRESA_EVENTOS} from '../facturas/imputacion-compras.js';
import { createHash } from 'node:crypto';

// Procesa la capa de texto en columnas. Los originales y los datos personales no salen del proceso.
const titulares = new Map([
  ['B70799135',{nombre:'Del Amor Uriel SLU',plantilla:'A',codigo:'197',locales:{1:'Blanes',2:'Lloret',3:'Girona',4:'Blanes'},subcentros:{4:'La Cooperativa'}}],
  ['77620565G',{nombre:'Uriel Del Amor Ayllón',plantilla:'A',codigo:'125',locales:{4:'Oficina',5:'Oficina'},subcentros:{5:'Mantenimiento'}}],
  ['46533801V',{nombre:'Pilar Ayllón Torres',plantilla:'B',locales:{'08135679481':'Can Mateu','08220882059':"Botiga d'en Mateu"}}],
  ['46535781L',{nombre:'Mateu Del Amor Salinas',plantilla:'B',locales:{'08102037962':'La Tapa Ibérica'}}],
]);
export const empresasNominas=[...titulares.values()].map(t=>t.nombre);
const meses = 'enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre'.split(' ');
const mesesCa = 'gener febrer marc abril maig juny juliol agost setembre octubre novembre desembre'.split(' ');
const plano = (texto) => texto.normalize('NFD').replace(/\p{M}/gu,'');
const fechaTexto = new RegExp('\\b(' + [...new Set([...meses,...mesesCa])].join('|') + ')\\s+(?:de\\s+)?((?:20)\\d{2})\\b','gi');
const moneda = /[-+]?(?:\d{1,3}(?:\.\d{3})+|\d+),\d{2}(?!\d)/g;
const dinero = (fila='')=>Array.from(fila.matchAll(moneda),([v])=>Number(v.replaceAll('.','').replace(',','')));
const importe = (lineas,patron)=>dinero(lineas.find(l=>patron.test(l))).at(-1) ?? null;
const codigo = (v)=>String(Number(v));
const sum = (filas,clave)=>filas.reduce((n,f)=>n+f[clave],0);
const periodoArchivo = archivo=>{
  const m = archivo.match(/(?:^|[^\d])(0[1-9]|1[0-2])[-_ ]?(20\d{2})(?!\d)/);
  return m ? m[2]+'-'+m[1] : null;
};
function periodoContenido(texto) {
  const fechas=[...plano(texto).matchAll(fechaTexto)].map(([,mes,ano])=>{
    const n=meses.indexOf(mes.toLowerCase()), ca=mesesCa.indexOf(mes.toLowerCase());
    return ano+'-'+String((n<0?ca:n)+1).padStart(2,'0');
  });
  const unicas=[...new Set(fechas)];
  return unicas.length===1 ? unicas[0] : null;
}
function nombreRecibo(lineas,plantilla) {
  if(plantilla==='B')return lineas.find(l=>/Treballador\/a/i.test(l))?.split(/Treballador\/a/i)[1].trim()||'';
  const cabecera=lineas.findIndex(l=>/^\s*EMPRESA\s+TRABAJADOR\s*$/.test(l));
  return cabecera<0?'':lineas[cabecera+1]?.trim().split(/\s{2,}/).at(-1)||'';
}
function encabezado(lineas,formato) {
  if(formato==='resumenA'){
    const m=lineas.find(l=>/^\s*Empresa\s/i.test(l))?.match(/^\s*Empresa\s+(\d{3,})\s+([A-Z0-9]{9})/i);
    return {fiscal:m?.[2],codigo:m?.[1],periodo:periodoContenido(lineas.find(l=>/^\s*Proceso\s/i.test(l))||'')};
  }
  if(formato==='reciboA'){
    const fiscal=lineas.find(l=>/C\.I\.F\./i.test(l))?.match(/C\.I\.F\.\s*([A-Z0-9]{9})/i)?.[1];
    const codigos=lineas[0]?.match(/^\s*(\d{3,})\s+(\d+)\s*$/);
    const periodo=periodoContenido(lineas.find(l=>/Per[ií]odo de Liquidaci[oó]n/i.test(l))||'');
    return {fiscal,codigo:codigos?.[1],empleado:codigos?.[2],periodo};
  }
  if(formato==='reciboB'){
    const m=lineas.find(l=>/NIF\/CIF/i.test(l))?.match(/NIF\/CIF\s+([A-Z0-9]{9})\s+NIF:\s+([A-Z0-9]{9})\s+Codi treb\.\s*(\d+)/i);
    const indice=lineas.findIndex(l=>/Per[ií]ode de liquidaci[oó]/i.test(l));
    return {fiscal:m?.[1],empleado:m?.[3],nif:m?.[2],periodo:periodoContenido(lineas.slice(indice,indice+4).join(' '))};
  }
  const id=lineas.find(l=>/^\s*(46533801|46535781)\s+\S/.test(l))?.trim().slice(0,8);
  const fiscal=[...titulares.keys()].find(n=>n.slice(0,8)===id);
  return {fiscal,periodo:periodoContenido(lineas.slice(0,6).filter(l=>!/impreso/i.test(l)).join(' '))};
}
function leerRecibo(lineas,formato,h,titular) {
  const a=formato==='reciboA';
  const nif=h.nif||lineas.find(l=>/N\.I\.F\.:/i.test(l))?.match(/N\.I\.F\.:\s*([A-Z0-9]{9})/i)?.[1];
  const ccc=lineas.find(l=>a?/Cód\.cta\. de cotización/i.test(l):/Codi compte cotitzaci[oó]/i.test(l))
    ?.match(/\b(\d{2}\s*\d{9})\b/)?.[1].replace(/\s/g,'')??null;
  const liquido=importe(lineas,/total a (?:percibir|percebre)/i);
  const devengado=importe(lineas,a?/A\.\s+TOTAL DEVENGADO/i:/Total meritat/i);
  const deducciones=importe(lineas,a?/B\.\s+TOTAL A DEDUCIR/i:/Total a deduir/i);
  const coste=a?importe(lineas,/^\s*Coste Total Empresa/i):null;
  const nombre=nombreRecibo(lineas,titular.plantilla);
  const clase=lineas.find(l=>a?/C[oó]digo cto/i.test(l):/Codi contracte/i.test(l));
  const contrato=clase?.match(/(?:C[oó]digo cto|Codi contracte)\s*(\d{3})/i)?.[1]||null;
  const it=lineas.filter(l=>/\b(?:incapacidad temporal|incapacitat temporal|malaltia|complement.*\bI\.?T\.?|baixa)\b/i.test(l))
    .map(l=>dinero(l).at(-1)).filter(v=>v!=null);
  // Un mes entero de baja que paga la Seguridad Social (un permiso de nacimiento) sale con el recibo en blanco: ni un solo importe
  // entre el periodo y el líquido. Es una nómina de 0 €, no un fallo de lectura: bloqueaba las 32 de noviembre de 2026.
  const desde=lineas.findIndex(l=>/Per[ií]od[oe] de Liquidaci[oó]/i.test(l)),hasta=lineas.findIndex(l=>/total a (?:percibir|percebre)/i.test(l));
  const enBlanco=[liquido,devengado,deducciones].every(v=>v==null)&&desde>=0&&hasta>desde&&
    !lineas.slice(desde,hasta+1).some(l=>dinero(l).length)&&lineas.some(l=>(a?/A\.\s+TOTAL DEVENGADO/i:/Total meritat/i).test(l));
  const dias=lineas.find(l=>/total d[ií][ae]s/i.test(l))?.match(/total d[ií][ae]s\s+(\d{1,2})(?!\d)/i)?.[1];
  return {nif,nombre,empleado:h.empleado!=null?codigo(h.empleado):null,ccc,contrato,dias:dias?Number(dias):null,
    ...(enBlanco?{liquido:0,devengado:0,deducciones:0,enBlanco:true}:{liquido,devengado,deducciones}),coste,it,local:a?null:titular.locales[ccc]||null};
}
// Con centros de trabajo hay dos sumas a la derecha (centro y empresa); sin centros, solo la de la empresa.
function resumenA(lineas,{sinCentro=false}={}) {
  const centro=lineas.find(l=>/Totalización/i.test(l))?.match(/Ct\.\s*(\d+)/i)?.[1]??(sinCentro?'':undefined);
  const empleados=lineas.find(l=>/^\s*Empleado\s/i.test(l))?.match(/\d+/g)||[];
  const sumas=centro===''?1:2;
  // El borde derecho de cada columna, por su fecha de alta: «(01/02/2025)» acaba un par de letras a la derecha de los importes.
  const bordes=[...(lineas.find(l=>/^\s*Fecha\s+alta\s/i.test(l))||'').matchAll(/\(\d\d\/\d\d\/\d{4}\)/g)].map(m=>m.index+m[0].length);
  const fila=(re)=>{
    const linea=lineas.find(l=>re.test(l)),valores=dinero(linea);
    // Quien no cobra ese mes deja su hueco en blanco: cada importe va a su columna, y el hueco es un 0. Si alguno no encaja, no se adivina.
    if(linea==null||valores.length<=sumas||valores.length>=empleados.length+sumas||bordes.length!==empleados.length)return valores;
    const puestos=Array(empleados.length).fill(0),usadas=new Set();
    for(const m of [...linea.matchAll(moneda)].slice(0,-sumas)){
      const fin=m.index+m[0].length,i=bordes.findIndex(b=>Math.abs(b-fin)<=4);
      if(i<0||usadas.has(i))return valores;
      usadas.add(i);puestos[i]=dinero(m[0])[0];
    }
    return [...puestos,...valores.slice(-sumas)];
  };
  const devengados=fila(/^\s*TOTAL DEVENGOS\s/i),deducciones=fila(/^\s*TOTAL RETENCI[ÓO]N\s/i);
  const liquidos=fila(/^\s*TOTAL L[ÍI]QUIDO\s/i),costes=fila(/^\s*TOTAL\s+(?=[-+\d])/i);
  const costeSS=fila(/^\s*TOTAL COSTE S\.S\s/i);
  if(centro==null||!empleados.length||[devengados,deducciones,liquidos,costes].some(v=>v.length!==empleados.length+sumas))return null;
  const columnasLiquido=[...(lineas.find(l=>/^\s*TOTAL L[ÍI]QUIDO\s/i.test(l))||'').matchAll(moneda)].map(m=>m.index+m[0].length);
  // Con alguien en blanco, las columnas del líquido no son las de todos: se usan las de la fecha de alta.
  const columnas=columnasLiquido.length===empleados.length+sumas?columnasLiquido:bordes;
  const conceptos=patron=>{
    const importes=Array(empleados.length).fill(0);
    for(const linea of lineas.filter(l=>patron.test(l))){
      for(const m of linea.matchAll(moneda)){
        const fin=m.index+m[0].length;
        const pos=columnas.findIndex(c=>Math.abs(fin-c)<=4);
        if(pos>=0&&pos<empleados.length)importes[pos]+=dinero(m[0])[0];
      }
    }
    return importes;
  };
  const vacaciones=conceptos(/\b751\s+LIQPAGVACA\b/i);
  const irpf=conceptos(/\b(?:762|862)\s+RETEN\.?\s*IRPF\b/i);
  const embargos=conceptos(/\b610\s+EMB/i);
  const cuotas=conceptos(/\b(?:838|840)\s+DTO\./i);
  const seguridadSocial=fila(/^\s*TOTAL COSTE S\.S\s/i);
  const trabajadores=empleados.map((e,i)=>({
    empleado:codigo(e),devengado:devengados[i],deducciones:deducciones[i],liquido:liquidos[i],coste:costes[i],
    vacaciones:vacaciones[i],irpf:irpf[i],embargos:embargos[i],cuotas:cuotas[i],seguridadSocial:seguridadSocial.length===empleados.length+sumas?seguridadSocial[i]:null,
  }));
  const totales=indice=>({devengado:devengados.at(indice),deducciones:deducciones.at(indice),
    liquido:liquidos.at(indice),coste:costes.at(indice),seguridadSocial:costeSS.at(indice)??null});
  return {centro,trabajadores,subtotal:totales(-sumas),acumulado:totales(-1)};
}
function resumenB(lineas) {
  let ccc=null;
  const trabajadores=[], subtotales=[];
  for(const l of lineas){
    const cuenta=l.match(/^\s*(\d{11})\s*_/);
    if(cuenta)ccc=cuenta[1];
    const subtotal=l.match(/^\s*Total:\s*(\d{11})\s*_/i);
    if(subtotal)subtotales.push({ccc:subtotal[1],coste:dinero(l).at(-1)??null});
    const empleado=l.match(/^\s*(\d+)\s+-\s+.+/);
    const valores=empleado?dinero(l):[];
    if(valores.length!==10)continue;
    const [devengado,cuotas,irpf,,prestacionIT,,,seguridadSocial,importeTC,coste]=valores;
    trabajadores.push({empleado:codigo(empleado[1]),ccc,devengado,cuotas,irpf,liquido:devengado-cuotas-irpf,seguridadSocial,importeTC,coste,prestacionIT});
  }
  const total=lineas.find(l=>/^\s*Total\s+(?:46533801|46535781)\s/i.test(l));
  return {trabajadores,subtotales,total:total?dinero(total).at(-1):null};
}
// Un resumen con muchos conceptos ocupa dos hojas: en la primera, hasta el líquido; en la segunda, las mismas personas con los costes.
const esResumenA=p=>/TOTALIZACI[ÓO]N:?\s+Ct\./i.test(p)||/N\s?[ÓO]\s?M\s?I\s?N\s?A\s+C\s?O\s?N\s?T\s?A\s?B\s?L\s?E/i.test(p);
const linea=(p,re)=>(p.split(/\r?\n/).find(l=>re.test(l))||'').trim().replace(/\s+/g,' ');
function juntarHojas(paginas){
  const salida=paginas.map((pagina,i)=>({pagina,numero:i+1}));
  for(let i=0;i<salida.length-1;i++){
    const a=salida[i].pagina,b=salida[i+1].pagina;
    if(!esResumenA(a)||!esResumenA(b))continue;
    const mismas=[/^\s*Empleado\s/i,/^\s*Totalización/i,/^\s*Empresa\s/i,/^\s*Proceso\s/i].every(re=>linea(a,re)===linea(b,re))&&linea(a,/^\s*Empleado\s/i);
    const coste=/^\s*TOTAL\s+[-+\d]/im,liquido=/^\s*TOTAL L[ÍI]QUIDO\s/im;
    if(mismas&&liquido.test(a)&&!coste.test(a)&&!liquido.test(b)&&coste.test(b)){salida[i].pagina=a+'\n'+b;salida.splice(i+1,1);}
  }
  return salida;
}
export function leerNominas(paginas,archivo,{otrasEmpresas=[]}={}) {
  const documentos=[],avisos=[];
  let formatoAnterior;
  juntarHojas(paginas).forEach(({pagina,numero})=>{
    const i=numero-1;
    const lineas=pagina.trim().split(/\r?\n/);
    const formato=/NIF\/CIF.*Codi treb\./i.test(pagina)?'reciboB':/RESUM COSTOS/i.test(pagina)?'resumenB':
      esResumenA(pagina)?'resumenA':/TOTAL A PERCIBIR/i.test(pagina)?'reciboA':null;
    if(!formato){avisos.push({pagina:i+1,motivo:'Formato de página no reconocido'});return;}
    if(formatoAnterior&&formato!==formatoAnterior)avisos.push({pagina:i+1,motivo:'El archivo mezcla recibos y resúmenes'});
    formatoAnterior=formato;
    if(formato==='resumenB'&&/^\s*Total general\s/m.test(pagina)&&!/\b46533801\b|\b46535781\b/.test(pagina))return;
    const h=encabezado(lineas,formato);
    const otra=otrasEmpresas.find(e=>e.nif===h.fiscal&&e.nombre===EMPRESA_EVENTOS);
    const titular=titulares.get(h.fiscal)||(otra?{nombre:otra.nombre,plantilla:formato.slice(-1),codigo:h.codigo,locales:{}}:null);
    if(!titular||!formato.endsWith(titular.plantilla)||(h.codigo&&h.codigo!==titular.codigo)||!h.periodo){
      avisos.push({pagina:i+1,motivo:'Titular, formato o periodo sin identificar o contradictorios'});return;
    }
    const nombre=periodoArchivo(archivo);
    if(nombre&&nombre!==h.periodo)avisos.push({pagina:i+1,motivo:'El mes del nombre del PDF y el del documento no coinciden'});
    const datos=formato.startsWith('recibo')?leerRecibo(lineas,formato,h,titular):formato==='resumenA'?resumenA(lineas,{sinCentro:!!otra}):resumenB(lineas);
    if(!datos){avisos.push({pagina:i+1,motivo:'Faltan totales o columnas en el resumen'});return;}
    if(formato.startsWith('recibo')){
      if(!datos.nif||!datos.empleado||datos.liquido==null||datos.devengado==null||datos.deducciones==null||
        datos.devengado-datos.deducciones!==datos.liquido)avisos.push({pagina:i+1,motivo:'Faltan datos del recibo o el líquido no cuadra'});
      if(formato==='reciboB'&&!datos.local&&!otra)avisos.push({pagina:i+1,motivo:'CCC sin local asignado'});
    }
    const huella=createHash('sha256').update(lineas.map(l=>l.trim().replace(/\s+/g,' ')).join('\n')).digest('hex');
    documentos.push({pagina:i+1,formato,empresa:titular.nombre,fiscal:h.fiscal,periodo:h.periodo,huella,...datos});
  });
  return {documentos,avisos};
}

export function cotejarNominas(lecturas,{mesActual=null}={}) {
  const grupos=new Map(),avisos=lecturas.flatMap(r=>r.avisos);
  const mesesEnvio=new Set(), huellas=new Set();
  for(const doc of lecturas.flatMap(r=>r.documentos)){
    if(huellas.has(doc.huella)){
      avisos.push({pagina:doc.pagina,motivo:'Página repetida en el envío. No se suma dos veces.'});
      continue;
    }
    huellas.add(doc.huella);
    const clave=doc.fiscal+':'+doc.periodo;
    if(!grupos.has(clave))grupos.set(clave,{empresa:doc.empresa,fiscal:doc.fiscal,periodo:doc.periodo,resumen:[],recibos:[]});
    grupos.get(clave)[doc.formato.startsWith('resumen')?'resumen':'recibos'].push({...doc});
    mesesEnvio.add(doc.periodo);
  }
  if(mesesEnvio.size>1)avisos.push({motivo:'Este envío mezcla periodos: '+[...mesesEnvio].sort().join(' y ')});
  const resultados=[];
  for(const g of grupos.values()){
    const localAvisos=[];
    if(!g.resumen.length)localAvisos.push('Falta resumen');
    if(!g.recibos.length)localAvisos.push('Faltan recibos');
    if(mesActual){
      const indice=m=>Number(m.slice(0,4))*12+Number(m.slice(5,7));
      if(indice(mesActual)-indice(g.periodo)>3)localAvisos.push('Periodo de más de tres meses: requiere revisión de Dirección');
    }
    const porEmpleado=new Map();
    for(const recibo of g.recibos){
      const e=porEmpleado.get(recibo.empleado)||[];
      e.push(recibo);
      porEmpleado.set(recibo.empleado,e);
    }
    const porResumen=new Map();
    for(const resumen of g.resumen){
      for(const trabajador of resumen.trabajadores){
        const filas=porResumen.get(trabajador.empleado)||[];
        filas.push({...trabajador,centro:resumen.centro});
        porResumen.set(trabajador.empleado,filas);
      }
    }
    const resumenA=g.resumen.filter(r=>r.formato==='resumenA');
    const claves=['devengado','deducciones','liquido','coste'];
    const porCentro=new Map();
    const totalEmpresa={devengado:0,deducciones:0,liquido:0,coste:0};
    for(const r of resumenA){
      const acumulado=porCentro.get(r.centro)||{devengado:0,deducciones:0,liquido:0,coste:0};
      for(const clave of claves){
        const subtotal=sum(r.trabajadores,clave);
        acumulado[clave]+=subtotal;
        totalEmpresa[clave]+=subtotal;
      }
      porCentro.set(r.centro,acumulado);
      if(claves.some(clave=>acumulado[clave]!==r.subtotal[clave]||totalEmpresa[clave]!==r.acumulado[clave]))
        localAvisos.push('Los subtotales del resumen no cuadran en la página '+r.pagina);
      if(r.trabajadores.some(t=>t.devengado-t.deducciones!==t.liquido))
        localAvisos.push('Devengos menos deducciones no coincide con el líquido del resumen en la página '+r.pagina);
    }
    const resumenB=g.resumen.filter(r=>r.formato==='resumenB');
    if(resumenB.length){
      const subtotales=resumenB.flatMap(r=>r.subtotales);
      const trabajadores=resumenB.flatMap(r=>r.trabajadores);
      const total=resumenB.at(-1).total;
      if(total==null||!subtotales.length||trabajadores.some(t=>!subtotales.some(s=>s.ccc===t.ccc))||
        subtotales.some(s=>s.coste!==sum(trabajadores.filter(t=>t.ccc===s.ccc),'coste'))||sum(subtotales,'coste')!==total){
        localAvisos.push('Los subtotales por cuenta de cotización no cuadran con el coste de empresa');
      }
    }
    if(g.resumen.length&&g.recibos.length){
      for(const [empleado,recibos] of porEmpleado){
        const filas=porResumen.get(empleado)||[];
        const cuadra=filas.length===recibos.length&&new Set(recibos.map(r=>r.nif)).size===1&&sum(filas,'liquido')===sum(recibos,'liquido')&&
          (!recibos.every(r=>r.coste!=null)||sum(filas,'coste')===sum(recibos,'coste'));
        if(!cuadra){
          const diferencia=sum(filas,'liquido')-sum(recibos,'liquido');
          const diferenciaBruta=sum(filas,'devengado')-sum(recibos,'devengado');
          if(filas.length===recibos.length&&diferencia>0&&diferenciaBruta===sum(filas,'vacaciones')){
            const importe=new Intl.NumberFormat('es-ES',{style:'currency',currency:'EUR'}).format(diferencia/100);
            localAvisos.push('Falta recibo de liquidación de vacaciones · '+importe);
            for(const r of recibos)r.pendienteRecibo=diferencia;
          }else{
            localAvisos.push('Los recibos y el resumen no coinciden para el código '+empleado);
          }
        }
        if(cuadra&&recibos.length===1&&filas.length===1){
          const [recibo]=recibos,[resumen]=filas;
          recibo.seguridadSocial=resumen.seguridadSocial??null;
          // El coste de empresa: el recibo B no lo trae nunca, y hay recibos A (sobre todo los de
          // meses antiguos) que no imprimen «Coste Total Empresa». Si el recibo cuadra con su fila
          // del resumen, el coste es el del resumen.
          if(recibo.formato==='reciboB'||recibo.coste==null)recibo.coste=resumen.coste??null;
        }
        const centros=[...new Set(filas.map(r=>r.centro).filter(Boolean))];
        if(centros.length===1){
          const titular=titulares.get(g.fiscal);
          for(const r of recibos){r.local=titular?.locales[centros[0]]||null;r.subcentro=titular?.subcentros?.[centros[0]]||null;}
          if(titular&&!recibos.every(r=>r.local))localAvisos.push('Centro sin local asignado: '+centros[0]);
        }
      }
      if([...porResumen.keys()].some(e=>!porEmpleado.has(e)))localAvisos.push('Hay trabajadores en el resumen sin recibo');
    }
    const a= g.resumen.at(-1)?.acumulado;
    if(a&&g.recibos.length&&(a.liquido!==sum(g.recibos,'liquido')||a.coste!==sum(g.recibos,'coste')))
      localAvisos.push('El total de la empresa no cuadra con los recibos');
    resultados.push({...g,trabajadores:new Set(g.recibos.map(r=>r.nif)).size,
      liquido:g.recibos.length&&g.recibos.every(r=>r.liquido!=null)?sum(g.recibos,'liquido'):null,
      liquidoResumen:a?.liquido??(resumenB.length?sum(resumenB.flatMap(r=>r.trabajadores),'liquido'):null),
      coste:g.recibos.length&&g.recibos.every(r=>r.coste!=null)?sum(g.recibos,'coste'):g.resumen.at(-1)?.total??a?.coste??null,
      avisos:localAvisos});
  }
  return {resultados,avisos};
}
