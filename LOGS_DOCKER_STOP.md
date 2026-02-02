# Guía para Monitorear Paradas de Contenedores Docker

## ¿Por qué se detienen los contenedores SOLOS?

Los contenedores de tenants se pueden detener automáticamente por:

1. **Facturación Automática (Cron Job)**: Ejecuta diariamente a las 10:20 AM (La Paz)
2. **Webhook de n8n**: Puede llamar al endpoint `/api/tenants/stop` cuando detecta suscripciones vencidas
3. **Llamadas manuales al API**: Usuarios o scripts externos

---

## Cómo Ver los Logs de Docker

### 1. Ver logs del contenedor `metrics-dashboard`

```bash
# Ver logs en tiempo real (sigue el log)
docker logs -f metrics-dashboard

# Ver últimas 100 líneas
docker logs metrics-dashboard --tail 100

# Ver logs desde una fecha específica
docker logs metrics-dashboard --since "2026-01-06T10:00:00"

# Buscar logs de STOP específicos
docker logs metrics-dashboard | grep "STOP-TENANT"

# Buscar logs de facturación (BILLING-CRON)
docker logs metrics-dashboard | grep "BILLING-CRON"
```

---

## Ejemplos de Logs que Verás

### Cuando un contenedor se DETIENE

```
[2026-01-06T14:23:45.123Z] [STOP-TENANT] REQUEST RECEIVED: {
  tenantId: 'client1',
  reason: 'Subscription expired',
  requestOrigin: '172.18.0.1',
  userAgent: 'node-fetch/2.6.7',
  bodyKeys: [ 'tenantId', 'reason' ]
}
[2026-01-06T14:23:45.234Z] [STOP-TENANT] Tenant verified: tenantId="client1" exists
[2026-01-06T14:23:45.345Z] [STOP-TENANT] Attempting to stop containers for tenantId="client1": [ 'vivace-app-client1' ]
[2026-01-06T14:23:45.456Z] [STOP-TENANT] REASON: Subscription expired
[2026-01-06T14:23:45.567Z] [STOP-TENANT] Executing: docker stop vivace-app-client1
[2026-01-06T14:23:47.890Z] [STOP-TENANT] SUCCESS: Stopped containers for tenantId="client1" in 2323ms
[2026-01-06T14:23:47.901Z] [STOP-TENANT] Containers stopped: [ 'vivace-app-client1' ]
```

### Cuando ejecuta el Cron de Facturación

```
================================================================================
[2026-01-06T10:20:00.000Z] [BILLING-CRON] ⏰ CRON TICK DETECTED - Scheduled task triggered
[2026-01-06T10:20:00.001Z] [BILLING-CRON] Executing runBilling()...
================================================================================
[2026-01-06T10:20:00.123Z] [BILLING-CRON] ======== BILLING RUN STARTED ========
[2026-01-06T10:20:00.124Z] [BILLING-CRON] Local Time (La Paz): 1/6/26, 10:20:00
[2026-01-06T10:20:00.125Z] [BILLING-CRON] Company: It's Vivace Music Academy & More, LLC (prod)
[2026-01-06T10:20:00.126Z] [BILLING-CRON] Management Status: TRIAL
[2026-01-06T10:20:00.127Z] [BILLING-CRON] Management Date: 2025-10-16
[2026-01-06T10:20:00.128Z] [BILLING-CRON] Fetching billing snapshot from database...
[2026-01-06T10:20:00.345Z] [BILLING-CRON] Invoice payload: {
  DESCRIPTION: '2026-01-06 — Scheduled Invoice Notification (TRIAL)',
  QUANTITY: 15,
  RATE: 10,
  TOTAL: 150,
  COMPANY_NAME: "It's Vivace Music Academy & More, LLC",
  DETAIL: '8 clientes, 12 proveedores, 3 admins',
  WEBHOOK: 'https://n8n.uqminds.org/webhook/invoice/8face104-05ef-4944-b956-de775fbf389d'
}
[2026-01-06T10:20:00.456Z] [BILLING-CRON] Sending invoice to n8n webhook...
[2026-01-06T10:20:01.789Z] [BILLING-CRON] ======== BILLING RUN COMPLETED SUCCESSFULLY ========
================================================================================
```

