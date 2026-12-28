# Contratos: qué tiene que cumplir otra implementación para ser este servicio

Escrito el 06-09-2026 para el port; actualizado el 08-09-2026 tras retirar el
backend Node del árbol activo. Go es la única implementación mantenida. Las
referencias históricas a funciones de Next/Node explican el origen del contrato,
no rutas de código vigentes. Lo que manda son las suites
—`scripts/test-contratos.mjs` y las que ya había—; esto explica **dónde una
reescritura se desvía sin que nadie lo note**.

## Cómo se apunta una suite a otra implementación

Las suites no saben qué las sirve. Se cambia el arranque, no las pruebas:

```bash
SECRETDROP_TEST_LAUNCH="./secretdrop" \
SECRETDROP_TEST_BUILD_STAMP="./secretdrop" \
  ./scripts/run-suites.sh
```

`SECRETDROP_TEST_LAUNCH` es la orden que levanta el servidor; por omisión el
binario Go `./secretdrop`. `SECRETDROP_TEST_BUILD_STAMP` es el fichero cuya
fecha delata un build viejo; si no existe, esa comprobación se salta avisando.
Todo lo demás —puerto, almacén, variables `SECRETDROP_*`, proveedor de
mentira— se mantiene igual a propósito: **el contrato es el entorno y el HTTP,
no el runtime**.

## El listado, y una corrección de lo que aquí ponía

`GET /api/secrets` sale de un índice en memoria. Al cargarse el módulo de esa
ruta se lanza `cleanupExpired()`, que recorre el almacén con `loadMeta()` —y
`loadMeta()` cachea—, así que **el índice sí se rellena desde disco**.

La primera versión de este documento afirmaba lo contrario: que nadie lo
reconstruía y que tras un reinicio la lista aparecía vacía. Era falso, y la
prueba que lo "demostraba" sembraba ficheros **después** de arrancar, cuando ese
recorrido ya había pasado. Una prueba que confirma lo que uno cree y no lo que
el programa hace.

Lo que sí había, y se arregló el 06-09: el barrido se lanzaba **sin esperarlo**,
así que la primera petición al listado corría a la vez. Con 2000 registros
sembrados antes de arrancar, ese primer listado devolvía **1606 de 2000**. Con
1000 salía completo: es una carrera, no un umbral. No se perdían datos —los
enlaces van por id y leen disco— pero a alguien podían faltarle secretos de su
lista justo después de un despliegue, y aparecer minutos después.

El arreglo de Node guardaba la promesa y el listado la esperaba. En Go,
`Store.Hydrate()` reconstruye el índice antes de aceptar peticiones. `scripts/test-reinicio.sh` es
la regresión: siembra propios, ajenos y sin dueño **antes** de que exista el
servidor, hace que la primera petición sea el listado, y después crea por la API,
para el servidor y lo vuelve a arrancar con el mismo almacén.

**Lo que un port debe garantizar**, y es lo único que se congela aquí: en la
primera petición tras arrancar, el listado ya está completo; enseña sólo lo del
titular, vivo y no quemado; y excluye lo de otras cuentas y lo que no tiene
dueño. **Cómo** lo consiga —índice en memoria, lectura por petición, lo que
sea— es asunto suyo.

## Panel del titular

El listado anterior conserva su contrato. La interfaz autenticada usa
`GET /api/account/secrets`. Devuelve `now` y una matriz `secrets` con
`id`, `createdAt`, `expiresAt`, `maxViews`, `viewCount`, `state` y, si existe,
`closedAt`. Los tiempos son milisegundos desde la época Unix. Solo incluye
registros del `sub` autenticado. Omite el titular, el correo, el criptograma,
el IV y los permisos. Los alias viven en la pestaña y la vista del
destinatario no consume lecturas.

| Estado | Condición |
| --- | --- |
| `unopened` | Enlace activo con cero lecturas |
| `opened` | Enlace activo con lecturas pendientes tras el primer uso |
| `spent` | Última lectura consumida |
| `revoked` | Revocación manual confirmada |
| `expired` | Plazo cumplido y pendiente de limpieza |

