import {test} from 'node:test';
import assert from 'node:assert/strict';
import {centimos,fechaBanco,leerCSV,normalizarExtracto,propuestas} from '../src/modules/bancos/importacion.js';
const mapa={fecha:0,concepto:1,importe:2,saldo:3,referencia:4,separador:';',decimal:',',formatoFecha:'dmy'};
test('CSV europeo: céntimos exactos, comillas, saltos, BOM y rechazos',()=>{
 assert.equal(centimos('-1.234,56'),-123456);assert.equal(centimos('(10,50)'),-1050);assert.equal(centimos('1,234.56','.'),123456);
 assert.throws(()=>centimos('12,345'));assert.throws(()=>centimos('12x'));assert.throws(()=>centimos('1,23.4'));
 assert.equal(fechaBanco('29/02/2024'),'2024-02-29');assert.throws(()=>fechaBanco('29/02/2025'));
 assert.deepEqual(leerCSV('\uFEFFa;b\r\n"un;texto";"dos\nlineas"'),[['a','b'],['un;texto','dos\nlineas']]);
 assert.throws(()=>leerCSV('a;"sin cerrar'));
});
test('importación conserva operaciones iguales, detecta errores y cargos separados',()=>{
 const texto='Fecha;Concepto;Importe;Saldo;Ref\n01/10/2026;Proveedor;-10,50;100,00;A\n01/10/2026;Proveedor;-10,50;100,00;A';
 const r=normalizarExtracto(texto,mapa);assert.equal(r.errores.length,0);assert.equal(r.movimientos.length,2);assert.notEqual(r.movimientos[0].huella,r.movimientos[1].huella);assert.equal(r.repetidos,2);
 assert.deepEqual(normalizarExtracto(texto,mapa).movimientos,r.movimientos);
 assert.equal(normalizarExtracto('Fecha;Concepto;Importe;Saldo;Ref\n31/02/2026;X;3,00;;',mapa).errores.length,1);
 const sep=normalizarExtracto('Fecha;Concepto;Debe;Haber\n01/10/2026;Prueba;15,00;\n02/10/2026;Abono;;20,00',{fecha:0,concepto:1,cargo:2,abono:3,separador:';'});
 assert.deepEqual(sep.movimientos.map(m=>m.importe),[-1500,2000]);
});
test('propuestas nunca cruzan empresas, albaranes ni dudosas y no inventan coincidencias',()=>{
 const m={empresa:'Empresa A',fecha:'2026-10-01',importe:-1500,concepto:'Pago FAC-1001 Proveedor'};
 const f={id:1,empresa:'Empresa A',fecha:'2026-09-10',total:15,numero_factura:'FAC-1001'};
 assert.equal(propuestas(m,[f])[0].puntuacion,3);
 for(const extra of [{empresa:'Empresa B'},{pagado:1},{fecha:'2026-03-28'},{fecha:'2026-10-02',vencimiento:'2026-10-03'},{total:15.01},{tipo:'albaran'},{dup_estado:'duda'},{dup_de:8}])assert.equal(propuestas(m,[{...f,...extra}]).length,0);
 assert.equal(propuestas({...m,importe:1500},[f]).length,0);
});

import {moduloDeRuta,modulosEfectivos} from '../src/modules/usuarios/permisos.js';
test('bancos respeta la restricción por módulo',()=>{assert.equal(moduloDeRuta('/api/bancos/confirmar'),'bancos');assert.equal(modulosEfectivos('marketing',null).includes('bancos'),false);assert.equal(modulosEfectivos('contabilidad',['facturas']).includes('bancos'),false);});

