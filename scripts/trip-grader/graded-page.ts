import type { Answers } from "@/lib/trips/standard/answers";
import { compose, type Words } from "@/lib/trips/standard/compose";
import type { TripOptions } from "@/lib/trips/standard/lists";
import { hasVehicle, photoBoxes, tripMinutes } from "@/lib/trips/standard/questions";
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
  const stops = answers.stops ?? [];
  return {
    ...page,
    overnight,
    hours: minutes === null ? null : minutes / 60,
    startsAndEnds: Boolean(answers.start && answers.end),
    usedMinutes:
      (hasVehicle(answers) ? (answers.driveMinutes ?? 0) * 2 : 0) +
      stops.reduce((sum, stop) => sum + (stop.minutes ?? 0), 0),
    minStops: 1,
    groupMax: answers.groupMax ?? null,
    mapUrl:
      options.meetingPoints.find((point) => point.code === answers.meetingPoint)?.mapUrl ?? null,
    price: answers.price ?? null,
    saysWhoShouldNotCome: (answers.notSuitable ?? []).length > 0,
    saysWhatIsNotAllowed: (answers.notAllowed ?? []).length > 0,
    photos,
    slots: photoBoxes(answers),
  };
}
