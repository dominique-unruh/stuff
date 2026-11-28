import { useState, type ReactNode } from "react";
import { Box, Dialog, IconButton } from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import ChevronLeftIcon from "@mui/icons-material/ChevronLeft";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import { photoUrl } from "../urls.ts";

/** Horizontal strip of photos (like the old app). Clicking a photo opens it large. */
export function PhotoStrip({ photos, overlay, center = false }: {
  photos: string[];
  /** Extra controls rendered on top of each photo (editor) */
  overlay?: (photo: string, index: number) => ReactNode;
  /** Center the photos (as long as they fit; otherwise the strip scrolls from the left as usual) */
  center?: boolean;
}) {
  const [viewing, setViewing] = useState<number | null>(null);
  if (photos.length === 0) return null;
  return (
    <>
      <Box sx={{ overflowX: "auto", py: 1 }} data-testid="photo-strip">
        {/* width: max-content + auto margins centers the row when it fits and scrolls normally when not */}
        <Box sx={{ display: "flex", gap: 1.5, width: "max-content", mx: center ? "auto" : 0 }}>
        {photos.map((photo, i) => (
          <Box key={`${i}:${photo.slice(0, 100)}`} sx={{ position: "relative", flexShrink: 0, height: "30vh", maxHeight: 300 }}>
            <Box component="img" src={photoUrl(photo)} alt={`Photo ${i + 1}`} onClick={() => setViewing(i)}
              sx={{ height: "100%", borderRadius: 2, display: "block", cursor: "zoom-in", bgcolor: "grey.200", minWidth: 60 }} />
            {overlay?.(photo, i)}
          </Box>
        ))}
        </Box>
      </Box>
      <PhotoViewer photos={photos} index={viewing} onChange={setViewing} />
    </>
  );
}

export function PhotoViewer({ photos, index, onChange }: { photos: string[]; index: number | null; onChange: (i: number | null) => void }) {
  const open = index !== null && index < photos.length;
  const go = (delta: number) => index !== null && onChange((index + delta + photos.length) % photos.length);
  return (
    <Dialog open={open} onClose={() => onChange(null)} fullScreen
      onKeyDown={e => {
        if (e.key === "ArrowLeft") go(-1);
        if (e.key === "ArrowRight") go(1);
      }}
      slotProps={{ paper: { sx: { bgcolor: "black" } } }}>
      {open && (
        <Box sx={{ position: "relative", width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center" }}
          onClick={() => onChange(null)}>
          <Box component="img" src={photoUrl(photos[index])} alt="" sx={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }} />
          <IconButton onClick={() => onChange(null)} sx={{ position: "absolute", top: 8, right: 8, color: "white" }} aria-label="close"><CloseIcon /></IconButton>
          {photos.length > 1 && (
            <>
              <IconButton onClick={e => { e.stopPropagation(); go(-1); }} sx={{ position: "absolute", left: 8, color: "white" }} aria-label="previous"><ChevronLeftIcon fontSize="large" /></IconButton>
              <IconButton onClick={e => { e.stopPropagation(); go(1); }} sx={{ position: "absolute", right: 8, color: "white" }} aria-label="next"><ChevronRightIcon fontSize="large" /></IconButton>
            </>
          )}
        </Box>
      )}
    </Dialog>
  );
}
