// src/app/api/auth/logout/route.ts
import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST() {
  const timestamp = new Date().toISOString();
  console.log(`[${timestamp}] [AUTH-LOGOUT] User logged out`);

  const response = NextResponse.json({ success: true });

  // Eliminar la cookie de autenticación
  response.cookies.delete('auth-token');

  return response;
}
