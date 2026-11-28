import type { ReactNode } from "react";
import { Box, Divider, Stack, Typography } from "@mui/material";

/** A section of the item page and editor: divider, small heading (with an optional action on the right), content. */
export function Section({ title, action, testId, children }: { title: string; action?: ReactNode; testId?: string; children?: ReactNode }) {
  return (
    <Box data-testid={testId}>
      <Divider sx={{ mt: 2, mb: 1 }} />
      <Stack direction="row" sx={{ alignItems: "center", minHeight: 32, mb: 0.5 }}>
        <Typography variant="overline" sx={{ color: "text.secondary", fontWeight: "bold", letterSpacing: 1, lineHeight: 1.5, flex: 1 }}>
          {title}
        </Typography>
        {action}
      </Stack>
      {children}
    </Box>
  );
}
