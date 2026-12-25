"use client";

import type { Engine } from "@/hooks/useSession";
import { useSay } from "./LocaleContext";

const OPTIONS: readonly { key: Engine; label: readonly [en: string, ko: string] }[] = [
  { key: "claude", label: ["Claude", "Claude"] },
  { key: "device", label: ["This device", "이 기기"] },
];

/** Which engine draws. Only shown where both can run. */
export function EngineKeys({ value, onChange, disabled }: { value: Engine; onChange: (engine: Engine) => void; disabled: boolean }) {
  const say = useSay();
  return (
    <fieldset className="converter-engines" disabled={disabled}>
      <legend className="converter-legend converter-engines__legend">{say("Draw with", "그리는 곳")}</legend>
      {OPTIONS.map(({ key, label }) => (
        <label key={key} className={`converter-key converter-engine ${value === key ? "is-active" : ""}`}>
          <input
            type="radio"
            name="engine"
            value={key}
            checked={value === key}
            onChange={() => onChange(key)}
            className="sr-only"
          />
          <span className="converter-led" aria-hidden />
          {say(...label)}
        </label>
      ))}
    </fieldset>
  );
}
