"use client";

import { useEffect, useState } from "react";
import {
  Typography, Box, Grid, TextField, MenuItem, Button, Table, TableHead,
  TableRow, TableCell, TableBody, Paper, TableContainer, Chip, Tabs, Tab, Link as MLink, Divider,
  Dialog, DialogTitle, DialogContent, DialogActions, InputAdornment, IconButton, Autocomplete, Tooltip,
} from "@mui/material";
import SearchIcon from "@mui/icons-material/Search";
import VisibilityIcon from "@mui/icons-material/Visibility";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import RadioButtonUncheckedIcon from "@mui/icons-material/RadioButtonUnchecked";
import api from "@/lib/api";
import { useAuthStore } from "@/store/authStore";
import PageLoader from "@/components/PageLoader";
import { useSnackbar } from "@/components/SnackbarProvider";

// My Dealers/My Sales/Collections/Expense Claims only ever show the LOGGED-IN user's own
// records - meaningful for a salesman, meaningless (empty, confusing) for an Admin/Super
// Admin looking at their own account. Visit Logging and Dealer Lookup stay open to
// Admin/Super Admin too - both are intentionally built for them (logging a visit on a
// salesman's behalf, and read-only dealer oversight) - see the comments at their usage below.
const TAB_DEFS = [
  { key: "dashboard", label: "Dashboard", roles: ["salesman"] },
  { key: "visit", label: "Visit Logging", roles: ["super_admin", "admin", "salesman"] },
  { key: "routePlan", label: "Route Plan", roles: ["super_admin", "admin", "salesman"] },
  { key: "dealers", label: "My Dealers", roles: ["salesman"] },
  { key: "sales", label: "My Sales", roles: ["salesman"] },
  { key: "collections", label: "Collections", roles: ["salesman"] },
  { key: "claims", label: "Expense Claims", roles: ["salesman"] },
  { key: "lookup", label: "Dealer Lookup", roles: ["super_admin", "admin", "salesman"] },
] as const;

interface Ledger { _id: string; name: string; dealerCode?: string; entityType?: string; creditLimit?: number; currentBalance?: number; salesman?: { name: string }; }
interface LedgerEvent { type: string; date: string; reference: string; description: string; amount: number; drCr: string; runningBalance: number; }
interface DealerSummary {
  openingBalance: number; totalSales: number; totalReceipts: number;
  totalCreditNotes: number; totalDebitNotes: number; currentOutstanding: number; overdueAmount?: number;
}
interface AgingRow { billNumber: string; date: string; dueDate: string; amount: number; received: number; outstandingAmount: number; daysOverdue: number; bucket: string; }
interface DealerHistory {
  salesmanHistory: { salesman?: { name: string }; assignedFrom: string; assignedTo: string | null }[];
  collectionsSummary: Record<string, number>;
  itemsSummary: { name: string; unit: string; totalQty: number; totalAmount: number }[];
}
interface Visit {
  _id: string; party: { name: string }; visitTime: string;
  collectionAmount: number; remarks: string;
  collectionRecord?: { status: string; amount: number };
}
interface ExpenseClaim {
  _id: string; date: string; category: string; amount: number; status: string; remarks: string; receiptUrl?: string;
  party?: { name: string };
  paymentVoucher?: string; paidAt?: string; paymentRemarks?: string;
}
interface RoutePlanParty { _id: string; name: string; address?: string; mobile?: string; }
interface RoutePlanStop {
  party: RoutePlanParty; visited: boolean; visitedAt?: string;
  visit?: { remarks?: string; collectionAmount?: number; visitTime?: string };
}
interface RoutePlanRow { _id: string; salesman?: { _id: string; name: string }; date: string; plannedParties: RoutePlanStop[]; }
interface SalesmanOption { _id: string; name: string; email?: string; }
interface Allocation { salesBill: { _id: string; billNumber: string } | string; amount: number; }
interface Collection {
  _id: string; party: { name: string }; date: string; amount: number;
  paymentMode: string; status: "pending_approval" | "approved" | "rejected"; rejectionReason?: string;
  allocations?: Allocation[];
}
interface OpenInvoice { salesBill: string; billNumber: string; outstandingAmount: number; }
interface MySale {
  _id: string; billNumber: string; billType: string; date: string;
  party: { name: string }; totalAmount: number; status: string;
}
interface MySalarySlip {
  _id: string; month: number; year: number; netPay: number;
  paymentVoucher?: string; paidAt?: string; pdfUrl?: string;
}

const PAYMENT_MODES = [
  { value: "cash", label: "Cash" },
  { value: "upi", label: "UPI" },
  { value: "bank_transfer", label: "Bank Transfer" },
  { value: "neft", label: "NEFT" },
  { value: "rtgs", label: "RTGS" },
  { value: "cheque", label: "Cheque" },
  { value: "other", label: "Other" },
];

const collectionStatusColor: Record<string, "warning" | "success" | "error"> = {
  pending_approval: "warning", approved: "success", rejected: "error",
};

// A dealer with no credit limit set (0) has no enforced ceiling - only flag one that's
// actually over an explicitly configured limit.
const isOverLimit = (l: Ledger) => !!l.creditLimit && l.creditLimit > 0 && (l.currentBalance || 0) > l.creditLimit;

