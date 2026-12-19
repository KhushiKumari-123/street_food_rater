import express from "express";
import { createServer } from "http";
import path from "path";
import { fileURLToPath } from "url";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { appRouter } from "./routers";
import { createContext } from "./procedures";
import { migrate } from "drizzle-orm/mysql2/migrator";
import { getDb } from "./db";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Creates/updates tables automatically so a fresh database never causes
// "Failed query" errors. Safe to run on every start (already-applied
// migrations are skipped). Failure is logged but does not stop the server.
async function runMigrations() {
  try {
    const db = await getDb();
    if (!db) {
      console.error("[Database] DATABASE_URL is missing or invalid - skipping migrations");
      return;
    }
    await migrate(db, {
      migrationsFolder: path.resolve(process.cwd(), "drizzle", "migrations"),
    });
    console.log("[Database] Migrations are up to date");
  } catch (error) {
    console.error("[Database] Migration failed:", error);
  }
}

async function startServer() {
  await runMigrations();

  const app = express();
  const server = createServer(app);

  // Middleware
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));

  // Mock user middleware (in production, this would come from OAuth)
  app.use((req: any, res, next) => {
    // For development, create a mock user
    if (!req.user) {
      req.user = {
        id: 1,
        openId: "dev-user",
        email: "dev@example.com",
        name: "Dev User",
        // There is no real login yet. Set MOCK_USER_ROLE=admin in the
        // environment to use the /admin page (approve/reject vendors).
        role: process.env.MOCK_USER_ROLE === "admin" ? "admin" : "user",
      };
    }
    next();
  });

  // tRPC API routes
  app.use(
    "/api/trpc",
    createExpressMiddleware({
      router: appRouter,
      createContext,
    })
  );

  // Serve static files from dist/public in production
  const staticPath =
    process.env.NODE_ENV === "production"
      ? path.resolve(__dirname, "public")
      : path.resolve(__dirname, "..", "dist", "public");

  app.use(express.static(staticPath));

  // Handle client-side routing - serve index.html for all routes
  app.get("*", (_req, res) => {
    res.sendFile(path.join(staticPath, "index.html"));
  });

  const port = process.env.PORT || 3000;

  server.listen(port, () => {
    console.log(`Server running on http://localhost:${port}/`);
  });
}

startServer().catch(console.error);
