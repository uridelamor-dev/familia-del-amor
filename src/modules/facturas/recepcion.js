import {cuadraFiscalAutomatico, protegida} from './autoregistro.js';
import { isDeepStrictEqual } from 'node:util';
import {validarFormato} from './memoria-formato.js';
import { crearRecuperacionValidacion } from './recuperar-validacion.js';
import { nombreRecepcionArchivo } from './archivo-drive.js';
import { datosRevision, controlesLectura } from './validacion-lectura.js';
import { conLecturasComprobadas, guardarCorreccionRecepcion } from './revision-confirmaciones.js';
import { ADJUNTOS_DECORATIVOS_VERIFICADOS } from './adjuntos-verificados.js';
import { diagnosticarRecepcion } from './error-recepcion.js';
import { conPlazoFactura } from "./red.js";
import { createHash } from 'node:crypto';

export const RECEPCION_SCHEMA = `CREATE TABLE IF NOT EXISTS facturas_recepciones (
  id BIGSERIAL PRIMARY KEY, clave TEXT NOT NULL UNIQUE, hash TEXT NOT NULL,
  canal TEXT NOT NULL, local TEXT, nombre TEXT NOT NULL, mime TEXT NOT NULL,
  original BYTEA, estado TEXT NOT NULL DEFAULT 'pendiente', intentos INTEGER NOT NULL DEFAULT 0,
  proximo TIMESTAMPTZ NOT NULL DEFAULT NOW(), error TEXT, resultado JSONB, contexto JSONB,
  creado TIMESTAMPTZ NOT NULL DEFAULT NOW(), actualizado TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE facturas_recepciones ADD COLUMN IF NOT EXISTS seguimiento_nota TEXT;
ALTER TABLE facturas_recepciones ADD COLUMN IF NOT EXISTS seguimiento_cierre JSONB;
CREATE INDEX IF NOT EXISTS idx_recepcion_seguimiento ON facturas_recepciones (id DESC)
  WHERE seguimiento_nota IS NOT NULL AND seguimiento_cierre IS NULL;
CREATE INDEX IF NOT EXISTS idx_recepcion_factura_fecha ON facturas_recepciones ((resultado->>'facturaId'), creado);
CREATE INDEX IF NOT EXISTS idx_recepcion_hash_fecha ON facturas_recepciones (hash, creado);`;
export function canalFactura(origen = 'Manual') {
  return ({manual:'Manual',web:'Manual',email:'Email',correo:'Email',gmail:'Email',drive:'Drive',whatsapp:'WhatsApp'})[String(origen).toLowerCase()] || 'Manual';
}
// El nombre visible nunca depende del identificador técnico de WhatsApp.
export function nombreRecepcion(f) {
  const datos=f.resultado?.datos || {};
  const ext=({'application/pdf':'.pdf','image/jpeg':'.jpg','image/png':'.png','image/webp':'.webp','image/heic':'.heic','image/heif':'.heif','image/gif':'.gif','image/tiff':'.tiff'})[f.mime] || String(f.nombre||'').match(/\.[a-zA-Z0-9]{1,8}$/)?.[0] || '';
  const ref=f.id ? `Recepción-${f.id}` : `Recepción-${String(f.hash||'').slice(0,12)}`;
  return nombreRecepcionArchivo({...datos,local:f.local||'Local por asignar',id:ref},ext);
}
export function errorRecibido(id) {
  const e = new Error(`Documento recibido (#${id}). La lectura está pendiente; puedes seguirla en Compras → Documentos recibidos.`);
  e.recibido = true; e.recepcionId = id;
  return e;
}

