/* Bancos · las tareas de Silvia (dic 2026).
   La pantalla con la que se abre Bancos: un mes, todas las cuentas juntas y tres cosas que hacer
   —confirmar, decir qué es, conseguir facturas—. Una sola pregunta por pantalla y todo se puede
   deshacer. La vista de antes (filtros, reglas, extractos) sigue entera en «Ajustes». */
let BT={mes:'',r:null,vista:'inicio',off:new Set(),salta:new Set(),igual:null,paso:null,abierto:'',q:'',filtro:'todo',lote:null,sucio:false,lectura:0};
const btPl=(n,uno,varios)=>`${n} ${n===1?uno:varios}`;
const btMes=m=>fechaMesLargo(m).replace(/ de (\d{4})$/,' $1');
const btSoloMes=m=>fechaMesLargo(m).replace(/ de \d{4}$/,'').toLowerCase();
const btDia=f=>fechaCorta(f).replace(/^[^,]+,\s*/,'');
const btCuenta=id=>{const c=BT.r.cuentas.find(c=>String(c.id)===String(id));return c?`${c.banco} ${c.ultimos4}`:'';};
const btEuro=n=>((Number(n)||0)/100).toLocaleString('es-ES',{style:'currency',currency:'EUR',useGrouping:'always'});
const btAbs=n=>btEuro(Math.abs(Number(n)));
// Palabras de la calle a la izquierda; la categoría contable de siempre a la derecha.
const BT_SALE=[['Pago a un proveedor','Pago a proveedor'],['Entre nuestras cuentas o empresas','Transferencia entre cuentas'],['Efectivo sacado del banco','Retirada de efectivo'],['Nómina o sueldo','Sueldos y nóminas'],
 ['Préstamo o leasing','Intereses y cuotas de préstamos o leasing'],['Seguro','Seguros'],['Hacienda','Impuestos y tributos AEAT'],['Seguridad Social','Seguridad Social'],['Ayuntamiento','Tributos locales'],
 ['Cuota de autónomo','Cuotas de autónomos'],['Comisión del banco','Comisiones y gastos bancarios'],['Embargo o multa','Embargos y multas'],['Gasto personal','Gasto personal o no deducible'],['Otra cosa','Otros']];
const BT_ENTRA=[['Cobros con tarjeta','Cobros de ventas por TPV o datáfono'],['Efectivo del local','Ingreso de efectivo'],['Entre nuestras cuentas o empresas','Transferencia entre cuentas'],['Devolución de un proveedor','Devoluciones de proveedores'],
 ['Glovo, Uber o Just Eat','Plataformas'],['Préstamo recibido','Préstamo recibido'],['Dinero puesto por el titular','Aportación de socio o titular'],['Subvención','Subvenciones'],['Otra cosa','Otros']];
const btNombre=c=>[...BT_SALE,...BT_ENTRA].find(([,k])=>k===c)?.[0]||c;

async function loadBancosInicio(){
 const enlace=/^#bancos\/(subir|cuenta|revisar)\?(.*)$/.exec(location.hash),d=enlace?new URLSearchParams(enlace[2]):null;
 // Dentro de «Ajustes», los enlaces de sus tablas siguen en Ajustes.
 if(enlace&&BANCO.vista==='detalle')return loadBancos();
 BANCO.vista='tareas';BT.vista='inicio';BT.paso=null;BT.off.clear();BT.salta.clear();
 if(/^20\d{2}-(0[1-9]|1[0-2])$/.test(d?.get('mes')||''))BT.mes=d.get('mes');
 document.getElementById('view').innerHTML='<p class="mut">Mirando qué queda por hacer…</p>';
 await btCargar();
 if(!enlace||CURRENT!=='bancos'||!BT.r)return;
 escribirUrl('bancos');
 const cuenta=BT.r.cuentas.find(c=>String(c.id)===d.get('cuenta'));
 if(enlace[1]==='subir')btSubir(cuenta,d.get('titular'));
 if(enlace[1]==='revisar'){
  const m=BT.r.data.find(m=>String(m.id)===d.get('movimiento'));
  if(m)btAbrir(m);else toast('No encontramos ese movimiento en el mes indicado.');
 }
}
async function btCargar(){
 const turno=++BT.lectura,view=document.getElementById('view');
 try{
  const [c,r]=await Promise.all([apiRaw('/api/bancos'),apiRaw('/api/bancos/tareas'+(BT.mes?'?mes='+BT.mes:''))]);
  if(CURRENT!=='bancos'||turno!==BT.lectura||BANCO.vista!=='tareas')return;
  const suyas=banEmpresasDelLocal(c);
  if(suyas){
   const si=new Set(r.cuentas.filter(x=>suyas.includes(x.empresa)).map(x=>String(x.id)));
   r.cuentas=r.cuentas.filter(x=>si.has(String(x.id)));r.data=r.data.filter(m=>si.has(String(m.cuenta_id)));
   r.faltan=r.faltan.filter(f=>si.has(String(f.cuenta)));r.sinAlta=r.sinAlta.filter(x=>suyas.includes(x.titular));
  }
  BANCO.config=c;BT.r=r;BT.mes=r.mes;BANCO.mes=r.mes;BT.sucio=false;BT.titulares=suyas;
  btPintar();
 }catch(e){if(CURRENT==='bancos'&&turno===BT.lectura)view.innerHTML=`<p role="alert">${esc(e.message)}</p><button class="btn" type="button" onclick="loadBancosInicio()">Volver a intentarlo</button>`;}
}
const btDe=t=>BT.r.data.filter(m=>m.tarea===t);
const btEsDireccion=()=>USER?.rol==='direccion';
function btAbrir(m){BANCO.empresa=m.empresa;BANCO.cuenta=m.cuenta_id;BT.sucio=true;banRevisar(m);}
function btSubir(cuenta,titular){
 BANCO.empresa=cuenta?.empresa||titular||'';BANCO.cuenta=cuenta?.id||'';BANCO.cuentaManual=cuenta?.id||'';
 if(titular&&!cuenta)return banCrearCuenta(true);
 banSubirVarios();
}
function btIr(vista){BT.vista=vista;BT.paso=null;BT.igual=null;BT.abierto='';if(vista==='inicio'){BT.salta.clear();if(BT.sucio)btCargar();}btPintar(true);}

