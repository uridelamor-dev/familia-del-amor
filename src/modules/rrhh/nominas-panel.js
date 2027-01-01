import { registrarRepartoNominas } from './nominas-repartir.js';
import { registrarCuadroNominas } from '../../routes/nominas-cuadro.js';
import { analizarPDFNominas } from './nominas-pdf.js';
import { empresasNominas } from './nominas-lectura.js';
import { puedeAccederModulo } from "../usuarios/permisos.js";
import { emparejarNominas, ultimoMesPorEmpresa } from './nominas-enlace.js';

export function configurarPerfilesNominas({ direccion = "direccion,nerea,uriel", administracion = "silvia", vistoBueno = "nerea" } = {}) {
  const nombres = valor => valor.toLowerCase().split(",").map(u => u.trim()).filter(Boolean);
  return {
    direccion: nombres(direccion || "direccion,nerea,uriel"),
    administracion: [...new Set([...nombres(administracion || "silvia"), "contabilidad"])],
    vistoBueno: nombres(vistoBueno || "nerea"),
  };
}


export function permisoNominas(usuario, { direccion = [], administracion = [], vistoBueno = [] } = {}) {
  const nombre = String(usuario?.username || '').trim().toLowerCase();
  if (!nombre || !puedeAccederModulo("nominas", usuario)) return null;
  if (usuario.rol === 'direccion' && direccion.includes(nombre)) return 'direccion';
  if (['rrhh','contabilidad'].includes(usuario.rol) && administracion.includes(nombre)) return 'administracion';
  // Nerea: solo revisar los recibos y dar el visto bueno para que cada uno vea el suyo. Nada de costes, bancos ni cierres.
  if (usuario.rol === 'rrhh' && vistoBueno.includes(nombre)) return 'visto_bueno';
  return null;
}

