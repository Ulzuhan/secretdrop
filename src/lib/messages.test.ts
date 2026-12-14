import { describe, expect, it } from "vitest";
import { messages, translate, type Message } from "./messages";

const slots = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
describe("Idiomas de SecretDrop", () => {
  for (const [lang, translations] of Object.entries(messages)) {
    it(`${lang} cubre todas las pantallas y sus variables`, () => {
      expect(Object.keys(translations).sort()).toEqual(Object.keys(messages.en).sort());
      for (const key of Object.keys(messages.en) as Message[]) {
        expect(translations[key].trim()).toBeTruthy();
        expect(slots(translations[key])).toEqual(slots(messages.en[key]));
      }
    });
  }
  it("no reinterpreta los nombres como plantillas", () => {
    expect(translate("es", "continue", { name: "{name} $&" })).toBe("Continuar como {name} $&");
  });
});
