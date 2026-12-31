import type { Answers } from "@/lib/trips/standard/answers";
import { compose, type Words } from "@/lib/trips/standard/compose";
import type { TripOptions } from "@/lib/trips/standard/lists";
import { meetingPointsOf, photoBoxes } from "@/lib/trips/standard/questions";
import { dayLoads, tripMinutes } from "@/lib/trips/standard/times";
import type { GradedPage, GradedPhoto } from "./grade";

/** The page the app writes from these answers, in the shape the grader reads. */
export function gradedPage(
  answers: Answers,
  photos: GradedPhoto[],
  options: TripOptions,
  words: Words,
): GradedPage {
  const page = compose(answers, options, "en", words);
  const overnight = answers.length === "overnight";
  const minutes = overnight ? null : tripMinutes(answers);
  return {
    ...page,
    overnight,
    hours: minutes === null ? null : minutes / 60,
    startsAndEnds: Boolean(answers.start && answers.end),
    days: dayLoads(answers),
    minStops: 1,
    groupMax: answers.groupMax ?? null,
    mapUrl:
      options.meetingPoints.find((point) => point.code === meetingPointsOf(answers)[0])?.mapUrl ??
      null,
    price: answers.price ?? null,
    saysWhoShouldNotCome: (answers.notSuitable ?? []).length > 0,
    saysWhatIsNotAllowed: (answers.notAllowed ?? []).length > 0,
    photos,
    slots: photoBoxes(answers),
  };
}
