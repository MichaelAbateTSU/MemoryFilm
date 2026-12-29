# What we promise, and the evidence

## The offer

There is one thing for sale. Its exact terms are copied onto each order and cannot be changed afterward.

| | |
|---|---|
| Name | MemoryFilm, one full HD film (`birthday-film`, version 1) |
| Who | Adults 18 or older in the United States, with permission to use the photos |
| Price | $10.00, once. Shown as the whole price, tax included. Nothing renews |
| You get | One MP4, 1920 × 1080, 45 seconds to 2 minutes, made from 8 to 24 photos, without a watermark |
| Before paying | The whole film, free, with a small watermark. No card needed |
| When | Usually minutes. The page shows the line and an estimate. Refunded in full if not delivered in 24 hours |
| Changes | One correction within 24 hours of delivery, same photos |
| Access | 30 days to download, on any device, by signing in with the same email |
| Use | Play and share privately, including the music |
| If it fails | Three tries, then a person, then an automatic refund at 24 hours |
| Cancelling | There is nothing to cancel. Refunds are asked for on the order page |

### Where sources disagreed

| Conflict | What I did |
|---|---|
| The page said "ready in about five minutes". Real renders took 2½ to 4½ minutes, but the line can be long | Removed the number. Buyers now see an estimate before and after paying |
| The terms promised a refund after 24 hours, and nothing sent it | Built it |
| The permission box was ticked and then thrown away | Now stored with the date |
| Deleting a film also hid its receipt | The order stays under Account |
| The default writing model was shut down on December 11 | Moved to its successor. Not tried against the real service |

## Evidence

**Verified** means it was run on the final version and passed. **Stand-in** means the outside company was replaced by our own imitation, so its part is still unproven.

