import { crearZip } from "../tienda/zip-xlsx.js";
import { validarIva } from "./iva.js";
import { finMes } from "./seguimiento-compras.js";
import { normNif } from "./emisor.js";

const tiene = v => v!=null && String(v).trim()!=="" && Number.isFinite(Number(v));
const cents = v => tiene(v)?Math.round(Number(v)*100):0;
const euros = v => tiene(v)?Number(v):"";
const esc = v => String(v??"").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,"")
  .replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"})[c]);

export function rangoTrimestre(ano,trimestre) {
  if(!/^20\d{2}$/.test(String(ano)) || !/^[1-4]$/.test(String(trimestre))) return null;
  const inicio=Number(trimestre)*3-2, fin=inicio+2;
  return {desde:ano+"-"+String(inicio).padStart(2,"0")+"-01",hasta:finMes(ano+"-"+String(fin).padStart(2,"0"))};
}

function partesConfirmables(f) {
  if (f.iva_desglose) {
    const iva = validarIva(f.iva_desglose,f);
    if (iva.ok) return iva.partes;
  }
  if (f.iva_desglose || ![f.porcentaje_iva,f.base_imponible,f.cuota_iva].every(tiene)) return [];
  const unica = validarIva([{tipo:Number(f.porcentaje_iva),base:Number(f.base_imponible),cuota:Number(f.cuota_iva)}],f);
  return unica.ok?unica.partes:[];
}

function urlOriginal(v) {
  try {
    const u=new URL(v);
    return u.protocol==="https:" && !u.username && !u.password && ["drive.google.com","docs.google.com"].includes(u.hostname)?u.href:null;
  } catch {return null;}
}
const cotejoSlu2026 = new Map([
  [301,'Falta la factura. El original adjunto es un albarán de Grupo Cárnico.'],
  [321,'Falta la factura. El albarán de SERHS está marcado «No acceptat / No carregat».'],
  [420,'Falta NIF del emisor. El NIF visible corresponde al comprador.'],
  [445,'El total impreso se conserva. Base más IVA queda un céntimo por debajo.'],
  [338,'Vínculo propuesto con el albarán #337, que imprime el mismo número y el total de 405,95 €.'],
  [255,'Agrupación propuesta con #254. El total ya consta en #254.'],
  [386,'Agrupación propuesta con #385. El total ya consta en #385.'],
]);

export function prepararLibroFiscal(documentos) {
  const validos=documentos.filter(f=>!f.reservada && !["duda","duplicado"].includes(f.dup_estado));
  const facturas=validos.filter(f=>(f.tipo||"factura")==="factura");
  const tickets=validos.filter(f=>f.tipo==="ticket" && !f.factura_mensual_id);
  const partes=[];
  const avisos=[];
  const acumulados=new Map();
  const retenciones=new Map();
  const libro=facturas.map(f=>{
    const orig=urlOriginal(f.drive_url);
    const iva=partesConfirmables(f);
    if (!orig) avisos.push({id:f.id,proveedor:f.proveedor,numero:f.numero_factura,motivo:"Factura sin enlace al original"});
    if (!iva.length) avisos.push({id:f.id,proveedor:f.proveedor,numero:f.numero_factura,motivo:"Desglose de IVA pendiente de cotejar"});
    if (!normNif(f.nif)) avisos.push({id:f.id,proveedor:f.proveedor,numero:f.numero_factura,motivo:"Factura sin NIF de proveedor"});
    const nota=f.empresa==='Del Amor Uriel SLU' && /^2026-(?:10|11|12)-/.test(f.fecha) && cotejoSlu2026.get(Number(f.id));
    if(nota){
      const previo=avisos.findLast(a=>a.id===f.id);
      if(previo)previo.motivo=nota;
      else avisos.push({id:f.id,proveedor:f.proveedor,numero:f.numero_factura,motivo:nota});
    }
    for (const p of iva) {
      partes.push({id:f.id,numero:f.numero_factura,tipo:Number(p.tipo),base:Number(p.base),cuota:Number(p.cuota)});
      const tipo=Number(p.tipo), fila=acumulados.get(tipo)||{tipo,base:0,cuota:0};
      fila.base+=cents(p.base);fila.cuota+=cents(p.cuota);acumulados.set(tipo,fila);
    }
    if (cents(f.retencion)!==0) {
      const k=normNif(f.nif)||f.proveedor||"Sin identificar", rr=retenciones.get(k)||{nif:normNif(f.nif),proveedor:f.proveedor,centimos:0};
      rr.centimos+=cents(f.retencion);retenciones.set(k,rr);
    }
    return {id:f.id,fecha:f.fecha,local:f.local,proveedor:f.proveedor,nif:f.nif,numero:f.numero_factura,
      base:euros(f.base_imponible),iva:euros(f.cuota_iva),recargo:euros(f.recargo_equivalencia),retencion:euros(f.retencion),
      otros:euros(f.otros_cargos),total:euros(f.total),original:orig,estadoIva:iva.length?"Desglosado":"Por cotejar"};
  });
  const totales = {
    facturas:facturas.length,tickets:tickets.length,
    facturado_centimos:facturas.reduce((s,f)=>s+cents(f.total),0),
    tickets_centimos:tickets.reduce((s,f)=>s+cents(f.total),0),
    base_centimos:facturas.reduce((s,f)=>s+cents(f.base_imponible),0),
    iva_centimos:facturas.reduce((s,f)=>s+cents(f.cuota_iva),0),
    retencion_centimos:facturas.reduce((s,f)=>s+cents(f.retencion),0),
  };
  return {libro,partes,iva:[...acumulados.values()].sort((a,b)=>a.tipo-b.tipo),retenciones:[...retenciones.values()],avisos,totales};
}