// El original se confirma en PostgreSQL antes de llamar a Google o a la IA.
// lock debe serializar por hash entre procesos; no mantener transacciones abiertas durante la IA.
export function crearRecepcion({db, lock, procesar, existeDestino, antesProcesar, recuperarPendientes = false, validarRevision = controlesLectura, ahora = () => new Date()}) {
  async function ejecutar(id) {
    if(protegida(id))throw errorRecibido(id);
    const inicial = await db.get('SELECT hash FROM facturas_recepciones WHERE id = ?', [id]);
    if (!inicial) throw new Error('Recepción no encontrada');
    return lock(inicial.hash, async () => {
      const f = await db.get('SELECT * FROM facturas_recepciones WHERE id = ?', [id]);
      if (['registrado','duplicado'].includes(f.estado) && f.original && !f.contexto?.grupo && !f.resultado?.resolucion && !f.resultado?.autoRegistro) {
        if (existeDestino && !(await existeDestino(f.hash))) {
          await db.run("UPDATE facturas_recepciones SET estado='pendiente',resultado=NULL,intentos=0,proximo=NOW(),error=NULL WHERE id=?", [id]);
          Object.assign(f,{estado:'pendiente',intentos:0,proximo:ahora()});
        } else {
          await db.run('UPDATE facturas_recepciones SET original=NULL WHERE id=?',[id]);
        }
      }
      if (!['registrado','duplicado','descartado'].includes(f.estado) && ADJUNTOS_DECORATIVOS_VERIFICADOS.has(f.hash)) {
        const resultado = {descartado:true,motivo:'Imagen de correo verificada: no es un documento de compra.'};
        // Conserva el original; solo lo aparta de la cola de lectura.
        await db.run("UPDATE facturas_recepciones SET estado='descartado',resultado=?::jsonb,error=NULL,actualizado=NOW() WHERE id=?",[JSON.stringify(resultado),id]);
        return resultado;
      }
      if (['registrado','descartado','sustituido','provisional'].includes(f.estado)) return f.resultado;
      if (f.estado === 'duplicado') { const e = new Error('Este documento ya está registrado'); e.isDuplicate = true; throw e; }
      if (f.estado === 'paginas') throw errorRecibido(id);
      if (f.estado === 'revision') { const e=errorRecibido(id); e.message='Documento guardado para revisión en Compras. Todavía no está contabilizado.'; throw e; }
      if (f.estado === 'error' || new Date(f.proximo) > ahora()) throw errorRecibido(id);
      const lectura = await db.run(`UPDATE facturas_recepciones SET estado='leyendo', intentos=intentos+1, actualizado=NOW()
        WHERE id=? AND estado IN ('pendiente','leyendo') RETURNING id`,[id]);
      if (!lectura) throw errorRecibido(id);
      try {
        if(!f.resultado?.aprobacion && antesProcesar && await antesProcesar(f)) return {recibido:true,paginas:true};
        const nombre=nombreRecepcion(f);
        await db.run('UPDATE facturas_recepciones SET nombre=? WHERE id=?',[nombre,id]);
        const r = await conPlazoFactura(() => procesar({recepcion:f,buffer:f.original,mimeType:f.mime,filename:f.nombre,local:f.local,canal:f.canal,origen:f.canal,datosAprobados:f.resultado?.aprobacion ? f.resultado.datos : null}));
        await db.run(`UPDATE facturas_recepciones SET estado=?, resultado=?::jsonb, nombre=?, original=CASE WHEN ? OR contexto->>'grupo' IS NOT NULL THEN original ELSE NULL END, error=NULL, actualizado=NOW(),local=COALESCE(?,local) WHERE id=?`, [r?.provisional?'provisional':r?.duplicado?'duplicado':r?.descartado ? 'descartado' : 'registrado',JSON.stringify({...r, borrador:f.resultado?.borrador, revalidacion:f.resultado?.revalidacion, revisionPrevia:f.resultado?.aprobacion ? f.resultado : undefined}),nombreRecepcion({...f,resultado:r}),r?.descartado === true || Boolean(r?.autoRegistro),r?.autoRegistro?.local??null,id]);
        return r;
      } catch(e) {
        if(e.revisionDocumento) {
          if(f.resultado?.revalidacion)e.resultado.revalidacion=f.resultado.revalidacion;
          if(f.resultado?.borrador)e.resultado.borrador=f.resultado.borrador;
          const nota = [e.resultado.datos, e.resultado.segunda, e.resultado.contraste?.tercera]
            .map(lectura => lectura?.nota_manuscrita)
            .find(texto => typeof texto === 'string' && texto.trim());
          await db.run(`UPDATE facturas_recepciones SET estado='revision',resultado=?::jsonb,nombre=?,error=?,
            seguimiento_nota=COALESCE(seguimiento_nota,?),actualizado=NOW() WHERE id=?`,
          [JSON.stringify(e.resultado),nombreRecepcion({...f,resultado:e.resultado}),
            'Comprueba los campos señalados. Original guardado; importes sin registrar.',nota?.trim().slice(0,300) ?? null,id]);
          const recibido=errorRecibido(id); recibido.message=e.message; throw recibido;
        }
        if (e.isDuplicate) {
          const resolucion=e.original?.id ? {accion:'duplicado',compraId:e.original.id,motivo:'Mismo documento ya registrado.'} : null;
          await db.run(`UPDATE facturas_recepciones SET estado='duplicado',
            resultado=CASE WHEN ?::jsonb IS NULL THEN resultado ELSE COALESCE(resultado,'{}'::jsonb)||jsonb_build_object('resolucion',?::jsonb) END,
            original=CASE WHEN ? OR contexto->>'grupo' IS NOT NULL THEN original ELSE NULL END,error=NULL,actualizado=NOW() WHERE id=?`,
          [JSON.stringify(resolucion),JSON.stringify(resolucion),Boolean(resolucion),id]);
          throw e;
        }
        const n = Number(f.intentos || 0) + 1;
        const diagnostico = diagnosticarRecepcion(e);
        console.error("[Recepción] procesamiento fallido", JSON.stringify({id, intento:n, codigo:diagnostico.codigo}));
        const proximo = new Date(ahora().getTime()+Math.min(60,5*2**(n-1))*60000).toISOString();
        // No se guarda el error crudo: los proveedores pueden incluir datos del documento.
        await db.run(`UPDATE facturas_recepciones SET estado=?, error=?, proximo=?, resultado=COALESCE(resultado,'{}'::jsonb)||jsonb_build_object('falloLectura',?::jsonb), actualizado=NOW() WHERE id=?`,
          [n >= 3 || diagnostico.permanente ? 'error' : 'pendiente',(n >= 3 ? diagnostico.texto.replace('Se volverá a intentar.', 'Se han agotado los intentos automáticos.') : diagnostico.texto) + ' El original está guardado.',proximo,JSON.stringify({codigo:diagnostico.codigo,permanente:diagnostico.permanente}),id]);
        throw errorRecibido(id);
      }
    });
  }
  async function recibir(o) {
    const tamano = Buffer.isBuffer(o.buffer) ? o.buffer.length : 0;
    if (!tamano || tamano > 20*1024*1024) {
      throw Object.assign(new Error('El documento debe tener entre 1 byte y 20 MB'), {
        permanente:true,codigoOriginal:tamano ? 'demasiado_grande' : 'vacio',
      });
    }
    if (!(o.mimeType === 'application/pdf' || o.mimeType?.startsWith('image/'))) {
      throw Object.assign(new Error('Solo se admiten PDF o imágenes'), {codigoOriginal:'formato'});
    }
    const hash = createHash('sha256').update(o.buffer).digest('hex');
    const canal = canalFactura(o.canal || o.origen);
    const clave = createHash('sha256').update(JSON.stringify([canal,o.local||'',hash])).digest('hex');
    const f = await db.run(`INSERT INTO facturas_recepciones (clave,hash,canal,local,nombre,mime,original,contexto,proximo)
      VALUES (?,?,?,?,?,?,?,?::jsonb,?) ON CONFLICT(clave) DO UPDATE SET clave=EXCLUDED.clave,
        original=CASE WHEN facturas_recepciones.estado IN ('registrado','duplicado') AND facturas_recepciones.resultado->'resolucion' IS NULL THEN EXCLUDED.original ELSE facturas_recepciones.original END RETURNING id,estado`,
      [clave,hash,canal,o.local||null,nombreRecepcion({hash,local:o.local,mime:o.mimeType,nombre:o.filename}),o.mimeType,o.buffer,o.contexto?.grupo&&o.contexto?.remitente?JSON.stringify(o.contexto):null,new Date(ahora().getTime()+(o.contexto?.grupo?90000:0)).toISOString()]);
    // Vincular el mensaje original incluso cuando el archivo ya estaba registrado.
    if(o.onDocumentoGuardado) await o.onDocumentoGuardado(f.id);
    // Avisar solo después de guardar el original.
    if (o.onRecibido && !['registrado','duplicado','descartado'].includes(f.estado)) {
      await o.onRecibido(f.id);
    }
    return ejecutar(f.id);
  }
  const recuperarValidaciones = crearRecuperacionValidacion({db,lock,ahora});
  let trabajando = false;
  async function reintentar() {
    if (trabajando) return;
    trabajando = true;
    try {
      if(recuperarPendientes) await recuperarValidaciones();
      // Recupera también los decorativos antiguos que agotaron los intentos.
      const decorativos = await db.all("SELECT id FROM facturas_recepciones WHERE estado IN ('pendiente','leyendo','error') AND hash = ANY(?::text[])",[[...ADJUNTOS_DECORATIVOS_VERIFICADOS]]);
      for (const f of decorativos) { try { await ejecutar(f.id); } catch(e) { if (!e.recibido) console.error('[Recepción] no se pudo apartar el adjunto verificado',f.id); } }
      const filas = await db.all(`SELECT id FROM facturas_recepciones WHERE (estado IN ('pendiente','leyendo') AND proximo <= NOW()) OR (estado IN ('registrado','duplicado') AND original IS NOT NULL AND contexto IS NULL AND resultado->'resolucion' IS NULL AND resultado->'autoRegistro' IS NULL) ORDER BY (resultado->>'aprobacion' IS NOT NULL) DESC,proximo,id LIMIT 10`);
      for (const f of filas) { try { await ejecutar(f.id); } catch(e) { if (!e.recibido && !e.isDuplicate) console.error('[Recepción] no se pudo recuperar el documento', f.id); } }
    } finally { trabajando = false; }
  }
  async function aprobar(id,cambios,{autor,motivo,confirmado,aceptarAvisos,formato,falsoAviso=false, local, reparto, imputacion, recordarTitular=false, confirmarCampos, proveedorMaestro, esperarFactura=false }={}) {
    if (protegida(id))throw new Error('Recepción reservada');
    if (confirmado !== true) throw new Error('Confirma que has comprobado el original');
    const formatoConfirmado = validarFormato(formato);
    const leerFila = () => db.get(
      'SELECT *, xmin::text AS version FROM facturas_recepciones WHERE id=?', [id]);
    const mismaAprobacion = fila => {
      const previa = fila?.resultado?.aprobacion || fila?.resultado?.revisionPrevia?.aprobacion;
      return previa?.autor === autor && previa
        && isDeepStrictEqual(previa.cambios ?? previa.despues, previa.cambios ? cambios : conLecturasComprobadas(datosRevision(previa.antes, cambios),previa.confirmaciones))
        && isDeepStrictEqual(previa.formato, formatoConfirmado)
        && (previa.reparto??null)===(reparto??null)
        && isDeepStrictEqual(previa.imputacion??null,imputacion??null)
        && Boolean(previa.recordarTitular)===Boolean(recordarTitular)
        && previa.falsoAviso === (falsoAviso === true)
        && (local === undefined || fila.local === local);
    };
    const f = await leerFila();
    if (!f) throw new Error('Documento no encontrado');
    if(f.resultado?.autoAnulado?.compra)
      throw new Error('Este documento tiene una compra apartada. Abre esa compra para recuperarla.');
    if (mismaAprobacion(f)) return {ok:true};
    if (!['revision','paginas'].includes(f.estado) || !f.original) throw new Error('Este documento ya no está pendiente de revisión');
    if (f.resultado?.avisos?.some(a => a.codigo === 'varias_facturas')) {
      throw new Error('Separa las facturas del original antes de confirmar.');
    }
    const borrador=guardarCorreccionRecepcion(f.resultado,cambios,{local,campos:confirmarCampos,autor,fecha:ahora().toISOString()});
    const {confirmaciones}=borrador;
    const datos=conLecturasComprobadas(borrador.datos,confirmaciones);
    if(proveedorMaestro){
      datos._proveedorMaestro=true;
      if(Array.isArray(datos.campos_dudosos))datos.campos_dudosos=datos.campos_dudosos.filter(c=>!['proveedor','nif_proveedor'].includes(c));
    }
    if(reparto!=null && (reparto!=='empresa' || datos.nif_receptor!=='B70799135' || !imputacion?.partes?.length))
      throw new Error('Selecciona el local de archivo para el gasto común de la SLU.');
    const destino = reparto==='empresa' ? imputacion.partes[0].local : local ?? f.local;
    if(destino)datos.local=destino;
    if(esperarFactura && (datos.tipo!=='albaran'||!destino||['total','base_imponible','cuota_iva'].some(k=>datos[k]!=null)))
      throw new Error('Selecciona el local y comprueba que es un albarán sin importes.');
    if(esperarFactura)datos._albaranPendiente=true;
    const avisosIniciales=await validarRevision(datos);
    const esDetalle=a=>/^(lineas?|detalle|unidades|productos)(?:$|[_ -])/i.test(a.campo||a.clave||'');
    const derivarDetalle=esperarFactura||cuadraFiscalAutomatico(datos);
    if(derivarDetalle && avisosIniciales.some(esDetalle))datos._detallePorRevisar='Comprueba los productos con el original.';
    const avisos=avisosIniciales.filter(a=>{
      const campo=a.campo||a.clave;
      if(destino && campo==='local'||derivarDetalle && esDetalle(a))return false;
      if(esperarFactura && ['total','base_imponible','cuota_iva','porcentaje_iva','numero_factura','vencimiento'].includes(campo))return false;
      return true;
    });
    const bloqueos=avisos.filter(a=>a.codigo !== "titulo_combinado" && ["fecha","proveedor","tipo","nif_proveedor"].includes(a.campo));
    if(bloqueos.length) throw new Error([...new Set(bloqueos.map(a=>a.texto))].join(" "));
    if(avisos.length && aceptarAvisos!==true) throw new Error("Corrige estos avisos o confirma expresamente la excepción. "+[...new Set(avisos.map(a=>a.texto))].join(" "));
    if(formatoConfirmado && (avisosIniciales.length || !datos.nif_proveedor))throw new Error('Resuelve todos los avisos y confirma el NIF antes de recordar un formato.');
    if(falsoAviso && ((local !== undefined && local !== f.local) || Object.keys(cambios).some(k=>JSON.stringify(datos[k]??null)!==JSON.stringify(f.resultado?.datos?.[k]??null))))throw new Error('Si has corregido datos no se puede marcar la lectura original como falso aviso.');
    const movimiento = destino !== f.local ? { localAnterior:f.local, localConfirmado:destino } : {};
    const resultado={...f.resultado,datos,avisosTrasRevision:avisos,aprobacion:{autor,cambios,...movimiento,reparto,imputacion,recordarTitular,confirmaciones,formato:formatoConfirmado,falsoAviso:falsoAviso===true,fecha:ahora().toISOString(),motivo:String(motivo||'').trim().slice(0,2000)||'Corrección confirmada en Compras.',antes:f.resultado?.datos||{},despues:datos}};
    // La lectura deja la fila en revisión. Encolar no necesita el candado de OCR.
    // La versión de fila evita pisar una unión, un descarte u otra revisión simultánea.
    const guardada = await db.run(
      `UPDATE facturas_recepciones SET estado='pendiente',resultado=?::jsonb,nombre=?,local=?,
         intentos=0,proximo=NOW(),error=NULL,actualizado=NOW()
       WHERE id=? AND estado IN ('revision','paginas') AND xmin::text=? RETURNING id`,
      [JSON.stringify(resultado),nombreRecepcion({...f,local:destino,resultado}),destino,id,f.version]);
    if (guardada || mismaAprobacion(await leerFila())) return {ok:true};
    throw new Error('El documento ha cambiado. Vuelve a abrirlo antes de confirmar.');
  }
  return {recibir,ejecutar,reintentar,aprobar,conBloqueo:fn=>lock("paginas",fn)};
}

// Google devuelve páginas aunque todos los elementos de la primera ya estén procesados.
export async function listarPaginas(url, token, campo, fetchFn = fetch) {
  const filas = [], vistos = new Set();
  let pagina = '';
  do {
    const u = new URL(url); if (pagina) u.searchParams.set('pageToken',pagina);
    const r = await fetchFn(u.toString(), {headers:{Authorization:`Bearer ${token}`},signal:AbortSignal.timeout(45000)});
    const d = await r.json();
    if (!r.ok || d.error) throw new Error(`No se pudo listar ${campo} en Google (${r.status})`);
    filas.push(...(d[campo] || []));
    pagina = d.nextPageToken || '';
    if (pagina && vistos.has(pagina)) throw new Error('Google repitió una página de resultados');
    vistos.add(pagina);
  } while(pagina);
  return filas;
}
