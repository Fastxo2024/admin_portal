// src/app/api/auth/login/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { SignJWT } from 'jose';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Secret para firmar el JWT (usa variable de entorno en producción)
const JWT_SECRET = new TextEncoder().encode(
  process.env.JWT_SECRET || 'your-secret-key-change-this-in-production'
);

// Endpoint de autenticación del microservicio
const AUTH_ENDPOINT = process.env.AUTH_ENDPOINT ||
  'https://ns0qzv0pu9.execute-api.us-east-1.amazonaws.com/api/client1/login';

export async function POST(req: NextRequest) {
  const timestamp = new Date().toISOString();

  try {
    const body = await req.json();
    const { email, password } = body;

    console.log(`[${timestamp}] [AUTH-LOGIN] Login attempt for email: ${email}`);

    // Validar que email y password estén presentes
    if (!email || !password) {
      console.warn(`[${timestamp}] [AUTH-LOGIN] Missing credentials`);
      return NextResponse.json(
        { error: 'Email and password are required' },
        { status: 400 }
      );
    }

    // Llamar al endpoint de autenticación
    console.log(`[${timestamp}] [AUTH-LOGIN] Calling auth endpoint: ${AUTH_ENDPOINT}`);

    const authResponse = await fetch(AUTH_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ email, password }),
    });

    const authData = await authResponse.json();

    console.log(`[${timestamp}] [AUTH-LOGIN] Auth response status: ${authResponse.status}`);

    // Si la autenticación falla
    if (!authResponse.ok) {
      console.warn(`[${timestamp}] [AUTH-LOGIN] Authentication failed for ${email}`);
      return NextResponse.json(
        { error: 'Invalid credentials' },
        { status: 401 }
      );
    }

    // VALIDACIÓN CRÍTICA: Solo permitir acceso a usuarios admin
    const userType = authData.user_type || authData.userType;
    const adminType = authData.admin_type || authData.user?.provider?.admin_type;

    console.log(`[${timestamp}] [AUTH-LOGIN] User type: ${userType}, Admin type: ${adminType}`);

    if (userType !== 'admin') {
      console.warn(`[${timestamp}] [AUTH-LOGIN] Access DENIED: User ${email} is not an admin (user_type: ${userType})`);
      return NextResponse.json(
        { error: 'Access denied. This portal is only for administrators.' },
        { status: 403 }
      );
    }

    // Autenticación y autorización exitosa
    console.log(`[${timestamp}] [AUTH-LOGIN] Access GRANTED for admin user: ${email} (${adminType})`);

    const userId = authData.user?.id || authData.userId || authData.id;
    const userName = authData.user?.name || authData.name || email.split('@')[0];

    const token = await new SignJWT({
      email,
      userId,
      userName,
      userType,
      adminType,
      role: 'admin',
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuedAt()
      .setExpirationTime('24h') // Token válido por 24 horas
      .sign(JWT_SECRET);

    // Crear la respuesta con el token en una cookie httpOnly
    const response = NextResponse.json(
      {
        success: true,
        user: {
          email,
          userId,
          userName,
          userType,
          adminType,
          role: 'admin',
        },
      },
      { status: 200 }
    );

    // Configurar cookie con el token
    response.cookies.set('auth-token', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 60 * 60 * 24, // 24 horas
      path: '/',
    });

    console.log(`[${timestamp}] [AUTH-LOGIN] Token created and cookie set for ${email}`);

    return response;
  } catch (error: any) {
    console.error(`[${timestamp}] [AUTH-LOGIN] Error during login:`, error?.message || error);
    return NextResponse.json(
      { error: 'Internal server error during authentication' },
      { status: 500 }
    );
  }
}
