/**
 * Editing (or creating) an item.
 *
 * Data safety:
 *  - "Saved" is only shown after the server confirmed that the item was written to disk
 *    (the server reads the file back before answering).
 *  - Edits are based on a version of the item. If the item was changed elsewhere in the meantime,
 *    the server refuses to overwrite it and the user decides what to do (conflict dialog).
 *  - Unsaved changes are registered (see state.ts): the browser warns before closing the tab,
 *    and the page is never evicted from the page cache.
 *  - On any error, the editor stays open with all edits intact.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, Paper, Stack, TextField, Typography,
} from "@mui/material";
import SaveIcon from "@mui/icons-material/Save";
import { type Item, contentEqual, withLocation } from "../../../shared/item.ts";
import { parseExtendedUrl } from "../../../shared/extendedUrl.ts";
import type { ConflictResponse, VersionedItem } from "../../../shared/api.ts";
import { api, ApiError } from "../api.ts";
import { useAfterWrite, useNotify } from "../queries.ts";
import { useDirtyRegistration, usePage } from "../state.ts";
import { resolveItemLinks, externalizeItemLinks } from "../urls.ts";
import { PhotosEditor } from "./PhotosEditor.tsx";
import { CodesEditor } from "./Codes.tsx";
import { AttachmentsEditor } from "./Attachments.tsx";
import { DescriptionEditor } from "./DescriptionEditor.tsx";
import { Section } from "./Section.tsx";
import { LocationEditor } from "./LocationEditor.tsx";

type Field = "name" | "description" | "photos" | "codes" | "files" | "location";
const FIELDS: Field[] = ["name", "description", "photos", "codes", "files", "location"];
const FIELD_LABELS: Record<Field, string> = {
  name: "name", description: "description", photos: "photos", codes: "codes", files: "attachments", location: "location",
};

function fieldEqual(a: Item, b: Item, f: Field): boolean {
  const x = a[f], y = b[f];
  if (Array.isArray(x) && Array.isArray(y)) return x.length === y.length && x.every((v, i) => v === y[i]);
  return x === y;
}

/** Fields changed from `base` to `other` (descriptions compared as given). */
function changedFields(base: Item, other: Item): Field[] {
  return FIELDS.filter(f => !fieldEqual(base, other, f));
}

export interface ItemEditorProps {
  /** The item to edit (`id` empty for a new item) */
  initial: Item;
  /** Version of `initial` on the server, `null` for a new item */
  baseVersion: string | null;
  /** Latest known version on the server (to warn about changes made elsewhere while editing) */
  latestVersion?: string;
  /** Error while refreshing the item in the background (shown as a warning; the editor stays open) */
  refreshError?: string;
  onSaved: (saved: VersionedItem) => void;
  onCancel: () => void;
  initiallyOpenCamera?: boolean;
}

