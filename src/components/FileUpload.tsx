"use client";

import { useCallback } from "react";
import { FileText, Upload } from "lucide-react";
import { DOCUMENT_EXTENSIONS, formatBytes, validateDocument } from "@/lib/convert-client";
import { useSay } from "./LocaleContext";
import { DropBay, SelectedItem } from "./DropBay";

interface FileUploadProps {
  selected: File | null;
  onSelect: (file: File) => void;
  onClear: () => void;
}

export function FileUpload({ selected, onSelect, onClear }: FileUploadProps) {
  const say = useSay();
  const validate = useCallback((file: File) => validateDocument(file), []);

  return (
    <div className="flex flex-col gap-2">
      <DropBay
        label={say("Upload a file", "파일 올리기")}
        accept={DOCUMENT_EXTENSIONS.join(",")}
        icon={<Upload className="h-5 w-5" aria-hidden />}
        prompt={say(<>Drop a file here or <span className="converter-link">browse</span></>, <><span className="converter-link">파일 고르기</span> 또는 여기로 끌어 놓기</>)}
        hint={DOCUMENT_EXTENSIONS.join(", ")}
        validate={validate}
        onAccept={onSelect}
      />
      {selected && (
        <SelectedItem
          name={selected.name}
          detail={formatBytes(selected.size)}
          thumb={<FileText className="h-4 w-4" aria-hidden />}
          removeLabel={say(`Remove ${selected.name}`, `${selected.name} 빼기`)}
          onRemove={onClear}
        />
      )}
    </div>
  );
}
