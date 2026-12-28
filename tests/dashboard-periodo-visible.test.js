import { LOCAL_PRUEBAS_RESERVAS } from '../src/modules/dashboard/dashboard.service.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const panel=readFileSync(new URL('../public/panel/app.js',import.meta.url),'utf8');
const start=panel.indexOf('const dashNombre =');
const end=panel.indexOf('async function loadDashboard()',start);
function render(from,to,per,estado='listo') {
 const env={DASH_SEMANA:null,DASH_SEMANA_ESTADO:'cargando',puedeVer:()=>true,nombreCorto:String,nombreCortoLocal:String,DASH_GASTOS:null,DASH_GASTOS_ESTADO:'listo',DASH_COMPARAR:null,DASH_COMPARANDO:false,DASH_COMPARACION_ERROR:false,graficoVentasDashboard:()=>'',dashCategoriasEntrega:()=>'',eur2:String,DASH_RANGE:{from,to,label:from===to?'Ayer':'Periodo'},DASH_PERIODO:per,DASH_PERIODO_ESTADO:estado,USER:{},fijarPendientes(){},saludoHora:()=>'',esc:String,fechaLarga:String,fechaCorta:String,fechaMini:String,todayStr:()=> '2026-10-11',ic:()=>'',eur:n=>String(n),num:String,dec1:String,kpi:o=>JSON.stringify(o)};
 vm.runInNewContext(panel.slice(start,end),env);
 return env.renderDashboard({fecha:'2026-10-11',diario:{actual:{ventas:99999,tickets:99,ticketMedio:101},variacion:5,anterior:'2026-10-04'}});
}
test('ayer y rango muestran sus ventas, nunca las cifras de hoy',()=>{
 for(const [from,to] of [['2026-10-10','2026-10-10'],['2026-10-01','2026-10-05']]){
 const html=render(from,to,{ventas:{disponible:true,total:1234,tickets:10,ticket_medio:123.4},comparacion:{ventas:12,etiqueta:'periodo anterior',desde:'2026-09-26',hasta:'2026-09-30'}});
 assert.match(html,/Comparar/);assert.match(html,/1234/);assert.match(html,/123.4/);assert.match(html,/Locales ahora/);assert.doesNotMatch(html,/99999|Facturación hoy/);
 }
});
test('carga y fallo de un periodo no muestran las cifras de hoy',()=>{
 for(const estado of ['cargando','error'])assert.doesNotMatch(render('2026-10-10','2026-10-10',null,estado),/99999|Facturación hoy/);
});
test('hoy conserva las cifras en vivo',()=>assert.match(render('2026-10-11','2026-10-11',null),/99999/));

function renderAhora(ocupacion, hoy) {
 const env={esc:String,num:String,eur:String,dec1:String,fechaCorta:String,nombreCortoLocal:String,eur2:n=>Number(n).toFixed(2)};
 vm.runInNewContext(panel.slice(start,panel.indexOf('function renderDashboard(d)',start)),env);
 return env.renderLocalesAhora(ocupacion,undefined,hoy);
}
test('facturación diaria y saldo abierto aparecen separados por local',()=>{
 const ocupacion={cobertura:{ocupacion:1,saldo:1,total:2},ocupadas:3,pendienteCentimos:24540,porLocal:[
  {local:'Blanes',disponible:true,capacidad:20,ocupadas:3,pendienteCentimos:24540,
   zonas:{mesas:{ocupadas:2,total:15},barra:{ocupadas:1,total:5},otras:{ocupadas:0,total:0}},tickets:[]},
  {local:'Girona',disponible:false},
 ]};
 const hoy={actual:{ventas:2601.52,parcial:false},porLocal:[
  {local:'Blanes',ventas:2601.52},{local:'Girona',ventas:0},
 ]};
 const html=renderAhora(ocupacion,hoy);
 assert.match(html,/Facturado hoy/);
 assert.match(html,/Blanes[^]*?2601\.52[^]*?3 mesas ocupadas[^]*?title="Por cobrar">245\.40/);
 assert.match(html,/Girona[^]*?0\.00[^]*?Sin datos de sala/);
 assert.match(html,/Mesas 2 · Barra 1/);
 assert.doesNotMatch(html,/\d de \d+/);   // el total de Ágora no es el de verdad (Uriel, 28 dic 2026)
});
test('una lectura de ventas parcial se conserva aunque falle la ocupación',()=>{
 const html=renderAhora(null,{actual:{ventas:102.35,parcial:true,localesDisponibles:['Lloret'],totalLocales:2},
  porLocal:[{local:'Lloret',ventas:102.35},{local:'Girona',ventas:null}]});
 assert.match(html,/Lloret[^]*?102\.35/);
 assert.match(html,/Girona[^]*?—/);
 assert.doesNotMatch(html,/0\.00/);
});
test('Locales ahora distingue token pendiente, última lectura y cero en directo',()=>{
 const html=renderAhora({cobertura:{ocupacion:1,saldo:1,total:3},ocupadas:0,pendienteCentimos:0,porLocal:[
  {local:'Tribeca',disponible:false,motivo:'sin_token'},
  {local:'Can Mateu',disponible:false,motivo:'tpv_sin_respuesta',ultimaLectura:'2026-11-30T20:00:00Z'},
  {local:'Blanes',disponible:true,capacidad:20,ocupadas:0,pendienteCentimos:0,
   actualizado:'2026-12-01T10:00:00Z',zonas:{mesas:{ocupadas:0,total:20},barra:{},otras:{}},tickets:[]},
 ]});
 assert.match(html,/Tribeca[^]*?Sala sin conectar/);
 assert.match(html,/Can Mateu[^]*?El TPV no responde · Última lectura/);
 assert.match(html,/Blanes[^]*?0 mesas ocupadas[^]*?title="Por cobrar">0\.00/);
});


