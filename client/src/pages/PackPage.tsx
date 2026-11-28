/**
 * Pack mode: put many items into one container, one after another, by scanning their codes
 * (or by searching for them).
 */
import { useRef, useState } from "react";
import {
  Alert, Box, Button, Dialog, DialogContent, DialogTitle, Link, List, ListItem, ListItemText, Paper, Stack, Typography,
} from "@mui/material";
import UndoIcon from "@mui/icons-material/Undo";
import AddIcon from "@mui/icons-material/Add";
import type { SearchResult } from "../../../shared/api.ts";
import { codeToString, type Code } from "../../../shared/codes.ts";
import { api } from "../api.ts";
import { errorMessage, useAfterWrite, useItem, useNotify } from "../queries.ts";
import { navigate } from "../router.ts";
import { usePage } from "../state.ts";
import { SearchPanel, codeQuery } from "../components/SearchPanel.tsx";
import { ItemList } from "../components/ItemList.tsx";

interface Packed {
  id: string;
  name: string;
  previous: string | null;
  undone?: boolean;
}

export function PackPage({ id }: { id: string }) {
  const { visible } = usePage();
  const container = useItem(id);
  const [packed, setPacked] = useState<Packed[]>([]);
  const [choices, setChoices] = useState<SearchResult[] | null>(null);
  const [unknownCode, setUnknownCode] = useState<Code | null>(null);
  const busy = useRef(false);
  const notify = useNotify();
  const afterWrite = useAfterWrite();

  const put = async (itemId: string, name: string, previous: string | null) => {
    if (itemId === id) {
      notify.error("An item cannot be put into itself");
      return;
    }
    if (previous === id) {
      notify.info(`${name} is already inside`);
      return;
    }
    try {
      const result = await api.setLocation(itemId, id);
      afterWrite(result);
      setPacked(p => [{ id: itemId, name, previous }, ...p]);
      notify.success(`Put ${name} inside`);
    } catch (e) {
      notify.error(`Could not put ${name} inside`, e);
    }
  };

  const onScan = async (code: Code) => {
    if (busy.current) return;
    busy.current = true;
    setUnknownCode(null);
    try {
      const res = await api.search(codeQuery(code), 10);
      const results = res.results.filter(r => r.item.id !== id);
      if (results.length === 0) setUnknownCode(code);
      else if (results.length === 1) await put(results[0].item.id, results[0].item.name, results[0].item.location ?? null);
      else setChoices(results);
    } catch (e) {
      notify.error("Search failed", e);
    } finally {
      busy.current = false;
    }
  };

  const undo = async (p: Packed) => {
    try {
      const result = await api.setLocation(p.id, p.previous);
      afterWrite(result);
      setPacked(list => list.map(x => x === p ? { ...x, undone: true } : x));
    } catch (e) {
      notify.error("Undo failed", e);
    }
  };

  if (container.isError) return <Alert severity="error">Failed to load item: {errorMessage(container.error)}</Alert>;
  const name = container.data?.item.name ?? "...";

  return (
    <Paper sx={{ p: { xs: 1.5, sm: 3 } }} data-testid="pack-page">
      <Typography variant="h6" component="h1" sx={{ lineHeight: 1.3 }}>
        Packing into{" "}
        <Link href={`#item/${id}`} underline="hover" sx={{ fontWeight: "bold" }}>{name}</Link>
      </Typography>
      <Typography color="text.secondary" sx={{ mb: 1 }}>
        Scan the codes of items (or search for them) to put them into “{name}”.
      </Typography>
      <Stack direction="row" spacing={1} sx={{ mb: 1 }}>
        <Button variant="contained" onClick={() => navigate({ page: "item", id })} data-testid="pack-done">Done</Button>
      </Stack>
      {unknownCode && (
        <Alert severity="info" sx={{ mb: 1 }} action={
          <Button color="inherit" size="small" startIcon={<AddIcon />}
            onClick={() => navigate({ page: "create", unique: 0, code: unknownCode, location: id })}>Create</Button>
        }>
          No item with code {codeToString(unknownCode)}. Create a new item with this code inside “{name}”?
        </Alert>
      )}
      {packed.length > 0 && (
        <Box sx={{ mb: 2 }}>
          <Typography variant="h6">Put inside in this session</Typography>
          <List dense data-testid="packed-list">
            {packed.map((p, i) => (
              <ListItem key={i} secondaryAction={!p.undone && (
                <Button size="small" startIcon={<UndoIcon />} onClick={() => void undo(p)}>Undo</Button>
              )}>
                <ListItemText primary={p.name} secondary={p.undone ? "undone" : undefined}
                  sx={{ textDecoration: p.undone ? "line-through" : undefined }} />
              </ListItem>
            ))}
          </List>
        </Box>
      )}
      <SearchPanel
        visible={visible}
        sticky={{ top: 48, bgcolor: "background.paper" }}
        exclude={[id]}
        onScan={code => void onScan(code)}
        renderNoCodeMatch={() => <Typography sx={{ p: 2 }}>Nothing found</Typography>}
        onSelect={itemId => {
          void api.getItem(itemId).then(r => put(itemId, r.item.name, r.item.location ?? null), e => notify.error("Failed", e));
        }}
      />
      <Dialog open={choices !== null} onClose={() => setChoices(null)} fullWidth maxWidth="sm">
        <DialogTitle>Several items have this code. Which one?</DialogTitle>
        <DialogContent>
          {choices && <ItemList results={choices} onClick={itemId => {
            const c = choices.find(r => r.item.id === itemId)!;
            setChoices(null);
            void put(itemId, c.item.name, c.item.location ?? null);
          }} />}
        </DialogContent>
      </Dialog>
    </Paper>
  );
}
