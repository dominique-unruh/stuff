import { Breadcrumbs, Link, Typography } from "@mui/material";
import type { PathEntry } from "../../../shared/api.ts";
import { config } from "../config.ts";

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

/** Clickable location path, innermost first. Long paths are collapsed ("…" expands them). */
export function LocationPath({ path, onSelect }: { path: PathEntry[]; onSelect: (id: string) => void }) {
  return (
    <Breadcrumbs separator="‹" aria-label="location" data-testid="location-path" sx={{ minWidth: 0, "& .MuiBreadcrumbs-separator": { mx: 0.5 } }}
      maxItems={MAX_SHOWN} itemsBeforeCollapse={MAX_SHOWN} itemsAfterCollapse={0}>
      {path.map(e => e.missing
        ? <Typography key={e.id} color="error">{entryName(e)}</Typography>
        : (
          <Link key={e.id} component="button" underline="hover" onClick={() => onSelect(e.id)} sx={{ fontSize: "inherit" }}>
            {entryName(e)}
          </Link>
        ))}
    </Breadcrumbs>
  );
}
