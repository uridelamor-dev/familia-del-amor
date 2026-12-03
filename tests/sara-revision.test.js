import { TRIBECA, cierreSemanalTribeca, horarioConfirmado } from '../src/modules/reservas/disponibilidad.js';
import { respuestaHorarioTribeca, corregirCierreTribeca } from '../src/modules/messaging/sara-horarios.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { revisarRespuesta, textoSeguro, confirmacionAcciones, acuseTrasIncidencia, confirmacionDocumentoEnviado, pideExcepcionPromocion } from '../src/modules/messaging/sara-revision.js';
import { condicionesPromociones, ADJUNTOS_SCHEMA } from '../src/modules/messaging/sara-promociones.js';
import { respuestaTrasHerramientas } from '../src/modules/messaging/respuesta-herramientas.js';
import { estaPausada, idiomaSugerido, lineaIdioma, pistaIdioma, pulirCatalan, datosCancelacionConfirmados, referenciaRespuesta, respuestaBreve, pidePersona, textoBreve } from '../src/modules/messaging/sara.js';
import { pausaBloqueante } from '../src/modules/messaging/atencion.js';
import { notaClubReserva, telefonoCarnet } from '../src/modules/messaging/sara-carnet.js';
import { anteponerCitado } from '../src/modules/messaging/contexto.js';

const valido = { decision: 'enviar', idioma: 'ca', respuesta: 'La promoció és el dia 1.', motivo: '', evidencias: ['Promoción: día 1'] };
const bloque = input => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', name: 'revisar_respuesta', input }] });
test('la revisión usa solo una herramienta sin acciones y exige evidencia literal', async () => {
  const r = await revisarRespuesta({ fuentes: 'Promoción: día 1', mensaje: 'Quin dia?', borrador: 'El dia 1', crear: async args => {
    assert.equal(args.tools.length, 1); assert.equal(args.tool_choice.name, 'revisar_respuesta');
    assert.equal(JSON.parse(args.messages[0].content).fuentesOficiales, 'Promoción: día 1');
    return bloque(valido);
  } });
  assert.equal(r.idioma, 'ca');
  await assert.rejects(revisarRespuesta({ fuentes: 'Promoción: día 1', crear: async () => bloque({ ...valido, evidencias: ['Vale cualquier día'] }) }), /revision_no_valida/);
});
test('revisión truncada, vacía o mal formada no se envía', async () => {
  for (const r of [{ ...bloque(valido), stop_reason: 'max_tokens' }, bloque({}), bloque({ ...valido, respuesta: '', evidencias: [] })]) {
    await assert.rejects(revisarRespuesta({ fuentes: '', crear: async () => r }));
  }
});
test('excepciones se detectan en tres idiomas, sin confundir una reserva corriente', () => {
  for (const m of ['¿Puedo usarlo otro día?', 'Puc venir un altre dia?', 'Can I use it another day?', 'Podem fer una excepció?']) {
    assert.equal(pideExcepcionPromocion(m, 'Invitación a desayuno gratuito'), true, m);
  }
  assert.equal(pideExcepcionPromocion('Quiero cambiar la fecha de mi reserva'), false);
  assert.equal(pideExcepcionPromocion('Quina és l’adreça?', 'Promoció esmorzar'), false);
});
test('condiciones no mezclan cupón con oferta de caja ni revelan secretos', () => {
  const r = JSON.parse(condicionesPromociones([{ id: 1, nombre: 'Cupón', token: 'SECRETO', hasta: null }], [{ id: 2, nombre: 'Desayuno', estado: 'publicada', texto_camarero: 'INTERNO' }]));
  assert.match(r.cupones[0].hasta, /No consta/); assert.equal(r.promociones_en_caja[0].referencia, 'caja:2');
  assert.doesNotMatch(JSON.stringify(r), /SECRETO|INTERNO/);
});

