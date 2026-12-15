import {AMBITO_EVENTOS, EMPRESA_EVENTOS, reconocerEmpresaEventos, calcularRepartoCompra, reglaImputacion} from '../../src/modules/facturas/imputacion-compras.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {contextoIdentidadAuto,identificarAuto,nifTitularAuto} from '../../src/modules/facturas/autoregistro-identidad.js';
import {tipoPorTitulo} from '../../src/modules/facturas/tipo-documento.js';
import {decidirAutoRegistro, fechaParaAutoRegistro, localParaAutoRegistro, planAlbaranesAuto, patronNumero, firmaPrevista} from '../../src/modules/facturas/autoregistro.js';

import {planRecepcionAuto,registroSeguroTrabajador,reservarRegistroTrabajador} from '../../src/modules/facturas/autoregistro-rutas.js';
import {leerReglasLocal,proponerLocalCompra,entregaEnTexto} from '../../src/modules/facturas/reglas-local-compra.js';

const blanes='La Tapeta - Blanes';
const emisor='B60599461';
const doc={tipo:'factura',titulo_documento:'Factura',proveedor:'Proveedor impreso',nif_proveedor:emisor,
 nif_receptor:'B70799135',fecha:'2026-12-04',numero_factura:'2729761587',
 base_imponible:700,cuota_iva:147,total:847,iva_desglose:[{base:700,tipo:21,cuota:147}]};
const hoy='2026-12-10', contexto={hoy,maestro:true,patrones:['##########']};
const decidir=(datos,extra={})=>decidirAutoRegistro({id:9000,datos,segunda:datos,creado:hoy,...extra},contexto);

test('Coca-Cola 2729761587: siete referencias exactas de Blanes y tolerancia con diferencia auditada',()=>{
 const d={...doc,proveedor:'Coca-Cola',codigo_cliente:'1011721'};
 const resultado=decidirAutoRegistro({datos:d,segunda:d,creado:hoy},{...contexto,
  historial:[{receptor:d.nif_receptor,codigo:'1011721',local:blanes}]});
 assert.equal(resultado.accion,'registrar');assert.equal(resultado.local,blanes);assert.match(resultado.motivo,/1011721/);
 const referencias=['4534413821','4534413822','4534413823','4534413824','4534413825','4534413826','4534413827'];
 const f={...doc,nif:emisor,local:blanes,empresa:'SLU',referencias_albaranes:referencias};
 const albaranes=referencias.map((numero_factura,i)=>({...f,id:i+1,numero_factura,tipo:'albaran',base_imponible:99.9}));
 assert.deepEqual(planAlbaranesAuto(f,albaranes),{ids:[1,2,3,4,5,6,7],diferencia:.7});
 albaranes[0].base_imponible=50;
 assert.match(planAlbaranesAuto(f,albaranes).motivo,/50.60/);
 assert.equal(planAlbaranesAuto(f,albaranes.slice(1)).accion,'revisar');
});

test('Coca-Cola 4534413821 queda como albarán por el título principal, con precedencia de la entrega',()=>{
 const dato={...doc,titulo_documento:'Núm. Albarán 4534413821',numero_factura:'4534413821',direccion_entrega:'Carrer Muralla 28'};
 assert.equal(decidir(dato,{canal:'WhatsApp',local:'La Tapeta - Girona'}).datos.tipo,'albaran');
 assert.equal(decidir(dato).local,blanes);
 for(const titulo of ['Nota de entrega','Albarà Nº 234','Relació d’albarans'])assert.equal(tipoPorTitulo({titulo_documento:titulo}),'albaran');
});

test('Bon Pa 4705: 12/04 se contrasta con la recepción de diciembre',()=>{
 assert.equal(fechaParaAutoRegistro('12/04/2026','2026-12-04',hoy).fecha,'2026-12-04');
 assert.equal(fechaParaAutoRegistro('01/02/2025','2026-12-04',hoy),null);
 assert.equal(fechaParaAutoRegistro('04/12/2015','2026-12-04',hoy,'2026-12-04').fecha,'2026-12-04');
 assert.equal(fechaParaAutoRegistro('04/12/2015','2026-12-04',hoy).fecha,'2026-12-04');
});

