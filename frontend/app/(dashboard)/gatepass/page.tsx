"use client";

import { useEffect, useState } from "react";
import {
  Typography, Box, TextField, Table, TableHead, TableRow, TableCell, TableBody,
  Paper, TableContainer, Chip, IconButton, Tooltip, TablePagination, InputAdornment, Button,
} from "@mui/material";
import SearchIcon from "@mui/icons-material/Search";
import DownloadOutlinedIcon from "@mui/icons-material/DownloadOutlined";
import PublishedWithChangesIcon from "@mui/icons-material/PublishedWithChanges";

import api from "@/lib/api";
import { useSnackbar } from "@/components/SnackbarProvider";
import PageLoader from "@/components/PageLoader";

// A dedicated "browse, publish, download" screen for every Dispatch's Gate Pass - the
// document security checks before letting a vehicle leave with goods. Reuses the existing
// GET /dispatch list (pagination/search) - no new backend surface for listing, only the two
// new gate-pass-specific actions (publish/download) added to dispatchController.
interface GatePassRow {
  _id: string; dispatchNumber: string; dispatchDate: string;
  party: { _id: string; name: string };
  transport?: { vehicleNumber?: string; driverName?: string };
  gatePassNumber?: string; gatePassStatus: "draft" | "published";
}

export default function GatePassPage() {
  const { showMessage } = useSnackbar();
  const [rows, setRows] = useState<GatePassRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(10);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setSearch(searchInput), 300);
    return () => clearTimeout(t);
  }, [searchInput]);
  useEffect(() => { setPage(0); }, [search]);

  const [loading, setLoading] = useState(true);
  const load = async () => {
    setLoading(true);
    try {
      const res = await api.get("/dispatch", { params: { page: page + 1, limit: rowsPerPage, search: search || undefined } });
      setRows(res.data.dispatches);
      setTotal(res.data.pagination.total);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { load(); }, [page, rowsPerPage, search]);

  // Fetched as a blob (not a plain <a href>) because the API needs the Bearer token, which
  // only axios's interceptor attaches.
  const downloadGatePass = async (id: string) => {
    setBusyId(id);
    try {
      const res = await api.get(`/dispatch/${id}/gatepass`, { responseType: "blob" });
      const blobUrl = URL.createObjectURL(new Blob([res.data], { type: "application/pdf" }));
      window.open(blobUrl, "_blank");
    } finally {
      setBusyId(null);
    }
  };

  const publishGatePass = async (id: string) => {
    setBusyId(id);
    try {
      await api.put(`/dispatch/${id}/gatepass/publish`);
      showMessage("Gate pass published", "success");
      await load();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <>
      <Typography variant="h5" fontWeight={700} mb={1}>Gate Pass</Typography>
      <Typography variant="body2" color="text.secondary" mb={2}>
        Every dispatch can have its Gate Pass downloaded any time as a draft preview. Publish
        it once to assign a permanent gate pass number - after that it still always reflects
        the dispatch&apos;s current vehicle/driver details when reprinted.
      </Typography>

      <TextField
        fullWidth size="small" placeholder="Search by dispatch number or party name..." value={searchInput}
        onChange={(e) => setSearchInput(e.target.value)} sx={{ mb: 2, maxWidth: 400 }}
        InputProps={{ startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> }}
      />

      {loading && rows.length === 0 ? (
        <Paper><PageLoader label="Loading gate passes..." /></Paper>
      ) : (
      <TableContainer component={Paper}>
        <Table>
          <TableHead>
            <TableRow>
              <TableCell>Dispatch No</TableCell>
              <TableCell>Date</TableCell>
              <TableCell>Party</TableCell>
              <TableCell>Vehicle</TableCell>
              <TableCell>Driver</TableCell>
              <TableCell>Gate Pass</TableCell>
              <TableCell align="right">Action</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r._id} hover>
                <TableCell>{r.dispatchNumber}</TableCell>
                <TableCell>{new Date(r.dispatchDate).toLocaleDateString("en-IN")}</TableCell>
                <TableCell>{r.party?.name}</TableCell>
                <TableCell>{r.transport?.vehicleNumber || "-"}</TableCell>
                <TableCell>{r.transport?.driverName || "-"}</TableCell>
                <TableCell>
                  {r.gatePassStatus === "published"
                    ? <Chip size="small" color="success" label={r.gatePassNumber} />
                    : <Chip size="small" color="warning" label="Draft" />}
                </TableCell>
                <TableCell align="right">
                  <Box display="flex" gap={1} justifyContent="flex-end">
                    {r.gatePassStatus !== "published" && (
                      <Button size="small" variant="outlined" startIcon={<PublishedWithChangesIcon fontSize="small" />} disabled={busyId === r._id} onClick={() => publishGatePass(r._id)}>
                        Publish
                      </Button>
                    )}
                    <Tooltip title="Download Gate Pass PDF">
                      <IconButton size="small" color="success" disabled={busyId === r._id} onClick={() => downloadGatePass(r._id)}>
                        <DownloadOutlinedIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                  </Box>
                </TableCell>
              </TableRow>
            ))}
            {rows.length === 0 && <TableRow><TableCell colSpan={7} align="center">No dispatches found</TableCell></TableRow>}
          </TableBody>
        </Table>
        <TablePagination
          component="div" count={total} page={page} onPageChange={(_, p) => setPage(p)}
          rowsPerPage={rowsPerPage} onRowsPerPageChange={(e) => { setRowsPerPage(Number(e.target.value)); setPage(0); }}
          rowsPerPageOptions={[10, 25, 50]}
        />
      </TableContainer>
      )}
    </>
  );
}
