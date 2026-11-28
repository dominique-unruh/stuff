import { useRef } from "react";
import { Box, Button } from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import { SearchPanel } from "../components/SearchPanel.tsx";
import { codeToString } from "../../../shared/codes.ts";
import { navigate, newUnique } from "../router.ts";
import { usePage } from "../state.ts";
import { setPendingPhoto } from "../pendingPhotos.ts";

export function SearchPage() {
  const { visible } = usePage();
  const captureRef = useRef<(() => string | null) | null>(null);
  /** "New": takes a photo with the scanner camera if it is running (otherwise the create page opens the camera). */
  const createNew = () => {
    const unique = newUnique();
    const photo = captureRef.current?.() ?? null;
    if (photo) setPendingPhoto(unique, photo);
    navigate({ page: "create", unique });
  };
  return (
    <Box>
      <SearchPanel
        visible={visible}
        autoFocus
        sticky={{ top: 48, bgcolor: "background.default" }}
        captureRef={captureRef}
        onSelect={id => navigate({ page: "item", id })}
        actions={<Button startIcon={<AddIcon />} onClick={createNew} data-testid="new-item">New</Button>}
        renderNoCodeMatch={code => (
          <Box sx={{ p: 2 }}>
            <Box component="h2" sx={{ mt: 0 }} data-testid="nothing-found">Nothing found</Box>
            <Button variant="contained" onClick={() => navigate({ page: "create", unique: 0, code })} data-testid="create-with-code">
              Create new item with code {codeToString(code)}?
            </Button>
          </Box>
        )}
      />
    </Box>
  );
}
