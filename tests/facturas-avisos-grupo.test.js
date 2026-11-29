import {test} from 'node:test';
import assert from 'node:assert/strict';
import {avisoReenvioFactura,citarOriginalFactura,crearTandas} from '../src/modules/facturas/tandas-whatsapp.js';
import {crearRecepcion} from '../src/modules/facturas/recepcion.js';

test('el reenvío solo se pide por una validación anterior a guardar el original',async()=>{
 const cola=crearRecepcion({db:{run:async()=>assert.fail('No debe guardar adjuntos rechazados')}});
 for(const [archivo,instruccion] of [
  [{buffer:Buffer.alloc(0),mimeType:'image/jpeg'},/Vuelve a enviar/],
  [{buffer:Buffer.alloc(20*1024*1024+1),mimeType:'application/pdf'},/hasta 20 MB/],
  [{buffer:Buffer.from('doc'),mimeType:'text/plain'},/como foto o PDF/],
 ]){
  await assert.rejects(cola.recibir(archivo),error=>{
   assert.match(avisoReenvioFactura(error),instruccion);
   return true;
  });
 }
 for(const error of [new Error('timeout'),{recibido:true},{permanente:true},{codigoOriginal:'toString'}]){
  assert.equal(avisoReenvioFactura(error),null);
 }
});

test('la cita conserva el mensaje original y reconstruye la miniatura',()=>{
 const citado={key:{id:'foto'},message:{imageMessage:{caption:'Original'}},miniatura:Buffer.from('foto').toString('base64')};
 const {quoted}=citarOriginalFactura(citado);
 assert.equal(quoted.key.id,'foto');
 assert.deepEqual(quoted.message.imageMessage.jpegThumbnail,Buffer.from('foto'));
 assert.equal(quoted.miniatura,undefined);
 assert.equal(citado.message.imageMessage.jpegThumbnail,undefined);
 assert.deepEqual(citarOriginalFactura(null),{});
});


test('una solicitud de páginas pide la página exacta sin sustituir el original',async()=>{
 const mensajes=[], escrituras=[], consultas=[];
 const citado={key:{id:'primera-pagina'},message:{imageMessage:{}}};
 const db={
  all:async sql=>sql.includes('GROUP BY grupo') ? [{grupo:'grupo-pruebas'}]
    : [{id:9,citado,recepcion_id:2477,paginas:[2]}],
  run:async (sql,args)=>escrituras.push([sql,args]),
  get:async sql=>{consultas.push(sql);return null;},
 };
 const cola=crearTandas({db,lock:fn=>fn(),enviar:async (...args)=>{mensajes.push(args);return {key:{id:'respuesta'}};}});
 await cola.revisar();
 assert.equal(mensajes.length,1);
 assert.match(mensajes[0][1],/Envía la página 2/);
 assert.equal(mensajes[0][2].quoted.key.id,'primera-pagina');
 await cola.registrar({grupo:'grupo-pruebas',mensaje:'segunda-pagina',recepcionId:2518,citado,respondeA:'respuesta'});
 assert.match(consultas[0],/solicitarPaginas/);
 assert.equal(escrituras.at(-1)[1].at(-1),null);
});
