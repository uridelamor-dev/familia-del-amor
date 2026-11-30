import {test} from "node:test";
import assert from "node:assert/strict";
import {PDFDocument} from "pdf-lib";
import {prepararPedido,pdfPedido,correoPedido,pedidoPrueba,compararEntregaPedido} from "../../src/modules/inventario/pedido-operativa.js";
const ped={id:1,local:"La Tapeta - Lloret",observaciones:"PRUEBA — NO ENVIAR",entrega_deseada:"2026-12-01"};
const lineas=[{nombre:"Agua Veri 1,5L",unidad:"ud",cantidad_final:24,multiplo_pedido:24,precio_neto:0.39}];
const ficha={datos:{contacto_comercial:"Prueba",contacto_administracion:"Prueba",contacto_reparto:"Prueba",
 contacto_pedidos:"Prueba",canal_pedidos:"email",email_pedidos:"pedidos@example.invalid",
 condiciones:[{local:ped.local,dias_entrega:"martes",pedido_minimo:"8.00"}]}};
test("estima por múltiplos, verifica fecha y exige un contacto explícito",()=>{
 const p=prepararPedido(ped,lineas,ficha,"2026-11-30");
 assert.equal(p.total,936);assert.deepEqual(p.problemas,[]);assert.equal(p.canal,"email");
 assert.ok(pedidoPrueba(ped));
 assert.ok(prepararPedido({...ped,entrega_deseada:"2026-12-02"},[{...lineas[0],cantidad_final:12}],ficha).problemas.length>=3);
 assert.ok(prepararPedido(ped,lineas,{},null).problemas.length>=2);
 assert.match(prepararPedido(ped,[{...lineas[0],precio_neto:null}],ficha).problemas.join(" "),/precio neto comparable/);
});
test("genera PDF y un mensaje con adjunto sin enviar",async()=>{
 const p=prepararPedido(ped,lineas,ficha);
 const b=await pdfPedido(ped,"DDI (simulación)",p);
 assert.equal((await PDFDocument.load(b)).getPageCount(),1);
 const raw=correoPedido(p.destino,"Prueba",b,"pedido-1.pdf");
 assert.match(Buffer.from(raw,"base64url").toString(),/To: pedidos@example\.invalid[\s\S]*application\/pdf/);
});
test("compara falta de unidades, diferencia de precio y artículos adicionales",()=>{
 const r=compararEntregaPedido(lineas,[{descripcion:"Agua Veri 1,5L",unidad:"uds",cantidad:12,importe:4.8},{descripcion:"Sustitución",unidad:"ud",cantidad:12}]);
 assert.equal(r.filas[0].recibida,12);assert.equal(r.filas[0].precio_albaran,0.4);
 assert.equal(r.requiere_revision,true);assert.deepEqual(r.extras,["Sustitución"]);
});
