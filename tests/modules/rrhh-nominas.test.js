import test from 'node:test';
import assert from 'node:assert/strict';
import { leerNominas, cotejarNominas } from '../../src/modules/rrhh/nominas-lectura.js';
import { leerTextoNominas } from '../../src/modules/rrhh/nominas-pdf.js';
import { proponerPagosNomina } from '../../src/modules/rrhh/nominas-banco.js';
import { configurarPerfilesNominas, permisoNominas, registrarAnalisisNominas, resumenNominasVisible } from '../../src/modules/rrhh/nominas-panel.js';
import { cotejarObligacion, leerDetalleRemesaCSV, leerDetalleRemesaPDF, leerDetalleNorma3414 } from '../../src/modules/rrhh/nominas-remesas.js';
import { correspondeNominas } from '../../src/modules/rrhh/nominas-entrada.js';

const reciboA = `197 004
EMPRESA                            TRABAJADOR
Empresa de ejemplo                 Persona de ejemplo
C.I.F. B70799135
N.I.F.: 12345678Z
Período de Liquidación Octubre de 2026
A. TOTAL DEVENGADO   1.000,00
B. TOTAL A DEDUCIR     200,00
LIQUIDO TOTAL A PERCIBIR   800,00
Coste Total Empresa      1.250,00`;
const resumenA = `Empresa   197   B70799135
Proceso   Octubre 2026
Totalización: Ct. 4
Empleado 004
TOTAL DEVENGOS   1.000,00   1.000,00   1.000,00
TOTAL RETENCIÓN    200,00     200,00     200,00
TOTAL LÍQUIDO      800,00     800,00     800,00
TOTAL            1.250,00   1.250,00   1.250,00`;
const reciboB = (fiscal,ccc) => `Treballador/a   Persona de ejemplo
NIF/CIF   ${fiscal}   NIF: 12345678Z   Codi treb. 5
Codi compte cotització ${ccc}
Període de liquidació  Octubre 2026
Total meritat   1.000,00
Total a deduir    200,00
Líquid total a percebre 800,00`;

test('coteja por empresa, valida el coste y conserva el subcentro', () => {
  const recibo = leerNominas([reciboA], '197.NOMINES 102026.pdf');
  const resumen = leerNominas([resumenA], '197.RESUM NOMINES 102026.pdf');
  const { resultados, avisos } = cotejarNominas([recibo,resumen,recibo]);
  assert.equal(avisos.length, 1);
  assert.match(avisos[0].motivo, /repetida/);
  assert.deepEqual(resultados[0].avisos, []);
  assert.equal(resultados[0].liquido, 80_000);
  assert.equal(resultados[0].coste, 125_000);
  assert.equal(resultados[0].recibos[0].subcentro, 'La Cooperativa');
  assert.equal(recibo.documentos[0].local, null);
});

test('detecta el periodo impreso y conserva el descuadre frente al resumen', () => {
  const alterado = reciboA.replace('200,00','201,00').replace('800,00','799,00');
  const archivo = leerNominas([alterado], '197.NOMINES 092026.pdf');
  assert.match(archivo.avisos[0].motivo, /no coinciden/);
  const { resultados } = cotejarNominas([archivo,leerNominas([resumenA],'resumen.pdf')]);
  assert.equal(resultados[0].periodo,'2026-10');
  assert.equal(resultados[0].liquido,79_900);
  assert.match(resultados[0].avisos.join(' '),/no cuadra con los recibos/);
});

test('separa empresas por página y señala los CCC no asignados', () => {
  const { documentos, avisos } = leerNominas([
    reciboB('46533801V','08 135679481'),
    reciboB('46535781L','08 102037962'),
    reciboB('46535781L','08 123456789'),
  ],'Nomina_10-2026.pdf');
  assert.equal(documentos.length,3);
  assert.deepEqual(documentos.map(d=>d.local),['Can Mateu','La Tapa Ibérica',null]);
  assert.deepEqual(avisos.map(a=>a.motivo),['CCC sin local asignado']);
});

test('rechaza un archivo que no es PDF antes de invocar el lector', async () => {
  await assert.rejects(leerTextoNominas(Buffer.from('texto')), /debe ser un PDF/);
});

