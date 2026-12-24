import * as robots from '../src/modules/messaging/robots.js';
import {AVISO_ANTELACION_RESERVA} from '../src/modules/reservas/habilidad-sara.js';
import {cierreNavidad,avisoCierreNavidad,horasDisponibles,horarioConfirmado} from '../src/modules/reservas/disponibilidad.js';
import {pausaBloqueante} from '../src/modules/messaging/atencion.js';
import { conTurno } from '../src/modules/messaging/turno.js';
import { indicarEscribiendo } from '../src/modules/messaging/entrada-diferida.js';
import { crearControlAvisos } from '../src/modules/messaging/sara-revision.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { Readable } from 'node:stream';
import { prepararAdjunto } from '../src/modules/messaging/sara-adjuntos.js';
import { textoSeguro } from '../src/modules/messaging/sara-revision.js';
import { estaPausada, idiomaSugerido, pidePersona, MOTIVO_PAUSA } from '../src/modules/messaging/sara.js';
import { respuestaASeguimiento, CONTENTO, DESCONTENTO, DUDOSO } from '../src/modules/reservas/seguimiento.js';

const wa = readFileSync(new URL('../whatsapp.js', import.meta.url), 'utf8');
const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
test('el mismo mensaje no se procesa dos veces y la cola mantiene el orden por cliente', async () => {
  const env = {};
  const a = wa.indexOf('const colasPorJid = new Map();'), b = wa.indexOf('const NEREA_JID', a);
  vm.runInNewContext(wa.slice(a, b), env);
  const key = { remoteJid: 'uno', id: 'mensaje1' };
  assert.equal(env.entradaNueva(key), true); assert.equal(env.entradaNueva(key), false);
  assert.equal(env.entradaNueva({ ...key, remoteJid: 'dos' }), true);
  const orden = []; let liberar;
  const espera = new Promise(resolve => { liberar = resolve; });
  const p1 = env.encolarPorJid('uno', async () => { orden.push('inicio'); await espera; orden.push('fin'); });
  const p2 = env.encolarPorJid('uno', async () => orden.push('segundo'));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(orden, ['inicio']); liberar(); await Promise.all([p1, p2]);
  assert.deepEqual(orden, ['inicio', 'fin', 'segundo']);
});
function entrada({ estado = 'activa', fallaLectura = false, tomaManual = false, fallaPresencia = false, fallaEnvio = false } = {}) {
  const guardados = [], envios = [], llamadas = [], marcados = [];
  const perfil = { estado_ia: estado, idioma_ultimo: 'ca', pausado_por: estado === 'pausada' ? 'operador' : null };
  const env = { ...robots, frenoRobots: robots.crearFrenoRobots(), hoyMadridISO: () => '2026-12-24', atencionEntrada:null, pausaBloqueante, console, _marcarMensajeSistema: (jid, texto) => marcados.push(texto), conTurno, indicarEscribiendo, controlAvisosSara: crearControlAvisos(), estaPausada, idiomaSugerido, pidePersona, MOTIVO_PAUSA, textoSeguro,
    perfilLoader: async () => perfil, logBaileys: () => ({}), guardarAdjunto: async () => 'adjunto-1',
    downloadMediaMessage: async () => Readable.from([Buffer.from('%PDF-1.7')]),
    prepararAdjunto: args => prepararAdjunto({ ...args, interpretar: async () => {
      llamadas.push('leer'); if (fallaLectura) throw new Error('archivo_ilegible');
      return { etiqueta: 'Lectura del archivo', texto: 'Vull reservar una taula per a quatre persones.' };
    } }),
    onMessage: async x => guardados.push(x), onPausarIA: null, followupAwaitingReply: new Map(), seguimientoResolver: null,
    sock: { updateMediaMessage() {}, sendPresenceUpdate: async () => { if(fallaPresencia) throw Error('presencia no disponible'); }, sendMessage: async (_jid, x) => { if (fallaEnvio) throw Error('WhatsApp no confirmó el envío'); envios.push(x.text); } },
    responderConIA: async (_jid, texto) => {
      llamadas.push(texto);
      if (tomaManual) Object.assign(perfil, { estado_ia: 'pausada', pausado_por: 'operador' });
      return 'Per a quin dia?';
    },
  };
  const a = wa.indexOf('async function procesarBatch('), b = wa.indexOf('/**', a);
  const inicioEnvio = wa.indexOf('const mensajesAplicacion =');
  const finEnvio = wa.indexOf('const _mensajesSistema =', inicioEnvio);
  Object.assign(env, { generateMessageIDV2: () => 'id-simulado', setTimeout: () => ({unref() {}}) });
  vm.runInNewContext(wa.slice(inicioEnvio, finEnvio) + wa.slice(a, b), env);
  return { run: () => env.procesarBatch('cliente', [{ textoFinal: '[Archivo adjunto sin texto]', tieneAdjunto: true,
    msg: { key: { id: 'm1', remoteJid: 'cliente' }, message: { documentMessage: { mimetype: 'application/pdf' } } } }]), envios, guardados, llamadas, marcados,
    escribe: texto => env.procesarBatch('cliente', [{ textoFinal: texto, tieneAdjunto: false }]) };
}
test('entrada real: lectura y adjunto quedan en historial, no se envía la etiqueta vacía al modelo', async () => {
  const e = entrada(); await e.run();
  assert.deepEqual(e.envios, ['Per a quin dia?']); assert.deepEqual(e.marcados, e.envios); assert.match(e.guardados[0].texto, /Vull reservar/);
  assert.deepEqual([...e.guardados[0].adjuntos], ['adjunto-1']); assert.doesNotMatch(e.llamadas[1], /Archivo adjunto sin texto/);
});
test('entrada real: estando pausada archiva y permanece en silencio', async () => {
  const e = entrada({ estado: 'pausada' }); await e.run();
  assert.equal(e.envios.length, 0); assert.equal(e.llamadas.length, 0); assert.equal(e.guardados[0].respuesta, null);
  assert.deepEqual([...e.guardados[0].adjuntos], ['adjunto-1']);
  assert.equal(e.guardados[0].estadoSara, 'sara_pausada');
});
test('entrada real: lectura fallida no ejecuta acciones ni pierde el original', async () => {
  const e = entrada({ fallaLectura: true }); await e.run();
  assert.deepEqual(e.envios, [textoSeguro('adjunto', 'ca')]); assert.deepEqual(e.llamadas, ['leer']);
  assert.deepEqual([...e.guardados[0].adjuntos], ['adjunto-1']);
});
test('entrada real: toma manual durante la respuesta impide enviarla', async () => {
  const e = entrada({ tomaManual: true }); await e.run();
  assert.equal(e.envios.length, 0); assert.equal(e.guardados[0].respuesta, null);
});
test('saludos catalanes breves y seguimiento mantienen su idioma', () => {
  for (const m of ['Bon dia', 'Bona tarda!', 'Gràcies', 'D’acord']) assert.equal(idiomaSugerido({ mensajesCliente: [m] }).idioma, 'ca');
  for (const veredicto of [CONTENTO, DESCONTENTO, DUDOSO]) {
    const r = respuestaASeguimiento({ veredicto, idioma: 'ca', nombre: 'Marta', enlace: 'https://example.test' });
    assert.match(r.texto, /Gràcies/); assert.doesNotMatch(r.texto, /Gracias|contárnoslo|equipo/);
    assert.equal(r.pideResena, veredicto === CONTENTO);
  }
});
test('callback real: fallo al pausar se propaga y no permite afirmar que se ha derivado', async () => {
  let callback;
  const a = server.indexOf('  setOnPausarIA(async'), b = server.indexOf('  setGrupoFacturasPermitido(', a);
  const env = { console, setOnPausarIA: fn => { callback = fn; }, atencionWA:{abrir:async()=>{}}, saraMarcarPausa: () => ({}), isoConOffset: () => '',
    dbRun: async () => { throw new Error('base_no_disponible'); }, lineaErrorSql: () => 'error controlado' };
  vm.runInNewContext(server.slice(a, b), env);
  await assert.rejects(callback('cliente@s.whatsapp.net', {}), /base_no_disponible/);
});
test('callback real: una reserva solo informa éxito tras quedar guardada', async () => {
  for (const fallo of ['bloqueo', 'insert', 'despues', null]) {
    let callback, inserts=0;
    const a = server.indexOf('  setOnReserva(async'), b = server.indexOf('  // Grupos de WhatsApp por defecto', a);
    const env = { console, cierreNavidad, avisoCierreNavidad, AVISO_ANTELACION_RESERVA,
      setOnReserva: fn => { callback = fn; },
      disponibilidadReserva: async (local,dia,hora) => {
        if (fallo === 'bloqueo' && dia!=='2026-12-31') throw new Error('fallo');
        return horasDisponibles({dia,hora,horario:horarioConfirmado(local),ahora:new Date('2026-12-01T11:00:00Z')});
      },
      dbRun: async sql => { if (sql.includes('INSERT INTO reservas'))inserts++; if (fallo === 'insert') throw new Error('fallo'); return { id: 1 }; },
      upsertLeadFromReserva: () => {}, dbGet: async () => { if (fallo === 'despues') throw new Error('fallo'); return null; }, programarSeguimiento: async () => {} };
    const ini=server.indexOf('function respuestaDisponibilidadReserva');
    const fin=server.indexOf("app.get('/api/reservas/disponibilidad'",ini);
    vm.runInNewContext(server.slice(ini,fin)+server.slice(a,b),env);
    const cerrada=await callback({local:'La Tapeta - Girona',personas:2,dia:'2026-12-31',hora:'21:30',telefono:'600000001',nombre_reserva:'Prueba'},'cliente');
    assert.equal(cerrada.ok,false);
    assert.match(cerrada.mensaje,/16:00/);
    if(!fallo){
      const cercana=await callback({local:'La Tapeta - Girona',personas:2,dia:'2026-12-01',hora:'12:27',telefono:'600000001',nombre_reserva:'Prueba'},'cliente');
      assert.equal(cercana.motivo,'poca_antelacion');
      assert.equal(cercana.alternativa,'12:30');
      assert.equal(inserts,0);
    }

    const p = callback({ local: 'La Tapeta - Girona', personas: 2, dia: '2026-12-01', hora: '13:30', telefono: '600000001', nombre_reserva: 'Prueba' }, 'cliente');
    if (fallo === 'bloqueo' || fallo === 'insert') await assert.rejects(p, /fallo/);
    else assert.equal((await p).ok, true);
  }
});
test('la consulta GET de hora comprueba la regla de Sara sin registrar una reserva', async () => {
  let consultar;
  const inicio=server.indexOf('function respuestaDisponibilidadReserva');
  const fin=server.indexOf('app.post("/api/reservas",',inicio);
  vm.runInNewContext(server.slice(inicio,fin),{
    app:{get:(_ruta,fn)=>{consultar=fn;}},
    cierreNavidad,avisoCierreNavidad,AVISO_ANTELACION_RESERVA,
    disponibilidadReserva:async (local,dia,hora)=>horasDisponibles({
      dia,hora,horario:horarioConfirmado(local),ahora:new Date('2026-12-05T19:00:00Z'),
    }),
  });
  const revisar=async hora=>{
    let resultado;
    await consultar({query:{local:'La Tapeta - Girona',dia:'2026-12-05',hora}},
      {set:()=>{},json:datos=>{resultado=datos;}});
    return resultado;
  };
  assert.equal((await revisar('21:30')).ok,true);
  assert.equal((await revisar('20:30')).ok,true);
  assert.equal((await revisar('20:03')).motivo,'poca_antelacion');
});
test('endpoint de adjuntos exige autenticación de dirección y aplica caducidad', async () => {
  let handler; let protegida = false;
  const a = server.indexOf('app.get("/api/whatsapp/adjuntos/:id"'), b = server.indexOf('app.get("/api/whatsapp/mensajes"', a);
  const env = { app: { get: (_path, middleware, fn) => { assert.equal(middleware, 'autenticado'); handler = fn; } },
    requireAuth: roles => { assert.deepEqual([...roles], ['direccion']); protegida = true; return 'autenticado'; },
    dbGet: async sql => { assert.match(sql, /30 days/); return null; } };
  vm.runInNewContext(server.slice(a, b), env);
  let status;
  const res = { status: n => { status = n; return res; }, json: () => {}, sendStatus: n => { status = n; } };
  await handler({ params: { id: '00000000-0000-4000-8000-000000000001' } }, res);
  assert.equal(protegida, true); assert.equal(status, 404);
});

