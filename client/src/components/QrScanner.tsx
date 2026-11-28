/** Live QR/barcode scanner using the camera (ZXing, like the old app, so format names are the same). */
import { useEffect, useRef, useState } from "react";
import { Box, Typography } from "@mui/material";
import { BrowserMultiFormatReader, type IScannerControls } from "@zxing/browser";
import { BarcodeFormat } from "@zxing/library";

export interface QrScannerProps {
  /** Camera only runs while active */
  active: boolean;
  /** Called with the ZXing format name (e.g. "QR_CODE") and the content */
  onDetect: (format: string | undefined, text: string) => void;
  torch?: boolean;
  onTorchUnsupported?: () => void;
  size?: string;
  /** Receives a function that returns the current camera picture as JPEG data URL (null if the camera is not running) */
  captureRef?: { current: (() => string | null) | null };
}

const constraints: MediaStreamConstraints = {
  // The resolution also matters for photos taken with the scanner camera ("New" button)
  video: { facingMode: "environment", aspectRatio: 1, width: { ideal: 1280 }, height: { ideal: 1280 } },
  audio: false,
};

export function QrScanner({ active, onDetect, torch = false, onTorchUnsupported, size = "min(30vh, 80vw)", captureRef }: QrScannerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [controls, setControls] = useState<IScannerControls | null>(null);
  const [error, setError] = useState<string | null>(null);
  const onDetectRef = useRef(onDetect);
  onDetectRef.current = onDetect;
  const lastRef = useRef<{ text: string; time: number } | null>(null);

  useEffect(() => {
    if (!active || !videoRef.current) return;
    let cancelled = false;
    let started: IScannerControls | null = null;
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("No camera available (requires HTTPS).");
      return;
    }
    const reader = new BrowserMultiFormatReader();
    reader.decodeFromConstraints(constraints, videoRef.current, result => {
      if (!result) return;
      const text = result.getText();
      // The same code is reported many times per second while in view
      const now = Date.now();
      if (lastRef.current && lastRef.current.text === text && now - lastRef.current.time < 2500) {
        lastRef.current.time = now;
        return;
      }
      lastRef.current = { text, time: now };
      onDetectRef.current(BarcodeFormat[result.getBarcodeFormat()], text);
    }).then(c => {
      if (cancelled) c.stop();
      else {
        started = c;
        setControls(c);
      }
    }, (e: unknown) => {
      if (cancelled) return;
      console.warn("Failed to start camera", e);
      setError(e instanceof Error && e.name === "NotAllowedError" ? "Camera access was denied." : "Could not start the camera.");
    });
    return () => {
      cancelled = true;
      started?.stop();
      setControls(null);
    };
  }, [active]);

  useEffect(() => {
    if (!captureRef) return;
    captureRef.current = controls ? () => {
      const video = videoRef.current;
      if (!video || video.readyState < 2 || video.videoWidth === 0) return null;
      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      canvas.getContext("2d")!.drawImage(video, 0, 0);
      return canvas.toDataURL("image/jpeg", 0.9);
    } : null;
    return () => {
      captureRef.current = null;
    };
  }, [controls, captureRef]);

  useEffect(() => {
    if (!controls) return;
    if (!controls.switchTorch) {
      if (torch) onTorchUnsupported?.();
      return;
    }
    controls.switchTorch(torch).catch(() => {
      if (torch) onTorchUnsupported?.();
    });
  }, [controls, torch, onTorchUnsupported]);

  return (
    <Box sx={{
      width: size, height: size, mx: "auto", border: 1, borderColor: "grey.500", borderRadius: "4vh",
      overflow: "hidden", position: "relative", bgcolor: "grey.900",
    }} data-testid="qr-scanner">
      <Box component="video" ref={videoRef} muted playsInline sx={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
      {error && (
        <Typography sx={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", color: "grey.300", p: 2, textAlign: "center" }}>
          {error}
        </Typography>
      )}
    </Box>
  );
}
