import { PDFDocument, StandardFonts } from "pdf-lib";
import { randomUUID } from "node:crypto";
import { claveProducto } from "../facturas/lineas.js";
import { unidadComparable } from "../facturas/precio-referencia.js";
import { fechaISO } from "../facturas/seguimiento-compras.js";

export const PEDIDOS_OPERATIVA_SCHEMA = `
ALTER TABLE inv_pedidos ADD COLUMN IF NOT EXISTS entrega_deseada TEXT;
ALTER TABLE inv_pedidos ADD COLUMN IF NOT EXISTS expedicion JSONB;
ALTER TABLE inv_pedidos ADD COLUMN IF NOT EXISTS albaran_id INTEGER REFERENCES facturas(id) ON DELETE SET NULL;
ALTER TABLE inv_pedidos ADD COLUMN IF NOT EXISTS recepcion JSONB;
ALTER TABLE inv_productos ADD COLUMN IF NOT EXISTS multiplo_pedido NUMERIC CHECK(multiplo_pedido > 0);
CREATE UNIQUE INDEX IF NOT EXISTS inv_pedido_albaran_unico ON inv_pedidos(albaran_id) WHERE albaran_id IS NOT NULL;
`;

const num = v => v==null || String(v).trim()==="" ? null : Number(v);
const txt = v => String(v??"").trim();
const diaSemana = ["domingo","lunes","martes","miercoles","jueves","viernes","sabado"];
export const pedidoPrueba = ped => /\bprueba\b|\bno\s+enviar\b/i.test(ped.observaciones || "");

export function prepararPedido(pedido, lineas, ficha, fecha) {
  const datos = ficha?.datos || {};
  const condicion = (datos.condiciones || []).find(c=>c.local===pedido.local) || {};
  const movil = txt(datos.telefono_pedidos).replace(/[\s()+-]/g,"");
  const email = txt(datos.email_pedidos);
  const canales = {
    whatsapp:/^\d{9,15}$/.test(movil)?movil:null,
    email:/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email)?email:null,
  };
  const canal = ["whatsapp","email"].includes(datos.canal_pedidos) ? datos.canal_pedidos : canales.whatsapp?"whatsapp":"email";
  const problemas = [];
  if (!["comercial","administracion","reparto"].every(p=>txt(datos["contacto_"+p])))
    problemas.push("Completa los contactos comercial, administrativo y de reparto en la ficha del proveedor.");
  if (!canales[canal] || !txt(datos.contacto_pedidos)) problemas.push("Configura el contacto de pedidos y su canal en la ficha del proveedor.");
  if (!fechaISO(pedido.entrega_deseada) || (fecha && pedido.entrega_deseada<fecha)) problemas.push("Indica una fecha de entrega vigente.");
  const reparto = claveProducto(condicion.dias_entrega).split(" ").filter(d=>diaSemana.includes(d));
  if (fechaISO(pedido.entrega_deseada) && reparto.length) {
    const dia = diaSemana[new Date(pedido.entrega_deseada+"T12:00:00Z").getUTCDay()];
    if (!reparto.includes(dia)) problemas.push("La fecha deseada no coincide con los días de reparto configurados.");
  }

  const partidas = lineas.filter(l=>Number(l.cantidad_final)>0).map(l=>{
    const precio = num(l.precio_neto), cantidad = Number(l.cantidad_final), multiplo = num(l.multiplo_pedido);
    if (!(precio>0)) problemas.push(l.nombre+" necesita un precio neto comparable.");
    if (multiplo && Math.abs(cantidad/multiplo-Math.round(cantidad/multiplo))>1e-7)
      problemas.push(l.nombre+" debe pedirse en múltiplos de "+multiplo+".");
    return {...l, precio_neto:precio>0?precio:null, estimado_centimos:precio>0?Math.round(precio*cantidad*100):null};
  });
  if (!partidas.length) problemas.push("Añade cantidades al pedido.");
  const total = partidas.every(l=>l.estimado_centimos!=null) ? partidas.reduce((s,l)=>s+l.estimado_centimos,0) : null;
  const minimo = Number(txt(condicion.pedido_minimo).replace(",","."));
  if (minimo>0 && (total==null || total<Math.round(minimo*100)))
    problemas.push("No se acredita el pedido mínimo de "+minimo.toFixed(2)+" €.");
  return {canal, destino:canales[canal], partidas, total, problemas, reparto:condicion.dias_entrega||""};
}

