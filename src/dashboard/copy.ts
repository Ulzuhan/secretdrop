import type { Locale as Language } from "../lib/messages";
import { type Item } from "./links";
const minute = 60_000;
const languages = ["es", "en", "fr", "de"] as const;
type Quartet = readonly [string, string, string, string];
export const strings = {
  emptyBody: [
    "Crea un enlace para compartir un mensaje cifrado y controlar sus lecturas.",
    "Create a link to share an encrypted message and manage its views.",
    "Créez un lien pour partager un message chiffré et gérer ses lectures.",
    "Erstelle einen Link, um eine verschlüsselte Nachricht zu teilen und die Aufrufe zu verwalten.",
  ],
  aliasInvalid: [
    "Usa un alias corto, distinto del mensaje y sin enlaces ni claves.",
    "Choose a short label distinct from the message, without links or keys.",
    "Choisissez un alias court et différent du message, sans lien ni clé.",
    "Wähle einen kurzen Alias, der sich von der Nachricht unterscheidet und keine Links oder Schlüssel enthält.",
  ],
  history: [
    "Los enlaces agotados y revocados se muestran 7 días. Los caducados desaparecen al actualizar la página tras la limpieza.",
    "Used up and revoked links stay here for 7 days. Expired links disappear on reload after cleanup.",
    "Les liens épuisés ou révoqués restent visibles 7 jours. Les liens expirés disparaissent au rechargement après le nettoyage.",
    "Aufgebrauchte und widerrufene Links bleiben 7 Tage sichtbar. Abgelaufene Links verschwinden nach der Bereinigung beim Neuladen.",
  ],
  previewBody: [
    "Esta vista no contiene la clave. Para revelar el secreto hay que abrir el enlace original y confirmar una lectura.",
    "This preview has no key. To reveal the secret, open the original link and confirm a view.",
    "Cet aperçu ne contient pas la clé. Pour révéler le secret, ouvrez le lien d’origine et confirmez la lecture.",
    "Diese Vorschau enthält keinen Schlüssel. Öffne den ursprünglichen Link und bestätige den Aufruf, um das Geheimnis zu lesen.",
  ],
  openLink: ["Abrir enlace", "Open link", "Ouvrir le lien", "Link öffnen"],
  done: ["Listo", "Done", "Terminé", "Fertig"],
  revoking: ["Revocando…", "Revoking…", "Révocation…", "Widerruf läuft…"],
  revokeError: [
    "No se pudo confirmar la revocación. Comprueba el estado o vuelve a intentarlo.",
    "Revocation could not be confirmed. Check the status or try again.",
    "Impossible de confirmer la révocation. Vérifiez l’état du lien ou réessayez.",
    "Der Widerruf wurde nicht bestätigt. Prüfe den Status oder versuche es erneut.",
  ],
  accountLost: [
    "La sesión ha cambiado o ha caducado. Vuelve a abrir el panel para continuar.",
    "Your session changed or expired. Reopen the dashboard to continue.",
    "Votre session a changé ou expiré. Rouvrez le tableau de bord pour continuer.",
    "Deine Sitzung hat sich geändert oder ist abgelaufen. Öffne die Übersicht erneut.",
  ],
  reopen: ["Volver a entrar", "Reopen dashboard", "Rouvrir le tableau de bord", "Übersicht neu öffnen"],
  discard: ["Descartar borrador", "Discard draft", "Supprimer le brouillon", "Entwurf verwerfen"],
  discardTitle: [
    "¿Descartar el borrador?",
    "Discard this draft?",
    "Supprimer ce brouillon ?",
    "Entwurf verwerfen?",
  ],
  discardBody: [
    "Se borrará el texto de esta pestaña. Los enlaces ya creados seguirán activos.",
    "The draft will be cleared from this tab. Any links already created will stay active.",
    "Le texte sera effacé de cet onglet. Les liens déjà créés resteront actifs.",
    "Der Text wird aus diesem Tab gelöscht. Bereits erstellte Links bleiben aktiv.",
  ],
  discardRetry: [
    "Al salir perderás la opción de recuperar el mismo enlace. Si se llegó a crear, podrás revocarlo en el panel.",
    "Leaving ends the option to recover the same link. If it was created, you can revoke it in the dashboard.",
    "Si vous quittez, vous ne pourrez plus récupérer ce lien. S’il a été créé, vous pourrez le révoquer dans le tableau de bord.",
    "Wenn du das Fenster schließt, lässt sich der Link nicht mehr wiederherstellen. Falls er erstellt wurde, kannst du ihn in der Übersicht widerrufen.",
  ],
  title: ["Mis secretos", "My secrets", "Mes secrets", "Meine Geheimnisse"],
  intro: [
    "Consulta las lecturas y controla el acceso a tus enlaces.",
    "Check views and manage access to your links.",
    "Suivez les lectures et gérez l’accès à vos liens.",
    "Behalte die Aufrufe im Blick und verwalte den Zugriff auf deine Links.",
  ],
  add: ["Nuevo secreto", "New secret", "Nouveau secret", "Neues Geheimnis"],
  all: ["Todos", "All", "Tous", "Alle"],
  active: ["Activos", "Active", "Actifs", "Aktiv"],
  ended: ["Cerrados", "Closed", "Fermés", "Beendet"],
  filters: ["Filtrar por estado", "Filter by status", "Filtrer par état", "Nach Status filtern"],
  search: ["Buscar alias o ID", "Search alias or ID", "Alias ou ID", "Alias oder ID"],
  clear: ["Borrar búsqueda", "Clear search", "Effacer la recherche", "Suche löschen"],
  sort: ["Ordenar", "Sort", "Trier", "Sortieren"],
  sortNew: ["Más recientes", "Newest first", "Plus récents", "Neueste zuerst"],
  sortOld: ["Más antiguos", "Oldest first", "Plus anciens", "Älteste zuerst"],
  sortSoon: ["Próximos a caducar", "Expiring first", "Expiration proche", "Bald ablaufend"],
  secret: ["Secreto", "Secret", "Secret", "Geheimnis"],
  state: ["Estado", "Status", "État", "Status"],
  views: ["Lecturas", "Views", "Lectures", "Aufrufe"],
  timeLeft: ["Caduca en", "Expires in", "Expire dans", "Läuft ab in"],
  validUntil: ["Caduca", "Expires", "Expiration", "Läuft ab"],
  created: ["Creado", "Created", "Création", "Erstellt"],
  opened: ["Abierto", "Opened", "Ouvert", "Geöffnet"],
  unopened: ["Sin abrir", "Unopened", "Non ouvert", "Ungeöffnet"],
  spent: ["Agotado", "Used up", "Épuisé", "Aufgebraucht"],
  expired: ["Caducado", "Expired", "Expiré", "Abgelaufen"],
  revoked: ["Revocado", "Revoked", "Révoqué", "Widerrufen"],
  closed: ["Cerrado", "Closed", "Fermé", "Beendet"],
  details: ["Detalles del enlace", "Link details", "Détails du lien", "Linkdetails"],
  readsUsed: ["Lecturas usadas", "Views used", "Lectures utilisées", "Genutzte Aufrufe"],
  of: ["de", "of", "sur", "von"],
  previousPage: ["Página anterior", "Previous page", "Page précédente", "Vorherige Seite"],
  nextPage: ["Página siguiente", "Next page", "Page suivante", "Nächste Seite"],
  today: ["Hoy", "Today", "Aujourd’hui", "Heute"],
  yesterday: ["Ayer", "Yesterday", "Hier", "Gestern"],
  days: ["d", "d", "j", "T."],
  hours: ["h", "h", "h", "Std."],
  mins: ["min", "min", "min", "Min."],
  edit: ["Editar alias", "Edit alias", "Modifier l’alias", "Alias ändern"],
  alias: ["Alias privado", "Private alias", "Alias privé", "Privater Alias"],
  optional: ["Opcional", "Optional", "Facultatif", "Optional"],
  aliasHelp: [
    "Se guarda solo en esta pestaña. No incluyas datos confidenciales.",
    "Saved only in this tab. Leave out sensitive information.",
    "Alias enregistré uniquement dans cet onglet. Évitez les données sensibles.",
    "Nur in diesem Tab gespeichert. Verwende keine vertraulichen Angaben.",
  ],
  aliasPlaceholder: [
    "Ej. Acceso al estudio",
    "e.g. Studio access",
    "Ex. Accès au studio",
    "Z. B. Zugang zum Studio",
  ],
  aliasSaved: ["Alias actualizado", "Alias updated", "Alias mis à jour", "Alias aktualisiert"],
  noAlias: ["Sin alias", "No alias", "Sans alias", "Ohne Alias"],
  save: ["Guardar", "Save", "Enregistrer", "Speichern"],
  cancel: ["Cancelar", "Cancel", "Annuler", "Abbrechen"],
  close: ["Cerrar", "Close", "Fermer", "Schließen"],
  back: ["Volver", "Back", "Retour", "Zurück"],
  private: [
    "El contenido y la clave no se muestran en el panel.",
    "The dashboard never shows the message or key.",
    "Le contenu et la clé ne s’affichent pas dans le tableau de bord.",
    "In der Übersicht sind weder Nachricht noch Schlüssel sichtbar.",
  ],
  recipient: ["Vista del destinatario", "Recipient view", "Vue du destinataire", "Empfängeransicht"],
  revoke: ["Revocar enlace", "Revoke link", "Révoquer le lien", "Link widerrufen"],
  revokeTitle: ["¿Revocar este enlace?", "Revoke this link?", "Révoquer ce lien ?", "Diesen Link widerrufen?"],
  revokeBody: [
    "El enlace dejará de funcionar de inmediato. Nadie podrá volver a abrir el secreto.",
    "The link will stop working immediately. No one will be able to open the secret again.",
    "Le lien cessera de fonctionner immédiatement. Plus personne ne pourra ouvrir le secret.",
    "Der Link wird sofort ungültig. Niemand kann das Geheimnis erneut öffnen.",
  ],
  unused: [
    "Se anularán las lecturas pendientes.",
    "Remaining views will be cancelled.",
    "Les lectures restantes seront annulées.",
    "Die übrigen Aufrufe verfallen.",
  ],
  copiedWarning: [
    "Las copias que alguien haya guardado seguirán existiendo.",
    "Anyone who saved a copy will still have it.",
    "Les copies déjà enregistrées seront conservées.",
    "Bereits gespeicherte Kopien bleiben erhalten.",
  ],
  revokeDone: ["Enlace revocado", "Link revoked", "Lien révoqué", "Link widerrufen"],
  removedNote: [
    "Revocaste el enlace. Ya no admite lecturas.",
    "You revoked the link. It can no longer be used.",
    "Vous avez révoqué ce lien. Il ne permet plus de lecture.",
    "Du hast den Link widerrufen. Er kann nicht mehr geöffnet werden.",
  ],
  expiredNote: [
    "Se alcanzó la fecha de caducidad. El enlace ya no funciona.",
    "This link is no longer available because it expired.",
    "La date d’expiration est passée. Le lien ne fonctionne plus.",
    "Der Link ist abgelaufen und funktioniert nicht mehr.",
  ],
  spentNote: [
    "Se agotaron las lecturas. El enlace ya no funciona.",
    "All views have been used. The link no longer works.",
    "Toutes les lectures ont été utilisées. Le lien ne fonctionne plus.",
    "Das Aufruflimit wurde erreicht. Der Link funktioniert nicht mehr.",
  ],
  unavailable: ["Enlace no disponible", "Link unavailable", "Lien indisponible", "Link nicht verfügbar"],
  unavailableBody: [
    "Este secreto ya no se puede abrir. Pide un nuevo enlace a quien te lo envió.",
    "This secret can no longer be opened. Ask the sender for a new link.",
    "Ce secret ne peut plus être ouvert. Demandez un nouveau lien à la personne qui vous l’a envoyé.",
    "Dieses Geheimnis lässt sich nicht mehr öffnen. Bitte den Absender um einen neuen Link.",
  ],
  sealed: ["Un secreto para ti", "A secret for you", "Un secret pour vous", "Ein Geheimnis für dich"],
  noRead: [
    "Abrir esta vista no consume lecturas",
    "Previewing does not count as a view",
    "Cet aperçu ne décompte aucune lecture",
    "Die Vorschau verbraucht keinen Aufruf",
  ],
  closeView: ["Cerrar vista", "Close preview", "Fermer l’aperçu", "Vorschau schließen"],
  nothing: ["No hay coincidencias", "No matches", "Aucun résultat", "Keine Treffer"],
  otherTerm: [
    "Prueba con otro alias o identificador.",
    "Try a different alias or ID.",
    "Essayez un autre alias ou identifiant.",
    "Versuche es mit einem anderen Alias oder einer anderen ID.",
  ],
  empty: ["Aún no tienes secretos", "No secrets yet", "Aucun secret pour le moment", "Noch keine Geheimnisse"],
  noActive: ["No hay enlaces activos", "No active links", "Aucun lien actif", "Keine aktiven Links"],
  noEnded: ["No hay enlaces cerrados", "No closed links", "Aucun lien fermé", "Keine beendeten Links"],
  seeAll: ["Ver todos", "Show all", "Tout afficher", "Alle anzeigen"],
  pick: [
    "Selecciona un secreto para ver sus detalles.",
    "Select a secret to see its details.",
    "Sélectionnez un secret pour afficher ses détails.",
    "Wähle ein Geheimnis aus, um Details zu sehen.",
  ],
  id: ["ID del enlace", "Link ID", "ID du lien", "Link-ID"],
} as const satisfies Record<string, Quartet>;
type Translations = { [K in keyof typeof strings]: string };
export function translate(lang: Language) {
  const i = languages.indexOf(lang);
  const t = Object.fromEntries(Object.entries(strings).map(([k, v]) => [k, v[i]])) as Translations;
  const locale = { es: "es-ES", en: "en-GB", de: "de-DE", fr: "fr-FR" }[lang];
  const clock = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const day = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" });
  const year = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric" });
  const title = (s: Item) => s.alias || t.noAlias;
  const date = (stamp: number, now: number, exact = false) => {
    const d = new Date(stamp),
      today = new Date(now),
      yesterday = new Date(now);
    yesterday.setDate(today.getDate() - 1);
    let label = (today.getFullYear() === d.getFullYear() ? day : year).format(stamp);
    if (!exact)
      label =
        d.toDateString() === today.toDateString()
          ? t.today
          : d.toDateString() === yesterday.toDateString()
            ? t.yesterday
            : label;
    return label + " · " + clock.format(stamp);
  };
  function remaining(ms: number) {
    const mins = Math.max(1, Math.ceil(ms / minute));
    const hours = Math.floor(mins / 60),
      days = Math.floor(hours / 24);
    const part = (n: number, unit: string) => n + "\u00a0" + unit;
    const plus = (n: number, unit: string) => (n > 0 ? " " + part(n, unit) : "");
    if (ms < minute) return "< 1 " + t.mins;
    if (days) return part(days, t.days) + plus(hours % 24, t.hours);
    if (hours) return part(hours, t.hours) + plus(mins % 60, t.mins);
    return part(mins, t.mins);
  }
  return { t, lang, title, date, remaining };
}
export type Locale = ReturnType<typeof translate>;
