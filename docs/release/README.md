# Release report

December 23, 2026

## Decision: yellow

| Question | Answer |
|---|---|
| Can invited people try it? | **Yes, without real money.** Host it with Stripe **test** keys and invite up to 20 people |
| Can it accept payments? | **No, not yet.** It has never spoken to the real Stripe |
| Should you buy ads? | **No.** Not now, and not at $10 even once payments work |

Everything that can be proven on this machine has been, and passed. What is missing needs accounts, devices or people I do not have.

**Why no ads.** One sale leaves about $8.40 before advertising. Published medians for Meta ads this year are $39.73 and $64.14 per purchase. At those prices each advertised sale loses $31 to $56, and selling more loses more. See [what a film earns](economics.md).

### Terms for the trial

| | |
|---|---|
| Who | Up to 20 people you know, told that it is a test |
| Money | Stripe test keys only. They pay with Stripe's test card |
| Spending limit | $5 a day, already the default |
| Watch | `/operator` once a day, and `pnpm reconcile` |
| Stop if | Anyone sees another person's film, a deleted photo comes back, or a film arrives wrong twice |
| Ends when | The list under [what you need to do](#what-you-need-to-do) is done |

## What was tested

| | |
|---|---|
| Started from | Commit `935b9e6` plus uncommitted work, fingerprint `9bb12059…` |
| Tested version | Code fingerprint `70021a41353d30b28a13322548429b70a518afe5b39743a7231bc7426f465647`. Nothing is committed |
| Where | A fresh copy on Linux, 2 CPUs, production build, own databases |
| Outside services | **All imitated.** Payment, email and writing were stand-ins. The voice was the real local one |

The fingerprint covers all files except documents.

### Results on that version

| Check | Result |
|---|---|
| Install from lockfile, setup, lint, types, build | Passed |
| Known package vulnerabilities | None |
| Unit tests | 82 of 82 |
| Integration tests with a real database | 79 of 79 |
| Browser tests in Chromium, Firefox and WebKit engines | 13 of 13 |
| [Purchase drill](drill/timeline.json) | Passed |
| [Outage drill](drill/outage.json): network, database, storage | Passed |
| [Backup and restore drill](drill/restore.json) | Passed |
| [Busy day](drill/busy-day.json): 10,000 visitors, 300 sales | Passed, nothing unmatched |
| [Load](drill/load.json): up to 300 people at once | No failures, about 300 requests a second |
| [Lighthouse](drill/lighthouse.json), 5 pages, phone and desktop | Speed 93 to 100. Accessibility, practices and search 100 |
| Docker images | Both build. The web image serves the site and refuses unsafe settings. The worker image rendered a 60-second film in 211 seconds |

No test was skipped. Tests that failed on the way are listed under [defects](#defects-found-and-fixed). Secret scanning, CodeQL and GitHub's CI were not available here and have not run.

### Checked again on December 29

The numbers above are from December 23. The redesign then changed every screen, so these were run again on the redesigned code.

| Check | Result |
|---|---|
| Lint, types, build | Passed |
| Unit tests | 82 of 82 |
| Integration tests with a real database | 79 of 79 |
| Browser tests in Chromium, Firefox and WebKit engines | 13 of 13 |
| [Purchase drill](drill/timeline.json) and [outage drill](drill/outage.json) | Passed |
| Lighthouse: home, start and help, phone and desktop | Speed 99 to 100. Accessibility, practices and search 100 |
| Known package vulnerabilities | None |

Not run again: the restore drill, the busy day, the load test and the Docker images. The redesign did not touch the code behind the first three.

[Impeccable](https://github.com/pbakaus/impeccable) guided the redesign and checked it. A fresh reviewer that had not built the site returned "fix" with seven problems. All seven were fixed and the tests were run again, but the reviewer did not look a second time. No real buyer has seen it.

GitHub's CI ran for the first time. Its first run failed one accessibility test, because the checker sampled colors in the middle of a 150 ms fade. The page was fine once the fade ended, so the test now waits for it.

**The decision is still yellow.** A new look does not close any of the [open risks](#what-is-still-open).

## One purchase, from start to finish

Times are from the [recorded run](drill/timeline.json). Payment was the stand-in.

| Time | What happened |
|---|---|
| 0:00 | On a phone, someone types a line and adds a photo on the home page |
| 0:39 | Presses "Pay $10 for this film". The browser closes before the reply arrives |
| 0:39 | The order is recorded as paid anyway. The payment notice is sent three more times, and once forged. Still one order, one film |
| 0:47 | The worker is killed mid-render. Email is broken |
| 5:03 | A second worker finishes the film. The failed email does not hide it |
| 5:10 | From a different device, with only the email address, the buyer signs in and downloads it |
| | The file is 1920 × 1080 and 45.1 seconds. All 8 photos are in the order bought. Every spoken line can be heard. The last line is word for word |
| | Another customer is refused the page, the data and the file |
| 5:34 | Email works again. One receipt and one "ready" message go out |
| | $10 taken, one order, one film, nothing unmatched |

A second order was made impossible to finish. It stopped after three tries, told the buyer when the refund would come, reached the operator, and was refunded when its 24 hours passed. Totals: $20 taken, $10 returned.

## What changed

**The whole site was redesigned, twice.** The first look was the cream, serif and terracotta that generated sites default to. A second look, with title cards in flat color, replaced it on December 23 and was never committed. The one here is from December 29. The site is now a karaoke screen: words fill with color over the pictures as they are said. On the home page you type on the picture and press play before signing up. [DESIGN.md](../../DESIGN.md) has the rules, and [the brief](../../apps/web/.impeccable/surfaces/src-app-page-tsx.md) has the reasons.

| | Before | After |
|---|---|---|
| Home, phone | [picture](before/phone-landing.jpg) | [first screen](after/phone-first-screen.jpg), [all](after/phone-landing.jpg), [recording](after/first-line.webm) |
| Home, desktop | [picture](before/desktop-landing.jpg) | [first screen](after/desktop-first-screen.jpg), [all](after/desktop-landing.jpg) |
| Photos | [picture](before/phone-photos.jpg) | [phone](after/phone-photos.jpg), [desktop](after/desktop-photos.jpg) |
| Words | [picture](before/phone-words.jpg) | [phone](after/phone-words.jpg), [desktop](after/desktop-words.jpg) |
| Film and price | [picture](before/phone-preview.jpg) | [phone](after/phone-film.jpg), [desktop](after/desktop-film.jpg) |
| Order | none kept | [waiting](after/phone-order.jpg), [ready](drill/order-ready.jpg), [failed](drill/order-failed.jpg) |

**Money and orders.** The offer is copied onto each order and locked. Late films and double payments are refunded without you. Partial refunds and disputes are tracked. New orders close when films stop being made. `pnpm reconcile` compares orders with Stripe, jobs and files.

**Accounts.** Order history that outlives the film, data download, sign out everywhere, close account. Restoring an old backup cannot bring deleted films back.

**Help and operations.** Customers can report a problem on their order. Operators need an authenticator code, and what they do is logged.

**New packages.** Two font families and an accessibility checker used only in tests. The old interface font was removed. **Database.** One migration that only adds. **Going back.** Start the old images. See [rolling back](../operations.md#deploying-and-rolling-back).

## Defects found and fixed

P0 is serious harm, P1 would have blocked launch, P2 is limited harm.

| | Found by | Problem | Checked by |
|---|---|---|---|
| P0 | Review | A partial refund whose reply was lost could be sent twice | New test |
| P0 | Review | A failed attempt to close an account could erase it weeks later | New test |
| P1 | Research | The default writing model was shut down on December 11 | Changed. Needs a real key to confirm |
| P1 | Reading | All visitors shared one limit of 30 sign-in codes an hour unless a setting was changed | Now refuses to start without it. Limit raised for shared phone networks |
| P1 | Reading | The terms promised late refunds that nothing sent | New tests |
| P1 | Review | A refunded customer could still get the film through the data download | New test |
| P1 | Review | Orders in a dispute could get stuck, and losing one was never noticed if you followed the setup guide | New tests, guide fixed |
| P1 | Review | A refund and its payment arriving together could lose the refund | New test |
| P2 | Review | One Stripe error could block a refund for a day. Closing an account could delete some films and then refuse. Closed accounts kept their email in Supabase | New tests for two. The Supabase part is untested |
| P2 | Browser test | On the narrowest phones, words were cut off on the home page | 16 widths |
| P2 | Keyboard test | The code box did not get focus. Fast typists could lose the field | Keyboard purchase |
| P2 | Outage drill | With the database down, signed-in people saw a bare error page | Outage drill |
| P2 | Drill | The page promised "minutes" when the line was long | Shows the real wait |

A review found nine problems in code I had written the same day. That is a good reason to have someone else look before real money is involved.

## What is still open

| | Risk | Why it matters | Who |
|---|---|---|---|
| P1 | Real Stripe never used | Money | You, with a test key |
| P1 | No lawyer has read the terms and privacy page. No business name or address | Law, and Stripe requires contact details | You and a lawyer |
| P1 | Sales tax not decided. Some states count 200 sales, which is $2,000 | Money owed later | Tax adviser |
| P1 | No film made with real photos has been watched by a person | The product itself | You |
| P1 | Not tried on a real iPhone or Android, or inside Instagram or TikTok | Where buyers will be | You |
| P1 | Supabase, OpenAI, Google and real email never used | Each can fail in its own way | You, with keys |
| P2 | No outside check that the site is up. Alerts travel only by email | You would not know | You |
| P2 | Real backups untested. Files are not backed up | Refunding everyone waiting | You |
| P2 | Nothing stops buyers outside the United States | Other laws apply | You, in Stripe |
| P2 | No screen reader or disabled person has tested it | Shuts people out, legal risk | You |
| P2 | No check for illegal pictures | Rare and serious | You and a lawyer |
| P3 | Changing an email address needs you | Small chore | Later |

## Score

Points are given only for checks that ran and passed. Anything not run counts against it.

| Area | Weight | Passed | Points |
|---|---:|---:|---:|
| Product and output | 12 | 8 of 12 | 8.0 |
| Payment and delivery | 18 | 10 of 14 | 12.9 |
| Reliability and recovery | 15 | 10 of 12 | 12.5 |
| Security, privacy and rules | 15 | 10 of 15 | 10.0 |
| Design and clarity | 10 | 6 of 7 | 8.6 |
| Phones, browsers and accessibility | 8 | 7 of 12 | 4.7 |
| Speed and scale | 6 | 5 of 7 | 4.3 |
| Money model and cost limits | 7 | 5 of 7 | 5.0 |
| Operations and support | 5 | 4 of 6 | 3.3 |
| Reproducible and maintainable | 4 | 5 of 6 | 3.3 |
| **Total** | **100** | **70 of 98** | **72.6** |

All 70 checks that ran passed. The other 28 could not be run here. The score is not an argument for launching: one untested Stripe is enough to say no.

## What you need to do

In this order. The times are guesses for a person doing them.

| | What | Why | Time | Cost | Done when |
|---|---|---|---|---|---|
| 1 | **Log out of every ChatGPT device, and delete the file you attached to this chat** | It holds a live login to your account | 5 min | Free | OpenAI shows only your own device |
| 2 | Create Stripe **test** keys, put them in `.env`, and buy, refund in part and in full, and dispute | Blocks payments | 2 hours | Free | `pnpm reconcile` is clean and all four show on `/operator` |
| 3 | Make ten films with real photos. Watch and listen to all of them | Blocks everything | 3 hours | Free | You would pay for at least nine |
| 4 | Do the whole purchase on an iPhone and an Android phone, once from an Instagram message | Buyers will be there | 1 hour | Free | The film is in the phone's photo library |
| 5 | Set up hosting, Supabase and email using the [guide](../deploy.md) | Needed for the trial | 1 day | About $75 a month | `/api/health` answers over https |
| 6 | Restore a real backup once. Add an uptime check | You find out before customers do | 2 hours | About $10 a month | Both have worked once |
| 7 | Choose the business name and address, and have a lawyer read `/terms` and `/privacy` | Blocks payments | 1 to 2 weeks | Ask for a quote | The draft notes are gone from both pages |
| 8 | Decide on sales tax. The simplest is Stripe Managed Payments, 35 cents a film | Blocks payments | 1 day | $0.35 a film | Written down |
| 9 | Rethink price or product before any ads | $10 cannot pay for an ad | | | A test with a budget you can lose |

## Going live, later

1. **Before.** Steps 2 to 8 are done. `pnpm drill` passes on the version you will deploy. Commit it and tag it.
2. **Open.** Swap in live Stripe keys. Buy one film yourself with a real card, download it, then refund it. Run `pnpm reconcile`.
3. **First 10 buyers.** Invited people only. Look at every order.
4. **First hour.** Watch `/operator` for alerts and the age of the line. **First day.** Run `pnpm reconcile` morning and evening, and answer every message.
5. **Stop and set `CHECKOUTS_PAUSED=1` if** a charge has no order, anyone is charged twice, two films in a row fail, or anyone sees something that is not theirs.
6. **Who can undo it.** You. The steps are in [operations](../operations.md#deploying-and-rolling-back).
7. **Open wider** after 50 films with no unexplained order and at least 49 delivered.

## All the documents

[Offer and evidence](requirements.md) · [Security, privacy and rules](controls.md) · [What a film earns](economics.md) · [How it fits together](../architecture.md) · [Running it](../operations.md) · [Setting it up](../deploy.md) · [Design](../../DESIGN.md)