const wa = readFileSync(new URL('../whatsapp.js', import.meta.url), 'utf8');
function conversacion({ respuesta = 'Dime algo', revision = { ...valido, respuesta: 'Digues-me què necessites.', evidencias: [] }, falloDerivacion = false, falloRevision = false, accion = false, resultadoAccion, historial = [], citado = null, solicitud = {}, carnetResolver = null, revisarPeticion = () => {} }  = {}) {
  let llamadas = 0, acciones = [];
  const env = { console, respuestaHorarioTribeca, corregirCierreTribeca, estaPausada, pausaBloqueante, notaClubReserva, telefonoCarnet, carnetResolver, respuestaTrasHerramientas, revisarRespuesta, textoSeguro, confirmacionAcciones, acuseTrasIncidencia, confirmacionDocumentoEnviado, pideExcepcionPromocion,
    perfilLoader: async () => null, resolverTelefono: async () => '34600111222', campanaLoader: async () => ({ texto: 'Promoción: día 1', idioma: 'ca' }), reservaLoader: null,
    conversaciones: new Map(), historialLoader: historial.length ? async () => [...historial] : null, MAX_HISTORIAL: 10, SESION_TTL_SEG: 100,
    getContextoFechaHora: () => '2026-10-04', idiomaSugerido, lineaIdioma, pistaIdioma, pulirCatalan, datosCancelacionConfirmados, referenciaRespuesta, respuestaBreve, pidePersona, textoBreve,
    onActualizarPerfil: null, saraConfigLoader: async () => 'Promoción: día 1', SYSTEM_PROMPT: '## Nuestros locales Local A ## Carta, platos',
    buildPerfilContext: () => '', ctxAnteponerCitado: anteponerCitado, TOOLS: [], Anthropic: { RateLimitError: class extends Error {} },
    lineaError: () => 'Error controlado', redactar: () => ({}),
    ejecutarHerramienta: async b => { acciones.push(b.name); return { content: resultadoAccion && b.name !== 'pasar_a_persona' ? resultadoAccion : b.name === 'enviar_documento' ? 'Documento enviado al cliente correctamente.' : 'Acción registrada', is_error: falloDerivacion }; },
    getAnthropic: () => ({ messages: { create: async args => {
      if (args.tool_choice) { revisarPeticion(JSON.parse(args.messages[0].content)); if (falloRevision) throw new Error('proveedor'); return bloque(revision); }
      llamadas++;
      if (accion && llamadas === 1) return { stop_reason: 'tool_use', content: [{ type: 'tool_use', name: typeof accion === 'string' ? accion : 'registrar_reserva', id: 't1', input: solicitud }] };
      return { stop_reason: 'end_turn', content: [{ type: 'text', text: respuesta }] };
    } } }),
  };
  const a = wa.indexOf('async function incluirClubEnRespuesta('), b = wa.indexOf('// Ejecuta una herramienta', a);
  vm.runInNewContext(wa.slice(a, b), env);
  return { run: m => env.responderConIA('test', m, null, null, citado), acciones, llamadas: () => llamadas };
}
test('turno real: preguntar por otro día consulta condiciones antes de decidir una derivación', async () => {
  const c = conversacion({ revision: { ...valido, respuesta: 'La promoció és el dia 1.' } });
  assert.equal(await c.run('Puc venir un altre dia?'), 'La promoció és el dia 1.');
  assert.equal(c.llamadas(), 1); assert.deepEqual(c.acciones, []);
  for (const falloDerivacion of [true, false]) {
    const d = conversacion({ falloDerivacion, revision: { ...valido, decision:'consultar',motivo:'Solicita una excepción que requiere autorización',respuesta:'',evidencias:[] } });
    assert.equal(await d.run('Puc venir un altre dia?'), textoSeguro(falloDerivacion ? 'error' : 'consulta', 'ca'));
    assert.equal(d.llamadas(), 1); assert.deepEqual(d.acciones, ['pasar_a_persona']);
  }
});
test('turno real: al cliente llega la revisión en catalán, no el borrador mezclado', async () => {
  const c = conversacion(); assert.equal(await c.run('Vull saber com funciona'), 'Digues-me què necessites.');
});
test('turno real: respuesta sin fundamento se sustituye por consulta registrada', async () => {
  const c = conversacion({ respuesta: 'Sí, vale el día 2', revision: { ...valido, decision: 'consultar', respuesta: '', motivo: 'Fecha sin confirmar', evidencias: [] } });
  assert.equal(await c.run('Puc venir dissabte?'), textoSeguro('consulta', 'ca'));
  assert.deepEqual(c.acciones, ['pasar_a_persona']);
});
test('fallar la revisión tras ejecutar una acción no invita a repetirla ni la duplica', async () => {
  const c = conversacion({ accion: true, falloRevision: true });
  assert.equal(await c.run('Vull reservar una taula'), textoSeguro('consulta', 'ca'));
  assert.deepEqual(c.acciones, ['registrar_reserva', 'pasar_a_persona']);
});
test('migración SQL conserva originales privados, admite pausa y no duplica adjuntos', { skip: !process.env.TEST_PGLITE_MODULE }, async () => {
  const { PGlite } = await import(process.env.TEST_PGLITE_MODULE); const db = new PGlite();
  try {
    await db.exec('CREATE TABLE whatsapp_messages(id SERIAL PRIMARY KEY, respuesta TEXT NOT NULL)');
    await db.exec(ADJUNTOS_SCHEMA); await db.exec(ADJUNTOS_SCHEMA);
    await db.query('INSERT INTO whatsapp_messages(respuesta,adjuntos) VALUES (NULL,$1)', [JSON.stringify(['00000000-0000-4000-8000-000000000001'])]);
    const datos = Buffer.from('%PDF-1.7');
    await db.query('INSERT INTO wa_adjuntos(id,jid,mensaje_id,nombre,mime,datos) VALUES ($1,$2,$3,$4,$5,$6)', ['00000000-0000-4000-8000-000000000001', 'test', 'a1', 'archivo.pdf', 'application/pdf', datos]);
    const { rows } = await db.query('SELECT datos FROM wa_adjuntos'); assert.deepEqual(Buffer.from(rows[0].datos), datos);
    await assert.rejects(db.query("INSERT INTO wa_adjuntos(id,jid,mensaje_id,nombre,mime,datos) SELECT '00000000-0000-4000-8000-000000000002',jid,mensaje_id,nombre,mime,datos FROM wa_adjuntos"));
  } finally { await db.close(); }
});

