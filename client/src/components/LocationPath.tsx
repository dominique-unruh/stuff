import { Breadcrumbs, Link, Typography } from "@mui/material";
import type { PathEntry } from "../../../shared/api.ts";
import { config } from "../config.ts";

function entryName(e: PathEntry): string {
  if (e.missing) return `(missing item ${e.id})`;
  if (e.id === config.trashId) return "🗑 Trash";
  return e.name || "(no name)";
}

/** "Box › Shelf › Room" (innermost first in `path`, displayed outermost first) */
export function pathText(path: PathEntry[]): string {
  return [...path].reverse().map(entryName).join(" › ");
}

/** Clickable location path, outermost first. */
export function LocationPath({ path, onSelect }: { path: PathEntry[]; onSelect: (id: string) => void }) {
  return (
    <Breadcrumbs separator="›" aria-label="location" data-testid="location-path" sx={{ display: "inline-flex" }}>
      {[...path].reverse().map(e => e.missing
        ? <Typography key={e.id} color="error">{entryName(e)}</Typography>
        : (
          <Link key={e.id} component="button" underline="hover" onClick={() => onSelect(e.id)} sx={{ fontSize: "inherit" }}>
            {entryName(e)}
          </Link>
        ))}
    </Breadcrumbs>
  );
}
