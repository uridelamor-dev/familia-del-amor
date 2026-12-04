import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { PDFDocument } from 'pdf-lib';
import { conEsquema, disponible, motivoSalto } from './helpers/pgtmp.js';
import { RECEPCION_SCHEMA, crearRecepcion, nombreRecepcion } from '../src/modules/facturas/recepcion.js';
import { PAGINAS_SCHEMA, PAGINAS_ELEGIBLES_SQL } from '../src/modules/facturas/paginas.js';
import { clasificarRevision } from '../src/modules/facturas/motivos-revision.js';
import { paginasAusentes } from '../src/modules/facturas/contraste-detalle.js';
import { completarIva } from '../src/modules/facturas/iva-inferido.js';
import { filtroRevision } from '../src/modules/facturas/ambito-revision.js';
import {ivaAlRegistrar} from '../src/modules/facturas/iva.js';
import {proponerLocalCompra,leerReglasLocal} from '../src/modules/facturas/reglas-local-compra.js';
import {tipoPorTitulo} from '../src/modules/facturas/tipo-documento.js';
import { TANDAS_SCHEMA } from '../src/modules/facturas/tandas-whatsapp.js';

import {puedeAccederComprasGrupo} from '../src/modules/usuarios/contabilidad-global.js';

const ruta = '/api/facturas/recepciones';
const servidor = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
const panel = readFileSync(new URL('../public/panel/app.js', import.meta.url), 'utf8');
const local = 'La Tapeta - Blanes';

function tramo(texto, desde, hasta) {
  const inicio = texto.indexOf(desde);
  const fin = texto.indexOf(hasta, inicio + desde.length);
  assert.ok(inicio >= 0 && fin > inicio);
  return texto.slice(inicio, fin);
}

function conectarRutas(db, recepcion, archivos) {
  const rutas = [];
  const registrar = metodo => (path, roles, ejecutar) => {
    const regex = new RegExp('^' + path.replace(':id', '(\\d+)') + '$');
    rutas.push({ metodo, regex, roles, ejecutar });
  };
  const ctx = vm.createContext({
    app: { get: registrar('GET'), post: registrar('POST') },
    requireAuth: roles => roles,
    dbAll: db.all, dbGet: db.get, recepcionFacturas: recepcion,
    localesScope: () => [local], localesAccesibles: () => [local],
    puedeAccederFactura: (req, destino) => destino === local || puedeAccederComprasGrupo(req.user),
    puedeAccederLocal: (_req, destino) => destino === local,
    filtroRevision, PAGINAS_ELEGIBLES_SQL, clasificarRevision, nombreRecepcion, completarIva,
    proponerLocalCompra, leerReglasLocal, tipoPorTitulo, claveProveedor:String,
    localRevisionRecepcion: () => undefined, paginasAusentes,
    archivoDeFactura: async f => archivos.get(f.id),
    nombreDeFactura: f => f.numero_factura + '.pdf', encodeURIComponent,
  });
  const revisar = 'app.post("/api/facturas/recepciones/:id/revision"';
  const original = 'app.get("/api/facturas/recepciones/:id/original"';
  vm.runInContext([
    tramo(servidor, 'app.get("/api/facturas/recepciones",', 'app.post("/api/facturas/recepciones/:id/seguimiento"'),
    tramo(servidor, 'app.get("/api/facturas/recepciones/:id/revision"', 'app.post("/api/facturas/recepciones/:id/pedir-foto"'),
    tramo(servidor, revisar, original),
    tramo(servidor, original, 'app.post("/api/facturas/recepciones/:id/reintentar"'),
    tramo(servidor, 'app.get("/api/facturas/:id/archivo"', '/**\n * VARIAS FACTURAS'),
  ].join('\n'), ctx);

  return async (metodo, path, body, rol = 'contabilidad', locales = [local]) => {
    const url = new URL(path, 'http://localhost');
    const endpoint = rutas.find(r => metodo === r.metodo && r.regex.test(url.pathname));
    assert.ok(endpoint, 'Petición sin adaptar en la prueba: ' + metodo + ' ' + path);
    if (!endpoint.roles.includes(rol)) return { code: 403 };
    const res = {
      code: 200, headers: {},
      status(n) { this.code = n; return this; },
      setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
      type(mime) { this.setHeader('content-type', mime); return this; },
      json(payload) { this.payload = payload; },
      send(data) { this.bytes = data; },
      end(data) { this.bytes = data; },
    };
    await endpoint.ejecutar({
      query: Object.fromEntries(url.searchParams), params: { id: endpoint.regex.exec(url.pathname)[1] },
      body, user: { rol, locales, id: 'contabilidad-pruebas' },
    }, res, error => { throw error; });
    return res;
  };
}

