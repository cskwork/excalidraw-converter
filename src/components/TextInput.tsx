"use client";

import { forwardRef } from "react";
import { useSay } from "./LocaleContext";

interface TextInputProps {
  value: string;
  onChange: (text: string) => void;
  maxLength: number;
}

export const TextInput = forwardRef<HTMLTextAreaElement, TextInputProps>(function TextInput(
  { value, onChange, maxLength },
  ref,
) {
  const say = useSay();
  const over = value.length > maxLength;
  const length = value.length.toLocaleString();
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor="converter-text" className="converter-legend">
          {say("Your text", "내용")}
        </label>
        <span id="converter-text-count" className={`converter-meter ${over ? "is-over" : ""}`}>
          {say(`${length} characters`, `${length}자`)}
        </span>
      </div>
      <textarea
        id="converter-text"
        ref={ref}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={say(
          "Sentences, a list, Mermaid or arrows:\nCart -> Payment -> Receipt",
          "문장, 목록, Mermaid, 화살표로 적으세요.\n장바구니 -> 결제 -> 영수증",
        )}
        className="converter-well converter-textarea"
        spellCheck
        aria-describedby="converter-text-count"
      />
      {over && (
        <p className="converter-meter is-over">
          {say(`Only the first ${maxLength.toLocaleString()} are used`, `처음 ${maxLength.toLocaleString()}자만 읽습니다`)}
        </p>
      )}
    </div>
  );
});
