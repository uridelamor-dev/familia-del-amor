const guiasIniciales = {
  "inicio": {
    "titulo": "Cómo empezar",
    "texto": "Esta guía es para quien lleve el panel: Silvia, Laura, Nerea o Uriel. Explica qué pulsar en cada departamento y qué no tocar nunca.\n\nOrden recomendado cada semana:\n1. Nóminas (una vez al mes, cuando llegan): comprobar que se han leído bien.\n2. Compras: revisar las facturas y albaranes nuevos.\n3. Proveedores y Productos: completar lo que Compras haya marcado como nuevo.\n4. Bancos: subir los extractos y conciliar. Va al final porque necesita las facturas y nóminas ya cargadas.\nReglas de oro (0 riesgo):\n- Si dudas, no confirmes. Un movimiento sin conciliar no hace daño; uno mal conciliado sí.\n- Confirma solo cuando importe, fecha y proveedor coinciden a la vez.\n- Nunca escribas en una factura un nombre de proveedor que no aparezca impreso en el original.\n- No cambies fechas ni formas de pago de facturas sin que Uriel lo pida.\n- Los movimientos entre empresas distintas (por ejemplo, de Uriel a la SLU) no son traspasos internos: déjalos para Uriel.\n- Las facturas #3147 y #3025 no se tocan."
  },
  "bancos": {
    "titulo": "Bancos",
    "texto": "En Bancos se dice qué es cada movimiento del extracto. Se trabaja por grupos: casi todo se resuelve con un botón por grupo.\n\nAntes de empezar:\n1. Mira Estado de conciliación: una fila por cuenta y una columna por mes. En rojo, lo pendiente.\n2. Elige Empresa o titular fiscal, Cuenta y Mes.\n3. En Cobertura del mes, comprueba que no ponga «Falta extracto». Si falta, súbelo con Subir extracto.\nGrupos que se pueden cerrar sin riesgo:\nGrupos que necesitan una decisión de Uriel: Entre empresas del grupo, Ingresos de efectivo (de qué local es), Seguridad Social y AEAT, Nóminas (se cotejan en el módulo Nóminas), Transferencias por identificar y Resto por revisar.\n\nPara conciliar un pago con su factura:\n1. Pulsa Buscar factura.\n2. Si hay propuesta, comprueba proveedor, importe y que la factura sea anterior al pago. Entonces confirma.\n3. Si no sale nada, déjalo. No uses «Ninguna factura corresponde» salvo que estés seguro.\nNo tocar nunca: los movimientos entre empresas distintas, como 2210↔6208 o 0150↔2210."
  },
  "facturas": {
    "titulo": "Compras",
    "texto": "Cada documento que llega por correo o WhatsApp se revisa una vez contra el original, en Compras → Facturas → Pendientes de revisión.\n1. Pulsa Revisar datos. A la izquierda está el original y a la derecha lo que ha leído el sistema.\n2. Compara, en este orden: \n   - Emisor y NIF del membrete del proveedor, nunca el del cliente. Nuestros NIF (B70799135, 46533801V…) no pueden ser del proveedor. Si el proveedor ya existe, usa Elegir proveedor.\n   - Número y fecha tal como están impresos.\n   - Local: el de la dirección de entrega o «Pedido por». La Cooperativa es Blanes.\n   - Base, IVA y total: el cuadro del pie (a veces en la última página).\n   - Líneas: cantidad, unidad (kg o unidades) y precio. Si el proveedor factura por peso, la cantidad son los kilos.\n3. Marca He comprobado los datos con el original y, si queda algún aviso ya comprobado, Si persiste algún aviso….\n4. Pulsa Confirmar y registrar.\nCuándo NO confirmar:\n- Si no se lee el NIF o el total: Dejar provisional y solicitar NIF o pedir otra foto.\n- Si el PDF trae dos facturas: hay que separarlas.\n- Si es un duplicado: Otras resoluciones → Duplicado de una compra.\n- Si es una carta de pago sin IVA: consulta a Uriel.\n- Si dudas del local: pregunta antes."
  },
  "proveedores": {
    "titulo": "Proveedores",
    "texto": "Cada proveedor necesita una categoría. En Avisos · proveedores sin categoría → Revisar aparece la lista.\n1. Pulsa Asignar categoría.\n2. Elige por lo que el proveedor nos vende. Si no lo sabes, mira una de sus facturas.\n3. Pulsa Guardar.\nFormas de pago (mandan sobre lo que imprime la factura):\nSi un proveedor sale dos veces con el nombre escrito distinto, selecciona ambos y pulsa Unir. Antes, comprueba que tienen el mismo NIF."
  },
  "productos": {
    "titulo": "Productos",
    "texto": "En Productos → Unificar productos se dice cuándo dos nombres son el mismo producto. Empieza por arriba, que es donde se mueve más dinero.\nCuidado: no aceptes una propuesta si cambia el formato (botella frente a barril) o la variante (Voll, Free, Tostada)."
  },
  "nominas": {
    "titulo": "Nóminas (solo con acceso a Nóminas)",
    "texto": "Cada mes la gestoría manda los PDF. El panel los lee, comprueba que cuadran con el resumen y busca en el banco el pago de cada trabajador.\n\nCómo llegan: reenviados a [facturas@la-tapeta.com](mailto:facturas@la-tapeta.com), subidos en Subir documentos o enviados al grupo de WhatsApp «NOMINES». Si alguno se sube dos veces, el panel lo detecta.\n1. Elige Mes y mira las cuatro tarjetas de empresa. Lo correcto es «Cuadran los documentos».\n2. Si pone «Faltan documentos» o «Descuadre», abre Qué falta para cerrar y haz lo que diga cada línea.\n3. El líquido se paga siempre por transferencia: \n   - Remesa «PAG NOMINAS» → Subir remesa con el detalle del banco.\n   - Pagos sueltos («NOMINA SETEMBRE…», «A COMPTE NOMINA…») → se cotejan desde Bancos, en el grupo Nóminas.\n4. Cuando la columna Diferencia esté a 0, pulsa Cerrar mes."
  }
};

