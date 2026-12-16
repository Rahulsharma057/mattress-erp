"use client";

import { useEffect, useState } from "react";
import {
  Typography, Box, Grid, TextField, MenuItem, Button, Table, TableHead,
  TableRow, TableCell, TableBody, Paper, TableContainer, Chip, Tabs, Tab,
  IconButton, Divider,
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import DeleteIcon from "@mui/icons-material/Delete";
import api from "@/lib/api";
import { useAuthStore } from "@/store/authStore";
import PageLoader from "@/components/PageLoader";

const ISSUING_ROLES = ["super_admin", "admin", "floor_manager", "dispatch_manager"];

interface Item { _id: string; name: string; unit: string; }
interface Variant { _id: string; sizeLabel: string; availableQty: number; }
interface Salesman { _id: string; name: string; email: string; }
interface MovementItem { item: { _id: string; name: string } | string; variant: { _id: string; sizeLabel: string } | string; quantity: number; unit?: string; condition?: string; }
interface Movement {
  _id: string; movementNumber: string; type: "issue" | "return" | "transfer";
  salesman: { _id: string; name: string } | string;
  toSalesman?: { _id: string; name: string } | string;
  sourceMovement?: string;
  items: MovementItem[];
  purpose?: string; remarks?: string;
  acknowledgedBy?: { _id: string; name: string } | string;
  acknowledgedAt?: string;
  issuedBy?: { _id: string; name: string } | string;
  date: string;
}
interface CustodyRow { salesman: string; salesmanName?: string; item: string; itemName?: string; variant: string | null; sizeLabel?: string; quantity: number; }

type Line = { item: string; variant: string; quantity: string };
const emptyLine: Line = { item: "", variant: "", quantity: "" };

type ReturnLine = Line & { condition: string };
const emptyReturnLine: ReturnLine = { ...emptyLine, condition: "unused" };

const personName = (v: { name: string } | string | undefined) => (v && typeof v === "object" ? v.name : v || "-");
const personId = (v: { _id: string } | string | undefined) => (v && typeof v === "object" ? v._id : v);

const conditionColor: Record<string, "success" | "error" | "warning" | "default"> = {
  unused: "success", damaged: "error", missing: "warning", retained: "default",
};

export default function SampleDistributionPage() {
  const { user } = useAuthStore();
  const isIssuingRole = !!user && ISSUING_ROLES.includes(user.role);
  const isSalesman = user?.role === "salesman";

  const tabs = [
    ...(isIssuingRole ? [{ key: "issue", label: "Issue Samples" }] : []),
    { key: "pending", label: "Pending Handovers" },
    { key: "custody", label: "Custody Balance" },
    ...(isIssuingRole ? [{ key: "return", label: "Process Return" }] : []),
    ...(isIssuingRole ? [{ key: "transfer", label: "Transfer Custody" }] : []),
    { key: "history", label: "All Movements" },
  ];
  const [tab, setTab] = useState(0);
  const tabKey = tabs[tab]?.key;

  const [items, setItems] = useState<Item[]>([]);
  const [itemVariants, setItemVariants] = useState<Record<string, Variant[]>>({});
  const [salesmen, setSalesmen] = useState<Salesman[]>([]);
  const [movements, setMovements] = useState<Movement[]>([]);
  const [custody, setCustody] = useState<CustodyRow[]>([]);
  const [saving, setSaving] = useState(false);
  const [listLoading, setListLoading] = useState(true);

  const loadVariantsFor = async (itemId: string) => {
    if (!itemId || itemVariants[itemId]) return;
    const res = await api.get(`/masters/items/${itemId}/variants`);
    setItemVariants((prev) => ({ ...prev, [itemId]: res.data }));
  };

  const loadStaticData = async () => {
    const calls = [api.get("/masters/items")];
    if (isIssuingRole) calls.push(api.get("/salesman/sample-movements/salesmen"));
    const [itemRes, salesmenRes] = await Promise.allSettled(calls);
    if (itemRes.status === "fulfilled") setItems(itemRes.value.data);
    if (salesmenRes && salesmenRes.status === "fulfilled") setSalesmen(salesmenRes.value.data);
  };

  const loadMovements = async (params?: Record<string, string>) => {
    const res = await api.get("/salesman/sample-movements", { params });
    setMovements(res.data.movements);
  };

  const loadCustody = async () => {
    const res = await api.get("/salesman/sample-movements/custody-balance");
    setCustody(res.data);
  };

  useEffect(() => { loadStaticData(); }, []);
  useEffect(() => {
    let fetcher: (() => Promise<void>) | null = null;
    if (tabKey === "pending") fetcher = () => loadMovements({ type: "issue", acknowledged: "false" });
    else if (tabKey === "history") fetcher = () => loadMovements();
    else if (tabKey === "custody") fetcher = loadCustody;
    if (!fetcher) return;
    setListLoading(true);
    fetcher().finally(() => setListLoading(false));
  }, [tabKey]);

  // --- Issue form ---
  const [issueSalesman, setIssueSalesman] = useState("");
  const [issuePurpose, setIssuePurpose] = useState("");
  const [issueRemarks, setIssueRemarks] = useState("");
  const [issueLines, setIssueLines] = useState<Line[]>([{ ...emptyLine }]);

  const handleIssueItemSelect = (idx: number, itemId: string) => {
    setIssueLines((prev) => prev.map((l, i) => (i === idx ? { ...l, item: itemId, variant: "" } : l)));
    loadVariantsFor(itemId);
  };

  const submitIssue = async () => {
    setSaving(true);
    try {
      await api.post("/salesman/sample-movements/issue", {
        salesman: issueSalesman,
        items: issueLines.filter((l) => l.item && l.variant && l.quantity).map((l) => ({ item: l.item, variant: l.variant, quantity: Number(l.quantity) })),
        purpose: issuePurpose || undefined,
        remarks: issueRemarks || undefined,
      });
      setIssueSalesman(""); setIssuePurpose(""); setIssueRemarks(""); setIssueLines([{ ...emptyLine }]);
      await loadMovements({ type: "issue", acknowledged: "false" });
    } finally {
      setSaving(false);
    }
  };

  // --- Acknowledge (Pending Handovers) ---
  const acknowledge = async (id: string) => {
    setSaving(true);
    try {
      await api.put(`/salesman/sample-movements/${id}/acknowledge`);
      await loadMovements({ type: "issue", acknowledged: "false" });
    } finally {
      setSaving(false);
    }
  };
  const canAcknowledge = (m: Movement) =>
    !m.acknowledgedBy && (user?.role === "admin" || user?.role === "super_admin" || (isSalesman && personId(m.salesman) === user?._id));

  // --- Return form ---
  const [returnSourceId, setReturnSourceId] = useState("");
  const [returnSalesman, setReturnSalesman] = useState("");
  const [returnRemarks, setReturnRemarks] = useState("");
  const [returnLines, setReturnLines] = useState<ReturnLine[]>([{ ...emptyReturnLine }]);
  const [issuesForPicker, setIssuesForPicker] = useState<Movement[]>([]);

  useEffect(() => {
    if (tabKey === "return" || tabKey === "transfer") {
      api.get("/salesman/sample-movements", { params: { type: "issue" } }).then((res) => setIssuesForPicker(res.data.movements));
    }
  }, [tabKey]);

  const selectedReturnIssue = issuesForPicker.find((m) => m._id === returnSourceId);

  const submitReturn = async () => {
    setSaving(true);
    try {
      await api.post("/salesman/sample-movements/return", {
        sourceMovement: returnSourceId,
        salesman: returnSalesman,
        items: returnLines.filter((l) => l.item && l.variant && l.quantity).map((l) => ({ item: l.item, variant: l.variant, quantity: Number(l.quantity), condition: l.condition })),
        remarks: returnRemarks || undefined,
      });
      setReturnSourceId(""); setReturnSalesman(""); setReturnRemarks(""); setReturnLines([{ ...emptyReturnLine }]);
      await loadCustody();
    } finally {
      setSaving(false);
    }
  };

  // --- Transfer form ---
  const [transferSourceId, setTransferSourceId] = useState("");
  const [transferFrom, setTransferFrom] = useState("");
  const [transferTo, setTransferTo] = useState("");
  const [transferRemarks, setTransferRemarks] = useState("");
  const [transferLines, setTransferLines] = useState<Line[]>([{ ...emptyLine }]);

  const submitTransfer = async () => {
    setSaving(true);
    try {
      await api.post("/salesman/sample-movements/transfer", {
        sourceMovement: transferSourceId,
        salesman: transferFrom,
        toSalesman: transferTo,
        items: transferLines.filter((l) => l.item && l.variant && l.quantity).map((l) => ({ item: l.item, variant: l.variant, quantity: Number(l.quantity) })),
        remarks: transferRemarks || undefined,
      });
      setTransferSourceId(""); setTransferFrom(""); setTransferTo(""); setTransferRemarks(""); setTransferLines([{ ...emptyLine }]);
    } finally {
      setSaving(false);
    }
  };

  const renderLineEditor = (
    lines: Line[] | ReturnLine[],
    setLines: (fn: (prev: any[]) => any[]) => void,
    withCondition: boolean,
  ) => (
    <Box mt={2}>
      {lines.map((l, idx) => (
        <Grid container spacing={1} key={idx} alignItems="center" mb={1}>
          <Grid item xs={12} sm={withCondition ? 3 : 4}>
            <TextField select fullWidth size="small" label="Item" value={l.item}
              onChange={(e) => {
                const itemId = e.target.value;
                setLines((prev) => prev.map((row, i) => (i === idx ? { ...row, item: itemId, variant: "" } : row)));
                loadVariantsFor(itemId);
              }}>
              {items.map((it) => <MenuItem key={it._id} value={it._id}>{it.name}</MenuItem>)}
            </TextField>
          </Grid>
          <Grid item xs={12} sm={withCondition ? 3 : 4}>
            <TextField select fullWidth size="small" label="Specification" value={l.variant} disabled={!l.item}
              onChange={(e) => setLines((prev) => prev.map((row, i) => (i === idx ? { ...row, variant: e.target.value } : row)))}>
              {(itemVariants[l.item] || []).map((v) => (
                <MenuItem key={v._id} value={v._id}>{v.sizeLabel} (Stock: {v.availableQty})</MenuItem>
              ))}
            </TextField>
          </Grid>
          <Grid item xs={6} sm={withCondition ? 2 : 3}>
            <TextField fullWidth size="small" type="number" label="Quantity" value={l.quantity}
              onChange={(e) => setLines((prev) => prev.map((row, i) => (i === idx ? { ...row, quantity: e.target.value } : row)))} />
          </Grid>
          {withCondition && (
            <Grid item xs={6} sm={3}>
              <TextField select fullWidth size="small" label="Condition" value={(l as ReturnLine).condition}
                onChange={(e) => setLines((prev) => prev.map((row, i) => (i === idx ? { ...row, condition: e.target.value } : row)))}>
                <MenuItem value="unused">Unused (back to stock)</MenuItem>
                <MenuItem value="damaged">Damaged (write-off)</MenuItem>
                <MenuItem value="missing">Missing (write-off)</MenuItem>
                <MenuItem value="retained">Retained/Consumed (write-off)</MenuItem>
              </TextField>
            </Grid>
          )}
          <Grid item xs={12} sm={1}>
            <IconButton size="small" disabled={lines.length === 1} onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}>
              <DeleteIcon fontSize="small" />
            </IconButton>
          </Grid>
        </Grid>
      ))}
      <Button size="small" startIcon={<AddIcon />} onClick={() => setLines((prev) => [...prev, withCondition ? { ...emptyReturnLine } : { ...emptyLine }])}>
        Add Line
      </Button>
    </Box>
  );

  return (
    <>
      <Typography variant="h5" fontWeight={700} mb={1}>Sample Distribution</Typography>
      <Typography variant="body2" color="text.secondary" mb={2}>
        Issue samples to a salesman&apos;s custody, track handovers, and reconcile returns
        (unused/damaged/missing/retained) or transfers between salesmen. This never creates a
        sale, invoice, or GST entry - only a stock movement and a custody audit trail.
      </Typography>

      <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ mb: 3 }} variant="scrollable" scrollButtons="auto">
        {tabs.map((t) => <Tab key={t.key} label={t.label} />)}
      </Tabs>

      {tabKey === "issue" && (
        <Paper sx={{ p: 3 }}>
          <Grid container spacing={2}>
            <Grid item xs={12} sm={4}>
              <TextField select fullWidth label="Salesman" value={issueSalesman} onChange={(e) => setIssueSalesman(e.target.value)}>
                {salesmen.map((s) => <MenuItem key={s._id} value={s._id}>{s.name}</MenuItem>)}
              </TextField>
            </Grid>
            <Grid item xs={12} sm={4}>
              <TextField fullWidth label="Purpose" value={issuePurpose} onChange={(e) => setIssuePurpose(e.target.value)} />
            </Grid>
            <Grid item xs={12} sm={4}>
              <TextField fullWidth label="Remarks" value={issueRemarks} onChange={(e) => setIssueRemarks(e.target.value)} />
            </Grid>
          </Grid>
          {renderLineEditor(issueLines, setIssueLines as any, false)}
          <Box mt={2}>
            <Button variant="contained" disabled={saving || !issueSalesman} onClick={submitIssue}>
              {saving ? "Issuing..." : "Issue Samples"}
            </Button>
          </Box>
        </Paper>
      )}

      {tabKey === "pending" && (listLoading && movements.length === 0 ? (
        <Paper><PageLoader label="Loading pending handovers..." /></Paper>
      ) : (
        <TableContainer component={Paper}>
          <Table>
            <TableHead>
              <TableRow>
                <TableCell>Movement #</TableCell><TableCell>Salesman</TableCell><TableCell>Items</TableCell>
                <TableCell>Purpose</TableCell><TableCell>Date</TableCell><TableCell align="right">Action</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {movements.map((m) => (
                <TableRow key={m._id} hover>
                  <TableCell>{m.movementNumber}</TableCell>
                  <TableCell>{personName(m.salesman)}</TableCell>
                  <TableCell>
                    {m.items.map((it, i) => (
                      <Typography key={i} variant="caption" display="block">
                        {typeof it.item === "object" ? it.item.name : it.item} - {typeof it.variant === "object" ? it.variant.sizeLabel : it.variant} x{it.quantity}
                      </Typography>
                    ))}
                  </TableCell>
                  <TableCell>{m.purpose || "-"}</TableCell>
                  <TableCell>{new Date(m.date).toLocaleDateString("en-IN")}</TableCell>
                  <TableCell align="right">
                    {canAcknowledge(m) ? (
                      <Button size="small" variant="contained" disabled={saving} onClick={() => acknowledge(m._id)}>Acknowledge</Button>
                    ) : <Chip size="small" label="Awaiting salesman" />}
                  </TableCell>
                </TableRow>
              ))}
              {movements.length === 0 && <TableRow><TableCell colSpan={6} align="center">No pending handovers</TableCell></TableRow>}
            </TableBody>
          </Table>
        </TableContainer>
      ))}

      {tabKey === "custody" && (listLoading && custody.length === 0 ? (
        <Paper><PageLoader label="Loading custody balances..." /></Paper>
      ) : (
        <TableContainer component={Paper}>
          <Table>
            <TableHead>
              <TableRow>
                {!isSalesman && <TableCell>Salesman</TableCell>}
                <TableCell>Item</TableCell><TableCell>Specification</TableCell><TableCell align="right">Quantity in Custody</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {custody.map((c, i) => (
                <TableRow key={i} hover>
                  {!isSalesman && <TableCell>{c.salesmanName || c.salesman}</TableCell>}
                  <TableCell>{c.itemName || c.item}</TableCell>
                  <TableCell>{c.sizeLabel || "-"}</TableCell>
                  <TableCell align="right">{c.quantity}</TableCell>
                </TableRow>
              ))}
              {custody.length === 0 && <TableRow><TableCell colSpan={isSalesman ? 3 : 4} align="center">No samples currently in custody</TableCell></TableRow>}
            </TableBody>
          </Table>
        </TableContainer>
      ))}

      {tabKey === "return" && (
        <Paper sx={{ p: 3 }}>
          <Grid container spacing={2}>
            <Grid item xs={12} sm={6}>
              <TextField select fullWidth label="Original Issue" value={returnSourceId}
                onChange={(e) => {
                  const mv = issuesForPicker.find((m) => m._id === e.target.value);
                  setReturnSourceId(e.target.value);
                  setReturnSalesman(mv ? personId(mv.salesman) || "" : "");
                }}>
                {issuesForPicker.map((m) => (
                  <MenuItem key={m._id} value={m._id}>{m.movementNumber} - {personName(m.salesman)}</MenuItem>
                ))}
              </TextField>
            </Grid>
            <Grid item xs={12} sm={6}>
              <TextField fullWidth label="Remarks" value={returnRemarks} onChange={(e) => setReturnRemarks(e.target.value)} />
            </Grid>
          </Grid>
          {selectedReturnIssue && (
            <Typography variant="caption" color="text.secondary" display="block" mt={1}>
              Returning on behalf of: {personName(selectedReturnIssue.salesman)}
            </Typography>
          )}
          {renderLineEditor(returnLines, setReturnLines as any, true)}
          <Box mt={2}>
            <Button variant="contained" disabled={saving || !returnSourceId} onClick={submitReturn}>
              {saving ? "Submitting..." : "Submit Return"}
            </Button>
          </Box>
        </Paper>
      )}

      {tabKey === "transfer" && (
        <Paper sx={{ p: 3 }}>
          <Grid container spacing={2}>
            <Grid item xs={12} sm={4}>
              <TextField select fullWidth label="Original Issue" value={transferSourceId}
                onChange={(e) => {
                  const mv = issuesForPicker.find((m) => m._id === e.target.value);
                  setTransferSourceId(e.target.value);
                  setTransferFrom(mv ? personId(mv.salesman) || "" : "");
                }}>
                {issuesForPicker.map((m) => (
                  <MenuItem key={m._id} value={m._id}>{m.movementNumber} - {personName(m.salesman)}</MenuItem>
                ))}
              </TextField>
            </Grid>
            <Grid item xs={12} sm={4}>
              <TextField select fullWidth label="Transfer To Salesman" value={transferTo} onChange={(e) => setTransferTo(e.target.value)}>
                {salesmen.filter((s) => s._id !== transferFrom).map((s) => <MenuItem key={s._id} value={s._id}>{s.name}</MenuItem>)}
              </TextField>
            </Grid>
            <Grid item xs={12} sm={4}>
              <TextField fullWidth label="Remarks" value={transferRemarks} onChange={(e) => setTransferRemarks(e.target.value)} />
            </Grid>
          </Grid>
          {renderLineEditor(transferLines, setTransferLines as any, false)}
          <Box mt={2}>
            <Button variant="contained" disabled={saving || !transferSourceId || !transferTo} onClick={submitTransfer}>
              {saving ? "Transferring..." : "Transfer Custody"}
            </Button>
          </Box>
        </Paper>
      )}

      {tabKey === "history" && (listLoading && movements.length === 0 ? (
        <Paper><PageLoader label="Loading movement history..." /></Paper>
      ) : (
        <TableContainer component={Paper}>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Movement #</TableCell><TableCell>Type</TableCell><TableCell>Salesman</TableCell>
                <TableCell>To</TableCell><TableCell>Items</TableCell><TableCell>Date</TableCell><TableCell>Status</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {movements.map((m) => (
                <TableRow key={m._id} hover>
                  <TableCell>{m.movementNumber}</TableCell>
                  <TableCell><Chip size="small" label={m.type} /></TableCell>
                  <TableCell>{personName(m.salesman)}</TableCell>
                  <TableCell>{m.toSalesman ? personName(m.toSalesman) : "-"}</TableCell>
                  <TableCell>
                    {m.items.map((it, i) => (
                      <Box key={i} display="flex" alignItems="center" gap={0.5}>
                        <Typography variant="caption">
                          {typeof it.item === "object" ? it.item.name : it.item} - {typeof it.variant === "object" ? it.variant.sizeLabel : it.variant} x{it.quantity}
                        </Typography>
                        {it.condition && <Chip size="small" color={conditionColor[it.condition]} label={it.condition} />}
                      </Box>
                    ))}
                  </TableCell>
                  <TableCell>{new Date(m.date).toLocaleDateString("en-IN")}</TableCell>
                  <TableCell>
                    {m.type === "issue" && (m.acknowledgedBy
                      ? <Chip size="small" color="success" label="Acknowledged" />
                      : <Chip size="small" color="warning" label="Pending ack." />)}
                  </TableCell>
                </TableRow>
              ))}
              {movements.length === 0 && <TableRow><TableCell colSpan={7} align="center">No movements yet</TableCell></TableRow>}
            </TableBody>
          </Table>
        </TableContainer>
      ))}
    </>
  );
}
