import {test} from 'node:test';
import assert from 'node:assert/strict';
import {identidadRevisionManual, aplicarAliasComercial} from '../../src/modules/facturas/proveedor-fiscal.js';
import {aplicarEvidenciaCompra, claseNoCompra} from '../../src/modules/facturas/evidencia-cabecera.js';
import {contextoIdentidadAuto, emisorEurocompteEventos, emisorEurocompteVerificado, identificarAuto} from '../../src/modules/facturas/autoregistro-identidad.js';
import {fechaParaAutoRegistro} from '../../src/modules/facturas/autoregistro.js';
import {calcularRepartoCompra} from '../../src/modules/facturas/imputacion-compras.js';
import {instruccionRevision} from '../../src/modules/facturas/motivos-revision.js';

test('4795 y 4484 · Los repartos conservan cada céntimo',()=>{
 for(const [id,total] of [[4795,412.03],[4484,289.19]]){
  const p=calcularRepartoCompra({total,locales:['Blanes','Lloret'],criterio:'ventas',ventas:[{local:'Blanes',ventas:140},{local:'Lloret',ventas:60}]});
  assert.equal(p.partes.reduce((s,p)=>s+p.centimos,0),Math.round(total*100),String(id));
 }
});
test('4719 y 4615 · El NIF de la ficha manda cuando el de la lectura es del receptor',()=>{
 for(const variante of ['B70799135','B70789135','B7079913S','B70379915','B07989135']){
  const d=identidadRevisionManual({},{proveedor:'Bellod',nif_proveedor:variante},'B08716300');
  assert.equal(d.nif_proveedor,'B08716300');
  assert.equal(d.nif_receptor,'B70799135');
 }
 assert.equal(aplicarAliasComercial({proveedor:'Gros Mercat'}).proveedor,'Gros Mercat');
});
test('4971 · Viva la Pepa es el receptor de Eurocompte aunque esté en el campo del emisor',()=>{
 const lectura={proveedor:'VIVA LA PEPA',nif_proveedor:'B13834312',nombre_receptor:'Eurocompte',nif_receptor:'B17972860'};
 const contexto=contextoIdentidadAuto([{proveedor:'Eurocompte',nif:'B17972860'}]);
 const destino=identificarAuto(lectura,lectura,contexto);
 assert.equal(destino.receptor,'B13834312');
 assert.equal(destino.proveedor,'Eurocompte');
 assert.equal(destino.nif,'B17972860');
 assert.equal(destino.grupo,false);
});
test('4723 · El total rotulado de Consigel prevalece sobre el de una página intermedia',()=>{
 const d=aplicarEvidenciaCompra({tipo:'factura',total:440.75,numero_factura:'31/12/26'},'Página 1\nSubtotal 440,75 €\nPágina de totales\nTotal factura 621,72 €');
 assert.equal(d.total,621.72);
 assert.equal(d.numero_factura,null);
});
test('4838, 4428 y 5135 · La lectura descarta IBAN, identificadores y fechas como folio; Coca-Cola usa Nº documento',()=>{
 for(const numero_factura of ['ES12 1234 5678 9012 3456 7890','R.I.P.: D-70299135','04.12.2026','430.0000123','COPIA','1234ABC']){
  assert.equal(aplicarEvidenciaCompra({tipo:'factura',numero_factura}).numero_factura,null,numero_factura);
 }
 const d=aplicarEvidenciaCompra({tipo:'factura',proveedor:'Coca-Cola',titulo_documento:'NOTA ENTREGA/CRÉDITO',numero_factura:'COPIA'},'NOTA ENTREGA/CRÉDITO\nNº documento 4412345678\nFACTURA MENSUAL');
 assert.equal(d.tipo,'albaran');
 assert.equal(d.numero_factura,'4412345678');
});
test('4434 y 4543 · No se usa fecha auxiliar y se contrasta el año y el mes con la recepción',()=>{
 assert.equal(aplicarEvidenciaCompra({tipo:'factura',fecha:'2027-01-15',evidencia_fecha:{etiqueta:'Fecha de pedido'}}).fecha,null);
 assert.equal(fechaParaAutoRegistro('2025-04-12','2026-12-13','2026-12-13').fecha,'2026-12-04');
 const d=aplicarEvidenciaCompra({tipo:'ticket',total:10.4,porcentaje_iva:10,iva_desglose:[{base:10,tipo:4,cuota:.4}]});
 assert.equal(d.porcentaje_iva,4);
});
test('2326 · Se muestra una sola causa al faltar la segunda página',()=>{
 const f={estado:'revision',resultado:{datos:{cobertura:{numeracion_impresa:{total:2,visibles:[1]}}},avisos:[{campo:'lineas',texto:'Duda en la lectura'}]}};
 assert.deepEqual(instruccionRevision(f),{grupo:'Pedir foto o página',texto:'Falta la página 2',pagina:2});
});
test('Solo se apartan encabezados informativos inequívocos',()=>{
 assert.equal(claseNoCompra({titulo_documento:'Open Items',total:121}), 'Reclamación de facturas vencidas');
 assert.equal(claseNoCompra({titulo_documento:'Etiqueta de transporte'}), 'Etiqueta de transporte');
 assert.equal(claseNoCompra({titulo_documento:'Nota de pedido',total:25}), null);
});

