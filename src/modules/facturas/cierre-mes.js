import { mandaEnContabilidad } from "../usuarios/contabilidad-global.js";
import { finMes, mesValido } from "./seguimiento-compras.js";
import { alertasCoberturaBancaria } from "../bancos/cobertura.js";

export const CIERRE_MES_SCHEMA = `
CREATE TABLE IF NOT EXISTS facturas_cierres_mes (
  empresa TEXT NOT NULL, local TEXT NOT NULL, mes TEXT NOT NULL, cerrado BOOLEAN NOT NULL,
  autor TEXT NOT NULL, actualizado TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY(empresa,local,mes)
);
CREATE OR REPLACE FUNCTION facturas_comprobar_mes(e TEXT,l TEXT,m TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  IF NULLIF(e,'') IS NULL OR NULLIF(l,'') IS NULL OR m IS NULL OR m !~ '^[0-9]{4}-[0-9]{2}$' THEN RETURN; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('cierre:'||l||':'||m));
  IF EXISTS(SELECT 1 FROM facturas_cierres_mes WHERE empresa=e AND local=l AND mes=m AND cerrado) THEN
    RAISE EXCEPTION 'Mes de compras cerrado: reabre el periodo antes de editar.' USING ERRCODE='P3001';
  END IF;
END $$;
CREATE OR REPLACE FUNCTION facturas_proteger_mes() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='UPDATE' AND
    (OLD.empresa,OLD.local,OLD.fecha,OLD.periodo_facturado,OLD.tipo,OLD.proveedor,OLD.nif,OLD.numero_factura,OLD.concepto,
     OLD.total,OLD.base_imponible,OLD.cuota_iva,OLD.iva_desglose,OLD.porcentaje_iva,OLD.recargo_equivalencia,OLD.retencion,
     OLD.otros_cargos,OLD.pagado,OLD.fecha_pago,OLD.vencimiento,OLD.conciliado_con,OLD.dup_estado,OLD.abono_factura_id,
     OLD.pago_medio,OLD.pago_justificante,OLD.albaran_pago_directo,OLD.pago_origen,OLD.pago_revision,OLD.reparto,
     OLD.cargos_base,OLD.lineas_iva_incluido,OLD.referencias_albaranes,OLD.sin_albaran_por,OLD.vencimiento_origen,OLD.pago_automatico)
    IS NOT DISTINCT FROM
    (NEW.empresa,NEW.local,NEW.fecha,NEW.periodo_facturado,NEW.tipo,NEW.proveedor,NEW.nif,NEW.numero_factura,NEW.concepto,
     NEW.total,NEW.base_imponible,NEW.cuota_iva,NEW.iva_desglose,NEW.porcentaje_iva,NEW.recargo_equivalencia,NEW.retencion,
     NEW.otros_cargos,NEW.pagado,NEW.fecha_pago,NEW.vencimiento,NEW.conciliado_con,NEW.dup_estado,NEW.abono_factura_id,
     NEW.pago_medio,NEW.pago_justificante,NEW.albaran_pago_directo,NEW.pago_origen,NEW.pago_revision,NEW.reparto,
     NEW.cargos_base,NEW.lineas_iva_incluido,NEW.referencias_albaranes,NEW.sin_albaran_por,NEW.vencimiento_origen,NEW.pago_automatico)
    THEN RETURN NEW; END IF;
  -- Registrar el PAGO de una factura no toca la factura: el pago cuenta en el mes en que se paga
  -- (decisión de Dirección, 18 dic 2026). Si solo cambian los campos de pago, se comprueba el mes
  -- del pago (el de antes y el nuevo), no el de la factura.
  IF TG_OP='UPDATE' AND
    (OLD.empresa,OLD.local,OLD.fecha,OLD.periodo_facturado,OLD.tipo,OLD.proveedor,OLD.nif,OLD.numero_factura,OLD.concepto,
     OLD.total,OLD.base_imponible,OLD.cuota_iva,OLD.iva_desglose,OLD.porcentaje_iva,OLD.recargo_equivalencia,OLD.retencion,
     OLD.otros_cargos,OLD.vencimiento,OLD.conciliado_con,OLD.dup_estado,OLD.abono_factura_id,
     OLD.albaran_pago_directo,OLD.reparto,
     OLD.cargos_base,OLD.lineas_iva_incluido,OLD.referencias_albaranes,OLD.sin_albaran_por,OLD.vencimiento_origen,OLD.pago_automatico)
    IS NOT DISTINCT FROM
    (NEW.empresa,NEW.local,NEW.fecha,NEW.periodo_facturado,NEW.tipo,NEW.proveedor,NEW.nif,NEW.numero_factura,NEW.concepto,
     NEW.total,NEW.base_imponible,NEW.cuota_iva,NEW.iva_desglose,NEW.porcentaje_iva,NEW.recargo_equivalencia,NEW.retencion,
     NEW.otros_cargos,NEW.vencimiento,NEW.conciliado_con,NEW.dup_estado,NEW.abono_factura_id,
     NEW.albaran_pago_directo,NEW.reparto,
     NEW.cargos_base,NEW.lineas_iva_incluido,NEW.referencias_albaranes,NEW.sin_albaran_por,NEW.vencimiento_origen,NEW.pago_automatico)
  THEN
    IF NULLIF(OLD.fecha_pago,'') IS NOT NULL THEN PERFORM facturas_comprobar_mes(OLD.empresa,OLD.local,left(OLD.fecha_pago,7)); END IF;
    IF NULLIF(NEW.fecha_pago,'') IS NOT NULL THEN PERFORM facturas_comprobar_mes(NEW.empresa,NEW.local,left(NEW.fecha_pago,7)); END IF;
    RETURN NEW;
  END IF;
  IF TG_OP<>'INSERT' THEN
    PERFORM facturas_comprobar_mes(OLD.empresa,OLD.local,left(OLD.fecha,7));
    PERFORM facturas_comprobar_mes(OLD.empresa,OLD.local,OLD.periodo_facturado);
  END IF;
  IF TG_OP<>'DELETE' THEN
    PERFORM facturas_comprobar_mes(NEW.empresa,NEW.local,left(NEW.fecha,7));
    PERFORM facturas_comprobar_mes(NEW.empresa,NEW.local,NEW.periodo_facturado);
    RETURN NEW;
  END IF;
  RETURN OLD;
END $$;
DROP TRIGGER IF EXISTS compras_mes_cerrado ON facturas;
CREATE TRIGGER compras_mes_cerrado BEFORE INSERT OR UPDATE OR DELETE ON facturas
  FOR EACH ROW EXECUTE FUNCTION facturas_proteger_mes();
CREATE OR REPLACE FUNCTION facturas_proteger_detalle_mes() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE compra RECORD;
BEGIN
  IF TG_OP<>'INSERT' THEN
    SELECT empresa,local,fecha,periodo_facturado INTO compra FROM facturas WHERE id=OLD.factura_id;
    PERFORM facturas_comprobar_mes(compra.empresa,compra.local,left(compra.fecha,7));
    PERFORM facturas_comprobar_mes(compra.empresa,compra.local,compra.periodo_facturado);
  END IF;
  IF TG_OP<>'DELETE' THEN
    SELECT empresa,local,fecha,periodo_facturado INTO compra FROM facturas WHERE id=NEW.factura_id;
    PERFORM facturas_comprobar_mes(compra.empresa,compra.local,left(compra.fecha,7));
    PERFORM facturas_comprobar_mes(compra.empresa,compra.local,compra.periodo_facturado);
    RETURN NEW;
  END IF;
  RETURN OLD;
END $$;
DROP TRIGGER IF EXISTS compras_lineas_mes_cerrado ON factura_lineas;
CREATE TRIGGER compras_lineas_mes_cerrado BEFORE INSERT OR UPDATE OR DELETE ON factura_lineas
  FOR EACH ROW EXECUTE FUNCTION facturas_proteger_detalle_mes();
CREATE OR REPLACE FUNCTION inventario_proteger_mes() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE l TEXT; m TEXT;
BEGIN
  IF TG_OP='DELETE' THEN l=OLD.local; m=OLD.mes; ELSE l=NEW.local; m=NEW.mes; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('cierre:'||l||':'||m));
  IF EXISTS(SELECT 1 FROM facturas_cierres_mes WHERE local=l AND mes=m AND cerrado) THEN
    RAISE EXCEPTION 'Mes de inventario cerrado: reabre el periodo antes de editar.' USING ERRCODE='P3001';
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS compras_inventario_mes_cerrado ON inv_cierres_recuento;
CREATE TRIGGER compras_inventario_mes_cerrado BEFORE INSERT OR UPDATE OR DELETE ON inv_cierres_recuento
  FOR EACH ROW EXECUTE FUNCTION inventario_proteger_mes();
`;

