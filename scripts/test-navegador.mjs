/**
 * El recorrido completo en un navegador de verdad.
 *
 * Lo que aquí se comprueba no se puede comprobar con `fetch`: que la clave vive
 * en el fragmento y por tanto NO viaja, que el texto claro no sale nunca del
 * navegador, y que abrir el enlace una segunda vez ya no entrega nada.
 *
 * Va sobre HTTPS con un certificado de usar y tirar porque el atributo `Secure`
 * de las cookies no existe sobre http, y es justo lo que se coló en el port.
 */
import { chromium } from "@playwright/test";
import { createServer as createHttpServer, request as httpRequest } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";

const { BASE, EMISOR, PUERTO_APP, PUERTO_TLS, PUERTO_IDP, CERT, LLAVE } = process.env;
const SUB = `sub-navegador-${randomUUID()}`;

let fallos = 0;
const check = (que, real, esperado) => {
  const ok = JSON.stringify(real) === JSON.stringify(esperado);
  if (!ok) fallos++;
  console.log(`  ${ok ? "✓" : "✗"} ${que}${ok ? "" : `  (esperaba ${JSON.stringify(esperado)}, dio ${JSON.stringify(real)})`}`);
};

/**
 * Escribir y crear, aguantando la hidratación.
 *
 * Con Next el `textarea` viene en el HTML y React se engancha después: escribir
 * en ese hueco no actualiza su estado, y el botón se queda deshabilitado para
 * siempre. Con la interfaz montada en cliente el hueco no existe. Se reintenta
 * hasta que el botón se habilita, que es la señal de que React ya está.
 */
async function componerSecreto(pagina, texto) {
  const caja = pagina.locator("textarea");
  if (!await caja.count()) await pagina.locator('[data-action="new"]').click();
  const boton = pagina.getByRole("button", { name: /create encrypted link/i });
  await caja.waitFor({ timeout: 15_000 });
  for (let intento = 0; intento < 40; intento++) {
    await caja.fill(texto);
    if (await boton.isEnabled()) break;
    await pagina.waitForTimeout(250);
  }
  await boton.click();
  await pagina.waitForSelector("text=/ready to share/i", { timeout: 15_000 });
}

async function crearSecreto(pagina, texto) {
  await componerSecreto(pagina, texto);
  await pagina.getByRole("button", { name: /copy/i }).first().click();
  return pagina.evaluate(() => navigator.clipboard.readText());
}

// ── El proveedor de mentira, que sí completa el inicio de sesión ─────
const codigos = new Map();
const idp = createHttpServer((req, res) => {
  const u = new URL(req.url, `http://127.0.0.1:${PUERTO_IDP}`);
  const json = (o) => res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(o));
  if (u.pathname.endsWith("/.well-known/openid-configuration")) {
    return json({
      issuer: EMISOR,
      authorization_endpoint: `${EMISOR}/authorize`,
      token_endpoint: `${EMISOR}/token`,
      userinfo_endpoint: `${EMISOR}/userinfo`,
      end_session_endpoint: `${EMISOR}/logout`,
    });
  }
  if (u.pathname.endsWith("/authorize")) {
    const code = randomUUID();
    codigos.set(code, true);
    const vuelta = new URL(u.searchParams.get("redirect_uri"));
    vuelta.searchParams.set("code", code);
    vuelta.searchParams.set("state", u.searchParams.get("state") ?? "");
    return res.writeHead(302, { Location: vuelta.toString() }).end();
  }
  if (u.pathname.endsWith("/logout")) return res.writeHead(302, { Location: BASE + "/?signed_out=1" }).end();
  if (u.pathname.endsWith("/token")) return json({ access_token: "token-de-pruebas", token_type: "Bearer" });
  if (u.pathname.endsWith("/userinfo")) return json({ sub: SUB, email: `${SUB}@example.invalid`, name: "Quien Prueba" });
  res.writeHead(404).end();
});
await new Promise((listo) => idp.listen(Number(PUERTO_IDP), "127.0.0.1", listo));

// Fallo único después de confirmar el PUT en el servidor de pruebas.
let perderConfirmacion = false;
let lecturaConSesion = false;
let lecturasExplicitas = 0;
let lecturaInvalida = false;
let truncarLectura = false;