test('el extracto identifica Sabadell y conserva fechas anteriores al periodo impreso',async()=>{
 const {detectarExtracto}=await import('../src/modules/bancos/deteccion.js');
 const texto=['Consulta de movimientos','Cuenta: ES00 0081 0000 00 0000000150',
  'Titular: Uriel Del Amor Ayllón','Desde 01/01/2026 hasta 01/12/2026.',
  'F. Operativa;Concepto;F. Valor;Importe;Saldo','02/01/2026;Ingreso;04/01/2026;50,00;250,00',
  '31/12/2025;Cargo;02/01/2026;-15,00;200,00','Saldo final;;;250,00;250,00'].join('\n');
 const cuentas=[{id:1,banco:'Sabadell',ultimos4:'0150',empresa:'Uriel Del Amor Ayllón'},
  {id:2,banco:'CaixaBank',ultimos4:'2210',empresa:'Del Amor Uriel SLU'}];
 const d=detectarExtracto(texto,{cuentas,formato:'csv'});
 assert.equal(d.confianza,true);
 assert.equal(d.cuenta.cuenta.id,1);
 assert.equal(d.desde,'2025-12-31');
 assert.equal(d.periodoDeclarado.desde,'2026-01-01');
 assert.deepEqual(d.saldo,{cuadra:true,inicial:21500,final:25000});
 assert.equal(d.mapa.fecha_valor,2);
 assert.equal(detectarExtracto(texto,{cuentas,cuentaId:2}).cuenta.estado,'conflicto');
});
test('deduplicar por saldo o referencia conserva el número de operaciones iguales',async()=>{
 const {huellasYaImportadas}=await import('../src/modules/bancos/importacion.js');
 const comunes={fecha:'2026-10-25',concepto:'Ingreso',importe:1100};
 const entradas=[
  {...comunes,saldo:2200,referencia:'',huella:'corta1'},
  {...comunes,saldo:2200,referencia:'',huella:'corta2'},
  {...comunes,saldo:null,referencia:'345',huella:'corta3'},
 ];
 const existentes=[
  {...comunes,saldo:2200,referencia:'123',huella:'larga1'},
  {...comunes,saldo:1100,referencia:'345',huella:'larga2'},
 ];
 assert.deepEqual([...huellasYaImportadas(entradas,existentes)],['corta1','corta3']);
});

test('los números de factura cortos se cotejan como referencias y el desfase requiere cargos distintos',async()=>{
 const {gruposRecibo,diasDeCargoAprendidos,cargoPrevistoEn}=await import('../src/modules/bancos/importacion.js');
 const m={id:1,fecha:'2026-11-16',importe:-5500,concepto:'FRAS. 1021 I 1022',empresa:'A'};
 const f={id:1,empresa:'A',proveedor:'Proveedor',nif:'A12345678',fecha:'2026-11-01',vencimiento:'2026-11-13',tipo:'factura',total:20,numero_factura:'1021'};
 const dos={...f,id:2,total:35,numero_factura:'1022'};
 assert.equal(gruposRecibo(m,[f,dos])[0].motivo,'Números de factura indicados en el cargo');
 const historia=[1,1,2,3].map(id=>({...f,movimiento_id:id,fecha:'2026-11-16'}));
 assert.equal(diasDeCargoAprendidos(historia.slice(0,3))(f),0);
 assert.equal(diasDeCargoAprendidos(historia)(dos),1);
 assert.equal(cargoPrevistoEn(f,1),'2026-11-16');
 assert.equal(f.vencimiento,'2026-11-13');
});

test('dos combinaciones exactas bloquean el nivel automático',async()=>{
 const {combinacionExactaUnica,sinAvisosParaAutomatico}=await import('../src/modules/bancos/reglas-conciliacion.js');
 assert.equal(combinacionExactaUnica(1000,[200,800]),true);
 assert.equal(combinacionExactaUnica(1000,[200,800,400,600]),false);
 assert.equal(combinacionExactaUnica(1000,[1000,200,800]),false);
 assert.equal(combinacionExactaUnica(1000,[200,801]),false);
 const f={tipo:'factura',drive_url:'https://drive.google.com/file/d/prueba/view',nif:'A17371758',pagado:0};
 assert.equal(sinAvisosParaAutomatico(f),true);
 assert.equal(sinAvisosParaAutomatico({...f,iva_aviso:'Revisa IVA'}),false);
 assert.equal(sinAvisosParaAutomatico({...f,empresa_original:'Otro titular'}),false);
 assert.equal(sinAvisosParaAutomatico({...f,drive_url:''}),false);
});
