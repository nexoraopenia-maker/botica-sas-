/** Lectura del certificado digital: los formatos que entregan las certificadoras siguen abriendo y un archivo hostil no bloquea el servidor. */
import forge from "node-forge";
import { describe, expect, it } from "vitest";
import { loadPfx, normalizeCertificateFile } from "@/lib/sunat/certificate";

const keys = forge.pki.rsa.generateKeyPair(2048);
const cert = forge.pki.createCertificate();
cert.publicKey = keys.publicKey;
cert.serialNumber = "01";
cert.validity.notBefore = new Date(Date.now() - 86_400_000);
cert.validity.notAfter = new Date(Date.now() + 365 * 86_400_000);
const attrs = [{ name: "commonName", value: "BOTICA PRUEBA SAC" }, { shortName: "OU", value: "20100070970" }];
cert.setSubject(attrs);
cert.setIssuer(attrs);
cert.sign(keys.privateKey, forge.md.sha256.create());

const PASSWORD = "clave123";
const certPem = forge.pki.certificateToPem(cert);
const pfx = (algorithm: "3des" | "aes128" | "aes256") => Buffer.from(forge.asn1.toDer(forge.pkcs12.toPkcs12Asn1(keys.privateKey, [cert], PASSWORD, { algorithm })).getBytes(), "binary");
const read = (file: Buffer, name: string, password = PASSWORD) => loadPfx(Buffer.from(normalizeCertificateFile(file, name, password)), password);

describe("formatos de certificado admitidos", () => {
  it.each(["3des", "aes128", "aes256"] as const)("abre un .pfx cifrado con %s y rechaza otra contraseña", (algorithm) => {
    const file = pfx(algorithm);
    expect(read(file, "c.pfx").rucInSubject).toBe("20100070970");
    expect(() => read(file, "c.pfx", "incorrecta")).toThrow();
  });
  it("abre un PEM con la llave en claro, cifrada, con saltos de Windows o con texto antes de cada bloque", () => {
    const plain = `${certPem}\n${forge.pki.privateKeyToPem(keys.privateKey)}`;
    const encrypted = `${certPem}\n${forge.pki.encryptRsaPrivateKey(keys.privateKey, PASSWORD, { algorithm: "aes256" })}`;
    const annotated = `Bag Attributes\n    friendlyName: botica\n${plain}`;
    const crlf = plain.replace(/\r?\n/g, "\r\n");
    const fingerprints = [plain, encrypted, annotated, crlf].map((pem) => read(Buffer.from(pem), "c.pem").fingerprint);
    expect(new Set(fingerprints).size).toBe(1);
  });
});

describe("archivos hostiles dentro del límite de 50 KB", () => {
  /** Las versiones vulnerables de node-forge tardaban más de un segundo en cada uno de estos */
  const quickly = (fn: () => unknown) => {
    const start = performance.now();
    expect(fn).toThrow();
    expect(performance.now() - start).toBeLessThan(500);
  };
  it("un PEM con una cabecera larguísima se rechaza al instante", () => {
    const body = `MIIB${"A".repeat(60)}`;
    const header = `Proc-Type: ${" ".repeat(49_000)}x`;
    quickly(() => normalizeCertificateFile(Buffer.from(`-----BEGIN CERTIFICATE-----\n${header}\n\n${body}\n-----END CERTIFICATE-----\n-----BEGIN PRIVATE KEY-----\n${body}\n-----END PRIVATE KEY-----`), "x.pem", PASSWORD));
  });
  it("un .pfx con miles de estructuras anidadas se rechaza al instante", () => {
    const length = (n: number) => (n < 128 ? [n] : n < 256 ? [0x81, n] : [0x82, n >> 8, n & 255]);
    let der: number[] = [0x05, 0x00];
    while (der.length < 48_000) der = [0x03, ...length(der.length + 1), 0x00, ...der];
    quickly(() => loadPfx(Buffer.from(der), PASSWORD));
  });
});