// ── Y el HTTPS de delante, para que las cookies puedan ser `Secure` ──
const proxy = createHttpsServer(
  { cert: readFileSync(CERT), key: readFileSync(LLAVE) },
  (req, res) => {
    const lectura = req.method === "POST" && /^\/api\/secrets\/[^/]+\/reveal$/.test(req.url);
    if (lectura) {
      lecturasExplicitas++;
      if (req.headers.cookie || req.headers.referer) lecturaConSesion = true;
      if (!/^[\w-]{22}$/.test(req.headers["x-secretdrop-reveal"] || "")) lecturaInvalida = true;
    }
    if (req.method === "GET" && /^\/api\/secrets\/[^/]+$/.test(req.url)) lecturaInvalida = true;
    const salida = httpRequest(
      { host: "127.0.0.1", port: Number(PUERTO_APP), path: req.url, method: req.method,
        headers: { ...req.headers, "x-forwarded-proto": "https" } },
      (respuesta) => {
        if (truncarLectura && lectura && respuesta.statusCode === 200) {
          truncarLectura = false;
          respuesta.resume();
          res.writeHead(200, {
            "Content-Type": "application/json",
            "X-SecretDrop-Read": respuesta.headers["x-secretdrop-read"],
            "Cache-Control": "no-store",
          }).end('{"ciphertext":');
          return;
        }
        if (perderConfirmacion && req.method === "PUT" && respuesta.statusCode === 200) {
          perderConfirmacion = false;
          respuesta.resume();
          respuesta.on("end", () => res.writeHead(502, { "Cache-Control": "no-store" }).end());
          return;
        }
        res.writeHead(respuesta.statusCode ?? 502, respuesta.headers);
        respuesta.pipe(res);
      }
    );
    salida.on("error", () => res.writeHead(502).end());
    req.pipe(salida);
  }
);
await new Promise((listo) => proxy.listen(Number(PUERTO_TLS), "127.0.0.1", listo));

const navegador = await chromium.launch();
const nuevoContexto = () => navegador.newContext({ ignoreHTTPSErrors: true });

const TEXTO_CLARO = `secreto-en-claro-${randomUUID()}`;

