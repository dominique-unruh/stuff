import { useMemo } from "react";
import { emptyItem } from "../../../shared/item.ts";
import type { Code } from "../../../shared/codes.ts";
import { codeToString } from "../../../shared/codes.ts";
import { ItemEditor } from "../components/ItemEditor.tsx";
import { navigate } from "../router.ts";

export function CreatePage({ code, location, onDone }: { code?: Code; location?: string; onDone: () => void }) {
  const initial = useMemo(() => {
    const item = emptyItem();
    if (code) item.codes = [codeToString(code)];
    if (location) item.location = location;
    return item;
  }, [code, location]);
  return (
    <ItemEditor
      initial={initial}
      baseVersion={null}
      initiallyOpenCamera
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
