import {test} from "node:test";
import assert from "node:assert/strict";
import {datosCatalogo,claveCatalogo,limpiarDescripcionCatalogo} from "../../src/modules/facturas/catalogo-precios.js";
import {resumenInventario,conteoValido} from "../../src/modules/inventario/mensual.js";
import {stockNecesario} from "../../src/modules/inventario/calculo.js";
test("código de proveedor agrupa Agua Veri y conserva el neto con IVA conocido",()=>{
 const a=datosCatalogo({codigo_proveedor:"0012A",iva_pct:10,unidad_compra:"caja",ibee:0.1},
   {descripcion:"AGUA VERI 1,5L",precio_unitario:1.10},true);
 const b=datosCatalogo({codigo_proveedor:"0012a",iva_pct:10},{descripcion:"Veri botella 1,5 L",precio_unitario:1.10},true);
 assert.equal(claveCatalogo(a,"B17097593","a"),claveCatalogo(b,"B17097593","b"));
 assert.notEqual(claveCatalogo(a,"B62652805","a"),claveCatalogo(b,"B17097593","b"));
 assert.equal(limpiarDescripcionCatalogo("TURIA 20L BARRIL (dto. 42,77)"),"TURIA 20L BARRIL");
 assert.equal(a.precio_neto,1);assert.equal(a.ibee,0.1);
 assert.equal(datosCatalogo({}, {descripcion:"Agua",precio_unitario:1.1},true).precio_neto,null);
 assert.equal(datosCatalogo({}, {descripcion:"S.L.",precio_unitario:4.06},false).clase,"cargo");
});
test("valora solamente precios comparables y obtiene el consumo si están ambos recuentos",()=>{
 const p={id:1,proveedor:"Proveedor",clave_producto:"agua",unidad:"ud",zona:"Barra"};
 const c={proveedor:"Proveedor",clave:"agua",unidad:"ud",fecha:"2026-11-30",cantidad:24,precio:0.42};
 const q=resumenInventario({productos:[p],compras:[c],inicial:{1:4},final:{1:6},mes:"2026-11"});
 assert.equal(q.valor,252);assert.equal(q.lineas[0].consumo,22);
 assert.equal(resumenInventario({productos:[p],compras:[{...c,unidad:"kg"}],final:{1:6},mes:"2026-11"}).sinValorar,1);
 assert.equal(conteoValido([p],{1:0}),true);assert.equal(conteoValido([p],{}),false);
});
test("el ajuste por día admite cero y la temporada conserva prioridad",()=>{
 const p={stock_objetivo:6,stock_semana:[null,0,8],temporada_inicio:"06-01",temporada_fin:"08-31",temporada_stock:24};
 assert.equal(stockNecesario(p,"05-31",1),0);assert.equal(stockNecesario(p,"07-01",1),24);
});
