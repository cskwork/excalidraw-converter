"use client";

import { useCallback, useEffect, useState } from "react";
import { ImageIcon } from "lucide-react";
import { formatBytes, IMAGE_TYPES, validatePicture } from "@/lib/convert-client";
import { useSay } from "./LocaleContext";
import { DropBay, SelectedItem } from "./DropBay";

interface ImageUploadProps {
  selected: File | null;
  onSelect: (file: File) => void;
  onClear: () => void;
}

export function ImageUpload({ selected, onSelect, onClear }: ImageUploadProps) {
  const [preview, setPreview] = useState<string | null>(null);
  const say = useSay();
  const validate = useCallback((file: File) => validatePicture(file), []);

  useEffect(() => {
    if (!selected) {
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(selected);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [selected]);

  return (
    <div className="flex flex-col gap-2.5">
      <p className="converter-note">
        {say(
          <>Shapes and arrows are redrawn for you. <strong>You type the words</strong> afterwards, with the picture beside each box. Draw outlines without gaps and arrows right up to the boxes.</>,
          <>도형과 화살표는 자동으로 옮깁니다. <strong>글자는 변환한 뒤 직접 적습니다.</strong> 사진을 한 칸씩 보여 드립니다. 상자 테두리는 끊기지 않게, 화살표는 상자 바로 앞까지 그려 주세요.</>,
        )}
      </p>
      <DropBay
        label={say("Upload an image", "사진 올리기")}
        accept={IMAGE_TYPES.join(",")}
        icon={<ImageIcon className="h-5 w-5" aria-hidden />}
        prompt={say(<>Drop an image here or <span className="converter-link">browse</span></>, <><span className="converter-link">사진 고르기</span> 또는 여기로 끌어 놓기</>)}
        hint={say("PNG, JPEG, GIF, WebP, up to 10 MB", "PNG, JPEG, GIF, WebP · 10MB까지")}
        validate={validate}
        onAccept={onSelect}
      />
      {selected && (
        <SelectedItem
          name={selected.name}
          detail={formatBytes(selected.size)}
          thumb={
            preview ? (
              // eslint-disable-next-line @next/next/no-img-element -- local object URL preview
              <img src={preview} alt={say(`Preview of ${selected.name}`, `${selected.name} 미리 보기`)} className="h-full w-full object-cover" onError={() => setPreview(null)} />
            ) : (
              <ImageIcon className="h-4 w-4" aria-hidden />
            )
          }
          removeLabel={say(`Remove ${selected.name}`, `${selected.name} 빼기`)}
          onRemove={onClear}
        />
      )}
    </div>
  );
}
