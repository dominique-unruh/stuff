import { useEffect, useRef, useState } from "react";
import { Box, Button, IconButton, Stack, Tooltip } from "@mui/material";
import PhotoCameraIcon from "@mui/icons-material/PhotoCamera";
import UploadIcon from "@mui/icons-material/Upload";
import CloseIcon from "@mui/icons-material/Close";
import ChevronLeftIcon from "@mui/icons-material/ChevronLeft";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import StarIcon from "@mui/icons-material/Star";
import { PhotoStrip } from "./Photos.tsx";
import { CameraDialog } from "./CameraDialog.tsx";
import { imageFileToDataUrl, isPhotoFile, attachmentToDataUrl } from "../images.ts";
import { useNotify } from "../queries.ts";

const overlayButton = { bgcolor: "rgba(255,255,255,.85)", "&:hover": { bgcolor: "white" }, p: 0.5 };

/**
 * Photos, plus the "Upload" button which takes photos and any other files: images become photos,
 * everything else becomes an attachment (`onAttach`).
 */
export function PhotosEditor({ photos, onChange, onAttach, initiallyOpenCamera = false, onPendingChange }: {
  photos: string[];
  onChange: (update: (photos: string[]) => string[]) => void;
  /** Receives a data URL (with `name` parameter) for each uploaded non-image file */
  onAttach: (dataUrl: string) => void;
  initiallyOpenCamera?: boolean;
  /** Reports how many uploaded photos are still being processed (saving must wait for them) */
  onPendingChange?: (n: number) => void;
}) {
  const [cameraOpen, setCameraOpen] = useState(initiallyOpenCamera);
  const fileInput = useRef<HTMLInputElement>(null);
  const notify = useNotify();

  useEffect(() => {
    if (initiallyOpenCamera && !navigator.mediaDevices?.getUserMedia) setCameraOpen(false);
  }, [initiallyOpenCamera]);

  const move = (i: number, j: number) => onChange(ps => {
    const result = [...ps];
    const [p] = result.splice(i, 1);
    result.splice(j, 0, p);
    return result;
  });

  const pending = useRef(0);
  const setPending = (delta: number) => {
    pending.current += delta;
    onPendingChange?.(pending.current);
  };

  const upload = async (files: FileList | null) => {
    const list = Array.from(files ?? []);
    if (fileInput.current) fileInput.current.value = "";
    setPending(list.length);
    for (const file of list) {
      try {
        if (isPhotoFile(file)) {
          const url = await imageFileToDataUrl(file);
          onChange(ps => [...ps, url]);
        } else {
          onAttach(await attachmentToDataUrl(file));
        }
      } catch (e) {
        notify.error(`Could not read ${file.name}`, e);
      } finally {
        setPending(-1);
      }
    }
  };

  return (
    <Box>
      <PhotoStrip photos={photos} overlay={(_photo, i) => (
        <Stack direction="row" spacing={0.5} sx={{ position: "absolute", top: 4, right: 4 }}>
          {i > 0 && (
            <Tooltip title="Make main photo"><IconButton size="small" sx={overlayButton} onClick={() => move(i, 0)} aria-label="make main photo"><StarIcon fontSize="small" /></IconButton></Tooltip>
          )}
          {i > 0 && (
            <Tooltip title="Move left"><IconButton size="small" sx={overlayButton} onClick={() => move(i, i - 1)} aria-label="move left"><ChevronLeftIcon fontSize="small" /></IconButton></Tooltip>
          )}
          {i < photos.length - 1 && (
            <Tooltip title="Move right"><IconButton size="small" sx={overlayButton} onClick={() => move(i, i + 1)} aria-label="move right"><ChevronRightIcon fontSize="small" /></IconButton></Tooltip>
          )}
          <Tooltip title="Remove photo">
            <IconButton size="small" sx={overlayButton} onClick={() => onChange(ps => ps.filter((_, k) => k !== i))} aria-label="remove photo" data-testid="remove-photo"><CloseIcon fontSize="small" /></IconButton>
          </Tooltip>
        </Stack>
      )} />
      <Stack direction="row" spacing={1} sx={{ mt: 1 }}>
        <Button startIcon={<PhotoCameraIcon />} onClick={() => setCameraOpen(true)} variant="outlined" size="small">Add photo</Button>
        <Tooltip title="Photos, or other files such as PDF manuals (attached to the item)">
          <Button startIcon={<UploadIcon />} onClick={() => fileInput.current?.click()} variant="outlined" size="small">Upload</Button>
        </Tooltip>
        <input ref={fileInput} type="file" multiple hidden data-testid="photo-upload" onChange={e => void upload(e.target.files)} />
      </Stack>
      <CameraDialog open={cameraOpen} onClose={() => setCameraOpen(false)}
        onPhoto={url => onChange(ps => [...ps, url])}
        onUploadInstead={() => fileInput.current?.click()} />
    </Box>
  );
}
