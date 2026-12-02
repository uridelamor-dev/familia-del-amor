import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {departamentosGuias} from '../../src/modules/guias-catalogo.js';
import {filtrarDepartamentos,GUIAS_DEPARTAMENTOS_SCHEMA,registrarGuiasDepartamentos} from '../../src/modules/guias-departamentos.js';
import {GUIAS_SCHEMA} from '../../src/modules/guias.js';
import {agruparPendientes,mostrarGuias,rutaGuiaDePantalla,textoGuia} from '../../public/panel/guias.js';
import {disponible,conEsquema,motivoSalto} from '../helpers/pgtmp.js';

const esc=s=>String(s??'').replace(/[<>"'&]/g,c=>({'<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;','&':'&amp;'})[c]);
const direccion={rol:'direccion',username:'direccion'};
const silvia={rol:'contabilidad',username:'silvia',modulos:['facturas','bancos','nominas','reviews']};
const laura={rol:'marketing',username:'laura',modulos:['campanas','clientes','promos','fidelizacion','reviews','web','tienda','conversaciones','sara']};
const nerea={rol:'rrhh',username:'nerea',modulos:['rrhh','horarios','fichajes','pulso','preguntas','contratacion']};
const permiso=(user,id)=>user.modulos?.includes(id);

test('ocho departamentos, 31 capítulos del PDF y rutas contextuales estables',async()=>{
  assert.equal(departamentosGuias.length,8);
  const marketing=departamentosGuias.find(g=>g.id==='marketing');
  assert.equal(marketing.capitulos.length,31);
  assert.equal(new Set(marketing.capitulos.map(c=>c.id)).size,31);
  assert.equal(rutaGuiaDePantalla('campanas','envios'),'marketing/campanas-programar');
  assert.equal(rutaGuiaDePantalla('rrhh','preguntas'),'rrhh/preguntas');
  assert.equal(rutaGuiaDePantalla('fichajes'),'rrhh/fichajes');
  for(const g of departamentosGuias)for(const c of g.capitulos.filter(c=>c.pantalla)){
    for(const subtitulo of ['Ruta','Paso a paso','Opciones disponibles','Cómo comprobar el resultado'])assert.ok(c.texto.includes('## '+subtitulo),g.id+'/'+c.id+' '+subtitulo);
  }
  const bytes=await readFile(new URL('../../src/modules/guias-assets/marketing-03-11-2026.pdf',import.meta.url));
  assert.equal(bytes.subarray(0,5).toString(),'%PDF-');
});
test('el servidor entrega solo capítulos del módulo y preserva los roles de Nóminas',()=>{
  const para=u=>filtrarDepartamentos(departamentosGuias,u,permiso);
  assert.deepEqual(para({rol:'trabajador'}).map(x=>x.id),['inicio']);
  assert.equal(para(direccion).length,8);
  assert.equal(para(laura).find(d=>d.id==='marketing').capitulos.length,31);
  assert.deepEqual(para(silvia).find(d=>d.id==='marketing').capitulos.map(c=>c.id),['resenas']);
  assert.ok(para(silvia).find(d=>d.id==='rrhh').capitulos.some(c=>c.id==='nominas'));
  assert.ok(!para(nerea).find(d=>d.id==='rrhh').capitulos.some(c=>c.id==='nominas'));
  assert.ok(para(nerea).find(d=>d.id==='rrhh').capitulos.some(c=>c.id==='fichajes'));
});

test('Markdown conserva tablas, listas, énfasis, avisos y enlaces seguros',()=>{
  const fuente='Apartado | Tarea\n--- | ---\n**Compras** | [Abrir](#guias/contabilidad/compras)\n\n1. **Paso**\n\n> **NOTA:** Texto\n\n[No](javascript:alert(1)) <script>x()</script>\n\n[Privado](#guias/rrhh/nominas)';
  const r=textoGuia(fuente,esc,href=>!href.endsWith('/nominas'));
  assert.match(r,/<th scope="col">Apartado<\/th>/);
  assert.match(r,/<td><strong>Compras<\/strong><\/td>/);
  assert.match(r,/<ol start="1"><li><strong>Paso<\/strong><\/li><\/ol>/);
  assert.match(r,/<aside class="guia-aviso"><strong>NOTA<\/strong>/);
  assert.match(r,/href="#guias\/contabilidad\/compras"/);
  assert.doesNotMatch(r,/href=.*(?:javascript:|nominas)|<script>/);
});

test('agrupa por departamento, cuenta y mes sin duplicar filas ni presentar ceros',()=>{
  const movimientos=[{departamento:'Contabilidad',modulo:'Bancos',cuenta:'A',cantidad:2},
    {departamento:'Contabilidad',modulo:'Bancos',cuenta:'A',cantidad:7},
    {departamento:'Contabilidad',modulo:'Bancos',cuenta:'B',cantidad:0},
    {departamento:'RR. HH.',modulo:'Nóminas',cuenta:'X',cantidad:1}];
  const grupos=agruparPendientes(movimientos);
  assert.equal(grupos.size,2);
  assert.equal(grupos.get('Contabilidad').size,1);
  assert.equal(grupos.get('Contabilidad').get('A').reduce((n,f)=>n+f.cantidad,0),9);
});

test('PostgreSQL: migración aditiva, legado visible, creación, edición y conflicto de versión',async t=>{
  if(!await disponible())return t.skip(motivoSalto());
  const db=await conEsquema();
  try{
    await db.raw(GUIAS_SCHEMA);
    await db.run('INSERT INTO panel_guias_versiones (guia,version,texto,autor) VALUES (?,?,?,?)',['bancos',1,'| Texto anterior |','Uriel']);
    await db.raw(GUIAS_DEPARTAMENTOS_SCHEMA);
    await db.raw(GUIAS_DEPARTAMENTOS_SCHEMA);
    const handlers=new Map();
    const app=Object.fromEntries(['get','put','post'].map(m=>[m,(path,_,h)=>handlers.set(m+' '+path,h)]));
    const transaccion=async fn=>{await db.raw('BEGIN');try{const r=await fn(db);await db.raw('COMMIT');return r;}catch(e){await db.raw('ROLLBACK');throw e;}};
    registrarGuiasDepartamentos(app,{auth(){},db,transaccion,puedeLeer:permiso});
    async function llamar(path,{params={},body,user=direccion}={}){
      const res={codigo:200,status(c){this.codigo=c;return this;},setHeader(){},json(v){this.valor=v;},download(file){this.archivo=file;}};
      await handlers.get(path)({user,params,body},res,e=>{throw e;});
      return res;
    }
    const base=await llamar('get /api/guias/departamentos',{user:silvia});
    const bancos=base.valor.data.find(g=>g.id==='contabilidad').capitulos.find(c=>c.id==='bancos');
    assert.match(bancos.texto,/Texto anterior/);
    assert.equal(base.valor.editable,false);
    assert.equal((await llamar('get /api/guias/marketing/pdf',{user:silvia})).codigo,403);
    assert.match((await llamar('get /api/guias/marketing/pdf',{user:laura})).archivo,/marketing-03-11-2026.pdf$/);
    const body={guia:'nueva-guia',tituloGuia:'Nueva guía',id:'primer-capitulo',titulo:'Título',pantalla:'bancos',texto:'Versión nueva'};
    assert.equal((await llamar('post /api/guias/capitulos',{user:silvia,body})).codigo,403);
    const nuevo=await llamar('post /api/guias/capitulos',{body});
    assert.equal(nuevo.codigo,201);
    assert.equal(nuevo.valor.ruta,'nueva-guia/primer-capitulo');
    assert.equal((await llamar('post /api/guias/capitulos',{body})).codigo,409);
    const params={guia:'nueva-guia',id:'primer-capitulo'};
    const editar=(version,texto)=>llamar('put /api/guias/capitulos/:guia/:id',{params,body:{version,texto}});
    assert.equal((await editar(1,'Guardado nuevo')).valor.data.version,2);
    assert.equal((await editar(1,'No sobrescribe')).codigo,409);
    const hist=await llamar('get /api/guias/capitulos/:guia/:id/versiones',{params});
    assert.deepEqual(hist.valor.data.map(v=>v.version),[2,1]);
    assert.equal(hist.valor.data[1].texto,'Versión nueva');
    assert.equal((await db.get('SELECT COUNT(*)::int AS n FROM panel_guias_versiones WHERE guia=?',['bancos'])).n,1);
  }finally{await db.fin();}
});

test('vista de capítulo con índice, enlaces de navegación y búsqueda',async t=>{
  if(!process.env.TEST_HAPPY_DOM_MODULE)return t.skip('sin TEST_HAPPY_DOM_MODULE');
  const {Window}=await import(process.env.TEST_HAPPY_DOM_MODULE);
  const dom=new Window({url:'https://familiadelamor.org/panel/#guias/marketing/campanas-programar'});
  try{
    const root=dom.document.createElement('main');dom.document.body.append(root);
    const data=departamentosGuias.map(d=>({...d,capitulos:d.capitulos.map(c=>({...c,ruta:d.id+'/'+c.id}))}));
    await mostrarGuias({root,api:async()=>({data}),esc,ruta:'marketing/campanas-programar'});
    assert.match(root.querySelector('h1').textContent,/programar/);
    assert.equal(root.querySelector('.guia-contenido a').getAttribute('href'),'#campanas/envios');
    assert.equal(root.querySelectorAll('.guia-pasos a').length,2);
    const input=root.querySelector('input[type="search"]');
    input.value='programar';input.oninput();
    assert.ok(root.querySelector('.guia-indice a[aria-current="page"]'));
    assert.ok(root.querySelectorAll('.guia-indice li').length<31);
  }finally{await dom.close();}
});

test('un enlace de Guías pasa por el inicio de sesión y conserva su capítulo',async()=>{
  const {runInNewContext}=await import('node:vm');
  const auth=await readFile(new URL('../../public/auth.js',import.meta.url),'utf8');
  const login=await readFile(new URL('../../public/login.js',import.meta.url),'utf8');
  const location={pathname:'/panel/',hash:'#guias/marketing/campanas-programar'};
  const doc={createElement:()=>({}),head:{appendChild(){}},addEventListener(){}};
  const window={top:null,location};window.top=window;
  runInNewContext(auth,{window,document:doc,location,URLSearchParams,localStorage:{getItem:()=>null}});
  await window.requireRole(['marketing']);
  assert.equal(location.href,'/login.html?regreso=%23guias%2Fmarketing%2Fcampanas-programar');
  const contexto={window,location:{search:new URL(location.href,'https://familiadelamor.org').search},URLSearchParams,
    document:{getElementById:()=>({addEventListener(){}})},localStorage:{getItem:()=>null}};
  runInNewContext(login,contexto);
  assert.equal(runInNewContext("destinoLogin('marketing')",contexto),'/panel/#guias/marketing/campanas-programar');
  contexto.location.search='?regreso=https%3A%2F%2Ffuera.example%2F';
  assert.equal(runInNewContext("destinoLogin('trabajador')",contexto),'/trabajadores.html');
});
