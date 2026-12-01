# Seguridad de dependencias

Revisión del 1 de diciembre de 2026 sobre `pnpm audit`. Antes: 31 avisos (1 crítico, 11 altos, 10 moderados, 9 bajos). Después: 1 aviso alto, que no se alcanza (ver «Pendiente»).

## Dónde se usa cada paquete

| Paquete | Cómo llega | ¿En el servidor desplegado? | Uso en el ERP |
|---|---|---|---|
| `node-forge` | dependencia directa | Sí | Solo `src/lib/sunat/certificate.ts`: abrir el certificado digital (.pfx o .pem) que sube el negocio |
| `fast-xml-parser` | dependencia directa | Sí | Leer la respuesta de SUNAT y el XML de compras |
| `mysql2` | `prisma` (línea de comandos) | No | Ninguno: la base es PostgreSQL |
| `deepmerge-ts`, `effect` | `prisma` → `@prisma/config` | No | Leer `prisma.config.ts` al ejecutar la línea de comandos |
| `cross-spawn`, `fast-uri` | `prisma` → `@prisma/dev` | No | Herramientas de desarrollo local de Prisma |

«No» se comprobó en el build: ningún archivo de las funciones del servidor incluye esos paquetes ni texto característico de su código. Aparecen en `pnpm audit --prod` porque `prisma` es dependencia opcional declarada de `@prisma/client`.

## node-forge: impacto antes de actualizar (1.4.0)

La firma XML **no** usa node-forge (la hace `xml-crypto` con la criptografía de Node), y el ERP no usa TLS, HTTP, Ed25519, AES-GCM ni la verificación de firmas o de cadenas de certificados de esta librería. Esos avisos no se alcanzaban.

Sí se alcanzaban los de lectura de archivos: un archivo preparado a propósito, dentro del límite de 50 KB de la carga, bloqueaba el servidor entre 1 y 3 segundos. Hacía falta un usuario con permiso de configuración del negocio o un superadministrador, pero el servidor es compartido entre negocios. Corregido en 1.4.4; `tests/unit/certificate-files.test.ts` lo vigila.

Con certificados de prueba generados con OpenSSL 3, 1.4.0 y 1.4.4 leen igual diez formatos (AES-256, 3DES, RC2, una iteración, PEM en claro y cifrado, cadena, saltos de Windows): misma huella, serie y una llave que firma correctamente.

## Versiones actualizadas

| Paquete | Antes | Ahora |
|---|---|---|
| `node-forge` | 1.4.0 | 1.4.4 |
| `fast-xml-parser` | 5.11.2 | 5.12.1 |
| `prisma`, `@prisma/client`, `@prisma/adapter-pg` | 7.10.0 | 7.10.1 (trae `mysql2` 3.24.4 y `deepmerge-ts` 8.0.2) |
| `cross-spawn` (indirecta) | 7.0.6 | 7.1.2 |
| `fast-uri` (indirecta) | 3.1.8 | 3.1.9 |

No actualice Prisma con `@latest`: esa etiqueta apunta hoy a una versión 8 candidata.

## Pendiente

**`effect` 3.20.0** (alto, GHSA-7589-6fvf-x4pw; corregido en 3.22.1). `@prisma/config` 7.10.1 fija esa versión exacta. No se fuerza con `overrides` porque sería una combinación que Prisma no publica, y el fallo no se alcanza:

- Afecta a `Schema.TemplateLiteral` al validar texto de un atacante; `@prisma/config` no usa esa función.
- El paquete solo se carga al ejecutar la línea de comandos de Prisma, con el archivo de configuración del repositorio. No atiende peticiones.

Revisar al actualizar Prisma. Si Prisma no lo corrige y una política exige cero avisos, la alternativa es un `override` a 3.22.x y volver a probar `prisma generate` y `prisma migrate deploy`.

## Limitación conocida del certificado

Un certificado con cifrado moderno (AES), sea .pfx o PEM con la llave cifrada, no se abre si su contraseña tiene tildes o «ñ»: ocurría ya con 1.4.0 y sigue en 1.4.4. Un .pfx con 3DES y un PEM con la llave sin cifrar sí abren.

La carga lo detecta (`CERT_PASSWORD_CHARS`) y pide exportar el certificado con una contraseña sin esos caracteres. En un .pfx, una contraseña mal escrita sigue dando el mensaje de contraseña incorrecta, porque el control de integridad la distingue. En un PEM cifrado no se pueden distinguir los dos casos y el mensaje pide revisar también lo escrito.

## Cómo volver a revisar

```bash
pnpm audit
pnpm why <paquete>
```