El servidor excluye los cierres a partir del séptimo día desde `burnedAt`.
La caducidad sin consumo final no genera un registro nuevo. Si una página
ve caducar un enlace, puede conservar su resumen en memoria hasta la
recarga, con el mismo límite máximo. Esto no retrasa el borrado del servidor.

`POST /api/account/secrets/<id>/revoke` exige la misma cuenta y las
comprobaciones de origen de las escrituras. No necesita cuerpo. Bajo el
bloqueo del ID se comprueba el titular y se guarda la lápida con
`burned: true`, `burnedAt`, `revoked: true`, el contador real y los campos
`iv` y `ciphertext` vacíos. El 200 devuelve `secret` con el resumen
confirmado. Repetir la revocación conserva la fecha de cierre original.
Un ID ausente o ajeno devuelve 404. Uno agotado o caducado aún presente
devuelve 410. Un fallo de escritura devuelve 503 y no confirma el cierre.
Una lectura que obtuviera primero el bloqueo puede haber usado una vista.

Ambas rutas del panel exigen la cookie y `X-SecretDrop-Panel`. La página
autenticada entrega en `data-panel-id` una marca ligada a la sesión.
Si no coincide o la sesión caduca, el servidor devuelve 401. La interfaz
descarta los datos del panel. En las rutas anteriores de creación se valida
la marca si se recibe, por compatibilidad con los clientes existentes.

## Formatos dentro del mensaje cifrado

El cliente prepara una sola cadena UTF-8 antes de aplicar AES-256-GCM.
`src/delivery/content.ts` describe los formatos. El `PUT` conserva los
campos `ciphertext`, `iv`, `ttlHours` y `maxViews`. La API de cuenta,
los ficheros, la clave del fragmento y el consumo conservan su contrato.

- Los mensajes ordinarios se cifran como hasta ahora. Las contraseñas,
  credenciales y fragmentos de código llevan el carácter U+001E, seguido de
  `SecretDrop/1/`, el tipo (`password`, `credentials` o `code`) y un salto LF.
- El contenido de `credentials` tiene tres líneas en orden de servicio,
  usuario y contraseña. La primera puede estar vacía. No se recortan espacios.
- Si un mensaje nuevo comienza por el prefijo reservado, se antepone una
  cabecera `message` para conservar el literal. Un lector anterior puede
  mostrar la cabecera de los formatos nuevos junto con el texto. El lector
  actual muestra íntegros los registros desconocidos o mal formados.
- El límite anterior de 256 KiB de criptograma en base64 equivale a 196 592
  bytes antes del cifrado, incluida la cabecera si procede. La etiqueta de
  autenticación ocupa otros 16 bytes.

Antes de crear el enlace, la vista previa usa el borrador de la pestaña.
Después de crearlo, el panel conserva solo el resumen y el enlace completo
mientras siga abierto el resultado. Mostrar de nuevo una lectura oculta
reutiliza el estado local. La confirmación al cerrar la última lectura no
retrasa el consumo ni la eliminación del criptograma.

## Lo que hay que reproducir a propósito

La cuota cuenta lápidas y mezcla dos medidas. `saveNewMeta()` recorre todos los
`meta.json` sin filtrar quemados ni caducados: las lápidas cuentan para el
límite de 1000 y para los 100 MiB. Y suma **bytes en disco** de lo existente
contra el **JSON compacto** del registro nuevo. «1000 secretos activos» no
describe lo que hace el código.

Se mantienen las dos medidas y el cómputo de las lápidas. Si se alcanza
algún límite se ejecuta una limpieza y se vuelve a calcular la cuota una
vez antes de responder 507. Un registro pendiente de limpieza puede liberar
espacio en ese mismo intento. Una lápida reciente sigue contando.

## Lectura explícita y cortes de conexión

