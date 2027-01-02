# 0040. Trip form round 4: a plan of days with no places, photos day by day

**Date**: 2027-01-02
**Status**: Built on `claude/trip-form-round-4`, not merged
**Extends**: [spec 0039](0039-trip-form-round-3.md), [spec 0035](0035-trip-form-round-2.md), [spec 0031](0031-standard-trips.md)
**Migration**: `20270102100000_trip_form_round_4`

## Summary

An agency's notes on the form (sent by the owner 2027-01-02, "work on these by adopting my workflow"), ten edits, with the owner's answers to six questions ("Build it"):

| # | The note | Built |
| --- | --- | --- |
| 1 | No more places | A public trip's plan has no places. Each day is one stop, `{place: "day", day?: N, doing: [], typed: [...]}`. An offer for a custom trip keeps its places and travel times. |
| 2 | Activity by activity, with "Do you want to add a short description?", No by default | Each day lists its activities in the order travelers do them. Each has a Yes or No description question; the description box shows only on Yes. |
| 3 | Remove "Do you stop at a shop?" | Asked only on offers. |
| 4 | After an activity: optional or not, in the price or not, Egyptians the same or not | The round 3 questions sit under each activity, right after its name. |
| 5 | Keep the currency option | Kept (EGP, USD or EUR). |
| 6 | An activity's name is at most 10 words | The form and the database (`guard_trip_own_words`) refuse an 11th word. An activity picked from Leal's list keeps its code, so the page names it in both languages. |
| 7 | Picture rules: only "it should not include details" | One line: "Photos only: no text, prices or program details written on them, like a flyer." Leal's photo check stays. |
| 8 | Pictures day by day, good on mobile | A cover, then each day's photos: at least 1 and up to 5 a day, at least 6 and at most 15 in all (the trip's photo limit). The trip page shows each day's photos in a row that swipes, under that day's last activity. |
| 9 | "Where do you meet?" gets "Other, please specify" plus a Google Maps link | Each city has "Other, please specify": a name (no phone, email or link) and an optional Google Maps link (`meetingOwn`). Only Google Maps links pass, in the form and in the database. |
| 10 | "Which drinks are in the price?" is not important | Asked only on offers. |

## Decisions

- Older drafts and live trips read as days when they are opened (`upgradeAnswers`): each day's places merge into one list, the list's activities first, then the typed ones, each once. Nothing is lost: a live page stays as it is until the agency publishes again.
- Meals no longer ask where they are on a public trip: the page says they are at the destination.
- `private.is_day_plan` is true when no stop has a place other than `day`, as the form's `photoBoxes` decides. A plan of days asks for `cover` and `day_1` to `day_N`; a plan of places keeps its boxes.
- The trip helper chat (spec 0038, admins only) still reads places; what it reads becomes days when it is saved. Its price suggestions may not find an activity after that.
- The trip grader's checks follow the new page: highlights are the activity names, "what travelers do" is checked activity by activity, and the shop check is gone.

## Tests

- pgTAP `211_trip_form_round_4`: plans of days, day photo boxes and subjects, no shop or drinks question, a meeting point of the agency's own, the 10 word limit, the map link, the photo slots.
- Vitest: the page, the questions and the grader on plans of days; e2e `trip-form.spec.ts` builds a trip day by day with a typed activity, a description, an own meeting point and photos of the day.
