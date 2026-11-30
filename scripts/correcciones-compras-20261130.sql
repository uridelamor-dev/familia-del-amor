-- Ejecutar en una transacción. Las referencias e importes se cotejaron con los originales.
BEGIN;
LOCK TABLE facturas IN SHARE ROW EXCLUSIVE MODE;

DO $$
DECLARE
  factura facturas%ROWTYPE;
  entrega facturas%ROWTYPE;
  buena facturas%ROWTYPE;
  copia facturas%ROWTYPE;
  nueva_id integer;
  autor constant text := 'Dirección · ronda 30/11/2026';
  instante constant text := current_timestamp::text;
  referencias constant jsonb := '["2026-AL-68934","2026-AL-66706"]';
BEGIN
  SELECT * INTO STRICT factura FROM facturas WHERE id=863;
  SELECT * INTO STRICT entrega FROM facturas WHERE id=383;
  SELECT * INTO STRICT buena FROM facturas WHERE id=471;
  SELECT * INTO STRICT copia FROM facturas WHERE id=626;

  IF EXISTS (
    SELECT FROM facturas_recepciones r JOIN facturas f ON
      r.resultado->>'facturaId'=f.id::text OR (NULLIF(r.hash,'') IS NOT NULL AND r.hash=f.file_hash)
    WHERE r.id IN (3147,3025) AND f.id IN (383,471,626,863)
  ) THEN RAISE EXCEPTION 'Alguna compra está protegida'; END IF;

  IF (factura.tipo,factura.numero_factura,factura.fecha,factura.nif,factura.base_imponible,factura.total)
       IS DISTINCT FROM ('factura','FA-25145','2026-10-31','B17242041',642.55,706.81)
    OR (entrega.tipo,entrega.numero_factura,entrega.fecha,entrega.nif,entrega.total,entrega.conciliado_con)
       IS DISTINCT FROM ('albaran','2026-AL-68934','2026-10-23','B17242041',306.52,'863')
    OR (entrega.empresa,entrega.local) IS DISTINCT FROM (factura.empresa,factura.local)
    OR factura.local IS DISTINCT FROM 'La Tapeta - Lloret'
    OR NOT EXISTS (SELECT FROM facturas WHERE id=863 AND drive_url LIKE '%/1eRzz3Y9w6a51BKIGFSTnF9TALLHH9zBw/%')
  THEN RAISE EXCEPTION 'La factura de Salma o su vínculo han cambiado'; END IF;

  IF (buena.tipo,buena.numero_factura,buena.fecha,buena.nif,buena.total,buena.local)
       IS DISTINCT FROM ('albaran','M26/049441','2026-11-03','B17097593',40.83,'La Tapeta - Lloret')
    OR (copia.tipo,copia.numero_factura,copia.fecha,copia.nif,copia.total,copia.local)
       IS DISTINCT FROM ('albaran','M26/049441','2026-11-03','B17097593',0,'La Tapeta - Lloret')
    OR copia.empresa IS DISTINCT FROM buena.empresa
    OR copia.conciliado_con IS NOT NULL OR COALESCE(copia.pagado,0)<>0
    OR buena.conciliado_con IS NOT NULL OR COALESCE(buena.dup_estado,'') IN ('duda','duplicado')
    OR NOT EXISTS (SELECT FROM facturas WHERE id=471 AND drive_url LIKE '%/1m7rx_ln0LyC5E4fYd40Ch8QA67j7ON2o/%')
    OR NOT EXISTS (SELECT FROM facturas WHERE id=626 AND drive_url LIKE '%/1QaA6IgMdqz4JY9gO2rIWmEke0K3cBFUy/%')
    OR EXISTS (SELECT FROM banco_conciliaciones WHERE factura_id=626)
  THEN RAISE EXCEPTION 'Las compras de Amat han cambiado desde el cotejo'; END IF;

  IF EXISTS (SELECT FROM facturas WHERE id NOT IN (471,626) AND tipo='albaran' AND
      nif='B17097593' AND numero_factura='M26/049441' AND local=buena.local AND
      COALESCE(dup_estado,'') NOT IN ('duda','duplicado'))
  THEN RAISE EXCEPTION 'Hay otra copia de Amat para cotejar'; END IF;

  IF (SELECT count(*) FROM facturas WHERE local=factura.local AND numero_factura='2026-AL-66706')>1
  THEN RAISE EXCEPTION 'La referencia de Salma aparece más de una vez'; END IF;
  SELECT id INTO nueva_id FROM facturas
    WHERE local=factura.local AND numero_factura='2026-AL-66706' AND nif=factura.nif
    LIMIT 1;
  IF nueva_id IS NULL THEN
    IF factura.conciliado_con IS DISTINCT FROM '[383]' OR
      EXISTS (SELECT FROM facturas WHERE conciliado_con='863' AND id<>383) OR
      EXISTS (SELECT FROM facturas WHERE local=factura.local AND numero_factura='2026-AL-66706')
    THEN RAISE EXCEPTION 'El vínculo o la referencia de Salma requiere un nuevo cotejo'; END IF;

    -- El albarán se acredita por la factura. No asignar el mismo ID de archivo a dos compras.
    INSERT INTO facturas(local,empresa,proveedor,nif,tipo,fecha,numero_factura,concepto,
      base_imponible,porcentaje_iva,cuota_iva,total,canal,conciliado_con,pagado)
    VALUES(factura.local,factura.empresa,factura.proveedor,factura.nif,'albaran','2026-10-09',
      '2026-AL-66706','Entrega acreditada en la factura FA-25145 · compra #863 · PDF: '||factura.drive_url,
      363.90,10,36.39,400.29,'Manual','863',0)
    RETURNING id INTO nueva_id;
    INSERT INTO factura_lineas(factura_id,orden,descripcion,cantidad,unidad,precio_unitario,importe,bultos,creado_en)
    VALUES
      (nueva_id,0,'12852 Calamar andalusa (xipiro enfarinat) C/4x1Kg (IBER)',24,'B',14.50,348.00,6,instante),
      (nueva_id,1,'7150 Mandonguilles mixtes all/juliv. (+30g/u) C/3Kg (GIC)',3,'Kg',5.30,15.90,1,instante);
    UPDATE facturas SET conciliado_con=jsonb_build_array(383,nueva_id)::text,
      referencias_albaranes=referencias,conciliado_por=autor,conciliado_en=instante WHERE id=863;
    INSERT INTO fic_auditoria(entidad,entidad_id,accion,local,autor,detalle,creado_en)
    VALUES ('facturas',863,'conciliada',factura.local,autor,
      jsonb_build_object('antes',factura.conciliado_con,'albaranes',jsonb_build_array(383,nueva_id),
        'original',factura.drive_url,'total',factura.total)::text,instante);
  ELSIF factura.conciliado_con::jsonb IS DISTINCT FROM jsonb_build_array(383,nueva_id) OR
    NOT EXISTS (SELECT FROM facturas WHERE id=nueva_id AND conciliado_con='863' AND fecha='2026-10-09'
      AND tipo='albaran' AND base_imponible=363.90 AND cuota_iva=36.39 AND total=400.29) OR
    (SELECT count(*) FROM facturas WHERE conciliado_con='863')<>2
  THEN RAISE EXCEPTION 'Ya hay un albarán Salma distinto del esperado'; END IF;

  IF copia.dup_estado='duda' AND copia.dup_de=471 AND copia.dup_resuelto_en IS NOT NULL THEN
    NULL;
  ELSIF copia.dup_de IS NOT NULL OR copia.dup_resuelto_en IS NOT NULL OR COALESCE(copia.dup_estado,'')<>'' THEN
    RAISE EXCEPTION 'La compra de Amat ya tiene una decisión de duplicado distinta';
  ELSE
    UPDATE facturas SET dup_estado='duda',dup_de=471,dup_motivos='["Mismo albarán M26/049441 y código A0002118490; copia sin valorar"]',
      dup_resuelto_por=autor,dup_resuelto_en=instante WHERE id=626;
    INSERT INTO fic_auditoria(entidad,entidad_id,accion,local,autor,detalle,creado_en)
    VALUES ('facturas',626,'duplicada',copia.local,autor,
      jsonb_build_object('conservada',471,'original',copia.drive_url,'copia_valorada',buena.drive_url)::text,instante);
  END IF;
  RAISE NOTICE 'Albarán de Salma #% vinculado a #863; copia de Amat #626 excluida', nueva_id;
END $$;
COMMIT;
