import {fetchFactura as fetch} from './red.js';
import {createHash} from 'node:crypto';
import {claveProveedor,nombreCanonico} from './categorias.js';
const BASE='https://www.googleapis.com/drive/v3/files';
const meses=['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
const limpio=v=>String(v||'').replace(/[\\/:*?"<>|\r\n]/g,'-').trim().slice(0,90);
export const RECEPCIONES_DRIVE_RESERVADAS = [3147, 3025];
export const ALIAS_NOMBRE_DRIVE = `SELECT clave, nif, proveedor FROM facturas_proveedor_alias
 WHERE clave NOT LIKE 'revision-nif-%' OR clave LIKE 'revision-nif-confirmado-%' ORDER BY creado_en DESC NULLS LAST, clave`;
function proveedoresDrive(f,alias) {
 const identidad={proveedor:f.proveedor,nif:f.nif||f.nif_proveedor};
 const clave=claveProveedor(f.proveedor);
 const ficha=alias.find(a=>a.clave===clave);
 return (ficha && nombreCanonico(identidad,[ficha])) || nombreCanonico(identidad,alias) || f.proveedor;
}
const formaJuridica = /(?:[,\s]+(?:S\s*\.?\s*[LA](?:\s*\.?\s*U)?\.?))\s*$/i;
export function claveCarpetaDrive(s) {
 return String(s || '').normalize('NFD').replace(/\p{M}/gu,'').trim().replace(/\s+/g,' ').toLowerCase();
}
export function empresaDrive(s) {
 const nombre=limpio(s)||'Sin empresa asignada';
 return ['Del Amor Uriel SLU','Mateu Del Amor Salinas','Pilar Ayllón Torres','Uriel Del Amor Ayllón','Sin empresa asignada']
   .find(empresa=>claveCarpetaDrive(empresa)===claveCarpetaDrive(nombre)) || nombre;
}
function fechaArchivo(f) {
 const fecha=String(f.fecha||'').slice(0,10);
 const valida=/^\d{4}-\d{2}-\d{2}$/.test(fecha)&&!isNaN(Date.parse(fecha))&&new Date(fecha).toISOString().slice(0,10)===fecha;
 return valida?fecha:null;
}
export function rutaArchivo(f) {
 const fecha=fechaArchivo(f),valida=!!fecha;
 return [empresaDrive(f.empresa),valida?fecha.slice(0,4):'Sin fecha',valida?`${fecha.slice(5,7)} · ${meses[Number(fecha.slice(5,7))-1]}`:'Por revisar',limpio(f.local)||'Sin local'];
}
function partesNombre(f) {
 const fecha=fechaArchivo(f)||'Sin fecha';
 const tipo=({factura:'Factura',albaran:'Albarán',ticket:'Ticket',otro:'Documento'})[f.tipo]||'Documento';
 return [fecha,tipo,limpio(f.numero_factura)||'Sin número',limpio(f.local),f.id?`ID-${f.id}`:'Pendiente de registro'];
}
export function nombreArchivo(f,ext='.pdf',alias=[]) {
 const proveedor=String(proveedoresDrive(f,alias)||'').replace(formaJuridica,'');
 return [limpio(proveedor)||'Proveedor sin identificar',...partesNombre(f)].filter(Boolean).join(' · ')+ext;
}
export function nombreRecepcionArchivo(f,ext) {
 const [fecha,tipo,...resto]=partesNombre(f);
 return [fecha,tipo,limpio(f.proveedor)||'Proveedor sin identificar',...resto].filter(Boolean).join(' · ')+ext;
}
export function idArchivoDrive(url) {
 let enlace;
 try { enlace=new URL(url); } catch { return null; }
 if(enlace.protocol!=='https:'||enlace.hostname!=='drive.google.com')return null;
 const id=enlace.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]+)(?:\/|$)/)?.[1]
   || (['/open','/uc'].includes(enlace.pathname) ? enlace.searchParams.get('id') : null);
 return /^[a-zA-Z0-9_-]+$/.test(id||'') ? id : null;
}
export const extensionArchivoDrive = (nombre,fallback='.pdf') => String(nombre||'').match(/\.[a-zA-Z0-9]{1,8}$/)?.[0] || fallback;
export function facturaDriveReservada(dbGet,f) {
 return dbGet(`SELECT id FROM facturas_recepciones WHERE id IN (3147,3025)
   AND (resultado->>'facturaId' = ? OR (hash <> '' AND hash = ?)) LIMIT 1`,
 [String(f.id),f.file_hash || null]);
}
async function api(token,url,method='GET',body) {
 const r=await fetch(url,{method,headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
 const data=await r.json();
 if(!data || typeof data!=='object' || data.error)throw new Error('Drive no devolvió una respuesta válida');
 return data;
}
const locks=new Map();
const escapeDrive = s => String(s).replaceAll('\\','\\\\').replaceAll("'","\\'");
export async function listarCarpetasDrive(token,padre) {
 const q=`'${escapeDrive(padre)}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
 const carpetas=[];
 let pageToken;
 do {
  const params=new URLSearchParams({q,fields:'nextPageToken,incompleteSearch,files(id,name,createdTime)',pageSize:'1000'});
  if(pageToken)params.set('pageToken',pageToken);
  const d=await api(token,BASE+'?'+params);
  if(!Array.isArray(d.files)||d.incompleteSearch)throw new Error('No se pudieron comprobar todas las carpetas en Drive');
  carpetas.push(...d.files);
  pageToken=d.nextPageToken;
 }while(pageToken);
 return carpetas;
}
export function elegirCarpetaDrive(carpetas,nombre) {
 return carpetas.filter(c=>claveCarpetaDrive(c.name)===claveCarpetaDrive(nombre))
  .sort((a,b)=>Number(b.name===nombre)-Number(a.name===nombre)||
    String(a.createdTime||'').localeCompare(String(b.createdTime||''))||a.id.localeCompare(b.id))[0];
}
export async function carpetaDrive(token,nombre,padre='root') {
 const key=padre+'|'+claveCarpetaDrive(nombre);
 if(locks.has(key))return locks.get(key);
 const p=(async()=>{
  const encontrada=elegirCarpetaDrive(await listarCarpetasDrive(token,padre),nombre);
  if(encontrada)return encontrada.id;
  const made=await api(token,BASE+'?fields=id','POST',{name:nombre,mimeType:'application/vnd.google-apps.folder',parents:[padre]});
  if(!made.id)throw new Error('No se pudo crear la carpeta');
  return made.id;
 })();
 locks.set(key,p);
 try{return await p;}finally{locks.delete(key);}
}
export async function carpetaDocumento(token,root,f,crear=carpetaDrive) {
 let id=root;for(const nombre of rutaArchivo(f))id=await crear(token,nombre,id);return id;
}
export async function carpetaEjercicio(token,root,g,crear=carpetaDrive) {
 let id=root;for(const nombre of [empresaDrive(g.empresa),g.year])id=await crear(token,nombre,id);return id;
}
const camposArchivo='id,name,parents,md5Checksum,size,trashed,mimeType,capabilities(canRename)';
export async function metadatosArchivoDrive(token,id) {
 if(!/^[A-Za-z0-9_-]+$/.test(id||''))throw new Error('Identificador de Drive no válido');
 const meta=await api(token,`${BASE}/${id}?fields=${camposArchivo}`);
 if(meta.id!==id||!Array.isArray(meta.parents)||meta.trashed||!meta.name||meta.mimeType?.startsWith('application/vnd.google-apps.')){
  throw new Error('El original no está disponible como archivo en Drive');
 }
 return meta;
}
export async function leerPadreDrive(token,id) {
 if(!/^[A-Za-z0-9_-]+$/.test(id||''))throw new Error('Carpeta de Drive no válida');
 const carpeta=await api(token,`${BASE}/${id}?fields=id,name,parents,mimeType,trashed`);
 if(carpeta.id!==id||carpeta.mimeType!=='application/vnd.google-apps.folder'||carpeta.trashed||
    !Array.isArray(carpeta.parents))throw new Error('Carpeta de Drive inaccesible');
 return carpeta;
}
const mismosPadres=(a,b)=>a.length===b.length&&a.every(p=>b.includes(p));
export async function renombrarArchivoDrive(token,{dbRun}, {id,driveId,nuevo,anterior,lote='cambio-proveedor',esperado}) {
 const meta=await metadatosArchivoDrive(token,driveId);
 if(esperado&&(!mismosPadres(meta.parents,esperado.padres)||meta.md5Checksum!==esperado.md5||meta.size!==esperado.size)){
  throw new Error('Cambió la ubicación o el contenido desde la verificación previa');
 }
 if(meta.name===nuevo)return false;
 if(anterior!=null&&meta.name!==anterior)throw new Error('El nombre cambió después de la verificación previa');
 if(meta.capabilities?.canRename===false)throw new Error('La cuenta de Drive carece de permiso para renombrar');
 const entrada={driveId,id,anterior:meta.name,nuevo,padres:meta.parents,md5:meta.md5Checksum,size:meta.size,lote,estado:'pendiente'};
 const clave='facturas_drive_renombrado_v1:'+createHash('sha256').update(JSON.stringify(entrada)).digest('hex');
 await dbRun('INSERT INTO config(key,value) VALUES (?,?) ON CONFLICT (key) DO NOTHING',[clave,JSON.stringify(entrada)]);
 await api(token,`${BASE}/${driveId}?fields=id`,'PATCH',{name:nuevo});
 const comprobado=await metadatosArchivoDrive(token,driveId);
 if(comprobado.name!==nuevo||!mismosPadres(comprobado.parents,meta.parents)||
    comprobado.md5Checksum!==meta.md5Checksum||comprobado.size!==meta.size){
  throw new Error('No se pudo verificar el nombre, la ubicación o el contenido tras renombrar');
 }
 await dbRun('UPDATE config SET value = ? WHERE key = ?',[JSON.stringify({...entrada,estado:'verificado'}),clave]);
 return true;
}
export async function moverVerificado(token,deps,id,parent,name) {
 const meta=await api(token,`${BASE}/${id}?fields=id,name,parents,md5Checksum,size,trashed`);
 if(meta.id!==id || !Array.isArray(meta.parents) || meta.trashed)throw new Error('No se pudo verificar el archivo original en Drive');
 if(meta.parents.length===1&&meta.parents[0]===parent&&(!name||meta.name===name))return false;
 // Diario previo: permite reconstruir nombre y ubicación sin cambiar el contenido.
 const key='facturas_drive_origen_v1:'+id;
 await deps.dbRun('INSERT INTO config (key,value) VALUES (?,?) ON CONFLICT(key) DO NOTHING',[key,JSON.stringify(meta)]);
 const query=new URLSearchParams({fields:'id,name,parents,md5Checksum,size,trashed',addParents:parent});
 if(meta.parents?.length)query.set('removeParents',meta.parents.filter(p=>p!==parent).join(','));
 const moved=await api(token,`${BASE}/${id}?${query}`,'PATCH',name?{name}:{});
 const check=await api(token,`${BASE}/${id}?fields=id,name,parents,md5Checksum,size,trashed`);
 if(moved.id!==id||check.id!==id||check.trashed||!Array.isArray(check.parents)||check.parents.length!==1||check.parents[0]!==parent||(name&&check.name!==name)||(meta.md5Checksum&&check.md5Checksum!==meta.md5Checksum)||(meta.size&&check.size!==meta.size))throw new Error(`No se ha podido verificar el movimiento de ${meta.name}. Se conserva el diario original.`);
 return true;
}
export async function respaldoDatos(token,deps,root,rows) {
 const lineas=await deps.dbAll('SELECT * FROM factura_lineas ORDER BY id');
 const body=JSON.stringify({version:1,facturas:rows,lineas}),hash=createHash('sha256').update(body).digest('hex');
 const q=`trashed = false and appProperties has { key='facturasSnapshot' and value='${hash}' }`;
 const found=await api(token,BASE+'?q='+encodeURIComponent(q)+'&fields=files(id)');
 let id=found.files?.[0]?.id;
 if(!id){
  const parent=await carpetaDrive(token,'Copias de seguridad',root);
  const boundary='facturas_snapshot_boundary';
  const meta={name:`Datos facturas · ${new Date().toISOString().slice(0,10)} · ${hash.slice(0,8)}.json`,mimeType:'application/json',parents:[parent],appProperties:{facturasSnapshot:hash}};
  const r=await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id',{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':`multipart/related; boundary=${boundary}`},body:`--${boundary}\r\nContent-Type: application/json\r\n\r\n${JSON.stringify(meta)}\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n${body}\r\n--${boundary}--`});id=(await r.json()).id;
 }
 if(!id)throw new Error('No se pudo guardar el respaldo');
 const r=await fetch(`${BASE}/${id}?alt=media`,{headers:{Authorization:`Bearer ${token}`}});
 const data=await r.json();
 if(JSON.stringify(data)!==body)throw new Error('La lectura de la copia no coincide con los datos originales');
 return id;
}
