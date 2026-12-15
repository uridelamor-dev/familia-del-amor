import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import express from 'express';
import {PDFDocument} from 'pdf-lib';

test('Compras abre el original en 5 s y registra sin navegación nativa', {timeout:30000}, async t=>{
 let chromium;
 try {({chromium}=await import(process.env.GUIA_PLAYWRIGHT||'playwright'));}
 catch(e){
  if(e.code!=='ERR_MODULE_NOT_FOUND'||process.env.GUIA_PLAYWRIGHT)throw e;
  return t.skip('Playwright no está instalado. Usa GUIA_PLAYWRIGHT para ejecutar la prueba.');
 }
 const app=express();
 const html=readFileSync(new URL('../public/panel/index.html',import.meta.url),'utf8')
  .replace('<head>','<head><base href="/panel/">')
  .replace('<script src="/auth.js"></script>','<script>window.requireRole=async()=>null;window.fueraDeSesion=async()=>false</script>')
  .replace('</body>','<summary id="facRevisionTitulo" data-total-recepciones="3" data-etiqueta-cola="Pendientes de revisión"></summary><div id="facRecepciones"></div></body>');
 app.get('/prueba',(req,res)=>res.type('html').send(html));
 app.use(express.static(fileURLToPath(new URL('../public/',import.meta.url))));
 const server=app.listen(0,'127.0.0.1');
 await once(server,'listening');
 let navegador;
 try {
  navegador=await chromium.launch({executablePath:process.env.GUIA_CHROME||undefined,headless:true});
  const page=await navegador.newPage();
  const errores=[],altas=[],peticiones=[];
  page.on('pageerror',error=>errores.push(error.message));
  const pdf=await PDFDocument.create();
  pdf.addPage([210,380]);pdf.addPage([210,380]);
  const pdfBytes=Buffer.from(await pdf.save());
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aVxUAAAAASUVORK5CYII=','base64');
  const origen='http://127.0.0.1:'+server.address().port;
  const local='La Tapeta - Blanes';
  const documentos=new Map([
   [5137,{proveedor:'Bon Pa',tipo:'albaran',foto:true}],
   [5132,{proveedor:'Distribuidor de prueba',tipo:'factura'}],
   [4795,{proveedor:'ASSESSORIA EUROCOMPTE',tipo:'factura',total:412.03}]
  ]);
  await page.route('**/*',async ruta=>{
   const url=new URL(ruta.request().url());
   if(url.origin!==origen)return ['blob:','data:'].includes(url.protocol)?ruta.continue():ruta.abort();
   if(!url.pathname.startsWith('/api/'))return ruta.continue();
   const coincidencia=url.pathname.match(/\/recepciones\/(\d+)\/(revision|original)$/);
   if(!coincidencia)return ruta.fulfill({json:{ok:true,data:[]}});
   const id=Number(coincidencia[1]),d=documentos.get(id);
   if(coincidencia[2]==='original'){
    peticiones.push(id);
    return ruta.fulfill({body:d.foto?png:pdfBytes,contentType:d.foto?'image/png':'application/pdf'});
   }
   if(ruta.request().method()==='POST'){
    altas.push({id,...ruta.request().postDataJSON()});
    return ruta.fulfill({json:{ok:true,estado:'registrado',facturaId:id+100}});
   }
   return ruta.fulfill({json:{ok:true,data:{id,estado:'revision',local,locales:[local],
    canal:d.foto?'WhatsApp':'Email',mime:d.foto?'image/png':'application/pdf',
    resultado:{datos:{...d,local,fecha:'2026-12-10',numero_factura:String(id),nif_receptor:'B70799135'},avisos:[]},
    revision:{campo:'local'},lecturas:[]}}});
  });
  const url=origen+'/prueba';
  await page.goto(url);
  for(const [id,d] of documentos){
   await page.evaluate(id=>{
    const fila=document.createElement('div');
    fila.dataset.recepcionFila=id;
    document.querySelector('#facRecepciones').append(fila);
   },id);
   await page.evaluate(id=>{void window.facRevisionRecepcion(id);},id);
   const original=page.locator('#revOriginal');
   if(d.foto)await page.waitForFunction(()=>document.querySelector('#revOriginal img')?.naturalWidth>0,null,{timeout:5000});
   else await original.getByText('Página 1 de 2',{exact:true}).waitFor({timeout:5000});
   assert.equal(await page.locator('#toast').textContent(),id===5137?'':'Registrado');
   if(id===4795)await page.locator('#revRepartoEmpresa').check();
   await page.getByRole('button',{name:'Registrar',exact:true}).click();
   await page.locator('#revForm').waitFor({state:'detached'});
   assert.equal(await page.locator('[data-recepcion-fila="'+id+'"]').count(),0);
   assert.equal(page.url(),url);
  }
  assert.deepEqual(peticiones,[5137,5132,4795]);
  assert.deepEqual(altas.map(a=>a.id),[5137,5132,4795]);
  assert.equal(altas[2].reparto,'empresa');
  assert.equal(altas[2].datos.total,412.03);
  assert.match(await page.locator('#facRevisionTitulo').textContent(),/· 0$/);
  assert.deepEqual(errores,[]);

  // Un fallo de montaje posterior tampoco habilita el envío nativo.
  await page.evaluate(()=>{
   window.facPrepararModalRevision=()=>{throw new Error('Fallo de montaje de prueba');};
   void window.facRevisionRecepcion(5137);
  });
  await page.waitForFunction(()=>document.querySelector('#revOriginal img')?.naturalWidth>0,null,{timeout:5000});
  await page.locator('#revForm').evaluate(form=>form.requestSubmit());
  assert.equal(page.url(),url);
  assert.equal(altas.length,3);
  assert.deepEqual(errores,[]);
 }finally{
  await navegador?.close();
  await new Promise(resolve=>server.close(resolve));
 }
});