test('propone pagos parciales con un alias comprobado y nunca por importe solo', () => {
  const recibos = [
    {nif:'12345678Z',nombre:'Persona de ejemplo',liquido:146187},
    {nif:'00000000T',nombre:'Otra persona',liquido:146187},
  ];
  const nomina = {periodo:'2026-10',fiscal:'B70799135',recibos};
  const entrada = {fiscal:nomina.fiscal,fecha:'2026-11-03'};
  const movimientos = [
    {...entrada,id:1,concepto:'NOMINA OCTUBRE KE',importe:-46187},
    {...entrada,id:2,concepto:'NÓMINA Octubre KE',importe:-50000},
    {...entrada,id:3,concepto:'NOMINA OCTUBRE KE',importe:-50000},
    {...entrada,id:4,concepto:'NOMINA OCTUBRE AB',importe:-146187},
    {...entrada,id:5,concepto:'PAG NOMINAS',importe:-900000},
    {...entrada,id:6,fiscal:'46533801V',concepto:'NOMINA OCTUBRE KE',importe:-146187},
  ];
  const propuestas = proponerPagosNomina(nomina,movimientos,new Map([['KE','12345678Z']]));
  assert.deepEqual(propuestas.map(p=>[p.ids,p.estado]),[
    [[1,2,3],'propuesta'],[[4],'identidad por verificar'],[[5],'falta detalle de remesa'],
  ]);
  assert.equal(propuestas[1].coincidenciasPorImporte,2);
  assert.equal(Object.hasOwn(propuestas[1],'nif'),false);
});

test('Nóminas distingue cuentas de Dirección autorizadas, administración y encargados', () => {
  const perfiles = {direccion:['direccion-ejemplo'],administracion:['admin-ejemplo']};
  assert.equal(permisoNominas({username:'Direccion-ejemplo',rol:'direccion'},perfiles),'direccion');
  assert.equal(permisoNominas({username:'admin-ejemplo',rol:'contabilidad'},perfiles),'administracion');
  assert.equal(permisoNominas({username:'admin-ejemplo',rol:'encargado'},perfiles),null);
  assert.equal(permisoNominas({username:'otro',rol:'direccion'},perfiles),null);
  const {resultados,avisos} = cotejarNominas([leerNominas([reciboA],'prueba.pdf')]);
  const vista = resumenNominasVisible({resultados,avisos},'administracion');
  assert.equal(vista.meses[0].liquido,null);
  assert.equal(vista.meses[0].trabajadores,1);
  assert.doesNotMatch(JSON.stringify(vista), /12345678Z|Persona de ejemplo/);
});

test("la cuenta Contabilidad entra en administración de Nóminas y se respeta la selección de módulos", () => {
  const perfiles = configurarPerfilesNominas({administracion:" Silvia, Otra-administradora "});
  const cuenta = {username:"Contabilidad",rol:"contabilidad"};
  assert.equal(permisoNominas(cuenta,perfiles),"administracion");
  assert.equal(permisoNominas({...cuenta,modulos:["facturas","nominas"]},perfiles),"administracion");
  assert.equal(permisoNominas({...cuenta,modulos:["facturas"]},perfiles),null);
  assert.equal(permisoNominas({...cuenta,rol:"encargado"},perfiles),null);
  assert.equal(permisoNominas({...cuenta,rol:"direccion"},perfiles),null);
  assert.equal(permisoNominas({...cuenta,username:"silvia"},perfiles),"administracion");
  assert.equal(permisoNominas({...cuenta,username:"otra-administradora"},perfiles),"administracion");
});

test('comprueba permisos actuales antes de aceptar el PDF', async () => {
  const app = {get(){},post(ruta,...manejadores){this.manejadores = manejadores;}};
  registrarAnalisisNominas(app,{
    auth(){},upload:{array(){throw new Error('No debe leer ningún fichero');}},
    perfiles:{direccion:['baja-ejemplo']},usuarioActual:async()=>null,
  });
  let status, cache, cuerpo;
  const res = {
    set(k,v){cache=v;},
    status(n){status=n;return this;},
    json(d){cuerpo=d;},
  };
  await app.manejadores[1]({user:{id:123}},res,()=>assert.fail('El usuario dado de baja no puede continuar'));
  assert.equal(status,403);
  assert.equal(cache,'no-store');
  assert.equal(cuerpo.ok,false);
});

test('distingue por el contenido y retiene un PDF con nombre de nómina aunque el texto sea desconocido', async()=>{
  assert.equal(await correspondeNominas({nombre:'archivo.pdf',pdf:Buffer.from('%PDF-')},async()=>[reciboA]),true);
  assert.equal(await correspondeNominas({nombre:'Factura.pdf',pdf:Buffer.from('%PDF-')},async()=>['Factura ordinaria']),false);
  assert.equal(await correspondeNominas({nombre:'NOMINES.pdf',pdf:Buffer.from('%PDF-')},async()=>['desconocido']),true);
});

