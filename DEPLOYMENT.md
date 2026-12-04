# Despliegue y operación

SecretDrop debe ejecutarse como **una sola instancia** detrás de un proxy TLS. Los bloqueos de consumo, la cuota y los límites de frecuencia son locales al proceso; varias réplicas compartiendo el mismo volumen romperían esas garantías. El proxy debe controlar la identidad del cliente y conservar el host público, como se detalla abajo.

## Docker Compose

1. Copia `.env.example` a `.env`, genera `SECRETDROP_SESSION_SECRET` con `openssl rand -hex 32` y configura OIDC con URLs HTTPS públicas. Añade `SECRETDROP_ENROLL_URL` con el flujo de alta de tu proveedor: es el botón «Request an account» de la portada y sin ella no aparece — que es lo correcto si tu proveedor no tiene alta autoservicio.
2. Ejecuta `docker compose up -d --build`.
3. Publica únicamente el proxy HTTPS; Compose enlaza la aplicación a `127.0.0.1:3461`.

El contenedor corre sin root, sin capacidades, con raíz de solo lectura y un volumen persistente en `/data`. Los límites predeterminados son 100 MiB y 1000 registros (incluidas las lápidas retenidas); ajústalos con `SECRETDROP_MAX_STORE_BYTES` y `SECRETDROP_MAX_ACTIVE_SECRETS`.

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

No hagas copias de seguridad de `/data`: una copia puede reintroducir criptogramas que el servicio ya prometió quemar. El último consumo escribe primero una lápida sin criptograma y la retiene siete días, de modo que una caída no revive el secreto. Los secretos no consumidos caducados se eliminan al acceder, al iniciar el proceso o mediante la limpieza autenticada. Supervisa espacio, respuestas 429/507/503 y reinicios.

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

### Baseline Go revisado

`release/rollback.json` fija Go 0.9.1 por digest, source, run e intento.
La verificación exige publicación terminal verde del tag y certificado de ese
run/intento; no acepta el último run ni campos libres de un predicate. La imagen
0.9.1 histórica no declara labels del nuevo contrato: su admisión inicial requiere
la identidad exacta y revisión del formato. Las candidatas nuevas deben declarar
`secretdrop-meta-v1` y el digest exacto de la imagen con la que CI ensayó el retorno.

El ensayo añade Go 0.9.1 → runtime OCI candidato → el mismo Go 0.9.1, conserva
la regresión Node y comprueba contadores cero/parciales/finales, fechas en ms,
lápidas sin criptograma, propietarios y revocaciones en ambos sentidos. Nunca
restaura datos. Estas pruebas no activan una instalación ni autorizan releases.
El versionado 0.9.x permite estudiar parches; una nueva minor 0.x, cambio de
formato, UID, configuración, permisos o migración necesita revisión separada.

## Release automática semanal

Los lunes a las 14:17 UTC, `release-auto.yml` mira qué ha entrado en `main` desde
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
hay uno abierto. El origen de este mecanismo es `kaicorplabs-infra/historia/47`.
