import { marketing } from './guias-assets/marketing.js';

const cap=(id,titulo,pantalla,ruta,pasos,opciones,resultado,nota='',extra={})=>({
  id,titulo,pantalla,...extra,
  texto:['## Ruta',ruta,'## Paso a paso',pasos.map((p,i)=>(i+1)+'. '+p).join('\n'),
    '## Opciones disponibles',opciones.map(p=>'- '+p).join('\n'),'## Cómo comprobar el resultado',resultado,nota].filter(Boolean).join('\n\n')
});
const comun=(id,titulo,texto)=>({id,titulo,pantalla:'',texto});
function guia(id,titulo,capitulos,[dia,semana,mes,direccion,problemas,ejemplo,glosario]) {
  return {id,titulo,capitulos:[
    comun('uso','Cómo utilizar la guía','El índice y el buscador llevan a la tarea. Si un botón no aparece, comprueba los permisos, el local y el estado.\n\n| Acción | Qué significa |\n| --- | --- |\n| **Guardar** | Registra los datos o el borrador según la pantalla. |\n| **Publicar** | Hace visible el contenido o cuadrante publicado. |\n| **Aprobar o confirmar** | Valida la decisión indicada. |\n| **Enviar** | Puede comunicar información a personas reales. |'),
    comun('mapa','Mapa rápido','| Necesito consultar | Capítulo |\n| --- | --- |\n'+capitulos.map(c=>'| '+c.titulo+' | [Abrir](#guias/'+id+'/'+c.id+') |').join('\n')),
    comun('rutina','Rutina y decisiones de Dirección','| Frecuencia | Qué hacer |\n| --- | --- |\n| Cada día | '+dia+' |\n| Cada semana | '+semana+' |\n| Cada mes | '+mes+' |\n\n**Dirección:** '+direccion),
    ...capitulos,
    comun('problemas','Problemas frecuentes',problemas),
    comun('ejemplos','Recorrido completo de ejemplo',ejemplo),
    comun('comprobacion','Lista de comprobación','## Antes\n- Comprueba rol, establecimiento y periodo.\n- Abre la referencia o el documento que justifica la acción.\n\n## Después\n- Verifica el resultado en el apartado y periodo correctos.\n- Si queda pendiente, conserva la referencia y el motivo.'),
    comun('glosario','Glosario y límites',glosario),
  ]};
}
const operacion=guia('operacion','Operación',[
  cap('dashboard','Dashboard','dashboard','Operación → Dashboard',
    ['Elige el establecimiento y el periodo.','Consulta ventas, reservas y estado del TPV si está disponible.','Abre el desglose de la tarjeta si necesitas comprobar su origen.'],
    ['Selector de establecimiento','Indicadores de caja, mesas y ventas según la conexión'],
    'Comprueba que periodo y local coincidan. Distingue la última sincronización de los datos en directo.','NOTA: Si Ágora no responde, un dato vacío no equivale a cero ventas ni cero mesas.'),
  cap('reservas','Reservas','reservas','Operación → Reservas',
    ['Elige establecimiento y día.','Abre la reserva y comprueba hora, personas y estado.','Gestiona únicamente la reserva identificada.'],
    ['Vista del día e historial','Alta y acciones según estado y rol'],'Vuelve al día de la reserva y comprueba su hora y estado.'),
  cap('comunicados','Comunicados','comunicados','Operación → Comunicados',
    ['Revisa el establecimiento destinatario.','Escribe el aviso y elige hasta cuándo debe mostrarse cuando el formulario lo permita.','Usa la acción de la pantalla cuando el texto y su alcance estén revisados.'],
    ['Comunicados activos','Texto, ámbito y vigencia'],'Comprueba el aviso publicado, su vigencia y los establecimientos incluidos.')
],['Revisa las reservas del día y la actividad del local.','Contrasta la actividad y revisa los comunicados activos.','Revisa el periodo completo con el establecimiento correcto.','Decide los comunicados que afectan al grupo.','1. Revisa local, día y filtros.\n2. Si el TPV no responde, mira la última sincronización.\n3. Si falta una reserva, busca también en el historial.','1. Abre Reservas y elige local y día.\n2. Comprueba los comensales y el estado.\n3. Tras el servicio, contrasta la actividad en Dashboard.','**TPV:** sistema de caja. **Estado:** fase de una reserva. Los datos dependen de la conexión del local y del alcance del rol.']);