try {
  const contexto = await nuevoContexto();
  await contexto.grantPermissions(["clipboard-read", "clipboard-write"], { origin: BASE });
  const pagina = await contexto.newPage();
  if (process.env.DIAG) {
    pagina.on("console", (m) => console.log("   [consola]", m.type(), m.text().slice(0, 160)));
    pagina.on("pageerror", (e) => console.log("   [error]", String(e).slice(0, 200)));
    pagina.on("requestfailed", (r) => console.log("   [falló]", r.url().slice(0, 90), r.failure()?.errorText));
  }

  // Todo lo que sale del navegador, guardado para poder afirmar qué NO salió.
  const salidas = [];
  pagina.on("request", (r) => salidas.push(`${r.url()} ${r.postData() ?? ""}`));

  console.log("Sin sesión");
  const portada = await pagina.goto(`${BASE}/`, { waitUntil: "networkidle" });
  check("la portada responde", portada.status(), 200);
  check("  con CSP y su nonce", /nonce-/.test(portada.headers()["content-security-policy"] ?? ""), true);
  check("  ofrece el alta del entorno",
    await pagina.locator('a[href="https://idp.example.invalid/if/flow/enroll-secretdrop/"]').count() > 0, true);
  check("  y no hay caja de secreto todavía", await pagina.locator("textarea").count(), 0);
  // Fuera de la lista acotada, pero se añade porque el port lo perdía en
  // silencio: el pie es un componente de SERVIDOR en Next y leía el entorno él
  // mismo. Compilado para el navegador no hay entorno, y la bandera quedaba
  // siempre apagada sin que fallara nada. Sólo se ve renderizando de verdad.
  check("  y el pie enlaza a los otros servicios",
    await pagina.locator('footer a[href="https://link.kaicorplabs.com"]').count() > 0, true);
  check("  TripPanel incluido, en el selector",
    await pagina.locator('#kc-app-switcher a[href="https://trippanel.kaicorplabs.com/?lang=en"]').count(), 1);
  check("  y en el pie",
    await pagina.locator('footer a[href="https://trippanel.kaicorplabs.com"]').count(), 1);

  // Que el CSS llegue con un 200 no dice nada: sin PostCSS, vite emite el CSS
  // fuente sin una sola utilidad generada y la respuesta sigue siendo un 200
  // de tamaño parecido. Lo único que lo distingue es preguntarle al navegador
  // qué ha aplicado de verdad. `border-t` es de Tailwind, está en el pie —que
  // es idéntico en las dos implementaciones— y sin ella el borde mide 0px.
  // No vale cualquier utilidad: `mt-auto` parecía servir y no, porque
  // getComputedStyle devuelve el margen ya resuelto en píxeles.
  const borde = await pagina.locator("footer").evaluate(
    (e) => getComputedStyle(e).borderTopWidth);
  check("  y los estilos están aplicados de verdad", borde, "1px");

  // El logo lo servía Next desde public/. naturalWidth y no el 200: una página
  // de error también responde 200 en algunos servidores, y una imagen rota da
  // cero de ancho pase lo que pase.
  const ancho = await pagina.locator('footer img').first().evaluate(
    (e) => e.naturalWidth);
  check("  y el logo carga", ancho > 0, true);

  // La tarjeta de enlace declara summary_large_image; sin og:image eso es una
  // tarjeta grande vacía.
  const og = await pagina.locator('meta[property="og:image"]').getAttribute("content");
  check("  y la tarjeta de enlace tiene imagen", /\/og\.jpg$/.test(og ?? ""), true);
  const imagen = await pagina.request.get(og ?? `${BASE}/og.jpg`);
  check("    que además se sirve", imagen.status(), 200);

  // La variante CON host público: aquí sí está configurado, y es la que anuncia
  // el sitemap. Sin estas líneas el mapa existe y no se entera nadie.
  const robots = await (await pagina.request.get(`${BASE}/robots.txt`)).text();
  check("  robots anuncia el sitemap",
    robots.endsWith(`Host: ${BASE}\nSitemap: ${BASE}/sitemap.xml\n`), true);
  const mapa = await (await pagina.request.get(`${BASE}/sitemap.xml`)).text();
  check("  y el sitemap lista la portada", mapa.includes(`<loc>${BASE}/</loc>`), true);

  console.log("\nEntrar de verdad, pasando por el proveedor");
  await pagina.goto(`${BASE}/api/auth/login?next=%2F`, { waitUntil: "networkidle" });
  check("vuelve a la aplicación", new URL(pagina.url()).pathname, "/");
  await pagina.waitForSelector(".dashboard .vault", { timeout: 15_000 });
  check("el panel sustituye a la portada",await pagina.locator(".dashboard .vault").count(),1);

  const idioma = async (tab, lang) => {
    if (await tab.locator(".createDialog .quickLang select").count()) {
      await tab.locator(".createDialog .quickLang select").selectOption(lang);
    } else {
      await tab.locator(".kn-languages summary").click();
      await tab.locator(`.kn-languages a[lang="${lang}"]`).click();
    }
    await tab.waitForFunction(l => document.documentElement.lang === l, lang);
  };
  const aviso = pagina.locator(".retention");
  await aviso.locator("summary").press("Enter");
  await aviso.locator("dl").waitFor();
  check("el menú de servicios no implica la política alojada", await aviso.locator(".notice-link").count(), 0);
  const textos = new Set();
  for (const lang of ["es", "fr", "de", "en"]) {
    await idioma(pagina, lang);
    check(`ciclo de vida en ${lang}`, await aviso.locator("dd:visible").count(), 4);
    textos.add(await aviso.locator("summary").innerText());
  }
  check("el aviso está localizado en los cuatro idiomas", textos.size, 4);
  await aviso.locator("summary").press("Enter");
  await pagina.locator('[data-action="new"]').click();
  const campo = pagina.locator("textarea");
  check("hay una única caja de secreto",await campo.count(),1);
  await campo.fill(TEXTO_CLARO);
  for (const [lang, titulo] of Object.entries({
    es: "Mis secretos", fr: "Mes secrets", de: "Meine Geheimnisse", en: "My secrets",
  })) {
    await idioma(pagina, lang);
    check(`editor en ${lang}`, await pagina.locator("h1").innerText(), titulo);
    check("el borrador sigue intacto", await campo.inputValue() === TEXTO_CLARO, true);
  }
  // El límite incluye la etiqueta de 16 bytes de AES-GCM y se mide en UTF-8.
  const maximo = "🔒".repeat((192 * 1024 - 16) / 4);
  await campo.fill(maximo);
  check("cabe el límite exacto", await pagina.locator("button[type=submit]").isEnabled(), true);
  await campo.fill(maximo + "x");
  check("un byte más impide enviar", await pagina.locator("button[type=submit]").isDisabled(), true);
  await campo.fill("");

  const galletas = await contexto.cookies();
  const sesion = galletas.find((c) => c.name === "secretdrop_session");
  check("la cookie de sesión existe", Boolean(sesion), true);
  check("  es Secure", sesion?.secure, true);
  check("  es HttpOnly", sesion?.httpOnly, true);
  check("  es SameSite=Lax", sesion?.sameSite, "Lax");

  console.log("\nCrear y compartir");
  const enlace = await crearSecreto(pagina, TEXTO_CLARO);
  check("el enlace copiado apunta al visor", /\/v\/[A-Za-z0-9_-]{12}#.+/.test(enlace), true);

  // Si el portapapeles dice que no —Safari sin gesto, contexto no seguro,
  // permiso denegado—, el enlace NO se enseña en ninguna otra parte: sin
  // recambio, la persona se queda sin su secreto. Se rompe a propósito.
  const sesionGuardada = await contexto.storageState();
  const sinPortapapeles = await navegador.newContext({ ignoreHTTPSErrors: true, storageState: sesionGuardada });
  await sinPortapapeles.addInitScript(() => {
    // Sólo `writeText`: romper también la lectura dejaría la prueba sin forma
    // de comprobar nada, y lo que se deniega en la vida real es escribir.
    const original = navigator.clipboard;
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        readText: () => original.readText(),
        writeText: () => Promise.reject(new Error("denegado")),
      },
    });
  });
  const otra = await sinPortapapeles.newPage();
  await otra.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await componerSecreto(otra, `sin-portapapeles-${randomUUID()}`);
  await otra.getByRole("button", { name: /copy link/i }).click();
  const recambio = otra.getByLabel("Secret link");
  await recambio.waitFor({ timeout: 10_000 }).catch(() => {});
  check("si copiar falla, el enlace se puede coger a mano",
    /\/v\/[A-Za-z0-9_-]{12}#.+/.test(await recambio.inputValue().catch(() => "")), true);
  await sinPortapapeles.close();

  await idioma(pagina, "es");
  check("cambiar de idioma conserva el enlace completo",
    await pagina.getByLabel("Enlace del secreto").inputValue() === enlace, true);
  await idioma(pagina, "en");

  const clave = enlace.split("#")[1];
  console.log("\nLo que NO salió del navegador");
  check("el texto claro no viaja en ninguna petición",
    salidas.some((s) => s.includes(TEXTO_CLARO)), false);
  check("la clave tampoco",
    salidas.some((s) => s.includes(clave)), false);

  console.log("\nAbrirlo en otro navegador, sin sesión");
  const otro = await nuevoContexto();
  const visor = await otro.newPage();
  const salidasVisor = [];
  visor.on("request", (r) => salidasVisor.push(r.url()));
  await visor.goto(enlace, { waitUntil: "networkidle" });
  await visor.locator(".sealed button").waitFor();
  check("el visor espera antes de consumir", salidasVisor.some(u => u.includes("/api/secrets/")), false);
  await visor.locator(".sd-skip").press("Enter");
  check("saltar al contenido no cambia la clave", visor.url() === enlace, true);
  check("el foco llega a la lectura", await visor.evaluate(() => document.activeElement.matches("main")), true);
  await otro.setOffline(true);
  await visor.locator(".offline-notice").waitFor();
  check("sin red no se puede gastar una lectura", await visor.locator(".sealed button").isDisabled(), true);
  await otro.setOffline(false);
  await visor.locator(".sealed button:enabled").waitFor();
  check("la reconexión conserva el enlace sin pedir el secreto", visor.url() === enlace && lecturasExplicitas === 0, true);
  await visor.locator(".sealed button").press("Enter");
  await visor.waitForSelector("pre", { timeout: 15_000 });
  check("descifra el secreto", (await visor.locator("pre").first().innerText()).trim() === TEXTO_CLARO, true);
  await visor.locator('[data-action="hide"]').press("Enter");
  await visor.locator('[data-action="unhide"]:focus').waitFor();
  check("ocultar retira el texto del DOM", await visor.locator("pre").count(), 0);
  await visor.keyboard.press("Enter");
  await visor.locator('.sd-reading-title h1:focus').waitFor();
  for (const lang of ["es", "fr", "de", "en"]) {
    await idioma(visor, lang);
    const meta = await visor.evaluate(() => ({
      locale: document.querySelector('meta[property="og:locale"]').content,
      title: document.querySelector('meta[property="og:title"]').content,
      private: !document.querySelector('link[rel=canonical],meta[property="og:url"]'),
      description: document.querySelector('meta[name=description]').content,
      twitter: document.querySelector('meta[name="twitter:description"]').content,
    }));
    check(`tarjeta en ${lang} sin datos privados`, meta.locale.startsWith(lang + "_") && meta.private &&
      meta.title === await visor.title() && meta.twitter === meta.description &&
      ![clave, TEXTO_CLARO, new URL(enlace).pathname.split("/").pop()].some(v => JSON.stringify(meta).includes(v)), true);
    check(`visor en ${lang} sin exponer la clave`, new URL(visor.url()).hash, "");
    check("el cambio de idioma conserva el texto", await visor.locator("pre").textContent() === TEXTO_CLARO, true);
  }
  check("el idioma no consume otra lectura",
    salidasVisor.filter(u => new URL(u).pathname.startsWith("/api/secrets/")).length, 1);
  check("  sin cookie de sesión", (await otro.cookies()).some((c) => c.name === "secretdrop_session"), false);
  check("  y la clave no llegó al servidor",
    salidasVisor.some((u) => u.includes(clave)), false);
  check("sólo se guarda una marca al cerrar", await visor.evaluate(() => history.state), { secretClosed: true });
  await visor.locator('[data-action="finish"]').click();
  await visor.locator('[data-sheet="last"]').waitFor();
  await visor.keyboard.press("Escape");
  check("cancelar el cierre conserva la última lectura", await visor.locator("pre").textContent() === TEXTO_CLARO, true);
  await visor.locator('[data-action="finish"]').click();
  await visor.locator('[data-action="confirm"]').click();
  await visor.locator(".ending a").waitFor();
  check("cerrar retira el secreto de la pantalla", await visor.locator("pre").count(), 0);
  await visor.locator(".ending a").click();
  await visor.locator(".landing").waitFor();
  await visor.goBack({ waitUntil: "domcontentloaded" });
  await visor.locator(".ending a").waitFor();
  check("volver atrás no recupera el texto", await visor.locator("pre").count(), 0);
  check("volver atrás no pide otra lectura", salidasVisor.filter(u => u.includes("/api/secrets/")).length, 1);
  await otro.close();

  console.log("\nUna sola vez");
  const tercero = await nuevoContexto();
  const repetido = await tercero.newPage();
  await repetido.goto(enlace, { waitUntil: "networkidle" });
  await repetido.locator(".sealed button").click();
  await repetido.waitForSelector("text=/link unavailable/i", { timeout: 15_000 });
  check("la segunda vez ya no entrega nada", await repetido.locator("pre").count(), 0);
  await tercero.close();

  console.log("\nUn enlace sin la clave no gasta el secreto");
  // Tras crear, la caja desaparece y queda la tarjeta del resultado: hay que
  // volver a empezar como lo haría cualquiera.
  await pagina.locator(".result-content").getByRole("button", { name: /new secret/i }).click();
  const segundo = await crearSecreto(pagina, "otro-secreto-distinto");
  const sinClave = segundo.split("#")[0];

  const cuarto = await nuevoContexto();
  const desnudo = await cuarto.newPage();
  let lecturas = 0;
  desnudo.on("request", r => { if (r.url().includes("/api/secrets/")) lecturas++; });
  await desnudo.goto(sinClave, { waitUntil: "networkidle" });
  check("sin clave no enseña nada", await desnudo.locator("pre").count(), 0);
  for (const claveRota of [segundo.slice(0, -1), segundo + "=", sinClave + "#" + "A".repeat(42) + "B"]) {
    await desnudo.goto(claveRota, { waitUntil: "networkidle" });
    await desnudo.locator(".ending a").waitFor();
    check("enlace inválido sin botón de lectura", await desnudo.locator(".sealed button").count(), 0);
  }
  check("ninguna clave rota consume el secreto", lecturas, 0);
  await cuarto.close();

  // Y con la clave sigue estando: abrir sin clave no lo ha gastado.
  const quinto = await nuevoContexto();
  const conClave = await quinto.newPage();
  await conClave.goto(segundo, { waitUntil: "networkidle" });
  await conClave.locator(".sealed button").click();
  await conClave.waitForSelector("pre", { timeout: 15_000 });
  check("  y con la clave sigue entregándose",
    (await conClave.locator("pre").first().innerText()).trim(), "otro-secreto-distinto");
  await quinto.close();
  await pagina.bringToFront();
  await pagina.locator(".result-content[role=status]").waitFor();
  check("al confirmar el último uso se retira el enlace", await pagina.locator(".copy-row").count(), 0);

  console.log("\nConfirmación perdida y creación repetida");
  await pagina.locator(".result-content > button").click();
  let permisos = 0;
  const envios = [];
  pagina.on("request", r => {
    if (r.url().endsWith("/api/creation-tickets")) permisos++;
    if (r.method() === "PUT") envios.push([r.url(), r.headers()["idempotency-key"], r.postData()]);
  });
  await campo.fill(TEXTO_CLARO);
  perderConfirmacion = true;
  await campo.press("Control+Enter");
  await pagina.locator(".settings .recovery").waitFor();
  check("el borrador está protegido", await campo.isEditable(), false);
  const guardado = new URL(envios[0][0]).pathname.split("/").pop();
  await pagina.locator(`.vault [data-item="${guardado}"]`).waitFor({ timeout: 5_000 });
  check("la lista se actualiza aun sin confirmación", await pagina.locator(".vault [data-state=unopened]").count(), 2);
  check("el permiso se usa una vez al crear", permisos, 1);
  await idioma(pagina, "es");
  await pagina.locator("button[type=submit]").click();
  const recuperado = await pagina.locator(".copy-row input").inputValue();
  check("reintentar no crea otro permiso", permisos, 1);
  check("dos escrituras idénticas", envios.length === 2 && !!envios[0][1] &&
    JSON.stringify(envios[0]) === JSON.stringify(envios[1]), true);
  check("un único enlace", envios[0][0].endsWith("/" + new URL(recuperado).pathname.split("/").pop()), true);
  const lector = await nuevoContexto();
  const entrega = await lector.newPage();
  await entrega.goto(recuperado);
  await entrega.locator(".sealed button").click();
  check("la clave recuperada descifra el mensaje", await entrega.locator("pre").textContent() === TEXTO_CLARO, true);
  await lector.close();
  await idioma(pagina, "en");

  console.log("\nEntrega interrumpida después del consumo");
  const sesionCorte = await navegador.newContext({ ignoreHTTPSErrors: true, storageState: sesionGuardada });
  const emisorCorte = await sesionCorte.newPage();
  await emisorCorte.goto(BASE, { waitUntil: "networkidle" });
  await componerSecreto(emisorCorte, TEXTO_CLARO);
  const destinoCorte = await emisorCorte.locator(".copy-row input").inputValue();
  const visorCorte = await sesionCorte.newPage();
  await visorCorte.goto(destinoCorte);
  await visorCorte.locator(".sealed button").waitFor();
  const antes = lecturasExplicitas;
  truncarLectura = true;
  await visorCorte.locator(".sealed button").evaluate(b => { b.click(); b.click(); });
  await visorCorte.locator(".ending a").waitFor();
  check("confirma el corte después del consumo", await visorCorte.locator(".ending h1").innerText(), "Delivery interrupted");
  check("una sola petición y sin clave ni mensaje", lecturasExplicitas === antes + 1 &&
    !new URL(visorCorte.url()).hash && !await visorCorte.locator("pre").count(), true);
  await visorCorte.reload();
  await visorCorte.locator(".ending a").waitFor();
  check("recargar no vuelve a pedirlo", lecturasExplicitas, antes + 1);
  await sesionCorte.close();

  console.log("\nCaducidad sin sondeo de red");
  const sinRed = await navegador.newContext({ ignoreHTTPSErrors: true, storageState: sesionGuardada });
  const reloj = await sinRed.newPage();
  // El reloj empieza desfasado para probar la corrección con la fecha HTTP.
  await reloj.clock.install({ time: new Date(Date.now() + 36 * 3600_000) });
  await reloj.goto(BASE, { waitUntil: "networkidle" });
  await componerSecreto(reloj, "prueba-efimera");
  await reloj.locator(".copy-row input").waitFor();
  await reloj.waitForFunction(() => {
    const url = new URL(document.querySelector(".copy-row input").value);
    return Array.from(document.querySelectorAll(".vault [data-state=unopened]")).some(el => "/v/" + el.dataset.item === url.pathname);
  }, undefined, { timeout: 5000 });
  await sinRed.setOffline(true);
  await reloj.clock.fastForward(24 * 3600_000 + 1000);
  await reloj.locator(".result-content[role=status]").waitFor();
  await reloj.locator(".vault [data-state=expired]").first().waitFor();
  check("al caducar desaparece la URL aunque falle el sondeo", await reloj.locator(".copy-row").count(), 0);
  check("no queda ningún enlace caducado como activo", await reloj.locator(".vault [data-state=unopened],.vault [data-state=opened]").count(), 0);
  await sinRed.close();

  console.log("\nAdministrar y revocar sin recuperar claves");
  await pagina.goto(BASE);
  await pagina.locator(".dashboard .vault").waitFor();
  await pagina.locator("[data-action=new]").click();
  const alias = "Alias " + randomUUID().slice(0, 8);
  await pagina.locator("#alias-field").fill(alias);
  await pagina.locator('[aria-labelledby="reads-label"] [role="radio"]').nth(2).click();
  const paraRevocar = await crearSecreto(pagina, TEXTO_CLARO);
  const id = new URL(paraRevocar).pathname.split("/").pop();
  const fila = pagina.locator(`.vault tr[data-item="${id}"]`);
  await pagina.locator('[data-action="done"]').click();
  await fila.locator("button").click();
  check("se ve el alias, no el contenido",await fila.locator("strong").innerText(),alias);
  await pagina.locator('[data-action="preview"]').click();
  check("el destinatario no ve el alias", (await pagina.locator(".receiver").innerText()).includes(alias),false);
  await pagina.locator('[data-action="return"]').click();
  await pagina.locator('[data-action="revoke"]').click();
  await pagina.keyboard.press("Escape");
  await pagina.locator(".revokeDialog").waitFor({state:"hidden"});
  check("ni la ficha ni la cancelación leen el mensaje",salidas.some(r=>r.startsWith(BASE+"/api/secrets/"+id+" ")&&r.trim().endsWith(id)),false);
  const publico = await nuevoContexto();
  const ver = await publico.newPage();
  await ver.goto(paraRevocar);
  await ver.locator(".sealed button").click();
  check("la primera lectura sigue disponible", await ver.locator("pre").textContent()===TEXTO_CLARO,true);
  await pagina.locator('[data-action="reload"]').click();
  await fila.locator(".opened").waitFor();
  await pagina.locator('[data-action="revoke"]').click();
  await pagina.locator('[data-action="confirm"]').click();
  await fila.locator(".revoked").waitFor();
  await pagina.reload();
  await fila.locator(".revoked").waitFor();
  check("el contador se conserva",await fila.locator(".counts b").innerText(),"1");
  check("el alias se mantiene en la pestaña",await fila.locator("strong").innerText(),alias);
  check("el alias no viaja",salidas.some(s=>s.includes(alias)),false);
  const almacenado = await pagina.evaluate(()=>JSON.stringify([sessionStorage,localStorage,history.state]));
  check("la clave y el texto no se guardan",almacenado.includes(new URL(paraRevocar).hash.slice(1))||almacenado.includes(TEXTO_CLARO),false);
  await ver.goto(paraRevocar);
  await ver.locator(".sealed button").click();
  await ver.getByText("Link unavailable",{exact:true}).waitFor();
  check("la revocación impide más lecturas",await ver.locator("pre").count(),0);
  await publico.close();

  console.log("\nFormatos cifrados y vista previa local");
  for (const tipo of ["password", "credentials", "code"]) {
    const secreto = "demo-" + randomUUID();
    const texto = tipo === "code" ? `// ${secreto}\n\tconst tag = "<i>prueba</i>";\n` : secreto;
    const usuario = randomUUID() + "@example.invalid";
    const servicio = "portal-" + randomUUID();
    await pagina.locator('[data-action="new"]').click();
    await pagina.locator(`[data-type="${tipo}"]`).click();
    if (tipo === "credentials") {
      await pagina.locator('[data-field="site"]').fill(servicio);
      await pagina.locator('[data-field="user"]').fill(usuario);
    }
    await pagina.locator("#secret").fill(texto);
    const previos = envios.length;
    await pagina.locator('[data-action="preview-reveal"]').click();
    await pagina.locator(`.sd-reading.sd-${tipo}`).waitFor();
    check(`${tipo} · la vista previa no crea un enlace`, envios.length, previos);
    await pagina.locator('[data-action="finish"]').click();
    await pagina.locator('[data-action="save"]').click();
    const url = await pagina.locator(".copy-row input").inputValue();
    const claveLocal = new URL(url).hash.slice(1);
    const privados = [claveLocal, secreto, usuario, servicio];
    check(`${tipo} · el servidor solo recibe el formato de siempre`,
      Object.keys(JSON.parse(envios.at(-1)[2])).sort(), ["ciphertext", "iv", "maxViews", "ttlHours"]);
    check(`${tipo} · ni campos ni clave en las solicitudes`,
      salidas.some((s) => privados.some((v) => s.includes(v))), false);
    await pagina.locator('[data-action="done"]').click();
    // También se puede abrir un enlace desde una cuenta con sesión activa.
    const invitado = tipo === "credentials" ? contexto : await nuevoContexto();
    const vista = await invitado.newPage();
    let consumos = 0;
    vista.on("request", (r) => { if (r.url().includes("/api/secrets/")) consumos++; });
    await vista.goto(url);
    await vista.locator(".sealed button").waitFor();
    check(`${tipo} · abrir no consume`, consumos, 0);
    await vista.locator(".sealed button").click();
    const lectura = vista.locator(`.decrypted .sd-reading.sd-${tipo}`);
    await lectura.waitFor();
    if (tipo === "credentials") {
      const campos = await lectura.locator(".sd-pair b").allTextContents();
      check("servicio, usuario y contraseña por separado", JSON.stringify(campos) === JSON.stringify([servicio, usuario, secreto]), true);
    } else {
      const valor = lectura.locator(tipo === "code" ? ".sd-snippet" : ".sd-pass-value");
      check(`${tipo} · se conserva el contenido literal`, await valor.textContent() === texto, true);
    }
    await lectura.locator('[data-action="hide"]').click();
    const oculto = await lectura.textContent();
    check(`${tipo} · ocultar retira los valores del visor`, privados.some((v) => oculto.includes(v)), false);
    await lectura.locator('[data-action="unhide"]').click();
    check(`${tipo} · volver a mostrar no consume`, consumos, 1);
    if (invitado === contexto) await vista.close();
    else await invitado.close();
  }
  check("el visor usa peticiones explícitas con un intento aleatorio", lecturasExplicitas > 0 && !lecturaInvalida, true);
  check("la lectura omite las cookies y el referente incluso con sesión", lecturaConSesion, false);

  console.log("\nSalir");
  await pagina.goto(`${BASE}/`, { waitUntil: "networkidle" });
  // Por el botón, que es como sale la gente. Antes esto abría el menú con un
  // `.catch(() => {})` que se tragaba el fallo y hacía el POST a mano: probaba
  // la ruta, no el logout.
  await pagina.getByRole("button", { name: /account/i }).first().click();
  await pagina.getByRole("menuitem", { name: /sign out/i }).click();
  await pagina.waitForFunction(
    () => !!document.querySelector(".landing") && !document.querySelector(".dashboard"), null, { timeout: 15_000 });
  const tras = await contexto.cookies();
  check("la sesión se retira", tras.some((c) => c.name === "secretdrop_session" && c.value), false);
  check("  y la pantalla vuelve a la portada", await pagina.locator("textarea").count(), 0);

  await contexto.close();
} finally {
  await navegador.close();
  idp.close();
  proxy.close();
}

console.log(`\n${fallos === 0 ? "todo verde" : `${fallos} fallan`}`);
process.exit(fallos === 0 ? 0 : 1);