test('Qué hago hoy enlaza la compra y el mes exactos y queda al día al refrescar', {timeout:30000}, async t=>{
 let chromium;
 try {({chromium}=await import(process.env.GUIA_PLAYWRIGHT||'playwright'));}
 catch(e){
  if(e.code!=='ERR_MODULE_NOT_FOUND'||process.env.GUIA_PLAYWRIGHT)throw e;
  return t.skip('Playwright no está instalado. Usa GUIA_PLAYWRIGHT para ejecutar la prueba.');
 }
 const app=express(),raiz=fileURLToPath(new URL('../public/',import.meta.url));
 const html=readFileSync(raiz+'panel/index.html','utf8')
  .replace('<head>','<head><base href="/panel/">')
  .replace('<script src="/auth.js"></script>','<script>window.requireRole=async()=>null;window.fueraDeSesion=async()=>false</script>');
 app.get('/prueba',(_req,res)=>res.type('html').send(html));app.use(express.static(raiz));
 const server=app.listen(0,'127.0.0.1');await once(server,'listening');
 let navegador;
 try{
  navegador=await chromium.launch({executablePath:process.env.GUIA_CHROME||undefined,headless:true});
  const page=await navegador.newPage();
  const origen='http://127.0.0.1:'+server.address().port;
  const errores=[];
  page.on('pageerror',e=>errores.push(e.message));
  await page.route('**/*',route=>new URL(route.request().url()).origin===origen?route.continue():route.abort());
  await page.goto(origen+'/prueba');
  const cargar=async(resuelto)=>page.evaluate(async resuelto=>{
   USER={rol:'contabilidad',modulos:['facturas','bancos','productos']};
   document.querySelector('#root').innerHTML='<main id="view"></main>';
   window.apiRaw=async url=>{
    if(url.startsWith('/api/facturas/revisar-hoy?'))return {total:resuelto?0:1};
    if(url==='/api/bancos')return {empresas:['SLU'],cuentas:[{id:2,banco:'CaixaBank',ultimos4:'2210',empresa:'SLU'}]};
    if(url.startsWith('/api/bancos/estado'))return {data:[{cuenta_id:2,mes:'2026-11',total:1,resueltos:resuelto?1:0,sin_extracto:0}]};
    if(url.startsWith('/api/facturas/proveedores-duplicados'))return {grupos:[]};
    if(url.startsWith('/api/facturas/diccionario'))return {totalPendientes:0};
    throw Error(url);
   };
   window.api=async()=>({pendientes:0});
   window.banMesesRecientes=()=>['2026-11','2026-12'];
   await window.loadContabilidadHoy();
  },resuelto);
  await cargar(false);
  assert.equal(await page.getByRole('link',{name:'Revisar 1 compra'}).getAttribute('href'),'#facturas/facturas?pendientes=1');
  assert.equal(await page.getByRole('link',{name:'Revisar 1 movimiento del banco'}).getAttribute('href'),'#bancos/cuenta?cuenta=2&mes=2026-11&pendientes=1');
  await cargar(true);
  await page.getByText('Todo al día',{exact:true}).waitFor();
  assert.deepEqual(errores,[]);
 }finally{
  await navegador?.close();
  await new Promise(resolve=>server.close(resolve));
 }
});