test('DDI 7822121016: respeta IVA, recargo, retención y dos céntimos de tolerancia',()=>{
 const d={...doc,proveedor:'DDI',numero_factura:'7822121016',direccion_entrega:'Muralla 21',
  recargo_equivalencia:2.5,retencion:10,total:839.52};
 assert.equal(decidir(d).accion,'registrar');
 assert.equal(decidir({...d,total:839.53}).codigo,'fiscal');
 assert.equal(decidir({...d,nif_proveedor:null}).codigo,'emisor');
 assert.equal(decidir({...d,numero_factura:'NO FORMATO'}).codigo,'numero');
});

test('Skello 4484/4485: conserva la compra de igual emisor, número, titular y total',()=>{
 const d={...doc,proveedor:'Skello',numero_factura:'ES-2026-12-04-44576',direccion_entrega:'Sant Pere 84'};
 const dup={id:4484,numero_factura:d.numero_factura,total:d.total,local:'La Tapeta - Lloret',receptor:d.nif_receptor,tipo:'factura'};
 const ejecutar=(duplicados,segunda=d)=>decidirAutoRegistro({id:4485,datos:d,segunda,creado:hoy},{...contexto,duplicados});
 assert.equal(ejecutar([dup]).compraId,4484);
 assert.equal(ejecutar([dup],{...d,total:d.total+1}).accion,'revisar');
 assert.equal(ejecutar([{...dup,receptor:'46535781L'}]).codigo,'duplicado');
});

test('A967 emitida por la SLU queda fuera de Compras y las dos recepciones reservadas se respetan',()=>{
 const d={...doc,proveedor:'DEL AMOR URIEL S.L.U.',numero_factura:'A967',nif_proveedor:'B70799135',nif_receptor:'B60599461',nombre_receptor:'Cliente externo'};
 assert.equal(decidir(d).accion,'descartar');
 assert.equal(decidir(d,{id:3147}).codigo,'protegido');
 assert.equal(decidir(d,{id:3025}).codigo,'protegido');
 assert.notEqual(decidir(d,{segunda:doc}).accion,'descartar');
});

test('Papeles Salvi: Botiga d’en Mateu y los datos fiscales no asignan una entrega',()=>{
 const d={...doc,proveedor:'Papeles Salvi',nif_receptor:'46533801V',direccion_fiscal:'Concordia 5'};
 assert.equal(localParaAutoRegistro(d).local,"Botiga d'en Mateu - Tordera");
 assert.equal(localParaAutoRegistro({...d,proveedor:'Otro emisor'}).codigo,'local');
 assert.equal(patronNumero('  CV326/141487  '),'CV###/######');
});

test('vista previa caduca si cambia una fila o cambia la relación documental',()=>{
 const f={id:1,version:'10',accion:'registrar',albaranes:{ids:[9],diferencia:0}};
 assert.notEqual(firmaPrevista([f]),firmaPrevista([{...f,version:'11'}]));
 assert.notEqual(firmaPrevista([f]),firmaPrevista([{...f,albaranes:{ids:[10],diferencia:0}}]));
});

test('una fecha impresa solo resuelve el vínculo si identifica un único albarán del mismo ámbito',()=>{
 const f={...doc,nif:emisor,local:blanes,empresa:'SLU',base_imponible:100,fechas_albaranes:['2026-12-01']};
 const a={...f,id:7,tipo:'albaran',fecha:'2026-12-01',numero_factura:'AL-7'};
 assert.deepEqual(planAlbaranesAuto(f,[a]).ids,[7]);
 assert.equal(planAlbaranesAuto(f,[a,{...a,id:8}]).codigo,'albaranes');
 assert.equal(planAlbaranesAuto(f,[{...a,local:'La Tapeta - Girona'}]).codigo,'albaranes');
});

