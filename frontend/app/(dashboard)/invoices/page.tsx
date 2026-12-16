"use client";

import { useEffect, useState } from "react";
import {
  Typography, Box, TextField, Table, TableHead, TableRow, TableCell, TableBody,
  Paper, TableContainer, Chip, IconButton, Tooltip, TablePagination, InputAdornment,
} from "@mui/material";
import SearchIcon from "@mui/icons-material/Search";
import DownloadOutlinedIcon from "@mui/icons-material/DownloadOutlined";

import api from "@/lib/api";
import PageLoader from "@/components/PageLoader";

// A dedicated, read-only "browse and download" screen for every Sales Bill's invoice PDF -
// separate from the Sales page's full create/view/receive-payment workflow, for anyone who
// just wants to quickly find and print/download an invoice without opening that heavier
// screen. Reuses the exact same GET /sales list (pagination/search) and GET /sales/:id/invoice
// download endpoints the Sales page already uses - no new backend surface for listing.
interface InvoiceRow {
  _id: string; billNumber: string; billType: string; date: string;
  party: { _id: string; name: string }; totalAmount: number; status: string;
}

const statusColor: Record<string, "default" | "success" | "warning" | "error"> = {
  confirmed: "success", modified: "warning", cancelled: "error", sale_order: "default",
};

export default function InvoicesPage() {
  const [rows, setRows] = useState<InvoiceRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0); // MUI TablePagination is 0-indexed
  const [rowsPerPage, setRowsPerPage] = useState(10);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setSearch(searchInput), 300);
    return () => clearTimeout(t);
  }, [searchInput]);
  useEffect(() => { setPage(0); }, [search]);

  const [loading, setLoading] = useState(true);
  const load = async () => {
    setLoading(true);
    try {
      const res = await api.get("/sales", { params: { page: page + 1, limit: rowsPerPage, search: search || undefined } });
      setRows(res.data.bills);
      setTotal(res.data.pagination.total);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { load(); }, [page, rowsPerPage, search]);

  // Fetched as a blob (not a plain <a href>) because the API needs the Bearer token, which
  // only axios's interceptor attaches. Read-only: generates the PDF on the fly from the
  // already-saved bill, never creates/modifies one.
  const downloadInvoice = async (billId: string) => {
    setDownloadingId(billId);
    try {
      const res = await api.get(`/sales/${billId}/invoice`, { responseType: "blob" });
      const blobUrl = URL.createObjectURL(new Blob([res.data], { type: "application/pdf" }));
      window.open(blobUrl, "_blank");
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <>
      <Typography variant="h5" fontWeight={700} mb={1}>Invoices</Typography>
      <Typography variant="body2" color="text.secondary" mb={2}>
        Find any Sales Bill and download/print its invoice PDF directly - bank details on the
        invoice always come from Company Settings, the same for every invoice.
      </Typography>

      <TextField
        fullWidth size="small" placeholder="Search by invoice number or party name..." value={searchInput}
        onChange={(e) => setSearchInput(e.target.value)} sx={{ mb: 2, maxWidth: 400 }}
        InputProps={{ startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> }}
      />

      {loading && rows.length === 0 ? (
        <Paper><PageLoader label="Loading invoices..." /></Paper>
      ) : (
      <TableContainer component={Paper}>
        <Table>
          <TableHead>
            <TableRow>
              <TableCell>Invoice No</TableCell>
              <TableCell>Date</TableCell>
              <TableCell>Party</TableCell>
              <TableCell>Type</TableCell>
              <TableCell align="right">Amount</TableCell>
              <TableCell>Status</TableCell>
              <TableCell align="right">Action</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r._id} hover>
                <TableCell>{r.billNumber}</TableCell>
                <TableCell>{new Date(r.date).toLocaleDateString("en-IN")}</TableCell>
                <TableCell>{r.party?.name}</TableCell>
                <TableCell><Chip size="small" label={r.billType.replace("_", " ")} /></TableCell>
                <TableCell align="right">₹{r.totalAmount.toLocaleString("en-IN")}</TableCell>
                <TableCell><Chip size="small" color={statusColor[r.status] || "default"} label={r.status.replace("_", " ")} /></TableCell>
                <TableCell align="right">
                  <Tooltip title="Download Invoice PDF">
                    <IconButton size="small" color="success" disabled={downloadingId === r._id} onClick={() => downloadInvoice(r._id)}>
                      <DownloadOutlinedIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                </TableCell>
              </TableRow>
            ))}
            {rows.length === 0 && <TableRow><TableCell colSpan={7} align="center">No invoices found</TableCell></TableRow>}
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
