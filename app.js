require("dotenv").config();
// In production only errors are logged, to keep the logs small.
const isProduction = /^true$/i.test(process.env.IS_PROD || "");
if (isProduction) {
  console.log = console.info = console.debug = console.warn = () => {};
}

const express = require("express");
const http = require("http");
const cors = require("cors");
const helmet = require("helmet");
const compression = require("compression");
const { Server } = require("socket.io");
const mongoose = require("mongoose");
const limits = require("./middlewares/limits");
require("./config/db");

for (const name of ["SECRET_KEY", "MONGO_URI"]) {
  if (!process.env[name]) {
    console.error(`${name} is not set. Copy .env.example to .env and fill it in.`);
    process.exit(1);
  }
}

const app = express();
const server = http.createServer(app);

// nginx stands in front of the app and passes on the visitor's address.
app.set("trust proxy", 1);
app.disable("x-powered-by");
// Photos are shown on the website, which has another address than the API.
app.use(helmet({ contentSecurityPolicy: isProduction ? undefined : false, crossOriginResourcePolicy: { policy: "cross-origin" } }));
app.use(cors({ origin: "*", methods: ["GET", "POST", "DELETE", "PUT", "PATCH", "OPTIONS"], maxAge: 86400 }));
app.use(compression());
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ limit: "1mb", extended: true }));
app.use(require("./helper_functions/i18n").languageMiddleware); // after the body parsers, which would lose the request's language

if (!isProduction) {
  app.use((req, res, next) => {
    const start = Date.now();
    res.on("finish", () => console.log(`${req.method} ${req.originalUrl.split("?")[0]} ${res.statusCode} ${Date.now() - start}ms`));
    next();
  });
  // The API description is only for developers.
  const swaggerUi = require("swagger-ui-express");
  const swaggerJSDoc = require("swagger-jsdoc");
  const definition = { openapi: "3.0.0", info: { title: "Abhyasi Matrimony API Docs", version: "1.0.0", description: "APIs for Abhyasi Matrimony" }, servers: [{ url: `http://localhost:${process.env.APP_PORT || 3856}` }] };
  app.use("/swagger-apis", swaggerUi.serve, swaggerUi.setup(swaggerJSDoc({ definition, apis: ["swag-doc.js"] })));
}

/** For the server's health check: tells whether the database can be reached. */
app.get("/health", (req, res) => {
  const ready = mongoose.connection.readyState === 1;
  res.status(ready ? 200 : 503).send({ status: ready ? "ok" : "database not connected" });
});
app.get("/", (req, res) => res.send("Abhyasi Matrimony API"));

app.use("/api", limits.everything);
app.use(require("./router"));
// Pictures used in emails (logo, silhouettes, store badge): public, cached for a week.
app.use("/static", express.static(require("path").join(__dirname, "public"), { maxAge: "7d", index: false }));
app.use((req, res) => res.status(404).send({ code: "CH404", status: "failed", err: "Not found.", message: "Not found." }));
app.use((error, req, res, next) => {
  const status = error.status >= 400 && error.status < 500 ? error.status : 500;
  if (status === 500) console.error(`${req.method} ${req.originalUrl.split("?")[0]}:`, error);
  const message = status === 500 ? "Something went wrong. Please try again." : "This request could not be read.";
  if (!res.headersSent) res.status(status).send({ code: `CH${status}`, status: "failed", err: message, message });
});

const io = new Server(server, {
  cors: { origin: "*", methods: ["GET", "POST"] },
  pingTimeout: 60000,
  pingInterval: 25000,
  maxHttpBufferSize: 1e5,
  transports: ["websocket", "polling"],
  allowEIO3: true,
});
require("./socket/socketHandler")(io);
require("./helper_functions/realtime").setIO(io);
require("./services/alerts/emailAlerts").start(); // daily Match / Visitor Alert mails, only with ALERT_JOBS=on

server.keepAliveTimeout = 65000; // longer than nginx keeps its connections
server.listen(process.env.APP_PORT || 3856, () => console.log(`Server is running on port ${process.env.APP_PORT || 3856}`));

/** Finish the open requests before stopping, so that a deployment does not cut anybody off. */
for (const signal of ["SIGTERM", "SIGINT"]) {
  process.on(signal, () => {
    io.close();
    server.close(() => mongoose.disconnect().finally(() => process.exit(0)));
    setTimeout(() => process.exit(0), 8000).unref();
  });
}
process.on("unhandledRejection", (error) => console.error("Unhandled error:", error));
