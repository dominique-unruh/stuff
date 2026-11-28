import { useState } from "react";
import {
  Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Stack, TextField, Typography,
} from "@mui/material";
import QrCodeScannerIcon from "@mui/icons-material/QrCodeScanner";
import KeyboardIcon from "@mui/icons-material/Keyboard";
import { parseCode, codeToString, codeLink, MANUAL_CODE_FORMATS, type Code } from "../../../shared/codes.ts";
import { QrScanner } from "./QrScanner.tsx";

function safeParse(s: string): Code {
  try {
    return parseCode(s);
  } catch {
    return { content: s };
  }
}

/** A code as a chip (linked if there is a web page for it, like in the old app). */
export function CodeChip({ code, link = false, onDelete }: { code: string; link?: boolean; onDelete?: () => void }) {
  const url = link ? codeLink(safeParse(code)) : undefined;
  return (
    <Chip
      label={code}
      size="small"
      onDelete={onDelete}
      component={url ? "a" : "div"}
      href={url}
      target={url ? "_blank" : undefined}
      rel={url ? "noopener noreferrer" : undefined}
      clickable={!!url}
      data-testid="code-chip"
      sx={{ fontFamily: "monospace", maxWidth: "100%" }}
    />
  );
}

export function CodesView({ codes, label = true }: { codes: string[]; label?: boolean }) {
  if (codes.length === 0) return null;
  return (
    <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, alignItems: "center" }}>
      {label && <Typography variant="body2" sx={{ fontWeight: "bold" }}>Codes:</Typography>}
      {codes.map(c => <CodeChip key={c} code={c} link />)}
    </Box>
  );
}

export function CodesEditor({ codes, onChange, label = true }: { codes: string[]; onChange: (update: (codes: string[]) => string[]) => void; label?: boolean }) {
  const [scanning, setScanning] = useState(false);
  const [typing, setTyping] = useState(false);
  const add = (code: Code) => {
    const s = codeToString(code);
    onChange(cs => cs.includes(s) ? cs : [...cs, s]);
  };
  return (
    <Box>
      <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, alignItems: "center" }}>
        {label && <Typography variant="body2" sx={{ fontWeight: "bold" }}>Codes:</Typography>}
        {codes.map(c => <CodeChip key={c} code={c} onDelete={() => onChange(cs => cs.filter(x => x !== c))} />)}
        <Button size="small" startIcon={<QrCodeScannerIcon />} onClick={() => setScanning(true)}>Scan code</Button>
        <Button size="small" startIcon={<KeyboardIcon />} onClick={() => setTyping(true)}>Type code</Button>
      </Box>
      <Dialog open={scanning} onClose={() => setScanning(false)}>
        <DialogTitle>Scan a QR code or barcode</DialogTitle>
        <DialogContent>
          <QrScanner active={scanning} size="min(60vh, 70vw)" onDetect={(format, content) => {
            setScanning(false);
            add({ format, content });
          }} />
        </DialogContent>
        <DialogActions><Button onClick={() => setScanning(false)}>Cancel</Button></DialogActions>
      </Dialog>
      <ManualCodeDialog open={typing} onClose={() => setTyping(false)} onAdd={add} />
    </Box>
  );
}

export function ManualCodeDialog({ open, onClose, onAdd, title = "Type in a code" }: {
  open: boolean; onClose: () => void; onAdd: (code: Code) => void; title?: string;
}) {
  const [format, setFormat] = useState("UNKNOWN");
  const [content, setContent] = useState("");
  const submit = () => {
    if (content === "") return;
    onAdd({ format: format === "UNKNOWN" ? undefined : format, content });
    setContent("");
    onClose();
  };
  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>{title}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          <TextField select label="Type" value={format} onChange={e => setFormat(e.target.value)} size="small">
            {MANUAL_CODE_FORMATS.map(f => <MenuItem key={f} value={f}>{f === "UNKNOWN" ? "Unknown / any" : f}</MenuItem>)}
          </TextField>
          <TextField label="Content" value={content} onChange={e => setContent(e.target.value)} autoFocus
            onKeyDown={e => { if (e.key === "Enter") submit(); }}
            slotProps={{ htmlInput: { "data-testid": "manual-code-input" } }} />
          <Typography variant="body2" color="text.secondary">
            With type "Unknown / any", the code matches scanned codes of any type with the same content.
          </Typography>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="contained" onClick={submit} disabled={content === ""} data-testid="manual-code-ok">OK</Button>
      </DialogActions>
    </Dialog>
  );
}
