import { ConverterApp } from "@/components/ConverterApp";
import { requestLocale } from "./request-locale";

// Vercel sets VERCEL while building and running. No Claude Code session can exist
// there (ADR 0001), so the page offers only the engine that runs in the browser.
const claudeAvailable = !process.env.VERCEL;

export default async function Home() {
  return <ConverterApp claudeAvailable={claudeAvailable} initialLocale={await requestLocale()} />;
}