// ── Las filas de «Confirma lo que ya sabemos»: catorce comisiones iguales son una línea ──
function btFilasOk(){
 const por=new Map();
 for(const m of btDe('ok')){
  const a=m.accion,junta=a.tipo==='clasificar'&&!['Sueldos y nóminas','Transferencia entre cuentas'].includes(a.categoria);
  const otro=m.par?.id||(a.tipo==='pareja'?a.opuesto:0),k=otro?'p'+Math.min(m.id,otro):junta?[m.cuenta_id,a.categoria,a.local||''].join('|'):'m'+m.id;
  if(!por.has(k))por.set(k,{k,ms:[],a});
  por.get(k).ms.push(m);
 }
 return [...por.values()].map(f=>{
  const m=f.ms[0],a=f.a,n=m.nomina_propuesta;
  f.total=f.ms.reduce((s,x)=>s+Number(x.importe),0);
  const par=m.par||(a.tipo==='pareja'?m.pareja:null);
  if(par){
   const sale=Number(m.importe)<0?m.cuenta_id:par.cuenta_id,entra=Number(m.importe)<0?par.cuenta_id:m.cuenta_id;
   f.par=true;f.total=Math.abs(m.importe);f.t=`De ${btCuenta(sale)} a ${btCuenta(entra)}`;f.s=`${btDia(m.fecha)} · Mismo importe y mismo día en vuestras cuentas · ${m.concepto}`;return f;
  }
  f.t=a.tipo==='factura'?m.propuesta?.proveedor||m.propuesta_clara?.proveedor||m.concepto:f.ms.length>1?`${f.ms.length} · ${btNombre(a.categoria)}`:m.concepto_visible||m.concepto;
  f.s=(f.ms.length>1?btCuenta(m.cuenta_id):`${btDia(m.fecha)} · ${btCuenta(m.cuenta_id)}`)+' · '+(a.tipo==='factura'?(a.facturas.length>1?a.facturas.length+(m.propuesta?.conAbonos?' documentos: facturas menos abonos, cuadra exacto':' facturas que suman lo mismo'):'Cuadra con su factura'):
   [f.ms.length>1?m.concepto:btNombre(a.categoria),n?.nombre,a.local&&nombreCortoLocal(a.local),n?.diferencia?'diferencia de '+btAbs(n.diferencia):'',a.recordada?'como la última vez':''].filter(Boolean).join(' · '));
  return f;
 });
}
const btCab=(t,s)=>`<button type="button" class="bt-volver" data-bt-ir="inicio">← Bancos</button><h2 tabindex="-1">${esc(t)}</h2><p class="mut">${esc(s)}</p>`;
const btFin=t=>`<button type="button" class="bt-volver" data-bt-ir="inicio">← Bancos</button><section class="bt-caja bt-fin"><h2 tabindex="-1">✓ ${esc(t)}</h2><button type="button" class="btn primary" data-bt-ir="inicio">Seguir con lo siguiente</button></section>`;
const btTarea=(ir,n,t,s,go)=>n?`<button type="button" class="bt-caja bt-tarea" data-bt-ir="${ir}"><b>${n}</b><span><strong>${esc(t)}</strong><small>${esc(s)}</small></span><i>${go} →</i></button>`
 :`<div class="bt-caja bt-tarea ok"><b>✓</b><span><strong>${esc(t)}</strong><small>Hecho</small></span></div>`;

