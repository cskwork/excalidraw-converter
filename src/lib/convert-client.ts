/**
 * Client-side helpers for the conversion flow: turning a failed request into
 * a message the user can act on, validating uploads before they are sent,
 * and summarising a scene for the status window.
 */

import { say } from "./i18n";

export type FailureKind = "engine" | "network" | "timeout" | "cancelled" | "input" | "server";

export interface ConvertFailure {
  readonly kind: FailureKind;
  readonly message: string;
}

/** Messages the API returns when it hides the real cause behind a generic error. */
const GENERIC_SERVER_MESSAGES = new Set(["internal server error", ""]);

export const ENGINE_UNAVAILABLE_MESSAGE =
  "The conversion engine isn't reachable from this server. Draw this input on your device instead, or run the app locally.";

/**
 * Describe a non-OK HTTP response from /api/convert.
 * Specific server messages are shown as-is; a generic 5xx means the Claude
 * engine could not run (the hosted demo has no Claude Code session).
 */
export function describeHttpFailure(status: number, serverMessage: string | null | undefined): ConvertFailure {
  const message = (serverMessage ?? "").trim();
  const isGeneric = GENERIC_SERVER_MESSAGES.has(message.toLowerCase());

  if (status >= 500 && isGeneric) {
    return { kind: "engine", message: say(ENGINE_UNAVAILABLE_MESSAGE, "이 서버에서는 Claude를 쓸 수 없습니다. 이 기기에서 그리거나 앱을 내 컴퓨터에서 실행해 주세요.") };
  }
  if (status >= 400 && status < 500) {
    return { kind: "input", message: message || say(`The server rejected this input (${status}).`, `서버가 이 입력을 받지 않았습니다(${status}).`) };
  }
  return { kind: "server", message: message || say(`Conversion failed (${status}).`, `변환하지 못했습니다(${status}).`) };
}

/** Describe an exception thrown while calling fetch. */
export function describeThrownFailure(error: unknown, cancelledByUser: boolean): ConvertFailure {
  if (error instanceof DOMException && error.name === "AbortError") {
    return cancelledByUser
      ? { kind: "cancelled", message: say("Conversion cancelled.", "변환을 취소했습니다.") }
      : { kind: "timeout", message: say("Conversion timed out. Try simpler or shorter input.", "시간이 너무 오래 걸려 멈췄습니다. 내용을 줄여서 다시 변환해 주세요.") };
  }
  if (error instanceof TypeError) {
    return { kind: "network", message: say("Couldn't reach the server. Check your connection and try again.", "서버에 연결하지 못했습니다. 인터넷 연결을 확인한 뒤 다시 변환해 주세요.") };
  }
  return {
    kind: "server",
    message: error instanceof Error && error.message ? error.message : say("An unexpected error occurred", "알 수 없는 오류가 났습니다. 다시 변환해 주세요."),
  };
}

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

export const DOCUMENT_EXTENSIONS = [".txt", ".md", ".json", ".csv", ".xml", ".html"] as const;
export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"] as const;

interface UploadLike {
  readonly name: string;
  readonly size: number;
  readonly type: string;
}

/** Returns an error message, or null when the document can be sent. */
export function validateDocument(file: UploadLike): string | null {
  const lower = file.name.toLowerCase();
  if (!DOCUMENT_EXTENSIONS.some((ext) => lower.endsWith(ext))) {
    const formats = DOCUMENT_EXTENSIONS.join(", ");
    return say(`Unsupported format. Use ${formats}.`, `지원하지 않는 형식입니다. ${formats} 파일을 넣어 주세요.`);
  }
  if (file.size === 0) return say("This document is empty.", "빈 문서입니다.");
  if (file.size > MAX_UPLOAD_BYTES) return say("Document exceeds the 10MB limit.", "문서가 10MB를 넘습니다. 더 작은 파일을 넣어 주세요.");
  return null;
}

/** Returns an error message, or null when the picture can be sent. */
export function validatePicture(file: UploadLike): string | null {
  if (!(IMAGE_TYPES as readonly string[]).includes(file.type)) {
    return say("Unsupported format. Use PNG, JPEG, GIF, or WebP.", "지원하지 않는 형식입니다. PNG, JPEG, GIF, WebP 사진을 넣어 주세요.");
  }
  if (file.size > MAX_UPLOAD_BYTES) return say("Image exceeds 10MB limit.", "사진이 10MB를 넘습니다. 더 작은 사진을 넣어 주세요.");
  return null;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** mm:ss for the status window clock. */
export function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

interface SceneElementLike {
  readonly type?: unknown;
  /** `part` marks a piece of a shape that is built from several elements. */
  readonly customData?: unknown;
  readonly isDeleted?: unknown;
}

/** Visible (non-deleted) elements only. */
export function liveElements<T extends SceneElementLike>(elements: readonly T[]): T[] {
  return elements.filter((el) => el.isDeleted !== true);
}

export function countScene(elements: readonly SceneElementLike[]): { shapes: number; arrows: number } {
  let shapes = 0;
  let arrows = 0;
  for (const el of liveElements(elements)) {
    if ((el.customData as { part?: unknown } | undefined)?.part) continue;
    if (el.type === "rectangle" || el.type === "ellipse" || el.type === "diamond") shapes += 1;
    else if (el.type === "arrow") arrows += 1;
  }
  return { shapes, arrows };
}
