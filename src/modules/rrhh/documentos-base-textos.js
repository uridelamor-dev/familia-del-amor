// Los documentos que tiene que tener todo el mundo (dic 2026). Son la PRIMERA versión: en cuanto
// existen en la base manda lo que haya allí, y se corrigen desde Equipo → Documentos base.
// {empresa}, {nif}, {local}, {nombre} y {dni} los rellena el sistema para cada persona.
// «# » es un apartado y «- » un punto de lista.
const DERECHOS = `# Tus derechos
Puedes pedir ver tus datos, corregirlos, borrarlos, limitar su uso u oponerte escribiendo a info@la-tapeta.com. También puedes reclamar ante la Agencia Española de Protección de Datos (aepd.es).`;
const RESPONSABLE = `# Quién es el responsable
{empresa}, con NIF {nif}. Contacto: info@la-tapeta.com.`;

export const DOCUMENTOS_BASE = [
  { clave: "camaras", nombre: "Cámaras de videovigilancia", texto: `En {local} hay cámaras de videovigilancia. Graban imagen. No graban sonido.

${RESPONSABLE}

# Para qué se usan
- Para la seguridad de las personas, del local y de lo que hay en él.
- Para comprobar que se cumplen las obligaciones del trabajo. Si las imágenes muestran un incumplimiento, pueden usarse como prueba y dar lugar a medidas disciplinarias.

# Por qué se puede hacer
Por el interés legítimo de la empresa en la seguridad y por el control de la actividad laboral (artículo 20.3 del Estatuto de los Trabajadores y artículos 22 y 89 de la Ley Orgánica 3/2018).

# Dónde no hay cámaras
No hay cámaras en vestuarios, aseos, ni zonas de descanso o comedor del personal.

# Quién ve las imágenes
Solo Dirección y las personas que Dirección autorice. Se entregan a la policía, a los juzgados o a otras autoridades cuando la ley lo exige.

# Cuánto se guardan
30 días como máximo. Después se borran, salvo las que haya que conservar como prueba de un hecho concreto.

${DERECHOS}` },
  { clave: "foto_fichar", nombre: "Foto al fichar", texto: `Cuando se active en {local}, la tablet de fichar hará una foto al registrar la llegada y otra al registrar el final del turno. En los descansos no se guarda ninguna foto.

${RESPONSABLE}

# Para qué se usa
Para comprobar que cada persona ficha por sí misma. Si se comprueba que ha fichado otra persona, puede dar lugar a medidas disciplinarias.

# Por qué se puede hacer
Por el control del cumplimiento de la jornada (artículo 20.3 del Estatuto de los Trabajadores) y el interés legítimo de la empresa.

# Quién ve las fotos
Solo Dirección y Recursos Humanos. No se ceden a nadie, salvo obligación legal.

# Cuánto se guardan
30 días. Después se borran solas. Si se comprueba que fichó otra persona, queda anotado ese hecho, sin la foto.

# Lo que no se hace
No hay reconocimiento facial: ningún programa compara las caras.

${DERECHOS}` },
  { clave: "datos_personales", nombre: "Protección de tus datos personales", texto: `Para poder contratarte y pagarte, la empresa necesita tratar tus datos personales. Aquí se explica cuáles y para qué.

${RESPONSABLE}

# Qué datos se tratan
- Identificación y contacto: nombre, DNI o NIE, fecha de nacimiento, dirección, teléfono y correo.
- Contrato, nóminas y cuenta bancaria.
- Horarios, fichajes, vacaciones, permisos y bajas.
- Formación, carnets y talla de uniforme.

# Para qué y por qué
- Para gestionar el contrato, los horarios y el pago de la nómina: es necesario para cumplir el contrato.
- Para cumplir con la Seguridad Social, Hacienda, el registro de jornada y la prevención de riesgos: lo obliga la ley.
- Para organizar el trabajo y la seguridad del local: es interés legítimo de la empresa.

# A quién se comunican
A la Seguridad Social, Hacienda y otras administraciones, al banco para pagar la nómina, a la mutua y al servicio de prevención. También los tratan, por encargo de la empresa, la gestoría y los proveedores informáticos del programa interno, que puede alojarse en servidores fuera de la Unión Europea.

# Cuánto se guardan
Mientras trabajes aquí y, después, durante los plazos que marca la ley para atender posibles responsabilidades.

${DERECHOS}` },
  { clave: "confidencialidad", nombre: "Confidencialidad", texto: `En tu trabajo puedes ver información de clientes, de compañeros y de la empresa. Tienes que tratarla con cuidado.

# Qué es confidencial
- Los datos de los clientes: nombres, teléfonos, reservas, alergias y pagos.
- Los datos de los compañeros: teléfonos, horarios, sueldos y bajas.
- La información de {empresa}: ventas, precios de compra, proveedores, recetas y contraseñas.

# A qué te comprometes
- A usar esa información solo para trabajar.
- A no copiarla, no fotografiarla y no pasarla a nadie de fuera.
- A no publicar en redes imágenes de clientes o compañeros sin su permiso.
- A no compartir tu PIN de fichar ni tus contraseñas, ni usar los de otra persona.
- A avisar enseguida si pierdes información o crees que alguien ha entrado donde no debía.

# Cuando dejes la empresa
Devolverás lo que tengas de la empresa y seguirás guardando el secreto de lo que hayas conocido.

Este documento no limita tu derecho a hablar de tus propias condiciones de trabajo ni a denunciar un hecho ilegal.` },
  { clave: "normas", nombre: "Normas de trabajo", texto: `Estas son las normas básicas para trabajar en {local}. Completan tu contrato y el convenio. No los sustituyen.

# Horario y fichaje
- Consulta tu horario en Mi app.
- Ficha tú, con tu PIN, al llegar, en los descansos y al acabar.
- Si vas a llegar tarde o no puedes venir, avisa a tu encargado cuanto antes.
- Los cambios de turno los tiene que aprobar tu encargado.
- Pide las vacaciones y los permisos desde Mi app.

# Imagen e higiene
- Ven con el uniforme limpio y completo.
- Lávate las manos al empezar, después de ir al baño y siempre que cambies de tarea.
- No trabajes con alimentos si tienes vómitos, diarrea o heridas sin proteger: avisa a tu encargado.

# Alérgenos
- Si un cliente pregunta por alérgenos y no estás seguro, no contestes de memoria: consulta la ficha o a cocina.

# En el local
- Trata a clientes y compañeros con respeto. No se admite ningún tipo de acoso ni discriminación.
- El móvil personal, solo en los descansos, salvo una urgencia.
- No se puede trabajar bajo los efectos del alcohol o las drogas.
- Cobra y registra todas las ventas en la caja.
- Usa los equipos como te han enseñado. Si algo está roto o es peligroso, avisa y no lo uses.
- Si te haces daño, dilo en el momento, aunque parezca poca cosa.` },
];