| ID | Promise | Check | Evidence | Status |
|---|---|---|---|---|
| OFF-01 | Offer, price and action are clear on a phone's first screen | Browser test at phone size | [Picture](after/phone-first-screen.jpg), `film.spec.ts` | Verified |
| OFF-02 | The first line and photo typed on the home page end up in the film | Three browser engines, and the drill | `release.spec.ts`, [frame](drill/film-2-opening.jpg) | Verified |
| OFF-03 | Works inside Instagram, Facebook and TikTok | A notice with a way out, tested by browser name only | `release.spec.ts` | **Untested on a phone** |
| MAK-01 | Photos, words and choices survive refresh, going back and lost connections | Browser tests, outage drill | [Outage](drill/outage.json) | Verified |
| MAK-02 | iPhone photos (HEIC) upload upright | Unit test with a HEIC file | `media.test.ts` | Verified on a file, **untested from a phone** |
| MAK-03 | The computer writer never invents facts | Rules tested with a fake writer | `story.test.ts`, `openai.test.ts` | Stand-in |
| MAK-04 | Names can be said correctly | Spelling override, tested in code | `story.test.ts` | **Nobody has listened** |
| PAY-01 | A purchase survives a closed browser | Drill, steps 1 and 2 | [Timeline](drill/timeline.json) | Verified, stand-in for Stripe |
| PAY-02 | One film is charged once, however often anyone clicks or notices repeat | Integration tests, drill step 3 | `orders.test.ts` | Verified, stand-in |
| PAY-03 | A second payment is returned | Integration test | `release.test.ts` | Verified, stand-in |
| PAY-04 | What was sold cannot change later | Database refuses it | `release.test.ts` | Verified |
| PAY-05 | A declined or unfinished payment unlocks nothing | Integration tests | `orders.test.ts` | Verified, stand-in. Extra bank checks (3-D Secure) are untested |
| PAY-06 | Refunds, full and partial, happen once and match Stripe | 9 tests, including crashes, races and lost replies | `release.test.ts` | Verified, stand-in |
| PAY-07 | Disputes end access when lost | Integration tests | `release.test.ts` | Verified, stand-in |
| PAY-08 | Every payment matches an order, a film and a file | `pnpm reconcile` after each drill | [Timeline](drill/timeline.json), [busy day](drill/busy-day.json) | Verified, stand-in |
| PAY-09 | The real Stripe page, notices, refunds and disputes work | Needs a test key | | **Blocked** |
| DEL-01 | The film matches what was bought: size, length, order of photos, voice in every line, last line word for word | The downloaded file was measured, and each photo compared with its frame | [Timeline](drill/timeline.json), step 5a | Verified |
| DEL-02 | A dead worker does not lose or repeat a film | Killed mid-render | Same, step 3b | Verified |
| DEL-03 | A film that cannot be made ends in a refund | Three tries, clear message, refund at the deadline | Same, step 7 | Verified, stand-in |
| DEL-04 | A failed email does not hide a film | Mail broken on purpose | Same, step 4 | Verified, stand-in |
| DEL-05 | Plays on iPhone, Android and a TV, and sounds good | Needs people and devices | | **Untested** |
| ACC-01 | Recover a purchase from another device with only the email | Drill, step 5 | Same | Verified |
| ACC-02 | Nobody else can open it | Page, data and file all refused | Same, step 5b | Verified |
| ACC-03 | Orders can be found after the film is gone | Integration test | `release.test.ts` | Verified |
| ACC-04 | Export, delete, sign out everywhere, close account | Integration tests | `release.test.ts` | Verified. Supabase's part is untested |
| ACC-05 | Deleted things stay deleted after a restore | Restore drill | [Restore](drill/restore.json) | Verified on a small local database |
| SUP-01 | A customer can report a problem and get an answer | Drill, step 7b, and an integration test | [Order](drill/order-failed.jpg), [operator](drill/operator.jpg) | Verified |
| SEC-01 | Operators need a second step, and are logged | Drill and integration tests | Same | Verified |
| SEC-02 | Injected scripts and other sites cannot act | Browser test | `release.spec.ts` | Verified |
| SEC-03 | A person outside the project has tried to break in | | | **Not done** |
| OPS-01 | New orders close when films stop being made | Integration tests | `release.test.ts` | Verified |
| OPS-02 | Free use cannot run away | Daily limit | `projects.test.ts` | Verified |
| OPS-03 | Someone is told when the site is down | Needs an outside service | | **Not set up** |
| QUA-01 | Every screen passes automated WCAG 2.2 AA rules, 16 widths and 200% text | Browser tests | `release.spec.ts` | Verified |
| QUA-02 | A film can be bought with only a keyboard | Browser test | `release.spec.ts` | Verified |
| QUA-03 | Works with a screen reader | | | **Untested** |
| QUA-04 | Fast on a phone | Lighthouse, simulated slow phone | [Results](drill/lighthouse.json) | Verified in the lab only |
| LEG-01 | Terms, privacy, tax and business details are right | Needs professionals | [Rules](controls.md#which-rules-matter) | **Open** |

Not relevant here, with the reason: subscriptions, trials and proration (one payment), passwords and outside logins (codes only), promotions and credits (none), product matching (none), marketing email and texts (none sent), tracking consent (no trackers), dark mode (not offered).

## Output quality

Decided before measuring. A film is acceptable only if all of these hold: right size, right length within 0.2 seconds, H.264 and AAC, sound in every narrated line, no blank or frozen stretch, every chosen photo in the bought order, exact names and last line.

| | |
|---|---|
| Films made from start to finish by the final code or its close predecessors today | 7 full renders |
| Checked photo by photo and line by line | 3 |
| Acceptable | 3 of 3 |
| Extra tries | 1 per drill, caused on purpose |
| Outside cost | $0, with the local voice |

This is a small sample of one style, in English, with drawings instead of real photos. A computer cannot tell whether the voice is moving or the music suits the story. **Someone has to watch and listen to at least ten films with real photos before launch.**

## Assumptions I made

1. Tax is included in the $10, because the page calls it the whole price.
2. A lost dispute ends downloads, since the bank returned the money.
3. Late and double payments are refunded without asking you, because the terms already promise it. The limit is 20 a day.
4. Orders close by themselves when a buyer would wait over 6 hours, or when three films in a row fail.
5. Accounts without films close a year after the last sign-in.
6. Buyers are in the United States only. Nothing enforces this yet.
7. Partial refunds leave the film available.
