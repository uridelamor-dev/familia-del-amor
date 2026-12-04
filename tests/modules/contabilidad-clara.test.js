import test from 'node:test';
import assert from 'node:assert/strict';
import {proponerLocalCompra,validarReglasLocal} from '../../src/modules/facturas/reglas-local-compra.js';
import {ivaAlRegistrar} from '../../src/modules/facturas/iva.js';
import {datosRevision} from '../../src/modules/facturas/validacion-lectura.js';
import {tipoConReglaProveedor,tipoPorTitulo} from '../../src/modules/facturas/tipo-documento.js';
import {CAMBIOS_TOTAL_SCHEMA} from '../../src/modules/facturas/cambios-total.js';
import {conEsquema,disponible,motivoSalto} from '../helpers/pgtmp.js';

test('la dirección de entrega propone local solo si pertenece al titular',()=>{
 const local=(nif_receptor,direccion_entrega)=>proponerLocalCompra({nif_receptor,direccion_entrega}).local;
 assert.equal(local('B70799135','Carrer de la Muralla, 28, Blanes'),'La Tapeta - Blanes');
 assert.equal(local('B70799135','Av. Sant Francesc 7'),'La Tapeta - Girona');
 assert.equal(local('46535781L','Camí Ral 6, Tordera'),'La Tapa Ibérica - Tordera');
 assert.equal(local('46533801V','Camí Ral 8, Tordera'),"Botiga d'en Mateu - Tordera");
 assert.equal(local('46533801V','Camí Ral 6, Tordera'),null);
 assert.equal(local('77620565G',null),'Oficina');
 assert.throws(()=>validarReglasLocal([['B70799135','Camí Ral 6','Tribeca - Palafolls']]));
 assert.equal(proponerLocalCompra({nif_receptor:'B70799135',direccion_entrega:'Carrer Nou 25'},
  validarReglasLocal([['B70799135','Nou 25','La Tapeta - Girona']])).local,'La Tapeta - Girona');
});
test('el desglose de dos IVA y el seguro sin IVA se guardan desde el registro',()=>{
 const f={tipo:'factura',base_imponible:100,cuota_iva:15.5,total:115.5};
 const partes=[{tipo:10,base:50,cuota:5},{tipo:21,base:50,cuota:10.5}];
 const [raw,estado]=ivaAlRegistrar(f,partes);
 assert.equal(estado,'ok');assert.deepEqual(JSON.parse(raw),partes);
 const seguro=datosRevision({tipo:'factura',base_imponible:100,cuota_iva:0,porcentaje_iva:0,otros_cargos:8,total:108},{iva_desglose:[{tipo:0,base:100,cuota:0}]});
 assert.deepEqual(JSON.parse(ivaAlRegistrar(seguro,seguro.iva_desglose)[0]),[{tipo:0,base:100,cuota:0}]);
});
test('un abono explícito queda firmado y solo los tickets con regla pasan a entregas',()=>{
 const d=datosRevision({tipo:'factura'},{tipo:'abono',base_imponible:60,cuota_iva:12.60,total:72.60,iva_desglose:[{tipo:21,base:60,cuota:12.60}]});
 assert.equal(d.tipo,'factura');assert.equal(d.total,-72.6);assert.equal(d.iva_desglose[0].cuota,-12.6);
 assert.equal(tipoConReglaProveedor('ticket',{factura_tickets_mensual:'si'}),'albaran');
 assert.equal(tipoConReglaProveedor('ticket',{}),'ticket');
 assert.equal(tipoPorTitulo({tipo:'factura',titulo_documento:'Factura simplificada'}),'ticket');
 assert.equal(tipoPorTitulo({tipo:'factura',titulo_documento:'Abono'}),'abono');
});
test('PostgreSQL: el historial registra retiros y correcciones sin contar entregas ni vínculos',async t=>{
 if(!await disponible()){t.skip(motivoSalto());return;}
 const db=await conEsquema();
 try {
  await db.raw(`CREATE TABLE facturas(id integer,tipo text,dup_estado text,total numeric,fecha text,local text,empresa text,
   proveedor text,numero_factura text,conciliado_con text);`);
  await db.raw(CAMBIOS_TOTAL_SCHEMA);
  await db.raw(CAMBIOS_TOTAL_SCHEMA);
  await db.raw(`INSERT INTO facturas VALUES
   (1,'factura',NULL,121,'2026-12-01','Girona','SLU','Proveedor','A',NULL),
   (2,'albaran',NULL,121,'2026-12-01','Girona','SLU','Proveedor','B',NULL);
   UPDATE facturas SET conciliado_con='1' WHERE id=2;
   UPDATE facturas SET conciliado_con='[2]' WHERE id=1;
   UPDATE facturas SET total=122 WHERE id=1;
   DELETE FROM facturas WHERE id=1;`);
  const cambios=await db.all('SELECT motivo,importe_antes,importe_despues FROM compras_cambios_total ORDER BY id');
  assert.deepEqual(cambios.map(x=>[x.motivo,x.importe_antes,x.importe_despues]),
   [['Compra registrada',null,'121'],['Importe corregido','121','122'],['Documento retirado','122',null]]);
 }finally{await db.fin();}
});
