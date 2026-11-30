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
