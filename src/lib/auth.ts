import { prisma } from "@/lib/db";
import { beginApiTiming } from "@/lib/perf-timing";
import {
  SESSION_COOKIE_NAME,
  verifySessionToken,
} from "@/lib/session-token";
import type { UserRole } from "@prisma/client";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

export {
  applySessionCookie,
  clearSessionCookie,
  createSessionToken,
  SESSION_COOKIE_NAME,
} from "@/lib/session-token";
export { hashPassword, verifyPassword } from "@/lib/password";

export type SessionUser = {
  id: string;
  email: string;
  name: string;
  role: UserRole;
};

export async function getSession(): Promise<SessionUser | null> {
  await beginApiTiming();
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) {
    return null;
  }

  const payload = await verifySessionToken(token);
  if (!payload) {
    return null;
  }

  const user = await prisma.user.findUnique({
    where: { id: payload.userId },
    select: { id: true, email: true, name: true, role: true, active: true },
  });

  if (!user || !user.active) {
    return null;
  }

  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
  };
}

export async function requireUser(): Promise<SessionUser> {
  const session = await getSession();
  if (!session) {
    redirect("/login");
  }
  return session;
}

export async function requireAdmin(): Promise<SessionUser> {
  const session = await requireUser();
  if (session.role !== "ADMIN") {
    redirect("/");
  }
  return session;
}