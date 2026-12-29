# Security, privacy and rules

This is an engineering review by the same agent that wrote the code. It is not legal advice, a certification or a penetration test. Sources were read on December 22 and 23, 2026.

## Who can do what

Tested as allowed and refused. "Refused" means the same answer as if the thing did not exist, so nobody can learn which ids are real.

| Action | Visitor | Customer | Another customer | Operator, no code | Operator with code | Worker |
|---|---|---|---|---|---|---|
| See or change a film, its photos or words | No | Own | No | Own only | Own only | Reads to make it |
| Pay, download, correct | No | Own | No | Own only | Own only | No |
| See an order and its receipt | No | Own | No | Own only | Facts, no film content | No |
| Ask for help on an order | No | Own | No | Own only | Reads and answers | No |
| Export data, close account | No | Own | No | Own | Own | Closes after a year unused |
| Retry, refund, give a correction | No | No | No | No | Yes, logged | Refunds late and duplicate orders, up to a daily limit |

An operator needs the right email address **and** an authenticator code in each session. The code lasts 30 minutes and works once. Keys are created only from the server's command line, so a stolen mailbox is not enough. Every operator action is recorded and shown on the operator page.

There are no passwords, organizations, paid plans or outside logins, so those checks do not apply.

## Controls

OWASP ASVS 5.0 Level 2 was the guide. This is not a complete ASVS audit.

| Area | What is in place | Checked by |
|---|---|---|
| Sign-in | Six-digit codes, hashed, 15 minutes, five tries, single use. Limits per email and per address | Integration tests |
| Sessions | Random token stored as a hash, 30 days, `HttpOnly`, `SameSite=Lax`, `Secure` over https. Sign out here or everywhere | Integration tests |
| Requests from other sites | Refused by origin check on every change. No CORS headers are sent | Browser test |
| Scripts | New nonce per page with `strict-dynamic`. No `eval`, no inline scripts, no framing | Browser test injects a script and it does not run |
| Input | Every body is parsed against a schema and limited in size. SQL uses parameters | Unit and integration tests |
| Uploads | Type and size checked before and after. Real format read from the bytes. Decoded in a process without keys. Location removed from every copy that is shown | Unit tests, with a disguised file |
| Files | Private. Signed links that expire, five minutes for a finished film | Unit tests, drill |
| Payment | Hosted Stripe page. Signatures checked. Amount, currency and order compared | Integration tests |
| Secrets | Only in environment variables. The app refuses to start in production with demo services, a short secret, plain http or an unset proxy count | Unit tests |
| Logs | Codes and stack lines. No messages, names, words or links | Read in code |
| Writing service | Answers are sent as data, apart from the instructions. The reply must match a schema and cite the answers it used. Invented names and numbers are refused. It cannot call anything | Unit tests against a mock |
| Packages | Locked versions, one day minimum age, install scripts allowed for two packages, `pnpm audit` in CI | Run today, see the report |

**Known gaps.** Uploads are not scanned for malware, but nobody except the uploader ever receives them and they are re-encoded. The untouched original stays in private storage until the film is deleted, with its location data. There is no automatic check for illegal pictures. Films are private with no sharing, which lowers the risk but does not remove it. Decide with a lawyer before growing.

## What we hold, and for how long

Nothing here is sold, shared for advertising or used to train a model by us. Region depends on the hosting you choose.

| Data | Why | Who else receives it | Kept |
|---|---|---|---|
| Email address | Sign-in and order news | Stripe, mail service, Supabase if used | Until the account is closed, or a year without films or sign-in |
| Agreement to terms, age and permission | Proof of consent | Nobody | With the account and film |
| Photos, including children and faces | The film | Nobody. Supabase if used for storage | 7 quiet days unpaid (30 at most), 30 days after delivery, or when deleted |
| Names, answers, script | The film | OpenAI if turned on | Same as photos |
| Approved words | The voice | Google if turned on | Same as photos |
| Voice recordings, finished film | The product | Nobody | Same as photos |
| Order, price, refund, dates | Accounts and disputes | Stripe | Not deleted automatically. Your accountant should set the period |
| Messages about an order | Support | Mail service | Erased 180 days after the answer |
| Sign-in codes and sessions | Security | Nobody | 1 day and 30 days |
| Step counts such as "preview ready" | Running the business | Nobody | 400 days, with a keyed hash instead of an id |
| Deletion records | So a restored backup cannot bring things back | Nobody | 60 days, a random id and a date |

We do not use face recognition, make profiles, or collect location or phone numbers.

**People can** correct a film at any time, download their data, delete a film, sign out everywhere and close their account. Changing an email address needs a message to support, because there is no safe automatic way yet.

