import { test } from "node:test";
import assert from "node:assert/strict";
import {
  alertasEntrega, cantidadesRepercutidas, datosIncidencia, documentoAjusteCompatible, estadoIncidencia, fechaCargo, nifProveedor, previsionesRecurrentes, preverAlbaranesSinFactura,
} from "../../src/modules/facturas/seguimiento-compras.js";

const plantilla = {local:"Girona",empresa:"Del Amor Uriel SLU",proveedor:"Grenke Alquiler",nif:"B62652805",desde:"2026-07",dia:31,centimos:37034};
const doc = {id:15,tipo:"factura",...plantilla,fecha:"2026-07-31",total:370.34};

test("la previsión de noviembre usa entregas valoradas y espera el cotejo si ya existe factura",()=>{
  const entrega={...doc,id:383,tipo:"albaran",fecha:"2026-11-09",total:400.29};
  const factura={...doc,fecha:"2026-12-02",periodo_facturado:"2026-11"};
  const r=preverAlbaranesSinFactura([entrega,{...entrega,id:2,conciliado_con:"15"},{...entrega,id:3,pagado:1}],"2026-11");
  assert.deepEqual(r.entregas.map(a=>[a.fecha,a.centimos]),[["2026-12-15",40029]]);
  assert.deepEqual(preverAlbaranesSinFactura([entrega,factura],"2026-11"),{entregas:[],porComprobar:1});
  assert.deepEqual(preverAlbaranesSinFactura([entrega,{...factura,local:"Lloret"}],"2026-11"),r);
});

test("recurrentes: vencimiento al último día del mes y alerta de cierre",()=>{
  assert.equal(fechaCargo("2028-02",31),"2028-02-29");
  assert.equal(fechaCargo("2027-02",31),"2027-02-28");
  assert.equal(previsionesRecurrentes([plantilla],[],"2026-07","2026-07-31")[0].estado,"estimado");
  assert.equal(previsionesRecurrentes([plantilla],[],"2026-07","2026-08-01")[0].estado,"sin_factura");
  assert.deepEqual(previsionesRecurrentes([{...plantilla,hasta:"2026-08"}],[],"2026-08","2026-08-01"),[]);
});

test("recurrentes: la factura del periodo sustituye la estimación solo dentro del mismo ámbito",()=>{
  const t = (f) => previsionesRecurrentes([plantilla],[f],"2026-07","2026-08-01")[0].estado;
  assert.equal(t(doc),"factura_recibida");
  assert.equal(t({...doc,fecha:"2026-08-05",periodo_facturado:"2026-07"}),"factura_recibida");
  for(const v of [{local:"Lloret"},{empresa:"Otra"},{dup_estado:"duda"},{dup_estado:"duplicado"},{reservada:true},{tipo:"albaran"},{total:-5},{nif:"B17097593"}])
    assert.equal(t({...doc,...v}),"sin_factura");
});

test("alertas de entrega a los 30 días del cierre y solo sin vínculo válido",()=>{
  const a = {...doc,tipo:"albaran",fecha:"2026-07-04"};
  assert.equal(alertasEntrega([a],"2026-08-29").length,0);
  assert.deepEqual(alertasEntrega([a],"2026-08-30"),[a]);
  assert.equal(alertasEntrega([{...a,conciliado_con:"17"},{...doc,id:17}],"2026-08-30").length,0);
  assert.equal(alertasEntrega([{...a,conciliado_con:"17"},{...doc,id:17,dup_estado:"duda"}],"2026-08-30").length,1);
  assert.equal(alertasEntrega([{...a,empresa:"Otra"}],"2026-08-30").length,0);
});

test("incidencia: la cifra de una nota no se interpreta como euros y el ajuste necesita identidad",()=>{
  assert.deepEqual(datosIncidencia({tipo:"abonar",nota:"Abonar 4"}),{tipo:"abonar",nota:"Abonar 4",estimado:null});
  assert.equal(datosIncidencia({tipo:"abonar",nota:"Abonar 4",estimado_centimos:0}),null);
  assert.equal(documentoAjusteCompatible(doc,{...doc,total:-2}),true);
  assert.equal(documentoAjusteCompatible(doc,doc,true),true);
  assert.equal(documentoAjusteCompatible(doc,{...doc,total:-2,local:"Lloret"}),false);
  assert.equal(nifProveedor("ESB62652805"),"B62652805");
  assert.equal(nifProveedor("B70799135"),null);
});

test("repercusión suma al céntimo, conserva remanente y no acepta destinos duplicados",()=>{
  const a = {empresa:"Pilar Ayllón Torres",puntos:3333}, b={empresa:"Mateu Del Amor Salinas",puntos:3333};
  const r = cantidadesRepercutidas(226.21,[a,b]);
  assert.equal(r.partes.reduce((n,x)=>n+x.centimos,0)+r.oficina_centimos,22621);
  assert.equal(cantidadesRepercutidas(226.21,[{...a,puntos:10000}]).oficina_centimos,0);
  assert.equal(cantidadesRepercutidas(226.21,[a,{...a,empresa:"Pilar Ayllon Torres"}]),null);
  assert.equal(cantidadesRepercutidas(226.21,[{...a,puntos:8500},b]),null);
  assert.equal(cantidadesRepercutidas(226.21,[{...a,empresa:"Uriel Del Amor Ayllón"}]),null);
});

test("un ajuste parcial conserva el pendiente y el aviso por antigüedad",()=>{
  const i = {...doc,fecha:"2026-10-01",estimado_centimos:1000,abono_id:16};
  const abono = {...doc,id:16,total:-4.25};
  const estado = estadoIncidencia(i,new Map([[abono.id,abono]]),"2026-11-01");
  assert.equal(estado.pendiente_centimos,575);
  assert.equal(estado.resuelta,false);
  assert.equal(estado.retrasada,true);
  const total = estadoIncidencia({...i,estimado_centimos:null},new Map([[abono.id,abono]]),"2026-11-01");
  assert.equal(total.resuelta,true);
});
