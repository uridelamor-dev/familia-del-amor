/* Bancos · subir extractos (dic 2026).
   Se sueltan todos los archivos juntos: el panel reconoce la cuenta de cada uno, enseña una línea
   por extracto y se guardan de una vez. Lo que no se lee solo se abre en la ventana de siempre. */

/** Texto, formato y lectura de un Excel o CSV. Lanza un error legible si hace falta mirarlo a mano. */
async function banLeerExtracto(f,cuenta){
 if(f.size>2000000)throw Error('Pesa más de 2 MB. Descarga un mes solo.');
 const formato=f.name.split('.').at(-1).toLowerCase();
 if(!['xls','xlsx','csv','txt'].includes(formato))throw Error('No es un Excel. Descárgalo del banco en Excel o ábrelo con «Revisar».');
 const bytes=new Uint8Array(await f.arrayBuffer()),detectar=texto=>apiSend('POST','/api/bancos/detectar',{texto,formato,cuenta_id:cuenta||null});
 if(['xls','xlsx'].includes(formato)){
  const hojas=await banLeerExcel(bytes);
  if(hojas.length===1)return {texto:hojas[0].texto,formato,lectura:await detectar(hojas[0].texto)};
  const vistas=[];
  for(const h of hojas)try{vistas.push({texto:h.texto,formato,lectura:await detectar(h.texto)});}catch{/* hoja sin movimientos */}
  const claras=vistas.filter(v=>v.lectura.mapa&&!v.lectura.dudas.some(d=>d!=='Cuenta o titular'));
  if(claras.length!==1)throw Error('Tiene varias hojas: hay que decir cuál es.');
  return claras[0];
 }
 let texto=new TextDecoder(bytes[0]===255&&bytes[1]===254?'utf-16le':bytes[0]===254&&bytes[1]===255?'utf-16be':'utf-8').decode(bytes);
 if(texto.includes('\uFFFD'))texto=new TextDecoder('windows-1252').decode(bytes);
 return {texto,formato,lectura:await detectar(texto)};
}
const banFinMes=f=>{const [a,m]=f.split('-').map(Number);return new Date(Date.UTC(a,m,0)).toISOString().slice(0,10);};
/** El archivo solo dice qué días hubo movimientos: si son los de un mes a medias, el mes entero que sería. */
function banMesEntero(r,hoy){
 const p={desde:r.desde.slice(0,8)+'01',hasta:banFinMes(r.hasta)};
 return p.hasta<hoy&&(p.desde<r.desde||p.hasta>r.hasta)?p:null;
}
const banDias=p=>{const mismo=p.desde.slice(0,7)===p.hasta.slice(0,7),M=f=>fechaMesLargo(f.slice(0,7)).replace(/ de \d{4}$/,'').toLowerCase();
 if(p.desde===p.hasta)return `el ${Number(p.desde.slice(8))} de ${M(p.desde)}`;
 return mismo?`del ${Number(p.desde.slice(8))} al ${Number(p.hasta.slice(8))} de ${M(p.hasta)}`:`del ${Number(p.desde.slice(8))} de ${M(p.desde)} al ${Number(p.hasta.slice(8))} de ${M(p.hasta)}`;};

