/**
 * The money model behind docs/release/economics.md. Change an input and run `pnpm economics`.
 * Prices were read on December 23, 2026. "Assumed" inputs have no evidence yet and matter most.
 */
import { writeFile } from 'node:fs/promises';

const PRICE = 10;
const card = (amount: number) => amount * 0.029 + 0.3; // Stripe, US cards. Not returned on a refund.
const DISPUTE = 15 + 15; // Received, plus countered and lost.

// Measured here: a 45 to 60 second film renders in about 210 s on 2 vCPU with about 2 GB of memory.
const RENDER_MINUTES = 3.5;
const render = RENDER_MINUTES * (2 * 0.000463 + (2 * 10) / 43_800); // Railway, per vCPU minute and GB month.
const story = (2_000 * 1 + 1_200 * 5) / 1e6; // One draft on gpt-6.1-terra. Token counts assumed.
const voice = (900 * 16) / 1e6; // 900 characters on Google Neural2, with some re-recording. Kokoro is $0.
const files = 0.15 * 0.021 + 0.12 * 0.09; // 150 MB kept for a month, 120 MB sent. Supabase overage rates.
const email = 0.0018; // Postmark overage, each.
const previewCost = 1.5 * story + voice + files + 2 * email;

type Case = { name: string; previewToPaid: number; refunds: number; disputes: number; supportMinutes: number; repeat: number; adShare: number; adCost: number };
const CASES: Case[] = [
  { name: 'Conservative', previewToPaid: 0.08, refunds: 0.06, disputes: 0.006, supportMinutes: 2, repeat: 0, adShare: 1, adCost: 64.14 },
  { name: 'Expected', previewToPaid: 0.18, refunds: 0.03, disputes: 0.003, supportMinutes: 1, repeat: 0.03, adShare: 0.5, adCost: 39.73 },
  { name: 'Optimistic', previewToPaid: 0.35, refunds: 0.01, disputes: 0.001, supportMinutes: 0.4, repeat: 0.1, adShare: 0.1, adCost: 10.53 },
];
const SUPPORT_PER_HOUR = 20;
const VOLUMES = [100, 500, 1_000, 5_000, 10_000, 50_000];
const FILMS_PER_WORKER_HOUR = 60 / RENDER_MINUTES;
const PEAK = 4; // Busiest hour against the average. Assumed.

const unit = (c: Case) => {
  const net = PRICE * (1 - c.refunds);
  const costs: Record<string, number> = {
    'Card fee': card(PRICE),
    'Free previews, including those never bought': previewCost / c.previewToPaid,
    'Final render, 20% corrected, 5% retried': render * 1.25,
    'Order emails': 3 * email,
    'Disputes: amount and fees': c.disputes * (PRICE + DISPUTE),
    [`Support time at $${SUPPORT_PER_HOUR} an hour`]: (c.supportMinutes / 60) * SUPPORT_PER_HOUR,
  };
  return { net, costs, contribution: net - Object.values(costs).reduce((a, b) => a + b, 0) };
};
const workersFor = (orders: number) => Math.max(1, Math.ceil(((orders / 730) * PEAK) / FILMS_PER_WORKER_HOUR));
/** Hosting minimums, database, mail plan, domain and uptime checks. Idle workers mostly cost memory. */
const fixedFor = (orders: number) => 25 + 20 + 15 + 2 + 10 + workersFor(orders) * 25 + (orders > 2_000 ? 50 : 0) + (orders > 8_000 ? 100 : 0) + (orders > 30_000 ? 350 : 0);

const $ = (n: number, d = 2) => `${n < 0 ? '−' : ''}$${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })}`;
const row = (cells: (string | number)[]) => `| ${cells.join(' | ')} |`;
const table = (head: string[], rows: (string | number)[][]) => [row(head), row(head.map((_, i) => (i ? '---:' : '---'))), ...rows.map(row)].join('\n');

