export const CAMBIOS_TOTAL_SCHEMA = `
CREATE TABLE IF NOT EXISTS compras_cambios_total (
 id BIGSERIAL PRIMARY KEY,
 fecha TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 documento_id INTEGER NOT NULL,
 proveedor TEXT, numero TEXT, local_antes TEXT, local_despues TEXT,
 fecha_compra_antes TEXT, fecha_compra_despues TEXT, importe_antes NUMERIC, importe_despues NUMERIC,
 motivo TEXT NOT NULL
);
ALTER TABLE compras_cambios_total ADD COLUMN IF NOT EXISTS grupo TEXT;
CREATE INDEX IF NOT EXISTS compras_cambios_total_recientes ON compras_cambios_total(fecha DESC,id DESC);
CREATE OR REPLACE FUNCTION registrar_cambio_total_compras() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
 antes NUMERIC;
 despues NUMERIC;
 motivo TEXT;
BEGIN
 IF TG_OP <> 'INSERT' AND COALESCE(OLD.tipo,'factura') <> 'albaran'
    AND (OLD.tipo IS DISTINCT FROM 'otro' OR OLD.total IS NOT NULL)
    AND OLD.factura_mensual_id IS NULL AND COALESCE(OLD.dup_estado,'') NOT IN ('duda','duplicado') THEN antes := COALESCE(OLD.total,0); END IF;
 IF TG_OP <> 'DELETE' AND COALESCE(NEW.tipo,'factura') <> 'albaran'
    AND (NEW.tipo IS DISTINCT FROM 'otro' OR NEW.total IS NOT NULL)
    AND NEW.factura_mensual_id IS NULL AND COALESCE(NEW.dup_estado,'') NOT IN ('duda','duplicado') THEN despues := COALESCE(NEW.total,0); END IF;
 IF antes IS NULL AND despues IS NULL THEN RETURN NULL; END IF;
 IF TG_OP='UPDATE' AND antes IS NOT DISTINCT FROM despues AND
    ROW(OLD.fecha,OLD.local,OLD.empresa) IS NOT DISTINCT FROM ROW(NEW.fecha,NEW.local,NEW.empresa) THEN RETURN NULL; END IF;
 motivo := CASE
  WHEN TG_OP='INSERT' THEN 'Compra registrada'
  WHEN TG_OP='DELETE' THEN 'Documento retirado'
  WHEN despues IS NULL AND NEW.dup_estado IN ('duda','duplicado') THEN 'Documento apartado como posible duplicado o duplicado'
  WHEN despues IS NULL AND NEW.factura_mensual_id IS NOT NULL THEN 'Ticket incluido en factura mensual #' || NEW.factura_mensual_id
  WHEN antes IS NULL AND OLD.factura_mensual_id IS NOT NULL THEN 'Ticket desvinculado de factura mensual #' || OLD.factura_mensual_id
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

// Cotejo del registro de altas del 3 y 4/12 con los dos criterios de cómputo.
// Solo se carga en bases que conservan las nueve fichas verificadas.
export const CAMBIOS_TOTAL_20261204 = `
WITH esperado(id,tipo,importe,motivo) AS (VALUES
 (264,'otro',124.78::numeric,'Tipo «Otro»: el criterio anterior lo incluía'),
 (326,'otro',NULL,'Tipo «Otro» sin importe: solo afectaba al número de documentos'),
 (350,'otro',NULL,'Tipo «Otro» sin importe: solo afectaba al número de documentos'),
 (373,'otro',177.00,'Tipo «Otro»: el criterio anterior lo incluía'),
 (411,'otro',NULL,'Tipo «Otro» sin importe: solo afectaba al número de documentos'),
 (566,'otro',453.02,'Tipo «Otro»: el criterio anterior lo incluía'),
 (1151,'otro',374.68,'Tipo «Otro»: el criterio anterior lo incluía'),
 (1156,'factura',-72.60,'Abono DDI registrado después del corte del 3/12'),
 (1159,'factura',0.94,'Factura Agrària registrada el 4/12')
), cotejo AS (
 SELECT f.id,f.local,f.fecha,f.proveedor,f.numero_factura,e.tipo,e.importe,e.motivo,f.creado_en
 FROM esperado e JOIN facturas f ON f.id=e.id AND f.tipo=e.tipo AND f.total IS NOT DISTINCT FROM e.importe
), marca AS (
 INSERT INTO config(key,value)
 SELECT 'compras_cotejo_20261204','683 / 229290.76 → 678 / 228089.62'
 WHERE (SELECT COUNT(*) FROM cotejo)=9
 ON CONFLICT (key) DO NOTHING RETURNING key
)
INSERT INTO compras_cambios_total(fecha,documento_id,proveedor,numero,local_antes,local_despues,
 fecha_compra_antes,fecha_compra_despues,importe_antes,importe_despues,motivo,grupo)
SELECT CASE WHEN tipo='otro' THEN TIMESTAMPTZ '2026-12-04 00:00:00+01' ELSE creado_en::timestamptz END,
 id,proveedor,numero_factura,
 CASE WHEN tipo='otro' THEN local END,CASE WHEN tipo='factura' THEN local END,
 CASE WHEN tipo='otro' THEN fecha END,CASE WHEN tipo='factura' THEN fecha END,
 CASE WHEN tipo='otro' THEN COALESCE(importe,0) END,CASE WHEN tipo='factura' THEN importe END,
 motivo,'cotejo-2026-12-04'
FROM cotejo CROSS JOIN marca ORDER BY id;
`;

// Corrección del criterio. Se conserva el cotejo anterior como registro histórico.
export const REINCLUIR_OTROS_20261204 = `
WITH gastos AS (
 SELECT f.id,f.proveedor,f.numero_factura,f.local,f.fecha,f.total
 FROM facturas f
 JOIN compras_cambios_total h ON h.documento_id=f.id AND h.grupo='cotejo-2026-12-04'
 WHERE f.id IN (264,373,566,1151) AND f.tipo='otro'
   AND f.total=h.importe_antes AND COALESCE(f.dup_estado,'') NOT IN ('duda','duplicado')
), marca AS (
 INSERT INTO config(key,value) SELECT 'compras_gastos_otro_reincluidos_20261204','1129.48'
 WHERE (SELECT COUNT(*) FROM gastos)=4
 ON CONFLICT(key) DO NOTHING RETURNING key
)
INSERT INTO compras_cambios_total(documento_id,proveedor,numero,local_despues,fecha_compra_despues,importe_despues,motivo)
SELECT id,proveedor,numero_factura,local,fecha,total,'Gasto recuperado: los documentos «Otro» con importe vuelven a contar'
FROM gastos CROSS JOIN marca ORDER BY id;
`;
