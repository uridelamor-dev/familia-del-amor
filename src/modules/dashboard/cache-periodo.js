// Cache acotada por ambito autorizado: entrega lo conocido y comparte la renovacion.
//
// `rapido` es para cuando no hay NADA en memoria (el servidor acaba de arrancar): si la lectura
// buena no llega en `cortesia` ms, se entrega lo guardado en la base con `actualizando: true` y
// quien pregunta vuelve con `esperar`. Antes se esperaba a todos los TPV con la pantalla vacía.
export function crearCachePeriodo({ahora=Date.now,fresco=60000,maxEdad=900000,limite=120,cortesia=900,esperarMs=ms=>new Promise(r=>setTimeout(r,ms))}={}) {
 const valores=new Map(),pendientes=new Map();
 return async function leer(clave,cargar,{esperar=false,rapido=null}={}) {
  const anterior=valores.get(clave);
  const envolver=(r,actualizando=false)=>({...structuredClone(r.data),lectura:{actualizado:new Date(r.ts).toISOString(),actualizando}});
  if(anterior && ahora()-anterior.ts<fresco)return envolver(anterior);
  if(!pendientes.has(clave)) {
   const p=Promise.resolve().then(cargar).then(data=>{
    const r={data:structuredClone(data),ts:ahora()};
    valores.delete(clave);valores.set(clave,r);
    while(valores.size>limite)valores.delete(valores.keys().next().value);
    return r;
   }).finally(()=>pendientes.delete(clave));
   pendientes.set(clave,p);p.catch(()=>{});
  }
  const pendiente=pendientes.get(clave);
  if(!esperar && anterior && ahora()-anterior.ts<maxEdad)return envolver(anterior,true);
  if(!esperar && rapido) {
   const lista=await Promise.race([pendiente,esperarMs(cortesia).then(()=>null)]);
   if(lista)return envolver(lista);
   const guardado=await Promise.resolve().then(rapido).catch(()=>null);
   if(guardado)return envolver({data:guardado,ts:ahora()},true);
  }
  return envolver(await pendiente);
 };
}
