import {
  SESSION_COOKIE_NAME,
  verifySessionToken,
} from "@/lib/session-token";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-pip-path", pathname + request.nextUrl.search);
  requestHeaders.set("x-pip-method", request.method);

  const skipAuth =
    pathname === "/login" ||
    pathname === "/api/health" ||
    pathname.startsWith("/api/auth/");

  if (skipAuth) {
    requestHeaders.set("x-pip-auth-ms", "0");
    console.log(
      `[middleware] ${request.method} ${pathname} auth=0.0ms skipped`,
    );
    return NextResponse.next({ request: { headers: requestHeaders } });
  }

  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (!token) {
    requestHeaders.set("x-pip-auth-ms", "0");
    console.log(
      `[middleware] ${request.method} ${pathname} auth=0.0ms no-token`,
    );
    return redirectToLogin(request);
  }

  const authStart = performance.now();
  const payload = await verifySessionToken(token);
  const authMs = performance.now() - authStart;
  requestHeaders.set("x-pip-auth-ms", authMs.toFixed(2));
  console.log(
    `[middleware] ${request.method} ${pathname} auth=${authMs.toFixed(2)}ms`,
  );

  if (!payload) {
    const response = redirectToLogin(request);
    response.cookies.delete(SESSION_COOKIE_NAME);
    return response;
  }

  return NextResponse.next({ request: { headers: requestHeaders } });
}

function redirectToLogin(request: NextRequest) {
  const loginUrl = new URL("/login", request.url);
  if (request.nextUrl.pathname !== "/") {
    loginUrl.searchParams.set("next", request.nextUrl.pathname);
  }
  return NextResponse.redirect(loginUrl);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
