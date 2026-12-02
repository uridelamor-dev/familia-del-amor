export function textoGuia(texto, esc) {
 const enLinea=s=>esc(s).replace(/\[([^\]]+)\]\(mailto:([a-z0-9._%+-]+@[a-z0-9.-]+)\)/gi,'<a href="mailto:$2">$1</a>')
  .replace(/\*\*([^*]+)\*\*/g,'<strong>$1</strong>');
 const bloques=[];
 let lista=null, filas=[];
 const cerrar=()=>{if(lista)bloques.push('</'+lista+'>');lista=null;};
 const tabla=()=>{
  if(!filas.length)return;
  const [titulos,...cuerpo]=filas;
  bloques.push('<div class="ban-scroll"><table><thead><tr>'+titulos.map(x=>'<th>'+enLinea(x)+'</th>').join('')+
   '</tr></thead><tbody>'+cuerpo.filter(f=>!f.every(x=>/^:?-+:?$/.test(x))).map(f=>'<tr>'+f.map(x=>'<td>'+enLinea(x)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>');
  filas=[];
 };
 for(const linea of String(texto||'').split('\n')){
  const s=linea.trim(), item=s.match(/^(\d+\.|-)\s+(.*)$/);
  if(/^\|.*\|$/.test(s)){cerrar();filas.push(s.slice(1,-1).split('|').map(x=>x.trim()));continue;}
  tabla();
  if(item){
   const tipo=item[1]==='-'?'ul':'ol';
   if(lista!==tipo){cerrar();lista=tipo;bloques.push('<'+tipo+(tipo==='ol'?' start="'+Number(item[1].slice(0,-1))+'"':'')+'>');}
   bloques.push('<li>'+enLinea(item[2])+'</li>');
   continue;
  }
  cerrar();
  if(!s)continue;
  if(/^(?:#{1,4}\s|[^.]+:$)/.test(s))bloques.push('<h3>'+enLinea(s.replace(/^#+\s+/,''))+'</h3>');
  else if(/^(?:Cuidado|No tocar nunca):/i.test(s))bloques.push('<p class="guia-aviso">'+enLinea(s)+'</p>');
  else bloques.push('<p>'+enLinea(s)+'</p>');
 }
 cerrar();tabla();
 return bloques.join('');
}
