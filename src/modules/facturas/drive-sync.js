import {facturaDriveReservada} from './archivo-drive.js';

const SIN_RESERVADAS = `NOT EXISTS (SELECT FROM facturas_recepciones r WHERE r.id IN (3147,3025)
 AND (r.resultado->>'facturaId' = f.id::text OR (r.hash <> '' AND r.hash = f.file_hash)))`;

export function marcarNombreDriveProveedor(q,nombres) {
 return q(`UPDATE facturas f SET drive_revision = drive_revision + 1,
   drive_solo_nombre = drive_solo_nombre OR drive_revision_sync >= drive_revision
   WHERE proveedor = ANY(?) AND COALESCE(drive_url,'') <> '' AND ${SIN_RESERVADAS}`,[nombres]);
}
// La revisión se guarda en la misma operación que cambia la factura, incluso si el proceso cae.
export const DRIVE_SYNC_SCHEMA = `
ALTER TABLE facturas ADD COLUMN IF NOT EXISTS drive_revision BIGINT NOT NULL DEFAULT 1;
ALTER TABLE facturas ADD COLUMN IF NOT EXISTS drive_revision_sync BIGINT NOT NULL DEFAULT 0;
ALTER TABLE facturas ADD COLUMN IF NOT EXISTS drive_sync_intento TIMESTAMPTZ;
ALTER TABLE facturas ADD COLUMN IF NOT EXISTS drive_solo_nombre BOOLEAN NOT NULL DEFAULT FALSE;
CREATE OR REPLACE FUNCTION facturas_marcar_drive() RETURNS trigger AS $$
BEGIN
  IF ROW(NEW.local,NEW.empresa,NEW.fecha,NEW.drive_url)
     IS DISTINCT FROM ROW(OLD.local,OLD.empresa,OLD.fecha,OLD.drive_url) THEN
    NEW.drive_revision := OLD.drive_revision + 1;
    NEW.sheet_synced := 0;
    NEW.drive_solo_nombre := FALSE;
  ELSIF ROW(NEW.proveedor,NEW.nif,NEW.numero_factura,NEW.tipo)
     IS DISTINCT FROM ROW(OLD.proveedor,OLD.nif,OLD.numero_factura,OLD.tipo) THEN
    NEW.drive_revision := OLD.drive_revision + 1;
    NEW.sheet_synced := 0;
    NEW.drive_solo_nombre := OLD.drive_solo_nombre OR OLD.drive_revision_sync >= OLD.drive_revision;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS facturas_marcar_drive ON facturas;
CREATE TRIGGER facturas_marcar_drive BEFORE UPDATE ON facturas
FOR EACH ROW EXECUTE FUNCTION facturas_marcar_drive();
`;
let bloqueo;
export function configurarBloqueoDrive(fn) { bloqueo=fn; }
export async function sincronizarArchivo(deps,id,mover) {
  try {
    if(!bloqueo) throw new Error('Bloqueo de archivos no configurado');
    return await bloqueo(id,async()=>{
      const actual=await deps.dbGet('SELECT * FROM facturas WHERE id = ?',[id]);
      if(!actual) return {movido:false,motivo:'Factura eliminada'};
      if(!actual.drive_url) return {movido:false,motivo:'sin archivo en Drive'};
      if(await facturaDriveReservada(deps.dbGet,actual))return {movido:false,motivo:'Recepción reservada'};
      await deps.dbRun('UPDATE facturas SET drive_sync_intento = CURRENT_TIMESTAMP WHERE id = ?',[id]);
      const resultado=await mover(actual);
      if(resultado.movido || resultado.motivo==='ya estaba en su sitio') {
        // Una edición durante la llamada a Google deja su nueva revisión pendiente.
        const confirmada=await deps.dbRun('UPDATE facturas SET drive_revision_sync = ? WHERE id = ? AND drive_revision = ? RETURNING id',
          [actual.drive_revision,id,actual.drive_revision]);
        if(!confirmada) return {movido:false,motivo:'La factura cambió durante la organización; queda pendiente de reintento'};
      }
      return resultado;
    });
  } catch(e) { return {movido:false,motivo:e.message}; }
}
export async function reintentarArchivos(deps,mover) {
  const pendientes=await deps.dbAll(`SELECT id FROM facturas f WHERE drive_revision_sync < drive_revision AND COALESCE(drive_url,'') <> '' AND ${SIN_RESERVADAS} ORDER BY drive_sync_intento ASC NULLS FIRST, id LIMIT 50`);
  let fallidos=0;
  for(const f of pendientes) {
    let r;
    try { r=await mover(f); } catch(e) { r={movido:false,motivo:e.message}; }
    if(!r)r={movido:false,motivo:'La organización no devolvió un resultado verificable'};
    if(!r.movido && r.motivo!=='ya estaba en su sitio') { fallidos++; console.warn(`[Drive] #${f.id} sigue pendiente: ${r.motivo}`); }
  }
  return {revisados:pendientes.length,fallidos};
}
