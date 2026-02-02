# Sistema de Autenticación - Admin Portal

## Descripción

El Admin Portal ahora cuenta con un sistema completo de autenticación basado en password que protege todas las rutas del sistema. Los usuarios deben iniciar sesión antes de acceder a cualquier funcionalidad del dashboard.

---

## Características Implementadas

### 1. Login Page (`/login`)
- Formulario de login con email y password
- Validación de credenciales contra endpoint de AWS Lambda
- Mensajes de error amigables
- Indicador de carga durante autenticación
- Diseño responsive y moderno

### 2. Autenticación con JWT
- Tokens seguros firmados con HS256
- Cookies httpOnly para mayor seguridad
- Tokens válidos por 24 horas
- Verificación automática en cada request

### 3. Middleware de Protección
- Protege automáticamente todas las rutas del portal
- Redirige a `/login` si no hay sesión válida
- Permite acceso solo a rutas públicas sin autenticación

### 4. Session Management
- Context API para manejar estado de sesión
- Hook `useAuth()` disponible en todo el portal
- Auto-refresh de sesión
- Logout con limpieza de cookies

### 5. User Interface
- Botón de logout en el header
- Muestra email del usuario logueado
- Indicador de rol (Admin/User)

---

## Endpoints de Autenticación

### `POST /api/auth/login`
Autentica al usuario contra el microservicio de AWS.

**Request:**
```json
{
  "email": "admin@example.com",
  "password": "your-password"
}
```

**Response (Success):**
```json
{
  "success": true,
  "user": {
    "email": "admin@example.com",
    "userId": "user_123",
    "role": "admin"
  }
}
```

**Response (Error):**
```json
{
  "error": "Invalid credentials"
}
```

---

### `POST /api/auth/logout`
Cierra la sesión del usuario y elimina cookies.

**Response:**
```json
{
  "success": true
}
```

---

### `GET /api/auth/me`
Verifica si hay una sesión activa.

**Response (Authenticated):**
```json
{
  "authenticated": true,
  "user": {
    "email": "admin@example.com",
    "userId": "user_123",
    "role": "admin"
  }
}
```

**Response (Not Authenticated):**
```json
{
  "authenticated": false
}
```

---

## Configuración del Endpoint de Autenticación

### Variables de Entorno

Agrega estas variables en tu archivo `.env` o configuración de Docker:

```bash
# Endpoint de autenticación (AWS Lambda)
AUTH_ENDPOINT=https://ns0qzv0pu9.execute-api.us-east-1.amazonaws.com/api/client1/login

# Secret para firmar JWT tokens (¡CAMBIAR EN PRODUCCIÓN!)
JWT_SECRET=your-super-secret-key-change-this-in-production-use-long-random-string
```

### Ejemplo en `deploy_dashboard.sh`

```bash
docker run -d \
  --name metrics-dashboard \
  --restart=unless-stopped \
  -p 9002:9002 \
  -e AUTH_ENDPOINT="https://ns0qzv0pu9.execute-api.us-east-1.amazonaws.com/api/client1/login" \
  -e JWT_SECRET="$(openssl rand -base64 32)" \
  # ... otras variables ...
  metrics-dashboard:latest
```

---

## Flujo de Autenticación

### 1. Usuario sin sesión

```
1. Usuario accede a http://localhost:9002/
2. Middleware detecta que no hay token válido
3. Redirige automáticamente a http://localhost:9002/login
4. Usuario ve formulario de login
```

### 2. Login exitoso

```
1. Usuario ingresa email y password
2. Frontend envía POST a /api/auth/login
3. Backend llama al endpoint de AWS Lambda
4. Si credenciales son válidas:
   - Backend crea JWT token
   - Guarda token en cookie httpOnly
   - Frontend redirige a /
5. Middleware verifica token válido
6. Usuario accede al dashboard
```

### 3. Navegación con sesión activa

```
1. Usuario navega entre páginas (/usage, /billing, etc.)
2. Middleware verifica token en cada request
3. Si token es válido: permite acceso
4. Si token expiró: redirige a /login
```

### 4. Logout

```
1. Usuario hace click en "Logout" en el header
2. Frontend envía POST a /api/auth/logout
3. Backend elimina cookie de autenticación
4. Frontend redirige a /login
```

---

## Uso del Hook `useAuth()`

En cualquier componente del portal, puedes usar el hook para acceder a información de sesión:

```tsx
'use client';

import { useAuth } from '@/contexts/auth-context';

export function MyComponent() {
  const { user, loading, logout } = useAuth();

  if (loading) {
    return <div>Loading...</div>;
  }

  return (
    <div>
      <p>Email: {user?.email}</p>
      <p>Role: {user?.role}</p>
      <button onClick={logout}>Logout</button>
    </div>
  );
}
```

---

## Seguridad

### ✅ Implementado

1. **httpOnly Cookies**: Los tokens no son accesibles desde JavaScript del navegador
2. **Secure Cookies**: En producción, cookies solo se envían por HTTPS
3. **SameSite**: Protección contra CSRF attacks
4. **Token Expiration**: Tokens válidos por 24 horas
5. **Server-side Validation**: Middleware verifica tokens en cada request
6. **Logging**: Todos los intentos de login se registran

