import { useState } from "react";
import {
  Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, IconButton, ListItemIcon, Menu, MenuItem,
  Paper, Stack, Typography, useMediaQuery, useTheme,
} from "@mui/material";
import MoreVertIcon from "@mui/icons-material/MoreVert";
import EditIcon from "@mui/icons-material/Edit";
import DeleteIcon from "@mui/icons-material/Delete";
import RestoreFromTrashIcon from "@mui/icons-material/RestoreFromTrash";
import DeleteForeverIcon from "@mui/icons-material/DeleteForever";
import InventoryIcon from "@mui/icons-material/Inventory";
import AddIcon from "@mui/icons-material/Add";
import type { ItemResponse, VersionedItem } from "../../../shared/api.ts";
import { api, ApiError } from "../api.ts";
import { config } from "../config.ts";
import { errorMessage, useAfterWrite, useItem, useNotify, useSearch } from "../queries.ts";
import { navigate, newUnique } from "../router.ts";
import { descriptionToSafeHtml } from "../urls.ts";
import { ItemEditor } from "../components/ItemEditor.tsx";
import { PhotoStrip } from "../components/Photos.tsx";
import { CodesView } from "../components/Codes.tsx";
import { AttachmentsView } from "../components/Attachments.tsx";
import { LocationCard } from "../components/LocationPath.tsx";
import { LocationPicker } from "../components/LocationPicker.tsx";
import { ItemList } from "../components/ItemList.tsx";
import { Section } from "../components/Section.tsx";

export function ItemPage({ id }: { id: string }) {
  const query = useItem(id);
  // While editing, the edit is based on the version at the time "Edit" was clicked
  const [editing, setEditing] = useState<ItemResponse | null>(null);

  // The editor must stay open whatever happens to background refreshes (it holds unsaved edits)
  if (editing) {
    return (
      <ItemEditor
        initial={editing.item}
        baseVersion={editing.version}
        latestVersion={query.data?.version}
        refreshError={query.isError ? errorMessage(query.error) : undefined}
        onSaved={() => setEditing(null)}
        onCancel={() => {
          setEditing(null);
          void query.refetch();
        }}
      />
    );
  }
  if (query.isError) {
    if (id === config.trashId && query.error instanceof ApiError && query.error.status === 404) {
      return <Paper sx={{ p: 3 }}><Typography variant="h4">🗑 Trash</Typography><Typography sx={{ mt: 2 }}>The trash is empty.</Typography></Paper>;
    }
    return <Alert severity="error">Failed to load item: {errorMessage(query.error)}</Alert>;
  }
  if (!query.data) return <Paper sx={{ p: 3 }}><Typography variant="h5" color="text.secondary">Loading...</Typography></Paper>;

  return <ItemView data={query.data} onEdit={() => setEditing(query.data)} />;
}

