
# BINZX AI — Full-stack project

This project contains a real Express backend, persistent JSON database, username/password authentication, admin routes, Nexa API integration, dynamic model management, tool management, and a React/Vite interface.

## Requirements
- Node.js 20+ (Node 22 LTS recommended)
- Internet connection for Nexa API

## Setup (Windows PowerShell)
1. Extract the ZIP.
2. Open the `BINZX_AI_FullStack` folder in VS Code.
3. In terminal run:
   ```powershell
   npm.cmd install
   ```
4. Copy `.env.example` to `.env`.
5. Edit `.env`:
   - Set `SESSION_SECRET` to a long random string.
   - Set `ADMIN_USERNAME` (default ADMIN).
   - Set `ADMIN_PASSWORD` to a strong password of at least 12 characters.
   - Set `NEXA_API_KEY` to the newly rotated Nexa key.
6. Run:
   ```powershell
   npm.cmd run dev
   ```
7. Open `http://localhost:5173`.

## Admin access
The initial admin is provisioned from `ADMIN_USERNAME` and `ADMIN_PASSWORD` in `.env`.
In the chat input, enter `/ADMIN username password` and send. This authenticates against the server. The admin panel button appears after successful login.
Do not share `.env` or API keys.

A default `DeepSeek V4 Flash` model entry is created on first launch. It uses the Nexa endpoint path shown in the Nexa endpoint docs.

## Add AI models
Admin Panel → AI Model Management:
- Name: visible model name
- Endpoint path: Nexa endpoint path, e.g. `/api/deepseek-v4-flash`
- Provider: Nexa
- Access: Free or Full Access

The backend calls `NEXA_BASE_URL + endpoint`, adding `key` and `text` query parameters. It reads the answer from `content`, `result`, `response`, or `answer`.

## Important implementation notes
- Data is persisted in `data/db.json`.
- Uploaded files are stored in `uploads/`. This Nexa endpoint is text-only; file/image uploads are not sent to the model for vision analysis yet.
- Voice input uses browser speech recognition where supported.
- Guest quota is IP-based and stored for the configured reset window. For production behind a proxy, configure trusted proxy settings and use a stronger shared database/atomic rate limiter.
- Use HTTPS and a managed database before public production deployment. The included JSON store is suitable for local development/small private testing, not high-concurrency public production.
- The admin command is only a login entry point; credentials are verified server-side. Never put credentials in frontend source.
