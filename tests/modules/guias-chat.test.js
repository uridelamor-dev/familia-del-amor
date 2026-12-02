import {test} from 'node:test';
import assert from 'node:assert/strict';
import {departamentosGuias} from '../../src/modules/guias-catalogo.js';
import {registrarGuiasDepartamentos} from '../../src/modules/guias-departamentos.js';
import {crearChatGuias,seleccionarFuentesGuias} from '../../src/modules/guias-chat.js';
import {mostrarGuias} from '../../public/panel/guias.js';

const departamentos=departamentosGuias.map(d=>({...d,capitulos:d.capitulos.map(c=>({...c,ruta:d.id+'/'+c.id}))}));
const res=()=>({status(n){this.codigo=n;return this;},setHeader(){},json(body){this.body=body;}});
const resultado=(respuesta,fuentes)=>JSON.stringify({respuesta,fuentes});

test('la búsqueda encuentra el procedimiento concreto y mantiene el tema de una repregunta',()=>{
  const fuentes=seleccionarFuentesGuias(departamentos,'¿Cómo programo una campaña de WhatsApp?',[],'');
  assert.ok(fuentes.some(f=>f.ruta==='marketing/campanas-programar'));
  const deNuevo=seleccionarFuentesGuias(departamentos,'¿Y cómo lo compruebo?', ['¿Cómo programo una campaña de WhatsApp?'],'marketing/campanas-programar');
  assert.ok(deNuevo.some(f=>f.ruta==='marketing/campanas-programar'));
});
test('la ruta de chat consulta únicamente los capítulos autorizados y verifica las citas en servidor',async()=>{
  const rutas=new Map();let entrada;
  const app=Object.fromEntries(['get','put','post'].map(m=>[m,(path,_,h)=>rutas.set(m+' '+path,h)]));
  registrarGuiasDepartamentos(app,{
    auth(){},db:{all:async()=>[]},puedeLeer:(_u,m)=>m==='campanas',
    chat:{disponible:()=>true,responder:async req=>{
      entrada=JSON.parse(req.messages[0].content);
      return resultado('Abre Envíos y revisa el resultado.',[entrada.fuentes[0].id,999]);
    }}
  });
  const reply=res(),user={id:1,rol:'marketing',username:'laura'};
  const body={pregunta:'¿Cómo programo una campaña? ¿Hay datos de Nóminas?',ruta:'rrhh/nominas'};
  await rutas.get('post /api/guias/chat')({user,body},reply,e=>{throw e;});
  assert.ok(entrada.fuentes.length);
  assert.ok(entrada.fuentes.every(f=>!f.titulo.startsWith('RR. HH.')));
  assert.equal(reply.body.fuentes.length,1);
  assert.match(reply.body.fuentes[0].ruta,/^marketing\//);
});
test('una respuesta sin evidencia válida se convierte en una aclaración',async()=>{
  const handler=crearChatGuias({catalogo:async()=>departamentos,disponible:()=>true,
    responder:async()=>resultado('Una afirmación sin cita.',[999])});
  const reply=res();
  await handler({user:{id:2},body:{pregunta:'Cómo subir un extracto',ruta:'contabilidad/bancos'}},reply);
  assert.deepEqual(reply.body.fuentes,[]);
  assert.match(reply.body.respuesta,/No he encontrado/);
});
test('valida la entrada y evita dos consultas simultáneas de la misma persona',async()=>{
  let avanzar;
  const handler=crearChatGuias({catalogo:()=>new Promise(r=>{avanzar=r;}),disponible:()=>true,
    responder:async()=>resultado('',[])});
  const user={id:3},body={pregunta:'¿Cómo se sube un extracto?'}, invalida=res();
  await handler({user,body:{pregunta:'x'.repeat(701)}},invalida);
  assert.equal(invalida.codigo,400);
  const primer=handler({user,body},res());
  const repetida=res();
  await handler({user,body},repetida);
  assert.equal(repetida.codigo,429);
  avanzar(departamentos);await primer;
});
test('el chat muestra las fuentes autorizadas en el capítulo',async t=>{
  if(!process.env.TEST_HAPPY_DOM_MODULE)return t.skip('sin TEST_HAPPY_DOM_MODULE');
  const {Window}=await import(process.env.TEST_HAPPY_DOM_MODULE);
  const dom=new Window({url:'https://familiadelamor.org/panel/#guias/marketing/campanas-programar'});
  try{
    const root=dom.document.createElement('main');dom.document.body.append(root);
    const data=departamentos.filter(g=>g.id==='marketing');
    const esc=s=>String(s??'').replace(/[<>"'&]/g,c=>({'<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;','&':'&amp;'})[c]);
    let enviada;
    await mostrarGuias({root,api:async()=>({data,chatDisponible:true}),esc,ruta:'marketing/campanas-programar',
      send:async(method,url,body)=>{
        enviada={method,url,body};
        return {respuesta:'Usa **Envíos**. [otro](https://example.com)',fuentes:[
          {ruta:'marketing/campanas-programar',titulo:'Programar'},{ruta:'rrhh/nominas',titulo:'Nóminas'}
        ]};
      }
    });
    const abrir=root.querySelector('[data-guia-chat-abrir]'), form=root.querySelector('.guia-chat form');
    assert.equal(abrir.getAttribute('aria-expanded'),'false');abrir.onclick();
    form.elements.pregunta.value='¿Y si quiero programarla?';
    await form.onsubmit({preventDefault(){},submitter:form.querySelector('button')});
    assert.equal(enviada.url,'/api/guias/chat');
    assert.equal(enviada.body.ruta,'marketing/campanas-programar');
    assert.deepEqual([...root.querySelectorAll('.guia-chat-hilo a')].map(a=>a.getAttribute('href')),['#guias/marketing/campanas-programar']);
  }finally{await dom.close();}
});
