/* Bancos: importación guiada. Los datos quedan en la base privada, nunca en uploads públicos. */
let BANCO={empresa:'',cuenta:'',mes:'',config:null,datos:[],version:0,lectura:0,pendientes:false};
const banEuro=n=>((Number(n)||0)/100).toLocaleString('es-ES',{style:'currency',currency:'EUR'});
const banMesAnterior=()=>{const d=new Date();d.setDate(1);d.setMonth(d.getMonth()-1);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');};
function banPeriodo(id,valor){
 const [ano,mes]=valor.split('-'),actual=new Date().getFullYear();
 const meses=['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
 return `<div class="ban-periodo"><label>Mes<select id="${id}Mes">${meses.map((m,i)=>`<option value="${String(i+1).padStart(2,'0')}" ${Number(mes)===i+1?'selected':''}>${m}</option>`).join('')}</select></label><label>Año<select id="${id}Ano">${Array.from({length:actual-1999},(_,i)=>actual-i).map(a=>`<option ${String(a)===ano?'selected':''}>${a}</option>`).join('')}</select></label></div>`;
}
function banLeerPeriodo(root,id){return root.querySelector('#'+id+'Ano').value+'-'+root.querySelector('#'+id+'Mes').value;}
const banColumnasExtracto={
 fecha:/^(fecha|fecha (de )?(operacion|movimiento|contable)|data( (d )?(operacio|moviment|comptable))?)$/,
 concepto:/^(concepto|concepte|movimiento|moviment|descripcion|descripcio|detalle|detall)$/,
 importe:/^importe?( (eur|euros))?$/,
 cargo:/^(cargo|debe|debit)$/,
 abono:/^(abono|haber|credit)$/,
 saldo:/^saldo( (eur|euros))?$/,
 referencia:/^(referencia|ref)$/
};
function banDetectarColumnas(fila){
 const nombres=fila.map(c=>c.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z ]/g,' ').trim().replace(/ +/g,' '));
 const columnas=Object.fromEntries(Object.entries(banColumnasExtracto).map(([clave,patron])=>[clave,nombres.findIndex(n=>patron.test(n))]));
 if(columnas.fecha<0||columnas.concepto<0||(columnas.importe<0&&(columnas.cargo<0||columnas.abono<0)))return null;
 return columnas;
}
async function loadBancos(){
 const version=++BANCO.version;BANCO.mes||=banMesAnterior();
 const view=document.getElementById('view');view.innerHTML='<p class="mut">Cargando cuentas…</p>';
 try{
  const c=await apiRaw('/api/bancos');if(CURRENT!=='bancos'||version!==BANCO.version)return;BANCO.config=c;
  if(!c.empresas.includes(BANCO.empresa))BANCO.empresa='';
  const cuentas=c.cuentas.filter(x=>x.empresa===BANCO.empresa);
  if(!cuentas.some(x=>String(x.id)===String(BANCO.cuenta)))BANCO.cuenta=cuentas[0]?.id||'';
  const enlace=/^#bancos\/(subir|cuenta|revisar)\?(.*)$/.exec(location.hash);
  const datos=enlace?new URLSearchParams(enlace[2]):null;
  if (enlace) {
   const seleccion=c.cuentas.find(x=>String(x.id)===datos.get("cuenta"));
   if (seleccion && c.empresas.includes(seleccion.empresa)) {
    BANCO.empresa=seleccion.empresa;BANCO.cuenta=seleccion.id;
   }
   if (/^20\d{2}-(0[1-9]|1[0-2])$/.test(datos.get("mes")||"")) BANCO.mes=datos.get("mes");
  }
  const cuentasVisibles=c.cuentas.filter(x=>x.empresa===BANCO.empresa);
  BANCO.datos=[];
  view.innerHTML=`<div class="ph"><div class="eyebrow">Contabilidad</div><h1>Bancos</h1><p class="sub">Sube un extracto y revisa qué cobros y pagos están justificados.</p></div>
   <div class="toolbar"><button class="btn primary" id="banSubir">Subir extracto</button><button class="btn" id="banCuentaNueva">Añadir cuenta</button></div>
   <div class="card ban-card"><div class="toolbar"><label>Empresa o titular fiscal<select id="banEmpresa"><option value="">Elige el titular fiscal</option>${c.empresas.map(e=>`<option value="${esc(e)}" ${e===BANCO.empresa?'selected':''}>${esc(e)}</option>`).join('')}</select></label><label>Cuenta<select id="banCuenta" ${!cuentasVisibles.length?'disabled':''}>${!cuentasVisibles.length?'<option>Sin cuentas para este titular</option>':''}${cuentasVisibles.map(x=>`<option value="${x.id}" ${String(x.id)===String(BANCO.cuenta)?'selected':''}>${esc(x.nombre)} · ${esc(x.empresa)} · •••• ${esc(x.ultimos4)}</option>`).join('')}</select></label>${banPeriodo('banFiltro',BANCO.mes)}<label><input type="checkbox" id="banPend" ${BANCO.pendientes?'checked':''}> Solo pendientes</label><label><input type="checkbox" id="banCoincidencias"> Solo cargos con posible factura</label></div><p class="mut">Las propuestas se revisan antes de vincular el cargo y confirmar el pago.</p><div id="banResumen"></div></div>
   <div id="banCobertura"></div><div id="banMovimientos"></div><details class="card ban-card"><summary>Importaciones y ayuda</summary><div id="banHistorial"></div><p>Puedes subir Excel, CSV, Norma 43 o un PDF con movimientos y saldos separables.</p><p>Se comprueban coincidencias por fecha, concepto, importe, saldo y referencia. Revisa la vista previa si hay operaciones idénticas o exportaciones con un formato distinto.</p><p>Silvia recibirá un recordatorio mensual por WhatsApp a partir de las 10:00 del día 1. Si WhatsApp está desconectado, se intentará al reconectar. ${c.recordatorio?'Último estado: '+esc(c.recordatorio.mes)+' · '+esc(c.recordatorio.estado)+'.':''}</p></details>`;
  document.getElementById('banEmpresa').onchange=async e=>{BANCO.empresa=e.target.value;BANCO.cuenta='';await loadBancos();};
  document.getElementById('banCuentaNueva').onclick=()=>banCrearCuenta();
  document.getElementById('banSubir').onclick=banImportar;
  document.getElementById('banCuenta').onchange=e=>{BANCO.cuenta=e.target.value;banCargar();};
  for(const id of ['banFiltroMes','banFiltroAno'])document.getElementById(id).onchange=()=>{BANCO.mes=banLeerPeriodo(document,'banFiltro');banCargar();};
  document.getElementById('banPend').onchange=banPintar;
  document.getElementById('banCoincidencias').onchange=banPintar;
  await banCargar();
  if (enlace && CURRENT==="bancos" && version===BANCO.version) {
   escribirUrl("bancos");
   if (enlace[1]==="subir") banImportar(true);
   if (enlace[1]==="revisar") {
    const movimiento=BANCO.datos.find(m=>String(m.id)===datos.get("movimiento"));
    if (movimiento) banRevisar(movimiento);
    else toast("El movimiento no está disponible en esa cuenta y mes.");
   }
  }
 }catch(e){if(CURRENT==='bancos')view.innerHTML=`<p role="alert">${esc(e.message)}</p>`;}
}
async function banCargar(){
 document.getElementById('banCobertura').innerHTML='';
 if(!BANCO.cuenta){document.getElementById('banMovimientos').innerHTML='<div class="card ban-card">Selecciona el titular fiscal y añade una de sus cuentas para empezar. Nunca pedimos claves del banco.</div>';return;}
 if(!BANCO.mes)return;
 const lectura=++BANCO.lectura,version=BANCO.version,cuenta=BANCO.cuenta,mes=BANCO.mes;
 BANCO.datos=[];document.getElementById('banResumen').innerHTML='';document.getElementById('banMovimientos').innerHTML='<p class="mut">Cargando movimientos…</p>';document.getElementById('banHistorial').innerHTML='';
 try{
 const r=await apiRaw('/api/bancos/movimientos?cuenta='+cuenta+'&mes='+encodeURIComponent(mes));
 if(CURRENT!=='bancos'||lectura!==BANCO.lectura||version!==BANCO.version||cuenta!==BANCO.cuenta||mes!==BANCO.mes)return;
 BANCO.datos=r.data;banPintar();
 document.getElementById('banCobertura').innerHTML=`<section class="card ban-card"><h3>Cobertura del mes</h3>${(r.cobertura||[]).map(p=>`<div class="row"><span class="pill ${p.cubierto?'ok':''}" ${p.cubierto?'':'style="color:var(--danger)"'}>${p.cubierto?'Cubierto':'Falta extracto'}</span><span>${esc(fechaCorta(p.desde))} – ${esc(fechaCorta(p.hasta))}</span></div>`).join('')||'<p class="mut">Sin días que comprobar en este mes. El historial comienza el 1/11/2026.</p>'}</section>`;
 document.getElementById('banHistorial').innerHTML=r.importaciones.map(i=>`<p>${esc(i.archivo)} · ${i.desde?esc(fechaCorta(i.desde))+' – '+esc(fechaCorta(i.hasta)):'Sin periodo acreditado'} · ${Number(i.nuevos)} nuevos · ${Number(i.duplicados)} coincidencias omitidas · ${esc(i.estado)} ${i.estado==='confirmada'?`<button class="btn sm" data-anular-importacion="${i.id}">Anular importación</button>`:''}</p>`).join('')||'<p>Sin extractos confirmados para este mes.</p>';
 document.querySelectorAll('[data-anular-importacion]').forEach(b=>b.onclick=async()=>{if(!await confirmModal('¿Anular los movimientos nuevos de esta importación? Se conservará el historial. Si hay facturas conciliadas, primero deberás desvincularlas.'))return;b.disabled=true;try{await apiSend('POST','/api/bancos/anular-importacion',{id:b.dataset.anularImportacion});await banCargar();}catch(e){toast(e.message);b.disabled=false;}});
 }catch(e){toast(e.message);}
}
function banEstado(m) {
 if(m.factura_id)return {texto:'Conciliado',clase:'ok',accion:'Ver facturas'};
 if(m.revisado && m.categoria==='Pago a proveedor')return {texto:'Sin conciliar',clase:'',accion:'Buscar factura'};
 if(m.revisado || Number(m.importe)>0)return {texto:m.revisado?m.categoria:'Ingreso por clasificar',clase:'',accion:'Clasificar'};
 if(m.propuesta_clara)return {texto:'Coincidencia clara',clase:'ok',accion:'Ver propuesta'};
 if(m.coincidencias>1)return {texto:'Varias coincidencias',clase:'warn',accion:'Comparar facturas'};
 if(m.coincidencia_exacta)return {texto:'Posible factura',clase:'warn',accion:'Ver propuesta'};
 return {texto:'Sin conciliar',clase:'',accion:'Buscar factura'};
}
function banFacturaTexto(f) {
 return [f.proveedor,f.numero_factura||f.numero||'#'+f.id,f.local,f.fecha&&fechaCorta(f.fecha)].filter(Boolean).join(' · ');
}
function banConciliarClaras(filas) {
 const ov=modal('Confirmar coincidencias claras',`<p>Selecciona los cargos que has cotejado. Al confirmar, las facturas quedarán pagadas con la fecha del banco.</p>
   <form class="ban-form"><div class="ban-scroll" data-ban-pares>${filas.map(m=>`<label class="ban-par">
    <input type="checkbox" name="cargo" value="${esc(m.id)}">
    <span><b>${esc(m.concepto)}</b> · ${esc(fechaCorta(m.fecha))} · ${banEuro(-Number(m.importe))}<br>${esc(banFacturaTexto(m.propuesta_clara))}</span></label>`).join('')}</div>
    <p role="alert"></p><button class="btn primary" type="submit" disabled>Confirmar selección</button></form>`);
 ov.classList.add('ban-modal');
 const form=ov.querySelector('form'), boton=form.querySelector('button'), alerta=form.querySelector('[role="alert"]');
 const seleccion=()=>[...form.querySelectorAll('input:checked')].map(el=>filas.find(m=>String(m.id)===el.value));
 form.onchange=()=>{
  const n=seleccion().length;
  boton.disabled=!n||n>50;
  boton.textContent=n?`Confirmar ${n} ${n===1?'pago':'pagos'}`:'Confirmar selección';
  alerta.textContent=n>50?'Selecciona hasta 50 cargos por tanda.':'';
 };
 form.onsubmit=async e=>{
  e.preventDefault();
  const elegidas=seleccion();
  if(!elegidas.length||elegidas.length>50||boton.disabled)return;
  boton.disabled=true;
  const controles=[...form.querySelectorAll('input')];
  controles.forEach(el=>el.disabled=true);
  try {
   const r=await apiSend('POST','/api/bancos/conciliar-claras',{pares:elegidas.map(m=>({
    movimiento_id:Number(m.id),factura_id:m.propuesta_clara.id,
   }))});
   ov.remove();toast(r.conciliados+' pagos conciliados');await banCargar();
  } catch(e) {alerta.textContent=e.message;boton.disabled=false;}
  finally {controles.forEach(el=>el.disabled=false);}
 };
}