test('Eurocompte SLU se reparte por las ventas del mes y asigna todos los céntimos',()=>{
 const locales=[blanes,'La Tapeta - Lloret','La Tapeta - Girona'];
 const regla=reglaImputacion({nif:'B17972860',titular:'B70799135'});
 assert.equal(regla.criterio,'ventas');
 const dato={...doc,proveedor:'ASSESSORIA EUROCOMPTE LLORET SL',nif_proveedor:'B17972860'};
 assert.equal(decidirAutoRegistro({datos:dato,segunda:dato,creado:hoy},{...contexto,imputacion:regla}).comun,true);
 const ventas=locales.map((local,i)=>({local,ventas:[20,30,50][i]}));
 const r=calcularRepartoCompra({...regla,total:241.27,locales,ventas,mes:'2026-11'});
 assert.deepEqual(r.partes.map(p=>p.centimos),[4825,7238,12064]);
 assert.equal(calcularRepartoCompra({...regla,total:241.27,locales,ventas:ventas.slice(1),mes:'2026-11'}),null);
 assert.equal(reglaImputacion({nif:'B17972860',titular:'46533801V'}),null);
 assert.equal(calcularRepartoCompra({total:-100,locales,criterio:'iguales'}).partes.reduce((n,p)=>n+p.centimos,0),-10000);
});

test('Mercadona SLU sin prueba de entrega pregunta solo qué local',()=>{
 const d={...doc,proveedor:'Mercadona',direccion_fiscal:'Muralla 28'};
 const r=decidir(d);
 assert.equal(r.motivo,'¿Qué local?');
 assert.equal(r.locales.length,3);
 assert.equal(localParaAutoRegistro(d,{reglas:[{recordarTitular:true,receptor:'B70799135',local:blanes}]}).local,blanes);
});

test('Viva la Pepa: el NIF lo aportan las dos lecturas del receptor y no se asigna a un establecimiento',()=>{
 // El NIF conocido en estos datos de prueba también figura en la plantilla fiscal del repositorio.
 const d={...doc,nombre_receptor:EMPRESA_EVENTOS,nif_receptor:'B13834312'};
 const eventos=reconocerEmpresaEventos(d,d,null);
 assert.equal(eventos.nif,d.nif_receptor);
 assert.equal(reconocerEmpresaEventos(d,{...d,nif_receptor:null},null),null);
 const r=decidirAutoRegistro({datos:d,segunda:d,creado:hoy},{...contexto,eventos});
 assert.equal(r.local,AMBITO_EVENTOS);
 assert.equal(r.accion,'registrar');
});

test('Tornamorell: el NIF válido impreso se registra; si falta queda vacío y no se infiere',()=>{
 const d={...doc,proveedor:'Tornamorell',nif_receptor:'46535781L'};
 const decidir=(datos,cfg)=>decidirAutoRegistro({datos,segunda:datos,creado:hoy},{...contexto,maestro:false,patrones:[],...cfg});
 assert.equal(decidir(d,{altaProveedor:true}).accion,'registrar');
 assert.equal(decidir({...d,nif_proveedor:'B60599460'},{altaProveedor:true}).codigo,'emisor');
 const sin={...d,nif_proveedor:null};
 const r=decidir(sin,{altaProveedor:true,sinNifAcreditado:true});
 assert.equal(r.accion,'registrar');
 assert.equal(r.datos.nif_proveedor,null);
 assert.equal(decidir(sin,{altaProveedor:true}).codigo,'emisor');
});

test('IASO Proforma no entra en gasto y un albarán todavía por llegar no bloquea la factura',()=>{
 const d={...doc,proveedor:'IASO',direccion_entrega:'Muralla 28',titulo_documento:'Proforma PRV-18'};
 const plan=decidir(d);
 assert.equal(plan.accion,'provisional');
 const f={...doc,nif:emisor,local:blanes,empresa:'SLU',referencias_albaranes:['CV326/141487']};
 const r=planAlbaranesAuto(f,[],new Set(),{admitirFaltantes:true});
 assert.equal(r.faltantes.length,1);assert.deepEqual(r.ids,[]);
 const a={...f,id:7,tipo:'albaran',numero_factura:'CV326/141487'};
 assert.deepEqual(planAlbaranesAuto(f,[a]).ids,[7]);
});

const maestras=contextoIdentidadAuto([
 {proveedor:'Transgourmet Ibérica, S.A.U.',nif:'A17371758'},
 {proveedor:'Bellod, S.L.',nif:'B08716300'},
 {proveedor:'Bon Pa 2003 SL',nif:'B63190037'},
 {proveedor:'Assessoria Eurocompte Lloret S.L.',nif:'B17972860'},
]);