export const GUIAS_SCHEMA = `
CREATE TABLE IF NOT EXISTS panel_guias_versiones (
  guia TEXT NOT NULL, version INTEGER NOT NULL, texto TEXT NOT NULL,
  autor TEXT NOT NULL, editada_en TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (guia,version)
);
`;

export function registrarGuias(app,{auth,db,transaccion,puedeLeer}) {
  const permisos=async req=>Object.keys(guiasIniciales).filter(k=>k==='inicio'||puedeLeer(req.user,k));
  const responder=fn=>async(req,res,next)=>{
    try{await fn(req,res);}catch(e){next(e);}
  };
  app.get('/api/guias',auth,responder(async(req,res)=>{
    const ids=await permisos(req);
    const versiones=await db.all(`SELECT DISTINCT ON (guia) guia,version,texto,autor,editada_en
      FROM panel_guias_versiones WHERE guia=ANY(?::text[]) ORDER BY guia,version DESC`,[ids]);
    const porGuia=new Map(versiones.map(v=>[v.guia,v]));
    res.setHeader('Cache-Control','no-store');
    res.json({ok:true,data:ids.map(id=>({id,version:0,...guiasIniciales[id],...porGuia.get(id)})),editable:req.user.rol==='direccion'});
  }));
  app.get('/api/guias/:id/versiones',auth,responder(async(req,res)=>{
    const {id}=req.params;
    if(req.user.rol!=='direccion'||!(await permisos(req)).includes(id))return res.status(403).json({ok:false,error:'Sin acceso al historial.'});
    const filas=await db.all('SELECT version,texto,autor,editada_en FROM panel_guias_versiones WHERE guia=? ORDER BY version DESC',[id]);
    res.json({ok:true,data:[...filas,{version:0,texto:guiasIniciales[id].texto,autor:'Contenido inicial'}]});
  }));
  app.put('/api/guias/:id',auth,responder(async(req,res)=>{
    const {id}=req.params,{version,texto}=req.body||{};
    if(req.user.rol!=='direccion'||!(await permisos(req)).includes(id))return res.status(403).json({ok:false,error:'Solo Dirección puede editar esta guía.'});
    if(typeof texto!=='string'||!texto.trim()||texto.length>20000||!Number.isSafeInteger(version))return res.status(400).json({ok:false,error:'Texto o versión no válidos.'});
    const guardada=await transaccion(async tx=>{
      await tx.get("SELECT pg_advisory_xact_lock(hashtext(?))",['panel-guia:'+id]);
      const actual=await tx.get('SELECT COALESCE(MAX(version),0)::int AS version FROM panel_guias_versiones WHERE guia=?',[id]);
      if(actual.version!==version)return null;
      return tx.run(`INSERT INTO panel_guias_versiones (guia,version,texto,autor) VALUES (?,?,?,?)
        RETURNING version,texto,autor,editada_en`,[id,version+1,texto,req.user.username||req.user.nombre||'Dirección']);
    });
    if(!guardada)return res.status(409).json({ok:false,error:'La guía cambió desde que la abriste. Vuelve a abrirla.'});
    res.json({ok:true,data:guardada});
  }));
}
