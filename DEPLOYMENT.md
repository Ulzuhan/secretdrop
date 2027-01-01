# Despliegue y operación

SecretDrop debe ejecutarse como **una sola instancia** detrás de un proxy TLS. Los bloqueos de consumo, la cuota y los límites de frecuencia son locales al proceso; varias réplicas compartiendo el mismo volumen romperían esas garantías. El proxy debe controlar la identidad del cliente y conservar el host público, como se detalla abajo.

## Docker Compose

1. Copia `.env.example` a `.env`, genera `SECRETDROP_SESSION_SECRET` con `openssl rand -hex 32` y configura OIDC con URLs HTTPS públicas. Añade `SECRETDROP_ENROLL_URL` con el flujo de alta de tu proveedor: es el botón «Request an account» de la portada y sin ella no aparece — que es lo correcto si tu proveedor no tiene alta autoservicio.
2. Ejecuta `docker compose up -d --build`.
3. Publica únicamente el proxy HTTPS; Compose enlaza la aplicación a `127.0.0.1:3461`.

El contenedor corre sin root, sin capacidades, con raíz de solo lectura y un volumen persistente en `/data`. Los límites predeterminados son 100 MiB y 1000 registros (incluidas las lápidas retenidas); ajústalos con `SECRETDROP_MAX_STORE_BYTES` y `SECRETDROP_MAX_ACTIVE_SECRETS`.

## Reintentos de creación

El proxy debe admitir `POST /api/creation-tickets` y `PUT /api/secrets/<id>`,
conservar la cabecera `Idempotency-Key` y excluirla de los registros. No
almacenes en caché las respuestas de la API. La sesión y el permiso de
creación dependen de `SECRETDROP_SESSION_SECRET`. Mantén su valor durante
un reinicio normal para que la recuperación siga funcionando. Al rotarlo,
las sesiones y los permisos pendientes dejan de ser válidos.

La API anterior sigue disponible. Si se vuelve a una imagen sin las nuevas
rutas, el cliente nuevo no convierte un reintento en otro POST. Los enlaces
creados siguen siendo compatibles con el formato anterior.

## Lectura y vistas previas

Permite `POST /api/secrets/<id>/reveal` y conserva las cabeceras de entrada
`X-SecretDrop-Reveal`, `Origin` y `Sec-Fetch-Site` y las de respuesta
`X-SecretDrop-Read` y `X-SecretDrop-Last`. Desactiva la caché y los reintentos del proxy en todas
las lecturas. Excluye los valores de esas cabeceras de los registros.
No utilices un ID real en una comprobación de disponibilidad. Usa
`GET /api/health`. El visor anterior conserva su GET de consumo.

La marca opcional `readProofs` se escribe con el contador. No hay migración
del volumen. En una reversión, recarga el enlace original con el visor de la
versión anterior. Ese visor no ofrece la deduplicación de la versión nueva.
La política de copias de mensajes y revocaciones permanece intacta.

Solo los archivos estáticos con hash en `/assets/` negocian la variante gzip.
Conserva `Vary: Accept-Encoding`. El HTML sigue siendo privado y sin caché.
Las tarjetas públicas se regeneran con `node scripts/render-cards.mjs` tras
instalar las dependencias de desarrollo y Chromium.

## Panel de la cuenta

El proxy debe permitir `GET /api/account/secrets` y
`POST /api/account/secrets/<id>/revoke`. Conserva `X-SecretDrop-Panel` en
estas rutas y en la creación. El navegador obtiene esta marca del HTML de
su sesión. Exclúyela de los registros y evita almacenar en caché el HTML
de la cuenta y las respuestas de la API. Conserva `Origin` y `Sec-Fetch-Site`.

No se necesita migrar los datos, configurar nuevos secretos de entorno ni
ampliar las copias. Una revocación de enlace usa la misma lápida que el
último consumo, con `revoked: true` y el contador real. Para volver a la
versión anterior cambia la imagen y conserva el volumen actual. Recarga
las pestañas del panel tras el cambio. La imagen anterior también respeta
`burned: true`. El archivo `revocaciones.json` sigue reservado para las
revocaciones de sesión del proveedor.

## Parada ordenada

