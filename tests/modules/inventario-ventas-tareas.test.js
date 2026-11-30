import {test} from "node:test";
import assert from "node:assert/strict";
import {compararVentasInventario} from "../../src/modules/inventario/mensual.js";
import {encargadoAdmisible,registrarTareasInventario} from "../../src/modules/inventario/tareas.js";
import {mapProducto} from "../../src/integrations/agora/reports.js";

test("compara consumo exclusivamente por ID único y unidad compatible",()=>{
 const filas=mapProducto({Message:{Report:{Sales:[{ProductId:12,ProductName:"Agua",ProductQuantity:8},
  {ProductId:12,ProductName:"Agua 1,5 L",ProductQuantity:3},{ProductName:"Aceite",ProductQuantity:5}]}}}).filas;
 assert.deepEqual(compararVentasInventario([{id:2,unidad:"ud",agora_product_id:"12"},
  {id:3,unidad:"l",agora_product_id:"11"}],filas),[{id:2,ventas:11}]);
 assert.deepEqual(compararVentasInventario([{id:2,unidad:"ud",agora_product_id:"12"},
  {id:3,unidad:"ud",agora_product_id:"12"}],filas),[]);
});

test("una tarea autorizada se registra en simulación sin llamar a WhatsApp",async()=>{
 const u={id:2,rol:"encargado",activo:1,local:"Lloret",telefono:"600000012"};
 assert.equal(encargadoAdmisible(u,"Girona"),false);
 let handler,envios=0,respuesta,escrito;
 registrarTareasInventario({get(){},put(){},post(_,auth,fn){handler=fn;}},{
  auth(){},authGestion(){},puedeAccederLocal:()=>true,modoReal:()=>false,enviar:async()=>envios++,
  dbGet:async sql=>sql.includes("FROM users")?u:{aviso_whatsapp:true},
  dbRun:async(sql,args)=>{escrito=args;return {id:42};},dbAll:async()=>[],
 });
 await handler({body:{local:"Lloret",mes:"2026-11",tipo:"pedido",encargado:2,aviso:true},user:{username:"prueba"}},
  {json:r=>{respuesta=r;}},e=>{throw e;});
 assert.equal(escrito.at(-1),"sin_envio");assert.equal(respuesta.id,42);assert.equal(envios,0);
});
