"use client";

import { useEffect, useState } from "react";
import {
  Typography, Button, Dialog, DialogContent, DialogActions,
  TextField, MenuItem, Table, TableHead, TableRow, TableCell, TableBody,
  Paper, TableContainer, Box, Chip, IconButton, Tooltip, FormControlLabel, Switch, Grid,
} from "@mui/material";
import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import AddIcon from "@mui/icons-material/Add";
import CloseIcon from "@mui/icons-material/Close";
import api from "@/lib/api";
import ConfirmDialog from "@/components/ConfirmDialog";
import PageLoader from "@/components/PageLoader";
import { useSnackbar } from "@/components/SnackbarProvider";

interface Hsn { _id: string; code: string; sgst: number; cgst: number; igst: number; }
interface RawMaterial {
  _id: string; productCode?: string; name: string; unit: string; hsn: Hsn;
  purchaseRate?: number; stockQty: number; reorderLevel: number; decimalAllowed: boolean; isActive: boolean;
}

// Same green theme tokens as the general Item Master, so this reads as the same app, not a
// bolted-on screen.
const T = {
  green: "#2e7d32", greenDark: "#1b5e20", greenHover: "#14451a", greenLight: "#e8f5e9",
  ink: "#14281b", border: "#e3ebe4", rowBorder: "#edf1ed", red: "#d32f2f", redLight: "#ffebee",
  shadow: "0 1px 3px rgba(20,40,27,0.06)",
};
const cardSx = { borderRadius: 3, borderColor: T.border, boxShadow: T.shadow, bgcolor: "#fff", overflow: "hidden" } as const;
const tableSx = {
  "& .MuiTableCell-root": { py: 0.5, px: 1.5, borderColor: T.rowBorder },
  "& .MuiTableCell-head": {
    bgcolor: T.greenDark, color: "#fff", fontWeight: 700, fontSize: 12,
    textTransform: "uppercase", letterSpacing: 0.6, whiteSpace: "nowrap", py: 1,
  },
  "& .MuiTableCell-body": { verticalAlign: "middle", fontSize: 13.5 },
} as const;
const pillSx = { height: 22, fontSize: 12, fontWeight: 600 } as const;
const iconBtnSx = { width: 28, height: 28 } as const;

const emptyForm = { name: "", unit: "KG", hsn: "", purchaseRate: "", reorderLevel: 0, decimalAllowed: true, isActive: true };

function DialogHeader({ title, subtitle, onClose }: { title: string; subtitle?: string; onClose: () => void }) {
  return (
    <Box sx={{ bgcolor: T.green, color: "#fff", py: 1.25, px: 2.5, position: "relative" }}>
      <Typography fontSize={17} fontWeight={700} lineHeight={1.3}>{title}</Typography>
      {subtitle && <Typography variant="caption" sx={{ color: "rgba(255,255,255,0.85)" }} display="block">{subtitle}</Typography>}
      <IconButton size="small" aria-label="close" onClick={onClose} sx={{ color: "#fff", position: "absolute", right: 12, top: 10 }}>
        <CloseIcon fontSize="small" />
      </IconButton>
    </Box>
  );
}

