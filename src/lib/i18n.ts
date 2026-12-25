/**
 * Two interface languages. Every sentence is written where it is used, as
 * `say(english, korean)`, so the two versions cannot drift apart unnoticed.
 */
export type Locale = "en" | "ko";
export type Say = <T>(en: T, ko: T) => T;

export const LOCALE_COOKIE = "excalidraw-converter-lang";

export const sayIn =
  (locale: Locale): Say =>
  (en, ko) =>
    locale === "ko" ? ko : en;

let current: Locale = "en";

/** Sets the language of messages made outside React (readers, checks, errors). Browser only: a server renders many visitors at once. */
export function setLocale(locale: Locale): void {
  current = locale;
}

export const say: Say = (en, ko) => sayIn(current)(en, ko);

/** An explicit choice wins, then the first language of the browser that this app speaks. */
export function pickLocale(chosen: string | undefined, acceptLanguage: string | null): Locale {
  if (chosen === "ko" || chosen === "en") return chosen;
  const spoken = (acceptLanguage ?? "")
    .split(",")
    .map((entry) => entry.trim().toLowerCase().slice(0, 2))
    .find((code) => code === "ko" || code === "en");
  return spoken === "ko" ? "ko" : "en";
}