test('recupera una revisión inválida de Girona y cinco personas sin ejecutar acciones', async () => {
  let llamadas = 0; const diagnosticos = [];
  const r = await revisarRespuesta({
    fuentes: 'Local: La Tapeta Girona', mensaje: 'La tapeta girona\nAl final serem 5', idioma: 'ca',
    borrador: 'A quin nom fem la reserva?', resultadosAcciones: [], diagnostico: d => diagnosticos.push(d),
    crear: async args => {
      llamadas++;
      assert.deepEqual(args.tools.map(t => t.name), ['revisar_respuesta']);
      assert.equal(JSON.parse(args.messages[0].content).mensaje, 'La tapeta girona\nAl final serem 5');
      if (llamadas === 1) return bloque({ ...valido, evidencias: ['Cinco personas'] });
      assert.match(args.system, /evidencia_no_literal/);
      return bloque({ ...valido, respuesta: 'A quin nom fem la reserva?', evidencias: [] });
    },
  });
  assert.equal(r.respuesta, 'A quin nom fem la reserva?'); assert.equal(llamadas, 2);
  assert.deepEqual(diagnosticos, [{ intento: 1, motivo: 'evidencia_no_literal' }]);
});
test('una revisión repetidamente inválida nunca envía el borrador ni inventa evidencias', async () => {
  let llamadas = 0;
  await assert.rejects(revisarRespuesta({ fuentes: 'Promoción: día 1', borrador: 'Puedes desayunar gratis cualquier día',
    crear: async () => { llamadas++; return bloque({ ...valido, evidencias: ['Gratis cualquier día'] }); },
  }), /revision_no_valida:evidencia_no_literal/);
  assert.equal(llamadas, 2);
});
test('fallo de transporte no inicia otra revisión adicional', async () => {
  let llamadas = 0;
  await assert.rejects(revisarRespuesta({ crear: async () => { llamadas++; throw new Error('timeout'); } }), /timeout/);
  assert.equal(llamadas, 1);
});
test('revisión inválida tras una reserva reintenta solo la revisión', async () => {
  let revisiones = 0;
  const revision = { ...valido, respuesta: 'Reserva registrada.', evidencias: [] };
  Object.defineProperty(revision, 'idioma', { get: () => ++revisiones === 1 ? 'cat' : 'ca' });
  const c = conversacion({ accion: true, revision });
  assert.equal(await c.run('Vull reservar una taula'), 'Reserva registrada.');
  assert.deepEqual(c.acciones, ['registrar_reserva']);
});
test('avisos consecutivos se suprimen por cliente, conservando respuestas válidas y reintentos posteriores', async () => {
  const { crearControlAvisos } = await import('../src/modules/messaging/sara-revision.js');
  let tiempo = 0; const control = crearControlAvisos({ ahora: () => tiempo });
  const aviso = textoSeguro('error', 'ca');
  assert.equal(control.omitir('a', aviso), false);
  control.enviado('a', aviso);
  tiempo = 13000;
  assert.equal(control.omitir('a', aviso), true);
  assert.equal(control.omitir('b', aviso), false);
  assert.equal(control.omitir('a', aviso, 'Otra pregunta'), false);
  assert.equal(control.omitir('a', 'A quin nom?'), false);
  control.enviado('a', 'A quin nom?');
  assert.equal(control.omitir('a', aviso), false);
  control.enviado('a', aviso); tiempo += 60000;
  assert.equal(control.omitir('a', aviso), false);
});

