# Product

<!-- impeccable:product-schema 1 -->

Facts below come from the code and docs. Lines marked *(inferred)* have not been confirmed by the owner.

## Platform

web

## Users

An adult making a birthday present for someone older in their family, usually a parent. *(inferred)* They are on a phone, in the evening, a few days before the birthday, with the photos in their camera roll. They are not video editors and do not want to become one. The job: give something personal without it taking a weekend.

A second person uses `/operator`: the owner, checking orders and answering messages on a computer.

## Product Purpose

MemoryFilm turns 8 to 24 family photos and three short memories into a narrated birthday film. Success is a film the buyer is proud to press play on in front of the family, delivered without needing help.

## Positioning

Every spoken line comes from something the buyer typed, and the site can show which answer it came from. They approve each word, then watch the whole film before paying.

## Operating Context

Phone first, often opened from a social app. Photos come from a camera roll or old scans. The film is played on a TV or phone at a birthday, or sent to a family chat.

## Capabilities and Constraints

- One offer: $10 once, no subscription. One 1080p MP4, 45 seconds to 2 minutes, one correction within 24 hours, 30 days to download, full refund if not delivered in 24 hours.
- The free preview is the whole film with a small watermark. No card needed.
- Narration is a computer voice, and the site says so. Two voices, or on-screen words with no voice. Three music tracks.
- Sign-in is an emailed code. No passwords, public pages or share links.
- Payment is Stripe's hosted page. In demo mode a stand-in page takes no money.
- Four editor steps, in order: Photos, Memories, Words, Film.
- The film's own look (`packages/film`) is fixed, because people paid for what they previewed. Its typeface is Newsreader.
- Strict content security policy: self-hosted fonts and scripts only.

## Brand Commitments

The name MemoryFilm. Plain, direct copy that says what happens to photos, words and money. No other identity is binding.

## Evidence on Hand

- A complete example film, `apps/web/public/demo/rosa.mp4`, with its script and answers in `tests/fixtures/rosa/film.json`. Rosa and Dani are made up and the pictures are drawings. The site must say so.
- Twelve drawings in `tests/fixtures/rosa/photos`.
- There are no customers, reviews, ratings, press or usage numbers. Do not invent any.

## Product Principles

1. Show the film, not claims about it.
2. The buyer's own words lead. The interface never sounds more important than they do.
3. Say the price early and again before paying.
4. Payment, waiting and refund screens are calm and exact.
5. Losing a connection or closing the page never loses work or money.

## Accessibility & Inclusion

WCAG 2.2 AA. A purchase must be possible with only a keyboard, at 320 pixels wide, and with text at twice its size.
