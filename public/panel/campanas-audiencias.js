/* Audiencias: grupos de clientes con nombre para no elegir los filtros cada vez (24 dic 2026, pedido de Uriel).
 * «Han reservado en los últimos 3 meses» se guarda como tal y no como dos fechas: si no, en marzo seguiría
 * buscando a los de Navidad. Se convierte en fechas al usarla (audFiltros). */
const AUD_QUIEN=[
 ['','Todos los clientes'],
 ['reservo:30','Han reservado en el último mes'],
 ['reservo:90','Han reservado en los últimos 3 meses'],
 ['reservo:180','Han reservado en los últimos 6 meses'],
 ['reservo:365','Han reservado en el último año'],
 ['sinvenir:90','Hace más de 3 meses que no vienen'],
 ['sinvenir:180','Hace más de 6 meses que no vienen'],
 ['cumple','Cumplen años este mes'],
];
function audFiltros(guardado={},hoy=todayStr()){
 const {quien,...f}=guardado||{};
 const [que,dias]=String(quien||'').split(':'),fecha=()=>addDaysStr(hoy,-Number(dias));
 if(que==='reservo')Object.assign(f,{reservo_from:fecha(),reservo_to:hoy});
 if(que==='sinvenir')f.sin_venir_desde=fecha();
 if(que==='cumple')f.cumple_mes=1;
 return f;
}
function audOpciones(sel=''){
 return `<option value="">Todos los clientes</option>${(CAMP.audiencias||[]).map(a=>`<option value="${a.id}" ${String(a.id)===String(sel)?'selected':''}>${esc(a.nombre)}</option>`).join('')}<option value="nueva">+ Crear audiencia nueva…</option>`;
}
/** Abre la ventana. `alGuardar(audiencia)` recibe la que se acaba de crear. */
function audNueva(alGuardar){
 const ov=modal('Crear audiencia',`<form id="audF" style="display:grid;gap:14px">
  <div class="field"><label for="audNom">Nombre</label><input id="audNom" name="nombre" maxlength="80" placeholder="Ej. Clientes de Lloret" required></div>
  <div class="field"><label for="audLoc">Local</label><select id="audLoc" name="local">${opcionesLocal('',{vacio:'Todos los locales'})}</select></div>
  <div class="field"><label for="audQui">Quiénes</label><select id="audQui" name="quien">${AUD_QUIEN.map(([v,t])=>`<option value="${v}">${t}</option>`).join('')}</select></div>
  <details><summary>Más filtros</summary><div class="form-grid" style="margin-top:12px">
   <div class="field"><label for="audPob">Población</label><input id="audPob" name="poblacion" placeholder="Ej. Blanes"></div>
   <div class="field"><label for="audGen">Género</label><select id="audGen" name="genero"><option value="">Todos</option><option value="hombre">Hombres</option><option value="mujer">Mujeres</option></select></div>
   <div class="field"><label for="audIdi">Idioma</label><select id="audIdi" name="idioma"><option value="">Cualquiera</option><option value="es">Castellano</option><option value="ca">Catalán</option><option value="fr">Francés</option><option value="en">Inglés</option></select></div>
  </div></details>
  <p id="audN" class="promo-note" role="status" style="margin:0">Contando…</p>
  <div style="display:flex;gap:8px;justify-content:flex-end"><button type="button" class="btn" data-close>Cancelar</button><button class="btn primary" id="audOk">Guardar y usar</button></div></form>`);
 const form=ov.querySelector('#audF'),n=ov.querySelector('#audN');let vuelta=0,espera=null;
 const datos=()=>{const {nombre,...f}=Object.fromEntries(new FormData(form).entries());return {nombre:nombre.trim(),filtros:Object.fromEntries(Object.entries(f).filter(([,v])=>String(v).trim()!==''))};};
 const contar=async()=>{
  const v=++vuelta;n.textContent='Contando…';
  try{const j=await apiSend('POST','/api/campanas/preview',construirSegmento(audFiltros(datos().filtros)));
   if(v!==vuelta||!ov.isConnected)return;
   n.innerHTML=Number(j.enviables)?`Hoy son <b>${num(j.enviables)}</b> cliente${Number(j.enviables)===1?'':'s'}.`:'Ahora mismo no hay ningún cliente así.';
  }catch{if(v===vuelta)n.textContent='No se ha podido contar. Puedes guardarla igualmente.';}
 };
 form.addEventListener('input',e=>{if(e.target.name==='nombre')return;clearTimeout(espera);espera=setTimeout(contar,350);});
 form.addEventListener('submit',async e=>{
  e.preventDefault();const d=datos();if(!d.nombre)return toast('Ponle un nombre');
  if((CAMP.audiencias||[]).some(a=>a.nombre.toLowerCase()===d.nombre.toLowerCase()))return toast('Ya hay una audiencia con ese nombre');
  const b=ov.querySelector('#audOk');b.disabled=true;
  try{const j=await apiSend('POST','/api/audiencias',d);CAMP.audiencias=await apiOptional('/api/audiencias')||[];ov.remove();toast('Audiencia guardada ✅');alGuardar(CAMP.audiencias.find(a=>String(a.id)===String(j.id)));}
  catch(err){toast('Error: '+err.message);b.disabled=false;}
 });
 contar();ov.querySelector('#audNom').focus();
}
/** El desplegable del asistente: elegir una, crear otra o borrar la elegida. `aplicar(filtros)` rellena el paso 1. */
function audConectar(ov,aplicar){
 const sel=ov.querySelector('#campAud'),quitar=ov.querySelector('#campAudDel');let antes='';
 const poner=a=>{antes=a?String(a.id):'';sel.innerHTML=audOpciones(antes);sel.value=antes;quitar.style.display=a?'':'none';let f={};try{f=JSON.parse(a?.filtros_json||'{}');}catch{/* */}aplicar(audFiltros(f));};
 sel.addEventListener('change',()=>{
  if(sel.value==='nueva'){sel.value=antes;return audNueva(a=>{if(a&&ov.isConnected)poner(a);});}
  poner((CAMP.audiencias||[]).find(a=>String(a.id)===sel.value));
 });
 quitar.addEventListener('click',async()=>{
  const a=(CAMP.audiencias||[]).find(x=>String(x.id)===antes);if(!a||!(await confirmModal(`¿Borrar la audiencia «${a.nombre}»? No se borra ningún cliente.`,{ok:'Borrar',danger:true})))return;
  try{await apiSend('DELETE','/api/audiencias/'+a.id);CAMP.audiencias=(CAMP.audiencias||[]).filter(x=>String(x.id)!==String(a.id));poner(null);toast('Audiencia borrada');}catch(e){toast('Error: '+e.message);}
 });
}
