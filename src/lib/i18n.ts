import { useNavigation } from "../suite/ToolHeader";
import { translate, type Message } from "./messages";

export function useI18n() {
  const { lang, text } = useNavigation();
  const t = (key: Message, values?: Record<string, string | number>) => translate(lang, key, values);
  const duration = (hours: number) => hours > 24 ? `${hours / 24} ${t("day")}` : `${hours} ${t("hour")}`;
  const date = (ms: number) => new Intl.DateTimeFormat(lang, {
    month: "short", day: "numeric", hour: "2-digit", minute: "2-digit",
  }).format(ms);
  return { lang, text, t, duration, date };
}
