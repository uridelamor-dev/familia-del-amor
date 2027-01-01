import { before, after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { conEsquema, disponible, motivoSalto } from '../helpers/pgtmp.js';
import { crearArchivoNominas, NOMINAS_SCHEMA } from '../../src/modules/rrhh/nominas-archivo.js';

const pagina = `197 004
EMPRESA                            TRABAJADOR
Empresa de ejemplo                 Persona de ejemplo
C.I.F. B70799135
N.I.F.: 12345678Z
Período de Liquidación Octubre de 2026
A. TOTAL DEVENGADO   1.000,00
B. TOTAL A DEDUCIR     200,00
LIQUIDO TOTAL A PERCIBIR   800,00
Coste Total Empresa      1.250,00`;
const pdf=Buffer.from('%PDF- archivo de prueba');
const actor='direccion-ejemplo';

describe('Archivo privado de Nóminas', {skip:await disponible()?false:motivoSalto()}, ()=>{
  let base, archivo;
  before(async()=>{
    base=await conEsquema();
    await base.raw(NOMINAS_SCHEMA);
    await base.raw(NOMINAS_SCHEMA);
    archivo=crearArchivoNominas({pool:{query:base.raw,connect:async()=>({query:base.raw,release(){}})},
      clave:Buffer.alloc(32,7).toString('base64'),hoy:()=> '2026-12-01',resolverCargo:async()=>80000,
      movimientosCuadre:async()=>[{id:77,fecha:'2026-10-30',empresa:'Del Amor Uriel SLU',importe:-90000,concepto:'TRANSFERENCIA A PERSONA DE EJEMPLO'}],
      separar:async(_pdf,paginas)=>new Map(paginas.map(n=>[n,Buffer.from('%PDF- recibo aislado')])),
      leer:async b=>[b.includes('alternativo')?pagina.replace('Persona de ejemplo','Nombre alternativo'):
        b.includes('titular ajeno')?pagina.replace('B70799135','B11111111'):pagina]});
  });
  after(()=>base?.fin());
  test('deduplica el original entre canales, conserva la revisión y protege el contenido',async()=>{
    const r=await archivo.agregar([{pdf,nombre:'Nomina 102026.pdf'}],{actor,canal:'manual'});
    assert.equal(r.nuevos.length,1);
    const repetido=await archivo.agregar([{pdf,nombre:'Otro.pdf'}],{actor:'email:ejemplo',canal:'email'});
    assert.equal(repetido.nuevos.length,0);
    assert.match(repetido.avisos[0].motivo,/ya archivado/);
    const repetidoTexto=await archivo.agregar([{pdf:Buffer.from('%PDF- distinto envoltorio'),nombre:'Reenvio.pdf'}],{actor,canal:'whatsapp'});
    assert.equal(repetidoTexto.nuevos.length,0);
    assert.match(r.pendientes[0].motivo,/Primera documentación/);
    await archivo.aceptarPeriodo(r.nuevos[0],actor);
    const mes=(await archivo.listar(actor)).resultados[0];
    assert.equal(mes.porPersona.get('12345678Z'),90000);
    assert.equal(mes.enBanco,0);
    assert.equal(mes.recibosCotejados,0);
    const alternativa=await archivo.agregar([{pdf:Buffer.from('%PDF- alternativo'),nombre:'Nomina 102026.pdf'}],{actor,canal:'manual'});
    assert.equal(alternativa.resultados[0].recibos.length,1);
    assert.match(alternativa.resultados[0].avisos.join(' '),/versión alternativa/);
    const filas=(await base.raw('SELECT original,versiones FROM nominas_archivo')).rows;
    assert.equal(filas.length,2);
    assert.ok(filas.every(f=>!f.original.includes('%PDF-')&&!f.versiones.includes('12345678Z')));
    assert.deepEqual(await archivo.original(r.nuevos[0],actor),pdf);
    assert.deepEqual(await archivo.reciboPdf(r.nuevos[0],1,actor),Buffer.from('%PDF- recibo aislado'));
    await assert.rejects(archivo.reciboPdf(r.nuevos[0],2,actor),/Recibo no encontrado/);
    assert.ok(!(await base.raw('SELECT contenido FROM nominas_recibos_pdf LIMIT 1')).rows[0].contenido.includes('%PDF-'));
    const ficha=await archivo.ficha('12345678Z',actor);
    assert.equal(ficha.recibos.length,1);
    assert.equal(ficha.historial.length,2);
    const iban='ES9121000418450200051332';
    await assert.rejects(archivo.proponerIban('12345678Z',iban.slice(0,-1)+'7',actor),/no supera la validación/);
    await archivo.proponerIban('12345678Z',iban,actor);
    const propuesta=(await archivo.ficha('12345678Z',actor)).iban;
    assert.equal(propuesta.ultimos,null);
    assert.equal(propuesta.pendiente,iban);
    const csv='Beneficiario;IBAN;Importe\nPersona de ejemplo;'+iban+';800,00';
    const sinVigente=await archivo.revisarRemesa({fiscal:'B70799135',periodo:'2026-10',movimiento:9001,csv},actor);
    assert.equal(sinVigente.porIdentificar,1);
    await archivo.aprobarIban('12345678Z',propuesta.revision,actor);
    const vigente=(await archivo.ficha('12345678Z',actor)).iban;
    assert.equal(vigente.ultimos,iban.slice(-4));
    const conVigente=await archivo.revisarRemesa({fiscal:'B70799135',periodo:'2026-10',movimiento:9002,csv},actor);
    assert.equal(conVigente.estado,'propuesta de remesa');
    await archivo.elegirVersion({nif:'12345678Z',archivoId:alternativa.nuevos[0],pagina:1},actor);
    assert.equal((await archivo.ficha('12345678Z',actor)).nombre,'Nombre alternativo');
    await assert.rejects(archivo.cambiarCierre({fiscal:'B70799135',periodo:'2026-10',cerrar:true},actor),/Falta resumen/);
    assert.equal((await base.raw('SELECT * FROM nominas_control')).rows.length,0);
    const ajeno=await archivo.agregar([{pdf:Buffer.from('%PDF- titular ajeno'),nombre:'NOMINES.pdf'}],{actor,canal:'email'});
    assert.equal(ajeno.resultados.length,1);
    assert.equal(ajeno.pendientes.find(p=>p.id===ajeno.nuevos[0]).admitePeriodo,false);
  });
});

describe('Nóminas: lo que no se entendió se vuelve a leer, y lo que no es nómina se aparta', {skip:await disponible()?false:motivoSalto()}, ()=>{
  let base, archivo, sabe=false;
  const clave=Buffer.alloc(32,7).toString('base64');
  before(async()=>{
    base=await conEsquema(); await base.raw(NOMINAS_SCHEMA);
    archivo=crearArchivoNominas({pool:{query:base.raw,connect:async()=>({query:base.raw,release(){}})},clave,hoy:()=>'2026-12-01',
      separar:async(_p,ps)=>new Map(ps.map(n=>[n,Buffer.from('%PDF- uno')])),
      leer:async b=>b.includes('carta')?['Una carta cualquiera']:[sabe?pagina:pagina.replace('800,00','')]});
  });
  after(()=>base?.fin());
  test('un PDF que se aprende a leer pasa a esperar confirmación: nunca entra solo',async()=>{
    const r=await archivo.agregar([{pdf:Buffer.from('%PDF- roto'),nombre:'a.pdf'},{pdf:Buffer.from('%PDF- carta'),nombre:'b.pdf'}],{actor,canal:'email'});
    assert.deepEqual(r.porArchivo.map(x=>x.estado),['no_leido','no_leido']);
    assert.deepEqual(r.pendientes.map(p=>p.admitePeriodo),[false,false]);
    assert.equal(r.pendientes[0].detalle[0].pagina,1);
    sabe=true;
    assert.deepEqual(await archivo.releer(),{mirados:0,leidos:0},'con el mismo lector no se repite');
    await base.raw("UPDATE nominas_archivo SET lector=NULL");
    assert.deepEqual(await archivo.releer(),{mirados:2,leidos:1});
    const l=await archivo.listar(actor), p=l.pendientes.find(x=>x.admitePeriodo);
    assert.deepEqual(p.partes,[{empresa:'Del Amor Uriel SLU',periodo:'2026-10',recibos:1,resumen:false}]);
    assert.equal((await archivo.recibosAceptados()).length,0);
    await archivo.aceptarPeriodo(p.id,actor);
    assert.equal((await archivo.recibosAceptados()).length,1);
  });
  test('apartar no borra y se puede devolver; lo ya aceptado no se aparta',async()=>{
    const p=(await archivo.listar(actor)).pendientes[0];
    await archivo.apartar(p.id,actor);
    assert.equal((await archivo.listar(actor)).pendientes.length,0);
    assert.deepEqual((await archivo.apartados()).map(x=>x.id),[String(p.id)]);
    assert.equal((await base.raw('SELECT count(*)::int AS n FROM nominas_archivo')).rows[0].n,2);
    await archivo.apartar(p.id,actor,false);
    assert.equal((await archivo.listar(actor)).pendientes.length,1);
    const ya=(await base.raw('SELECT id FROM nominas_archivo WHERE revision IS NULL')).rows[0].id;
    await assert.rejects(archivo.apartar(ya,actor),/ya no está por revisar/);
  });
});
