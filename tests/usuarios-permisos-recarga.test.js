import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import jwt from 'jsonwebtoken';
import { modulosDeRol, modulosEfectivos, sanearModulos } from '../src/modules/usuarios/permisos.js';
import { configurarPerfilesNominas, permisoNominas } from '../src/modules/rrhh/nominas-panel.js';
const panel=fs.readFileSync(new URL('../public/panel/app.js',import.meta.url),'utf8');
const server=fs.readFileSync(new URL('../server.js',import.meta.url),'utf8');
test('las casillas de todos los roles sobreviven al saneado y la recarga',()=>{
 const roles=panel.match(/const VIEW_ROLES = (.*);/)[1];
 const fn=panel.match(/function modulosDeRolFE\(rol\) \{[^\n]+/)[0];
 const get=vm.runInNewContext(`const VIEW_ROLES=${roles};${fn};modulosDeRolFE`);
 for(const rol of ['direccion','contabilidad','rrhh','encargado','marketing','trabajador']){
  const ids=Array.from(get(rol));
  assert.deepEqual(ids.sort(),modulosDeRol(rol).sort(),rol);
  assert.deepEqual(modulosEfectivos(rol,sanearModulos(rol,ids)).sort(),ids.sort());
  for(const id of ids) assert.ok(modulosEfectivos(rol,sanearModulos(rol,[id])).includes(id),`${rol}: ${id}`);
 }
});
const secret='clave-de-pruebas-solo-local-para-verificar-sesiones';
async function me(user){
 let handler;
 const start=server.indexOf('app.get("/api/auth/me"');
 const end=server.indexOf('// Gestión de usuarios',start);
 vm.runInNewContext(server.slice(start,end),{app:{get:(_p,_a,h)=>handler=h},requireAuth:()=>{},dbGet:async()=>{if(user instanceof Error)throw user;return user;},modulosEfectivos,permisoNominas,perfilesNominas:configurarPerfilesNominas(),localesDe:u=>u.local?[u.local]:[],marcadoActivo:u=>u.activo!==false,bajaEfectiva:u=>!!u.fecha_baja,hoyISO:()=> '2026-10-30',versionToken:u=>Number(u?.token_version)||0,jwt,JWT_SECRET:secret,SESION_DURA:'60d'});
 const exp=Math.floor(Date.now()/1000)+3600;
 let code=200,body;
 const res={status:c=>{code=c;return res;},json:b=>{body=b;}};
 await handler({user:{id:1,rol:'contabilidad',modulos:['dashboard'],exp}},res);
 return {code,body,exp};
}
// Dic 2026, decisión de Uriel: la sesión NO se cierra mientras se use. Abrir la app la renueva
// 60 días; la baja o el cambio de permisos la siguen cortando (token_version, cada 10 s).
test('recargar renueva los permisos de las acciones y alarga la sesión 60 días',async()=>{
 const {code,body,exp}=await me({id:1,rol:'contabilidad',modulos:['facturas','bancos'],local:'Blanes'});
 assert.equal(code,200);
 const payload=jwt.verify(body.token,secret);
 assert.deepEqual(payload.modulos,['bancos','facturas']);
 assert.ok(payload.exp>exp, 'abrir la app alarga la sesión');
 assert.ok(Math.abs(payload.exp-(Math.floor(Date.now()/1000)+60*86400))<120, 'hasta 60 días desde ahora');
 assert.deepEqual(payload.modulos,Array.from(body.user.modulos));
});
test("al recargar la cuenta Contabilidad recibe el perfil administrativo solo con Nóminas permitida",async()=>{
 const cuenta={id:1,username:"contabilidad",rol:"contabilidad"};
 const permitida=await me({...cuenta,modulos:["bancos","nominas"]});
 const restringida=await me({...cuenta,modulos:["bancos"]});
 assert.equal(permitida.body.user.nominas,"administracion");
 assert.equal(restringida.body.user.nominas,null);
});
test('no se renueva una cuenta borrada, inactiva o cuya consulta falla',async()=>{
 for(const u of [null,{id:1,activo:false},{id:1,fecha_baja:'2026-10-01'},new Error('db')]){
  const r=await me(u);assert.ok(r.code>=400);assert.equal(r.body.token,undefined);
 }
});
