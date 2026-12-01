import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { leerNominas, cotejarNominas } from './nominas-lectura.js';

const limiteArchivo = 15 * 1024 * 1024;
const limiteTexto = 8 * 1024 * 1024;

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
