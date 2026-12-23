import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {moduloDeRuta,moduloPermitido,modulosDeRol,localForzado} from '../../src/modules/usuarios/permisos.js';
import {mandaEnContabilidad} from '../../src/modules/usuarios/contabilidad-global.js';
import {LOCALES} from '../../src/modules/facturas/local-canonico.js';
const server=fs.readFileSync(new URL('../../server.js',import.meta.url),'utf8');
const source=server.slice(server.indexOf('function requireAuth(roles'),server.indexOf('// Ámbito por local a nivel de servidor'));
function acceso(roles,path,payload={rol:'contabilidad'}){
 const auth=vm.runInNewContext(source+';requireAuth',{jwt:{verify:()=>payload},JWT_SECRET:'test',moduloDeRuta,moduloPermitido,sesiones:{comprobar:()=>null}});
 let status=200,passed=false;
 const res={status(n){status=n;return this;},json(){return this;}};
 auth(roles)({headers:{authorization:'Bearer prueba'},path},res,()=>{passed=true;});
 return {status,passed};
}
const routes=[...server.matchAll(/app\.(get|post|put|patch|delete)\(['"](\/api\/facturas[^'"]*)['"],\s*requireAuth\((\[[^\]]*\])/g)].map(m=>({method:m[1],path:m[2],roles:vm.runInNewContext(m[3])}));
// Reservadas a Dirección: borrar pruebas, el registro técnico y el arreglo puntual de pagos históricos.
const SOLO_DIRECCION=new Set(['post /api/facturas/reset-test','get /api/facturas/incidencias','patch /api/facturas/:id/pago-direccion']);
// Mandan sobre todo el grupo: Dirección y quien lleva la contabilidad de TODOS los locales (Silvia).
const TODO_EL_GRUPO=['get /api/facturas/reglas-local','put /api/facturas/reglas-local','get /api/facturas/umbral-producto','put /api/facturas/umbral-producto',
 'put /api/facturas/proveedor-pago-local','get /api/facturas/referencias-historicas','post /api/facturas/referencias-historicas'];
test('lo que manda sobre todo el grupo pasa además por soloMandaContabilidad',()=>{
 for(const r of TODO_EL_GRUPO){const [m,p]=r.split(' ');
  assert.match(server,new RegExp(`app\\.${m}\\(['"]${p}['"], ?requireAuth\\(\\['direccion','contabilidad'\\]\\),soloMandaContabilidad,`),r);}
});
test('manda en Contabilidad Dirección y Silvia con todos los locales; nadie más',()=>{
 const s={username:'silvia',rol:'contabilidad',local:'Oficina',locales_extra:JSON.stringify(LOCALES)};
 assert.equal(mandaEnContabilidad(s),true); assert.equal(mandaEnContabilidad({rol:'direccion'}),true);
 for(const u of [null,{...s,locales_extra:null},{...s,username:'otra'},{...s,rol:'marketing'},{...s,rol:'encargado'},{...s,modulos:['facturas']},{...s,modulos:['bancos']}])
  assert.equal(Boolean(mandaEnContabilidad(u)),false,JSON.stringify(u));
});
test('Contabilidad supera el middleware real en todas las acciones de facturas',()=>{
 assert.ok(routes.length>90);
 for(const r of routes){
  const esperado=SOLO_DIRECCION.has(`${r.method} ${r.path}`)?{status:403,passed:false}:{status:200,passed:true};
  assert.deepEqual(acceso(r.roles,r.path),esperado,`${r.method} ${r.path}`);
 }
});
test('las rutas reservadas a Dirección siguen existiendo y solo para Dirección',()=>{
 for(const ruta of SOLO_DIRECCION){
  const r=routes.filter(x=>`${x.method} ${x.path}`===ruta);assert.ok(r.length,ruta);
  for(const x of r)assert.deepEqual([...x.roles],['direccion'],ruta);
 }
});
test('las acciones de Contabilidad siguen cerradas a trabajadores y marketing',()=>{
 for(const r of routes)for(const rol of ['trabajador','marketing'])assert.equal(acceso(r.roles,r.path,{rol}).status,403,r.path);
});
test('Inventarios admite Contabilidad y respeta restricciones por módulo y local',()=>{
 const roles=vm.runInNewContext(server.match(/const INV_ROLES = (\[[^\]]*\])/)[1]);
 assert.equal(acceso(roles,'/api/inventario/productos').passed,true);
 assert.equal(acceso(roles,'/api/inventario/productos',{rol:'contabilidad',modulos:['bancos']}).status,403);
 assert.ok(modulosDeRol('contabilidad').includes('inventarios'));
 assert.equal(localForzado({rol:'contabilidad',local:'Local A'},'inventarios'),'Local A');
});
test('Contabilidad no obtiene permisos generales de Dirección ni RRHH',()=>{
 for(const roles of [['direccion'],['direccion','rrhh'],['direccion','encargado']])assert.equal(acceso(roles,'/api/usuarios').status,403);
});

test('el acceso a configuración fiscal es visible para Contabilidad y Dirección',()=>{
 const panel=fs.readFileSync(new URL('../../public/panel/app.js',import.meta.url),'utf8');
 const condition=panel.match(/\$\{([^{}]+) \? `<button class="iconbtn" data-act="estab-config"/)[1];
 for(const rol of ['direccion','contabilidad','rrhh','trabajador']){
  assert.equal(vm.runInNewContext(condition,{USER:{rol}}),['direccion','contabilidad'].includes(rol));
 }
});

test('la allowlist de módulos también protege Compras y Analítica en la API (G1)',()=>{
 const soloRrhh={rol:'contabilidad',modulos:['nominas','fichajes']};
 for(const r of routes.filter(r=>!r.path.startsWith('/api/facturas/subir')))assert.equal(acceso(r.roles,r.path,soloRrhh).status,403,`${r.method} ${r.path}`);
 assert.equal(acceso(['direccion','contabilidad'],'/api/ventas/resumen',soloRrhh).status,403);
 // Productos lee de las mismas compras: quien tiene Productos sigue entrando.
 assert.equal(acceso(['direccion','contabilidad'],'/api/facturas/productos',{rol:'contabilidad',modulos:['productos']}).passed,true);
 // Y el encargado con «Subir factura» sigue pudiendo subir.
 assert.equal(acceso(['direccion','contabilidad','encargado'],'/api/facturas/subir',{rol:'encargado',modulos:['subirfactura']}).passed,true);
});
