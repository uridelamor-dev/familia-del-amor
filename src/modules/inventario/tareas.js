import { puedeLocal } from "../usuarios/locales.js";
import { mesValido } from "../facturas/seguimiento-compras.js";
export const INVENTARIO_TAREAS_SCHEMA = `
ALTER TABLE inv_mensual_config ADD COLUMN IF NOT EXISTS aviso_whatsapp BOOLEAN NOT NULL DEFAULT FALSE;
CREATE TABLE IF NOT EXISTS inv_tareas (
 id SERIAL PRIMARY KEY, local TEXT NOT NULL, mes TEXT NOT NULL, tipo TEXT NOT NULL CHECK(tipo IN ('recuento','pedido')),
 encargado INTEGER NOT NULL REFERENCES users(id), autor TEXT NOT NULL, creado TIMESTAMPTZ NOT NULL DEFAULT now(),
 resuelta TIMESTAMPTZ, aviso TEXT NOT NULL DEFAULT 'sin_aviso'
);
CREATE UNIQUE INDEX IF NOT EXISTS inv_tarea_abierta ON inv_tareas(local,mes,tipo,encargado) WHERE resuelta IS NULL;
`;
export const encargadoAdmisible=(u,local)=>u?.rol==="encargado" && Number(u.activo)===1 && puedeLocal(u,local);

export function registrarTareasInventario(app,{auth,authGestion,dbGet,dbAll,dbRun,puedeAccederLocal,enviar,modoReal}) {
  const path="/api/inventario/tareas";
  const idValido=n=>Number.isSafeInteger(n)&&n>0;
  const gestor=req=>["direccion","contabilidad"].includes(req.user.rol);
  const envolver = fn => async(req,res,next)=>{
    try{await fn(req,res);}
    catch(e){
      if(e.code==="23505")return res.status(409).json({ok:false,error:"La tarea ya está asignada."});
      next(e);
    }
  };
  app.get(path,auth,envolver(async(req,res)=>{
    const {local,mes}=req.query;
    if(!mesValido(mes)||!puedeAccederLocal(req,local))return res.status(403).json({error:"Mes o local no disponible."});
    const [encargados,tareas,config]=await Promise.all([
      gestor(req)?dbAll("SELECT id,nombre,rol,local,locales_extra,activo FROM users WHERE rol='encargado' AND activo=1"):[],
      dbAll(`SELECT t.id,t.tipo,t.encargado,t.resuelta,t.aviso,u.nombre FROM inv_tareas t JOIN users u ON u.id=t.encargado
        WHERE t.local=? AND t.mes=? ${gestor(req)?"":"AND t.encargado=?"} ORDER BY t.id DESC`,
        gestor(req)?[local,mes]:[local,mes,req.user.id]),
      dbGet("SELECT aviso_whatsapp FROM inv_mensual_config WHERE local=?",[local]),
    ]);
    res.json({ok:true,tareas,aviso:config?.aviso_whatsapp===true,
      encargados:encargados.filter(c=>encargadoAdmisible(c,local)).map(({id,nombre})=>({id,nombre}))});
  }));
  app.post(path,authGestion,envolver(async(req,res)=>{
    const {local,mes,tipo,encargado}=req.body||{};
    if(!mesValido(mes)||!["recuento","pedido"].includes(tipo)||!idValido(encargado)||!puedeAccederLocal(req,local))
      return res.status(400).json({error:"Indica local, periodo, tarea y encargado."});
    const [u,config]=await Promise.all([
      dbGet("SELECT id,rol,local,locales_extra,activo,telefono FROM users WHERE id=?",[encargado]),
      dbGet("SELECT aviso_whatsapp FROM inv_mensual_config WHERE local=?",[local]),
    ]);
    if(!encargadoAdmisible(u,local))return res.status(403).json({error:"Encargado no disponible para este local."});
    const movil=String(u.telefono||"").replace(/[\s+()-]/g,"");
    const solicitar=req.body.aviso===true&&config?.aviso_whatsapp===true;
    const real=solicitar&&modoReal()&&/^\d{9,15}$/.test(movil);
    const aviso=real?"en_curso":solicitar?"sin_envio":"sin_aviso";
    const r=await dbRun(`INSERT INTO inv_tareas(local,mes,tipo,encargado,autor,aviso)
      VALUES(?,?,?,?,?,?) RETURNING id`,[local,mes,tipo,encargado,req.user.username,aviso]);
    if(real){
      let estado;
      try {
        await enviar(movil,`Tarea de inventario · ${local}\n${tipo==="recuento"?"Completar recuento":"Preparar pedido"} · ${mes}\nhttps://familiadelamor.org/panel/#inventarios`);
        estado="enviado";
      }catch{estado="por_verificar";}
      await dbRun("UPDATE inv_tareas SET aviso=? WHERE id=?",[estado,r.id]);
      return res.json({ok:true,id:r.id,aviso:estado});
    }
    res.json({ok:true,id:r.id,aviso});
  }));
  app.put(path+"/:id",auth,envolver(async(req,res)=>{
    const id=Number(req.params.id);
    if(!idValido(id))return res.status(400).json({error:"Tarea no válida."});
    const t=await dbGet("SELECT local,encargado FROM inv_tareas WHERE id=?",[id]);
    if(!t||!puedeAccederLocal(req,t.local)||(!gestor(req)&&Number(req.user.id)!==t.encargado))
      return res.status(404).json({error:"Tarea no disponible."});
    await dbRun("UPDATE inv_tareas SET resuelta=COALESCE(resuelta,now()) WHERE id=?",[id]);res.json({ok:true});
  }));
}