Al recibir `SIGTERM` el proceso deja de admitir conexiones y **espera** hasta
15 s a que terminen las peticiones en vuelo; sólo entonces sale. Desde 0.9.1:
antes ese drenaje se lanzaba sin esperarlo y el proceso podía salir con una
respuesta a medio escribir. En este servicio eso no es cosmético — la entrega de
un secreto de un solo uso lo gasta, y cortarla deja a quien abrió el enlace sin
lo suyo y sin repetición posible.

Quien orquesta tiene que conceder ese margen: Docker mata a los 10 s por
defecto, así que el compose de este repositorio declara `stop_grace_period: 20s`.
Si despliegas con otra configuración, súbelo ahí también; si no, el drenaje se
corta igual por fuera.

## Datos, copias y recuperación

Excluye el árbol de mensajes de las copias diarias, las instantáneas previas al despliegue y las restauraciones. Si necesitas preservar las revocaciones de sesión, admite únicamente el fichero regular `/data/revocaciones.json` cuando exista. Si no es legible o tiene un formato inesperado, detén la copia. El filtro debe aplicarse también al recuperar generaciones antiguas. Un fichero de revocaciones contiene identificadores y fechas y requiere la misma protección que el resto de los datos de sesión.

- Para revertir la aplicación conserva el volumen vigente. Restaurar mensajes podría reactivar enlaces agotados. Una copia antigua de revocaciones puede omitir cierres de sesión posteriores.
- Si se pierde el volumen también se pierden los enlaces activos. Recupera solo las revocaciones verificadas en un directorio nuevo y rota la clave de sesión antes de volver a admitir tráfico. No sobrescribas una lista vigente.
- Antes de publicar la política de la instancia alojada verifica que **ambas** rutas de copia aplican la exclusión. Las generaciones anteriores pueden conservar contenido cifrado y metadatos hasta su rotación. El aviso de KaiCorp solo se presenta con su host público configurado. En otras instalaciones la política de copias corresponde al operador.

El acceso termina al alcanzar el plazo exacto. El servidor revisa el almacén antes de escuchar, cada minuto y al ejecutar `POST /api/cleanup` con una sesión válida. Una lectura caducada también dispara la eliminación de ese registro. Si falta cuota, se barren los vencidos antes de decidir el 507. El último uso sustituye el registro por una lápida sin criptograma ni IV antes de entregar. Pasados siete días desde ese uso, la lápida queda lista para la limpieza.

Una parada o un error de disco puede retrasar la retirada de los ficheros. El siguiente barrido reintenta los pendientes. Supervisa los avisos agregados de limpieza, espacio, respuestas 429/507/503 y reinicios. La limpieza de mensajes deja intactas las revocaciones.

La clave de descifrado sólo vive en el fragmento de la URL y nunca llega al servidor, pero el criptograma y sus metadatos sí. Evita logs de URL completos, no añadas analítica de terceros y conserva `Referrer-Policy: no-referrer`.

## Lo que se le exige al proxy de delante

Dos cosas, y las dos están comprobadas en vivo contra el túnel de Cloudflare:

- **`X-Forwarded-For` debe llegar con la dirección real al final.** El límite de
  peticiones toma el último valor, no el primero, y eso es deliberado: el primero lo
  escribe quien llama. Verificado — mandando `X-Forwarded-For: 1.2.3.4` desde fuera,
  a la aplicación le llega `1.2.3.4,<la de verdad>`, así que el último es el bueno y
  rotar la cabecera no esquiva nada. **Expuesto sin proxy, sí se esquiva**: de ahí
  que la aplicación deba escuchar sólo en loopback.
- **`Host` debe traer el nombre público.** La comprobación de origen lo usa a él y
  no a `X-Forwarded-Host`, porque esa segunda **el túnel no la reemplaza** —también
  verificado— y quien llama puede escribirla. Si el proxy reescribe `Host` con un
  nombre interno, hay que poner `SECRETDROP_PUBLIC_HOST`.

## Identidad y rotación

Las sesiones firmadas duran 12 horas por defecto (máximo 24). Sí hay revocación local, pero sólo llega por aviso: si el proveedor manda un cierre de sesión por back-channel válido, esa persona queda anotada en `revocaciones.json` (25 h) y sus cookies dejan de valer. Lo que **no** hay es comprobación de permisos en cada petición: deshabilitar una cuenta en OIDC sin que llegue ese aviso no invalida una cookie ya emitida hasta que caduca. Rota `SECRETDROP_SESSION_SECRET` para invalidar todas las sesiones de golpe. Guarda los secretos OIDC fuera de la imagen y restringe la lectura del fichero `.env`.