const nominas=cap('nominas','Nóminas','nominas','RR. HH. → Nóminas → Mes',
  ['Elige Mes y Empresa y revisa las cuatro tarjetas.','Consulta **Qué falta para cerrar**. Sube el resumen y los recibos PDF en **Subir documentos** si faltan.','Para remesas «PAG NOMINAS», contrasta el desglose del banco. Los pagos sueltos se cotejan en Bancos, en el grupo Nóminas, si tienes permiso.','Comprueba coste, líquido, pagado y diferencia por local. Dirección puede abrir el recibo individual y decidir el cierre.'],
  ['Archivar para revisión','Reenvío a [facturas@la-tapeta.com](mailto:facturas@la-tapeta.com) y PDF en «NOMINES» cuando el canal está configurado','Detección de duplicados y bloqueo de cierre si falta evidencia'],
  'Debe quedar «Cuadran los documentos» y la diferencia a cero para plantear el cierre. Cuadrar documentos y cuadrar pagos son pasos distintos.',
  'NOTA: Contabilidad ve el cuadre por empresa y local. Los recibos y datos individuales se reservan al acceso de Dirección.',{legado:'nominas'});

const rrhh=guia('rrhh','RR. HH.',[
  cap('equipo','Equipo y fichas','rrhh','RR. HH. → Equipo → Seguimiento',['Elige local y filtra Activos o Bajas.','Selecciona a la persona para abrir su ficha.','Revisa Datos, Laboral o Documentos según la tarea y tu acceso.'],['Ficha, documentación y seguimiento','Búsqueda y estado de la persona'],'Reabre la ficha y confirma el local y el cambio en la pestaña correspondiente.'),
  cap('documentos','Documentos del trabajador','rrhh/documentos','RR. HH. → Equipo → ficha → Documentos',['Abre la ficha del trabajador correcto.','Selecciona Documentos y revisa los existentes.','Si tienes permiso para cargar un documento, verifica su tipo y que pertenece a esa persona.'],['Consulta y subida según permisos','El recibo de nómina se consulta desde Nóminas'],'Comprueba que el documento aparece en la ficha seleccionada.'),
  cap('altas-bajas','Altas y bajas','rrhh','RR. HH. → Equipo',['Busca a la persona antes de empezar.','Para una incorporación, abre el alta y revisa identidad, local y datos laborales.','Para una salida, Dirección usa **Dar de baja** en Situación laboral y comprueba la fecha.'],['Alta y confirmaciones de incorporación','Baja laboral y filtro Bajas'],'La incorporación aparece en Activos cuando corresponda. La baja se consulta desde Bajas y conserva el histórico.','NOTA: Eliminar una cuenta es otra operación.'),
  cap('horarios','Horarios y cuadrantes','horarios','RR. HH. → Horarios',['Elige el establecimiento y la semana.','Revisa asignaciones y ausencias antes de editar el cuadrante.','Comprueba los cambios antes de publicar el cuadrante.'],['Selección de semana y local','Edición del cuadrante y consulta de horas'],'Vuelve a la semana editada y comprueba persona, día, horario y estado de publicación.'),
  cap('fichajes','Fichajes','fichajes','RR. HH. → Fichajes',['Elige un establecimiento concreto y el periodo.','Cuando se implante, contrasta entradas y salidas con el cuadrante.','Revisa las incidencias antes de cualquier corrección o cierre.'],['Consulta por persona y periodo','Acciones de revisión según acceso'],'Las horas y las incidencias deben corresponder al mismo periodo y local.','NOTA: Fichajes todavía no se usa como proceso operativo. Esta guía describe la pantalla disponible.'),
  cap('contratacion','Contratación','contratacion','RR. HH. → Contratación',['Consulta Candidaturas o Vacantes.','Filtra por estado y abre la candidatura o vacante.','Comprueba identidad y local antes de gestionar el estado.'],['Candidaturas y sus estados','Crear y activar o desactivar vacantes si el rol lo permite','Contratar desde una candidatura'],'Comprueba el estado de la candidatura y, si se completó el alta, que existe su ficha.'),
  cap('pulso','Pulso del equipo','rrhh','RR. HH. → Equipo. La vista de Pulso está pendiente de publicar.',['Cuando se publique, elige mes y ámbito.','Lee los resultados agregados.','Consulta la participación por separado.'],['Resultados del mes','Detalle de participación independiente de las respuestas'],'Comprueba mes y muestra antes de interpretar el resumen.','NOTA: No se vinculan las respuestas a la participación individual.',{permiso:'pulso'}),
  cap('preguntas','Preguntas del mes','rrhh','RR. HH. → Equipo. La vista de Preguntas está pendiente de publicar.',['Cuando se publique, selecciona y carga el mes.','Revisa las preguntas, añade o reordena las necesarias.','Guarda y vuelve a cargar el mismo mes.'],['Añadir, quitar y reordenar','Guardar preguntas del mes'],'Comprueba que el contenido y el orden se han guardado para el mes previsto.','',{permiso:'preguntas'}),
  nominas,
  cap('usuarios-permisos','Usuarios y permisos','rrhh','RR. HH. → Equipo. La administración de accesos está en Sistema → Usuarios y corresponde a Dirección.',
   ['Consulta en Equipo si es la misma persona y cuál es su estado laboral.','Si hay dos registros de la misma persona, coteja ficha e histórico antes de solicitar una unión.','Si la persona se marcha, registra la baja laboral en Equipo y coordina con Dirección el acceso de la cuenta.'],
   ['Dirección: gestión del panel y de permisos','RR. HH.: personas, horarios y módulos asignados','Contabilidad: módulos contables y acceso específico a Nóminas','Marketing: campañas y demás módulos asignados','Encargado y trabajador: acceso según rol y establecimiento'],
   'Comprueba en Equipo el estado laboral. Dirección puede comprobar el rol y los accesos en [Sistema → Usuarios](#guias/sistema/usuarios).','NOTA: Una unión es para registros de la misma persona. La baja conserva el historial.')
],['Revisa altas, ausencias y cambios del cuadrante.','Contrasta el cuadrante y los documentos que falten.','Coteja Nóminas si tienes acceso. Preguntas y Pulso están pendientes de publicar.','Autoriza incorporaciones, responsabilidades, acceso y cierres.','1. Comprueba establecimiento y filtro Activos/Bajas.\n2. Si no aparece una pestaña, comprueba los permisos.\n3. Si Nóminas no cuadra, consulta «Qué falta para cerrar».','1. Busca a la persona en Equipo.\n2. Comprueba local y documentación.\n3. Revisa su cuadrante.\n4. Si tienes acceso a Nóminas, comprueba el agregado de la empresa.','**Cuadrante:** planificación. **Fichaje:** registro de presencia. **Líquido:** neto del recibo. **Remesa:** pago que puede agrupar a varias personas.']);

