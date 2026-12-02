import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { PDFDocument } from 'pdf-lib';
import { leerNominas, cotejarNominas } from './nominas-lectura.js';

const limiteArchivo = 15 * 1024 * 1024;
const limiteTexto = 8 * 1024 * 1024;

export async function dividirRecibos(pdf, paginas, ejecutable='pdftocairo') {
  const salida=new Map();
  if(!paginas.length)return salida;
  for(const pagina of paginas){
    if(!Number.isInteger(pagina)||pagina<1||pagina>150)throw Error('Página de recibo no válida.');
    // Render a fresh PDF so links, attachments and metadata cannot carry over other receipts.
    const bytes=await new Promise((ok,fallo)=>{
      const n=String(pagina);
      const hijo=spawn(ejecutable,['-pdf','-f',n,'-l',n,'-','-'],{stdio:['pipe','pipe','ignore']});
      const bloques=[];
      let total=0;
      const cancelar=()=>{hijo.kill('SIGKILL');fallo(Error('No se pudo aislar el recibo.'));};
      const reloj=setTimeout(cancelar,15_000);
      hijo.stdout.on('data',b=>{total+=b.length;if(total>limiteArchivo)cancelar();else bloques.push(b);});
      hijo.stdin.on('error',()=>{});
      hijo.on('error',()=>{clearTimeout(reloj);fallo(Error('El separador de PDF no está disponible.'));});
      hijo.on('close',codigo=>{
        clearTimeout(reloj);
        if(codigo===0)ok(Buffer.concat(bloques));else fallo(Error('No se pudo separar el recibo.'));
      });
      hijo.stdin.end(pdf);
    });
    if((await PDFDocument.load(bytes)).getPageCount()!==1)throw Error('El recibo separado debe tener una sola página.');
    salida.set(pagina,bytes);
  }
  return salida;
}

export async function leerTextoNominas(pdf, ejecutable = 'pdftotext') {
  if (!Buffer.isBuffer(pdf) || pdf.length > limiteArchivo || pdf.subarray(0, 5).toString() !== '%PDF-') {
    throw new Error('El archivo debe ser un PDF de hasta 15 MB.');
  }
  return new Promise((resolve, reject) => {
    const proceso = spawn(ejecutable, ['-layout', '-enc', 'UTF-8', '-l', '151', '-', '-'], {
      stdio: ['pipe', 'pipe', 'ignore'],
    });
    const partes = [];
    let longitud = 0;
    const plazo = setTimeout(() => {
      reject(new Error('Se ha agotado el tiempo de lectura del PDF.'));
      proceso.kill('SIGKILL');
    }, 15_000);
    proceso.stdout.on('data', parte => {
      longitud += parte.length;
      if (longitud > limiteTexto) {
        reject(new Error('El PDF supera el límite de texto.'));
        proceso.kill('SIGKILL');
        return;
      }
      partes.push(parte);
    });
    proceso.on('error', () => {
      clearTimeout(plazo);
      reject(new Error('El lector local de PDF no está disponible.'));
    });
    proceso.stdin.on('error', () => {});
    proceso.on('close', codigo => {
      clearTimeout(plazo);
      if (codigo !== 0) {
        reject(new Error('No se pudo leer el PDF. Comprueba si está dañado o requiere contraseña.'));
        return;
      }
      const paginas = Buffer.concat(partes).toString('utf8').split('\f');
      if (!paginas.at(-1)?.trim()) paginas.pop();
      if (paginas.length > 150) reject(new Error('El PDF supera las 150 páginas.'));
      else if (!paginas.some(pagina => pagina.trim())) reject(new Error('El PDF no contiene texto legible.'));
      else resolve(paginas);
    });
    proceso.stdin.end(pdf);
  });
}

export async function analizarPDFNominas(archivos, { mesActual, ejecutable } = {}) {
  if (!archivos.length || archivos.length > 10 || archivos.reduce((suma, a) => suma + a.pdf.length, 0) > 50 * 1024 * 1024) {
    throw new Error('Selecciona de 1 a 10 PDF, con un máximo de 50 MB en total.');
  }
  const lecturas = [];
  const huellas = new Set();
  for (const [indice, archivo] of archivos.entries()) {
    const huella = createHash('sha256').update(archivo.pdf).digest('hex');
    if (huellas.has(huella)) {
      lecturas.push({ documentos: [], avisos: [{ archivo: indice + 1, motivo: 'PDF repetido en el envío. No se suma dos veces.' }] });
      continue;
    }
    huellas.add(huella);
    try {
      const paginas = await leerTextoNominas(archivo.pdf, ejecutable);
      const lectura = leerNominas(paginas, archivo.nombre);
      lecturas.push({ ...lectura, avisos: lectura.avisos.map(aviso => ({ ...aviso, archivo: indice + 1 })) });
    } catch (error) {
      lecturas.push({ documentos: [], avisos: [{ archivo: indice + 1, motivo: error.message }] });
    }
  }
  return cotejarNominas(lecturas, { mesActual });
}
