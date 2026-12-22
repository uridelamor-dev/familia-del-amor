import { ensureSchemaFotos } from "./fotos.js";
import { ensureSchemaOtraPersona } from "./otra-persona.js";
// Fichajes — esquema. Aditivo e idempotente, invocado desde initDB().
//
// ┌──────────────────────────────────────────────────────────────────────────┐
// │  fic_eventos ES INMUTABLE. No se hace UPDATE ni DELETE sobre ella, con   │
// │  una única excepción: marcar `anulado_por`. Corregir un fichaje es       │
// │  ESCRIBIR OTRA FILA, nunca cambiar la que había.                        │
// └──────────────────────────────────────────────────────────────────────────┘
//
// Por qué: el registro de jornada es la prueba que la ley obliga a conservar cuatro años
// (RD-ley 8/2019). Un registro que se puede editar no prueba nada — es exactamente lo que
// un inspector espera encontrar en uno falsificado. Que las correcciones sean filas nuevas,
// con motivo y con nombre, es lo que hace que el registro valga algo, y de paso protege al
// trabajador: nadie puede cambiarle una hora sin dejar rastro.
//
// Hay un test que lee server.js y falla si alguien escribe un UPDATE o un DELETE sobre esta
// tabla. No es documentación: es un candado.

export async function ensureSchemaFichajes(x) {
  // El hash verifica el fichaje; la copia cifrada solo la consulta Dirección/RR. HH.
  for (const col of [
    "pin_hash TEXT",
    "pin_visible_enc TEXT",
    "pin_temporal BOOLEAN DEFAULT FALSE",
    "pin_actualizado_en TEXT",
    "pin_intentos INTEGER DEFAULT 0",
    "pin_bloqueado_hasta TEXT",
    // Índice para saber QUIÉN es por su PIN, sin elegir antes el nombre (quiosco estilo
    // Skello). HMAC del PIN con una clave del servidor: rápido de buscar, y sirve para que dos
    // personas del mismo local no puedan tener el mismo PIN. Ver src/modules/fichajes/pin-unico.js.
    "pin_busqueda TEXT",
  ]) {
    await x.run(`ALTER TABLE users ADD COLUMN IF NOT EXISTS ${col}`);
  }
  await x.run(`CREATE INDEX IF NOT EXISTS idx_users_pin_busqueda ON users (pin_busqueda) WHERE pin_busqueda IS NOT NULL`);

  // Cuántos dígitos tiene el PIN de cada uno. NO es el PIN ni parte de él: es su LONGITUD,
  // y sirve para que el kiosco sepa cuándo está completo y entre solo, sin que nadie tenga
  // que buscar el botón «Entrar» con las manos mojadas.
  //
  // Sin esto había que elegir entre dos males: enviar a los 4 dígitos —y gastarle un intento
  // de los cinco a quien tiene el PIN de 6— o pedir siempre una pulsación más. Saber la
  // longitud quita el dilema.
  //
  // Que se sepa si un PIN es de 4 o de 6 no lo debilita de forma apreciable: el freno real
  // son los cinco intentos y el bloqueo, no la incertidumbre sobre cuántos dígitos tiene.
  await x.run(`ALTER TABLE users ADD COLUMN IF NOT EXISTS pin_len INTEGER`);

  // Día en que arranca el periodo de nómina. 1 = mes natural (lo habitual); 21 = del 21 al
  // 20, que también se usa mucho en hostelería. Es un ajuste por local, no una decisión que
  // haya que tomar para siempre: cambiarlo no toca ningún periodo ya cerrado.
  await x.run(`ALTER TABLE hor_config ADD COLUMN IF NOT EXISTS dia_inicio_periodo INTEGER NOT NULL DEFAULT 1`);

  // Grupo de WhatsApp al que se manda el cuadrante de este local. Se elige una vez y se
  // recuerda. Va aquí y no en `facturas_grupos` porque el grupo de las facturas es el de
  // los encargados y el del horario es el de todo el equipo: mandar el cuadrante al que no
  // es sería enseñárselo a quien no toca.
  await x.run(`ALTER TABLE hor_config ADD COLUMN IF NOT EXISTS wa_grupo_jid TEXT`);

  // ── Periodos laborales ─────────────────────────────────────────────────────
  // «Trabajó aquí entre estas dos fechas». NADA más: ni horas, ni áreas, ni sueldo — eso es
  // el contrato, que vive en `hor_contratos` y puede cambiar varias veces dentro del mismo
  // periodo. Confundirlos obligaría a cerrar el periodo cada vez que alguien pasa de 20 a 30
  // horas, y entonces su histórico diría que se fue y volvió cuatro veces.
  //
  // `fecha_baja` es el ÚLTIMO DÍA TRABAJADO, inclusive: el mismo convenio que `users` y que
  // `hor_contratos.hasta`.
  await x.run(`CREATE TABLE IF NOT EXISTS rrhh_periodos (
    id SERIAL PRIMARY KEY,
    worker_id INTEGER NOT NULL,
    local TEXT,
    fecha_alta TEXT NOT NULL,
    fecha_baja TEXT,
    motivo_baja TEXT,
    creado_en TEXT NOT NULL, creado_por TEXT,
    CHECK (fecha_baja IS NULL OR fecha_baja >= fecha_alta)
  )`);
  await x.run(`CREATE INDEX IF NOT EXISTS idx_rrhh_per ON rrhh_periodos (worker_id, fecha_alta)`);
  // UNA SOLA incorporación abierta por persona. Lo garantiza la base y no solo el código:
  // dos peticiones de recontratar a la vez pasan las dos la comprobación previa, y con dos
  // periodos abiertos la antigüedad depende de cuál se lea primero.
  await x.run(`CREATE UNIQUE INDEX IF NOT EXISTS idx_rrhh_per_abierto
    ON rrhh_periodos (worker_id) WHERE fecha_baja IS NULL`);

  // Franquicia de la bolsa: los minutos de desvío diario que no se le apuntan a nadie.
  //
  // Columna aparte de `tolerancia_min` A PROPÓSITO, aunque hoy las dos valgan 10. Aquella
  // decide si un fichaje se pinta como incidencia —un aviso— y esta decide horas que se
  // deben o se cobran. Compartirlas significaría que subir a 15 el aviso de «llegó tarde»
  // cambia sin querer lo que se le paga a la gente, y nadie relacionaría las dos cosas.
  await x.run(`ALTER TABLE hor_config ADD COLUMN IF NOT EXISTS tolerancia_bolsa_min INTEGER NOT NULL DEFAULT 10`);

  // ── Refuerzos ──────────────────────────────────────────────────────────────
  // Una necesidad puede ser de dos formas:
  //
  //   · TURNO COMPLETO: hereda las horas de su tramo (08-16, 16-00). Es el caso normal.
  //   · REFUERZO: una duración (4 h) dentro de una VENTANA (por ejemplo, las mañanas), y
  //     las horas concretas se deciden al planificar. Un refuerzo puede ser de 10 a 14 un
  //     día y de 11 a 15 otro, y eso no se puede expresar con una franja fija.
  //
  // La primera versión solo tenía lo primero, así que los refuerzos —que son la mitad de
  // la plantilla en fin de semana— no cabían en el modelo.
  for (const col of [
    "duracion_min INTEGER",          // si está, es refuerzo: esto es lo que dura
    "ventana_inicio_min INTEGER",    // y esta es la horquilla en la que puede caer
    "ventana_fin_min INTEGER",
    "etiqueta TEXT",                 // "Refuerzo mañana", para que se distinga en pantalla
  ]) {
    await x.run(`ALTER TABLE hor_necesidades ADD COLUMN IF NOT EXISTS ${col}`);
  }
  // El tramo deja de ser obligatorio: un refuerzo no pertenece a ninguno.
  await x.run(`ALTER TABLE hor_necesidades ALTER COLUMN tramo_id DROP NOT NULL`);

  // Tablets. El token viaja en la URL una sola vez; en la base solo su hash, como las
  // invitaciones del pulso.
  await x.run(`CREATE TABLE IF NOT EXISTS fic_dispositivos (
    id SERIAL PRIMARY KEY,
    local TEXT NOT NULL,
    nombre TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    activo BOOLEAN NOT NULL DEFAULT TRUE,
    ultimo_visto TEXT,
    creado_en TEXT NOT NULL,
    creado_por TEXT,
    revocado_en TEXT,
    revocado_por TEXT
  )`);
  // Otros locales cuya gente ficha en esta tablet (ver tablet-compartida.js).
  await x.run(`ALTER TABLE fic_dispositivos ADD COLUMN IF NOT EXISTS locales_extra JSONB NOT NULL DEFAULT '[]'::jsonb`);

  await x.run(`CREATE TABLE IF NOT EXISTS fic_eventos (
    id SERIAL PRIMARY KEY,
    worker_id INTEGER NOT NULL,
    local TEXT NOT NULL,
    tipo TEXT NOT NULL,
    ocurrido_en TEXT NOT NULL,
    epoch_ms BIGINT NOT NULL,
    dia_negocio TEXT NOT NULL,
    minuto_local INTEGER NOT NULL,
    origen TEXT NOT NULL DEFAULT 'kiosco',
    dispositivo_id INTEGER,
    autor TEXT,
    motivo TEXT,
    idempotencia_key TEXT UNIQUE,
    desfase_ms BIGINT,
    anulado_por INTEGER,
    creado_en TEXT NOT NULL,
    CHECK (tipo IN ('entrada','salida','pausa_inicio','pausa_fin')),
    CHECK (origen IN ('kiosco','kiosco_offline','manual','importado'))
  )`);
  await x.run(`CREATE INDEX IF NOT EXISTS idx_fic_ev_wk ON fic_eventos (worker_id, dia_negocio)`);
  await x.run(`CREATE INDEX IF NOT EXISTS idx_fic_ev_loc ON fic_eventos (local, dia_negocio)`);

  // El `local` que se guarda es el DEL DISPOSITIVO, no el de la ficha del trabajador: lo
  // que importa del registro es dónde se fichó de verdad.

  // Correcciones. Append-only, motivo OBLIGATORIO y autor: es lo que hace que un registro
  // editable siga valiendo como prueba. Apunta al evento que se anula y/o al que se añade;
  // ninguno de los dos se toca después.
  await x.run(`CREATE TABLE IF NOT EXISTS fic_correcciones (
    id SERIAL PRIMARY KEY,
    worker_id INTEGER NOT NULL,
    local TEXT NOT NULL,
    dia_negocio TEXT NOT NULL,
    accion TEXT NOT NULL,
    evento_anulado_id INTEGER,
    evento_nuevo_id INTEGER,
    motivo TEXT NOT NULL,
    autor TEXT NOT NULL,
    creado_en TEXT NOT NULL,
    CHECK (accion IN ('anadir','anular','sustituir')),
    CHECK (length(motivo) >= 5)
  )`);
  await x.run(`CREATE INDEX IF NOT EXISTS idx_fic_corr ON fic_correcciones (worker_id, dia_negocio)`);

  // Proyección de la jornada: RECALCULABLE. Nada de lo que hay aquí es fuente de verdad
  // salvo `min_validado` y su firma — el resto sale de fic_eventos y de hor_asignaciones
  // y se puede volver a calcular en cualquier momento.
  //
  // `min_planificado` y `min_fichado` viven en columnas SEPARADAS y jamás se copian el uno
  // en el otro. La diferencia entre ambos es la única señal de si el cuadrante es realista.
  await x.run(`CREATE TABLE IF NOT EXISTS fic_jornadas (
    id SERIAL PRIMARY KEY,
    worker_id INTEGER NOT NULL,
    local TEXT NOT NULL,
    dia_negocio TEXT NOT NULL,
    semana_id INTEGER,
    min_planificado INTEGER NOT NULL DEFAULT 0,
    min_fichado INTEGER NOT NULL DEFAULT 0,
    min_pausa INTEGER NOT NULL DEFAULT 0,
    min_validado INTEGER,
    firma_eventos TEXT,
    validado_en TEXT,
    validado_por TEXT,
    validado_nota TEXT,
    incidencias TEXT,
    requiere_revision BOOLEAN NOT NULL DEFAULT FALSE,
    calculado_en TEXT NOT NULL,
    UNIQUE (worker_id, dia_negocio)
  )`);
  await x.run(`CREATE INDEX IF NOT EXISTS idx_fic_jor_loc ON fic_jornadas (local, dia_negocio)`);
  await x.run(`CREATE INDEX IF NOT EXISTS idx_fic_jor_rev ON fic_jornadas (local, requiere_revision) WHERE requiere_revision`);

  // Bolsa de horas. LIBRO DE MOVIMIENTOS: no hay ninguna columna `saldo` en ninguna parte.
  // El saldo es SUM(minutos) —de todas las filas, sin filtros— y siempre se puede señalar de
  // dónde sale cada minuto. Corregir no modifica ninguna fila: se escribe un contra-asiento
  // y luego el movimiento nuevo, y los tres se quedan.
  //
  // Esta tabla es 100 % append-only: no tiene ni una sola columna que se actualice, ni
  // siquiera `anulado_por`. Un movimiento que ya no debe contar tiene enfrente otro que lo
  // compensa; tener además una marca de estado permitía descontarlo dos veces.
  await x.run(`CREATE TABLE IF NOT EXISTS fic_bolsa_movimientos (
    id SERIAL PRIMARY KEY,
    worker_id INTEGER NOT NULL,
    local TEXT NOT NULL,
    dia TEXT,
    periodo TEXT NOT NULL,
    concepto TEXT NOT NULL,
    minutos INTEGER NOT NULL,
    clave_idem TEXT NOT NULL UNIQUE,
    referencia_id INTEGER,
    nota TEXT,
    autor TEXT NOT NULL,
    creado_en TEXT NOT NULL,
    CHECK (concepto IN ('jornada','ajuste','contra','liquidacion','arrastre'))
  )`);
  await x.run(`CREATE INDEX IF NOT EXISTS idx_fic_bolsa_wk ON fic_bolsa_movimientos (worker_id, periodo)`);
  await x.run(`CREATE INDEX IF NOT EXISTS idx_fic_bolsa_loc ON fic_bolsa_movimientos (local, periodo)`);

  // Lo que hizo falta para cerrar el circuito: pagar las horas, devolverlas con descanso y
  // deshacer una de las dos si se registró por error. TODO es aditivo — ni una fila vieja se
  // toca — porque un movimiento de bolsa es la prueba de lo que se le debe a una persona.
  //
  //   · `dif_min` y `tolerancia_min` guardan la diferencia BRUTA del día y la franquicia que
  //     se le aplicó. Sin ellas, dentro de tres años un +15 sería un número sin explicación:
  //     no se podría saber si venía de 25 con franquicia de 10 o de 15 sin franquicia. Se
  //     rellenan al escribir, así que cambiar la franquicia mañana no reescribe el pasado.
  //   · `fecha_efectiva` es cuándo se pagó de verdad («en la nómina del 15»), distinta de
  //     `creado_en`, que es cuándo se registró y no lo toca nadie.
  //   · `saldo_antes` es lo que la persona que lo autorizó tenía delante. NO es la fuente de
  //     verdad del saldo —esa sigue siendo SUM(minutos)— sino la prueba de qué confirmó.
  for (const col of ["dif_min INTEGER", "tolerancia_min INTEGER", "fecha_efectiva TEXT", "saldo_antes INTEGER"]) {
    await x.run(`ALTER TABLE fic_bolsa_movimientos ADD COLUMN IF NOT EXISTS ${col}`);
  }

  // El CHECK de conceptos se rehace con la lista ampliada. Es seguro por construcción: los
  // valores que ya hay estaban obligados por el CHECK anterior, cuya lista es un
  // SUBCONJUNTO de la nueva, así que ninguna fila existente puede incumplirlo. No se
  // renombra ni se convierte ningún concepto antiguo — `liquidacion` y `arrastre` siguen
  // siendo válidos aunque hoy no los escriba nadie.
  await x.run(`DO $$
    DECLARE c text;
    BEGIN
      FOR c IN SELECT conname FROM pg_constraint
                WHERE conrelid = 'fic_bolsa_movimientos'::regclass AND contype = 'c'
                  AND pg_get_constraintdef(oid) LIKE '%concepto%'
      LOOP EXECUTE format('ALTER TABLE fic_bolsa_movimientos DROP CONSTRAINT %I', c); END LOOP;
    END $$`);
  await x.run(`ALTER TABLE fic_bolsa_movimientos ADD CONSTRAINT fic_bolsa_conceptos
    CHECK (concepto IN ('jornada','ajuste','contra','liquidacion','arrastre','pago','compensacion','reversion','semana'))`);

  // Horas de la bolsa pasadas a días de vacaciones. El encargado PROPONE y Dirección aprueba;
  // al aprobar se escriben las dos patas (salida de la bolsa y ajuste de vacaciones) y sus ids
  // quedan aquí, para poder deshacerlo exactamente.
  await x.run(`CREATE TABLE IF NOT EXISTS fic_bolsa_vacaciones (
    id SERIAL PRIMARY KEY,
    worker_id INTEGER NOT NULL,
    local TEXT,
    anio INTEGER NOT NULL,
    minutos INTEGER NOT NULL CHECK (minutos > 0),
    dias NUMERIC(5,1) NOT NULL CHECK (dias > 0),
    estado TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente','aprobada','rechazada','deshecha')),
    nota TEXT,
    propuesto_por TEXT NOT NULL, propuesto_en TEXT NOT NULL,
    resuelto_por TEXT, resuelto_en TEXT,
    movimiento_id INTEGER, ajuste_id INTEGER
  )`);
  await x.run(`CREATE INDEX IF NOT EXISTS idx_fic_bolsa_vac ON fic_bolsa_vacaciones (worker_id, estado)`);

  // Un movimiento no puede deshacerse dos veces. El índice lo garantiza en la base, no solo
  // en el código: dos pestañas pulsando «deshacer» a la vez pasan las dos la comprobación
  // previa, y sin esto se devolverían las horas por duplicado.
  await x.run(`CREATE UNIQUE INDEX IF NOT EXISTS idx_fic_bolsa_reversion
    ON fic_bolsa_movimientos (referencia_id) WHERE concepto = 'reversion'`);

  // Cierre de periodo. Un periodo cerrado no admite fichajes nuevos ni correcciones: sin
  // esto, corregir un día de marzo en noviembre cambiaría una nómina ya pagada sin que
  // nadie se entere. Reabrir se puede, pero deja rastro.
  await x.run(`CREATE TABLE IF NOT EXISTS fic_cierres (
    id SERIAL PRIMARY KEY,
    local TEXT NOT NULL,
    etiqueta TEXT NOT NULL,
    desde TEXT NOT NULL,
    hasta TEXT NOT NULL,
    resumen TEXT,
    hash TEXT,
    cerrado_en TEXT NOT NULL,
    cerrado_por TEXT NOT NULL,
    reabierto_en TEXT,
    reabierto_por TEXT,
    reabierto_motivo TEXT
  )`);
  // Hasta qué domingo ha revisado RR. HH. la bolsa: es lo que ve el trabajador en Mi app.
  // Solo se añade: una corrección hacia atrás es otra fila, y manda la última.
  await x.run(`CREATE TABLE IF NOT EXISTS fic_bolsa_revision (
    id SERIAL PRIMARY KEY,
    local TEXT NOT NULL,
    hasta TEXT NOT NULL,
    revisado_en TEXT NOT NULL,
    revisado_por TEXT NOT NULL
  )`);
  await x.run(`CREATE INDEX IF NOT EXISTS idx_fic_bolsa_revision ON fic_bolsa_revision (local, id)`);
  // Un solo cierre vivo por local y periodo; los reabiertos dejan de contar.
  await x.run(`CREATE UNIQUE INDEX IF NOT EXISTS idx_fic_cierre_vivo
               ON fic_cierres (local, etiqueta) WHERE reabierto_en IS NULL`);

  await x.run(`CREATE TABLE IF NOT EXISTS fic_auditoria (
    id SERIAL PRIMARY KEY,
    entidad TEXT NOT NULL,
    entidad_id INTEGER,
    accion TEXT NOT NULL,
    local TEXT,
    worker_id INTEGER,
    autor TEXT NOT NULL,
    detalle TEXT,
    creado_en TEXT NOT NULL
  )`);
  await x.run(`CREATE INDEX IF NOT EXISTS idx_fic_aud ON fic_auditoria (entidad, entidad_id)`);
  await x.run(`CREATE INDEX IF NOT EXISTS idx_fic_aud_t ON fic_auditoria (creado_en)`);

  // BLINDAJE EN LA BASE. Hasta aquí la inmutabilidad del registro de jornada y de la bolsa la
  // garantizaba el código (y unos tests que lo leen). Esto la garantiza la propia base: ni un
  // script, ni una consola, ni un cambio futuro descuidado pueden reescribir un fichaje o un
  // movimiento de bolsa. Lo único que se admite es lo que el código ya hace: marcar UNA VEZ
  // `anulado_por` en un fichaje (la corrección es otra fila, con motivo y autor).
  // No cambia datos ni columnas: solo añade funciones y disparadores, y se puede repetir.
  await x.run(`CREATE OR REPLACE FUNCTION fic_eventos_inmutable() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Registro de jornada: un fichaje no se borra (se anula con una corrección)';
  END IF;
  IF OLD.anulado_por IS NOT NULL
     OR (to_jsonb(NEW) - 'anulado_por') IS DISTINCT FROM (to_jsonb(OLD) - 'anulado_por') THEN
    RAISE EXCEPTION 'Registro de jornada: un fichaje no se modifica (solo se marca anulado una vez)';
  END IF;
  RETURN NEW;
END $$`);
  await x.run(`DROP TRIGGER IF EXISTS fic_eventos_inmutable ON fic_eventos`);
  await x.run(`CREATE TRIGGER fic_eventos_inmutable BEFORE UPDATE OR DELETE ON fic_eventos
    FOR EACH ROW EXECUTE FUNCTION fic_eventos_inmutable()`);

  await x.run(`CREATE OR REPLACE FUNCTION fic_solo_anadir() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '%: solo se pueden añadir filas (% no permitido)', TG_TABLE_NAME, TG_OP;
END $$`);
  await x.run(`DROP TRIGGER IF EXISTS fic_bolsa_solo_anadir ON fic_bolsa_movimientos`);
  await x.run(`CREATE TRIGGER fic_bolsa_solo_anadir BEFORE UPDATE OR DELETE ON fic_bolsa_movimientos
    FOR EACH ROW EXECUTE FUNCTION fic_solo_anadir()`);
  // TRUNCATE no dispara los de fila: va aparte, para las dos tablas.
  await x.run(`DROP TRIGGER IF EXISTS fic_eventos_sin_truncate ON fic_eventos`);
  await x.run(`CREATE TRIGGER fic_eventos_sin_truncate BEFORE TRUNCATE ON fic_eventos
    FOR EACH STATEMENT EXECUTE FUNCTION fic_solo_anadir()`);
  await x.run(`DROP TRIGGER IF EXISTS fic_bolsa_sin_truncate ON fic_bolsa_movimientos`);
  await x.run(`CREATE TRIGGER fic_bolsa_sin_truncate BEFORE TRUNCATE ON fic_bolsa_movimientos
    FOR EACH STATEMENT EXECUTE FUNCTION fic_solo_anadir()`);

  // Foto al fichar (apagada por local; se borra a los 30 días).
  await ensureSchemaFotos(x);
  // «Fichó otra persona»: la marca queda aunque la foto se borre.
  await ensureSchemaOtraPersona(x);
}