test('4795 y 5163 recuperan el emisor confirmado solo para la referencia 2603459',()=>{
 const leida={proveedor:'DEL AMOR URIEL, S.L.U.',nif_proveedor:'B70799135',numero_factura:'2603459'};
 const emisor={proveedor:'ASSESSORIA EUROCOMPTE',nif_proveedor:'B17972860',nif_receptor:'B70799135'};
 for(const id of [4795,5163])assert.deepEqual(emisorEurocompteVerificado(id,[leida,leida]),emisor);
 assert.equal(emisorEurocompteVerificado(5164,[leida]),null);
 assert.equal(emisorEurocompteVerificado(4795,[leida,{...leida,numero_factura:'2603460'}]),null);
});

test('5137, 5138 y 5139: el NIF B70190135 se trata como receptor',()=>{
 for(const id of [5137,5138,5139]){
  const proveedor=id===5139?'TTT':'Bon Pa';
  const contexto=contextoIdentidadAuto([{proveedor,nif:'B60599461'}]);
  const lectura={proveedor,nif_proveedor:'B70190135'};
  const identidad=identificarAuto(lectura,lectura,contexto);
  assert.equal(identidad.receptor,'B70799135');
  assert.equal(identidad.nif,'B60599461');
  assert.equal(identidad.conflicto,false);
  assert.equal(identidad.grupo,false);
 }
});

test('4796 y 4971 requieren el NIF receptor de Viva la Pepa, incluso con emisor invertido',()=>{
 const lectura={proveedor:'VIVA LA PEPA',nif_proveedor:'B13834312',nombre_receptor:'ASSESSORIA EUROCOMPTE',nif_receptor:'B17972860'};
 const resultado=identificarAuto(lectura,lectura);
 assert.equal(resultado.eventos.nif,'B13834312');
 assert.equal(resultado.proveedor,'ASSESSORIA EUROCOMPTE');
 assert.equal(resultado.nif,'B17972860');
 for(const id of [4796,4971])assert.deepEqual(emisorEurocompteEventos(id,[lectura]),{
  proveedor:'ASSESSORIA EUROCOMPTE',nif_proveedor:'B17972860',nif_receptor:'B13834312'});
 assert.equal(emisorEurocompteEventos(4971,[{proveedor:'VIVA LA PEPA',nif_proveedor:'B13834312'}]),null);
 assert.equal(identificarAuto({...lectura,nif_proveedor:null},{...lectura,nif_proveedor:null}).eventos,null);
});