---

## Búsquedas Útiles

### Ver todos los stops de un tenant específico

```bash
docker logs metrics-dashboard | grep "STOP-TENANT" | grep "client1"
```

### Ver cuántas veces se ejecutó el cron de facturación

```bash
docker logs metrics-dashboard | grep "CRON TICK DETECTED"
```

### Ver stops que fallaron

```bash
docker logs metrics-dashboard | grep "STOP-TENANT" | grep "ERROR"
```

### Ver quién solicitó el stop (IP origen)

```bash
docker logs metrics-dashboard | grep "STOP-TENANT" | grep "requestOrigin"
```

### Ver los REASONS de los stops

```bash
docker logs metrics-dashboard | grep "REASON:"
```

---

## Identificar el Problema

### ¿El cron está ejecutándose a las 10:20 AM?

```bash
docker logs metrics-dashboard | grep "CRON TICK DETECTED"
```

Si ves entradas todos los días a las 10:20 AM, el cron está funcionando.

### ¿n8n está llamando al endpoint /api/tenants/stop?

```bash
docker logs metrics-dashboard | grep "STOP-TENANT" | grep "requestOrigin"
```

Si ves IPs externas (no localhost), probablemente n8n u otro servicio está haciendo las llamadas.

### ¿Qué contenedores se detuvieron recientemente?

```bash
# Ver stops de las últimas 24 horas
docker logs metrics-dashboard --since "24h" | grep "SUCCESS: Stopped containers"
```

---

## Exportar Logs a un Archivo

```bash
# Exportar todos los logs
docker logs metrics-dashboard > /tmp/metrics-dashboard-logs.txt

# Exportar solo logs de STOP
docker logs metrics-dashboard | grep "STOP-TENANT" > /tmp/stop-events.txt

# Exportar logs de facturación
docker logs metrics-dashboard | grep "BILLING-CRON" > /tmp/billing-events.txt
```

---

## Solución: Desactivar Stops Automáticos

Si quieres que **NO** se detengan automáticamente:

### Opción 1: Deshabilitar el Cron de Facturación

Edita el `docker-compose.yml` o el comando `docker run` y cambia:

```bash
-e CRON_EXPR="20 10 * * *"
```

A:

```bash
-e CRON_EXPR="0 0 31 2 *"  # Nunca se ejecuta (31 de febrero no existe)
```

### Opción 2: Verificar y Modificar n8n

Accede a: https://n8n.uqminds.org

Busca el workflow con ID: `8face104-05ef-4944-b956-de775fbf389d`

Verifica si hay un nodo que llama a `/api/tenants/stop` cuando detecta suscripciones vencidas.

---

## Monitoreo en Tiempo Real

Para ver los logs EN VIVO mientras trabajas:

```bash
# En una terminal, deja esto corriendo
docker logs -f metrics-dashboard | grep --line-buffered -E "(STOP-TENANT|BILLING-CRON)"
```

Esto mostrará SOLO eventos de facturación y stops, en tiempo real.

---

## Resumen

- **Endpoint que detiene contenedores**: `POST /api/tenants/stop`
- **Endpoint que verifica suscripción**: `GET /api/tenants/info?tenantId=X`
- **Cron de facturación**: Se ejecuta a las 10:20 AM La Paz (diariamente)
- **Webhook de n8n**: Probablemente llama a `/api/tenants/stop` cuando detecta vencimientos
- **Logs clave**: Busca `[STOP-TENANT]` y `[BILLING-CRON]` en los logs de Docker

¡Ahora tienes visibilidad completa de por qué y cuándo se detienen los contenedores!
