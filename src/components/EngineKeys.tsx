"use client";

import type { Engine } from "@/hooks/useSession";

const OPTIONS: readonly { key: Engine; label: string }[] = [
  { key: "claude", label: "Claude" },
  { key: "device", label: "This device" },
];

/** Which engine draws. Only shown where both can run. */
export function EngineKeys({ value, onChange, disabled }: { value: Engine; onChange: (engine: Engine) => void; disabled: boolean }) {
  return (
    <fieldset className="converter-engines" disabled={disabled}>
      <legend className="converter-legend converter-engines__legend">Draw with</legend>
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
          {label}
        </label>
      ))}
    </fieldset>
  );
}
