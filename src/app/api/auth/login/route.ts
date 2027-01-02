import {
  applySessionCookie,
  createSessionToken,
} from "@/lib/session-token";
import { verifyPassword } from "@/lib/password";
import {
  clearLoginAttempts,
  isLoginRateLimited,
  recordFailedLogin,
} from "@/lib/login-rate-limit";
import { prisma } from "@/lib/db";
import { NextResponse } from "next/server";
import { z } from "zod";

const bodySchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export async function POST(request: Request) {
  const json = await request.json().catch(() => null);
  const parsed = bodySchema.safeParse(json);

  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid credentials" }, { status: 400 });
  }

  const email = parsed.data.email.trim().toLowerCase();

  if (isLoginRateLimited(email)) {
    return NextResponse.json(
      { error: "Too many attempts. Try again in 15 minutes." },
      { status: 429 },
    );
  }

  const user = await prisma.user.findUnique({ where: { email } });

  if (!user || !user.active || user.status !== "ACTIVE") {
    recordFailedLogin(email);
    return NextResponse.json({ error: "Invalid credentials" }, { status: 401 });
  }

  const valid = await verifyPassword(parsed.data.password, user.passwordHash);
  if (!valid) {
    recordFailedLogin(email);
    return NextResponse.json({ error: "Invalid credentials" }, { status: 401 });
  }

  clearLoginAttempts(email);

  await prisma.user.update({
    where: { id: user.id },
    data: { lastLoginAt: new Date() },
  });

  const token = await createSessionToken({
    userId: user.id,
    sessionVersion: user.sessionVersion,
  });

  const { loadAccess } = await import("@/lib/access");
  const access = await loadAccess(user.id);
  const role = access?.isAdmin ? "ADMIN" : "SALES";

  const response = NextResponse.json({
    ok: true,
    user: { id: user.id, email: user.email, name: user.name, role },
  });
  return applySessionCookie(response, token);
}