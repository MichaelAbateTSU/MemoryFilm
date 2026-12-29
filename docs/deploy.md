# Deploying MemoryFilm

You need three things running: Postgres, the **web** image and the **worker** image. The worker needs about 2 CPUs and 4 GB of memory. It cannot run on a serverless platform.

```sh
docker build -f infra/Dockerfile --target web -t memoryfilm-web .
docker build -f infra/Dockerfile --target worker -t memoryfilm-worker .
```

Give both the same environment variables. Run migrations from the worker image before starting a new version:

```sh
docker run --rm --env-file .env memoryfilm-worker node --import tsx ../../packages/db/src/migrate.ts
```

Health checks are `GET /api/health` on the web app (port 3000) and `GET /` on the worker (port 3001). Keep the worker's port private.

To try both images on one machine in demo mode, run `docker compose --profile app up --build`.

## Set up each service

**App.** Set `APP_URL` to the public `https` address. Create `APP_SECRET` with `openssl rand -hex 32`. Changing it signs nobody out, but breaks open upload links, unused sign-in codes and operator keys. Set `TRUSTED_PROXY_HOPS` to the number of proxies in front of the web app, usually 1.

**Operators.** Set `OPERATOR_EMAILS` to the people who should see `/operator` and get alerts. Then run `pnpm operator:enroll their@email` once for each, on a machine that has the production environment. It prints a key for an authenticator app. Without a key, nobody can open `/operator`.

**Supabase.** Use the session pooler or direct connection string for `DATABASE_URL`. Run `pnpm storage:setup` to create two private buckets, one for finished media and one for uploads that refuses files over 20 MB. In Authentication, Email Templates, change the magic link and confirmation templates to include `{{ .Token }}`, because customers type a code instead of following a link. Add your own SMTP server there too, since the built-in one is heavily limited. Every table has row security on with no policies, so Supabase's public API can read nothing.

**Stripe.** Add a webhook endpoint at `https://<your site>/api/stripe/webhook` for these events:

- `checkout.session.completed`
- `checkout.session.async_payment_succeeded`
- `checkout.session.expired`
- `charge.refunded`
- `charge.dispute.created`
- `charge.dispute.closed`

Locally, `stripe listen --forward-to localhost:3000/api/stripe/webhook` prints a secret to use. Turn on email receipts in the Stripe dashboard.

**OpenAI.** Set the two price variables from the current pricing page. They only affect cost tracking and the daily limit.

**Google.** Enable the Cloud Text-to-Speech API and create a key restricted to it.

## What has not been tested

The OpenAI adapter was tested against a mock server. The default model is `gpt-6.1-terra`, because `gpt-5-mini` was shut down on December 11, 2026. The Stripe, Google and Supabase adapters have not been run against the live services, because no keys were available. Before launch, go through one full order with Stripe test keys, one film with a Google voice, and one upload, download and deletion with Supabase.

## Launch checklist

- [ ] The three live-service checks above pass.
- [ ] HEIC photos straight from an iPhone upload upright, in Safari on that phone.
- [ ] The preview plays with sound in Safari on iPhone and Chrome on Android.
- [ ] A finished film plays on an iPhone, an Android phone and a TV.
- [ ] A person has listened to both voices, the three tracks and several real names.
- [ ] A refund from `/operator` reaches Stripe and the order page, in full and in part.
- [ ] A test dispute in Stripe shows on `/operator`, and losing it ends the download.
- [ ] A deleted film leaves nothing in either bucket.
- [ ] A lawyer has reviewed `/privacy` and `/terms`. They are plain-language drafts.
- [ ] Tax, refund rules, use by or about children, and Remotion and voice licenses are settled.
- [ ] The name and domain are clear to use.
- [ ] Database backups run, and a restore has been tried.

## Running it day to day

[operations.md](operations.md) has the alerts, what to do about each, backups, rollback and capacity.

When you change how films look, add a new template version and keep the old one, because paid films must still render the way they were approved.