function banPintar(){
 BANCO.pendientes=document.getElementById('banPend').checked;
 const conPropuesta=document.getElementById('banCoincidencias').checked;
 const datos=BANCO.datos.filter(m=>(!BANCO.pendientes||!m.revisado)&&(!conPropuesta||m.coincidencia_exacta));
 const entradas=datos.filter(m=>Number(m.importe)>0).reduce((a,m)=>a+Number(m.importe),0),salidas=-datos.filter(m=>Number(m.importe)<0).reduce((a,m)=>a+Number(m.importe),0);
 document.getElementById('banResumen').innerHTML=`<div class="ban-totales"><div>Entradas<strong>${banEuro(entradas)}</strong></div><div>Salidas<strong>${banEuro(salidas)}</strong></div><div>Por revisar<strong>${BANCO.datos.filter(m=>!m.revisado).length}</strong></div><div>Con posible factura<strong>${BANCO.datos.filter(m=>m.coincidencia_exacta).length}</strong></div></div><p class="mut">${datos.length} movimientos ${BANCO.pendientes?'pendientes mostrados':'mostrados'}. Diferencia de entradas y salidas: ${banEuro(entradas-salidas)}; no es el saldo de la cuenta.</p>`;
 const filas=datos, claras=filas.filter(m=>m.propuesta_clara);
 document.getElementById('banMovimientos').innerHTML=filas.length?`<div class="card ban-card">
  ${claras.length?`<div class="toolbar"><button class="btn primary" id="banConciliarClaras">Revisar ${claras.length} coincidencias claras</button></div>`:''}
  <div class="ban-scroll"><table><thead><tr><th>Fecha</th><th>Concepto</th><th>Importe</th><th>Estado</th><th>Acción</th></tr></thead><tbody>${filas.map(m=>{
   const estado=banEstado(m);
   return `<tr><td>${esc(fechaCorta(m.fecha))}</td><td>${esc(m.concepto)}</td><td class="ban-num">${banEuro(m.importe)}</td>
    <td><span class="pill ${estado.clase}">${esc(estado.texto)}</span>${m.propuesta_clara?`<small class="mut ban-secundario">${esc(banFacturaTexto(m.propuesta_clara))}</small>`:''}</td>
    <td><button class="btn sm" data-ban="${esc(m.id)}">${estado.accion}</button></td></tr>`;
  }).join('')}</tbody></table></div></div>`:'<p class="mut">No hay movimientos con estos filtros.</p>';
 if(claras.length)document.getElementById('banConciliarClaras').onclick=()=>banConciliarClaras(claras);
 document.querySelectorAll('[data-ban]').forEach(b=>b.onclick=()=>banRevisar(BANCO.datos.find(m=>String(m.id)===b.dataset.ban)));
}
function banCrearCuenta(continuar=false){
 const c=BANCO.config,ov=modal('Añadir cuenta bancaria',`${continuar?'<p>Primero registra la cuenta de la que procede el extracto. Solo tendrás que hacerlo una vez; después podrás subir el archivo.</p>':''}<form id="banNueva" class="ban-form"><label>Nombre para reconocerla<input name="nombre" maxlength="100" placeholder="Sabadell · cuenta principal" required></label><label>Banco<select name="banco"><option>Sabadell</option><option>CaixaBank</option><option>BBVA</option><option>Santander</option><option>Otro banco</option></select></label><label>Empresa o titular fiscal<select name="empresa" required><option value="">Elige empresa</option>${c.empresas.map(e=>`<option ${e===BANCO.empresa?'selected':''}>${esc(e)}</option>`).join('')}</select></label><label>Últimos cuatro dígitos<input name="ultimos4" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" required></label><p class="mut">Solo cuentas en euros. No introduzcas contraseñas ni el IBAN completo. La empresa no se podrá cambiar después de importar.</p><p role="alert" id="banErr"></p><button class="btn primary">Guardar cuenta</button></form>`);
 ov.querySelector('form').onsubmit=async e=>{e.preventDefault();const b=e.submitter;b.disabled=true;try{const r=await apiSend('POST','/api/bancos/cuentas',Object.fromEntries(new FormData(e.target)));BANCO.empresa=e.target.elements.empresa.value;BANCO.cuenta=r.id;ov.remove();await loadBancos();if(continuar)banImportar();}catch(err){ov.querySelector('#banErr').textContent=err.message;}finally{b.disabled=false;}};
}
function banImportar(desdeEnlace=false){
 let empresa=BANCO.empresa,cuenta=desdeEnlace===true?BANCO.config.cuentas.find(c=>String(c.id)===String(BANCO.cuenta))||null:null,fichero=null;
 let texto='',archivo='',mapa={separador:';',cabecera:0,decimal:',',formatoFecha:'dmy'},filas=[],fechas={},archivoLeido=null,hojaLeida=null;
 const ov=modal('Subir extracto','<div id="banPaso"></div>');ov.classList.add('ban-modal');const box=ov.querySelector('#banPaso');
 const fallo=e=>{box.querySelector('[role="alert"]').textContent=e.message;};
 const leerColumnas=async(propuesta=null,hoja=null)=>{
  const r=await apiSend("POST","/api/bancos/columnas",{texto,separador:mapa.separador});
  filas=r.filas;
  if(!filas.length)throw Error('El archivo está vacío.');
  if(fichero!==archivoLeido||hoja!==hojaLeida){
   fechas=propuesta||r.periodo||{};
   const guardada=Number(mapa.cabecera)||0;
   const cabecera=filas.slice(0,31).findIndex(banDetectarColumnas);
   const mapaValido=mapa.fecha>=0&&mapa.concepto>=0&&(mapa.importe>=0||(mapa.cargo>=0&&mapa.abono>=0));
   if(cabecera>=0&&(cabecera!==guardada||!mapaValido)){
    mapa={...mapa,...banDetectarColumnas(filas[cabecera]),cabecera};
   }
  }
  archivoLeido=fichero;hojaLeida=hoja;
  periodo();
 };
 function titular(){
  box.innerHTML=`<p class="mut">1 de 6 · Titular fiscal</p><h3>¿De quién es el extracto?</h3><label>Empresa o titular fiscal<select id="banTitular"><option value="">Selecciona un titular</option>${BANCO.config.empresas.map(e=>`<option ${e===empresa?'selected':''}>${esc(e)}</option>`).join('')}</select></label><p role="alert"></p><button class="btn primary" id="banSiguiente">Continuar</button>`;
  box.querySelector('#banSiguiente').onclick=()=>{const valor=box.querySelector('select').value;if(!valor){fallo(Error('Selecciona el titular fiscal.'));return;}if(valor!==empresa)cuenta=null;empresa=valor;elegirCuenta();};
 }
 function elegirCuenta(){
  const cuentas=BANCO.config.cuentas.filter(c=>c.empresa===empresa);
  box.innerHTML=`<p class="mut">2 de 6 · Cuenta bancaria</p><h3>${esc(empresa)}</h3><p>Elige la cuenta de la que has descargado el archivo.</p><label>Cuenta bancaria<select id="banOrigen"><option value="">Selecciona una cuenta</option>${cuentas.map(c=>`<option value="${c.id}" ${c.id===cuenta?.id?'selected':''}>${esc(c.nombre)} · ${esc(c.banco)} · •••• ${esc(c.ultimos4)}</option>`).join('')}<option value="nueva">Añadir una cuenta nueva…</option></select></label><div id="banAlta"></div><p role="alert"></p><div class="toolbar"><button class="btn" id="banAnterior">Atrás</button><button class="btn primary" id="banSiguiente">Continuar</button></div>`;
  const sel=box.querySelector('#banOrigen');
  sel.onchange=()=>{box.querySelector('#banAlta').innerHTML=sel.value==='nueva'?`<div class="ban-form"><label>Nombre de la cuenta<input id="banNombre" maxlength="100" placeholder="Cuenta principal"></label><label>Banco<select id="banBanco">${['Sabadell','CaixaBank','BBVA','Santander','Otro banco'].map(b=>`<option>${b}</option>`).join('')}</select></label><label>Últimos cuatro dígitos<input id="banDigitos" maxlength="4" inputmode="numeric"></label><p>Al continuar se guardará la cuenta. Los movimientos no se importan hasta la confirmación final.</p></div>`:'';};
  if(!cuentas.length){sel.value='nueva';sel.onchange();}
  box.querySelector('#banAnterior').onclick=titular;
  box.querySelector('#banSiguiente').onclick=async e=>{e.target.disabled=true;try{
   let elegida;
   if(sel.value==='nueva'){
    const datos={empresa,nombre:box.querySelector('#banNombre').value.trim(),banco:box.querySelector('#banBanco').value,ultimos4:box.querySelector('#banDigitos').value};
    if(!datos.nombre||!/^\d{4}$/.test(datos.ultimos4))throw Error('Indica el nombre y los cuatro últimos dígitos.');
    const r=await apiSend('POST','/api/bancos/cuentas',datos);elegida={...datos,id:r.id};BANCO.config.cuentas.push(elegida);
   }else elegida=cuentas.find(c=>String(c.id)===sel.value);
   if(!elegida)throw Error('Selecciona una cuenta.');
   if(cuenta?.id!==elegida.id)mapa=elegida.mapa||{separador:';',cabecera:0,decimal:',',formatoFecha:'dmy'};
   cuenta=elegida;inicio();
  }catch(err){fallo(err);}finally{if(e.target.isConnected)e.target.disabled=false;}};
 }
 function periodo(){
  box.innerHTML=`<p class="mut">4 de 6 · Periodo</p><h3>¿Qué fechas cubre el extracto?</h3><div class="ban-periodo"><label>Desde<input type="date" id="banDesde" required value="${esc(fechas.desde||'')}"></label><label>Hasta<input type="date" id="banHasta" required value="${esc(fechas.hasta||'')}"></label></div><p role="alert"></p><div class="toolbar"><button class="btn" id="banAnterior">Atrás</button><button class="btn primary" id="banSiguiente">Continuar</button></div>`;
  ov.querySelector('.modal').scrollTop=0;
  const desde=box.querySelector('#banDesde'),hasta=box.querySelector('#banHasta');
  const guardarFechas=()=>{fechas={desde:desde.value,hasta:hasta.value};};
  box.querySelector('#banAnterior').onclick=()=>{guardarFechas();inicio();};
  box.querySelector('#banSiguiente').onclick=()=>{
   guardarFechas();
   if(!fechas.desde||!fechas.hasta)return fallo(Error('Indica la fecha de inicio y fin del extracto.'));
   if(fechas.desde>fechas.hasta)return fallo(Error('La fecha final debe ser igual o posterior a la inicial.'));
   columnas();
  };
 }
 function inicio(){box.innerHTML=`<p class="mut">3 de 6 · Archivo</p><p>${esc(cuenta.empresa)} · •••• ${esc(cuenta.ultimos4)}</p><div class="ban-form"><label>Archivo Excel, CSV, Norma 43 o PDF<input id="banArchivo" type="file" accept=".xlsx,.xls,.csv,.txt,.n43,.c43,.q43,.pdf"></label><label>Separador<select id="banSep"><option value=";">Punto y coma (;)</option><option value=",">Coma (,)</option><option value="tab">Tabulador</option></select></label>${fichero?`<p>Archivo seleccionado: ${esc(fichero.name)}</p>`:''}<p role="alert"></p><button class="btn" id="banArchivoAtras">Atrás</button><button class="btn primary" id="banLeer">Continuar</button></div>`;
 box.querySelector('#banArchivoAtras').onclick=()=>{fichero=box.querySelector('#banArchivo').files[0]||fichero;elegirCuenta();};
 box.querySelector('#banSep').value=mapa.separador==='\t'?'tab':mapa.separador;
 box.querySelector('#banLeer').onclick=async e=>{e.target.disabled=true;try{
  const f=box.querySelector('#banArchivo').files[0]||fichero;fichero=f;if(!f||!f.name.match(/\.(xlsx|xls|csv|txt|n43|c43|q43|pdf)$/i))throw Error('Selecciona Excel, CSV, Norma 43 o PDF.');if(f.size>2000000)throw Error('Máximo 2 MB. Exporta un intervalo más corto.');
  const bytes=new Uint8Array(await f.arrayBuffer());
  const norma = /\.[ncq]43$/i.test(f.name) || (/\.txt$/i.test(f.name) && /^11\d{18}/.test(new TextDecoder().decode(bytes.subarray(0,64))));
  if (norma || /\.pdf$/i.test(f.name)) {
   let datos = new TextDecoder("windows-1252").decode(bytes);
   if (!norma) {
    let binario = "";for(let i=0;i<bytes.length;i+=8192)binario+=String.fromCharCode(...bytes.subarray(i,i+8192));
    datos=btoa(binario);
   }
   const convertido=await apiSend("POST","/api/bancos/formato",{formato:norma?"norma43":"pdf",datos,cuenta_id:cuenta.id});
   archivo=f.name;texto=convertido.texto;mapa={...convertido.mapa,cabecera:0};
   await leerColumnas(convertido.periodo);return;
  }
  if(/\.xlsx?$/i.test(f.name)){
   archivo=f.name;
   const hojas=await banLeerExcel(bytes);mapa={...mapa,separador:';',decimal:',',formatoFecha:'dmy'};
   async function elegir(h){texto=h.texto;await leerColumnas(null,h.nombre);}
   if(hojas.length===1)await elegir(hojas[0]);
   else{box.innerHTML=`<p>Elige la hoja que contiene los movimientos.</p><label>Hoja<select id="banHoja">${hojas.map((h,i)=>`<option value="${i}">${esc(h.nombre)}</option>`).join('')}</select></label><p role="alert"></p><button class="btn primary" id="banElegirHoja">Continuar</button>`;box.querySelector('button').onclick=async()=>{try{await elegir(hojas[Number(box.querySelector('select').value)]);}catch(err){fallo(err);}};}
   return;
  }
  texto=new TextDecoder(bytes[0]===255&&bytes[1]===254?'utf-16le':bytes[0]===254&&bytes[1]===255?'utf-16be':'utf-8').decode(bytes);if(texto.includes('\uFFFD'))texto=new TextDecoder('windows-1252').decode(bytes);
  archivo=f.name;const sep=box.querySelector('#banSep').value;mapa={...mapa,separador:sep==='tab'?'\t':sep};
  await leerColumnas();
 }catch(err){fallo(err);}finally{if(e.target.isConnected)e.target.disabled=false;}};}
 function columnas(){
  let cab=Number(mapa.cabecera)||0;if(cab>=filas.length)cab=0;
  box.innerHTML=`<p class="mut">5 de 6 · Revisar columnas</p><div class="ban-form"><label>Fila que contiene los títulos<select id="banCab">${filas.slice(0,31).map((f,i)=>`<option value="${i}" ${i===cab?'selected':''}>${i+1}: ${esc(f.join(' · ').slice(0,100))}</option>`).join('')}</select></label><div id="banCols"></div><label>Decimales<select id="banDecimal"><option value=",">1.234,56</option><option value=".">1,234.56</option></select></label><label>Fecha<select id="banFechaFmt"><option value="dmy">Día/mes/año</option><option value="ymd">Año-mes-día</option></select></label><p class="mut">Importe único: negativo para salidas y positivo para entradas. O elige columnas separadas de cargo y abono. El saldo y la referencia ayudan a distinguir operaciones iguales.</p><p role="alert"></p><div class="toolbar"><button class="btn" id="banAtras">Atrás</button><button class="btn primary" id="banVista">Ver resumen</button></div></div>`;
  box.querySelector('#banDecimal').value=mapa.decimal;box.querySelector('#banFechaFmt').value=mapa.formatoFecha;
  function pintarCols(){const headers=filas[Number(box.querySelector('#banCab').value)],campos={fecha:'Fecha de operación',concepto:'Concepto',importe:'Importe único',cargo:'Cargo / debe',abono:'Abono / haber',saldo:'Saldo (opcional)',referencia:'Referencia (opcional)'};
   box.querySelector('#banCols').innerHTML=Object.entries(campos).map(([k,label])=>`<label>${label}<select data-col="${k}"><option value="-1">Sin columna</option>${headers.map((h,i)=>`<option value="${i}" ${mapa[k]===i?'selected':''}>${i+1} · ${esc(h)}</option>`).join('')}</select></label>`).join('');}
  function guardarMapa(){
   mapa={...mapa,cabecera:Number(box.querySelector('#banCab').value),decimal:box.querySelector('#banDecimal').value,formatoFecha:box.querySelector('#banFechaFmt').value};
   box.querySelectorAll('[data-col]').forEach(x=>mapa[x.dataset.col]=Number(x.value));
  }
  box.querySelector('#banCab').value=String(cab);
  box.querySelector('#banAtras').textContent='Editar fechas';
  ov.querySelector('.modal').scrollTop=0;
  pintarCols();box.querySelector('#banCab').onchange=e=>{
   const detectadas=banDetectarColumnas(filas[Number(e.target.value)]);
   for(const clave of Object.keys(banColumnasExtracto))mapa[clave]=detectadas?.[clave]??-1;
   pintarCols();
  };box.querySelector('#banAtras').onclick=()=>{guardarMapa();periodo();};
  box.querySelector('#banVista').onclick=async e=>{e.target.disabled=true;try{
   guardarMapa();
   const r=await apiSend('POST','/api/bancos/previsualizar',{cuenta_id:cuenta.id,...fechas,archivo,texto,mapa});
   if(r.errores?.length)throw Error(`${r.primeraFecha?'Movimientos leídos del '+fechaCorta(r.primeraFecha)+' al '+fechaCorta(r.ultimaFecha)+'. ':''}${r.totalErrores} filas por corregir. `+r.errores.slice(0,5).map(e=>'Fila '+e.fila+': '+e.error).join(' · '));resumen(r);
  }catch(err){fallo(err);}finally{if(e.target.isConnected)e.target.disabled=false;}};
 }
 function resumen(r){box.innerHTML=`<p class="mut">6 de 6 · Confirmar</p><h3>${esc(empresa)}</h3><p>${esc(cuenta.nombre)} · ${esc(cuenta.banco)} · •••• ${esc(cuenta.ultimos4)}</p><p><b>${r.nuevos} nuevos</b> · ${r.duplicados} coincidencias ya importadas · ${r.total} filas leídas</p><p>Entradas nuevas: <b>${banEuro(r.entradas)}</b><br>Salidas nuevas: <b>${banEuro(r.salidas)}</b></p>${r.repetidos?`<p role="status">Hay ${r.repetidos} filas idénticas dentro del archivo. Se conservan como operaciones distintas. Comprueba que el banco no las haya repetido.</p>`:''}<p class="mut">Las coincidencias se omiten por sus datos, no por el nombre del archivo. En extractos solapados con movimientos idénticos, comprueba las operaciones y el saldo.</p><div class="ban-scroll"><table><thead><tr><th>Fecha</th><th>Concepto</th><th>Importe</th><th>Importación</th></tr></thead><tbody>${r.muestra.map(m=>`<tr><td>${esc(m.fecha)}</td><td>${esc(m.concepto)}</td><td>${banEuro(m.importe)}</td><td>${m.yaImportado?"Ya importado":"Nuevo"}</td></tr>`).join('')}</tbody></table></div><p class="mut">Muestra de las primeras diez filas. Las facturas solo cambiarán a pagadas al confirmar una conciliación.</p><p role="alert"></p><div class="toolbar"><button class="btn" id="banVolver">Revisar columnas</button><button class="btn primary" id="banConfirmar">Confirmar importación</button></div>`;
  const periodo=`<p>Periodo del extracto: ${esc(fechaLarga(r.desde))} – ${esc(fechaLarga(r.hasta))}</p>`;
  const aviso=r.solapados?.length?`<p role="status">El periodo coincide con ${r.solapados.length} extracto(s) ya confirmado(s). Los movimientos coincidentes se omiten.</p>`:'';
  const rango=r.primeraFecha?`<p>Movimientos leídos: ${esc(fechaLarga(r.primeraFecha))} – ${esc(fechaLarga(r.ultimaFecha))}</p>`:'';
  box.querySelector('h3').insertAdjacentHTML('afterend',periodo+rango+aviso);
  box.querySelector('#banVolver').onclick=columnas;box.querySelector('#banConfirmar').onclick=async e=>{e.target.disabled=true;try{const x=await apiSend('POST','/api/bancos/confirmar',{id:r.id});BANCO.empresa=empresa;BANCO.cuenta=cuenta.id;BANCO.mes=r.desde.slice(0,7);ov.remove();toast(`${x.nuevos} movimientos guardados; ${x.duplicados} coincidencias omitidas.`);await loadBancos();}catch(err){fallo(err);}finally{if(e.target.isConnected)e.target.disabled=false;}};
 }
 if (cuenta) {mapa=cuenta.mapa||mapa;inicio();} else titular();
}
async function banRevisar(m){
 if(!m)return;
 const cargo=Number(m.importe)<0;
 const ov=modal(cargo?'Revisar cargo':'Clasificar ingreso',`<p>${esc(fechaCorta(m.fecha))} · <b>${banEuro(m.importe)}</b></p><p>${esc(m.concepto)}</p><div id="banPropuestas"></div><p role="alert" id="banRevErr"></p>`);
 ov.classList.add('ban-modal');
 const box=ov.querySelector('#banPropuestas'), alerta=ov.querySelector('#banRevErr');
 let guardando=false;
 async function accion(path,body) {
  if(guardando)return;
  guardando=true;alerta.textContent='';
  const botones=[...ov.querySelectorAll('button:not([disabled])')];
  botones.forEach(b=>b.disabled=true);
  try {
   const r=await apiSend('POST','/api/bancos/'+path,body);
   if(r.advertencia)toast(r.advertencia);
   ov.remove();await banCargar();
  }catch(e){alerta.textContent=e.message;}
  finally{guardando=false;botones.forEach(b=>b.disabled=false);}
 }
 const verFicha=id=>`<button class="linkbtn" type="button" data-act="fac-compra-seguimiento" data-id="${Number(id)}">Ver factura #${Number(id)}</button>`;
 if(m.factura_id){
  box.innerHTML=`<p>Conciliado el ${esc(fechaCorta(m.fecha))}.</p><div class="toolbar">${(m.facturas_ids||[m.factura_id]).map(verFicha).join('')}</div>
   <button class="btn" id="banDeshacer">Deshacer conciliación</button>`;
  box.querySelector('#banDeshacer').onclick=async()=>{
   if(await confirmModal('¿Deshacer el vínculo? Se restaurará el pago anterior salvo que alguien lo haya modificado después.'))
    await accion('desconciliar',{id:m.id});
  };
  return;
 }
 box.innerHTML=`${cargo?`<div id="banSugerencias"><p class="mut">Buscando coincidencias…</p></div>
  <h3>Buscar facturas de este titular</h3>
  <p class="mut">Para un cargo agrupado, selecciona las facturas del mismo proveedor hasta cuadrar el importe.</p>
  <form class="ban-form" id="banBuscar"><div class="ban-periodo">
   <label>Proveedor, número o local<input name="q" maxlength="120"></label>
   <label>Importe (€)<input name="importe" type="number" min="0.01" step="0.01" inputmode="decimal"></label>
   <label>Desde<input name="desde" type="date"></label><label>Hasta<input name="hasta" type="date"></label>
  </div><button class="btn" type="submit">Buscar facturas</button></form>
  <div id="banResultados"></div><div id="banSeleccion"></div>`:''}
  <h3>Clasificación del movimiento</h3>
  <div class="ban-form"><label>Tipo de movimiento<select id="banCategoria">${BANCO.config.categorias.map(c=>`<option ${c===m.categoria?'selected':''}>${esc(c)}</option>`).join('')}</select></label>
  <button class="btn" id="banGuardarCat">Guardar clasificación</button></div>`;
 box.querySelector('#banGuardarCat').onclick=()=>accion('clasificar',{id:m.id,categoria:box.querySelector('#banCategoria').value});
 if(!cargo)return;

 const elegidas=new Map();
 const propuestas=box.querySelector('#banSugerencias'), resultados=box.querySelector('#banResultados'), seleccion=box.querySelector('#banSeleccion');
 const buscar=box.querySelector('#banBuscar'), objetivo=-Number(m.importe);
 const importe=f=>Math.round(Number(f.total)*100);
 function pintarSeleccion(){
  const diferencia=objetivo-[...elegidas.values()].reduce((s,f)=>s+importe(f),0);
  seleccion.innerHTML=elegidas.size?`<h4>Facturas seleccionadas</h4>${[...elegidas.values()].map(f=>`<div class="row"><span class="grow">${esc(banFacturaTexto(f))} · ${banEuro(importe(f))}</span>
   <button class="linkbtn" data-ban-quitar="${f.id}">Quitar</button></div>`).join('')}
   <p role="status">${diferencia===0?'El total cuadra.':diferencia>0?'Faltan '+banEuro(diferencia):'Sobran '+banEuro(-diferencia)}</p>
   <button class="btn primary" id="banConfirmarSeleccion" ${diferencia?'disabled':''}>Conciliar y confirmar pago</button>`:'';
  seleccion.querySelectorAll('[data-ban-quitar]').forEach(b=>b.onclick=()=>{
   elegidas.delete(Number(b.dataset.banQuitar));pintarSeleccion();
  });
  const boton=seleccion.querySelector('#banConfirmarSeleccion');
  if(boton)boton.onclick=async()=>{
   if(diferencia||guardando)return;
   if(await confirmModal('¿Has cotejado el cargo y las facturas seleccionadas? Se registrará el pago con la fecha del banco.'))
    await accion('conciliar',{movimiento_id:Number(m.id),factura_ids:[...elegidas.keys()],manual:true});
  };
 }
 function pintarFacturas(caja,filas){
  caja.innerHTML=filas.map(f=>`<div class="row"><div class="grow"><b>${esc(banFacturaTexto(f))}</b>
   ${f.motivo?`<p class="mut">${esc(f.motivo)}</p>`:''}${f.pagado?'<small class="mut">Ya constaba como pagada</small>':''}
   <div>${verFicha(f.id)}</div></div><b>${banEuro(importe(f))}</b><button class="btn sm" data-ban-elegir="${f.id}">Seleccionar</button></div>`).join('')||'<p class="mut">No se han encontrado facturas con estos criterios.</p>';
  caja.querySelectorAll('[data-ban-elegir]').forEach(b=>b.onclick=()=>{
   const f=filas.find(f=>Number(f.id)===Number(b.dataset.banElegir));
   elegidas.set(Number(f.id),f);pintarSeleccion();
  });
 }
 let ultimaBusqueda=0;
 buscar.onsubmit=async e=>{
  e.preventDefault();
  const turno=++ultimaBusqueda;
  const params=new URLSearchParams(new FormData(buscar));
  if(params.get('importe'))params.set('importe',String(Math.round(Number(params.get('importe'))*100)));
  resultados.textContent='Buscando facturas…';
  try {
   const r=await apiRaw('/api/bancos/buscar-facturas/'+m.id+'?'+params);
   if(turno!==ultimaBusqueda||!ov.isConnected)return;
   pintarFacturas(resultados,r.data);
   if(r.mas)resultados.insertAdjacentHTML('beforeend','<p class="mut">Se muestran las primeras 30 facturas. Acota la búsqueda para ver otras.</p>');
  } catch(e) {if(turno===ultimaBusqueda)resultados.textContent=e.message;}
 };
 try{
  const r=await apiRaw('/api/bancos/propuestas/'+m.id);
  if(!ov.isConnected)return;
  pintarFacturas(propuestas,r.data);
  if(!r.data.length)propuestas.textContent='Sin coincidencia exacta. Puedes buscar por proveedor, referencia, local, importe o fecha.';
  if(r.grupos?.length){
   propuestas.insertAdjacentHTML('beforeend',`<h4>Recibos agrupados</h4>${r.grupos.map((g,i)=>`<div class="row"><span class="grow">${esc(g.proveedor)} · ${g.ids.map(id=>"#"+Number(id)).join(", ")}</span><button class="btn sm" data-recibo="${i}">Conciliar ${g.ids.length} facturas</button></div>`).join('')}`);
   propuestas.querySelectorAll('[data-recibo]').forEach(b=>b.onclick=async()=>{
    if(await confirmModal('¿Has cotejado el recibo y todas las facturas incluidas?'))
     await accion('conciliar',{movimiento_id:m.id,factura_ids:r.grupos[Number(b.dataset.recibo)].ids});
   });
  }
  if(r.recurrentes?.length)propuestas.insertAdjacentHTML('beforeend',`<p>Coincide con un gasto recurrente · ${esc(r.recurrentes.join(", "))}. Comprueba si ha llegado la factura.</p>`);
 }catch(e){propuestas.textContent=e.message;}
}

function banLeerExcel(bytes){
 return new Promise((resolve,reject)=>{
  const worker=new Worker('/panel/bancos-excel-worker.js');
  const fin=(err,hojas)=>{clearTimeout(timer);worker.terminate();err?reject(Error(err)):resolve(hojas);};
  const timer=setTimeout(()=>fin('El Excel tarda demasiado en leerse. Descarga un extracto más pequeño.'),15000);
  worker.onerror=()=>fin('No se pudo abrir el lector de Excel. Actualiza el panel e inténtalo otra vez.');
  worker.onmessage=({data})=>fin(data.error,data.hojas);worker.postMessage(bytes);
 });
}
