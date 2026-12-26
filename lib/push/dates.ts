// Push 1.2 · Datumsangaben je Sprache für Formular, Nachricht und Admin (aus der Runde berechnet).
import { addDays } from "./rules";

const LOC = { DE: "de-DE", FR: "fr-FR", TR: "tr-TR" } as const;
type L = keyof typeof LOC;
const f = (d: string, l: L, o: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(LOC[l], { timeZone: "UTC", ...o }).format(new Date(d + "T12:00:00Z"));
const dm = (d: string) => d.slice(8) + "." + d.slice(5, 7) + ".";
const dmFr = (d: string) => d.slice(8) + "/" + d.slice(5, 7);

export function pushDates(weekStart: string, lang: L) {
  const sun = addDays(weekStart, -3), mon = addDays(weekStart, -2), end = addDays(weekStart, 4);
  const month = f(end, lang, { month: "long" }), year = end.slice(0, 4);
  const d1 = String(+weekStart.slice(8)), d2 = String(+end.slice(8));
  const sameMonth = weekStart.slice(0, 7) === end.slice(0, 7);
  const range =
    lang === "DE"
      ? sameMonth ? `${d1}. – ${d2}. ${month} ${year}` : `${dm(weekStart)} – ${dm(end)}${year}`
      : sameMonth ? `${d1} – ${d2} ${month} ${year}` : `${f(weekStart, lang, { day: "numeric", month: "long" })} – ${d2} ${month} ${year}`;
  const deadlineTitle =
    lang === "DE" ? `Sonntag, ${dm(sun)}, um Mitternacht`
    : lang === "FR" ? `Dimanche ${dmFr(sun)} à minuit`
    : `${f(sun, "TR", { day: "numeric", month: "long" })} Pazar gece yarısı`;
  const deadlineText =
    lang === "DE" ? `Annahme bis zum Wechsel auf Montag, ${dm(mon)}, 00:00 Uhr Berliner Zeit. Nach dem Absenden ist deine Antwort endgültig und kann nicht mehr geändert werden.`
    : lang === "FR" ? `Réponses acceptées jusqu’au passage au lundi ${dmFr(mon)} à 00 h 00, heure de Berlin. Une fois envoyée, ta réponse est définitive et ne peut plus être modifiée.`
    : `Yanıtlar ${f(mon, "TR", { day: "numeric", month: "long" })} Pazartesi saat 00.00’a kadar (Berlin saati) kabul edilir. Gönderdikten sonra yanıtın kesindir ve değiştirilemez.`;
  const days = [0, 1, 2, 3, 4].map((i) => addDays(weekStart, i));
  const dayDate = (i: number) => (lang === "FR" ? dmFr(days[i]) : dm(days[i]));
  return { sun, mon, end, range, deadlineTitle, deadlineText, days, dayDate, sunShort: dm(sun), monShort: dm(mon) };
}

// Persönliche Nachricht (AN_CLAUDE_PUSH_1.2.md), Platzhalter aus der Runde
export function personalMessage(weekStart: string, lang: L, link: string): string {
  const { sunShort, monShort } = pushDates(weekStart, lang);
  const sun = lang === "FR" ? sunShort.slice(0, 5).replace(".", "/") : sunShort;
  const mon = lang === "FR" ? monShort.slice(0, 5).replace(".", "/") : monShort;
  if (lang === "FR") {
    return `Quand souhaites-tu un Platinum Push la semaine prochaine ? Nous transmettons tes horaires à TikTok pour que davantage de personnes puissent découvrir ton LIVE dans le fil « Pour toi ».\n\nChoisis jusqu’à cinq créneaux du mercredi au dimanche, un seul par jour. Lance ton LIVE 10 à 15 minutes avant le push. Pour un push à 20 h 30, commence entre 20 h 15 et 20 h 20.\n\nRéponds au plus tard dimanche ${sun} à minuit (lundi ${mon} à 00 h 00, heure de Berlin). Vérifie bien avant d’envoyer : une fois envoyée, ta réponse est définitive. Tu peux aussi choisir « Pas de push cette semaine ».\n\nImportant : un push n’a lieu que si tu inscris tes horaires via ce lien. Sans inscription via le lien, il n’y a pas de push cette semaine, un message dans le chat ne suffit pas. Voici ton lien personnel avec nos conseils.\n\n${link}`;
  }
  if (lang === "TR") {
    return `Gelecek hafta hangi saatlerde Platinum Push istiyorsun? Canlı yayınının Sizin İçin akışında daha fazla kişi tarafından keşfedilebilmesi için saatlerini TikTok’a iletiyoruz.\n\nÇarşambadan pazara kadar günde bir, toplamda en fazla beş push saati seç. Yayına 10–15 dakika önce başla. Örneğin push saat 20.30’daysa yayına 20.15 ile 20.20 arasında başla.\n\nSon tarih pazar ${sun} gece yarısı (Berlin saatiyle pazartesi ${mon} saat 00.00). Göndermeden önce iyice kontrol et: Gönderdikten sonra yanıtın kesindir. “Bu hafta push istemiyorum” seçeneğini de işaretleyebilirsin.\n\nÖnemli: Push yalnızca saatlerini bu bağlantıdan girersen yapılır. Bağlantıdan giriş yapmazsan bu hafta push yapılmaz, sohbette mesaj yazman yeterli değil. Önerilerimizi kişisel bağlantında bulabilirsin.\n\n${link}`;
  }
  return `Hey, wann möchtest du nächste Woche einen Platinum Push? Wir melden deine festen Zeiten an TikTok, damit mehr Menschen dein LIVE auf der „Für dich“-Seite entdecken können.\n\nWähle von Mittwoch bis Sonntag bis zu fünf verbindliche Push-Zeiten, maximal eine pro Tag. Geh jeweils 10–15 Minuten vorher LIVE. Für einen Push um 20:30 Uhr startest du also zwischen 20:15 und 20:20 Uhr.\n\nTrag deine Zeiten bitte bis Sonntag, ${sun}, um Mitternacht ein (Montag, ${mon}, 00:00 Uhr Berliner Zeit). Prüf sie vor dem Absenden genau: Danach ist deine Antwort endgültig. Du kannst auch „Diese Woche kein Push“ wählen.\n\nWichtig: Einen Push gibt es nur, wenn du deine Zeiten über diesen Link einträgst. Ohne Eintrag über den Link gibt es in dieser Woche keinen Push, eine Nachricht im Chat reicht nicht. Hier ist dein persönlicher Link mit allen Tipps zur Vorbereitung.\n\n${link}`;
}
