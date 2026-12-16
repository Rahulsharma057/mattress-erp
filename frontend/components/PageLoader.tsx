"use client";

import { Box, CircularProgress, Typography } from "@mui/material";

// Shown in place of a page's table/content while its first fetch is still in flight - every
// dashboard page used to render straight from empty state (an empty table, "No X yet") until
// data arrived, with no indication anything was loading at all.
export default function PageLoader({ label = "Loading...", minHeight = 240 }: { label?: string; minHeight?: number }) {
  return (
    <Box
      display="flex" flexDirection="column" alignItems="center" justifyContent="center"
      gap={1.5} sx={{ width: "100%", minHeight, py: 6 }}
    >
      <CircularProgress size={34} thickness={4} color="success" />
      <Typography variant="body2" color="text.secondary">{label}</Typography>
    </Box>
  );
}