function abrirPanel(Window, consultar, pendientes) {
  const w = new Window({ url: 'http://localhost' });
  w.document.body.innerHTML = '<div id="view"></div>';
  w.apiRaw = async path => (await consultar('GET', path)).payload;
  w.apiSend = async (method, path, body) => {
    const res = await consultar(method, path, body);
    if (res.code >= 400) throw new Error(res.payload.error);
    return res.payload;
  };
  w.fetch = async path => {
    const res = await consultar('GET', path);
    return { ok: res.code === 200, blob: async () => new w.Blob([res.bytes], { type: res.headers['content-type'] }) };
  };
  w.toast = msg => pendientes.push(msg);
  w.eval(`
    const esc = v => String(v ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
    const USER={rol:'contabilidad'}, num=String, CURRENT='facturas', FACF={};
    const facRevisionQS = opts => new URLSearchParams(opts).toString();
    const facScope=()=>{}, cap=String, facKpisHtml=()=>'', facChipsHtml=()=>'', facEstadisticasHtml=()=>'';
    const facPendientesHtml=()=>'', facHeader=()=>'', facTablaHtml=()=>'', facCalidadHtml=()=>'';
    const facRevisarTxt=()=>[], nombreCortoLocal=String, token=()=>'', facSelectorProveedor=()=>{};
    const facVistaDocumento=(caja,url,mime)=>{ caja.dataset.mime=mime; };
    const facRefresh=()=>facCargarRecepciones();
  ` + [
    tramo(panel,'function modal(title,','// Panel lateral.'),
    tramo(panel,'function renderFacturas(', 'function facPendientesHtml('),
    tramo(panel,'function facAgruparRecepciones(', 'async function facPaginas('),
    tramo(panel,'function facEstructurarRevision(', 'function facOfrecerDeshacer('),
    tramo(panel,'function facCamposRevision(', 'function facMarcarRevision('),
    tramo(panel,'function facDecimalRevision(', 'async function facReintentarRecepcion('),
  ].join('\n'));
  w.document.querySelector('#view').innerHTML = w.renderFacturas([], [], null, []);
  w.document.addEventListener('click', event => {
    const boton = event.target.closest('[data-act="fac-recepcion-revision"]');
    if (boton) w.apertura = w.facRevisionRecepcion(boton.dataset.id);
  });
  return w;
}

