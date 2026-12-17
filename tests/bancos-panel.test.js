import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
test('seleccionar titular solo ofrece sus cuentas y borra la vista anterior',async()=>{
 const nodos=new Map();const nodo=id=>{if(!nodos.has(id))nodos.set(id,{innerHTML:'',checked:false});return nodos.get(id);};
 const peticiones=[];const ctx=vm.createContext({CURRENT:'bancos',Date,location:{hash:''},document:{getElementById:nodo,querySelectorAll:()=>[]},esc:s=>String(s),fechaCorta:String,toast:()=>{},apiRaw:async ruta=>{
  peticiones.push(ruta);return ruta==='/api/bancos'?{empresas:['Empresa A','Empresa B'],cuentas:[{id:1,empresa:'Empresa A',nombre:'Cuenta A',ultimos4:'1111'},{id:2,empresa:'Empresa B',nombre:'Cuenta B',ultimos4:'2222'}],categorias:[]}:{data:[],importaciones:[],cobertura:[{desde:'2026-11-16',hasta:'2026-11-30',cubierto:false}]};
 }});
 vm.runInContext(fs.readFileSync(new URL('../public/panel/bancos.js',import.meta.url),'utf8'),ctx);
 await ctx.loadBancos();assert.doesNotMatch(nodo('view').innerHTML,/Cuenta A|Cuenta B/);
 await nodo('banEmpresa').onchange({target:{value:'Empresa A'}});assert.match(nodo('view').innerHTML,/Cuenta A/);assert.doesNotMatch(nodo('view').innerHTML,/Cuenta B/);assert.match(peticiones.at(-1),/cuenta=1/);
 assert.match(nodo('banCobertura').innerHTML,/Falta extracto.*2026-11-16.*2026-11-30/);
 await nodo('banEmpresa').onchange({target:{value:'Empresa B'}});assert.match(nodo('view').innerHTML,/Cuenta B/);assert.doesNotMatch(nodo('view').innerHTML,/Cuenta A/);assert.match(peticiones.at(-1),/cuenta=2/);
});
test('asistente empieza por titular sin exigir filtros y conserva el mismo modal',()=>{
 const nodos=new Map();const nodo=id=>{if(!nodos.has(id))nodos.set(id,{value:'',innerHTML:''});return nodos.get(id);};
 const box={innerHTML:'',querySelector:nodo};let modales=0;
 const ctx=vm.createContext({Date,esc:String,modal:()=>{modales++;return {classList:{add(){}},querySelector:()=>box};}});
 vm.runInContext(fs.readFileSync(new URL('../public/panel/bancos.js',import.meta.url),'utf8'),ctx);
 vm.runInContext("BANCO.config={cuentas:[{id:1,empresa:'Empresa A',nombre:'Principal'}],empresas:['Empresa A']};banImportar()",ctx);
 assert.match(box.innerHTML,/1 de 6/);nodo('select').value='Empresa A';nodo('#banSiguiente').onclick();
 assert.match(box.innerHTML,/2 de 6/);assert.match(box.innerHTML,/Principal/);assert.equal(modales,1);
 const periodo=ctx.banPeriodo('prueba','2026-09');assert.match(periodo,/Septiembre/);assert.doesNotMatch(periodo,/<input/);
});

