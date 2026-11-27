import { Breadcrumbs, Link, Typography } from "@mui/material";
import type { PathEntry } from "../../../shared/api.ts";
import { config } from "../config.ts";

function entryName(e: PathEntry): string {
  if (e.missing) return `(missing item ${e.id})`;
  if (e.id === config.trashId) return "🗑 Trash";
  return e.name || "(no name)";
}

/** Paths longer than this are shown as "… › a › b › c" (the innermost locations). */
const MAX_SHOWN = 3;

/** "Room › Shelf › Box" (innermost first in `path`, displayed outermost first) */
export function pathText(path: PathEntry[]): string {
  const names = [...path].reverse().map(entryName);
  return (names.length > MAX_SHOWN ? ["…", ...names.slice(-MAX_SHOWN)] : names).join(" › ");
}

/** Clickable location path, outermost first. Long paths are collapsed ("…" expands them). */
export function LocationPath({ path, onSelect }: { path: PathEntry[]; onSelect: (id: string) => void }) {
  return (
    <Breadcrumbs separator="›" aria-label="location" data-testid="location-path" sx={{ display: "inline-flex" }}
      maxItems={MAX_SHOWN} itemsBeforeCollapse={0} itemsAfterCollapse={MAX_SHOWN}>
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
