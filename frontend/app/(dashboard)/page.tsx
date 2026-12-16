"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Alert,
  Avatar,
  Box,
  Button,
  Chip,
  CircularProgress,
  Grid,
  MenuItem,
  Paper,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from "recharts";
import TodayIcon from "@mui/icons-material/Today";
import TrendingUpIcon from "@mui/icons-material/TrendingUp";
import AccountBalanceWalletIcon from "@mui/icons-material/AccountBalanceWallet";
import StorefrontIcon from "@mui/icons-material/Storefront";
import LocalShippingIcon from "@mui/icons-material/LocalShipping";
import ShoppingCartIcon from "@mui/icons-material/ShoppingCart";
import PaymentsIcon from "@mui/icons-material/Payments";
import HourglassEmptyIcon from "@mui/icons-material/HourglassEmpty";
import WarningAmberIcon from "@mui/icons-material/WarningAmber";
import Inventory2OutlinedIcon from "@mui/icons-material/Inventory2Outlined";
import RefreshIcon from "@mui/icons-material/Refresh";
import { useAuthStore } from "@/store/authStore";
import api from "@/lib/api";

interface SalesDashboard {
  todaysSales: number;
  todaysSalesCount: number;
  periodSales: number;
  periodSalesCount: number;
  totalOutstanding: number;
  totalDealers: number;
  productWiseSales: { name: string; totalAmount: number }[];
  dispatchSummary: Record<string, number>;
}

interface PurchaseDashboard {
  todaysPurchase: number;
  monthlyPurchase: number;
  totalPurchaseUptoDate: number;
  totalPaymentPaid: number;
  totalPaymentPending: number;
}

interface CollectionsSummary {
  pending_approval: { count: number; total: number };
  approved: { count: number; total: number };
  rejected: { count: number; total: number };
}

interface StockReport {
  lowStock: unknown[];
  totalStockValue: number;
}

interface Debtor {
  _id: string;
  name: string;
  dealerCode?: string;
  outstanding: number;
  creditLimit: number;
  overLimit: boolean;
}

interface PartyBalances {
  debtors: Debtor[];
  totalReceivable: number;
  totalPayable: number;
}

const PERIODS = [
  { value: "today", label: "Today" },
  { value: "week", label: "This Week" },
  { value: "month", label: "This Month" },
  { value: "year", label: "This Year" },
  { value: "all", label: "All Time" },
];

const STATUS_COLORS: Record<string, "warning" | "info" | "success" | "error"> = {
  pending: "warning",
  in_transit: "info",
  delivered: "success",
  returned: "error",
};

const formatCurrency = (value?: number) =>
  `₹${Number(value || 0).toLocaleString("en-IN", {
    maximumFractionDigits: 0,
  })}`;

const periodRange = (period: string) => {
  const now = new Date();
  const from = new Date(now);

  if (period === "today") {
    // Start of today
  } else if (period === "week") {
    from.setDate(now.getDate() - now.getDay());
  } else if (period === "month") {
    from.setDate(1);
  } else if (period === "year") {
    from.setMonth(0, 1);
  } else {
    return {};
  }

  from.setHours(0, 0, 0, 0);
  return { from: from.toISOString() };
};

const DASHBOARD_ROLES = [
  "super_admin",
  "admin",
  "accountant",
  "floor_manager",
  "dispatch_manager",
];

const cardSx = {
  p: { xs: 2, sm: 2.25 },
  height: "100%",
  border: "1px solid",
  borderColor: "divider",
  borderRadius: 2.5,
  boxShadow: "0 2px 10px rgba(15, 23, 42, 0.035)",
  transition: "transform 160ms ease, box-shadow 160ms ease",
  "&:hover": {
    transform: "translateY(-2px)",
    boxShadow: "0 7px 20px rgba(15, 23, 42, 0.07)",
  },
};

function SectionHeading({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
}) {
  return (
    <Box
      display="flex"
      alignItems={{ xs: "flex-start", sm: "center" }}
      justifyContent="space-between"
      flexWrap="wrap"
      gap={1}
      mb={1.5}
    >
      <Box>
        <Typography fontWeight={750} fontSize="1rem" color="text.primary">
          {title}
        </Typography>
        {subtitle && (
          <Typography variant="caption" color="text.secondary">
            {subtitle}
          </Typography>
        )}
      </Box>
      {action}
    </Box>
  );
}

