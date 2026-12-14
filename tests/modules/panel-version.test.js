import {execFileSync} from 'node:child_process';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {registrarVersionPanel} from '../../src/modules/panel/version.js';

test('la versión publicada coincide con la del HTML y todos sus scripts y hojas llevan huella',()=>{
  const rutas=[];
  registrarVersionPanel({get(url,handler){rutas.push({url,handler});}}, fileURLToPath(new URL('../../public',import.meta.url)));
  const consultar = (handler, path) => {
    let cache, output;
    handler({path}, {set(k,v){if(k==='Cache-Control')cache=v;return this;},
      type(){return this;}, send(v){output=v;}, json(v){output=v;}, redirect(v){output=v;}});
    assert.equal(cache,'no-store');
    return output;
  };
  const pagina=consultar(rutas[0].handler,'/panel/');
  const {revision}=consultar(rutas[1].handler,'/api/panel/version');
  assert.match(revision,/^[0-9a-f]{12}$/);
  assert.ok(pagina.includes('content="'+revision+'"'));
  const activos=[...pagina.matchAll(/(?:src|href)="([^"]+\.(?:js|css)[^"]*)"/g)].map(m=>m[1]);
  assert.ok(activos.length>=15);
  assert.ok(activos.every(url=>/\?v=[0-9a-f]{12}$/.test(url)));
});

test('el servidor de publicación tiene sintaxis válida',()=>{
  const entrada=fileURLToPath(new URL('../../server.js',import.meta.url));
  execFileSync(process.execPath,['--check',entrada],{stdio:'pipe'});
});