El visor usa `POST /api/secrets/<id>/reveal` con `X-SecretDrop-Reveal`,
un valor nuevo de 16 bytes aleatorios en base64url canónico sin relleno por
pulsación. Es independiente de la clave. Se omiten cookies y referente.
El servidor exige la cabecera y rechaza las precargas, las navegaciones
directas identificadas por el navegador y las peticiones de otro sitio.
El GET de clientes anteriores sigue disponible. HEAD devuelve 405 sin leer.

- El contador y la huella de cada intento se guardan en la misma escritura
  bajo el bloqueo del ID. El campo opcional `readProofs` admite hasta diez
  huellas del ID y del intento, con SHA-256 truncado a 16 bytes. Al agotarse
  el enlace solo queda la última. Una revocación elimina todas.
- El éxito lleva `X-SecretDrop-Read: counted`. Un reenvío reconocido recibe
  409 con esa misma señal, sin criptograma ni otro descuento. El POST que
  agota el enlace y su repetición reconocida llevan además
  `X-SecretDrop-Last: 1`. La marca vence con la lápida. Los intentos
  independientes conservan el límite normal. El 429 del limitador anterior
  al consumo lleva `X-SecretDrop-Read: not-counted`.
- La pérdida de la respuesta no permite recuperar una lectura. Ante un
  corte sin confirmación el visor indica la incertidumbre y no lanza otro
  intento. El plazo de 20 segundos incluye la descarga del cuerpo y se
  comprueba de nuevo al volver del segundo plano. Solo se reconoce la
  confirmación de un 200 o un 409. El visor retira el fragmento antes del
  envío. Recargar o retroceder conserva únicamente el estado de cierre y,
  en una interrupción, un aviso sin identificadores, clave, recuentos ni
  contenido. La solicitud de otro enlace se copia a petición del usuario.
- La dirección privada no aparece en las etiquetas sociales, en el mapa del
  sitio ni en los enlaces alternativos de idioma. El visor y el panel tienen
  `noindex` y `no-store`. Solo la portada anuncia URL canónica y alternativas.

## Lo que está congelado

**Almacén** — `/data/<id>/meta.json`, ids base64url de 12 caracteres (9 bytes),
fechas en milisegundos. TTL 1–168 h (24 por defecto), 1–10 usos (1 por defecto),
criptograma hasta 256 Ki caracteres, iv hasta 256.

| Estado del registro | `GET /api/secrets/<id>` |
|---|---|
| vivo | 200 con criptograma, cuenta la vista, quema en el último uso |
| agotado o revocado / lápida | 410 |
| caducado | 410 si todavía está registrado, 404 una vez eliminado |
| heredado sin `owner` | 200; su enlace vive, pero no sale en ningún listado |
| id desconocido o con forma inválida | 404 |
| no se puede consumir con seguridad | 503 |

Una lápida es un registro `burned` **sin criptograma**, con `burnedAt`, que se
conserva hasta el primer barrido o acceso a partir de los siete días desde
`burnedAt`. La caducidad original no acorta esa retención. Una lápida
heredada sin fecha de consumo sigue siendo elegible para la purga.

Un registro vivo admite lecturas únicamente con `now < expiresAt` en
milisegundos. La caducidad de acceso es independiente de la retirada del
fichero. El arranque, el barrido cada minuto, la limpieza autenticada y
el reintento de cuota aplican el mismo criterio y se serializan entre sí.
El proceso espera al trabajador durante la parada. El barrido de mensajes
no modifica las revocaciones de sesión ni recorre enlaces simbólicos. Un fallo de borrado se
reintenta sin entregar el mensaje. El registro agregado de errores omite
identificadores, rutas y contenido.

**Sesión** — cookie `secretdrop_session`, carga base64url firmada con
HMAC-SHA256, `sub`, `email`, `name` opcional, `iat` y `exp` en milisegundos.
12 h por defecto, configurable entre 1 y 24. `HttpOnly`, `Secure` en producción,
`SameSite=Lax`, `Path=/`.