const NS="http://schemas.openxmlformats.org/";
const hojasLibro=r=>[
  {nombre:"Libro de facturas",rows:[["ID","Fecha","Local","Proveedor","NIF","Número","Base (€)","IVA (€)","Recargo (€)","Retención (€)","Otros cargos (€)","Total (€)","Original","Desglose IVA"],
    ...r.libro.map(x=>[x.id,x.fecha,x.local,x.proveedor,x.nif,x.numero,x.base,x.iva,x.recargo,x.retencion,x.otros,x.total,x.original||"",x.estadoIva])],enlaces:true},
  {nombre:"Detalle IVA",rows:[["ID","Número","Tipo IVA (%)","Base (€)","Cuota (€)"],...r.partes.map(x=>[x.id,x.numero,x.tipo,x.base,x.cuota])]},
  {nombre:"Totales e IVA",rows:[
    ["Facturas",r.totales.facturas],["Total factura (€)",r.totales.facturado_centimos/100],["Base cabecera (€)",r.totales.base_centimos/100],
    ["IVA cabecera (€)",r.totales.iva_centimos/100],["Tickets aparte",r.totales.tickets],["Total tickets (€)",r.totales.tickets_centimos/100],
    [],["Tipo IVA (%)","Base desglosada (€)","Cuota desglosada (€)"],...r.iva.map(x=>[x.tipo,x.base/100,x.cuota/100]),
  ]},
  {nombre:"Retenciones",rows:[["Proveedor","NIF","Retención (€)"],...r.retenciones.map(x=>[x.proveedor,x.nif,x.centimos/100])]},
  {nombre:"Pendientes de cotejo",rows:[["ID","Proveedor","Número","Aviso"],...r.avisos.map(x=>[x.id,x.proveedor,x.numero,x.motivo])]},
];

export function excelLibroFiscal(reporte) {
  const hojas=hojasLibro(reporte), n=hojas.length, ids=hojas.map((_,i)=>i+1);
  const relaciones = items => `<Relationships xmlns="${NS}package/2006/relationships">${items}</Relationships>`;
  const rel = (id,t,path,mode="")=>`<Relationship Id="rId${id}" Type="${NS}officeDocument/2006/relationships/${t}" Target="${esc(path)}"${mode?' TargetMode="External"':""}/>`;
  const archivos=[
    {nombre:"[Content_Types].xml",datos:`<Types xmlns="${NS}package/2006/content-types">
      <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
      <Default Extension="xml" ContentType="application/xml"/>
      <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
      ${ids.map(i=>`<Override PartName="/xl/worksheets/sheet${i}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`},
    {nombre:"_rels/.rels",datos:relaciones(rel(1,"officeDocument","xl/workbook.xml"))},
    {nombre:"xl/workbook.xml",datos:`<workbook xmlns="${NS}spreadsheetml/2006/main" xmlns:r="${NS}officeDocument/2006/relationships"><sheets>
      ${hojas.map((h,i)=>`<sheet name="${esc(h.nombre)}" sheetId="${i+1}" r:id="rId${i+1}"/>`).join("")}</sheets></workbook>`},
    {nombre:"xl/_rels/workbook.xml.rels",datos:relaciones(ids.map(i=>rel(i,"worksheet","worksheets/sheet"+i+".xml")).join(""))},
  ];
  for (let i=0;i<n;i++) {
    const h=hojas[i], links=[];
    const filas=h.rows.map((fila,y)=>`<row r="${y+1}">${fila.map((v,x)=>{
      const ref=String.fromCharCode(65+x)+(y+1);
      if (h.enlaces && x===12 && y && v) links.push({ref,url:v});
      return typeof v==="number"?`<c r="${ref}"><v>${v}</v></c>`:
        `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
    }).join("")}</row>`).join("");
    archivos.push({nombre:`xl/worksheets/sheet${i+1}.xml`,datos:`<worksheet xmlns="${NS}spreadsheetml/2006/main" xmlns:r="${NS}officeDocument/2006/relationships">
      <sheetData>${filas}</sheetData>${links.length?`<hyperlinks>${links.map((l,k)=>`<hyperlink ref="${l.ref}" r:id="rId${k+1}"/>`).join("")}</hyperlinks>`:""}</worksheet>`});
    if (links.length) archivos.push({nombre:`xl/worksheets/_rels/sheet${i+1}.xml.rels`,
      datos:relaciones(links.map((l,k)=>rel(k+1,"hyperlink",l.url,true)).join(""))});
  }
  return crearZip(archivos);
}
