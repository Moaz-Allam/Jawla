# 0026. Destination photo credits

**Date**: 2026-12-22
**Status**: In Progress (owner, 2026-12-22: "add these destinations if not existed and add best 4k
images online for them"; asked how to credit openly licensed photos, the owner chose "Add a small
credit")
**Branch**: `claude/destination-photo-credits-1797946167`
**Amends**: [spec 0005](0005-discovery-pages.md) (destination images, admin content)

## Summary

The owner asked for photos of nine new destinations (Wadi Degla Protected Area, Bahariya Oasis,
Valley of the Whales, Ras Sedr, Ain Sokhna, Sharm El Sheikh, Nuweiba, Port Said, Alexandria; Aswan
already had one). The best freely usable photos of these places are on Wikimedia Commons under
licences such as CC BY-SA 4.0, which ask that the author and licence be shown with the photo.

A destination's photo can now carry a short **credit** ("Photo: Jane Doe, CC BY-SA 4.0") and an
optional **source link** (the photo's Commons page, which states the licence). The credit sits in
small text over the photo's corner wherever the destination's own photo shows. A script uploads the
chosen photos with their credits; admins can edit credits in Admin → Destinations.

The nine destinations themselves were added to production on 2026-12-22 (with their Arabic names),
as an admin would add them on the Destinations page. A destination appears on the home and
Destinations pages once it has a visible trip; its own page works at once.

"4K": the site keeps destination photos at most 2400px on the long edge and 5 MB (the admin upload's
limit); larger originals are shrunk to that, which is sharp on every screen the pages serve.

## Acceptance criteria

- **AC-1 (data)**: `destinations.image_credit` (1 to 160 characters, one line) and
  `destinations.image_credit_url` (https, no spaces or markup, at most 500 characters; only with a
  credit). `anon` reads both. Writers as for the image (admins; the guard refuses users).
- **AC-2 (a credit belongs to its image)**: the guard clears both when the image is removed, and when
  the image changes in a write that does not also change the credit. No image, no credit.
- **AC-3 (audit, rule 7)**: a credit change, a cleared one included, is a `destination.updated` entry.
- **AC-4 (public pages)**: the destination page hero shows "Photo: <credit>" in its bottom corner,
  linked to the source when there is one (new tab, `noopener noreferrer nofollow`). The Destinations
  page hero (the first destination's photo) does the same. Destination cards on the home and
  Destinations pages show the credit as plain text over the photo's top corner (a card is a link and
  cannot hold another). A card showing a trip's cover instead of the destination's own photo shows
  no credit. The text is rendered escaped (rule 11). Arabic pages say "صورة: <credit>".
- **AC-5 (admin)**: under a destination's image, a "Photo credit" form with the credit and source
  link; blank clears. Shown only when the destination has an image.
- **AC-6 (deploy order)**: the credits are a separate read; while the columns are not on the database
  (a Vercel build before the Supabase integration applies the migration) the pages build and show no
  credit, with a warning alert.
- **AC-7 (script)**: `npm run destinations:photos -- --local | --production [--replace]` downloads the
  photos in `scripts/destination-photos/data.mjs` from Commons, shrinks them as above, uploads them,
  and sets image and credit in one write. It skips a destination that has another image unless
  `--replace`, refuses a database without the migration, and is safe to run again.

## Out of scope

- Credits for trip photos, agency photos, and the home hero (agencies upload their own photos).
- A separate "Photo credits" page.

## Tests

- pgTAP `186_destination_image_credit`: checks, clearing, admins only, audit, anon read.
- Unit: the credit schema (`src/lib/content/schemas.test.ts`), `photoCredit` and the destination
  summary (`src/lib/discovery/discovery.test.ts`).
