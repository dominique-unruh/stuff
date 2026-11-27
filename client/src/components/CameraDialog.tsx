/** Dialog for taking a photo with the camera (like the old app: tap the picture to take it). */
import { useEffect, useRef, useState } from "react";
import { Box, Button, Dialog, DialogActions, DialogContent, Typography } from "@mui/material";
import PhotoCameraIcon from "@mui/icons-material/PhotoCamera";

export function CameraDialog({ open, onClose, onPhoto, onUploadInstead }: {
  open: boolean;
  onClose: () => void;
  /** Receives a JPEG data URL */
  onPhoto: (dataUrl: string) => void;
  onUploadInstead?: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!open) return;
    let stream: MediaStream | null = null;
    let cancelled = false;
    setError(null);
    setReady(false);
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("No camera available (requires HTTPS).");
      return;
    }
    navigator.mediaDevices.getUserMedia({
      video: { facingMode: "environment", aspectRatio: 1, width: { ideal: 1920 }, height: { ideal: 1920 } },
      audio: false,
    }).then(s => {
      if (cancelled) {
        s.getTracks().forEach(t => t.stop());
        return;
      }
      stream = s;
      const video = videoRef.current;
      if (video) {
        video.srcObject = s;
        void video.play().catch(() => {});
      }
    }, (e: unknown) => {
      if (cancelled) return;
      console.warn("Could not open camera", e);
      setError(e instanceof Error && e.name === "NotAllowedError" ? "Camera access was denied." : "Could not open the camera.");
    });
    return () => {
      cancelled = true;
      stream?.getTracks().forEach(t => t.stop());
    };
  }, [open]);

  const capture = () => {
    const video = videoRef.current;
    if (!video || !ready || video.videoWidth === 0) return;
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext("2d")!.drawImage(video, 0, 0);
    onPhoto(canvas.toDataURL("image/jpeg", 0.9));
    onClose();
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogContent sx={{ p: 1 }}>
        {error
          ? <Typography sx={{ p: 3, textAlign: "center" }}>{error}</Typography>
          : (
            <Box component="video" ref={videoRef} muted playsInline onClick={capture}
              onLoadedData={() => setReady(true)}
              data-testid="camera-video"
              sx={{ width: "100%", display: "block", borderRadius: 2, cursor: "pointer", bgcolor: "grey.900", aspectRatio: "1" }} />
          )}
      </DialogContent>
      <DialogActions>
        {onUploadInstead && <Button onClick={() => { onClose(); onUploadInstead(); }}>Upload a file instead</Button>}
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="contained" startIcon={<PhotoCameraIcon />} onClick={capture} disabled={!!error || !ready}>Take photo</Button>
      </DialogActions>
    </Dialog>
  );
}
