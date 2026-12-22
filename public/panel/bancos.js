/* Bancos: importación guiada. Los datos quedan en la base privada, nunca en uploads públicos. */
let BANCO={empresa:'',cuenta:'',cuentaManual:'',mes:'',config:null,datos:[],version:0,lectura:0,pendientes:false,avisosFactura:[],busqueda:'',grupo:'',alta:[]};
const banLocales=['La Tapeta - Blanes','La Tapeta - Lloret','La Tapeta - Girona','Can Mateu - Tordera',"Botiga d'en Mateu - Tordera",'Tribeca - Palafolls','La Tapa Ibérica - Tordera','Oficina'];
const banEuro=n=>((Number(n)||0)/100).toLocaleString('es-ES',{style:'currency',currency:'EUR'});
const banTextoBusqueda=texto=>String(texto||'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
function banCoincideBusqueda(m,busqueda){
 const q=banTextoBusqueda(busqueda);
 if(!q)return true;
 const texto=banTextoBusqueda([m.concepto,m.concepto_visible,m.referencia,m.fijo,m.tipo_suministro,m.aviso_factura?.proveedor,m.aviso_factura?.tipo,m.tipo_suministro==='Electricidad'||m.aviso_factura?.tipo==='Electricidad'?'luz':''].join(' '));
 return q.split(' ').every(t=>texto.includes(t));
}
function banPeriodo(id,valor){
 const [ano,mes]=valor.split('-');
 const anos=[...new Set([Number(ano),...(BANCO.anos||[])])].sort((a,b)=>b-a);
 const meses=['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
 return `<div class="ban-periodo"><label>Mes<select id="${id}Mes">${meses.map((m,i)=>`<option value="${String(i+1).padStart(2,'0')}" ${Number(mes)===i+1?'selected':''}>${m}</option>`).join('')}</select></label><label>Año<select id="${id}Ano">${anos.map(a=>`<option ${String(a)===ano?'selected':''}>${a}</option>`).join('')}</select></label></div>`;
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
function banEmpresasDelLocal(c){
 const l=typeof localActualFE==='function'?localActualFE():'';
 if(!l)return null;
 const e=[...new Set((c.empresasPorLocal||[]).filter(r=>r.local===l||r.local_contable===l).map(r=>r.empresa))];
 return e.length?e:null;
}
async function loadBancos(){
 if(BANCO.vista==='tareas')return btCargar(); // la portada con las tareas de Silvia (bancos-tareas.js)
 const version=++BANCO.version;BANCO.mes||=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Madrid',year:'numeric',month:'2-digit'}).format(new Date());
 const view=document.getElementById('view');view.innerHTML='<p class="mut">Cargando cuentas…</p>';
 try{
  const [c,anos]=await Promise.all([apiRaw('/api/bancos'),apiRaw('/api/bancos/anos').catch(()=>({data:[]}))]);
  if(CURRENT!=='bancos'||version!==BANCO.version)return;
  // Con un local elegido arriba, solo la empresa titular de ese local y sus cuentas. Para ver
  // otra empresa se cambia de local (o se elige «varios»). Viva la Pepa va aparte y no se toca.
  const delLocal=banEmpresasDelLocal(c);
  if(delLocal){c.empresasTodas=c.empresas;c.empresas=c.empresas.filter(e=>delLocal.includes(e));c.cuentas=c.cuentas.filter(x=>delLocal.includes(x.empresa)||(c.otrasEmpresas||[]).includes(x.empresa));}
  c.localFiltro=delLocal?localActualFE():'';
  BANCO.config=c;BANCO.anos=(anos.data||[]).filter(Number.isInteger);
  if(![...c.empresas,...(c.otrasEmpresas||[])].includes(BANCO.empresa))BANCO.empresa=c.empresas.length===1?c.empresas[0]:'';
  const cuentas=c.cuentas.filter(x=>x.empresa===BANCO.empresa);
  if(!cuentas.some(x=>String(x.id)===String(BANCO.cuenta)))BANCO.cuenta=cuentas[0]?.id||'';
  const enlace=/^#bancos\/(subir|cuenta|revisar)\?(.*)$/.exec(location.hash);
  const datos=enlace?new URLSearchParams(enlace[2]):null;
  if (enlace) {
   const titular=datos.get("titular");
   if(enlace[1]==="subir"&&c.empresas.includes(titular)){BANCO.empresa=titular;BANCO.cuenta='';}
   const seleccion=c.cuentas.find(x=>String(x.id)===datos.get("cuenta"));
   if (seleccion && [...c.empresas,...(c.otrasEmpresas||[])].includes(seleccion.empresa)) {
    BANCO.empresa=seleccion.empresa;BANCO.cuenta=seleccion.id;
   }
   if (/^20\d{2}-(0[1-9]|1[0-2])$/.test(datos.get("mes")||"")) BANCO.mes=datos.get("mes");
   BANCO.pendientes=datos.get("pendientes")==="1";
  }
  const cuentasVisibles=c.cuentas.filter(x=>x.empresa===BANCO.empresa);
  BANCO.datos=[];BANCO.alta=[];BANCO.grupo='';
  view.innerHTML=`<div class="ph ban-cabecera"><div>${BANCO.vista==='detalle'?'<button type="button" class="linkbtn" onclick="loadBancosInicio()">← Volver a las tareas</button>':'<div class="eyebrow">Contabilidad</div>'}<h1>${BANCO.vista==='detalle'?'Ajustes de Bancos':'Bancos'}</h1>${c.localFiltro?`<p class="mut" style="margin:4px 0 0;font-size:13px">Cuentas de <b>${esc(c.empresas.join(' y '))}</b>, titular de ${esc(nombreCortoLocal(c.localFiltro))}. Para ver otra empresa, cambia de local arriba.</p>`:''}</div>
   <button class="btn primary" id="banSubir">Subir extracto</button></div>
   <div class="ban-kpis" id="banKpis" aria-live="polite"></div>
   <div class="ban-pestanas hc-vistas" role="tablist" aria-label="Apartado de Bancos">
    <button type="button" role="tab" data-ban-pest="revisiones">Revisiones</button>
    <button type="button" role="tab" data-ban-pest="extractos">Extractos</button></div>
   <section class="card ban-card ban-linea" id="banLinea" data-ban-en="extractos" aria-label="Qué extractos tenemos">Cargando extractos…</section>
   <details id="banEstadoPanel" data-ban-en="revisiones" class="card ban-card ban-desplegable" open><summary>Movimientos por revisar</summary><div id="banEstadoCuentas" class="ban-desplegable-cuerpo" role="status">Cargando estado de las cuentas…</div></details>
   <section class="card ban-card ban-panel-control" data-ban-en="revisiones" aria-label="Cuenta y movimientos" ${BANCO.empresa?'':'hidden'}>
    <div class="ban-filtros-principales"><label>Empresa o titular fiscal<select id="banEmpresa"><option value="">Elige el titular fiscal</option>${c.empresas.map(e=>`<option value="${esc(e)}" ${e===BANCO.empresa?'selected':''}>${esc(e)}</option>`).join('')}${c.otrasEmpresas?.length?`<optgroup label="Otras empresas">${c.otrasEmpresas.map(e=>`<option value="${esc(e)}" ${e===BANCO.empresa?'selected':''}>${esc(e)}</option>`).join('')}</optgroup>`:''}</select></label><label>Cuenta<select id="banCuenta" ${!cuentasVisibles.length?'disabled':''}>${!cuentasVisibles.length?'<option>Elige una cuenta en la tabla</option>':''}${cuentasVisibles.map(x=>`<option value="${x.id}" ${String(x.id)===String(BANCO.cuenta)?'selected':''}>${esc(x.nombre)} · ${esc(x.empresa)} · •••• ${esc(x.ultimos4)}</option>`).join('')}</select></label>${banPeriodo('banFiltro',BANCO.mes)}<label>Buscar movimientos<input id="banBuscarMovimientos" type="search" maxlength="120" placeholder="Factor Energía, luz, referencia…" value="${esc(BANCO.busqueda)}"></label></div>
    <div id="banResumen" role="status"></div><div id="banCobertura"></div><div id="banClasificacionesConocidas"></div><div id="banConciliacionesExactas"></div>
    <div class="ban-accesos">
     <details id="banPendientesPanel" class="ban-desplegable" hidden><summary>Pendientes <span class="ban-contador" id="banPendientesTotal"></span></summary>
      <div class="ban-desplegable-cuerpo">
       <div class="toolbar ban-filtros-secundarios"><label><input type="checkbox" id="banPend" ${BANCO.pendientes?'checked':''}> Solo movimientos por revisar</label><label><input type="checkbox" id="banCoincidencias"> Solo cargos con posible factura</label></div>
       <div id="banCoincidenciasClaras"></div><div id="banBloques"></div><div id="banFacturasPendientes"></div><div id="banModelosPendientes"></div>
      </div>
     </details>

    </div>
   </section>
   <div data-ban-en="revisiones"><div id="banMovimientos"></div><div id="banTpvDiario"></div><div id="banCategoriasResumen"></div></div><details class="card ban-card" data-ban-en="extractos" open><summary>Subidas, cuentas y reglas</summary><div class="toolbar"><button class="btn sm" id="banCuentaNueva">Añadir cuenta</button><button class="btn sm" id="banReglasPrincipal">Reglas</button><button class="btn sm" id="banReglas">Reglas por concepto</button><button class="btn sm" id="banReglasConciliacion">Reglas de conciliación</button><button class="btn sm" id="banPlantillas">Plantillas de extractos</button></div><div id="banHistorial"></div><p>Puedes subir Excel, CSV, Norma 43 o un PDF con movimientos y saldos separables.</p><p>Se comprueban coincidencias por fecha, concepto, importe, saldo y referencia. Revisa la vista previa si hay operaciones idénticas o exportaciones con un formato distinto.</p><p>Silvia recibirá un recordatorio mensual por WhatsApp a partir de las 10:00 del primer día laborable. Si WhatsApp está desconectado, se intentará al reconectar. ${c.recordatorio?'Último estado: '+esc(c.recordatorio.mes)+' · '+esc(c.recordatorio.estado)+'.':''}</p></details>
`;
  // Dos apartados: Revisiones (lo del día a día) y Extractos (qué hay subido, qué falta y subir).
  if(enlace)BANCO.pestana=enlace[1]==='subir'?'extractos':'revisiones';
  banPestana(BANCO.pestana||'revisiones');
  document.querySelectorAll('#view [data-ban-pest]').forEach(b=>b.onclick=()=>banPestana(b.dataset.banPest));
  const estadoPanel=document.getElementById('banEstadoPanel');
  estadoPanel.ontoggle=()=>estadoPanel.open?banEstadoCuentas():undefined;
  document.getElementById('banResumen').onclick=e=>{
   if(!e.target.closest('[data-ban-limpiar]'))return;
   BANCO.grupo='';BANCO.estadoFiltro='';
   for(const id of ['banPend','banCoincidencias'])document.getElementById(id).checked=false;
   for(const id of ['banGrupo','banEstadoFiltro']){const el=document.getElementById(id);if(el)el.value='';}
   banPintar();
  };
  document.getElementById('banEmpresa').onchange=async e=>{BANCO.empresa=e.target.value;BANCO.cuenta='';BANCO.cuentaManual='';await loadBancos();};
  document.getElementById('banReglasPrincipal').onclick=banReglasPanel;
  document.getElementById('banCuentaNueva').onclick=()=>banCrearCuenta();
  document.getElementById('banSubir').onclick=banImportar;
  document.getElementById('banReglas').onclick=banReglas;
  document.getElementById('banReglasConciliacion').onclick=banReglasConciliacion;
  document.getElementById('banPlantillas').onclick=banPlantillas;
  document.getElementById('banCuenta').onchange=e=>{BANCO.cuenta=e.target.value;BANCO.cuentaManual=e.target.value;banCargar();};
  for(const id of ['banFiltroMes','banFiltroAno'])document.getElementById(id).onchange=()=>{BANCO.mes=banLeerPeriodo(document,'banFiltro');banCargar();};
  document.getElementById('banBuscarMovimientos').oninput=e=>{BANCO.busqueda=e.target.value;banPintar();};
  document.getElementById('banPend').onchange=banPintar;
  document.getElementById('banCoincidencias').onchange=banPintar;
  await banCargar();
  if (enlace && CURRENT==="bancos" && version===BANCO.version) {
   escribirUrl("bancos");
   if (enlace[1]==="subir") datos.get('titular')&&!BANCO.cuenta?banCrearCuenta(true):banImportar(true);
   if(datos.get("pendientes")==="1") {
    const panel=document.getElementById('banPendientesPanel');
    if(!panel.hidden){panel.open=true;panel.scrollIntoView({block:'start'});}
   }
   if (enlace[1]==="revisar") {
    const movimiento=BANCO.datos.find(m=>String(m.id)===datos.get("movimiento"));
    if (movimiento) banRevisar(movimiento);
    else toast("No encontramos ese movimiento en la cuenta y el mes indicados.");
   }
  }
 }catch(e){if(CURRENT==='bancos')view.innerHTML=`<p role="alert">${esc(e.message)}</p>`;}
}
async function banCargar(){
 if(BANCO.vista==='tareas')return btCargar();
 banLineaTemporal();
 if(document.getElementById('banEstadoPanel').open)banEstadoCuentas();
 document.getElementById('banCobertura').innerHTML='';
 document.getElementById('banCategoriasResumen').innerHTML='';
 if(!BANCO.cuenta){document.getElementById('banMovimientos').innerHTML=(BANCO.config?.cuentas||[]).length?'<div class="card ban-card">Pulsa «Revisar» junto a una cuenta para abrir sus movimientos.</div>':'';return;}
 if(!BANCO.mes)return;
 const lectura=++BANCO.lectura,version=BANCO.version,cuenta=BANCO.cuenta,mes=BANCO.mes;
 const mismaVista=BANCO.vistaCargada===cuenta+'|'+mes;
 if(!mismaVista){
  BANCO.avisosFactura=[];
  const panel=document.getElementById('banPendientesPanel');panel.open=false;panel.hidden=true;
  for(const id of ['banBloques','banFacturasPendientes','banModelosPendientes'])document.getElementById(id).innerHTML='';
 }
 if(!mismaVista){BANCO.datos=[];BANCO.alta=[];document.getElementById('banResumen').innerHTML='';document.getElementById('banMovimientos').innerHTML='<p class="mut">Cargando movimientos…</p>';document.getElementById('banHistorial').innerHTML='';}
 try{
 const query='?cuenta='+cuenta+'&mes='+encodeURIComponent(mes);
 const esActual=()=>CURRENT==='bancos'&&lectura===BANCO.lectura&&version===BANCO.version&&cuenta===BANCO.cuenta&&mes===BANCO.mes;
 const lote=BANCO.config.conciliacionPorBloques?apiRaw('/api/bancos/propuestas-lote'+query).catch(e=>({data:[],error:e.message})):Promise.resolve(null);
 const r=await apiRaw('/api/bancos/movimientos'+query);
 if(!esActual())return;
 BANCO.datos=r.data;BANCO.alta=[];BANCO.planesGrupos={};BANCO.vistaCargada=cuenta+'|'+mes;
 if(BANCO.config.conciliacionPorBloques)banBloques(null,r.cierre);
 if(BANCO.config.conciliacionPorBloques&&!r.cierre){
  Promise.all(['nominas','efectivo','fijos'].map(async grupo=>{
   try{return [grupo,await apiRaw('/api/bancos/clasificaciones-conocidas'+query+'&grupo='+grupo)];}
   catch{return [grupo,{error:true}];}
  })).then(pares=>{if(esActual()){BANCO.planesGrupos=Object.fromEntries(pares);banBloques(null,r.cierre);banPintar();}});
 }
 banVistaClasificaciones(query,esActual);
 banVistaConciliacionesExactas(query,esActual);
 banPintar();
 lote.then(propuestas=>{if(!esActual()||!propuestas)return;BANCO.alta=propuestas.data||[];banBloques(propuestas.error,r.cierre);banPintar();});
 banMostrarAvisosFactura(query,esActual);

 const pendientes=r.data.filter(m=>m.categoria==='Impuestos y tributos AEAT'&&m.clasificacion_modelo==='Pendiente');
 document.getElementById('banModelosPendientes').innerHTML=pendientes.length?`<section><h3>Impuestos con modelo pendiente</h3>${pendientes.map(m=>`<div class="row"><span class="grow">${esc(fechaCorta(m.fecha))} · ${esc(m.concepto)} · ${esc(m.clasificacion_periodo)} · ${banEuro(m.importe)}</span><button type="button" class="btn sm" data-modelo-pendiente="${Number(m.id)}">Revisar</button></div>`).join('')}</section>`:'';
 document.querySelectorAll('[data-modelo-pendiente]').forEach(b=>b.onclick=()=>banRevisar(r.data.find(m=>String(m.id)===b.dataset.modeloPendiente)));
 const diario=document.getElementById('banTpvDiario');
 if(diario)banPintarTpvDiario(diario,r.tpvDiario||[]);
 if(r.resumenCategorias?.length)document.getElementById('banCategoriasResumen').insertAdjacentHTML('beforeend',`<details class="card ban-card">
  <summary>Resumen del mes por categoría y local</summary>${r.resumenCategorias.map(g=>`<div class="row"><span class="grow">${esc(g.categoria)}
  ${g.local?' · '+esc(g.local):''}${g.modelo?' · Modelo '+esc(g.modelo):''} · ${g.movimientos} movimientos</span><b>${banEuro(g.importe)}</b></div>`).join('')}</details>`);
 const huecos=(r.cobertura||[]).filter(p=>!p.cubierto);
 document.getElementById('banCobertura').innerHTML=huecos.length?`<div class="ban-alerta-extracto">
  <strong>Falta extracto</strong><span>${huecos.map(p=>esc(fechaCorta(p.desde))+' – '+esc(fechaCorta(p.hasta))).join(' · ')}</span>
  <button class="btn sm" type="button" id="banSubirFaltante">Subir este extracto</button>
  <details><summary>Dónde descargarlo</summary><p>En CaixaBank o Sabadell, abre la cuenta y entra en sus movimientos. Elige las fechas que faltan y usa la opción de descargar o exportar los movimientos. Elige Excel o CSV si el banco los ofrece.</p></details></div>`:'';
 document.getElementById('banSubirFaltante')?.addEventListener?.('click',()=>banImportar(true));
 document.getElementById('banHistorial').innerHTML=r.importaciones.map(i=>`<p>${esc(i.archivo)} · ${i.desde?esc(fechaCorta(i.desde))+' – '+esc(fechaCorta(i.hasta)):'Sin periodo acreditado'} · ${Number(i.nuevos)} nuevos · ${Number(i.duplicados)} coincidencias omitidas · ${esc(i.estado)} ${i.estado==='confirmada'?`<button class="btn sm" data-anular-importacion="${i.id}">Anular importación</button>`:''}</p>`).join('')||'<p>Sin extractos confirmados para este mes.</p>';
 document.querySelectorAll('[data-anular-importacion]').forEach(b=>b.onclick=async()=>{if(!await confirmModal('¿Anular los movimientos nuevos de esta importación? Se conservará el historial. Si hay facturas conciliadas, primero deberás desvincularlas.'))return;b.disabled=true;try{await apiSend('POST','/api/bancos/anular-importacion',{id:b.dataset.anularImportacion});await banCargar();}catch(e){toast(e.message);b.disabled=false;}});
 }catch(e){toast(e.message);}
}
async function banVistaConciliacionesExactas(query,esActual) {
 const caja=document.getElementById('banConciliacionesExactas');
 try{
  const url='/api/bancos/conciliaciones-exactas', plan=await apiRaw(url+query);
  if(!esActual())return;
  caja.innerHTML=plan.total?`<button class="btn" type="button">Ver ${plan.total} coincidencias de alta confianza</button>`:'';
  const cuenta=BANCO.cuenta,mes=BANCO.mes;
  if(plan.total)caja.querySelector('button').onclick=()=>{
   const ov=modal('Coincidencias de alta confianza',`<p>El número de factura y el importe coinciden. Al conciliar se registra el pago con la fecha del banco.</p>
    <div class="ban-scroll">${plan.data.map(m=>`<div class="row"><span class="grow">${esc(m.concepto)}<br>${esc(m.proveedor)} · ${esc(m.numero)}</span><b>${banEuro(-Number(m.importe))}</b></div>`).join('')}</div>
    <p role="alert"></p><button class="btn primary" type="button">Conciliar coincidencias</button>`);
   const btn=ov.querySelector('.primary');
   btn.onclick=async()=>{
    btn.disabled=true;
    try{
     const r=await apiSend('POST',url,{cuenta,mes,huella:plan.huella});
     ov.remove();toast(r.total+' coincidencias conciliadas');await banCargar();
    }catch(e){ov.querySelector('[role="alert"]').textContent=e.message;btn.disabled=false;}
   };
  };
 }catch(e){if(esActual())caja.textContent='No se pudieron consultar las coincidencias de alta confianza.';}
}
async function banVistaClasificaciones(query,esActual) {
 const caja=document.getElementById('banClasificacionesConocidas');
 try{
  const plan=await apiRaw('/api/bancos/clasificaciones-conocidas'+query);
  if(!esActual())return;
  caja.innerHTML=plan.total?`<button class="btn" type="button">Ver ${plan.total} clasificaciones que ya se conocen</button>`:'';
  const cuenta=BANCO.cuenta,mes=BANCO.mes;
  if(plan.total)caja.querySelector('button').onclick=()=>{
   const ov=modal('Clasificaciones que ya se conocen',`<div class="ban-scroll">${plan.data.map(m=>`<div class="row"><span class="grow">${esc(fechaCorta(m.fecha))} · ${esc(m.concepto)}<br>${esc(m.categoria)}${m.local?' · '+esc(m.local):''}</span><b>${banEuro(m.importe)}</b></div>`).join('')}</div>
    <p role="alert"></p><button class="btn primary" type="button">Clasificar ${plan.total} movimientos</button>`);
   const btn=ov.querySelector('.primary');
   btn.onclick=async()=>{
    btn.disabled=true;
    try{
     const r=await apiSend('POST','/api/bancos/clasificaciones-conocidas',{cuenta,mes,huella:plan.huella});
     ov.remove();toast(r.total+' movimientos clasificados');await banCargar();
    }catch(e){ov.querySelector('[role="alert"]').textContent=e.message;btn.disabled=false;}
   };
  };
 }catch(e){if(esActual())caja.textContent='No se pudieron consultar las clasificaciones automáticas.';}
}
async function banMostrarAvisosFactura(query,esActual){
 const caja=document.getElementById('banFacturasPendientes');
 if(!BANCO.config.tiposFacturaPendiente)return;
 try{
  const {data}=await apiRaw('/api/bancos/facturas-por-reclamar'+query);
  if(!esActual())return;
  BANCO.avisosFactura=data;
  banActualizarContadorPendientes();
  caja.innerHTML=data.length?`<section><h3>Facturas pendientes</h3>${data.map(f=>{
   const url='#bancos/revisar?'+new URLSearchParams({cuenta:f.cuenta_id,mes:f.fecha.slice(0,7),movimiento:f.movimiento_id});
   return `<div class="row"><span class="grow"><b>${esc(f.proveedor)}</b> · ${esc(f.tipo)}
    <small class="ban-secundario">${esc(fechaMesLargo(f.periodo))} · ${f.estado==='reclamada'?'Ya reclamada':'Por reclamar'} · ${banEuro(f.importe)}</small></span>
    <a class="btn sm" href="${esc(url)}">Ver cargo</a></div>`;
  }).join('')}</section>`:'';
 }catch(e){if(esActual())caja.textContent=e.message;}
}
function banMesesRecientes(hoy=new Date().toLocaleDateString("sv-SE",{timeZone:"Europe/Madrid"})) {
 const [ano,mes]=hoy.split('-').map(Number);
 return [new Date(Date.UTC(ano,mes-2,1)).toISOString().slice(0,7),hoy.slice(0,7)];
}
function banPestana(k){
 BANCO.pestana=k;
 document.querySelectorAll('#view [data-ban-pest]').forEach(b=>{const on=b.dataset.banPest===k;b.classList.toggle('on',on);b.setAttribute('aria-selected',on);});
 document.querySelectorAll('#view [data-ban-en]').forEach(el=>{el.hidden=el.dataset.banEn!==k||(el.classList.contains('ban-panel-control')&&!BANCO.empresa);});
}
// ── Las tres cifras de arriba: qué hay que hacer hoy ─────────────────────────────────────
function banPintarKpis(){
 const caja=document.getElementById('banKpis');if(!caja)return;
 const e=BANCO.resumenExtractos, r=BANCO.resumenRevision;
 const tile=(n,t,sub,tono,destino)=>`<a class="ban-kpi ${tono}" href="${destino}"><b class="tnum">${n==null?'…':n}</b><span>${esc(t)}</span><small>${esc(sub)}</small></a>`;
 caja.innerHTML=
  tile(r?.error?'—':r?.reciente,'por revisar',r?.error?'no se ha podido contar':r?'este mes y el anterior':'contando…',r?.reciente?'mal':'bien','#bancos')+
  // Si no falta ningún extracto pero hay cuentas sin dar de alta, la cifra grande es la de cuentas:
  // un «0» en rojo no se entiende.
  (e&&!e.huecos&&e.sinAlta
   ?tile(e.sinAlta,e.sinAlta===1?'cuenta sin dar de alta':'cuentas sin dar de alta','se dan de alta al subir su primer extracto','mal','#bancos')
   :tile(e?.huecos,e?.huecos===1?'extracto por subir':'extractos por subir',e?.sinAlta?`y ${e.sinAlta} ${e.sinAlta===1?'cuenta':'cuentas'} sin dar de alta`:'hasta el mes pasado',(e?.huecos||e?.sinAlta)?'mal':'bien','#bancos'))+
  tile(r?.antiguo,'de meses antiguos','sin prisa','', '#bancos');
 caja.querySelectorAll('a')[0].onclick=e2=>{e2.preventDefault();banPestana('revisiones');document.getElementById('banEstadoPanel')?.scrollIntoView({behavior:'smooth'});};
 caja.querySelectorAll('a')[1].onclick=e2=>{e2.preventDefault();banPestana('extractos');document.getElementById('banLinea')?.scrollIntoView({behavior:'smooth'});};
 caja.querySelectorAll('a')[2].onclick=e2=>{e2.preventDefault();banPestana('revisiones');const d=document.querySelector('[data-ban-antiguos]');if(d){d.open=true;d.scrollIntoView({behavior:'smooth'});}};
}

// ── Línea temporal de extractos ─────────────────────────────────────────────────────────
// Una fila por cuenta: verde lo que tenemos, rojo lo que falta (y hay que subir) y gris rayado
// lo que falta de antes del inicio del historial (no hace falta subirlo). Solo enseña.
async function banLineaTemporal(){
 const caja=document.getElementById('banLinea');
 if(!caja)return;
 try{
  let r=await apiRaw('/api/bancos/cobertura');
  if(!caja.isConnected)return;
  const cuentas=(BANCO.config.cuentas||[]).filter(x=>!(BANCO.config.otrasEmpresas||[]).includes(x.empresa)||BANCO.empresa===x.empresa);
  const porId=new Map((r.data||[]).map(x=>[String(x.cuenta_id),x]));
  const hoy=r.hoy;
  const inicios=(r.data||[]).map(x=>x.desde).filter(Boolean).sort();
  // Empieza el mes del primer extracto (o 12 meses atrás si aún no hay ninguno) y acaba hoy.
  const atras=new Date(hoy+'T12:00:00Z');atras.setUTCMonth(atras.getUTCMonth()-11);
  const ini=((inicios[0]||atras.toISOString().slice(0,10)).slice(0,7))+'-01';
  const dia=f=>Date.parse(f+'T00:00:00Z')/86400000;
  const total=Math.max(1,dia(hoy)-dia(ini)+1);
  const pos=f=>Math.max(0,Math.min(100,(dia(f)-dia(ini))/total*100));
  const ancho=(a,b)=>Math.max(.6,(dia(b)-dia(a)+1)/total*100);
  const f=x=>{const d=new Date(x+'T12:00:00Z');return d.toLocaleDateString('es-ES',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}).replace('.','');};
  // Marcas de mes: todas si caben, si no una de cada tres.
  const meses=[];for(let d=new Date(ini+'T12:00:00Z');d.toISOString().slice(0,10)<=hoy;d.setUTCMonth(d.getUTCMonth()+1))meses.push(d.toISOString().slice(0,7));
  const paso=meses.length>15?3:1;
  const marcas=meses.map((m,i)=>i%paso?'':`<span style="left:${pos(m+'-01')}%">${esc(new Date(m+'-15T12:00:00Z').toLocaleDateString('es-ES',{month:'short',timeZone:'UTC'}).replace('.',''))}${m.endsWith('-01')||i===0?` <b>${m.slice(2,4)}</b>`:''}</span>`).join('');
  let faltanTotal=0;
  const filas=cuentas.map(c=>{
   const x=porId.get(String(c.id));
   // El mes que está corriendo no es un hueco: todavía no ha terminado. Se pinta «en curso».
   const iniMes=hoy.slice(0,7)+'-01';
   const tramos=(x?.tramos||[]).flatMap(t=>{
    if(t.cubierto||t.hasta<iniMes)return [t];
    const antes=t.desde<iniMes?[{...t,hasta:new Date(Date.parse(iniMes+'T12:00:00Z')-86400000).toISOString().slice(0,10)}]:[];
    return [...antes,{...t,desde:t.desde<iniMes?iniMes:t.desde,curso:true}];
   });
   const faltan=tramos.filter(t=>!t.cubierto&&t.obligatorio&&!t.curso);
   faltanTotal+=faltan.length+(x?.desde?0:1);
   const barras=tramos.map(t=>`<i class="${t.cubierto?'ok':t.curso?'curso':t.obligatorio?'falta':'antes'}" style="left:${pos(t.desde)}%;width:${ancho(t.desde,t.hasta)}%" title="${esc((t.cubierto?'Tenemos':'Falta')+': '+f(t.desde)+' – '+f(t.hasta))}"></i>`).join('');
   const resumen=!x?.desde?'<span class="ban-l-falta">Sin extractos todavía</span>'
    :`<span>Tenemos del <b>${esc(f(x.desde))}</b> al <b>${esc(f(x.hasta))}</b></span>`;
   const curso=tramos.some(t=>t.curso)&&x?.desde?' <span class="ban-l-curso">· este mes, en curso</span>':'';
   const huecos=faltan.map(t=>`<a class="ban-l-hueco" href="#bancos/subir?${esc(new URLSearchParams({cuenta:c.id,mes:t.desde.slice(0,7)}))}">Falta ${esc(f(t.desde))} – ${esc(f(t.hasta))} · Subir</a>`).join('');
   return `<div class="ban-l-fila">
     <div class="ban-l-cta"><b>${esc(c.banco)} •••• ${esc(c.ultimos4)}</b><small>${esc(c.empresa)}</small></div>
     <div class="ban-l-pista">${barras}<span class="ban-l-hoy" style="left:100%"></span></div>
     <div class="ban-l-txt">${resumen}${huecos||(x?.desde?` <span class="ban-l-ok">· al día${curso?' (este mes, en curso)':''}</span>`:'')}</div></div>`;
  }).join('');
  // Con un local elegido, solo las que faltan de SU empresa. Se compara por la última palabra
  // del nombre (SLU, Salinas, Torres, Ayllón) porque «Mateo»/«Mateu» y las tildes varían.
  if(BANCO.config?.localFiltro){
   const ult=t=>String(t||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim().split(/\s+/).pop();
   const mias=new Set((BANCO.config.empresas||[]).map(ult));
   r={...r,sinAlta:(r.sinAlta||[]).filter(e=>mias.has(ult(e.titular)))};
  }
  const nSin=(r.sinAlta||[]).length;
  const sinAlta=nSin?`<div class="ban-l-sinalta"><b>Cuentas que faltan en el panel (${nSin})</b><span>Sin darlas de alta no se puede subir su extracto. Toca una para añadirla:</span>
    <div>${(r.sinAlta||[]).map(e=>`<button type="button" class="ban-l-alta" data-ban-alta="${esc(e.titular)}|${esc(e.banco)}">+ ${esc(e.banco)} · ${esc(e.titular.split(' ')[0]==='Del'?'Del Amor SLU':e.titular.split(' ')[0])}</button>`).join('')}</div></div>`:'';
  BANCO.resumenExtractos={huecos:faltanTotal,sinAlta:nSin};
  banPintarKpis();
  caja.innerHTML=`<div class="ban-l-cab"><h2>Extractos</h2>
    <span class="pill ${faltanTotal?'bad':nSin?'warn':'ok'}">${faltanTotal?faltanTotal+(faltanTotal===1?' extracto por subir':' extractos por subir'):nSin?'Extractos al día':'Todo al día'}</span>${nSin?`<span class="pill warn">${nSin} ${nSin===1?'cuenta':'cuentas'} sin dar de alta</span>`:''}
    <span class="ban-l-ley"><i class="ok"></i>Tenemos <i class="falta"></i>Falta <i class="curso"></i>Mes en curso <i class="antes"></i>Antes del historial</span></div>
   <div class="ban-l-marcas"><span></span><div>${marcas}</div></div>
   ${filas||'<p class="mut">No hay cuentas registradas.</p>'}${sinAlta}`;
  caja.querySelectorAll('[data-ban-alta]').forEach(b=>b.onclick=()=>{const [titular,banco]=b.dataset.banAlta.split('|');banCrearCuenta(false,{titular,banco});});
 }catch(e){if(caja.isConnected)caja.textContent='No se pudo leer qué extractos hay: '+e.message;}
}

async function banEstadoCuentas(){
 const caja=document.getElementById('banEstadoCuentas');
 if(!caja||!BANCO.mes)return;
 const cuentas=(BANCO.config.cuentas||[]).filter(x=>!(BANCO.config.otrasEmpresas||[]).includes(x.empresa)||BANCO.empresa===x.empresa);
 const sinCuenta=(BANCO.config.empresas||[]).filter(e=>!BANCO.config.cuentas.some(c=>c.empresa===e));
 const titulares=sinCuenta.map(titular=>`<div class="row"><span class="grow">${esc(titular)} · Sin cuenta</span><a class="btn sm" href="#bancos/subir?${esc(new URLSearchParams({titular}))}">Subir extracto</a></div>`).join('');
 // Sin cuentas no hay nada que contar: el indicador de arriba no puede quedarse en «contando…».
 if(!cuentas.length) {
  BANCO.resumenRevision={reciente:0,antiguo:0};banPintarKpis();
  caja.innerHTML=titulares||'<p>Aún no hay ninguna cuenta del banco dada de alta. Empieza en la pestaña <b>Extractos</b>: sube el primer extracto y la cuenta se da de alta sola.</p>';
  return;
 }
 const mesSeleccionado=BANCO.mes;
 const recientes=banMesesRecientes();
 const ultimoAno=Number(recientes[1].slice(0,4));
 const anos=[...new Set([ultimoAno,Number(mesSeleccionado.slice(0,4)),...(BANCO.anos||[])])].sort((a,b)=>a-b);
 const ano=BANCO.anoEstado||ultimoAno, pos=anos.indexOf(ano);
 const abiertos=caja.querySelector('[data-ban-antiguos]')?.open||false;
 const revision=(BANCO.estadoLectura||0)+1;
 BANCO.estadoLectura=revision;
 try{
  const consultar=[...new Set([ano,...recientes.map(m=>Number(m.slice(0,4)))])];
  const bloques=await Promise.all(consultar.map(y=>apiRaw('/api/bancos/estado?mes='+y+'-01')));
  if(!caja.isConnected||revision!==BANCO.estadoLectura)return;
  const celdas=new Map(bloques.flatMap(b=>b.data).map(r=>[r.cuenta_id+'|'+r.mes,r]));
  const antiguos=Array.from({length:12},(_,i)=>ano+'-'+String(i+1).padStart(2,'0')).filter(m=>m<recientes[0]);
  const pendientes=x=>Math.max(0,Number(x?.total||0)-Number(x?.resueltos||0));
  const conteo=meses=>cuentas.reduce((n,c)=>n+meses.reduce((s,m)=>s+pendientes(celdas.get(c.id+'|'+m)),0),0);
  const tabla=(meses,destacar)=>meses.length?`<div class="ban-scroll"><table><thead><tr><th>Cuenta</th>
   ${meses.map(m=>`<th>${esc(fechaMesLargo(m))}</th>`).join('')}</tr></thead><tbody>${cuentas.map(c=>`<tr>
   <th>${esc(c.banco)} •••• ${esc(c.ultimos4)}<small class="ban-secundario">${esc(c.empresa)}</small></th>
   ${meses.map(m=>{
    const x=celdas.get(c.id+'|'+m), revisar=pendientes(x), sin=Number(x?.sin_extracto||0);
    const titulo=`${revisar} movimientos por revisar · ${sin} ${sin===1?'día':'días'} sin extracto`;
    const params={cuenta:c.id,mes:m};
    const url='#bancos/cuenta?'+new URLSearchParams({...params,...(revisar?{pendientes:'1'}:{})});
    const falta=sin?`<small class="ban-secundario"><a href="#bancos/subir?${esc(new URLSearchParams(params))}">Subir extracto</a></small>`:'';
    return `<td title="${esc(titulo)}"><a class="ban-enlace ${revisar&&destacar?'ban-por-revisar':''}" aria-label="${esc('Revisar '+fechaMesLargo(m)+' · '+titulo)}" href="${esc(url)}">Revisar${revisar?' ('+revisar+')':''}</a>${falta}</td>`;
   }).join('')}</tr>`).join('')}</tbody></table></div>`:'<p class="mut">No hay meses antiguos en este año.</p>';
  const totalReciente=conteo(recientes);
  BANCO.resumenRevision={reciente:totalReciente,antiguo:conteo(antiguos)};banPintarKpis();
  // Este mes y el anterior: una tarjeta por cuenta, con lo que queda y una barra de avance.
  const tarjetas=`<div class="ban-tarjetas">${cuentas.map(c=>{
   const meses=recientes.map(m=>{const x=celdas.get(c.id+'|'+m);return {m,x,rev:pendientes(x),tot:Number(x?.total||0)};});
   const rev=meses.reduce((a,b)=>a+b.rev,0), tot=meses.reduce((a,b)=>a+b.tot,0);
   const hecho=tot?Math.round((tot-rev)/tot*100):100;
   // Sin ningún movimiento en los dos meses no es «todo revisado»: casi siempre es que falta el extracto.
   if(!tot)return `<div class="ban-tarjeta vacia">
    <div class="ban-t-cab"><b>${esc(c.banco)} •••• ${esc(c.ultimos4)}</b><small>${esc(c.empresa)}</small></div>
    <div class="ban-t-num"><b class="tnum">—</b><span>sin movimientos estos dos meses</span></div>
    <a class="ban-t-mes pend" href="#bancos/subir?${esc(new URLSearchParams({cuenta:c.id,mes:recientes[0]}))}"><span>¿Falta el extracto?</span><b>Subir extracto</b></a>
   </div>`;
   return `<div class="ban-tarjeta ${rev?'':'ok'}">
    <div class="ban-t-cab"><b>${esc(c.banco)} •••• ${esc(c.ultimos4)}</b><small>${esc(c.empresa)}</small></div>
    <div class="ban-t-num"><b class="tnum">${rev}</b><span>${rev===1?'movimiento por revisar':'movimientos por revisar'}</span></div>
    <div class="ban-t-barra" title="${hecho}% revisado"><i style="width:${hecho}%"></i></div>
    <div class="ban-t-meses">${meses.map(({m,rev:r2,tot:t2})=>{
      const url='#bancos/cuenta?'+new URLSearchParams({cuenta:c.id,mes:m,...(r2?{pendientes:'1'}:{})});
      return `<a class="ban-t-mes ${r2?'pend':''}" href="${esc(url)}"><span>${esc(fechaMesLargo(m).replace(/ de \d{4}$/,''))}</span><b>${t2?(r2?r2+' por revisar':'revisado ✓'):'sin movimientos'}</b></a>`;}).join('')}</div>
   </div>`;}).join('')}</div>`;
  caja.innerHTML=`<section class="ban-matriz" aria-label="Estado de todas las cuentas">
   <h3>Este mes y el anterior <span class="pill ${totalReciente?'bad':''}">${totalReciente} por revisar</span></h3>
   ${tarjetas}${titulares}
   <details class="ban-meses-antiguos" data-ban-antiguos ${abiertos?'open':''}>
    <summary>Meses antiguos (sin prisa) · ${conteo(antiguos)} por revisar en ${ano}</summary>
    <div class="toolbar"><button type="button" class="btn sm" data-ban-ano="-1" ${pos<=0?'disabled':''} aria-label="Año anterior">‹</button><b>${ano}</b><button type="button" class="btn sm" data-ban-ano="1" ${pos>=anos.length-1?'disabled':''} aria-label="Año siguiente">›</button></div>
    ${tabla(antiguos,false)}
   </details></section>`;
  caja.querySelectorAll('[data-ban-ano]').forEach(b=>b.onclick=()=>{BANCO.anoEstado=anos[pos+Number(b.dataset.banAno)];banEstadoCuentas();});
 }catch(e){
  if(caja.isConnected&&revision===BANCO.estadoLectura){
   caja.textContent='No se ha podido cargar el estado de las cuentas: '+e.message;
   // Que el indicador diga que no se sabe, en vez de quedarse cargando para siempre.
   if(!BANCO.resumenRevision){BANCO.resumenRevision={reciente:null,antiguo:null,error:true};banPintarKpis();}
  }
 }
}
function banPintarTpvDiario(caja,filas){
 if(!filas.length){caja.innerHTML='';return;}
 caja.innerHTML=`<details class="card ban-card"><summary>TPV por fecha y local</summary>
  <div class="ban-scroll"><table><thead><tr><th>Fecha</th><th>Local</th><th>Abonado</th><th>Comisión</th><th>Ágora</th></tr></thead><tbody>
  ${filas.map((x,i)=>`<tr><td>${esc(fechaCorta(x.fecha))}${x.fecha_venta===false?'<small class="mut ban-secundario">Fecha del banco</small>':''}</td><td>${esc(x.local)}</td><td>${banEuro(x.abonos)}</td><td>${banEuro(x.comisiones)}</td>
   <td>${!x.local?'Local sin asignar':x.fecha_venta===false?'Sin fecha de venta':`<button class="btn sm" data-tpv-agora="${i}">Comparar</button>`}</td></tr>`).join('')}</tbody></table></div></details>`;
 for(const b of caja.querySelectorAll('[data-tpv-agora]'))b.onclick=async()=>{
  const x=filas[Number(b.dataset.tpvAgora)],qs=new URLSearchParams({from:x.fecha,to:x.fecha,locales:x.local});
  b.disabled=true;
  const celda=b.parentElement;
  try{
   const r=await apiRaw('/api/agora/informe/pagos?'+qs);
   if(r.data?.local!==x.local||r.errores?.length)throw Error('Ágora no disponible para este local y fecha.');
   const tarjetas=r.data.filas.filter(f=>!/(regalo|gift|bono)/i.test(f.metodo)&&/tarjeta|card|visa|mastercard/i.test(f.metodo));
   if(!tarjetas.length)throw Error('Ágora no devuelve un método de tarjeta identificable ese día.');
   const total=tarjetas.reduce((n,f)=>n+Math.round(Number(f.importe)*100),0);
   celda.textContent=`Ágora ${banEuro(total)} · Abono menos ventas ${banEuro(Number(x.abonos)-total)}`;
  } catch(e){celda.textContent=e.message;}
 };
}
function banEstado(m, propuesta) {
 if(m.automatico_id)return {texto:'Automático',clase:'ok',accion:'Revisar automático'};
 if(m.traspaso_con)return {texto:'Traspaso interno',clase:'ok',accion:'Ver traspaso'};
 if(m.factura_id)return {texto:'Conciliado',clase:'ok',accion:'Ver facturas'};
 if(m.revisado&&m.categoria!=='Pago a proveedor')return {texto:m.categoria,clase:'ok',accion:'Ver clasificación'};
 if(m.revision_nomina)return {texto:m.revision_nomina,clase:'warn',accion:'Ver propuesta'};
 if(m.fijo)return {texto:m.tipo_fijo==='variable'?'Gasto recurrente · importe variable':m.tipo_fijo==='fijo'?'Gasto recurrente · importe fijo':'Gasto recurrente · importe por comprobar',clase:'warn',accion:'Clasificar'};
 if(propuesta)return {texto:'Alta confianza',clase:'ok',accion:'Ver propuesta'};
 if(m.entre_empresas)return {texto:'Entre empresas del grupo',clase:'warn',accion:'Ver propuesta'};
 if(m.pareja)return {texto:'Traspaso interno propuesto',clase:'warn',accion:'Confirmar traspaso'};
 if(!m.revisado&&m.sugerencia&&m.sugerencia.categoria!=='Pago a proveedor')
  return {texto:'Sugerida: '+m.sugerencia.categoria,clase:'warn',accion:'Clasificar'};
 if(m.transferencia_pendiente&&!m.revisado)return {texto:'Transferencia por identificar',clase:'',accion:'Clasificar'};
 if(m.categoria==='Por clasificar'&&!m.revisado)return {texto:'Por clasificar',clase:'warn',accion:'Clasificar'};
 if(m.sin_factura&&!m.revisado)return {texto:'Sin factura',clase:'',accion:'Clasificar'};
 if(m.revisado && m.categoria==='Pago a proveedor')return {texto:'Sin conciliar',clase:'',accion:'Buscar factura'};
 if(m.revisado || Number(m.importe)>0)return {texto:m.revisado?m.categoria:'Ingreso por clasificar',clase:'',accion:'Clasificar'};
 if(m.propuesta_clara)return {texto:'Coincidencia clara',clase:'ok',accion:'Ver propuesta'};
 if(m.coincidencias>1)return {texto:'Varias coincidencias',clase:'warn',accion:'Comparar facturas'};
 if(m.coincidencia_exacta)return {texto:'Posible factura',clase:'warn',accion:'Ver propuesta'};
 return {texto:'Sin conciliar',clase:'',accion:'Buscar factura'};
}
function banFacturaTexto(f) {
 return [f.proveedor,f.numero_factura||f.numero||'#'+f.id,f.empresa_original,f.local,f.fecha&&fechaCorta(f.fecha)].filter(Boolean).join(' · ');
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

const banGrupos = [
 ['cobros-tpv','Cobros TPV'],['comisiones-tpv','Comisiones TPV'],['alta','Alta confianza'],
 ['nominas','Nóminas'],['fijos','Gastos fijos'],['traspasos','Traspasos'],['efectivo','Ingresos de efectivo'],
 ['entre-empresas','Entre empresas del grupo'],['proveedor-probable','Proveedores con factura probable'],['ticket-dia','Tickets del mismo día'],['sin-identificar','Transferencias por identificar'],['anticipos','Anticipos por clasificar'],['otras-sugerencias','Otras sugerencias'],['resto','Resto por revisar'],
];
const banMovimientoResuelto=m=>Boolean(m.factura_id||m.traspaso_con||m.revisado&&m.categoria!=='Pago a proveedor');
function banActualizarContadorPendientes(){
 const pendientes=new Set(BANCO.datos.filter(m=>!banMovimientoResuelto(m)||
  m.categoria==='Impuestos y tributos AEAT'&&m.clasificacion_modelo==='Pendiente').map(m=>String(m.id)));
 for(const f of BANCO.avisosFactura)pendientes.add(String(f.movimiento_id));
 const contador=document.getElementById('banPendientesTotal');
 contador.textContent=String(pendientes.size);
 contador.classList?.toggle('ban-pendientes-antiguos',!banMesesRecientes().includes(BANCO.mes));
}
function banGrupo(m,altas){
 if(banMovimientoResuelto(m))return '';
 if(m.entre_empresas)return 'entre-empresas';
 if(m.revision_nomina)return 'nominas';
 if(m.sugerencia?.tipo?.endsWith('-tpv'))return m.sugerencia.tipo;
 if(altas.has(Number(m.id)))return 'alta';
 if(m.sugerencia?.categoria==='Sueldos y nóminas')return 'nominas';
 if(m.fijo)return 'fijos';
 if(m.pareja)return 'traspasos';
 if(m.sugerencia?.categoria==='Ingreso de efectivo')return 'efectivo';
 if(m.transferencia_pendiente)return 'sin-identificar';
 if(m.ticket_del_dia)return 'ticket-dia';
 if(m.propuesta_clara||m.coincidencias>0||m.regla_sombra&&m.sugerencia?.categoria==='Pago a proveedor')return 'proveedor-probable';
 if(m.categoria==='Por clasificar')return 'anticipos';
 if(m.sugerencia&&m.sugerencia.categoria!=='Pago a proveedor')return 'otras-sugerencias';
 return 'resto';
}
function banBloques(error,cierre){
 const caja=document.getElementById('banBloques'),altas=new Set(BANCO.alta.map(p=>p.movimiento_id));
 const porGrupo=Object.fromEntries(banGrupos.map(([k])=>[k,BANCO.datos.filter(m=>banGrupo(m,altas)===k)]));
 const visibles=banGrupos.filter(([id])=>porGrupo[id].length).sort((a,b)=>porGrupo[b[0]].length-porGrupo[a[0]].length);
 const porProveedor=new Map();
 for(const m of BANCO.datos.filter(m=>m.regla_sombra&&!banMovimientoResuelto(m))){
  const nombre=String(m.regla_sombra).split(' · ')[0];
  const clave=banTextoBusqueda(nombre).replace(/(?:-?abreviatura del extracto|abreviatura)$/,'').trim();
  if(!porProveedor.has(clave))porProveedor.set(clave,{nombre,filas:[]});
  porProveedor.get(clave).filas.push(m);
 }
 const proveedores=[...porProveedor.values()];
 if(BANCO.grupo&&!porGrupo[BANCO.grupo]?.length)BANCO.grupo='';
 caja.innerHTML=`<section><h3>Cuadrar el banco con las facturas</h3>
  ${proveedores.length?`<details><summary>Movimientos agrupados por proveedor</summary>${proveedores.map((p,i)=>`<div class="row"><span class="grow">${esc(p.nombre)} · ${p.filas.length} movimientos</span><button class="btn sm" type="button" data-ban-proveedor-grupo="${i}">Revisar cargos</button></div>`).join('')}</details>`:''}${error?`<p role="alert">${esc(error)}</p>`:''}
  <div class="toolbar"><label>Grupo<select id="banGrupo"><option value="">Todos los grupos</option>
  ${visibles.map(([id,n])=>`<option value="${id}" ${BANCO.grupo===id?'selected':''}>${esc(n)}</option>`).join('')}</select></label>
  <label>Estado<select id="banEstadoFiltro"><option value="">Todos los estados</option><option value="pendiente">Por revisar</option>
  <option value="clasificado">Clasificados</option><option value="conciliado">Conciliados</option></select></label><button class="btn sm" id="banComercios">Comercios TPV</button><button class="btn sm" id="banAbrirResumen">Vincular cargos con factura resumen</button><button class="btn sm" id="banLimiteAuto">Límite de automáticos</button>${cierre?`<span class="pill ok">Mes cerrado</span>`:`<button class="btn sm" id="banCierreCuenta">Cerrar mes</button>`}</div>
  ${visibles.map(([id,nombre])=>{
   const filas=porGrupo[id];
   const planGrupo=BANCO.planesGrupos?.[id];
   const conocidos=['nominas','efectivo','fijos'].includes(id);
   const sinDatos={nominas:'Falta identificar la nómina, su periodo o el titular del reparto.',
    efectivo:'Falta el local del ingreso. Puedes elegirlo o guardarlo en una regla de concepto.',
    fijos:'Falta una regla de concepto que confirme la categoría y los datos requeridos.'};
   const confirmable=conocidos?Boolean(planGrupo?.total):id==='entre-empresas'||id==='alta'&&BANCO.alta.some(p=>Number(p.diferencia)===0);
   const explicacion=conocidos?(planGrupo?.error?'No se pudo consultar la vista previa.':!planGrupo?'Comprobando los datos del grupo…':
     planGrupo.total?planGrupo.total+' de '+filas.length+' movimientos listos para confirmar.':sinDatos[id]):
     id==='entre-empresas'?'Transferencias entre sociedades del grupo. Si son por facturas entre vosotros, márcalas como correctas.':id==='alta'?'El proveedor y el importe coinciden. Comprueba las propuestas antes de confirmar.'
     :id==='traspasos'?'Son parejas del mismo titular. Revisa las dos cuentas antes de cerrar el grupo.'
     :id.endsWith('-tpv')?'Son abonos o comisiones de tarjeta. Revisa el establecimiento antes de guardar.'
     :'Abre el grupo para comprobar los movimientos uno a uno.';
   return `<div class="row"><span class="grow">${esc(nombre)} · <b>${filas.length}</b> <small class="mut">${filas.length?banEuro(filas.reduce((total,m)=>total+Number(m.importe),0)):''}</small><small class="ban-secundario">${esc(explicacion)}</small></span>
    <button class="btn sm" data-grupo="${id}">Revisar</button>${id==='traspasos'?`<button class="btn sm" id="banConfirmarTraspasos">Cerrar todo el grupo</button>`:''}${!cierre&&confirmable?`<button class="btn sm" data-ban-confirmar-grupo="${id}">Confirmar todo el grupo</button>`:''}</div>`;
  }).join('')}</section>`;
 caja.querySelector('#banGrupo').onchange=e=>{BANCO.grupo=e.target.value;banPintar();};
 caja.querySelector('#banEstadoFiltro').value=BANCO.estadoFiltro||'';
 caja.querySelector('#banEstadoFiltro').onchange=e=>{BANCO.estadoFiltro=e.target.value;banPintar();};
 caja.querySelector('#banComercios').onclick=()=>banComercios(BANCO.datos);
 caja.querySelector('#banAbrirResumen').onclick=banConciliarResumen;
 caja.querySelector('#banLimiteAuto').onclick=banLimiteAutomaticos;
 const traspasos=caja.querySelector('#banConfirmarTraspasos');
 if(traspasos)traspasos.onclick=()=>banConfirmarParejas(porGrupo.traspasos);
 const cerrar=caja.querySelector('#banCierreCuenta');
 if(cerrar)cerrar.onclick=async()=>{
  if(!await confirmModal('¿Cerrar la conciliación de esta cuenta en '+BANCO.mes+'?'))return;
  try{await apiSend('POST','/api/bancos/cierre-conciliacion',{cuenta:BANCO.cuenta,mes:BANCO.mes});await banCargar();}
  catch(e){toast(e.message);}
 };
 for(const boton of caja.querySelectorAll('[data-grupo]'))boton.onclick=()=>{
  const id=boton.dataset.grupo;
  if(id==='alta')return banRevisarAlta();
  if(id==='entre-empresas')return banVistaEmpresas(porGrupo[id]);
  if(id.endsWith('-tpv'))return banRevisarTpv(porGrupo[id]);
  BANCO.grupo=id;caja.querySelector('#banGrupo').value=id;banPintar();
 };
 for(const b of caja.querySelectorAll('[data-ban-confirmar-grupo]'))b.onclick=()=>{
  const id=b.dataset.banConfirmarGrupo;
  if(id==='alta')return banRevisarAlta({soloExactas:true});
  if(id==='entre-empresas')return banVistaEmpresas(porGrupo[id]);
  return banVistaGrupoConocido(id);
 };
 for(const b of caja.querySelectorAll('[data-ban-proveedor-grupo]'))b.onclick=()=>{
  const grupo=proveedores[Number(b.dataset.banProveedorGrupo)];
  banConciliarResumen(grupo.filas,grupo.nombre);
 };

}
// Movimientos entre sociedades del grupo. Hay facturas entre ellas que no están en el panel, así
// que no se buscan: se dan por buenos con una nota que lo dice, y dejan de salir como pendientes.
const BAN_NOTA_GRUPO='Entre empresas del grupo: corresponde a facturas entre las sociedades que no están en el panel.';
async function banEmpresasCorrectas(filas){
 let hechos=0;const fallos=[];
 for(const m of filas){
  try{await apiSend('POST','/api/bancos/clasificar',{id:m.id,categoria:'Otros',nota:BAN_NOTA_GRUPO});hechos++;}
  catch(e){fallos.push('#'+m.id+': '+e.message);}
 }
 toast(hechos+(hechos===1?' movimiento marcado como correcto':' movimientos marcados como correctos')+(fallos.length?' · '+fallos.length+' no se pudieron':''));
 if(fallos.length)console.warn(fallos);
 await banCargar();
}
function banVistaEmpresas(filas){
 const ov=modal('Entre empresas del grupo',`<p>${filas.length} ${filas.length===1?'movimiento':'movimientos'} entre sociedades del grupo. Si corresponden a facturas entre vosotros, márcalos como correctos.</p>
  <div class="rows">${filas.map((m,i)=>`<div class="row"><span class="grow">${esc(fechaCorta(m.fecha))} · ${esc(m.concepto)} · <b>${banEuro(m.importe)}</b><br>
   <small class="mut">${esc(m.empresa)} → ${esc(m.entre_empresas.pareja?.empresa||m.entre_empresas.destino||'Empresa por identificar')}</small></span>
   <button class="btn sm" data-ban-grupo-ok="${i}">Correcto</button></div>`).join('')}</div>
  <div class="toolbar" style="justify-content:flex-end;margin-top:12px"><button class="btn" data-close>Cerrar</button><button class="btn primary" data-ban-grupo-todos>Marcar todos como correctos</button></div>`);
 for(const b of ov.querySelectorAll('[data-ban-grupo-ok]'))b.onclick=async()=>{b.disabled=true;await banEmpresasCorrectas([filas[Number(b.dataset.banGrupoOk)]]);b.closest('.row')?.remove();};
 ov.querySelector('[data-ban-grupo-todos]').onclick=async e=>{e.target.disabled=true;await banEmpresasCorrectas(filas);ov.remove();};
}
async function banVistaGrupoConocido(grupo){
 const cuenta=BANCO.cuenta,mes=BANCO.mes;
 const url='/api/bancos/clasificaciones-conocidas';
 const nombre=banGrupos.find(([id])=>id===grupo)[1];
 const ov=modal('Vista previa · '+nombre,'<div data-plan>Cargando…</div><p role="alert"></p>');
 const caja=ov.querySelector('[data-plan]'),error=ov.querySelector('[role=alert]');
 try{
  const plan=await apiRaw(url+'?'+new URLSearchParams({cuenta,mes,grupo}));
  caja.innerHTML=`<p>${plan.total} movimientos con datos suficientes para confirmar.</p>
   <div class="ban-scroll">${plan.data.map(m=>`<div class="row"><span class="grow">${esc(fechaCorta(m.fecha))} · ${esc(m.concepto)}
   ${m.local?' · '+esc(m.local):''}${m.reparto?.length?' · '+esc(m.reparto.map(p=>p.local+' '+banEuro(p.importe)).join(', ')):''}${m.provisional?' · Reparto provisional':''}${m.motivo?' · '+esc(m.motivo):''}${m.recibo?'<br>Recibo cotejado · '+esc([m.recibo.empleado,fechaMesLargo(m.recibo.periodo),m.recibo.local].filter(Boolean).join(' · ')):''}</span><b>${banEuro(m.importe)}</b></div>`).join('')}</div>
   ${plan.total?'<button class="btn primary" type="button">Confirmar todo el grupo</button>':''}`;
  const confirmar=caja.querySelector('button');
  if(confirmar)confirmar.onclick=async()=>{
   confirmar.disabled=true;
   try{
    const r=await apiSend('POST',url,{cuenta,mes,grupo,huella:plan.huella});
    ov.remove();toast(r.total+' movimientos clasificados');await banCargar();
   }catch(e){error.textContent=e.message;confirmar.disabled=false;}
  };
 }catch(e){caja.textContent=e.message;}
}
function banConfirmarParejas(filas){
 const unicas=new Map(filas.filter(m=>m.pareja&&!m.entre_empresas&&!m.traspaso_con).map(m=>[[Number(m.id),Number(m.pareja.id)].sort((a,b)=>a-b).join('|'),m]));
 if(!unicas.size)return;
 const lista=[...unicas.values()];
 const ov=modal('Confirmar traspaso',`<p>${lista.length} ${lista.length===1?'pareja del mismo titular':'parejas del mismo titular'}</p><ul>${lista.map(m=>`<li>#${Number(m.id)} · ${esc(fechaCorta(m.fecha))} · ${banEuro(m.importe)}${banParejaHtml(m.pareja)}</li>`).join('')}</ul><button class="btn primary" data-enlazar>${lista.length===1?'Confirmar traspaso':'Confirmar todos'}</button><p role="alert"></p>`);
 const boton=ov.querySelector('[data-enlazar]');
 boton.onclick=async()=>{boton.disabled=true;try{
  await apiSend('POST','/api/bancos/traspasos',{parejas:lista.map(m=>({id:m.id,opuesto:m.pareja.id}))});
  ov.remove();await banCargar();
 }catch(e){ov.querySelector('[role=alert]').textContent=e.message;boton.disabled=false;}};
}
function banLimiteAutomaticos(){
 const cuenta=BANCO.config.cuentas.find(c=>String(c.id)===String(BANCO.cuenta));
 if(!cuenta)return;
 const ov=modal('Límite diario de automáticos',`<form class="ban-form"><label>Importe (€)
  <input type="number" step="0.01" min="0.01" name="importe" value="${Number(cuenta.maximo_automatico||1000000)/100}" required></label>
  ${cuenta.automatizacion_pausada?`<p>${esc(cuenta.automatizacion_pausada)}</p><label><input type="checkbox" name="reanudar"> Reanudar automatización</label>`:''}
  <p role="alert"></p><button class="btn primary">Guardar</button></form>`);
 const form=ov.querySelector('form');
 form.onsubmit=async e=>{
  e.preventDefault();e.submitter.disabled=true;
  try{await apiSend('POST','/api/bancos/limite-automaticos',{cuenta:cuenta.id,
   limite:Math.round(Number(form.elements.importe.value)*100),reanudar:form.elements.reanudar?.checked===true});
   ov.remove();await loadBancos();
  }catch(err){form.querySelector('[role="alert"]').textContent=err.message;}finally{e.submitter.disabled=false;}
 };
}
async function banDeshacerAutomatico(id){
 if(!await confirmModal('¿Deshacer este cambio automático?'))return;
 try {
  await apiSend('POST','/api/bancos/deshacer-automatico',{id});if(CURRENT==='bancos')await banCargar();
 }catch(e){
  if(!/periodo está cerrado/i.test(e.message)){toast(e.message);return;}
  if(!await confirmModal('El periodo ya está cerrado. ¿Confirmas que quieres deshacerlo y dejar constancia en el historial?'))return;
  try{await apiSend('POST','/api/bancos/deshacer-automatico',{id,confirmarCierre:true});if(CURRENT==='bancos')await banCargar();}
  catch(error){toast(error.message);}
 }
}
async function banAutomaticosSeguimiento(caja){
 try{
  const {hoy,data,pausadas}=await apiRaw('/api/bancos/automaticos');
  if(!caja.isConnected)return;
  const total=list=>banEuro(list.reduce((n,r)=>n+Math.abs(Number(r.importe)),0));
  const hoyFilas=data.filter(r=>r.dia===hoy);
  caja.innerHTML=`<section class="card ban-card"><h3>Conciliado automáticamente</h3>
   <p>Hoy · ${hoyFilas.length} · ${total(hoyFilas)}<br>Esta semana · ${data.length} · ${total(data)}</p>
   ${pausadas.map(c=>`<p role="status">${esc(c.banco)} •••• ${esc(c.ultimos4)} · ${esc(c.automatizacion_pausada)}</p>`).join('')}
   ${data.map(x=>`<div class="row"><span class="grow">#${esc(x.movimiento)} · ${esc(x.banco)} •••• ${esc(x.ultimos4)} · ${banEuro(x.importe)} · ${esc(x.detalle?.recalculo&&!x.detalle.recalculo.deshecho?'Reparto de nómina actualizado':x.motivo)}</span><button class="btn sm" data-auto-deshacer="${esc(x.movimiento)}">${x.detalle?.recalculo&&!x.detalle.recalculo.deshecho?"Deshacer recálculo":"Deshacer"}</button></div>`).join('')}</section>`;
  for(const b of caja.querySelectorAll('[data-auto-deshacer]'))b.onclick=async()=>{await banDeshacerAutomatico(b.dataset.autoDeshacer);await banAutomaticosSeguimiento(caja);};
 }catch(e){if(caja.isConnected)caja.textContent=e.message;}
}
function banConciliarResumen(filas=BANCO.datos,proveedor=''){
 const mes=BANCO.mes;
 const cargos=filas.filter(m=>Number(m.importe)<0&&!m.revisado&&!m.factura_id&&!m.sin_factura&&
  (!m.sugerencia||m.sugerencia.categoria==='Pago a proveedor'));
 const elegidos=new Map(),facturas=new Map();
 const ov=modal(proveedor?'Cargos de '+proveedor:'Cargos de una factura resumen',`<p>Selecciona los cargos del mismo proveedor en ${esc(mes)} y busca sus facturas.</p>
  <div class="ban-periodo"><label>Filtrar cargos por concepto<input id="banResumenFiltro"></label>
  <form id="banResumenBuscar"><label>Buscar factura por proveedor o número<input name="q" required></label><button class="btn sm">Buscar</button></form></div>
  <div id="banResumenCargos" class="ban-scroll" style="max-height:28vh;overflow:auto"></div>
  <div id="banResumenFacturas" class="ban-scroll" style="max-height:28vh;overflow:auto"></div>
  <p id="banResumenDiferencia"></p><p role="alert"></p>
  <button class="btn primary" id="banGuardarResumen" disabled>Confirmar vínculo y pago</button>`);
 ov.classList.add('ban-modal');
 const error=ov.querySelector('[role="alert"]'),tabla=ov.querySelector('#banResumenCargos');
 const ficha=ov.querySelector('#banResumenFacturas'),guardar=ov.querySelector('#banGuardarResumen');
 const filtro=ov.querySelector('#banResumenFiltro');
 function subtotal(){
  const c=[...elegidos.values()].reduce((n,m)=>n-Number(m.importe),0);
  const f=[...facturas.values()].reduce((n,x)=>n+Math.round(Number(x.total)*100),0);
  ov.querySelector('#banResumenDiferencia').textContent=`${elegidos.size} cargos · ${banEuro(c)} | ${facturas.size} facturas · ${banEuro(f)} | Diferencia ${banEuro(Math.abs(c-f))}`;
  guardar.disabled=elegidos.size<2||!facturas.size||c!==f;
 }
 function pintar(){
  const q=filtro.value.trim().toLowerCase();
  const visibles=cargos.filter(m=>m.concepto.toLowerCase().includes(q));
  tabla.innerHTML=`${visibles.length?`<label><input id="banSeleccionarCargos" type="checkbox" ${visibles.every(m=>elegidos.has(String(m.id)))?'checked':''}> Seleccionar cargos visibles</label>`:''}
   ${visibles.map(m=>`<label class="ban-par"><input type="checkbox" data-cargo="${esc(m.id)}" ${elegidos.has(String(m.id))?'checked':''}>
   ${esc(fechaCorta(m.fecha))} · ${esc(m.concepto)} · ${banEuro(m.importe)}</label>`).join('')}`;
  const marcar=(id,checked)=>{if(checked)elegidos.set(id,cargos.find(x=>String(x.id)===id));else elegidos.delete(id);};
  for(const x of tabla.querySelectorAll('[data-cargo]'))x.onchange=()=>{marcar(x.dataset.cargo,x.checked);pintar();};
  const todos=tabla.querySelector('#banSeleccionarCargos');
  if(todos)todos.onchange=()=>{for(const m of visibles)marcar(String(m.id),todos.checked);pintar();};
  subtotal();
 }
 filtro.oninput=pintar;
 ov.querySelector('#banResumenBuscar').onsubmit=async e=>{
  e.preventDefault();error.textContent='';
  const cargo=elegidos.values().next().value;
  if(!cargo){error.textContent='Selecciona primero algún cargo.';return;}
  e.submitter.disabled=true;
  try {
   const q=new URLSearchParams(new FormData(e.target)),r=await apiRaw('/api/bancos/buscar-facturas/'+cargo.id+'?'+q);
   ficha.innerHTML=r.data.length?r.data.map(f=>`<label class="ban-par"><input type="checkbox" data-factura="${f.id}" ${facturas.has(String(f.id))?'checked':''}>
    ${esc(banFacturaTexto(f))} · ${banEuro(Math.round(Number(f.total)*100))}</label>`).join(''):'<p>No se encontraron facturas.</p>';
   for(const x of ficha.querySelectorAll('[data-factura]'))x.onchange=()=>{
    if(x.checked)facturas.set(x.dataset.factura,r.data.find(f=>String(f.id)===x.dataset.factura));else facturas.delete(x.dataset.factura);subtotal();
   };
  }catch(err){error.textContent=err.message;}finally{e.submitter.disabled=false;}
 };
 guardar.onclick=async()=>{
  if(guardar.disabled||!await confirmModal('¿Confirmar el pago con estos cargos y facturas?'))return;
  guardar.disabled=true;
  try{await apiSend('POST','/api/bancos/conciliar-resumen',{periodo:mes,movimientos:[...elegidos.keys()],facturas:[...facturas.keys()]});
   ov.remove();await banCargar();}
  catch(err){error.textContent=err.message;subtotal();}
 };
 pintar();
}
function banRevisarAlta({soloExactas=false}={}){
 const cuenta=BANCO.cuenta,mes=BANCO.mes;
 const ov=modal('Propuestas de alta confianza','<div id="banAltaLista"></div><p role="alert"></p>');
 ov.classList.add('ban-modal');
 const caja=ov.querySelector('#banAltaLista');
 let filas=BANCO.alta.filter(p=>!soloExactas||Number(p.diferencia)===0);
 if(!filas.length){caja.textContent='No hay propuestas con diferencia de 0,00 €.';return;}
 function pintar(){
  caja.innerHTML=`<p>Selecciona las propuestas que quieras confirmar.</p><label><input id="banTodas" type="checkbox"> Seleccionar todas</label>
   <div class="ban-scroll"><table><thead><tr><th>Cargo</th><th>Facturas</th><th>Diferencia</th><th>Motivo</th><th></th></tr></thead><tbody>
   ${filas.map((p,i)=>`<tr><td><label><input type="checkbox" data-alta="${i}" ${soloExactas?'checked':''}> ${esc(fechaCorta(p.fecha))} · ${esc(p.concepto)} · ${banEuro(p.importe)}</label></td>
    <td>${(p.documentos||p.ids.map(id=>({id}))).map(f=>`<div><button class="linkbtn" data-act="fac-compra-seguimiento" data-id="${Number(f.id)}">#${Number(f.id)}</button>
     <span class="${f.fecha>p.fecha?'ban-fecha-alerta':''}">${f.fecha?' · Fecha '+esc(fechaCorta(f.fecha)):''}</span>
     <span class="${f.vencimiento>p.fecha?'ban-fecha-alerta':''}"> · ${f.vencimiento?'Vence '+esc(fechaCorta(f.vencimiento)):'Sin vencimiento'}</span></div>`).join('')}</td>
    <td>${banEuro(p.diferencia)}</td><td>${esc(p.motivo)}${p.avisos_documentos?.length?`<small class="mut ban-secundario">Revisar líneas de ${p.avisos_documentos.map(id=>'#'+Number(id)).join(', ')}</small>`:''}</td><td><button class="btn sm" data-descartar-alta="${i}">Descartar</button></td></tr>`).join('')}</tbody></table></div>
   <button class="btn primary" id="banConfirmarAlta" disabled>Confirmar seleccionados</button>`;
  const inputs=[...caja.querySelectorAll('[data-alta]')],todos=caja.querySelector('#banTodas'),confirmar=caja.querySelector('#banConfirmarAlta');
  const actualiza=()=>{confirmar.disabled=!inputs.some(i=>i.checked);todos.checked=!!inputs.length&&inputs.every(i=>i.checked);};
  actualiza();
  todos.onchange=()=>{for(const i of inputs)i.checked=todos.checked;actualiza();};
  for(const i of inputs)i.onchange=actualiza;
  confirmar.onclick=async()=>{
   const seleccion=inputs.filter(i=>i.checked).map(i=>filas[Number(i.dataset.alta)]);
   const titular=BANCO.config.cuentas.find(c=>String(c.id)===String(cuenta));
   const cuentaVisible=titular?titular.banco+' •••• '+titular.ultimos4:'cuenta '+cuenta;
   if(!seleccion.length||!await confirmModal('¿Marcar estas facturas como pagadas por banco con '+(seleccion.length===1?'este cargo':'estos cargos')+' de '+cuentaVisible+'?'))return;
   confirmar.disabled=true;
   try{await apiSend('POST','/api/bancos/propuestas-lote',{cuenta,mes,seleccion});ov.remove();await banCargar();}
   catch(e){ov.querySelector('[role="alert"]').textContent=e.message;actualiza();}
  };
  for(const b of caja.querySelectorAll('[data-descartar-alta]'))b.onclick=async()=>{
   const p=filas[Number(b.dataset.descartarAlta)];b.disabled=true;
   try{if(!await banDescartar({id:p.movimiento_id,factura_ids:p.ids}))return;
    filas=filas.filter(f=>f!==p);if(filas.length)pintar();else ov.remove();await banCargar();}
   catch(e){ov.querySelector('[role="alert"]').textContent=e.message;b.disabled=false;}
   finally{b.disabled=false;}
  };
 }
 pintar();
}
async function banDescartar(datos){
 const motivo=await new Promise(resolve=>{
  const ov=modal('Descartar propuesta',`<form><label>Motivo (opcional)<input name="motivo" maxlength="300"></label>
   <button class="btn" type="submit">Descartar</button></form>`);
  const obs=new MutationObserver(()=>{if(!ov.isConnected){obs.disconnect();resolve(null);}});
  obs.observe(document.body,{childList:true});
  ov.querySelector('form').onsubmit=e=>{e.preventDefault();resolve(e.target.elements.motivo.value);ov.remove();};
 });
 if(motivo===null)return false;
 const {token}=await apiSend('POST','/api/bancos/descartar-propuesta',{...datos,motivo});
 if(token){
  document.getElementById('banDeshacerAviso')?.remove();
  const aviso=document.createElement('div');aviso.id='banDeshacerAviso';aviso.className='ban-deshacer';aviso.setAttribute('role','status');
  aviso.innerHTML='Propuesta descartada <button class="btn sm" type="button">Deshacer</button>';
  document.body.append(aviso);
  const boton=aviso.querySelector('button');
  const reloj=setTimeout(()=>aviso.remove(),12000);
  boton.onclick=async()=>{boton.disabled=true;try{
   await apiSend('POST','/api/bancos/deshacer-descarte',{token});aviso.remove();await banCargar();
  }catch(e){toast(e.message);}finally{clearTimeout(reloj);aviso.remove();}};
 }
 return true;
}
function banRevisarTpv(filas){
 const faltan=filas.filter(m=>!m.sugerencia.local||!m.sugerencia.fecha);
 const ov=modal('Revisar movimientos TPV',`<p>${filas.length} movimientos · ${banEuro(filas.reduce((n,m)=>n+Number(m.importe),0))}</p>
  ${faltan.length?`<p>${faltan.length} movimientos necesitan un local o una fecha de venta legible.</p><button class="btn" id="banAsignarTpv">Asignar comercios</button>`:''}
  <div class="ban-scroll"><table><thead><tr><th>Concepto</th><th>Fecha</th><th>Local</th><th>Importe</th></tr></thead><tbody>
  ${filas.map(m=>`<tr><td>${esc(m.concepto_visible||m.concepto)}</td><td>${m.sugerencia.fecha?esc(fechaCorta(m.sugerencia.fecha)):'Revisar'}${m.sugerencia.fechaVenta===false?'<small class="mut ban-secundario">Fecha del banco</small>':''}</td>
  <td>${esc(m.sugerencia.local||'Sin asignar')}</td><td>${banEuro(m.importe)}</td></tr>`).join('')}</tbody></table></div>
  <p role="alert"></p><button class="btn primary" id="banClasificarTpv" ${faltan.length?'disabled':''}>Clasificar todos</button>`);
 ov.classList.add('ban-modal');
 const asignar=ov.querySelector('#banAsignarTpv');
 if(asignar)asignar.onclick=()=>{ov.remove();return banComercios(filas);};
 const boton=ov.querySelector('#banClasificarTpv');
 boton.onclick=async()=>{
  if(!await confirmModal('¿Clasificar estos '+filas.length+' movimientos TPV?'))return;
  boton.disabled=true;
  try{await apiSend('POST','/api/bancos/clasificar-tpv',{ids:filas.map(m=>m.id)});ov.remove();await banCargar();}
  catch(e){ov.querySelector('[role="alert"]').textContent=e.message;boton.disabled=false;}
 };
}
async function banComercios(filas){
 const ov=modal('Comercios TPV','<div id="banTpvComercios"></div><p role="alert"></p>');
 const caja=ov.querySelector('#banTpvComercios');
 try{
  const {data}=await apiRaw('/api/bancos/comercios-tpv'),locales=new Map(data.map(c=>[c.comercio,c.local]));
  const comercios=[...new Set([...locales.keys(),...filas.map(f=>f.sugerencia?.comercio).filter(Boolean)])];
  caja.innerHTML=`<p>Elige el local al que corresponde cada número de comercio.</p>
   ${comercios.map(n=>`<form class="ban-form"><label>Comercio ${esc(n)} <select name="local" required>
    <option value="">Elige local</option>${banLocales.map(l=>`<option ${locales.get(n)===l?'selected':''}>${esc(l)}</option>`).join('')}</select></label><button class="btn sm">Guardar</button></form>`).join('')}`;
  caja.querySelectorAll('form').forEach((form,i)=>{form.onsubmit=async e=>{
   e.preventDefault();e.submitter.disabled=true;
   try{await apiSend('POST','/api/bancos/comercios-tpv',{comercio:comercios[i],local:form.elements.local.value});toast('Comercio guardado');await banCargar();}
   catch(err){ov.querySelector('[role="alert"]').textContent=err.message;}finally{e.submitter.disabled=false;}
  };});
 }catch(e){ov.querySelector('[role="alert"]').textContent=e.message;}
}
function banPintar(){
 BANCO.pendientes=document.getElementById('banPend').checked;
 const conPropuesta=document.getElementById('banCoincidencias').checked;
 const propuestas=new Map(BANCO.alta.map(p=>[Number(p.movimiento_id),p]));
 const altas=new Set(propuestas.keys());
 const datos=BANCO.datos.filter(m=>(!BANCO.pendientes||!banMovimientoResuelto(m))&&(!conPropuesta||m.coincidencia_exacta||altas.has(Number(m.id)))&&
  banCoincideBusqueda(m,BANCO.busqueda)&&
  (!BANCO.grupo||banGrupo(m,altas)===BANCO.grupo)&&
  (BANCO.estadoFiltro==='pendiente'?!banMovimientoResuelto(m):BANCO.estadoFiltro==='clasificado'?banMovimientoResuelto(m)&&!m.factura_id&&!m.traspaso_con:
   BANCO.estadoFiltro==='conciliado'?!!m.factura_id:true));
 const computables=datos.filter(m=>!m.traspaso_con && !['Traspaso interno','Transferencia entre cuentas'].includes(m.categoria));
 const entradas=computables.filter(m=>Number(m.importe)>0).reduce((a,m)=>a+Number(m.importe),0),salidas=-computables.filter(m=>Number(m.importe)<0).reduce((a,m)=>a+Number(m.importe),0);
 const total=BANCO.datos.length,resueltos=BANCO.datos.filter(banMovimientoResuelto).length;
 const porcentaje=total?Math.round(100*resueltos/total):0;
 const pendientes=total-resueltos;
 const avisos=BANCO.datos.filter(m=>!m.factura_id&&!m.traspaso_con&&m.aviso_factura?.estado==='pendiente').length;
 const hayFiltros=BANCO.pendientes||conPropuesta||BANCO.grupo||BANCO.estadoFiltro;
 const n=pendientes===1?'Queda 1 movimiento por revisar':`Quedan ${pendientes} movimientos por revisar`;
 document.getElementById('banPendientesPanel').hidden=false;
 banActualizarContadorPendientes();
 document.getElementById('banResumen').innerHTML=`<div class="ban-estado-linea">
  <strong>${total?(pendientes?n:'Mes al día'):'Sin movimientos en el mes'}</strong>
  ${total?`<span>${porcentaje} % resuelto</span>`:''}
  ${avisos?`<span>${avisos} ${avisos===1?'factura por reclamar':'facturas por reclamar'}</span>`:''}
  ${hayFiltros?'<button class="btn sm" type="button" data-ban-limpiar>Quitar filtros de revisión</button>':''}</div>
  ${total?`<p class="mut ban-filas-total">${datos.length} de ${total} movimientos · Entradas ${banEuro(entradas)} · Salidas ${banEuro(salidas)} · Diferencia ${banEuro(entradas-salidas)}</p>`:''}`;
 const filas=datos, claras=filas.filter(m=>m.propuesta_clara);
 document.getElementById('banCoincidenciasClaras').innerHTML=claras.length?`<div class="toolbar"><button class="btn" id="banConciliarClaras">Revisar ${claras.length} coincidencias claras</button></div>`:'';
 document.getElementById('banMovimientos').innerHTML=filas.length?banListaAgrupada(filas,propuestas,claras):'<p class="mut">No hay movimientos con estos filtros.</p>';
 document.querySelectorAll('[data-ban-claras-todas]').forEach(b=>b.onclick=e=>{e.preventDefault();e.stopPropagation();banConciliarClaras(claras);});
 if(claras.length)document.getElementById('banConciliarClaras').onclick=()=>banConciliarClaras(claras);
 document.querySelectorAll('[data-ban-aviso]').forEach(b=>b.onclick=()=>banEditarAvisoFactura(BANCO.datos.find(m=>String(m.id)===b.dataset.banAviso)));
 document.querySelectorAll('[data-ban]').forEach(b=>b.onclick=()=>banRevisar(BANCO.datos.find(m=>String(m.id)===b.dataset.ban)));
 banEngancharConfirmar();
}
// ── La lista de movimientos, por grupos de «qué hay que hacer» ──────────────────────────
// Cada fila responde a «¿qué es este dinero?» con UN botón (el mismo banRevisar de siempre,
// con un nombre que dice lo que pasa) y el resto de opciones en «···». Los avisos que se repiten
// fila a fila (la regla, «faltan X € en facturas de…») salen una vez, en la cabecera del grupo.
const BAN_GRUPOS=[
 {k:'factura_ok',t:'Tienen su factura',sub:'Solo hay que confirmar',ic:'ok'},
 {k:'nomina',t:'Nóminas',sub:'Ya sabemos de quién es cada una',ic:'info'},
 {k:'traspaso',t:'Traspasos y movimientos entre empresas',sub:'Dinero que va de una cuenta del grupo a otra',ic:'info'},
 {k:'que',t:'¿Qué es este dinero?',sub:'Transferencias e ingresos sin identificar',ic:'warn'},
 {k:'falta',t:'Falta la factura',sub:'Pagos a proveedores sin su factura',ic:'mal'},
 {k:'gasto',t:'Gastos sin factura',sub:'Comisiones, impuestos y recibos fijos',ic:''},
 {k:'hecho',t:'Ya revisados',sub:'',ic:'ok'},
];
function banGrupoDe(m,p){
 if(m.automatico_id||m.traspaso_con||m.factura_id||(m.revisado&&m.categoria!=='Pago a proveedor'))return 'hecho';
 if(m.revision_nomina||m.nomina_propuesta)return 'nomina';
 if(p||m.propuesta_clara||m.coincidencia_exacta)return 'factura_ok';
 if(m.pareja||m.entre_empresas)return 'traspaso';
 if(m.fijo)return 'gasto';
 if(!m.revisado&&m.sugerencia&&m.sugerencia.categoria!=='Pago a proveedor')
  return ['Sueldos y nóminas'].includes(m.sugerencia.categoria)?'nomina':['Comisiones y gastos bancarios','Impuestos y tributos AEAT','Seguridad Social','Tributos locales','Cuotas de autónomos','Seguros','Intereses y cuotas de préstamos o leasing'].includes(m.sugerencia.categoria)?'gasto':'que';
 if(m.transferencia_pendiente||m.categoria==='Por clasificar'||m.sin_factura||Number(m.importe)>0)return 'que';
 return 'falta';
}
// El verbo del botón: lo que va a pasar al tocarlo.
function banVerbo(m,g){
 if(g==='hecho')return 'Ver';
 if(g==='factura_ok')return m.coincidencias>1?'Elegir factura':'Confirmar';
 if(g==='nomina')return 'Confirmar';
 if(g==='traspaso')return m.entre_empresas?'Elegir qué es':'Confirmar';
 if(g==='gasto')return m.sugerencia?.categoria?'Confirmar':'Elegir qué es';
 if(g==='que')return 'Elegir qué es';
 return m.coincidencias>1?'Elegir factura':'Buscar factura';
}
// Una línea en palabras normales: qué creemos que es.
function banQueEs(m,p,g){
 const n=m.nomina_propuesta;
 if(g==='hecho'){
  if(m.traspaso_con)return 'Traspaso entre cuentas';
  if(m.factura_id)return 'Con su factura';
  if(m.automatico_id)return 'Hecho automáticamente';
  return m.categoria||'Revisado';
 }
 if(n?.nombre)return [n.nombre,n.local,n.diferencia?'diferencia '+banEuro(n.diferencia):''].filter(Boolean).join(' · ');
 if(m.revision_nomina)return m.revision_nomina;
 if(m.propuesta_clara){const f=m.propuesta_clara;return ['Factura',f.proveedor,f.fecha&&fechaCorta(f.fecha)].filter(Boolean).join(' · ');}
 if(p)return `${p.ids.length===1?'Una factura que cuadra con el cargo':p.ids.length+' facturas que suman el cargo'}${p.diferencia?' · '+banEuro(p.diferencia)+' de diferencia':''}`;
 if(m.coincidencias>1)return `${m.coincidencias} facturas posibles con el mismo importe`;
 if(m.coincidencia_exacta)return 'Hay una factura con el mismo importe';
 if(m.entre_empresas)return 'Con '+(m.entre_empresas.pareja?.empresa||m.entre_empresas.destino||'otra empresa del grupo');
 if(m.pareja)return `Con ${m.pareja.banco} ${m.pareja.ultimos4} · ${fechaCorta(m.pareja.fecha)}`;
 if(m.fijo)return m.tipo_fijo==='fijo'?'Recibo que se repite cada mes (mismo importe)':'Recibo que se repite cada mes';
 if(m.sugerencia?.categoria&&m.sugerencia.categoria!=='Pago a proveedor')return 'Parece: '+m.sugerencia.categoria;
 if(Number(m.importe)>0)return 'Ingreso sin identificar';
 if(m.categoria==='Por clasificar'||m.sin_factura)return 'Transferencia sin identificar';
 if(m.transferencia_pendiente)return 'Transferencia sin identificar';
 const a=m.aviso_factura;
 if(a)return 'Factura '+(a.estado==='reclamada'?'ya reclamada':a.estado==='recibida'?'recibida':'por reclamar')+(a.proveedor?' · '+a.proveedor:'');
 return m.sugerencia?.proveedor?'Pago a '+m.sugerencia.proveedor:'Pago a proveedor';
}
function banListaAgrupada(filas,propuestas,claras){
 const por=new Map(BAN_GRUPOS.map(g=>[g.k,[]]));
 for(const m of filas){const p=propuestas.get(Number(m.id));por.get(banGrupoDe(m,p)).push({m,p});}
 const icono={ok:'✓',info:'i',warn:'?',mal:'!','':'·'};
 BANCO.filaInfo=new Map(filas.map(m=>[String(m.id),{m,p:propuestas.get(Number(m.id))}]));
 return `<div class="ban-seleccion" id="banSeleccion" hidden><b id="banSelN">0</b> seleccionados
   <button type="button" class="btn sm" id="banSelNada">Quitar selección</button>
   <button type="button" class="btn primary" id="banSelOk">Confirmar seleccionados</button><span id="banSelMsg" role="status"></span></div>
  <div class="ban-grupos">${BAN_GRUPOS.filter(g=>por.get(g.k).length).map(g=>{
  const items=por.get(g.k);
  const suma=items.reduce((a,{m})=>a+Number(m.importe),0);
  // Notas que se repetían en cada fila: una vez, aquí arriba.
  const claro=t=>/destinatario desconocido/i.test(t)?'Para saber a quién fue, mira el justificante de la transferencia en el banco.':t;
  const notas=[...new Set(items.map(({m})=>m.clasificacion_nota).filter(Boolean).map(claro))].slice(0,3);
  const masivo=g.k==='factura_ok'&&claras.length?`<button type="button" class="btn sm ban-g-todo" data-ban-claras-todas>Confirmar las seguras (${claras.length})</button>`:'';
  const filasHtml=items.map(({m,p})=>{
   const venta=m.fecha_venta_tpv?.slice(0,7)<m.fecha.slice(0,7)?` · ventas del ${fechaCorta(m.fecha_venta_tpv)}`:'';
   const mas=[`<button type="button" data-ban="${esc(m.id)}">Abrir el detalle</button>`,
    BANCO.config.tiposFacturaPendiente&&banAdmiteAvisoFactura(m)?`<button type="button" data-ban-aviso="${Number(m.id)}">${m.aviso_factura?'Cambiar el aviso de factura':'Avisar: falta su factura'}</button>`:''].join('');
   const directo=banVerbo(m,g.k)==='Confirmar';
   return `<div class="ban-fila">
    ${directo?`<input type="checkbox" class="ban-f-chk" data-ban-sel="${esc(m.id)}" aria-label="Seleccionar ${esc(m.concepto)}">`:'<span></span>'}
    <span class="ban-f-fecha">${esc(fechaCorta(m.fecha).replace(/^[^,]+,\s*/,''))}</span>
    <div class="ban-f-que"><b>${esc(m.concepto_visible||m.concepto)}</b><small>${esc(banQueEs(m,p,g.k)+venta)}</small></div>
    <span class="ban-f-imp ${Number(m.importe)>0?'entra':''}">${banEuro(m.importe)}</span>
    <button type="button" class="btn sm ban-f-acc ${g.k==='hecho'?'':'principal'}" ${directo?`data-ban-ok="${esc(m.id)}"`:`data-ban="${esc(m.id)}"`}>${banVerbo(m,g.k)}</button>
    <details class="ban-f-mas"><summary aria-label="Más opciones">···</summary><div>${mas}</div></details>
   </div>`;}).join('');
  const abierto=g.k!=='hecho'||!por.get('falta').length&&!por.get('que').length;
  return `<details class="card ban-grupo g-${g.ic||'neutro'}" ${abierto?'open':''}>
   <summary><span class="ban-g-ic">${icono[g.ic]}</span>${items.some(({m})=>banVerbo(m,g.k)==='Confirmar')?`<label class="ban-g-todas" title="Seleccionar todas"><input type="checkbox" data-ban-sel-grupo="${g.k}"> Todas</label>`:''}<b>${esc(g.t)}</b><span class="ban-g-n">${items.length}</span><span class="ban-g-sub">${esc(g.sub)}${g.sub?' · ':''}${banEuro(suma)}</span>${masivo}</summary>
   ${notas.length?`<div class="ban-g-notas">${notas.map(t=>`<span>${esc(t)}</span>`).join('')}</div>`:''}
   <div class="ban-g-filas" data-ban-grupo="${g.k}">${filasHtml}</div></details>`;
 }).join('')}</div>`;
}
// ── Confirmar de un toque ─────────────────────────────────────────────────────────────
// «Confirmar» hace lo que ya proponía el sistema, sin abrir la ventana: las mismas llamadas que
// el detalle (conciliar, clasificar, traspasos). Si el servidor pide algo más (un local, el
// modelo de la AEAT…) o la propuesta ya no vale, se abre el detalle con el motivo.
async function banConfirmarUno(m,p){
 const s=m.sugerencia||{};
 if(m.propuesta_clara)return apiSend('POST','/api/bancos/conciliar',{movimiento_id:Number(m.id),factura_ids:[Number(m.propuesta_clara.id)]});
 if(p?.ids?.length)return apiSend('POST','/api/bancos/conciliar',{movimiento_id:Number(m.id),factura_ids:p.ids.map(Number)});
 if(m.coincidencia_exacta&&Number(m.coincidencias)===1){
  const r=await apiRaw('/api/bancos/buscar-facturas/'+m.id);
  const exactas=(r.data||[]).filter(f=>Math.round(Number(f.total)*100)===-Number(m.importe));
  if(exactas.length!==1)throw new Error('Hay que elegir la factura.');
  return apiSend('POST','/api/bancos/conciliar',{movimiento_id:Number(m.id),factura_ids:[Number(exactas[0].id)]});
 }
 if(m.pareja&&!m.entre_empresas)return apiSend('POST','/api/bancos/traspasos',{id:m.id,opuesto:m.pareja.id});
 const n=m.nomina_propuesta;
 if(m.revision_nomina||n)return apiSend('POST','/api/bancos/clasificar',{id:m.id,categoria:'Sueldos y nóminas',local:s.local||n?.local,periodo:s.periodo||n?.periodo});
 if(s.categoria&&s.categoria!=='Pago a proveedor')return apiSend('POST','/api/bancos/clasificar',{id:m.id,categoria:s.categoria,local:s.local,periodo:s.periodo,modelo:s.modelo});
 throw new Error('Hay que revisarlo en el detalle.');
}
function banEngancharConfirmar(){
 const caja=document.getElementById('banSeleccion');
 const elegidos=()=>[...document.querySelectorAll('#view [data-ban-sel]:checked')].map(c=>c.dataset.banSel);
 const repintar=()=>{if(!caja)return;const n=elegidos().length;caja.hidden=!n;document.getElementById('banSelN').textContent=n;};
 document.querySelectorAll('#view [data-ban-ok]').forEach(b=>b.onclick=async()=>{
  const info=BANCO.filaInfo?.get(b.dataset.banOk);if(!info)return;
  b.disabled=true;const txt=b.textContent;b.textContent='…';
  try{const r=await banConfirmarUno(info.m,info.p);toast(r?.advertencia||'Confirmado');await banCargar();}
  catch(e){b.disabled=false;b.textContent=txt;toast(e.message);banRevisar(info.m);}
 });
 document.querySelectorAll('#view [data-ban-sel]').forEach(c=>c.onchange=repintar);
 document.querySelectorAll('#view [data-ban-sel-grupo]').forEach(c=>{
  c.closest('label').onclick=e=>e.stopPropagation();
  c.onchange=()=>{document.querySelectorAll(`#view [data-ban-grupo="${c.dataset.banSelGrupo}"] [data-ban-sel]`).forEach(x=>x.checked=c.checked);repintar();};
 });
 if(!caja)return;
 document.getElementById('banSelNada').onclick=()=>{document.querySelectorAll('#view [data-ban-sel],#view [data-ban-sel-grupo]').forEach(x=>x.checked=false);repintar();};
 document.getElementById('banSelOk').onclick=async e=>{
  const ids=elegidos();if(!ids.length)return;
  const boton=e.currentTarget,msg=document.getElementById('banSelMsg');boton.disabled=true;
  let ok=0;const mal=[];
  for(const [i,id] of ids.entries()){
   msg.textContent=`Confirmando ${i+1} de ${ids.length}…`;
   const info=BANCO.filaInfo.get(id);
   try{await banConfirmarUno(info.m,info.p);ok++;}catch(err){mal.push(`${info.m.concepto}: ${err.message}`);}
  }
  toast(`${ok} confirmados${mal.length?` · ${mal.length} hay que revisarlos a mano`:''}`);
  await banCargar();
  if(mal.length){const c2=document.getElementById('banSelMsg'),caja2=document.getElementById('banSeleccion');
   if(caja2&&c2){caja2.hidden=false;document.getElementById('banSelN').textContent='0';c2.textContent='No se pudieron confirmar: '+mal.slice(0,4).join(' · ')+(mal.length>4?` y ${mal.length-4} más`:'');}}
 };
}
function banAdmiteAvisoFactura(m){
 return Number(m.importe)<0&&!m.factura_id&&!m.traspaso_con&&!m.pareja&&!m.entre_empresas&&!m.revision_nomina&&
  !['Sueldos y nóminas','Impuestos y tributos AEAT','Seguridad Social','Comisiones y gastos bancarios','Transferencia entre cuentas','Traspaso interno'].includes(m.sugerencia?.categoria||m.categoria);
}
function banEditarAvisoFactura(m,origen){
 const anterior=m.aviso_factura;
 const ov=modal('Factura pendiente de un cargo',`
  <p>${esc(m.concepto)} · ${banEuro(m.importe)}</p>
  <form class="ban-form"><label>Proveedor<input name="proveedor" required maxlength="150" value="${esc(anterior?.proveedor||m.fijo||'')}"></label>
  <div class="ban-periodo"><label>Tipo de gasto<select name="tipo" required><option value="">Elige tipo</option>${BANCO.config.tiposFacturaPendiente.map(t=>
   `<option value="${esc(t)}" ${t===(anterior?.tipo||m.tipo_suministro)?'selected':''}>${esc(t==='Electricidad'?'Electricidad (luz)':t)}</option>`).join('')}</select></label>
  <label>Mes de la factura<input type="month" name="periodo" required value="${esc(anterior?.periodo||m.clasificacion_periodo?.match(/^20\d{2}-\d{2}$/)?.[0]||m.fecha.slice(0,7))}"></label>
  <label>Local<select name="local"><option value="">Sin asignar</option>${banLocales.map(l=>`<option ${l===(anterior?.local||m.clasificacion_local)?'selected':''}>${esc(l)}</option>`).join('')}</select></label>
  <label>Estado<select name="estado"><option value="pendiente">Por reclamar</option><option value="reclamada" ${anterior?.estado==='reclamada'?'selected':''}>Ya reclamada</option><option value="recibida" ${anterior?.estado==='recibida'?'selected':''}>Factura recibida</option></select></label></div>
  <p class="mut">El aviso aparecerá en Compras → Seguimiento. Guardarlo es una anotación interna.</p>
  <p role="alert"></p><div class="toolbar"><button class="btn primary" type="submit">Guardar aviso</button>
  ${anterior?'<button class="btn" type="button" data-retirar-aviso>Quitar aviso</button>':''}</div></form>`);
 const form=ov.querySelector('form');
 async function guardar(datos,boton){
  const botones=[...form.querySelectorAll('button')];botones.forEach(b=>b.disabled=true);
  try{
   await apiSend('POST','/api/bancos/factura-por-reclamar',{id:m.id,...datos});
   ov.remove();origen?.remove();toast(datos.estado==='retirada'?'Aviso retirado':datos.estado==='recibida'?'Factura marcada como recibida':'Aviso guardado en Seguimiento');
   if(CURRENT==='bancos')await banCargar();
  }catch(e){form.querySelector('[role=alert]').textContent=e.message;boton.focus();}
  finally{botones.forEach(b=>b.disabled=false);}
 }
 form.onsubmit=e=>{e.preventDefault();return guardar(Object.fromEntries(new FormData(form)),e.submitter);};
 const quitar=form.querySelector('[data-retirar-aviso]');
 if(quitar)quitar.onclick=()=>guardar({estado:'retirada'},quitar);
}
function banParejaHtml(p){
 const enlace='#bancos/revisar?'+new URLSearchParams({cuenta:p.cuenta_id,mes:p.fecha.slice(0,7),movimiento:p.id});
 const signo=Number(p.importe)>0?'+':'';
 return `<small class="ban-secundario"><a href="${esc(enlace)}">Pareja: ${esc(p.banco)} ${esc(p.ultimos4)} · ${esc(fechaCorta(p.fecha))} · ${signo}${banEuro(p.importe)}</a></small>`;
}
function banCrearCuenta(continuar=false,previo=null){
 const c=BANCO.config,ov=modal('Añadir cuenta bancaria',`${continuar?'<p>Primero registra la cuenta de la que procede el extracto. Solo tendrás que hacerlo una vez; después podrás subir el archivo.</p>':''}<form id="banNueva" class="ban-form"><label>Nombre para reconocerla<input name="nombre" maxlength="100" placeholder="Sabadell · cuenta principal" required></label><label>Banco<select name="banco"><option>Sabadell</option><option>CaixaBank</option><option>BBVA</option><option>Santander</option><option>Otro banco</option></select></label><label>Empresa o titular fiscal<select name="empresa" required><option value="">Elige empresa</option>${[...c.empresas,...(c.otrasEmpresas||[])].map(e=>`<option ${e===BANCO.empresa?'selected':''}>${esc(e)}</option>`).join('')}</select></label><label>Últimos cuatro dígitos<input name="ultimos4" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" required></label><p class="mut">Solo cuentas en euros. No introduzcas contraseñas ni el IBAN completo. La empresa no se podrá cambiar después de importar.</p><p role="alert" id="banErr"></p><button class="btn primary">Guardar cuenta</button></form>`);
 if(previo){const f=ov.querySelector('form');f.elements.banco.value=previo.banco;f.elements.empresa.value=previo.titular;f.elements.nombre.value=previo.banco+' · '+previo.titular.split(' ')[0];f.elements.ultimos4.focus();}
 ov.querySelector('form').onsubmit=async e=>{e.preventDefault();const b=e.submitter;b.disabled=true;try{const r=await apiSend('POST','/api/bancos/cuentas',Object.fromEntries(new FormData(e.target)));BANCO.empresa=e.target.elements.empresa.value;BANCO.cuenta=r.id;ov.remove();await loadBancos();if(continuar)banImportar();}catch(err){ov.querySelector('#banErr').textContent=err.message;}finally{b.disabled=false;}};
}
function banImportar(desdeEnlace=false){
 if(BANCO.config.importacionAutomatica)return banImportarAuto(desdeEnlace===true);
 return banImportarGuiado(desdeEnlace);
}
function banImportarGuiado(desdeEnlace=false){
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
   if(r.errores?.length)throw Error(`${r.primeraFecha?'Movimientos leídos del '+fechaCorta(r.primeraFecha)+' al '+fechaCorta(r.ultimaFecha)+'. ':''}${r.totalErrores} filas por corregir. `+r.errores.slice(0,5).map(e=>'Fila '+e.fila+': '+e.error).join(' · '));if(r.bloqueado){
    box.innerHTML=banExtractoCubierto(r);
    box.querySelector("#banOtroExtracto").onclick=inicio;
   }else resumen(r);
  }catch(err){fallo(err);}finally{if(e.target.isConnected)e.target.disabled=false;}};
 }
 function resumen(r){box.innerHTML=`<p class="mut">6 de 6 · Confirmar</p><h3>${esc(empresa)}</h3><p>${esc(cuenta.nombre)} · ${esc(cuenta.banco)} · •••• ${esc(cuenta.ultimos4)}</p><p><b>${r.nuevos} nuevos</b> · ${r.duplicados} coincidencias ya importadas · ${r.total} filas leídas</p><p>Entradas nuevas: <b>${banEuro(r.entradas)}</b><br>Salidas nuevas: <b>${banEuro(r.salidas)}</b></p>${r.repetidos?`<p role="status">Hay ${r.repetidos} filas idénticas dentro del archivo. Se conservan como operaciones distintas. Comprueba que el banco no las haya repetido.</p>`:''}<p class="mut">Las coincidencias se omiten por sus datos, no por el nombre del archivo. En extractos solapados con movimientos idénticos, comprueba las operaciones y el saldo.</p><div class="ban-scroll"><table><thead><tr><th>Fecha</th><th>Concepto</th><th>Importe</th><th>Importación</th></tr></thead><tbody>${r.muestra.map(m=>`<tr><td>${esc(fechaCorta(m.fecha)||m.fecha)}</td><td>${esc(m.concepto)}</td><td>${banEuro(m.importe)}</td><td>${m.yaImportado?"Ya importado":"Nuevo"}</td></tr>`).join('')}</tbody></table></div><p class="mut">Muestra de las primeras diez filas. Las facturas solo cambiarán a pagadas al confirmar una conciliación.</p><p role="alert"></p><div class="toolbar"><button class="btn" id="banVolver">Revisar columnas</button><button class="btn primary" id="banConfirmar">Confirmar importación</button></div>`;
  const periodo=`<p>Periodo del extracto: ${esc(fechaLarga(r.desde))} – ${esc(fechaLarga(r.hasta))}</p>`;
  const aviso=banAvisoSolapamiento(r);
  const rango=r.primeraFecha?`<p>Movimientos leídos: ${esc(fechaLarga(r.primeraFecha))} – ${esc(fechaLarga(r.ultimaFecha))}</p>`:'';
  box.querySelector('h3').insertAdjacentHTML('afterend',periodo+rango+aviso);
  box.querySelector('#banVolver').onclick=columnas;box.querySelector('#banConfirmar').onclick=async e=>{e.target.disabled=true;try{const x=await apiSend('POST','/api/bancos/confirmar',{id:r.id});BANCO.empresa=empresa;BANCO.cuenta=cuenta.id;BANCO.mes=r.desde.slice(0,7);ov.remove();toast(`${x.nuevos} movimientos guardados; ${x.duplicados} coincidencias omitidas.`);await loadBancos();}catch(err){fallo(err);}finally{if(e.target.isConnected)e.target.disabled=false;}};
 }
 if (cuenta) {mapa=cuenta.mapa||mapa;inicio();} else titular();
}
function banAvisoSolapamiento(r){
 return r.solapados?.length ? '<p role="status">Parte del periodo ya estaba cubierta. Solo se añadirán los movimientos que faltan.</p>' : '';
}
function banExtractoCubierto(r){
 return `<h3>Extracto ya cubierto</h3><p role="status">${esc(r.razon)}</p>
  <p>${esc(fechaCorta(r.desde))} – ${esc(fechaCorta(r.hasta))}</p>
  <button class="btn" type="button" id="banOtroExtracto">Elegir otro archivo</button>`;
}

// `previo`: un archivo ya elegido en «Subir extractos» que necesita una persona.
function banImportarAuto(desdeEnlace,previo=null){
 const ov=modal('Subir extracto','<div id="banAuto"></div>');
 ov.classList.add('ban-modal');
 const box=ov.querySelector('#banAuto');
 let cuenta=desdeEnlace?BANCO.cuenta:BANCO.cuentaManual, texto='', archivo='', formato='', lectura;
 function mostrar(cuerpo){
  box.innerHTML=cuerpo+'<p role="alert"></p>';
  const contenedor=ov.querySelector('.modal');
  if(contenedor)contenedor.scrollTop=0;
 }
 function error(err){box.querySelector('[role="alert"]').textContent=err.message;}
 function accion(id,fn){
  const boton=box.querySelector('#'+id);
  boton.onclick=async()=>{boton.disabled=true;try{await fn();}catch(err){error(err);}finally{boton.disabled=false;}};
 }
 function inicio(){
  mostrar('<label>Archivo Excel o CSV<input id="banAutoFile" type="file" accept=".xlsx,.xls,.csv,.txt"></label><p class="mut">Comprueba los datos que detecte el panel y confirma la importación.</p><button class="btn sm" id="banGuiado">Importar PDF o Norma 43</button>');
  accion('banGuiado',()=>{ov.remove();banImportarGuiado(desdeEnlace);});
  box.querySelector('input').onchange=async e=>{
   const f=e.target.files[0];if(f)await leer(f);
  };
 }
 async function leer(f){
   mostrar('<p role="status">Leyendo el extracto…</p>');
   try{
    if(f.size>2000000)throw Error('El archivo supera los 2 MB. Exporta un intervalo más corto.');
    archivo=f.name;formato=archivo.split('.').at(-1).toLowerCase();
    const bytes=new Uint8Array(await f.arrayBuffer());
    if(['xls','xlsx'].includes(formato)){
     const hojas=await banLeerExcel(bytes);
     if(hojas.length===1){texto=hojas[0].texto;await detectar();return;}
     const analisis=await Promise.all(hojas.map(async h=>{
      try{return {h,resultado:await apiSend('POST','/api/bancos/detectar',{texto:h.texto,formato,cuenta_id:cuenta})};}
      catch{return {h,resultado:null};}
     }));
     const claras=analisis.filter(a=>a.resultado?.confianza);
     if(claras.length===1){texto=claras[0].h.texto;await detectar(claras[0].resultado);return;}
     mostrar(`<label>Hoja de movimientos<select>${hojas.map((h,i)=>`<option value="${i}">${esc(h.nombre)}</option>`).join('')}</select></label><button class="btn primary" id="banHojaAuto">Leer hoja</button>`);
     accion('banHojaAuto',()=>{texto=hojas[Number(box.querySelector('select').value)].texto;return detectar();});return;
    }
    texto=new TextDecoder(bytes[0]===255&&bytes[1]===254?'utf-16le':bytes[0]===254&&bytes[1]===255?'utf-16be':'utf-8').decode(bytes);
    if(texto.includes('\uFFFD'))texto=new TextDecoder('windows-1252').decode(bytes);
    await detectar();
   }catch(err){inicio();error(err);}
 }
 async function detectar(resultado){
  lectura=resultado||await apiSend('POST','/api/bancos/detectar',{texto,formato,cuenta_id:cuenta});
  if(lectura.cuenta?.estado!=='identificada')return revisarCuenta();
  cuenta=lectura.cuenta.cuenta.id;
  if(!lectura.confianza)return columnas(lectura.mapa);
  await previsualizar();
 }
 function revisarCuenta(){
  const origen=lectura.cuenta||{};
  const detalle=[origen.banco,origen.ultimos4?'•••• '+origen.ultimos4:'',origen.titular].filter(Boolean).join(' · ');
  const mensaje={conflicto:'La cuenta elegida no coincide con la del extracto.',titular_distinto:'El titular impreso no coincide con el de la cuenta registrada.',sin_alta:'Esta cuenta todavía no está dada de alta.',elegir:'Selecciona la cuenta de este extracto.'}[origen.estado];
  mostrar(`<h3>Comprueba la cuenta</h3><p>${esc(mensaje||'No se ha podido identificar la cuenta.')}</p><p>${esc(detalle)}</p>
   ${origen.estado==='elegir'? `<label>Cuenta<select id="banAutoCuenta"><option value="">Elige una cuenta</option>${BANCO.config.cuentas.map(c=>`<option value="${esc(c.id)}">${esc(c.empresa)} · ${esc(c.banco)} · •••• ${esc(c.ultimos4)}</option>`).join('')}</select></label><button class="btn primary" id="banElegirAuto">Continuar</button>`:''}
   ${origen.estado==='sin_alta'?'<button class="btn primary" id="banAutoAlta">Añadir cuenta</button>':''}
   <button class="btn" id="banOtro">Elegir otro archivo</button>`);
  accion('banOtro',inicio);
  if(origen.estado==='elegir')accion('banElegirAuto',()=>{cuenta=box.querySelector('#banAutoCuenta').value;if(!cuenta)throw Error('Selecciona una cuenta.');return detectar();});
  if(origen.estado==='sin_alta')accion('banAutoAlta',()=>alta(origen));
 }
 function alta(origen){
  const clave=s=>String(s||'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^a-z0-9 ]/g,'').trim();
  const titular=BANCO.config.empresas.find(e=>clave(e)===clave(origen.titular));
  mostrar(`<form class="ban-form"><label>Nombre de la cuenta<input name="nombre" maxlength="100" required value="${esc([origen.banco,origen.ultimos4].filter(Boolean).join(' · '))}"></label>
   <label>Banco<select name="banco">${BANCO.config.bancosAdmitidos.map(b=>`<option ${b===(origen.banco||'Otro banco')?'selected':''}>${esc(b)}</option>`).join('')}</select></label>
   <label>Titular<select name="empresa" required><option value="">Elige un titular</option>${BANCO.config.empresas.map(e=>`<option ${e===titular?'selected':''}>${esc(e)}</option>`).join('')}</select></label>
   <label>Últimos cuatro dígitos<input name="ultimos4" value="${esc(origen.ultimos4||'')}" pattern="[0-9]{4}" maxlength="4" required></label>
   <button class="btn primary">Guardar cuenta</button></form>`);
  box.querySelector('form').onsubmit=async e=>{
   e.preventDefault();e.submitter.disabled=true;
   try{const origenCuenta=Object.fromEntries(new FormData(e.target));const r=await apiSend('POST','/api/bancos/cuentas',origenCuenta);cuenta=r.id;await detectar();}
   catch(err){error(err);}finally{e.submitter.disabled=false;}
  };
 }
 function columnas(mapa){
  if(!mapa||!lectura.filas?.length){inicio();error(Error('El extracto no contiene columnas legibles.'));return;}
  const campos={fecha:'Fecha de operación',fecha_valor:'Fecha valor',concepto:'Concepto',importe:'Importe único',cargo:'Cargo / debe',abono:'Abono / haber',saldo:'Saldo',referencia:'Referencia'};
  mostrar(`<h3>Revisar columnas</h3><p>El periodo se calcula con las fechas de los movimientos.</p>
   ${lectura.dudas.length?`<p style="color:var(--danger,#b5382b)">Comprueba ${esc(lectura.dudas.join(', ').toLowerCase())}.</p>`:''}
   <div class="ban-form"><label>Fila de títulos<select id="banAutoCab">${lectura.filas.slice(0,30).map((f,i)=>`<option value="${i}" ${mapa.cabecera===i?'selected':''}>${i+1} · ${esc(f.join(' · ').slice(0,120))}</option>`).join('')}</select></label>
   <div id="banAutoCols"></div>
   <label>Decimales<select id="banAutoDec"><option value=",">1.234,56</option><option value=".">1,234.56</option></select></label>
   <label>Formato de fecha<select id="banAutoFecha"><option value="dmy">Día/mes/año</option><option value="ymd">Año-mes-día</option></select></label></div>
   <div class="toolbar"><button class="btn" id="banOtro">Cambiar archivo</button><button class="btn primary" id="banPreverAuto">Ver resumen</button></div>`);
  const cab=box.querySelector('#banAutoCab');
  function pintar(propuesta){
   const fila=lectura.filas[Number(cab.value)];
   box.querySelector('#banAutoCols').innerHTML=Object.entries(campos).map(([k,l])=>`<label>${l}<select data-col="${k}"><option value="-1">Sin columna</option>${fila.map((h,i)=>`<option value="${i}" ${propuesta[k]===i?'selected':''}>${i+1} · ${esc(h)}</option>`).join('')}</select></label>`).join('');
  }
  pintar(mapa);
  cab.onchange=()=>pintar(banDetectarColumnas(lectura.filas[Number(cab.value)])||{});
  box.querySelector('#banAutoDec').value=mapa.decimal;
  box.querySelector('#banAutoFecha').value=mapa.formatoFecha;
  accion('banOtro',inicio);
  accion('banPreverAuto',()=>{
   const elegido={...mapa,cabecera:Number(cab.value),decimal:box.querySelector('#banAutoDec').value,formatoFecha:box.querySelector('#banAutoFecha').value};
   if(elegido.cabecera!==mapa.cabecera)delete elegido.fin;
   for(const c of box.querySelectorAll('[data-col]'))elegido[c.dataset.col]=Number(c.value);
   return previsualizar(elegido);
  });
 }
 async function previsualizar(mapa){
  const r=await apiSend('POST','/api/bancos/previsualizar',{auto:true,revisado:!!mapa,formato,archivo,texto,mapa,cuenta_id:cuenta});
  if(r.errores?.length){
   columnas(mapa||lectura.mapa);error(Error(r.errores.slice(0,5).map(e=>'Fila '+e.fila+' · '+e.error).join(' ')));return;
  }
  if(r.bloqueado){
   mostrar(banExtractoCubierto(r));
   accion("banOtroExtracto",inicio);
   return;
  }
  const c=lectura.cuenta.cuenta;
  const entero=typeof banMesEntero==='function'?banMesEntero(r,todayStr()):null,seguro=!!(entero&&r.periodoDeclarado&&r.periodoDeclarado.desde<=entero.desde&&r.periodoDeclarado.hasta>=entero.hasta);
  mostrar(`<h3>${esc(c.banco)} · •••• ${esc(c.ultimos4)}</h3><p>${esc(c.empresa)} · del ${esc(fechaCorta(r.desde))} al ${esc(fechaCorta(r.hasta))}</p>
   <p><b>${r.nuevos} movimientos se importarán</b> · ${r.duplicados} ya importados</p>
   ${banAvisoSolapamiento(r)}
   ${r.saldo?.cuadra?`<p>Saldo inicial ${banEuro(r.saldo.inicial)} → saldo final ${banEuro(r.saldo.final)} · Cuadra ✓</p>`:'<p class="mut">El archivo no incluye saldos que se puedan comprobar.</p>'}
   ${r.periodoDeclarado?`<p class="mut">Periodo indicado por el banco · ${esc(fechaCorta(r.periodoDeclarado.desde))} – ${esc(fechaCorta(r.periodoDeclarado.hasta))}</p>`:''}
   <div class="ban-scroll"><table><thead><tr><th>Fecha</th><th>Concepto</th><th>Importe</th><th>Estado</th></tr></thead><tbody>${r.muestra.map(m=>`<tr><td>${esc(fechaCorta(m.fecha))}</td><td>${esc(m.concepto)}</td><td>${banEuro(m.importe)}</td><td>${m.yaImportado?'Ya importado':'Nuevo'}</td></tr>`).join('')}</tbody></table></div>
   ${entero?`<label class="bt-igual"><input type="checkbox" id="banEntero" ${seguro?'checked':''}><span>Es el mes entero, ${esc(banDias(entero))}</span></label>`:''}
   <div class="toolbar"><button class="btn" id="banEditarAuto">Revisar columnas</button><button class="btn primary" id="banGuardarAuto">Importar</button></div>`);
  accion('banEditarAuto',()=>columnas(mapa||lectura.mapa));
  accion('banGuardarAuto',async()=>{
   const x=await apiSend('POST','/api/bancos/confirmar',{id:r.id,...(entero&&box.querySelector('#banEntero')?.checked?{periodo:entero}:{})});
   if(previo){ov.remove();previo.alGuardar({...x,cuenta:c.id});await loadBancos();return;}
   BANCO.empresa=c.empresa;BANCO.cuenta=c.id;BANCO.cuentaManual='';BANCO.mes=r.hasta.slice(0,7);
   ov.remove();toast(`${x.nuevos} movimientos guardados · ${x.duplicados} ya importados.`);await loadBancos();
  });
 }
 if(previo)leer(previo.fichero);else inicio();
}
async function banPlantillas(){
 const ov=modal('Plantillas de extractos','<div id="banListaPlantillas"></div><p role="alert"></p>');
 const box=ov.querySelector('#banListaPlantillas');
 async function pintar(){
  const {data}=await apiRaw('/api/bancos/plantillas');
  box.innerHTML=data.length?data.map((t,i)=>`<div class="toolbar"><span>${esc(t.banco)} · ${esc(t.formato.toUpperCase())} · fila de títulos ${Number(t.mapa.cabecera)+1}</span> <button class="btn sm" data-borrar="${i}">Borrar</button></div>`).join(''):'<p>Las plantillas aparecen al importar el primer extracto de cada formato.</p>';
  for(const b of box.querySelectorAll('[data-borrar]'))b.onclick=async()=>{
   b.disabled=true;try{
    const {banco,formato,huella}=data[Number(b.dataset.borrar)];
    await apiSend('POST','/api/bancos/plantillas/borrar',{banco,formato,huella});await pintar();
   }catch(e){ov.querySelector('[role="alert"]').textContent=e.message;}finally{b.disabled=false;}
  };
 }
 try{await pintar();}catch(e){ov.querySelector('[role="alert"]').textContent=e.message;}
}
async function banRevisar(m,{clasificarNomina=false}={}){
 if(!m)return;
 if(m.entre_empresas){
  const p=m.entre_empresas;
  const ov=modal('Entre empresas del grupo',`<p>${esc(m.empresa)} · ${banEuro(m.importe)}</p>
   <p>${esc(p.pareja?.empresa||p.destino)}${p.pareja?' · '+banEuro(p.pareja.importe):''}</p>${p.pareja?banParejaHtml(p.pareja):'<p>Sin contrapartida localizada en los extractos.</p>'}
   <p class="mut">Si corresponde a facturas entre las sociedades del grupo, márcalo como correcto.</p>
   <div class="toolbar" style="justify-content:flex-end"><button class="btn" data-close>Cerrar</button><button class="btn primary" data-ban-grupo-uno>Correcto</button></div>`);
  ov.querySelector('[data-ban-grupo-uno]').onclick=async e=>{e.target.disabled=true;await banEmpresasCorrectas([m]);ov.remove();};
  return ov;
 }
 if(m.pareja&&!m.traspaso_con)return banConfirmarParejas([m]);
 if(!clasificarNomina&&m.revision_nomina&&!m.factura_id&&!m.traspaso_con&&!m.automatico_id){
  const p=m.nomina_propuesta||{};
  const ov=modal('Propuesta de nómina',`<p><b>${esc(m.revision_nomina)}</b></p>
   <p>${esc([p.nombre,p.local,p.periodo&&fechaMesLargo(p.periodo)].filter(Boolean).join(' · ')||m.concepto)}</p>
   <p>Movimiento ${esc(fechaCorta(m.fecha))} · ${esc(banEuro(m.importe))}</p>
   ${p.esperado!=null?`<p>Líquido del recibo ${esc(banEuro(p.esperado))} · Pagos localizados ${esc(banEuro(p.total))}${p.movimientos>1?' en '+p.movimientos+' transferencias':''}</p><p>Diferencia ${esc(banEuro(p.diferencia))}</p>`:
     p.nombre?'<p>Falta el recibo del periodo para cotejar el importe.</p>':''}
   <a class="btn" href="#nominas">Ver Nóminas</a><button type="button" class="btn" data-ban-clasificar-nomina>Clasificar nómina</button>`);
  ov.querySelector('[data-ban-clasificar-nomina]').onclick=()=>{ov.remove();banRevisar({...m,sugerencia:{...m.sugerencia,categoria:'Sueldos y nóminas',local:p.local||m.sugerencia?.local,periodo:p.periodo||m.sugerencia?.periodo}},{clasificarNomina:true});};
  return;
 }
 const cargo=Number(m.importe)<0, config=BANCO.config.clasificacion;
 const buscarFacturas=cargo&&!m.fijo&&!m.transferencia_pendiente&&!m.sin_factura&&(!m.sugerencia||m.sugerencia.categoria==='Pago a proveedor');
 const opciones=[...((cargo?config?.salidas:config?.entradas)||BANCO.config.categorias)];
 if(m.revisado&&m.categoria&&!opciones.includes(m.categoria))opciones.unshift(m.categoria);
 const titular=m.empresa||BANCO.empresa;
 const ov=modal(buscarFacturas?'Buscar la factura de este pago':cargo?'Revisar cargo':'Clasificar ingreso',`
  <div class="ban-cargo-cabecera"><div><strong>${esc(m.concepto_visible||m.concepto)}</strong>
   <div class="mut">${esc([fechaCorta(m.fecha),titular].filter(Boolean).join(" · "))}</div>
   ${m.concepto_visible?`<small class="mut">Concepto del banco · ${esc(m.concepto)}</small>`:''}</div>
   <b class="ban-cargo-importe">${banEuro(m.importe)}</b></div>
  <div id="banPropuestas"></div><p role="alert" id="banRevErr"></p>`);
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
 if(m.automatico_id){
  box.innerHTML=`<p>Automático · ${esc(m.regla_automatica)}</p><button class="btn" id="banDeshacerAutoFila">Deshacer automático</button>`;
  box.querySelector('#banDeshacerAutoFila').onclick=async()=>{await banDeshacerAutomatico(m.id);ov.remove();};
  return;
 }
 if(m.factura_id){
  box.innerHTML=`<p>Conciliado el ${esc(fechaCorta(m.fecha))}.</p><div class="toolbar">${(m.facturas_ids||[m.factura_id]).map(verFicha).join('')}</div>
   <button class="btn" id="banDeshacer">Deshacer conciliación</button>`;
  box.querySelector('#banDeshacer').onclick=async()=>{
   if(await confirmModal('¿Deshacer el vínculo? Se restaurará el pago anterior salvo que alguien lo haya modificado después.'))
    await accion('desconciliar',{id:m.id});
  };
  return;
 }
 if(m.traspaso_con){
  box.innerHTML=`<p>Traspaso enlazado con el movimiento #${esc(m.traspaso_con)}.</p>${m.pareja?banParejaHtml(m.pareja):''}<button class="btn" id="banDesenlazar">Desvincular traspaso</button>`;
  box.querySelector('#banDesenlazar').onclick=async()=>{
   if(await confirmModal('¿Desvincular ambos movimientos? Volverán a quedar por revisar.'))
    await accion('traspasos',{id:m.id,opuesto:m.traspaso_con,desvincular:true});
  };
  return;
 }
 const categoria=m.revisado?m.categoria:m.sugerencia?.categoria||m.categoria||'Por revisar';
 const locales=banLocales;
 box.innerHTML=`${m.pareja?banParejaHtml(m.pareja):''}${m.fijo?'<div id="banGastoFijo"><p class="mut">Comprobando la factura del mes…</p></div>':''}${buscarFacturas?`
  <section class="ban-conciliar" aria-label="Facturas del cargo">
   <h3>Facturas sugeridas</h3>
   <div id="banSugerencias"><p class="mut">Buscando coincidencias…</p></div>
   <form class="ban-form" id="banBuscar">
    <div class="ban-busqueda-factura">
     <label>Buscar factura<input type="search" name="q" maxlength="120" placeholder="Proveedor, número o local"></label>
     <button class="btn" type="submit">Buscar</button>
    </div>
    <details class="ban-desplegable"><summary>Filtrar por importe, fecha o estado</summary>
     <div class="ban-desplegable-cuerpo ban-periodo">
      <label>Importe (€)<input name="importe" type="number" min="0.01" step="0.01" inputmode="decimal"></label>
      <label>Desde<input name="desde" type="date"></label><label>Hasta<input name="hasta" type="date"></label>
      ${config?'<label><input name="incluirPagadas" type="checkbox" value="1"> Incluir facturas ya pagadas</label>':''}
     </div>
    </details>
   </form>
   <div id="banResultados"></div><div id="banSeleccion" class="ban-cuadre-cargo"></div>
  </section>`:''}
  ${buscarFacturas||m.fijo?`<details class="ban-desplegable" id="banClasificacionDetalle"><summary>Clasificar sin factura</summary><div class="ban-desplegable-cuerpo">
   ${buscarFacturas&&config?'<button class="btn sm" type="button" id="banNinguna">Ninguna factura corresponde</button>':''}`:'<h3>Clasificación del movimiento</h3>'}
  <form class="ban-form" id="banClasificar"><label>Tipo de movimiento<select name="categoria">${opciones.map(c=>`<option ${c===categoria?'selected':''}>${esc(c)}</option>`).join('')}</select></label>
  ${config?`<div class="ban-periodo">
   <label>Local<select name="local"><option value="">Selecciona el local</option><option value="repartir-nominas" ${m.clasificacion_reparto?.length?'selected':''}>Varios locales / repartir según nóminas del periodo</option>${locales.map(l=>`<option ${l===(m.clasificacion_local||m.sugerencia?.local)?'selected':''}>${esc(l)}</option>`).join('')}</select></label>
   <label>Nota<input name="nota" maxlength="300" value="${esc(m.clasificacion_nota||'')}"></label></div>
   <button type="button" class="btn sm" data-ban-varios hidden>${m.clasificacion_reparto?.length?'Ver el reparto por locales':'Es de varios locales'}</button>
   <details class="ban-desplegable" data-ban-fiscal><summary>Más opciones</summary><div class="ban-desplegable-cuerpo ban-periodo"><label>Periodo (AAAA-MM o AAAA-Tn)<input name="periodo" placeholder="2026-11" value="${esc(m.clasificacion_periodo||m.sugerencia?.periodo||m.fecha.slice(0,7))}"></label>
   <label>Modelo AEAT<select name="modelo"><option value="">Selecciona el modelo</option>${config.modelos.map(x=>`<option value="${esc(x)}" ${x===(m.clasificacion_modelo||m.sugerencia?.modelo)?'selected':''}>${esc(x==='Pendiente'?'Modelo pendiente':x)}</option>`).join('')}</select></label>
   </div></details>
   <label><input type="checkbox" name="aplicarRegla"> Clasificar automáticamente los movimientos con este concepto, también los anteriores</label><label hidden>Texto que se repite<input disabled name="regla" value="${esc(m.concepto.slice(0,120))}" maxlength="120"></label>`:''}
  <button class="btn primary" type="submit">Guardar clasificación</button><div data-ban-contrapartidas></div></form>
  ${buscarFacturas||m.fijo?'</div></details>':''}`;
 if(BANCO.config.tiposFacturaPendiente&&banAdmiteAvisoFactura(m)){
  const aviso=document.createElement('button');aviso.type='button';aviso.className='btn';
  aviso.textContent=m.aviso_factura?'Editar aviso de factura':'Anotar factura pendiente';
  aviso.onclick=()=>banEditarAvisoFactura(m,ov);
  box.append(aviso);
 }
 const form=box.querySelector('#banClasificar');
 if(config){
  const campos=['local','periodo','modelo','nota'];
  form.onchange=()=>{
   const cat=form.elements.categoria.value, usar={
    local:config.conLocal.includes(cat)||!!m.sugerencia?.comercio,periodo:config.conPeriodo.includes(cat),
    modelo:cat==='Impuestos y tributos AEAT',nota:cat==='Otros',
   };
   const reparto=form.elements.local.querySelector('[value="repartir-nominas"]');
   reparto.hidden=reparto.disabled=!['Seguridad Social','Sueldos y nóminas'].includes(cat);
   form.querySelector('[data-ban-varios]').hidden=!(usar.local&&reparto.disabled&&config.conLocal.includes(cat));
   if(cat==='Sueldos y nóminas'&&!m.revisado&&!form.elements.local.value)form.elements.local.value=reparto.value;
   if(reparto.disabled&&reparto.selected)form.elements.local.value='';
   if(usar.modelo&&!form.elements.modelo.value)form.elements.modelo.value='Pendiente';
   form.elements.aplicarRegla.disabled=['Por revisar','Por clasificar','Pago a proveedor','Otros','Traspaso interno'].includes(cat);
   form.elements.aplicarRegla.closest('label').hidden=form.elements.aplicarRegla.disabled;
   form.elements.regla.disabled=form.elements.aplicarRegla.disabled||!form.elements.aplicarRegla.checked;
   form.elements.regla.required=form.elements.aplicarRegla.checked;
   form.elements.regla.closest('label').hidden=form.elements.regla.disabled;
   for(const k of campos){
    const c=form.elements[k];c.closest('label').hidden=!usar[k];c.disabled=!usar[k];c.required=usar[k];
   }
   form.querySelector('[data-ban-fiscal]').hidden=!usar.periodo&&!usar.modelo;
   for(const k of ['periodo','modelo']) {
    if(usar[k]&&!form.elements[k].value)form.querySelector('[data-ban-fiscal]').open=true;
   }
  };
  form.onchange();
  form.querySelector('[data-ban-varios]').onclick=()=>{
   const cat=form.elements.categoria.value,rv=modal(cat+' · varios locales',`<p>${esc(m.concepto)} · <b>${banEuro(m.importe)}</b></p>${btRepartoHtml(btLocales(m.empresa).length>1?btLocales(m.empresa):locales,m.clasificacion_reparto||[])}`);
   btRepartoActivar(rv.querySelector('[data-bt-reparto]'),Math.abs(Number(m.importe)),partes=>{rv.remove();accion('clasificar',{id:m.id,categoria:cat,periodo:form.elements.periodo.value||m.fecha.slice(0,7),locales:partes});});
  };
 }
 form.onsubmit=async e=>{
  e.preventDefault();
  const datos=Object.fromEntries(new FormData(form));
  if(datos.categoria!=='Traspaso interno')return accion('clasificar',{id:m.id,...datos});
  const caja=form.querySelector('[data-ban-contrapartidas]');
  caja.textContent='Buscando el movimiento opuesto…';
  try {
   const j=await apiRaw('/api/bancos/traspasos/'+m.id);
   caja.innerHTML=j.data.length===1?j.data.map(o=>`<div class="row"><span class="grow">${esc(o.cuenta)} · •••• ${esc(o.ultimos4)} · ${esc(fechaCorta(o.fecha))} · ${banEuro(o.importe)}<br>${esc(o.concepto)}</span><button type="button" class="btn sm" data-opuesto="${esc(o.id)}">Enlazar</button></div>`).join(''):`<p class="mut">${j.data.length?'Hay más de una pareja posible.':'Todavía no aparece el movimiento opuesto en otra cuenta.'}</p>`;
   caja.querySelectorAll('[data-opuesto]').forEach(b=>b.onclick=async()=>{
    if(await confirmModal('¿Has cotejado que son las dos partes del traspaso?'))
     await accion('traspasos',{id:m.id,opuesto:b.dataset.opuesto});
   });
  }catch(error){caja.textContent=error.message;}
 };
 const ninguna=box.querySelector('#banNinguna');
 if(ninguna)ninguna.onclick=async()=>{
  if(guardando)return;
  try {
   guardando=true;ninguna.disabled=true;
   await apiSend('POST','/api/bancos/descartar-propuesta',{id:m.id,ninguna:true});
   await banCargar();ov.remove();await banRevisar({...m,sin_factura:true});
  }catch(error){alerta.textContent=error.message;ninguna.disabled=false;}
  finally{guardando=false;}
 };
 if(m.fijo){
  const fijo=box.querySelector('#banGastoFijo');
  try{
   const {fijo:datos}=await apiRaw('/api/bancos/propuestas/'+m.id);
   if(!ov.isConnected)return;
   fijo.innerHTML=`<h3>${esc(datos.proveedor)} · ${datos.tipo==='variable'?'Importe variable':datos.tipo==='fijo'?'Importe fijo':'Importe por comprobar'}</h3>
    ${datos.facturas.length?datos.facturas.map(f=>{
     const diferencia=Math.abs(Number(m.importe))-Math.round(Number(f.total)*100);
     return `<div class="row"><span class="grow">${verFicha(f.id)} · ${banEuro(Math.round(Number(f.total)*100))}${Number(f.pagado)?' · Ya pagada':!f.disponible?' · Requiere revisión':` · Diferencia ${banEuro(diferencia)}`}</span>
     ${!Number(f.pagado)&&f.disponible&&!diferencia?`<button class="btn sm" data-fijo-factura="${Number(f.id)}">Usar esta factura</button>`:''}</div>`;
    }).join(''):`<p>No he encontrado una factura de este cargo para el periodo. ${datos.plantilla?'Ya hay un gasto recurrente configurado en Seguimiento.':'Puedes crear una plantilla para verla en Seguimiento.'}</p>
    ${datos.plantilla?'':'<button class="btn sm" id="banNuevoRecurrente">Crear gasto recurrente</button>'}`}`;
   for(const b of fijo.querySelectorAll('[data-fijo-factura]'))b.onclick=async()=>{
    if(await confirmModal('¿Has cotejado el cargo y la factura del mes? Se registrará el pago con la fecha del banco.'))
     await accion('conciliar',{movimiento_id:Number(m.id),factura_ids:[Number(b.dataset.fijoFactura)],manual:true});
   };
   const nuevo=fijo.querySelector('#banNuevoRecurrente');
   if(nuevo)nuevo.onclick=async()=>{
    try{
     const mes=m.fecha.slice(0,7),j=await apiRaw('/api/facturas/seguimiento?mes='+mes);
     const cuenta=BANCO.config.cuentas.find(c=>String(c.id)===String(m.cuenta_id));
     const locales=j.locales.filter(l=>l.empresa===m.empresa);
     if(!locales.length)throw Error('Configura primero un local de este titular en Compras.');
     ov.remove();editarRecurrente({...j,mes,locales},
      {proveedor:m.fijo,importe:-Number(m.importe)/100,dia:Number(m.fecha.slice(8)),cuenta:cuenta?.nombre||'',local:m.clasificacion_local});
    }catch(error){alerta.textContent=error.message;}
   };
  }catch(e){fijo.textContent=e.message;}
  return;
 }
 if(!buscarFacturas)return;
 const elegidas=new Map(), descartadas=new Set();
 let propuestaAgrupada=null;
 const propuestas=box.querySelector('#banSugerencias'), resultados=box.querySelector('#banResultados'), seleccion=box.querySelector('#banSeleccion');
 const buscar=box.querySelector('#banBuscar'), objetivo=-Number(m.importe);
 const importe=f=>Math.round(Number(f.total)*100);
 function pintarSeleccion(){
  const total=[...elegidas.values()].reduce((s,f)=>s+importe(f),0);
  const diferencia=objetivo-total;
  const grupo=propuestaAgrupada?.ids.length===elegidas.size&&propuestaAgrupada.ids.every(id=>elegidas.has(Number(id)));
  const cuadra=diferencia===0||(elegidas.size>1&&Math.abs(diferencia)===1);
  const etiqueta=diferencia===0?"Cuadra":diferencia>0?"Faltan "+banEuro(diferencia):"Sobran "+banEuro(-diferencia);
  seleccion.innerHTML=`<div class="ban-cuadre-totales" role="status">
   <span>Cargo <b>${banEuro(objetivo)}</b></span>
   <span>Seleccionado <b>${banEuro(total)}</b></span>
   <strong>${elegidas.size?etiqueta:'Añade una factura para comparar'}</strong></div>
   ${elegidas.size?`<ul class="ban-seleccion">${[...elegidas.values()].map(f=>`<li><span>${esc(banFacturaTexto(f))} · ${banEuro(importe(f))}</span>
   <button class="linkbtn" type="button" data-ban-quitar="${f.id}" aria-label="Quitar factura ${f.id}">Quitar</button></li>`).join('')}</ul>
   ${diferencia&&cuadra?'<p class="mut">Diferencia de un céntimo en el cargo agrupado.</p>':''}
   <button class="btn primary" id="banConfirmarSeleccion" ${cuadra?'':'disabled'}>Revisar y conciliar</button>`:''}`;
  box.querySelectorAll('[data-ban-elegir]').forEach(b=>{
   const elegida=elegidas.has(Number(b.dataset.banElegir));
   b.textContent=elegida?"Quitar":"Añadir";
   b.setAttribute("aria-pressed",String(elegida));
  });
  seleccion.querySelectorAll('[data-ban-quitar]').forEach(b=>b.onclick=()=>{
   elegidas.delete(Number(b.dataset.banQuitar));pintarSeleccion();
  });
  const boton=seleccion.querySelector('#banConfirmarSeleccion');
  if(boton)boton.onclick=async()=>{
   if(!cuadra||guardando)return;
   const cantidad=elegidas.size;
   const resumen=cantidad===1?"la factura seleccionada":`las ${cantidad} facturas seleccionadas`;
   const seleccionadas=[...elegidas.values()];
   const incluirPagadas=seleccionadas.some(f=>Number(f.pagado)>0);
   if(await confirmModal(`¿Conciliar ${banEuro(objetivo)} con ${resumen}? Se registrará el pago con la fecha del banco.`))
    await accion('conciliar',{movimiento_id:Number(m.id),factura_ids:seleccionadas.map(f=>Number(f.id)),manual:!grupo,
     ...(incluirPagadas?{incluirPagadas:true}:{})});
  };
 }
 pintarSeleccion();
 function pintarFacturas(caja,filas){
  caja.innerHTML=filas.filter(f=>!descartadas.has(Number(f.id))).map(f=>`<div class="row"><div class="grow"><b>${esc(banFacturaTexto(f))}</b>
   ${f.motivo?`<p class="mut">${esc(f.motivo)}</p>`:''}${Number(f.pagado)?'<small class="mut">Ya constaba como pagada</small>':''}
   <div>${verFicha(f.id)}</div></div><b>${banEuro(importe(f))}</b><button class="btn sm" type="button" data-ban-elegir="${f.id}" aria-pressed="${elegidas.has(Number(f.id))}">${elegidas.has(Number(f.id))?'Quitar':'Añadir'}</button>
   ${config?`<button type="button" class="linkbtn" data-ban-descartar="${f.id}">Descartar</button>`:''}</div>`).join('')||'<p class="mut">No se han encontrado facturas con estos criterios.</p>';
  caja.querySelectorAll('[data-ban-descartar]').forEach(b=>b.onclick=async()=>{
   if(guardando)return;
   try {
    guardando=true;b.disabled=true;
    const id=Number(b.dataset.banDescartar);
    if(!await banDescartar({id:m.id,factura_id:id}))return;
    descartadas.add(id);elegidas.delete(id);
    box.querySelectorAll('[data-ban-descartar="'+id+'"]').forEach(el=>el.closest('.row')?.remove());
    box.querySelectorAll('[data-recibo]').forEach(el=>el.closest('.row')?.remove());
    pintarSeleccion();
    if(!box.querySelector('[data-ban-descartar], [data-descartar-recibo]'))ov.remove();
    await banCargar();
   }catch(error){alerta.textContent=error.message;b.disabled=false;}
   finally{guardando=false;b.disabled=false;}
  });
  caja.querySelectorAll('[data-ban-elegir]').forEach(b=>b.onclick=()=>{
   const f=filas.find(f=>Number(f.id)===Number(b.dataset.banElegir));
   if(elegidas.has(Number(f.id)))elegidas.delete(Number(f.id));
   else elegidas.set(Number(f.id),f);
   pintarSeleccion();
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
   propuestas.insertAdjacentHTML('beforeend',`<h4>Propuestas de varias facturas</h4>${r.grupos.map((g,i)=>`<div class="row"><span class="grow">${esc(g.proveedor)} · ${g.ids.map(id=>"#"+Number(id)).join(", ")} · ${esc(g.motivo)} · Diferencia ${banEuro(g.diferencia)}</span><button class="btn sm" data-recibo="${i}">Añadir ${g.ids.length} facturas</button><button type="button" class="linkbtn" data-descartar-recibo="${i}">Descartar</button></div>`).join('')}`);
   propuestas.querySelectorAll('[data-descartar-recibo]').forEach(b=>b.onclick=async()=>{
    b.disabled=true;
    try{if(!await banDescartar({id:m.id,factura_ids:r.grupos[Number(b.dataset.descartarRecibo)].ids}))return;
     b.closest('.row')?.remove();
     const grupo=r.grupos[Number(b.dataset.descartarRecibo)];
     if(propuestaAgrupada===grupo){
      propuestaAgrupada=null;
      for(const id of grupo.ids)elegidas.delete(Number(id));
      pintarSeleccion();
     }
     if(!box.querySelector('[data-ban-descartar], [data-descartar-recibo]'))ov.remove();
     await banCargar();}
    catch(error){alerta.textContent=error.message;}
    finally{b.disabled=false;}
   });
   propuestas.querySelectorAll('[data-recibo]').forEach(b=>b.onclick=()=>{
    propuestaAgrupada=r.grupos[Number(b.dataset.recibo)];
    elegidas.clear();
    for(const f of propuestaAgrupada.facturas)elegidas.set(Number(f.id),f);
    pintarSeleccion();
   });
  }
  if(r.recurrentes?.length)propuestas.insertAdjacentHTML('beforeend',`<p>Coincide con un gasto recurrente · ${esc(r.recurrentes.join(", "))}. Comprueba si ha llegado la factura.</p>`);
 }catch(e){propuestas.textContent=e.message;}
}

function banReglasPanel(){
 const ov=modal('Reglas',`<div class="toolbar"><button class="btn" data-conciliacion>Conciliación bancaria</button><button class="btn" data-conceptos>Clasificación por concepto</button></div>
   <form class="ban-form"><label>Reglas de pago de un proveedor<input name="proveedor" list="banNombresProveedor" required></label>
   <datalist id="banNombresProveedor"></datalist><button class="btn" type="submit">Ver reglas de pago</button></form>`);
 ov.querySelector('[data-conciliacion]').onclick=()=>{ov.remove();banReglasConciliacion();};
 ov.querySelector('[data-conceptos]').onclick=()=>{ov.remove();banReglas();};
 const form=ov.querySelector('form');
 form.onsubmit=e=>{e.preventDefault();const nombre=form.elements.proveedor.value.trim();if(nombre){ov.remove();facAbrirReglaPago(nombre);}};
 const campo=form.elements.proveedor;
 campo.oninput=async()=>{
  const q=campo.value.trim();
  if(q.length<2)return;
  try {
   const j=await apiRaw('/api/facturas/proveedores');
   if(campo.value.trim()===q)ov.querySelector('datalist').innerHTML=j.data.filter(r=>r.proveedor.toLowerCase().includes(q.toLowerCase())).slice(0,20).map(r=>`<option value="${esc(r.proveedor)}"></option>`).join('');
  }catch{}
 };
}
function banReglaExplicacion(r){
 if(r.criterio)return 'Si el concepto contiene «'+r.criterio.patron+'» → '+r.criterio.destino;
 const [tipo,codigo]=r.clave.split(':');
 if(tipo==='cobros-tpv'||tipo==='comisiones-tpv')return 'Si el concepto identifica el TPV '+codigo+' → '+r.nombre;
 if(tipo==='transgourmet')return 'Si el recibo de Transgourmet cuadra exactamente y llega un día hábil después del vencimiento.';
 if(tipo==='traspaso')return 'Si hay un único movimiento opuesto por el mismo importe en otra cuenta propia.';
 if(tipo==='referencias')return 'Si el concepto cita números de factura, propone las facturas que coincidan.';
 return 'Si coincide con una única factura del mes por el mismo importe.';
}
async function banReglasConciliacion(){
 const ov=modal('Reglas de conciliación','<div id="banReglasRevision"></div><p role="alert"></p>');
 ov.classList.add('ban-modal');
 const box=ov.querySelector('#banReglasRevision'),alerta=ov.querySelector('[role="alert"]');
 async function cargar(){
  const {data}=await apiRaw('/api/bancos/reglas-conciliacion');
  box.innerHTML=`<p>Las reglas en sombra solo proponen. Las reglas predefinidas pueden activarse tras 20 confirmaciones consecutivas sin correcciones. Las condiciones personalizadas requieren confirmación manual.</p>
   <div class="ban-scroll"><table class="ban-tabla-reglas"><thead><tr><th>Regla</th><th>Estado</th><th>Resultados</th><th>Última aplicación</th><th>Acciones</th></tr></thead><tbody>
   ${data.map((r,i)=>`<tr><td>${esc(r.nombre)}<small class="mut ban-secundario">${esc(banReglaExplicacion(r))}</small>${r.aviso?`<small class="mut ban-secundario">${esc(r.aviso)}</small>`:''}</td>
   <td>${r.pausada?'Pausada':r.criterio?'Solo sugiere':r.solo_propuesta?'Solo propuesta':r.estado==='automatica'?'Automática':'Solo sugiere'}</td>
   <td>${Number(r.aciertos)} aciertos
   <small class="mut ban-secundario">Racha de ${Number(r.racha)} · ${Number(r.correcciones)} correcciones · ${Number(r.descartes)} descartes</small></td>
   <td>${r.ultima_aplicacion?esc(fechaCorta(String(r.ultima_aplicacion).slice(0,10))):'—'}</td>
   <td>${r.puede_activar||r.estado==='automatica'?`<button class="btn sm" data-regla-estado="${i}">${r.puede_activar?'Puede pasar a automática':'Volver a sugerir'}</button>`:''}
   <button class="btn sm" data-regla-config="${i}" data-accion="editar">Editar regla</button>
   <button class="btn sm" data-regla-config="${i}" data-accion="${r.pausada?'reanudar':'pausar'}">${r.pausada?'Volver a sugerir':'Pausar'}</button>
   <button class="btn sm" data-regla-config="${i}" data-accion="borrar">Borrar</button></td></tr>`).join('')}
   </tbody></table></div>`;
  for(const b of box.querySelectorAll('[data-regla-config]'))b.onclick=async()=>{
   const r=data[Number(b.dataset.reglaConfig)],accion=b.dataset.accion;
   const enviar=async (nombre,criterio)=>{
    await apiSend('POST','/api/bancos/reglas-conciliacion/configurar',{clave:r.clave,accion,nombre,criterio});
    await cargar();
   };
   if(accion==='editar'){
    const config=(BANCO.config||await apiRaw('/api/bancos')).clasificacion;
    const destinos=[...new Set(['Factura de proveedor',...config.salidas,...config.entradas])].filter(x=>!['Por revisar','Pago a proveedor','Otros'].includes(x));
    const ed=modal('Editar regla',`<p>Regla actual: ${esc(banReglaExplicacion(r))}. Al guardar volverá a sombra con una racha de 0.</p>
     <form class="ban-form"><label>Nombre<input name="nombre" maxlength="120" value="${esc(r.nombre)}" required></label>
     <label>Si el concepto contiene<input name="patron" maxlength="120" minlength="3" value="${esc(r.criterio?.patron||'')}" placeholder="Déjalo vacío para conservar la condición actual"></label>
     <label>Proponer<select name="destino"><option value="">Conservar el destino actual</option>${destinos.map(d=>`<option ${d===r.criterio?.destino?'selected':''}>${esc(d)}</option>`).join('')}</select></label>
     <button class="btn primary">Guardar</button><p role="alert"></p></form>`);
    ed.querySelector('form').onsubmit=async e=>{
     e.preventDefault();e.submitter.disabled=true;
     const {nombre,patron,destino}=Object.fromEntries(new FormData(e.target));
     try{await enviar(nombre,patron||destino?{patron,destino}:null);ed.remove();}
     catch(error){ed.querySelector('[role="alert"]').textContent=error.message;e.submitter.disabled=false;}
    };
    return;
   }
   if(accion==='borrar'&&!await confirmModal('¿Archivar la regla? Se conserva el historial y se detiene su automatización.'))return;
   try{await enviar();}catch(e){alerta.textContent=e.message;}
  };
  for(const b of box.querySelectorAll('[data-regla-estado]'))b.onclick=async()=>{
   const r=data[Number(b.dataset.reglaEstado)],activar=r.estado!=='automatica';
   if(!await confirmModal(activar?'¿Activar esta regla para nuevas importaciones?':'¿Volver a modo sombra?'))return;
   b.disabled=true;alerta.textContent='';
   try{await apiSend('POST','/api/bancos/reglas-conciliacion/estado',{clave:r.clave,activar});await cargar();}
   catch(e){alerta.textContent=e.message;}finally{b.disabled=false;}
  };
 }
 try{await cargar();}catch(e){alerta.textContent=e.message;}
}
async function banReglas(){
 const ov=modal('Reglas por concepto','<div id="banReglasLista"></div><p role="alert"></p>');
 ov.classList.add('ban-modal');
 const caja=ov.querySelector('#banReglasLista'), alerta=ov.querySelector('[role="alert"]');
 const config=(BANCO.config||await apiRaw('/api/bancos')).clasificacion;
 if(!config){caja.textContent='No hay categorías configuradas.';return;}
 const opciones=[...new Set([...config.salidas,...config.entradas])];
 async function cargar(){
  const j=await apiRaw('/api/bancos/reglas');
  if(!ov.isConnected)return;
  caja.innerHTML=j.data.map(r=>`<form class="ban-form">
   <label>Texto del concepto<input name="patron" value="${esc(r.patron)}" required maxlength="120"></label>
   <label>Tipo<select name="signo"><option value="0" ${r.signo===0?'selected':''}>Ambos</option><option value="-1" ${r.signo===-1?'selected':''}>Salida</option><option value="1" ${r.signo===1?'selected':''}>Entrada</option></select></label>
   <label>Categoría<select name="categoria">${opciones.map(c=>`<option ${c===r.categoria?'selected':''}>${esc(c)}</option>`).join('')}</select></label>
   <div class="toolbar"><button class="btn" type="submit">Guardar</button><button type="button" class="linkbtn" data-regla-borrar>Borrar</button></div></form>`).join('')||'<p class="mut">Todavía no has guardado reglas por concepto.</p>';
  async function guardar(body){
   try {await apiSend('POST','/api/bancos/reglas',body);await cargar();if(CURRENT==='bancos')await banCargar();}
   catch(e){alerta.textContent=e.message;}
  }
  [...caja.querySelectorAll('form')].forEach((form,i)=>{
   const id=j.data[i].id;
   form.onsubmit=e=>{e.preventDefault();return guardar({id,...Object.fromEntries(new FormData(form))});};
   form.querySelector('[data-regla-borrar]').onclick=async()=>{
    if(await confirmModal('¿Borrar esta regla de sugerencia?'))await guardar({id,borrar:true});
   };
  });
 }
 try{await cargar();}catch(e){alerta.textContent=e.message;}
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
