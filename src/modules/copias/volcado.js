// La base entera, escrita como un .sql que `psql` sabe cargar en una base vacía.
//
// Se hace desde Node y no con `pg_dump` porque no hay garantía de que ese binario esté en la máquina publicada, ni de
// que su versión sea la de la base. La prueba (tests/db/copias.test.js) carga la copia en otra base y la compara con
// la original usando `pg_dump`: si algún día se usa algo que esto no sabe escribir, falla ahí o en `noSoportado`.
const id = (s) => '"' + String(s).replaceAll('"', '""') + '"';
const lit = (s) => "'" + String(s).replaceAll("'", "''") + "'";

/** Lo que este volcado no sabe guardar. Mejor una copia que falla y avisa que una copia a la que le falta algo. */
const SQL_NO_SOPORTADO = `SELECT 'tabla '||c.relname||' ('||c.relkind::text||')' AS que FROM pg_class c WHERE c.relnamespace='public'::regnamespace
    AND (c.relkind IN ('p','f') OR c.relispartition OR c.relrowsecurity OR EXISTS(SELECT 1 FROM pg_inherits i WHERE i.inhrelid=c.oid))
  UNION ALL SELECT 'tipo '||t.typname FROM pg_type t LEFT JOIN pg_class c ON c.oid=t.typrelid
    WHERE t.typnamespace='public'::regnamespace AND t.typelem=0 AND t.typtype NOT IN ('e') AND NOT (t.typtype='c' AND c.relkind<>'c')
      AND NOT EXISTS(SELECT 1 FROM pg_depend d WHERE d.objid=t.oid AND d.deptype='e')
  UNION ALL SELECT 'función '||p.proname FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.prokind='a'
    AND NOT EXISTS(SELECT 1 FROM pg_depend d WHERE d.objid=p.oid AND d.deptype='e')`;

/** COPY … TO STDOUT sin dependencias nuevas: los trozos llegan por el protocolo y se frena la conexión si no damos abasto. */
class CopiaSalida {
  constructor(sql) { this.sql = sql; this.trozos = []; this.bytes = 0; this.fin = false; this.error = null; this.aviso = null; }
  submit(con) { this.con = con; con.query(this.sql); }
  avisar() { const f = this.aviso; this.aviso = null; f?.(); }
  // El trozo apunta a la memoria del lector de `pg`, que la reutiliza: hay que quedarse una copia.
  handleCopyData(m) { const b = Buffer.from(m.chunk); this.trozos.push(b); this.bytes += b.length; if (this.bytes > 4e6) this.con.stream.pause(); this.avisar(); }
  handleError(e) { this.error = e; this.fin = true; this.avisar(); }
  handleReadyForQuery() { this.fin = true; this.avisar(); }
  handleCommandComplete(m) { this.filas = Number(/(\d+)$/.exec(m.text)?.[1] || 0); }
  handleRowDescription() {} handleDataRow() {} handleEmptyQuery() {} handlePortalSuspended() {} handleCopyInResponse() {}
  async *leer() {
    for (;;) {
      if (this.trozos.length) { const b = Buffer.concat(this.trozos); this.trozos = []; this.bytes = 0; this.con.stream.resume(); yield b; continue; }
      if (this.error) throw this.error;
      if (this.fin) return;
      await new Promise((r) => { this.aviso = r; });
    }
  }
}

