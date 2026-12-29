<!-- Written by scripts/economics.ts. Edit that file, then run pnpm economics. -->
# What a film earns

US dollars, one film at $10. Prices read on December 23, 2026. Sources are at the end.

## One sale, before advertising

|  | Conservative | Expected | Optimistic |
| --- | ---: | ---: | ---: |
| Preview to paid (assumed) | 8% | 18% | 35% |
| Refunded (assumed) | 6% | 3% | 1% |
| Disputed (assumed) | 0.6% | 0.3% | 0.1% |
| Net sale after refunds | $9.40 | $9.70 | $9.90 |
| Card fee | −$0.59 | −$0.59 | −$0.59 |
| Free previews, including those never bought | −$0.55 | −$0.24 | −$0.13 |
| Final render, 20% corrected, 5% retried | −$0.01 | −$0.01 | −$0.01 |
| Order emails | −$0.01 | −$0.01 | −$0.01 |
| Disputes: amount and fees | −$0.24 | −$0.12 | −$0.04 |
| Support time at $20 an hour | −$0.67 | −$0.33 | −$0.13 |
| **Contribution** | **$7.34** | **$8.40** | **$9.00** |
| Share of the price | 73% | 84% | 90% |

Making the film costs almost nothing. The card fee, refunds, disputes and your time are most of the cost.

## What an ad may cost

|  | Conservative | Expected | Optimistic |
| --- | ---: | ---: | ---: |
| Most you can pay for one new buyer | $7.34 | $8.40 | $9.00 |
| Break-even return on ad spend (net sales ÷ ad spend) | 1.28 | 1.15 | 1.10 |
| Clicks that must buy, at $1.07 a click | 15% | 13% | 12% |
| Clicks that must buy, at $1.66 a click | 23% | 20% | 18% |

Published medians for Meta ads in 2026 are $39.73 and $64.14 per purchase, with 1.5% to 2.6% of clicks buying. At those numbers each advertised sale of a $10 film loses about **$31 to $56**. More volume makes the loss bigger, not smaller. This only changes with a price near $50, several films per buyer, or traffic that costs far less, such as people sharing their films.

## A month

"No ads" is what remains if every buyer arrives free. "With ads" uses each case's share of bought traffic (100% at $64.14, 50% at $39.73, 10% at $10.53). Income tax, sales tax and your own pay beyond support time are not included.

| Buyers | Workers at peak | Fixed costs | Conservative, no ads | Conservative, with ads | Expected, no ads | Expected, with ads | Optimistic, no ads | Optimistic, with ads |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | 1 | $97 | $637 | −$5,777 | $768 | −$1,218 | $893 | $788 |
| 500 | 1 | $97 | $3,574 | −$28,496 | $4,230 | −$5,703 | $4,853 | $4,326 |
| 1,000 | 1 | $97 | $7,246 | −$56,894 | $8,556 | −$11,309 | $9,803 | $8,750 |
| 5,000 | 2 | $172 | $36,541 | −$284,159 | $43,093 | −$56,232 | $49,326 | $44,061 |
| 10,000 | 4 | $322 | $73,103 | −$568,297 | $86,209 | −$112,441 | $98,674 | $88,144 |
| 50,000 | 17 | $997 | $366,153 | −$2,840,847 | $431,657 | −$561,593 | $493,959 | $441,309 |

Fixed costs at the smallest size are $97 a month, which is **12 sales** without ads in the expected case. These are formulas applied to assumptions, not a forecast.

## What would change the answer most

1. **Cost of a buyer.** Nothing else comes close. See above.
2. **Preview to paid.** At $0.044 a preview, conversion below 2.2% would add more than $2 to every sale. The daily spending limit stops this from running away.
3. **Disputes.** One lost dispute costs $40.00, which is the contribution of 5 sales.
4. **Tax.** If Stripe is made the seller of record, it charges 3.5% more ($0.35 a film) and handles sales tax. The price shown today includes any tax, so tax would come out of your share. Sixteen states and DC still count sales as well as dollars, usually 200. At $10 each, 200 sales is only $2,000. See the [thresholds by state](https://taxbakers.com/guides/sales-tax-for-online-sellers-by-state/).
5. **Licenses.** Remotion is free for companies of up to three people. Above that it is at least $100 a month.

## Limits that hold the cost down

| Limit | Value |
|---|---|
| Free voice and writing, all customers together | $5 a day by default (`DAILY_FREE_SPEND_USD`) |
| Drafts, narration and photos per film | 3 drafts, 7,200 characters, 48 stored photos, 300 MB |
| Unfinished films per person | 2 at a time, 10 started per day |
| Tries per job | 3 |
| Refunds sent without a person | 20 a day (`AUTO_REFUND_DAILY_LIMIT`), then an alert |
| New orders | Closed when a buyer would wait over 6 hours (`MAX_WAIT_HOURS`), or films stop being made |

Card money usually reaches your bank days after the sale, while refunds and disputes can arrive weeks later. Keep at least a month of refunds, or $200 if that is more, in the Stripe balance.

## Sources

| Input | Value | Source |
|---|---|---|
| Card fee | 2.9% + $0.30, kept on refunds | [Stripe support](https://support.stripe.com/questions/understanding-fees-for-refunded-payments), read December 21, 2026 |
| Dispute | $15 received, $15 to counter | [stripealternatives.com](https://www.stripealternatives.com/guides/stripe-chargeback-fees), November 9, 2026. Second-hand. Check your Stripe dashboard |
| Seller of record | 3.5% more | [Stripe Managed Payments](https://stripe.com/managed-payments/pricing) |
| Story | $1 and $5 per million tokens in and out | [OpenAI pricing](https://developers.openai.com/api/docs/pricing), December 22, 2026 |
| Voice | $16 per million characters (Neural2) | [texttolab.com](https://texttolab.com/blog/google-cloud-tts-pricing), quoting Google in 2026. Second-hand |
| Storage and transfer | $0.021 per GB month, $0.09 per GB | [automationatlas.io](https://automationatlas.io/answers/supabase-pricing-explained-2026/), quoting Supabase on December 17, 2026. Second-hand |
| Compute | $20 per vCPU, $10 per GB a month | [budgetforge.dev](https://www.budgetforge.dev/tools/railway-pricing-2026), quoting Railway. Second-hand |
| Ads | $39.73 a purchase, 1.51% of clicks | [balistro.com](https://www.balistro.com/benchmarks/meta-ads-cost), quoting Triple Whale 2026 |
| Ads | $64.14 a purchase, $1.66 a click, 2.62% | [mhigrowthengine.com](https://mhigrowthengine.com/blog/meta-ads-benchmarks-ecommerce-2026/), 79 brands to October 21, 2026 |
| Video license | Free up to 3 people | [Remotion](https://www.remotion.pro/pricing) |
| Render time | 3.5 minutes on 2 vCPU | Measured on this machine |
