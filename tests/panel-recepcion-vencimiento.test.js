import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../public/panel/app.js',import.meta.url),'utf8');
const start=source.indexOf('async function facRevisionRecepcion(id)');
const fn=source.slice(start,source.indexOf('async function facReintentarRecepcion',start));
async function abrir({fallo=false,borrador=null,registro='registrado'}={}) {
 const elements=new Map();let html='',cerrados=0;const writes=[],errors=[];
 const crearElemento=()=>({
  style:{},classList:{add(){}},value:'',checked:false,textContent:'',children:[],
  append(){},prepend(){},before(){},after(){},closest(){return this;},
  addEventListener(){},insertAdjacentHTML(){},setAttribute(){},removeAttribute(){},querySelector:get,querySelectorAll(){return [];},
 });
 function get(selector){
  if(!elements.has(selector))elements.set(selector,crearElemento());
  return elements.get(selector);
 }
 const pie=get('#revMasOpciones');
 const acciones=[];
 pie.append=boton=>acciones.push(boton);
 const ov={isConnected:true,querySelector:s=>s==='#revForm .toolbar'?null:get(s),insertAdjacentHTML(){}};
 const ctx=vm.createContext({setTimeout,clearTimeout,document:{createElement:crearElemento},apiRaw:async()=>({data:{id:205,estado:'revision',resultado:{borrador,datos:{tipo:'factura',proveedor:'Cerezo',fecha:'2026-10-07',vencimiento:'2026-10-07'},segunda:{vencimiento:'2026-12-06'},avisos:[{texto:'Las dos lecturas no coinciden en vencimiento.'}]}}}),
  modal:(_title,markup)=>{html=markup;for(const m of markup.matchAll(/<input id="([^"]+)"[^>]*value="([^"]*)"/g))get('#'+m[1]).value=m[2];get('#revTipo').value='factura';return ov;},
  esc:v=>String(v),facPrepararModalRevision(){},fetch:async()=>({ok:false}),token:()=>'',facSelectorProveedor(){},nombreCortoLocal:v=>v,facLineasRecepcion:()=>()=>null,
  apiSend:async(...args)=>{writes.push(args);if(fallo)throw Error('Comprueba el vencimiento');return {estado:registro};},toast:m=>errors.push(m),facTerminarRevision:async()=>cerrados++});
 const helpers=source.slice(source.indexOf('function facDecimalRevision('),source.indexOf('function facLineasRecepcion('));
 vm.runInContext(source.slice(source.indexOf('function facResumenIvaMultiple('),source.indexOf('function facEditorIva('))+helpers+fn,ctx);await ctx.facRevisionRecepcion(205);
 assert.deepEqual(errors,[]);
 assert.ok(acciones.some(b=>b.textContent==='Dejar en espera de confirmación'));
 return {get,html,writes,cerrados:()=>cerrados};
}
test('recepción muestra fecha opcional y la indicación para buscarla en el original',async()=>{
 const a=await abrir();
 const input=a.html.match(/<input id="rev-vencimiento"[^>]*>/)?.[0];
 assert.ok(input);assert.match(input,/type="date"/);assert.doesNotMatch(input,/required/);
 assert.match(input,/value="2026-10-07"/);assert.doesNotMatch(a.html,/Segunda lectura/);
 assert.match(a.html,/Déjalo vacío si el original no indica una fecha/);
});
test('corregir vencimiento envía la fecha escrita y cierra tras confirmar',async()=>{
 const a=await abrir();a.get('#rev-vencimiento').value='2026-12-06';a.get('#revConfirmado').checked=true;
 await a.get('#revForm').onsubmit({preventDefault(){},submitter:{disabled:false}});
 assert.equal(a.writes[0][1],'/api/facturas/recepciones/205/revision');
 assert.equal(a.writes[0][2].datos.vencimiento,'2026-12-06');assert.equal(a.writes[0][2].confirmado,true);assert.equal(a.cerrados(),1);
});
test('quitar fecha no impresa envía null sin inventar fecha de contado',async()=>{
 const a=await abrir();a.get('#rev-vencimiento').value='';
 await a.get('#revForm').onsubmit({preventDefault(){},submitter:{disabled:false}});
 assert.equal(a.writes[0][2].datos.vencimiento,null);
});
test('si el servidor rechaza, conserva corrección y permite reintentar',async()=>{
 const a=await abrir({fallo:true});a.get('#rev-vencimiento').value='2026-12-06';const submitter={disabled:false};
 await a.get('#revForm').onsubmit({preventDefault(){},submitter});
 assert.equal(a.get('#rev-vencimiento').value,'2026-12-06');assert.equal(a.get('#revError').textContent,'Comprueba el vencimiento');
 assert.equal(submitter.disabled,false);assert.equal(a.cerrados(),0);
});

