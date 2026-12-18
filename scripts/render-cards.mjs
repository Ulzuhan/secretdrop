/** Render public, static social previews from our own artwork and local fonts.
 * Run from the repo root with `node scripts/render-cards.mjs` after npm ci.
 * No HTTP server, screenshot of a user's page, or account is involved. */
import { readFile } from "node:fs/promises";
import { createServer } from "vite";
import { chromium } from "playwright";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const lines = {
  en: ["Share encrypted secrets.", "Set a time and read limit."],
  es: ["Comparte secretos cifrados.", "Limita el tiempo y las lecturas."],
  fr: ["Partagez des secrets chiffrés.", "Limitez la durée et les lectures."],
  de: ["Geheimnisse verschlüsselt teilen.", "Gültigkeit und Aufrufe festlegen."],
};
const font = async file => "data:font/woff2;base64," + (await readFile(file)).toString("base64");
const display = await font("src/suite/spacegrotesk-700.woff2");
const body = await font("src/suite/sofia-sans-latin.woff2");
const mono = await font("node_modules/@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2");
const vite = await createServer({
  server: { middlewareMode: true, watch: null, hmr: false },
  optimizeDeps: { noDiscovery: true, include: [] },
});
const art = await (async () => {
  try {
    const { LockArt } = await vite.ssrLoadModule("/src/ui/lock-art.tsx");
    return renderToStaticMarkup(createElement(LockArt));
  } finally {
    await vite.close();
  }
})();
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: {width:1200,height:630}, deviceScaleFactor:1 });
  await page.route("**/*", route => route.abort());
  for (const [lang, [first, second]] of Object.entries(lines)) {
    await page.setContent(`<!doctype html><html lang="${lang}"><meta charset="utf-8"><style>
      @font-face{font-family:Display;src:url(${display})}
      @font-face{font-family:Body;src:url(${body});font-weight:100 900}
      @font-face{font-family:Mono;src:url(${mono});font-weight:100 900}
      body{margin:0;color:#f7f7ff;background:#080b12;overflow:hidden}
      article{width:1200px;height:630px;isolation:isolate;position:relative;
        background:radial-gradient(ellipse 510px 455px at 80% 50%,#462293 0%,#211646 46%,transparent 92%),
                   linear-gradient(120deg,#101423,#090b14 47%,#100e24)}
      article::before{content:"";position:absolute;inset:0;z-index:-2;
        background:radial-gradient(circle,#bdadff50 1px,transparent 1.65px) center / 20px 20px;
        mask-image:linear-gradient(to right,transparent 13%,#000 79%,#000)}
      .lock-art{position:absolute;inset:0;z-index:-1;mask-image:linear-gradient(to right,transparent 49%,#000 68%)}
      svg{position:absolute;width:1520px;top:106px;left:177px}
      main{position:absolute;left:79px;top:69px}
      header,footer{display:flex;align-items:center;gap:17px;font:630 23px Mono;letter-spacing:.11em}
      header::before{content:"";width:45px;height:22px;background:repeating-linear-gradient(111deg,transparent 0 5px,#b799ff 5px 10px)}
      header{color:#cdb7ff}
      h1{font:112px/1 Display;letter-spacing:-.078em;margin:80px 0 30px -5px}
      span{padding-right:.12em;background:linear-gradient(125deg,#e7d7ff 10%,#ae83ff 75%,#927aff);background-clip:text;color:transparent}
      p{font:500 39px/1.25 Body;letter-spacing:-.023em;color:#ccd2e3;margin:0}
      footer{position:absolute;bottom:66px;left:80px;font-size:20px;color:#bfb4da;letter-spacing:.055em}
      footer::before{content:"";width:11px;height:11px;background:#69ebc2;box-shadow:0 0 18px #64ffd28c;border-radius:100%}
    </style><article>${art}<main><header>KAICORP LABS</header>
    <h1>Secret<span>Drop</span></h1><p>${first}<br>${second}</p></main>
    <footer>AES-256-GCM</footer></article></html>`);
    await page.evaluate(() => document.fonts.ready);
    if (await page.locator("main").evaluate(el => el.getBoundingClientRect().right > 714))
      throw new Error("Card copy overflow for " + lang);
    const path = lang === "en" ? "public/og.jpg" : "public/og-" + lang + ".jpg";
    await page.screenshot({path, type:"jpeg", quality:92});
  }
} finally {
  await browser.close();
}
