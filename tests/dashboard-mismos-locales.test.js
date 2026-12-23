import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {compararMismosLocales} from '../src/modules/dashboard/mismos-locales.js';
import {crearCachePeriodo} from '../src/modules/dashboard/cache-periodo.js';
import {rangoAnterior} from '../src/modules/dashboard/periodos.js';
const f=(local,total,mas={})=>({local,total,disponible:true,parcial:false,...mas});
const v=(...porLocal)=>({porLocal});
test('sin huecos es la resta de siempre, al céntimo',()=>{
 assert.deepEqual(compararMismosLocales(v(f('A',100.10),f('B',50.20)),v(f('A',100),f('B',20))),{actual:150.3,anterior:120,diferencia:30.3,variacion:25.3,sin:[]});
});
test('si a un lado le falta un local, se quita de los dos y se dice',()=>{
 const hoy=v(f('A',100),f('Tribeca',0,{disponible:false})),antes=v(f('A',80),f('Tribeca',500));
 assert.deepEqual(compararMismosLocales(hoy,antes),{actual:100,anterior:80,diferencia:20,variacion:25,sin:['Tribeca']});
 assert.equal(compararMismosLocales(antes,hoy).diferencia,-20);
 assert.deepEqual(compararMismosLocales(v(f('A',100),f('B',7,{parcial:true})),v(f('A',80),f('B',9))).sin,['B']);
});
test('sin ningún local en común no se inventa nada, y un cero comprobado sí cuenta',()=>{
 assert.equal(compararMismosLocales(v(f('A',1,{parcial:true})),v(f('A',2))),null);
 assert.equal(compararMismosLocales(null,v(f('A',2))),null);
 const r=compararMismosLocales(v(f('A',10)),v(f('A',0)));assert.equal(r.diferencia,10);assert.equal(r.variacion,null);
});
test('ayer se compara con el día anterior y se llama así',()=>{
 assert.deepEqual(rangoAnterior('2026-12-22','2026-12-22','ayer'),{from:'2026-12-21',to:'2026-12-21',etiqueta:'el día anterior'});
});
test('recién arrancado: si los TPV tardan sale lo guardado, y con esperar llega lo bueno',async()=>{
 let soltar;const leer=crearCachePeriodo({esperarMs:async()=>{}});
 const lento=()=>new Promise(r=>{soltar=()=>r({total:2});});
 const a=await leer('k',lento,{rapido:async()=>({total:1})});
 assert.equal(a.total,1);assert.equal(a.lectura.actualizando,true);
 const b=leer('k',()=>{throw Error('duplicado');},{esperar:true});soltar();
 assert.equal((await b).total,2);assert.equal((await leer('k',lento,{rapido:async()=>({total:9})})).total,2);
});
test('si los TPV contestan a tiempo, o no hay nada guardado, no se enseña un dato a medias',async()=>{
 const leer=crearCachePeriodo({esperarMs:()=>new Promise(()=>{})});
 assert.equal((await leer('a',async()=>({total:5}),{rapido:async()=>assert.fail('no toca')})).total,5);
 let soltar;const otro=crearCachePeriodo({esperarMs:async()=>{}});
 const p=otro('b',()=>new Promise(r=>{soltar=()=>r({total:7});}),{rapido:async()=>null});
 setTimeout(()=>soltar(),5);assert.equal((await p).total,7);
});
test('lo rápido no pregunta a ningún TPV, y Contabilidad siempre pregunta',()=>{
 const s=readFileSync(new URL('../server.js',import.meta.url),'utf8');
 const fn=s.slice(s.indexOf('async function periodoDeLocal('),s.indexOf('// Estado de la integración por local'));
 assert.match(fn,/rapido \? null : ventasRangoLive\(/);assert.equal(fn.split('ventasRangoLive(').length,2);
 assert.equal(s.split('saltarCaidas: true').length,2);
});