test('asistente pide el intervalo una vez y lo conserva al volver atrás',async()=>{
 const nodos=new Map();
 const nodo=id=>{
  if(!nodos.has(id))nodos.set(id,{value:'',files:[],innerHTML:''});
  return nodos.get(id);
 };
 const box={innerHTML:'',querySelector:nodo,querySelectorAll:()=>[]};
 nodo('h3').insertAdjacentHTML=(_,html)=>{box.innerHTML+=html;};
 const peticiones=[];
 const ctx=vm.createContext({
  Date,TextDecoder,esc:String,fechaLarga:String,
  modal:()=>({classList:{add(){}},querySelector:()=>box}),
  apiSend:async(_,ruta,datos)=>{
   peticiones.push({ruta,datos});
   if(ruta.endsWith('/columnas'))return {filas:[['Movimientos de la cuenta','','','','',''],['Importes expresados en euros','','','','',''],['Fecha','Fecha valor','Movimiento','Más datos','Importe','Saldo']],periodo:{desde:'2026-11-29',hasta:'2026-12-02'}};
   return {id:'extracto',desde:datos.desde,hasta:datos.hasta,muestra:[]};
  }
 });
 vm.runInContext(fs.readFileSync(new URL('../public/panel/bancos.js',import.meta.url),'utf8'),ctx);
 vm.runInContext("BANCO.config={cuentas:[{id:1,empresa:'Empresa A',nombre:'Principal'}]};BANCO.cuenta=1;banImportar(true)",ctx);
 const clic=selector=>nodo(selector).onclick({target:{}});
 assert.match(box.innerHTML,/3 de 6 · Archivo/);
 assert.doesNotMatch(box.innerHTML,/<select[^>]+(?:Mes|Ano)/);
 nodo('#banArchivo').files=[{name:'extracto.csv',size:22,arrayBuffer:async()=>Buffer.from('Fecha;Concepto;Importe')}];
 await clic('#banLeer');
 assert.match(box.innerHTML,/Desde<input type="date"[^>]*value="2026-11-29"/);
 assert.match(box.innerHTML,/Hasta<input type="date"[^>]*value="2026-12-02"/);
 clic('#banSiguiente');
 assert.match(nodo('[role="alert"]').textContent,/Indica la fecha/);
 nodo('#banDesde').value='2026-12-02';
 nodo('#banHasta').value='2026-11-29';
 clic('#banSiguiente');
 assert.match(nodo('[role="alert"]').textContent,/igual o posterior/);
 nodo('#banDesde').value='2026-11-28';
 nodo('#banHasta').value='2026-12-03';
 clic('#banSiguiente');
 assert.equal(nodo('#banCab').value,'2');
 assert.match(nodo('#banCols').innerHTML,/data-col="fecha"[^]*?<option value="0" selected>1 · Fecha</);
 assert.match(nodo('#banCols').innerHTML,/data-col="concepto"[^]*?<option value="2" selected>3 · Movimiento</);
 assert.match(nodo('#banCols').innerHTML,/data-col="importe"[^]*?<option value="4" selected>5 · Importe</);
 assert.match(nodo('#banCols').innerHTML,/data-col="saldo"[^]*?<option value="5" selected>6 · Saldo</);
 assert.equal(nodo('#banAtras').textContent,'Editar fechas');
 clic('#banAtras');
 assert.match(box.innerHTML,/value="2026-11-28"/);
 assert.match(box.innerHTML,/value="2026-12-03"/);
 clic('#banSiguiente');
 await clic('#banVista');
 const {ruta,datos}=peticiones.at(-1);
 assert.equal(ruta,'/api/bancos/previsualizar');
 assert.equal(datos.desde,'2026-11-28');
 assert.equal(datos.hasta,'2026-12-03');
 assert.equal(datos.mes,undefined);
 assert.match(box.innerHTML,/2026-11-28 – 2026-12-03/);
});

