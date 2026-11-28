import { useMemo } from "react";
import { emptyItem } from "../../../shared/item.ts";
import type { Code } from "../../../shared/codes.ts";
import { codeToString } from "../../../shared/codes.ts";
import { ItemEditor } from "../components/ItemEditor.tsx";
import { navigate } from "../router.ts";
import { clearPendingPhoto, getPendingPhoto } from "../pendingPhotos.ts";

export function CreatePage({ unique, code, location, onDone: done }: { unique: number; code?: Code; location?: string; onDone: () => void }) {
  // Photo taken with the scanner camera by the "New" button on the search page
  const photo = getPendingPhoto(unique);
  const initial = useMemo(() => {
    const item = emptyItem();
    if (code) item.codes = [codeToString(code)];
    if (location) item.location = location;
    if (photo) item.photos = [photo];
    return item;
  }, [code, location, photo]);
  const onDone = () => {
    clearPendingPhoto(unique);
    done();
  };
  return (
    <ItemEditor
      initial={initial}
      baseVersion={null}
      initiallyOpenCamera={!photo}
      onSaved={saved => {
        onDone();
        // Replace the create page by the view of the new item (like the old app)
        navigate({ page: "item", id: saved.item.id }, true);
      }}
      onCancel={() => {
        onDone();
        if (window.history.length > 1) window.history.back();
        else navigate({ page: "search" }, true);
      }}
    />
  );
}
