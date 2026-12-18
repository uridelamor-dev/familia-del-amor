// CORTAR SESIONES AL CAMBIAR PERMISOS O DAR DE BAJA (decisión de Dirección, 18 dic 2026; S-G4).
//
// Los permisos viajan dentro del token (8 h). Antes, quitar un módulo, cambiar el rol o dar de
// baja a alguien no surtía efecto hasta que el token caducaba. Ahora cada usuario tiene un
// `token_version` que la BASE sube sola (trigger) cuando cambia algo que afecta al acceso, y el
// token lleva la versión con la que se emitió (`tv`). Si no coinciden, el token ya no vale.
//
// Sin dependencias y sin consultar la base en cada petición: una copia en memoria de
// (id → versión, activo) que se refresca cada pocos segundos. El retraso máximo es ese intervalo.
//
// Lo que NO hace, a propósito:
// - No echa a nadie al desplegar: los tokens antiguos no llevan `tv` y cuentan como versión 0,
//   que es la que tienen todos al crear la columna.
// - No bloquea a usuarios que aún no están en la copia (recién creados): se comprueban en la
//   siguiente vuelta.
// - `/api/auth/me` no exige versión al día: es la puerta para recibir un token nuevo con los
//   permisos de AHORA (si la cuenta sigue activa). Así un cambio de permisos no obliga a
//   volver a escribir la contraseña: el panel renueva el token y recarga.

export const SESIONES_SCHEMA = `
ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 0;
CREATE OR REPLACE FUNCTION users_subir_token_version() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF (OLD.rol, OLD.modulos, OLD.local, OLD.locales_extra, OLD.activo, OLD.password_hash, OLD.fecha_baja)
     IS DISTINCT FROM
     (NEW.rol, NEW.modulos, NEW.local, NEW.locales_extra, NEW.activo, NEW.password_hash, NEW.fecha_baja)
  THEN NEW.token_version := COALESCE(OLD.token_version, 0) + 1; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS users_token_version ON users;
CREATE TRIGGER users_token_version BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION users_subir_token_version();
`;

/**
 * @param {object} o
 * @param {() => Promise<Array<{id:number, token_version:number, activo:boolean}>>} o.leer filas ya evaluadas
 */
export function crearControlSesiones({ leer }) {
  let copia = new Map();
  let cargada = false;
  async function refrescar() {
    try {
      const filas = await leer();
      const nueva = new Map();
      for (const f of filas) nueva.set(Number(f.id), { tv: Number(f.token_version) || 0, activo: !!f.activo });
      copia = nueva; cargada = true;
    } catch (e) {
      // Si la base no contesta se conserva la copia anterior: mejor una vuelta de retraso que
      // dejar pasar a todo el mundo o echar a todo el mundo.
      console.error("[sesiones] no se pudo refrescar:", e.message);
    }
  }
  /** null si el token vale; si no, la respuesta 401 que hay que dar. */
  function comprobar(payload, ruta = "") {
    if (!cargada || !payload || payload.id == null) return null;
    const e = copia.get(Number(payload.id));
    if (!e) return null;
    if (!e.activo) return { ok: false, codigo: "cuenta_inactiva", error: "Esta cuenta ya no está activa. Habla con tu responsable." };
    if (ruta === "/api/auth/me") return null;
    // Solo un token MÁS VIEJO que la versión guardada se rechaza. Uno más nuevo significa que la
    // copia aún no se ha refrescado (p. ej. justo después de cambiar la propia contraseña).
    if ((Number(payload.tv) || 0) < e.tv) return { ok: false, codigo: "permisos_cambiados", error: "Tus permisos han cambiado. El panel se va a actualizar.", accion: "Si no se actualiza solo, vuelve a entrar." };
    return null;
  }
  const version = (id) => copia.get(Number(id))?.tv ?? 0;
  return { refrescar, comprobar, version, get cargada() { return cargada; } };
}
