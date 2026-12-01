import { type NextRequest, NextResponse } from "next/server";

/**
 * Optional HTTP Basic Auth for deployments. Enabled only when BASIC_AUTH_PASSWORD is set
 * (as a Fly secret in production); local development stays open. Any username is accepted
 * unless BASIC_AUTH_USER is set.
 */
export function proxy(request: NextRequest) {
  const password = process.env.BASIC_AUTH_PASSWORD;
  if (!password) return NextResponse.next();

  const expectedUser = process.env.BASIC_AUTH_USER;
  const header = request.headers.get("authorization") ?? "";
  if (header.startsWith("Basic ")) {
    try {
      const decoded = atob(header.slice(6));
      const sep = decoded.indexOf(":");
      const user = decoded.slice(0, sep);
      const pass = decoded.slice(sep + 1);
      const userOk = !expectedUser || safeEqual(user, expectedUser);
      if (sep >= 0 && safeEqual(pass, password) && userOk) return NextResponse.next();
    } catch {
      // Malformed header: fall through to 401.
    }
  }
  return new NextResponse("Authentication required", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="BLS Labor Data Chat", charset="UTF-8"' },
  });
}

/** Constant-time string comparison (length is still revealed, content is not). */
function safeEqual(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a);
  const eb = new TextEncoder().encode(b);
  let diff = ea.length ^ eb.length;
  for (let i = 0; i < Math.max(ea.length, eb.length); i++) diff |= (ea[i] ?? 0) ^ (eb[i] ?? 0);
  return diff === 0;
}

export const config = {
  // Everything except the health check (used by Fly) and Next's static build assets.
  matcher: ["/((?!api/v1/health|_next/static|_next/image).*)"],
};
