import {nifTitularAuto} from './autoregistro-identidad.js';
import { claveProveedor } from './categorias.js';
import { esNifPropio, nifValido, nifConFormatoProveedor, normNif } from './emisor.js';

export const ALIAS_COMERCIALES = [
 ['Vila Foods', 'CARNS VILA S.L.', 'B17391384'],
 ['Gros Mercat', 'Transgourmet Ibérica', 'A17371758'],
 ['Draper', 'Industrias Lindamer', 'B17016718'],
 ['BALLOD','BODEGAS BELLOD S.L.','B08716300'],
 ['BODEGAS BELLOD','BODEGAS BELLOD S.L.','B08716300'],
 ['Ofart','Ofiart','B55122840'],
 ['Ofiart','Ofiart','B55122840'],
 ['Folder','Ofiart','B55122840'],
 ['SALVI','PAPELES SALVI, S.A.','A08766974'],
 ['PAPELES SALVI','PAPELES SALVI, S.A.','A08766974'],
 ['GROS MERCAT LLORET DEL MAR','Transgourmet Ibérica','A17371758'],
 ['CEREZÓ','Jamón Cerezo','B60599461'],
 ['Jamón Cerezo','Jamón Cerezo','B60599461'],
 ['Nova Costasalt','Nova Costasalt','B17070327'],
 ['Electroahorro','ALMON 2010 S.L.','B55086920'],
 ['Can Kiku','Kiku',null],
 ['Ferrer Wines','Cavas J.Hill',null],
 ['Germans Caus','Xarcaiba',null],
 ['Virutas Branco','Virutas Branco','B44580496'],
].map(([alias,proveedor,nif])=>({alias,proveedor,nif,clave:claveProveedor(alias)}));

export const CORRECCIONES_MAESTRO = Object.freeze([
 ['bellod','BODEGAS BELLOD S.L.','B08716300',['BALLOD','BODEGAS BELLOD S.L.']],
 ['ofiart','Ofiart','B55122840',['Ofart','Ofiart','Folder']],
 ['salvi','PAPELES SALVI, S.A.','A08766974',['SALVI','PAPELES SALVI, S.A.']],
 ['transgourmet','Transgourmet Ibérica','A17371758',['GROS MERCAT LLORET DEL MAR','Gros Mercat','Transgourmet Ibérica']],
 ['cerezo','Jamón Cerezo','B60599461',['CEREZÓ','Jamón Cerezo']],
 ['costasalt','Nova Costasalt','B17070327',['Nova Costasalt']],
].map(([id,proveedor,nif,nombres])=>({id,proveedor,nif,nombres})));

export function nifFichaProveedor({ficha,alias,historicos=[]}={}) {
 const seguro=n=>nifConFormatoProveedor(n)&&!esNifPropio(n);
 const principal=String(ficha || alias || '').trim();
 if(principal)return {nif:seguro(principal)?normNif(principal):'',invalido:seguro(principal)?null:principal};
 const valores=[...new Set(historicos.filter(seguro).map(normNif))];
 return {nif:valores.length===1?valores[0]:'',invalido:historicos.find(n=>n&&!seguro(n))||null,...(valores.length>1?{alternativas:valores}:{})};
}

export const ALIAS_FICHA_SQL = `SELECT claves.alias,COALESCE(NULLIF(datos->>'razon_social',''),clave) AS proveedor,datos->>'nif' AS nif
 FROM facturas_proveedor_fichas
 CROSS JOIN LATERAL regexp_split_to_table(COALESCE(datos->>'alias_comerciales',''), E'[\\n;]+') AS claves(alias)
 WHERE NULLIF(trim(claves.alias),'') IS NOT NULL AND NULLIF(datos->>'nif','') IS NOT NULL`;

export function aplicarAliasComercial(datos, alias=ALIAS_COMERCIALES) {
 const nombre=datos.evidencia_emisor?.nombre_literal||datos.proveedor;
 const coincidencias=alias.filter(a=>claveProveedor(a.alias)===claveProveedor(nombre)&&nifValido(a.nif));
 const nifs=new Set(coincidencias.map(a=>normNif(a.nif)));
 if(nifs.size!==1)return datos;
 const [ficha]=coincidencias;
 const nif=normNif(datos.evidencia_emisor?.nif_literal||datos.nif_proveedor);
 if(nif && nif!==normNif(ficha.nif) && !nifTitularAuto(nif) && nif!=='ESB6059461' && !(ficha.nif==='B17070327'&&nif==='B70190944'))return datos;
 return {...datos,proveedor:nombre,nif_proveedor:normNif(ficha.nif),_aliasComercial:nombre};
}

export function identidadRevisionManual(anterior,cambios,nifFicha) {
 const datos={...cambios};
 const emisor=datos.nif_proveedor ?? anterior.nif_proveedor;
 const receptor=datos.nif_receptor ?? anterior.nif_receptor;
 const titularEmisor=nifTitularAuto(emisor);
 const titularReceptor=nifTitularAuto(receptor);
 if(titularReceptor||titularEmisor)datos.nif_receptor=titularReceptor||titularEmisor;
 if(nifFicha && nifValido(nifFicha) && !nifTitularAuto(nifFicha))datos.nif_proveedor=normNif(nifFicha);
 else if(titularEmisor)datos.nif_proveedor=null;
 return datos;
}

export function aliasConMaestro(fichas) {
 return ALIAS_COMERCIALES.flatMap(a=>{
  if(a.nif)return [a];
  const nifs=[...new Set(fichas.filter(f=>claveProveedor(f.proveedor)===claveProveedor(a.proveedor)&&nifValido(f.nif)&&!nifTitularAuto(f.nif)).map(f=>normNif(f.nif)))];
  return nifs.length===1?[{...a,nif:nifs[0]}]:[];
 });
}
