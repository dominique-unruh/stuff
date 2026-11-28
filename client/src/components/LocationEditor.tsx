import { useState } from "react";
import { Box } from "@mui/material";
import type { ItemId } from "../../../shared/item.ts";
import type { PathEntry } from "../../../shared/api.ts";
import { api } from "../api.ts";
import { useItem } from "../queries.ts";
import { LocationPicker } from "./LocationPicker.tsx";
import { LocationCard } from "./LocationPath.tsx";
import { navigate } from "../router.ts";

/** The location card for a location id (loads the location's path). */
function LocationDisplay({ id, onPut, onRemove }: { id: ItemId; onPut: () => void; onRemove: () => void }) {
  const query = useItem(id);
  const path: PathEntry[] = query.isError
    ? [{ id, name: "", missing: true }]
    : query.data
      ? [{ id, name: query.data.item.name, ...(query.data.item.photos[0] ? { photo: query.data.item.photos[0] } : {}) }, ...query.data.path]
      : [{ id, name: "..." }];
  return <LocationCard path={path} onSelect={i => navigate({ page: "item", id: i })} onPut={onPut} onRemove={onRemove} />;
}

/** Location field of the editor (changes are saved together with the item). */
export function LocationEditor({ itemId, location, previousLocation, onChange }: {
  itemId?: ItemId;
  location?: ItemId;
  previousLocation?: ItemId;
  onChange: (location: ItemId | undefined) => void;
}) {
  const [picking, setPicking] = useState(false);
  return (
    <Box data-testid="location-editor">
      {location !== undefined
        ? <LocationDisplay id={location} onPut={() => setPicking(true)} onRemove={() => onChange(undefined)} />
        : <LocationCard path={[]} onSelect={() => {}} onPut={() => setPicking(true)} />}
      <LocationPicker open={picking} onClose={() => setPicking(false)} showFirst={previousLocation}
        exclude={itemId ? [itemId] : undefined}
        onSelect={id => {
          onChange(id);
          void api.touch(id).catch(() => {});
        }} />
    </Box>
  );
}
