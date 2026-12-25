"use client";

import { createContext, useContext } from "react";
import { sayIn, type Locale, type Say } from "@/lib/i18n";

export const LocaleContext = createContext<Locale>("en");

export const useLocale = (): Locale => useContext(LocaleContext);

export const useSay = (): Say => sayIn(useLocale());
