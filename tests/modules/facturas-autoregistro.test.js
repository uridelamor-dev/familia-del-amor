import {AMBITO_EVENTOS, EMPRESA_EVENTOS, reconocerEmpresaEventos, calcularRepartoCompra, reglaImputacion} from '../../src/modules/facturas/imputacion-compras.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {tipoPorTitulo} from '../../src/modules/facturas/tipo-documento.js';
import {decidirAutoRegistro, fechaParaAutoRegistro, localParaAutoRegistro, planAlbaranesAuto, patronNumero, firmaPrevista} from '../../src/modules/facturas/autoregistro.js';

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
 assert.equal(fechaParaAutoRegistro('04/12/2015','2026-12-04',hoy),null);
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
 const d={...doc,proveedor:'Skello',numero_factura:'S-1',direccion_entrega:'Sant Pere 84'};
 const dup={id:4484,numero_factura:d.numero_factura,total:d.total,local:'La Tapeta - Lloret',receptor:d.nif_receptor,tipo:'factura'};
 const ejecutar=duplicados=>decidirAutoRegistro({id:4485,datos:d,segunda:d,creado:hoy},{...contexto,duplicados});
 assert.equal(ejecutar([dup]).compraId,4484);
 assert.equal(ejecutar([{...dup,receptor:'46535781L'}]).codigo,'duplicado');
});

test('A967 emitida por la SLU queda fuera de Compras y las dos recepciones reservadas se respetan',()=>{
 const d={...doc,proveedor:'DEL AMOR URIEL S.L.U.',numero_factura:'A967',nif_proveedor:'B70799135'};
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