test('Compras: Contabilidad registra el documento desde los cuatro pasos y conserva el original', async t => {
  let Window;
  try { ({Window} = await import(process.env.TEST_HAPPY_DOM_MODULE || 'happy-dom')); } catch {}
  if (!Window) return t.skip('Configurar TEST_HAPPY_DOM_MODULE');
  if (!await disponible()) return t.skip(motivoSalto());

  const db = await conEsquema();
  const paneles = [];
  try {
    await db.raw(RECEPCION_SCHEMA);
    await db.raw(PAGINAS_SCHEMA);
    await db.raw(TANDAS_SCHEMA);
    await db.raw(`CREATE TABLE facturas (id serial PRIMARY KEY, local text, proveedor text,
      fecha text, numero_factura text, drive_url text, total numeric,tipo text,iva jsonb)`);
    await db.raw("CREATE TABLE config(key text, value text); CREATE TABLE facturas_proveedor_fichas(clave text, datos jsonb);");
    const pdf = await PDFDocument.create();
    pdf.addPage().drawText('SERHS / CV326/141487 / B08485005 / 27,54 EUR');
    const papel = Buffer.from(await pdf.save());
    const datos = {
      proveedor:'SERHS Distribució i Logística, S.L.', nif_proveedor:'B70799135',
      nif_receptor:'B70799135', numero_factura:'CV326/141487', tipo:'albaran',
      fecha:'2026-11-27', base_imponible:25.04, porcentaje_iva:10, cuota_iva:2.50, total:27.54,
    };
    const avisos = [{campo:'nif_proveedor',texto:'El NIF leído pertenece a una empresa propia. Comprueba el NIF del emisor.'}];
    for (const [id, proveedor] of [[3616,datos.proveedor],[3615,'Verduras de prueba']]) {
      await db.run(`INSERT INTO facturas_recepciones (id,clave,hash,local,canal,nombre,mime,estado,resultado,original)
        VALUES (?, ?, ?, ?, 'WhatsApp','original.pdf','application/pdf','revision',?::jsonb,?)`,
      [id,'clave-'+id,'hash-'+id,local,JSON.stringify({datos:{...datos,proveedor},avisos}),papel]);
    }
    const archivos = new Map(), avisosUi = [];
    const recepcion = crearRecepcion({
      db, lock: async (_hash, ejecutar) => ejecutar(),
      procesar: async ({buffer, datosAprobados, local: destino}) => {
        const d = datosAprobados;
        assert.equal(d.nif_proveedor, 'B08485005');
        const driveUrl = 'https://archivo.invalid/original';
        const tipo=d.tipo;
        const compra = await db.run(`INSERT INTO facturas (local,proveedor,fecha,numero_factura,drive_url,total,tipo,iva)
          VALUES (?,?,?,?,?,?,?,?::jsonb) RETURNING id`,
          [destino,d.proveedor,d.fecha,d.numero_factura,driveUrl,d.total,tipo,ivaAlRegistrar({...d,tipo},d.iva_desglose)[0]]);
        archivos.set(compra.id,{datos:buffer,mime:'application/pdf'});
        return {facturaId:compra.id,datos:d,driveUrl};
      },
    });
    const consultar = conectarRutas(db, recepcion, archivos);
    assert.equal((await consultar('GET', ruta+'?accion=1', undefined, 'encargado')).code,403);
    const w = abrirPanel(Window, consultar, avisosUi);
    paneles.push(w);
    await w.facCargarRecepciones();
    assert.equal(w.document.querySelector('#facRevisionTitulo').textContent,'Pendientes de revisión · 2');
    w.document.querySelector('[data-act="fac-recepcion-revision"][data-id="3616"]').click();
    await w.apertura;
    assert.equal(w.document.querySelector('#revOriginal')?.dataset.mime,'application/pdf',avisosUi.join('\n') || w.document.querySelector('#revOriginal')?.textContent);
    const modal = w.document.querySelector('.modal-ov');
    assert.equal(modal.querySelector('#revTipo').value,'albaran');
    modal.querySelector('#rev-nif_proveedor').value = 'B08485005';
    modal.querySelector('#revConfirmado').checked = true;
    const pasos=[...modal.querySelectorAll('#revForm section h4')].map(e=>e.textContent.trim());
    assert.match(pasos.join(' '),/Quién.*Qué y cuándo.*Para qué local.*Importes/s);
    const registrar=modal.querySelector('button[form="revForm"]');
    assert.equal(registrar.textContent,'Registrar');
    let confirmar;
    const form = modal.querySelector('#revForm');
    const enviar = form.onsubmit;
    form.onsubmit = e => { confirmar = enviar(e); };
    registrar.click();
    assert.ok(confirmar,'El botón debe enviar el formulario real de revisión.');
    await confirmar;
    assert.equal(modal.isConnected,false,avisosUi.join('\n') + modal.querySelector('#revError').textContent);
    w.document.querySelector('[data-act="fac-recepcion-revision"][data-id="3615"]').click();
    await w.apertura;
    assert.match(w.document.querySelector('.fac-review-heading').textContent,/Verduras de prueba/);
    assert.equal(w.document.querySelector('#facRevisionTitulo').textContent,'Pendientes de revisión · 1');
    assert.equal((await db.get('SELECT estado FROM facturas_recepciones WHERE id=3616')).estado,'pendiente');

    await recepcion.reintentar();
    const guardado = await db.get('SELECT estado,resultado FROM facturas_recepciones WHERE id=3616');
    assert.equal(guardado.estado,'registrado');
    assert.equal(Number((await db.get('SELECT total FROM facturas')).total),27.54);
    const descarga = await consultar('GET','/api/facturas/'+guardado.resultado.facturaId+'/archivo');
    await db.run("UPDATE facturas SET local=? WHERE id=?",['Girona',guardado.resultado.facturaId]);
    const rutaArchivo='/api/facturas/'+guardado.resultado.facturaId+'/archivo';
    assert.equal((await consultar('GET',rutaArchivo,undefined,'contabilidad',[])).code,200);
    assert.equal((await consultar('GET',rutaArchivo,undefined,'contabilidad',[local])).code,403);
    await db.run("UPDATE facturas SET local=? WHERE id=?",[local,guardado.resultado.facturaId]);

    assert.deepEqual(descarga.bytes,papel);

    const recarga = abrirPanel(Window, consultar, avisosUi);
    paneles.push(recarga);
    await recarga.facCargarRecepciones();
    assert.equal(recarga.document.querySelector('#facRevisionTitulo').textContent,'Pendientes de revisión · 1');
    assert.equal(recarga.document.querySelector('[data-id="3616"]'),null);
    assert.equal(Number((await db.get('SELECT COUNT(*) AS n FROM facturas')).n),1);
    const casos=[
      {titulo:'Factura',tipo:'factura',total:121,numero:'F-1'},
      {titulo:'Factura',tipo:'factura',total:121,numero:'F-2',refs:['CV326/141487']},
      {titulo:'Abono',tipo:'factura',total:121,numero:'AB-3'},
      {titulo:'Factura simplificada',tipo:'ticket',total:121,numero:'TK-4',proveedor:'Supermercado de prueba'},
      {titulo:'Recibo',tipo:'otro',total:108,numero:'S-5',sinIva:true}
    ];
    await db.run('INSERT INTO facturas_proveedor_fichas VALUES (?, ?::jsonb)',['Supermercado de prueba','{"factura_tickets_mensual":"si"}']);
    for(const [i,c] of casos.entries()){
      const id=3700+i;
      const factura={...datos,titulo_documento:c.titulo,tipo:c.tipo,numero_factura:c.numero,nif_proveedor:'B08485005',
        proveedor:c.proveedor||'Proveedor de prueba',base_imponible:100,cuota_iva:c.sinIva?null:21,porcentaje_iva:c.sinIva?null:21,
        otros_cargos:c.sinIva?8:null,total:c.total,referencias_albaranes:c.refs||[],
        iva_desglose:c.sinIva?[]:[{tipo:21,base:100,cuota:21}]};
      await db.run(`INSERT INTO facturas_recepciones (id,clave,hash,local,canal,nombre,mime,estado,resultado,original)
        VALUES (?, ?, ?, ?, 'Manual','original.pdf','application/pdf','revision',?::jsonb,?)`,
       [id,'prueba-'+id,'prueba-'+id,local,JSON.stringify({datos:factura}),papel]);
      await recarga.facRevisionRecepcion(id);
      const hoja=[...recarga.document.querySelectorAll('.modal-ov')].at(-1);
      if(c.sinIva)[...hoja.querySelectorAll('button')].find(btn=>btn.textContent==='Sin IVA').click();
      if(c.refs)assert.equal(hoja.querySelector('#revReferencias').value,c.refs[0]);
      hoja.querySelector('#revConfirmado').checked=true;
      const formPrueba=hoja.querySelector('#revForm');
      await formPrueba.onsubmit({preventDefault(){},submitter:hoja.querySelector('button[form="revForm"]')});
      assert.equal(hoja.isConnected,false,hoja.querySelector('#revError').textContent);
      await recepcion.reintentar();
      const f=await db.get('SELECT total,tipo,iva FROM facturas WHERE numero_factura=?',[c.numero]);
      assert.equal(Number(f.total),c.titulo==='Abono'?-121:c.total);
      assert.equal(f.tipo,c.tipo);
      assert.equal(f.iva[0].cuota,c.sinIva?0:c.titulo==='Abono'?-21:21);
    }
  } finally {
    for (const w of paneles) w.happyDOM.abort();
    await db.fin();
  }
});
