import {test} from 'node:test';
import assert from 'node:assert/strict';
import {guardarDeshacerRevision,deshacerRevision} from '../../src/modules/facturas/deshacer-revision.js';
import {recordarProveedorRevision} from '../../src/modules/facturas/aprendizaje-revision.js';
function almacen(tipo='duplicado') {
 const antes={id:7,local:'Lloret',total:121,dup_estado:'pendiente',descartado_en:null,descartado_por:null};
 let fila={...antes,...(tipo==='duplicado'?{dup_estado:'distinta'}:{descartado_en:'2026-11-04',descartado_por:'Ana'})},registro;
 let updates=0;
 const q=async(sql,p)=>{
  if(sql.startsWith('SELECT *'))return {rows:fila?[fila]:[]};
  if(sql.startsWith('SELECT value'))return {rows:registro?[{value:registro}]:[]};
  if(sql.startsWith('INSERT INTO config(key,value) VALUES($1'))registro=p[1];
  if(sql.startsWith('UPDATE config'))registro=p[0];
  if(sql.startsWith('UPDATE facturas'))updates++;
  return {rows:[]};
 };
 return {q,antes,setFila:f=>fila=f,get fila(){return fila;},get updates(){return updates;}};
}
for(const tipo of ['duplicado','descarte'])test('deshacer '+tipo+' restaura una sola vez',async()=>{
 const a=almacen(tipo);const token=await guardarDeshacerRevision(a.q,{tipo,antes:[a.antes],autor:'Ana'});
 assert.equal((await deshacerRevision(a.q,{token,autor:'Ana',puedeAcceder:()=>true})).tipo,tipo);
 assert.equal(a.updates,1);
 await assert.rejects(deshacerRevision(a.q,{token,autor:'Ana',puedeAcceder:()=>true}),/Ya se ha deshecho/);
});
for(const caso of ['otro autor','sin acceso','modificado','eliminado'])test('deshacer bloquea '+caso,async()=>{
 const a=almacen();const token=await guardarDeshacerRevision(a.q,{tipo:'duplicado',antes:[a.antes],autor:'Ana'});
 if(caso==='modificado')a.setFila({...a.fila,total:500});
 if(caso==='eliminado')a.setFila(null);
 await assert.rejects(deshacerRevision(a.q,{token,autor:caso==='otro autor'?'Luis':'Ana',puedeAcceder:()=>caso!=='sin acceso'}));
 assert.equal(a.updates,0);
});
test('sincronización de Sheets no invalida deshacer',async()=>{
 const a=almacen();const token=await guardarDeshacerRevision(a.q,{tipo:'duplicado',antes:[a.antes],autor:'Ana'});
 a.setFila({...a.fila,sheet_synced:1,sheet_id:'hoja'});
 await deshacerRevision(a.q,{token,autor:'Ana',puedeAcceder:()=>true});assert.equal(a.updates,1);
});
test('aprendizaje requiere NIF válido y no reemplaza identidades en conflicto',async()=>{
 for(const [nif,existentes,esperado] of [['B12345678',[],false],['B12345674',[{proveedor:'Otro',nif:'ES-B12345674'}],false],['B12345674',[],true]]) {
  let escrituras=0;
  const q=async(sql)=>{if(sql.startsWith('INSERT'))escrituras++;return {rows:sql.startsWith('SELECT proveedor')?existentes:[]};};
  assert.equal(await recordarProveedorRevision(q,{proveedor:'Mera',nif,total:121,fecha:'2026-11-04'},'Ana'),esperado);
  assert.equal(escrituras,esperado?1:0);
 }
});

test('elige el NIF válido del maestro y evita el aviso por nombre tras confirmarlo',async()=>{
 const {nifFichaProveedor,aplicarAliasComercial}=await import('../../src/modules/facturas/proveedor-fiscal.js');
 const {avisosIdentidad}=await import('../../src/modules/facturas/identidad-documento.js');
 assert.equal(nifFichaProveedor({alias:'ESB6059461'}).invalido,'ESB6059461');
 assert.equal(nifFichaProveedor({ficha:'B60599461',alias:'ESB6059461'}).nif,'B60599461');
 assert.equal(nifFichaProveedor({ficha:'A17101882'}).nif,'A17101882');
 const datos={proveedor:'Jamón Cerezo',nif_proveedor:'B60599461'};
 const fichas=[{proveedor:'Cerezo',nif:datos.nif_proveedor}];
 assert.equal(avisosIdentidad(datos,fichas).length,1);
 assert.deepEqual(avisosIdentidad({...datos,_proveedorMaestro:true},fichas),[]);
 assert.equal(aplicarAliasComercial({proveedor:'Vila Foods'}).nif_proveedor,'B17391384');
 assert.equal(aplicarAliasComercial({proveedor:'Gros Mercat'}).nif_proveedor,'A17371758');
 assert.equal(aplicarAliasComercial({proveedor:'Draper'}).nif_proveedor,'B17016718');
});

test('un aviso de Bacusbier no se confunde con un documento con importes',async()=>{
 const {esAvisoFactura,aplicarEvidenciaCompra}=await import('../../src/modules/facturas/evidencia-cabecera.js');
 const aviso='Información Bacusbier. Revisen el documento en DOC bacusbier.com';
 assert.equal(esAvisoFactura(aviso,{}),true);
 assert.equal(esAvisoFactura(aviso,{total:121}),false);
 assert.equal(aplicarEvidenciaCompra({tipo:'albaran',numero_factura:'10074',codigo_cliente:'10074'},'Albarán nº 1-84139').numero_factura,'1-84139');
 assert.equal(aplicarEvidenciaCompra({tipo:'albaran',proveedor:'Bon Pa PX2003',numero_factura:'PX2003'}).numero_factura,null);
 assert.equal(aplicarEvidenciaCompra({tipo:'factura',numero_pedido:'8106404',numero_factura:'8106404'},'Factura nº 81069404').numero_factura,'81069404');
 const coca=aplicarEvidenciaCompra({tipo:'factura',titulo_documento:'Nota entr.',fecha:'2027-01-15',evidencia_fecha:{etiqueta:'Vencimiento'}},'Fecha de emisión 10.12.2026');
 assert.equal(coca.tipo,'albaran');
 assert.equal(coca.fecha,'2026-12-10');
});

test('el porte de Miralles y el cargo S.L. de DDI se leen aparte del catálogo',async()=>{
 const {separarCargosLeidos}=await import('../../src/modules/facturas/cargos-base.js');
 const miralles=separarCargosLeidos({porcentaje_iva:21,lineas:[{descripcion:'Portes',importe:88},{descripcion:'Envase de aceituna',importe:10}]});
 assert.deepEqual(miralles.cargos_base,[{descripcion:'Portes',importe:88,porcentaje_iva:21}]);
 assert.equal(miralles.lineas.length,1);
 const ddi=separarCargosLeidos({lineas:[],cargos_impresos:[{descripcion:'S.L.',importe:4.06,porcentaje_iva:21}]});
 assert.equal(ddi.cargos_base[0].importe,4.06);
});
