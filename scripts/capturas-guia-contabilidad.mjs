// Renderiza la interfaz del checkout en un navegador de pruebas, con datos ficticios.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import express from 'express';

const {chromium}=await import(process.env.GUIA_PLAYWRIGHT || 'playwright');
const raiz=fileURLToPath(new URL('../',import.meta.url));
const carpeta=resolve(raiz,'public/panel/guias-contabilidad');
await mkdir(carpeta,{recursive:true});
const app=express();
app.use(express.static(resolve(raiz,'public')));
const servidor=app.listen(0,'127.0.0.1');
await new Promise(r=>servidor.once('listening',r));
const origen='http://127.0.0.1:'+servidor.address().port;
const local='La Tapeta - Lloret', empresa='Empresa de ejemplo';
const factura={id:81,proveedor:'Proveedor de ejemplo',nif:'B12345678',tipo:'factura',fecha:'2026-11-30',
 numero_factura:'FM-2026-11',local,empresa,base_imponible:100,cuota_iva:10,porcentaje_iva:10,total:110,iva_estado:'ok'};
const albaran={id:91,fecha:'2026-11-24',numero_factura:'AL-091',proveedor:factura.proveedor,base_imponible:100};
const cuenta={id:1,nombre:'Cuenta de ejemplo',banco:'CaixaBank',ultimos4:'1234',empresa};
const recepcion={id:7,estado:'revision',local,nombre:'Factura de ejemplo.pdf',canal:'subida',creado:'2026-11-30T12:00:00Z',
 resultado:{datos:{...factura,nif_proveedor:factura.nif,nif_receptor:'B70799135'},avisos:[]},
 revision:{estado:'revision',avisos:[]},locales:[local]};
