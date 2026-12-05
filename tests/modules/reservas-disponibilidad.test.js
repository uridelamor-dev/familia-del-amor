import test from 'node:test';
import assert from 'node:assert/strict';
import {horasDisponibles,horarioConfirmado,LOCALES_RESERVA,cierreNavidad,respuestaHorarioNavidad,verificarAntelacionReserva} from '../../src/modules/reservas/disponibilidad.js';
const ahora=new Date('2026-11-26T09:20:00Z');
const slots=(local,dia,extra={})=>horasDisponibles({dia,horario:horarioConfirmado(local),ahora,...extra});
test('todos los locales: 29 horas cada media hora, límites 09–23',()=>{
 for(const local of LOCALES_RESERVA){const r=slots(local,'2026-11-27');assert.equal(r.horas.length,29);assert.equal(r.horas[0],'09:00');assert.equal(r.horas.at(-1),'23:00');assert.ok(!r.horas.includes('23:30'));}
});
test('Tribeca cierra martes; demás locales abren',()=>{
 for(const local of LOCALES_RESERVA)assert.equal(slots(local,'2026-12-01').horas.length,local==='Tribeca - Palafolls'?0:29);
});
test('bloqueos, fechas inválidas y horarios desconocidos no permiten reservar',()=>{
 assert.equal(slots(LOCALES_RESERVA[0],'2026-11-27',{bloqueado:true}).horas.length,0);
 for(const dia of ['2026-02-30','2026-11-25','basura'])assert.equal(slots(LOCALES_RESERVA[0],dia).ok,false);
 assert.equal(slots('Oficina','2026-11-27').ok,false);
});
test('horas pasadas según Madrid y cierres puntuales',()=>{
 assert.equal(slots(LOCALES_RESERVA[0],'2026-11-26').horas[0],'10:30');
 assert.equal(slots(LOCALES_RESERVA[0],'2026-11-27',{horario:{fechas:{'2026-11-27':[]}}}).horas.length,0);
});

test('Navidad y Fin de Año: los cierres de todos los locales prevalecen sobre el horario configurado',()=>{
 const dias=['2026-12-24','2026-12-25','2026-12-31','2027-01-01'];
 for(const local of LOCALES_RESERVA){
  const horario={fechas:Object.fromEntries(dias.map(d=>[d,[['08:00','24:00']]]))};
  for(const d of [dias[0],dias[2]]){
   const {horas}=slots(local,d,{horario});
   assert.equal(horas.at(-1),'15:30');
   assert.equal(cierreNavidad(d,'15:59'),false);
   assert.equal(cierreNavidad(d,'16:00'),true);
   assert.equal(cierreNavidad(d,'21:30:00'),true);
  }
  for(const d of [dias[1],dias[3]])assert.deepEqual(slots(local,d,{horario}).horas,[]);
 }
 assert.equal(cierreNavidad('2027-12-31','21:30'),false);
});

test('Sara contesta la disponibilidad festiva en el idioma detectado',()=>{
 const hoy='2026-12-04';
 assert.match(respuestaHorarioNavidad('Una pregunta, el 31/12 teniu obert per sopar?','ca',hoy),/tanquen a les 16 h/);
 assert.match(respuestaHorarioNavidad('Estáis abiertos para cenar el 25 de diciembre?','es',hoy),/cerrados/);
 assert.match(respuestaHorarioNavidad('Is it open on 1 January 2027 for lunch?','en',hoy),/closed/);
 assert.equal(respuestaHorarioNavidad('El 31/12 o 10/12 teniu obert?','ca',hoy),null);
 assert.equal(respuestaHorarioNavidad('Teniu obert el 31/12/2027?','ca',hoy),null);
});


test('antelación de Sara: 90 y 30 minutos pasan, 29 minutos y unos segundos no',()=>{
 const dia='2026-12-05', hora='21:30', madrid=x=>new Date(dia+'T'+x+'+01:00');
 for(const [ahora,motivo] of [['20:00:00',null],['21:00:00',null],['21:00:00.001','poca_antelacion'],['21:27:00','poca_antelacion']]){
  assert.equal(verificarAntelacionReserva(dia,hora,madrid(ahora)),motivo);
  const propuesta=slots('La Tapeta - Girona',dia,{hora,ahora:madrid(ahora)});
  assert.equal(propuesta.consulta.motivo,motivo);
  assert.equal(propuesta.horas.includes(hora),motivo===null);
 }
 const tarde=slots('La Tapeta - Girona',dia,{hora,ahora:madrid('21:27:00')});
 assert.equal(tarde.horas.find(h=>h>hora),'22:00');
 assert.equal(verificarAntelacionReserva('2026-12-06','09:00',new Date('2026-12-05T23:20:00Z')),null);
 assert.equal(verificarAntelacionReserva(dia,'25:00',madrid('20:00:00')),'hora_invalida');
 assert.equal(verificarAntelacionReserva('2026-02-31',hora,madrid('20:00:00')),'fecha_invalida');
});
