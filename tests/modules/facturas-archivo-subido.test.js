import { test } from "node:test";
import assert from "node:assert/strict";
import { tipoReal, validarSubida, MAX_TOTAL_SUBIDA } from "../../src/modules/facturas/archivo-subido.js";

const conCabecera = (bytes) => Buffer.concat([Buffer.from(bytes), Buffer.alloc(32)]);

test("reconoce PDF y las fotos de móvil por su contenido", () => {
  assert.equal(tipoReal(conCabecera([0x25, 0x50, 0x44, 0x46, 0x2d])), "application/pdf");
  assert.equal(tipoReal(conCabecera([0xff, 0xd8, 0xff, 0xe0])), "image/jpeg");
  assert.equal(tipoReal(conCabecera([0x89, 0x50, 0x4e, 0x47])), "image/png");
  assert.equal(tipoReal(Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypheic"), Buffer.alloc(16)])), "image/heic");
});

test("un HTML o un SVG con nombre de PDF no pasa", () => {
  assert.equal(tipoReal(Buffer.from("<html><script>alert(1)</script></html>")), null);
  assert.equal(tipoReal(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), null);
  assert.equal(tipoReal(Buffer.alloc(3)), null);
});

test("una tanda demasiado grande se rechaza explicando qué hacer", () => {
  const r = validarSubida([{ size: MAX_TOTAL_SUBIDA }, { size: 1 }]);
  assert.equal(r.ok, false);
  assert.equal(r.status, 413);
  assert.match(r.error, /varias tandas/);
  assert.equal(validarSubida([{ size: 5 * 1048576 }]).ok, true);
});
