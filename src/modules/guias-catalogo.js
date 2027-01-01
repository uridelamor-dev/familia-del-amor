import { marketing } from './guias-assets/marketing.js';

const cap=(id,titulo,pantalla,ruta,pasos,opciones,resultado,nota='',extra={})=>({
  id,titulo,pantalla,...extra,
  texto:[extra.paraQue?'## Para qué sirve\n\n'+extra.paraQue:'','## Ruta',ruta,'## Paso a paso',pasos.map((p,i)=>(i+1)+'. '+p).join('\n'),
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
  cap('reservas','Reservas','reservas','Marketing → Reservas',
    ['Elige establecimiento y día.','Abre la reserva y comprueba hora, personas y estado.','Gestiona únicamente la reserva identificada.'],
    ['Vista del día e historial','Alta y acciones según estado y rol'],'Vuelve al día de la reserva y comprueba su hora y estado.'),
  cap('comunicados','Comunicados','comunicados','RR. HH. → Comunicados',
    ['Revisa el establecimiento destinatario.','Escribe el aviso y elige hasta cuándo debe mostrarse cuando el formulario lo permita.','Usa la acción de la pantalla cuando el texto y su alcance estén revisados.'],
    ['Comunicados activos','Texto, ámbito y vigencia'],'Comprueba el aviso publicado, su vigencia y los establecimientos incluidos.')
],['Revisa las reservas del día y la actividad del local.','Contrasta la actividad y revisa los comunicados activos.','Revisa el periodo completo con el establecimiento correcto.','Decide los comunicados que afectan al grupo.','1. Revisa local, día y filtros.\n2. Si el TPV no responde, mira la última sincronización.\n3. Si falta una reserva, busca también en el historial.','1. Abre Reservas y elige local y día.\n2. Comprueba los comensales y el estado.\n3. Tras el servicio, contrasta la actividad en Dashboard.','**TPV:** sistema de caja. **Estado:** fase de una reserva. Los datos dependen de la conexión del local y del alcance del rol.']);

const nominas=cap('nominas','Nóminas','nominas','RR. HH. → Nóminas → Mes',
  ['Arriba, una frase dice cómo va el mes, y el hilo enseña cinco pasos: horario, fichado, nómina, enviada y cobrada.','En **Qué hacer**, toca cada línea para hacerla.','Toca un local o un paso para ver a su gente: de cada persona se dice dónde se ha parado y por qué.','Si falta algo de la gestoría, pulsa **Subir documentos**: cada PDF se coloca solo en su empresa y su mes.','En **Ver cuentas** están los importes de esa empresa y **Qué falta para cerrar**.','Para remesas «PAG NOMINAS», contrasta el desglose del banco. Los pagos sueltos se cotejan en Bancos, en el grupo Nóminas, si tienes permiso.','Comprueba coste, líquido, pagado y diferencia por local. Dirección puede abrir el recibo individual y decidir el cierre.'],
  ['Un PDF nuevo espera a que Dirección confirme su mes','Reenvío a [facturas@la-tapeta.com](mailto:facturas@la-tapeta.com) y PDF en «NOMINES» cuando el canal está configurado','Detección de duplicados y bloqueo de cierre si falta evidencia'],
  'Debe quedar «Cuadran los documentos» y la diferencia a cero para plantear el cierre. Cuadrar documentos y cuadrar pagos son pasos distintos.',
  'NOTA: Contabilidad ve el cuadre por empresa y local. Los recibos y datos individuales se reservan al acceso de Dirección.',{legado:'nominas'});

const rrhh=guia('rrhh','RR. HH.',[
  cap('equipo','Equipo y fichas','rrhh','RR. HH. → Equipo',
    ['Elige el local en la barra de arriba.','Usa los botones **En plantilla**, **Archivados** o **Todos** (cada uno dice cuántas personas tiene).','Toca a la persona para abrir su ficha: Datos, Laboral y Documentos.','Lo que hay que hacer con esa persona sale arriba de la ficha, en «Necesita atención».'],
    ['Ficha, documentación y seguimiento','Buscar por nombre cuando hay más de 6 personas','El encargado no ve DNI, IBAN ni datos privados'],
    'Reabre la ficha y confirma el local y el cambio en la pestaña correspondiente. Los cambios de IBAN, DNI o «activo» quedan registrados con quién y cuándo.'),
  cap('documentos','Documentos del trabajador','rrhh/documentos','RR. HH. → Equipo → ficha → Documentos',['Abre la ficha del trabajador correcto.','Selecciona Documentos y revisa los existentes.','Si tienes permiso para cargar un documento, verifica su tipo y que pertenece a esa persona.'],['Consulta y subida según permisos','El recibo de nómina se consulta desde Nóminas'],'Comprueba que el documento aparece en la ficha seleccionada.'),
  cap('altas-bajas','Altas y bajas','rrhh','RR. HH. → Equipo',
    ['Busca a la persona antes de empezar (en **Todos**), para no crear una ficha repetida.','Para una incorporación, abre el alta y revisa identidad, local, contrato y áreas.','Para una salida, Dirección usa **Dar de baja** en la ficha: enseña antes qué turnos y ausencias se ven afectados.'],
    ['Alta y confirmaciones de incorporación','Baja laboral con plan previo','Filtro Archivados para consultar a quien se fue'],
    'La incorporación aparece en «En plantilla». La baja pasa a «Archivados» y conserva todo el histórico.',
    'NOTA: Al dar de baja o desactivar a alguien, su sesión en el panel y en la app se corta en segundos.'),
  cap('horarios','Cuadrante y envío al equipo','horarios','RR. HH. → Horarios',
    ['Elige el local y la semana.','Toca un nombre y luego las casillas para ponerle turnos (cuadrante táctil). **Rellenar huecos** propone un borrador que tú revisas.','Pulsa **Publicar**: si algo no cuadra, el panel lo dice y no deja publicar; los avisos se pueden asumir.','Pulsa **Mandar al grupo** para enviar el PDF por WhatsApp. Con **Varias semanas** eliges semanas sueltas, aunque sean de meses distintos.','Para cambiar un horario ya publicado: **Nueva versión**, editas y vuelves a publicar.'],
    ['Por área o por persona','PDF de una o varias semanas','Quien tiene fiesta no sale con puesto en el PDF','«Vista clásica» desde el menú, si se prefiere'],
    'El equipo ve el horario publicado en su app y en el PDF del grupo. El borrador no lo ve nadie.',
    'NOTA: Si al mandar al grupo sale «WhatsApp no está conectado», hay que volver a escanear el QR en Ajustes → WhatsApp (pasa después de cada actualización del panel).'),
  cap('vacaciones','Vacaciones, asuntos propios y bajas','horarios','RR. HH. → Horarios → Más ajustes → Vacaciones y bajas',
    ['Arriba salen las **solicitudes pendientes**, con los días que le quedan a esa persona si se aprueban.','Debajo, **Días de vacaciones** del año: lo que le toca, lo disfrutado y lo que queda, por persona.','Para meter una baja médica o un permiso ya hablado, usa el formulario de abajo.','Dirección puede **Ajustar** los días de una persona (días que trae de 2026, compensaciones, un festivo de la oficina) con un motivo.'],
    ['Locales: 30 días naturales y 2 de asuntos propios','Oficina: 22 laborables y 1 de asuntos propios','Lo que sobra pasa al año siguiente','Quien entra o sale a mitad de año: parte proporcional'],
    'El trabajador ve los mismos números en su app, en «Mis ausencias». Si no coinciden, recarga las dos pantallas y avisa a Dirección.',
    'NOTA: Las vacaciones, permisos y asuntos propios los aprueba **solo Dirección** (o quien tenga el rol de RR. HH.). Si los mete un encargado, quedan pendientes de Dirección. Las bajas médicas las puede registrar el encargado. El control empieza en 2027. Pendiente de validar con la gestoría: el prorrateo y los festivos de la oficina.'),
  cap('puesta-en-marcha','Puesta en marcha de los fichajes','fichajes','RR. HH. → Fichajes → Puesta en marcha',
    ['Revisa cada local. Lo que **impide fichar**: que no haya tablet dada de alta o que alguien no tenga PIN.','Lo **importante** (no impide fichar, pero conviene): contratos con horas, áreas, teléfono y el cuadrante publicado.','Pulsa en lo que falta para ir directamente a arreglarlo.','Reparte la **hoja de PIN** de cada local en mano (no por WhatsApp).'],
    ['Estado por local','Hoja de PIN para imprimir'],
    'Un local puede fichar cuando no queda nada que lo impida; lo importante se puede ir completando. Quien se da de alta hoy sale en la tablet a partir de las 06:00 del día siguiente. Desde el 1 de enero de 2027 se ficha en las tablets.'),
  cap('tablet','Fichar en la tablet','fichajes','La tablet de cada local (enlace que abre el encargado)',
    ['Toca tu nombre.','Escribe tu PIN.','Pulsa lo que toca: Entrada, Pausa, Vuelta o Salida. La tablet solo ofrece lo que tiene sentido.'],
    ['Sin conexión: el fichaje se guarda en la tablet con la hora buena y se envía solo','Con mucha gente a la vez: si la tablet dice «guardado en la tablet», se enviará solo; si dice «espera unos segundos», vuelve a pulsar','5 PIN mal seguidos bloquean un minuto (luego 5 y 30 minutos)'],
    'La tablet dice «Entrada registrada» (o lo que sea) con la hora. Si dice «guardado en la tablet», se enviará solo al volver la conexión.',
    'NOTA: La hora la pone el servidor, no la tablet. Solo cuando un fichaje se guardó sin conexión y se envía más tarde se usa la hora en que se pulsó, marcado como «diferido». Si en ese caso la tablet tenía la hora mal, el fichaje se rechaza y queda anotado para que el encargado lo meta a mano.'),
  cap('fichajes','Revisar y corregir fichajes','fichajes','RR. HH. → Fichajes → Revisión',
    ['Elige local y periodo (por defecto, el periodo de nómina).','Revisa los días con incidencias: falta la salida, entrada tarde, más horas de las planificadas…','Si alguien olvidó fichar, **Añadir fichaje** con la hora real y el motivo. Si hay uno mal, **Anular** con motivo (no se borra: queda tachado).','**Validar** confirma las horas que se pagan de ese día; la diferencia con el cuadrante va a la bolsa de horas.'],
    ['Hoy: quién está dentro','Revisión por periodo','Bolsa de horas','Exportar el registro (CSV) para la Inspección'],
    'El trabajador ve en «Mi registro» los mismos fichajes, con los añadidos a mano marcados como tal.',
    'NOTA: Ningún fichaje se borra ni se cambia: corregir es añadir otra fila con motivo y autor (RD-ley 8/2019). Si se vuelve a validar un día con otras horas, la bolsa se corrige sola con un contra-asiento.'),
  cap('app-trabajador','La app del trabajador','','familiadelamor.org/trabajadores.html (en el móvil)',
    ['Entra con tu usuario y contraseña.','**Mi horario**: tus turnos publicados.','**Mis ausencias**: tus días de vacaciones y asuntos propios que quedan, y pedir días nuevos.','**Mi registro**: tus fichajes y horas del periodo; puedes descargarlo.','**Mi PIN**: cambiar el PIN de la tablet.'],
    ['Pedir vacaciones, permisos o asuntos propios','Ver el estado de cada solicitud','Descargar el propio registro de jornada'],
    'Si falta un fichaje o hay uno mal, díselo a tu encargado: lo corrige en el panel y en tu registro sale marcado «a mano».'),
  cap('contratacion','Contratación','contratacion','RR. HH. → Contratación',['Consulta Candidaturas o Vacantes.','Filtra por estado y abre la candidatura o vacante.','Comprueba identidad y local antes de gestionar el estado.'],['Candidaturas y sus estados','Crear y activar o desactivar vacantes si el rol lo permite','Contratar desde una candidatura'],'Comprueba el estado de la candidatura y, si se completó el alta, que existe su ficha.'),
  cap('pulso','Pulso del equipo','rrhh','RR. HH. → Equipo. La vista de Pulso está pendiente de publicar.',['Cuando se publique, elige mes y ámbito.','Lee los resultados agregados.','Consulta la participación por separado.'],['Resultados del mes','Detalle de participación independiente de las respuestas'],'Comprueba mes y muestra antes de interpretar el resumen.','NOTA: No se vinculan las respuestas a la participación individual.',{permiso:'pulso'}),
  cap('preguntas','Preguntas del mes','rrhh','RR. HH. → Equipo. La vista de Preguntas está pendiente de publicar.',['Cuando se publique, selecciona y carga el mes.','Revisa las preguntas, añade o reordena las necesarias.','Guarda y vuelve a cargar el mismo mes.'],['Añadir, quitar y reordenar','Guardar preguntas del mes'],'Comprueba que el contenido y el orden se han guardado para el mes previsto.','',{permiso:'preguntas'}),
  nominas,
  cap('usuarios-permisos','Usuarios y permisos','rrhh','RR. HH. → Equipo. La administración de accesos está en Sistema → Usuarios y corresponde a Dirección.',
   ['Consulta en Equipo si es la misma persona y cuál es su estado laboral.','Si hay dos registros de la misma persona, coteja ficha e histórico antes de solicitar una unión.','Si la persona se marcha, registra la baja laboral en Equipo y coordina con Dirección el acceso de la cuenta.'],
   ['Dirección: gestión del panel y de permisos','RR. HH.: personas, horarios y módulos asignados','Contabilidad: módulos contables y acceso específico a Nóminas','Marketing: campañas y demás módulos asignados','Encargado y trabajador: acceso según rol y establecimiento'],
   'Comprueba en Equipo el estado laboral. Dirección puede comprobar el rol y los accesos en [Sistema → Usuarios](#guias/sistema/usuarios).','NOTA: Una unión es para registros de la misma persona. La baja conserva el historial.'),
  cap('si-algo-falla-rrhh','Si algo falla','','Cualquier pantalla de RR. HH.',
    ['Lee el mensaje entero: dice qué ha pasado, si se ha guardado algo y qué hacer.','Si trae una **referencia** (E-XXXXX), pásasela a Dirección: con ella ve exactamente qué falló.'],
    ['Avisos que puedes resolver tú','Fallos internos con referencia'],
    'Tras corregir lo que indica el aviso, repite la acción y comprueba el resultado.',
    '## Mensajes frecuentes\n\n| Mensaje | Qué hacer |\n| --- | --- |\n| PIN incorrecto / Demasiados intentos | Espera el tiempo que indica. Si no recuerda el PIN, el encargado le pone uno nuevo en su ficha. |\n| Hay mucha gente fichando a la vez. Espera unos segundos | Espera un momento y vuelve a pulsar. Si la tablet dice «guardado en la tablet», ya está: se enviará solo. |\n| Ese fichaje no corresponde al momento en que se tecleó el PIN | Meter el fichaje a mano en Revisión, con el motivo. |\n| Las vacaciones… las aprueba Dirección | Es correcto: solo Dirección las aprueba. |\n| Otra persona acaba de anular este fichaje | Recarga el día: ya estaba hecho. |\n| Tus permisos han cambiado | Dirección ha cambiado tu acceso; el panel se recarga solo. |\n| WhatsApp no está conectado | Vuelve a escanear el QR en Ajustes → WhatsApp. |\n| Alguna fecha no existe | Elige la fecha en el calendario. |')
],['Mira «Hoy» en Fichajes: quién está dentro y quién falta.','Revisa incidencias de fichajes y las solicitudes de vacaciones pendientes. Publica y manda el cuadrante de la semana siguiente.','Valida el periodo de fichajes, revisa la bolsa de horas y coteja Nóminas si tienes acceso.','Aprueba vacaciones, permisos y asuntos propios; ajusta días cuando haga falta; autoriza altas, bajas y accesos.',
'1. Comprueba establecimiento y filtro En plantilla/Archivados.\n2. Si no aparece una pestaña o un botón, comprueba los permisos (el encargado no aprueba vacaciones ni ve datos privados).\n3. Si la tablet no deja fichar, mira que esté dada de alta en Fichajes → Tablets y que la persona tenga PIN.\n4. Si Nóminas no cuadra, consulta «Qué falta para cerrar».',
'1. El encargado abre la tablet del local por la mañana.\n2. Ana ficha entrada con su PIN; a mediodía, pausa y vuelta; por la noche, salida.\n3. Ana olvida fichar la salida un día: el encargado la añade en Revisión con la hora y el motivo.\n4. El viernes el encargado publica el cuadrante de la semana siguiente y lo manda al grupo.\n5. Ana pide 5 días de vacaciones en su app; Dirección ve que le quedan 25 y la aprueba.',
'**Cuadrante:** planificación publicada. **Fichaje:** registro de presencia (entrada, pausa, vuelta, salida). **Tablet / kiosco:** la pantalla del local donde se ficha. **PIN:** clave de 4 a 6 cifras de cada persona para la tablet. **Diferido:** fichaje guardado sin conexión y enviado después, con su hora real. **Validar:** confirmar las horas que se pagan de un día. **Bolsa de horas:** diferencia acumulada entre lo validado y lo planificado (con 10 min de margen por día). **Arrastre:** días de vacaciones que sobran y pasan al año siguiente. **Ajuste:** días que suma o resta Dirección, con motivo. **Líquido:** neto del recibo. **Remesa:** pago que puede agrupar a varias personas.']);

const contabilidad=guia('contabilidad','Contabilidad',[
  {...comun('mi-rutina','Mi rutina', '## Cada día\n\nAbre [Compras](#facturas/facturas?pendientes=1) y revisa las facturas nuevas.\n\n## Cada semana\n\nAbre [Compras, De un vistazo](#facturas/vistazo): dice qué facturas faltan y a qué proveedor pedirlas. Luego abre [Bancos](#bancos), mira qué extractos faltan y revisa los movimientos del último mes.\n\n## Cada mes\n\nRevisa [Fiscal](#facturas/fiscal), [Seguimiento](#facturas/seguimiento) y el cuadre de Nóminas si tienes esa opción en RR. HH.'),permiso:'facturas'},
  cap('que-hago-hoy','Qué hago hoy','contabilidad-hoy','Contabilidad → Qué hago hoy',
    ['Ábrelo al empezar el día. Cada fila es una tarea con su número: documentos por revisar, cuentas sin extracto, movimientos del banco sin justificar, pagos que vencen.','Pulsa la fila para ir directamente a la pantalla donde se resuelve.','Cuando una tarea llega a cero, desaparece de la lista.'],
    ['Solo salen las tareas de los locales y módulos que tienes','Dirección ve además «Fallos internos» de la última semana'],
    'Si la lista está vacía, no hay nada pendiente para tu usuario. Si una tarea no se puede cargar, lo dice en su fila y el resto sigue funcionando.',
    'NOTA: Las cifras salen de las mismas consultas que Compras y Bancos. Si una no coincide con lo que ves en su pantalla, recarga las dos y avisa a Dirección.'),
  cap('subir-factura','Subir factura','subirfactura','Contabilidad → Subir factura',
    ['Comprueba el local.','Selecciona un PDF o toma una foto legible con el documento completo.','Completa la subida y conserva el original.'],
    ['Cámara y selección de archivos','Bandeja de revisión para quienes tienen acceso a Compras'],
    'Espera a que el panel confirme la recepción. La revisión de los datos se hace desde Compras por el perfil autorizado.'),
  cap('compras','Compras · Facturas','facturas/facturas','Contabilidad → Compras → Facturas',
    ['Abre **Pendientes de revisión** y pulsa **Revisar datos**.','En **Quién**, compara el proveedor y el NIF con el original. En **Qué y cuándo**, comprueba el tipo, el número y la fecha.','En **Para qué local**, comprueba la dirección de entrega o «Pedido por». Elige uno de los locales del titular si el panel no propone ninguno.','En **Importes**, comprueba la base, los tipos de IVA, el total y los albaranes citados. Marca **He comparado con el original** y pulsa **Registrar**.'],
    ['Dejar para más tarde guarda el borrador','Más opciones permite resolver duplicados, separar un PDF o pedir el NIF'],
    'La factura registrada aparece en Facturas. Para corregirla, ábrela y revisa los mismos cuatro pasos. Pulsa **Guardar**. La revisión completa y las demás acciones están en **Más opciones**.',
    '## Cuándo lo uso\n\nCada día, al revisar los documentos nuevos.\n\n## Si te pasa esto…\n\n- **SERHS o DDI con albaranes:** comprueba los números impresos en Importes. Los números que coinciden se vinculan al registrar.\n- **Can Bloi sin precios:** usa Albarán y deja los importes vacíos.\n- **Ticket de bonÀrea o Mercadona:** comprueba en la ficha si el proveedor envía factura mensual.\n- **Abono DDI de 72,60 €:** elige Abono y comprueba que al guardar figura −72,60 €.\n- **Seguro Allianz de Tribeca:** si el original no lleva IVA y muestra la base, pulsa Sin IVA. Pon IPS y consorcio en Otros importes.\n- **Alquiler:** copia el IVA o la retención solo si figuran en el original.\n- **Pilar o Mateu:** mira la dirección de entrega. Camí Ral 6 corresponde a La Tapa Ibérica y Camí Ral 8 a la Botiga.\n- **Foto ilegible o página ausente:** deja el documento para más tarde y pide la página o una foto clara.\n- **Varias facturas en un PDF:** en Más opciones usa Separar en documentos.\n- **Sin NIF:** comprueba el original y, si falta, usa Dejar provisional y solicitar NIF.\n- **Una factura en foto y en PDF:** en Más opciones elige Duplicado y comprueba el original que quedará guardado.',{legado:'facturas',paraQue:'Registrar facturas, tickets y albaranes copiando el original.'}),
  cap('compras-albaranes','Compras · Albaranes','facturas/albaranes','Contabilidad → Compras → Albaranes',
    ['Busca proveedor y número del albarán.','Compara el número impreso en la factura y el local del albarán.','Contrasta importes y fechas y deja la relación propuesta cuando falte aprobación.'],
    ['Albaranes por proveedor','Vínculo con una factura'],
    'La referencia impresa prevalece sobre un importe coincidente. Si falta factura, el albarán queda pendiente de facturar.'),
  cap('facturas-agrupan-albaranes','Facturas que agrupan albaranes','facturas/albaranes','Contabilidad → Compras → Facturas, Albaranes o Conciliaciones',
    ['Abre la factura y despliega **Albaranes de esta factura**. Al registrarla, el panel vincula los números impresos que identifica de forma única para el mismo NIF, titular y local.','Busca por número, proveedor o fecha. Marca o desmarca las entregas y compara la suma de sus **bases sin IVA** con la base de la factura. Pulsa **Guardar vínculos**.','Desde el albarán, abre **Vincular a una factura** y elige una. Si ya está vinculado, ahí puedes usar **Ver factura** o **Desvincular**.','Para documentos ya registrados, entra en **Facturas y sus albaranes → Ordenar facturas antiguas con sus albaranes**. Abre el original, revisa cada selección y elige **Vincular seleccionados** o **Descartar propuesta**. Usa **Página siguiente** para avanzar.'],
    ['Referencias impresas','Propuesta por suma de bases del periodo (0,05 € por albarán)','Abonos y albaranes de devolución'],
    'En Albaranes, la entrega debe quedar en Vinculados a factura. El total de gasto del periodo se mantiene al guardar o retirar un vínculo.',
    'EJEMPLO: Dos albaranes con bases de 40 € y 60 € pueden corresponder a una factura con base de 100 €. Si solo coincide la suma, la propuesta queda pendiente de confirmación.'),
  cap('compras-pagos','Compras · Previsión de pagos','facturas/pagos','Contabilidad → Compras → Previsión de pagos',
    ['Revisa el titular y el bloque de próximos cargos o vencimientos pasados.','Lee la explicación de vencimiento y abre el original o la regla.','Eleva las diferencias a Dirección con la referencia.'],
    ['Próximos cargos','Fechas pasadas sin pago registrado','Sin fecha prevista cuando corresponde'],
    'Comprueba que la explicación coincide con la regla aplicable y el titular.','NOTA: No se cambian formas de pago ni fechas sin indicación de Dirección.'),
  cap('compras-conciliaciones','Facturas y sus albaranes','facturas/conciliar','Contabilidad → Compras → Facturas y sus albaranes',
    ['Busca la factura por proveedor o número. Abre **Facturas y sus albaranes** para revisar propuestas antiguas, o entra en la factura registrada y baja a **4. Importes**.','En **Albaranes de esta factura**, busca el número impreso y comprueba el local. Marca los albaranes de la factura, compara las bases sin IVA y pulsa **Guardar vínculos**.','Para un proveedor que factura los tickets del mes, abre **Tickets de esta factura**, elige el mes y marca los tickets del mismo establecimiento. Comprueba la diferencia antes de pulsar **Guardar vínculos de tickets**.','Si eres de Dirección, pulsa **Ordenar facturas antiguas con sus albaranes** y **Ver vista previa de albaranes históricos**. Lee el detalle por factura. **Confirmar vínculos exactos** guarda solo las referencias únicas que coinciden también en NIF, titular y local. Para propuestas por suma, revisa las filas una a una.'],
    ['Buscar por número, proveedor o fecha','Ver y quitar un vínculo desde la factura','Vista previa de referencias impresas para Dirección'],
    'En Albaranes, abre **Vinculados a factura**. En la factura mensual, los tickets marcados aparecen dentro de **Tickets de esta factura** y el importe cuenta una sola vez.',
    '## Ejemplos reales\n\n- **SERHS FVN26/086490.** En Importes abre Albaranes de esta factura. Hay 13 albaranes vinculados y sus bases suman **574,06 €**, igual que la base de la factura.\n- **Guissona 2627-YJE-756.** Abre Tickets de esta factura y elige noviembre de 2026. La factura es de Lloret y hay 16 tickets de ese proveedor, mes y local para comprobar.\n\n## Si te pasa esto…\n\n- **La suma de los albaranes no cuadra con la factura.** Si la diferencia es pequeña y el original muestra un cargo de envases o portes, anota el motivo y vincula los albaranes que figuran en la factura. Si la diferencia es grande, comprueba los números impresos y busca si falta un albarán antes de guardar.'),
  cap('reglas-local','Reglas de local','facturas/facturas','Contabilidad → Compras → Reglas de local',
    ['Dirección abre **Reglas de local**.','Pulsa **Añadir dirección** y elige titular. Escribe la calle y el número que aparecen en la dirección de entrega.','Selecciona el local y pulsa **Guardar reglas**.'],
    ['Añadir dirección','Quitar una regla'], 'En el próximo documento con esa dirección y titular, comprueba la propuesta en **Para qué local**.'),
  cap('compras-seguimiento','Compras · Seguimiento','facturas/seguimiento','Contabilidad → Compras → Seguimiento',
    ['Revisa los avisos agrupados.','Abre el aviso concreto y su original.','Corrige únicamente lo que figura en el original o anota el documento que falta.'],
    ['Avisos de documentos, previsión y extractos'], 'Comprueba el estado del aviso y que otros casos queden en su grupo.'),
  cap('compras-fiscal','Compras · Fiscal','facturas/fiscal','Contabilidad → Compras → Fiscal',
    ['Elige titular y periodo.','Comprueba el NIF del emisor, bases, tipos y cuotas de IVA con los originales.','Revisa diferencias y documentos incompletos antes de exportar.'],
    ['Selección de empresa y periodo','Libro fiscal y exportación'], 'Cuadra base más IVA con el total impreso y conserva el motivo de redondeos.'),
  cap('bancos','Bancos · Extractos y conciliación','bancos','Contabilidad → Bancos',
    ['Elige el mes arriba. La barra dice cuántos movimientos están hechos, con todas las cuentas juntas. Si falta un extracto, sale lo primero en rojo: pulsa **Subirlo** y elige todos los archivos juntos, en Excel y con el mes entero. El panel reconoce la cuenta de cada uno.','**Confirma lo que ya sabemos**: mira la lista, quita la marca de lo que no veas claro y confirma el resto de una vez.','**Dinos qué es este dinero**: una pregunta cada vez. Si hay varios movimientos iguales puedes contestarlos juntos. Si no lo sabes, pulsa **No lo sé, preguntar a Uriel**.','**Pide las facturas que faltan**: salen por proveedor cuando ha pasado un mes desde el recibo. Copia el texto, mándalo por correo y pulsa **Ya las he pedido**. Si avisa de que un importe se ha cobrado dos veces, pregúntaselo al proveedor.','**Tickets y compras por internet**: los tickets pequeños se buscan en el local y las facturas de internet se descargan de cada web.'],
    ['Deshacer lo último que has guardado','Buscar un movimiento por nombre o importe','Enlazar una factura desde **Buscar factura**','Cerrar un recibo sin factura, solo con motivo','Subir extracto','Ajustes y detalle por cuenta: reglas, plantillas, cuentas y meses antiguos'],
    'Vuelve a Bancos: la barra sube y la tarea terminada queda en verde.',
    'Los lunes a partir de las 10:00 llega un WhatsApp con los recibos de más de un mes que siguen sin factura. Los que marques como pedidos no se repiten.\n\nNOTA: Todo pago a un proveedor lleva factura. **No habrá factura** es solo para cuando sabes seguro que no va a llegar; queda escrito quién lo confirmó.',{legado:'bancos'}),
  cap('proveedores','Proveedores','proveedores','Contabilidad → Proveedores',
    ['Abre los avisos de proveedores sin categoría.','Consulta las líneas del original y revisa la categoría sugerida.','Usa **Asignar categoría** y guarda cuando esté aprobada. Antes de unir fichas, comprueba el mismo NIF.','En **Contactos, entregas y notas → Cómo llegan los documentos**, comprueba las casillas de factura mensual de tickets y factura que agrupa albaranes. En **Cómo se paga**, mira el titular, local, forma y plazo.'],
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
  cap('iva-trimestre','IVA soportado del trimestre','facturas/config','Contabilidad → Compras → ⚙ Configuración → IVA soportado del trimestre',
    ['Elige el titular, el trimestre y el año. En enero el panel propone solo el 4.º trimestre del año anterior; compruébalo antes de calcular.','Pulsa **Calcular**. Sale la base y la cuota por cada tipo de IVA (4, 10, 21 %) y el total.','Si aparece «facturas que cuentan en la cuota total pero aún no tienen el IVA desglosado», cotéjalas en [Compras → Fiscal](#facturas/fiscal) antes de pasar las cifras a la asesoría.'],
    ['Exportar a Excel (CSV con punto y coma y coma decimal)','Mismo cálculo que el libro fiscal'],
    'Las cifras tienen que coincidir con las del libro fiscal del mismo titular y trimestre. Si no coinciden, avisa a Dirección con la referencia.',
    'NOTA: Es solo el IVA SOPORTADO de las facturas de compra. No incluye tickets ni el IVA repercutido de las ventas, que también lleva el modelo 303. Lo presenta la asesoría.'),
  cap('borrar-duplicados','Borrar una compra o marcarla como repetida','facturas/facturas','Contabilidad → Compras → abrir la compra',
    ['Si es un documento repetido (la foto y el PDF de la misma factura, o el mismo papel dos veces), no la borres: usa **Posibles duplicados** o **Foto y PDF de la misma factura**. Se conserva el original y se puede deshacer.','Borra solo lo que no es una compra. Al pulsar **Borrar compra**, el panel comprueba antes si está conciliada con el banco, si tiene albaranes enlazados o si tiene abonos o tickets que dependen de ella.','Si te dice que no se puede, deshaz primero lo que indica (la conciliación en Bancos, el vínculo en «Facturas y sus albaranes» o el abono) y vuelve a intentarlo.'],
    ['Duplicado: se aparta de todos los totales, se conserva','Borrar: deja de existir, queda copia en la auditoría'],
    'La compra deja de contar en gastos, pagos e IVA. Dirección puede consultar la copia guardada en la auditoría.',
    'NOTA: Una factura conciliada con un cargo del banco no se puede apartar ni borrar hasta deshacer esa conciliación. Así el cargo nunca queda «conciliado con nada».'),
  cap('errores','Si algo falla','','Cualquier pantalla de Contabilidad',
    ['Lee el mensaje completo: dice qué ha pasado, si se ha guardado algo y qué hacer.','Si el mensaje trae una **referencia** como «E-7K2Q9», cópiala. Es un fallo interno y Dirección puede ver exactamente qué pasó con ella.','Si dice que no hay conexión o que el servidor no responde, espera un minuto y vuelve a intentarlo. No se guarda nada a medias.'],
    ['Errores con referencia (fallo interno)','Avisos sin referencia (algo que puedes corregir tú)'],
    'Tras corregir lo que indica el aviso, repite la acción y comprueba el resultado en la lista.',
    '## Mensajes frecuentes\n\n| Mensaje | Qué hacer |\n| --- | --- |\n| Mes de compras cerrado | El mes está cerrado. Los pagos sí se pueden registrar si la fecha del pago es de un mes abierto. Para cambiar la factura, Dirección tiene que reabrir el mes en Seguimiento → Cierre de mes. |\n| Tus permisos han cambiado | Dirección ha cambiado tu acceso. El panel se recarga solo con los permisos nuevos; si no, vuelve a entrar. |\n| Otra persona estaba cambiando lo mismo | Recarga la pantalla y repite la acción. |\n| Ya existe un registro igual | Busca el existente antes de crear otro. |\n| No tienes acceso a este módulo / local | Tu usuario no tiene ese permiso. Pídelo a Dirección. |\n| No es un PDF ni una foto | El archivo no es lo que parece. Vuelve a exportarlo o haz la foto otra vez. |'),
  cap('permisos-contabilidad','Quién puede hacer qué','','Contabilidad',
    ['Comprueba tu rol en la esquina inferior izquierda del panel.','Si no ves un apartado o una acción, es por tu rol, tus módulos o tu local.'],
    ['Dirección: todo, incluidas reglas de pago, reglas de local y precios de referencia','Contabilidad: Compras, Bancos, Proveedores, Productos, Inventarios y Analítica (según los módulos asignados)','Encargado: subir facturas de su local, inventario de su local sin precios ni valoración'],
    'Si te falta un permiso, Dirección lo asigna en Sistema → Usuarios. Quitar un módulo bloquea también su acceso directo, no solo el botón.',
    'NOTA: Los cambios de pago, de configuración de locales, de reglas de correo y grupos, los borrados de compras y de productos quedan registrados con quién y cuándo. Reabrir un mes cerrado es solo de Dirección. Al quitar un permiso o dar de baja a alguien, su sesión se corta en segundos.'),
  nominas
],['Revisa originales nuevos y avisos que bloqueen el trabajo.','Completa proveedores y productos. Revisa movimientos con el original a mano.','Comprueba cobertura de Bancos, libro fiscal y Nóminas según permisos.','Decide los cambios de forma de pago, los vínculos dudosos y los cierres.','1. Si una factura no aparece, comprueba local, fecha, estado y si sigue en Recepción.\n2. Si el banco no cuadra, revisa el extracto, el titular y las parejas.\n3. Si falta IVA, vuelve al cuadro de totales del original.','1. Compara la factura con su original en Compras.\n2. Comprueba proveedor y producto.\n3. Abre Bancos en la cuenta y mes correctos y revisa la propuesta.','**Base:** importe antes de impuestos. **IVA:** impuesto indicado en la factura. **Total:** importe final. **Albarán:** papel de la entrega. **Factura:** documento del cargo. **Abono:** descuento o devolución registrada con signo negativo. **Factura simplificada:** ticket. **Titular:** persona o empresa a la que se factura. **Local:** establecimiento al que corresponde la compra. **Vincular:** unir dos documentos. **Conciliar:** unir un movimiento del banco con el documento que explica el cargo o el abono.']);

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