function ItemView({ data, onEdit }: { data: ItemResponse; onEdit: () => void }) {
  const { item, path, inTrash } = data;
  const isTrash = item.id === config.trashId;
  const [picking, setPicking] = useState(false);
  const [confirm, setConfirm] = useState<null | "empty" | "delete">(null);
  const [busy, setBusy] = useState(false);
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const phone = useMediaQuery(useTheme().breakpoints.down("sm"));
  const notify = useNotify();
  const afterWrite = useAfterWrite();
  const open = (id: string) => navigate({ page: "item", id });

  async function run(label: string, action: () => Promise<VersionedItem | { deleted: number }>, success: (r: never) => string, undo?: () => Promise<VersionedItem>) {
    setBusy(true);
    try {
      const result = await action();
      afterWrite("item" in result ? result : undefined);
      notify.success(success(result as never), undo ? {
        label: "Undo",
        onClick: () => {
          undo().then(r => {
            afterWrite(r);
            notify.success("Undone");
          }, e => notify.error("Undo failed", e));
        },
      } : undefined);
    } catch (e) {
      notify.error(label, e);
    } finally {
      setBusy(false);
    }
  }

  const previous = item.location ?? null;
  const setLocation = (location: string | null) => run(
    "Failed to update location",
    () => api.setLocation(item.id, location),
    () => location === null ? "Cleared location" : location === config.trashId ? "Moved to trash" : "Updated location",
    () => api.setLocation(item.id, previous),
  );

  const title = (
    <Typography variant="h3" component="h1" data-testid="item-name"
      sx={{ flex: 1, minWidth: 0, fontWeight: "bold", wordBreak: "break-word", fontSize: { xs: "1.6rem", sm: "2.5rem" }, lineHeight: 1.2, pt: { xs: 0.5, sm: 0 } }}>
      {isTrash ? "🗑 " : ""}{item.name || <i>(no name)</i>}
    </Typography>
  );

  return (
    <Paper sx={{ p: { xs: 1.5, sm: 3 } }} data-testid="item-view">
      {inTrash && !isTrash && (
        <Alert severity="warning" sx={{ mb: 2, "& .MuiAlert-message": { width: "100%" } }} data-testid="in-trash">
          {item.location === config.trashId ? "This item is in the trash." : "This item is inside an item that is in the trash."}
          {/* Buttons below the text (next to it, the text gets squeezed on phones) */}
          {item.location === config.trashId && (
            <Stack direction="row" sx={{ mt: 1, flexWrap: "wrap", gap: 1 }}>
              <Button color="inherit" size="small" variant="outlined" startIcon={<RestoreFromTrashIcon />} disabled={busy} data-testid="restore"
                onClick={() => run("Failed to restore", () => api.restore(item.id), () => "Restored")}>Restore</Button>
              <Button color="inherit" size="small" variant="outlined" startIcon={<DeleteForeverIcon />} disabled={busy} onClick={() => setConfirm("delete")}>
                Delete forever
              </Button>
            </Stack>
          )}
        </Alert>
      )}
      {phone ? (
        // Phone: title with the "more" menu (Edit, Pack, Delete / Empty trash) on the same line
        <Stack direction="row" sx={{ alignItems: "flex-start", gap: 0.5 }}>
          {title}
          <IconButton aria-label="more actions" onClick={e => setMenuAnchor(e.currentTarget)} data-testid="more-actions"
            sx={{ flexShrink: 0, mr: -1 }}>
            <MoreVertIcon />
          </IconButton>
          <Menu anchorEl={menuAnchor} open={menuAnchor !== null} onClose={() => setMenuAnchor(null)}>
            <MenuItem onClick={() => { setMenuAnchor(null); onEdit(); }} data-testid="edit">
              <ListItemIcon><EditIcon fontSize="small" /></ListItemIcon>Edit
            </MenuItem>
            {!isTrash && (
              <MenuItem onClick={() => { setMenuAnchor(null); navigate({ page: "pack", id: item.id }); }} data-testid="pack">
                <ListItemIcon><InventoryIcon fontSize="small" /></ListItemIcon>Pack items into this
              </MenuItem>
            )}
            {!isTrash && item.location !== config.trashId && (
              <MenuItem disabled={busy} onClick={() => { setMenuAnchor(null); void setLocation(config.trashId); }} data-testid="delete"
                sx={{ color: "error.main" }}>
                <ListItemIcon><DeleteIcon fontSize="small" color="error" /></ListItemIcon>Delete
              </MenuItem>
            )}
            {isTrash && (
              <MenuItem disabled={busy || data.contentsCount === 0} onClick={() => { setMenuAnchor(null); setConfirm("empty"); }}
                data-testid="empty-trash" sx={{ color: "error.main" }}>
                <ListItemIcon><DeleteForeverIcon fontSize="small" color="error" /></ListItemIcon>Empty trash
              </MenuItem>
            )}
          </Menu>
        </Stack>
      ) : (
        <>
          {/* Desktop: button bar above the title */}
          <Stack direction="row" sx={{ mb: 1, flexWrap: "wrap", gap: 1, alignItems: "center" }}>
            <Button variant="contained" startIcon={<EditIcon />} onClick={onEdit} data-testid="edit">Edit</Button>
            {!isTrash && (
              <>
                <Button startIcon={<InventoryIcon />} onClick={() => navigate({ page: "pack", id: item.id })} data-testid="pack">Pack items into this</Button>
                {item.location !== config.trashId && (
                  <Button color="error" startIcon={<DeleteIcon />} disabled={busy} data-testid="delete"
                    onClick={() => setLocation(config.trashId)}>Delete</Button>
                )}
              </>
            )}
            {isTrash && (
              <Button color="error" variant="outlined" startIcon={<DeleteForeverIcon />} disabled={busy || data.contentsCount === 0}
                onClick={() => setConfirm("empty")} data-testid="empty-trash">Empty trash</Button>
            )}
          </Stack>
          {title}
        </>
      )}

      <PhotoStrip photos={item.photos} center />

      {!isTrash && (
        <Section title="Location">
          <LocationCard path={path} onSelect={open} onPut={() => setPicking(true)} disabled={busy}
            // In the trash: "Restore" instead of removing the location
            onRemove={item.location !== undefined && item.location !== config.trashId ? () => void setLocation(null) : undefined} />
        </Section>
      )}

      {item.description && (
        <Section title="Description">
          <Box sx={{ fontSize: "1.05rem", wordBreak: "break-word", "& img": { maxWidth: "100%" }, "& p": { my: 0.5 } }} data-testid="description"
            dangerouslySetInnerHTML={{ __html: descriptionToSafeHtml(item.description) }} />
        </Section>
      )}

      {item.codes.length > 0 && <Section title="Codes"><CodesView codes={item.codes} label={false} /></Section>}
      {item.files.length > 0 && <Section title="Attachments"><AttachmentsView files={item.files} label={false} /></Section>}

      <Contents id={item.id} count={data.contentsCount} isTrash={isTrash} />

      <LocationPicker open={picking} onClose={() => setPicking(false)} showFirst={item.previousLocation} exclude={[item.id]}
        onSelect={id => void setLocation(id)} />

      <Dialog open={confirm !== null} onClose={() => setConfirm(null)}>
        <DialogTitle>{confirm === "empty" ? "Empty the trash?" : "Delete forever?"}</DialogTitle>
        <DialogContent>
          <DialogContentText>
            {confirm === "empty"
              ? "All items in the trash (and everything inside them), including their photos, will be deleted permanently. This cannot be undone."
              : "This item (and everything inside it), including photos, will be deleted permanently. This cannot be undone."}
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirm(null)}>Cancel</Button>
          <Button color="error" variant="contained" data-testid="confirm-delete" onClick={() => {
            const what = confirm;
            setConfirm(null);
            void run("Failed to delete",
              () => what === "empty" ? api.emptyTrash() : api.deletePermanently(item.id),
              (r: { deleted: number }) => `Deleted ${r.deleted} item${r.deleted === 1 ? "" : "s"} permanently`);
            if (what === "delete") navigate({ page: "item", id: config.trashId }, true);
          }}>Delete forever</Button>
        </DialogActions>
      </Dialog>
    </Paper>
  );
}

function Contents({ id, count, isTrash }: { id: string; count: number; isTrash: boolean }) {
  const [limit, setLimit] = useState(100);
  const search = useSearch(`location:${id}`, limit, undefined, count > 0);
  const title = count === 0 ? (isTrash ? "The trash is empty" : "Nothing inside") : `${isTrash ? "In the trash" : "Inside"} (${count})`;
  return (
    <Section title={title} testId="contents" action={!isTrash && (
      <Button size="small" startIcon={<AddIcon />} onClick={() => navigate({ page: "create", unique: newUnique(), location: id })}
        data-testid="new-inside">New item inside</Button>
    )}>
      {count > 0 && search.data && (
        <>
          <ItemList results={search.data.results} onClick={i => navigate({ page: "item", id: i })} showLocation={false} />
          {search.data.total > search.data.results.length && <Button onClick={() => setLimit(l => l + 100)}>Show more</Button>}
        </>
      )}
    </Section>
  );
}