test('Girona conserva su ocupación y distingue el subtotal parcial del total general',()=>{
 const html=renderAhora({cobertura:{ocupacion:1,saldo:0,total:1},ocupadas:2,pendienteCentimos:null,porLocal:[
  {local:'La Tapeta - Girona',disponible:true,capacidad:111,ocupadas:2,pendienteCentimos:null,saldoVerificadoCentimos:5310,
   ticketsSinSaldo:1,zonas:{mesas:{ocupadas:2,total:111},barra:{},otras:{}},tickets:[]},
 ]});
 assert.match(html,/Girona[^]*?2 mesas ocupadas[^]*?53\.10 <small>parcial<\/small>[^]*?1 ticket sin saldo verificado/);
 assert.match(html, /occupancy\?company=La%20tapeta%20girona/);
});

test('el directo respeta Girona para Contabilidad global y conserva el aislamiento por local',()=>{
 const server=readFileSync(new URL('../server.js',import.meta.url),'utf8');
 const env={localesScope:req=>req.scope||[],localesDe:user=>user.locales||[],localesAccesibles:req=>req.user.locales||[],
  LOCAL_PRUEBAS_RESERVAS,INV_LOCALES:['Blanes','Girona','Oficina',LOCAL_PRUEBAS_RESERVAS],LOCALES_SIN_PUBLICO:new Set(['Oficina']),fuentesVentas:l=>[l]};
 vm.runInNewContext(server.slice(server.indexOf('function localesDashboardEnDirecto('),server.indexOf("app.get('/api/dashboard/locales-ahora'")),env);
 assert.deepEqual(Array.from(env.localesDashboardEnDirecto({user:{rol:'contabilidad'},query:{local:'Girona'}})),['Girona']);
 assert.deepEqual(Array.from(env.localesDashboardEnDirecto({user:{rol:'contabilidad'},query:{}})),['Blanes','Girona']);
 assert.deepEqual(Array.from(env.localesDashboardEnDirecto({user:{rol:'contabilidad',locales:['Blanes']},query:{local:'Girona'},scope:['Blanes']})),['Blanes']);
});

test('la Botiga se oculta del Dashboard y sigue disponible para Reservas',()=>{
 const botiga="Botiga d'en Mateu - Tordera", blanes="La Tapeta - Blanes";
 const env={LOCALES:[blanes,botiga],misLocales:()=>[],visiblesFE:(_,lista)=>lista,ambitoDeVista:()=>null,
  centroFE:local=>local,CURRENT:'dashboard',SELECCION:[blanes,botiga],DASH_LOCAL:'*varios*'};
 vm.runInNewContext(panel.slice(panel.indexOf('const VARIOS ='),panel.indexOf('/**\n * El ámbito se RECUERDA')),env);
 assert.deepEqual(Array.from(env.localesBase()),[blanes]);
 assert.equal(env.localActualFE(),blanes);
 env.DASH_LOCAL=botiga;
 assert.equal(env.localActualFE(),'');
 env.CURRENT='reservas';
 assert.deepEqual(Array.from(env.localesBase()),[blanes,botiga]);
 assert.equal(env.localActualFE(),botiga);
});

test('un total al que le falta un local dice cuál, y el orden de los locales no baila',()=>{
 const env={esc:String,num:String,eur:String,dec1:String,fechaCorta:String,nombreCortoLocal:s=>s.replace('La Tapeta - ',''),eur2:n=>Number(n).toFixed(2)};
 vm.runInNewContext(panel.slice(start,panel.indexOf('function renderDashboard(d)',start))+';this.falta=dashFaltan;',env);
 assert.deepEqual(Array.from(env.falta([{local:'La Tapeta - Blanes',ventas:0},{local:'Tribeca - Palafolls',ventas:null}],f=>f.ventas==null)),['Tribeca']);
 const z={mesas:{},barra:{},otras:{}},l=(local,ocupadas)=>({local,disponible:true,capacidad:10,ocupadas,pendienteCentimos:0,zonas:z,tickets:[]});
 const orden=(...n)=>[...env.renderLocalesAhora({porLocal:n}).matchAll(/data-ahora-local="([^"]+)"/g)].map(m=>m[1]);
 assert.deepEqual(orden(l('A',1),l('B',9)),orden(l('A',9),l('B',1)));
});
test('con un solo día se ven los 7 anteriores, y en el móvil el resumen no tiene barra de periodo aparte',()=>{
 const css=readFileSync(new URL('../public/css/panel.css',import.meta.url),'utf8');
 assert.match(panel,/addDaysStr\(from,-7\)}&to=\$\{addDaysStr\(from,-1\)}/);
 assert.match(css,/\.main:has\(\.dashboard-view\)>\.mobile-period\{display:none\}/);
 assert.match(render('2026-10-10','2026-10-10',null),/class="dash-periodo" data-act="period-custom"/);
});
test('en el móvil cada local dice lo que tiene por cobrar, no las mesas',()=>{
 const css=readFileSync(new URL('../public/css/panel.css',import.meta.url),'utf8');
 assert.match(css,/\.dl-sala:has\(\+\.dl-cobrar\)\{display:none\}/);
 assert.doesNotMatch(css,/\.dl-cobrar\{display:none\}/);
});