test('2907 y variantes: un NIF de titular en emisor jamás acredita un descarte',()=>{
 for(const nif of ['B70799135','B70799145','B70379915']){
  const d={...doc,proveedor:'TRANSGOURMET IBERICA',nif_proveedor:nif,nif_receptor:null,direccion_entrega:'Muralla 28'};
  const identidad=identificarAuto(d,d,maestras);
  assert.equal(identidad.receptor,'B70799135');
  assert.equal(identidad.grupo,false);
  const plan=decidirAutoRegistro({id:2907,datos:d,segunda:d,creado:hoy},{...contexto,identidad});
  assert.equal(plan.accion,'registrar');
  assert.equal(plan.datos.nif_proveedor,'A17371758');
 }
 assert.equal(nifTitularAuto('B70199155'),'B70799135');
 const d={...doc,proveedor:'Transgourmet Ibérica',nif_proveedor:emisor};
 assert.equal(identificarAuto(d,d,maestras).conflicto,true);
});

test('5025 Bellod: ficha acreditada frente a NIF del receptor y fecha 12/07 corregida',()=>{
 const d={...doc,proveedor:'Bellod',nif_proveedor:'B70379915',nif_receptor:null,fecha:'2026-07-12',direccion_entrega:'Muralla 28'};
 const identidad=identificarAuto(d,d,maestras);
 const r=decidirAutoRegistro({id:5025,datos:d,segunda:d,creado:hoy},{...contexto,identidad});
 assert.equal(r.datos.nif_proveedor,'B08716300');
 assert.equal(r.datos.nif_receptor,'B70799135');
 assert.equal(r.datos.fecha,'2026-12-07');
 const casos=[['2026-04-12','2026-12-04'],['2026-09-10','2026-10-09'],['2003-12-05','2026-12-05'],['2025-12-10','2026-12-10'],['2015-10-14','2026-10-14']];
 for(const [lectura,esperada] of casos)assert.equal(fechaParaAutoRegistro(lectura,hoy,hoy)?.fecha,esperada);
 assert.equal(fechaParaAutoRegistro('2026-09-12',hoy,hoy)?.fecha,'2026-09-12'); // 89 días: aún entra en el rango.
 assert.equal(fechaParaAutoRegistro('2027-01-15',hoy,hoy),null);
 assert.equal(fechaParaAutoRegistro('2025-01-15',hoy,hoy),null);
 assert.equal(fechaParaAutoRegistro('2026-12-13',hoy,hoy)?.fecha,'2026-12-13');
});

test('Bon Pa 4965: ticket sin NIF impreso toma SLU y Lloret del WhatsApp',()=>{
 const d={...doc,tipo:'ticket',titulo_documento:'Tiquet',proveedor:'BON PA 2003, S.L.',nif_proveedor:null,nif_receptor:null};
 const identidad=identificarAuto(d,d,maestras);
 const r=decidirAutoRegistro({id:4965,datos:d,segunda:d,creado:hoy,canal:'WhatsApp',local:'La Tapeta - Lloret'},{...contexto,identidad});
 assert.equal(r.accion,'registrar');
 assert.equal(r.datos.nif_receptor,'B70799135');
 assert.equal(r.local,'La Tapeta - Lloret');
 const factura={...d,tipo:'factura',titulo_documento:'Factura'};
 assert.equal(decidirAutoRegistro({id:4965,datos:factura,segunda:factura,creado:hoy,canal:'WhatsApp',local:'La Tapeta - Lloret'},{...contexto,identidad}).codigo,'receptor');
});

test('4796 Eurocompte: Viva la Pepa leída en emisor se recupera como titular de eventos',()=>{
 const d={...doc,proveedor:'VIVA LA PEPA COSTA BRAVA',nif_proveedor:'B13834312',
   nombre_receptor:'ASSESSORIA EUROCOMPTE LLORET S.L.',nif_receptor:'B17972860'};
 const identidad=identificarAuto(d,d,maestras);
 assert.equal(identidad.receptor,'B13834312');
 assert.equal(identidad.nif,'B17972860');
 const r=decidirAutoRegistro({id:4796,datos:d,segunda:d,creado:hoy},{...contexto,identidad});
 assert.equal(r.accion,'registrar');
 assert.equal(r.local,AMBITO_EVENTOS);
 assert.equal(r.eventos.nombre,EMPRESA_EVENTOS);
});

