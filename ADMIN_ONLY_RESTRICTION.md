# Restricción de Acceso: Solo Administradores

## Cambios Implementados

El Admin Portal ahora **SOLO permite acceso a usuarios con `user_type: "admin"`**.

Cualquier usuario que no sea administrador será rechazado con un error 403, incluso si sus credenciales son correctas.

---

## Validación Implementada

### 1. Verificación en el Backend

**Archivo:** [route.ts](src/app/api/auth/login/route.ts)

Después de validar las credenciales contra AWS Lambda, el sistema verifica:

```typescript
const userType = authData.user_type || authData.userType;

if (userType !== 'admin') {
  console.warn(`[AUTH-LOGIN] Access DENIED: User ${email} is not an admin (user_type: ${userType})`);
  return NextResponse.json(
    { error: 'Access denied. This portal is only for administrators.' },
    { status: 403 }
  );
}
```

---

## Respuesta del Endpoint de AWS

Basado en tu ejemplo, el endpoint devuelve:

```json
{
  "user": {
    "id": 1244,
    "name": "Marco",
    "email": "marcorocadota@gmail.com",
    "provider": {
      "admin_type": "admin_super"
    }
  },
  "user_type": "admin",
  "admin_type": "admin_super",
  "token": "...",
  "message": "Successfully authenticated"
}
```

El sistema lee:
- ✅ `user_type` - DEBE ser `"admin"`
- ✅ `admin_type` - Puede ser `"admin_super"` u otro tipo
- ✅ `user.id` - ID del usuario
- ✅ `user.name` - Nombre del usuario
- ✅ `user.email` - Email del usuario

---

## Casos de Uso

### ✅ Caso 1: Usuario Administrador (PERMITIDO)

**Request:**
```json
POST /api/auth/login
{
  "email": "marcorocadota@gmail.com",
  "password": "correct-password"
}
```

**Response de AWS:**
```json
{
  "user_type": "admin",
  "admin_type": "admin_super"
}
```

**Resultado:**
- ✅ Login exitoso
- ✅ Token JWT creado
- ✅ Cookie de sesión establecida
- ✅ Redirige al dashboard

**Log:**
```
[2026-01-06T15:30:45.123Z] [AUTH-LOGIN] User type: admin, Admin type: admin_super
[2026-01-06T15:30:45.456Z] [AUTH-LOGIN] Access GRANTED for admin user: marcorocadota@gmail.com (admin_super)
```

---

### ❌ Caso 2: Usuario No-Admin (RECHAZADO)

**Request:**
```json
POST /api/auth/login
{
  "email": "client@example.com",
  "password": "correct-password"
}
```

**Response de AWS:**
```json
{
  "user_type": "client",  // ← NO ES "admin"
  "client": { ... }
}
```

**Resultado:**
- ❌ Login rechazado con error 403
- ❌ No se crea token
- ❌ Permanece en página de login

**Log:**
```
[2026-01-06T15:30:45.123Z] [AUTH-LOGIN] User type: client, Admin type: undefined
[2026-01-06T15:30:45.456Z] [AUTH-LOGIN] Access DENIED: User client@example.com is not an admin (user_type: client)
```

**Mensaje de Error:**
```
Access denied. This portal is only for administrators.
```

---

### ❌ Caso 3: Provider User (RECHAZADO)

**Request:**
```json
POST /api/auth/login
{
  "email": "provider@example.com",
  "password": "correct-password"
}
```

**Response de AWS:**
```json
{
  "user_type": "provider",  // ← NO ES "admin"
  "provider": { ... }
}
```

**Resultado:**
- ❌ Login rechazado con error 403
- ❌ Mensaje: "Access denied. This portal is only for administrators."

---

## Información Almacenada en el Token JWT

Para usuarios administradores autorizados, el token incluye:

```json
{
  "email": "marcorocadota@gmail.com",
  "userId": 1244,
  "userName": "Marco",
  "userType": "admin",
  "adminType": "admin_super",
  "role": "admin",
  "iat": 1767729196,
  "exp": 1767772396
}
```

---

## Interfaz de Usuario

### Login Page

**Título actualizado:**
```
Admin Portal
Administrators only - Enter your credentials to access
```

### Mensajes de Error

**Error 403 (No es admin):**
```
Access denied. This portal is only for administrators.
```

**Error 401 (Credenciales incorrectas):**
```
Invalid email or password.
```

### Header del Portal

Después de login exitoso, el header muestra:

```
┌─────────────────────────┐
│ Marco                   │  ← Nombre del usuario
│ marcorocadota@gmail.com │  ← Email
│ Super Admin             │  ← Tipo de admin (azul)
├─────────────────────────┤
│ Profile                 │
│ Logout                  │
└─────────────────────────┘
```