**La firma se verifica sobre los bytes recibidos**, no sobre el JSON vuelto a
serializar. Un port que decodifique, reserialice y luego verifique aceptaría
cualquier reordenación o espaciado que produzca el mismo objeto. Está en la
suite: la misma carga recodificada con la firma de la original se rechaza.

**Revocación** — `revocaciones.json`, retención 25 h. Sólo llega por aviso de
back-channel; no hay comprobación de permisos por petición. Desde el 06-09 el
aviso exige `exp`, un aviso con sólo `sid` se rechaza porque aquí la cookie no
lleva `sid`, y el `jti` se apunta **después** de que la revocación esté escrita,
para que un reintento pueda terminar lo que un fallo de disco dejó a medias.

Al arrancar y cada minuto se revisan por separado las marcas de sesión.
Se conservan las más recientes por persona y solo se reescribe la lista
cuando hace falta. Se acepta la ausencia inicial del fichero en una
instalación sin cierres. Si desaparece después de haberlo detectado en ese
proceso o resulta ilegible o ambiguo, una sesión con firma y plazo válidos
obtiene 503. Se conservan sus alias locales y el fichero original. Una
sesión revocada obtiene 401. La lectura pública de enlaces es independiente.

## Estado del port

El backend Go pasa hoy, con las mismas suites y sin tocarlas:

| | contra Node | contra Go |
|---|---|---|
| `auth` | 34 | 34 |
| `secretos` | 53 | 53 |
| `contratos` | 23 | 23 |
| `interfaz` | 37 | 37 |
| `backchannel` | ✓ | ✓ |
| reinicio en frío y tras rearranque | ✓ | ✓ |
| `navegador` | 28 | 28 |
| `navegador`, contra la **imagen** | — | 28 |
| `compatibilidad` (Node → Go → Node) | 22, alternando | 22, alternando |

Más las suyas propias en Go: carreras del almacén —treinta lectores contra un
secreto de un solo uso, veinte vueltas—, persistencia antes de entregar,
lápidas, purga al hidratar, cuota con lápidas dentro, y la sesión con su carga
recodificada y su lista de revocación.

CI corre las dos, así que una divergencia se ve el día que aparece.

**La pantalla ya es de las dos.** Go sirve la capa de alrededor —cabeceras, CSP
con nonce por respuesta, el visor, `robots.txt` y los 404 de verdad—, congelada
en la suite `interfaz`, y ahora también React: los mismos componentes,
compilados con vite y embebidos en el binario con `go:embed`.

La otra mitad se demuestra con un navegador de verdad, y ésa es la suite
`navegador`: Chromium sobre HTTPS con certificado propio, contra el proveedor
sintético que completa la entrada —el que firma avisos vive en las suites de
back-channel y compatibilidad, no aquí—. Entra, crea, comparte, abre el enlace en **otro contexto
de navegador sin cookies**, descifra, comprueba que sólo se entrega una vez,
que un enlace sin la clave del fragmento no lo gasta, y sale **por su botón**.
Vigila además que la cookie de sesión sea `Secure`, `HttpOnly` y `SameSite=Lax`,
que la CSP lleve su nonce, y —leyendo todas las peticiones que salen— que ni el
texto claro ni la clave lleguen nunca al servidor. Y que la página tenga
aspecto: estilos aplicados de verdad, el logo cargado y la tarjeta de enlace
con su imagen.

**Lo que lee un rastreador va byte a byte.** `robots.txt` y `/sitemap.xml` los
lee alguien de fuera, así que el día del cambio de implementación no puede
variar lo que ve: se comparan cuerpos exactos, no «contiene». El port tenía los
suyos —decía `Allow: /$`, no prohibía `/api/`, le faltaban las líneas `Host` y
`Sitemap`, y el mapa daba 404— y ninguna prueba los miraba. La variante sin host
público la fija la suite `interfaz`; la variante con host, la de navegador, que
es la que configura uno.