test('historial del mismo titular: mínimo tres y al menos el 80 %',()=>{
 const d={...doc,proveedor:'Proveedor con historial'};
 const filas=locales=>locales.map(local=>({local,receptor:'B70799135'}));
 assert.equal(localParaAutoRegistro(d,{historial:filas([blanes,blanes])}).codigo,'local');
 assert.equal(localParaAutoRegistro(d,{historial:filas([blanes,blanes,blanes])}).local,blanes);
 assert.equal(localParaAutoRegistro(d,{historial:filas([blanes,blanes,blanes,'La Tapeta - Girona'])}).codigo,'local');
 assert.equal(localParaAutoRegistro(d,{historial:filas([blanes,blanes,blanes,blanes,'La Tapeta - Girona'])}).local,blanes);
});


test('permite vincular las referencias exactas de una factura cuando todavía falta un albarán',()=>{
 const f={id:30,nif:emisor,local:'La Tapeta - Lloret',empresa:'SLU',tipo:'factura',base_imponible:100,
  referencias_albaranes:['CV326/141487','CV326/141488']};
 const a={id:31,nif:emisor,local:f.local,empresa:f.empresa,tipo:'albaran',numero_factura:'CV326/141487',base_imponible:60};
 const plan=planAlbaranesAuto(f,[a],new Set(),{admitirFaltantes:true});
 assert.deepEqual(plan.ids,[31]);
 assert.equal(plan.faltantes.length,1);
});

test('El mapa de entregas conserva las direcciones base y solo sugiere un local inequívoco',async()=>{
 const reglas=await leerReglasLocal(async()=>({value:JSON.stringify([['B70799135','Muralla 28',blanes]])}));
 const local=(nif_receptor,direccion_entrega)=>proponerLocalCompra({nif_receptor,direccion_entrega},reglas);
 assert.equal(local('46535781L','Carrer Camí Ral 6, Tordera').local,'La Tapa Ibérica - Tordera');
 assert.equal(local('46533801V','Concòrdia 7').local,'Can Mateu - Tordera');
 assert.equal(local('B70799135','Sant Pere 84 / Sant Francesc 7').conflicto,true);
 assert.equal(local('77620565G','').local,'Oficina');
 assert.equal(local('B70799135','Sant Pere 840').local,null);
 const bloqueada=decidir({...doc,direccion_entrega:'Muralla 21',total:999});
 assert.equal(bloqueada.accion,'revisar');
 assert.equal(bloqueada.local,blanes);
 assert.match(bloqueada.motivoLocal,/Muralla 21/);
});

test('Una dirección impresa sin titular identificado no interrumpe la vista previa',async()=>{
 const datos={...doc,nif_receptor:null,direccion_entrega:'Carrer Desconegut 17'};
 const db={get:async()=>null,all:async()=>[]};
 const identidades=contextoIdentidadAuto([{proveedor:doc.proveedor,nif:emisor}]);
 const plan=await planRecepcionAuto(db,{id:9000,estado:'revision',tiene_original:true,
  creado:hoy,resultado:{datos,segunda:datos}},{identidades,ahora:new Date(hoy)});
 assert.equal(plan.accion,'revisar');
 assert.equal(plan.local,undefined);
 assert.equal(plan.direccionEntrega,datos.direccion_entrega);
 assert.equal(plan.motivoLocal,undefined);
});

test('La revisión de originales fallidos no propone más de dos reintentos',async()=>{
 const fila={id:5174,original:true,estado:'error',resultado:{}};
 assert.equal((await planRecepcionAuto(null,{...fila,intentos:1})).accion,'reintentar');
 assert.equal((await planRecepcionAuto(null,{...fila,intentos:3})).codigo,'foto');
 assert.equal((await planRecepcionAuto(null,{...fila,resultado:{autoReintentos:2}})).codigo,'foto');
});

