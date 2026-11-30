import {test} from 'node:test';
import assert from 'node:assert/strict';
import {conEsquema,disponible,motivoSalto} from '../helpers/pgtmp.js';
import {CIERRE_MES_SCHEMA} from '../../src/modules/facturas/cierre-mes.js';
test("un cierre aísla por titular, local y mes, admite sincronización y se puede reabrir",async t=>{
 if(!await disponible())return t.skip(motivoSalto());
 const db=await conEsquema();
 try {
  await db.raw(`CREATE TABLE facturas(id int primary key,empresa text,local text,fecha text,periodo_facturado text,tipo text,
    proveedor text,nif text,numero_factura text,concepto text,total numeric,base_imponible numeric,cuota_iva numeric,
    iva_desglose text,porcentaje_iva numeric,recargo_equivalencia numeric,retencion numeric,otros_cargos numeric,
    pagado int,fecha_pago text,vencimiento text,conciliado_con text,dup_estado text,abono_factura_id int,
    pago_medio text,pago_justificante text,albaran_pago_directo bool,pago_origen text,pago_revision text,reparto text,sheet_synced int,
    cargos_base jsonb,lineas_iva_incluido bool,referencias_albaranes jsonb,sin_albaran_por text,vencimiento_origen text,pago_automatico int);
    CREATE TABLE factura_lineas(factura_id int,importe numeric);
    CREATE TABLE inv_cierres_recuento(local text,mes text,lineas jsonb);`);
  await db.raw(CIERRE_MES_SCHEMA);
  await db.raw(CIERRE_MES_SCHEMA);
  await db.raw(`INSERT INTO facturas(id,empresa,local,fecha,tipo,total) VALUES
    (1,'A','Lloret','2026-11-01','factura',10),(2,'A','Girona','2026-11-01','factura',10);
    INSERT INTO factura_lineas VALUES(1,10);
    INSERT INTO facturas_cierres_mes(empresa,local,mes,cerrado,autor) VALUES('A','Lloret','2026-11',true,'prueba');`);
  await assert.rejects(db.raw("UPDATE facturas SET total=20 WHERE id=1"),/Mes de compras cerrado/);
  await assert.rejects(db.raw("UPDATE facturas SET cargos_base='[]' WHERE id=1"),/Mes de compras cerrado/);
  await assert.rejects(db.raw("UPDATE facturas SET pagado=1 WHERE id=1"),/Mes de compras cerrado/);
  await assert.rejects(db.raw("UPDATE factura_lineas SET importe=20 WHERE factura_id=1"),/Mes de compras cerrado/);
  await assert.rejects(db.raw("INSERT INTO inv_cierres_recuento VALUES('Lloret','2026-11','{}')"),/Mes de inventario cerrado/);
  await db.raw("UPDATE facturas SET total=20 WHERE id=2");
  await db.raw("UPDATE facturas SET sheet_synced=1 WHERE id=1");
  await db.raw("UPDATE facturas_cierres_mes SET cerrado=false");
  await db.raw("UPDATE factura_lineas SET importe=20 WHERE factura_id=1");
  assert.equal(Number((await db.get('SELECT importe FROM factura_lineas WHERE factura_id=1')).importe),20);
 }finally{await db.fin();}
});