No sabe contra qué implementación corre: se apunta con `SECRETDROP_TEST_LAUNCH`
igual que las demás. Playwright es dependencia de desarrollo con versión fija y
**no entra en ninguna imagen**; el navegador se instala sólo en CI.

**Y hay que correrla contra la imagen, no sólo contra el binario.**
`scripts/lanzar-imagen.sh` la arranca como si fuera un binario más para poder
apuntarle el mismo recorrido sin tocarlo. No es una precaución teórica: la
primera imagen se construía sin `postcss.config.mjs`, así que vite emitía el
CSS fuente **sin una sola utilidad de Tailwind generada** y la página salía sin
estilos. El build no fallaba, el asset se servía con su MIME correcto y pesaba
parecido —34 KB contra 41 KB—, y ninguna prueba contra el binario podía verlo,
porque el binario se compila con los assets buenos. Comprobar que el CSS
responde 200 no distingue un caso del otro: hay que preguntarle al navegador
qué ha aplicado. La suite mira el `borderTopWidth` del pie, que sin Tailwind es
0px. Las suites HTTP siguen corriendo contra el binario: hacerlas funcionar
contra un contenedor pediría montar el almacén y rehacer la parada entre
suites, y eso ya sería otro laboratorio.

**Lo que Next servía desde disco hay que servirlo a propósito.** `public/` no
tenía ruta en Go: `/kaicorp-mark.png` y `/og.jpg` daban 404 —el pie sin logo y
la vista previa de los enlaces rota— sin que fallara nada más. Ahora vite los
copia a `dist` y viajan embebidos, con caché de una hora y **no eterna**, al
revés que los recursos con hash: su nombre no cambia con el contenido, y un
`/og.jpg` inmutable en el navegador de alguien es una tarjeta desfasada para
siempre. La plantilla emite además `og:image` y `og:locale`, que faltaban:
declaraba `summary_large_image` sin imagen.

**Salir se prueba por su botón.** El menú de cuenta y el `Sign out` de dentro,
no un `POST` a `/api/auth/logout`. La primera versión hacía el POST a mano tras
un clic con `.catch(() => {})` que se tragaba el fallo: probaba la ruta, no el
logout.

**El pie era un componente de servidor en Next.** Leía
`KAICORP_FOOTER_LINKS` él mismo, y en Next lo renderiza el servidor. Compilado
para el navegador no hay entorno: vite sustituye `process.env` por `{}`, así que
la bandera quedaba siempre apagada y los enlaces al resto de servicios
desaparecían **sin que fallara nada**. La variable está puesta en producción.
El componente viene GENERADO del repo del tema y se comparte con los otros
seis servicios, así que no se le toca la lógica: la decisión la toma ahora el
servidor y baja como `data-footer-links`; React consume ese atributo.
Es el único hallazgo de esta tanda que no da la cara solo, y por eso tiene
comprobación propia en la suite.

**Abrir un enlace no puede gastar el secreto.** `/v/<id>` no lee ni toca el
almacén. El navegador exige los 32 bytes de clave en base64url canónico sin
relleno y una acción explícita del destinatario. Al confirmar, retira el
fragmento de la entrada actual antes de solicitar el criptograma. Volver o
recargar no vuelve a pedirlo. Una clave válida de otro enlace sólo se detecta
al descifrar, cuando la lectura ya cuenta.

**Repetir una creación sin duplicarla.** La interfaz autenticada solicita un
permiso en `POST /api/creation-tickets`. El permiso identifica una cuenta, un
ID aleatorio del servidor y una fecha límite a 15 minutos. No crea registros.
El navegador envía `PUT /api/secrets/<id>` con `Idempotency-Key` y el mismo
JSON cifrado que admite el POST anterior. Una respuesta perdida se recupera
con exactamente los mismos datos y permiso, desde la misma pestaña.

