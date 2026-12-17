"use client";

import { useEffect, useState } from "react";
import {
  Typography, Button, Dialog, DialogContent, DialogActions,
  TextField, MenuItem, Table, TableHead, TableRow, TableCell, TableBody,
  Paper, TableContainer, Box, IconButton, Tooltip, Grid, Divider,
} from "@mui/material";
import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import DeleteIcon from "@mui/icons-material/Delete";
import AddIcon from "@mui/icons-material/Add";
import CloseIcon from "@mui/icons-material/Close";
import ContentCopyOutlinedIcon from "@mui/icons-material/ContentCopyOutlined";
import api from "@/lib/api";
import ConfirmDialog from "@/components/ConfirmDialog";
import PageLoader from "@/components/PageLoader";
import { useSnackbar } from "@/components/SnackbarProvider";

interface Item { _id: string; name: string; unit: string; category: string; }
interface BomComponent { item: Item; quantityRequired: number; }
interface Bom { _id: string; finishedItem: Item; components: BomComponent[]; }

const T = {
  green: "#2e7d32", greenDark: "#1b5e20", greenHover: "#14451a", greenLight: "#e8f5e9",
  ink: "#14281b", border: "#e3ebe4", rowBorder: "#edf1ed",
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
const iconBtnSx = { width: 28, height: 28 } as const;

type ComponentRow = { item: string; quantityRequired: string };
const emptyRow: ComponentRow = { item: "", quantityRequired: "" };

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

// Bill of Material: which raw materials, and how much of each, go into one unit of a
// finished item. This is a real UI for an already-working backend (bomController.js) that
// Work Order production has always relied on to compute raw-material consumption - it just
// had no screen to create/edit from until now (BOMs could previously only exist if someone
// inserted them straight into the database).
export default function BillOfMaterialsPage() {
  const { showMessage } = useSnackbar();
  const [boms, setBoms] = useState<Bom[]>([]);
  const [allItems, setAllItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);

  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [finishedItem, setFinishedItem] = useState("");
  const [rows, setRows] = useState<ComponentRow[]>([{ ...emptyRow }]);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Bom | null>(null);
  const [deleting, setDeleting] = useState(false);

  const load = async () => {
    const [bomRes, itemRes] = await Promise.allSettled([
      api.get("/production/bom"),
      api.get("/masters/items"),
    ]);
    if (bomRes.status === "fulfilled") setBoms(bomRes.value.data);
    if (itemRes.status === "fulfilled") setAllItems(itemRes.value.data);
  };

  useEffect(() => { load().finally(() => setLoading(false)); }, []);

  // Same Item collection as everywhere else, split purely by category - a BOM's "finished
  // item" dropdown only shows manufactured products, its component rows only show raw
  // materials. No new master data, just two filtered views of /masters/items.
  const finishedItemOptions = allItems.filter((it) => it.category !== "raw_material");
  const rawMaterialOptions = allItems.filter((it) => it.category === "raw_material");
  const itemById = (id: string) => allItems.find((it) => it._id === id);

  const openCreate = () => {
    setEditingId(null);
    setFinishedItem("");
    setRows([{ ...emptyRow }]);
    setOpen(true);
  };
  const openEdit = (bom: Bom) => {
    setEditingId(bom._id);
    setFinishedItem(bom.finishedItem._id);
    setRows(bom.components.map((c) => ({ item: c.item._id, quantityRequired: String(c.quantityRequired) })));
    setOpen(true);
  };
  // Shortcut for "same mix of raw materials, different finished item (or just different
  // quantities)" - copies an existing BOM's component rows into a fresh, unsaved BOM so the
  // user only has to pick the target item and tweak numbers, instead of typing every
  // component from scratch. Never touches the source BOM; editingId stays null so Save always
  // creates a new document.
  const openDuplicate = (bom: Bom) => {
    setEditingId(null);
    setFinishedItem("");
    setRows(bom.components.map((c) => ({ item: c.item._id, quantityRequired: String(c.quantityRequired) })));
    setOpen(true);
    showMessage(`Components copied from "${bom.finishedItem?.name}"'s BOM - pick the target item and adjust quantities`, "info");
  };

  const addRow = () => setRows((prev) => [...prev, { ...emptyRow }]);
  const removeRow = (idx: number) => setRows((prev) => prev.filter((_, i) => i !== idx));
  const updateRow = (idx: number, patch: Partial<ComponentRow>) =>
    setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));

  const canSave = finishedItem && rows.length > 0 && rows.every((r) => r.item && Number(r.quantityRequired) > 0);

  const handleSave = async () => {
    setSaving(true);
    try {
      const payload = {
        finishedItem,
        components: rows.map((r) => ({ item: r.item, quantityRequired: Number(r.quantityRequired) })),
      };
      if (editingId) {
        await api.put(`/production/bom/${editingId}`, payload);
        showMessage("Bill of Material updated", "success");
      } else {
        await api.post("/production/bom", payload);
        showMessage("Bill of Material created", "success");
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
      await api.delete(`/production/bom/${deleteTarget._id}`);
      showMessage("Bill of Material deleted", "success");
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
          <Typography variant="h6" fontWeight={800} sx={{ color: T.ink }}>Bill of Materials</Typography>
          <Typography variant="caption" color="text.secondary">
            For each finished item, how much of which raw material it takes to make one. Work Order creation reads this to show what a production run will consume.
          </Typography>
        </Box>
        <Button variant="contained" disableElevation startIcon={<AddIcon />} onClick={openCreate}
          sx={{ bgcolor: T.greenDark, "&:hover": { bgcolor: T.greenHover }, fontWeight: 700, px: 2, height: 36, borderRadius: 1.5 }}>
          New BOM
        </Button>
      </Box>

      {loading && boms.length === 0 ? (
        <PageLoader label="Loading bills of material..." />
      ) : (
      <Paper variant="outlined" sx={{ ...cardSx, mt: 1.5 }}>
        <TableContainer sx={{ overflowX: "auto" }}>
          <Table size="small" sx={{ ...tableSx, minWidth: 700 }}>
            <TableHead>
              <TableRow>
                <TableCell>Finished Item</TableCell>
                <TableCell>Raw Materials Required (per unit)</TableCell>
                <TableCell align="right">Actions</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {boms.map((bom) => (
                <TableRow key={bom._id} hover sx={{ height: 42 }}>
                  <TableCell><Typography variant="body2" fontWeight={600} noWrap>{bom.finishedItem?.name || "-"}</Typography></TableCell>
                  <TableCell>
                    <Typography variant="body2" color="text.secondary">
                      {bom.components.map((c) => `${c.item?.name || "?"} ×${c.quantityRequired}${c.item?.unit ? ` ${c.item.unit}` : ""}`).join(", ")}
                    </Typography>
                  </TableCell>
                  <TableCell align="right" sx={{ whiteSpace: "nowrap" }}>
                    <Tooltip title="Edit"><IconButton size="small" sx={iconBtnSx} onClick={() => openEdit(bom)}><EditOutlinedIcon sx={{ fontSize: 18 }} /></IconButton></Tooltip>
                    <Tooltip title="Duplicate as a new BOM"><IconButton size="small" sx={iconBtnSx} onClick={() => openDuplicate(bom)}><ContentCopyOutlinedIcon sx={{ fontSize: 16 }} /></IconButton></Tooltip>
                    <Tooltip title="Delete"><IconButton size="small" sx={{ ...iconBtnSx, color: "error.main" }} onClick={() => setDeleteTarget(bom)}><DeleteOutlineIcon sx={{ fontSize: 18 }} /></IconButton></Tooltip>
                  </TableCell>
                </TableRow>
              ))}
              {boms.length === 0 && (
                <TableRow><TableCell colSpan={3} align="center" sx={{ py: 4, color: "text.secondary" }}>Koi BOM nahi bana abhi tak - 'New BOM' se pehla banao</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </TableContainer>
      </Paper>
      )}

      <Dialog open={open} onClose={() => setOpen(false)} fullWidth maxWidth="sm">
        <DialogHeader
          title={editingId ? "Edit Bill of Material" : "New Bill of Material"}
          subtitle="Finished item + the raw materials (and quantity) one unit of it consumes"
          onClose={() => setOpen(false)}
        />
        <DialogContent sx={{ pt: 2.5, pb: 1.5 }}>
          <TextField select fullWidth size="small" label="Finished Item *" value={finishedItem}
            onChange={(e) => setFinishedItem(e.target.value)} sx={{ mb: 2 }}>
            {finishedItemOptions.map((it) => <MenuItem key={it._id} value={it._id}>{it.name}</MenuItem>)}
          </TextField>

          <Divider sx={{ mb: 1.5 }} />
          <Box display="flex" alignItems="center" justifyContent="space-between" mb={1}>
            <Typography variant="body2" fontWeight={700} sx={{ color: T.greenDark }}>Raw Material Components</Typography>
            <Button size="small" color="success" startIcon={<AddIcon />} onClick={addRow}>Add component</Button>
          </Box>

          {rows.map((row, idx) => (
            <Grid container spacing={1.5} key={idx} alignItems="center" sx={{ mb: 1 }}>
              <Grid item xs={7}>
                <TextField select fullWidth size="small" label="Raw Material" value={row.item}
                  onChange={(e) => updateRow(idx, { item: e.target.value })}>
                  {rawMaterialOptions.map((it) => <MenuItem key={it._id} value={it._id}>{it.name} ({it.unit})</MenuItem>)}
                </TextField>
              </Grid>
              <Grid item xs={4}>
                <TextField fullWidth size="small" type="number" label="Qty Required"
                  value={row.quantityRequired} onChange={(e) => updateRow(idx, { quantityRequired: e.target.value })} />
              </Grid>
              <Grid item xs={1}>
                <Tooltip title={rows.length === 1 ? "Kam se kam ek component chahiye" : "Remove"}>
                  <span>
                    <IconButton size="small" color="error" disabled={rows.length === 1} onClick={() => removeRow(idx)}>
                      <DeleteIcon fontSize="small" />
                    </IconButton>
                  </span>
                </Tooltip>
              </Grid>
            </Grid>
          ))}
          {rawMaterialOptions.length === 0 && (
            <Typography variant="caption" color="error.main" display="block" sx={{ mt: 1 }}>
              Koi Raw Material configured nahi hai abhi - pehle Masters → Raw Materials se kam se kam ek banao.
            </Typography>
          )}
        </DialogContent>
        <DialogActions sx={{ px: 2, py: 1 }}>
          <Button size="small" color="inherit" onClick={() => setOpen(false)}>Cancel</Button>
          <Button size="small" variant="contained" color="success" disableElevation disabled={saving || !canSave} onClick={handleSave}>
            {saving ? "Saving..." : editingId ? "Update" : "Save BOM"}
          </Button>
        </DialogActions>
      </Dialog>

      <ConfirmDialog
        open={!!deleteTarget}
        title="Delete Bill of Material?"
        message={`This will permanently delete the BOM for "${deleteTarget?.finishedItem?.name}". Work Order production for this item will no longer auto-consume raw materials until a new BOM is defined. This cannot be undone.`}
        loading={deleting}
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </>
  );
}
