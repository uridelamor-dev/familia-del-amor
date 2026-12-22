(() => {
 const root=document.getElementById('misDocumentos');if(!root)return;
 const labels={nomina:'Nóminas',contrato:'Contratos',dni:'DNI / NIE',manipulador:'Carnets de manipulador',normativa:'Normativa y avisos',otro:'Otros documentos'};
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 let datos=[],consentimiento='',carpeta=null;
 async function json(url,options){const r=await authFetch(url,options);const j=await r.json();if(!r.ok||!j.ok)throw Error(j.error||'No se pudo completar la operación');return j;}
 async function bytes(s,original=false){const r=await authFetch(`/api/mis-documentos/${s.id}/archivo${original?'?original=1':''}`);if(!r.ok)throw Error('No se pudo abrir el documento');return r.arrayBuffer();}
 function pintar(){const pendientes=datos.filter(d=>d.estado==='pendiente').length;root.innerHTML=`<p>${pendientes?`${pendientes} documento${pendientes===1?'':'s'} pendiente${pendientes===1?'':'s'} de firma.`:'No tienes firmas pendientes.'}</p>${seguidos().length>1?`<button class="btn doc-todos" data-todos>Leer y firmar los ${seguidos().length}</button>`:''}<div class="doc-bulk-actions">${Object.entries(labels).filter(([k])=>datos.some(d=>d.tipo===k)).map(([k,l])=>`<button class="btn ${carpeta===k?'':'ghost'}" data-carpeta="${k}">📁 ${esc(l)} (${datos.filter(d=>d.tipo===k).length})</button>`).join('')}</div>${carpeta?`<h3>${esc(labels[carpeta])}</h3>`:''}<div>${datos.filter(d=>carpeta?d.tipo===carpeta:d.estado==='pendiente'&&!(seguidos().length>1&&seguidos().includes(d))).map(s=>`<div class="doc-worker-row"><div><strong>${esc(String(s.nombre||'').replace(/\.pdf$/i,''))}</strong>${s.estado==='disponible'?'':`<p>${s.estado==='firmado'?'Firmado · '+esc(new Date(s.firmado_en).toLocaleDateString('es-ES')):s.estado==='pendiente'?'Pendiente de tu firma':''}</p>`}</div><button class="btn" data-abrir="${s.id}">${s.estado==='firmado'?'Ver documento firmado':s.estado==='pendiente'?'Revisar y firmar':'Ver'}</button></div>`).join('')||(carpeta?'<p>No hay documentos en esta carpeta.</p>':datos.length?'':'<p>Todavía no tienes documentos.</p>')}</div>`;root.querySelectorAll('[data-carpeta]').forEach(b=>b.onclick=()=>{carpeta=carpeta===b.dataset.carpeta?null:b.dataset.carpeta;pintar();});root.querySelector('[data-todos]')?.addEventListener('click',firmarSeguidos);root.querySelectorAll('[data-abrir]').forEach(b=>b.onclick=()=>abrir(datos.find(s=>s.id===Number(b.dataset.abrir))));}
 // Las normas y avisos se leen seguidos y se firman de una vez. Un contrato se firma siempre aparte.
 function seguidos(){return datos.filter(d=>d.estado==='pendiente'&&d.tipo==='normativa').reverse();}
 const limpio=n=>String(n||'').replace(/\.pdf$/i,'');
 const enHtml=t=>{let lista=false,h='';for(const l of t.split('\n').map(x=>x.trim()).filter(Boolean)){const li=l.startsWith('- ');if(li!==lista){h+=li?'<ul>':'</ul>';lista=li;}h+=li?`<li>${esc(l.slice(2))}</li>`:l.startsWith('# ')?`<h3>${esc(l.slice(2))}</h3>`:`<p>${esc(l)}</p>`;}return h+(lista?'</ul>':'');};
 async function firmarSeguidos(){
  const docs=seguidos(),d=document.createElement('dialog');d.className='doc-dialog doc-seguidos';document.body.append(d);d.showModal();
  let i=0,visor=null,firma=null;d.onclose=()=>{visor?.destroy?.();d.remove();cargar();if(typeof loadAvisosInicio==='function')loadAvisosInicio();};
  const marco=(titulo,cuerpo,pie)=>{d.innerHTML=`<header><span>${i<docs.length?`${i+1} de ${docs.length}`:'Último paso'}</span><button class="btn ghost" data-cerrar>Seguir luego</button></header><h2 tabindex="-1">${esc(titulo)}</h2><div class="doc-cuerpo">${cuerpo}</div><p class="doc-error" role="alert"></p><footer>${pie}</footer>`;d.querySelector('[data-cerrar]').onclick=()=>d.close();d.querySelector('[data-atras]')?.addEventListener('click',()=>{i--;paso();});d.scrollTop=0;};
  const paso=async()=>{
   visor?.destroy?.();visor=null;const atras=i?'<button class="btn ghost" data-atras>Atrás</button>':'';
   if(i>=docs.length)return final();
   const s=docs[i],n=i;marco(limpio(s.nombre),'<p>Cargando…</p>',`${atras}<button class="btn" data-sigue disabled>Leído, siguiente</button>`);
   const caja=d.querySelector('.doc-cuerpo'),btn=d.querySelector('[data-sigue]');btn.onclick=()=>{i++;paso();};
   try{const t=(await json(`/api/mis-documentos/${s.id}/texto`)).texto;if(n!==i||!d.isConnected)return;
    if(t)caja.innerHTML=enHtml(t);else{const m=await import('/panel/pdf-firma.js');visor=await m.visorPdf(caja,await bytes(s),{posicion:s.posicion});}btn.disabled=false;
   }catch(e){d.querySelector('.doc-error').textContent=e.message;}
  };
  const final=async()=>{
   marco('Firma con el dedo',`<p>Una sola firma para los ${docs.length}:</p><ul>${docs.map(s=>`<li>${esc(limpio(s.nombre))}</li>`).join('')}</ul><canvas class="doc-sign-pad" aria-label="Dibuja aquí tu firma"></canvas><button class="btn ghost" data-limpiar>Borrar y repetir</button><p class="doc-nota">Al pulsar «Firmar» confirmas que has leído los ${docs.length} documentos y que quieres firmarlos con esta firma.</p>`,'<button class="btn ghost" data-atras>Atrás</button><button class="btn" data-firmar>Firmar</button>');
   try{const m=await import('/panel/pdf-firma.js');firma=m.capturarFirma(d.querySelector('canvas'));}catch(e){d.querySelector('.doc-error').textContent='No se pudo cargar. Cierra y vuelve a entrar.';return;}
   d.querySelector('[data-limpiar]').onclick=()=>firma.limpiar();
   const btn=d.querySelector('[data-firmar]');btn.onclick=async()=>{
    d.querySelectorAll('button').forEach(b=>b.disabled=true);d.querySelector('.doc-error').textContent='';
    // De uno en uno y se puede repetir: lo ya firmado no se firma dos veces.
    try{for(const [k,s] of docs.entries()){btn.textContent=`Firmando ${k+1} de ${docs.length}…`;await json(`/api/mis-documentos/${s.id}/firmar`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({consentimiento:true,trazos:firma.trazos})});}
     d.innerHTML='<div class="doc-hecho"><b>✓</b><h2>Todo firmado</h2><p>Tienes tu copia en «Normativa y avisos».</p><button class="btn">Cerrar</button></div>';d.querySelector('button').onclick=()=>d.close();
    }catch(e){d.querySelectorAll('button').forEach(b=>b.disabled=false);btn.textContent='Firmar';d.querySelector('.doc-error').textContent=e.message;}
   };
  };
  paso();
 }
 async function cargar(){try{const j=await json('/api/mis-documentos');datos=j.data;consentimiento=j.consentimiento;pintar();}catch(e){root.textContent=e.message;}}
 async function abrir(s){const dialog=document.createElement('dialog');dialog.className='doc-dialog';dialog.innerHTML=`<div class="doc-bulk-actions" style="justify-content:space-between"><h2>${esc(s.nombre)}</h2><button class="btn ghost" data-cerrar>Cerrar</button></div><div id="miDocVista"><p>Cargando documento…</p></div>${s.estado==='pendiente'?`<h3>Tu firma</h3><p>Dibuja con el dedo o el ratón. Se colocará en el recuadro indicado del documento.</p><canvas class="doc-sign-pad" aria-label="Dibuja aquí tu firma"></canvas><button class="btn ghost" data-limpiar>Borrar firma</button><label class="doc-consent"><input type="checkbox" id="miDocConsent">${esc(consentimiento)}</label><button class="btn" data-firmar disabled>Firmar documento</button>`:`<button class="btn" data-descargar>${s.estado==='firmado'?'Descargar copia firmada':'Descargar documento'}</button>`}<p class="doc-error" role="alert"></p>`;document.body.append(dialog);dialog.showModal();let visor;dialog.onclose=()=>{visor?.destroy();dialog.remove();};dialog.querySelector('[data-cerrar]').onclick=()=>dialog.close();
 try{const m=await import('/panel/pdf-firma.js');visor=await m.visorPdf(dialog.querySelector('#miDocVista'),await bytes(s),{posicion:s.estado==='pendiente'?s.posicion:null});
  if(s.estado==='pendiente'){const firma=m.capturarFirma(dialog.querySelector('canvas.doc-sign-pad')),btn=dialog.querySelector('[data-firmar]'),check=dialog.querySelector('#miDocConsent');dialog.querySelector('[data-limpiar]').onclick=()=>firma.limpiar();check.onchange=()=>btn.disabled=!check.checked;
   btn.onclick=async()=>{btn.disabled=true;check.disabled=true;dialog.querySelector('.doc-error').textContent='';try{await json(`/api/mis-documentos/${s.id}/firmar`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({consentimiento:check.checked,trazos:firma.trazos})});dialog.close();await cargar();}catch(e){dialog.querySelector('.doc-error').textContent=e.message;btn.disabled=false;check.disabled=false;}};
  }else dialog.querySelector('[data-descargar]').onclick=async()=>{try{const url=URL.createObjectURL(new Blob([await bytes(s)],{type:'application/pdf'})),a=document.createElement('a');a.href=url;a.download=s.nombre;a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);}catch(e){dialog.querySelector('.doc-error').textContent=e.message;}};
 }catch(e){dialog.querySelector('.doc-error').textContent=e.message;}
 }
 cargar();
})();