// Dónde está cada factura: por pedir, pedida, a tiempo, en una web o en un ticket.
function btMontones(){
 const r={toca:[],pedida:[],espera:[],web:[],ticket:[]};
 for(const m of btDe('fac'))r[btMonton(m)].push(m);
 return r;
}
const btMonton=m=>m.pedida?'pedida':m.clase&&m.clase!=='factura'?m.clase:m.toca?'toca':'espera';
function btInicio(){
 const r=BT.r,tot=r.data.length,hechos=btDe('hecho').length,fac=btDe('fac'),que=btDe('que'),uriel=btDe('uriel');
 const F=btMontones(),tocan=F.toca,suelto=F.web.length+F.ticket.length;
 const grupos=new Set(que.map(m=>m.igual)).size,acabado=tot&&hechos===tot&&!r.faltan.length;
 const opciones=[...new Set([r.hoy.slice(0,7),r.mes,...r.meses.map(m=>m.mes)])].sort().reverse();
 const cuantos=m=>BT.titulares?'':r.meses.find(x=>x.mes===m)?.pendientes?` · quedan ${r.meses.find(x=>x.mes===m).pendientes}`:'';
 const abiertas=r.cuentas.filter(c=>!r.cerradas.map(String).includes(String(c.id))&&r.data.some(m=>String(m.cuenta_id)===String(c.id)));
 return `<div class="bt-top"><h1>Bancos</h1><select id="btMes" aria-label="Mes">${opciones.map(m=>`<option value="${m}" ${m===r.mes?'selected':''}>${esc(btMes(m)+cuantos(m))}</option>`).join('')}</select></div>
 <section class="bt-caja bt-avance"><h2>${!tot?'Aún no hay movimientos en '+esc(btSoloMes(r.mes)):acabado?esc(btMes(r.mes).split(' ')[0])+' está terminado':hechos?'Vas por buen camino':'Vamos con '+esc(btSoloMes(r.mes))}</h2>
  ${tot?`<div class="bt-barra" role="progressbar" aria-valuemin="0" aria-valuemax="${tot}" aria-valuenow="${hechos}"><i style="width:${hechos/tot*100}%"></i></div><p class="mut">${hechos} de ${tot} movimientos hechos</p>`:''}</section>
 ${r.faltan.length?`<div class="bt-caja bt-tarea falta"><b>!</b><span><strong>${r.faltan.length===1?'Falta un extracto':`Faltan ${r.faltan.length} extractos`}</strong><ul>${r.faltan.map(f=>{const c=r.cuentas.find(c=>String(c.id)===String(f.cuenta));return `<li>${esc(btCuenta(f.cuenta))} · ${esc(c.empresa)}<small>${esc(f.huecos.map(h=>h.desde===h.hasta?'el '+btDia(h.desde):h.desde===r.mes+'-01'&&h.hasta===banFinMes(h.hasta)?'todo '+btSoloMes(r.mes):`del ${btDia(h.desde)} al ${btDia(h.hasta)}`).join(' y '))}</small></li>`;}).join('')}</ul></span><button type="button" class="btn primary" data-bt-subir="">${r.faltan.length===1?'Subirlo':'Subirlos'}</button></div>`:''}
 ${tot?`${uriel.length&&btEsDireccion()?btTarea('uriel',uriel.length,'Silvia te pregunta','No sabe qué es este dinero','Contestar'):''}
 ${btTarea('ok',btDe('ok').length,'Confirma lo que ya sabemos','Nóminas, comisiones, traspasos y facturas que cuadran','Revisar')}
 ${btTarea('que',que.length,'Dinos qué es este dinero',btPl(grupos,'pregunta','preguntas')+(grupos<que.length?': los iguales se contestan juntos':''),'Empezar')}
 ${btTarea('fac',tocan.length,tocan.length?'Pide las facturas que faltan':'Facturas por pedir',[tocan.length?'Hace más de un mes del recibo':'',F.pedida.length?btPl(F.pedida.length,'ya pedida','ya pedidas'):'',F.espera.length?btPl(F.espera.length,'todavía a tiempo','todavía a tiempo'):''].filter(Boolean).join(' · '),'Ver')}
 ${!tocan.length&&(F.pedida.length||F.espera.length)?`<button type="button" class="linkbtn bt-nota" data-bt-ir="fac">Ver las ${F.pedida.length+F.espera.length} que estamos esperando</button>`:''}
 ${btTarea('sueltos',suelto,'Tickets y compras por internet',[F.ticket.length?btPl(F.ticket.length,'ticket pequeño','tickets pequeños'):'',F.web.length?btPl(F.web.length,'cargo por internet','cargos por internet'):''].filter(Boolean).join(' · '),'Ver')}
 ${uriel.length&&!btEsDireccion()?`<div class="bt-caja bt-tarea quieta"><b>${uriel.length}</b><span><strong>Esperando a que Uriel conteste</strong><small>No tienes que hacer nada</small></span></div>`:''}`:''}
 ${acabado&&abiertas.length?(btEsDireccion()?`<button type="button" class="btn primary bt-ancho" data-bt-cerrar>Cerrar ${esc(btSoloMes(r.mes))}</button>`:'<p class="mut bt-nota">Ya está todo. Uriel puede cerrar el mes.</p>'):''}
 <h3 class="bt-h">Cuentas</h3><div class="bt-caja bt-lista">${r.cuentas.map(c=>{const x=r.data.filter(m=>String(m.cuenta_id)===String(c.id)),n=x.filter(m=>m.tarea!=='hecho').length,f=r.faltan.some(f=>String(f.cuenta)===String(c.id));
  return `<div><span><b>${esc(c.banco)} ${esc(c.ultimos4)}</b><small>${esc(c.empresa)}</small></span><span class="pill ${f?'bad':n?'warn':x.length?'ok':''}">${f?'Falta extracto':n?'Quedan '+n:x.length?'Al día':'Sin movimientos'}</span></div>`;}).join('')||'<div><span>Todavía no hay ninguna cuenta.</span></div>'}</div>
 ${r.sinAlta.length?`<details class="bt-caja bt-plegado"><summary>${btPl(r.sinAlta.length,'cuenta sin dar de alta','cuentas sin dar de alta')}</summary><p class="mut">Al subir su primer extracto, el panel te ayuda a añadirla.</p><div class="bt-botones">${r.sinAlta.map((x,i)=>`<button type="button" class="btn" data-bt-alta="${i}">${esc(x.banco)} · ${esc(x.corto)}</button>`).join('')}</div></details>`:''}
 <div class="bt-botones bt-pie"><button type="button" class="btn" data-bt-ir="mov">Buscar un movimiento</button><button type="button" class="btn" data-bt-subir="">Subir extractos</button><button type="button" class="btn" data-bt-ajustes>Ajustes y detalle por cuenta</button></div>`;
}
function btOk(){
 const filas=btFilasOk();if(!filas.length)return btFin('Todo confirmado');
 const si=filas.filter(f=>!BT.off.has(f.k)).reduce((n,f)=>n+f.ms.length,0);
 return btCab('Confirma lo que ya sabemos','Mira la lista. Quita la marca de lo que no veas claro.')+`<div class="bt-caja bt-marcas">${filas.map((f,i)=>`<div class="bt-marca"><label><input type="checkbox" id="btOk${i}" data-bt-off="${esc(f.k)}" ${BT.off.has(f.k)?'':'checked'}><span><b>${esc(f.t)}</b><small>${esc(f.s)}</small></span></label><b class="tnum">${btEuro(f.total)}</b>${f.ms.length===1||f.par?`<button type="button" class="linkbtn" data-bt-ver="${esc(f.ms[0].id)}">Abrir</button>`:'<span></span>'}</div>`).join('')}</div>
 <button type="button" class="btn primary bt-ancho" data-bt-confirmar ${si?'':'disabled'}>Están bien: confirmar ${si}</button>`;
}
function btPregunta(fuente){
 const todas=btDe(fuente),L=todas.filter(m=>!BT.salta.has(m.igual));
 if(!todas.length)return btFin(fuente==='uriel'?'Todo contestado':'Ya sabemos qué es todo');
 if(!L.length)return btFin('Has visto todas. '+btPl(todas.length,'se queda','se quedan')+' para luego');
 const m=L[0],otros=L.filter(x=>x!==m&&x.igual===m.igual),n=new Set(L.map(x=>x.igual)).size;
 // Solo se marca «contestar igual» de casa cuando el concepto dice qué es: veintisiete
 // «Transferencia realizada» pueden ser veintisiete cosas distintas.
 if(BT.igual==null)BT.igual=!!m.parece;
 const base=Number(m.importe)<0?BT_SALE:BT_ENTRA,orden=m.parece?[...base.filter(([,k])=>k===m.parece),...base.filter(([,k])=>k!==m.parece)]:base;
 const boton=([t,k],i)=>`<button type="button" class="btn ${m.parece&&!i?'primary':''}" data-bt-resp="${esc(k)}">${esc(t)}${m.parece&&!i?'<small>Es lo más probable</small>':''}</button>`;
 const p=BT.paso;
 const cuerpo=p?.cat==='Pago a proveedor'?`<form data-bt-prov class="bt-paso"><label for="btProv">¿A qué proveedor?</label><input id="btProv" list="btProvs" maxlength="150" autocomplete="off" placeholder="Empieza a escribir el nombre"><datalist id="btProvs">${BT.r.proveedores.map(x=>`<option value="${esc(x)}"></option>`).join('')}</datalist><div class="bt-botones"><button type="submit" class="btn primary">Guardar</button><button type="button" class="btn" data-bt-atras>Atrás</button></div><p class="mut">Si no lo sabes, déjalo vacío. Pasará a «Facturas que faltan».</p></form>`
  :!p?`<div class="bt-resp">${orden.slice(0,5).map(boton).join('')}<button type="button" class="btn" data-bt-resp="Otros">Otra cosa</button></div>
   <details class="bt-mas"><summary>Más respuestas</summary><div class="bt-resp">${orden.slice(5).filter(([,k])=>k!=='Otros').map(x=>boton(x,9)).join('')}</div></details>`
  :p.cat==='Otros'?`<form data-bt-nota class="bt-paso"><label for="btNota">Explica qué es</label><input id="btNota" maxlength="200" required autocomplete="off"><div class="bt-botones"><button type="submit" class="btn primary">Guardar</button><button type="button" class="btn" data-bt-atras>Atrás</button></div></form>`
  :p.varios?`<div class="bt-paso"><p><b>${esc(btNombre(p.cat))}.</b> ¿De qué locales?</p>${btRepartoHtml(p.locales)}${otros.length?'<p class="mut">Con importes se guarda solo este movimiento: los otros tendrán otras cantidades.</p>':''}<button type="button" class="bt-volver" data-bt-un-local>← Es de un solo local</button></div>`
  :`<div class="bt-paso"><p><b>${esc(btNombre(p.cat))}.</b> ¿De qué local?</p><div class="bt-resp">${p.locales.map(l=>`<button type="button" class="btn" data-bt-local="${esc(l)}">${esc(l==='repartir-nominas'?'De varios locales':nombreCortoLocal(l))}</button>`).join('')}${p.locales.filter(l=>l!=='repartir-nominas').length>1&&!p.locales.includes('repartir-nominas')?'<button type="button" class="btn" data-bt-varios>De varios locales</button>':''}</div><button type="button" class="bt-volver" data-bt-atras>← Cambiar la respuesta</button></div>`;
 return btCab('¿Qué es este dinero?',n===1?'Última pregunta':`Quedan ${n} preguntas`)+`<section class="bt-caja bt-q"><p class="mut">${Number(m.importe)>0?'Ha entrado':'Ha salido'} · ${esc(btDia(m.fecha))} · ${esc(btCuenta(m.cuenta_id))} · ${esc(m.empresa)}</p>
  <p class="bt-imp tnum">${btAbs(m.importe)}</p><p>El banco pone: <b>${esc(m.concepto)}</b></p>${m.referencia?`<p class="mut">Referencia: ${esc(m.referencia)}</p>`:''}${m.clasificacion_nota&&!m.revisado?`<p class="bt-aviso">${esc(m.clasificacion_nota)}</p>`:''}${(m.pistas||[]).map(t=>`<p class="bt-aviso">${esc(t)}</p>`).join('')}${m.pregunta?`<p class="bt-aviso">Lo pregunta ${esc(m.pregunta.autor)}</p>`:''}
  ${otros.length?`<label class="bt-igual"><input type="checkbox" id="btIgual" ${BT.igual?'checked':''}><span>Contestar lo mismo en ${otros.length===1?'el otro movimiento igual':`los otros <b>${otros.length}</b> iguales`}</span></label><details class="bt-mas"><summary>Ver ${otros.length===1?'cuál es':'cuáles son'}</summary><div class="bt-lista">${otros.map(x=>`<div><span>${esc(btDia(x.fecha))} · ${esc(x.concepto)}</span><b class="tnum">${btAbs(x.importe)}</b></div>`).join('')}</div></details>`:''}
  ${cuerpo}</section>
  <div class="bt-botones">${btEsDireccion()?'':'<button type="button" class="btn" data-bt-preguntar>No lo sé, preguntar a Uriel</button>'}<button type="button" class="btn" data-bt-saltar>Dejarlo para luego</button><button type="button" class="btn" data-bt-ver="${esc(m.id)}">Abrir el detalle</button></div>`;
}
const btPorProveedor=ms=>{const g=new Map();for(const m of ms){if(!g.has(m.proveedor))g.set(m.proveedor,[]);g.get(m.proveedor).push(m);}
 return [...g].map(([p,ms])=>({p,ms,t:ms.reduce((s,m)=>s+Number(m.importe),0)})).sort((a,b)=>a.t-b.t);};
