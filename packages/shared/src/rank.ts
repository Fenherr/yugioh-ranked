// Paliers de classement, calculés sur la cote Glicko-2.
export const PLACEMENT_MATCHES = 5;

export const TIERS = [
  { name: "Bronze", min: -Infinity },
  { name: "Argent", min: 1300 },
  { name: "Or", min: 1500 },
  { name: "Platine", min: 1700 },
  { name: "Diamant", min: 1900 },
  { name: "Maître", min: 2100 },
] as const;

export type TierName = (typeof TIERS)[number]["name"] | "Non classé";

export function tierFor(rating: number, matchesPlayed: number): TierName {
  if (matchesPlayed < PLACEMENT_MATCHES) return "Non classé";
  return TIERS.findLast((tier) => rating >= tier.min)!.name;
}
