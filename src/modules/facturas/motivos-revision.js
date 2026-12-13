import {paginasAusentes} from './contraste-detalle.js';
import {esDocumentoPrevioFactura} from './tipo-documento.js';
export const MOTIVOS_REVISION={
 paginas:{titulo:'Páginas o imagen incompletas',accion:'Comprueba el original completo y sus continuaciones.'},
 proforma:{titulo:'Proforma o presupuesto',accion:'Conserva este documento y comprueba si existe la factura definitiva.'},
 numero:{titulo:'Número de documento',accion:'Comprueba el número de documento impreso en el original.'},
 identidad:{titulo:'Proveedor o identidad fiscal',accion:'Contrasta emisor y NIF con el membrete, no con el destinatario.'},
 fechas:{titulo:'Fecha o vencimiento',accion:'Comprueba la fecha de emisión y las condiciones confirmadas de pago.'},
 importes:{titulo:'Importes e impuestos',accion:'Revisa el cuadro fiscal: bases, IVA, recargos, retenciones y total.'},
 detalle:{titulo:'Productos, unidades o descuentos',accion:'Comprueba la fila señalada y sus encabezados: cantidad, formato y precio.'},
 local:{titulo:'Establecimiento por identificar',accion:'Contrasta la procedencia y el local de entrega; el domicilio fiscal no basta.'},
 tecnico:{titulo:'Error técnico',accion:'El original está guardado. Reintenta la lectura o comprueba la conexión.'},
 registro:{titulo:'Registro pendiente',accion:'La revisión está confirmada. El registro y el archivo se procesan en la cola.'},
 proceso:{titulo:'Lectura en curso',accion:'Todavía no necesita una decisión: espera a que termine la lectura.'},
 datos:{titulo:'Otros datos por comprobar',accion:'Abre el documento y revisa los campos señalados.'}
};
export function clasificarRevision(f={}) {
 const r=f.resultado||{},d=r.datos||{},avisos=Array.isArray(r.avisos)?r.avisos:[];
 if(r.autoRevision?.motivo) {
  const {codigo,campo,motivo}=r.autoRevision;
  return {principal:'auto_'+codigo,categorias:['auto_'+codigo],titulo:motivo,accion:motivo,campo,
   pedirFoto:codigo==='foto',lineas:[],avisos:[motivo]};
 }
 const tipos=new Set();
 if(['pendiente','leyendo'].includes(f.estado))tipos.add(r.aprobacion?'registro':'proceso');
 else if(f.estado==='error')tipos.add('tecnico');
 else {
  if(f.estado==='paginas'||['recortada','ilegible'].includes(d.calidad_imagen)||avisos.some(a=>(a.campo||a.clave)==='imagen'||/páginas|paginas|recortad/i.test(a.texto||'')))tipos.add('paginas');
  if(esDocumentoPrevioFactura(d))tipos.add('proforma');
  for(const a of avisos){const k=a.campo||a.clave||'';
   if(/proveedor|nif|emisor|receptor/.test(k))tipos.add('identidad');
   else if(k==='numero_factura')tipos.add('numero');
   else if(/fecha|vencimiento/.test(k))tipos.add('fechas');
   else if(/total|base|iva|recargo|retencion|cargo/.test(k))tipos.add('importes');
   else if(/linea|unidad|producto|detalle/.test(k))tipos.add('detalle');
   else if(/local|empresa/.test(k))tipos.add('local');
  }
  if(!f.local)tipos.add('local');
 }
 if(!tipos.size)tipos.add('datos');
 const categorias=Object.keys(MOTIVOS_REVISION).filter(k=>tipos.has(k));
 const principal=categorias[0];
 const motivo=MOTIVOS_REVISION[principal];
 const revisarNif=principal==='identidad' && avisos.some(a=>(a.campo||a.clave)==='nif_proveedor'
   || /NIF.*(?:emisor|empresa propia)|(?:emisor|empresa propia).*NIF/i.test(a.texto||''));
 const lineas=[...new Set(avisos.filter(a=>/linea|detalle/.test(a.campo||a.clave||''))
   .flatMap(a=>Array.from(String(a.texto||'').matchAll(/l[ií]nea\s+([1-9]\d*)\b/gi),m=>Number(m[1]))))].sort((a,b)=>a-b);
 const accion=revisarNif?'Comprueba el NIF del emisor en el membrete.':motivo.accion;
 return {principal,categorias,...motivo,accion,lineas,avisos:[...new Set(avisos.map(a=>a.texto).filter(Boolean))]};
}

export function instruccionRevision(f,revision=clasificarRevision(f)) {
 const r=f.resultado||{},datos=r.datos||{};
 const avisos=r.avisos||[];
 const paginas=paginasAusentes(datos.cobertura?.numeracion_impresa);
 if(paginas.length)return {grupo:'Pedir foto o página',texto:paginas.length===1?'Falta la página '+paginas[0]:'Faltan las páginas '+paginas.join(', '),pagina:paginas[0]};
 if(avisos.some(a=>a.codigo==='varias_facturas'))return {grupo:'Otros',texto:'Separa las facturas del archivo'};
 const codigo=r.autoRevision?.codigo,campo=revision.campo||r.autoRevision?.campo||'';
 if(codigo==='duplicado'||r.autoRegistro?.accion==='duplicado')return {grupo:'Duplicados',texto:'Comprueba si ya está registrada'};
 if(codigo==='foto'||revision.pedirFoto||['ilegible','recortada'].includes(datos.calidad_imagen))
  return {grupo:'Pedir foto o página',texto:'Pide otra foto',foto:true};
 if(campo==='local'||revision.principal==='local'||!f.local && revision.categorias?.includes('local'))return {grupo:'Elegir local',texto:'Elige el local'};
 if(['emisor','identidad'].includes(codigo)||revision.principal==='identidad')return {grupo:'Proveedor nuevo',texto:'Elige el proveedor del original'};
 if(campo==='tipo'||avisos.some(a=>(a.campo||a.clave)==='tipo'))return {grupo:'Otros',texto:'¿Es una factura o un albarán?'};
 if(campo==='fecha'||revision.principal==='fechas')return {grupo:'Otros',texto:'Comprueba la fecha de emisión'};
 if(campo==='numero_factura'||revision.principal==='numero')return {grupo:'Otros',texto:'Comprueba el número de documento'};
 if(campo==='total'||revision.principal==='importes')return {grupo:'Otros',texto:'Comprueba el cuadro de importes'};
 if(f.estado==='error')return {grupo:'Otros',texto:'Vuelve a leer el documento'};
 return {grupo:'Otros',texto:'Comprueba los datos del original'};
}