function btAvisosFac(g){
 const cand=g.ms.filter(m=>Number(m.coincidencias)>0).length,rep=g.ms.find(m=>m.repetido),faltan=g.ms.filter(m=>m.falta),sueltas=Math.max(0,...g.ms.filter(m=>!m.falta).map(m=>m.sueltas||0)),r=[];
 if(rep)r.push(`Se ha cobrado <b>${rep.repetido} veces</b> el ${esc(btDia(rep.fecha))} el mismo importe (${btAbs(rep.importe)}). Pregunta si son facturas distintas o un cobro repetido.`);
 if(cand)r.push(`Hay ${btPl(cand,'recibo que cuadra','recibos que cuadran')} con una factura del panel: ábrelo antes de pedirla.`);
 for(const m of faltan)r.push(`Recibo del ${esc(btDia(m.fecha))}: tenemos ${btPl(m.falta.facturas,'factura','facturas')} de ese vencimiento. Faltan <b>${btAbs(m.falta.falta)}</b>.`);
 if(sueltas&&!cand)r.push(`Tenemos ${btPl(sueltas,'factura suya','facturas suyas')} sin enlazar: ${sueltas===1?'mírala':'míralas'} antes de pedir.`);
 return r.map(t=>`<p class="bt-aviso">${t}</p>`).join('');
}
function btTarjetaFac(g,modo){
 const k=modo+'|'+g.p,suelto=modo==='ticket'||modo==='web';
 return `<section class="bt-caja bt-prov"><div class="bt-prov-c"><span><b>${esc(g.p)}</b><small>${suelto?btPl(g.ms.length,'compra','compras'):btPl(g.ms.length,'recibo sin factura','recibos sin factura')}</small></span><b class="tnum">${btAbs(g.t)}</b></div>
  ${suelto?'':btAvisosFac(g)}
  <details class="bt-mas" data-bt-det="${esc(k)}" ${BT.abierto===k?'open':''}><summary>${suelto?'Ver las compras':'Ver los recibos'}</summary><div class="bt-lista">${g.ms.map(m=>`<div><span>${esc(btDia(m.fecha))} · ${esc(btCuenta(m.cuenta_id))}<small>${esc(m.concepto)}</small></span><b class="tnum">${btAbs(m.importe)}</b><button type="button" class="btn sm" data-bt-ver="${esc(m.id)}">${Number(m.coincidencias)>0?'Ver factura':modo==='ticket'?'Buscar ticket':'Buscar factura'}</button></div>`).join('')}</div></details>
  <div class="bt-botones">${modo==='toca'?`<button type="button" class="btn" data-bt-copiar="${esc(g.p)}">Copiar texto para el correo</button><button type="button" class="btn" data-bt-pedida="${esc(g.p)}">Ya las he pedido</button>`:''}<button type="button" class="linkbtn" data-bt-sin="${esc(k)}">${modo==='ticket'?'No hay ticket':'No habrá factura'}</button></div></section>`;
}
const btTrozo=(ms,modo,t,s,abierto)=>ms.length?`<details class="bt-tramo" ${abierto?'open':''}><summary><b>${esc(t)}</b> <span class="pill ${modo==='toca'?'warn':''}">${ms.length}</span></summary><p class="mut">${esc(s)}</p>${btPorProveedor(ms).map(g=>btTarjetaFac(g,modo)).join('')}</details>`:'';
function btFac(){
 const {toca,pedida,espera}=btMontones();if(!toca.length&&!pedida.length&&!espera.length)return btFin('No falta ninguna factura');
 return btCab('Facturas que faltan','Todo pago a un proveedor necesita su factura.')+btTrozo(toca,'toca','Toca pedirlas','Hace más de un mes del recibo y la factura no ha llegado.',true)+btTrozo(pedida,'pedida','Ya pedidas','Cuando lleguen al panel, se enlazan desde aquí o solas.',!toca.length)+btTrozo(espera,'espera','Todavía a tiempo','Hace menos de un mes. Lo normal es que lleguen solas.',!toca.length&&!pedida.length);
}
function btSueltos(){
 const {web,ticket}=btMontones();if(!web.length&&!ticket.length)return btFin('No queda ningún ticket');
 return btCab('Tickets y compras por internet','Estas facturas no se piden por correo.')+btTrozo(ticket,'ticket','Tickets pequeños','Busca el ticket en el local y súbelo a Compras.',!!ticket.length)+btTrozo(web,'web','Compras por internet','La factura se descarga de la web de cada empresa.',!ticket.length);
}
const btGrupoFac=k=>{const [modo,...p]=k.split('|'),q=p.join('|');return btDe('fac').filter(m=>m.proveedor===q&&btMonton(m)===modo);};
function btTextoCorreo(ms){
 const por=new Map();for(const m of [...ms].sort((a,b)=>a.fecha.localeCompare(b.fecha))){if(!por.has(m.empresa))por.set(m.empresa,[]);por.get(m.empresa).push(m);}
 return `Hola:\n\nNos faltan las facturas de estos recibos:\n\n${[...por].map(([e,l])=>`A nombre de ${e}\n${l.map(m=>`- Recibo del ${m.fecha.slice(8,10)}-${m.fecha.slice(5,7)}-${m.fecha.slice(0,4)}: ${btAbs(m.importe)}${m.falta?` (del recibo nos faltan ${btAbs(m.falta.falta)})`:''}${m.repetido?` (nos lo habéis cobrado ${m.repetido} veces ese día; ¿son facturas distintas?)`:''}`).join('\n')}`).join('\n\n')}\n\n¿Nos las podéis enviar, por favor?\n\nGracias.`;
}
function btMov(){return btCab('Buscar un movimiento','Por nombre o importe, en '+btSoloMes(BT.r.mes)+'.')+`<input class="bt-busca" id="btQ" type="search" placeholder="Ejemplo: Factor Energía o 6300" value="${esc(BT.q)}">
 <div class="bt-botones">${[['todo','Todos'],['pen','Pendientes'],['hec','Hechos']].map(([k,t])=>`<button type="button" class="btn ${BT.filtro===k?'primary':''}" data-bt-filtro="${k}">${t}</button>`).join('')}</div><div class="bt-caja bt-lista" id="btLista"></div>`;}
