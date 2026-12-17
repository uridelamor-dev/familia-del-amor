export async function resolverDuplicado(q,{id,accion,autor,locales=[],puedeAcceder=f=>!locales.length||locales.includes(f.local)}) {
 if(!['duplicada','distinta','conservar_nueva','conservar_unica'].includes(accion))throw Error('Elige qué factura conservar o indica que las dos son válidas.');
 const primera=(await q('SELECT id,dup_de FROM facturas WHERE id=$1',[id])).rows[0];
 if(!primera)throw Error('Factura no encontrada.');
 const filas=(await q('SELECT * FROM facturas WHERE id=ANY($1::int[]) ORDER BY id FOR UPDATE',[[Number(id),primera.dup_de].filter(Boolean)])).rows;
 const f=filas.find(x=>Number(x.id)===Number(id)),original=filas.find(x=>Number(x.id)===Number(f?.dup_de));
 if(!f||f.dup_estado!=='duda'||f.dup_resuelto_en)throw Error('Esta coincidencia ya está resuelta. Actualiza la lista.');
 if(f.dup_de!==primera.dup_de)throw Error('La coincidencia ha cambiado. Vuelve a revisarla.');
 if(!puedeAcceder(f))throw Error('Sin acceso a este local.');
 if(original&&!puedeAcceder(original))throw Error('No tienes acceso a la factura anterior. Debe revisarla un usuario con acceso a ambos locales.');
 if(accion==='conservar_unica'&&original)throw Error('La factura anterior existe. Actualiza la lista y compara ambas.');
 if(!['distinta','conservar_unica'].includes(accion)&&(!original||original.dup_estado==='duda'))throw Error('La factura anterior no está disponible para elegir cuál conservar.');
 const fecha=new Date().toISOString();
 // Las descartadas conservan original e historial y siguen excluidas de los totales
 // mediante el estado de revisión existente. resuelto_en las retira de la bandeja.
 const descartada=accion==='duplicada'?f:accion==='conservar_nueva'?original:null;
 // La que se aparta no puede llevarse por delante lo que ya está enlazado a ella: un cargo del
 // banco conciliado o albaranes vinculados quedarían colgando de un documento excluido, y los
 // albaranes volverían a contar como «sin facturar» (auditoría de contabilidad, M2). Primero se
 // deshace el enlace (o se elige conservar la otra); igual que hace «foto y PDF».
 if(descartada){
  const banco=(await q('SELECT count(*)::int AS n FROM banco_conciliaciones WHERE factura_id=$1',[descartada.id])).rows[0].n;
  const albaranes=(await q("SELECT count(*)::int AS n FROM facturas WHERE conciliado_con=$1::text AND id<>$2",[String(descartada.id),descartada.id])).rows[0].n;
  if(banco||albaranes){
   const que=[banco?'está conciliada con un cargo del banco':'',albaranes?`tiene ${albaranes} albarán${albaranes===1?'':'es'} enlazado${albaranes===1?'':'s'}`:''].filter(Boolean).join(' y ');
   throw Object.assign(Error(`No se ha cambiado nada: la factura que se apartaría (#${descartada.id}) ${que}. Conserva esa o deshaz antes el enlace.`),{status:409});
  }
 }
 if(descartada)await q("UPDATE facturas SET dup_estado='duda',dup_resuelto_por=$1,dup_resuelto_en=$2,sheet_synced=0 WHERE id=$3",[autor,fecha,descartada.id]);
 if(accion!=='duplicada')await q("UPDATE facturas SET dup_estado='distinta',dup_resuelto_por=$1,dup_resuelto_en=$2,sheet_synced=0 WHERE id=$3",[autor,fecha,f.id]);
 await q('INSERT INTO config(key,value) VALUES ($1,$2)',['duplicado_decision_'+f.id+'_'+Date.now(),JSON.stringify({autor,fecha,accion,antes:filas})]);
 await q("INSERT INTO config(key,value) VALUES ('facturas_anuales_reintentar',$1) ON CONFLICT(key) DO UPDATE SET value=excluded.value",[fecha]);
 return {mensaje:accion==='conservar_unica'?'Se conserva esta factura y se retira el aviso sin factura anterior.':accion==='distinta'?'Las dos facturas se conservan y cuentan en los totales.':accion==='conservar_nueva'?'Se conserva la nueva factura. La anterior queda excluida de los totales.':'Se conserva la factura anterior. La nueva queda excluida de los totales.',afectadas:filas};
}