test('un NIF válido ajeno impide el aviso de empresa propia por parecido del nombre',async()=>{
 const {comprobarRevisionHumana}=await import('../../facturas.js');
 const datos={tipo:'factura',proveedor:'DEL AMOR URIEL SERVICIOS',nif_proveedor:'B17972860',fecha:'2026-12-10',numero_factura:'26-01',base_imponible:100,cuota_iva:21,porcentaje_iva:21,total:121};
 const avisos=await comprobarRevisionHumana(datos,{dbAll:async sql=>sql.includes('facturas_locales')?[{empresa:'DEL AMOR URIEL SLU',cif:'B70799135'}]:[]});
 assert.ok(!avisos.some(a=>a.texto.includes('empresa propia')));
});

import {categoriasHeredadas} from '../../src/modules/facturas/categorias.js';

test('la categoría se propone por NIF si el maestro no contiene categorías contradictorias',()=>{
 const fiscal='A17101882', categoria={categoria:'Carne y aves',subcategoria:'Huevos'};
 const fichas=[{nif:fiscal,proveedor:'Avícola',categorias:[categoria]},
  {nif:fiscal,proveedor:'Avícola Sant Jordi',categorias:[]}];
 assert.deepEqual(categoriasHeredadas(fichas).get(fiscal).categorias,[categoria]);
 assert.equal(categoriasHeredadas([...fichas,{nif:fiscal,proveedor:'Otro',categorias:[{categoria:'Bebidas'}]}]).has(fiscal),false);
});


test('solo aparta el NIF OCR inválido cuando ambas lecturas identifican la misma ficha',()=>{
 const base={proveedor:'Bodegas Bellod S.L.',nif_receptor:'B70799135'};
 const maestro=contextoIdentidadAuto([{proveedor:base.proveedor,nif:'B08716300'}]);
 const correcta={...base,nif_proveedor:'B08716300'};
 const sinEvidencia={...base,nif_proveedor:'B08716301'};
 const recuperada=identificarAuto(correcta,sinEvidencia,maestro);
 assert.equal(recuperada.nif,'B08716300');
 assert.equal(recuperada.conflicto,false);
 assert.equal(identificarAuto(correcta,{...sinEvidencia,
  evidencia_emisor:{nif_literal:'B08716301',ubicacion_nif:'Pie fiscal del proveedor'}},maestro).conflicto,true);
 assert.equal(identificarAuto(correcta,{...base,nif_proveedor:'A17371758'},maestro).conflicto,true);
});

test('la descripción de Tallatemps se conserva solo si corresponde al texto original',async()=>{
 const {comprobarNombresLineas}=await import('../../src/modules/facturas/evidencia-cabecera.js');
 const linea=descripcion=>({descripcion,descripcion_literal:descripcion,cantidad:1});
 const [primera,segunda,tercera]=comprobarNombresLineas(
  [linea('Cebolla'),linea('Uvas blancas'),linea('Tomos umates')],'Zanahoria 1 4,25\nCebolla 1 4,45\nTomate 1 3,70');
 assert.equal(primera.descripcion,'Cebolla');
 assert.equal(segunda.descripcion,null);
 assert.equal(tercera.lectura_dudosa,true);
 assert.equal(comprobarNombresLineas([{...linea('Cebolla'),lectura_dudosa:true}])[0].descripcion,null);
});

test('diferencias entre bases rebasan el umbral en euros o en porcentaje',async()=>{
 const {diferenciaAlbaranesRelevante}=await import('../../src/modules/facturas/albaranes-vinculos.js');
 assert.equal(diferenciaAlbaranesRelevante(1000,2.01),true);
 assert.equal(diferenciaAlbaranesRelevante(50,-0.51),true);
 assert.equal(diferenciaAlbaranesRelevante(200,2),false);
 assert.equal(diferenciaAlbaranesRelevante(200,null),false);
});