function btListar(){
 const caja=document.getElementById('btLista');if(!caja)return;
 const num=BT.q.replace(/[.\s€]/g,'').replace(',','.'),imp=/^\d+(\.\d*)?$/.test(num)?num:'';
 const L=BT.r.data.filter(m=>(BT.filtro==='todo'||(m.tarea==='hecho')===(BT.filtro==='hec'))&&(!BT.q||banCoincideBusqueda(m,BT.q)||m.proveedor&&banTextoBusqueda(m.proveedor).includes(banTextoBusqueda(BT.q))||imp&&(Math.abs(m.importe)/100).toFixed(2).startsWith(imp)));
 const que={ok:'Por confirmar',que:'Por contestar',fac:'Falta factura',uriel:'Preguntado a Uriel'};
 caja.innerHTML=L.slice(0,150).map(m=>`<div><span><b>${esc(m.concepto_visible||m.concepto)}</b><small>${esc(btDia(m.fecha))} · ${esc(btCuenta(m.cuenta_id))} · <span class="${m.tarea==='hecho'?'bt-si':'bt-no'}">${esc(que[m.tarea]||(m.factura_id||m.resumen_id?'Con su factura':m.traspaso_con?'Traspaso':btNombre(m.categoria)))}</span></small></span><b class="tnum">${btEuro(m.importe)}</b><button type="button" class="btn sm" data-bt-ver="${esc(m.id)}">Ver</button></div>`).join('')+(L.length>150?`<div><span class="mut">Y ${L.length-150} más. Escribe algo para acotar.</span></div>`:'')||'<div><span class="mut">No hay ninguno con eso.</span></div>';
}
function btPintar(arriba){
 const view=document.getElementById('view');if(!view||!BT.r)return;
 const marco=view.closest('.content')||view,alto=marco.scrollTop;
 view.innerHTML=`<div class="bt" id="btRaiz">${BT.vista==='inicio'?btInicio():BT.vista==='ok'?btOk():BT.vista==='fac'?btFac():BT.vista==='sueltos'?btSueltos():BT.vista==='mov'?btMov():btPregunta(BT.vista)}</div>`;
 if(BT.vista==='mov')btListar();
 const rep=view.querySelector('[data-bt-reparto]');if(rep)btRepartoActivar(rep,Math.abs(btPreguntaActual().m.importe),locales=>btResponder({locales}));
 const raiz=document.getElementById('btRaiz');
 raiz.onclick=btClic;raiz.onchange=btCambio;raiz.oninput=e=>{if(e.target.id==='btQ'){BT.q=e.target.value;btListar();}};
 raiz.onsubmit=e=>{e.preventDefault();if(e.target.matches('[data-bt-prov]'))btResponder({proveedor:raiz.querySelector('#btProv').value.trim()});if(e.target.matches('[data-bt-nota]'))btResponder({nota:raiz.querySelector('#btNota').value.trim()});};
 if(arriba){marco.scrollTo({top:0,behavior:'instant'});raiz.querySelector('h2[tabindex]')?.focus({preventScroll:true});}else marco.scrollTo({top:alto,behavior:'instant'});
}
// ── Guardar y deshacer ────────────────────────────────────────────────────────────────
function btDeshacerAviso(texto){
 document.getElementById('btDeshacer')?.remove();
 const a=document.createElement('div');a.id='btDeshacer';a.setAttribute('role','status');a.innerHTML=`<span>${esc(texto)}</span><button type="button">Deshacer</button>`;
 document.body.append(a);
 const {lote,antes}=BT.lote,quitar=setTimeout(()=>a.remove(),12000);
 a.querySelector('button').onclick=async e=>{
  clearTimeout(quitar);e.target.disabled=true;
  try{await apiSend('POST','/api/bancos/tareas/deshacer',{lote});for(const [m,t,p] of antes){m.tarea=t;m.pedida=p;}BT.sucio=true;toast('Deshecho');}
  catch(err){toast(err.message);BT.sucio=true;}
  a.remove();if(CURRENT==='bancos'&&BANCO.vista==='tareas'){if(BT.vista==='inicio')btCargar();else btPintar();}
 };
}
async function btGuardar(ms,accion,texto,despues='hecho'){
 const raiz=document.getElementById('btRaiz');if(!ms.length||raiz.classList.contains('ocupado'))return false;
 raiz.classList.add('ocupado');raiz.setAttribute('aria-busy','true');
 // Una pareja enlazada se guarda una vez y cierra los dos movimientos.
 const vistos=new Set(),acciones=ms.map(m=>({id:m.id,...accion(m)})).filter(a=>{if(a.tipo!=='pareja')return true;const k=Math.min(a.id,a.opuesto);if(vistos.has(k))return false;vistos.add(k);return true;});
 let guardados=0;const fallos=[],antes=ms.map(m=>[m,m.tarea,m.pedida]);let r;
 try{
  r=await apiSend('POST','/api/bancos/tareas/guardar',{acciones});
  guardados=r.guardados;fallos.push(...r.fallos);
 }catch(e){raiz.classList.remove('ocupado');raiz.removeAttribute('aria-busy');toast(e.message);return false;}
 const mal=new Set(fallos.flatMap(f=>[String(f.id),String(acciones.find(a=>String(a.id)===String(f.id))?.opuesto||'')]));
 for(const m of ms)if(!mal.has(String(m.id))){if(despues==='pedida')m.pedida=true;else m.tarea=despues;}
 BT.sucio=true;BT.lote={lote:r.lote,antes:antes.filter(([m])=>!mal.has(String(m.id)))};
 btDeshacerAviso(`${texto} · ${btPl(guardados,'movimiento','movimientos')}`);
 if(fallos.length)modal('No se han podido guardar todos',`<p>${btPl(guardados,'guardado','guardados')} y ${btPl(fallos.length,'pendiente','pendientes')}:</p><ul>${fallos.slice(0,12).map(f=>{const m=ms.find(m=>String(m.id)===String(f.id));return `<li>${esc(m?.concepto||'')} · ${m?btEuro(m.importe):''}: ${esc(f.error)}</li>`;}).join('')}</ul><button class="btn primary" data-close>Entendido</button>`);
 return true;
}
const btLocales=empresa=>{const c=BANCO.config.empresasPorLocal||[],s=new Set(c.filter(x=>x.empresa===empresa).map(x=>x.local_contable||x.local));return banLocales.filter(l=>s.has(l));};
function btPreguntaActual(){
 const L=btDe(BT.vista).filter(m=>!BT.salta.has(m.igual)),m=L[0];
 return {m,ms:BT.igual?L.filter(x=>x.igual===m.igual):[m]};
}
async function btResponder(extra={}){
 const {m,ms:todos}=btPreguntaActual(),cat=BT.paso.cat,cl=BANCO.config.clasificacion;
 // Un reparto con importes es de ESTE ingreso: los demás tendrán otras cantidades.
 const ms=extra.locales?.some(l=>l.importe!=null)?[m]:todos;
 if(cat==='Otros'&&!extra.nota)return;
 const ok=await btGuardar(ms,x=>({tipo:'clasificar',categoria:cat,local:extra.local||null,...(extra.locales?{locales:extra.locales}:{}),nota:extra.nota||null,proveedor:extra.proveedor||null,
  periodo:cl.conPeriodo.includes(cat)?x.sugerencia?.periodo||x.nomina_propuesta?.periodo||x.fecha.slice(0,7):null,modelo:cat==='Impuestos y tributos AEAT'?x.sugerencia?.modelo||'Pendiente':null,recordar:true}),
  btNombre(cat),'hecho');
 if(!ok){btPintar();return;}
 BT.paso=null;BT.igual=null;btPintar(true);
}
async function btClic(e){
 const b=e.target.closest('button');if(!b||b.disabled)return;const d=b.dataset;
 if('btIr' in d)return btIr(d.btIr);
 if('btVer' in d){const m=BT.r.data.find(m=>String(m.id)===d.btVer);return m&&btAbrir(m);}
 if('btSubir' in d)return btSubir(BT.r.cuentas.find(c=>String(c.id)===d.btSubir));
 if('btAlta' in d){const x=BT.r.sinAlta[Number(d.btAlta)];return banCrearCuenta(true,x);}
 if('btAjustes' in d){BANCO.vista='detalle';BANCO.pestana='extractos';return loadBancos();}
 if('btFiltro' in d){BT.filtro=d.btFiltro;return btPintar();}
 if('btConfirmar' in d){const ms=btFilasOk().filter(f=>!BT.off.has(f.k)).flatMap(f=>f.ms);if(await btGuardar(ms,m=>m.accion,'Confirmado'))btPintar(true);return;}
 if('btAtras' in d){BT.paso=null;return btPintar();}
 if('btSaltar' in d){BT.salta.add(btPreguntaActual().m.igual);BT.paso=null;BT.igual=null;return btPintar(true);}
 if('btPreguntar' in d){const {ms}=btPreguntaActual();if(await btGuardar(ms,()=>({tipo:'preguntar'}),'Preguntado a Uriel','uriel')){BT.paso=null;BT.igual=null;btPintar(true);}return;}
 if('btResp' in d){
  const cat=d.btResp,{m}=btPreguntaActual();BT.paso={cat};
  if(cat==='Pago a proveedor'){btPintar();document.getElementById('btProv').focus();return;}
  if(cat==='Otros'){btPintar();document.getElementById('btNota').focus();return;}
  if(!BANCO.config.clasificacion.conLocal.includes(cat))return btResponder();
  const locales=btLocales(m.empresa);
  if(['Sueldos y nóminas','Seguridad Social'].includes(cat))locales.push('repartir-nominas');
  if(locales.length===1)return btResponder({local:locales[0]});
  BT.paso.locales=locales.length?locales:banLocales;return btPintar();
 }
 if('btLocal' in d)return btResponder({local:d.btLocal});
 if('btVarios' in d){BT.paso.varios=true;return btPintar();}
 if('btUnLocal' in d){BT.paso.varios=false;return btPintar();}
 if('btCopiar' in d){
  const texto=btTextoCorreo(btGrupoFac('toca|'+d.btCopiar));
  try{await navigator.clipboard.writeText(texto);toast('Copiado. Pégalo en el correo.');}
  catch{modal('Texto para el correo',`<textarea readonly rows="12" style="width:100%">${esc(texto)}</textarea>`);}
  return;
 }
 if('btPedida' in d){if(await btGuardar(btGrupoFac('toca|'+d.btPedida),m=>({tipo:'pedida',proveedor:m.proveedor}),'Pedidas a '+d.btPedida,'pedida'))btPintar();return;}
 if('btSin' in d)return btSinFactura(btGrupoFac(d.btSin),d.btSin.startsWith('ticket|'));
 if('btCerrar' in d){
  if(!await confirmModal(`¿Cerrar ${btSoloMes(BT.r.mes)} en todas las cuentas?`))return;
  try{for(const c of BT.r.cuentas)if(BT.r.data.some(m=>String(m.cuenta_id)===String(c.id))&&!BT.r.cerradas.map(String).includes(String(c.id)))await apiSend('POST','/api/bancos/cierre-conciliacion',{cuenta:c.id,mes:BT.r.mes});toast('Mes cerrado');}
  catch(err){toast(err.message);}
  return btCargar();
 }
}
function btCambio(e){
 const t=e.target;
 if(t.id==='btMes'){BT.mes=t.value;document.getElementById('btRaiz').classList.add('ocupado');btCargar();}
 if(t.id==='btIgual')BT.igual=t.checked;
 if('btOff' in t.dataset){t.checked?BT.off.delete(t.dataset.btOff):BT.off.add(t.dataset.btOff);const id=t.id;btPintar();document.getElementById(id)?.focus();}
}
// Todo lleva factura. Cerrar un recibo sin ella pide elegir cuáles y decir por qué.
function btSinFactura(ms,ticket=false){
 if(!ms.length)return;
 const ov=modal('Cerrar sin factura',`<p>${ticket?'Quita la marca de los que todavía puedan aparecer.':'Todo pago debería llevar factura. Hazlo solo si sabes seguro que no va a llegar.'}</p>
  <form class="ban-form"><div class="bt-lista bt-caja">${ms.map(m=>`<label><input type="checkbox" name="id" value="${esc(m.id)}" ${ms.length===1||ticket?'checked':''}><span>${esc(btDia(m.fecha))} · ${esc(m.proveedor)}</span><b class="tnum">${btAbs(m.importe)}</b></label>`).join('')}</div>
  <label>Por qué no habrá factura<select name="motivo" required><option value="">Elige un motivo</option>${ticket?'<option>Compra pequeña: se ha perdido el ticket</option>':''}<option>El proveedor no la hace</option><option>Se ha perdido y no la pueden repetir</option><option>No es una compra del negocio</option><option value="otro">Otro motivo</option></select></label>
  <label hidden>Explícalo<input name="texto" maxlength="150"></label><p role="alert"></p><button type="submit" class="btn primary">Confirmo: cerrar sin factura</button></form>`);
 const f=ov.querySelector('form'),texto=f.elements.texto;
 f.elements.motivo.onchange=()=>{const o=f.elements.motivo.value==='otro';texto.closest('label').hidden=!o;texto.required=o;};
 f.onsubmit=async e=>{
  e.preventDefault();
  const ids=new Set(new FormData(f).getAll('id')),motivo=f.elements.motivo.value==='otro'?texto.value.trim():f.elements.motivo.value;
  if(!ids.size){f.querySelector('[role=alert]').textContent='Marca qué recibos quieres cerrar.';return;}
  ov.remove();
  if(await btGuardar(ms.filter(m=>ids.has(String(m.id))),()=>({tipo:'sin_factura',motivo}),'Cerrado sin factura'))btPintar();
 };
}

