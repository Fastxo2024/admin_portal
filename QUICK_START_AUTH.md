# Quick Start - Sistema de Autenticación

## Instalación Rápida

### 1. Instalar dependencias

```bash
cd metrics_dashboard
npm install
```

Esto instalará automáticamente la dependencia `jose` que se agregó al `package.json`.

---

## 2. Configurar Variables de Entorno (Desarrollo)

Crea un archivo `.env.local` en la raíz del proyecto:

```bash
# .env.local
AUTH_ENDPOINT=https://ns0qzv0pu9.execute-api.us-east-1.amazonaws.com/api/client1/login
JWT_SECRET=dev-secret-key-change-in-production
```

---

## 3. Ejecutar en Desarrollo

```bash
npm run dev
```

Abre tu navegador en: http://localhost:9002

Deberías ver la página de login automáticamente.

---

## 4. Probar el Login

### Credenciales de Prueba

Usa las credenciales de los usuarios que YA TIENES CREADOS en tu sistema:

```
Email: tu-email@gmail.com
Password: tu-password
```

El sistema validará contra el endpoint de AWS que ya tienes configurado.

---

## 5. Deploy en Producción (VPS)

```bash
# Desde tu máquina local, sincronizar archivos
rsync -avz --progress \
  --exclude 'node_modules' \
  --exclude '.next' \
  --exclude '.git' \
  ./ root@134.199.199.56:~/mr/vivace-metrics/metrics_dashboard/

# Conectarte al VPS
ssh root@134.199.199.56

# Ir al directorio
cd ~/mr/vivace-metrics/metrics_dashboard/

# Instalar dependencias (incluye 'jose')
npm install

# Ejecutar deployment
bash deploy_dashboard.sh
```

El script automáticamente:
- ✅ Genera un JWT secret aleatorio y seguro
- ✅ Configura AUTH_ENDPOINT
- ✅ Construye la imagen Docker
- ✅ Levanta el contenedor con todas las variables

---

## 6. Verificar que Funciona

### Acceder al portal

```
http://134.199.199.56:9002
```

Deberías ser redirigido a `/login` automáticamente.

### Ver logs

```bash
# Ver logs de autenticación
docker logs metrics-dashboard | grep AUTH

# Ver logs en tiempo real
docker logs -f metrics-dashboard
```

---

## Flujo de Uso

### Primera vez:
1. Accede a http://tu-vps:9002
2. Te redirige automáticamente a /login
3. Ingresas email y password
4. Sistema valida contra AWS Lambda
5. Si es correcto, crea sesión y te redirige al dashboard
6. Navegas libremente por todo el portal

### Sesiones futuras:
1. Accedes a http://tu-vps:9002
2. Si tu sesión sigue válida (< 24h), entras directamente
3. Si expiró, te pide login nuevamente

### Logout:
1. Click en ícono de usuario (esquina superior derecha)
2. Click en "Logout"
3. Sesión cerrada, redirige a /login

---

## Troubleshooting Rápido

### Problema: "Invalid credentials" con credenciales correctas

**Solución:**
```bash
# Verificar que el endpoint de AWS responde
curl -X POST https://ns0qzv0pu9.execute-api.us-east-1.amazonaws.com/api/client1/login \
  -H "Content-Type: application/json" \
  -d '{"email":"tu-email@gmail.com","password":"tu-password"}'

# Debería responder con datos del usuario
```

---

### Problema: Redirige constantemente a /login

**Solución:**
```bash
# Verificar que JWT_SECRET está configurado
docker exec metrics-dashboard printenv | grep JWT_SECRET

# Limpiar cookies del navegador
# Chrome: DevTools > Application > Cookies > Eliminar "auth-token"
```

---

### Problema: Error al instalar dependencias

**Solución:**
```bash
# Borrar node_modules y reinstalar
rm -rf node_modules package-lock.json
npm install
```

---

## Personalización

### Cambiar tiempo de expiración de sesión

Edita [route.ts](src/app/api/auth/login/route.ts):

```typescript
.setExpirationTime('24h') // Cambiar a '7d' para 7 días, '1h' para 1 hora, etc.
```

Y también en [route.ts](src/app/api/auth/login/route.ts):

```typescript
maxAge: 60 * 60 * 24, // Segundos - cambiar según lo que pongas en setExpirationTime
```

---

### Cambiar endpoint de autenticación

Si necesitas usar otro endpoint, cambia la variable de entorno:

```bash
-e AUTH_ENDPOINT="https://tu-nuevo-endpoint.com/login"
```

El endpoint DEBE aceptar:
```json
{
  "email": "...",
  "password": "..."
}
```

Y responder con status 200 si es correcto, o 401/400 si falla.

---

## Archivos Clave

```
metrics_dashboard/
├── src/
│   ├── app/
│   │   ├── api/auth/
│   │   │   ├── login/route.ts      ← Login endpoint
│   │   │   ├── logout/route.ts     ← Logout endpoint
│   │   │   └── me/route.ts         ← Verificar sesión
│   │   └── login/
│   │       └── page.tsx            ← Página de login UI
│   ├── contexts/
│   │   └── auth-context.tsx        ← Context de autenticación
│   ├── middleware.ts               ← Protección de rutas
│   └── components/layout/
│       └── app-header.tsx          ← Botón de logout
├── AUTH_SETUP.md                   ← Documentación completa
└── deploy_dashboard.sh             ← Script de deployment
```

---

## Próximos Pasos

1. ✅ Deploy a producción
2. ✅ Probar login con usuarios reales
3. ✅ Verificar logs de autenticación
4. 🔒 (Opcional) Agregar 2FA
5. 🔒 (Opcional) Agregar "Remember Me"
6. 🔒 (Opcional) Agregar rate limiting

---

¡Listo! Ahora tu Admin Portal está completamente protegido con autenticación.
