// Spec 0013 round 4, AC-18: a checkout field's error goes away as soon as the tourist changes that
// field, and only the next submit can bring it back. The server reports errors by schema path
// (`email`, `travelers.0.fullName`); the form's inputs are named `email`, `traveler-0`. This maps one
// to the other.

export function errorKeyForField(name: string): string | null {
  if (name === "email" || name === "phone" || name === "nationality") return name;
  const traveler = /^traveler-(\d+)$/.exec(name);
  if (traveler) return `travelers.${traveler[1]}.fullName`;
  // Spec 0034: another traveler's own nationality, asked when the add-ons have two prices.
  const nationality = /^traveler-nationality-(\d+)$/.exec(name);
  return nationality ? `travelers.${nationality[1]}.nationality` : null;
}
