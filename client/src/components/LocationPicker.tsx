import { Dialog, DialogContent, DialogTitle, IconButton, useMediaQuery, useTheme } from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import { SearchPanel } from "./SearchPanel.tsx";
import type { ItemId } from "../../../shared/item.ts";

/** Dialog for choosing a location ("Put"): search or scan the containing item. */
export function LocationPicker({ open, onClose, onSelect, showFirst, exclude, title = "Put into..." }: {
  open: boolean;
  onClose: () => void;
  onSelect: (id: ItemId) => void;
  /** Usually the previous location */
  showFirst?: ItemId;
  exclude?: ItemId[];
  title?: string;
}) {
  const phone = useMediaQuery(useTheme().breakpoints.down("sm"));
  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm" scroll="paper" fullScreen={phone}>
      <DialogTitle sx={{ pr: 6 }}>
        {title}
        <IconButton onClick={onClose} sx={{ position: "absolute", right: 8, top: 8 }} aria-label="close"><CloseIcon /></IconButton>
      </DialogTitle>
      <DialogContent dividers>
        {open && (
          <SearchPanel visible={open} showFirst={showFirst} exclude={exclude} onSelect={id => {
            onClose();
            onSelect(id);
          }} />
        )}
      </DialogContent>
    </Dialog>
  );
}
