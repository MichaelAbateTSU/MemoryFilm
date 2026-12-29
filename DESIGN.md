---
name: MemoryFilm
description: A karaoke screen for family photos. Words wait in white and fill with cobalt as they are said.
colors:
  stage: "#ffaecb"
  tint: "#ffe9f1"
  sung: "#1f38d8"
  sung-deep: "#1425a0"
  ink: "#1a1033"
  soft: "#51456b"
  line: "#d8cde3"
  alarm: "#b0102c"
  night: "#140c29"
  paper: "#ffffff"
typography:
  display:
    fontFamily: "M PLUS Rounded 1c, M PLUS 2, Arial Rounded MT Bold, sans-serif"
    fontSize: "clamp(2rem, 1.45rem + 2.5vw, 3.5rem)"
    fontWeight: 900
    lineHeight: 1.08
    letterSpacing: "-0.02em"
  headline:
    fontFamily: "M PLUS Rounded 1c, M PLUS 2, Arial Rounded MT Bold, sans-serif"
    fontSize: "clamp(1.55rem, 1.35rem + 0.9vw, 2.1rem)"
    fontWeight: 900
    lineHeight: 1.08
    letterSpacing: "-0.02em"
  lyric:
    fontFamily: "M PLUS Rounded 1c, M PLUS 2, Arial Rounded MT Bold, sans-serif"
    fontSize: "clamp(1.75rem, 0.9rem + 4vw, 4.6rem)"
    fontWeight: 900
    lineHeight: 1.34
    letterSpacing: "-0.005em"
  title:
    fontFamily: "M PLUS Rounded 1c, M PLUS 2, Arial Rounded MT Bold, sans-serif"
    fontSize: "26px"
    fontWeight: 900
    lineHeight: 1.08
  subtitle:
    fontFamily: "M PLUS Rounded 1c, M PLUS 2, Arial Rounded MT Bold, sans-serif"
    fontSize: "22px"
    fontWeight: 800
    lineHeight: 1.25
  large:
    fontFamily: "M PLUS 2, system-ui, sans-serif"
    fontSize: "20px"
    fontWeight: 500
    lineHeight: 1.55
  body:
    fontFamily: "M PLUS 2, system-ui, sans-serif"
    fontSize: "18px"
    fontWeight: 500
    lineHeight: 1.55
  label:
    fontFamily: "M PLUS 2, system-ui, sans-serif"
    fontSize: "16px"
    fontWeight: 700
    lineHeight: 1.55
  button:
    fontFamily: "M PLUS Rounded 1c, M PLUS 2, Arial Rounded MT Bold, sans-serif"
    fontSize: "17px"
    fontWeight: 800
    lineHeight: 1.25
rounded:
  field: "12px"
  button: "16px"
  panel: "20px"
components:
  button-main:
    backgroundColor: "{colors.sung}"
    textColor: "{colors.paper}"
    typography: "{typography.button}"
    rounded: "{rounded.button}"
    padding: "10px 24px"
    height: "52px"
  button-main-hover:
    backgroundColor: "{colors.sung-deep}"
  button-plain:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    typography: "{typography.button}"
    rounded: "{rounded.button}"
    padding: "10px 24px"
    height: "52px"
  button-plain-hover:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.paper}"
  button-alarm:
    backgroundColor: "{colors.alarm}"
    textColor: "{colors.paper}"
    rounded: "{rounded.button}"
  field:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.field}"
    padding: "12px 16px"
  choice:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.field}"
    padding: "8px 16px"
    height: "56px"
  choice-chosen:
    backgroundColor: "{colors.sung}"
    textColor: "{colors.paper}"
  panel:
    backgroundColor: "{colors.tint}"
    textColor: "{colors.ink}"
    rounded: "{rounded.panel}"
    padding: "28px"
---

# Design System: MemoryFilm

## Overview

**Creative North Star: "The Karaoke Screen"**

A karaoke screen shows plain, enormous words over somebody's pictures, and colors them in as they are said. That is what MemoryFilm sells, so the site is one. Visitors watch a sentence fill in, then type their own over the picture.

The screen being quoted is the cheerful daylight kind: bubblegum pink, bright cobalt, rounded letters with a fat outline. It is not a neon bar, and it is not a dark cinema. The person using it is making a present for someone they love, usually on a phone.

The home page is the loud part. Working pages are white, quiet and quick. They keep only the pink header, the letterforms and the one color rule.

**Key characteristics:**

- Words are the picture. Titles and lyrics are bigger than anything around them.
- Two colors do all the talking: pink is the room, cobalt is what has been said or chosen.
- A pair of lines starts left and ends right, the way lyrics are set.
- Flat. No shadows, gradients or glass.
- Films keep their own look. The site never restyles them.

## Colors

One warm field, one electric voice, and a violet-black for reading.

### Primary
- **Sung Cobalt** (`sung`): anything said, chosen, current or pressed. The filled part of a lyric, the main button, a picked option, finished steps, the price. It darkens to **Deep Cobalt** (`sung-deep`) on hover.

### Secondary
- **Stage Pink** (`stage`): the room. Header, home hero, price band, and whole pages with a single task, such as sign-in.
- **Quiet Pink** (`tint`): panels, table stripes and the sides of a tall photo.