const contabilidad=guia('contabilidad','Contabilidad',[
  cap('subir-factura','Subir factura','subirfactura','Contabilidad → Subir factura',
    ['Comprueba el local.','Selecciona un PDF o toma una foto legible con el documento completo.','Completa la subida y conserva el original.'],
    ['Cámara y selección de archivos','Bandeja de revisión para quienes tienen acceso a Compras'],
    'Espera a que el panel confirme la recepción. La revisión de los datos se hace desde Compras por el perfil autorizado.'),
  cap('compras','Compras · Facturas','facturas/facturas','Contabilidad → Compras → Facturas',
    ['Abre Pendientes de revisión y pulsa **Revisar datos**.','Compara original, emisor y NIF, número, fecha, local de entrega o «Pedido por», base, IVA, total y líneas.','Si falta evidencia, deja el caso provisional. Los duplicados, PDF separados y cartas de pago tienen resolución propia.','Registra solo con los datos acreditados y la autorización correspondiente.'],
    ['Visor y salto a totales','Elegir proveedor','Otras resoluciones y separación de PDF'],
    'Comprueba que sale de la cola y conserva el original. Si sigue pendiente, lee el motivo.',
    'NOTA: Los NIF del grupo no son NIF del proveedor. La Cooperativa corresponde a Blanes. No se tocan #3147 ni #3025.',{legado:'facturas'}),
  cap('compras-albaranes','Compras · Albaranes','facturas/albaranes','Contabilidad → Compras → Albaranes',
    ['Busca proveedor y número del albarán.','Coteja la referencia citada por la factura y el local.','Contrasta importes y fechas y deja la relación propuesta cuando falte aprobación.'],
    ['Albaranes por proveedor','Vínculo con una factura'],
    'La referencia impresa prevalece sobre un importe coincidente. Si falta factura, el albarán queda por cotejar.'),
  cap('facturas-agrupan-albaranes','Facturas que agrupan albaranes','facturas/albaranes','Contabilidad → Compras → Facturas, Albaranes o Conciliaciones',
    ['Abre la factura y despliega **Albaranes de esta factura**. Al registrarla, el panel vincula los números impresos que identifica de forma única para el mismo NIF, titular y local.','Busca por número, proveedor o fecha. Marca o desmarca las entregas y compara la suma de sus **bases sin IVA** con la base de la factura. Pulsa **Guardar vínculos**.','Desde el albarán, abre **Vincular a una factura** y elige una. Si ya está vinculado, ahí puedes usar **Ver factura** o **Desvincular**.','Para documentos ya registrados, entra en **Conciliaciones → Revisión histórica**. Abre el original, revisa cada selección y elige **Vincular seleccionados** o **Descartar propuesta**. Usa **Página siguiente** para avanzar.'],
    ['Referencias impresas','Propuesta por suma de bases del periodo (0,05 € por albarán)','Abonos y albaranes de devolución'],
    'En Albaranes, la entrega debe quedar en Vinculados a factura. El total de gasto del periodo se mantiene al guardar o retirar un vínculo.',
    'EJEMPLO: Dos albaranes con bases de 40 € y 60 € pueden corresponder a una factura con base de 100 €. Si solo coincide la suma, la propuesta queda pendiente de confirmación.'),
  cap('compras-pagos','Compras · Previsión de pagos','facturas/pagos','Contabilidad → Compras → Previsión de pagos',
    ['Revisa el titular y el bloque de próximos cargos o vencimientos pasados.','Lee la explicación de vencimiento y abre el original o la regla.','Eleva las diferencias a Dirección con la referencia.'],
    ['Próximos cargos','Fechas pasadas sin pago registrado','Sin fecha prevista cuando corresponde'],
    'Comprueba que la explicación coincide con la regla aplicable y el titular.','NOTA: No se cambian formas de pago ni fechas sin indicación de Dirección.'),
  cap('compras-conciliaciones','Compras · Conciliaciones','facturas/conciliar','Contabilidad → Compras → Conciliaciones',
    ['Abre el caso.','Coteja proveedor, titular, fecha, número e importe con el original.','Si procede, deja un vínculo como propuesta con el motivo.'],
    ['Coincidencias y revisión de casos'], 'Comprueba que se conserva el documento y que el gasto se cuenta una sola vez.'),
  cap('compras-seguimiento','Compras · Seguimiento','facturas/seguimiento','Contabilidad → Compras → Seguimiento',
    ['Revisa los avisos agrupados.','Abre el aviso concreto y su original.','Corrige únicamente los datos acreditados o anota el documento que falta.'],
    ['Avisos de documentos, previsión y extractos'], 'Comprueba el estado del aviso y que otros casos queden en su grupo.'),
  cap('compras-fiscal','Compras · Fiscal','facturas/fiscal','Contabilidad → Compras → Fiscal',
    ['Elige titular y periodo.','Coteja NIF emisor, bases, tipos y cuotas de IVA con los originales.','Revisa diferencias y documentos incompletos antes de exportar.'],
    ['Selección de empresa y periodo','Libro fiscal y exportación'], 'Cuadra base más IVA con el total impreso y conserva el motivo de redondeos.'),
  cap('bancos','Bancos · Extractos y conciliación','bancos','Contabilidad → Bancos',
    ['Mira Estado de conciliación y elige titular, cuenta y mes.','Si falta cobertura, sube el extracto y comprueba cuenta, periodo y resumen antes de importar.','Revisa las propuestas. Comprueba proveedor, importe exacto y factura anterior al pago. Si dudas, deja el cargo pendiente.'],
    ['Alta confianza y revisión en bloque','Descartar','Buscar factura o clasificar según el movimiento','Traspaso con pareja única y clasificación por periodo y local','Buscar movimientos por concepto, proveedor, referencia o tipo de gasto','Factura pendiente: indica tipo, proveedor y mes. El aviso aparece en Compras → Seguimiento y puede marcarse como reclamada o recibida desde el cargo'],
    'Vuelve a la cuenta y mes. Comprueba cobertura, grupo, contadores y estado del movimiento.',
    '| Grupo | Qué revisar |\n| --- | --- |\n| Alta confianza | Proveedor, titular, fecha e importe |\n| TPV | Local, liquidación, abono o comisión |\n| Entre empresas | Pasa el caso a Dirección |\n| Nóminas, TGSS, AEAT y efectivo | Periodo y evidencia antes de confirmar |\n\nNOTA: No marques «Ninguna factura corresponde» si quedan dudas.',{legado:'bancos'}),
  cap('proveedores','Proveedores','proveedores','Contabilidad → Proveedores',
    ['Abre los avisos de proveedores sin categoría.','Consulta las líneas del original y revisa la categoría sugerida.','Usa **Asignar categoría** y guarda cuando esté aprobada. Antes de unir fichas, comprueba el mismo NIF.','En **Cómo se paga**, lee la forma, el plazo, el titular, el local y el origen de la regla.'],
    ['Categorías y sugerencias','Fusión de fichas','Cómo se paga'],
    'Comprueba la categoría y la regla aplicable en la ficha correcta.','NOTA: Las reglas de Dirección prevalecen donde están configuradas. No se cambian sin indicación de Dirección.',{legado:'proveedores'}),
  cap('productos','Productos','productos','Contabilidad → Productos → Unificar productos',
    ['Abre Unificar productos y empieza por las líneas de mayor importe.','Compara marca, variante, formato y tamaño con la factura.','Acepta una equivalencia solo si describe el mismo producto.'],
    ['Propuestas y búsqueda manual','Filtros en la cola cuando estén disponibles'],
    'Comprueba que la línea queda asociada al producto canónico correcto.',
    'EJEMPLO: 33 cl retornable no es un barril. Voll, Free y Free Tostada son variantes distintas.',{legado:'productos'}),
  cap('inventarios','Inventarios','inventarios','Contabilidad → Inventarios',
    ['Elige el local.','Consulta Proveedores, Pedidos, Historial o Recuento mensual.','Revisa los datos existentes sin abrir recuentos ni activar avisos.'],
    ['Proveedores','Pedidos','Historial','Recuento mensual'],
    'Comprueba local, proveedor y estado del registro consultado.','NOTA: Inventarios todavía no se usa como proceso operativo. Sigue en pausa.'),
  cap('analitica','Analítica de ventas','analitica','Contabilidad → Analítica de ventas',
    ['Elige local y fechas.','Consulta el informe por producto y usa el buscador.','Contrasta unidades e importes con el mismo alcance antes de comparar periodos o exportar.'],
    ['Consulta, búsqueda y exportación del informe'],
    'Comprueba las fechas y el establecimiento del informe. Las unidades vendidas se contrastan por separado de las unidades compradas.'),
  nominas
],['Revisa originales nuevos y avisos que bloqueen el trabajo.','Completa proveedores y productos. Revisa movimientos con evidencia.','Comprueba cobertura de Bancos, libro fiscal y Nóminas según permisos.','Decide los cambios de forma de pago, los vínculos dudosos y los cierres.','1. Si una factura no aparece, comprueba local, fecha, estado y si sigue en Recepción.\n2. Si el banco no cuadra, revisa el extracto, el titular y las parejas.\n3. Si falta IVA, vuelve al cuadro de totales del original.','1. Coteja la factura con su original en Compras.\n2. Comprueba proveedor y producto.\n3. Abre Bancos en la cuenta y mes correctos y revisa la propuesta.','**Cobertura:** días declarados al importar el extracto. **Vencimiento:** fecha prevista de cobro. **Conciliación:** vínculo acreditado entre un movimiento y su documento.']);

