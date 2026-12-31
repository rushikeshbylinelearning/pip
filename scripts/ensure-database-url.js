#!/usr/bin/env node
"use strict";

/**
 * Print DATABASE_URL for Prisma/pg-boss. Never write credentials to stderr.
 *
 * If DATABASE_URL is already set, parse it strictly and require:
 *   protocol postgresql: or postgres:
 *   hostname exactly postgres
 * Otherwise it is built from POSTGRES_USER, POSTGRES_PASSWORD, POSTGRES_DB
 * with encodeURIComponent on user, password, and database name.
 * Generated host is always the Compose service name postgres:5432.
 */

function fail(message) {
  console.error(message);
  process.exit(1);
}

function isIpv4Address(host) {
  return /^(?:\d{1,3}\.){3}\d{1,3}$/.test(host);
}

function assertSafeDatabaseUrl(connectionString) {
  let parsed;
  try {
    parsed = new URL(connectionString);
  } catch {
    fail("DATABASE_URL is malformed");
  }

  if (parsed.protocol !== "postgresql:" && parsed.protocol !== "postgres:") {
    fail("DATABASE_URL protocol must be postgresql: or postgres:");
  }

  if (parsed.hash) {
    fail("DATABASE_URL must not include a fragment");
  }

  const host = parsed.hostname;
  if (!host) {
    fail("DATABASE_URL hostname is required");
  }
  if (isIpv4Address(host) || host.includes(":")) {
    fail("DATABASE_URL hostname must be postgres");
  }
  if (host !== "postgres") {
    fail("DATABASE_URL hostname must be postgres");
  }
  if (parsed.port && parsed.port !== "5432") {
    fail("DATABASE_URL port must be 5432 when specified");
  }
}

const existing = (process.env.DATABASE_URL || "").trim();
if (existing) {
  assertSafeDatabaseUrl(existing);
  process.stdout.write(existing);
  process.exit(0);
}

const user = process.env.POSTGRES_USER;
const password = process.env.POSTGRES_PASSWORD;
const database = process.env.POSTGRES_DB;

if (!user || password === undefined || password === "" || !database) {
  fail(
    "POSTGRES_USER, POSTGRES_PASSWORD, and POSTGRES_DB are required when DATABASE_URL is unset",
  );
}

const url =
  "postgresql://" +
  encodeURIComponent(user) +
  ":" +
  encodeURIComponent(password) +
  "@postgres:5432/" +
  encodeURIComponent(database) +
  "?schema=public";

process.stdout.write(url);