function MetricCard({
  label,
  value,
  icon,
  color = "#2E7D32",
  helper,
  loading,
}: {
  label: string;
  value: string | number;
  icon: React.ReactNode;
  color?: string;
  helper?: string;
  loading?: boolean;
}) {
  return (
    <Paper sx={cardSx}>
      <Stack direction="row" alignItems="center" spacing={1.75}>
        <Avatar
          variant="rounded"
          sx={{
            width: 46,
            height: 46,
            borderRadius: 2,
            bgcolor: `${color}14`,
            color,
          }}
        >
          {icon}
        </Avatar>
        <Box minWidth={0} flex={1}>
          <Typography
            variant="body2"
            color="text.secondary"
            fontWeight={550}
            noWrap
          >
            {label}
          </Typography>
          {loading ? (
            <Box height={29} display="flex" alignItems="center">
              <CircularProgress size={17} />
            </Box>
          ) : (
            <Typography
              fontSize={{ xs: "1.1rem", sm: "1.25rem" }}
              fontWeight={750}
              lineHeight={1.5}
              noWrap
            >
              {value}
            </Typography>
          )}
          {helper && (
            <Typography variant="caption" color="text.secondary" noWrap>
              {helper}
            </Typography>
          )}
        </Box>
      </Stack>
    </Paper>
  );
}

