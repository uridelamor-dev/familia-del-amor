export const CAMBIOS_TOTAL_SCHEMA = `
CREATE TABLE IF NOT EXISTS compras_cambios_total (
 id BIGSERIAL PRIMARY KEY,
 fecha TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 documento_id INTEGER NOT NULL,
 proveedor TEXT, numero TEXT, local_antes TEXT, local_despues TEXT,
 fecha_compra_antes TEXT, fecha_compra_despues TEXT, importe_antes NUMERIC, importe_despues NUMERIC,
 motivo TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS compras_cambios_total_recientes ON compras_cambios_total(fecha DESC,id DESC);
CREATE OR REPLACE FUNCTION registrar_cambio_total_compras() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
 antes NUMERIC;
 despues NUMERIC;
 motivo TEXT;
BEGIN
 IF TG_OP <> 'INSERT' AND COALESCE(OLD.tipo,'factura') IN ('factura','ticket')
    AND COALESCE(OLD.dup_estado,'') NOT IN ('duda','duplicado') THEN antes := COALESCE(OLD.total,0); END IF;
 IF TG_OP <> 'DELETE' AND COALESCE(NEW.tipo,'factura') IN ('factura','ticket')
    AND COALESCE(NEW.dup_estado,'') NOT IN ('duda','duplicado') THEN despues := COALESCE(NEW.total,0); END IF;
 IF antes IS NULL AND despues IS NULL THEN RETURN NULL; END IF;
 IF TG_OP='UPDATE' AND antes IS NOT DISTINCT FROM despues AND
    ROW(OLD.fecha,OLD.local,OLD.empresa) IS NOT DISTINCT FROM ROW(NEW.fecha,NEW.local,NEW.empresa) THEN RETURN NULL; END IF;
 motivo := CASE
  WHEN TG_OP='INSERT' THEN 'Compra registrada'
  WHEN TG_OP='DELETE' THEN 'Documento retirado'
  WHEN despues IS NULL AND NEW.dup_estado IN ('duda','duplicado') THEN 'Documento apartado como posible duplicado o duplicado'
  WHEN despues IS NULL THEN 'Documento cambiado de tipo'
  WHEN antes IS NULL THEN 'Documento incluido en el total'
  WHEN ROW(OLD.fecha,OLD.local,OLD.empresa) IS DISTINCT FROM ROW(NEW.fecha,NEW.local,NEW.empresa)
    THEN 'Cambio de fecha, local o titular'
  ELSE 'Importe corregido'
 END;
 INSERT INTO compras_cambios_total(documento_id,proveedor,numero,local_antes,local_despues,
   fecha_compra_antes,fecha_compra_despues,importe_antes,importe_despues,motivo)
 VALUES (COALESCE(NEW.id,OLD.id),COALESCE(NEW.proveedor,OLD.proveedor),COALESCE(NEW.numero_factura,OLD.numero_factura),
   OLD.local,NEW.local,OLD.fecha,NEW.fecha,antes,despues,motivo);
 RETURN NULL;
END $$;
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='facturas'::regclass AND tgname='compras_registrar_cambio_total') THEN
  CREATE TRIGGER compras_registrar_cambio_total AFTER INSERT OR UPDATE OR DELETE ON facturas
  FOR EACH ROW EXECUTE FUNCTION registrar_cambio_total_compras();
 END IF;
END $$;
`;