export function resumenNominasVisible(analisis, permiso) {
  if (!permiso) return null;
  return {otrasEmpresas:analisis.otrasEmpresas||[],
    empresas:empresasNominas,
    avisos: analisis.avisos.map(({ archivo, pagina, motivo }) => ({ archivo, pagina, motivo })),
    pendientes:(analisis.pendientes||[]).map(({id,motivo,periodos,admitePeriodo,empresas})=>
      permiso==='direccion'?{id,motivo,periodos,admitePeriodo,empresas}:{motivo,periodos,empresas}),
    meses: analisis.resultados.map(mes => {
      const locales = new Map();
      const porPersona=new Map();
      for (const recibo of mes.recibos) {
        const local = recibo.local || 'Local sin asignar';
        const subcentro = recibo.subcentro || null;
        const clave = JSON.stringify([local, subcentro]);
        const datos = locales.get(clave) || { local, subcentro, personas: new Set(), recibos: 0, devengado:0,liquido:0,coste:0,seguridadSocial:0 };
        datos.recibos++;
        for(const campo of ['devengado','liquido','coste','seguridadSocial'])
          datos[campo]=datos[campo]==null||recibo[campo]==null?null:datos[campo]+recibo[campo];
        if (recibo.nif) {
          datos.personas.add(recibo.nif);
          const recibos=porPersona.get(recibo.nif)||[];
          recibos.push(recibo);
          porPersona.set(recibo.nif,recibos);
        }
        locales.set(clave, datos);
      }
      const avisos = permiso === 'direccion' ? mes.avisos : [...new Set(mes.avisos.map(aviso =>
        aviso.replace(/ para el código \S+/g, '').replace(/ · [\d.,]+\s*€$/u,''),
      ))];
      const anterior=new Date(mes.periodo+'-01T12:00:00Z');
      anterior.setUTCMonth(anterior.getUTCMonth()-1);
      const previa=analisis.resultados.find(m=>m.empresa===mes.empresa&&m.periodo===anterior.toISOString().slice(0,7));
      const antes=new Set(previa?.recibos.map(r=>r.nif).filter(Boolean));
      const cambios=previa?.recibos.length?{altas:[...porPersona.keys()].filter(nif=>!antes.has(nif)).length,
        bajas:[...antes].filter(nif=>!porPersona.has(nif)).length}:null;
      const gruposLocales=new Map();
      for(const datos of locales.values()){
        const grupo=gruposLocales.get(datos.local)||[];
        grupo.push(datos);gruposLocales.set(datos.local,grupo);
      }
      const sumar=(filas,campo)=>filas.every(f=>Number.isSafeInteger(f[campo]))?filas.reduce((s,f)=>s+f[campo],0):null;
      const resumenLocal=(local,filas,detalle)=>{
        const personas=new Set(filas.flatMap(f=>[...f.personas]));
        const ver=permiso==='direccion'||personas.size>1&&detalle;
        const gasto=mes.cotejados&&[...personas].every(nif=>porPersona.get(nif).every(r=>
          r.local===local&&(filas.length>1||r.subcentro===filas[0].subcentro||!r.subcentro&&!filas[0].subcentro)));
        const pagado=gasto?[...personas].reduce((s,nif)=>s+(mes.cotejados.get(nif)||0),0):null;
        const liquido=sumar(filas,'liquido');
        return {local,trabajadores:personas.size,recibos:sumar(filas,'recibos'),...(ver?{
          devengado:sumar(filas,'devengado'),liquido,coste:sumar(filas,'coste'),seguridadSocial:sumar(filas,'seguridadSocial'),
          pagado,diferencia:liquido!=null&&pagado!=null?pagado-liquido:null,
        }:{})};
      };
      const visibleEmpresa=permiso==='direccion'||mes.trabajadores>1;
      const recuentos=[...gruposLocales.values()].map(filas=>new Set(filas.flatMap(f=>[...f.personas])).size);
      const mostrarTotalesLocal=recuentos.length===1||recuentos.filter(n=>n<2).length!==1;
      return {
        empresa: mes.empresa, ...(permiso==='direccion'?{fiscal:mes.fiscal}:{}), periodo: mes.periodo, trabajadores: mes.trabajadores, cerrado: !!mes.cerrado,
        recibos: mes.recibos.length, resumen: mes.resumen.length > 0,
        liquido: permiso === 'direccion' || mes.trabajadores > 1 ? mes.liquido : null,
        liquidoResumen: permiso === 'direccion' ? mes.liquidoResumen : null,
        coste: permiso === 'direccion' || mes.trabajadores > 1 ? mes.coste : null, avisos,
        pagosCuadrados: !!mes.pagosCuadrados, cambios,
        pagado: visibleEmpresa ? mes.pagado : null, enBanco:visibleEmpresa?mes.enBanco:null,
        recibosCotejados:mes.recibosCotejados,
        obligaciones: mes.obligaciones && Object.fromEntries(Object.entries(mes.obligaciones)
          .filter(([tipo])=>permiso==='direccion'||tipo!=='embargos')
          .map(([tipo,resultado])=>[tipo,permiso==='direccion'||tipo==='irpf'&&visibleEmpresa?resultado:{estado:resultado.estado}])),
        locales:[...gruposLocales].map(([local,filas])=>({...resumenLocal(local,filas,mostrarTotalesLocal),
          subcentros:filas.some(f=>f.subcentro)?filas.map(f=>({...resumenLocal(local,[f],mostrarTotalesLocal&&filas.every(x=>x.personas.size>1)),nombre:f.subcentro||local})):[],
        })),
        ...(permiso==='direccion'?{equipo:[...porPersona].map(([nif,recibos])=>{
          const r=recibos[0],liquido=sumar(recibos,'liquido'),observado=mes.porPersona?.get(nif);
          const estado=r.pendienteRecibo?'Falta recibo':observado==null?'Sin pago':observado===liquido?'Pagado':'Diferencia';
          const local=r.subcentro==='La Cooperativa'?[r.local,r.subcentro].filter(Boolean).join(' · '):r.subcentro||r.local;
          return {nif,nombre:r.nombre,local,liquido,estado,dias:recibos.map(x=>x.dias).filter(d=>d!=null),
            diferencia:observado!=null&&liquido!=null?observado-liquido:null,
            recibos:recibos.map(x=>({id:x.archivoId,pagina:x.pagina})),
          };
        })}:{}),
      };
    }),
  };
}