export default function DashboardHome() {
  const user = useAuthStore((s) => s.user);
  const [period, setPeriod] = useState("month");
  const [sales, setSales] = useState<SalesDashboard | null>(null);
  const [purchase, setPurchase] = useState<PurchaseDashboard | null>(null);
  const [collections, setCollections] = useState<CollectionsSummary | null>(null);
  const [stock, setStock] = useState<StockReport | null>(null);
  const [partyBalances, setPartyBalances] = useState<PartyBalances | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [loadError, setLoadError] = useState("");

  const canView = !!user && DASHBOARD_ROLES.includes(user.role);
  const periodLabel = useMemo(
    () => PERIODS.find((p) => p.value === period)?.label || "",
    [period]
  );

  const loadDashboard = useCallback(async () => {
    if (!canView) return;

    setLoading(true);
    setLoadError("");
    const params = periodRange(period);

    const results = await Promise.allSettled([
      api.get("/reports/sales-dashboard", { params }),
      api.get("/reports/purchase-dashboard"),
      api.get("/reports/collections-summary"),
      api.get("/reports/stock"),
      api.get("/reports/party-balances"),
    ]);

    let failed = false;
    const [salesRes, purchaseRes, collectionsRes, stockRes, balancesRes] =
      results;

    if (salesRes.status === "fulfilled") setSales(salesRes.value.data);
    else failed = true;

    if (purchaseRes.status === "fulfilled") setPurchase(purchaseRes.value.data);
    else failed = true;

    if (collectionsRes.status === "fulfilled")
      setCollections(collectionsRes.value.data);
    else failed = true;

    if (stockRes.status === "fulfilled") setStock(stockRes.value.data);
    else failed = true;

    if (balancesRes.status === "fulfilled")
      setPartyBalances(balancesRes.value.data);
    else failed = true;

    if (failed) {
      setLoadError("Some dashboard information could not be loaded. Please refresh.");
    }

    setLoading(false);
  }, [canView, period]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard, refreshKey]);

  const overLimitDebtors =
    partyBalances?.debtors?.filter((dealer) => dealer.overLimit) || [];
  const topPendingDebtors = (partyBalances?.debtors || [])
    .filter((dealer) => dealer.outstanding > 0)
    .sort((a, b) => b.outstanding - a.outstanding)
    .slice(0, 5);

  const greeting = (() => {
    const hour = new Date().getHours();
    if (hour < 12) return "Good morning";
    if (hour < 17) return "Good afternoon";
    return "Good evening";
  })();

  const salesCards = [
    {
      label: "Today's Sales",
      value: formatCurrency(sales?.todaysSales),
      helper: `${sales?.todaysSalesCount || 0} bills today`,
      icon: <TodayIcon />,
      color: "#2E7D32",
    },
    {
      label: `Sales · ${periodLabel}`,
      value: formatCurrency(sales?.periodSales),
      helper: `${sales?.periodSalesCount || 0} bills in selected period`,
      icon: <TrendingUpIcon />,
      color: "#1565C0",
    },
    {
      label: "Total Outstanding",
      value: formatCurrency(sales?.totalOutstanding),
      helper: "Dealer receivables",
      icon: <AccountBalanceWalletIcon />,
      color: "#C62828",
    },
    {
      label: "Active Dealers",
      value: sales?.totalDealers ?? "—",
      helper: "Registered dealers",
      icon: <StorefrontIcon />,
      color: "#6A1B9A",
    },
  ];

  const purchaseCards = [
    {
      label: "Today's Purchase",
      value: formatCurrency(purchase?.todaysPurchase),
      icon: <TodayIcon />,
      color: "#0277BD",
    },
    {
      label: "Monthly Purchase",
      value: formatCurrency(purchase?.monthlyPurchase),
      icon: <ShoppingCartIcon />,
      color: "#6A1B9A",
    },
    {
      label: "Payment Paid",
      value: formatCurrency(purchase?.totalPaymentPaid),
      icon: <PaymentsIcon />,
      color: "#2E7D32",
    },
    {
      label: "Payment Pending",
      value: formatCurrency(purchase?.totalPaymentPending),
      icon: <HourglassEmptyIcon />,
      color: "#ED6C02",
    },
  ];

  if (!canView) {
    return (
      <Paper sx={{ p: 4, textAlign: "center", borderRadius: 3 }}>
        <Typography color="text.secondary">
          Use the sidebar to access your modules.
        </Typography>
      </Paper>
    );
  }

  return (
    <Box sx={{ pb: 3 }}>
      {/* Page header */}
      <Box
        display="flex"
        alignItems={{ xs: "flex-start", sm: "center" }}
        justifyContent="space-between"
        flexWrap="wrap"
        gap={2}
        mb={3}
      >
        <Box>
          <Typography
            variant="h5"
            fontWeight={800}
            letterSpacing="-0.5px"
            color="text.primary"
          >
            {greeting}, {user?.name?.split(" ")[0] || "there"}
          </Typography>
          <Typography variant="body2" color="text.secondary" mt={0.5}>
            Here&apos;s your business overview for Sunrise Foam Industries.
          </Typography>
        </Box>

        <Stack direction="row" spacing={1} alignItems="center">
          <TextField
            select
            size="small"
            label="Sales period"
            value={period}
            onChange={(event) => setPeriod(event.target.value)}
            sx={{
              minWidth: 145,
              "& .MuiOutlinedInput-root": { borderRadius: 2 },
            }}
          >
            {PERIODS.map((item) => (
              <MenuItem key={item.value} value={item.value}>
                {item.label}
              </MenuItem>
            ))}
          </TextField>
          <Button
            variant="outlined"
            onClick={() => setRefreshKey((key) => key + 1)}
            disabled={loading}
            startIcon={
              loading ? (
                <CircularProgress size={15} color="inherit" />
              ) : (
                <RefreshIcon />
              )
            }
            sx={{
              minWidth: 42,
              px: { xs: 1.25, sm: 1.75 },
              borderRadius: 2,
              textTransform: "none",
            }}
          >
            <Box component="span" sx={{ display: { xs: "none", sm: "inline" } }}>
              Refresh
            </Box>
          </Button>
        </Stack>
      </Box>

      {loadError && (
        <Alert
          severity="warning"
          sx={{ mb: 2, borderRadius: 2 }}
          action={
            <Button
              color="inherit"
              size="small"
              onClick={() => setRefreshKey((key) => key + 1)}
            >
              Retry
            </Button>
          }
        >
          {loadError}
        </Alert>
      )}

      {/* Receivables alert */}
      {partyBalances &&
        (partyBalances.totalReceivable > 0 || overLimitDebtors.length > 0) && (
          <Paper
            sx={{
              p: { xs: 2, sm: 2.5 },
              mb: 3,
              borderRadius: 2.5,
              border: "1px solid",
              borderColor: "warning.light",
              bgcolor: "warning.50",
              boxShadow: "none",
            }}
          >
            <Stack
              direction={{ xs: "column", sm: "row" }}
              alignItems={{ xs: "flex-start", sm: "center" }}
              justifyContent="space-between"
              gap={1.5}
            >
              <Box>
                <Stack direction="row" alignItems="center" spacing={1} mb={0.5}>
                  <WarningAmberIcon color="warning" fontSize="small" />
                  <Typography fontWeight={750}>
                    Dealer payments need attention
                  </Typography>
                </Stack>
                <Typography variant="body2" color="text.secondary">
                  {formatCurrency(partyBalances.totalReceivable)} total receivable
                  {overLimitDebtors.length > 0 &&
                    ` · ${overLimitDebtors.length} dealer(s) over credit limit`}
                </Typography>
              </Box>
              {overLimitDebtors.length > 0 && (
                <Chip
                  color="error"
                  size="small"
                  label={`${overLimitDebtors.length} Over Credit Limit`}
                />
              )}
            </Stack>

            {topPendingDebtors.length > 0 && (
              <Stack direction="row" gap={1} flexWrap="wrap" mt={1.75}>
                {topPendingDebtors.map((dealer) => (
                  <Chip
                    key={dealer._id}
                    size="small"
                    color={dealer.overLimit ? "error" : "warning"}
                    variant="outlined"
                    label={`${dealer.name}: ${formatCurrency(dealer.outstanding)}`}
                    sx={{ bgcolor: "background.paper" }}
                  />
                ))}
              </Stack>
            )}
          </Paper>
        )}

      {/* Sales metrics */}
      <Box mb={3}>
        <SectionHeading
          title="Sales Overview"
          subtitle={`Performance for ${periodLabel.toLowerCase()}`}
        />
        <Grid container spacing={2}>
          {salesCards.map((card) => (
            <Grid item xs={12} sm={6} lg={3} key={card.label}>
              <MetricCard {...card} loading={loading && !sales} />
            </Grid>
          ))}
        </Grid>
      </Box>

      {/* Purchase metrics */}
      <Box mb={3}>
        <SectionHeading
          title="Purchase Overview"
          subtitle="Purchase and supplier payment summary"
        />
        <Grid container spacing={2}>
          {purchaseCards.map((card) => (
            <Grid item xs={12} sm={6} lg={3} key={card.label}>
              <MetricCard {...card} loading={loading && !purchase} />
            </Grid>
          ))}
        </Grid>
      </Box>

      {/* Collections and stock */}
      <Box mb={3}>
        <SectionHeading
          title="Collections & Stock"
          subtitle="Approval status and inventory position"
        />
        <Grid container spacing={2}>
          <Grid item xs={12} sm={6} lg={3}>
            <MetricCard
              label="Pending Collection Approval"
              value={
                collections
                  ? `${formatCurrency(collections.pending_approval.total)} (${collections.pending_approval.count})`
                  : "—"
              }
              icon={<HourglassEmptyIcon />}
              color="#ED6C02"
              loading={loading && !collections}
            />
          </Grid>
          <Grid item xs={12} sm={6} lg={3}>
            <MetricCard
              label="Approved Collections"
              value={
                collections
                  ? `${formatCurrency(collections.approved.total)} (${collections.approved.count})`
                  : "—"
              }
              icon={<PaymentsIcon />}
              color="#2E7D32"
              loading={loading && !collections}
            />
          </Grid>
          <Grid item xs={12} sm={6} lg={3}>
            <MetricCard
              label="Low Stock Items"
              value={stock?.lowStock?.length ?? "—"}
              icon={<WarningAmberIcon />}
              color="#C62828"
              helper="Items below reorder level"
              loading={loading && !stock}
            />
          </Grid>
          <Grid item xs={12} sm={6} lg={3}>
            <MetricCard
              label="Total Stock Value"
              value={formatCurrency(stock?.totalStockValue)}
              icon={<Inventory2OutlinedIcon />}
              color="#455A64"
              helper="Current inventory value"
              loading={loading && !stock}
            />
          </Grid>
        </Grid>
      </Box>

      {/* Product sales chart */}
      <Grid container spacing={2} mb={2}>
        <Grid item xs={12} lg={8}>
          <Paper sx={{ ...cardSx, p: { xs: 2, sm: 2.5 } }}>
            <SectionHeading
              title="Product-wise Sales"
              subtitle={`Sales contribution · ${periodLabel}`}
            />
            {loading && !sales ? (
              <Box
                height={300}
                display="flex"
                alignItems="center"
                justifyContent="center"
              >
                <CircularProgress size={26} />
              </Box>
            ) : sales?.productWiseSales?.length ? (
              <Box sx={{ width: "100%", height: 300, mt: 1 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={sales.productWiseSales}
                    margin={{ top: 8, right: 12, left: 4, bottom: 8 }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      vertical={false}
                      stroke="#E8ECE8"
                    />
                    <XAxis
                      dataKey="name"
                      tick={{ fontSize: 11, fill: "#64748B" }}
                      axisLine={false}
                      tickLine={false}
                      interval={0}
                    />
                    <YAxis
                      tick={{ fontSize: 11, fill: "#64748B" }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(value) =>
                        value >= 100000
                          ? `₹${(value / 100000).toFixed(1)}L`
                          : value >= 1000
                            ? `₹${(value / 1000).toFixed(0)}k`
                            : `₹${value}`
                      }
                    />
                    <Tooltip
                      formatter={(value) => [
                        formatCurrency(Number(value)),
                        "Sales",
                      ]}
                      contentStyle={{
                        borderRadius: 10,
                        border: "1px solid #E2E8F0",
                        boxShadow: "0 6px 20px rgba(15,23,42,.08)",
                      }}
                    />
                    <Bar
                      dataKey="totalAmount"
                      name="Sales"
                      fill="#2E7D32"
                      radius={[6, 6, 0, 0]}
                      maxBarSize={52}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </Box>
            ) : (
              <Box
                height={260}
                display="flex"
                alignItems="center"
                justifyContent="center"
              >
                <Typography variant="body2" color="text.secondary">
                  No product sales available for this period.
                </Typography>
              </Box>
            )}
          </Paper>
        </Grid>

        {/* Dispatch summary */}
        <Grid item xs={12} lg={4}>
          <Paper sx={{ ...cardSx, p: { xs: 2, sm: 2.5 } }}>
            <SectionHeading
              title="Dispatch Summary"
              subtitle="Current dispatch status"
              action={<LocalShippingIcon color="action" fontSize="small" />}
            />
            {loading && !sales ? (
              <Box
                minHeight={180}
                display="flex"
                alignItems="center"
                justifyContent="center"
              >
                <CircularProgress size={24} />
              </Box>
            ) : sales?.dispatchSummary &&
              Object.keys(sales.dispatchSummary).length > 0 ? (
              <Stack spacing={1.25} mt={2}>
                {Object.entries(sales.dispatchSummary).map(([status, count]) => (
                  <Box
                    key={status}
                    display="flex"
                    alignItems="center"
                    justifyContent="space-between"
                    gap={1}
                    p={1.25}
                    borderRadius={2}
                    bgcolor="action.hover"
                  >
                    <Typography
                      variant="body2"
                      fontWeight={600}
                      sx={{ textTransform: "capitalize" }}
                    >
                      {status.replaceAll("_", " ")}
                    </Typography>
                    <Chip
                      size="small"
                      color={STATUS_COLORS[status] || "default"}
                      label={count}
                      sx={{ minWidth: 42, fontWeight: 700 }}
                    />
                  </Box>
                ))}
              </Stack>
            ) : (
              <Box
                minHeight={180}
                display="flex"
                alignItems="center"
                justifyContent="center"
              >
                <Typography variant="body2" color="text.secondary">
                  No dispatches available.
                </Typography>
              </Box>
            )}
          </Paper>
        </Grid>
      </Grid>
    </Box>
  );
}