const units = CASES.map(unit);
const lines = Object.keys(units[0]!.costs);
const md = `<!-- Written by scripts/economics.ts. Edit that file, then run pnpm economics. -->
# What a film earns

US dollars, one film at $${PRICE}. Prices read on December 23, 2026. Sources are at the end.

## One sale, before advertising

${table(['', ...CASES.map((c) => c.name)], [
  ['Preview to paid (assumed)', ...CASES.map((c) => `${c.previewToPaid * 100}%`)], ['Refunded (assumed)', ...CASES.map((c) => `${c.refunds * 100}%`)], ['Disputed (assumed)', ...CASES.map((c) => `${(c.disputes * 100).toFixed(1)}%`)],
  ['Net sale after refunds', ...units.map((u) => $(u.net))], ...lines.map((l) => [l, ...units.map((u) => $(-u.costs[l]!))]), ['**Contribution**', ...units.map((u) => `**${$(u.contribution)}**`)], ['Share of the price', ...units.map((u) => `${Math.round((u.contribution / PRICE) * 100)}%`)],
])}

Making the film costs almost nothing. The card fee, refunds, disputes and your time are most of the cost.

## What an ad may cost

${table(['', ...CASES.map((c) => c.name)], [
  ['Most you can pay for one new buyer', ...units.map((u) => $(u.contribution))],
  ['Break-even return on ad spend (net sales ÷ ad spend)', ...units.map((u) => (u.net / u.contribution).toFixed(2))],
  ['Clicks that must buy, at $1.07 a click', ...units.map((u) => `${((1.07 / u.contribution) * 100).toFixed(0)}%`)], ['Clicks that must buy, at $1.66 a click', ...units.map((u) => `${((1.66 / u.contribution) * 100).toFixed(0)}%`)],
])}

Published medians for Meta ads in 2026 are $39.73 and $64.14 per purchase, with 1.5% to 2.6% of clicks buying. At those numbers each advertised sale of a $${PRICE} film loses about **${$(39.73 - units[1]!.contribution, 0)} to ${$(64.14 - units[1]!.contribution, 0)}**. More volume makes the loss bigger, not smaller. This only changes with a price near $50, several films per buyer, or traffic that costs far less, such as people sharing their films.

## A month

"No ads" is what remains if every buyer arrives free. "With ads" uses each case's share of bought traffic (${CASES.map((c) => `${c.adShare * 100}% at ${$(c.adCost)}`).join(', ')}). Income tax, sales tax and your own pay beyond support time are not included.

${table(['Buyers', 'Workers at peak', 'Fixed costs', ...CASES.flatMap((c) => [`${c.name}, no ads`, `${c.name}, with ads`])], VOLUMES.map((v) => {
  const expected = Math.round(v * 1.03);
  return [v.toLocaleString('en-US'), workersFor(expected), $(fixedFor(expected), 0), ...CASES.flatMap((c, i) => {
    const orders = v * (1 + c.repeat);
    const before = orders * units[i]!.contribution - fixedFor(orders);
    return [$(before, 0), $(before - v * c.adShare * c.adCost, 0)];
  })];
}))}

Fixed costs at the smallest size are ${$(fixedFor(100), 0)} a month, which is **${Math.ceil(fixedFor(100) / units[1]!.contribution)} sales** without ads in the expected case. These are formulas applied to assumptions, not a forecast.

## What would change the answer most

1. **Cost of a buyer.** Nothing else comes close. See above.
2. **Preview to paid.** At ${$(previewCost, 3)} a preview, conversion below ${((previewCost / 2) * 100).toFixed(1)}% would add more than $2 to every sale. The daily spending limit stops this from running away.
3. **Disputes.** One lost dispute costs ${$(PRICE + DISPUTE)}, which is the contribution of ${Math.ceil((PRICE + DISPUTE) / units[1]!.contribution)} sales.
4. **Tax.** If Stripe is made the seller of record, it charges 3.5% more (${$(PRICE * 0.035)} a film) and handles sales tax. The price shown today includes any tax, so tax would come out of your share. Sixteen states and DC still count sales as well as dollars, usually 200. At $10 each, 200 sales is only $2,000. See the [thresholds by state](https://taxbakers.com/guides/sales-tax-for-online-sellers-by-state/).
5. **Licenses.** Remotion is free for companies of up to three people. Above that it is at least $100 a month.

## Limits that hold the cost down

| Limit | Value |
|---|---|
| Free voice and writing, all customers together | $5 a day by default (\`DAILY_FREE_SPEND_USD\`) |
| Drafts, narration and photos per film | 3 drafts, 7,200 characters, 48 stored photos, 300 MB |
| Unfinished films per person | 2 at a time, 10 started per day |
| Tries per job | 3 |
| Refunds sent without a person | ${20} a day (\`AUTO_REFUND_DAILY_LIMIT\`), then an alert |
| New orders | Closed when a buyer would wait over 6 hours (\`MAX_WAIT_HOURS\`), or films stop being made |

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
`;
await writeFile(new URL('../docs/release/economics.md', import.meta.url), md);
console.log(md.slice(0, 5200));
