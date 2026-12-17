"use client";

import { useEffect, useState } from "react";
import {
  Typography, Box, Grid, TextField, MenuItem, Button, Table, TableHead, Tabs, Tab,
  TableRow, TableCell, TableBody, Paper, TableContainer, Chip, Autocomplete, IconButton,
  Dialog, DialogTitle, DialogContent, DialogActions,
} from "@mui/material";
import DeleteIcon from "@mui/icons-material/Delete";
import api from "@/lib/api";
import PageLoader from "@/components/PageLoader";
import ConfirmDialog from "@/components/ConfirmDialog";
import { useSnackbar } from "@/components/SnackbarProvider";

interface Employee { _id: string; name: string; shortName?: string; }
interface Group { _id: string; name: string; members: Employee[]; createdAt: string; }

const todayStr = () => new Date().toISOString().slice(0, 10);

const statusColor: Record<string, "success" | "error" | "warning" | "default"> = {
  present: "success", absent: "error", half_day: "warning", leave: "default", holiday: "default",
};

export default function EmployeeGroupsPage() {
  const { showMessage } = useSnackbar();
  const [tab, setTab] = useState(0);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [loading, setLoading] = useState(true);

  // ---------- "Groups" tab: create/list/delete ----------
  const [newOpen, setNewOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newMembers, setNewMembers] = useState<Employee[]>([]);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Group | null>(null);
  const [deleting, setDeleting] = useState(false);

  // ---------- "Mark Attendance (by Group)" tab ----------
  const [markForm, setMarkForm] = useState({ group: "", date: todayStr(), status: "present", workingHours: 8, overtimeHours: 0 });
  const [marking, setMarking] = useState(false);

  const loadData = async () => {
    setLoading(true);
    try {
      const [empRes, groupRes] = await Promise.all([api.get("/employees"), api.get("/employee-groups")]);
      setEmployees(empRes.data);
      setGroups(groupRes.data);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadData(); }, []);

  const closeNew = () => { setNewOpen(false); setNewName(""); setNewMembers([]); };

  const handleCreateGroup = async () => {
    if (!newName.trim() || newMembers.length === 0) return;
    setSaving(true);
    try {
      await api.post("/employee-groups", { name: newName.trim(), members: newMembers.map((m) => m._id) });
      showMessage(`Group "${newName.trim()}" created with ${newMembers.length} employee(s)`, "success");
      closeNew();
      await loadData();
    } catch (err: any) {
      showMessage(err?.response?.data?.message || "Could not create group", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteGroup = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/employee-groups/${deleteTarget._id}`);
      showMessage(`Group "${deleteTarget.name}" deleted`, "success");
      setDeleteTarget(null);
      await loadData();
    } catch (err: any) {
      showMessage(err?.response?.data?.message || "Could not delete group", "error");
    } finally {
      setDeleting(false);
    }
  };

  const handleMarkGroup = async () => {
    if (!markForm.group || !markForm.date) return;
    setMarking(true);
    try {
      const res = await api.post(`/employee-groups/${markForm.group}/mark-attendance`, {
        date: markForm.date, status: markForm.status, workingHours: markForm.workingHours, overtimeHours: markForm.overtimeHours,
      });
      showMessage(`Attendance marked for ${res.data.marked}/${res.data.total} employee(s) in "${res.data.group}"`, "success");
    } catch (err: any) {
      showMessage(err?.response?.data?.message || "Could not mark attendance for this group", "error");
    } finally {
      setMarking(false);
    }
  };

  return (
    <>
      <Typography variant="h5" fontWeight={700} mb={0.5}>Employee Groups</Typography>
      <Typography variant="body2" color="text.secondary" mb={3}>
        Ye groups sirf bulk attendance marking ke liye hain - company ka official department
        structure Employee ke &quot;Department&quot; field se set hota hai (Employees page).
      </Typography>

      <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ mb: 3 }}>
        <Tab label="Groups" />
        <Tab label="Mark Attendance (by Group)" />
      </Tabs>

      {loading && groups.length === 0 ? (
        <PageLoader label="Loading employee groups..." />
      ) : tab === 0 ? (
        <>
          <Box mb={2}>
            <Button variant="contained" onClick={() => setNewOpen(true)}>New Group</Button>
          </Box>
          <TableContainer component={Paper}>
            <Table>
              <TableHead>
                <TableRow>
                  <TableCell>Name</TableCell>
                  <TableCell>Members</TableCell>
                  <TableCell align="right">Count</TableCell>
                  <TableCell align="right">Actions</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {groups.map((g) => (
                  <TableRow key={g._id} hover>
                    <TableCell>{g.name}</TableCell>
                    <TableCell title={g.members.map((m) => m.name).join(", ")}>
                      {g.members.map((m) => m.name).join(", ") || "-"}
                    </TableCell>
                    <TableCell align="right">{g.members.length}</TableCell>
                    <TableCell align="right">
                      <IconButton size="small" color="error" onClick={() => setDeleteTarget(g)}>
                        <DeleteIcon fontSize="small" />
                      </IconButton>
                    </TableCell>
                  </TableRow>
                ))}
                {groups.length === 0 && (
                  <TableRow><TableCell colSpan={4} align="center">No groups created yet</TableCell></TableRow>
                )}
              </TableBody>
            </Table>
          </TableContainer>
        </>
      ) : (
        <Paper sx={{ p: 3, maxWidth: 700 }}>
          <Grid container spacing={2} alignItems="center">
            <Grid item xs={12} sm={6}>
              <TextField select fullWidth label="Group" value={markForm.group}
                onChange={(e) => setMarkForm({ ...markForm, group: e.target.value })}>
                {groups.map((g) => <MenuItem key={g._id} value={g._id}>{g.name} ({g.members.length})</MenuItem>)}
              </TextField>
            </Grid>
            <Grid item xs={12} sm={6}>
              <TextField type="date" fullWidth label="Date" InputLabelProps={{ shrink: true }}
                value={markForm.date} onChange={(e) => setMarkForm({ ...markForm, date: e.target.value })} />
            </Grid>
            <Grid item xs={12} sm={4}>
              <TextField select fullWidth label="Status" value={markForm.status}
                onChange={(e) => setMarkForm({ ...markForm, status: e.target.value })}>
                <MenuItem value="present">Present</MenuItem>
                <MenuItem value="absent">Absent</MenuItem>
                <MenuItem value="half_day">Half Day</MenuItem>
                <MenuItem value="leave">Leave</MenuItem>
                <MenuItem value="holiday">Holiday</MenuItem>
              </TextField>
            </Grid>
            <Grid item xs={6} sm={4}>
              <TextField type="number" fullWidth label="Working Hours" value={markForm.workingHours}
                onChange={(e) => setMarkForm({ ...markForm, workingHours: Number(e.target.value) })} />
            </Grid>
            <Grid item xs={6} sm={4}>
              <TextField type="number" fullWidth label="Overtime (hrs)" value={markForm.overtimeHours}
                onChange={(e) => setMarkForm({ ...markForm, overtimeHours: Number(e.target.value) })} />
            </Grid>
            <Grid item xs={12}>
              <Button fullWidth variant="contained" disabled={marking || !markForm.group} onClick={handleMarkGroup}>
                {marking ? "Marking..." : "Mark Attendance for Group"}
              </Button>
            </Grid>
          </Grid>
          {markForm.group && (
            <Box mt={2}>
              <Chip size="small" color={statusColor[markForm.status]} label={`${markForm.status} - applies to every member of the selected group`} />
            </Box>
          )}
        </Paper>
      )}

      {/* ---------- New Group dialog ---------- */}
      <Dialog open={newOpen} onClose={closeNew} maxWidth="sm" fullWidth>
        <DialogTitle>New Employee Group</DialogTitle>
        <DialogContent dividers>
          <TextField fullWidth label="Group Name" value={newName} onChange={(e) => setNewName(e.target.value)} sx={{ mb: 2, mt: 1 }} />
          <Autocomplete
            multiple size="small"
            options={employees}
            getOptionLabel={(e) => e.name}
            value={newMembers}
            onChange={(_, v) => setNewMembers(v)}
            renderInput={(params) => <TextField {...params} label="Employees" placeholder="Search employees..." />}
          />
        </DialogContent>
        <DialogActions sx={{ p: 2 }}>
          <Button onClick={closeNew} disabled={saving}>Cancel</Button>
          <Button variant="contained" disabled={saving || !newName.trim() || newMembers.length === 0} onClick={handleCreateGroup}>
            {saving ? "Saving..." : "Create Group"}
          </Button>
        </DialogActions>
      </Dialog>

      <ConfirmDialog
        open={!!deleteTarget}
        title="Delete this group?"
        message={`This will delete the group "${deleteTarget?.name}". Attendance records already marked through it are not affected.`}
        loading={deleting}
        onConfirm={handleDeleteGroup}
        onCancel={() => setDeleteTarget(null)}
      />
    </>
  );
}
