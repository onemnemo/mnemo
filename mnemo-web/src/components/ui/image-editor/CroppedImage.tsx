import { cn } from "@/lib/utils"

import type { ImageCrop } from "./geometry"

// This box measures nothing so it never jumps. Other box shapes need fitCropToContainer.
export function CroppedImage({
  src,
  crop,
  alt = "",
  className,
}: {
  src: string
  crop: ImageCrop
  alt?: string
  className?: string
}) {
  return (
    <div className={cn("relative overflow-hidden", className)} style={{ aspectRatio: crop.aspect }}>
      <img
        src={src}
        alt={alt}
        draggable={false}
        className="absolute max-w-none select-none"
        style={{
          width: `${String(100 / crop.w)}%`,
          height: `${String(100 / crop.h)}%`,
          left: `${String((-crop.x * 100) / crop.w)}%`,
          top: `${String((-crop.y * 100) / crop.h)}%`,
        }}
      />
    </div>
  )
}