function banSubirVarios(){
 const L=[],hoy=BT.r?.hoy||todayStr(),faltan=BT.r?.faltan||[],cuentas=BANCO.config.cuentas;
 const ov=modal('Subir extractos','<div id="banVarios" class="bt"></div>');ov.classList.add('ban-modal');
 const box=ov.querySelector('#banVarios');let entero=false,ocupado=false;
 const nombre=c=>`${c.banco} ${c.ultimos4}`;
 async function mirar(x){
  x.estado='leyendo';pintar();
  try{
   if(!x.texto){Object.assign(x,await banLeerExtracto(x.f,x.cuenta));}
   else x.lectura=await apiSend('POST','/api/bancos/detectar',{texto:x.texto,formato:x.formato,cuenta_id:x.cuenta||null});
   const c=x.lectura.cuenta||{};
   if(c.estado==='elegir'){x.estado='elegir';return;}
   if(c.estado!=='identificada')throw Error({titular_distinto:'El titular del archivo no es el de la cuenta del panel.',conflicto:'El archivo es de otra cuenta.',sin_alta:`Es una cuenta nueva${c.ultimos4?': '+[c.banco,c.ultimos4].filter(Boolean).join(' '):''}. Pulsa «Revisar» para añadirla.`}[c.estado]||'No sabemos de qué cuenta es.');
   x.cuenta=c.cuenta.id;x.c=c.cuenta;
   if(!x.lectura.confianza)throw Error('Hay que comprobar las columnas.');
   const r=await apiSend('POST','/api/bancos/previsualizar',{auto:true,formato:x.formato,archivo:x.f.name,texto:x.texto,cuenta_id:x.cuenta});
   if(r.errores?.length)throw Error('Hay filas que no se leen bien.');
   x.r=r;x.estado=r.bloqueado?'tenido':'ok';
   const p=r.periodoDeclarado;
   x.mes=r.bloqueado?null:banMesEntero(r,hoy);
   // Si el propio banco escribe el periodo en el archivo, no hay nada que preguntar.
   x.seguro=!!(x.mes&&p&&p.desde<=x.mes.desde&&p.hasta>=x.mes.hasta);
  }catch(e){x.estado='mal';x.error=e.message;}
  finally{pintar();}
 }
 async function anadir(fs){
  const nuevos=[...fs].map(f=>({f,estado:'espera'}));L.push(...nuevos);pintar();
  for(const x of nuevos)await mirar(x);
 }
 function fila(x,i){
  const t=x.c?`${nombre(x.c)} · ${x.c.empresa}`:x.f.name;
  const s={espera:'En cola…',leyendo:'Leyendo…',tenido:'Ya lo teníamos. No hay que hacer nada.',guardado:'Guardado'+(x.nuevos!=null?` · ${btPl(x.nuevos,'movimiento nuevo','movimientos nuevos')}`:''),mal:x.error,elegir:'¿De qué cuenta es?'}[x.estado]
   ||`${banDias(x.mes&&(entero||x.seguro)?x.mes:x.r)} · ${btPl(x.r.nuevos,'movimiento nuevo','movimientos nuevos')}${x.r.saldo?.cuadra?' · El saldo cuadra':''}`;
  const pend=new Set(faltan.map(f=>String(f.cuenta))),orden=[...cuentas].sort((a,b)=>pend.has(String(b.id))-pend.has(String(a.id)));
  return `<div class="bs-${x.estado}"><span><b>${['ok','tenido','guardado'].includes(x.estado)?'✓ ':x.estado==='mal'?'! ':''}${esc(t)}</b><small>${esc(s)}</small>
   ${x.estado==='elegir'?`<select data-bs-cuenta="${i}" aria-label="Cuenta de ${esc(x.f.name)}"><option value="">Elige la cuenta</option>${orden.map(c=>`<option value="${esc(c.id)}">${esc(nombre(c))} · ${esc(c.empresa)}</option>`).join('')}</select>`:''}</span>
   ${x.estado==='mal'?`<button type="button" class="btn sm" data-bs-ver="${i}">Revisar</button>`:''}${['ok','mal','elegir','tenido'].includes(x.estado)?`<button type="button" class="linkbtn" data-bs-quitar="${i}" aria-label="Quitar ${esc(x.f.name)}">Quitar</button>`:''}</div>`;
 }
 function pintar(){
  if(!ov.isConnected)return;
  const ok=L.filter(x=>x.estado==='ok'),dudas=ok.filter(x=>x.mes&&!x.seguro),vistos=new Set(L.filter(x=>['ok','tenido','guardado'].includes(x.estado)).map(x=>String(x.cuenta)));
  const quedan=faltan.filter(f=>!vistos.has(String(f.cuenta))).map(f=>cuentas.find(c=>String(c.id)===String(f.cuenta))).filter(Boolean);
  const leyendo=L.some(x=>['espera','leyendo'].includes(x.estado));
  box.innerHTML=`<label class="bs-soltar"><input type="file" multiple accept=".xlsx,.xls,.csv,.txt"><b>${L.length?'Añadir más archivos':'Elige los extractos'}</b><small>Puedes elegir varios a la vez. En Excel, con el mes entero.</small></label>
   ${L.length?`<div class="bt-caja bt-lista bs-lista" aria-live="polite">${L.map(fila).join('')}</div>`:''}
   ${quedan.length?`<p class="mut">${L.length?'Todavía falta':'Falta'}: ${esc(quedan.map(nombre).join(', '))}.</p>`:''}
   ${dudas.length?`<label class="bt-igual"><input type="checkbox" id="bsEntero" ${entero?'checked':''}><span>${dudas.length===1?'Lo he descargado con el mes entero':'Los he descargado con el mes entero'}<small>Así no volveremos a pedir los días sin movimientos.</small></span></label>`:''}
   <p role="alert"></p>${ok.length?`<button type="button" class="btn primary bt-ancho" data-bs-guardar ${leyendo||ocupado?'disabled':''}>${ocupado?'Guardando…':ok.length===1?'Guardar el extracto':`Guardar los ${ok.length} extractos`}</button>`:L.length&&!leyendo?'<button type="button" class="btn primary bt-ancho" data-bs-cerrar>Listo</button>':''}
   ${L.length?'':'<button type="button" class="linkbtn" data-bs-pdf>Tengo un PDF o un archivo Norma 43</button>'}`;
 }
 async function guardar(){
  ocupado=true;pintar();
  for(const x of L.filter(x=>x.estado==='ok')){
   try{
    const r=await apiSend('POST','/api/bancos/confirmar',{id:x.r.id,...(x.mes&&(entero||x.seguro)?{periodo:x.mes}:{})});
    x.estado='guardado';x.nuevos=r.nuevos;
   }catch(e){x.estado='mal';x.error=e.message;}
   pintar();
  }
  ocupado=false;
  if(L.every(x=>['guardado','tenido'].includes(x.estado))){
   const n=L.reduce((s,x)=>s+(x.nuevos||0),0),k=L.filter(x=>x.estado==='guardado').length;
   ov.remove();toast(`${btPl(k,'extracto guardado','extractos guardados')} · ${btPl(n,'movimiento nuevo','movimientos nuevos')}`);
  }else pintar();
  await recargar();
 }
 const recargar=async()=>{const g=L.filter(x=>x.estado==='guardado'&&x.r).map(x=>x.r.hasta.slice(0,7)).sort();if(g.length)BT.mes=g.at(-1);if(CURRENT==='bancos')await loadBancos();};
 box.onclick=e=>{
  const b=e.target.closest('button');if(!b||b.disabled)return;const d=b.dataset;
  if('bsGuardar' in d)return guardar();
  if('bsCerrar' in d)return ov.remove();
  if('bsQuitar' in d){L.splice(Number(d.bsQuitar),1);return pintar();}
  if('bsPdf' in d){ov.remove();return banImportarGuiado(false);}
  if('bsVer' in d){const x=L[Number(d.bsVer)];if(!/\.(xlsx?|csv|txt)$/i.test(x.f.name)){ov.remove();return banImportarGuiado(false);}return banImportarAuto(false,{fichero:x.f,alGuardar:r=>{x.estado='guardado';x.nuevos=r.nuevos;x.cuenta=r.cuenta;pintar();}});}
 };
 box.onchange=e=>{
  const t=e.target;
  if(t.type==='file')return anadir(t.files);
  if(t.id==='bsEntero'){entero=t.checked;return pintar();}
  if('bsCuenta' in t.dataset&&t.value){const x=L[Number(t.dataset.bsCuenta)];x.cuenta=t.value;return mirar(x);}
 };
 box.ondragover=e=>{e.preventDefault();};
 box.ondrop=e=>{e.preventDefault();if(e.dataTransfer?.files?.length)anadir(e.dataTransfer.files);};
 pintar();
}