export default function SalesmanPage() {
  const { user } = useAuthStore();
  const { showMessage } = useSnackbar();
  const [tab, setTab] = useState(0);
  const visibleTabs = TAB_DEFS.filter((t) => !!user?.role && (t.roles as readonly string[]).includes(user.role));
  const [parties, setParties] = useState<Ledger[]>([]);
  const [myDealers, setMyDealers] = useState<Ledger[]>([]);
  const [mySales, setMySales] = useState<MySale[]>([]);
  const [visits, setVisits] = useState<Visit[]>([]);
  const [claims, setClaims] = useState<ExpenseClaim[]>([]);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [mySalarySlips, setMySalarySlips] = useState<MySalarySlip[]>([]);

  const [visitForm, setVisitForm] = useState({ party: "", collectionAmount: "0", paymentMode: "cash", remarks: "" });
  const [openInvoices, setOpenInvoices] = useState<OpenInvoice[]>([]);
  const [allocForm, setAllocForm] = useState<Record<string, string>>({}); // salesBill -> amount
  const [claimForm, setClaimForm] = useState({ category: "travel", party: "", amount: "", remarks: "" });
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);

  // Route Plan - a salesman plans/sees their own; Admin/Super Admin plan one for any salesman.
  const [routePlans, setRoutePlans] = useState<RoutePlanRow[]>([]);
  const [routePlanLoading, setRoutePlanLoading] = useState(true);
  const [routePlanFilterSalesman, setRoutePlanFilterSalesman] = useState("");
  const [salesmenOptions, setSalesmenOptions] = useState<SalesmanOption[]>([]);
  const [routePlanForm, setRoutePlanForm] = useState<{ salesman: string; date: string; plannedParties: Ledger[] }>({ salesman: "", date: "", plannedParties: [] });
  const [routePlanSaving, setRoutePlanSaving] = useState(false);
  const [stopBusyKey, setStopBusyKey] = useState<string | null>(null);

  const loadRoutePlans = async (salesmanFilter?: string) => {
    setRoutePlanLoading(true);
    try {
      const res = await api.get("/salesman/route-plans", salesmanFilter ? { params: { salesman: salesmanFilter } } : undefined);
      setRoutePlans(res.data);
    } finally {
      setRoutePlanLoading(false);
    }
  };

  useEffect(() => {
    loadRoutePlans();
    if (user?.role === "super_admin" || user?.role === "admin") {
      api.get("/salesman/sample-movements/salesmen").then((res) => setSalesmenOptions(res.data));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // "Assign New Dealer" (My Dealers tab) - a salesman picking up an unassigned dealer
  // themselves. Moving a dealer away from its CURRENT salesman stays admin-only (Ledger
  // Master) - this dialog only ever succeeds against an unassigned dealer.
  const [assignDealerOpen, setAssignDealerOpen] = useState(false);
  const [assignDealerTarget, setAssignDealerTarget] = useState<Ledger | null>(null);
  const [assignDealerReason, setAssignDealerReason] = useState("");
  const [assignDealerSaving, setAssignDealerSaving] = useState(false);
  const myDealerIds = new Set(myDealers.map((d) => d._id));
  const assignableDealers = parties.filter((p) => !myDealerIds.has(p._id));

  const closeAssignDealer = () => {
    setAssignDealerOpen(false);
    setAssignDealerTarget(null);
    setAssignDealerReason("");
  };

  const handleAssignDealer = async () => {
    if (!assignDealerTarget) return;
    if (!assignDealerReason.trim()) {
      showMessage("Reason is required", "error");
      return;
    }
    setAssignDealerSaving(true);
    try {
      await api.post(`/salesman/dealers/${assignDealerTarget._id}/assign`, { reason: assignDealerReason.trim() });
      showMessage(`${assignDealerTarget.name} assigned to you`, "success");
      closeAssignDealer();
      await loadData();
    } finally {
      // errors are already surfaced as a toast by the axios interceptor (lib/api.ts)
      setAssignDealerSaving(false);
    }
  };

  // Dealer Lookup - any salesman can look up ANY dealer's 360 view (read-only), not just
  // their own assigned ones - useful for covering a colleague or checking before a visit.
  const [lookupSearch, setLookupSearch] = useState("");
  const [lookupTarget, setLookupTarget] = useState<Ledger | null>(null);
  const [lookupTab, setLookupTab] = useState(0);
  const [lookupEvents, setLookupEvents] = useState<LedgerEvent[]>([]);
  const [lookupSummary, setLookupSummary] = useState<DealerSummary | null>(null);
  const [lookupAging, setLookupAging] = useState<{ buckets: Record<string, number>; invoices: AgingRow[] } | null>(null);
  const [lookupHistory, setLookupHistory] = useState<DealerHistory | null>(null);
  const [lookupLoading, setLookupLoading] = useState(false);

  const [loading, setLoading] = useState(true);
  const loadData = async () => {
    // allSettled, not all - one failing/slow request must not wipe out data that DID load
    // (see the matching note in sales/page.tsx's loadData).
    setLoading(true);
    try {
      const [partyRes, dealerRes, salesRes, visitRes, claimRes, collectionRes, salarySlipRes] = await Promise.allSettled([
        // Only real dealers - previously no entityType filter, so Cash/Bank/Sales Account etc.
        // showed up as if they were dealers a salesman could log a visit/collection against.
        api.get("/masters/ledgers", { params: { entityType: "dealer" } }),
        user?._id ? api.get("/masters/ledgers", { params: { entityType: "dealer", salesman: user._id } }) : Promise.resolve({ data: [] }),
        api.get("/sales"),
        api.get("/salesman/visits"),
        api.get("/salesman/expense-claims"),
        api.get("/salesman/collections"),
        // Self-scoped (backend forces this to the caller's own employee id) - only meaningful
        // for a salesman with a linked Employee profile, used by the Dashboard tab below.
        user?.role === "salesman" ? api.get("/salary-slips") : Promise.resolve({ data: [] }),
      ]);
      if (partyRes.status === "fulfilled") setParties(partyRes.value.data);
      if (dealerRes.status === "fulfilled") setMyDealers(dealerRes.value.data);
      if (salesRes.status === "fulfilled") setMySales(salesRes.value.data);
      if (visitRes.status === "fulfilled") setVisits(visitRes.value.data);
      if (claimRes.status === "fulfilled") setClaims(claimRes.value.data);
      if (collectionRes.status === "fulfilled") setCollections(collectionRes.value.data);
      if (salarySlipRes.status === "fulfilled") setMySalarySlips(salarySlipRes.value.data);
    } finally {
      setLoading(false);
    }
  };

  // A salesman may only log a visit/collection against their OWN assigned dealers - the
  // backend now enforces this too (visitController.createVisit), but offering unassigned
  // dealers here at all invited exactly that mistake. Admin/Super Admin keep the full list,
  // since they may be logging a visit on a salesman's behalf.
  const visitPartyOptions = user?.role === "salesman" ? myDealers : parties;

  useEffect(() => { loadData(); }, []);

  const handleCreateRoutePlan = async () => {
    if (!routePlanForm.date || routePlanForm.plannedParties.length === 0) {
      showMessage("Date and at least one dealer are required", "error");
      return;
    }
    if (user?.role !== "salesman" && !routePlanForm.salesman) {
      showMessage("Please pick a salesman", "error");
      return;
    }
    setRoutePlanSaving(true);
    try {
      await api.post("/salesman/route-plans", {
        ...(user?.role !== "salesman" ? { salesman: routePlanForm.salesman } : {}),
        date: routePlanForm.date,
        plannedParties: routePlanForm.plannedParties.map((p) => p._id),
      });
      showMessage("Route plan saved", "success");
      setRoutePlanForm({ salesman: "", date: "", plannedParties: [] });
      await loadRoutePlans(routePlanFilterSalesman || undefined);
    } finally {
      setRoutePlanSaving(false);
    }
  };

  const toggleRouteStop = async (planId: string, partyId: string, visited: boolean) => {
    const key = `${planId}:${partyId}`;
    setStopBusyKey(key);
    try {
      await api.put(`/salesman/route-plans/${planId}/stops/${partyId}`, { visited });
      await loadRoutePlans(routePlanFilterSalesman || undefined);
    } catch {
      showMessage("Could not update this stop", "error");
    } finally {
      setStopBusyKey(null);
    }
  };

  // Whenever the party changes, fetch that dealer's open invoices so a collection can
  // optionally be tied to specific invoice(s) instead of only landing as an on-account amount.
  useEffect(() => {
    setAllocForm({});
    if (!visitForm.party) { setOpenInvoices([]); return; }
    api.get(`/masters/ledgers/${visitForm.party}/open-invoices`).then((res) => setOpenInvoices(res.data));
  }, [visitForm.party]);

  const allocatedTotal = Object.values(allocForm).reduce((t, v) => t + (Number(v) || 0), 0);
  const unallocated = Math.max(0, Number(visitForm.collectionAmount || 0) - allocatedTotal);

  const setAllocation = (salesBill: string, value: string, cap: number) => {
    const num = Number(value);
    const clamped = Number.isFinite(num) ? Math.max(0, Math.min(num, cap)) : 0;
    setAllocForm({ ...allocForm, [salesBill]: value === "" ? "" : String(clamped) });
  };

  const handleLogVisit = async () => {
    setSaving(true);
    try {
      const allocations = Object.entries(allocForm)
        .map(([salesBill, amount]) => ({ salesBill, amount: Number(amount || 0) }))
        .filter((a) => a.amount > 0);

      await api.post("/salesman/visits", {
        party: visitForm.party,
        collectionAmount: Number(visitForm.collectionAmount || 0),
        paymentMode: visitForm.paymentMode,
        allocations,
        remarks: visitForm.remarks,
      });
      setVisitForm({ party: "", collectionAmount: "0", paymentMode: "cash", remarks: "" });
      setAllocForm({});
      await loadData();
    } finally {
      setSaving(false);
    }
  };

  const handleClaim = async () => {
    setSaving(true);
    try {
      let receiptUrl: string | undefined;

      if (receiptFile) {
        setUploading(true);
        const formData = new FormData();
        formData.append("file", receiptFile);
        const uploadRes = await api.post("/uploads", formData, { headers: { "Content-Type": "multipart/form-data" } });
        receiptUrl = uploadRes.data.url;
        setUploading(false);
      }

      await api.post("/salesman/expense-claims", {
        date: new Date().toISOString(),
        category: claimForm.category,
        party: claimForm.party || undefined,
        amount: Number(claimForm.amount),
        remarks: claimForm.remarks,
        receiptUrl,
      });
      setClaimForm({ category: "travel", party: "", amount: "", remarks: "" });
      setReceiptFile(null);
      await loadData();
    } finally {
      setSaving(false);
    }
  };

  const claimStatusColor: Record<string, "warning" | "info" | "success" | "error"> = {
    pending: "warning", admin_approved: "info", approved: "success", rejected: "error",
  };

  const openLookup = async (l: Ledger) => {
    setLookupTarget(l);
    setLookupTab(0);
    setLookupEvents([]); setLookupSummary(null); setLookupAging(null); setLookupHistory(null);
    setLookupLoading(true);
    try {
      const [txnRes, agingRes, historyRes] = await Promise.all([
        api.get(`/masters/ledgers/${l._id}/transactions`),
        api.get(`/masters/ledgers/${l._id}/aging`),
        api.get(`/masters/ledgers/${l._id}/dealer-history`),
      ]);
      setLookupEvents(txnRes.data.events);
      setLookupSummary(txnRes.data.summary);
      setLookupAging(agingRes.data);
      setLookupHistory(historyRes.data);
    } finally {
      setLookupLoading(false);
    }
  };

  const filteredParties = parties.filter((p) =>
    p.name.toLowerCase().includes(lookupSearch.toLowerCase()) || p.dealerCode?.toLowerCase().includes(lookupSearch.toLowerCase())
  );

  // ---------- Dashboard tab (salesman only) - consolidates data already loaded above into one
  // landing view: latest salary slip + paid status, expense claim counts by stage, today's
  // route plan progress. No new backend endpoint - every piece already exists for the other
  // tabs on this page or the self-service Salary Slips page. ----------
  const latestSalarySlip = mySalarySlips[0];
  const pendingClaimsCount = claims.filter((c) => c.status === "pending" || c.status === "admin_approved").length;
  const unpaidApprovedClaimsCount = claims.filter((c) => c.status === "approved" && !c.paymentVoucher).length;
  const paidClaimsCount = claims.filter((c) => !!c.paymentVoucher).length;
  const todayISO = new Date().toISOString().slice(0, 10);
  const todaysRoutePlan = routePlans.find((rp) => new Date(rp.date).toISOString().slice(0, 10) === todayISO);
  const todaysStopsTotal = todaysRoutePlan?.plannedParties.length || 0;
  const todaysStopsVisited = todaysRoutePlan?.plannedParties.filter((s) => s.visited).length || 0;

  return (
    <>
      <Typography variant="h5" fontWeight={700} mb={2}>Salesman App</Typography>

      <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ mb: 3 }}>
        {visibleTabs.map((t) => <Tab key={t.key} label={t.label} />)}
      </Tabs>

      {visibleTabs[tab]?.key === "dashboard" && (
        <Grid container spacing={2}>
          <Grid item xs={12} md={4}>
            <Paper sx={{ p: 2.5, height: "100%" }}>
              <Typography variant="subtitle1" fontWeight={700} mb={1.5}>My Salary</Typography>
              {latestSalarySlip ? (
                <>
                  <Typography variant="body2" color="text.secondary">
                    {latestSalarySlip.month}/{latestSalarySlip.year}
                  </Typography>
                  <Typography variant="h5" fontWeight={700} mb={1}>
                    ₹{latestSalarySlip.netPay.toLocaleString("en-IN")}
                  </Typography>
                  {latestSalarySlip.paymentVoucher ? (
                    <Chip size="small" color="success" label={`Paid${latestSalarySlip.paidAt ? " on " + new Date(latestSalarySlip.paidAt).toLocaleDateString("en-IN") : ""}`} />
                  ) : (
                    <Chip size="small" color="warning" label="Not paid yet" />
                  )}
                  {latestSalarySlip.pdfUrl && (
                    <Box mt={1.5}>
                      <MLink href={latestSalarySlip.pdfUrl} target="_blank" rel="noopener">Download Payslip</MLink>
                    </Box>
                  )}
                </>
              ) : (
                <Typography variant="body2" color="text.secondary">No salary slip generated yet</Typography>
              )}
            </Paper>
          </Grid>

          <Grid item xs={12} md={4}>
            <Paper sx={{ p: 2.5, height: "100%" }}>
              <Typography variant="subtitle1" fontWeight={700} mb={1.5}>My Expense Claims</Typography>
              <Box display="flex" flexDirection="column" gap={1}>
                <Box display="flex" justifyContent="space-between" alignItems="center">
                  <Typography variant="body2" color="text.secondary">Awaiting approval</Typography>
                  <Chip size="small" color={pendingClaimsCount > 0 ? "warning" : "default"} label={pendingClaimsCount} />
                </Box>
                <Box display="flex" justifyContent="space-between" alignItems="center">
                  <Typography variant="body2" color="text.secondary">Approved, not paid yet</Typography>
                  <Chip size="small" color={unpaidApprovedClaimsCount > 0 ? "warning" : "default"} label={unpaidApprovedClaimsCount} />
                </Box>
                <Box display="flex" justifyContent="space-between" alignItems="center">
                  <Typography variant="body2" color="text.secondary">Paid</Typography>
                  <Chip size="small" color="success" label={paidClaimsCount} />
                </Box>
              </Box>
            </Paper>
          </Grid>

          <Grid item xs={12} md={4}>
            <Paper sx={{ p: 2.5, height: "100%" }}>
              <Typography variant="subtitle1" fontWeight={700} mb={1.5}>Today&apos;s Route</Typography>
              {todaysRoutePlan ? (
                <>
                  <Typography variant="h5" fontWeight={700} mb={1}>
                    {todaysStopsVisited}/{todaysStopsTotal} stops done
                  </Typography>
                  <Typography variant="body2" color="text.secondary">
                    {todaysStopsTotal - todaysStopsVisited > 0
                      ? `${todaysStopsTotal - todaysStopsVisited} dealer(s) still pending today`
                      : "All planned stops completed"}
                  </Typography>
                </>
              ) : (
                <Typography variant="body2" color="text.secondary">No route plan set for today</Typography>
              )}
            </Paper>
          </Grid>
        </Grid>
      )}

      {visibleTabs[tab]?.key === "visit" && (
        <>
          <Paper sx={{ p: 3, mb: 3 }}>
            <Grid container spacing={2} alignItems="center">
              <Grid item xs={12} sm={3}>
                <TextField select fullWidth label="Party Visited" value={visitForm.party}
                  onChange={(e) => setVisitForm({ ...visitForm, party: e.target.value })}
                  helperText={user?.role === "salesman" && myDealers.length === 0 ? "No dealers assigned to you yet" : " "}>
                  {visitPartyOptions.map((p) => <MenuItem key={p._id} value={p._id}>{p.name}</MenuItem>)}
                </TextField>
              </Grid>
              <Grid item xs={12} sm={2}>
                <TextField fullWidth type="number" label="Collection Amount (₹)" value={visitForm.collectionAmount}
                  onChange={(e) => setVisitForm({ ...visitForm, collectionAmount: e.target.value })} />
              </Grid>
              {Number(visitForm.collectionAmount) > 0 && (
                <Grid item xs={12} sm={2}>
                  <TextField select fullWidth label="Payment Mode" value={visitForm.paymentMode}
                    onChange={(e) => setVisitForm({ ...visitForm, paymentMode: e.target.value })}>
                    {PAYMENT_MODES.map((m) => <MenuItem key={m.value} value={m.value}>{m.label}</MenuItem>)}
                  </TextField>
                </Grid>
              )}
              <Grid item xs={12} sm={3}>
                <TextField fullWidth label="Remarks" value={visitForm.remarks}
                  onChange={(e) => setVisitForm({ ...visitForm, remarks: e.target.value })} />
              </Grid>
              <Grid item xs={12} sm={2}>
                <Button fullWidth variant="contained" disabled={saving || !visitForm.party} onClick={handleLogVisit}>
                  Log Visit
                </Button>
              </Grid>
            </Grid>

            {Number(visitForm.collectionAmount) > 0 && openInvoices.length > 0 && (
              <>
                <Divider sx={{ my: 2 }} />
                <Typography variant="body2" fontWeight={600} mb={1}>
                  Allocate against invoice(s) - optional
                </Typography>
                <Typography variant="caption" color="text.secondary" display="block" mb={1}>
                  Leave unallocated to record it as an on-account/advance collection instead.
                </Typography>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>Invoice</TableCell>
                      <TableCell align="right">Outstanding</TableCell>
                      <TableCell align="right">Allocate Now</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {openInvoices.map((inv) => {
                      const otherLinesTotal = allocatedTotal - (Number(allocForm[inv.salesBill]) || 0);
                      const cap = Math.max(0, Math.min(inv.outstandingAmount, Number(visitForm.collectionAmount || 0) - otherLinesTotal));
                      return (
                        <TableRow key={inv.salesBill}>
                          <TableCell>{inv.billNumber}</TableCell>
                          <TableCell align="right">₹{inv.outstandingAmount}</TableCell>
                          <TableCell align="right">
                            <TextField
                              size="small" type="number" sx={{ width: 110 }}
                              inputProps={{ min: 0, max: cap }}
                              value={allocForm[inv.salesBill] || ""}
                              onChange={(e) => setAllocation(inv.salesBill, e.target.value, cap)}
                            />
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
                <Typography variant="caption" color="text.secondary" display="block" mt={1}>
                  Unallocated (on-account): ₹{unallocated}
                </Typography>
              </>
            )}
          </Paper>

          {loading && visits.length === 0 ? (
            <PageLoader label="Loading visits..." />
          ) : (
          <TableContainer component={Paper}>
            <Table>
              <TableHead>
                <TableRow>
                  <TableCell>Party</TableCell>
                  <TableCell>Time</TableCell>
                  <TableCell align="right">Collection</TableCell>
                  <TableCell>Collection Status</TableCell>
                  <TableCell>Remarks</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {visits.map((v) => (
                  <TableRow key={v._id} hover>
                    <TableCell>{v.party?.name}</TableCell>
                    <TableCell>{new Date(v.visitTime).toLocaleString("en-IN")}</TableCell>
                    <TableCell align="right">{v.collectionAmount ? `₹${v.collectionAmount}` : "-"}</TableCell>
                    <TableCell>
                      {v.collectionRecord ? (
                        <Chip size="small" color={collectionStatusColor[v.collectionRecord.status]} label={v.collectionRecord.status.replace("_", " ")} />
                      ) : "-"}
                    </TableCell>
                    <TableCell>{v.remarks || "-"}</TableCell>
                  </TableRow>
                ))}
                {visits.length === 0 && <TableRow><TableCell colSpan={5} align="center">No visits logged yet</TableCell></TableRow>}
              </TableBody>
            </Table>
          </TableContainer>
          )}
          <Typography variant="body2" color="text.secondary" mt={2}>
            A collection amount logged here goes to Accounts as <b>pending approval</b> - it does
            not touch the ledger yet. Once an Accountant/Admin approves it (Collections tab, or
            the Collection Approvals screen), exactly one Receipt voucher is posted and the
            party&apos;s outstanding drops.
          </Typography>
        </>
      )}

      {visibleTabs[tab]?.key === "routePlan" && (
        <>
          <Paper sx={{ p: 3, mb: 3 }}>
            <Grid container spacing={2} alignItems="center">
              {user?.role !== "salesman" && (
                <Grid item xs={12} sm={3}>
                  <TextField select fullWidth label="Salesman" value={routePlanForm.salesman}
                    onChange={(e) => setRoutePlanForm({ ...routePlanForm, salesman: e.target.value })}>
                    {salesmenOptions.map((s) => <MenuItem key={s._id} value={s._id}>{s.name}</MenuItem>)}
                  </TextField>
                </Grid>
              )}
              <Grid item xs={12} sm={3}>
                <TextField fullWidth type="date" label="Date" InputLabelProps={{ shrink: true }} value={routePlanForm.date}
                  onChange={(e) => setRoutePlanForm({ ...routePlanForm, date: e.target.value })} />
              </Grid>
              <Grid item xs={12} sm={4}>
                <Autocomplete
                  multiple size="small"
                  options={visitPartyOptions}
                  getOptionLabel={(d) => d.name}
                  value={routePlanForm.plannedParties}
                  onChange={(_, v) => setRoutePlanForm({ ...routePlanForm, plannedParties: v })}
                  renderInput={(params) => <TextField {...params} label="Dealers to Visit" placeholder="Search dealers..." />}
                />
              </Grid>
              <Grid item xs={12} sm={2}>
                <Button fullWidth variant="contained" disabled={
                  routePlanSaving || !routePlanForm.date || routePlanForm.plannedParties.length === 0 ||
                  (user?.role !== "salesman" && !routePlanForm.salesman)
                } onClick={handleCreateRoutePlan}>
                  {routePlanSaving ? "Saving..." : "Save Route Plan"}
                </Button>
              </Grid>
            </Grid>
          </Paper>

          {user?.role !== "salesman" && (
            <TextField select size="small" label="Filter by Salesman" value={routePlanFilterSalesman}
              onChange={(e) => { setRoutePlanFilterSalesman(e.target.value); loadRoutePlans(e.target.value || undefined); }}
              sx={{ mb: 2, minWidth: 220 }}>
              <MenuItem value="">All Salesmen</MenuItem>
              {salesmenOptions.map((s) => <MenuItem key={s._id} value={s._id}>{s.name}</MenuItem>)}
            </TextField>
          )}

          {routePlanLoading && routePlans.length === 0 ? (
            <PageLoader label="Loading route plans..." />
          ) : (
          <TableContainer component={Paper}>
            <Table size="small">
              <TableHead>
                <TableRow>
                  {user?.role !== "salesman" && <TableCell>Salesman</TableCell>}
                  <TableCell>Date</TableCell>
                  <TableCell>Dealers to Visit (tap to mark visited)</TableCell>
                  <TableCell align="center">Progress</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {routePlans.map((r) => {
                  const visitedCount = r.plannedParties.filter((s) => s.visited).length;
                  const total = r.plannedParties.length;
                  return (
                  <TableRow key={r._id} hover>
                    {user?.role !== "salesman" && <TableCell>{r.salesman?.name || "-"}</TableCell>}
                    <TableCell>{new Date(r.date).toLocaleDateString("en-IN")}</TableCell>
                    <TableCell>
                      {r.plannedParties.map((stop) => {
                        const key = `${r._id}:${stop.party._id}`;
                        const tooltip = stop.visit
                          ? `Visited${stop.visit.visitTime ? " at " + new Date(stop.visit.visitTime).toLocaleString("en-IN") : ""}${stop.visit.remarks ? " - " + stop.visit.remarks : ""}${stop.visit.collectionAmount ? ` - Rs.${stop.visit.collectionAmount} collected` : ""}`
                          : stop.visited
                          ? "Marked visited"
                          : "Not visited yet - click to mark visited";
                        return (
                          <Tooltip key={stop.party._id} title={tooltip}>
                            <Chip
                              size="small"
                              sx={{ mr: 0.5, mb: 0.5, cursor: "pointer" }}
                              color={stop.visited ? "success" : "default"}
                              variant={stop.visited ? "filled" : "outlined"}
                              icon={stop.visited ? <CheckCircleIcon /> : <RadioButtonUncheckedIcon />}
                              disabled={stopBusyKey === key}
                              onClick={() => toggleRouteStop(r._id, stop.party._id, !stop.visited)}
                              label={`${stop.party.name}${stop.party.address ? ` - ${stop.party.address}` : ""}`}
                            />
                          </Tooltip>
                        );
                      })}
                      {total === 0 && "-"}
                    </TableCell>
                    <TableCell align="center">{total > 0 ? `${visitedCount}/${total} visited` : "-"}</TableCell>
                  </TableRow>
                  );
                })}
                {routePlans.length === 0 && (
                  <TableRow><TableCell colSpan={user?.role !== "salesman" ? 4 : 3} align="center">No route plans yet</TableCell></TableRow>
                )}
              </TableBody>
            </Table>
          </TableContainer>
          )}
        </>
      )}

      {visibleTabs[tab]?.key === "dealers" && (
        <>
          <Box display="flex" justifyContent="space-between" alignItems="flex-start" mb={2} gap={2}>
            <Typography variant="body2" color="text.secondary">
              Dealers currently assigned to you. Keep an eye on Available Credit before taking a
              new order - a bill that exceeds it will be blocked unless an Accountant/Admin overrides it.
            </Typography>
            <Button variant="contained" size="small" sx={{ whiteSpace: "nowrap" }} onClick={() => setAssignDealerOpen(true)}>
              Assign New Dealer
            </Button>
          </Box>
          {loading && myDealers.length === 0 ? (
            <PageLoader label="Loading dealers..." />
          ) : (
          <TableContainer component={Paper}>
            <Table>
              <TableHead>
                <TableRow>
                  <TableCell>Dealer</TableCell>
                  <TableCell align="right">Credit Limit</TableCell>
                  <TableCell align="right">Outstanding</TableCell>
                  <TableCell align="right">Available Credit</TableCell>
                  <TableCell>Status</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {myDealers.map((d) => {
                  const available = (d.creditLimit || 0) - (d.currentBalance || 0);
                  return (
                    <TableRow key={d._id} hover>
                      <TableCell>{d.name} {d.dealerCode ? `(${d.dealerCode})` : ""}</TableCell>
                      <TableCell align="right">{d.creditLimit ? `₹${d.creditLimit.toLocaleString("en-IN")}` : "-"}</TableCell>
                      <TableCell align="right">₹{(d.currentBalance || 0).toLocaleString("en-IN")}</TableCell>
                      <TableCell align="right">{d.creditLimit ? `₹${available.toLocaleString("en-IN")}` : "-"}</TableCell>
                      <TableCell>
                        {isOverLimit(d) ? <Chip size="small" color="error" label="Over Limit" /> : <Chip size="small" color="success" label="OK" />}
                      </TableCell>
                    </TableRow>
                  );
                })}
                {myDealers.length === 0 && <TableRow><TableCell colSpan={5} align="center">No dealers assigned to you yet</TableCell></TableRow>}
              </TableBody>
            </Table>
          </TableContainer>
          )}
        </>
      )}

      {visibleTabs[tab]?.key === "sales" && (loading && mySales.length === 0 ? (
        <PageLoader label="Loading your sales..." />
      ) : (
        <TableContainer component={Paper}>
          <Table>
            <TableHead>
              <TableRow>
                <TableCell>Bill No</TableCell>
                <TableCell>Type</TableCell>
                <TableCell>Party</TableCell>
                <TableCell>Date</TableCell>
                <TableCell align="right">Amount</TableCell>
                <TableCell>Status</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {mySales.map((s) => (
                <TableRow key={s._id} hover>
                  <TableCell>{s.billNumber}</TableCell>
                  <TableCell><Chip size="small" label={s.billType.replace("_", " ")} /></TableCell>
                  <TableCell>{s.party?.name}</TableCell>
                  <TableCell>{new Date(s.date).toLocaleDateString("en-IN")}</TableCell>
                  <TableCell align="right">₹{s.totalAmount.toLocaleString("en-IN")}</TableCell>
                  <TableCell><Chip size="small" label={s.status} /></TableCell>
                </TableRow>
              ))}
              {mySales.length === 0 && <TableRow><TableCell colSpan={6} align="center">No sales recorded against you yet</TableCell></TableRow>}
            </TableBody>
          </Table>
        </TableContainer>
      ))}

      {visibleTabs[tab]?.key === "collections" && (loading && collections.length === 0 ? (
        <PageLoader label="Loading collections..." />
      ) : (
        <TableContainer component={Paper}>
          <Table>
            <TableHead>
              <TableRow>
                <TableCell>Party</TableCell>
                <TableCell>Date</TableCell>
                <TableCell align="right">Amount</TableCell>
                <TableCell>Payment Mode</TableCell>
                <TableCell>Allocation</TableCell>
                <TableCell>Status</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {collections.map((c) => (
                <TableRow key={c._id} hover>
                  <TableCell>{c.party?.name}</TableCell>
                  <TableCell>{new Date(c.date).toLocaleDateString("en-IN")}</TableCell>
                  <TableCell align="right">₹{c.amount}</TableCell>
                  <TableCell><Chip size="small" label={c.paymentMode.replace("_", " ")} /></TableCell>
                  <TableCell>
                    {c.allocations && c.allocations.length > 0 ? (
                      c.allocations.map((a, i) => (
                        <Typography key={i} variant="caption" display="block">
                          {typeof a.salesBill === "object" ? a.salesBill.billNumber : a.salesBill}: ₹{a.amount}
                        </Typography>
                      ))
                    ) : (
                      <Typography variant="caption" color="text.secondary">On-account</Typography>
                    )}
                  </TableCell>
                  <TableCell>
                    <Chip size="small" color={collectionStatusColor[c.status]} label={c.status.replace("_", " ")} />
                    {c.status === "rejected" && c.rejectionReason && (
                      <Typography variant="caption" color="text.secondary" display="block">{c.rejectionReason}</Typography>
                    )}
                  </TableCell>
                </TableRow>
              ))}
              {collections.length === 0 && <TableRow><TableCell colSpan={6} align="center">No collections yet</TableCell></TableRow>}
            </TableBody>
          </Table>
        </TableContainer>
      ))}

      {visibleTabs[tab]?.key === "claims" && (
        <>
          <Paper sx={{ p: 3, mb: 3 }}>
            <Grid container spacing={2} alignItems="center">
              <Grid item xs={12} sm={3}>
                <TextField select fullWidth label="Party (optional)" value={claimForm.party}
                  onChange={(e) => setClaimForm({ ...claimForm, party: e.target.value })}>
                  <MenuItem value="">None</MenuItem>
                  {visitPartyOptions.map((p) => <MenuItem key={p._id} value={p._id}>{p.name}</MenuItem>)}
                </TextField>
                {claimForm.party && (() => {
                  const selected = visitPartyOptions.find((p) => p._id === claimForm.party);
                  return selected ? (
                    <Chip size="small" sx={{ mt: 0.5 }} label={`Outstanding ₹${(selected.currentBalance || 0).toLocaleString("en-IN")}`} />
                  ) : null;
                })()}
              </Grid>
              <Grid item xs={12} sm={2}>
                <TextField select fullWidth label="Category" value={claimForm.category}
                  onChange={(e) => setClaimForm({ ...claimForm, category: e.target.value })}>
                  <MenuItem value="travel">Travel</MenuItem>
                  <MenuItem value="food">Food</MenuItem>
                  <MenuItem value="lodging">Lodging</MenuItem>
                  <MenuItem value="other">Other</MenuItem>
                </TextField>
              </Grid>
              <Grid item xs={12} sm={2}>
                <TextField fullWidth type="number" label="Amount (₹)" value={claimForm.amount}
                  onChange={(e) => setClaimForm({ ...claimForm, amount: e.target.value })} />
              </Grid>
              <Grid item xs={12} sm={3}>
                <TextField fullWidth label="Remarks" value={claimForm.remarks}
                  onChange={(e) => setClaimForm({ ...claimForm, remarks: e.target.value })} />
              </Grid>
              <Grid item xs={12} sm={2}>
                <Button component="label" fullWidth variant="outlined">
                  {receiptFile ? receiptFile.name.slice(0, 18) : "Attach Receipt"}
                  <input type="file" hidden accept="image/*,application/pdf"
                    onChange={(e) => setReceiptFile(e.target.files?.[0] || null)} />
                </Button>
              </Grid>
              <Grid item xs={12} sm={2}>
                <Button fullWidth variant="contained" disabled={saving || uploading || !claimForm.amount} onClick={handleClaim}>
                  {uploading ? "Uploading..." : saving ? "Saving..." : "Submit"}
                </Button>
              </Grid>
            </Grid>
          </Paper>

          {loading && claims.length === 0 ? (
            <PageLoader label="Loading expense claims..." />
          ) : (
          <TableContainer component={Paper}>
            <Table>
              <TableHead>
                <TableRow>
                  <TableCell>Date</TableCell>
                  <TableCell>Category</TableCell>
                  <TableCell>Party</TableCell>
                  <TableCell align="right">Amount</TableCell>
                  <TableCell>Receipt</TableCell>
                  <TableCell>Status</TableCell>
                  <TableCell>Payment</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {claims.map((c) => (
                  <TableRow key={c._id} hover>
                    <TableCell>{new Date(c.date).toLocaleDateString("en-IN")}</TableCell>
                    <TableCell><Chip size="small" label={c.category} /></TableCell>
                    <TableCell>{c.party?.name || "-"}</TableCell>
                    <TableCell align="right">₹{c.amount}</TableCell>
                    <TableCell>{c.receiptUrl ? <MLink href={c.receiptUrl} target="_blank" rel="noopener">View</MLink> : "-"}</TableCell>
                    <TableCell><Chip size="small" color={claimStatusColor[c.status]} label={c.status.replace("_", " ")} /></TableCell>
                    <TableCell>
                      {c.status !== "approved" ? (
                        <Typography variant="caption" color="text.secondary">-</Typography>
                      ) : c.paymentVoucher ? (
                        <Tooltip title={`Paid${c.paidAt ? " on " + new Date(c.paidAt).toLocaleDateString("en-IN") : ""}${c.paymentRemarks ? " - " + c.paymentRemarks : ""}`}>
                          <Chip size="small" color="success" label="Paid" />
                        </Tooltip>
                      ) : (
                        <Chip size="small" color="warning" label="Unpaid" />
                      )}
                    </TableCell>
                  </TableRow>
                ))}
                {claims.length === 0 && <TableRow><TableCell colSpan={7} align="center">No claims submitted yet</TableCell></TableRow>}
              </TableBody>
            </Table>
          </TableContainer>
          )}
        </>
      )}

      {visibleTabs[tab]?.key === "lookup" && (
        <>
          <Typography variant="body2" color="text.secondary" mb={2}>
            Look up any dealer - not just your own assigned ones - to check their outstanding,
            aging, and history before a visit or when covering for a colleague. Read-only.
          </Typography>
          <TextField
            fullWidth size="small" placeholder="Search by name or dealer code..." value={lookupSearch}
            onChange={(e) => setLookupSearch(e.target.value)} sx={{ mb: 2, maxWidth: 360 }}
            InputProps={{ startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> }}
          />
          {loading && parties.length === 0 ? (
            <PageLoader label="Loading dealers..." />
          ) : (
          <TableContainer component={Paper}>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Code</TableCell><TableCell>Name</TableCell><TableCell>Salesman</TableCell>
                  <TableCell align="right">Outstanding</TableCell><TableCell align="right">Actions</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {filteredParties.slice(0, 50).map((p) => (
                  <TableRow key={p._id} hover>
                    <TableCell>{p.dealerCode}</TableCell>
                    <TableCell>{p.name}</TableCell>
                    <TableCell>{p.salesman?.name || "-"}</TableCell>
                    <TableCell align="right">₹{(p.currentBalance || 0).toLocaleString("en-IN")}</TableCell>
                    <TableCell align="right">
                      <IconButton size="small" onClick={() => openLookup(p)}><VisibilityIcon fontSize="small" /></IconButton>
                    </TableCell>
                  </TableRow>
                ))}
                {filteredParties.length === 0 && <TableRow><TableCell colSpan={5} align="center">No dealers found</TableCell></TableRow>}
              </TableBody>
            </Table>
          </TableContainer>
          )}
        </>
      )}

      <Dialog open={!!lookupTarget} onClose={() => setLookupTarget(null)} fullWidth maxWidth="md">
        <DialogTitle>
          {lookupTarget?.name} - Dealer 360 (Read-only)
          <Typography variant="body2" color="text.secondary">{lookupTarget?.dealerCode}</Typography>
        </DialogTitle>
        {lookupSummary && (
          <Box px={3} pb={1} display="flex" gap={1} flexWrap="wrap">
            <Chip size="small" label={`Sales ₹${lookupSummary.totalSales.toLocaleString("en-IN")}`} />
            <Chip size="small" color="success" label={`Receipts ₹${lookupSummary.totalReceipts.toLocaleString("en-IN")}`} />
            <Chip size="small" color="primary" label={`Outstanding ₹${lookupSummary.currentOutstanding.toLocaleString("en-IN")}`} />
            {lookupSummary.overdueAmount !== undefined && (
              <Chip size="small" color={lookupSummary.overdueAmount > 0 ? "error" : "success"} label={`Overdue ₹${lookupSummary.overdueAmount.toLocaleString("en-IN")}`} />
            )}
          </Box>
        )}
        <Tabs value={lookupTab} onChange={(_, v) => setLookupTab(v)} sx={{ px: 3, borderBottom: 1, borderColor: "divider" }}>
          <Tab label="Ledger" /><Tab label="Aging" /><Tab label="History" />
        </Tabs>
        <DialogContent>
          {lookupLoading ? <PageLoader label="Loading dealer 360..." /> : (
          <>
          {lookupTab === 0 && (
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow><TableCell>Date</TableCell><TableCell>Type</TableCell><TableCell>Reference</TableCell><TableCell align="right">Amount</TableCell><TableCell align="right">Balance</TableCell></TableRow>
                </TableHead>
                <TableBody>
                  {lookupEvents.map((e, i) => (
                    <TableRow key={i} hover>
                      <TableCell>{new Date(e.date).toLocaleDateString("en-IN")}</TableCell>
                      <TableCell><Chip size="small" label={e.type.replace("_", " ")} /></TableCell>
                      <TableCell>{e.reference}</TableCell>
                      <TableCell align="right">{e.drCr === "debit" ? "+" : "-"}₹{e.amount.toLocaleString("en-IN")}</TableCell>
                      <TableCell align="right">₹{e.runningBalance.toLocaleString("en-IN")}</TableCell>
                    </TableRow>
                  ))}
                  {lookupEvents.length === 0 && <TableRow><TableCell colSpan={5} align="center">No transactions yet</TableCell></TableRow>}
                </TableBody>
              </Table>
            </TableContainer>
          )}
          {lookupTab === 1 && (
            <>
              <Box display="flex" gap={1} flexWrap="wrap" mb={2}>
                {lookupAging && Object.entries(lookupAging.buckets).map(([b, amt]) => (
                  <Chip key={b} size="small" label={`${b}: ₹${amt.toLocaleString("en-IN")}`} />
                ))}
              </Box>
              <TableContainer>
                <Table size="small">
                  <TableHead>
                    <TableRow><TableCell>Invoice</TableCell><TableCell align="right">Outstanding</TableCell><TableCell align="right">Days</TableCell><TableCell>Bucket</TableCell></TableRow>
                  </TableHead>
                  <TableBody>
                    {lookupAging?.invoices.map((inv, i) => (
                      <TableRow key={i} hover>
                        <TableCell>{inv.billNumber}</TableCell>
                        <TableCell align="right">₹{inv.outstandingAmount.toLocaleString("en-IN")}</TableCell>
                        <TableCell align="right">{inv.daysOverdue > 0 ? inv.daysOverdue : "-"}</TableCell>
                        <TableCell>{inv.bucket}</TableCell>
                      </TableRow>
                    ))}
                    {(!lookupAging || lookupAging.invoices.length === 0) && <TableRow><TableCell colSpan={4} align="center">No open invoices</TableCell></TableRow>}
                  </TableBody>
                </Table>
              </TableContainer>
            </>
          )}
          {lookupTab === 2 && (
            <>
              <Typography variant="subtitle2" fontWeight={700} mb={1}>Salesman Assignment History</Typography>
              {lookupHistory?.salesmanHistory.map((h, i) => (
                <Typography key={i} variant="body2" mb={0.5}>
                  {h.salesman?.name || "Unassigned"} - {new Date(h.assignedFrom).toLocaleDateString("en-IN")} to {h.assignedTo ? new Date(h.assignedTo).toLocaleDateString("en-IN") : "present"}
                </Typography>
              ))}
              <Divider sx={{ my: 2 }} />
              <Typography variant="subtitle2" fontWeight={700} mb={1}>Items Bought</Typography>
              <TableContainer>
                <Table size="small">
                  <TableHead><TableRow><TableCell>Item</TableCell><TableCell align="right">Qty</TableCell><TableCell align="right">Amount</TableCell></TableRow></TableHead>
                  <TableBody>
                    {lookupHistory?.itemsSummary.map((it, i) => (
                      <TableRow key={i}><TableCell>{it.name}</TableCell><TableCell align="right">{it.totalQty} {it.unit}</TableCell><TableCell align="right">₹{it.totalAmount.toLocaleString("en-IN")}</TableCell></TableRow>
                    ))}
                    {(!lookupHistory || lookupHistory.itemsSummary.length === 0) && <TableRow><TableCell colSpan={3} align="center">Nothing bought yet</TableCell></TableRow>}
                  </TableBody>
                </Table>
              </TableContainer>
            </>
          )}
          </>
          )}
        </DialogContent>
        <DialogActions><Button onClick={() => setLookupTarget(null)}>Close</Button></DialogActions>
      </Dialog>

      <Dialog open={assignDealerOpen} onClose={closeAssignDealer} fullWidth maxWidth="sm">
        <DialogTitle>Assign New Dealer</DialogTitle>
        <DialogContent>
          <Autocomplete
            sx={{ mt: 1, mb: 2 }}
            options={assignableDealers}
            getOptionLabel={(d) => `${d.name}${d.dealerCode ? ` (${d.dealerCode})` : ""}`}
            value={assignDealerTarget}
            onChange={(_, v) => setAssignDealerTarget(v)}
            renderInput={(params) => <TextField {...params} label="Dealer" placeholder="Search by name or code..." autoFocus />}
          />
          <TextField
            fullWidth multiline minRows={2} label="Reason" required
            value={assignDealerReason} onChange={(e) => setAssignDealerReason(e.target.value)}
            error={assignDealerReason.trim() === "" && assignDealerReason !== ""}
            helperText="Why are you taking on this dealer? (mandatory)"
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={closeAssignDealer}>Cancel</Button>
          <Button
            variant="contained" disabled={!assignDealerTarget || !assignDealerReason.trim() || assignDealerSaving}
            onClick={handleAssignDealer}
          >
            {assignDealerSaving ? "Assigning..." : "Assign"}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
