import type { ReactNode } from "react";
import { Box, IconButton, Link, Tooltip, Typography } from "@mui/material";
import MoveToInboxIcon from "@mui/icons-material/MoveToInbox";
import type { PathEntry } from "../../../shared/api.ts";
import { config } from "../config.ts";
import { Thumbnail } from "./ItemList.tsx";
import { RemoveLocationIcon } from "./RemoveLocationIcon.tsx";

function entryName(e: PathEntry): string {
  if (e.missing) return `(missing item ${e.id})`;
  if (e.id === config.trashId) return "🗑 Trash";
  return e.name || "(no name)";
}

/** Paths longer than this are shown as "a ‹ b ‹ c ‹ …" (the innermost locations). */
const MAX_SHOWN = 3;

/** "Box ‹ Shelf ‹ Room" (innermost first, like `path`) */
export function pathText(path: PathEntry[]): string {
  const names = path.map(entryName);
  return (names.length > MAX_SHOWN ? [...names.slice(0, MAX_SHOWN), "…"] : names).join(" ‹ ");
}

const THUMB = 64;

const overlayButton = {
  position: "absolute", top: 2, p: "2px", bgcolor: "rgba(255,255,255,.85)", color: "text.primary",
  boxShadow: 1, "&:hover": { bgcolor: "white" },
} as const;

/**
 * The location of an item (like the old app): a small picture of the containing item, its path on the
 * right ("**Box** ‹ Shelf ‹ House", at most as many lines as the picture is high), and on the picture
 * icons to put the item somewhere else (top left) and to remove the location (top right).
 */
export function LocationCard({ path, onSelect, onPut, onRemove, disabled }: {
  /** Innermost first; empty = no location */
  path: PathEntry[];
  onSelect: (id: string) => void;
  onPut: () => void;
  /** Omit to hide the remove icon */
  onRemove?: () => void;
  disabled?: boolean;
}) {
  const target = path[0];
  let text: ReactNode;
  if (!target) {
    text = <Typography color="text.secondary">No location</Typography>;
  } else {
    text = (
      <Typography component="div" data-testid="location-path" sx={{
        display: "-webkit-box", WebkitBoxOrient: "vertical", WebkitLineClamp: 3, overflow: "hidden",
        lineHeight: `${THUMB / 3}px`, wordBreak: "break-word",
      }}>
        {path.map((e, i) => (
          <span key={e.id}>
            {i > 0 && <Box component="span" sx={{ color: "text.secondary", mx: 0.5 }}>‹</Box>}
            {e.missing
              ? <Box component="span" sx={{ color: "error.main" }}>{entryName(e)}</Box>
              : (
                <Link component="button" underline="hover" onClick={() => onSelect(e.id)}
                  sx={{ fontSize: "inherit", fontWeight: i === 0 ? "bold" : "normal", verticalAlign: "baseline", textAlign: "left" }}>
                  {entryName(e)}
                </Link>
              )}
          </span>
        ))}
      </Typography>
    );
  }
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }} data-testid="location">
      <Box sx={{ position: "relative", flexShrink: 0, width: THUMB, height: THUMB }}>
        <Box component="button" onClick={() => (target && !target.missing ? onSelect(target.id) : onPut())}
          aria-label={target ? `open ${entryName(target)}` : "put"} disabled={disabled}
          sx={{ p: 0, border: 0, bgcolor: "transparent", cursor: "pointer", display: "block", borderRadius: 1.5, overflow: "hidden" }}>
          <Thumbnail photo={target?.photo} size={THUMB} />
        </Box>
        {target && onRemove && (
          <Tooltip title="Remove location">
            <IconButton size="small" onClick={onRemove} disabled={disabled} aria-label="remove location" data-testid="remove-location"
              sx={{ ...overlayButton, right: 2 }}>
              <RemoveLocationIcon />
            </IconButton>
          </Tooltip>
        )}
        <Tooltip title="Put into...">
          <IconButton size="small" onClick={onPut} disabled={disabled} aria-label="put" data-testid="put"
            sx={{ ...overlayButton, left: 2 }}>
            <MoveToInboxIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      </Box>
      <Box sx={{ minWidth: 0, flex: 1 }}>{text}</Box>
    </Box>
  );
}
