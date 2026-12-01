import test from 'node:test';
import assert from 'node:assert/strict';
import {reglaPagoDireccion,pagoDireccionAlta,condicionesPagoDireccion} from '../../src/modules/facturas/pago-direccion.js';
import {cargoPrevisible} from '../../src/modules/facturas/pagos-fase1.js';
import {coberturaExtractos} from '../../src/modules/bancos/cobertura.js';

const kiku={proveedor:'Kiku, S.L.U.',nif:'B17111386',fecha:'2026-11-23',tipo:'factura',total:450.42};
test('la regla de Kiku cambia por titular y local, y conserva las notas del original',()=>{
 const tribeca={...kiku,empresa:'Mateu Del Amor Salinas',local:'Tribeca - Palafolls'};
 const canMateu={...kiku,empresa:'Pilar Ayllón Torres',local:'Can Mateu - Tordera'};
 const botiga={...canMateu,local:"Botiga d'en Mateu - Tordera"};
 assert.equal(reglaPagoDireccion(tribeca).medio,'efectivo');
 assert.equal(reglaPagoDireccion(canMateu).medio,'banco');
 assert.equal(reglaPagoDireccion(botiga).medio,'efectivo');
 assert.equal(reglaPagoDireccion({...canMateu,fecha:'2026-10-25'}),null);
 assert.equal(reglaPagoDireccion({...canMateu,empresa:'Del Amor Uriel SLU'}),null);
 assert.equal(reglaPagoDireccion({...canMateu,nif:'B70799135'}),null);
 assert.equal(pagoDireccionAlta({...tribeca,dup_estado:'duda'},reglaPagoDireccion(tribeca)),null);
 const pago=pagoDireccionAlta(tribeca,reglaPagoDireccion(tribeca),{impreso:'REBUT BANCARI 4 DIES.'});
 assert.equal(pago.fecha_pago,'2026-11-23');
 assert.match(pago.nota,/aplicada: efectivo/);
 assert.equal(cargoPrevisible(tribeca,condicionesPagoDireccion(reglaPagoDireccion(tribeca))),false);
 const regla=reglaPagoDireccion(canMateu);
 assert.equal(pagoDireccionAlta(canMateu,regla,{vencimiento:'2026-12-01'}).vencimiento,'2026-12-01');
 assert.equal(pagoDireccionAlta(canMateu,regla,{vencimiento:'2026-12-15'}).vencimiento,'2026-12-15');
 assert.equal(pagoDireccionAlta(canMateu,regla).vencimiento,null);
 assert.equal(cargoPrevisible(canMateu,condicionesPagoDireccion(regla)),true);
});
test('Sanz Calvo y TPV Solutions aplican solo la regla correspondiente',()=>{
 const f={...kiku,empresa:'Pilar Ayllón Torres',local:'Can Mateu - Tordera'};
 assert.equal(reglaPagoDireccion({...f,proveedor:'SANZ CALVO S.L.',nif:'B26545764'}).medio,'banco');
 const tpv={...f,proveedor:'TPV Solutions',nif:'B26545764'};
 assert.equal(reglaPagoDireccion(tpv).mensual,false);
 const t={...f,proveedor:'TPV SOLUTIONS CORP SL',nif:'B55089411'};
 assert.equal(pagoDireccionAlta(t,reglaPagoDireccion(t)).vencimiento,'2026-12-15');
});
test('un extracto confirmado antiguo muestra cobertura y los huecos parten de noviembre',()=>{
 const sep=coberturaExtractos([{desde:'2026-07-29',hasta:'2026-12-01'}],'2026-09-01','2026-09-30');
 assert.deepEqual(sep,[{desde:'2026-09-01',hasta:'2026-09-30',cubierto:true}]);
 assert.deepEqual(coberturaExtractos([],'2026-11-01','2026-12-01'),
  [{desde:'2026-11-01',hasta:'2026-12-01',cubierto:false}]);
});