**Cookies and trackers.** One cookie keeps people signed in. There are no advertising pixels, session recording or outside scripts, so there is nothing to ask consent for and nothing for an opt-out signal to stop. If you add a pixel, that changes: consent has to come first, and photos, names and page addresses must stay out of it.

## Which rules matter

"Applies" is my reading, not a legal opinion.

| Rule | Kind | Reading | State here | Who decides |
|---|---|---|---|---|
| [FTC Act section 5](https://www.ftc.gov/legal-library/browse/statutes/federal-trade-commission-act) | Law | Applies. Claims must be true | Every claim on the site traced to code in [requirements](requirements.md) | Owner |
| [ROSCA](https://verticalobserver.com/regulation/us-rosca-negative-option/) and the Negative Option Rule | Law | Not triggered. One payment, nothing renews. The 2024 "click to cancel" change was struck down on July 8, 2025. The older rule was restored on February 12, 2026. More changes are proposed, not active | "One payment" beside the button and in the receipt | Nobody, unless you add a subscription |
| [COPPA](https://www.govinfo.gov/content/pkg/FR-2025-04-22/pdf/2025-05904.pdf), amended rule due since April 22, 2026 | Law | Covers information collected **from** children under 13. Users must say they are adults, and photos of children come from adults | Adults-only box, stated on the privacy page | **Lawyer to confirm** |
| [CCPA](https://privacy.ca.gov/businesses/quick-guides/ccpa-obligations/) | Law | Not yet. Needs $26,625,000 in revenue, or data on 100,000 people bought, sold or shared | Export and deletion exist anyway. Next adjustment January 2027 | Owner, as you grow |
| Other state privacy laws | Law | Not researched one by one. Some apply below these sizes | Open | **Lawyer** |
| [Illinois biometric law](https://www.ilga.gov/legislation/ilcs/fulltext?DocName=074000140K10) | Law | Excludes photographs. Covers scans of face geometry, which we do not make | No face detection anywhere. Keep it that way | Lawyer, if that changes |
| GDPR, UK GDPR, [EU AI Act article 50](https://www.regulation-ai.eu/en/articles/article-50/) | Law | Terms are for the United States only. The AI Act's rules on marking synthetic audio have applied since August 2, 2026 | The voice is labeled on the site and inside the video file. **Nothing blocks a European buyer** | **Owner: limit countries in Stripe, or get advice** |
| [ADA Title III](https://accessibility.build/compliance/ada) | Law | Likely applies. No technical standard is named, and courts use WCAG AA | Automated WCAG 2.2 AA rules pass on every screen. A keyboard-only purchase passes. **No screen reader or disabled person has tested it** | Owner |
| Sales tax | Law | **Open.** Whether a state taxes downloads varies. Sixteen states and DC count sales as well as dollars, usually 200, which is only $2,000 here. [By state](https://taxbakers.com/guides/sales-tax-for-online-sellers-by-state/) | None is calculated. The price is set as tax included | **Tax professional, or use [Stripe Managed Payments](https://stripe.com/managed-payments/pricing)** |
| CAN-SPAM, TCPA | Law | Only order and sign-in email. No marketing and no texts | Nothing to unsubscribe from | Nobody, until you send marketing |
| [PCI DSS, form SAQ A](https://blog.pcisecuritystandards.org/faq-clarifies-new-saq-a-eligibility-criteria-for-e-commerce-merchants) | Contract | The simplest form, because buyers are redirected to Stripe | No card data touches us | Owner completes it in Stripe |
| [Stripe terms](https://stripe.com/legal) | Contract | Refund policy and contact details must be visible | Terms and support address are linked. **Business name and address are missing** | **Owner** |
| [OpenAI](https://developers.openai.com/api/docs/pricing) and Google terms | Contract | Allowed uses, storage and retention | Requests ask not to be stored. Abuse logs may last 30 days | Owner reads before turning on |
| [Remotion license](https://www.remotion.pro/pricing) | Contract | Free up to three people. $100 a month or more after that | Noted in the README | Owner |
| Kokoro voice and eSpeak data | License | Apache 2.0 and GPL-3.0. Using it on your own server is not distribution | Do not give the worker image to others without advice | Owner |
| ISO 27001, SOC 2, HIPAA | Optional | Not relevant at this size, and no buyer asks | None | Nobody |

## Policies

`/privacy` and `/terms` say on the page that they are drafts not yet reviewed by a lawyer. They describe what the code does, and they change with the services that are turned on. Missing on purpose: your legal name, address and governing law, because I do not know them. The version is stored when someone signs in and on each order. Change `TERMS_VERSION` when the meaning changes.