/** Escribe la copia a trozos. `client` es una conexión para esto solo; `resumen` se va rellenando con tablas y filas. */
export async function* volcar(client, resumen = {}) {
  const q = async (s, p) => (await client.query(s, p)).rows;
  Object.assign(resumen, { tablas: 0, filas: 0, porTabla: {} });
  // Una sola foto: lo que entre mientras se copia no sale a medias.
  await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  try {
    await client.query("SET LOCAL statement_timeout=0; SET LOCAL idle_in_transaction_session_timeout=0; SET LOCAL search_path=pg_catalog; SET LOCAL datestyle='ISO, MDY'; SET LOCAL extra_float_digits=3; SET LOCAL client_encoding='UTF8'");
    const raro = await q(SQL_NO_SOPORTADO);
    if (raro.length) throw new Error("La copia no sabe guardar: " + raro.map((r) => r.que).join(", "));
    const linea = (s) => Buffer.from(s + "\n");
    yield linea("-- Copia de seguridad del panel. Cargar en una base VACÍA: psql -v ON_ERROR_STOP=1 -1 -f copia.sql\nSET client_encoding='UTF8'; SET standard_conforming_strings=on; SET check_function_bodies=false; SET client_min_messages=warning; SET search_path=pg_catalog;");
    for (const e of await q("SELECT extname FROM pg_extension WHERE extname<>'plpgsql' ORDER BY 1")) yield linea(`CREATE EXTENSION IF NOT EXISTS ${id(e.extname)} WITH SCHEMA public;`);
    for (const t of await q("SELECT t.typname,array_agg(e.enumlabel::text ORDER BY e.enumsortorder) AS v FROM pg_type t JOIN pg_enum e ON e.enumtypid=t.oid WHERE t.typnamespace='public'::regnamespace GROUP BY 1 ORDER BY 1"))
      yield linea(`CREATE TYPE public.${id(t.typname)} AS ENUM (${t.v.map(lit).join(", ")});`);
    const secuencias = await q(`SELECT s.relname,format_type(x.seqtypid,NULL) AS tipo,x.*,d.deptype,t.relname AS tabla,a.attname AS col,v.last_value
      FROM pg_class s JOIN pg_sequence x ON x.seqrelid=s.oid LEFT JOIN pg_sequences v ON v.schemaname='public' AND v.sequencename=s.relname
      LEFT JOIN pg_depend d ON d.objid=s.oid AND d.classid='pg_class'::regclass AND d.refclassid='pg_class'::regclass AND d.deptype IN ('a','i') AND d.refobjsubid>0
      LEFT JOIN pg_class t ON t.oid=d.refobjid LEFT JOIN pg_attribute a ON a.attrelid=t.oid AND a.attnum=d.refobjsubid
      WHERE s.relkind='S' AND s.relnamespace='public'::regnamespace ORDER BY 1`);
    const opciones = (s) => `INCREMENT BY ${s.seqincrement} MINVALUE ${s.seqmin} MAXVALUE ${s.seqmax} START WITH ${s.seqstart} CACHE ${s.seqcache}${s.seqcycle ? " CYCLE" : ""}`;
    for (const s of secuencias) if (s.deptype !== "i") yield linea(`CREATE SEQUENCE public.${id(s.relname)} AS ${s.tipo} ${opciones(s)};`);
    const propia = "NOT EXISTS(SELECT 1 FROM pg_depend d WHERE d.objid=p.oid AND d.deptype='e')";
    for (const f of await q(`SELECT pg_get_functiondef(p.oid) AS def FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.prokind<>'a' AND ${propia} ORDER BY p.proname,p.oid`)) yield linea(f.def + ";");
    const tablas = await q("SELECT c.oid,c.relname,c.relpersistence,c.reloptions FROM pg_class c WHERE c.relkind='r' AND c.relnamespace='public'::regnamespace AND NOT EXISTS(SELECT 1 FROM pg_depend d WHERE d.objid=c.oid AND d.deptype='e') ORDER BY 2");
    const columnas = await q(`SELECT a.attrelid,a.attname,format_type(a.atttypid,a.atttypmod) AS tipo,a.attnotnull,a.attidentity,a.attgenerated,pg_get_expr(d.adbin,d.adrelid) AS def,
        CASE WHEN a.attcollation<>t.typcollation THEN (SELECT quote_ident(n.nspname)||'.'||quote_ident(co.collname) FROM pg_collation co JOIN pg_namespace n ON n.oid=co.collnamespace WHERE co.oid=a.attcollation) END AS colacion
      FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_type t ON t.oid=a.atttypid LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
      WHERE c.relkind='r' AND c.relnamespace='public'::regnamespace AND a.attnum>0 AND NOT a.attisdropped ORDER BY a.attrelid,a.attnum`);
    const cols = Map.groupBy ? Map.groupBy(columnas, (c) => c.attrelid) : columnas.reduce((m, c) => m.set(c.attrelid, [...(m.get(c.attrelid) || []), c]), new Map());
    for (const t of tablas) {
      const defs = (cols.get(t.oid) || []).map((c) => {
        let s = `${id(c.attname)} ${c.tipo}${c.colacion ? ` COLLATE ${c.colacion}` : ""}`;
        if (c.attidentity) s += ` GENERATED ${c.attidentity === "a" ? "ALWAYS" : "BY DEFAULT"} AS IDENTITY (${((x) => `SEQUENCE NAME public.${id(x.relname)} ${opciones(x)}`)(secuencias.find((x) => x.deptype === "i" && x.tabla === t.relname && x.col === c.attname))})`;
        else if (c.attgenerated) s += ` GENERATED ALWAYS AS (${c.def}) STORED`;
        else if (c.def != null) s += ` DEFAULT ${c.def}`;
        return s + (c.attnotnull ? " NOT NULL" : "");
      });
      yield linea(`CREATE ${t.relpersistence === "u" ? "UNLOGGED " : ""}TABLE public.${id(t.relname)} (\n  ${defs.join(",\n  ")}\n)${t.reloptions ? ` WITH (${t.reloptions.join(", ")})` : ""};`);
    }
    for (const s of secuencias) if (s.deptype === "a") yield linea(`ALTER SEQUENCE public.${id(s.relname)} OWNED BY public.${id(s.tabla)}.${id(s.col)};`);
    for (const t of tablas) {
      const l = (cols.get(t.oid) || []).filter((c) => !c.attgenerated).map((c) => id(c.attname)).join(", ");
      resumen.tablas++;
      if (!l) continue;
      yield linea(`COPY public.${id(t.relname)} (${l}) FROM stdin;`);
      const copia = client.query(new CopiaSalida(`COPY public.${id(t.relname)} (${l}) TO STDOUT`));
      yield* copia.leer();
      resumen.porTabla[t.relname] = copia.filas; resumen.filas += copia.filas;
      yield linea("\\.");
    }
    for (const s of secuencias) if (s.last_value != null) yield linea(`SELECT setval(${lit("public." + id(s.relname))}, ${s.last_value}, true);`);
    // Las claves ajenas, las últimas: necesitan las claves primarias de las demás tablas.
    for (const c of await q(`SELECT conname,t.relname,pg_get_constraintdef(k.oid) AS def FROM pg_constraint k JOIN pg_class t ON t.oid=k.conrelid
        WHERE t.relnamespace='public'::regnamespace AND t.relkind='r' AND k.contype IN ('p','u','x','c','f') ORDER BY k.contype='f',k.contype='c',2,1`))
      yield linea(`ALTER TABLE public.${id(c.relname)} ADD CONSTRAINT ${id(c.conname)} ${c.def};`);
    const VISTAS = `SELECT c.relname,c.relkind,pg_get_viewdef(c.oid) AS def FROM pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relkind IN ('v','m')
      AND NOT EXISTS(SELECT 1 FROM pg_depend d WHERE d.objid=c.oid AND d.deptype='e') ORDER BY c.oid`;
    for (const v of await q(VISTAS)) yield linea(`CREATE ${v.relkind === "m" ? "MATERIALIZED " : ""}VIEW public.${id(v.relname)} AS ${v.def}`);
    for (const i of await q(`SELECT pg_get_indexdef(i.indexrelid) AS def FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid JOIN pg_class t ON t.oid=i.indrelid
        WHERE c.relnamespace='public'::regnamespace AND t.relkind IN ('r','m') AND i.indisvalid AND NOT EXISTS(SELECT 1 FROM pg_constraint k WHERE k.conindid=i.indexrelid AND k.contype IN ('p','u','x')) ORDER BY c.relname`)) yield linea(i.def + ";");
    for (const t of await q("SELECT pg_get_triggerdef(g.oid) AS def FROM pg_trigger g JOIN pg_class t ON t.oid=g.tgrelid WHERE NOT g.tgisinternal AND t.relnamespace='public'::regnamespace ORDER BY t.relname,g.tgname")) yield linea(t.def + ";");
    yield linea(`-- Fin de la copia: ${resumen.tablas} tablas, ${resumen.filas} filas.`);
    await client.query("COMMIT");
  } catch (e) { await client.query("ROLLBACK").catch(() => {}); throw e; }
}