const textoPdf = (v, fuente) => Array.from(String(v ?? "")).map(c=>{try{fuente.encodeText(c);return c;}catch{return "?";}}).join("");
const eur = n => n==null?"Por determinar":(n/100).toFixed(2)+" EUR";
export async function pdfPedido(pedido, proveedor, pieza) {
  const pdf = await PDFDocument.create(), fuente = await pdf.embedFont(StandardFonts.Helvetica);
  let page, y;
  const pagina = () => {page=pdf.addPage([595,842]);y=798;};
  function escribir(texto,size=11) {
    const textoSeguro = textoPdf(texto,fuente);
    const palabras = textoSeguro.split(/\s+/);
    let linea = "";
    for (const p of palabras) {
      if (linea && fuente.widthOfTextAtSize(linea+" "+p,size)>505) { dibujar(linea,size); linea=""; }
      linea += (linea?" ":"")+p.slice(0,130);
    }
    if (linea) dibujar(linea,size);
  }
  function dibujar(t,s) {
    if (y<54) pagina();
    page.drawText(t,{x:44,y,size:s,font:fuente,maxWidth:505});y-=s+8;
  }
  pagina();
  escribir((pedidoPrueba(pedido)?"PRUEBA - NO ENVIAR / ":"")+"Pedido #"+pedido.id,19);
  escribir(proveedor+" · "+pedido.local);
  escribir("Entrega deseada: "+(pedido.entrega_deseada||"-"));
  for (const l of pieza.partidas) {
    escribir(l.nombre+" · "+l.cantidad_final+" "+(l.unidad||"")+(pieza.oculto?"":" · "+eur(l.estimado_centimos)));
    if (l.observacion) escribir(l.observacion,10);
  }
  if (!pieza.oculto) escribir("Total neto estimado: "+eur(pieza.total),13);
  if (pedido.observaciones) escribir(pedido.observaciones);
  return Buffer.from(await pdf.save());
}

export function correoPedido(destino, texto, pdf, nombre) {
  const boundary = randomUUID();
  return Buffer.from([
    "To: "+destino,"Subject: "+nombre.replace(/\.pdf$/,""),"MIME-Version: 1.0",
    'Content-Type: multipart/mixed; boundary="'+boundary+'"',"","--"+boundary,
    "Content-Type: text/plain; charset=UTF-8","Content-Transfer-Encoding: base64","",Buffer.from(texto).toString("base64"),
    "--"+boundary,'Content-Type: application/pdf; name="'+nombre+'"',"Content-Transfer-Encoding: base64",
    'Content-Disposition: attachment; filename="'+nombre+'"',"",pdf.toString("base64").match(/.{1,76}/g).join("\r\n"),
    "--"+boundary+"--","",
  ].join("\r\n")).toString("base64url");
}

export function compararEntregaPedido(pedido, recibidas) {
  const clave=l=>JSON.stringify([claveProducto(l.nombre||l.descripcion),unidadComparable(l.unidad)]);
  const pendientes = new Set(recibidas);
  const filas = pedido.filter(p=>Number(p.cantidad_final)>0).map(p=>{
    const iguales = [...pendientes].filter(l=>!l.dudosa && unidadComparable(l.unidad) && clave(l)===clave(p));
    iguales.forEach(l=>pendientes.delete(l));
    const cantidad = iguales.reduce((sum,l)=>sum+Number(l.cantidad||0),0);
    const netos = iguales.every(l=>l.importe!=null && Number(l.importe)>=0);
    const precio = cantidad>0 && netos ? Math.round(iguales.reduce((sum,l)=>sum+Number(l.importe),0)/cantidad*1e6)/1e6 : null;
    return {nombre:p.nombre,unidad:p.unidad,pedida:Number(p.cantidad_final),recibida:cantidad,
      precio_pedido:num(p.precio_neto),precio_albaran:precio,incidencia:
        Math.abs(cantidad-Number(p.cantidad_final))>1e-7 || (precio!=null && num(p.precio_neto)!=null && Math.round(Math.abs(precio-Number(p.precio_neto))*1e6)>=10000)};
  });
  return {filas,extras:[...pendientes].map(l=>l.descripcion),requiere_revision:filas.some(f=>f.incidencia)||pendientes.size>0};
}
