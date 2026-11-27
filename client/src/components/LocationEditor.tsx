import { useState } from "react";
import { Box, Button, Typography } from "@mui/material";
import MoveToInboxIcon from "@mui/icons-material/MoveToInbox";
import type { ItemId } from "../../../shared/item.ts";
import { api } from "../api.ts";
import { useItem } from "../queries.ts";
import { LocationPicker } from "./LocationPicker.tsx";
import { LocationPath } from "./LocationPath.tsx";
import { navigate } from "../router.ts";

/** Shows the full path of a location (the location itself and everything it is in). */
export function LocationDisplay({ id, onSelect }: { id: ItemId; onSelect: (id: ItemId) => void }) {
  const query = useItem(id);
  if (query.isError) return <Typography component="span" color="error">(missing item {id})</Typography>;
  if (!query.data) return <Typography component="span" color="text.secondary">...</Typography>;
  return <LocationPath path={[{ id, name: query.data.item.name }, ...query.data.path]} onSelect={onSelect} />;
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
    <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }} data-testid="location-editor">
      <Typography sx={{ fontWeight: "bold" }}>Location:</Typography>
      {location !== undefined
        ? <LocationDisplay id={location} onSelect={id => navigate({ page: "item", id })} />
        : <Typography color="text.secondary">none</Typography>}
      <Button size="small" startIcon={<MoveToInboxIcon />} onClick={() => setPicking(true)} data-testid="put">Put</Button>
      {location !== undefined && <Button size="small" onClick={() => onChange(undefined)} data-testid="remove-location">Remove</Button>}
      <LocationPicker open={picking} onClose={() => setPicking(false)} showFirst={previousLocation}
        exclude={itemId ? [itemId] : undefined}
        onSelect={id => {
          onChange(id);
          void api.touch(id).catch(() => {});
        }} />
    </Box>
  );
}
