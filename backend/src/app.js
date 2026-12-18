
const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const compression = require("compression");
const mongoSanitize = require("express-mongo-sanitize");
const hpp = require("hpp");
const morgan = require("morgan");

const logger = require("./config/logger");
const { notFound, errorHandler } = require("./middleware/errorHandler");
const { apiLimiter } = require("./middleware/rateLimiters");

const authRoutes = require("./routes/authRoutes");
const userRoutes = require("./routes/userRoutes");
const masterRoutes = require("./routes/masterRoutes");
const attendanceRoutes = require("./routes/attendanceRoutes");
const employeeRoutes = require("./routes/employeeRoutes");
const salarySlipRoutes = require("./routes/salarySlipRoutes");
const employeeAdvanceRoutes = require("./routes/employeeAdvanceRoutes");
const employeeGroupRoutes = require("./routes/employeeGroupRoutes");
const productionRoutes = require("./routes/productionRoutes");
const salesRoutes = require("./routes/salesRoutes");
const purchaseRoutes = require("./routes/purchaseRoutes");
const grnRoutes = require("./routes/grnRoutes");
const dispatchRoutes = require("./routes/dispatchRoutes");
const voucherRoutes = require("./routes/voucherRoutes");
const salesmanRoutes = require("./routes/salesmanRoutes");
const salesmanDashboardRoutes = require("./routes/salesmanDashboardRoutes");
const reportRoutes = require("./routes/reportRoutes");
const uploadRoutes = require("./routes/uploadRoutes");
const settingsRoutes = require("./routes/settingsRoutes");

const app = express();

app.set("trust proxy", 1);

// Security & Performance
app.use(helmet());
app.use(compression());

// CORS Configuration
const corsOrigins = (process.env.CORS_ORIGINS || "")
  .split(",")
  .map((origin) => origin.trim().replace(/\/+$/, ""))
  .filter(Boolean);

const isAllowedVercelOrigin = (hostname) => {
  const host = hostname.toLowerCase();

  // Permanent production frontend
  if (host === "mattress-erp.vercel.app") {
    return true;
  }

  // Dynamic Vercel preview deployments.
  // Allows changing deployment hashes/suffixes for this project/team.
  const previewPattern =
    /^mattress-[a-z0-9-]+-rahulsharma3-9031s-projects\.vercel\.app$/i;

  return previewPattern.test(host);
};

app.use(
  cors({
    origin: (origin, callback) => {
      // Requests without Origin (health checks/server-to-server)
      if (!origin) {
        return callback(null, true);
      }

      let parsedUrl;

      try {
        parsedUrl = new URL(origin);
      } catch {
        return callback(new Error("Invalid CORS origin"));
      }

      const hostname = parsedUrl.hostname.toLowerCase();
      const normalizedOrigin = origin.replace(/\/+$/, "");

      const explicitlyAllowed = corsOrigins.includes(normalizedOrigin);

      const vercelAllowed = isAllowedVercelOrigin(hostname);

      const localDevelopment =
        process.env.NODE_ENV !== "production" &&
        /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin);

      if (
        explicitlyAllowed ||
        vercelAllowed ||
        localDevelopment
      ) {
        return callback(null, true);
      }

      logger.warn(`CORS blocked origin: ${origin}`);

      return callback(new Error(`CORS blocked origin: ${origin}`));
    },

    credentials: true,

    methods: [
      "GET",
      "POST",
      "PUT",
      "PATCH",
      "DELETE",
      "OPTIONS",
    ],

    allowedHeaders: [
      "Content-Type",
      "Authorization",
      "Accept",
      "X-Requested-With",
    ],

    optionsSuccessStatus: 204,
  })
);

// Body Parsing
app.use(express.json({ limit: "2mb" }));

// Input Security
app.use(mongoSanitize());
app.use(hpp());

// Logging
if (process.env.NODE_ENV !== "production") {
  app.use(morgan("dev"));
} else {
  app.use(
    morgan("combined", {
      stream: {
        write: (msg) => logger.info(msg.trim()),
      },
    })
  );
}

// Rate Limiting
app.use("/api", apiLimiter);

// Health Check
app.get("/api/health", (req, res) => {
  res.json({
    status: "ok",
    service: "mattress-erp-backend",
    time: new Date().toISOString(),
  });
});

// API Routes
app.use("/api/auth", authRoutes);
app.use("/api/users", userRoutes);
app.use("/api/masters", masterRoutes);
app.use("/api/attendance", attendanceRoutes);
app.use("/api/employees", employeeRoutes);
app.use("/api/salary-slips", salarySlipRoutes);
app.use("/api/employee-advances", employeeAdvanceRoutes);
app.use("/api/employee-groups", employeeGroupRoutes);
app.use("/api/production", productionRoutes);
app.use("/api/sales", salesRoutes);
app.use("/api/purchase", purchaseRoutes);
app.use("/api/grn", grnRoutes);
app.use("/api/dispatch", dispatchRoutes);
app.use("/api/accounts", voucherRoutes);
app.use("/api/salesman", salesmanRoutes);
app.use("/api/salesman-dashboard", salesmanDashboardRoutes);
app.use("/api/reports", reportRoutes);
app.use("/api/uploads", uploadRoutes);
app.use("/api/settings", settingsRoutes);

// Error Handling
app.use(notFound);
app.use(errorHandler);

module.exports = app;
