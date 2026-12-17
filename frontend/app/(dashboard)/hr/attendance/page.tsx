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
                <TableCell align="right">Overtime (hrs)</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {logs.map((l) => (
                <TableRow key={l._id} hover>
                  <TableCell>{new Date(l.date).toLocaleDateString("en-IN")}</TableCell>
                  <TableCell><Chip size="small" color={statusColor[l.status]} label={l.status} /></TableCell>
                  <TableCell>{l.shift || "-"}</TableCell>
                  <TableCell align="right">{l.overtimeHours || 0}</TableCell>
                </TableRow>
              ))}
              {logs.length === 0 && (
                <TableRow><TableCell colSpan={4} align="center">No attendance marked for this range yet</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </TableContainer>
      )}
    </>
  );
}

function AdminAttendanceView() {
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [logs, setLogs] = useState<AttendanceLog[]>([]);
  const [form, setForm] = useState({ employee: "", date: todayStr(), status: "present", overtimeHours: 0 });
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);

  const loadData = async () => {
    setLoading(true);
    try {
      const [empRes, logRes] = await Promise.all([
        api.get("/employees"),
        api.get("/attendance", { params: { from: todayStr(), to: todayStr() } }),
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
      await loadData();
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Typography variant="h5" fontWeight={700} mb={3}>Attendance - Daily Entry</Typography>

      <Paper sx={{ p: 3, mb: 3 }}>
        <Grid container spacing={2} alignItems="center">
          <Grid item xs={12} sm={4}>
            <TextField select fullWidth label="Employee" value={form.employee}
              onChange={(e) => setForm({ ...form, employee: e.target.value })}>
              {employees.map((e) => <MenuItem key={e._id} value={e._id}>{e.name}</MenuItem>)}
            </TextField>
          </Grid>
          <Grid item xs={12} sm={3}>
            <TextField type="date" fullWidth label="Date" InputLabelProps={{ shrink: true }}
              value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
          </Grid>
          <Grid item xs={12} sm={3}>
            <TextField select fullWidth label="Status" value={form.status}
              onChange={(e) => setForm({ ...form, status: e.target.value })}>
              <MenuItem value="present">Present</MenuItem>
              <MenuItem value="absent">Absent</MenuItem>
              <MenuItem value="half_day">Half Day</MenuItem>
              <MenuItem value="leave">Leave</MenuItem>
              <MenuItem value="holiday">Holiday</MenuItem>
            </TextField>
          </Grid>
          <Grid item xs={12} sm={2}>
            <Button fullWidth variant="contained" disabled={saving || !form.employee} onClick={handleMark}>
              {saving ? "Saving..." : "Mark"}
            </Button>
          </Grid>
        </Grid>
      </Paper>

      <Typography variant="subtitle1" fontWeight={600} mb={1}>Today's Log</Typography>
      {loading && logs.length === 0 ? (
        <Paper><PageLoader label="Loading attendance..." /></Paper>
      ) : (
        <TableContainer component={Paper}>
          <Table>
            <TableHead>
              <TableRow>
                <TableCell>Employee</TableCell>
                <TableCell>Status</TableCell>
                <TableCell align="right">Overtime (hrs)</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {logs.map((l) => (
                <TableRow key={l._id} hover>
                  <TableCell>{l.employee?.name}</TableCell>
                  <TableCell><Chip size="small" color={statusColor[l.status]} label={l.status} /></TableCell>
                  <TableCell align="right">{l.overtimeHours || 0}</TableCell>
                </TableRow>
              ))}
              {logs.length === 0 && (
                <TableRow><TableCell colSpan={3} align="center">No entries marked today yet</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </TableContainer>
      )}

      <Typography variant="body2" color="text.secondary" mt={3}>
        Monthly summary (for salary generation) is available at <code>GET /api/attendance/summary</code> -
        add a month-picker view here when building the Salary Slip screen.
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
