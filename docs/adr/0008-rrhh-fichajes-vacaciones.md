# ADR 0008 — RR.HH.: fichajes sin carreras, vacaciones como libro y aprobación de Dirección

- **Estado:** aceptado (18 dic 2026), pendiente de publicar. Arranque de fichajes: 1 ene 2027.
- **Contexto:** auditoría de RR.HH. con `docs/estandares/checklist-modulo.md` (`docs/rrhh/REGISTRO.md`).

## Decisiones
1. **Un fichaje = una transacción con candado por persona.** Leer el estado del día y escribir
   (incluido el cierre automático de la pausa) van juntos. Evita salidas dobles y pausas después
   de la salida cuando hay dos tablets o dos toques.
2. **El PIN se comprueba serializado por persona** (`FOR UPDATE`): el bloqueo de 5 fallos se
   cumple aunque lleguen 40 intentos a la vez.
3. **Cupo por tableta, no por IP**, y un 429 nunca pierde el fichaje: la tablet lo guarda y lo
   envía después con su hora (marcado diferido).
4. **Un diferido solo vale dentro de la sesión del PIN** que lo respalda (±10 min).
5. **La bolsa compara la decisión, no la regla:** revalidar un día con otros minutos genera
   contra-asiento y movimiento nuevo; cambiar la franquicia no recalcula el pasado (`dif_min`).
6. **Vacaciones como libro:** no hay columna de saldo; los contadores salen de las ausencias
   aprobadas y de ajustes de Dirección (append-only, con motivo). Reglas: 30 naturales + 2 AP en
   locales, 22 laborables + 1 AP en oficina, arrastre sin tope, proporcional, desde 2027.
7. **Vacaciones, permisos y asuntos propios los aprueba solo Dirección.**
8. **Sin local asignado = ningún local.**

## Pendiente de validar (gestoría / abogado)
Prorrateo de vacaciones; arrastre sin tope de días de vacaciones (art. 38 ET); festivos de la oficina; franquicia diaria de 10 min en la bolsa frente al
convenio; contenido mínimo del registro para la Inspección; acceso de los representantes; PIN
legible por Dirección (`pin_visible_enc`) y su efecto en el valor probatorio.

## Vuelta atrás
Todo es código salvo dos piezas aditivas: `rrhh_vacaciones_ajustes` y
`rrhh_datos_alta.vacaciones_modalidad`. No hay migraciones destructivas.
