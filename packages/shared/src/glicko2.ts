// Glicko-2 (Mark Glickman, http://www.glicko.net/glicko/glicko2.pdf).
// Une période de notation = un match. Le RD remonte avec l'inactivité (voir inflateForInactivity).

export type Rating = { rating: number; deviation: number; volatility: number };
export type GameResult = { opponent: Rating; score: 0 | 0.5 | 1 };

export const DEFAULT_RATING: Rating = { rating: 1500, deviation: 350, volatility: 0.06 };

const SCALE = 173.7178;
const TAU = 0.5;
const EPSILON = 0.000001;
export const MIN_DEVIATION = 45;
export const MAX_DEVIATION = 350;
/** Une « période d'inactivité » pour la remontée du RD. */
export const INACTIVITY_PERIOD_MS = 7 * 24 * 60 * 60_000;

const g = (phi: number) => 1 / Math.sqrt(1 + (3 * phi * phi) / (Math.PI * Math.PI));
const expected = (mu: number, muJ: number, phiJ: number) => 1 / (1 + Math.exp(-g(phiJ) * (mu - muJ)));
const clampDeviation = (rd: number) => Math.min(MAX_DEVIATION, Math.max(MIN_DEVIATION, rd));

/** Nouvelle cote d'un joueur après une période contenant les résultats donnés. */
export function updateRating(player: Rating, results: GameResult[]): Rating {
  const mu = (player.rating - 1500) / SCALE;
  const phi = player.deviation / SCALE;
  const sigma = player.volatility;

  if (results.length === 0) {
    const phiStar = Math.sqrt(phi * phi + sigma * sigma);
    return { ...player, deviation: clampDeviation(phiStar * SCALE) };
  }

  let vInv = 0;
  let deltaSum = 0;
  for (const { opponent, score } of results) {
    const muJ = (opponent.rating - 1500) / SCALE;
    const phiJ = opponent.deviation / SCALE;
    const e = expected(mu, muJ, phiJ);
    vInv += g(phiJ) ** 2 * e * (1 - e);
    deltaSum += g(phiJ) * (score - e);
  }
  const v = 1 / vInv;
  const delta = v * deltaSum;

  // Nouvelle volatilité (algorithme d'Illinois, étape 5 du papier).
  const a = Math.log(sigma * sigma);
  const f = (x: number) => {
    const ex = Math.exp(x);
    return (ex * (delta * delta - phi * phi - v - ex)) / (2 * (phi * phi + v + ex) ** 2) - (x - a) / (TAU * TAU);
  };
  let A = a;
  let B: number;
  if (delta * delta > phi * phi + v) {
    B = Math.log(delta * delta - phi * phi - v);
  } else {
    let k = 1;
    while (f(a - k * TAU) < 0) k++;
    B = a - k * TAU;
  }
  let fA = f(A);
  let fB = f(B);
  while (Math.abs(B - A) > EPSILON) {
    const C = A + ((A - B) * fA) / (fB - fA);
    const fC = f(C);
    if (fC * fB <= 0) {
      A = B;
      fA = fB;
    } else {
      fA /= 2;
    }
    B = C;
    fB = fC;
  }
  const newSigma = Math.exp(A / 2);

  const phiStar = Math.sqrt(phi * phi + newSigma * newSigma);
  const newPhi = 1 / Math.sqrt(1 / (phiStar * phiStar) + 1 / v);
  const newMu = mu + newPhi * newPhi * deltaSum;

  return {
    rating: newMu * SCALE + 1500,
    deviation: clampDeviation(newPhi * SCALE),
    volatility: newSigma,
  };
}

/** Remonte le RD d'un joueur inactif : une période de notation vide par semaine sans match. */
export function inflateForInactivity(player: Rating, lastMatchAt: Date | null, now: Date): Rating {
  if (!lastMatchAt) return player;
  const periods = Math.floor((now.getTime() - lastMatchAt.getTime()) / INACTIVITY_PERIOD_MS);
  if (periods <= 0) return player;
  const phi = player.deviation / SCALE;
  const inflated = Math.sqrt(phi * phi + periods * player.volatility ** 2) * SCALE;
  return { ...player, deviation: clampDeviation(inflated) };
}

/**
 * Résultat d'un match entre deux joueurs. `scoreA` vaut 1 (A gagne), 0 (B gagne) ;
 * pour une défaite des deux joueurs, chacun est noté avec un score de 0 contre l'autre.
 */
export function rateMatch(a: Rating, b: Rating, outcome: "A_WIN" | "B_WIN" | "DOUBLE_LOSS"): [Rating, Rating] {
  const scoreA = outcome === "A_WIN" ? 1 : 0;
  const scoreB = outcome === "B_WIN" ? 1 : 0;
  return [updateRating(a, [{ opponent: b, score: scoreA }]), updateRating(b, [{ opponent: a, score: scoreB }])];
}
