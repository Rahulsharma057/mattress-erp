"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Typography, Box, Grid, TextField, MenuItem, Button, Table, TableHead,
  TableRow, TableCell, TableBody, Paper, TableContainer, Chip, IconButton, Tooltip,
  Dialog, DialogTitle, DialogContent, DialogActions, TablePagination, InputAdornment,
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import SearchIcon from "@mui/icons-material/Search";
import CloseIcon from "@mui/icons-material/Close";
import api from "@/lib/api";
import { useSnackbar } from "@/components/SnackbarProvider";
import ConfirmDialog from "@/components/ConfirmDialog";
import PageLoader from "@/components/PageLoader";

// Records goods physically arriving and being verified, BEFORE the supplier's Purchase Bill
// (pricing/GST/payable) exists - see backend models/GoodsReceiptNote.js for the full
// rationale. Stock increases the moment a GRN is created here; billing happens later, either
// from the Purchase page's "From GRN" mode (see that page) or never at all for small
// purchases that skip this screen entirely (Direct mode there, unchanged).
interface Ledger { _id: string; name: string; }
interface Item { _id: string; name: string; unit: string; }
interface ItemVariant { _id: string; sizeLabel: string; isUnspecified: boolean; availableQty: number; }
interface Line {
  item: string; quantity: string; unit: string;
  variant: string; length: string; width: string; thickness: string; density: string;
}
interface GRNRow {
  _id: string; grnNumber: string; date: string; supplier: { _id: string; name: string };
  items: { item: { name: string; unit?: string }; variant?: { sizeLabel: string }; quantity: number }[];
  billingStatus: "unbilled" | "partially_billed" | "fully_billed";
  challanNumber?: string; vehicleNumber?: string;
}

const NEW_SPEC = "__new__";
const emptyLine: Line = { item: "", quantity: "1", unit: "", variant: "", length: "", width: "", thickness: "", density: "" };

const statusColor: Record<string, "warning" | "info" | "success"> = {
  unbilled: "warning", partially_billed: "info", fully_billed: "success",
};
const statusLabel: Record<string, string> = {
  unbilled: "Unbilled", partially_billed: "Partially Billed", fully_billed: "Fully Billed",
};