// ── Un movimiento de varios locales ───────────────────────────────────────────────────
// Se marcan los locales y se escribe cuánto es de cada uno; el que se deja vacío se lleva el
// resto. Si no se sabe, se guardan los locales sin repartir: aquí no se inventa ninguna cifra.
function btRepartoHtml(locales,previo=[]){
 const de=l=>previo.find(p=>p.local===l);
 return `<form data-bt-reparto class="bt-reparto"><div class="bt-lista bt-caja">${locales.map(l=>`<label><input type="checkbox" name="local" value="${esc(l)}" ${de(l)?'checked':''}><span>${esc(nombreCortoLocal(l))}</span><input type="text" inputmode="decimal" autocomplete="off" aria-label="Importe de ${esc(nombreCortoLocal(l))}" data-imp value="${de(l)?.importe?esc((Math.abs(de(l).importe)/100).toFixed(2).replace('.',',')):''}" ${de(l)?'':'hidden'}></label>`).join('')}</div>
  <p class="mut" data-resto aria-live="polite"></p><p role="alert"></p><div class="bt-botones"><button type="submit" class="btn primary">Guardar</button><button type="button" class="btn" data-sin-importes>No sé cuánto es de cada uno</button></div></form>`;
}
function btCentimos(t){
 let s=String(t).replace(/[€\s]/g,'');if(!s)return null;
 s=s.includes(',')?s.replace(/\./g,'').replace(',','.'):/^\d+\.\d{1,2}$/.test(s)?s:s.replace(/\./g,'');
 return /^\d+(\.\d{1,2})?$/.test(s)?Math.round(Number(s)*100):NaN;
}
function btRepartoActivar(f,total,guardar){
 const filas=[...f.querySelectorAll('label')].map(l=>({c:l.querySelector('[name=local]'),i:l.querySelector('[data-imp]')})),alerta=f.querySelector('[role=alert]');
 function leer(){
  const si=filas.filter(x=>x.c.checked).map(x=>({x,local:x.c.value,importe:btCentimos(x.i.value)})),vacios=si.filter(p=>p.importe===null);
  const resto=total-si.reduce((s,p)=>s+(p.importe||0),0);
  // El único que queda vacío se lleva lo que falta.
  if(si.length>1&&vacios.length===1&&resto>0&&!si.some(p=>Number.isNaN(p.importe)))vacios[0].auto=resto;
  return {si,vacios,resto};
 }
 function pintar(){
  for(const x of filas){x.i.hidden=!x.c.checked;x.i.placeholder='0,00';}
  const {si,vacios,resto}=leer(),r=f.querySelector('[data-resto]');alerta.textContent='';
  if(vacios[0]?.auto)vacios[0].x.i.placeholder=(vacios[0].auto/100).toFixed(2).replace('.',',');
  r.textContent=si.length<2?'Marca dos locales o más.':si.some(p=>Number.isNaN(p.importe))?'Hay un importe que no se entiende.':vacios[0]?.auto?`El resto, ${btEuro(vacios[0].auto)}, es de ${nombreCortoLocal(vacios[0].local)}.`:resto>0?`Faltan ${btEuro(resto)} por repartir.`:resto<0?`Te pasas ${btEuro(-resto)}.`:'Cuadra con el total.';
 }
 f.addEventListener('input',e=>{e.stopPropagation();pintar();});
 f.addEventListener('change',e=>{e.stopPropagation();pintar();if(e.target.name==='local'&&e.target.checked)e.target.closest('label').querySelector('[data-imp]').focus();});
 f.addEventListener('submit',e=>{
  e.preventDefault();e.stopPropagation();const {si}=leer(),partes=si.map(p=>({local:p.local,importe:p.auto??p.importe}));
  if(partes.length<2){alerta.textContent='Marca dos locales o más.';return;}
  if(partes.some(p=>!p.importe||p.importe<0)||partes.reduce((s,p)=>s+p.importe,0)!==total){alerta.textContent='Los importes tienen que sumar '+btEuro(total)+'.';return;}
  guardar(partes);
 });
 f.querySelector('[data-sin-importes]').onclick=()=>{const {si}=leer();if(si.length<2){alerta.textContent='Marca dos locales o más.';return;}guardar(si.map(p=>({local:p.local})));};
 pintar();
}