export function registrarAnalisisNominas(app, { auth, upload, perfiles, hoy, usuarioActual, archivo, analizar = analizarPDFNominas, trabajadores = null, alCambiar = null, locales = null, ignorados = null, reparto = null, cuadro = null }) {
  // Tras guardar o aceptar nóminas: crear las fichas de quien aún no está en Equipo. Nunca
  // bloquea ni hace fallar la respuesta.
  const avisar = (actor) => { if (alCambiar) Promise.resolve().then(() => alCambiar(actor)).catch(() => {}); };
  const ruta = '/api/rrhh/nominas/analizar';
  const comprobar = async (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    let usuario;
    try { usuario = await usuarioActual(req.user.id); }
    catch { return res.status(503).json({ ok:false, error:'No se pudieron comprobar los permisos de Nóminas.' }); }
    const permiso = permisoNominas(usuario, perfiles);
    if (!permiso) return res.status(403).json({ ok:false, error:'No tienes acceso a Nóminas.' });
    req.permisoNominas = permiso;
    req.actorNominas = usuario.username;
    next();
  };
  // `conVistoBueno`: además de Dirección, quien da el visto bueno (Nerea). En todo lo demás de Nóminas, ella no entra.
  const protegido = (exigirDireccion, accion, conVistoBueno = false) => [auth, comprobar, async (req,res) => {
    const vistoBueno=req.permisoNominas==='visto_bueno';
    if(vistoBueno?!conVistoBueno:exigirDireccion&&req.permisoNominas!=='direccion')return res.status(403).json({ok:false,error:'Disponible solo para Dirección.'});
    if(!archivo)return res.status(503).json({ok:false,error:'El archivo privado de Nóminas no está configurado.'});
    try { await accion(req,res); }
    catch(e){res.status(e.status||503).json({ok:false,error:e.status?e.message:'No se pudo consultar el archivo privado de Nóminas.'});}
  }];
  app.get(ruta, auth, comprobar, (req, res) => res.json({ ok:true, perfil:req.permisoNominas, archivo:!!archivo }));
  app.get('/api/rrhh/nominas/meses',...protegido(false,async(req,res)=>{
    res.json({ok:true,data:resumenNominasVisible(await archivo.listar(req.actorNominas,req.permisoNominas==='direccion'),req.permisoNominas)});
  }));
  app.post('/api/rrhh/nominas/ficha',...protegido(true,async(req,res)=>{
    res.json({ok:true,data:await archivo.ficha(String(req.body?.nif||'').trim().toUpperCase(),req.actorNominas)});
  }));
  if(reparto&&trabajadores)registrarRepartoNominas(app,{reparto,protegido:accion=>protegido(true,accion,true),fichas:trabajadores});
  if(cuadro){
    // La sesión y el permiso, antes de aceptar un solo byte.
    const recibir=(req,res,next)=>upload.array('archivos',10)(req,res,e=>e?res.status(400).json({ok:false,error:'Sube hasta 10 PDF, de un máximo de 15 MB cada uno.'}):next());
    registrarCuadroNominas(app,{protegido,subida:[auth,comprobar,recibir],cuadro,archivo,avisar});
  }
  // Enlace con la ficha de Equipo. La llave es el DNI de la ficha; el nombre solo propone.
  // Solo el perfil de Dirección de Nóminas, como la ficha por NIF.
  if(trabajadores){
    app.get('/api/rrhh/nominas/enlaces',...protegido(true,async(req,res)=>{
      const fichas=await trabajadores(req);
      const fuera=ignorados?await ignorados():[];
      const sinFuera=new Set(fuera.map(x=>x.nif));
      const personas=(await archivo.personas()).filter(p=>!sinFuera.has(p.nif));
      const r=emparejarNominas(fichas,personas,{locales});
      res.json({ok:true,data:{ignorados:fuera,ultimoEmpresa:ultimoMesPorEmpresa(personas),trabajadores:r.trabajadores,sinFicha:r.sinFicha.map(({nif,nombre,ultimo,empresa,local})=>({nif,nombre,ultimo,empresa,local}))}});
    }));
    app.get('/api/rrhh/nominas/trabajador/:id',...protegido(true,async(req,res)=>{
      const fichas=await trabajadores(req);
      const w=fichas.find(x=>String(x.id)===String(req.params.id));
      if(!w)return res.status(404).json({ok:false,error:'Trabajador no encontrado.'});
      const r=emparejarNominas([w],await archivo.personas(),{locales}).trabajadores[0];
      if(r.estado!=='enlazada')return res.json({ok:true,data:r});
      const f=await archivo.ficha(r.nif,req.actorNominas);
      res.json({ok:true,data:{...r,nombreNomina:f.nombre,recibos:f.recibos,
        historial:f.historial,iban:{ultimos:f.iban.ultimos,pendiente:!!f.iban.pendiente}}});
    }));
  }
  app.get('/api/rrhh/nominas/archivo/:id',...protegido(true,async(req,res)=>{
    if(!/^\d{1,15}$/.test(req.params.id))return res.status(404).json({ok:false,error:'Archivo no encontrado.'});
    const pdf=await archivo.original(req.params.id,req.actorNominas);
    res.attachment('nominas.pdf').type('application/pdf').send(pdf);
  }));
  app.get('/api/rrhh/nominas/recibo/:id/:pagina',...protegido(true,async(req,res)=>{
    const {id,pagina}=req.params;
    if(!/^\d{1,15}$/.test(id)||!/^\d{1,3}$/.test(pagina)||Number(pagina)<1||Number(pagina)>150)
      return res.status(404).json({ok:false,error:'Recibo no encontrado.'});
    const pdf=await archivo.reciboPdf(id,Number(pagina),req.actorNominas);
    res.set('Content-Disposition','inline; filename="recibo.pdf"').type('application/pdf').send(pdf);
  }));
  app.post('/api/rrhh/nominas/version',...protegido(true,async(req,res)=>{
    await archivo.elegirVersion(req.body||{},req.actorNominas);
    res.json({ok:true});
  }));
  app.post('/api/rrhh/nominas/periodo',...protegido(true,async(req,res)=>{
    await archivo.aceptarPeriodo(req.body?.id,req.actorNominas);
    avisar(req.actorNominas);
    res.json({ok:true});
  }));
  // Aceptar de una vez todos los PDF pendientes por ser de un mes antiguo o nuevo (para cargar el
  // año entero). Los que tienen un problema de documento o caen en un mes cerrado se quedan.
  app.post('/api/rrhh/nominas/periodo/todos',...protegido(true,async(req,res)=>{
    const ids=Array.isArray(req.body?.ids)?req.body.ids.map(String).filter(x=>/^\d{1,15}$/.test(x)):[];
    if(!ids.length)return res.status(400).json({ok:false,error:'No hay PDF seleccionados.'});
    let aceptados=0;const fallos=[];
    for(const id of ids){
      try{await archivo.aceptarPeriodo(id,req.actorNominas);aceptados++;}
      catch(e){fallos.push({id,error:e.status?e.message:'No se pudo aceptar.'});}
    }
    if(aceptados)avisar(req.actorNominas);
    res.json({ok:true,aceptados,fallos});
  }));
  app.post('/api/rrhh/nominas/iban',...protegido(true,async(req,res)=>{
    await archivo.proponerIban(String(req.body?.nif||'').trim().toUpperCase(),req.body?.iban,req.actorNominas);
    res.json({ok:true});
  }));
  app.post('/api/rrhh/nominas/iban/aprobar',...protegido(true,async(req,res)=>{
    await archivo.aprobarIban(String(req.body?.nif||'').trim().toUpperCase(),req.body?.revision,req.actorNominas);
    res.json({ok:true});
  }));
  app.post('/api/rrhh/nominas/cierre',...protegido(true,async(req,res)=>{
    await archivo.cambiarCierre(req.body||{},req.actorNominas);
    res.json({ok:true});
  }));
  app.post('/api/rrhh/nominas/remesa',...protegido(false,async(req,res)=>{
    res.json({ok:true,data:await archivo.revisarRemesa(req.body||{},req.actorNominas)});
  }));
  app.post(ruta, auth, comprobar, (req, res, next) => req.permisoNominas==='visto_bueno'?res.status(403).json({ok:false,error:'Disponible solo para Dirección.'}):upload.array('archivos', 10)(req, res, error => {
    if (error) return res.status(400).json({ ok:false, error:'Sube hasta 10 PDF, de un máximo de 15 MB cada uno.' });
    next();
  }), async (req, res) => {
    try {
      const archivos = (req.files || []).map(f => ({ nombre:f.originalname, pdf:f.buffer }));
      const datos = archivo&&req.query?.archivar==='1'
        ? await archivo.agregar(archivos,{actor:req.actorNominas,canal:'manual'})
        : await analizar(archivos, { mesActual:hoy().slice(0,7) });
      if(datos.nuevos?.length)avisar(req.actorNominas);
      res.json({ ok:true, data:resumenNominasVisible(datos, req.permisoNominas), guardados:datos.nuevos?.length });
    } catch (e) {
      res.status(e.status||400).json({ ok:false, error:e.status?e.message:'No se pudo analizar el envío. Comprueba los PDF y el tamaño total.' });
    }
  });
}
