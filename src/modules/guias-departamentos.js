import { fileURLToPath } from 'node:url';
import { departamentosGuias } from './guias-catalogo.js';
import { crearChatGuias } from './guias-chat.js';

export const GUIAS_DEPARTAMENTOS_SCHEMA = `
CREATE TABLE IF NOT EXISTS panel_guias_enlaces (
  ruta TEXT PRIMARY KEY,
  titulo TEXT NOT NULL,
  pantalla TEXT NOT NULL DEFAULT '',
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);
`;
const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const pantallas = new Set([
  'dashboard','reservas','comunicados','rrhh','horarios','fichajes','contratacion','nominas','facturas',
  'bancos','proveedores','productos','inventarios','analitica','subirfactura','clientes','campanas','promos',
  'fidelizacion','reviews','web','tienda','mantenimiento','conversaciones','sara','whatsapp','agora','usuarios'
]);
const pantallaValida = valor => !valor || /^[a-z]+(?:\/[a-z][a-z0-9-]*)?$/.test(valor) && pantallas.has(valor.split('/')[0]);
const origen = new Map(departamentosGuias.map(d=>[d.id,d]));
const rolesEdicion = user => user?.rol === 'direccion';
const nombreAutor = user => user.username || user.nombre || 'Dirección';
const marketingCompleto = d => origen.get('marketing').capitulos.every(base=>d.capitulos.some(c=>c.id===base.id));
const pdfMarketing = fileURLToPath(new URL('./guias-assets/marketing-03-11-2026.pdf',import.meta.url));

export function filtrarDepartamentos(departamentos,user,puedeLeer) {
  return departamentos.flatMap(d=>{
    const trabajo=d.capitulos.filter(c=>c.pantalla && (rolesEdicion(user)||puedeLeer(user,c.permiso||c.pantalla.split('/')[0])));
    if(d.id!=='inicio' && !trabajo.length && !rolesEdicion(user))return [];
    const esMarketing=rolesEdicion(user)||user.rol==='marketing'&&puedeLeer(user,'campanas');
    return [{...d,capitulos:d.capitulos.filter(c=>c.pantalla?trabajo.includes(c):!c.marketingGeneral||esMarketing)}];
  });
}