export default function GRNPage() {
  const router = useRouter();
  const { showMessage } = useSnackbar();
  const [suppliers, setSuppliers] = useState<Ledger[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [itemVariants, setItemVariants] = useState<Record<string, ItemVariant[]>>({});
  const [rows, setRows] = useState<GRNRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(10);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");

  const [createOpen, setCreateOpen] = useState(false);
  const [supplier, setSupplier] = useState("");
  const [challanNumber, setChallanNumber] = useState("");
  const [vehicleNumber, setVehicleNumber] = useState("");
  const [remarks, setRemarks] = useState("");
  const [lines, setLines] = useState<Line[]>([{ ...emptyLine }]);
  const [saving, setSaving] = useState(false);
  const [cancelTarget, setCancelTarget] = useState<GRNRow | null>(null);
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setSearch(searchInput), 300);
    return () => clearTimeout(t);
  }, [searchInput]);
  useEffect(() => { setPage(0); }, [search]);

  const [loading, setLoading] = useState(true);
  const load = async () => {
    setLoading(true);
    try {
      const [supplierRes, itemRes, grnRes] = await Promise.allSettled([
        api.get("/masters/ledgers", { params: { entityType: "supplier" } }),
        api.get("/masters/items"),
        api.get("/grn", { params: { page: page + 1, limit: rowsPerPage, search: search || undefined } }),
      ]);
      if (supplierRes.status === "fulfilled") setSuppliers(supplierRes.value.data);
      if (itemRes.status === "fulfilled") setItems(itemRes.value.data);
      if (grnRes.status === "fulfilled") {
        setRows(grnRes.value.data.grns);
        setTotal(grnRes.value.data.pagination.total);
      }
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { load(); }, [page, rowsPerPage, search]);

  const loadVariantsFor = async (itemId: string) => {
    if (!itemId || itemVariants[itemId]) return;
    const res = await api.get(`/masters/items/${itemId}/variants`);
    setItemVariants((prev) => ({ ...prev, [itemId]: res.data }));
  };

  const updateLine = (idx: number, patch: Partial<Line>) => setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, ...patch } : l)));
  const handleItemSelect = (idx: number, itemId: string) => {
    const selected = items.find((it) => it._id === itemId);
    updateLine(idx, { item: itemId, variant: "", unit: selected?.unit || "", length: "", width: "", thickness: "", density: "" });
    loadVariantsFor(itemId);
  };
  const addLine = () => setLines((prev) => [...prev, { ...emptyLine }]);
  const removeLine = (idx: number) => setLines((prev) => prev.filter((_, i) => i !== idx));

  const closeCreateDialog = () => {
    setCreateOpen(false);
    setSupplier(""); setChallanNumber(""); setVehicleNumber(""); setRemarks("");
    setLines([{ ...emptyLine }]);
  };

  const canSave = supplier && lines.every((l) => l.item && l.variant && Number(l.quantity) > 0);

  const handleSave = async () => {
    setSaving(true);
    try {
      await api.post("/grn", {
        supplier, challanNumber: challanNumber || undefined, vehicleNumber: vehicleNumber || undefined, remarks: remarks || undefined,
        items: lines.map((l) => ({
          item: l.item, quantity: Number(l.quantity), unit: l.unit || undefined,
          variant: l.variant !== NEW_SPEC ? l.variant : undefined,
          length: l.variant === NEW_SPEC ? (l.length || undefined) : undefined,
          width: l.variant === NEW_SPEC ? (l.width || undefined) : undefined,
          thickness: l.variant === NEW_SPEC ? (l.thickness || undefined) : undefined,
          density: l.variant === NEW_SPEC ? (l.density || undefined) : undefined,
        })),
      });
      showMessage("GRN recorded - stock updated", "success");
      closeCreateDialog();
      await load();
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = async () => {
    if (!cancelTarget) return;
    setCancelling(true);
    try {
      await api.put(`/grn/${cancelTarget._id}/cancel`);
      showMessage("GRN cancelled - stock reversed", "success");
      setCancelTarget(null);
      await load();
    } finally {
      setCancelling(false);
    }
  };

  return (
    <>
      <Box display="flex" alignItems="center" justifyContent="space-between" mb={1}>
        <Typography variant="h5" fontWeight={700}>Goods Receipt Note (GRN)</Typography>
        <Button variant="contained" color="success" startIcon={<AddIcon />} onClick={() => setCreateOpen(true)}>New GRN</Button>
      </Box>
      <Typography variant="body2" color="text.secondary" mb={2}>
        Record goods as they physically arrive and are verified - stock updates immediately.
        Bill it later from the Purchase page (&quot;From GRN&quot; mode) once pricing/GST is confirmed,
        or leave it unbilled if this receipt turns out to need no bill at all.
      </Typography>

      <TextField
        fullWidth size="small" placeholder="Search by GRN number or supplier name..." value={searchInput}
        onChange={(e) => setSearchInput(e.target.value)} sx={{ mb: 2, maxWidth: 400 }}
        InputProps={{ startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> }}
      />

      {loading && rows.length === 0 ? (
        <Paper><PageLoader label="Loading GRNs..." /></Paper>
      ) : (
      <TableContainer component={Paper}>
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>GRN No</TableCell>
              <TableCell>Date</TableCell>
              <TableCell>Supplier</TableCell>
              <TableCell>Items</TableCell>
              <TableCell>Vehicle / Challan</TableCell>
              <TableCell>Billing Status</TableCell>
              <TableCell align="right">Next Step</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r._id} hover>
                <TableCell>{r.grnNumber}</TableCell>
                <TableCell>{new Date(r.date).toLocaleDateString("en-IN")}</TableCell>
                <TableCell>{r.supplier?.name}</TableCell>
                <TableCell>
                  {r.items.map((l, i) => (
                    <Typography key={i} variant="caption" display="block">
                      {l.item?.name} {l.variant?.sizeLabel ? `(${l.variant.sizeLabel})` : ""} x{l.quantity}
                    </Typography>
                  ))}
                </TableCell>
                <TableCell>{[r.vehicleNumber, r.challanNumber].filter(Boolean).join(" / ") || "-"}</TableCell>
                <TableCell><Chip size="small" color={statusColor[r.billingStatus]} label={statusLabel[r.billingStatus]} /></TableCell>
                <TableCell align="right">
                  {/* The real next step for THIS GRN, not a generic action icon - unbilled/
                      partially billed receipts still owe a Purchase Bill, so that's the one
                      button shown; a fully billed GRN needs nothing further. */}
                  <Box display="flex" gap={0.5} justifyContent="flex-end" alignItems="center">
                    {r.billingStatus === "fully_billed" ? (
                      <Typography variant="caption" color="text.secondary">Fully billed</Typography>
                    ) : (
                      <Button size="small" variant="outlined" color="success" onClick={() => router.push(`/purchase?grn=${r._id}`)}>
                        {r.billingStatus === "partially_billed" ? "Continue Billing" : "Bill via Purchase"}
                      </Button>
                    )}
                    {r.billingStatus === "unbilled" && (
                      <Tooltip title="Cancel GRN (reverses stock)">
                        <IconButton size="small" color="error" onClick={() => setCancelTarget(r)}>
                          <DeleteOutlineIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                    )}
                  </Box>
                </TableCell>
              </TableRow>
            ))}
            {rows.length === 0 && <TableRow><TableCell colSpan={7} align="center">No GRNs recorded yet</TableCell></TableRow>}
          </TableBody>
        </Table>
        <TablePagination
          component="div" count={total} page={page} onPageChange={(_, p) => setPage(p)}
          rowsPerPage={rowsPerPage} onRowsPerPageChange={(e) => { setRowsPerPage(Number(e.target.value)); setPage(0); }}
          rowsPerPageOptions={[10, 25, 50]}
        />
      </TableContainer>
      )}

      {/* ---------- New GRN dialog ---------- */}
      <Dialog open={createOpen} onClose={closeCreateDialog} maxWidth="md" fullWidth>
        <DialogTitle sx={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          New Goods Receipt Note
          <IconButton size="small" onClick={closeCreateDialog}><CloseIcon fontSize="small" /></IconButton>
        </DialogTitle>
        <DialogContent dividers>
          <Grid container spacing={1.5} mb={2}>
            <Grid item xs={12} sm={4}>
              <TextField select fullWidth size="small" label="Supplier" value={supplier} onChange={(e) => setSupplier(e.target.value)}>
                {suppliers.map((s) => <MenuItem key={s._id} value={s._id}>{s.name}</MenuItem>)}
              </TextField>
            </Grid>
            <Grid item xs={12} sm={4}>
              <TextField fullWidth size="small" label="Vehicle Number" value={vehicleNumber} onChange={(e) => setVehicleNumber(e.target.value)} />
            </Grid>
            <Grid item xs={12} sm={4}>
              <TextField fullWidth size="small" label="Challan/Invoice No." value={challanNumber} onChange={(e) => setChallanNumber(e.target.value)} />
            </Grid>
            <Grid item xs={12}>
              <TextField fullWidth size="small" label="Remarks" value={remarks} onChange={(e) => setRemarks(e.target.value)} />
            </Grid>
          </Grid>

          <Box display="flex" alignItems="center" justifyContent="space-between" mb={1}>
            <Typography variant="subtitle2" fontWeight={700}>Items Received ({lines.length})</Typography>
            <Button size="small" startIcon={<AddIcon />} onClick={addLine}>Add Line</Button>
          </Box>
          {lines.map((line, idx) => {
            const variantOptions = itemVariants[line.item] || [];
            return (
              <Grid container spacing={1} key={idx} alignItems="center" mb={1}>
                <Grid item xs={12} sm={4}>
                  <TextField select fullWidth size="small" label="Item" value={line.item} onChange={(e) => handleItemSelect(idx, e.target.value)}>
                    {items.map((it) => <MenuItem key={it._id} value={it._id}>{it.name} ({it.unit})</MenuItem>)}
                  </TextField>
                </Grid>
                <Grid item xs={12} sm={4}>
                  <TextField select fullWidth size="small" label="Specification" value={line.variant} disabled={!line.item}
                    onChange={(e) => updateLine(idx, { variant: e.target.value })}>
                    {variantOptions.map((v) => <MenuItem key={v._id} value={v._id}>{v.sizeLabel} (Stock: {v.availableQty})</MenuItem>)}
                    <MenuItem value={NEW_SPEC}>+ New / Unknown Specification</MenuItem>
                  </TextField>
                </Grid>
                <Grid item xs={8} sm={3}>
                  <TextField fullWidth size="small" type="number" label="Quantity" value={line.quantity}
                    onChange={(e) => updateLine(idx, { quantity: e.target.value })} />
                </Grid>
                <Grid item xs={4} sm={1}>
                  <IconButton size="small" disabled={lines.length === 1} onClick={() => removeLine(idx)}><DeleteOutlineIcon fontSize="small" /></IconButton>
                </Grid>
                {line.variant === NEW_SPEC && (
                  <Grid item xs={12} container spacing={1} pl={1}>
                    <Grid item xs={3}><TextField fullWidth size="small" label="Length" value={line.length} onChange={(e) => updateLine(idx, { length: e.target.value })} /></Grid>
                    <Grid item xs={3}><TextField fullWidth size="small" label="Width" value={line.width} onChange={(e) => updateLine(idx, { width: e.target.value })} /></Grid>
                    <Grid item xs={3}><TextField fullWidth size="small" label="Thickness" value={line.thickness} onChange={(e) => updateLine(idx, { thickness: e.target.value })} /></Grid>
                    <Grid item xs={3}><TextField fullWidth size="small" label="Density" value={line.density} onChange={(e) => updateLine(idx, { density: e.target.value })} /></Grid>
                  </Grid>
                )}
              </Grid>
            );
          })}
        </DialogContent>
        <DialogActions>
          <Button onClick={closeCreateDialog} color="inherit">Cancel</Button>
          <Button variant="contained" color="success" disabled={saving || !canSave} onClick={handleSave}>
            {saving ? "Saving..." : "Record Receipt"}
          </Button>
        </DialogActions>
      </Dialog>

      <ConfirmDialog
        open={!!cancelTarget}
        title="Cancel this GRN?"
        message={`This reverses the stock added by ${cancelTarget?.grnNumber}. Only possible because nothing has been billed against it yet.`}
        confirmLabel="Cancel GRN"
        loading={cancelling}
        onConfirm={handleCancel}
        onCancel={() => setCancelTarget(null)}
      />
    </>
  );
}