La revisión de `revocaciones.json` se ejecuta al arrancar y cada minuto.
Si el registro se daña o desaparece durante el proceso, las sesiones que
requieren verificarlo reciben 503. Los enlaces públicos siguen disponibles.
Conserva el original y verifica la procedencia y la vigencia de la lista
antes de reponerla de forma atómica. No sustituyas un fichero dudoso por
un objeto vacío. El servicio vuelve a comprobarlo sin reiniciar. Si falta
al arrancar, la ausencia se interpreta como instalación sin revocaciones.
Antes de reiniciar o restaurar, comprueba si ya existía y sigue el
[procedimiento de recuperación](#datos-copias-y-recuperación).

Antes de actualizar sigue la batería de [CONTRIBUTING.md](CONTRIBUTING.md), incluida la interfaz contra la imagen final y la compatibilidad. No despliegues si falla.

## Runtime React + Go

Desde 0.8.0, `Dockerfile` construye React con Node/Vite y lo embebe en `/usr/local/bin/secretdrop`. La etapa final no contiene Node, npm ni navegadores. UID 10001 y `/data` permanecen iguales. El comando es `secretdrop`; si un compose externo usa un envoltorio para cargar secretos, debe terminar con `exec secretdrop`, no con el arranque histórico de Node.

El binario no lee dotenv por sí solo: Compose carga `.env`; fuera de Compose exporta las variables. Las cookies son Secure por defecto, independientemente de `NODE_ENV`. `SECRETDROP_INSECURE_COOKIES=1` sólo se permite para HTTP local.

## Publicación y promoción

Sólo un push original de etiqueta estable `vX.Y.Z`, coincidente con `package.json`, puede publicar. `main`, PRs y ejecuciones manuales prueban sin publicar. CI construye un único índice OCI AMD64 con SBOM/procedencia, ejecuta suites sobre su runtime exacto, comprueba ambas parejas de retorno y aplica Trivy antes de cualquier escritura al registro. El publicador descarga y verifica ese artefacto, copia los mismos bytes, firma su digest y verifica repositorio/workflow/source/ref antes de promoverlo. No reconstruye entre pruebas y publicación; rechaza sobrescribir una versión existente con otro digest. La firma de procedencia y su verificación pertenecen al workflow actual; no convierten en firmadas las imágenes históricas. Antes de promover un digest nuevo, comprueba sus checks, procedencia firmada para el repositorio/workflow/commit/referencia esperados y escaneo. El SBOM de BuildKit es un artefacto distinto, no una firma por sí mismo.

Ancla por digest, recrea sólo SecretDrop y nunca mantengas dos escritores sobre `/data`. Verifica salud, portada, login y un ciclo con datos sintéticos autorizado; no consumas secretos reales ajenos para probar. Retirar código antiguo no autoriza ni requiere un despliegue.

## Vuelta atrás

La imagen histórica de compatibilidad es:

```text
ghcr.io/ulzuhan/secretdrop:0.7.3@sha256:4103ac55664ce49d81bf7b38c6cccbee47d06f7e339ed477398c4be1b7065e2d
```

La suite alterna esa imagen, Go y esa misma imagen sobre un almacén temporal. Conservarla permite probar formato y revocaciones sin mantener Next en la rama activa. Compatibilidad de datos no significa igualdad de correcciones: 0.7.3 carece de arreglos posteriores, por lo que es una referencia de emergencia, no la versión recomendada.

Para volver a una versión Go anterior, restaura su imagen y recrea sólo el servicio. Si fuese imprescindible volver a 0.7.3, restaura además el comando Node exacto de la configuración archivada de ese despliegue. **No restaures ni vacíes el volumen**: puedes resucitar secretos consumidos o permisos revocados. La limpieza de Git no borra etiquetas, historial ni imágenes publicadas.

### Versión Go de retorno

El script [rollback-baseline.py](scripts/rollback-baseline.py) resuelve el
par de versiones según las [reglas de publicación](release/README.md). Para
una candidata de desarrollo selecciona la última versión publicada de la serie
0.9.x que no supera la de `package.json` y excluye el commit en prueba. CI
comprueba el tag, el commit, la ejecución de publicación, el intento y el digest.
La imagen candidata declara el contrato `secretdrop-meta-v1` y el digest exacto
de la imagen con la que se ensayó el retorno.

El ensayo pasa de la versión anterior a la candidata y vuelve a la misma
versión anterior con un único almacén sintético. Comprueba contadores, fechas
en milisegundos, lápidas sin criptograma, propietarios y revocaciones en ambos
sentidos. La regresión de Node se mantiene por separado. Estas pruebas no
restauran datos, activan instalaciones ni autorizan publicaciones.
El versionado 0.9.x permite estudiar parches; una nueva minor 0.x, cambio de
formato, UID, configuración, permisos o migración necesita revisión separada.

## Release automática semanal

El primer intento programado indica en el resumen la demora aproximada
respecto al lunes a las 14:17 UTC. Antes de repetir una ejecución compara
la hora de creación del evento con la hora de inicio del trabajo.

Solo `release` puede abrir una PR. Con una política `manual` válida y un
motivo en `release/deploy.json`, un cambio de imagen devuelve `manual` y
explica la revisión pendiente. `skip` indica por qué se omite la entrega.
Ninguno de estos resultados solicita un token de escritura. Un ensayo
explícito comprueba el acceso de lectura. Una política inválida o un
control fallido siguen dando error. Antes de etiquetar se comprueba la
política del commit de la versión y de la punta de `main` descargada.

`release-auto.yml` mira qué ha entrado en `main` desde
el último tag. Hay release si se cumple todo esto:

- cada commit es una actualización que Renovate mergeó solo tras el CI
  obligatorio, o un PR que solo toca ficheros que no llegan a la imagen;
- alguno cambia algo más que `.github/` y esos ficheros;
- ninguno toca `release/` ni la persistencia (`internal/store/`);
- `release/deploy.json` dice `auto` y el CI de `main` está en verde.

En ese caso, la App `kaicorp-release` abre «Preparar vX.Y.Z» con el parche
siguiente (`package.json` y `package-lock.json` y `CHANGELOG.md`) y lo deja en auto-merge. Cuando el CI de
`main` termina en verde sobre ese commit, la App crea el tag y `docker.yml` lo publica
como cualquier release. El CD de KaiCorp lo despliega solo, porque es un parche.

Los ficheros que no llegan a la imagen (`OUTSIDE_IMAGE`, en
`scripts/release-auto.py`) son los que no pueden cambiar ni los bytes ni las
etiquetas de lo que se publica:

- `renovate.json` y la propia release automática: su workflow,
  `scripts/release-auto.py`, sus pruebas y este documento;
- las pruebas que solo corren en el job `checks` de `ci.yml`: `**/*_test.go` y
  `scripts/tests/`;
- la documentación: `README.md` y `docs/`.

`ci.yml` no está en la lista, porque `docker.yml` lo llama para construir la
imagen. Tampoco están las suites que el job de imagen ejecuta junto al build
(`run-suites.sh`, `test-*.sh` y sus ayudantes).

Una prueba puede decidir **si** se publica (el CI de `main` tiene que estar en
verde), nunca **qué** se publica. Lo vigilan dos pruebas:

- **La de la etapa final del `Dockerfile`:** comprueba fichero a fichero que
  ninguno llega a ella. `go build` nunca compila un `_test.go`, y otra prueba
  comprueba que ningún `go:embed` los recoja.
- **La de la ruta de build:** recorre lo que ejecutan `docker.yml`, los jobs de
  `ci.yml` que construyen y la acción `verified-oci`, y falla si algo de ello está
  en la lista. Los jobs que solo prueban quedan fuera del recorrido, y la prueba
  comprueba que no pasan nada a los que construyen: ni artefactos ni salidas.

Un PR humano que solo toca `OUTSIDE_IMAGE` no frena la release. Cualquier otro
commit humano, también un PR de Renovate mergeado a mano o un commit sin PR, para
la release automática hasta el siguiente tag: esa release la prepara una persona.
El job queda en verde y dice por qué. Sale en rojo, y GitHub avisa, cuando el CI
de `main` está en rojo, hay una versión preparada sin tag, sigue abierto un PR de
release o un cambio toca `release/` o la persistencia.

Una ejecución a mano (`workflow_dispatch`) es un ensayo salvo que se desmarque
`dry_run`: decide, prueba el token de la App y no abre nada. La clave de la App
vive en el entorno `release`, que solo admite `main`. Para parar las releases
automáticas, `gh workflow disable release-auto.yml` y cerrar el PR de release si
hay uno abierto.