test('un cargo enlazado desde el cierre abre su cuenta una vez y permite cambiar de titular',async()=>{
 const nodos=new Map(), rutas=[], abiertos=[];
 const nodo=id=>{
  if(!nodos.has(id))nodos.set(id,{innerHTML:'',checked:false});
  return nodos.get(id);
 };
 const location={hash:'#bancos/revisar?cuenta=2&mes=2026-11&movimiento=42'};
 const ctx=vm.createContext({CURRENT:'bancos',Date,URLSearchParams,location,
  document:{getElementById:nodo,querySelectorAll:()=>[]},esc:String,fechaCorta:String,
  escribirUrl:vista=>{location.hash='#'+vista;},toast:()=>{},
  apiRaw:async ruta=>{
   rutas.push(ruta);
   if(ruta==='/api/bancos')return {empresas:['A','B'],cuentas:[
    {empresa:'A',nombre:'Cuenta A',id:1},{empresa:'B',nombre:'Cuenta B',id:2}],categorias:[]};
   return {data:[{id:42,fecha:'2026-11-03',importe:-1200,concepto:'Cargo',coincidencia_exacta:true}],importaciones:[]};
  },
 });
 vm.runInContext(fs.readFileSync(new URL('../public/panel/bancos.js',import.meta.url),'utf8'),ctx);
 ctx.banRevisar=m=>abiertos.push(m.id);
 await ctx.loadBancos();
 assert.match(rutas.at(-1),/cuenta=2&mes=2026-11/);
 assert.deepEqual(abiertos,[42]);
 assert.match(nodo('banMovimientos').innerHTML,/data-ban-ok="42">Confirmar</);
 await nodo('banEmpresa').onchange({target:{value:'A'}});
 assert.match(rutas.at(-1),/cuenta=1/);
 assert.deepEqual(abiertos,[42]);
});

test('cada estado bancario ofrece la acción correspondiente',()=>{
 const ctx=vm.createContext({Date});
 vm.runInContext(fs.readFileSync(new URL('../public/panel/bancos.js',import.meta.url),'utf8'),ctx);
 const cargo={importe:-1200};
 assert.equal(ctx.banEstado({...cargo,factura_id:7}).accion,'Ver facturas');
 assert.equal(ctx.banEstado({...cargo,propuesta_clara:{id:8}}).texto,'Coincidencia clara');
 assert.equal(ctx.banEstado({...cargo,coincidencias:2}).accion,'Comparar facturas');
 assert.equal(ctx.banEstado(cargo).accion,'Buscar factura');
 assert.equal(ctx.banEstado({...cargo,revisado:true,categoria:'Pago a proveedor'}).accion,'Buscar factura');
 assert.equal(ctx.banEstado({importe:1200}).accion,'Clasificar');
});

test('el buscador conserva la selección y solo permite confirmar un cargo que cuadra',async t=>{
 let Window;
 try {({Window}=await import(process.env.TEST_HAPPY_DOM_MODULE||'happy-dom'));} catch {}
 if(!Window)return t.skip('Configurar TEST_HAPPY_DOM_MODULE');
 const w=new Window({url:'http://localhost'});
 try {
  const calls=[];
  w.esc=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
  w.fechaCorta=String;
  w.modal=(_titulo,html)=>{
   const ov=w.document.createElement('div');ov.innerHTML=html;w.document.body.append(ov);return ov;
  };
  w.confirmModal=async()=>true;
  w.apiRaw=async url=>{
   calls.push(url);
   if(url.endsWith('/propuestas/43'))return {data:[],grupos:[{ids:[21,22],proveedor:'Lindamer',diferencia:0,motivo:'Mismo vencimiento',facturas:[
    {id:21,proveedor:'Lindamer',numero_factura:'LIN21',total:'18.00'},
    {id:22,proveedor:'Lindamer',numero_factura:'LIN22',total:'19.00'},
   ]}]};
   if(url.includes('/propuestas/'))return {data:[]};
   return {data:[
    {id:21,proveedor:'Lindamer',numero_factura:'LIN21',total:'18.00'},
    {id:22,proveedor:'Lindamer',numero_factura:'LIN22',total:'19.00'},
   ]};
  };
  w.apiSend=async (metodo,url,body)=>{calls.push({metodo,url,body});return {};};
  w.eval(fs.readFileSync(new URL('../public/panel/bancos.js',import.meta.url),'utf8')+
   "\nBANCO.config={categorias:['Por revisar']}; banCargar=async()=>{};");
  await w.banRevisar({id:42,fecha:'2026-09-30',concepto:'IND.LINDAMER',importe:-3700});
  const buscar=w.document.querySelector('#banBuscar');
  buscar.querySelector('[name="q"]').value='Lindamer';
  await buscar.onsubmit({preventDefault(){}});
  assert.match(calls.at(-1),/buscar-facturas\/42\?q=Lindamer/);
  const seleccionar=id=>w.document.querySelector('[data-ban-elegir="'+id+'"]').click();
  seleccionar(21);
  assert.match(w.document.querySelector('#banSeleccion [role="status"]').textContent,/Faltan/);
  assert.equal(w.document.querySelector('#banConfirmarSeleccion').disabled,true);
  seleccionar(22);
  assert.equal(w.document.querySelector('#banConfirmarSeleccion').disabled,false);
  assert.equal(calls.filter(c=>typeof c==='object').length,0);
  await w.document.querySelector('#banConfirmarSeleccion').onclick();
  assert.equal(calls.at(-1).url,'/api/bancos/conciliar');
  assert.deepEqual(JSON.parse(JSON.stringify(calls.at(-1).body)),{movimiento_id:42,factura_ids:[21,22],manual:true});
  await w.banRevisar({id:43,fecha:'2026-09-30',concepto:'IND.LINDAMER',importe:-3700});
  assert.equal(w.document.querySelector('#banClasificacionDetalle').open,false);
  const escrituras=calls.filter(c=>typeof c==='object').length;
  w.document.querySelector('[data-recibo="0"]').click();
  assert.equal(w.document.querySelectorAll('#banSeleccion [data-ban-quitar]').length,2);
  assert.match(w.document.querySelector('#banSeleccion [role="status"]').textContent,/Cuadra/);
  assert.equal(calls.filter(c=>typeof c==='object').length,escrituras);
  w.document.querySelector('#banSeleccion [data-ban-quitar="21"]').click();
  assert.equal(w.document.querySelector('#banConfirmarSeleccion').disabled,true);

 }finally{w.happyDOM.abort();}
});