const mantenimiento=guia('mantenimiento','Mantenimiento',[
  cap('incidencias','Incidencias','mantenimiento','Mantenimiento → Incidencias',
    ['Elige el establecimiento y usa el filtro de estado.','Abre la incidencia y comprueba descripción y prioridad.','Si registras una nueva, identifica el local y el problema concreto. Actualiza el estado cuando tengas confirmación.'],
    ['Alta de incidencia','Filtro por estado','Seguimiento del caso'],
    'Vuelve al listado y comprueba que la incidencia tiene el estado y local correctos.')
],['Localiza las incidencias abiertas del local.','Revisa las que siguen sin resolución.','Contrasta las repetidas y lo que quedó abierto.','Decide actuaciones que tengan coste o afecten a varios locales.','1. Comprueba el filtro de estado.\n2. Comprueba el local.\n3. Busca el caso antes de crear otro.','1. Filtra por local y estado.\n2. Abre el caso.\n3. Registra el cambio y comprueba el listado.','**Incidencia:** problema registrado. El estado informa del seguimiento en el panel.']);

const atencion=guia('atencion','Atención al cliente',[
  cap('conversaciones','Conversaciones','conversaciones','Atención al cliente → Conversaciones',
    ['Busca el contacto y lee el motivo de atención.','Toma el control si vas a responder.','Comprueba el mensaje en el hilo y resuelve el pendiente cuando proceda.'],
    ['No leídos','Pendientes','Ver ficha y vincular contacto según el caso'],
    'Comprueba que el mensaje aparece en el hilo y que el caso tiene el estado correcto.',
    'NOTA: Responder envía un mensaje real. Abrir el chat no resuelve el pendiente.'),
  cap('sara','Sara · asistente','sara','Atención al cliente → Sara · asistente',
    ['Explica el cambio a Sara en lenguaje natural. Indica tema, establecimiento y fechas cuando afecten a la propuesta.','Lee la tarjeta «Sara propone». Comprueba alcance y contenido antes de pulsar «Sí, aplicar».','Si no corresponde, pulsa «No».'],
    ['Instrucciones generales','Respuesta de texto o documento por tema','Bloqueos de reservas y cambios web cuando se ofrecen'],
    'Comprueba el estado mostrado y contrasta el apartado afectado. Usa Conversaciones para distinguir las respuestas de Sara y las de una persona.'),
  cap('whatsapp','WhatsApp','whatsapp','Atención al cliente → WhatsApp',
    ['Consulta el estado de conexión.','Si hay una incidencia de conexión, identifica qué pantalla o envío afecta.','Pasa el estado a Dirección si requiere tocar la cuenta o su emparejamiento.'],
    ['Estado de conexión','Controles de sesión según permisos'],
    'Comprueba el estado de conexión. Una conexión activa no acredita por sí sola la entrega de un mensaje.')
],['Abre conversaciones pendientes y revisa el estado de conexión.','Revisa casos sin resolver y errores repetidos.','Repasa qué problemas se derivaron a una persona.','Autoriza cambios de configuración y gestión de cuenta.','1. Distingue No leídos de Pendientes.\n2. Comprueba la conexión.\n3. Si falla un mensaje, mira el hilo antes de repetirlo.','1. Busca el chat.\n2. Lee el contexto.\n3. Responde si corresponde.\n4. Comprueba el hilo y el estado.','**Tomar el control:** la persona atiende el chat. **Pendiente:** tarea que requiere atención humana.']);

