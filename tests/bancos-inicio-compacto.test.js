import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';

test('Bancos arranca con movimientos y muestra los detalles al abrirlos',async t=>{
 if(!process.env.TEST_HAPPY_DOM_MODULE)return t.skip('sin TEST_HAPPY_DOM_MODULE');
 const {Window}=await import(process.env.TEST_HAPPY_DOM_MODULE);
 const dom=new Window({url:'https://familiadelamor.org/panel/#bancos'});
 try{
  dom.document.body.innerHTML='<main id="view"></main>';
  const cuenta={id:1,empresa:'Empresa de prueba',nombre:'Cuenta principal',banco:'CaixaBank',ultimos4:'1234'};
  const cargo={id:2,fecha:'2026-11-11',concepto:'FACTOR ENERGÍA',importe:-15364,categoria:'Pago a proveedor',revisado:true,fijo:'Factor Energía'};
  const registrado={id:3,fecha:'2026-11-12',concepto:'PROVEEDOR DE PRUEBA',importe:-25800,factura_id:4};
  let matrices=0;
  const apiRaw=async url=>{
   if(url==='/api/bancos')return {cuentas:[cuenta],empresas:[cuenta.empresa],clasificacion:{},tiposFacturaPendiente:['Electricidad']};
   if(url.includes('/estado?')){matrices++;return {data:[{cuenta_id:1,mes:'2026-11',total:2,resueltos:1}]};}
   if(url.includes('/facturas-por-reclamar'))return {data:[{movimiento_id:cargo.id,cuenta_id:1,fecha:cargo.fecha,periodo:'2026-11',proveedor:'Factor Energía',tipo:'Electricidad',importe:cargo.importe,estado:'pendiente'}]};
   return {data:[cargo,registrado],cobertura:[{desde:'2026-11-20',hasta:'2026-11-30',cubierto:false}],importaciones:[]};
  };
  const ctx={document:dom.document,location:dom.location,URLSearchParams,CURRENT:'bancos',apiRaw,esc:String,fechaCorta:s=>s,fechaMesLargo:s=>s,escribirUrl(){},toast:m=>assert.fail(m)};
  const codigo=await readFile(new URL('../public/panel/bancos.js',import.meta.url),'utf8');
  await runInNewContext(codigo+'\nBANCO.mes="2026-11";loadBancos()',ctx);
  const el=id=>dom.document.getElementById(id);
  assert.equal(el('banPendientesPanel').open,false);
  assert.equal(el('banEstadoPanel').open,false);
  assert.ok(el('banMovimientos').compareDocumentPosition(el('banEstadoPanel')) & dom.Node.DOCUMENT_POSITION_FOLLOWING);
  assert.equal(matrices,0);
  assert.match(el('banMovimientos').textContent,/FACTOR ENERGÍA/);
  assert.match(el('banResumen').textContent,/Queda 1 movimiento por revisar/);
  assert.match(el('banCobertura').textContent,/Falta extracto/);
  assert.equal(el('banPendientesTotal').textContent,'1');
  assert.match(el('banFacturasPendientes').textContent,/Factor Energía/);
  el('banEstadoPanel').open=true;await el('banEstadoPanel').ontoggle();
  assert.ok(matrices>=1);assert.match(el('banEstadoCuentas').textContent,/CaixaBank/);
  el('banBuscarMovimientos').value='factor energia';
  el('banBuscarMovimientos').oninput({target:el('banBuscarMovimientos')});
  assert.equal(el('banMovimientos').querySelectorAll('tbody tr').length,1);
 }finally{await dom.close();}
});
