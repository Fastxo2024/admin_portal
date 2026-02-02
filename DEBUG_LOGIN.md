# Debug: Login Issues

## Problema Identificado en Screenshot

Veo que el login está mostrando "Signing in..." pero parece estar bloqueado.

---

## Pasos para Debuggear

### 1. Abrir DevTools Console

Presiona `F12` en el navegador y ve a la pestaña **Console**.

Busca errores rojos. Probablemente verás algo como:

```
Failed to fetch
Network request failed
CORS error
```

---

### 2. Verificar Network Tab

En DevTools, ve a **Network** > **Fetch/XHR**

Busca el request a `/api/auth/login`

**Click en el request** y verifica:

- **Status:** ¿Qué código sale? (200, 401, 403, 500?)
- **Response:** ¿Qué dice el body?
- **Preview:** ¿Hay algún error?

---

### 3. Verificar el Endpoint de AWS

Abre una **nueva terminal** y prueba el endpoint directamente:

```bash
curl -X POST https://ns0qzv0pu9.execute-api.us-east-1.amazonaws.com/api/client1/login \
  -H "Content-Type: application/json" \
  -d '{"email":"marcorocadota@gmail.com","password":"TU_PASSWORD_AQUI"}' \
  -v
```

**Resultado esperado:**
```json
{
  "user": { ... },
  "user_type": "admin",
  "token": "...",
  "message": "Successfully authenticated"
}
```

Si ves un error 401 o 403, el password es incorrecto.

---

### 4. Verificar Logs del Contenedor

Si estás en el VPS, verifica los logs:

```bash
docker logs metrics-dashboard --tail 50 | grep AUTH
```

Deberías ver algo como:

```
[2026-01-06T...] [AUTH-LOGIN] Login attempt for email: marcorocadota@gmail.com
[2026-01-06T...] [AUTH-LOGIN] Calling auth endpoint: https://ns0qzv0pu9...
[2026-01-06T...] [AUTH-LOGIN] Auth response status: ???
```

El **"Auth response status"** te dirá qué pasó.

---

## Posibles Problemas y Soluciones

### Problema 1: "Failed to fetch" en Console

**Causa:** El frontend no puede conectarse al backend.

**Solución:**
```bash
# Verificar que el servidor Next.js está corriendo
# En desarrollo:
npm run dev

# En producción:
docker ps | grep metrics-dashboard
```

---

### Problema 2: CORS Error

**Causa:** Google Fonts está bloqueando (pero esto NO debería afectar el login).

**Solución:** Ignorar este error de Google Fonts por ahora. El login debería funcionar igual.

---

### Problema 3: 401 Unauthorized del endpoint de AWS

**Causa:** Email o password incorrecto.

**Solución:** Verifica tus credenciales. Prueba con curl (paso 3 arriba).

---

### Problema 4: 403 Forbidden (Access Denied)

**Causa:** El usuario NO es admin (user_type !== "admin").

**Logs esperados:**
```
[AUTH-LOGIN] Access DENIED: User email@example.com is not an admin (user_type: client)
```

**Solución:** Solo usuarios con `user_type: "admin"` pueden acceder.

---

### Problema 5: Network Timeout

**Causa:** El endpoint de AWS está caído o no responde.

**Solución:**
```bash
# Probar conectividad
ping ns0qzv0pu9.execute-api.us-east-1.amazonaws.com

# Probar el endpoint
curl https://ns0qzv0pu9.execute-api.us-east-1.amazonaws.com/api/client1/login
```

---

### Problema 6: "Signing in..." Infinito

**Causa:** El endpoint responde pero hay un error en el JavaScript.

**Solución:**
1. Abre DevTools Console
2. Busca errores rojos
3. Busca el stack trace
4. Reporta el error exacto

---

## Testing Rápido

### Opción 1: Bypass Temporal del Middleware

Si necesitas verificar que Next.js funciona, temporalmente desactiva el middleware:

```bash
# Renombrar el middleware para desactivarlo
mv src/middleware.ts src/middleware.ts.bak
```

Luego intenta acceder a `http://localhost:9002/` directamente.

**IMPORTANTE:** Volver a activarlo después:
```bash
mv src/middleware.ts.bak src/middleware.ts
```

---

### Opción 2: Test del Endpoint Directamente

Abre DevTools Console en el navegador y ejecuta:

```javascript
fetch('/api/auth/login', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    email: 'marcorocadota@gmail.com',
    password: 'TU_PASSWORD'
  })
})
.then(r => r.json())
.then(console.log)
.catch(console.error)
```

Esto te mostrará la respuesta exacta del endpoint.

---

## Información que Necesito

Para ayudarte mejor, por favor copia y pega:

1. **Console errors** (si hay)
2. **Network tab** - Response del `/api/auth/login` request
3. **Status code** del request
4. **Logs del contenedor** (si estás en Docker)

---

## Comandos Útiles

```bash
# Ver logs en tiempo real
docker logs -f metrics-dashboard

# Ver solo errores
docker logs metrics-dashboard 2>&1 | grep -i error

# Ver intentos de login
docker logs metrics-dashboard | grep "AUTH-LOGIN"

# Reiniciar contenedor si es necesario
docker restart metrics-dashboard
```

---

## ¿Qué URL estás usando?

- **Desarrollo local:** http://localhost:9002/login
- **VPS:** http://134.199.199.56:9002/login

Asegúrate de que el puerto 9002 esté abierto si estás en el VPS.