export function registrarGuiasDepartamentos(app,{auth,db,transaccion,puedeLeer,chat}) {
  const responder=fn=>async(req,res,next)=>{
    res.setHeader('Cache-Control','private, no-store');
    try{await fn(req,res);}catch(e){next(e);}
  };
  const error=(res,status,msg)=>res.status(status).json({ok:false,error:msg});
  async function catalogo(user) {
    const departamentos=new Map(departamentosGuias.map(d=>[d.id,{...d,capitulos:[...d.capitulos]}]));
    const filas=await db.all('SELECT ruta,titulo,pantalla FROM panel_guias_enlaces ORDER BY creado_en,ruta',[]);
    for(const f of filas){
      const [d,c]=f.ruta.split('/');
      if(!c&&!departamentos.has(d))departamentos.set(d,{id:d,titulo:f.titulo,capitulos:[]});
    }
    for(const f of filas){
      const [d,c]=f.ruta.split('/');
      if(c&&departamentos.has(d))departamentos.get(d).capitulos.push({id:c,titulo:f.titulo,pantalla:f.pantalla,texto:'',nuevo:true});
    }
    const visibles=filtrarDepartamentos([...departamentos.values()],user,puedeLeer);
    const rutas=visibles.flatMap(d=>d.capitulos.flatMap(c=>[d.id+'/'+c.id,...(c.legado?[c.legado]:[])]));
    if(!rutas.length)return visibles;
    const versiones=await db.all(`SELECT DISTINCT ON (guia) guia,version,texto,autor,editada_en
      FROM panel_guias_versiones WHERE guia=ANY(?::text[]) ORDER BY guia,version DESC`,[rutas]);
    const porRuta=new Map(versiones.map(v=>[v.guia,v]));
    return visibles.map(d=>({...d,capitulos:d.capitulos.map(c=>{
      const ruta=d.id+'/'+c.id,v=porRuta.get(ruta),legado=porRuta.get(c.legado);
      const puedeVerLegado=c.legado!=='nominas'||rolesEdicion(user)||puedeLeer(user,'nominas-detalle');
      const textoBase=c.texto+(legado&&puedeVerLegado?'\n\n## Notas de la edición anterior\n\n'+legado.texto:'');
      return {...c,ruta,textoBase,texto:v?.texto??textoBase,version:v?.version??0,autor:v?.autor,editada_en:v?.editada_en};
    })}));
  }
  if(chat)app.post('/api/guias/chat',auth,responder(crearChatGuias({catalogo,...chat})));
  app.get('/api/guias/departamentos',auth,responder(async(req,res)=>{
    const data=await catalogo(req.user);
    const descarga=rolesEdicion(req.user)||req.user.rol==='marketing'&&data.some(d=>d.id==='marketing'&&marketingCompleto(d));
    res.json({ok:true,data:data.map(d=>({...d,capitulos:d.capitulos.map(({textoBase,...c})=>c)})),editable:rolesEdicion(req.user),descarga,chatDisponible:Boolean(chat?.disponible())});
  }));
  app.get('/api/guias/marketing/pdf',auth,responder(async(req,res)=>{
    if(!rolesEdicion(req.user)){
      if(req.user.rol!=='marketing')return error(res,403,'Sin acceso al PDF.');
      const departamento=(await catalogo(req.user)).find(d=>d.id==='marketing');
      if(!departamento||!marketingCompleto(departamento))return error(res,403,'Sin acceso al PDF.');
    }
    res.download(pdfMarketing,'Guia-de-Marketing-para-Laura-03-11-2026.pdf');
  }));
  app.get('/api/guias/capitulos/:guia/:id/versiones',auth,responder(async(req,res)=>{
    if(!rolesEdicion(req.user))return error(res,403,'El historial es de Dirección.');
    const {guia,id}=req.params;
    const c=(await catalogo(req.user)).find(d=>d.id===guia)?.capitulos.find(c=>c.id===id);
    if(!c)return error(res,404,'El capítulo no existe.');
    const filas=await db.all('SELECT version,texto,autor,editada_en FROM panel_guias_versiones WHERE guia=? ORDER BY version DESC',[c.ruta]);
    const legado=c.legado?await db.all('SELECT version,texto,autor,editada_en FROM panel_guias_versiones WHERE guia=? ORDER BY version DESC',[c.legado]):[];
    res.json({ok:true,data:[...filas,...(!c.nuevo?[{version:0,texto:c.textoBase,autor:'Contenido inicial'}]:[]),...legado.map(v=>({...v,edicionAnterior:true}))]});
  }));
  app.put('/api/guias/capitulos/:guia/:id',auth,responder(async(req,res)=>{
    if(!rolesEdicion(req.user))return error(res,403,'Solo Dirección puede editar capítulos.');
    const {guia,id}=req.params,{version,texto}=req.body||{};
    const ruta=guia+'/'+id;
    if(typeof texto!=='string'||!texto.trim()||texto.length>30000||!Number.isSafeInteger(version))return error(res,400,'Texto o versión no válidos.');
    const c=(await catalogo(req.user)).find(d=>d.id===guia)?.capitulos.find(c=>c.id===id);
    if(!c)return error(res,404,'El capítulo no existe.');
    const guardada=await transaccion(async tx=>{
      await tx.get('SELECT pg_advisory_xact_lock(hashtext(?))',['panel-guia:'+ruta]);
      const actual=await tx.get('SELECT COALESCE(MAX(version),0)::int AS version FROM panel_guias_versiones WHERE guia=?',[ruta]);
      if(actual.version!==version)return null;
      return tx.run(`INSERT INTO panel_guias_versiones (guia,version,texto,autor) VALUES (?,?,?,?)
        RETURNING version,texto,autor,editada_en`,[ruta,version+1,texto,nombreAutor(req.user)]);
    });
    if(!guardada)return error(res,409,'Otra persona editó el capítulo. Reabre la última versión.');
    res.json({ok:true,data:guardada});
  }));
  app.post('/api/guias/capitulos',auth,responder(async(req,res)=>{
    if(!rolesEdicion(req.user))return error(res,403,'Solo Dirección puede crear guías y capítulos.');
    const {guia,id,titulo,pantalla,texto,tituloGuia=''}=req.body||{};
    const tituloValido=t=>typeof t==='string'&&t.trim()&&t.length<=100;
    const idValido=t=>typeof t==='string'&&t.length<=56&&slug.test(t);
    if(!idValido(guia)||!idValido(id)||!tituloValido(titulo)||typeof pantalla!=='string'||!pantallaValida(pantalla)||
       typeof texto!=='string'||!texto.trim()||texto.length>30000||(tituloGuia&&!tituloValido(tituloGuia))){
      return error(res,400,'Revisa el título, identificador, pantalla y texto.');
    }
    const ruta=guia+'/'+id;
    const creada=await transaccion(async tx=>{
      await tx.get('SELECT pg_advisory_xact_lock(hashtext(?))',['panel-guia-catalogo:'+guia]);
      const existe=origen.has(guia)||await tx.get('SELECT ruta FROM panel_guias_enlaces WHERE ruta=?',[guia]);
      if(Boolean(existe)===Boolean(tituloGuia)||origen.get(guia)?.capitulos.some(c=>c.id===id))return false;
      if(await tx.get('SELECT ruta FROM panel_guias_enlaces WHERE ruta=?',[ruta]))return false;
      if(tituloGuia)await tx.run('INSERT INTO panel_guias_enlaces(ruta,titulo) VALUES (?,?)',[guia,tituloGuia.trim()]);
      await tx.run('INSERT INTO panel_guias_enlaces(ruta,titulo,pantalla) VALUES (?,?,?)',[ruta,titulo.trim(),pantalla]);
      await tx.run('INSERT INTO panel_guias_versiones(guia,version,texto,autor) VALUES (?,1,?,?)',[ruta,texto,nombreAutor(req.user)]);
      return true;
    });
    if(!creada)return error(res,409,'La guía o el capítulo ya existe, o la guía seleccionada no está disponible.');
    res.status(201).json({ok:true,ruta});
  }));
}
