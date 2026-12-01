import { PDFDocument } from "pdf-lib";
import { extraerTextoPdf } from "../facturas/pdf-texto.js";
import { centimos, fechaBanco } from "./importacion.js";
const csv = filas => [["Fecha","Concepto","Importe","Saldo","Referencia"],...filas]
  .map(r=>r.map(v=>'"'+String(v??"").replaceAll('"','""')+'"').join(";")).join("\n");
const eur = n => n==null?"":(n/100).toFixed(2).replace(".",",");
const entero = s => { if (!/^\d+$/.test(s)) throw Error("Campo numérico inválido en Norma 43."); return Number(s); };
const fecha43 = s => {
  if (!/^\d{6}$/.test(s)) throw Error("Fecha inválida en Norma 43.");
  return fechaBanco("20"+s.slice(0,2)+"-"+s.slice(2,4)+"-"+s.slice(4,6),"ymd");
};

export function leerNorma43(texto, ultimos4, { conPeriodo=false }={}) {
  const rows = String(texto||"").replace(/^\ufeff/,"").split(/\r?\n/).filter(s=>s.trim());
  if (rows.length<4 || rows.length>16000 || rows.some(r=>r.length!==80)
      || !rows[0].startsWith("11") || !rows.at(-2).startsWith("33") || !rows.at(-1).startsWith("88"))
    throw Error("Se necesita un fichero Norma 43 completo de una sola cuenta.");
  const cab = rows[0], pie = rows.at(-2);
  if (cab.slice(16,20)!==String(ultimos4) || cab.slice(2,20)!==pie.slice(2,20)
      || cab.slice(47,50)!=="978" || pie.slice(73,76)!=="978")
    throw Error("La cuenta o la moneda del fichero no coincide con la seleccionada.");
  if (entero(rows.at(-1).slice(20,26))!==rows.length-1 || !["1","2"].includes(cab[32]) || !["1","2"].includes(pie[58]))
    throw Error("El cierre del fichero Norma 43 es incoherente.");
  let saldo = (cab[32]==="1"?-1:1)*entero(cab.slice(33,47));
  const inicio = fecha43(cab.slice(20,26)), fin = fecha43(cab.slice(26,32));
  const pagos = [];
  for (const r of rows.slice(1,-2)) {
    if (r.startsWith("22")) {
      const fecha = fecha43(r.slice(10,16)), signo = r[27];
      if (fecha<inicio || fecha>fin || !["1","2"].includes(signo)) throw Error("Fecha o signo de movimiento no válido.");
      const importe = (signo==="1"?-1:1)*entero(r.slice(28,42));
      saldo += importe;
      pagos.push({fecha,importe,saldo,codigo:r.slice(22,27),ref:r.slice(42,80).trim(),concepto:[]});
    } else if (r.startsWith("23") && pagos.length) {
      pagos.at(-1).concepto.push(r.slice(4,42).trim(),r.slice(42,80).trim());
    } else if (!(r.startsWith("24") && pagos.length)) throw Error("Registro no compatible en Norma 43.");
  }
  const debe = pagos.filter(p=>p.importe<0), haber = pagos.filter(p=>p.importe>0);
  if (debe.length!==entero(pie.slice(20,25)) || haber.length!==entero(pie.slice(39,44))
      || -debe.reduce((s,p)=>s+p.importe,0)!==entero(pie.slice(25,39))
      || haber.reduce((s,p)=>s+p.importe,0)!==entero(pie.slice(44,58))
      || saldo!==(pie[58]==="1"?-1:1)*entero(pie.slice(59,73)))
    throw Error("Los movimientos de Norma 43 no cuadran con el cierre.");
  const convertido=csv(pagos.map(p=>[p.fecha,p.concepto.filter(Boolean).join(" ")||"Clave bancaria "+p.codigo,eur(p.importe),eur(p.saldo),p.ref]));
  return conPeriodo?{texto:convertido,periodo:{desde:inicio,hasta:fin}}:convertido;
}

export function detectarPeriodoExtracto(texto) {
  const fecha="(\\d{4}[-/]\\d{1,2}[-/]\\d{1,2}|\\d{1,2}[/.-]\\d{1,2}[/.-]\\d{4})";
  const match=new RegExp("(?:periodo[ \\t;:]+(?:del?[ \\t]+)?"+fecha+"[ \\t;]+(?:al?[ \\t;]+)?"+fecha+
    "|\\bdesde[ \\t;:]+"+fecha+"[ \\t;]+hasta[ \\t;:]+"+fecha+")","i").exec(texto);
  if(!match)return null;
  try {
    const [desde,hasta]=match.slice(1).filter(Boolean).map(f=>fechaBanco(f,/^\d{4}/.test(f)?"ymd":"dmy"));
    return desde<=hasta?{desde,hasta}:null;
  } catch { return null; }
}

export async function leerExtractoPdf(buffer, { conPeriodo=false }={}) {
  if (buffer.length>2000000 || !buffer.subarray(0,5).equals(Buffer.from("%PDF-"))) throw Error("El archivo debe ser un PDF de hasta 2 MB.");
  if ((await PDFDocument.load(buffer)).getPageCount()>80) throw Error("El PDF supera 80 páginas. Exporta CSV o Norma 43.");
  const r = extraerTextoPdf(buffer,{maxPaginas:80,maxChars:400000});
  if (!r.hayTexto || r.texto.includes("[…texto recortado…]") || r.paginas.some(p=>!p.trim())) throw Error("El PDF no contiene texto completo y legible. Exporta CSV o Norma 43 desde el banco.");
  const paginas = r.texto.split(/\r?\n/);
  const filas = [];
  // Solo columnas con un importe firmado y un saldo explícitos. Cotejo humano en previsualización.
  const patron = /^(\d{2}[/.\-]\d{2}[/.\-]\d{4})\s+(.+?)\s+([+-][\d.]+,\d{2})\s+([+-]?[\d.]+,\d{2})$/;
  for (const p of paginas) {
    const linea=p.trim(), m=patron.exec(linea);
    if (m) filas.push([fechaBanco(m[1]),m[2],eur(centimos(m[3])),eur(centimos(m[4])),""]);
    else if (/^\d{2}[/.\-]\d{2}[/.\-]\d{4}\s+/.test(linea)) throw Error("Hay fechas en filas que el PDF no permite separar. Usa CSV o Norma 43.");
  }
  if (!filas.length) throw Error("Este diseño de PDF requiere CSV o Norma 43 para importar.");
  let normal=true,inverso=true;
  for (let i=1;i<filas.length;i++) {
    normal &&= centimos(filas[i-1][3])+centimos(filas[i][2])===centimos(filas[i][3]);
    inverso &&= centimos(filas[i][3])+centimos(filas[i-1][2])===centimos(filas[i-1][3]);
  }
  if (!normal && !inverso) throw Error("La secuencia de importes y saldos del PDF no cuadra.");
  const convertido=csv(filas);
  return conPeriodo?{texto:convertido,periodo:detectarPeriodoExtracto(r.texto)}:convertido;
}

export const mapaFormatos = {fecha:0,concepto:1,importe:2,saldo:3,referencia:4,separador:";",decimal:",",formatoFecha:"ymd"};
