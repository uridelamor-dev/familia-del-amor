import { mensajeAcceso } from "../usuarios/envio-acceso.js";
export const ACCESO_SCHEMA = `ALTER TABLE rrhh_confirmaciones ADD COLUMN IF NOT EXISTS acceso_envio TEXT;
ALTER TABLE rrhh_confirmaciones ADD COLUMN IF NOT EXISTS acceso_intento_en TIMESTAMPTZ;`;
// Mismo mensaje que el botón «Enviar acceso por WhatsApp» de la ficha, con la bienvenida delante
// (dic 2026: lleva a Mi app, no al panel).
export function mensajeAccesoInicial(d){
 return mensajeAcceso({...d,bienvenida:true});
}
// La cola solo guarda estado e identidad, nunca contraseñas ni PIN en claro.
// Reclamar antes de enviar evita duplicados entre procesos. Un envío incierto no se repite.
export function crearEnvioAccesos({pool,listo,credenciales,enviar}){
 let ocupado=false;
 return async function procesar(){
  if(ocupado||!listo())return;
  ocupado=true;
  try{
   await pool.query("UPDATE rrhh_confirmaciones SET acceso_envio='revisar' WHERE acceso_envio='enviando' AND acceso_intento_en<NOW()-INTERVAL '5 minutes'");
   const {rows:[r]}=await pool.query(`UPDATE rrhh_confirmaciones SET acceso_envio='enviando',acceso_intento_en=NOW() WHERE id=(
    SELECT id FROM rrhh_confirmaciones WHERE estado='confirmada' AND acceso_envio='pendiente' ORDER BY id FOR UPDATE SKIP LOCKED LIMIT 1
   ) AND acceso_envio='pendiente' RETURNING id,worker_id,datos`);
   if(!r)return;
   let estado='revisar';
   try{
    const d=await credenciales(r.worker_id);
    if(d&&d.username===r.datos.username&&d.telefono===r.datos.telefono&&d.password&&d.pin){
     await enviar(d.telefono,mensajeAccesoInicial(d),{tipoMensaje:'rrhh_acceso_inicial',interno:true});
     estado='enviado';
    }
   }catch{} // No registrar excepciones que puedan contener el mensaje o sus credenciales.
   await pool.query('UPDATE rrhh_confirmaciones SET acceso_envio=$1 WHERE id=$2',[estado,r.id]);
  }finally{ocupado=false;}
 };
}
