/**
 * App shell: top bar and a page stack that keeps the last pages alive (hidden), like the old app's
 * StatePreservingRouter, so that going back restores their state and scroll position.
 * Pages with unsaved changes are never evicted.
 */
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  Alert, AppBar, Box, Container, Divider, IconButton, ListItemIcon, Menu, MenuItem, Toolbar, Tooltip, Typography,
} from "@mui/material";
import SearchIcon from "@mui/icons-material/Search";
import AddIcon from "@mui/icons-material/Add";
import DeleteIcon from "@mui/icons-material/Delete";
import AccountCircleIcon from "@mui/icons-material/AccountCircle";
import QrCode2Icon from "@mui/icons-material/QrCode2";
import DownloadIcon from "@mui/icons-material/Download";
import LogoutIcon from "@mui/icons-material/Logout";
import { useQuery } from "@tanstack/react-query";
import { api, backupUrl, logoutUrl, qrSheetUrl } from "./api.ts";
import { config } from "./config.ts";
import { navigate, newUnique, parseRoute, routeToHash, useHash, type Route } from "./router.ts";
import { PageContext, isDirty } from "./state.ts";
import { SearchPage } from "./pages/SearchPage.tsx";
import { ItemPage } from "./pages/ItemPage.tsx";
import { CreatePage } from "./pages/CreatePage.tsx";
import { PackPage } from "./pages/PackPage.tsx";

const MAX_PAGES = 20;

interface PageEntry {
  key: string;
  hash: string;
  route: Route;
  lastShown: number;
}

let nextKey = 1;

function subscribeVisibility(cb: () => void) {
  document.addEventListener("visibilitychange", cb);
  return () => document.removeEventListener("visibilitychange", cb);
}

function useDocumentVisible(): boolean {
  return useSyncExternalStore(subscribeVisibility, () => document.visibilityState === "visible");
}

const PageFrame = memo(function PageFrame({ entry, visible, onClose }: { entry: PageEntry; visible: boolean; onClose: (key: string) => void }) {
  const context = useMemo(() => ({ pageKey: entry.key, visible }), [entry.key, visible]);
  const route = entry.route;
  let content;
  switch (route.page) {
    case "search":
      content = <SearchPage />;
      break;
    case "item":
      content = <ItemPage id={route.id} />;
      break;
    case "create":
      content = <CreatePage unique={route.unique} code={route.code} location={route.location} onDone={() => onClose(entry.key)} />;
      break;
    case "pack":
      content = <PackPage id={route.id} />;
      break;
  }
  return <PageContext.Provider value={context}>{content}</PageContext.Provider>;
});

export function App() {
  const hash = useHash();
  const route = parseRoute(hash);
  const canonical = route ? routeToHash(route) : null;
  const [pages, setPages] = useState<PageEntry[]>([]);
  const [current, setCurrent] = useState<string | null>(null);
  const currentRef = useRef<string | null>(null);
  const scrollPositions = useRef(new Map<string, number>());
  const documentVisible = useDocumentVisible();

  // Normalize URLs (unknown routes, "#create" without a number, ...)
  useEffect(() => {
    if (route === null) navigate({ page: "search" }, true);
    else if (canonical !== hash && !(hash === "" && canonical === "#search")) navigate(route, true);
  }, [hash, canonical]); // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => {
    if (route === null || (canonical !== hash && hash !== "")) return;
    if (currentRef.current) scrollPositions.current.set(currentRef.current, window.scrollY);
    const now = Date.now();
    setPages(old => {
      const existing = old.find(p => p.hash === canonical);
      let pages: PageEntry[];
      let key: string;
      if (existing) {
        key = existing.key;
        pages = old.map(p => p === existing ? { ...p, lastShown: now } : p);
      } else {
        key = String(nextKey++);
        pages = [...old, { key, hash: canonical!, route, lastShown: now }];
        while (pages.length > MAX_PAGES) {
          const evictable = pages.filter(p => p.key !== key && !isDirty(`${p.key}:editor`));
          if (evictable.length === 0) break;
          const oldest = evictable.reduce((a, b) => a.lastShown <= b.lastShown ? a : b);
          pages = pages.filter(p => p !== oldest);
          scrollPositions.current.delete(oldest.key);
        }
      }
      currentRef.current = key;
      setCurrent(key);
      return pages;
    });
  }, [canonical]); // eslint-disable-line react-hooks/exhaustive-deps

  // Restore the scroll position of the page being shown
  useLayoutEffect(() => {
    if (current === null) return;
    const y = scrollPositions.current.get(current) ?? 0;
    window.scrollTo(0, y);
    const t = setTimeout(() => window.scrollTo(0, y), 0);
    return () => clearTimeout(t);
  }, [current]);

  const closePage = useCallback((key: string) => {
    setPages(old => old.filter(p => p.key !== key));
    scrollPositions.current.delete(key);
  }, []);

  return (
    <>
      <TopBar />
      <Container maxWidth="md" sx={{ py: 2, px: { xs: 1, sm: 2 } }}>
        <StatusBanner />
        {pages.map(p => (
          <Box key={p.key} sx={{ display: p.key === current ? "block" : "none" }}>
            <PageFrame entry={p} visible={p.key === current && documentVisible} onClose={closePage} />
          </Box>
        ))}
      </Container>
    </>
  );
}