const sistema=guia('sistema','Sistema',[
  cap('agora','Ágora (TPV)','agora','Sistema → Ágora (TPV)',
    ['Elige el local y abre su estado de conexión.','Comprueba la última sincronización y, cuando estén disponibles, las mesas y los datos del TPV.','Si una credencial falla, valida la configuración del local con Dirección.'],
    ['Conexión por establecimiento','Diagnóstico y sincronización','Secciones de ventas y catálogo según configuración'],
    'Comprueba el resultado en el establecimiento correcto y contrástalo con la tarjeta de Dashboard.',
    'NOTA: No compartas claves ni tokens en mensajes o capturas.'),
  cap('usuarios','Usuarios','usuarios','Sistema → Usuarios',
    ['Busca la cuenta y comprueba rol, módulos y locales.','Abre Editar para revisar los datos de acceso.','Si hay dos cuentas, coteja los datos y el histórico en Equipo antes de pedir la unión. La lista de Usuarios no ofrece un botón de unión. Una baja laboral se registra en Equipo.'],
    ['Editar rol, acceso y locales','Restablecer contraseña o eliminar cuenta con autorización'],
    'Reabre la cuenta para comprobar el alcance. Si el rol cambia, verifica las pantallas con esa cuenta.',
    'NOTA: El rol define el máximo y los módulos asignados lo limitan. Eliminar una cuenta y dar de baja en Equipo tienen efectos distintos.')
],['Consulta avisos de conexiones y accesos.','Comprueba qué cuentas están asignadas a cada local.','Revisa accesos tras altas, bajas o cambios de responsabilidad.','Autoriza usuarios, roles, locales y credenciales de Ágora.','1. Comprueba el local.\n2. Separa permisos del usuario y estado de la conexión.\n3. Si cambió un permiso, vuelve a entrar con el perfil correspondiente.','1. Identifica el local con un dato ausente.\n2. Revisa Ágora en ese local.\n3. Contrasta el Dashboard tras comprobar la conexión.','**Rol:** permisos máximos del usuario. **Ámbito:** establecimientos autorizados. **TPV:** terminal y sistema de caja.']);

