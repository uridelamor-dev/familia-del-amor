import { test } from "node:test";
import assert from "node:assert/strict";
import { esCompraDirecta, compararPreciosConciliados, sonAbonoYFactura, coberturaAlbaranesPagados } from "../../src/modules/facturas/conciliacion-detalle.js";

const f = {id:42,tipo:"factura",proveedor:"Ejemplo",nif:"B17097593",local:"Tribeca - Palafolls",
  empresa:"Mateu Del Amor Salinas",total:70,conciliado_con:"[1,2]"};
const pagado = {pagado:1,pago_medio:"efectivo",fecha_pago:"2026-11-01",pago_justificante:"Recibo de prueba"};
const a = (id,total) => ({...f,...pagado,id,total,tipo:"albaran",conciliado_con:"42"});
const hoy = "2026-11-30";

test("solo marca como directas las compras inequívocas",()=>{
  const sin = {estado:"sin-albaranes"};
  assert.equal(esCompraDirecta({...f,tipo:"ticket"},sin,[]),true);
  assert.equal(esCompraDirecta(f,sin,["Suministros"]),true);
  assert.equal(esCompraDirecta(f,sin,["Suministros","Bebidas"]),false);
  assert.equal(esCompraDirecta(f,{estado:"parcial",referencias:["ABC-1"]},["Alquileres"]),false);
  assert.equal(esCompraDirecta(f,sin,[]),false);
});

test("compara importe efectivo tras descuentos por unidad y advierte cuando faltan datos",()=>{
  const tupla = (cantidad,importe,unidad="kg")=>({descripcion:"Café",cantidad,importe,unidad});
  const factura = {...f,lineas:[tupla(10,60),{descripcion:"Aceite",unidad:"l",cantidad:1,importe:3}]};
  const albaranes = [{lineas:[tupla(5,20),tupla(1,12,"caja")]},{lineas:[tupla(5,30)]}];
  assert.deepEqual(compararPreciosConciliados(factura,albaranes),{
    filas:[{producto:"Café",unidad:"kg",cantidadFactura:10,cantidadAlbaranes:10,precioFactura:6,precioAlbaranes:5,diferencia:1}],
    comparadas:1,sinComparar:2,faltanDetalles:false,ivaDistinto:false,
  });
  assert.equal(compararPreciosConciliados(factura,[...albaranes,{}]).faltanDetalles,true);
  assert.equal(compararPreciosConciliados(factura,[{...albaranes[0],lineas_iva_incluido:true}]).comparadas,0);
  assert.equal(compararPreciosConciliados(factura,[{lineas:[{...tupla(5,20),dudosa:true}]}]).comparadas,0);
});

test("un abono solo se puede aplicar a una factura positiva del mismo ámbito",()=>{
  const abono = {...f,id:55,total:-10};
  assert.equal(sonAbonoYFactura(abono,f),true);
  for(const otro of [{...f,nif:"B17242041"},{...f,local:"Blanes"},{...f,empresa:"Otra"}, {...f,total:-1},
    {...f,tipo:"ticket"},{...f,reservada:true},{...f,dup_estado:"duda"}])
    assert.equal(sonAbonoYFactura(abono,otro),false);
});

test("la cobertura total requiere evidencia de todos los pagos y coincidencia al céntimo",()=>{
  assert.deepEqual(coberturaAlbaranesPagados(f,[a(1,40),{...a(2,30),pago_medio:"tarjeta",fecha_pago:"2026-11-04"}],hoy),
    {completa:true,importe:70,fecha:"2026-11-04",albaranes:[1,2]});
  assert.equal(coberturaAlbaranesPagados(f,[a(1,40),a(2,29.99)],hoy)?.completa,false);
  assert.equal(coberturaAlbaranesPagados(f,[a(1,40),a(2,30)],hoy).completa,true);
  assert.equal(coberturaAlbaranesPagados({...f,empresa:"Del Amor Uriel SLU"},[a(1,40),a(2,30)],hoy),null);
  assert.equal(coberturaAlbaranesPagados({...f,pagado:1},[a(1,40),a(2,30)],hoy),null);
});

test("un pago parcial documentado se separa, sin acreditar un pago dudoso o de otra factura",()=>{
  for(const cambio of [{conciliado_con:"5"},{pago_justificante:" "},{pago_medio:"banco"},{pagado:0},
    {fecha_pago:"2026-12-01"},{fecha_pago:"2026-11-31"},{pago_revision:"Verificar"},{reservada:true}])
    assert.deepEqual(coberturaAlbaranesPagados(f,[a(1,40),{...a(2,30),...cambio}],hoy),
      {completa:false,importe:40,fecha:"2026-11-01",albaranes:[1]});
  assert.equal(coberturaAlbaranesPagados(f,[{...a(2,70),pago_justificante:""}],hoy),null);
});