test('Subir extracto abre el resumen y espera a Importar',async t=>{
 let Window;
 try {({Window}=await import(process.env.TEST_HAPPY_DOM_MODULE||'happy-dom'));} catch {}
 if(!Window)return t.skip('Configurar TEST_HAPPY_DOM_MODULE');
 const w=new Window({url:'http://localhost'});
 try{
  const calls=[],cuenta={id:1,banco:'Sabadell',ultimos4:'0150',empresa:'Uriel Del Amor Ayllón'};
  w.TextDecoder=TextDecoder;
  w.esc=x=>String(x??'');
  w.fechaCorta=String;
  w.toast=()=>{};
  w.modal=(_titulo,html)=>{
   const ov=w.document.createElement('div');ov.innerHTML=html;w.document.body.append(ov);return ov;
  };
  w.apiSend=async (_,url,body)=>{
   calls.push({url,body});
   if(url.endsWith('/detectar'))return {confianza:true,cuenta:{estado:'identificada',cuenta}};
   if(url.endsWith('/previsualizar'))return {id:'extracto',total:3,duplicados:1,desde:'2025-12-31',
    hasta:'2026-01-03',saldo:{cuadra:true,inicial:1500,final:1950},muestra:[]};
   return {nuevos:2,duplicados:1};
  };
  w.eval(fs.readFileSync(new URL('../public/panel/bancos.js',import.meta.url),'utf8')+
   "\nBANCO.config={importacionAutomatica:true};loadBancos=async()=>{};banImportar();");
  const input=w.document.querySelector('input[type="file"]');
  await input.onchange({target:{files:[{name:'prueba.csv',size:50,arrayBuffer:async()=>new TextEncoder().encode('Fecha;Concepto;Importe').buffer}]}});
  assert.match(w.document.body.textContent,/Sabadell.*0150/);
  assert.match(w.document.body.textContent,/31.*12.*2025|2025-12-31/);
  assert.match(w.document.body.textContent,/1 ya importados/);
  assert.deepEqual(calls.map(x=>x.url),['/api/bancos/detectar','/api/bancos/previsualizar']);
  assert.ok(w.document.querySelector('#banEditarAuto'));
  await w.document.querySelector('#banGuardarAuto').onclick();
  assert.equal(calls.at(-1).url,'/api/bancos/confirmar');
 }finally{w.happyDOM.abort();}
});