test('la confirmación de un documento admite como evidencia el resultado real del envío', async () => {
  const resultado = { content: 'Documento enviado al cliente correctamente.', is_error: false };
  const args = { fuentes: '', resultadosAcciones: [{ herramienta: 'enviar_documento', resultado }],
    crear: async () => bloque({ ...valido, evidencias: [resultado.content], respuesta: 'Aquí tens la carta.' }) };
  assert.equal((await revisarRespuesta(args)).decision, 'enviar');
  await assert.rejects(revisarRespuesta({ ...args, resultadosAcciones: [{ herramienta: 'enviar_documento', resultado: { ...resultado, is_error: true } }] }), /revision_no_valida/);
});
test('respaldo de entrega no confunde un PDF enviado con reservas o documentos fallidos', () => {
  const doc = { herramienta: 'enviar_documento', resultado: { is_error: false, content: 'Documento enviado al cliente correctamente.' } };
  assert.equal(confirmacionDocumentoEnviado([doc], 'es'), 'Aquí tienes el documento.');
  for (const acciones of [[], [{ ...doc, resultado: { is_error: true } }], [{ ...doc, resultado: { is_error: false, content: 'No encontrado' } }], [doc, { herramienta: 'registrar_reserva', resultado: { is_error: false } }]]) {
    assert.equal(confirmacionDocumentoEnviado(acciones), null);
  }
});

test('turno real: tras enviar el PDF un fallo del revisor confirma la entrega sin reenviarlo', async () => {
  const c = conversacion({ accion: 'enviar_documento', falloRevision: true });
  assert.equal(await c.run('Tens la carta de Girona?'), 'Aquí tens el document.');
  assert.deepEqual(c.acciones, ['enviar_documento']);
});

for (const [accion, resultadoAccion, esperado] of [
 ['registrar_reserva','Reserva registrada correctamente.','registrada'],
 ['cancelar_reserva','Reserva cancelada correctamente. Confírmale al cliente con amabilidad que su reserva ha quedado cancelada.','cancel·lada'],
]) test('fallo del revisor conserva el resultado real de '+accion, async()=>{
 const c=conversacion({accion,resultadoAccion,falloRevision:true});
 assert.match(await c.run('La meva reserva'),new RegExp(esperado));
 assert.deepEqual(c.acciones,[accion]);
});
test('un Ok después de una incidencia no vuelve al modelo ni repite acciones',async()=>{
 const c=conversacion({falloRevision:true});
 await c.run('Vull reservar');const llamadas=c.llamadas();
 const r=await c.run('Ok');assert.equal(c.llamadas(),llamadas);
 assert.deepEqual(c.acciones,['pasar_a_persona']);assert.doesNotMatch(r,/torna|volver|again/i);
});