const inicio=guia('inicio','Cómo empezar',[
  cap('accesos','Qué ve cada rol','','Sistema → Guías',
    ['Entra con tu usuario.','Abre una tarjeta del departamento disponible.','Busca el capítulo y utiliza el enlace para abrir la pantalla.'],
    ['Dirección: todas las guías','Marketing: sus módulos de clientes, campañas, beneficios, web y atención cuando estén asignados','Contabilidad: módulos contables y Nóminas si tiene perfil autorizado','RR. HH.: módulos de equipo, horarios y contratación según acceso','Encargado: módulos y locales asignados','Trabajador: Cómo empezar; su operativa habitual está en su área personal'],
    'Si falta un capítulo, comprueba con Dirección cuáles son tus módulos y establecimientos.',
    'NOTA: No compartas originales privados ni datos personales con un enlace de guía.'),
],['Empieza con el apartado de tu trabajo del día.','Revisa la lista de pendientes de tus módulos.','Comprueba qué queda abierto antes del cierre.','Decide accesos, cambios de pago, vínculos y cierres.','Si el enlace abre un aviso de acceso, comprueba primero si iniciaste sesión con la cuenta correcta.','1. Abre Guías.\n2. Busca la tarea.\n3. Abre el apartado y verifica el resultado en el panel.','**Guía:** instrucciones. **Capítulo:** enlace a una tarea concreta. **Pendiente:** caso que sigue abierto en el panel.']);

