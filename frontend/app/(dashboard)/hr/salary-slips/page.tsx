"use client";

import { useEffect, useState } from "react";
import {
  Typography, Box, Grid, TextField, MenuItem, Button, Table, TableHead,
  TableRow, TableCell, TableBody, Paper, TableContainer, Link as MLink, Chip, Alert,
  Tooltip, Dialog, DialogTitle, DialogContent, DialogActions,
} from "@mui/material";
import api from "@/lib/api";
import PageLoader from "@/components/PageLoader";
import { useSnackbar } from "@/components/SnackbarProvider";
import { useAuthStore } from "@/store/authStore";

interface Employee { _id: string; name: string; overtimeRatePerHour?: number; }
interface AttendanceSummary { totalDays: number; presentDays: number; absentDays: number; leaveDays: number; overtimeHours: number; }
interface SalarySlipRow {
  _id: string; employee: { name: string }; month: number; year: number;
  netPay: number; pdfUrl?: string;
  paymentVoucher?: string; paidBy?: { name: string }; paidAt?: string; paymentRemarks?: string;
}

function PaymentCell({ s }: { s: SalarySlipRow }) {
  return s.paymentVoucher ? (
    <Tooltip title={`Paid by ${s.paidBy?.name || "-"}${s.paidAt ? " on " + new Date(s.paidAt).toLocaleDateString("en-IN") : ""}${s.paymentRemarks ? " - " + s.paymentRemarks : ""}`}>
      <Chip size="small" color="success" label="Paid" />
    </Tooltip>
  ) : (
    <Chip size="small" color="warning" label="Unpaid" />
  );
}
interface AdvanceTxn {
  _id: string; type: "advance" | "recovery"; amount: number; date: string; remarks?: string;
}

const now = new Date();

// A self-scoped caller (employee/salesman) always gets forced to their OWN slips by the
// backend (see backend/src/utils/ownershipScope.js) - no employee picker, no Generate
// control (that stays admin-only), just their own history with the same working PDF link.
function MyPayslipsView() {
  const [slips, setSlips] = useState<SalarySlipRow[]>([]);
  const [advanceHistory, setAdvanceHistory] = useState<AdvanceTxn[]>([]);
  const [advanceOutstanding, setAdvanceOutstanding] = useState(0);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const [slipsRes, advRes] = await Promise.all([
        api.get("/salary-slips"),
        api.get("/employee-advances"), // self-scoped - backend forces this to the caller's own employee id
      ]);
      setSlips(slipsRes.data);
      setAdvanceHistory(advRes.data.transactions || []);
      setAdvanceOutstanding(advRes.data.outstanding || 0);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  return (
    <>
      <Typography variant="h5" fontWeight={700} mb={3}>My Salary Slips</Typography>

      {loading && slips.length === 0 ? (
        <Paper><PageLoader label="Loading your salary slips..." /></Paper>
      ) : (
        <>
          <TableContainer component={Paper} sx={{ mb: 3 }}>
            <Table>
              <TableHead>
                <TableRow>
                  <TableCell>Month/Year</TableCell>
                  <TableCell align="right">Net Pay</TableCell>
                  <TableCell>Payment</TableCell>
                  <TableCell>Slip</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {slips.map((s) => (
                  <TableRow key={s._id} hover>
                    <TableCell>{s.month}/{s.year}</TableCell>
                    <TableCell align="right">₹{s.netPay.toLocaleString("en-IN")}</TableCell>
                    <TableCell><PaymentCell s={s} /></TableCell>
                    <TableCell>
                      {s.pdfUrl ? <MLink href={s.pdfUrl} target="_blank" rel="noopener">Download PDF</MLink> : "-"}
                    </TableCell>
                  </TableRow>
                ))}
                {slips.length === 0 && (
                  <TableRow><TableCell colSpan={4} align="center">No salary slips generated yet</TableCell></TableRow>
                )}
              </TableBody>
            </Table>
          </TableContainer>

          <Typography variant="h6" fontWeight={700} mb={1}>My Advances</Typography>
          <Box sx={{ bgcolor: "#f4f7f4", borderRadius: 1, p: 1.5, mb: 2, maxWidth: 280 }}>
            <Typography variant="body2" color="text.secondary">Outstanding Balance</Typography>
            <Typography variant="h6" fontWeight={700}>₹{advanceOutstanding.toLocaleString("en-IN")}</Typography>
          </Box>
          <TableContainer component={Paper}>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Date</TableCell><TableCell>Type</TableCell>
                  <TableCell align="right">Amount</TableCell><TableCell>Remarks</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {advanceHistory.map((t) => (
                  <TableRow key={t._id} hover>
                    <TableCell>{new Date(t.date).toLocaleDateString("en-IN")}</TableCell>
                    <TableCell>
                      <Chip size="small" label={t.type === "advance" ? "Advance Given" : "Recovered"}
                        color={t.type === "advance" ? "warning" : "success"} />
                    </TableCell>
                    <TableCell align="right">₹{t.amount.toLocaleString("en-IN")}</TableCell>
                    <TableCell>{t.remarks || "-"}</TableCell>
                  </TableRow>
                ))}
                {advanceHistory.length === 0 && (
                  <TableRow><TableCell colSpan={4} align="center">No advances yet</TableCell></TableRow>
                )}
              </TableBody>
            </Table>
          </TableContainer>
        </>
      )}
    </>
  );
}

