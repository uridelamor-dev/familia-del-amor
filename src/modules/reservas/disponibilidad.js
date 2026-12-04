// Confirmado por dirección el 26/11/2026: apertura 08–24; reservas 09–23.
export const LOCALES_RESERVA = ['La Tapeta - Blanes','La Tapeta - Lloret','La Tapeta - Girona','Cooperativa - Blanes','Can Mateu - Tordera','La Tapa Ibérica - Tordera',"Botiga d'en Mateu - Tordera",'Tribeca - Palafolls'];
export const CIERRES_NAVIDAD = Object.freeze({
  '2026-12-24': '16:00',
  '2026-12-25': '00:00',
  '2026-12-31': '16:00',
  '2027-01-01': '00:00',
});
export const HORARIO_NAVIDAD_SARA = 'Horario especial confirmado por Dirección para todos los locales: 24 y 31 de diciembre de 2026, cerrados desde las 16:00 inclusive; 25 de diciembre de 2026 y 1 de enero de 2027, cerrados todo el día. No se admiten reservas en esas franjas.';

export function cierreNavidad(dia, hora) {
  const limite = CIERRES_NAVIDAD[dia];
  if (limite === '00:00') return true;
  if (!limite || typeof hora !== 'string') return false;
  const partes=hora.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  return Boolean(partes && partes[1].padStart(2,'0')+':'+partes[2]>=limite);
}

export function avisoCierreNavidad(dia) {
  return CIERRES_NAVIDAD[dia] === '00:00'
    ? 'Ese día todos los locales están cerrados.'
    : 'Ese día todos los locales cierran a las 16:00.';
}

export function respuestaHorarioNavidad(texto, idioma, hoy) {
  if (!/\b(?:obert[sa]?|tancat[sa]?|tanqueu|sopar|dinar|abiert[oa]s?|abr[ií]s|cerrad[oa]s?|cerr[aá]is|cenar|comer|open|closed|dinner|lunch)\b/i.test(texto)) return null;
  const fechas=[...String(texto).matchAll(/\b(\d{1,2})(?:\s*[/.-]\s*(\d{1,2})(?:\s*[/.-]\s*(\d{2,4}))?|\s+(?:de\s+)?(desembre|diciembre|december|gener|enero|january)(?:\s+(?:de\s+)?(\d{4}))?)(?!\d)/gi)];
  if (fechas.length!==1) return null;
  const [,dia,mes,ano,mesNombre,anoEscrito]=fechas[0];
  const m=mes?Number(mes):/^(desembre|diciembre|december)$/i.test(mesNombre)?12:1;
  const [anoHoy,mesHoy]=hoy.split('-').map(Number);
  const anio=parseInt(ano||anoEscrito||String(anoHoy+(m<mesHoy?1:0)),10);
  const clave=[anio<100?anio+2000:anio,String(m).padStart(2,'0'),String(dia).padStart(2,'0')].join('-');
  const limite=CIERRES_NAVIDAD[clave];
  if (!limite || clave<hoy) return null;
  const diaCompleto=limite==='00:00';
  const textos={
    ca:diaCompleto?'Aquell dia tots els locals estaran tancats.':'Aquell dia tots els locals tanquen a les 16 h. Al vespre no hi haurà servei de sopar.',
    es:diaCompleto?'Ese día todos los locales estarán cerrados.':'Ese día todos los locales cierran a las 16:00. No habrá servicio de cena.',
    en:diaCompleto?'All our venues will be closed that day.':'All our venues close at 4 pm that day. There will be no dinner service.',
  };
  return textos[idioma]||textos.es;
}

export function horarioConfirmado(local) {
  if (!LOCALES_RESERVA.includes(local)) return undefined;
  return {semana:Object.fromEntries([1,2,3,4,5,6,7].map(d=>[d,local==='Tribeca - Palafolls' && d===2 ? [] : [['08:00','24:00']]]))};
}
// Horarios confirmados por local; los días ISO son 1=lunes … 7=domingo.
// Las franjas son [apertura, cierre): no se admite entrar a la hora de cierre.
export function horasDisponibles({dia, horario, bloqueado=false, ahora=new Date()}) {
  const invalid = {ok:false, horas:[], mensaje:'Elige una fecha válida.'};
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dia))) return invalid;
  const date = new Date(dia+'T12:00:00Z');
  if (!Number.isFinite(+date) || date.toISOString().slice(0,10)!==dia) return invalid;
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Madrid',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(ahora).map(p=>[p.type,p.value]));
  const hoy = `${parts.year}-${parts.month}-${parts.day}`, hora = `${parts.hour}:${parts.minute}`;
  if (dia<hoy) return invalid;
  if (cierreNavidad(dia)) return {ok:true,horas:[],mensaje:avisoCierreNavidad(dia)};
  if (bloqueado) return {ok:true,horas:[],mensaje:'Este día el local no admite reservas.'};
  const dow = date.getUTCDay() || 7;
  const franjas = horario?.fechas?.[dia] ?? horario?.semana?.[dow];
  if (!Array.isArray(franjas)) return {ok:false,horas:[],mensaje:'El horario de este local está pendiente de confirmar. Contacta con el local para reservar.'};
  const min = v => /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? Number(v.slice(0,2))*60+Number(v.slice(3)) : v==='24:00' ? 1440 : NaN;
  if (franjas.some(f=>!Array.isArray(f)||f.length!==2||!Number.isFinite(min(f[0]))||!Number.isFinite(min(f[1]))||min(f[0])>=min(f[1]))) return {ok:false,horas:[],mensaje:'No podemos confirmar el horario de este local. Contacta con el local.'};
  const horas=[];
  for(let m=540;m<=1380;m+=30){
    const h=`${String(Math.floor(m/60)).padStart(2,'0')}:${String(m%60).padStart(2,'0')}`;
    if (!cierreNavidad(dia,h) && (dia>hoy || h>hora) && franjas.some(([a,b])=>m>=min(a)&&m<min(b))) horas.push(h);
  }
  return {ok:true,horas,mensaje:horas.length?'':'No hay horas disponibles para este día.'};
}
