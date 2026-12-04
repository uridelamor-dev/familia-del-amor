import {test} from 'node:test';
import assert from 'node:assert/strict';
import {idiomaSugerido,pistaIdioma,pulirCatalan} from '../src/modules/messaging/sara.js';
test('Los datos de reserva en catalán mantienen también los avisos automáticos en catalán',()=>{
 assert.equal(pistaIdioma('Al final serem 5'),'ca');
 assert.equal(pistaIdioma('Serem 5'),'ca');
 assert.equal(idiomaSugerido({mensajesCliente:['La tapeta girona','Al final serem 5']}).idioma,'ca');
 assert.equal(idiomaSugerido({mensajesCliente:['Al final serem 5','La tapeta girona']}).idioma,'ca');
 assert.equal(idiomaSugerido({mensajesCliente:['Serem 5','Quiero cambiar la hora']}).idioma,'es');
});

test('mantiene el catalán al aclarar una consulta de Girona con dos palabras en castellano',()=>{
 const pregunta='Una pregunta, el 31/12 teniu obert per sopar?';
 assert.equal(pistaIdioma(pregunta),'ca');
 assert.deepEqual(idiomaSugerido({mensajesCliente:[pregunta,'Para cenar']}),{idioma:'ca',fuente:'historial'});
 assert.equal(pulirCatalan('Perfecto, llavors a La Tapeta de Girona.', 'ca'),'Perfecte, llavors a La Tapeta de Girona.');
 assert.equal(idiomaSugerido({mensajesCliente:[pregunta,'Quiero que me hables en castellano por favor.']}).idioma,'es');
});