test('entrada real: responde aunque falle el indicador escribiendo', async () => { const e = entrada({ fallaPresencia: true }); await e.run(); assert.deepEqual(e.envios, ['Per a quin dia?']); assert.deepEqual(e.marcados, e.envios); });

test('marca el fallo de WhatsApp sin registrar como enviada la respuesta', async () => {
 const e = entrada({fallaEnvio:true}); await e.run();
 assert.deepEqual(e.envios, []);
 assert.equal(e.guardados[0].estadoSara, 'sara_fallo_envio');
 assert.equal(e.guardados[0].respuesta, null);
});

test('entrada real: el contestador de una clienta se guarda y Sara no dice nada (Eva, 24 dic 2026)', async () => {
  const e = entrada();
  await e.escribe("Hola i gràcies pel teu missatge! En aquest moment no et puc respondre, ho faré dins del horari laboral.");
  assert.deepEqual(e.envios, []); assert.deepEqual(e.llamadas, []);
  assert.equal(e.guardados[0].respuesta, null); assert.equal(e.guardados[0].estadoSara, 'sara_respuesta_automatica');
  await e.escribe('Hola, vull reservar per a 4 demà'); assert.equal(e.envios.length, 1);
  await e.escribe('Gràcies!'); await e.escribe('Gràcies! 😊');
  assert.equal(e.envios.length, 2); assert.equal(e.guardados.at(-1).estadoSara, 'sara_cortesia');
});