test('auditoría: una respuesta larga o con idioma distinto debe corregirse antes de salir', async () => {
  let intento = 0;
  const rechazos = [];
  const ejemplos = [
    { ...valido, respuesta: ('Pots venir amb nosaltres aquest diumenge. ').repeat(20) },
    { ...valido, idioma: 'es', respuesta: '¿En qué local?' },
  ];
  for (const defectuosa of ejemplos) {
    intento = 0;
    const r = await revisarRespuesta({
      mensaje: 'Bon dia, voldria reservar per diumenge', idioma: 'ca', idiomaObligatorio: 'ca',
      diagnostico: d => rechazos.push(d.motivo), crear: async () => bloque(++intento === 1 ? defectuosa : {
        ...valido, respuesta:'En quin local?', evidencias: [],
      }),
      fuentes: 'Promoción: día 1',
    });
    assert.equal(r.respuesta, 'En quin local?');
  }
  assert.deepEqual(rechazos, ['respuesta_extensa', 'idioma']);
});

test('auditoría: llegada, agradecimiento y siete comensales ya confirmados se acusan sin derivar', async () => {
  for (const [cliente, anterior, esperado] of [
    ['Arrivo! Gracias', 'Reserva confirmada', '¡Hasta ahora!'],
    ['Ok perfecto, gracias', 'El Club és vàlid als locals participants.', '¡De nada!'],
    ['Gracias! Seremos 6 adultos y 1 niño', '✅ Reserva confirmada\n7 personas', 'Gracias por aclararlo.'],
  ]) {
    const c = conversacion({ historial:[{role:'assistant',content:anterior}] });
    assert.equal(await c.run(cliente), esperado);
    assert.equal(c.llamadas(), 0);
    assert.deepEqual(c.acciones, []);
  }
});

test('auditoría: un Ok tras una pregunta del equipo conserva la referencia frente a una campaña', async () => {
  const texto = 'Vols que canviem la reserva a les 21 h?';
  const c = conversacion({
    historial:[{ role:'assistant', content:texto },
      { role:'user', content:'[CONTEXTO INTERNO: El cliente recibió un mensaje de Familia del Amor, enviado por una campaña automática]' },
      { role:'assistant', content:'Dimarts de coques a 9 €.' }],
    revisarPeticion: cuerpo => assert.equal(cuerpo.referencia, texto),
    revision:{ ...valido, respuesta:'A quin nom tens la reserva?', evidencias:[] },
  });
  assert.equal(await c.run('Ok'), 'A quin nom tens la reserva?');
  assert.equal(c.llamadas(), 1);
  assert.deepEqual(c.acciones, []);
});

test('auditoría: la pregunta de Club en Tordera no puede derivarse desde el borrador', async () => {
  const c = conversacion({
    accion:'pasar_a_persona',
    revision:{...valido, idioma:'es', respuesta:'El Club se usa en La Tapeta de Blanes, Lloret y Girona.', evidencias:[]},
  });
  assert.match(await c.run('¿Puedo usar la tarjeta en Tordera?'), /Blanes, Lloret y Girona/);
  assert.deepEqual(c.acciones, []);
});

test('auditoría: una incidencia real pide intervención, sin abrir una segunda derivación', async () => {
  const c = conversacion({
    accion:'pasar_a_persona',
    revision:{...valido, decision:'consultar', motivo:'El local debe revisar una reserva confirmada con el establecimiento cerrado.',
      respuesta:'Em sap greu que trobéssiu el local tancat.', evidencias:[]},
  });
  assert.equal(await c.run('Vam anar amb reserva i ens vam trobar el local tancat'), 'Em sap greu que trobéssiu el local tancat. He passat el teu missatge a l’equip.');
  assert.deepEqual(c.acciones, ['pasar_a_persona']);
  assert.equal(pidePersona('No hace falta hablar con un encargado'), false);
  assert.equal(pidePersona('No quiero un bot'), true);
});

