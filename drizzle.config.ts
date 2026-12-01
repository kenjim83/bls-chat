import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "sqlite",
  schema: "./src/server/db/app/schema.ts",
  out: "./drizzle",
  dbCredentials: { url: process.env.APP_DB_PATH ?? "./data/app.db" },
});