function TopBar() {
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  return (
    <AppBar position="sticky">
      <Toolbar variant="dense">
        <Typography variant="h6" component="a" href="#search" sx={{ color: "inherit", textDecoration: "none", flexGrow: 1 }}>
          Stuff
        </Typography>
        <Tooltip title="Search"><IconButton color="inherit" href="#search" aria-label="search"><SearchIcon /></IconButton></Tooltip>
        <Tooltip title="New item">
          <IconButton color="inherit" onClick={() => navigate({ page: "create", unique: newUnique() })} aria-label="new item"><AddIcon /></IconButton>
        </Tooltip>
        <Tooltip title="Trash">
          <IconButton color="inherit" href={`#item/${config.trashId}`} aria-label="trash" data-testid="trash-button"><DeleteIcon /></IconButton>
        </Tooltip>
        <IconButton color="inherit" onClick={e => setMenuAnchor(e.currentTarget)} aria-label="account menu" data-testid="account-menu">
          <AccountCircleIcon />
        </IconButton>
        <Menu anchorEl={menuAnchor} open={menuAnchor !== null} onClose={() => setMenuAnchor(null)}>
          <MenuItem disabled><Typography variant="body2">{config.username}</Typography></MenuItem>
          <Divider />
          <MenuItem component="a" href={qrSheetUrl()} target="_blank" onClick={() => setMenuAnchor(null)}>
            <ListItemIcon><QrCode2Icon fontSize="small" /></ListItemIcon>Print QR code sheet
          </MenuItem>
          <MenuItem component="a" href={backupUrl()} onClick={() => setMenuAnchor(null)} data-testid="backup">
            <ListItemIcon><DownloadIcon fontSize="small" /></ListItemIcon>Download backup (.zip)
          </MenuItem>
          <MenuItem component="a" href={logoutUrl()}>
            <ListItemIcon><LogoutIcon fontSize="small" /></ListItemIcon>Log out
          </MenuItem>
        </Menu>
      </Toolbar>
    </AppBar>
  );
}

/** Warns about item files on the server that could not be read. */
function StatusBanner() {
  const status = useQuery({ queryKey: ["status"], queryFn: api.status, refetchInterval: 5 * 60_000 });
  const broken = status.data?.brokenFiles ?? [];
  if (broken.length === 0) return null;
  return (
    <Alert severity="error" sx={{ mb: 2 }} data-testid="broken-files">
      {broken.length} file{broken.length === 1 ? "" : "s"} in your database on the server could not be read
      and {broken.length === 1 ? "is" : "are"} not shown:
      <ul style={{ margin: 0 }}>
        {broken.slice(0, 10).map(b => <li key={b.file}><code>{b.file}</code>: {b.error}</li>)}
        {broken.length > 10 && <li>...</li>}
      </ul>
    </Alert>
  );
}
