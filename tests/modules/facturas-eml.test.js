import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { pdfsDeEml } from "../../src/modules/facturas/eml.js";

const pdf = (t) => Buffer.from("%PDF-1.4\n" + t + "\n%%EOF");
const b64 = (b) => b.toString("base64").replace(/.{76}/g, "$&\r\n");

function correo({ asunto, adjuntos, interiores = [] }) {
  const f = "frontera" + Math.random().toString(36).slice(2);
  const partes = [
    `--${f}\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nHola\r\n`,
    ...adjuntos.map(([nombre, b]) => `--${f}\r\nContent-Type: application/pdf; name="${nombre}"\r\nContent-Disposition: attachment; filename="${nombre}"\r\nContent-Transfer-Encoding: base64\r\n\r\n${b64(b)}\r\n`),
    ...interiores.map((e) => `--${f}\r\nContent-Type: message/rfc822\r\nContent-Disposition: attachment; filename="reenviado.eml"\r\n\r\n${e}\r\n`),
  ];
  return `From: gestoria@example.com\r\nSubject: ${asunto}\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary="${f}"\r\n\r\n${partes.join("")}--${f}--\r\n`;
}

describe("PDF dentro de un correo adjunto (.eml)", () => {
  test("saca los PDF con su nombre", () => {
    const r = pdfsDeEml(Buffer.from(correo({ asunto: "NOMINES NOVEMBRE", adjuntos: [["Nomines 11-2026.pdf", pdf("a")], ["Resum costos.pdf", pdf("b")]] })));
    assert.deepEqual(r.map((x) => x.nombre), ["Nomines 11-2026.pdf", "Resum costos.pdf"]);
    assert.equal(r[0].pdf.toString().startsWith("%PDF-"), true);
  });
  test("y los de un correo dentro de otro", () => {
    const dentro = correo({ asunto: "interior", adjuntos: [["recibo.pdf", pdf("c")]] });
    const r = pdfsDeEml(Buffer.from(correo({ asunto: "fuera", adjuntos: [], interiores: [dentro] })));
    assert.deepEqual(r.map((x) => x.nombre), ["recibo.pdf"]);
  });
  test("nombres con acentos en RFC 2231 y en RFC 2047", () => {
    const f = "zz";
    const eml = `Content-Type: multipart/mixed; boundary="${f}"\r\n\r\n--${f}\r\nContent-Type: application/pdf\r\nContent-Disposition: attachment; filename*=utf-8''N%C3%B2mines%20gener.pdf\r\nContent-Transfer-Encoding: base64\r\n\r\n${b64(pdf("d"))}\r\n--${f}\r\nContent-Type: application/pdf; name="=?UTF-8?B?${Buffer.from("Nòmina març.pdf").toString("base64")}?="\r\nContent-Transfer-Encoding: base64\r\n\r\n${b64(pdf("e"))}\r\n--${f}--\r\n`;
    assert.deepEqual(pdfsDeEml(Buffer.from(eml)).map((x) => x.nombre), ["Nòmines gener.pdf", "Nòmina març.pdf"]);
  });
  test("lo que no es PDF se ignora, y basura no rompe", () => {
    assert.deepEqual(pdfsDeEml(Buffer.from("no es un correo")), []);
    assert.deepEqual(pdfsDeEml(Buffer.from(correo({ asunto: "x", adjuntos: [["foto.pdf", Buffer.from("no pdf")]] }))), []);
  });
});

import { readFileSync } from "node:fs";
describe("el buzón de facturas y los correos adjuntos", () => {
  const server = readFileSync(new URL("../../server.js", import.meta.url), "utf8");
  test("los correos adjuntos se abren y de dentro solo salen nóminas", () => {
    const f = server.slice(server.indexOf("if (esEmlAdjunto(parte) || parte._dentroEml)"), server.indexOf("if (parte.mimeType === 'application/pdf' && await correspondeNominas"));
    assert.match(f, /pdfsDeEml\(buffer\)/);
    assert.match(f, /correspondeNominas/);
    assert.match(f, /continue;\s*\}\s*$/);          // nada de dentro sigue hacia Compras
    assert.doesNotMatch(f, /procesarFactura/);
  });
  test("las partes de un correo adjunto quedan marcadas", () => {
    assert.match(server, /result\.push\(dentroEml \? \{ \.\.\.payload, _dentroEml: true \} : payload\)/);
  });
});

import { interpretarClasificacion, TIPOS_NOMINA } from "../../src/modules/rrhh/nominas-ia.js";
describe("lo que dice la IA de un documento de la gestoría", () => {
  test("se lee el JSON aunque venga entre ```", () => {
    const r = interpretarClasificacion('```json\n{"tipo":"resumen_nominas","empresa":"Viva la Pepa","periodo":"2026-06","resumen":"Resum de costos"}\n```');
    assert.equal(r.tipo, "resumen_nominas"); assert.equal(r.periodo, "2026-06");
    assert.ok(TIPOS_NOMINA.has(r.tipo));
  });
  test("un tipo inventado o una respuesta rota es «otro», que nunca entra en Nóminas", () => {
    assert.equal(interpretarClasificacion('{"tipo":"factura"}').tipo, "otro");
    assert.equal(interpretarClasificacion("no sé").tipo, "otro");
    assert.ok(!TIPOS_NOMINA.has("otro") && !TIPOS_NOMINA.has("seguros_sociales"));
  });
  test("la IA clasifica, no pone cifras: lo que diga que es nómina pasa por el lector de siempre", () => {
    const server = readFileSync(new URL("../../server.js", import.meta.url), "utf8");
    const f = server.slice(server.indexOf("if (esEmlAdjunto(parte) || parte._dentroEml)"), server.indexOf("if (parte.mimeType === 'application/pdf' && await correspondeNominas"));
    assert.match(f, /pdfNominas\.push\(d\)/);
    assert.doesNotMatch(f, /procesarFactura/);
  });
});
