---
name: memoryfilm-design
description: Use when changing anything a MemoryFilm customer sees, including pages, components, copy, emails and share images.
---

# MemoryFilm design

1. Read `DESIGN.md` at the repository root before editing. It has the colors, the type rules, the kinds of page and the list of things to avoid. The one rule to remember: cobalt means said, chosen or done.
2. Reuse the page shells in `components/page.tsx`, the lyric in `components/lyric.tsx`, `components/screen.tsx` for pictures, `components/notice.tsx`, and the `btn-*`, `field`, `choice` and `label` classes in `app/globals.css`. Do not add a second way to do the same thing.
3. Write the copy first. Say what happens to the customer's photos, words or money, in words they would use.
4. Look at the result at 390 and 1440 pixels wide before finishing. Then run `pnpm test:e2e release`, which checks 16 widths, accessibility rules, keyboard use and three browser engines.
5. Do not change `packages/film` as part of a site redesign. Films people paid for must keep the look they approved.
