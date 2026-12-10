import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const code=readFileSync(new URL('../public/panel/app.js',import.meta.url),'utf8');
const start=code.indexOf('function facCamposRevision('),end=code.indexOf('function facMarcarRevision(',start);
const ctx=vm.createContext({facRevisarTxt:p=>JSON.parse(p.revisar||'[]')});vm.runInContext(code.slice(code.indexOf('function facDecimalRevision('),code.indexOf('function facDesgloseRevision('))+code.slice(start,end),ctx);
const completo={proveedor:'P',nif:'B123',numero_factura:'1',fecha:'2026-01-01',tipo:'factura',base_imponible:0,cuota_iva:0,porcentaje_iva:0,total:0};
test('marca lo ausente y el local sugerido, pero no importes cero',()=>{
 const r=ctx.facCamposRevision({...completo,sugerido:{local:'Blanes'}});assert.deepEqual(Object.keys(r),['local']);
 assert.equal(Object.keys(ctx.facCamposRevision(completo,true)).length,0);
 assert.ok(ctx.facCamposRevision({...completo,proveedor:'',total:null},true).total);
});
test('relaciona descuadres y avisos con sus campos sin marcar todos',()=>{
 const r=ctx.facCamposRevision({...completo,base_imponible:100,total:50},true);
 assert.deepEqual(Object.keys(r),['base_imponible','cuota_iva','total']);
 assert.ok(ctx.facCamposRevision({...completo,fecha:'2026-02-31'},true).fecha);
 assert.ok(ctx.facCamposRevision({...completo,revisar:'["Este proveedor tiene un NIF distinto"]'},true).nif);
});

test('un albarán sin valorar conserva los importes vacíos y el cero sigue siendo un valor',()=>{
 const albaran={...completo,tipo:'albaran',base_imponible:null,cuota_iva:null,total:null};
 assert.equal(ctx.facCamposRevision(albaran,true).total,undefined);
 assert.ok(ctx.facCamposRevision({...albaran,tipo:'factura'},true).total);
 assert.equal(ctx.facDecimalRevision(''),null);
 assert.equal(ctx.facDecimalRevision('0,00'),0);
 assert.equal(ctx.facDecimalRevision('1.234,56'),1234.56);
 assert.throws(()=>ctx.facDecimalRevision('1.234,5,6'),/número válido/);
});

test('NIF presente y válido conserva la discrepancia de lectura sin mostrar avisos contradictorios',async()=>{
 const {guardarCorreccionRecepcion,verCorreccionRecepcion}=await import('../src/modules/facturas/revision-confirmaciones.js');
 const datos={tipo:'factura',nif_proveedor:'B63190037'};
 const segunda={...datos,nif_proveedor:null};
 const avisos=[
  {campo:'nif_proveedor',texto:'Falta el NIF del proveedor.'},
  {campo:'nif_proveedor',texto:'El NIF del proveedor tiene un formato o dígito de control no válido.'},
  {campo:'nif_proveedor',texto:'Revisa el identificador fiscal del proveedor (puede ser extranjero).'},
  {campo:'nif_proveedor',texto:'Las dos lecturas no coinciden en nif proveedor.'}
 ];
 const recepcion={estado:'revision',local:'Blanes',resultado:{datos,segunda,avisos}};
 assert.deepEqual(verCorreccionRecepcion(recepcion).avisos,[avisos[3]]);
 recepcion.resultado.borrador=guardarCorreccionRecepcion(recepcion.resultado,datos,{
  campos:['nif_proveedor'],autor:'Contabilidad',fecha:'2026-12-10'
 });
 assert.deepEqual(verCorreccionRecepcion(recepcion).avisos,[]);
 recepcion.resultado.borrador=guardarCorreccionRecepcion(recepcion.resultado,{nif_proveedor:'B63190036'},{});
 assert.deepEqual(verCorreccionRecepcion(recepcion).avisos.map(a=>a.texto),[
  'Comprueba el identificador fiscal del emisor en el original.',avisos[3].texto
 ]);
});