test('recupera el borrador al abrir y guarda los cambios antes de salir',async()=>{
 const a=await abrir({borrador:{datos:{tipo:'factura',proveedor:'Cerezo',vencimiento:'2026-12-06'}}});
 assert.equal(a.get('#rev-vencimiento').value,'2026-12-06');
 a.get('#rev-vencimiento').value='2026-12-07';
 await a.get('#revGuardarSalir').onclick();
 assert.equal(a.writes[0][1],'/api/facturas/recepciones/205/borrador');
 assert.equal(a.writes[0][2].datos.vencimiento,'2026-12-07');
 assert.equal(a.cerrados(),1);
});


test('Dejar para más tarde sale aunque haya un campo incompleto',async()=>{
 const a=await abrir({fallo:true});
 a.get('#rev-numero_factura').value='2026019549';
 await a.get('#revGuardarSalir').onclick();
 assert.equal(a.writes[0][2].incompleto,true);
 assert.equal(a.cerrados(),1);
});

test('Registrar envía la selección y todos los cambios en una sola petición',async()=>{
 const a=await abrir();
 a.get('#revLocal').value='Blanes';
 a.get('#revRepartoEmpresa').checked=false;
 a.get('#rev-proveedor').value='Jamón Cerezo';
 a.get('#rev-nif_proveedor').value='B60599461';
 a.get('#rev-total').value='121,00';
 await a.get('#revForm').onsubmit({preventDefault(){},submitter:{disabled:false}});
 assert.equal(a.writes.length,1);
 assert.equal(a.writes[0][2].local,'Blanes');
 assert.equal(a.writes[0][2].datos.proveedor,'Jamón Cerezo');
 assert.equal(a.writes[0][2].datos.nif_proveedor,'B60599461');
 assert.equal(a.writes[0][2].datos.total,121);
});

test('elegir Jamón Cerezo del maestro completa el NIF en el formulario',async()=>{
 const iniciar=source.indexOf('function facSelectorProveedor(');
 const funcion=source.slice(iniciar,source.indexOf('function facMarcarVacios(',iniciar));
 const botones=[];
 const nodo=()=>({value:'',classList:{add(){}},addEventListener(){},setAttribute(){},insertAdjacentElement(){},focus(){},dispatchEvent(){}});
 const proveedor=nodo(),nif=nodo(),lista=nodo(),q=nodo();
 const selector=(s,m)=>({querySelector:k=>m[k]||nodo(),querySelectorAll:()=>[],remove(){},...s});
 const ov=selector({}, {'#rev-proveedor':proveedor,'[data-fic="nif"], [data-pf="nif"], #hist-nif, #rev-nif_proveedor':nif});
 proveedor.removeAttribute=()=>{};
 const ctx=vm.createContext({facFechasEditables(){},Event,esc:String,ic:()=>'',toast:assert.fail,
  document:{createElement:tag=>{const el=nodo();if(tag==='button')botones.push(el);return el;}},
  apiRaw:async()=>({detalles:[{nombre:'Jamón Cerezo',nif:'B60599461'}]}),
  modal:()=>selector({}, {'#elegirProveedorQ':q,'#elegirProveedorLista':lista})
 });
 vm.runInContext(funcion,ctx);
 ctx.facSelectorProveedor(ov,'#rev-proveedor',{soloReferencia:true});
 await botones[0].onclick();
 lista.onclick({target:{closest:()=>({dataset:{elegir:'Jamón Cerezo'}})}});
 assert.equal(proveedor.value,'Jamón Cerezo');
 assert.equal(nif.value,'B60599461');
 assert.equal(ov._proveedorMaestro,'Jamón Cerezo');
});
