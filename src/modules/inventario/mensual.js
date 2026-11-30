import { claveProducto } from "../facturas/lineas.js";
import { claveProveedor } from "../facturas/categorias.js";
import { unidadComparable } from "../facturas/precio-referencia.js";

export const INVENTARIO_MENSUAL_SCHEMA = `
ALTER TABLE inv_productos ADD COLUMN IF NOT EXISTS zona TEXT;
ALTER TABLE inv_productos ADD COLUMN IF NOT EXISTS stock_semana JSONB;
CREATE TABLE IF NOT EXISTS inv_mensual_config (
 local TEXT PRIMARY KEY, dia INTEGER NOT NULL DEFAULT 31 CHECK(dia BETWEEN 1 AND 31)
);
CREATE TABLE IF NOT EXISTS inv_cierres_recuento (
 local TEXT NOT NULL, mes TEXT NOT NULL, lineas JSONB NOT NULL,
 autor TEXT NOT NULL, fecha TEXT NOT NULL, PRIMARY KEY(local,mes)
);`;

export function resumenInventario({productos,inicial={},final={},compras=[],mes}) {
  const clave = (p,n) => claveProveedor(n)+"|"+p;
  const rows = new Map();
  for (const c of compras) {
    const ll = [c.clave,c.producto_id?"p:"+c.producto_id:null].filter(Boolean);
    for (const l of new Set(ll)) {
      const k=clave(l,c.proveedor);
      if(!rows.has(k))rows.set(k,[]);
      rows.get(k).push(c);
    }
  }
  const lineas = productos.map(p=>{
    const proveedor=p.factura_proveedor||p.proveedor;
    const unidad = unidadComparable(p.unidad), k = p.clave_producto||claveProducto(p.nombre);
    const variantes = rows.get(clave(k,proveedor)) || [];
    const validas = variantes.filter(c=>unidad && unidadComparable(c.unidad)===unidad && !c.dudosa);
    const precio = validas.find(c=>Number(c.precio)>0)?.precio ?? null;
    const cantidadComprada = !unidad || !k || !proveedor || variantes.some(c=>c.fecha?.startsWith(mes)&&!validas.includes(c))
      ? null : validas.filter(c=>c.fecha?.startsWith(mes)).reduce((a,c)=>a+Number(c.cantidad||0),0);
    const apertura=inicial[p.id] ?? null, cierre=final[p.id] ?? null;
    return {id:p.id,nombre:p.nombre,zona:p.zona||"Sin zona",unidad:p.unidad,apertura,cierre,cantidadComprada,
      precio:precio==null?null:Number(precio),valor:cierre==null||precio==null?null:Math.round(cierre*Number(precio)*100),
      consumo:[apertura,cierre,cantidadComprada].some(v=>v==null)?null:Math.round((apertura+cantidadComprada-cierre)*1e6)/1e6};
  });
  const sinValorar = lineas.filter(l=>l.cierre!=null && l.valor==null).length;
  return {lineas,sinValorar,valor:lineas.reduce((s,l)=>s+(l.valor||0),0)};
}

export function conteoValido(catalogo,conteo) {
  if (!conteo || typeof conteo!=="object" || Array.isArray(conteo)) return false;
  const ids = catalogo.map(p=>String(p.id));
  return ids.length>0 && Object.keys(conteo).length===ids.length && ids.every(id=>Object.hasOwn(conteo,id)
    && typeof conteo[id]==="number" && Number.isFinite(conteo[id]) && conteo[id]>=0);
}

export function compararVentasInventario(productos, filas) {
  const ventas = new Map();
  for (const f of filas) {
    if (!f.producto_id || typeof f.uds!=="number" || !Number.isFinite(f.uds)) continue;
    const id=String(f.producto_id);
    ventas.set(id,(ventas.get(id)||0)+f.uds);
  }
  const ids = new Map();
  for(const p of productos) if(p.agora_product_id)ids.set(p.agora_product_id,(ids.get(p.agora_product_id)||0)+1);
  return productos.filter(p=>unidadComparable(p.unidad)==="ud" && ids.get(p.agora_product_id)===1 && ventas.has(p.agora_product_id))
    .map(p=>({id:p.id,ventas:ventas.get(p.agora_product_id)}));
}
