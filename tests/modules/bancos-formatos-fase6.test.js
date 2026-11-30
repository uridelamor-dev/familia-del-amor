import {test} from "node:test";
import assert from "node:assert/strict";
import {leerNorma43,mapaFormatos} from "../../src/modules/bancos/formatos.js";
import {gruposRecibo,normalizarExtracto,propuestas} from "../../src/modules/bancos/importacion.js";
const n=(n,l)=>String(n).padStart(l,"0");
const r=(...p)=>p.join("").padEnd(80," ");
test("Norma 43 verifica cuenta, moneda, sumas, saldo y devuelve movimientos firmados",()=>{
 const cuenta="210012341234561234";
 const texto=[
  r("11",cuenta,"261101261130","2",n(10100,14),"978"),
  r("22","    ","1234","261115261115","03000","1",n(1100,14),n(7,10)),
  r("23","01","RECIBO PROVEEDOR".padEnd(38," ")),
  r("33",cuenta,n(1,5),n(1100,14),n(0,5),n(0,14),"2",n(9000,14),"978"),
  r("88","9".repeat(18),n(4,6)),
 ].join("\n");
 const mov=normalizarExtracto(leerNorma43(texto,"1234"),mapaFormatos).movimientos[0];
 assert.equal(mov.fecha,"2026-11-15"); assert.equal(mov.importe,-1100);assert.equal(mov.saldo,9000);
 assert.match(mov.concepto,/RECIBO PROVEEDOR/);
 assert.throws(()=>leerNorma43(texto,"9999"),/cuenta/);
 assert.throws(()=>leerNorma43(texto.replace(n(9000,14),n(8000,14)),"1234"),/cierre/);
});
test("un recibo agrupado exige mismo proveedor, vencimiento cercano e importe al céntimo",()=>{
 const m={importe:-30000,fecha:"2026-11-15",concepto:"RECIBO TRANSGOURMET IBERICA",empresa:"A"};
 const f={id:1,empresa:"A",nif:"A17070517",proveedor:"Transgourmet Ibérica S.A.U.",tipo:"factura",vencimiento:"2026-11-15",total:100};
 assert.deepEqual(gruposRecibo(m,[f,{...f,id:2,total:200}])[0].ids,[1,2]);
 assert.equal(gruposRecibo(m,[f,{...f,id:2,total:200,reservada:true}]).length,0);
 const ticket={...f,total:300,tipo:"ticket",fecha:"2026-11-11"};
 assert.equal(propuestas(m,[ticket]).length,0);
 assert.equal(propuestas(m,[{...ticket,fecha:"2026-11-12"}]).length,1);
});
