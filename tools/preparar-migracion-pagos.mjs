import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const argumentos=process.argv.slice(2);
const revertir=argumentos[0]==='--revertir';
const archivo=argumentos[revertir?1:0];
if(!archivo) throw new Error('Indica el JSON de la simulación aprobada.');
const {cambios,dudas}=JSON.parse(await readFile(archivo,'utf8'));
const campos=['pagado','fecha_pago','pago_origen','pago_automatico','vencimiento','vencimiento_origen'];
const pago=f=>Object.fromEntries(campos.map(k=>[k,f[k]??null]));
const entradas=new Map();
for(const r of [...cambios,...dudas]){
  if(!Number.isSafeInteger(r.id)||r.id<=0||r.duplicado==='duda') throw new Error('Hay un documento fuera del alcance aprobado.');
  const identidad={proveedor:r.proveedor_panel,fecha:r.fecha,total:r.euros,empresa:r.empresa_panel,
    local:r.local,tipo:r.tipo_panel,numero_factura:r.documento,periodo_facturado:r.periodo_panel,conciliado_con:r.vinculo_panel};
  if(Object.values(identidad).some(v=>v===undefined)) throw new Error('Faltan campos de la copia de la compra.');
  const fila={id:r.id,identidad,antes:{...pago(r.anterior),pago_revision:null},despues:{...pago(r.posterior),pago_revision:r.duda??null}};
  if(entradas.has(r.id)&&JSON.stringify(fila)!==JSON.stringify(entradas.get(r.id))) throw new Error('El lote contiene dos decisiones para la misma compra.');
  entradas.set(r.id,fila);
}
const lote=[...entradas.values()].sort((a,b)=>a.id-b.id);
if(!lote.length) throw new Error('El lote está vacío.');
const datos=JSON.stringify(lote);
const huella=createHash('sha256').update(datos).digest('hex');
const contenido=revertir?JSON.stringify(lote.map(f=>({...f,antes:f.despues,despues:f.antes}))):datos;
const envoltura='f1_'+huella.slice(0,20);
if(contenido.includes('$'+envoltura+'$')||contenido.includes('$fase_pagos$')) throw new Error('El lote contiene un delimitador reservado.');
const original='fase1_pagos_'+huella;
const clave=original+(revertir?'_reversion':'');
const identidad='proveedor text,fecha text,total numeric,empresa text,local text,tipo text,numero_factura text,periodo_facturado text,conciliado_con text';
const clavesIdentidad=identidad.split(',').map(c=>c.split(' ')[0]);
const columnas=[...campos,'pago_revision'];
const formato = 'pagado integer,fecha_pago text,pago_origen text,pago_automatico integer,vencimiento text,vencimiento_origen text,pago_revision text';
const forma=(pref,cols=columnas)=>'ROW('+cols.map(k=>pref+'.'+k).join(',')+')';

process.stdout.write(`DO $fase_pagos$
DECLARE
  clave CONSTANT text := '${clave}';
  copia jsonb;
  cambiadas integer;
BEGIN
  PERFORM set_config('lock_timeout','5s',true);
  LOCK TABLE facturas, banco_conciliaciones IN SHARE ROW EXCLUSIVE MODE;
  IF EXISTS(SELECT FROM config c WHERE c.key=clave) THEN
    RAISE EXCEPTION 'En el registro de auditoría ya consta este lote.';
  END IF;
  ${revertir?`IF NOT EXISTS(SELECT FROM config c WHERE c.key='${original}') THEN
    RAISE EXCEPTION 'La auditoría del lote que se quiere revertir no existe.';
  END IF;`:''}
  CREATE TEMP TABLE fase1_lote ON COMMIT DROP AS
    SELECT * FROM jsonb_to_recordset($${envoltura}$${contenido}$${envoltura}$::jsonb)
    AS l(id integer,identidad jsonb,antes jsonb,despues jsonb);
  IF EXISTS (
    SELECT FROM fase1_lote l LEFT JOIN facturas f USING(id)
    CROSS JOIN LATERAL jsonb_to_record(l.antes) b(${formato})
    CROSS JOIN LATERAL jsonb_to_record(l.identidad) i(${identidad})
    WHERE f.id IS NULL OR ${forma('f',clavesIdentidad)} IS DISTINCT FROM ${forma('i',clavesIdentidad)}
      OR ${forma('f')} IS DISTINCT FROM ${forma('b')}
      OR f.pago_medio IS NOT NULL OR f.pago_justificante IS NOT NULL OR f.pago_registrado_por IS NOT NULL
      OR f.dup_estado='duda' OR EXISTS(SELECT FROM banco_conciliaciones x WHERE x.factura_id=f.id)
      OR EXISTS(SELECT FROM facturas_recepciones r WHERE r.id IN(3147,3025) AND
        (r.resultado->>'facturaId'=f.id::text OR (NULLIF(r.hash,'') IS NOT NULL AND r.hash=f.file_hash)))
  ) THEN RAISE EXCEPTION 'Los datos han cambiado desde la simulación. No se aplicó ningún cambio.'; END IF;

  SELECT jsonb_object_agg(f.id,md5((to_jsonb(f)-ARRAY[${columnas.map(k=>"'"+k+"'").join(',')}])::text))
    INTO copia FROM facturas f JOIN fase1_lote l USING(id);

  UPDATE facturas f SET ${columnas.map(k=>k+'=n.'+k).join(',')}
    FROM fase1_lote l CROSS JOIN LATERAL jsonb_to_record(l.despues) n(${formato})
    WHERE f.id=l.id AND ${forma('f')} IS DISTINCT FROM ${forma('n')};
  GET DIAGNOSTICS cambiadas=ROW_COUNT;
  IF cambiadas<>${lote.length} OR EXISTS (
    SELECT FROM fase1_lote l JOIN facturas f USING(id)
    CROSS JOIN LATERAL jsonb_to_record(l.despues) n(${formato})
    WHERE ${forma('f')} IS DISTINCT FROM ${forma('n')}
      OR md5((to_jsonb(f)-ARRAY[${columnas.map(k=>"'"+k+"'").join(',')}])::text)<>copia->>l.id::text
  ) THEN RAISE EXCEPTION 'El resultado no coincide con el lote aprobado. Cambios revertidos.'; END IF;

  INSERT INTO config(key,value) VALUES(clave,jsonb_build_object('fecha',now(),'documentos',cambiadas,
    'antes_y_despues',(SELECT jsonb_agg(to_jsonb(l) ORDER BY id) FROM fase1_lote l),'integridad',copia)::text);
END;
$fase_pagos$;
`);