const movimiento={id:12,fecha:'2026-11-30',concepto:'PROVEEDOR DE EJEMPLO',importe:-11000,categoria:'Pago a proveedor'};
let rol='contabilidad', siguiente=100;
const archivadas=new Map([[81,factura]]);
const base={ok:true};
function responder(path, method, body, search) {
 if(path==='/api/auth/me')return {...base,user:{id:123,nombre:'Cuenta de prueba',username:'capturas',rol,local,locales:[local]}};
 if(path==='/api/panel/version')return {...base,revision:'local'};
 if(path==='/api/facturas/reglas-local')return {...base,titulares:{B70799135:[local]},reglas:[['B70799135','Carrer de la Riera, 20',local]]};
 if(path==='/api/facturas/proveedor')return {...base,nombres:[factura.proveedor],nifs:[{nif:factura.nif}],facturas:1,gasto:110};
 if(path==='/api/facturas/proveedor-ficha')return {...base,version:1,datos:{razon_social:factura.proveedor,factura_tickets_mensual:'si'}};
 if(path==='/api/facturas/recepciones/7/revision') {
  if(method==='POST'){
   const datos=body.datos||body;
   const id=++siguiente;
   archivadas.set(id,{...factura,...datos,id});
   return {...base,estado:'procesada',data:{...recepcion,estado:'procesada'},facturaId:id};
  }
  return {...base,data:recepcion};
 }
 if(path.endsWith('/tickets-mensuales'))return {...base,habilitada:true,mes:'2026-11',total:110,ligados:[],disponibles:search.get('mes')==='2026-10'?[]:[
  {id:90,fecha:'2026-11-24',numero_factura:'T-091',total:110}]};
 if(path.endsWith('/albaranes-vinculos'))return {...base,esAlbaran:false,factura:81,ligados:[albaran],disponibles:[],base:100};
 if(path==='/api/facturas/conciliacion')return {...base,propuestas:[],resumen:{parciales:0,importeParcial:0,aMedias:0},albaranesSueltos:0};
 if(path==='/api/facturas/referencias-historicas')return {...base,resumen:null};
 if(path==='/api/facturas/81'&&method==='PATCH'){
  archivadas.set(81,{...archivadas.get(81),...body});return {...base,data:archivadas.get(81)};
 }
 if(path==='/api/facturas/documento/81')return {...base,data:archivadas.get(81)};
 if(path==='/api/facturas')return {...base,data:[...archivadas.values()],totales:{docs:1,total:110,base:100,iva:10}};
 if(path==='/api/bancos')return {...base,cuentas:[cuenta],empresas:[empresa],clasificacion:{},conciliacionPorBloques:true};
 if(path==='/api/bancos/anos')return {...base,data:[2026]};
 if(path==='/api/bancos/estado')return {...base,data:[
  {cuenta_id:1,mes:'2026-12',total:11,resueltos:3,sin_extracto:2},
  {cuenta_id:1,mes:'2026-11',total:16,resueltos:6,sin_extracto:7},
  {cuenta_id:1,mes:'2026-10',total:10,resueltos:8,sin_extracto:12},
 ]};
 if(path==='/api/bancos/movimientos')return {...base,data:[movimiento],importaciones:[],cobertura:[]};
 if(path==='/api/bancos/propuestas-lote')return {...base,data:[]};
 return {...base,data:[]};
}
let navegador;
try {
 navegador=await chromium.launch({executablePath:process.env.GUIA_CHROME||undefined,headless:true});
 const pagina=await navegador.newPage({viewport:{width:1440,height:1000},timezoneId:'Europe/Madrid',locale:'es-ES'});
 pagina.setDefaultTimeout(7500);
 if(pagina.clock?.setFixedTime)await pagina.clock.setFixedTime(new Date('2026-12-04T12:00:00+01:00'));
 await pagina.route('**/*',async ruta=>{
  const url=new URL(ruta.request().url());
  if(url.origin!==origen)return ruta.abort();
  if(!url.pathname.startsWith('/api/'))return ruta.continue();
  const peticion=ruta.request();
  return ruta.fulfill({json:responder(url.pathname,peticion.method(),peticion.postDataJSON(),url.searchParams)});
 });
 await pagina.addInitScript(()=>localStorage.setItem('token','prueba-solo-local'));
 const abrir=async hash=>{
  await pagina.goto(origen+'/panel/?captura='+encodeURIComponent(hash)+'#'+hash);
  await pagina.locator('#view').waitFor();
 };
 const llamar=(fn,...args)=>pagina.evaluate(({fn,args})=>window[fn](...args),{fn,args});
 async function foto(zona,control,nombre){
  await zona.waitFor();
  await control.waitFor();
  await control.evaluate(el=>el.style.setProperty('outline','3px solid #0064a7'));
  try {await zona.screenshot({path:resolve(carpeta,nombre+'.png'),animations:'disabled'});}
  finally{await control.evaluate(el=>el.style.removeProperty('outline'));}
 }
 await abrir('facturas/facturas');
 await llamar('facRevisionRecepcion',7);
 await pagina.locator('#revForm').waitFor();
 for(const [i,n] of ['quien','documento','local','importes'].entries()){
  const paso=pagina.locator('#revForm .fic-g').nth(i);
  await foto(paso,paso.locator('input:visible,select:visible,button:visible').first(),'revisar-'+n);
 }
 await pagina.reload();
 await pagina.locator('#view').waitFor();
 await llamar('facFicha',81,factura);
 const detalles=pagina.locator('[data-fic-paso="importes"]');
 assert.equal(await pagina.locator('[data-fic-paso]').count(),4);
 await detalles.locator('[data-fic-vinculos] summary').click();
 await foto(detalles.locator('[data-fic-vinculos]'),detalles.getByRole('button',{name:'Guardar vínculos',exact:true}),'albaranes-factura');
 await detalles.locator('[data-fic-vinculos-tickets] summary').click();
 const tickets=detalles.locator('[data-fic-vinculos-tickets]');
 await foto(tickets,tickets.getByRole('button',{name:'Guardar vínculos de tickets'}),'tickets-factura');
 await tickets.locator('[data-ticket-mes]').fill('2026-10');
 await tickets.getByText('No hay tickets de este proveedor en este mes sin vincular',{exact:true}).waitFor();
 await pagina.locator('[data-fic="concepto"]').fill('Corrección de prueba');
 await Promise.all([pagina.waitForResponse(r=>r.request().method()==='PATCH'&&r.url().endsWith('/api/facturas/81')),pagina.locator('#ficSave').click()]);
 assert.equal(archivadas.get(81).concepto,'Corrección de prueba');
 rol='direccion';
 await abrir('facturas/conciliar');
 await pagina.getByRole('button',{name:'Ordenar facturas antiguas con sus albaranes'}).click();
 const conciliacion=pagina.locator('#concRes');
 await foto(conciliacion,pagina.getByRole('button',{name:'Ver vista previa de albaranes históricos'}),'facturas-albaranes');
 await llamar('facReglasLocal');
 await foto(pagina.locator('.modal').last(),pagina.getByRole('button',{name:'Guardar reglas',exact:true}),'reglas-local');
 await abrir('proveedores');
 await llamar('proveedorDetalle',factura.proveedor);
 await pagina.locator('.prov-secondary summary').first().click();
 const documentos=pagina.locator('[data-prov-documentos]');
 await foto(documentos,documentos.locator('.form-grid'),'proveedor-documentos');
 await abrir('bancos');
 await pagina.locator('#banEmpresa').selectOption(empresa);
 const estado=pagina.locator('#banEstadoPanel');
 await foto(estado,estado.getByText('Este mes y el anterior',{exact:false}).first(),'bancos-estado');
 const grupos=pagina.locator('#banPendientesPanel');
 await grupos.locator('summary').click();
 await foto(grupos,grupos.locator('[data-grupo]').first(),'bancos-grupos');
 console.log('Capturas de la guía generadas y edición como Contabilidad verificada.');
}finally{
 await navegador?.close();
 servidor.close();
}
