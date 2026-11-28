/**
 * Search UI (scanner + text field + results), used on the search page, for choosing a location,
 * and in pack mode. Same query syntax as the old app (see server/src/search.ts).
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Alert, Box, Button, Collapse, IconButton, InputAdornment, Stack, TextField, Tooltip, Typography } from "@mui/material";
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
  /** See QrScanner */
  captureRef?: { current: (() => string | null) | null };
  /** Keep the search field visible when scrolling: distance from the top of the window and background color */
  sticky?: { top: number; bgcolor: string };
}

/** Touch devices (phones, tablets): an on-screen keyboard appears when typing. */
const isTouchDevice = typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches === true;

export function SearchPanel({ visible, onSelect, showFirst, actions, renderNoCodeMatch, onScan, autoFocus, exclude, initialQuery = "", sticky, captureRef }: SearchPanelProps) {
  const [query, setQuery] = useState(initialQuery);
  const [fromCode, setFromCode] = useState<Code | null>(null);
  const [torch, setTorch] = useState(false);
  const [camera, setCamera] = useState(loadCameraPref);
  const [limit, setLimit] = useState(PAGE_SIZE);
  /**
   * On touch devices, the scanner is collapsed while typing, so that the search field moves up and the
   * results are not hidden behind the keyboard. It stays collapsed after leaving the field (re-expanding
   * would shift the results just when tapping one) until the field is empty again or the camera button is used.
   */
  const [collapsed, setCollapsed] = useState(false);
  const focused = useRef(false);
  const notify = useNotify();
  const deferredQuery = useDebounced(query, 150);
  const search = useSearch(deferredQuery, limit, showFirst);

  useEffect(() => setLimit(PAGE_SIZE), [deferredQuery]);
  useEffect(() => {
    if (query === "" && !focused.current) setCollapsed(false);
  }, [query]);
  const showScanner = camera && !collapsed;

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
      <Collapse in={showScanner} unmountOnExit>
        <QrScanner active={visible && showScanner} onDetect={onDetect} torch={torch} captureRef={captureRef}
          onTorchUnsupported={() => notify.info("The flashlight is not supported on this device")} />
      </Collapse>
      <Stack direction="row" spacing={1} sx={{ justifyContent: "center", my: 1, flexWrap: "wrap" }}>
        <Tooltip title={showScanner ? "Turn camera off" : "Turn camera on"}>
          <IconButton onClick={() => {
            if (camera && collapsed) setCollapsed(false);
            else toggleCamera();
          }} aria-label="toggle camera" data-testid="toggle-camera">{showScanner ? <VideocamOffIcon /> : <VideocamIcon />}</IconButton>
        </Tooltip>
        {showScanner && (
          <Tooltip title="Flashlight">
            <IconButton onClick={() => setTorch(t => !t)} aria-label="flashlight" color={torch ? "warning" : "default"}>
              {torch ? <FlashlightOffIcon /> : <FlashlightOnIcon />}
            </IconButton>
          </Tooltip>
        )}
        {actions}
      </Stack>
      <Box sx={sticky ? { position: "sticky", top: sticky.top, zIndex: 2, bgcolor: sticky.bgcolor, py: 0.5 } : undefined}>
      <TextField
        fullWidth
        size="small"
        placeholder="Search..."
        // Phones do not open the keyboard on autofocus anyway, and it would collapse the scanner
        autoFocus={autoFocus && !isTouchDevice}
        value={query}
        onFocus={() => {
          focused.current = true;
          if (isTouchDevice) setCollapsed(true);
        }}
        onBlur={() => {
          focused.current = false;
          if (query === "") setCollapsed(false);
        }}
        onKeyDown={e => {
          // The keyboard's "search" key closes the keyboard, so that all results are visible
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        }}
        onChange={e => {
          setQuery(e.target.value);
          setFromCode(null);
        }}
        slotProps={{
          htmlInput: { "data-testid": "search-input", autoCapitalize: "off", autoCorrect: "off", inputMode: "search", enterKeyHint: "search" },
          input: {
            endAdornment: query ? (
              <InputAdornment position="end">
                <IconButton size="small" onClick={() => { setQuery(""); setFromCode(null); }} aria-label="clear search"><ClearIcon /></IconButton>
              </InputAdornment>
            ) : undefined,
          },
        }}
      />
      </Box>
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
