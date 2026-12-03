import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

const publicPath = (pathname: string) =>
  pathname === "/login" ||
  pathname === "/forgot-password" ||
  pathname === "/reset-password" ||
  pathname.startsWith("/auth/") ||
  pathname === "/lobby" ||
  pathname === "/collections" || pathname.startsWith("/collections/") || pathname === "/events" || pathname.startsWith("/events/") ||
  pathname === "/community" || pathname.startsWith("/community/") || pathname.startsWith("/artworks/") ||
  pathname === "/trust" ||
  pathname === "/api/health" ||
  pathname.startsWith("/legal/") ||
  pathname.startsWith("/artists/");

export async function middleware(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !anonKey) return new NextResponse("身份服务暂时不可用，请稍后重试。", { status: 503 });

  let response = NextResponse.next({ request });
  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (cookiesToSet) => {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      }
    }
  });

  try {
    const pathname = request.nextUrl.pathname;
    // Health is a public probe and must not depend on the caller's workspace.
    if (pathname === "/api/health") return response;
    const isArtistWorkspace = pathname === "/artist" || pathname.startsWith("/artist/");
    const { data: { user } } = await supabase.auth.getUser();

    if (!user) {
      if (publicPath(pathname)) return response;
      if (pathname.startsWith("/api/")) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
      const loginUrl = request.nextUrl.clone();
      loginUrl.pathname = "/login";
      loginUrl.searchParams.set("next", `${pathname}${request.nextUrl.search}`);
      return NextResponse.redirect(loginUrl);
    }

    const [{ data: profile, error: profileError }, { data: artist, error: artistError }] = await Promise.all([
      supabase.from("profiles").select("role, account_status").eq("id", user.id).maybeSingle(),
      isArtistWorkspace
        ? supabase.from("artist_profiles").select("review_status").eq("user_id", user.id).maybeSingle()
        : Promise.resolve({ data: null, error: null })
    ]);

    if (profileError || artistError) throw new Error("Account lookup failed");
    if (!profile || profile.account_status !== "active") {
      if (publicPath(pathname)) return response;
      if (pathname.startsWith("/api/")) return NextResponse.json({ error: "account_unavailable" }, { status: 403 });
      const loginUrl = request.nextUrl.clone();
      loginUrl.pathname = "/login";
      loginUrl.searchParams.set("reason", "suspended");
      return NextResponse.redirect(loginUrl);
    }

    const adminAllowedPath =
      pathname.startsWith("/admin") ||
      pathname.startsWith("/profile") ||
      pathname.startsWith("/artists/") ||
      pathname === "/lobby" ||
      pathname === "/collections" || pathname.startsWith("/collections/") || pathname === "/events" || pathname.startsWith("/events/") ||
      pathname === "/community" || pathname.startsWith("/community/") || pathname.startsWith("/artworks/") ||
      pathname === "/trust" ||
      pathname === "/support" ||
      pathname.startsWith("/legal/") ||
      pathname === "/login" ||
      pathname.startsWith("/auth/") ||
      pathname === "/forgot-password" ||
      pathname === "/reset-password" ||
      pathname === "/api/telemetry/client-error";

    if (profile?.role === "admin" && !adminAllowedPath) {
      return NextResponse.redirect(new URL("/admin", request.url));
    }

    if (pathname.startsWith("/admin") && profile?.role !== "admin") {
      return NextResponse.redirect(new URL("/home", request.url));
    }

    if (isArtistWorkspace && (profile?.role !== "artist" || artist?.review_status !== "approved")) {
      return NextResponse.redirect(new URL("/profile?apply=artist", request.url));
    }
  } catch {
    if (publicPath(request.nextUrl.pathname)) return response;
    return new NextResponse("身份与权限服务暂时不可用，请稍后重试。", {
      status: 503,
      headers: { "Cache-Control": "no-store" }
    });
  }

  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.svg|images/|brand/).*)"]
};
