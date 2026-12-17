# Estándar de documentación

Cada módulo auditado deja:
1. `docs/<modulo>/REGISTRO.md` — alcance, estado inicial, hallazgos (id, gravedad, estado),
   decisiones pendientes de negocio y bitácora de ciclos con commits.
2. Capítulos de ayuda en `src/modules/guias-catalogo.js`: uso diario, «Si algo falla»,
   «Quién puede hacer qué», glosario. El test `tests/modules/guias-departamentos.test.js` los valida.
3. Un ADR en `docs/adr/` por cada decisión que cambie reglas de datos o de negocio.
4. Tests junto al cambio: puros en `tests/modules/`, de base en `tests/db/`, y de introspección
   cuando hay que blindar una invariante del monolito.
5. Lo ajeno al módulo se anota en `docs/AUDITORIA_GLOBAL_PENDIENTE.md`, no se arregla de paso.