inicio.capitulos[0].legado='inicio';

const comprobacionesMarketing={
 'clientes-filtros':'Compara el recuento final con los filtros y los permisos del canal.',
 'clientes-ficha':'Verifica el dato y la identidad en la ficha seleccionada.',
 'clientes-whatsapp':'Comprueba el estado del envío antes de repetirlo.',
 'campanas-crear':'Comprueba que el objetivo abre el asistente que corresponde.',
 'campanas-mensaje':'Revisa el mensaje renderizado, variables, enlaces y adjunto.',
 'campanas-programar':'Comprueba fecha, hora y estado de la campaña en Envíos.',
 'campanas-estados':'Lee progreso, fallos y motivo de espera en la ficha del envío.',
 'email':'Comprueba el estado registrado y el buzón de prueba cuando se use.',
 'aprobacion':'Comprueba el estado de revisión. La aprobación corresponde a Dirección.',
 'captacion-crear':'Abre el enlace público y comprueba formulario, fechas y beneficio.',
 'captacion-resultados':'Contrasta el contador de inscripciones con las acciones registradas.',
 'formularios':'Abre la versión pública del formulario correcto y comprueba los cambios.',
 'herramientas':'Comprueba clave, versión y enlace antes de usar el resultado.',
 'automatizaciones':'Comprueba el interruptor, las condiciones y el registro de la automatización.',
 'cupones':'Revisa estado, vigencia, local y condiciones en la lista de cupones.',
 'cupones-canjes':'Comprueba el historial de canjes y el cupón concreto.',
 'promociones-caja':'Contrasta la activación del panel con la promoción en la caja correspondiente.',
 'puntos':'Comprueba el estado del programa y los resultados de la prueba cuando se use.',
 'puntos-reglas':'Revisa la versión de la regla y su estado antes de activarla.',
 'resenas':'Comprueba que la respuesta corresponde a la reseña y ficha seleccionadas.',
 'web':'Abre la URL pública y comprueba ámbito, idioma y versión publicada.',
 'tienda-catalogo':'Comprueba el lote y su presencia en la tienda pública.',
 'tienda-pedidos':'Comprueba la referencia y el estado del pedido o presupuesto.',
 'conversaciones':'Comprueba el mensaje y el estado de atención en el hilo.'
};
const marketingGuia={id:'marketing',titulo:'Marketing',capitulos:marketing.map(c=>{
  const heading=c.texto.match(/^## (.+)$/gm)?.map(h=>h.slice(3))||[];
  const lineas=c.texto.split('\n').filter(l=>/^\d+\. /.test(l)).map(l=>l.replace(/^\d+\. /,''));
  if(!c.pantalla)return {...c,marketingGeneral:true,texto:c.id==='rutina'?c.texto+'\n\n## Una vez al mes\nContrasta campañas, altas, canjes y reseñas. Usa el estado registrado de cada canal y revisa con Dirección las condiciones que caduquen.':c.texto};
  let body=c.texto;
  const cambios={
    'campanas-crear':'La navegación actual separa Envíos, Captación, Automatizaciones y Configuración. El panel abre Captación desde Campañas aun cuando la pantalla de destino sea Promociones.',
    'conversaciones':'El aviso puede estar en gestión. Lee su estado antes de responder, y recuerda que leer un chat o responder no equivale por sí solo a cerrar el pendiente de atención.',
    'resenas':'La revisión diaria sigue haciéndose desde Reseñas. El informe mensual, cuando está configurado, resume la actividad y no sustituye la cola de respuestas.',
    'web':'Después de publicar, comprueba la URL pública. La portada y las galerías pueden diferir según el local, el idioma y el bloque seleccionado.'
  };
  if(cambios[c.id])body+='\n\nNOTA: '+cambios[c.id];
  return {...c,texto:['## Ruta',c.pantalla,'## Paso a paso',
    (lineas.length?lineas:heading.map(h=>'Consulta «'+h+'» en esta pantalla.')).map((l,i)=>(i+1)+'. '+l).join('\n'),
    '## Opciones disponibles',heading.map(h=>'- '+h).join('\n'),
    '## Cómo comprobar el resultado',comprobacionesMarketing[c.id],body].join('\n\n')};
})};

export const departamentosGuias=[inicio,operacion,rrhh,contabilidad,marketingGuia,mantenimiento,atencion,sistema];
