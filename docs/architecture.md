# How MemoryFilm fits together

```mermaid
flowchart LR
  subgraph Phone["Customer's browser"]
    B[Site and film preview]
  end
  subgraph Ours["Our servers"]
    W[Web app]
    K[Worker]
    D[(Postgres: accounts, films, orders, job queue)]
    S[(Private storage: photos, voice, films, deletion records)]
  end
  subgraph Others["Outside companies, each optional"]
    P[Stripe]
    O[OpenAI]
    G[Google voices]
    M[Email]
  end
  B -- "names, words, choices" --> W
  B -- "photos, straight to storage by signed link" --> S
  B -- "card number" --> P
  W --> D
  K --> D
  K --> S
  W -- "email, order number, price" --> P
  P -- "signed notices" --> W
  W -- "names and answers" --> O
  K -- "approved words" --> G
  K -- "order facts, never film content" --> M
```

Trust changes hands at four places: browser to web app, browser to storage, payment notices, and the photo decoder. The decoder runs as a separate process with no keys in its environment.

## Purchase, film and refund are tracked apart

A film can be ready while its email is not, and money can go back while a film exists. Each has its own column.

```mermaid
stateDiagram-v2
  direction LR
  state "Payment (orders.payment_state)" as Pay {
    [*] --> pending: checkout opened
    pending --> paid: signed notice, or asked Stripe
    pending --> expired: page timed out or was closed
    expired --> paid: a late payment still counts
    paid --> refund_requested: full refund written down first
    refund_requested --> refunded: Stripe shows the full amount returned
    paid --> refunded: refunded at Stripe
    refund_requested --> paid: the bank decided a dispute against us
  }
  state "Film (exports.state)" as Film {
    [*] --> queued: paid
    queued --> rendering
    rendering --> checking
    checking --> ready: file passed every check
    rendering --> queued: failed, tries left
    rendering --> failed: third failure
    failed --> queued: operator pressed Retry
  }
```

| Question | Where the answer comes from |
|---|---|
| Was it paid? | Stripe. The return page only asks, and never decides |
| What was bought? | `orders.offer`, a copy made at checkout. A database trigger refuses changes to it |
| What does the film contain? | The frozen revision and manifest the customer previewed |
| How much was returned? | Stripe's running total, copied to `orders.refunded_cents` |
| Who may download? | Owner, payment state `paid`, not a duplicate, no lost dispute, film not deleted |

### What recovers what

| Trouble | What happens |
|---|---|
| Browser closes while paying | The signed notice completes the order. If it never comes, the worker asks Stripe within minutes |
| The same notice arrives twice, or late | Stored by event id and applied once. A refund that arrives first is kept until its payment does |
| Worker dies | Its two-minute lease ends and another worker takes the job. A finished upload is reused |
| Render fails three times | Buyer and operator are told. The order is refunded at its 24-hour deadline unless someone fixes it |
| Refund call times out | Written down first, then finished by the worker. It checks what was already returned before asking again |
| Two payments for one film | The second is refunded within a minute |
| Email fails | Retried apart from the film. The order page has everything the email would have said |
| Our records and Stripe disagree | Found by `pnpm reconcile`, which also runs every hour and raises an alert |

## What is where

**Pages.** `/`, `/create`, `/signin`, `/films`, `/films/[id]` (Photos, Memories, Words, Film), `/orders/[id]`, `/account`, `/help`, `/privacy`, `/terms`, `/operator`, `/demo-checkout/[session]` in demo mode, plus error and not-found pages.

**Requests.**

| Path under `/api` | Who | What |
|---|---|---|
| `auth/code`, `auth/verify`, `auth/signout` | Anyone | Sign-in codes and session |
| `auth/signout-all`, `account/export`, `account/close` | Signed in | Account controls |
| `projects`, `projects/[id]`, and its `status`, `uploads`, `assets`, `story`, `name-sample`, `preview`, `checkout` | Owner | Making a film |
| `orders/[id]`, and its `download`, `correction`, `support` | Owner | After buying |
| `operator/unlock`, `operator/orders/[id]` | Operator, then operator with a code | Retry, refund, correct, answer |
| `stripe/webhook` | Stripe's signature | Payment, refund and dispute notices |
| `storage/[token]` | A signed, expiring link | Files, when storage is on our own disk |
| `events` | Anyone | Three anonymous counts |
| `health` | Anyone | Up or down |

**Jobs.** `normalize_photo`, `prepare_preview`, `name_sample`, `render_export`, `send_email`, `purge_project`. Two lanes for quick work and one for renders, three tries each.

**Every minute.** Finish refunds, refund late and duplicate orders, ask about open payments, expire films and uploads, send reminders, flag stalled orders, decide whether to take new ones, and send alerts. **Every hour.** Compare records with Stripe and forget old data.

**Switches.** `CHECKOUTS_PAUSED`, `DAILY_FREE_SPEND_USD`, `AUTO_REFUND_DAILY_LIMIT`, `MAX_WAIT_HOURS`, `ALLOW_DEMO_PROVIDERS`. All are environment variables. See `.env.example`.

**Commands for an operator.** `pnpm reconcile`, `pnpm operator:enroll`, `pnpm db:migrate`, `pnpm storage:setup`.
