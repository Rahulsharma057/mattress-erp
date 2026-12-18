"use client";

import { useEffect, useState } from "react";
import {
  Typography, Box, Grid, Paper, Autocomplete, TextField,
} from "@mui/material";
import {
  BarChart, Bar, LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid,
} from "recharts";
import api from "@/lib/api";
import PageLoader from "@/components/PageLoader";

interface Salesman { _id: string; name: string; email?: string; }
interface TimelinePoint {
  period: string; visits: number; salesValue: number; collectionsAmount: number; expenseClaimsCount: number;
}
interface ActivityData {
  salesman: Salesman;
  timeline: TimelinePoint[];
  summary: { dealersAssigned: number; pendingExpenseClaims: number; pendingRouteStops: number };
}

const cardSx = {
  p: { xs: 2, sm: 2.5 },
  height: "100%",
  border: "1px solid",
  borderColor: "divider",
  borderRadius: 2.5,
  boxShadow: "0 2px 10px rgba(15, 23, 42, 0.035)",
};

const formatCurrency = (value?: number) =>
  `₹${Number(value || 0).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;

function SummaryTile({ label, value, color }: { label: string; value: string | number; color: string }) {
  return (
    <Paper sx={cardSx}>
      <Typography variant="body2" color="text.secondary" fontWeight={550}>{label}</Typography>
      <Typography fontSize="1.4rem" fontWeight={750} color={color} mt={0.5}>{value}</Typography>
    </Paper>
  );
}

export default function SalesmanDashboardPage() {
  const [salesmen, setSalesmen] = useState<Salesman[]>([]);
  const [selected, setSelected] = useState<Salesman | null>(null);
  const [data, setData] = useState<ActivityData | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    api.get("/salesman-dashboard/salesmen").then((res) => setSalesmen(res.data));
  }, []);

  useEffect(() => {
    if (!selected) { setData(null); return; }
    let cancelled = false;
    setLoading(true);
    api.get(`/salesman-dashboard/${selected._id}/activity`)
      .then((res) => { if (!cancelled) setData(res.data); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [selected]);

  return (
    <Box sx={{ pb: 3 }}>
      <Typography variant="h5" fontWeight={700} mb={1}>Salesman Dashboard</Typography>
      <Typography variant="body2" color="text.secondary" mb={3}>
        Pick a salesman to see their field activity over the last 6 months.
      </Typography>

      <Autocomplete
        options={salesmen}
        getOptionLabel={(s) => s.name}
        value={selected}
        onChange={(_, v) => setSelected(v)}
        sx={{ maxWidth: 360, mb: 3 }}
        renderInput={(params) => <TextField {...params} label="Salesman" size="small" />}
      />

      {!selected ? (
        <Paper sx={{ ...cardSx, textAlign: "center", py: 6 }}>
          <Typography color="text.secondary">Select a salesman above to view their activity.</Typography>
        </Paper>
      ) : loading && !data ? (
        <Paper><PageLoader label="Loading activity..." /></Paper>
      ) : data ? (
        <>
          <Grid container spacing={2} mb={3}>
            <Grid item xs={12} sm={4}>
              <SummaryTile label="Dealers Assigned" value={data.summary.dealersAssigned} color="#6A1B9A" />
            </Grid>
            <Grid item xs={12} sm={4}>
              <SummaryTile label="Pending Expense Claims" value={data.summary.pendingExpenseClaims} color="#ED6C02" />
            </Grid>
            <Grid item xs={12} sm={4}>
              <SummaryTile label="Pending Route Stops" value={data.summary.pendingRouteStops} color="#C62828" />
            </Grid>
          </Grid>

          <Grid container spacing={2}>
            <Grid item xs={12} md={6}>
              <Paper sx={cardSx}>
                <Typography fontWeight={700} mb={1}>Visits per Month</Typography>
                <Box sx={{ width: "100%", height: 260 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.timeline} margin={{ top: 8, right: 12, left: 4, bottom: 8 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E8ECE8" />
                      <XAxis dataKey="period" tick={{ fontSize: 11, fill: "#64748B" }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fontSize: 11, fill: "#64748B" }} axisLine={false} tickLine={false} allowDecimals={false} />
                      <Tooltip contentStyle={{ borderRadius: 10, border: "1px solid #E2E8F0" }} />
                      <Bar dataKey="visits" name="Visits" fill="#2E7D32" radius={[6, 6, 0, 0]} maxBarSize={40} />
                    </BarChart>
                  </ResponsiveContainer>
                </Box>
              </Paper>
            </Grid>

            <Grid item xs={12} md={6}>
              <Paper sx={cardSx}>
                <Typography fontWeight={700} mb={1}>Sales Value per Month</Typography>
                <Box sx={{ width: "100%", height: 260 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.timeline} margin={{ top: 8, right: 12, left: 4, bottom: 8 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E8ECE8" />
                      <XAxis dataKey="period" tick={{ fontSize: 11, fill: "#64748B" }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fontSize: 11, fill: "#64748B" }} axisLine={false} tickLine={false}
                        tickFormatter={(v) => v >= 100000 ? `₹${(v / 100000).toFixed(1)}L` : v >= 1000 ? `₹${(v / 1000).toFixed(0)}k` : `₹${v}`} />
                      <Tooltip formatter={(v) => [formatCurrency(Number(v)), "Sales"]} contentStyle={{ borderRadius: 10, border: "1px solid #E2E8F0" }} />
                      <Bar dataKey="salesValue" name="Sales" fill="#1565C0" radius={[6, 6, 0, 0]} maxBarSize={40} />
                    </BarChart>
                  </ResponsiveContainer>
                </Box>
              </Paper>
            </Grid>

            <Grid item xs={12} md={6}>
              <Paper sx={cardSx}>
                <Typography fontWeight={700} mb={1}>Collections per Month</Typography>
                <Box sx={{ width: "100%", height: 260 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={data.timeline} margin={{ top: 8, right: 12, left: 4, bottom: 8 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E8ECE8" />
                      <XAxis dataKey="period" tick={{ fontSize: 11, fill: "#64748B" }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fontSize: 11, fill: "#64748B" }} axisLine={false} tickLine={false}
                        tickFormatter={(v) => v >= 100000 ? `₹${(v / 100000).toFixed(1)}L` : v >= 1000 ? `₹${(v / 1000).toFixed(0)}k` : `₹${v}`} />
                      <Tooltip formatter={(v) => [formatCurrency(Number(v)), "Collected"]} contentStyle={{ borderRadius: 10, border: "1px solid #E2E8F0" }} />
                      <Line type="monotone" dataKey="collectionsAmount" name="Collected" stroke="#2E7D32" strokeWidth={2.5} dot={{ r: 3 }} />
                    </LineChart>
                  </ResponsiveContainer>
                </Box>
              </Paper>
            </Grid>

            <Grid item xs={12} md={6}>
              <Paper sx={cardSx}>
                <Typography fontWeight={700} mb={1}>Expense Claims per Month</Typography>
                <Box sx={{ width: "100%", height: 260 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.timeline} margin={{ top: 8, right: 12, left: 4, bottom: 8 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E8ECE8" />
                      <XAxis dataKey="period" tick={{ fontSize: 11, fill: "#64748B" }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fontSize: 11, fill: "#64748B" }} axisLine={false} tickLine={false} allowDecimals={false} />
                      <Tooltip contentStyle={{ borderRadius: 10, border: "1px solid #E2E8F0" }} />
                      <Bar dataKey="expenseClaimsCount" name="Claims" fill="#ED6C02" radius={[6, 6, 0, 0]} maxBarSize={40} />
                    </BarChart>
                  </ResponsiveContainer>
                </Box>
              </Paper>
            </Grid>
          </Grid>
        </>
      ) : null}
    </Box>
  );
}
