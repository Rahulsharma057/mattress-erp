"use client";

import { useEffect, useState } from "react";
import {
  Typography, Box, Grid, TextField, MenuItem, Button, Table, TableHead,
  TableRow, TableCell, TableBody, Paper, TableContainer, Chip,
} from "@mui/material";
import api from "@/lib/api";
import PageLoader from "@/components/PageLoader";
import { useAuthStore } from "@/store/authStore";

interface Employee { _id: string; name: string; }
interface AttendanceLog {
  _id: string;
  employee: { _id: string; name: string };
  date: string;
  status: string;
  shift?: string;
  checkIn?: string;
  checkOut?: string;
  workingHours?: number;
  overtimeHours: number;
}

const todayStr = () => new Date().toISOString().slice(0, 10);
const firstOfMonthStr = () => { const d = new Date(); d.setDate(1); return d.toISOString().slice(0, 10); };

const statusColor: Record<string, "success" | "error" | "warning" | "default"> = {
  present: "success", absent: "error", half_day: "warning", leave: "default", holiday: "default",
};

// A self-scoped caller (employee/salesman) always gets forced to their OWN attendance by the
// backend (see backend/src/utils/ownershipScope.js) regardless of any params sent here - this
// is a plain read-only history view, with no employee picker and no mark controls, for exactly
// that reason: there's nothing else for them to pick.
function MyAttendanceView() {
  const [range, setRange] = useState({ from: firstOfMonthStr(), to: todayStr() });
  const [logs, setLogs] = useState<AttendanceLog[]>([]);
  const [loading, setLoading] = useState(true);

  const load = async (from: string, to: string) => {
    setLoading(true);
    try {
      setLogs((await api.get("/attendance", { params: { from, to } })).data);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(range.from, range.to); }, []);

  return (
    <>
      <Typography variant="h5" fontWeight={700} mb={3}>My Attendance</Typography>

      <Paper sx={{ p: 3, mb: 3 }}>
        <Grid container spacing={2} alignItems="center">
          <Grid item xs={12} sm={4}>
            <TextField type="date" fullWidth label="From" InputLabelProps={{ shrink: true }}
              value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} />
          </Grid>
          <Grid item xs={12} sm={4}>
            <TextField type="date" fullWidth label="To" InputLabelProps={{ shrink: true }}
              value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} />
          </Grid>
          <Grid item xs={12} sm={4}>
            <Button fullWidth variant="contained" onClick={() => load(range.from, range.to)}>View</Button>
          </Grid>
        </Grid>
      </Paper>

      {loading && logs.length === 0 ? (
        <Paper><PageLoader label="Loading your attendance..." /></Paper>
      ) : (
        <TableContainer component={Paper}>
          <Table>
            <TableHead>
              <TableRow>
                <TableCell>Date</TableCell>
                <TableCell>Status</TableCell>
                <TableCell>Shift</TableCell>
                <TableCell align="right">Working Hours</TableCell>
                <TableCell align="right">Overtime (hrs)</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {logs.map((l) => (
                <TableRow key={l._id} hover>
                  <TableCell>{new Date(l.date).toLocaleDateString("en-IN")}</TableCell>
                  <TableCell><Chip size="small" color={statusColor[l.status]} label={l.status} /></TableCell>
                  <TableCell>{l.shift || "-"}</TableCell>
                  <TableCell align="right">{l.workingHours || 0}</TableCell>
                  <TableCell align="right">{l.overtimeHours || 0}</TableCell>
                </TableRow>
              ))}
              {logs.length === 0 && (
                <TableRow><TableCell colSpan={5} align="center">No attendance marked for this range yet</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </TableContainer>
      )}
    </>
  );
}

const emptyForm = { employee: "", date: todayStr(), status: "present", workingHours: 8, overtimeHours: 0 };

