import { analizarPDFNominas } from './nominas-pdf.js';

export function permisoNominas(usuario, { direccion = [], administracion = [] } = {}) {
  const nombre = String(usuario?.username || '').trim().toLowerCase();
  if (!nombre) return null;
  if (usuario.rol === 'direccion' && direccion.includes(nombre)) return 'direccion';
  if (['rrhh','contabilidad'].includes(usuario.rol) && administracion.includes(nombre)) return 'administracion';
  return null;
}

export function resumenNominasVisible(analisis, permiso) {
  if (!permiso) return null;
  return {
    avisos: analisis.avisos.map(({ archivo, pagina, motivo }) => ({ archivo, pagina, motivo })),
    pendientes:(analisis.pendientes||[]).map(({id,motivo,periodos,admitePeriodo})=>
      permiso==='direccion'?{id,motivo,periodos,admitePeriodo}:{motivo,periodos}),
    meses: analisis.resultados.map(mes => {
      const locales = new Map();
      for (const recibo of mes.recibos) {
        const local = recibo.local || 'Local sin asignar';
        const subcentro = recibo.subcentro || null;
        const clave = JSON.stringify([local, subcentro]);
        const datos = locales.get(clave) || { local, subcentro, personas: new Set(), recibos: 0, devengado:0,liquido:0,coste:0,seguridadSocial:0 };
        datos.recibos++;
        for(const campo of ['devengado','liquido','coste','seguridadSocial'])
          datos[campo]=datos[campo]==null||recibo[campo]==null?null:datos[campo]+recibo[campo];
        if (recibo.nif) datos.personas.add(recibo.nif);
        locales.set(clave, datos);
      }
      const avisos = permiso === 'direccion' ? mes.avisos : [...new Set(mes.avisos.map(aviso =>
        aviso.replace(/ para el código \S+/g, '').replace(/ · [\d.,]+\s*€$/u,''),
      ))];
      return {
        empresa: mes.empresa, ...(permiso==='direccion'?{fiscal:mes.fiscal}:{}), periodo: mes.periodo, trabajadores: mes.trabajadores, cerrado: !!mes.cerrado,
        recibos: mes.recibos.length, resumen: mes.resumen.length > 0,
        liquido: permiso === 'direccion' || mes.trabajadores > 1 ? mes.liquido : null,
        liquidoResumen: permiso === 'direccion' ? mes.liquidoResumen : null,
        coste: permiso === 'direccion' || mes.trabajadores > 1 ? mes.coste : null, avisos,
        pagosCuadrados: !!mes.pagosCuadrados,
        pagado: permiso === 'direccion' || mes.trabajadores > 1 ? mes.pagado : null,
        obligaciones: mes.obligaciones && Object.fromEntries(Object.entries(mes.obligaciones)
          .filter(([tipo])=>permiso==='direccion'||tipo!=='embargos')
          .map(([tipo,resultado])=>[tipo,permiso==='direccion'?resultado:{estado:resultado.estado}])),
        locales: [...locales.values()].map(({personas,devengado,liquido,coste,seguridadSocial,...datos}) => ({
          ...datos,trabajadores:personas.size,...(permiso==='direccion'||personas.size>1?{devengado,liquido,coste,seguridadSocial}:{}),
        })),
      };
    }),
  };
}

export function registrarAnalisisNominas(app, { auth, upload, perfiles, hoy, usuarioActual, archivo, analizar = analizarPDFNominas }) {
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
  const protegido = (exigirDireccion, accion) => [auth, comprobar, async (req,res) => {
    if(exigirDireccion&&req.permisoNominas!=='direccion')return res.status(403).json({ok:false,error:'Disponible solo para Dirección.'});
    if(!archivo)return res.status(503).json({ok:false,error:'El archivo privado de Nóminas no está configurado.'});
    try { await accion(req,res); }
    catch(e){res.status(e.status||503).json({ok:false,error:e.status?e.message:'No se pudo consultar el archivo privado de Nóminas.'});}
  }];
  app.get(ruta, auth, comprobar, (req, res) => res.json({ ok:true, perfil:req.permisoNominas, archivo:!!archivo }));
  app.get('/api/rrhh/nominas/meses',...protegido(false,async(req,res)=>{
    res.json({ok:true,data:resumenNominasVisible(await archivo.listar(req.actorNominas),req.permisoNominas)});
  }));
  app.post('/api/rrhh/nominas/ficha',...protegido(true,async(req,res)=>{
    res.json({ok:true,data:await archivo.ficha(String(req.body?.nif||'').trim().toUpperCase(),req.actorNominas)});
  }));
  app.get('/api/rrhh/nominas/archivo/:id',...protegido(true,async(req,res)=>{
    if(!/^\d{1,15}$/.test(req.params.id))return res.status(404).json({ok:false,error:'Archivo no encontrado.'});
    const pdf=await archivo.original(req.params.id,req.actorNominas);
    res.attachment('nominas.pdf').type('application/pdf').send(pdf);
  }));
  app.post('/api/rrhh/nominas/version',...protegido(true,async(req,res)=>{
    await archivo.elegirVersion(req.body||{},req.actorNominas);
    res.json({ok:true});
  }));
  app.post('/api/rrhh/nominas/periodo',...protegido(true,async(req,res)=>{
    await archivo.aceptarPeriodo(req.body?.id,req.actorNominas);
    res.json({ok:true});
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
  app.post(ruta, auth, comprobar, (req, res, next) => upload.array('archivos', 10)(req, res, error => {
    if (error) return res.status(400).json({ ok:false, error:'Sube hasta 10 PDF, de un máximo de 15 MB cada uno.' });
    next();
  }), async (req, res) => {
    try {
      const archivos = (req.files || []).map(f => ({ nombre:f.originalname, pdf:f.buffer }));
      const datos = archivo&&req.query?.archivar==='1'
        ? await archivo.agregar(archivos,{actor:req.actorNominas,canal:'manual'})
        : await analizar(archivos, { mesActual:hoy().slice(0,7) });
      res.json({ ok:true, data:resumenNominasVisible(datos, req.permisoNominas), guardados:datos.nuevos?.length });
    } catch (e) {
      res.status(e.status||400).json({ ok:false, error:e.status?e.message:'No se pudo analizar el envío. Comprueba los PDF y el tamaño total.' });
    }
  });
}
