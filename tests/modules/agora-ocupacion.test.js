import test from 'node:test';
import assert from 'node:assert/strict';
import { crearLecturaOcupacion, resumirOcupacion } from '../../src/integrations/agora/ocupacion.js';

const maestro={SaleCenters:[
 {Id:1,Name:'Sala',SaleLocations:[{Name:'M1'},{Name:'M2'}]},
 {Id:2,Name:'Barra',SaleLocations:[{Name:'B1'}]},
 {Id:3,Name:'Para llevar',StartTakeOutOrder:true,SaleLocations:[{Name:'1'}]},
]};
const ticket=(id,centro,Location,GrossAmount,Payments=[])=>({GlobalId:id,
 SaleCenter:{Id:centro,Location},Totals:{GrossAmount},Payments});
const parcial=ticket('A',1,'M1',50,[{Amount:-20,PaidAmount:-25,ChangeAmount:5,IsPrepayment:true}]);

test('Ágora: saldo neto del prepago, mesas únicas, barra y cancelaciones',()=>{
 const datos=resumirOcupacion({Tickets:[parcial,parcial,ticket('B',1,'M1',10),ticket('C',2,'B1',2.8),
  {...ticket('D',1,'M2',120),Status:'Cancelled'},ticket('E',3,'1',8)]},maestro);
 assert.equal(datos.pendienteCentimos,5080);
 assert.deepEqual(datos.zonas.mesas,{ocupadas:1,total:2});
 assert.deepEqual(datos.zonas.barra,{ocupadas:1,total:1});
 assert.equal(datos.capacidad,3);
 assert.equal(datos.ocupadas,2);
 assert.equal(datos.tickets.length,4);
 assert.equal(datos.tickets[0].pendienteCentimos,3000);
});

test('Ágora: saldo desconocido, saldo cero y respuesta vacía son estados distintos',()=>{
 const sinPagos=ticket('A',1,'M1',50); delete sinPagos.Payments;
 assert.equal(resumirOcupacion([sinPagos],maestro).pendienteCentimos,null);
 assert.equal(resumirOcupacion([ticket('A',1,'M1',50,[{Amount:20}])],maestro).pendienteCentimos,null);
 assert.equal(resumirOcupacion([ticket('A',1,'M1',50,[{Amount:-50}])],maestro).pendienteCentimos,0);
 assert.equal(resumirOcupacion([],null).ocupadas,0);
 assert.equal(resumirOcupacion({Otro:[]},null),null);
});

test('Girona: un ticket abierto de rectificación resta del total igual que en My Ágora',()=>{
 const importes=[-10.40,23.60,15.40,12.70,5.70,7.00,37.00];
 const abiertos=importes.map((importe,i)=>ticket('G'+i,2,'Barra '+i,importe));
 const datos=resumirOcupacion(abiertos,{SaleCenters: [{Id:2,Name:'Barra',
  SaleLocations:abiertos.map(t=>({Name:t.SaleCenter.Location}))}]});
 assert.equal(datos.ocupadas,7);
 assert.equal(datos.tickets[0].pendienteCentimos,-1040);
 assert.equal(datos.pendienteCentimos,9100);
 assert.equal(datos.ticketsSinSaldo,0);
 assert.equal(resumirOcupacion([ticket('X',2,'B1',-10.4,[{Amount:-1}])],maestro).pendienteCentimos,null);
});

