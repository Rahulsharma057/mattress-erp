"use client";

import { useEffect, useState } from "react";
import {
  Typography, Box, Table, TableHead, TableRow, TableCell, TableBody,
  Paper, TableContainer, Chip, Button, Stepper, Step, StepLabel, TextField,
  MenuItem, Tooltip, Dialog, DialogTitle, DialogContent, DialogActions,
} from "@mui/material";
import api from "@/lib/api";
import { useAuthStore } from "@/store/authStore";
import PageLoader from "@/components/PageLoader";
import { useSnackbar } from "@/components/SnackbarProvider";

interface Claim {
  _id: string;
  salesman: { _id: string; name: string };
  date: string;
  category: string;
  amount: number;
  status: "pending" | "admin_approved" | "approved" | "rejected";
  remarks?: string;
  receiptUrl?: string;
  paymentVoucher?: string;
  paidBy?: { name: string };
  paidAt?: string;
  paymentRemarks?: string;
}

const STAGES = ["pending", "admin_approved", "approved"];
const statusColor: Record<string, "warning" | "info" | "success" | "error"> = {
  pending: "warning", admin_approved: "info", approved: "success", rejected: "error",
};

export default function ExpenseApprovalsPage() {
  const { user } = useAuthStore();
  const { showMessage } = useSnackbar();
  const [claims, setClaims] = useState<Claim[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState("");
  const [salesmanFilter, setSalesmanFilter] = useState("");
  const [paidFilter, setPaidFilter] = useState("");
  const [payDialog, setPayDialog] = useState<Claim | null>(null);
  const [payRemarks, setPayRemarks] = useState("");
  const [payBusy, setPayBusy] = useState(false);

  const loadData = async () => {
    setLoading(true);
    try {
      setClaims((await api.get("/salesman/expense-claims")).data);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { loadData(); }, []);

  const act = async (id: string, status: "approved" | "rejected") => {
    setBusyId(id);
    try {
      await api.put(`/salesman/expense-claims/${id}/review`, { status });
      await loadData();
    } finally {
      setBusyId(null);
    }
  };

  const markPaid = async () => {
    if (!payDialog) return;
    setPayBusy(true);
    try {
      await api.put(`/salesman/expense-claims/${payDialog._id}/pay`, { remarks: payRemarks || undefined });
      showMessage("Claim marked as paid", "success");
      setPayDialog(null);
      setPayRemarks("");
      await loadData();
    } catch {
      showMessage("Could not mark this claim as paid", "error");
    } finally {
      setPayBusy(false);
    }
  };

  // What this logged-in role can currently do for a given claim
  const canAct = (claim: Claim) => {
    if (claim.status === "approved" || claim.status === "rejected") return false;
    if (user?.role === "admin") return claim.status === "pending";
    if (user?.role === "super_admin") return true; // super_admin can act at either stage
    return false;
  };
  const approveLabel = (claim: Claim) =>
    user?.role === "admin" ? "Admin Approve" : claim.status === "pending" ? "Approve (both stages)" : "Final Approve";

  const salesmenOptions = Array.from(
    new Map(claims.filter((c) => c.salesman?._id).map((c) => [c.salesman._id, c.salesman])).values()
  );

  const filteredClaims = claims.filter((c) => {
    if (statusFilter && c.status !== statusFilter) return false;
    if (salesmanFilter && c.salesman?._id !== salesmanFilter) return false;
    if (paidFilter === "paid" && !c.paymentVoucher) return false;
    if (paidFilter === "unpaid" && !(c.status === "approved" && !c.paymentVoucher)) return false;
    return true;
  });

  return (
    <>
      <Typography variant="h5" fontWeight={700} mb={1}>Expense Approvals</Typography>
      <Typography variant="body2" color="text.secondary" mb={3}>
        Every claim needs Admin approval first, then Super Admin final approval (Super Admin can
        do both in one go if Admin hasn&apos;t acted yet). Payment is a separate step - once a
        claim is fully approved, mark it Paid to post the Cash voucher.
      </Typography>

      <Box display="flex" gap={2} mb={2} flexWrap="wrap">
        <TextField select size="small" label="Status" value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)} sx={{ minWidth: 160 }}>
          <MenuItem value="">All Statuses</MenuItem>
          <MenuItem value="pending">Pending</MenuItem>
          <MenuItem value="admin_approved">Admin Approved</MenuItem>
          <MenuItem value="approved">Approved</MenuItem>
          <MenuItem value="rejected">Rejected</MenuItem>
        </TextField>
        <TextField select size="small" label="Salesman" value={salesmanFilter}
          onChange={(e) => setSalesmanFilter(e.target.value)} sx={{ minWidth: 180 }}>
          <MenuItem value="">All Salesmen</MenuItem>
          {salesmenOptions.map((s) => <MenuItem key={s._id} value={s._id}>{s.name}</MenuItem>)}
        </TextField>
        <TextField select size="small" label="Payment" value={paidFilter}
          onChange={(e) => setPaidFilter(e.target.value)} sx={{ minWidth: 160 }}>
          <MenuItem value="">All</MenuItem>
          <MenuItem value="paid">Paid</MenuItem>
          <MenuItem value="unpaid">Unpaid (approved)</MenuItem>
        </TextField>
      </Box>

      {loading && claims.length === 0 ? (
        <Paper><PageLoader label="Loading expense claims..." /></Paper>
      ) : (
      <TableContainer component={Paper}>
        <Table>
          <TableHead>
            <TableRow>
              <TableCell>Salesman</TableCell>
              <TableCell>Category</TableCell>
              <TableCell align="right">Amount</TableCell>
              <TableCell>Stage</TableCell>
              <TableCell>Status</TableCell>
              <TableCell>Payment</TableCell>
              <TableCell align="right">Action</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {filteredClaims.map((c) => (
              <TableRow key={c._id} hover>
                <TableCell>{c.salesman?.name}</TableCell>
                <TableCell><Chip size="small" label={c.category} /></TableCell>
                <TableCell align="right">₹{c.amount}</TableCell>
                <TableCell sx={{ minWidth: 220 }}>
                  {c.status === "rejected" ? (
                    <Chip size="small" color="error" label="Rejected" />
                  ) : (
                    <Stepper activeStep={STAGES.indexOf(c.status)} alternativeLabel sx={{ "& .MuiStepLabel-label": { fontSize: 11 } }}>
                      <Step><StepLabel>Submitted</StepLabel></Step>
                      <Step><StepLabel>Admin</StepLabel></Step>
                      <Step><StepLabel>Super Admin</StepLabel></Step>
                    </Stepper>
                  )}
                </TableCell>
                <TableCell><Chip size="small" color={statusColor[c.status]} label={c.status.replace("_", " ")} /></TableCell>
                <TableCell>
                  {c.status !== "approved" ? (
                    <Typography variant="caption" color="text.secondary">-</Typography>
                  ) : c.paymentVoucher ? (
                    <Tooltip title={`Paid by ${c.paidBy?.name || "-"}${c.paidAt ? " on " + new Date(c.paidAt).toLocaleDateString("en-IN") : ""}${c.paymentRemarks ? " - " + c.paymentRemarks : ""}`}>
                      <Chip size="small" color="success" label="Paid" />
                    </Tooltip>
                  ) : (
                    <Chip size="small" color="warning" label="Unpaid" />
                  )}
                </TableCell>
                <TableCell align="right">
                  <Box display="flex" flexDirection="column" gap={0.5} alignItems="flex-end">
                    {canAct(c) && (
                      <Box display="flex" gap={1}>
                        <Button size="small" variant="contained" disabled={busyId === c._id} onClick={() => act(c._id, "approved")}>
                          {approveLabel(c)}
                        </Button>
                        <Button size="small" color="error" disabled={busyId === c._id} onClick={() => act(c._id, "rejected")}>
                          Reject
                        </Button>
                      </Box>
                    )}
                    {c.status === "approved" && !c.paymentVoucher && (
                      <Button size="small" variant="outlined" onClick={() => setPayDialog(c)}>Mark Paid</Button>
                    )}
                    {!canAct(c) && !(c.status === "approved" && !c.paymentVoucher) && (
                      <Typography variant="caption" color="text.secondary">
                        {c.status === "approved" ? "Fully approved" : c.status === "rejected" ? "-" : "Waiting on Admin"}
                      </Typography>
                    )}
                  </Box>
                </TableCell>
              </TableRow>
            ))}
            {filteredClaims.length === 0 && <TableRow><TableCell colSpan={7} align="center">No expense claims match these filters</TableCell></TableRow>}
          </TableBody>
        </Table>
      </TableContainer>
      )}

      <Dialog open={!!payDialog} onClose={() => setPayDialog(null)} fullWidth maxWidth="xs">
        <DialogTitle>Mark Claim as Paid</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary" mb={2}>
            {payDialog?.salesman?.name} - ₹{payDialog?.amount} ({payDialog?.category}). This will
            post a Cash payment voucher and cannot be undone from here.
          </Typography>
          <TextField fullWidth multiline minRows={2} label="Remarks (optional)" value={payRemarks}
            onChange={(e) => setPayRemarks(e.target.value)} placeholder="e.g. Paid by cash at office" />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setPayDialog(null)} disabled={payBusy}>Cancel</Button>
          <Button variant="contained" onClick={markPaid} disabled={payBusy}>
            {payBusy ? "Marking Paid..." : "Mark Paid"}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
