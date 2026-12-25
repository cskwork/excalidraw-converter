"use client";

import { useRef, useState, type FormEvent } from "react";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { X } from "lucide-react";
import { labelShape } from "@/lib/label-shape";
import type { UnnamedShape } from "@/lib/local-engine";
import { useSay } from "./LocaleContext";

interface NameShapesProps {
  api: ExcalidrawImperativeAPI;
  shapes: readonly UnnamedShape[];
  /** `closed` when the visitor left before the last shape. */
  onDone: (closed: boolean) => void;
}

/**
 * The tracer finds shapes but does not read writing. This strip shows the
 * writing piece by piece, so the visitor copies it without touching a tool.
 */
export function NameShapes({ api, shapes, onDone }: NameShapesProps) {
  const say = useSay();
  const [index, setIndex] = useState(0);
  const [name, setName] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const isLast = index === shapes.length - 1;

  const next = async (event: FormEvent) => {
    event.preventDefault();
    const text = name.trim();
    const { id } = shapes[index];
    // Move on first: the field keeps the focus, and on a phone the keyboard stays open.
    if (isLast) onDone(false);
    else {
      setIndex(index + 1);
      setName("");
      inputRef.current?.focus();
    }
    if (text) await labelShape(api, id, text);
  };

  return (
    <form className="converter-naming" onSubmit={(event) => void next(event)} aria-label={say("Name the shapes", "도형에 글자 넣기")}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a piece of the visitor's own picture */}
      <img
        className="converter-naming__picture"
        src={shapes[index].picture}
        alt={say(`Shape ${index + 1} in your picture`, `사진 속 ${index + 1}번째 도형`)}
      />
      <div className="converter-naming__field">
        <label htmlFor="shape-name" className="converter-naming__label">
          {say("What does this one say?", "이 도형의 글자를 적어 주세요")}{" "}
          <span className="converter-naming__count">
            {index + 1}/{shapes.length}
          </span>
        </label>
        <input
          id="shape-name"
          ref={inputRef}
          value={name}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            // Enter that finishes a Hangul syllable must not send the form.
            if (event.key === "Enter" && (event.nativeEvent.isComposing || event.keyCode === 229)) event.preventDefault();
          }}
          className="converter-well converter-naming__input"
          autoComplete="off"
          enterKeyHint={isLast ? "done" : "next"}
        />
      </div>
      <button type="submit" className="converter-key converter-naming__next">
        {isLast ? say("Done", "완료") : name.trim() ? say("Next", "다음") : say("Skip", "넘기기")}
      </button>
      <button type="button" className="converter-icon-key" onClick={() => onDone(true)} aria-label={say("Close", "닫기")} title={say("Close", "닫기")}>
        <X className="h-4 w-4" aria-hidden />
      </button>
    </form>
  );
}
