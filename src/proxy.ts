import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

/**
 * trailingSlash stays on for canonical page URLs, but Next's automatic
 * redirect breaks API catch-all routes (Better Auth). With
 * skipTrailingSlashRedirect enabled, add the slash here for pages only.
 * A raw Location header is used because NextResponse.redirect(new URL())
 * normalizes the trailing slash away again.
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (pathname !== "/" && !pathname.endsWith("/") && !pathname.includes(".")) {
    return new NextResponse(null, {
      status: 308,
      headers: { location: `${request.nextUrl.origin}${pathname}/${search}` },
    });
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|.*\\..*).*)"],
};
