# Running MemoryFilm

## Targets

Starting points, not promises. A short local run cannot prove any of the 30-day numbers.

| What we measure | Counted as | Target | Where | Tell someone when | Then |
|---|---|---|---|---|---|
| Site is up | Good answers from `GET /api/health` ÷ all checks, each minute, 30 days | 99.9% | An outside uptime service (**you must add one**) | 3 failures in a row | [Site down](#site-down) |
| Checkout works | Checkouts opened ÷ tries, leaving out declined cards and our own pauses, 30 days | 99.9% | Web logs, `provider_error` | 3 in 10 minutes | [Stripe trouble](#stripe-trouble) |
| Films arrive on time | Paid orders delivered within 24 hours ÷ paid orders that reached 24 hours, 30 days | 99.5% | `orders`, `exports` | `order_stalled` at 10 minutes | [Films not arriving](#films-not-arriving) |
| Money matches | Paid orders with no urgent finding ÷ paid orders, hourly | 100% | `pnpm reconcile` | Any `check_…` alert | [Money does not match](#money-does-not-match) |
| Charged twice, lost order, wrong person | Count | 0 | Same, and support messages | Every single one | Treat as an incident |
| Page speed | Largest item painted, 75th percentile of real visits | 2.5 s | Not measured in the field yet | | |

99.9% allows 43 minutes down in 30 days. If that is used up, stop shipping features until the cause is fixed. The allowance never covers a wrong charge or a leak.

## Alerts

Alerts go to `OPERATOR_EMAILS` and show on `/operator`. The page never shows photos, names or stories. Email is the only channel, so **if email is down you hear nothing**. Use an outside uptime check as the second one.

| Alert | First, safely | If that does not help |
|---|---|---|
| `render_failed` | Read the error on `/operator`, fix the cause, press Retry | Refund. It happens by itself at 24 hours |
| `order_stalled` | Is a worker running? `GET :3001` on it should answer 200 | Restart the worker. Jobs resume |
| `checkout_closed` | The page says why. It reopens by itself once films move again | Add a worker |
| `customer_message` | Answer it on `/operator` | |
| `duplicate_payment`, `paid_after_deletion` | Nothing. The refund goes out within a minute | Check Stripe if the order still says paid after 10 minutes |
| `refund_limit` | More than 20 automatic refunds today. Find out why before raising `AUTO_REFUND_DAILY_LIMIT` | Pause orders |
| `payment_mismatch`, `payment_without_order` | Compare with Stripe. Change nothing until you understand it | Refund in Stripe. The site follows |
| `dispute` | Answer in the Stripe dashboard before its deadline | |
| `check_…` | Run `pnpm reconcile` | [Money does not match](#money-does-not-match) |
| `email_failed` | Check the mail service. The order page has the same information | |
| `purge_failed` | Fix storage access. Deleted files may still exist | Treat as a data incident after a day |
| `preview_failed` | One is noise. Several mean the voice service is down | |

## If you are away for 72 hours

| | |
|---|---|
| Orders keep working | Yes, while the web app, worker, database and Stripe are up |
| The worker stops | After 30 minutes new orders close. Paid orders wait. They restart with the worker, or are refunded at 24 hours if maintenance is running |
| **The worker is off for all 72 hours** | **Nothing sends refunds, because the worker does it.** New orders stay closed, so the number owed cannot grow. Refunds go out in the first minutes after it returns. Your host must restart it automatically |
| Films fail one after another | After three failures new orders close. Each is refunded at its deadline, up to 20 a day |
| Free use runs wild | Stops at $5 a day |
| Customers write to you | Messages wait. The site promises an answer, not a time |
| A dispute arrives | Stripe gives days, not hours |

## Runbooks

Each starts with making things safe. Write down times and what you did.

### Site down
1. Check the host's status page, then the web log.
2. If a deploy just happened, [roll back](#deploying-and-rolling-back).
3. Database away? The home page still loads, editors keep typed words and save them later, and paid orders are safe.
4. After: order page opens, `pnpm reconcile` is clean.

### Films not arriving
1. `/operator` shows the line. Is the worker healthy? Is its disk full? (`disk_full`)
2. Restart or add a worker. Two may run at once safely.
3. Many orders late? Write to those buyers. Their order page already shows the refund time.
4. After: the line is moving and new orders have reopened.

### Stripe trouble
1. Check status.stripe.com. Buyers are told they were not charged and their film is saved.
2. Do nothing about paid orders. Missed notices are fetched by the worker, or later by `pnpm reconcile --repair`.
3. After: `pnpm reconcile --days 3` is clean.

### Money does not match
1. Set `CHECKOUTS_PAUSED=1` if more than one order is affected, and restart the web app.
2. Run `pnpm reconcile`. It changes nothing and says what each finding means.
3. A payment we missed: `pnpm reconcile --repair`. It does what the notice would have done.
4. Anything else: fix it in Stripe. Do not edit orders in the database.
5. After: clean, and one test order goes through.

### Costs running away
1. Set `DAILY_FREE_SPEND_USD` lower and restart. Paid orders are not affected.
2. Revoke the OpenAI or Google key if spending continues outside the app. Films then use people's own words and the local voice.

### Something private got out
1. Stop the leak: pause orders, revoke the key or take the site down.
2. Keep logs and a database copy. Do not clean up yet.
3. Change keys in this order: Supabase service key, database password, Stripe, OpenAI, Google, email, `APP_SECRET`. After `APP_SECRET`, enroll operators again. To sign everyone out, empty the `sessions` table.
4. List whose data, what kind, and since when. **Call a lawyer.** Many states set deadlines for telling people.
5. After: the hole is closed and has a test.

### A person asks about an order or their data
Find the order by its number on `/operator`. They can export and delete by themselves under Account. To change an email address, check they control both, then update `users.email`.

## Backups

| | Aim | Today |
|---|---|---|
| Most data lost | 24 hours | Depends on your host. Supabase Pro makes a daily backup and keeps 7. **Files are not in it** |
| Time to restore | 4 hours | Half a second for a tiny test database. Unknown for yours |

Files need no copy for buyers who download within 30 days, but losing storage means refunding everyone waiting or not yet finished. Decide if that is acceptable.

**To restore:**
1. Stop the web app and the workers.
2. Restore the database next to the old one. Do not overwrite it.
3. Run `pnpm db:migrate`.
4. Start **one** worker. It first deletes again whatever was deleted after the backup, from records kept with the files.
5. Run `pnpm reconcile --repair`. It finds payments made after the backup.
6. Start the web app. People who signed in after the backup must sign in again.

`pnpm drill:restore` does all of this on test data. **Try it once with your real host's backup before launch.** An order that was created after the backup is gone from the database. Its payment appears as `payment_without_order` and must be refunded in Stripe.

## Deploying and rolling back

1. Run the migration from the new worker image. Migrations only add.
2. Replace the worker, then the web app. A stopped worker hands its job back, and the next one continues.
3. Check: health, home page, sign in, `pnpm reconcile`.

**Rolling back from this release.** Start the old images. The old code works on the new tables, and a test covers opening a checkout that way. It does not know about partial refunds, late refunds or closing orders by itself, so go forward again soon. Do not undo the migration. It holds refund amounts.

## How much it can take

Measured on a machine with 2 CPUs that also ran the database and the load generator, so a real server should do better. Results: [load](release/drill/load.json), [busy day](release/drill/busy-day.json).

| | Shown |
|---|---|
| Web app, mix of pages and status checks | About 300 requests a second, no failures with 300 people at once |
| Slowest 5% | 0.11 s with 20 people, 1.1 s with 200, 2.0 s with 300 |
| Memory | Flat at about 510 MB through a minute of steady load |
| Database connections | 11 at most |
| Payment notices | 550 a second |
| Films | About 17 an hour for each worker |

**What gives first is making films, not the website.** Traffic below is assumed: 12% start a film, 3% buy, 12% of the day falls in its busiest hour, and bursts reach three times that.

| Visitors a day | Requests a second in a burst | Films to make in the busiest hour | Workers | New photos a day | Kept at once | Watch |
|---:|---:|---:|---:|---:|---:|---|
| 100 | under 1 | under 1 | 1 | 0.6 GB | 4 GB | Nothing |
| 1,000 | 1 | 4 | 1 | 6 GB | 40 GB | Nothing |
| 10,000 | 13 | 36 | 3 | 58 GB | 400 GB | Workers |
| 50,000 | 63 | 180 | 11 | 290 GB | 2 TB | Workers, mail and voice limits |
| 100,000 | 126 | 360 | 22 | 580 GB | 4 TB | Put a CDN in front, two web servers, larger database |

Only the first two rows are close to what was tested. OpenAI, Google, Stripe, Supabase and mail limits were not tested at all. With the free budget at $5 a day, about 190 people a day get a free preview with outside services on. Raise it before any traffic.

**A busy day, played through:** 10,000 visitors, 300 sales, 15 films needing a second try, 9 refunds and a worker that vanished. All 300 films were delivered once, $3,000 was taken, $90 returned, 609 emails sent, and nothing was left unmatched. How long buyers would wait, at the measured speed:

| Workers | Sales spread over 14 hours: typical, longest | Half of them in two evening hours: typical, slowest 5%, longest | Longest with a 3-hour stop |
|---:|---|---|---|
| 1 | 2¼ hours, 4½ hours | 4 min, 6½ hours, 7¼ hours | 10 hours |
| 2 | 4 min, 4 min | 4 min, 2½ hours, 2½ hours | 5½ hours |
| 4 | 4 min, 4 min | 4 min, 19 min, 21 min | 3½ hours |

Nobody passes 24 hours in any row. With one worker the evening rush passes the 6-hour limit, so new orders would close for a while. Two workers are the minimum for 300 sales a day. Rendering was replaced by a ready-made file in this test, so render speed comes from the purchase drill.