test('La coincidencia exacta se revisa antes de avisar que el documento es antiguo',()=>{
 const datos={...doc,fecha:'2024-03-14',direccion_entrega:'Muralla 21'};
 assert.match(decidir(datos).motivo,/Documento antiguo/);
 const duplicados=[{id:9500,numero_factura:datos.numero_factura,total:datos.total,
   local:blanes,receptor:datos.nif_receptor,tipo:'factura'}];
 assert.equal(decidirAutoRegistro({id:5211,datos,segunda:datos,creado:hoy},{...contexto,duplicados}).accion,'duplicado');
});

test('El trabajador exige NIF impresos, dos direcciones exactas y comprobaciones en verde',()=>{
 const original={...doc,direccion_entrega:'Carrer Muralla 21'};
 const plan=decidir(original);
 const contexto={primera:original,segunda:original,maestro:true,recibida:hoy};
 assert.equal(registroSeguroTrabajador(plan,contexto),true);
 assert.equal(registroSeguroTrabajador(plan,{...contexto,segunda:{...original,direccion_entrega:null}}),false);
 assert.equal(registroSeguroTrabajador(plan,{...contexto,primera:{...original,nif_receptor:'B70190135'}}),false);
 assert.equal(registroSeguroTrabajador(plan,{...contexto,maestro:false}),false);
 assert.equal(registroSeguroTrabajador(plan,{...contexto,posibleDuplicado:true}),false);
 assert.equal(registroSeguroTrabajador({...plan,eventos:true},contexto),false);
 assert.equal(registroSeguroTrabajador({...plan,imputacion:{criterio:'ventas'}},contexto),false);
});

test('El cupo diario se puede apagar y un reintento no ocupa una segunda plaza',async()=>{
 const config=new Map();
 const db={get:async(sql,[key])=>sql.includes('COUNT')
   ?{total:[...config.keys()].filter(k=>k.startsWith(key.slice(0,-1))).length}
   :config.has(key)?{value:config.get(key)}:null,run:async(_,args)=>config.set(...args)};
 const fecha=new Date('2026-12-15T19:00:00Z');
 config.set('compras_registro_trabajador',JSON.stringify({activo:true,maximo:1}));
 assert.equal(await reservarRegistroTrabajador(db,100,fecha),null);
 assert.equal(await reservarRegistroTrabajador(db,100,fecha),null);
 assert.match(await reservarRegistroTrabajador(db,101,fecha),/límite diario/);
 assert.equal(await reservarRegistroTrabajador(db,101,new Date('2026-12-16T19:00:00Z')),null);
 config.set('compras_registro_trabajador',JSON.stringify({activo:false,maximo:30}));
 assert.match(await reservarRegistroTrabajador(db,100,fecha),/desactivado/);
 assert.match(await reservarRegistroTrabajador(db,3147,fecha),/No se puede/);
});

test('El original solo aporta una dirección cuando está en el bloque de entrega',()=>{
 const titular='46535781L';
 assert.match(entregaEnTexto('Dirección de entrega:\nCamí Ral 6\nFacturar a: Valls d’Ax 3',titular),/Camí Ral 6/);
 assert.equal(entregaEnTexto('Domicilio fiscal: Camí Ral 6',titular),'');
 assert.equal(entregaEnTexto('Dirección de entrega: Camí Ral 60',titular),'');
 assert.match(entregaEnTexto('CLIENTE\nCAMI RAL, 6\nCIF 46535781L',titular),/CAMI RAL, 6/);
 assert.equal(entregaEnTexto('DIRECCION FISCAL\nCAMI RAL, 6\nCIF 46535781L',titular),'');
 assert.match(entregaEnTexto('CAFETERÍA TRIBECA\n46535781L\nPlaça de les Valls 3 local 2',titular),/Plaça de les Valls 3/);

});

test('550 y 551 solicitan una copia legible aunque el error permanente ocurra al primer intento',async()=>{
 for(const id of [550,551]){
  const plan=await planRecepcionAuto(null,{id,intentos:1,original:true,estado:'error',
   error:'El archivo no se puede leer en su formato actual. Revisa el original',resultado:{}});
  assert.equal(plan.codigo,'foto');
 }
});
