# CustomerCRM Marketing — MVP

A focused CRM for customer management, tags, sales pipeline and **operator-confirmed one-to-one SMS**. Built with Java 21, Spring Boot 3.5, PostgreSQL, React, TypeScript and Vite.

## Features
- Customer records with Australian mobile number normalization, search and duplicate phone protection
- Tags, assign/remove tags, customer notes and activity history
- Sales pipeline: New → Visited → Quoted → Follow-up → Won / Lost
- SMS composer with consent checks, request deduplication and stored audit trail
- Safe **preview mode** by default; ClickSend integration enabled only by explicit environment configuration
- Single-admin Basic Auth for MVP. No passwords, personal customer records or API keys are committed.

[中文启动与使用指南](docs/START_HERE_ZH.md) · [使用 Supabase 云数据库的中文指南](docs/SUPABASE_SETUP_ZH.md) · [ERP 同步与营销分组说明](docs/ERP_SYNC_AND_CAMPAIGNS_ZH.md)

## Cloud database option — Supabase

For a separate Supabase PostgreSQL project, copy `.env.supabase.example` to `.env.supabase`, add the **Connect → Session pooler (5432)** credentials with `sslmode=require`, then run:

```bash
docker compose --env-file .env.supabase -f docker-compose.supabase.yml up --build
```

This launches only the web and API containers (no local database). See [中文 Supabase 配置指南](docs/SUPABASE_SETUP_ZH.md). Do not commit `.env.supabase` or use real client data without authorization and a security review.

## Quick start with Docker
1. Install Docker Desktop and Docker Compose.
2. Copy `.env.example` to `.env`. Set **strong and unique** `CRM_ADMIN_PASSWORD` and `DB_PASSWORD`.
3. Run `docker compose up --build`.
4. Visit **http://localhost:3000** and sign in with the credentials from `.env`.
5. Add a test customer and tags, create an opportunity, and preview a test SMS.

The frontend calls `/api` via Nginx. The backend is not exposed on the host. Local development uses HTTP; **use HTTPS, private network controls, backups and proper identity management before real customer data or internet deployment**.

## Development without Docker
Use Java 21 and Maven for `backend/`; Node.js 22+ for `frontend/`; PostgreSQL 16+.
- Start PostgreSQL and configure `DB_URL`, `DB_USER`, `DB_PASSWORD`, `CRM_ADMIN_USERNAME`, `CRM_ADMIN_PASSWORD`.
- `cd backend && mvn spring-boot:run`
- `cd frontend && npm install && npm run dev` (Vite proxies `/api` to http://localhost:8080).

## SMS
Default `SMS_MODE=preview`: tapping Send records a **PREVIEW** only, without contacting ClickSend.
For live SMS set `SMS_MODE=clicksend`, `CLICKSEND_USERNAME`, `CLICKSEND_API_KEY`, and an appropriately configured `SMS_FROM`. The backend requires a marketing-consent record for marketing messages and prevents marketing sends to opted-out contacts. This is not a complete compliance solution; review Australian Spam Act / Sender ID obligations before live marketing.

Provider acceptance/queueing **does not prove handset delivery**. Delivery receipts and inbound STOP automation are phase-2 items. Process opt-outs manually and immediately in this MVP.

### ClickSend connection check and SMS testing

In the customer single-SMS page or **SMS & email → Bulk SMS**, see the
**ClickSend SMS connection** section. Its **Test ClickSend API** button sends
one test request to the ClickSend official non-delivering synthetic number
`+61411111111`. According to ClickSend, this number is not delivered or
billed. This confirms API access, not mobile-handset delivery. No API keys
are shown on the web page.

Find your **API Username** and **API Key** in your own ClickSend dashboard,
then fill your *local* `.env` with:

```dotenv
CLICKSEND_USERNAME=your_api_username
CLICKSEND_API_KEY=your_api_key
SMS_MODE=preview
SMS_TEST_ONLY=true
SMS_TEST_PHONE=
BULK_SMS_ENABLED=false
```

Restart the backend (it reads environment variables only at startup).
With valid credentials the API test button becomes enabled, even while SMS
remains in preview mode. It can then confirm ClickSend access at no cost.
Do not copy API keys into chats or source control.

For a **single SMS to your own phone**, explicitly set
`SMS_TEST_PHONE=your_own_Australian_mobile`, switch to
`SMS_MODE=clicksend`, restart the backend, and use a fictional SERVICE
customer with your own number. Such a message may incur a standard charge.
While `SMS_TEST_ONLY=true`, other real numbers cannot be sent to, and bulk
live sends remain disabled independently by `BULK_SMS_ENABLED=false`.
Do not remove these restrictions to send marketing SMS without documented
consent, sender identification, and working STOP/opt-out management.
ClickSend QUEUED is not proof of delivery. Australian alphanumeric sender
IDs need appropriate registration.

`GET /api/sms/connection` returns safe configuration status and
`POST /api/sms/test-connection` sends the non-delivering provider test.

## API summary
- `GET /api/me` — credential check
- `GET|POST /api/customers`, `GET|PUT /api/customers/{id}`
- `GET|POST /api/tags`, `DELETE /api/tags/{id}`
- `POST|DELETE /api/customers/{id}/tags/{tagId}`
- `GET|POST /api/customers/{id}/activities`
- `GET|POST /api/deals`, `PATCH /api/deals/{id}/stage`
- `GET /api/customers/{id}/sms`, `POST /api/sms/send`

See [docs/IMPLEMENTATION.md](docs/IMPLEMENTATION.md) for scope, test criteria and follow-on work.

## Security notes
This repo is public. Never commit `.env`, `application-local.yml`, production data dumps, or credentials. Credentials are kept in memory only on the frontend (sign-in required after reload). The MVP supports a single admin account only; team accounts, fine-grained permissions, inbound SMS and delivery receipt webhooks are not yet implemented.

## ERP sync and communications (optional)

- When an **approved** ERP read-only API is configured, signing in triggers a best-effort sync of customers assigned to the configured sales owner. A manual Sync button is also provided.
- Segments: no orders, has orders, ordered under A$3,000, A$3,000–5,999, A$6,000–8,999 and A$9,000+ (based on ERP totalSpendCents).
- One-to-one SMS remains available, plus explicit-recipient bulk SMS **preview**, with consent checks and a separate live-bulk guard.
- Email buttons create a single or BCC draft in a local email app; the CRM does not send email.
- No ERP endpoint or token has been verified or configured yet. See the Chinese guide for setup and privacy/consent restrictions.

### 中文 / English interface

The CRM interface now supports **English** and **简体中文**. Use the **English / 中文**
selector on the login page or in the top-right of the workspace. Your preference
is saved locally in the browser and remains after refresh or sign-out. Switching
language changes interface labels, not customer records or outgoing message content.

### Email marketing permission controls

Customer details and **SMS & email → Bulk email** now include a per-customer
**Manage email permission / 管理邮件权限** action. Granting permission requires a
valid email and explicit operator confirmation of genuine customer consent.
The consent source/evidence text is optional; any provided source is retained.
This is not a blanket "allow all" setting. Revoking permission
immediately excludes that contact from the recipient list; the server enforces
opt-outs and do-not-email flags. Permission changes are noted in the customer's
activity history. No live emails are sent by the CRM: bulk email opens a BCC
**draft** in the user's email application. Use only with documented consent and
company approval for external customer data processing.
