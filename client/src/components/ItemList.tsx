import { Box, ButtonBase, Typography } from "@mui/material";
import type { SearchResult } from "../../../shared/api.ts";
import { photoUrl, htmlToText } from "../urls.ts";
import { config } from "../config.ts";
import { pathText } from "./LocationPath.tsx";

export function Thumbnail({ photo, size = 64 }: { photo?: string; size?: number }) {
  const common = { width: size, height: size, flexShrink: 0, borderRadius: 1.5, objectFit: "cover" as const };
  if (photo) return <Box component="img" src={photoUrl(photo)} alt="" loading="lazy" sx={{ ...common, bgcolor: "grey.200" }} />;
  return (
    <Box sx={{
      ...common,
      backgroundImage: `url(${config.urlPathPrefix}/no-photo.jpg)`,
      backgroundSize: "cover",
      opacity: 0.3,
    }} />
  );
}

export function ItemCard({ result, onClick, showLocation = true }: {
  result: SearchResult;
  onClick: (id: string) => void;
  showLocation?: boolean;
}) {
  const { item, path } = result;
  const description = htmlToText(item.description);
  return (
    <ButtonBase
      onClick={() => onClick(item.id)}
      data-testid="item-card"
      data-item-id={item.id}
      sx={{
        display: "flex", width: "100%", justifyContent: "flex-start", alignItems: "center", textAlign: "left",
        gap: 2, p: 1, borderRadius: 2, "&:hover": { bgcolor: "action.hover" },
      }}
    >
      <Thumbnail photo={item.photos[0]} />
      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Typography sx={{ fontWeight: "bold" }} noWrap>{item.name || <i>(no name)</i>}</Typography>
        {showLocation && path.length > 0 && (
          <Typography variant="body2" noWrap data-testid="item-card-location"
            sx={{ color: "text.disabled", fontSize: "0.8rem" }}>in {pathText(path)}</Typography>
        )}
        {description && (
          <Typography variant="body2" color="text.secondary" noWrap>{description}</Typography>
        )}
      </Box>
    </ButtonBase>
  );
}

export function ItemList({ results, onClick, showLocation }: {
  results: SearchResult[];
  onClick: (id: string) => void;
  showLocation?: boolean;
}) {
  return (
    <Box data-testid="item-list">
      {results.map(r => <ItemCard key={r.item.id} result={r} onClick={onClick} showLocation={showLocation} />)}
    </Box>
  );
}