test('confirmación por chat añade la nota del Club solo para el teléfono del remitente', async () => {
  const corre = async telefono => {
    const c = conversacion({
      accion:'registrar_reserva', resultadoAccion:'Reserva registrada correctamente.',
      solicitud:{telefono,local:'La Tapeta - Girona'},
      revision:{...valido,respuesta:'Reserva confirmada.',evidencias:[]},
      carnetResolver: async () => ({estado:'encontrado', url:'https://example.test/t?token=privado'}),
    });
    return c.run('Vull reservar una taula');
  };
  assert.match(await corre('600111222'), /targeta del Club/);
  assert.doesNotMatch(await corre('600333444'), /targeta del Club/);
});

test('la última reserva del historial no autoriza elegir entre dos horas', async () => {
  const datos = {dia:'2026-11-28', hora:'21:00', local:'La Tapeta - Blanes',nombre:'Prueba'};
  assert.deepEqual(datosCancelacionConfirmados(datos, ['Cancela la del sábado.'], 'Tu última reserva es a las 21:00'), {dia:datos.dia});
  assert.deepEqual(datosCancelacionConfirmados(datos, ['La de las 21 en La Tapeta Blanes'], '¿La de las 20:00 o las 21:00?'),
    {dia:datos.dia,hora:'21:00',local:'La Tapeta - Blanes'});
  assert.deepEqual(datosCancelacionConfirmados(datos, ['Sí'], '¿Cancelo la de las 20:00 o la de las 21:00?'), {dia:datos.dia});
  assert.deepEqual(datosCancelacionConfirmados(datos, ['Sí'], '¿Cancelo la de las 21:00 en La Tapeta Blanes?'),
    {dia:datos.dia,hora:'21:00',local:'La Tapeta - Blanes'});
});


test('la pregunta sobre el domingo en Tribeca usa el horario confirmado aunque el historial diga reformas',async()=>{
 const historial=[{role:'assistant',content:'Tribeca está cerrado hasta el 31 de diciembre por reformas.'}];
 const c=conversacion({historial,falloRevision:true});
 assert.match(await c.run('¿Abre Tribeca este domingo?'),/cierra los martes. El resto de días abre/i);
 assert.equal(c.llamadas(),0);
 assert.deepEqual(c.acciones,[]);
 assert.match(respuestaHorarioTribeca('Obre Tribeca els diumenges?','ca'),/tanca els dimarts/);
 assert.match(respuestaHorarioTribeca('Is Tribeca open on Sunday?','en'),/closed on Tuesdays/);
 assert.equal(respuestaHorarioTribeca('¿Puedo reservar mesa en Tribeca el martes?','es'),null);
});

test('el turno de Sara descarta un cierre por reformas incluso si el revisor lo acepta',async()=>{
 const respuesta='Tribeca está cerrado hasta el 31 de diciembre por reformas.';
 const c=conversacion({respuesta,revision:{...valido,idioma:'es',respuesta,evidencias:[]}});
 assert.match(await c.run('Quiero una mesa en Tribeca para el domingo'),/cierra los martes/i);
 assert.equal(c.llamadas(),1);
 assert.deepEqual(c.acciones,[]);
 assert.equal(corregirCierreTribeca({mensaje:'¿Puedo reservar en Tribeca?',respuesta:'Las reservas están cerradas ese día.',idioma:'es'}),null);
 assert.match(corregirCierreTribeca({referencia:'Tribeca',respuesta:'No abre hasta el 31 de diciembre.',idioma:'es'}),/martes/);
});

test('el calendario de Tribeca marca solo el martes como cierre semanal',()=>{
 assert.deepEqual(Object.entries(horarioConfirmado(TRIBECA).semana).filter(([,franjas])=>!franjas.length).map(([dia])=>dia),['2']);
 assert.equal(cierreSemanalTribeca(TRIBECA,'2026-11-29'),false);
 assert.equal(cierreSemanalTribeca(TRIBECA,'2026-12-01'),true);
 assert.equal(cierreSemanalTribeca(TRIBECA,'2026-02-31'),false);
 assert.equal(cierreSemanalTribeca('Can Mateu - Tordera','2026-12-01'),false);
});