La primera escritura fija la caducidad. Repetirla devuelve la confirmación
inicial sin restablecer lecturas ni pasar de nuevo por cuota. El servidor
rechaza cambios de contenido, IV, plazo o límite con 409 y permisos ajenos
con 403. Devuelve 410 si el permiso caducó o el secreto se agotó. El permiso
vence antes del plazo mínimo de una hora y de la purga de lápidas. No se
guardan permisos ni se modifica el formato del almacén. El POST original
sigue disponible para clientes anteriores y cada POST crea un enlace nuevo.

Y tres cosas que el port dejó escritas porque se descubrieron rompiéndose:

- La cookie del estado OIDC va **URL-encoded**, como la deja Next. Su valor es
  JSON, y `{`, `"` y `,` no son bytes válidos de cookie: `http.SetCookie` los
  borra en silencio y lo que vuelve ya no es JSON. Además así una cookie emitida
  por Node durante una migración se sigue leyendo.
- Las cookies llevan `Secure` **por defecto**, al revés que Node. Node lo ata a
  `NODE_ENV === "production"`, que su imagen trae de fábrica; un binario Go no,
  y el compose de la casa tampoco lo pasa. Copiar esa condición habría emitido
  cookies sin `Secure` en producción el día del despliegue sin que fallara
  ninguna prueba. Se desactiva a mano con `SECRETDROP_INSECURE_COOKIES=1` para
  servir por http en local.
- El POST de creación exige `application/json`. No es formalismo: es lo que
  obliga al navegador a preguntar antes de mandar la cookie desde otro sitio del
  mismo dominio.

## Cambiar de implementación, y volver

`test-compatibilidad.sh` alterna **Node → Go → Node sobre el mismo almacén**, y
nunca los dos a la vez: cada turno para de verdad y se comprueba que el puerto
queda libre antes del siguiente. Dos escritores sobre el mismo directorio no es
un escenario soportado y no se prueba como si lo fuera.

Node siembra cuatro secretos con dos cuentas, gasta uno entero, usa otro una
vez de dos, y revoca una sesión con un aviso de cierre **firmado de verdad**.
Go lo lee: la lápida no resucita, el uso previo se conserva —el siguiente
consumo es el segundo, no el primero—, la cookie emitida por Node sigue
valiendo, el aislamiento entre cuentas se mantiene y la revocación que escribió
Node se respeta. Go escribe lo suyo y revoca otra cuenta. Node vuelve y **nada
de lo gastado resucita**: ni un secreto ni un permiso, los escribiera quien los
escribiera.

**Y se ejecuta contra la imagen exacta a la que se volvería**, no contra el
Node de la rama, que tiene arreglos que esa imagen no lleva:

```bash
npm run build
npm run test:compatibilidad
```

El valor predeterminado fija `ghcr.io/ulzuhan/secretdrop:0.7.3@sha256:4103ac55664ce49d81bf7b38c6cccbee47d06f7e339ed477398c4be1b7065e2d`.
No compila Node desde el repositorio.

En ese modo el lanzador monta el almacén del anfitrión dentro del contenedor
—es lo que permite que las dos se turnen sobre el MISMO directorio— y corre con
el uid de quien lanza, para que los ficheros los pueda leer después el binario
de fuera. Es una prueba del formato de los datos; el perfil de seguridad de
producción se verifica aparte.

Eso es lo que hace segura la vuelta atrás. Un rollback que resucitara secretos
ya entregados sería peor que no poder volver.

## Alcance de la limpieza del 08-09-2026

Se retiran Next, el backend Node, su Dockerfile y la interfaz duplicada. Se
conservan los contratos HTTP, el cifrado, el formato del almacén y la
compatibilidad contra la imagen histórica fijada por digest. Las regresiones
unitarias del backend pasan a Go; las suites HTTP y de navegador siguen vivas.
No cambia la cuota, no hay migración de datos ni se publica o despliega esta
limpieza. Node se usa sólo para construir React y ejecutar herramientas.