export function registrarCierreMes(app,{auth,dbGet,dbAll,transaccion,puedeAccederLocal,puedeVerBancos,hoy}) {
  const ruta="/api/facturas/cierre-mes";
  const datos = async(req,params) => {
    const {empresa,local,mes} = params||{};
    if (!mesValido(mes) || !local || !empresa) throw Object.assign(new Error("Indica titular, establecimiento y mes."),{status:400});
    if (!puedeAccederLocal(req,local) || !await dbGet(`SELECT 1 FROM facturas_locales WHERE empresa=?
      AND COALESCE(NULLIF(local_contable,''),local)=? LIMIT 1`,[empresa,local]))
      throw Object.assign(new Error("Local y titular no disponibles."),{status:403});
    return {empresa,local,mes};
  };
  const envolver = fn => async(req,res,next) => {
    try {res.json({ok:true,...await fn(req)});}
    catch(e){if(e.status)res.status(e.status).json({ok:false,error:e.message,...(e.accion?{accion:e.accion}:{})});else next(e);}
  };
  const filtro = `f.empresa=? AND f.local=? AND COALESCE(f.dup_estado,'') NOT IN ('duda','duplicado')
    AND NOT EXISTS (SELECT FROM facturas_recepciones r WHERE r.id IN (3147,3025)
       AND (r.resultado->>'facturaId'=f.id::text OR (NULLIF(r.hash,'') IS NOT NULL AND r.hash=f.file_hash)))`;
  app.get(ruta,auth,envolver(async req=>{
    const {empresa,local,mes}=await datos(req,req.query);
    const fin=finMes(mes);
    const [estado,compras,banco,incidencias,final,extractos] = await Promise.all([
      dbGet("SELECT cerrado,autor,actualizado FROM facturas_cierres_mes WHERE empresa=? AND local=? AND mes=?",[empresa,local,mes]),
      dbAll(`SELECT f.id,f.tipo,f.fecha,f.periodo_facturado,f.proveedor,f.numero_factura,f.total::float,f.base_imponible,f.cuota_iva,f.pagado,f.fecha_pago,
        f.pago_medio,f.pago_justificante,f.retencion,f.lineas_estado,f.pago_revision,f.albaran_pago_directo,
        EXISTS(SELECT 1 FROM facturas padre WHERE padre.id::text=f.conciliado_con AND padre.tipo='factura'
          AND padre.empresa=f.empresa AND padre.local=f.local AND COALESCE(padre.dup_estado,'') NOT IN ('duda','duplicado')) AS facturado
        FROM facturas f WHERE ${filtro} AND (left(f.fecha,7)=? OR f.periodo_facturado=? OR left(f.fecha_pago,7)=?)
        ORDER BY f.fecha,f.id`,[empresa,local,mes,mes,mes]),
      puedeVerBancos(req) ? dbAll(`SELECT m.id,m.fecha::text,m.importe,m.concepto,c.id AS cuenta_id,c.nombre AS cuenta FROM banco_movimientos m
        JOIN banco_cuentas c ON c.id=m.cuenta_id WHERE c.empresa=? AND NOT m.anulado AND m.fecha>=?::date AND m.fecha<=?::date
        AND m.importe<0 AND m.categoria IN ('Por revisar','Pago a proveedor')
        AND NOT EXISTS(SELECT FROM banco_conciliaciones x WHERE x.movimiento_id=m.id) ORDER BY m.fecha,m.id`,[empresa,mes+"-01",fin]) : Promise.resolve([]),
      dbAll(`SELECT id,proveedor,nota,estimado_centimos FROM facturas_incidencias_entrega
        WHERE empresa=? AND local=? AND fecha<=? AND (resuelta_en IS NULL OR resuelta_en>?) ORDER BY fecha`,[empresa,local,fin,fin]),
      dbGet("SELECT fecha,autor FROM inv_cierres_recuento WHERE local=? AND mes=?",[local,mes]),
      puedeVerBancos(req) ? alertasCoberturaBancaria(dbAll,mes,hoy(),[empresa]) : Promise.resolve([]),
    ]);
    return {empresa,local,mes,estado,final,incidencias,banco,extractos,banco_disponible:puedeVerBancos(req),
      pendientes:compras.filter(f=>(f.tipo==="factura"||(f.tipo==="albaran"&&f.albaran_pago_directo===true&&!f.facturado))&&!Number(f.pagado)&&(f.periodo_facturado||f.fecha?.slice(0,7))===mes&&f.total>0),
      albaranes:compras.filter(f=>f.tipo==="albaran"&&!f.facturado&&f.fecha?.startsWith(mes)),
      diferencias:compras.filter(f=>f.lineas_estado==="descuadre"&&!(f.tipo==="albaran"&&f.total==null&&(f.base_imponible==null&&f.cuota_iva==null))&&f.fecha?.startsWith(mes)),
      caja:compras.filter(f=>Number(f.pagado)&&f.pago_medio==="efectivo"&&f.pago_justificante&&f.fecha_pago?.startsWith(mes)),
    };
  }));
  app.put(ruta,auth,envolver(async req=>{
    const {empresa,local,mes}=await datos(req,req.body);
    const cerrado=req.body?.cerrado;
    if (typeof cerrado!=="boolean" || (cerrado&&finMes(mes)>=hoy())) throw Object.assign(new Error("El mes debe haber terminado."),{status:409});
    // Reabrir un mes cerrado cambia cifras ya dadas por buenas: Dirección o quien lleva
    // la contabilidad de todo el grupo (decisión de Uriel, 23 dic 2026).
    if (!cerrado && !mandaEnContabilidad(req.user) && (await dbGet("SELECT cerrado FROM facturas_cierres_mes WHERE empresa=? AND local=? AND mes=?",[empresa,local,mes]))?.cerrado)
      throw Object.assign(new Error("Solo Dirección o quien lleva toda la contabilidad puede reabrir un mes cerrado. No se ha cambiado nada."),{status:403,accion:"Pide a Dirección que lo reabra."});
    return transaccion(async db=>{
      await db.get("SELECT pg_advisory_xact_lock(hashtext(?))",["cierre:"+local+":"+mes]);
      const autor=req.user.username||req.user.nombre;
      await db.run(`INSERT INTO facturas_cierres_mes(empresa,local,mes,cerrado,autor) VALUES (?,?,?,?,?)
        ON CONFLICT(empresa,local,mes) DO UPDATE SET cerrado=excluded.cerrado,autor=excluded.autor,actualizado=now()`,
        [empresa,local,mes,cerrado,autor]);
      await db.run("INSERT INTO fic_auditoria(entidad,accion,local,autor,detalle,creado_en) VALUES (?,?,?,?,?,?)",
        ["cierre_mes",cerrado?"cerrado":"reabierto",local,autor,JSON.stringify({empresa,mes}),new Date().toISOString()]);
      return {cerrado};
    });
  }));
}