### Neutral
- **Violet Ink** (`ink`): text, outlines, footer.
- **Soft Violet** (`soft`): secondary text and resting borders. 5:1 on pink and 8.7:1 on white.
- **Pale Violet** (`line`): dividers.
- **Night** (`night`): only behind a playing film.
- **Alarm** (`alarm`): deleting, and things that went wrong. White backgrounds only. On pink it is 4.1:1, which is too low for text.

**The Said or Waiting Rule.** Cobalt means said, chosen or done. Ink and white mean waiting. If something is cobalt and none of those is true, it is the wrong color. The one exception is the home page band around the example film, which is all cobalt because the whole film is being said.

**The White Outline Rule.** On pink or over a picture, cobalt carries a white outline. On letters it is a stroke. On a button it is a 4 px ring. Very large type, such as the price, is readable without one.

## Typography

**Title font:** M PLUS Rounded 1c, 900 and 800
**Text font:** M PLUS 2, 500 and 700

**Character:** two typefaces from the same M+ family. The rounded one has soft ends that take a thick outline without closing up. The other is its clear, level companion for reading. Both are SIL OFL 1.1 and self-hosted.

### Hierarchy
- **Display** (900, 32 to 56 px): one per page. The home title grows larger.
- **Headline** (900, 25 to 34 px): sections.
- **Lyric** (900, 28 to 74 px): words that belong to a film, over a picture. It is sized to fit its picture, so a few places use their own range.
- **Title** (900, 26 px) and **Subtitle** (800, 22 px): headings inside a section.
- **Large** (500, 20 px): script text, and short lines that need more weight.
- **Body** (500, 16 to 18 px): 66 characters a line at most on reading pages.
- **Label** (700, 16 px): above every field.

**The Sixteen Rule.** Nothing on the site is set under 16 px.

**The Film Type Rule.** Newsreader belongs to the finished film. It never appears on the site outside a video.

## Layout

Content sits in one column of up to 80rem, with 20 px sides on phones and 32 px above that. Titles line up with the content beneath them.

There are four kinds of page:

- **Home**: bands of flat color and full-width pictures.
- **Stage**: all pink, one thing to do. Sign-in, starting a film, checkout.
- **Sheet**: white, for work and looking things up. Editor, account, orders.
- **Songbook**: a white reading page with its headings listed beside it. Help, privacy, terms.

The photo step keeps its next step in a bar at the bottom of the screen, where a thumb already is. Two columns appear at 1024 px only when two things belong together, such as a line and where it came from.

## Elevation & Depth

The site is flat. Depth comes from pictures and from outlines, never from shadows. A dialog is set apart by a dimmed page behind it. Outlined letters stay readable over any photo, so pictures need no dark fade.

## Shapes

Corners are round, and get rounder as things get bigger: fields 12 px, buttons 16 px, panels and films 20 px. Borders on things you can use are 3 px. Pictures that fill the width of the screen have square corners.

## Components

### Buttons
- **Main** (`btn-main`): cobalt with a white ring. One per screen.
- **Plain** (`btn-plain`): white with an ink border. Turns ink on hover.
- **Alarm** (`btn-alarm`): only inside a confirmation.
- **Quiet** (`btn-quiet`): bold underlined text for small actions.
- All are at least 44 px high. The first three shrink slightly when pressed.

### Fields and choices
- **Field** (`field`): 3 px ink border, cobalt when focused. The label is always visible above, and problems appear beside what caused them.
- **Choice** (`choice`): the whole row is the target. A chosen row fills with cobalt.

### The lyric (`components/lyric.tsx`)
The signature. White letters with a dark outline, each covered by the same word in cobalt with a white outline. A mask uncovers it from left to right while the word is spoken. The home page uses timings read off the real recording.

### Pictures (`components/screen.tsx`)
Customers' own photos are always shown whole, over a blurred copy of themselves, so nobody loses the top of their head and the words have somewhere to sit. Our drawings may be cropped.

### The typing blanks (`components/first-line.tsx`)
Two blanks set inside a lyric over a picture. A visitor types straight onto it, and plays it back. The typed and sung words sit in exactly the same place. Nothing leaves the browser.

### Steps
The four editor steps are words. Finished and current ones are sung. The rest wait.

### The count (`Count`)
Three dots that go out one after another, like the count before a verse. It is the only waiting indicator.

### Notices
An icon and a sentence, on white with a pale border, or on Alarm when something went wrong. No colored bar down one side.

## Do's and Don'ts

### Do:
- **Do** use the lyric only for words that are, or will be, in somebody's film.
- **Do** say what happens in the customer's terms: "Pay $10 for this film", "You were not charged."
- **Do** put outlined white letters over pictures, and plain ink on flat color.
- **Do** keep words off faces. Make the words smaller before you cover someone.
- **Do** keep each word changing color when motion is reduced. Only the sliding stops.
- **Do** say that the example family is made up.

### Don't:
- **Don't** make a neon bar. No black backgrounds with glowing type, microphones or music notes.
- **Don't** return to cream paper with a serif, or to a dark cinema with film strips.
- **Don't** use shadows, gradients, glass, or small capital labels above headings.
- **Don't** move anything on scroll. Motion belongs to words being said and to things people press.
- **Don't** claim reviews, customer counts or awards we do not have.
- **Don't** change `packages/film` to match the site. People paid for the film they previewed.
