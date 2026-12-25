import { describe, expect, it } from "vitest";
import { pickLocale } from "../i18n";

describe("pickLocale", () => {
  it.each([
    [undefined, "ko-KR,ko;q=0.9,en-US;q=0.8", "ko"],
    [undefined, "en-US,en;q=0.9,ko;q=0.8", "en"],
    [undefined, "fr-FR,ko;q=0.5", "ko"],
    [undefined, null, "en"],
    ["en", "ko-KR", "en"],
    ["xx", "ko-KR", "ko"],
  ] as const)("cookie %s with %s gives %s", (cookie, header, expected) => {
    expect(pickLocale(cookie, header)).toBe(expected);
  });
});