test('un cuadre exige importes reales y conserva la diferencia de la obligación',()=>{
  assert.equal(cotejarObligacion({esperado:null,movimientos:[{importe:-1200}]}).estado,'falta desglose de nómina');
  assert.equal(cotejarObligacion({esperado:1200,movimientos:[]}).estado,'falta justificante bancario');
  assert.equal(cotejarObligacion({esperado:1200,movimientos:[{importe:-1199}]}).diferencia,-1);
  assert.equal(leerDetalleRemesaCSV('NIF;Importe\n12345678Z;890,15')[0].importe,89015);
});

test('lee el detalle PDF por línea y verifica el total y registros de Norma 34.14',()=>{
  const iban='ES9121000418450200051332';
  const fila=leerDetalleRemesaPDF(['Detalle de remesa\nPERSONA PRUEBA '+iban+'  800,00'])[0];
  assert.equal(fila.importe,80000);
  assert.equal(fila.iban,iban);
  const plazas=n=>' '.repeat(n);
  const registro='03SCT34145002'+plazas(35)+'A'+iban.padEnd(34)+'00000080000'+'3'+plazas(11)+'PERSONA PRUEBA';
  const a=['01ORD1','02SCT2',registro,'04SCT00000000000080000','99ORD00000000000080000000000010000000005'];
  assert.equal(leerDetalleNorma3414(a.map(s=>s.padEnd(600)).join('\r\n'))[0].importe,80000);
  assert.throws(()=>leerDetalleNorma3414(a.map(s=>s.replace('80000','81000').padEnd(600)).slice(0,-1).join('\n')),/fichero Norma/);
});

test('si el recibo no imprime el coste de empresa, se toma del resumen', () => {
  const sinCoste = reciboA.replace(/\nCoste Total Empresa.*$/m, '');
  const { resultados } = cotejarNominas([leerNominas([sinCoste], '197.NOMINES 102026.pdf'), leerNominas([resumenA], 'resumen.pdf')]);
  assert.equal(resultados[0].coste, 125_000);
  assert.equal(resultados[0].recibos[0].coste, 125_000);
  assert.doesNotMatch(resultados[0].avisos.join(' '), /no cuadra con los recibos/);
});

test("visto bueno: Nerea entra solo a revisar y enviar los recibos; al resto de Nóminas, no", async () => {
  const perfiles = configurarPerfilesNominas({});
  assert.equal(permisoNominas({ username: "Nerea", rol: "rrhh" }, perfiles), "visto_bueno");
  for (const u of [{ username: "otra", rol: "rrhh" }, { username: "nerea", rol: "encargado" }]) assert.equal(permisoNominas(u, perfiles), null);
  const rutas = {}, app = {}; for (const m of ["get", "post", "put", "delete", "patch"]) app[m] = (r, ...f) => { rutas[m + " " + r] = f; };
  let quien; const pasa = (_q, _s, n) => n();
  registrarAnalisisNominas(app, { auth: pasa, upload: { single: () => pasa, array: () => pasa }, perfiles, hoy: () => "2026-12-28", usuarioActual: async () => quien,
    archivo: new Proxy({}, { get: () => async () => [] }), trabajadores: async () => [], ignorados: async () => [],
    reparto: { plan: async () => ({ nuevos: [], sinFicha: [] }), enviadas: async () => [], repartir: async () => ({}), retirar: async () => ({}), ver: async () => "" } });
  const llama = async (ruta) => {
    let http = 200; const res = { set() { return res; }, type() { return res; }, status(n) { http = n; return res; }, json() {}, send() {} };
    const req = { user: { id: 1 }, body: {}, query: {}, params: { id: "1", pagina: "1" } };
    for (const f of rutas[ruta]) { let sigue = false; await f(req, res, () => { sigue = true; }); if (!sigue) break; }
    return http;
  };
  quien = { username: "nerea", rol: "rrhh" };
  const abiertas = []; for (const r of Object.keys(rutas)) if (await llama(r) !== 403) abiertas.push(r);
  assert.deepEqual(abiertas.sort(), ["get /api/rrhh/nominas/analizar", "get /api/rrhh/nominas/reparto", "get /api/rrhh/nominas/reparto/pdf/:id/:pagina", "post /api/rrhh/nominas/reparto", "post /api/rrhh/nominas/reparto/retirar"]);
  quien = { username: "silvia", rol: "contabilidad" };
  for (const r of abiertas.filter((x) => x.includes("reparto"))) assert.equal(await llama(r), 403, r);
});