// Dedicated, filtered lens onto the SAME Item collection as the general Item/Product Master -
// scoped to category=raw_material so configuring "what raw materials do we track" is a focused
// screen instead of hunting through mattresses/pillows/cushions mixed in with them. A raw
// material created here still shows up in the general Item master too (same underlying Item
// document, same Item CRUD endpoints) - this is a view, not a parallel data model.
export default function RawMaterialsPage() {
  const { showMessage } = useSnackbar();
  const [items, setItems] = useState<RawMaterial[]>([]);
  const [hsnList, setHsnList] = useState<Hsn[]>([]);
  const [loading, setLoading] = useState(true);

  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<RawMaterial | null>(null);
  const [deleting, setDeleting] = useState(false);

  const load = async () => {
    const [itemsRes, hsnRes] = await Promise.allSettled([
      api.get("/masters/items", { params: { category: "raw_material" } }),
      api.get("/masters/hsn"),
    ]);
    if (itemsRes.status === "fulfilled") setItems(itemsRes.value.data);
    if (hsnRes.status === "fulfilled") setHsnList(hsnRes.value.data);
  };

  useEffect(() => { load().finally(() => setLoading(false)); }, []);

  const openCreate = () => { setEditingId(null); setForm(emptyForm); setOpen(true); };
  const openEdit = (it: RawMaterial) => {
    setEditingId(it._id);
    setForm({
      name: it.name, unit: it.unit, hsn: it.hsn?._id || "",
      purchaseRate: String(it.purchaseRate || ""), reorderLevel: it.reorderLevel,
      decimalAllowed: it.decimalAllowed, isActive: it.isActive,
    });
    setOpen(true);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const payload = {
        ...form,
        category: "raw_material", // locked - this screen's whole point is not asking for it
        purchaseRate: Number(form.purchaseRate || 0),
      };
      if (editingId) {
        await api.put(`/masters/items/${editingId}`, payload);
        showMessage("Raw material updated", "success");
      } else {
        await api.post("/masters/items", payload);
        showMessage("Raw material created", "success");
      }
      setOpen(false);
      await load();
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/masters/items/${deleteTarget._id}`);
      showMessage("Raw material deleted", "success");
      setDeleteTarget(null);
      await load();
    } finally {
      setDeleting(false);
    }
  };

  return (
    <>
      <Box display="flex" justifyContent="space-between" alignItems="center" mb={0.5} gap={2} flexWrap="wrap">
        <Box>
          <Typography variant="h6" fontWeight={800} sx={{ color: T.ink }}>Raw Materials</Typography>
          <Typography variant="caption" color="text.secondary">
            Configuration list of raw materials - same Item master, filtered to just these. Used to build a Bill of Material under Production.
          </Typography>
        </Box>
        <Button variant="contained" disableElevation startIcon={<AddIcon />} onClick={openCreate}
          sx={{ bgcolor: T.greenDark, "&:hover": { bgcolor: T.greenHover }, fontWeight: 700, px: 2, height: 36, borderRadius: 1.5 }}>
          New Raw Material
        </Button>
      </Box>

      {loading && items.length === 0 ? (
        <PageLoader label="Loading raw materials..." />
      ) : (
      <Paper variant="outlined" sx={{ ...cardSx, mt: 1.5 }}>
        <TableContainer sx={{ overflowX: "auto" }}>
          <Table size="small" sx={{ ...tableSx, minWidth: 760 }}>
            <TableHead>
              <TableRow>
                <TableCell>Code</TableCell><TableCell>Name</TableCell><TableCell>Unit</TableCell>
                <TableCell>HSN</TableCell><TableCell align="right">Purchase Rate</TableCell>
                <TableCell align="right">Stock</TableCell><TableCell>Status</TableCell><TableCell align="right">Actions</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {items.map((it) => (
                <TableRow key={it._id} hover sx={{ height: 42 }}>
                  <TableCell><Typography variant="caption" color="text.secondary" noWrap>{it.productCode}</Typography></TableCell>
                  <TableCell><Typography variant="body2" fontWeight={600} noWrap>{it.name}</Typography></TableCell>
                  <TableCell>{it.unit}</TableCell>
                  <TableCell>{it.hsn?.code}</TableCell>
                  <TableCell align="right">{it.purchaseRate ? `₹${it.purchaseRate.toLocaleString("en-IN")}` : "-"}</TableCell>
                  <TableCell align="right">{it.stockQty}</TableCell>
                  <TableCell>
                    {it.stockQty <= it.reorderLevel
                      ? <Chip size="small" label="Low Stock" sx={{ ...pillSx, bgcolor: T.redLight, color: T.red }} />
                      : <Chip size="small" label="OK" sx={{ ...pillSx, bgcolor: T.greenLight, color: T.green }} />}
                  </TableCell>
                  <TableCell align="right" sx={{ whiteSpace: "nowrap" }}>
                    <Tooltip title="Edit"><IconButton size="small" sx={iconBtnSx} onClick={() => openEdit(it)}><EditOutlinedIcon sx={{ fontSize: 18 }} /></IconButton></Tooltip>
                    <Tooltip title="Delete"><IconButton size="small" sx={{ ...iconBtnSx, color: T.red }} onClick={() => setDeleteTarget(it)}><DeleteOutlineIcon sx={{ fontSize: 18 }} /></IconButton></Tooltip>
                  </TableCell>
                </TableRow>
              ))}
              {items.length === 0 && (
                <TableRow><TableCell colSpan={8} align="center" sx={{ py: 4, color: "text.secondary" }}>No raw materials yet - 'New Raw Material' se pehla banao</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </TableContainer>
      </Paper>
      )}

      <Dialog open={open} onClose={() => setOpen(false)} fullWidth maxWidth="xs">
        <DialogHeader
          title={editingId ? "Edit Raw Material" : "New Raw Material"}
          subtitle={editingId ? "Updates the underlying Item record" : "Product Code auto-generated, category locked to Raw Material"}
          onClose={() => setOpen(false)}
        />
        <DialogContent sx={{ pt: 2.5, pb: 1.5 }}>
          <Grid container spacing={1.5}>
            <Grid item xs={12}><TextField fullWidth size="small" label="Name *" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Grid>
            <Grid item xs={6}><TextField fullWidth size="small" label="Unit *" value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} /></Grid>
            <Grid item xs={6}>
              <TextField select fullWidth size="small" label="HSN / SAC *" value={form.hsn} onChange={(e) => setForm({ ...form, hsn: e.target.value })}>
                {hsnList.map((h) => <MenuItem key={h._id} value={h._id}>{h.code} (GST {h.igst}%)</MenuItem>)}
              </TextField>
            </Grid>
            <Grid item xs={6}><TextField fullWidth size="small" type="number" label="Purchase Rate" value={form.purchaseRate} onChange={(e) => setForm({ ...form, purchaseRate: e.target.value })} /></Grid>
            <Grid item xs={6}><TextField fullWidth size="small" type="number" label="Reorder Level" value={form.reorderLevel} onChange={(e) => setForm({ ...form, reorderLevel: Number(e.target.value) })} /></Grid>
            <Grid item xs={12}>
              <FormControlLabel control={<Switch size="small" color="success" checked={form.decimalAllowed} onChange={(e) => setForm({ ...form, decimalAllowed: e.target.checked })} />} label="Decimal Qty allowed (e.g. 1.5 KG)" />
            </Grid>
            <Grid item xs={12}>
              <FormControlLabel control={<Switch size="small" color="success" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} />} label={form.isActive ? "Active" : "Inactive"} />
            </Grid>
          </Grid>
        </DialogContent>
        <DialogActions sx={{ px: 2, py: 1 }}>
          <Button size="small" color="inherit" onClick={() => setOpen(false)}>Cancel</Button>
          <Button size="small" variant="contained" color="success" disableElevation disabled={saving || !form.name || !form.hsn || !form.unit} onClick={handleSave}>
            {saving ? "Saving..." : editingId ? "Update" : "Save Raw Material"}
          </Button>
        </DialogActions>
      </Dialog>

      <ConfirmDialog
        open={!!deleteTarget}
        title="Delete Raw Material?"
        message={`This will permanently delete "${deleteTarget?.name}". This cannot be undone. Blocked if it's referenced by any Purchase, Stock Transaction, or Bill of Material.`}
        loading={deleting}
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </>
  );
}
