import type { Locale } from "./messages";

type Card = Record<"Title" | "Description" | "Locale" | "URL" | "Image" | "Alt", string>;

// Go only supplies public strings for this page. Never construct a preview
// from location.href, visible message text, or account attributes.
export function updateMetadata(lang: Locale) {
  document.documentElement.lang = lang;
  const data = document.getElementById("sd-metadata")?.textContent;
  if (!data) return;
  const card: Card = JSON.parse(data)[lang];
  document.title = card.Title;
  function set(selector: string, value: string) {
    document.head.querySelectorAll<HTMLMetaElement>(selector).forEach(node => { node.content = value; });
  }
  set('[property="og:title"],[name="twitter:title"]', card.Title);
  set('[name="description"],[property="og:description"],[name="twitter:description"]', card.Description);
  set('[property="og:locale"]', card.Locale);
  if (card.Image) {
    set('[property="og:image"],[name="twitter:image"]', card.Image);
    set('[property="og:image:alt"],[name="twitter:image:alt"]', card.Alt);
  }
  if (card.URL) {
    set('[property="og:url"]', card.URL);
    document.head.querySelector('link[rel="canonical"]')?.setAttribute("href", card.URL);
  }
}
