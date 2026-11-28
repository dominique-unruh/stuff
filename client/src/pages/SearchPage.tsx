import { Box, Button } from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import { SearchPanel } from "../components/SearchPanel.tsx";
import { codeToString } from "../../../shared/codes.ts";
import { navigate, newUnique } from "../router.ts";
import { usePage } from "../state.ts";

export function SearchPage() {
  const { visible } = usePage();
  return (
    <Box>
      <SearchPanel
        visible={visible}
        autoFocus
        sticky={{ top: 48, bgcolor: "background.default" }}
        onSelect={id => navigate({ page: "item", id })}
        actions={<Button startIcon={<AddIcon />} onClick={() => navigate({ page: "create", unique: newUnique() })} data-testid="new-item">New</Button>}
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