### ⚠️ Recomendaciones Adicionales

1. **Cambiar JWT_SECRET en producción**: Usa un secret largo y aleatorio
   ```bash
   openssl rand -base64 32
   ```

2. **HTTPS en producción**: Asegúrate de que el portal corra sobre HTTPS

3. **Rate Limiting**: Considera agregar límite de intentos de login

4. **Two-Factor Authentication**: Para mayor seguridad, implementa 2FA

---

## Logs de Autenticación

Todos los eventos de autenticación se registran en los logs del contenedor:

```bash
# Ver logs de autenticación
docker logs metrics-dashboard | grep "AUTH-LOGIN"
docker logs metrics-dashboard | grep "AUTH-LOGOUT"

# Ejemplos de logs
[2026-01-06T15:30:45.123Z] [AUTH-LOGIN] Login attempt for email: admin@example.com
[2026-01-06T15:30:45.456Z] [AUTH-LOGIN] Authentication successful for admin@example.com
[2026-01-06T15:30:45.789Z] [AUTH-LOGIN] Token created and cookie set for admin@example.com
```

---

## Troubleshooting

### Problema: "Invalid credentials" aunque el password es correcto

**Posibles causas:**
1. El endpoint de AWS no está respondiendo
2. El endpoint cambió de URL
3. Credenciales incorrectas en la base de datos

**Solución:**
```bash
# Verificar que el endpoint responde
curl -X POST https://ns0qzv0pu9.execute-api.us-east-1.amazonaws.com/api/client1/login \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@example.com","password":"test123"}'

# Ver logs del contenedor
docker logs metrics-dashboard --tail 50 | grep AUTH
```

---

### Problema: Redirige a /login constantemente

**Posibles causas:**
1. JWT_SECRET cambió entre requests
2. Cookies están bloqueadas en el navegador
3. Token expiró

**Solución:**
```bash
# Verificar que JWT_SECRET está configurado
docker exec metrics-dashboard printenv | grep JWT_SECRET

# Limpiar cookies del navegador
# En Chrome: DevTools > Application > Cookies > localhost:9002 > Eliminar "auth-token"

# Verificar logs
docker logs metrics-dashboard | grep MIDDLEWARE
```

---

### Problema: No puedo acceder a /login

**Solución:**
El middleware protege todas las rutas. Si hay algún problema, edita temporalmente el middleware:

```typescript
// src/middleware.ts
const PUBLIC_ROUTES = ['/login', '/api/auth/login', '/']; // Agregar '/' temporalmente
```

---

## Testing Manual

### 1. Probar login exitoso

```bash
curl -X POST http://localhost:9002/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@example.com","password":"correct-password"}' \
  -c cookies.txt
```

### 2. Probar acceso con sesión

```bash
curl http://localhost:9002/api/auth/me \
  -b cookies.txt
```

### 3. Probar logout

```bash
curl -X POST http://localhost:9002/api/auth/logout \
  -b cookies.txt
```

---

## Deployment

### 1. Actualizar código

```bash
# En tu máquina local
rsync -avz --progress \
  --exclude 'node_modules' \
  --exclude '.next' \
  ./ root@tu-vps-ip:~/metrics_dashboard/
```

### 2. Instalar dependencias

```bash
# En el VPS
ssh root@tu-vps-ip
cd ~/metrics_dashboard/
npm install jose
```

### 3. Rebuild y redeploy

```bash
bash deploy_dashboard.sh
```

### 4. Verificar deployment

```bash
# Verificar que el contenedor está corriendo
docker ps | grep metrics-dashboard

# Acceder al portal
# http://tu-vps-ip:9002 -> Debe redirigir a /login
```

---

## Archivos Modificados/Creados

### Nuevos archivos:
- `src/app/api/auth/login/route.ts` - Endpoint de login
- `src/app/api/auth/logout/route.ts` - Endpoint de logout
- `src/app/api/auth/me/route.ts` - Endpoint de verificación de sesión
- `src/app/login/page.tsx` - Página de login
- `src/contexts/auth-context.tsx` - Context para manejar sesión
- `src/middleware.ts` - Middleware de protección de rutas

### Archivos modificados:
- `src/app/(portal)/layout.tsx` - Agregado AuthProvider
- `src/components/layout/app-header.tsx` - Agregado botón de logout
- `package.json` - Agregada dependencia `jose`

---

## Próximos Pasos (Opcional)

1. **Forgot Password**: Agregar funcionalidad de recuperación de contraseña
2. **Remember Me**: Opción para mantener sesión por más tiempo
3. **Session Timeout Warning**: Advertir al usuario antes de que expire la sesión
4. **Audit Log**: Registrar todos los accesos en base de datos
5. **Role-based Access Control**: Restringir ciertas páginas según rol

---

## Soporte

Si encuentras problemas:
1. Revisa los logs con `docker logs metrics-dashboard`
2. Verifica que `AUTH_ENDPOINT` esté configurado correctamente
3. Asegúrate de que `JWT_SECRET` esté definido
4. Verifica que el puerto 9002 esté accesible