export function ItemEditor({ initial, baseVersion, latestVersion, refreshError, onSaved, onCancel, initiallyOpenCamera }: ItemEditorProps) {
  const isNew = initial.id === "";
  const { pageKey, visible } = usePage();
  // The description is edited with item links resolved to browser URLs
  const initialDescription = useMemo(() => resolveItemLinks(initial.description), [initial.description]);
  const start = useMemo(() => ({ ...initial, description: initialDescription }), [initial, initialDescription]);
  const [edited, setEdited] = useState<Item>(start);
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState<ConflictResponse | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  /** Number of photos still being converted (uploads) */
  const [pendingPhotos, setPendingPhotos] = useState(0);
  /** Guards against double submission (state updates are not synchronous) */
  const savingRef = useRef(false);
  const notify = useNotify();
  const afterWrite = useAfterWrite();

  const dirty = !contentEqual(edited, start);
  useDirtyRegistration(`${pageKey}:editor`, dirty);

  const update = (f: (item: Item) => Item) => setEdited(f);

  /**
   * Sends `item` (description with resolved links, as in the editor) to the server.
   * @param rawDescription if given, the stored (unresolved) description to send instead
   */
  const send = useCallback(async (item: Item, version: string | null, mode: "create" | "update", rawDescription?: string) => {
    if (savingRef.current) return;
    if (pendingPhotos > 0) {
      notify.error("Please wait until the photos are processed");
      return;
    }
    if (item.name.trim() === "") {
      notify.error("Please enter a name for the item");
      return;
    }
    const description = rawDescription
      ?? (item.description === initialDescription ? initial.description : externalizeItemLinks(item.description));
    let toSave: Item = { ...item, description };
    let droppedPhotos = 0;
    if (mode === "create" && toSave.id !== "") {
      // "Save as new item" after the item was deleted: its photo files cannot be referenced
      const isLocal = (p: string) => parseExtendedUrl(p).kind === "file";
      droppedPhotos = toSave.photos.filter(isLocal).length + toSave.files.filter(isLocal).length;
      toSave = { ...toSave, id: "", photos: toSave.photos.filter(p => !isLocal(p)), files: toSave.files.filter(p => !isLocal(p)) };
    }
    savingRef.current = true;
    setSaving(true);
    try {
      const result = mode === "create" ? await api.createItem(toSave) : await api.updateItem(toSave, version);
      setConflict(null);
      afterWrite(result);
      notify.success(droppedPhotos > 0 ? `Saved as a new item (without ${droppedPhotos} photo(s)/attachment(s) of the deleted item)` : "Saved");
      onSaved(result);
    } catch (e) {
      if (e instanceof ApiError && e.conflict) {
        setConflict(e.conflict);
      } else {
        notify.error("Failed to save the item (your changes are still in the editor)", e);
      }
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }, [pendingPhotos, initialDescription, initial.description, afterWrite, notify, onSaved]);

  const save = useCallback(() => send(edited, baseVersion, isNew ? "create" : "update"), [send, edited, baseVersion, isNew]);

  /** After a conflict: apply only the fields changed in this editor on top of the newer server version. */
  const saveOnTop = useCallback(() => {
    const current = conflict?.current;
    if (!current) return;
    const mine = changedFields(start, edited);
    const merged: Item = { ...current.item };
    for (const f of mine) {
      if (f === "location") {
        merged.location = edited.location;
        merged.previousLocation = edited.previousLocation;
        if (merged.location === undefined) delete merged.location;
        if (merged.previousLocation === undefined) delete merged.previousLocation;
      } else {
        (merged as unknown as Record<string, unknown>)[f] = edited[f];
      }
    }
    // Keep the server's description byte-identical if it was not edited here
    const raw = mine.includes("description") ? undefined : current.item.description;
    void send(merged, current.version, "update", raw);
  }, [conflict, start, edited, send]);

  // Ctrl+S / Cmd+S saves
  useEffect(() => {
    if (!visible) return;
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "s") {
        e.preventDefault();
        if (!conflict) void save();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [visible, save, conflict]);

  const cancel = () => {
    if (dirty) setConfirmCancel(true);
    else onCancel();
  };

  const changedElsewhere = !isNew && latestVersion !== undefined && baseVersion !== null && latestVersion !== baseVersion;

  return (
    <Paper sx={{ p: { xs: 1.5, sm: 3 } }} data-testid="item-editor">
      <Stack direction="row" spacing={1} sx={{ mb: 2, alignItems: "center" }}>
        <Button variant="contained" startIcon={<SaveIcon />} onClick={() => void save()} disabled={saving || pendingPhotos > 0} data-testid="save">
          {saving ? "Saving..." : pendingPhotos > 0 ? "Processing photos..." : "Save"}
        </Button>
        <Button onClick={cancel} disabled={saving} data-testid="cancel">Cancel</Button>
        {dirty && <Typography variant="body2" color="text.secondary" data-testid="unsaved">Unsaved changes</Typography>}
      </Stack>
      {refreshError && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          Could not refresh this item from the server ({refreshError}). Your edits are kept; you can still try to save.
        </Alert>
      )}
      {changedElsewhere && (
        <Alert severity="warning" sx={{ mb: 2 }} data-testid="changed-elsewhere">
          This item was changed elsewhere (another device or tab) since you started editing.
          When you save, you will be asked what to do.
        </Alert>
      )}
      {/* While saving, the form is frozen so that nothing is changed that would not be saved */}
      <Box inert={saving} sx={{ opacity: saving ? 0.6 : 1 }} data-testid="editor-fields">
      <TextField
        fullWidth
        variant="standard"
        placeholder="Name"
        multiline
        value={edited.name}
        autoFocus={isNew}
        // multiline only for wrapping long names; line breaks are not allowed in names
        onChange={e => update(i => ({ ...i, name: e.target.value.replace(/[\r\n]+/g, " ") }))}
        onKeyDown={e => { if (e.key === "Enter") e.preventDefault(); }}
        slotProps={{ htmlInput: { "data-testid": "name-input" } }}
        sx={{ "& textarea": { fontSize: { xs: "1.6rem", sm: "2.2rem" }, fontWeight: "bold", lineHeight: 1.2 } }}
      />
      <Box sx={{ mt: 2 }}>
        <PhotosEditor photos={edited.photos} initiallyOpenCamera={initiallyOpenCamera} onPendingChange={setPendingPhotos}
          onChange={f => update(i => ({ ...i, photos: f(i.photos) }))}
          onAttach={url => update(i => ({ ...i, files: [...i.files, url] }))} />
      </Box>
      {/* Same sections and order as on the item page */}
      <Section title="Location">
        <LocationEditor itemId={edited.id || undefined} location={edited.location} previousLocation={edited.previousLocation}
          onChange={location => update(i => withLocation(i, location))} />
      </Section>
      <Section title="Description" testId="description-editor">
        <DescriptionEditor value={initialDescription} onChange={html => update(i => ({ ...i, description: html }))} />
      </Section>
      <Section title="Codes">
        <CodesEditor codes={edited.codes} label={false} onChange={f => update(i => ({ ...i, codes: f(i.codes) }))} />
      </Section>
      {edited.files.length > 0 && (
        <Section title="Attachments">
          <AttachmentsEditor files={edited.files} label={false} onChange={f => update(i => ({ ...i, files: f(i.files) }))} />
        </Section>
      )}
      </Box>

      <Dialog open={confirmCancel} onClose={() => setConfirmCancel(false)}>
        <DialogTitle>Discard changes?</DialogTitle>
        <DialogContent><DialogContentText>Your changes to this item have not been saved.</DialogContentText></DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirmCancel(false)}>Keep editing</Button>
          <Button color="error" onClick={() => { setConfirmCancel(false); onCancel(); }} data-testid="discard">Discard changes</Button>
        </DialogActions>
      </Dialog>

      <Dialog open={conflict !== null} onClose={() => setConflict(null)} data-testid="conflict-dialog">
        {conflict?.error === "deleted"
          ? (
            <>
              <DialogTitle>Item was deleted</DialogTitle>
              <DialogContent>
                <DialogContentText>
                  This item was deleted permanently (elsewhere) while you were editing it. Your changes have not been saved.
                </DialogContentText>
              </DialogContent>
              <DialogActions>
                <Button onClick={() => setConflict(null)}>Keep editing</Button>
                <Button color="error" onClick={() => { setConflict(null); onCancel(); }}>Discard my changes</Button>
                <Button variant="contained" onClick={() => void send(edited, null, "create")} disabled={saving}>Save as new item</Button>
              </DialogActions>
            </>
          )
          : (
            <>
              <DialogTitle>Item was changed elsewhere</DialogTitle>
              <DialogContent>
                <DialogContentText>
                  This item was changed elsewhere (e.g., on another device or in another tab) since you started editing.
                  Your changes have <b>not</b> been saved yet.
                </DialogContentText>
                {conflict?.current && (() => {
                  const theirs = changedFields({ ...initial }, conflict.current.item);
                  const mine = changedFields(start, edited);
                  const both = mine.filter(f => theirs.includes(f));
                  const list = (fs: Field[]) => fs.length === 0 ? "nothing" : fs.map(f => FIELD_LABELS[f]).join(", ");
                  return (
                    <Box sx={{ mt: 1 }} data-testid="conflict-fields">
                      <DialogContentText>Changed elsewhere: <b>{list(theirs)}</b>.</DialogContentText>
                      <DialogContentText>Changed by you: <b>{list(mine)}</b>.</DialogContentText>
                      {both.length > 0 && (
                        <DialogContentText color="warning.main" sx={{ mt: 1 }}>
                          Changed in both places: <b>{list(both)}</b>. If you save, your version of these replaces the other one.
                        </DialogContentText>
                      )}
                      <DialogContentText sx={{ mt: 1 }}>
                        “Save my changes” applies only the fields you changed to the newer version.
                      </DialogContentText>
                    </Box>
                  );
                })()}
              </DialogContent>
              <DialogActions sx={{ flexWrap: "wrap", gap: 1 }}>
                <Button onClick={() => setConflict(null)}>Keep editing</Button>
                <Button color="error" onClick={() => { setConflict(null); onCancel(); }} data-testid="conflict-discard">Discard my changes</Button>
                <Button variant="contained" onClick={saveOnTop} disabled={saving} data-testid="conflict-overwrite">Save my changes</Button>
              </DialogActions>
            </>
          )}
      </Dialog>
    </Paper>
  );
}
