import {isDeepStrictEqual} from 'node:util';
import { compararLecturas, datosRevision } from './validacion-lectura.js';
import { clasificarRevision } from './motivos-revision.js';
import { esAvisoDescuadreTotal } from './avisos-vigentes.js';
import { cuadraTotal } from './coherencia.js';
import { esNifPropio, nifValido, normNif } from './emisor.js';

const campoAviso = aviso => aviso.campo || aviso.clave;
const esDesacuerdo = aviso => /^Las dos lecturas no coinciden en |^Las lecturas no coinciden en el desglose de IVA[.]$/.test(aviso.texto || '');
const iguales = (a,b) => isDeepStrictEqual(a ?? null,b ?? null);
const camposTotal = ['base_imponible','cuota_iva','total','retencion','recargo_equivalencia','otros_cargos'];

const nifAusente = 'Falta el NIF del proveedor.';
const avisosFormatoNif = new Set([
  'Revisa el identificador fiscal del proveedor (puede ser extranjero).',
  'El NIF del proveedor tiene un formato o dígito de control no válido.'
]);

function avisosNifVigentes(avisos, valor) {
  const nif = normNif(valor);
  let mostrado = false;
  return avisos.flatMap(a => {
    if(nif && !esNifPropio(nif) && /^(?:El proveedor coincide con una de nuestras empresas|El emisor coincide con una empresa propia|El NIF leído pertenece a una empresa propia|Emisor y destinatario tienen el mismo NIF)/.test(a.texto||''))return [];
    if (campoAviso(a) !== 'nif_proveedor' || (a.texto !== nifAusente && !avisosFormatoNif.has(a.texto))) return [a];
    if (mostrado || nifValido(nif)) return [];
    mostrado = true;
    return [{...a, texto: nif ? 'Comprueba el identificador fiscal del emisor en el original.' : nifAusente}];
  });
}

function discrepancias(resultado) {
  const primera = resultado.contraste?.primera || resultado.datos;
  const segunda = resultado.contraste?.segunda || resultado.segunda;
  if (!primera || !segunda) return [];
  return compararLecturas(primera, segunda).filter(esDesacuerdo).map(({campo}) => ({
    campo, primera: primera[campo] ?? null, segunda: segunda[campo] ?? null
  }));
}

export function guardarCorreccionRecepcion(resultado = {}, cambios, { local, reparto, campos, autor, fecha, incompleto=false }) {
  resultado ||= {};
  const previo = resultado.borrador || {};
  const anterior = previo.datos || resultado.datos;
  const datos = incompleto ? Object.entries(cambios).reduce((d,[campo,valor])=>{
    try{return datosRevision(d,{[campo]:valor});}catch{return d;}
  },anterior || {}) : datosRevision(anterior,cambios);
  if (local !== undefined) datos.local = local;
  if (campos !== undefined && (!Array.isArray(campos) || campos.length > 30)) {
    throw new Error('Selección de lecturas no válida.');
  }
  const decisiones = (campos || []).filter(campo => Object.hasOwn(cambios,campo));
  const confirmaciones = {};
  for (const {campo} of discrepancias(resultado)) {
    const anterior = previo.confirmaciones?.[campo];
    if (decisiones.includes(campo)) {
      confirmaciones[campo] = { valor: datos[campo] ?? null, autor, fecha };
    } else if (anterior && iguales(anterior.valor,datos[campo])) confirmaciones[campo] = anterior;
  }
  return {...previo, datos, autor, fecha, confirmaciones, ...(reparto===undefined?{}:{reparto}),
    ...(camposTotal.some(k=>Object.hasOwn(cambios,k)) || Object.hasOwn(cambios,'iva_desglose') ? {importesGuardados:true} : {}),
    ...(local === undefined ? {} : {local, localConfirmado:{autor,fecha}})};
}

export function conLecturasComprobadas(datos, confirmaciones={}) {
  if (!Array.isArray(datos.campos_dudosos)) return datos;
  return {...datos, campos_dudosos:datos.campos_dudosos.filter(campo=>
    !confirmaciones[campo] || !iguales(confirmaciones[campo].valor,datos[campo]))};
}

export function verCorreccionRecepcion(f) {
  const resultado = f.resultado || {};
  const borrador = resultado.borrador || {};
  const datos = borrador.datos || resultado.datos || {};
  const lecturas = discrepancias(resultado).map(l => ({
    ...l, confirmada: Boolean(borrador.confirmaciones?.[l.campo])
      && iguales(borrador.confirmaciones[l.campo].valor,datos[l.campo])
  }));
  const confirmadas = new Set(lecturas.filter(l=>l.confirmada).map(l=>l.campo));
  const localConfirmado = borrador.localConfirmado && borrador.local === datos.local;
  const totalCorregido = borrador.importesGuardados
    && camposTotal.slice(0,3).every(k=>Number.isFinite(datos[k])) && !cuadraTotal(datos);
  const avisos = avisosNifVigentes(resultado.avisos || [],datos.nif_proveedor).filter(a => {
    const campo = campoAviso(a);
    if (localConfirmado && campo === 'local') return false;
    if (confirmadas.has(campo) && (esDesacuerdo(a) || a.texto === 'La lectura señala dudas en este campo.')) return false;
    return !(totalCorregido && (campo === 'descuadre_total' || esAvisoDescuadreTotal(a.texto)));
  });
  const auto = resultado.autoRevision;
  const autoRevision = (localConfirmado && auto?.campo === 'local')
    || (totalCorregido && esAvisoDescuadreTotal(auto?.motivo)) ? undefined : auto;
  const revision = clasificarRevision({...f, local: localConfirmado ? borrador.local : f.local,
    resultado: {...resultado, datos, avisos, autoRevision}});
  if (revision.principal === 'datos' && !avisos.length && (localConfirmado || confirmadas.size || totalCorregido)) {
    revision.titulo = 'Pendiente de registrar';
    revision.accion = 'Comprueba los datos restantes y registra el documento.';
  }
  return {datos, avisos, lecturas, revision, localConfirmado: Boolean(localConfirmado)};
}
