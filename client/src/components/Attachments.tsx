import { Box, Chip, Link, Stack, Typography } from "@mui/material";
import AttachFileIcon from "@mui/icons-material/AttachFile";
import PictureAsPdfIcon from "@mui/icons-material/PictureAsPdf";
import { fileDisplayName } from "../../../shared/extendedUrl.ts";
import { photoUrl } from "../urls.ts";

function FileIcon({ name }: { name: string }) {
  return name.toLowerCase().endsWith(".pdf") ? <PictureAsPdfIcon fontSize="small" /> : <AttachFileIcon fontSize="small" />;
}

/** Attachments on the item page: links that open (PDFs, images, text) or download the file. */
export function AttachmentsView({ files, label = true }: { files: string[]; label?: boolean }) {
  if (files.length === 0) return null;
  return (
    <Box data-testid="attachments">
      {label && <Typography variant="body2" sx={{ fontWeight: "bold" }}>Attachments:</Typography>}
      <Stack spacing={0.5} sx={{ mt: label ? 0.5 : 0 }}>
        {files.map(f => {
          const name = fileDisplayName(f);
          return (
            <Link key={f} href={photoUrl(f)} target="_blank" rel="noopener" underline="hover"
              sx={{ display: "inline-flex", alignItems: "center", gap: 0.5, wordBreak: "break-all" }} data-testid="attachment">
              <FileIcon name={name} />{name}
            </Link>
          );
        })}
      </Stack>
    </Box>
  );
}

/** Attachments in the editor (added via the "Upload" button of the photos). */
export function AttachmentsEditor({ files, onChange, label = true }: { files: string[]; onChange: (update: (files: string[]) => string[]) => void; label?: boolean }) {
  if (files.length === 0) return null;
  return (
    <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, alignItems: "center" }} data-testid="attachments-editor">
      {label && <Typography variant="body2" sx={{ fontWeight: "bold" }}>Attachments:</Typography>}
      {files.map(f => {
        const name = fileDisplayName(f);
        return (
          <Chip key={f.slice(0, 200)} size="small" icon={<FileIcon name={name} />} label={name} data-testid="attachment-chip"
            onDelete={() => onChange(fs => fs.filter(x => x !== f))} sx={{ maxWidth: "100%" }} />
        );
      })}
    </Box>
  );
}