---

## Logs de Auditoría

### Usuario Admin Permitido

```
[2026-01-06T15:30:45.123Z] [AUTH-LOGIN] Login attempt for email: marcorocadota@gmail.com
[2026-01-06T15:30:45.234Z] [AUTH-LOGIN] Calling auth endpoint: https://ns0qzv0pu9...
[2026-01-06T15:30:45.567Z] [AUTH-LOGIN] Auth response status: 200
[2026-01-06T15:30:45.678Z] [AUTH-LOGIN] User type: admin, Admin type: admin_super
[2026-01-06T15:30:45.789Z] [AUTH-LOGIN] Access GRANTED for admin user: marcorocadota@gmail.com (admin_super)
[2026-01-06T15:30:45.890Z] [AUTH-LOGIN] Token created and cookie set for marcorocadota@gmail.com
```

### Usuario No-Admin Rechazado

```
[2026-01-06T15:35:12.123Z] [AUTH-LOGIN] Login attempt for email: client@example.com
[2026-01-06T15:35:12.234Z] [AUTH-LOGIN] Calling auth endpoint: https://ns0qzv0pu9...
[2026-01-06T15:35:12.567Z] [AUTH-LOGIN] Auth response status: 200
[2026-01-06T15:35:12.678Z] [AUTH-LOGIN] User type: client, Admin type: undefined
[2026-01-06T15:35:12.789Z] [AUTH-LOGIN] Access DENIED: User client@example.com is not an admin (user_type: client)
```

---

## Ver Logs en Producción

```bash
# Ver intentos de login
docker logs metrics-dashboard | grep "AUTH-LOGIN"

# Ver solo usuarios rechazados
docker logs metrics-dashboard | grep "Access DENIED"

# Ver solo usuarios permitidos
docker logs metrics-dashboard | grep "Access GRANTED"

# Ver logs en tiempo real
docker logs -f metrics-dashboard | grep "AUTH-LOGIN"
```

---

## Archivos Modificados

### 1. API de Login
**Archivo:** [route.ts](src/app/api/auth/login/route.ts)
- ✅ Validación de `user_type === "admin"`
- ✅ Extracción de `admin_type`
- ✅ Logs detallados de aceptación/rechazo
- ✅ Token JWT con información completa del usuario

### 2. API de Sesión
**Archivo:** [route.ts](src/app/api/auth/me/route.ts)
- ✅ Devuelve `userName`, `userType`, `adminType`

### 3. Página de Login
**Archivo:** [page.tsx](src/app/login/page.tsx)
- ✅ Mensaje específico para error 403
- ✅ Título actualizado: "Administrators only"

### 4. Auth Context
**Archivo:** [auth-context.tsx](src/contexts/auth-context.tsx)
- ✅ Interface `User` actualizada con campos adicionales

### 5. Header del Portal
**Archivo:** [app-header.tsx](src/components/layout/app-header.tsx)
- ✅ Muestra nombre del usuario
- ✅ Muestra tipo de admin (Super Admin/Administrator)

---

## Testing

### Probar con Usuario Admin

```bash
curl -X POST http://localhost:9002/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"marcorocadota@gmail.com","password":"tu-password"}' \
  -v
```

**Respuesta esperada:** `200 OK`

```json
{
  "success": true,
  "user": {
    "email": "marcorocadota@gmail.com",
    "userId": 1244,
    "userName": "Marco",
    "userType": "admin",
    "adminType": "admin_super",
    "role": "admin"
  }
}
```

---

### Probar con Usuario No-Admin

```bash
curl -X POST http://localhost:9002/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"client@example.com","password":"password"}' \
  -v
```

**Respuesta esperada:** `403 Forbidden`

```json
{
  "error": "Access denied. This portal is only for administrators."
}
```

---

## Deployment

No se requieren cambios adicionales en el deployment. Los cambios son solo en código.

```bash
# Deploy normal
cd ~/mr/vivace-metrics/metrics_dashboard/
bash deploy_dashboard.sh
```

---

## Resumen

✅ **Solo usuarios con `user_type: "admin"` pueden acceder**
✅ **Validación en el backend, imposible bypass**
✅ **Logs detallados de quién intenta acceder**
✅ **Mensajes de error claros**
✅ **Información completa del admin en el header**

---

## Soporte

Si un administrador legítimo es rechazado:
1. Verificar que su cuenta tenga `user_type: "admin"` en la base de datos
2. Revisar los logs con `docker logs metrics-dashboard | grep AUTH-LOGIN`
3. Verificar que el endpoint de AWS esté devolviendo correctamente el campo `user_type`
