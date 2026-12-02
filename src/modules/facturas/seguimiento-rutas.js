import {
  documentoAjusteCompatible, alertasEntrega, cantidadesRepercutidas, datosIncidencia, diasDespues,
  esOficina, estadoIncidencia, mesSiguiente, mesValido, nifProveedor, previsionesRecurrentes, preverAlbaranesSinFactura,
} from "./seguimiento-compras.js";
import { claveProveedor } from "./categorias.js";
import { alertasCoberturaBancaria } from "../bancos/cobertura.js";
import {propuestasParaAlbaranes} from "./conciliacion.js";
import {descartadosDe,indiceDescartes} from "./descartes.js";

const reservado = `EXISTS (SELECT FROM facturas_recepciones r WHERE r.id IN (3147,3025)
  AND (r.resultado->>'facturaId'=f.id::text OR (NULLIF(r.hash,'') IS NOT NULL AND r.hash=f.file_hash)))`;
const idValido = id => Number.isSafeInteger(id) && id>0;
const falla = (status,message) => { throw Object.assign(new Error(message),{status}); };

export function registrarSeguimientoCompras(app,{requireAuth,dbGet,dbAll,transaccion,localesScope,puedeAccederLocal,puedeVerBancos=()=>false,hoy}) {
  const permiso = requireAuth(["direccion","contabilidad"]);
  const autor = req => req.user.nombre || req.user.username;
  const condicion = req => {
    const locales = localesScope(req);
    return locales.length ? {sql:" AND local=ANY(?)",args:[locales]} : {sql:"",args:[]};
  };
  const accesible = (req,doc) => !!doc && !doc.reservada && !!doc.local && puedeAccederLocal(req,doc.local);
  const compra = (db,id) => db.get(`SELECT f.*, ${reservado} AS reservada FROM facturas f WHERE f.id=?`,[id]);
  const ruta = (metodo,parte,handler) => app[metodo]("/api/facturas/seguimiento"+parte,permiso,async(req,res)=>{
    try { res.json({ok:true,...await handler(req)}); }
    catch(e) {
      if (e.code==="23505") return res.status(409).json({ok:false,error:"Ya existe un registro para ese documento, proveedor o periodo."});
      if (!e.status) console.error("[compras seguimiento]",e.message);
      res.status(e.status || 500).json({ok:false,error:e.status?e.message:"No se pudo completar el seguimiento de compras."});
    }
  });
  const auditar = (db,req,id,local,accion,detalle) => db.run(`INSERT INTO fic_auditoria
    (entidad,entidad_id,accion,local,autor,detalle,creado_en) VALUES (?,?,?,?,?,?,?)`,
    ["seguimiento_compras",id,accion,local,autor(req),JSON.stringify(detalle),new Date().toISOString()]);
  const configuraciones = () => dbAll("SELECT DISTINCT COALESCE(NULLIF(local_contable,''),local) AS local,empresa FROM facturas_locales ORDER BY empresa,local");
  const destinos = filas => [...new Set(filas.filter(f=>!esOficina({...f,local:"Oficina"}) && f.empresa && f.empresa!=="Sin empresa asignada").map(f=>f.empresa))];

  ruta("get","",async req=>{
    const {sql,args} = condicion(req), fecha = hoy();
    const mes = req.query.mes || fecha.slice(0,7);
    if (!mesValido(mes)) falla(400,"Selecciona un mes válido.");
    const anterior = diasDespues(fecha.slice(0,7)+"-01",-1).slice(0,7);
    const [documentos,plantillas,incidencias,configs,repartos,provisionales] = await Promise.all([
      dbAll(`SELECT id,local,empresa,fecha,fecha_pago,creado_en,periodo_facturado,periodo_origen,proveedor,nif,
        numero_factura,tipo,total,conciliado_con,dup_estado,referencias_albaranes,concepto,sin_albaran_por FROM facturas f
        WHERE NOT ${reservado} AND COALESCE(dup_estado,'') NOT IN ('duda','duplicado')${sql}`,args),
      dbAll("SELECT * FROM facturas_recurrentes WHERE desde<=?"+sql,[mes>anterior?mes:anterior,...args]),
      dbAll("SELECT * FROM facturas_incidencias_entrega WHERE TRUE"+sql+" ORDER BY id DESC",args),
      configuraciones(),
      dbAll(`SELECT r.compra_id,r.reparto,r.autor,f.numero_factura,f.local,f.empresa,f.proveedor,f.fecha,f.total
        FROM facturas_repercusiones r JOIN facturas f ON f.id=r.compra_id WHERE NOT ${reservado}${sql}`,args),
      dbAll(`SELECT id,local,COALESCE(resultado->'borrador'->'datos'->>'proveedor',resultado->'datos'->>'proveedor') AS proveedor
        FROM facturas_recepciones WHERE estado IN ('revision','paginas') AND id NOT IN (3147,3025)
        AND resultado->'nifProvisional' IS NOT NULL${sql}`,args),
    ]);
    const docs = documentos.filter(d=>accesible(req,d));
    const avisosAlbaranes=alertasEntrega(docs,fecha);
    const descartes=indiceDescartes(avisosAlbaranes.length?await dbAll(
      'SELECT factura_id,albaran_id FROM facturas_conciliacion_descartes WHERE factura_id=ANY(?)',
      [docs.filter(f=>f.tipo==='factura'||!f.tipo).map(f=>f.id)]):[]);
    const propuestas=avisosAlbaranes.length
      ?propuestasParaAlbaranes(docs,docs.filter(f=>f.tipo==='albaran'),id=>descartadosDe(descartes,id)):new Map();
    const incs = incidencias.filter(i=>accesible(req,i));
    const porCompra = new Map();
    function registrarSinNif(f, clase) {
      const k = claveProveedor(f.proveedor);
      if (!k || !accesible(req,f)) return;
      if (!porCompra.has(k)) porCompra.set(k,{proveedor:f.proveedor,cantidad:0,documentos:[],recepciones:[]});
      const alerta = porCompra.get(k);
      alerta.cantidad++;
      if (alerta[clase].length<5) alerta[clase].push(f.id);
    }
    docs.filter(f=>!String(f.nif||"").trim()).forEach(f=>registrarSinNif(f,"documentos"));
    provisionales.forEach(f=>registrarSinNif(f,"recepciones"));
    const facturasPorId = new Map(docs.map(f=>[f.id,f]));
    const localesVisibles = configs.filter(c=>puedeAccederLocal(req,c.local) && (!args.length || args[0].includes(c.local)));
    const empresas = [...new Set(localesVisibles.map(c=>c.empresa).filter(Boolean))];
    const bancos = puedeVerBancos(req) && (!args.length || empresas.length)
      ? await alertasCoberturaBancaria(dbAll,mes,fecha,args.length?empresas:[],{acumular:mes===fecha.slice(0,7)}) : [];
    return {mes,hoy:fecha,recurrentes:previsionesRecurrentes(plantillas.filter(p=>accesible(req,p)),docs.filter(d=>accesible(req,d)),mes,fecha),
      locales:localesVisibles,
      destinos:configs.some(c=>esOficina(c)&&puedeAccederLocal(req,c.local))?destinos(configs):[],
      incidencias:incs.map(i=>estadoIncidencia(i,facturasPorId,fecha)),
      alertas:{albaranes:avisosAlbaranes.sort((a,b)=>(propuestas.get(b.id)?.[0]?.fuerza??-1)-(propuestas.get(a.id)?.[0]?.fuerza??-1)||a.fecha.localeCompare(b.fecha))
        .map(({id,fecha,proveedor,local,numero_factura})=>({id,fecha,proveedor,local,numero_factura,propuestas:propuestas.get(id)||[]})),
        bancos,sinNif:[...porCompra.values()],recurrentes:previsionesRecurrentes(plantillas.filter(p=>accesible(req,p)),docs,anterior,fecha).filter(f=>f.estado==="sin_factura")},
      repercusiones:repartos.filter(r=>accesible(req,r)&&esOficina(r)).filter(r=>String(r.fecha||"").startsWith(mes)).map(r=>({...r,...cantidadesRepercutidas(r.total,r.reparto)})),
    };
  });

  ruta("get","/recurrentes",async req=>{
    const fecha = hoy(), mes = req.query.mes || fecha.slice(0,7);
    if (!mesValido(mes)) falla(400,"Selecciona un mes válido.");
    const {sql,args} = condicion(req);
    const plantillas = await dbAll("SELECT * FROM facturas_recurrentes WHERE desde<=?"+sql,[mes,...args]);
    if (!plantillas.length) return {mes,recurrentes:[]};
    const docs = await dbAll(`SELECT id,empresa,local,proveedor,nif,fecha,creado_en,periodo_facturado,
      periodo_origen,tipo,total,numero_factura FROM facturas f WHERE NOT ${reservado}
      AND COALESCE(dup_estado,'') NOT IN ('duda','duplicado') AND
      (LEFT(fecha,7)>=? AND LEFT(fecha,7)<=? OR periodo_facturado=?)${sql}`,
      [mes,mesSiguiente(mes),mes,...args]);
    return {mes,recurrentes:previsionesRecurrentes(plantillas.filter(p=>accesible(req,p)),docs.filter(d=>accesible(req,d)),mes,fecha)};
  });

  ruta("get","/estimaciones-albaranes",async req=>{
    const mes=req.query.mes, {sql,args}=condicion(req);
    if (!mesValido(mes)) falla(400,"Selecciona un mes válido.");
    const [docs,reglas]=await Promise.all([dbAll(`SELECT id,empresa,local,proveedor,nif,fecha,creado_en,periodo_facturado,
      periodo_origen,tipo,total,numero_factura,conciliado_con,pagado,albaran_pago_directo FROM facturas f
      WHERE NOT ${reservado} AND COALESCE(dup_estado,'') NOT IN ('duda','duplicado') AND
      (LEFT(fecha,7) BETWEEN ? AND ? OR periodo_facturado=?)${sql}`,[mes,mesSiguiente(mes),mes,...args]),
      dbAll("SELECT prov_clave,empresa,modo,dias,dia_pago,meses_despues FROM facturas_pago_reglas",[])]);
    return preverAlbaranesSinFactura(docs.filter(d=>accesible(req,d)),mes,reglas);
  });

  ruta("post","/recurrentes",async req=>{
    const {empresa,local,desde} = req.body || {};
    const proveedor = String(req.body?.proveedor || "").trim(), cuenta = String(req.body?.cuenta || "").trim();
    const nif = nifProveedor(req.body?.nif), dia = Number(req.body?.dia), centimos = Number(req.body?.centimos);
    if (!nif || !proveedor || proveedor.length>180 || !cuenta || cuenta.length>120 || !mesValido(desde)
      || !idValido(centimos) || !Number.isInteger(dia) || dia<1 || dia>31) falla(400,"Completa proveedor, NIF válido, importe, día, cuenta y mes.");
    if (!(await configuraciones()).some(c=>c.empresa===empresa && c.local===local) || !puedeAccederLocal(req,local))
      falla(403,"El titular y el establecimiento deben estar configurados en Compras.");
    return transaccion(async db=>{
      await db.get("SELECT pg_advisory_xact_lock(hashtext(?))",["recurrente:"+JSON.stringify([empresa,local,nif])]);
      const existente = await db.get(`SELECT id FROM facturas_recurrentes WHERE empresa=? AND local=? AND nif=?
        AND (hasta IS NULL OR hasta>?) LIMIT 1`,[empresa,local,nif,desde]);
      if (existente) falla(409,"Cierra la plantilla anterior antes de añadir otra para este proveedor y local.");
      const r = await db.run(`INSERT INTO facturas_recurrentes(empresa,local,proveedor,nif,centimos,dia,cuenta,desde,autor)
        VALUES (?,?,?,?,?,?,?,?,?) RETURNING id`,[empresa,local,proveedor,nif,centimos,dia,cuenta,desde,autor(req)]);
      await auditar(db,req,r.id,local,"recurrente_creado",{desde,nif});
      return r;
    });
  });
  ruta("put","/recurrentes/:id",async req=>{
    const id = Number(req.params.id), hasta = req.body?.hasta;
    if (!idValido(id) || !mesValido(hasta)) falla(400,"Indica el primer mes sin cargo.");
    return transaccion(async db=>{
      const p = await db.get("SELECT * FROM facturas_recurrentes WHERE id=? FOR UPDATE",[id]);
      if (!accesible(req,p)) falla(404,"Plantilla no disponible.");
      if (p.hasta) falla(409,"La plantilla ya está dada de baja.");
      if (hasta<p.desde) falla(400,"El mes de fin debe ser igual o posterior al de inicio.");
      await db.run("UPDATE facturas_recurrentes SET hasta=? WHERE id=?",[hasta,id]);
      await auditar(db,req,id,p.local,"recurrente_cerrado",{antes:p.hasta,hasta});
      return {id};
    });
  });

  ruta("get","/incidencias",async req=>{
    const proveedor = claveProveedor(String(req.query.proveedor||""));
    if (!proveedor) falla(400,"Selecciona un proveedor.");
    const {sql,args} = condicion(req);
    const incs = (await dbAll("SELECT * FROM facturas_incidencias_entrega WHERE TRUE"+sql+" ORDER BY id DESC",args))
      .filter(i=>accesible(req,i) && claveProveedor(i.proveedor)===proveedor);
    const ids = [...new Set(incs.flatMap(i=>[i.abono_id,i.factura_aplica_id]).filter(Boolean))];
    const acreditados = ids.length ? await dbAll(`SELECT f.*, ${reservado} AS reservada FROM facturas f WHERE f.id=ANY(?)`,[ids]) : [];
    const indice = new Map(acreditados.filter(f=>accesible(req,f)).map(f=>[f.id,f]));
    return {incidencias:incs.map(i=>estadoIncidencia(i,indice,hoy()))};
  });

  ruta("post","/incidencias",async req=>{
    const compraId = req.body?.compra_id, recepcionId = req.body?.recepcion_id;
    const datos = datosIncidencia(req.body || {});
    if (!datos || !((idValido(compraId) && recepcionId==null) || (idValido(recepcionId) && compraId==null)) || [3147,3025].includes(recepcionId))
      falla(400,"Indica la incidencia y un documento disponible.");
    const configurados = recepcionId ? await configuraciones() : [];
    return transaccion(async db=>{
      const r = recepcionId && await db.get("SELECT id,local,canal,resultado,estado FROM facturas_recepciones WHERE id=? FOR UPDATE",[recepcionId]);
      const fk = Number(r?.resultado?.facturaId);
      const f = compraId || (idValido(fk) && r?.estado==="registrado") ? await compra(db,compraId||fk) : null;
      const extra = r?.resultado?.borrador?.datos || r?.resultado?.datos || {};
      if (r && (!accesible(req,r) || ["duplicado","descartado"].includes(r.estado))) falla(404,"Recepción no disponible.");
      if (r && (extra.tipo ? extra.tipo!=="albaran" : !/whatsapp/i.test(r.canal||""))) falla(400,"La incidencia de entrega debe corresponder a un albarán.");
      if ((f && (!accesible(req,f) || f.tipo!=="albaran" || ["duda","duplicado"].includes(f.dup_estado))) || (!r && !f))
        falla(404,"Albarán no disponible.");
      const local = f?.local || r?.local;
      const empresa = f?.empresa || configurados.find(c=>c.local===local)?.empresa;
      const proveedor = String(f?.proveedor || req.body?.proveedor || extra.proveedor || "").trim();
      const nif = f ? nifProveedor(f.nif) : claveProveedor(proveedor)===claveProveedor(extra.proveedor)
        ? nifProveedor(extra.nif_proveedor) : null;
      if (!local || !empresa || !proveedor || String(proveedor).length>180) falla(400,"Identifica primero el proveedor y el local del albarán.");
      if (f) await db.get("SELECT id FROM facturas WHERE id=? FOR UPDATE",[f.id]);
      const anterior = await db.get(`SELECT id FROM facturas_incidencias_entrega WHERE
        compra_id=? OR recepcion_id=? OR (recepcion_id IS NOT NULL AND EXISTS (
          SELECT FROM facturas_recepciones rr WHERE rr.id=recepcion_id AND rr.resultado->>'facturaId'=?))`,[f?.id??null,r?.id??null,f?String(f.id):null]);
      if (anterior) falla(409,"El documento ya tiene una incidencia de entrega. Consúltala en Seguimiento.");
      const {id} = await db.run(`INSERT INTO facturas_incidencias_entrega(compra_id,recepcion_id,clave_origen,
        empresa,local,proveedor,nif,tipo,nota,estimado_centimos,fecha,autor) VALUES (?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id`,
        [f?.id??null,r?.id??null,r?"r:"+r.id:"f:"+f.id,empresa,local,proveedor,nif,datos.tipo,datos.nota,datos.estimado,hoy(),autor(req)]);
      return {id};
    });
  });

  ruta("get","/incidencias/:id/abonos",async req=>{
    const id = Number(req.params.id);
    if (!idValido(id)) falla(400,"Incidencia no válida.");
    const i = await dbGet("SELECT * FROM facturas_incidencias_entrega WHERE id=?",[id]);
    if (!accesible(req,i)) falla(404,"Incidencia no disponible.");
    const abonos = await dbAll(`SELECT f.*, ${reservado} AS reservada FROM facturas f
      WHERE f.local=? AND f.empresa=? AND f.total<>0 AND NOT EXISTS (
        SELECT FROM facturas_incidencias_entrega n WHERE n.abono_id=f.id AND n.id<>?)
      ORDER BY f.fecha DESC NULLS LAST,f.id DESC`,[i.local,i.empresa,id]);
    const candidatos = abonos.filter(a=>documentoAjusteCompatible(i,a)).map(a=>({id:a.id,total:Number(a.total),numero:a.numero_factura,fecha:a.fecha,factura_id:a.abono_factura_id}));
    const facturas = abonos.filter(a=>documentoAjusteCompatible(i,a,true)).map(a=>({id:a.id,total:Number(a.total),numero:a.numero_factura,fecha:a.fecha}));
    return {abono_id:i.abono_id,candidatos,facturas,factura_aplica_id:i.factura_aplica_id,
      aplicado_centimos:i.aplicado_centimos,prueba:i.prueba};
  });
  ruta("put","/incidencias/:id/abono",async req=>{
    const id = Number(req.params.id), abonoId = req.body?.abono_id;
    const facturaId = req.body?.factura_id ?? null, importe = req.body?.aplicado_centimos;
    const prueba = String(req.body?.prueba || "").trim();
    if (!idValido(id) || !(abonoId===null || idValido(abonoId)) || !(facturaId===null || idValido(facturaId))
      || (abonoId && facturaId) || (facturaId && (!idValido(importe) || !prueba || prueba.length>400)))
      falla(400,"Selecciona un abono o una factura con importe y referencia del descuento.");
    return transaccion(async db=>{
      const i = await db.get("SELECT * FROM facturas_incidencias_entrega WHERE id=? FOR UPDATE",[id]);
      if (!accesible(req,i)) falla(404,"Incidencia no disponible.");
      if (abonoId!==null && !documentoAjusteCompatible(i,await compra(db,abonoId))) falla(409,"El abono debe ser del mismo proveedor, titular y local.");
      if (facturaId && !documentoAjusteCompatible(i,await compra(db,facturaId),true))
        falla(409,"La factura debe ser del mismo proveedor, titular y local.");
      const cerrada = abonoId || facturaId;
      await db.run(`UPDATE facturas_incidencias_entrega SET abono_id=?,factura_aplica_id=?,aplicado_centimos=?,
        prueba=?,resuelta_por=?,resuelta_en=? WHERE id=?`,
        [abonoId,facturaId,facturaId?importe:null,facturaId?prueba:null,cerrada?autor(req):null,cerrada?hoy():null,id]);
      await auditar(db,req,id,i.local,"incidencia_abono",{antes:i.abono_id,antesFactura:i.factura_aplica_id,
        abono_id:abonoId,factura_id:facturaId,aplicado_centimos:facturaId?importe:null});
      return {id};
    });
  });

  ruta("get","/repercusiones/:id",async req=>{
    const id = Number(req.params.id), f = idValido(id) && await compra({get:dbGet},id);
    if (!accesible(req,f) || !esOficina(f)) falla(404,"Compra de Oficina no disponible.");
    const r = await dbGet("SELECT reparto FROM facturas_repercusiones WHERE compra_id=?",[id]);
    return {reparto:r?.reparto||[],destinos:destinos(await configuraciones()),total:Number(f.total)};
  });
  ruta("put","/repercusiones/:id",async req=>{
    const id = Number(req.params.id), lista = req.body?.reparto;
    if (!idValido(id) || !Array.isArray(lista)) falla(400,"Indica el reparto.");
    const destinosPermitidos = destinos(await configuraciones());
    return transaccion(async db=>{
      await db.get("SELECT id FROM facturas WHERE id=? FOR UPDATE",[id]);
      const f = await compra(db,id);
      if (!accesible(req,f) || !esOficina(f) || !["factura","ticket",null].includes(f.tipo) || f.total==null ||
        Number(f.total)===0 || ["duda","duplicado"].includes(f.dup_estado)) falla(404,"Compra de Oficina no disponible.");
      const calcula = lista.length ? cantidadesRepercutidas(f.total,lista) : null;
      if (lista.length && (!calcula || !calcula.partes.every(p=>destinosPermitidos.includes(p.empresa))))
        falla(400,"Elige empresas distintas y porcentajes cuyo total no supere el 100 %.");
      const antes = await db.get("SELECT reparto FROM facturas_repercusiones WHERE compra_id=?",[id]);
      if (!lista.length) await db.run("DELETE FROM facturas_repercusiones WHERE compra_id=?",[id]);
      else await db.run(`INSERT INTO facturas_repercusiones(compra_id,reparto,autor) VALUES (?,?,?)
        ON CONFLICT(compra_id) DO UPDATE SET reparto=excluded.reparto,autor=excluded.autor,actualizado=now()`,[id,JSON.stringify(lista),autor(req)]);
      await auditar(db,req,id,f.local,"reparto_oficina",{antes:antes?.reparto||[],reparto:lista});
      return {id,...calcula};
    });
  });
}