function AdminAttendanceView() {
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [logs, setLogs] = useState<AttendanceLog[]>([]);
  const [range, setRange] = useState({ from: todayStr(), to: todayStr() });
  const [form, setForm] = useState(emptyForm);
  // Set while editing an already-marked day - employee/date are then locked (they're the
  // record's identity) and the Mark button becomes an Update that edits that same day in
  // place, e.g. to add overtime hours that were only found out about later.
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);

  const loadData = async (from = range.from, to = range.to) => {
    setLoading(true);
    try {
      const [empRes, logRes] = await Promise.all([
        api.get("/employees"),
        api.get("/attendance", { params: { from, to } }),
      ]);
      setEmployees(empRes.data);
      setLogs(logRes.data);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadData(); }, []);

  const handleMark = async () => {
    setSaving(true);
    try {
      await api.post("/attendance", form);
      setEditingId(null);
      setForm(emptyForm);
      await loadData();
    } finally {
      setSaving(false);
    }
  };

  const startEdit = (log: AttendanceLog) => {
    setEditingId(log._id);
    setForm({
      employee: log.employee._id, date: log.date.slice(0, 10), status: log.status,
      workingHours: log.workingHours || 0, overtimeHours: log.overtimeHours || 0,
    });
  };

  const cancelEdit = () => { setEditingId(null); setForm(emptyForm); };

  return (
    <>
      <Typography variant="h5" fontWeight={700} mb={3}>Attendance - Daily Entry</Typography>

      <Paper sx={{ p: 3, mb: 3 }}>
        {editingId && (
          <Typography variant="body2" color="warning.main" mb={2}>
            Editing {form.employee && employees.find((e) => e._id === form.employee)?.name}&apos;s entry for{" "}
            {new Date(form.date).toLocaleDateString("en-IN")} - change the values and Update, or Cancel.
          </Typography>
        )}
        <Grid container spacing={2} alignItems="center">
          <Grid item xs={12} sm={3}>
            <TextField select fullWidth label="Employee" value={form.employee} disabled={!!editingId}
              onChange={(e) => setForm({ ...form, employee: e.target.value })}>
              {employees.map((e) => <MenuItem key={e._id} value={e._id}>{e.name}</MenuItem>)}
            </TextField>
          </Grid>
          <Grid item xs={6} sm={2}>
            <TextField type="date" fullWidth label="Date" InputLabelProps={{ shrink: true }} disabled={!!editingId}
              value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
          </Grid>
          <Grid item xs={6} sm={2}>
            <TextField select fullWidth label="Status" value={form.status}
              onChange={(e) => setForm({ ...form, status: e.target.value })}>
              <MenuItem value="present">Present</MenuItem>
              <MenuItem value="absent">Absent</MenuItem>
              <MenuItem value="half_day">Half Day</MenuItem>
              <MenuItem value="leave">Leave</MenuItem>
              <MenuItem value="holiday">Holiday</MenuItem>
            </TextField>
          </Grid>
          <Grid item xs={6} sm={2}>
            <TextField type="number" fullWidth label="Working Hours" value={form.workingHours}
              onChange={(e) => setForm({ ...form, workingHours: Number(e.target.value) })} />
          </Grid>
          <Grid item xs={6} sm={2}>
            <TextField type="number" fullWidth label="Overtime (hrs)" value={form.overtimeHours}
              onChange={(e) => setForm({ ...form, overtimeHours: Number(e.target.value) })} />
          </Grid>
          <Grid item xs={12} sm={1}>
            <Button fullWidth variant="contained" disabled={saving || !form.employee} onClick={handleMark}>
              {saving ? "..." : editingId ? "Update" : "Mark"}
            </Button>
          </Grid>
          {editingId && (
            <Grid item xs={12}>
              <Button size="small" color="inherit" onClick={cancelEdit}>Cancel edit</Button>
            </Grid>
          )}
        </Grid>
      </Paper>

      <Paper sx={{ p: 2, mb: 2 }}>
        <Grid container spacing={2} alignItems="center">
          <Grid item xs={12} sm={4}>
            <TextField type="date" fullWidth size="small" label="From" InputLabelProps={{ shrink: true }}
              value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} />
          </Grid>
          <Grid item xs={12} sm={4}>
            <TextField type="date" fullWidth size="small" label="To" InputLabelProps={{ shrink: true }}
              value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} />
          </Grid>
          <Grid item xs={12} sm={4}>
            <Button fullWidth variant="outlined" onClick={() => loadData(range.from, range.to)}>View</Button>
          </Grid>
        </Grid>
      </Paper>

      <Typography variant="subtitle1" fontWeight={600} mb={1}>Log</Typography>
      {loading && logs.length === 0 ? (
        <Paper><PageLoader label="Loading attendance..." /></Paper>
      ) : (
        <TableContainer component={Paper}>
          <Table>
            <TableHead>
              <TableRow>
                <TableCell>Date</TableCell>
                <TableCell>Employee</TableCell>
                <TableCell>Status</TableCell>
                <TableCell align="right">Working Hours</TableCell>
                <TableCell align="right">Overtime (hrs)</TableCell>
                <TableCell align="right">Edit</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {logs.map((l) => (
                <TableRow key={l._id} hover>
                  <TableCell>{new Date(l.date).toLocaleDateString("en-IN")}</TableCell>
                  <TableCell>{l.employee?.name}</TableCell>
                  <TableCell><Chip size="small" color={statusColor[l.status]} label={l.status} /></TableCell>
                  <TableCell align="right">{l.workingHours || 0}</TableCell>
                  <TableCell align="right">{l.overtimeHours || 0}</TableCell>
                  <TableCell align="right">
                    <Button size="small" onClick={() => startEdit(l)}>Edit</Button>
                  </TableCell>
                </TableRow>
              ))}
              {logs.length === 0 && (
                <TableRow><TableCell colSpan={6} align="center">No entries marked for this range yet</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </TableContainer>
      )}

      <Typography variant="body2" color="text.secondary" mt={3}>
        Monthly summary (present days, overtime hours) feeds Salary Slip generation automatically -
        see the Salary Slips screen, which shows this period&apos;s summary before you generate.
      </Typography>
    </>
  );
}

const SELF_SERVICE_ROLES = ["employee", "salesman"];

export default function AttendancePage() {
  const { user } = useAuthStore();
  if (user && SELF_SERVICE_ROLES.includes(user.role)) return <MyAttendanceView />;
  return <AdminAttendanceView />;
}
