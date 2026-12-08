# GORU NUMBER PANEL

Telegram bot for UnixSMS Agent API, designed for Cloudflare Workers (webhook) + Cloudflare D1 (storage). No VPS required.

## Features
- Browse UnixSMS ranges and available numbers.
- Customers submit number allocation requests.
- Admin reviews pending requests and approves/rejects them.
- Admin maps a Telegram user to an existing UnixSMS client ID.
- Allocation is submitted to UnixSMS only after admin approval.

## API limitations
This bot follows the supplied UnixSMS OpenAPI document. The documented API has range, number, client, allocation, CDR and billing endpoints. It does not document client creation, deposits/payments, or OTP retrieval, so this project does not claim to provide those features.

## Deploy on Cloudflare
1. Create a Cloudflare account and open Workers & Pages.
2. Create a D1 database named `goru-number-panel-db`.
3. In D1 Console, execute the complete SQL from `schema.sql`.
4. Copy the D1 database ID into `wrangler.toml` where it says `REPLACE_WITH_YOUR_D1_DATABASE_ID`.
5. Connect this GitHub repository to a new Worker using Cloudflare Workers Builds, or deploy with Wrangler from a computer.
6. Add these Worker secrets in Settings > Variables and Secrets:
   - `TELEGRAM_BOT_TOKEN` — token from BotFather
   - `UNIXSMS_API_KEY` — UnixSMS Bearer API key
   - `ADMIN_TELEGRAM_ID` — your numeric Telegram user ID
   - `TELEGRAM_WEBHOOK_SECRET` — a random secret string (optional but recommended)
7. Bind the D1 database as `DB` in Worker Settings > Bindings.
8. Set Worker variables `DEFAULT_PAYMENT_TERM` (e.g. monthly) and `CLIENT_PRICE_PER_SMS` (numeric value configured for your UnixSMS account).

## Set Telegram webhook
After deployment, open this URL in a browser, replacing the placeholders. Keep the bot token private:
`https://api.telegram.org/bot<YOUR_BOT_TOKEN>/setWebhook?url=https://<YOUR_WORKER_HOST>/telegram/webhook&secret_token=<YOUR_WEBHOOK_SECRET>`

If you did not set a webhook secret, omit `&secret_token=...`.

## Admin commands
- `/link TELEGRAM_ID CLIENT_ID` — map a Telegram user to an existing UnixSMS client.
- `/pending` — show pending requests.
- `/approve REQUEST_ID` — submit allocation to UnixSMS.
- `/reject REQUEST_ID` — reject a request.

## Customer commands
- `/start`
- `/ranges`
- `/account`
- `/help`

## Important
Never commit bot tokens, API keys, webhook secrets, or customer credentials to GitHub. Add them only as Cloudflare Worker secrets. Test with a non-production UnixSMS client/number first. Approval calls the live allocation endpoint.
