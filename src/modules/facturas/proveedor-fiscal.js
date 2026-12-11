import { claveProveedor } from './categorias.js';
import { esNifPropio, nifValido, normNif } from './emisor.js';

export const ALIAS_COMERCIALES = [
 ['Vila Foods', 'CARNS VILA S.L.', 'B17391384'],
 ['Gros Mercat', 'Transgourmet Ibérica', 'A17371758'],
 ['Draper', 'Industrias Lindamer', 'B17016718'],
].map(([alias,proveedor,nif])=>({alias,proveedor,nif,clave:claveProveedor(alias)}));

export function nifFichaProveedor({ficha,alias,historicos=[]}={}) {
 const seguro=n=>nifValido(n)&&!esNifPropio(n);
 const principal=String(ficha || alias || '').trim();
 if(principal)return {nif:seguro(principal)?normNif(principal):'',invalido:seguro(principal)?null:principal};
 const valores=[...new Set(historicos.filter(seguro).map(normNif))];
 return {nif:valores.length===1?valores[0]:'',invalido:historicos.find(n=>n&&!seguro(n))||null};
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
 if(nif && nif!==normNif(ficha.nif) && !esNifPropio(nif))return datos;
 return {...datos,proveedor:ficha.proveedor,nif_proveedor:normNif(ficha.nif),_aliasComercial:nombre};
}
