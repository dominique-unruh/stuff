/**
 * Search UI (scanner + text field + results), used on the search page, for choosing a location,
 * and in pack mode. Same query syntax as the old app (see server/src/search.ts).
 */
import { useEffect, useState, type ReactNode } from "react";
import { Alert, Box, Button, IconButton, InputAdornment, Stack, TextField, Tooltip, Typography } from "@mui/material";
import FlashlightOnIcon from "@mui/icons-material/FlashlightOn";
import FlashlightOffIcon from "@mui/icons-material/FlashlightOff";
import VideocamIcon from "@mui/icons-material/Videocam";
import VideocamOffIcon from "@mui/icons-material/VideocamOff";
import ClearIcon from "@mui/icons-material/Clear";
import { QrScanner } from "./QrScanner.tsx";
import { ItemList } from "./ItemList.tsx";
import { useNotify, useSearch, errorMessage } from "../queries.ts";
import { codeToString, type Code } from "../../../shared/codes.ts";
import type { ItemId } from "../../../shared/item.ts";

const PAGE_SIZE = 100;
const CAMERA_PREF_KEY = "stuff.camera";

function loadCameraPref(): boolean {
  try {
    return localStorage.getItem(CAMERA_PREF_KEY) !== "off";
  } catch {
    return true;
  }
}

function useDebounced<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return debounced;
}

export function codeQuery(code: Code): string {
  return `code:${encodeURIComponent(codeToString(code))} `;
}

export interface SearchPanelProps {
  /** Whether this panel is currently shown (camera only runs while visible) */
  visible: boolean;
  onSelect: (id: ItemId) => void;
  showFirst?: ItemId;
  /** Extra buttons next to the flashlight button */
  actions?: ReactNode;
  /** Rendered instead of "Nothing found" when a scanned code matched nothing */
  renderNoCodeMatch?: (code: Code) => ReactNode;
  /** Called on every scanned code (before searching) */
  onScan?: (code: Code) => void;
  autoFocus?: boolean;
  /** Items to hide from the results (e.g., the item itself when choosing its location) */
  exclude?: ItemId[];
  initialQuery?: string;
}

export function SearchPanel({ visible, onSelect, showFirst, actions, renderNoCodeMatch, onScan, autoFocus, exclude, initialQuery = "" }: SearchPanelProps) {
  const [query, setQuery] = useState(initialQuery);
  const [fromCode, setFromCode] = useState<Code | null>(null);
  const [torch, setTorch] = useState(false);
  const [camera, setCamera] = useState(loadCameraPref);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const notify = useNotify();
  const deferredQuery = useDebounced(query, 150);
  const search = useSearch(deferredQuery, limit, showFirst);

  useEffect(() => setLimit(PAGE_SIZE), [deferredQuery]);

  const toggleCamera = () => {
    setCamera(c => {
      try {
        localStorage.setItem(CAMERA_PREF_KEY, c ? "off" : "on");
      } catch {
        // ignore
      }
      return !c;
    });
  };

  const onDetect = (format: string | undefined, text: string) => {
    const code: Code = { format, content: text };
    onScan?.(code);
    setQuery(codeQuery(code));
    setFromCode(code);
  };

  const results = (search.data?.results ?? []).filter(r => !exclude?.includes(r.item.id));
  const stale = search.isPlaceholderData || deferredQuery !== query;

  return (
    <Box>
      {camera && (
        <QrScanner active={visible && camera} onDetect={onDetect} torch={torch}
          onTorchUnsupported={() => notify.info("The flashlight is not supported on this device")} />
      )}
      <Stack direction="row" spacing={1} sx={{ justifyContent: "center", my: 1, flexWrap: "wrap" }}>
        <Tooltip title={camera ? "Turn camera off" : "Turn camera on"}>
          <IconButton onClick={toggleCamera} aria-label="toggle camera">{camera ? <VideocamOffIcon /> : <VideocamIcon />}</IconButton>
        </Tooltip>
        {camera && (
          <Tooltip title="Flashlight">
            <IconButton onClick={() => setTorch(t => !t)} aria-label="flashlight" color={torch ? "warning" : "default"}>
              {torch ? <FlashlightOffIcon /> : <FlashlightOnIcon />}
            </IconButton>
          </Tooltip>
        )}
        {actions}
      </Stack>
      <TextField
        fullWidth
        size="small"
        type="search"
        placeholder="Search..."
        autoFocus={autoFocus}
        value={query}
        onChange={e => {
          setQuery(e.target.value);
          setFromCode(null);
        }}
        slotProps={{
          htmlInput: { "data-testid": "search-input", autoCapitalize: "off", autoCorrect: "off" },
          input: {
            endAdornment: query ? (
              <InputAdornment position="end">
                <IconButton size="small" onClick={() => { setQuery(""); setFromCode(null); }} aria-label="clear search"><ClearIcon /></IconButton>
              </InputAdornment>
            ) : undefined,
          },
        }}
      />
      <Box sx={{ mt: 1, filter: stale ? "blur(1px)" : undefined, opacity: stale ? 0.6 : 1, transition: "opacity .2s" }}>
        {search.isError && <Alert severity="error">Failed to load results: {errorMessage(search.error)}</Alert>}
        {search.isPending && <Typography color="text.secondary" sx={{ p: 2 }}>Loading...</Typography>}
        {search.isSuccess && results.length === 0 && !stale && (
          fromCode && renderNoCodeMatch ? renderNoCodeMatch(fromCode)
            : deferredQuery.trim() === ""
              ? <Typography sx={{ p: 2 }} color="text.secondary" data-testid="nothing-found">No items yet. Scan a code or use “New” to add one.</Typography>
              : <Typography variant="h6" sx={{ p: 2 }} data-testid="nothing-found">Nothing found</Typography>
        )}
        <ItemList results={results} onClick={onSelect} />
        {search.data && search.data.total > search.data.results.length && (
          <Box sx={{ textAlign: "center", my: 1 }}>
            <Typography variant="body2" color="text.secondary">Showing {search.data.results.length} of {search.data.total}</Typography>
            <Button onClick={() => setLimit(l => l + PAGE_SIZE)}>Show more</Button>
          </Box>
        )}
      </Box>
    </Box>
  );
}
