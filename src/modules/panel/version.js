import {createHash} from 'node:crypto';
import {readFileSync,readdirSync} from 'node:fs';
import {resolve} from 'node:path';

export function registrarVersionPanel(app, raiz) {
  const html = readFileSync(resolve(raiz, 'panel/index.html'), 'utf8');
  const hash = createHash('sha256').update(html);
  hash.update(readFileSync(resolve(raiz,'../server.js')));
  actualizarCodigo(hash,resolve(raiz,'../src'));
  actualizarCodigo(hash,resolve(raiz,'panel'));
  const versionado = html.replace(/\b(src|href)="([^"]+)"/g, (original, atributo, url) => {
    if (!/^(?:\/[^/]|[\w-]).*\.(?:js|css)(?:\?.*)?$/.test(url) || url.includes('://')) return original;
    const ruta = url.split('?')[0];
    const archivo = resolve(raiz, ruta.startsWith('/') ? '.' + ruta : 'panel/' + ruta);
    const version = createHash('sha256').update(readFileSync(archivo)).digest('hex').slice(0, 12);
    hash.update(ruta).update(version);
    return atributo + '="' + ruta + '?v=' + version + '"';
  });
  const revision = hash.digest('hex').slice(0, 12);
  const pagina = versionado.replace('name="panel-revision" content=""', 'name="panel-revision" content="' + revision + '"');
  app.get(['/panel', '/panel/', '/panel/index.html'], (req, res) => {
    if (req.path === '/panel') return res.set('Cache-Control', 'no-store').redirect('/panel/');
    res.set('Cache-Control', 'no-store').type('html').send(pagina);
  });
  app.get('/api/panel/version', (req, res) => res.set('Cache-Control', 'no-store').json({revision}));
}

function actualizarCodigo(hash, carpeta) {
  for (const entrada of readdirSync(carpeta,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))) {
    const ruta = resolve(carpeta,entrada.name);
    if (entrada.isDirectory()) actualizarCodigo(hash,ruta);
    else if (entrada.isFile() && /\.(?:m?js|html|css)$/.test(entrada.name)) hash.update(entrada.name).update(readFileSync(ruta));
  }
}
