import {test} from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {readFileSync} from "node:fs";
import {prepararLibroFiscal,excelLibroFiscal,rangoTrimestre} from "../../src/modules/facturas/libro-fiscal.js";
const factura={id:10,proveedor:"Proveedor de prueba",nif:"B62652805",tipo:"factura",fecha:"2026-10-05",numero_factura:"ABC-10",
  base_imponible:100,cuota_iva:15.5,retencion:2,total:113.5,iva_desglose:[{tipo:10,base:50,cuota:5},{tipo:21,base:50,cuota:10.5}],
  drive_url:"https://drive.google.com/file/d/ejemplo/view"};
test("IVA mixto, retención, tickets aparte y originales pendientes",()=>{
 const r=prepararLibroFiscal([factura,{...factura,id:11,iva_desglose:null,porcentaje_iva:null,drive_url:null},
    {...factura,id:12,reservada:true},{...factura,id:13,dup_estado:"duda"},
    {...factura,id:14,tipo:"ticket",total:5},{...factura,id:15,tipo:"albaran"}]);
 assert.equal(r.totales.facturado_centimos,22700);
 assert.equal(r.totales.tickets_centimos,500);
 assert.equal(r.iva.length,2);assert.deepEqual(r.iva.map(p=>p.cuota),[500,1050]);
 assert.equal(r.retenciones[0].centimos,400);
 assert.ok(r.avisos.some(a=>a.id===11&&a.motivo.includes("Desglose de IVA")));
 assert.ok(r.avisos.every(a=>a.id!==15));
 assert.equal(rangoTrimestre(2026,4).hasta,"2026-12-31");
 assert.equal(rangoTrimestre("2026\n",4),null);
});
test("el Excel abre con hojas fiscal, detalle y enlaces a los originales",()=>{
 const cx=vm.createContext({Buffer});
 vm.runInContext(readFileSync(new URL("../../public/vendor/sheetjs/xlsx.full.min.js",import.meta.url),"utf8"),cx);
 const wb=cx.XLSX.read(excelLibroFiscal(prepararLibroFiscal([factura])),{type:"buffer"});
 assert.equal(wb.SheetNames.length,5);
 assert.equal(wb.Sheets["Libro de facturas"].L2.v,113.5);
 assert.equal(wb.Sheets["Libro de facturas"].M2.l.Target,factura.drive_url);
 assert.equal(wb.Sheets["Detalle IVA"].C3.v,21);
});