function AdminSalarySlipsView() {
  const { showMessage } = useSnackbar();
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [slips, setSlips] = useState<SalarySlipRow[]>([]);
  const [form, setForm] = useState({ employee: "", month: now.getMonth() + 1, year: now.getFullYear(), overtimeRatePerHour: "0", recoveryAmount: "0" });
  const [generating, setGenerating] = useState(false);
  const [loading, setLoading] = useState(true);
  const [outstanding, setOutstanding] = useState<number | null>(null);
  const [summary, setSummary] = useState<AttendanceSummary | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [paidFilter, setPaidFilter] = useState("");
  const [payDialog, setPayDialog] = useState<SalarySlipRow | null>(null);
  const [payRemarks, setPayRemarks] = useState("");
  const [payBusy, setPayBusy] = useState(false);

  const loadData = async () => {
    setLoading(true);
    try {
      const [empRes, slipRes] = await Promise.all([
        api.get("/employees"),
        api.get("/salary-slips"),
      ]);
      setEmployees(empRes.data);
      setSlips(slipRes.data);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadData(); }, []);

  // Whenever the selected employee changes, look up their current outstanding advance so the
  // Recovery Amount field can default sensibly instead of the admin having to go check the
  // Employees > Advances dialog separately. Also pre-fill the OT rate from that employee's
  // own stored default (Employee.overtimeRatePerHour) - still editable below for a genuine
  // one-off month, but this means a forgotten-rate month can no longer happen by default.
  useEffect(() => {
    if (!form.employee) { setOutstanding(null); return; }
    let cancelled = false;
    api.get("/employee-advances", { params: { employee: form.employee } }).then((res) => {
      if (cancelled) return;
      const amount = res.data.outstanding || 0;
      setOutstanding(amount);
      setForm((f) => ({ ...f, recoveryAmount: String(amount) }));
    });
    const emp = employees.find((e) => e._id === form.employee);
    setForm((f) => ({ ...f, overtimeRatePerHour: String(emp?.overtimeRatePerHour || 0) }));
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.employee]);

  // Whenever employee/month/year changes, show that period's actual attendance - present
  // days and overtime hours ALREADY logged - so the admin generates with eyes open instead
  // of guessing blind. Also where the "rate is 0 but overtime hours exist" warning below is
  // computed from.
  useEffect(() => {
    if (!form.employee || !form.month || !form.year) { setSummary(null); return; }
    let cancelled = false;
    setSummaryLoading(true);
    api.get("/attendance/summary", { params: { employee: form.employee, month: form.month, year: form.year } })
      .then((res) => { if (!cancelled) setSummary(res.data); })
      .finally(() => { if (!cancelled) setSummaryLoading(false); });
    return () => { cancelled = true; };
  }, [form.employee, form.month, form.year]);

  const forgottenOvertimeRate = !!summary && summary.overtimeHours > 0 && Number(form.overtimeRatePerHour || 0) === 0;

  const handleGenerate = async () => {
    setGenerating(true);
    try {
      const res = await api.post("/salary-slips/generate", {
        employee: form.employee,
        month: Number(form.month),
        year: Number(form.year),
        overtimeRatePerHour: Number(form.overtimeRatePerHour || 0),
        recoveryAmount: Number(form.recoveryAmount || 0),
      });
      const applied = res.data?.advanceRecoveryApplied || 0;
      const requested = Number(form.recoveryAmount || 0);
      if (applied > 0) {
        const cappedNote = applied < requested ? ` (capped from the requested ₹${requested.toLocaleString("en-IN")} - can't exceed outstanding balance or push net pay below zero)` : "";
        showMessage(`Salary slip generated. ₹${applied.toLocaleString("en-IN")} advance recovered${cappedNote}. Remaining outstanding: ₹${(res.data?.advanceOutstandingAfter || 0).toLocaleString("en-IN")}.`, "success");
      } else {
        showMessage("Salary slip generated.", "success");
      }
      await loadData();
    } finally {
      setGenerating(false);
    }
  };

  const markPaid = async () => {
    if (!payDialog) return;
    setPayBusy(true);
    try {
      await api.put(`/salary-slips/${payDialog._id}/pay`, { remarks: payRemarks || undefined });
      showMessage("Salary slip marked as paid", "success");
      setPayDialog(null);
      setPayRemarks("");
      await loadData();
    } catch {
      showMessage("Could not mark this slip as paid", "error");
    } finally {
      setPayBusy(false);
    }
  };

  const filteredSlips = slips.filter((s) => {
    if (paidFilter === "paid" && !s.paymentVoucher) return false;
    if (paidFilter === "unpaid" && s.paymentVoucher) return false;
    return true;
  });

  return (
    <>
      <Typography variant="h5" fontWeight={700} mb={3}>Salary Slips</Typography>

      <Paper sx={{ p: 3, mb: 3 }}>
        <Grid container spacing={2} alignItems="center">
          <Grid item xs={12} sm={4}>
            <TextField select fullWidth label="Employee" value={form.employee}
              onChange={(e) => setForm({ ...form, employee: e.target.value })}>
              {employees.map((e) => <MenuItem key={e._id} value={e._id}>{e.name}</MenuItem>)}
            </TextField>
          </Grid>
          <Grid item xs={6} sm={2}>
            <TextField fullWidth type="number" label="Month" inputProps={{ min: 1, max: 12 }}
              value={form.month} onChange={(e) => setForm({ ...form, month: Number(e.target.value) })} />
          </Grid>
          <Grid item xs={6} sm={2}>
            <TextField fullWidth type="number" label="Year" value={form.year}
              onChange={(e) => setForm({ ...form, year: Number(e.target.value) })} />
          </Grid>
          <Grid item xs={6} sm={2}>
            <TextField fullWidth type="number" label="OT Rate/hr" value={form.overtimeRatePerHour}
              onChange={(e) => setForm({ ...form, overtimeRatePerHour: e.target.value })} />
          </Grid>
          <Grid item xs={6} sm={2}>
            <Button fullWidth variant="contained" disabled={generating || !form.employee} onClick={handleGenerate}>
              {generating ? "Generating..." : "Generate"}
            </Button>
          </Grid>
          {form.employee && outstanding !== null && outstanding > 0 && (
            <Grid item xs={12} sm={4}>
              <TextField fullWidth type="number" label="Advance Recovery Amount" value={form.recoveryAmount}
                helperText={`Outstanding balance: ₹${outstanding.toLocaleString("en-IN")}. Set to 0 to skip recovery this month.`}
                onChange={(e) => setForm({ ...form, recoveryAmount: e.target.value })} />
            </Grid>
          )}
        </Grid>

        {/* This period's actual attendance - shown BEFORE generating, not discovered after,
            so the admin isn't setting an OT rate (or skipping it) blind. */}
        {form.employee && (
          summaryLoading ? (
            <Box mt={2}><PageLoader label="Loading this period's attendance..." minHeight={60} /></Box>
          ) : summary ? (
            <Box mt={2} display="flex" gap={1} flexWrap="wrap" alignItems="center">
              <Chip size="small" label={`Present: ${summary.presentDays}/${summary.totalDays} days`} />
              <Chip size="small" label={`Absent: ${summary.absentDays}`} />
              <Chip size="small" label={`Leave: ${summary.leaveDays}`} />
              <Chip size="small" color={summary.overtimeHours > 0 ? "warning" : "default"}
                label={`Overtime logged: ${summary.overtimeHours} hrs`} />
            </Box>
          ) : null
        )}
        {forgottenOvertimeRate && (
          <Alert severity="warning" sx={{ mt: 2 }}>
            Is employee ne is mahine {summary?.overtimeHours} overtime ghante kiye hain, par OT Rate abhi 0 hai -
            overtime ka paisa ₹0 milega. Rate daal do agar overtime pay karna hai.
          </Alert>
        )}
      </Paper>

      <TextField select size="small" label="Payment" value={paidFilter}
        onChange={(e) => setPaidFilter(e.target.value)} sx={{ minWidth: 160, mb: 2 }}>
        <MenuItem value="">All</MenuItem>
        <MenuItem value="paid">Paid</MenuItem>
        <MenuItem value="unpaid">Unpaid</MenuItem>
      </TextField>

      {loading && slips.length === 0 ? (
        <Paper><PageLoader label="Loading salary slips..." /></Paper>
      ) : (
        <TableContainer component={Paper}>
          <Table>
            <TableHead>
              <TableRow>
                <TableCell>Employee</TableCell>
                <TableCell>Month/Year</TableCell>
                <TableCell align="right">Net Pay</TableCell>
                <TableCell>Payment</TableCell>
                <TableCell>Slip</TableCell>
                <TableCell align="right">Action</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {filteredSlips.map((s) => (
                <TableRow key={s._id} hover>
                  <TableCell>{s.employee?.name}</TableCell>
                  <TableCell>{s.month}/{s.year}</TableCell>
                  <TableCell align="right">₹{s.netPay.toLocaleString("en-IN")}</TableCell>
                  <TableCell><PaymentCell s={s} /></TableCell>
                  <TableCell>
                    {s.pdfUrl ? <MLink href={s.pdfUrl} target="_blank" rel="noopener">Download PDF</MLink> : "-"}
                  </TableCell>
                  <TableCell align="right">
                    {!s.paymentVoucher && (
                      <Button size="small" variant="outlined" onClick={() => setPayDialog(s)}>Mark Paid</Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
              {filteredSlips.length === 0 && (
                <TableRow><TableCell colSpan={6} align="center">No salary slips match these filters</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </TableContainer>
      )}

      <Typography variant="body2" color="text.secondary" mt={3}>
        Generating pulls attendance for that month, computes pay, renders a PDF, and uploads
        it to Cloudinary (see backend <code>salarySlipController.generateSalarySlip</code>).
        Mark attendance for the employee first via the Attendance screen.
      </Typography>

      <Dialog open={!!payDialog} onClose={() => setPayDialog(null)} fullWidth maxWidth="xs">
        <DialogTitle>Mark Salary Slip as Paid</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary" mb={2}>
            {payDialog?.employee?.name} - {payDialog?.month}/{payDialog?.year} - ₹{payDialog?.netPay.toLocaleString("en-IN")}.
            This will post a Cash payment voucher and cannot be undone from here.
          </Typography>
          <TextField fullWidth multiline minRows={2} label="Remarks (optional)" value={payRemarks}
            onChange={(e) => setPayRemarks(e.target.value)} placeholder="e.g. Paid by bank transfer" />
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

const SELF_SERVICE_ROLES = ["employee", "salesman"];

export default function SalarySlipsPage() {
  const { user } = useAuthStore();
  if (user && SELF_SERVICE_ROLES.includes(user.role)) return <MyPayslipsView />;
  return <AdminSalarySlipsView />;
}