test('Ágora: lectura acotada al local, caché breve y cobertura real',async()=>{
 let ts=100000;
 const consultas=[];
 const leer=crearLecturaOcupacion({ahora:()=>ts,fetchFn:async(url,opts)=>{
  consultas.push({url,opts});
  if(url.includes('offline'))return {ok:false};
  return {ok:true,json:async()=>url.includes('/tickets/')?{Tickets:[parcial]}:maestro};
 }});
 const configs=[
  {local:'Blanes',host:'https://blanes.example',token:'demo'},
  {local:'Girona',host:'https://offline.example',token:'demo'},
  {local:'Central',host:'https://central.example',token:'demo',localId:'3'},
  {local:'Sin acceso',host:'https://otro.example',token:'demo'},
 ];
 const datos=await leer(['Blanes','Girona','Central','Sin token'],configs);
 assert.deepEqual(datos.cobertura,{ocupacion:1,saldo:1,total:4});
 assert.equal(datos.pendienteCentimos,3000);
 assert.equal(consultas.length,4);
 assert.ok(consultas.every(c=>c.opts.headers['Api-Token']==='demo' && c.opts.redirect==='error'));
 await leer(['Blanes'],configs);
 assert.equal(consultas.length,4);
 ts+=31000;
 await leer(['Blanes'],configs);
 assert.equal(consultas.length,6);
});

test('Ágora: falta de token, pérdida de conexión y un cero confirmado',async()=>{
 let ts=Date.parse('2026-12-01T10:00:00Z'), offline=false;
 const leer=crearLecturaOcupacion({ahora:()=>ts,fetchFn:async()=>offline
  ? {ok:false,status:503}
  : {ok:true,json:async()=>[]}});
 const cfg=[{local:'Blanes',host:'https://blanes.example',token:'demo'},
  {local:'Tribeca',host:'https://tribeca.example',usuario:'demo'}];
 const vivo=await leer(['Blanes','Tribeca'],cfg);
 assert.equal(vivo.porLocal[0].pendienteCentimos,0);
 assert.equal(vivo.porLocal[1].motivo,'sin_token');
 offline=true;
 ts+=45000;
 const caido=await leer(['Blanes','Tribeca'],cfg);
 assert.equal(caido.pendienteCentimos,null);
 assert.equal(caido.porLocal[0].motivo,'tpv_sin_respuesta');
 assert.equal(caido.porLocal[0].ultimaLectura,'2026-12-01T10:00:00.000Z');
 assert.equal(caido.porLocal[0].pendienteCentimos,undefined);
 const nuevoToken=await leer(['Blanes'],[{...cfg[0],token:'nuevo'}]);
 assert.equal(nuevoToken.porLocal[0].ultimaLectura,null);
});


test('una ubicación con saldo dudoso no oculta los importes comprobados de las demás',()=>{
 const desconocido=ticket('B',1,'M2',40,[{Amount:8}]);
 const datos=resumirOcupacion([parcial,desconocido],maestro);
 assert.equal(datos.ocupadas,2);
 assert.equal(datos.pendienteCentimos,null);
 assert.equal(datos.saldoVerificadoCentimos,3000);
 assert.equal(datos.ticketsSinSaldo,1);
 assert.equal(datos.porCentro[0].saldoVerificadoCentimos,3000);
 assert.equal(resumirOcupacion([desconocido],maestro).saldoVerificadoCentimos,null);
});

test('«Cancelaciones superv» no es una mesa, pero su dinero cuenta; y una cuenta de más de 3 horas se marca',()=>{
 const ahora=Date.parse('2026-12-28T20:00:00Z');   // las 21:00 en Madrid
 const con=(t,CreationDate)=>({...t,Lines:[{CreationDate}]});
 const datos=resumirOcupacion([ticket('A',2,'Cancelaciones superv',30),con(ticket('B',2,'B1',10),'2026-12-28T17:30:00'),con(ticket('C',1,'M1',10),'2026-12-28T20:10:00')],
  {SaleCenters:[...maestro.SaleCenters.slice(0,1),{Id:2,Name:'Barra',SaleLocations:[{Name:'B1'},{Name:'Cancelaciones superv'}]}]},ahora);
 assert.equal(datos.ocupadas,2);
 assert.equal(datos.pendienteCentimos,5000);
 assert.deepEqual(datos.tickets.map(t=>t.minutos),[undefined,210,undefined]);
});
