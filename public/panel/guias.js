const normal = texto => String(texto||'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
const slug = txt => normal(txt).trim().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,56).replace(/-$/,'');
const hrefGuia = ruta => '#guias'+(ruta?'/'+ruta:'');
function enlaceSeguro(valor) {
  if(/^#[a-z0-9/-]+(?:\?[^\s<>"']+)?$/i.test(valor) || /^mailto:[a-z0-9._%+-]+@[a-z0-9.-]+$/i.test(valor))return valor;
  try {
    const url=new URL(valor);
    if(url.protocol==='https:'&&!url.username&&!url.password)return url.href;
  }catch{ /* Un enlace inválido se muestra como texto. */ }
  return null;
}
export function textoGuia(texto,esc,puedeAbrir=()=>true) {
  const formato=s=>esc(s).replace(/\*\*([^*]+)\*\*|__([^_]+)__|\x60([^\x60]+)\x60/g,(_,f,u,c)=>
    c?'<code>'+c+'</code>':'<strong>'+(f||u)+'</strong>');
  const enLinea=s=>{
    let salida='',desde=0;
    for(const m of s.matchAll(/\[([^\]]+)\]\(([^\s)]+)\)/g)){
      const href=enlaceSeguro(m[2]);
      salida+=formato(s.slice(desde,m.index))+(href&&puedeAbrir(href)?'<a href="'+esc(href)+'">'+formato(m[1])+'</a>':formato(m[1]));
      desde=m.index+m[0].length;
    }
    return salida+formato(s.slice(desde));
  };
  const bloques=[];
  let lista=null;
  const cerrar=()=>{if(lista)bloques.push('</'+lista+'>');lista=null;};
  const filas=s=>s.trim().replace(/^\||\|$/g,'').split(/(?<!\\)\|/).map(x=>x.trim().replace(/\\\|/g,'|'));
  const lineas=String(texto||'').replace(/\r/g,'').split('\n');
  for(let i=0;i<lineas.length;i++){
    const s=lineas[i].trim(), item=s.match(/^(\d+[.)]|[-*+])\s+(.*)$/);
    if(s.includes('|')&&lineas[i+1]?.includes('|')&&filas(lineas[i+1]).every(x=>/^:?-{3,}:?$/.test(x))){
      cerrar();
      const titulos=filas(s), cuerpo=[];
      i++;
      while(lineas[i+1]?.trim().includes('|'))cuerpo.push(filas(lineas[++i]));
      bloques.push('<div class="guia-tabla" tabindex="0" role="region" aria-label="Tabla de la guía"><table><thead><tr>'+
        titulos.map(x=>'<th scope="col">'+enLinea(x)+'</th>').join('')+'</tr></thead><tbody>'+
        cuerpo.map(f=>'<tr>'+titulos.map((_,n)=>'<td>'+enLinea(f[n]||'')+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>');
      continue;
    }
    if(item){
      const tipo=/^\d/.test(item[1])?'ol':'ul';
      if(lista!==tipo){cerrar();lista=tipo;bloques.push('<'+tipo+(tipo==='ol'?' start="'+parseInt(item[1],10)+'"':'')+'>');}
      bloques.push('<li>'+enLinea(item[2])+'</li>');continue;
    }
    cerrar();
    if(!s)continue;
    const aviso=s.match(/^(?:>\s*)?(?:\*\*)?(NOTA|EJEMPLO|RESULTADO|Cuidado|No tocar nunca)(?:\*\*)?\s*:\s*(?:\*\*)?\s*(.*)$/i);
    if(aviso){bloques.push('<aside class="guia-aviso"><strong>'+esc(aviso[1])+'</strong><p>'+enLinea(aviso[2])+'</p></aside>');continue;}
    const titulo=s.match(/^#{1,6}\s+(.+)$/);
    if(titulo||/^[^.|]+:$/.test(s)){bloques.push('<h3>'+enLinea(titulo?.[1]||s)+'</h3>');continue;}
    bloques.push('<p>'+enLinea(s.replace(/^>\s*/,''))+'</p>');
  }
  cerrar();
  return bloques.join('');
}

const contexto = {
  dashboard:'operacion/dashboard',reservas:'operacion/reservas',comunicados:'operacion/comunicados',
  rrhh:'rrhh/equipo','rrhh/pulso':'rrhh/pulso','rrhh/preguntas':'rrhh/preguntas','rrhh/documentos':'rrhh/documentos',
  horarios:'rrhh/horarios',fichajes:'rrhh/fichajes',contratacion:'rrhh/contratacion',nominas:'rrhh/nominas',
  facturas:'contabilidad/compras','facturas/albaranes':'contabilidad/compras-albaranes',
  'facturas/pagos':'contabilidad/compras-pagos','facturas/conciliar':'contabilidad/compras-conciliaciones',
  'facturas/seguimiento':'contabilidad/compras-seguimiento','facturas/fiscal':'contabilidad/compras-fiscal',
  bancos:'contabilidad/bancos',proveedores:'contabilidad/proveedores',productos:'contabilidad/productos',
  inventarios:'contabilidad/inventarios',analitica:'contabilidad/analitica',subirfactura:'contabilidad/subir-factura','contabilidad-hoy':'contabilidad/que-hago-hoy',
  clientes:'marketing/clientes-filtros',campanas:'marketing/campanas-crear','campanas/envios':'marketing/campanas-programar',
  'campanas/auto':'marketing/automatizaciones','campanas/formularios':'marketing/formularios',
  promos:'marketing/cupones','promos/captacion':'marketing/captacion-crear','promos/fidelizacion':'marketing/promociones-caja',
  'promos/canjes':'marketing/cupones-canjes','promos/emitir':'marketing/cupones-canjes','promos/qr':'marketing/cupones-canjes',
  fidelizacion:'marketing/puntos','fidelizacion/reglas':'marketing/puntos-reglas',
  'fidelizacion/revisiones':'marketing/puntos-reglas','fidelizacion/tarjeta':'marketing/puntos-reglas',
  reviews:'marketing/resenas',web:'marketing/web',tienda:'marketing/tienda-catalogo',
  mantenimiento:'mantenimiento/incidencias',conversaciones:'atencion/conversaciones',sara:'atencion/sara',
  whatsapp:'atencion/whatsapp',agora:'sistema/agora',usuarios:'sistema/usuarios'
};
export const rutaGuiaDePantalla=(vista,sub)=>contexto[vista+'/'+sub]||contexto[vista];

export function agruparPendientes(filas) {
  const grupos=new Map();
  for(const f of filas){
    if(f.cantidad===0)continue;
    if(!grupos.has(f.departamento))grupos.set(f.departamento,new Map());
    const grupo=grupos.get(f.departamento),cuenta=f.cuenta||f.modulo;
    if(!grupo.has(cuenta))grupo.set(cuenta,[]);
    grupo.get(cuenta).push(f);
  }
  return grupos;
}
function total(filas){
  const suma=filas.reduce((n,f)=>n+(f.cantidad||0),0);
  return (suma?String(suma)+(filas.some(f=>f.aproximada)?'+':''):'0')+
    (filas.some(f=>f.cantidad==null)?' · datos sin consultar':'');
}
function mostrarPendientes(el,filas,esc) {
  const grupos=agruparPendientes(filas);
  const detalle=[...grupos].map(([departamento,cuentas])=>'<details class="guia-pendiente"><summary>'+
    esc(departamento)+'</summary>'+
    [...cuentas].map(([cuenta,casos])=>'<details><summary>'+esc(cuenta)+' <strong>'+esc(total(casos))+'</strong></summary><ul>'+
      casos.map(f=>'<li><a href="'+esc(f.href)+'">'+esc(f.texto)+'</a></li>').join('')+'</ul></details>').join('')+'</details>').join('')||
    '<p class="mut">Sin pendientes en los módulos disponibles.</p>';
  const hoy=filas.filter(f=>Number.isInteger(f.prioridad)&&f.cantidad>0)
    .sort((a,b)=>a.prioridad-b.prioridad).slice(0,3);
  el.innerHTML=(hoy.length?`<h3>Hoy</h3><div class="toolbar">${hoy.map(f=>`<a class="btn sm" href="${esc(f.href)}">${esc(f.texto)}</a>`).join('')}</div>`:'')
    +`<details><summary>Ordenar el pasado (sin prisa)</summary>${detalle}</details>`;

}

const capturasContabilidad={
 compras:[
  ['revisar-quien','1. Quién · Proveedor y NIF'],
  ['revisar-documento','2. Qué y cuándo · Tipo, número y fecha'],
  ['revisar-local','3. Para qué local · Establecimiento'],
  ['revisar-importes','4. Importes · Base, IVA, total y documentos vinculados'],
 ],
 'compras-conciliaciones':[
  ['facturas-albaranes','Facturas y sus albaranes · Vista previa del histórico'],
  ['albaranes-factura','Albaranes de esta factura · Guardar vínculos'],
  ['tickets-factura','Tickets de esta factura · Guardar vínculos de tickets'],
 ],
 'facturas-agrupan-albaranes':[['albaranes-factura','Albaranes de esta factura · Guardar vínculos']],
 bancos:[['bancos-estado','Estado de todas las cuentas'],['bancos-grupos','Grupos de Bancos · Revisar']],
 proveedores:[['proveedor-documentos','Cómo llegan los documentos']],
 'reglas-local':[['reglas-local','Reglas de local · Guardar reglas']],
};
function figurasContabilidad(capitulo,esc) {
 const capturas=capturasContabilidad[capitulo];
 if(!capturas?.length)return '';
 return '<h3>Así se ve en el panel</h3><p class="mut">Capturas con datos de ejemplo.</p><div class="guia-capturas">'+capturas.map(([id,texto])=>
  '<figure><img loading="lazy" src="/panel/guias-contabilidad/'+id+'.png" alt="'+esc(texto)+'"><figcaption>'+esc(texto)+'</figcaption></figure>'
 ).join('')+'</div>';
}

export async function mostrarGuias({root,api,send,esc,token,pendientes,ruta='',contextual=false,cerrar=()=>{}}) {
  const j=await api('/api/guias/departamentos');
  if(!root.isConnected)return;
  const [id,capId]=ruta.split('/'), guia=j.data.find(g=>g.id===id);
  const c=guia?.capitulos.find(c=>c.id===capId);
  const todas=j.data.flatMap(d=>d.capitulos.map(c=>({...c,departamento:d.titulo})));
  const rutasVisibles=new Set(j.data.flatMap(d=>[hrefGuia(d.id),...d.capitulos.map(c=>hrefGuia(c.ruta))]));
  const permitirLink=h=>!h.startsWith('#guias/')||rutasVisibles.has(h);
  const enlace=(ruta,texto)=>'<a href="'+esc(hrefGuia(ruta))+'">'+esc(texto)+'</a>';
  const salida=root;
  if((id&&!guia)||(capId&&!c)){
    root.innerHTML='<div class="card"><h2>Capítulo no disponible</h2><p>Comprueba el enlace y los permisos de esta cuenta.</p><a href="#guias">Volver a Guías</a></div>';
    return;
  }
  const portada=!guia;
  const capitulo=c||guia?.capitulos[0];
  const entrada=capitulo?.pantalla||guia?.capitulos.find(x=>x.pantalla)?.pantalla||'guias';
  const anterior=c&&guia.capitulos[guia.capitulos.indexOf(c)-1], siguiente=c&&guia.capitulos[guia.capitulos.indexOf(c)+1];
  root.classList.add('guia-pagina');
  root.innerHTML='<header class="ph guia-cabecera"><div><p>'+enlace('','Guías')+(guia?' / '+enlace(guia.id,guia.titulo):'')+
    '</p><h1>'+esc(c?.titulo||guia?.titulo||'Guías del panel')+'</h1></div><div class="toolbar">'+
    (j.chatDisponible?'<button type="button" class="btn primary" data-guia-chat-abrir aria-expanded="false">Preguntar a la IA</button>':'')+
    (j.descarga&&id==='marketing'?'<button type="button" class="btn" data-guia-pdf>Descargar PDF · 3 de noviembre</button>':'')+
    (j.editable&&!contextual?'<button type="button" class="btn" data-guia-nuevo>'+(guia?'Nuevo capítulo':'Nueva guía')+'</button>':'')+
    '</div></header>'+
    (portada?'<section class="guia-lista" aria-label="Departamentos">'+j.data.map(g=>
      '<a class="card guia-tarjeta" href="'+hrefGuia(g.id)+'"><strong>'+esc(g.titulo)+'</strong><span class="mut">'+g.capitulos.length+' capítulos</span></a>').join('')+
      '</section><section class="card guia-pendientes"><h2>Qué queda por hacer ahora</h2><div data-guia-pendientes>Cargando pendientes…</div></section>':'')+
    '<div class="'+(guia?'guia-lectura':'guia-busqueda')+'"><nav class="guia-indice" aria-label="'+(guia?'Capítulos de la guía':'Buscar en las guías')+'">'+
    '<label class="field">'+(guia?'Buscar en '+esc(guia.titulo):'Buscar en todas las guías')+'<input type="search" data-guia-buscar></label><div data-guia-indice></div></nav>'+
    (guia?'<article class="card guia-contenido"><div data-guia-cuerpo></div><nav class="guia-pasos" aria-label="Capítulo anterior o siguiente">'+
      (anterior?enlace(anterior.ruta,'← '+anterior.titulo):'<span></span>')+(siguiente?enlace(siguiente.ruta,siguiente.titulo+' →'):'')+'</nav></article>':'')+'</div>';
  if(j.chatDisponible)conectarChatGuias(root,send,esc,capitulo?.ruta||'',rutasVisibles);
  if(contextual)root.addEventListener('click',e=>{if(e.target.closest('a[href^="#"]'))cerrar();});
  const buscador=root.querySelector('[data-guia-buscar]'), indice=root.querySelector('[data-guia-indice]');
  const pintarIndice=()=>{
    const q=normal(buscador.value.trim()), candidatas=guia?guia.capitulos:todas;
    const filas=candidatas.filter(x=>normal(x.titulo+' '+x.texto).includes(q));
    indice.innerHTML=!guia&&!q?'':filas.length?'<ul>'+filas.map(x=>'<li><a '+(x.ruta===c?.ruta?'aria-current="page" ':'')+'href="'+
      hrefGuia(x.ruta)+'">'+esc(x.departamento?x.departamento+' · '+x.titulo:x.titulo)+'</a></li>').join('')+'</ul>':'<p class="mut">No se han encontrado capítulos.</p>';
  };
  buscador.oninput=pintarIndice;
  pintarIndice();

  if(guia){
    const cuerpo=root.querySelector('[data-guia-cuerpo]');
    const editar=()=>j.editable&&capitulo&&!contextual;
    const pintarCap=()=>{
      cuerpo.innerHTML='<p><a class="btn" href="#'+esc(entrada)+'">Abrir este apartado en el panel</a> '+
        '<a href="'+hrefGuia(capitulo.ruta)+'" data-guia-copiar>Copiar enlace al capítulo</a></p>'+
        (capitulo.editada_en?'<p class="mut">Editada el '+esc(new Date(capitulo.editada_en).toLocaleDateString('es-ES'))+' por '+esc(capitulo.autor)+'</p>':'')+
        (guia.id==='inicio'&&capitulo.id==='mapa'?'<ul>'+j.data.filter(x=>x.id!=='inicio').map(x=>'<li>'+enlace(x.id,x.titulo)+'</li>').join('')+'</ul>':'')+
        textoGuia(capitulo.texto,esc,permitirLink)+
        (guia.id==='contabilidad'?figurasContabilidad(capitulo.id,esc):'')+
        (editar()?'<div class="toolbar"><button type="button" class="btn" data-guia-editar>Editar capítulo</button><button type="button" class="btn" data-guia-historial>Historial</button></div><div data-guia-versiones></div>':'');
      cuerpo.querySelector('[data-guia-copiar]').onclick=async e=>{
        if(!navigator.clipboard)return;
        e.preventDefault();
        const a=e.currentTarget;
        try{await navigator.clipboard.writeText(new URL(hrefGuia(capitulo.ruta),location.href).href);a.textContent='Enlace copiado';}
        catch{location.hash=hrefGuia(capitulo.ruta);}
      };
      if(!editar())return;
      cuerpo.querySelector('[data-guia-editar]').onclick=()=>{
        cuerpo.innerHTML='<form class="guia-form"><label>Texto Markdown<textarea name="texto" rows="20" maxlength="30000" required>'+esc(capitulo.texto)+
          '</textarea></label><button class="btn primary">Guardar versión</button> <button type="button" class="btn" data-cancelar>Cancelar</button><p role="alert"></p></form>';
        cuerpo.querySelector('[data-cancelar]').onclick=pintarCap;
        conectarFormulario(cuerpo.querySelector('form'),async datos=>{
          const r=await send('PUT','/api/guias/capitulos/'+capitulo.ruta,{version:capitulo.version,texto:datos.texto});
          Object.assign(capitulo,r.data);pintarCap();pintarIndice();
        });
      };
      cuerpo.querySelector('[data-guia-historial]').onclick=async()=>{
        const h=cuerpo.querySelector('[data-guia-versiones]');
        try{
          const r=await api('/api/guias/capitulos/'+capitulo.ruta+'/versiones');
          h.innerHTML=r.data.map(v=>'<details><summary>'+esc((v.edicionAnterior?'Edición anterior · ':'')+'Versión '+v.version+' · '+v.autor)+
            (v.editada_en?' · '+esc(new Date(v.editada_en).toLocaleDateString('es-ES')):'')+'</summary>'+textoGuia(v.texto,esc,permitirLink)+'</details>').join('');
        }catch(e){h.textContent=e.message;}
      };
    };
    pintarCap();
  }
  const nuevo=root.querySelector('[data-guia-nuevo]');
  if(nuevo)nuevo.onclick=()=>{
    const form=document.createElement('form');form.className='card guia-form';
    form.innerHTML=(guia?'':'<label>Título de la guía<input name="tituloGuia" maxlength="100" required></label>')+
      '<label>Título del capítulo<input name="titulo" maxlength="100" required></label><label>Identificador de la ruta<input name="id" maxlength="56" pattern="[a-z0-9]+(?:-[a-z0-9]+)*" required></label>'+
      '<label>Pantalla del panel <span class="mut">(por ejemplo, facturas/albaranes)</span><input name="pantalla" maxlength="80"></label>'+
      '<label>Texto Markdown<textarea name="texto" maxlength="30000" rows="10" required></textarea></label><button class="btn primary">Crear</button> <button type="button" class="btn">Cancelar</button><p role="alert"></p>';
    salida.querySelector('.guia-cabecera').after(form);nuevo.disabled=true;
    const titulo=form.elements.titulo;
    titulo.oninput=()=>{if(!form.elements.id.dataset.manual)form.elements.id.value=slug(titulo.value);};
    form.elements.id.oninput=()=>{form.elements.id.dataset.manual='1';};
    form.querySelector('button[type=button]').onclick=()=>{form.remove();nuevo.disabled=false;};
    conectarFormulario(form,async datos=>{
      const r=await send('POST','/api/guias/capitulos',{...datos,guia:guia?.id||slug(datos.tituloGuia),pantalla:datos.pantalla.trim()});
      location.hash=hrefGuia(r.ruta);
    });
    (form.elements.tituloGuia||titulo).focus();
  };
  const pdf=root.querySelector('[data-guia-pdf]');
  if(pdf)pdf.onclick=async()=>{
    pdf.disabled=true;
    try{
      const r=await fetch('/api/guias/marketing/pdf',{headers:{Authorization:'Bearer '+token()}});
      if(!r.ok)throw Error('No se pudo descargar el PDF.');
      const url=URL.createObjectURL(await r.blob()), a=document.createElement('a');
      a.href=url;a.download='Guia-de-Marketing-para-Laura-03-11-2026.pdf';a.click();
      setTimeout(()=>URL.revokeObjectURL(url),1000);
    }catch(e){pdf.textContent=e.message;}
    finally{pdf.disabled=false;}
  };
  const tareas=root.querySelector('[data-guia-pendientes]');
  if(tareas)try{
    const filas=await pendientes(j.data);
    if(tareas.isConnected)mostrarPendientes(tareas,filas,esc);
  }catch(e){if(tareas.isConnected)tareas.textContent=e.message;}
}

function conectarFormulario(form,guardar){
  form.onsubmit=async e=>{
    e.preventDefault();
    e.submitter.disabled=true;
    try{await guardar(Object.fromEntries(new FormData(form)));}
    catch(error){form.querySelector('[role=alert]').textContent=error.message;e.submitter.disabled=false;}
  };
}


function conectarChatGuias(root,send,esc,ruta,rutasVisibles) {
  const abrir=root.querySelector('[data-guia-chat-abrir]');
  const crear=tag=>root.ownerDocument.createElement(tag);
  const panel=crear('section');
  panel.className='card guia-chat';
  panel.hidden=true;
  panel.innerHTML=`<h2>Asistente de Guías</h2>
    <p class="mut">Pregunta cómo usar el panel. El asistente consulta los capítulos a los que tienes acceso. Evita incluir datos personales.</p>
    <div class="guia-chat-hilo" role="log" aria-label="Conversación de Guías"></div>
    <form>
      <label class="field">Tu pregunta<textarea name="pregunta" rows="2" maxlength="700" required placeholder="¿Cómo programo una campaña?"></textarea></label>
      <div class="toolbar"><button type="submit" class="btn primary">Preguntar</button></div>
      <p class="mut" role="status"></p>
    </form>`;
  root.querySelector('.guia-cabecera').after(panel);
  const form=panel.querySelector('form'), campo=form.elements.pregunta, estado=form.querySelector('[role=status]');
  const hilo=panel.querySelector('[role=log]'), anteriores=[];
  abrir.onclick=()=>{
    panel.hidden=!panel.hidden;
    abrir.setAttribute('aria-expanded',String(!panel.hidden));
    if(!panel.hidden)campo.focus();
  };
  form.onsubmit=async e=>{
    e.preventDefault();
    const pregunta=campo.value.trim();
    if(pregunta.length<2){estado.textContent='Escribe una pregunta.';return;}
    const boton=e.submitter;
    boton.disabled=true;campo.readOnly=true;
    estado.textContent='Consultando las guías…';
    try{
      const r=await send('POST','/api/guias/chat',{pregunta,anteriores:anteriores.slice(-3),ruta});
      if(!root.isConnected)return;
      anteriores.push(pregunta);
      if(anteriores.length>3)anteriores.shift();
      const fuentes=(r.fuentes||[]).filter(f=>rutasVisibles.has(hrefGuia(f.ruta)));
      const turno=crear('article');
      turno.innerHTML='<p class="guia-chat-pregunta"><strong>Tú</strong> '+esc(pregunta)+'</p>'+
        '<div class="guia-chat-respuesta"><strong>Asistente</strong>'+textoGuia(r.respuesta,esc,()=>false)+
        (fuentes.length?'<p class="mut">Capítulos consultados</p><ul>'+fuentes.map(f=>'<li><a href="'+
          esc(hrefGuia(f.ruta))+'">'+esc(f.titulo)+'</a></li>').join('')+'</ul>':'')+'</div>';
      hilo.append(turno);
      hilo.scrollTop=hilo.scrollHeight;
      campo.value='';
      estado.textContent='';
    }catch(error){if(root.isConnected)estado.textContent=error.message;}
    finally{boton.disabled=false;campo.readOnly=false;if(root.isConnected&&!panel.hidden)campo.focus();}
  };
}
