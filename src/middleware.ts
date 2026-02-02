// src/middleware.ts
import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

// Rutas públicas que no requieren autenticación
const PUBLIC_ROUTES = ['/login'];

// Rutas de API que no requieren autenticación
const PUBLIC_API_ROUTES = [
  '/api/tenants/info', // CLINIC needs to check tenant subscription status
  '/api/billing/run', // Billing cron endpoint - no auth required
  '/api/tenants/stop', // Docker container stop endpoint - no auth required
  '/api/tenants/stop-expired', // Auto-stop expired grace period tenants - no auth required
];

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Permitir acceso a archivos estáticos y recursos
  if (
    pathname.startsWith('/_next') ||
    pathname.startsWith('/favicon.ico') ||
    pathname.startsWith('/static')
  ) {
    return NextResponse.next();
  }

  // Permitir acceso a rutas públicas
  if (PUBLIC_ROUTES.includes(pathname)) {
    return NextResponse.next();
  }

  // Permitir acceso a rutas de API públicas
  if (PUBLIC_API_ROUTES.some((route) => pathname.startsWith(route))) {
    return NextResponse.next();
  }

  // For protected routes, let the client-side handle auth check via sessionStorage
  // Middleware cannot access sessionStorage, so we'll use a simple cookie check
  const authCookie = request.cookies.get('admin-authenticated')?.value;

  if (!authCookie) {
    // No hay cookie de autenticación - redirigir a login
    console.log(`[MIDDLEWARE] No auth cookie found, redirecting to login from: ${pathname}`);
    return NextResponse.redirect(new URL('/login', request.url));
  }

  // Cookie presente - permitir acceso
  return NextResponse.next();
}

// Configurar qué rutas debe proteger el middleware
export const config = {
  matcher: [
    /*
     * Match all request paths except:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     */
    '/((?!_next/static|_next/image|favicon.ico).*)',
  ],
};
