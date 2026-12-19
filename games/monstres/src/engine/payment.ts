import type { Card, CostSlot, Effect, Family, Material } from './types.ts';

export interface PayRules {
  /** Convertisseurs : chacun sert une fois par création. */
  substitutes: { from: Material | '*'; to: Material | '*' }[];
  /** Morceaux gagnés pour cette création (un Golem ou un Charognard activé). */
  gains: (Material | '*')[];
}

export interface Payment {
  /** Cartes de la main sacrifiées. */
  used: Card[];
  /** Emplacements du coût payés par un morceau gagné. */
  gained: CostSlot[];
  /** Morceaux qu'on n'avait pas, payés en transformant 2 cartes quelconques. */
  swapped: CostSlot[];
}

export function rulesFrom(effects: Effect[]): PayRules {
  const rules: PayRules = { substitutes: [], gains: [] };
  for (const e of effects) {
    if (e.kind === 'substitute') rules.substitutes.push({ from: e.from, to: e.to });
    if (e.kind === 'gain') rules.gains.push(e.material);
  }
  return rules;
}

/** Un emplacement à payer : un morceau, n'importe quelle carte, ou une carte d'une famille précise. */
type Slot = CostSlot | { fam: Family };

/** Cette carte paie-t-elle cet emplacement sans convertisseur ? */
const direct = (res: Card, req: Slot) => (typeof req === 'object' ? res.family === req.fam : req === 'any' || res.back.includes(req));

/** Ce convertisseur fait-il payer ce morceau à cette carte ? */
const converts = (s: PayRules['substitutes'][number], res: Card, req: Slot) =>
  typeof req !== 'object' && (s.from === '*' || res.back.includes(s.from)) && (s.to === req || s.to === '*');

/** Cette ressource peut-elle payer ce matériau (directement ou avec un convertisseur) ? */
export function canCover(res: Card, req: Slot, rules: PayRules): boolean {
  return direct(res, req) || rules.substitutes.some((s) => converts(s, res, req));
}

/**
 * Cherche le paiement le moins cher. Par défaut on garde de préférence les cartes
 * à double morceau (plus flexibles) ; `weight` permet de dire ce que vaut une carte
 * (un bot sacrifie d'abord les monstres qu'il veut le moins).
 */
export function findPayment(
  cost: CostSlot[],
  resources: Card[],
  rules: PayRules,
  weight: (c: Card) => number = (c) => c.back.length,
  /** Une carte de cette famille à sacrifier en plus (ni convertie, ni ignorée, ni remplacée). */
  fam?: Family,
): Payment | null {
  let best: Payment | null = null;
  let bestWeight = Infinity;
  const seen = new Set<string>();

  const tryOne = (reqs: CostSlot[], ignored: CostSlot[], swapped: CostSlot[]) => {
    const key = [...reqs].sort().join(',') + '|' + [...swapped].sort().join(',');
    if (seen.has(key)) return;
    seen.add(key);
    const m = match(fam ? [...reqs, { fam }] : reqs, resources, rules, weight);
    if (m && m.weight < bestWeight) {
      bestWeight = m.weight;
      best = { used: m.used, gained: ignored, swapped };
    }
  };

  // Transformer : un morceau précis peut être payé par 2 cartes quelconques.
  const tryRemaining = (remaining: CostSlot[], ignored: CostSlot[]) => {
    const n = remaining.length;
    for (let mask = 0; mask < 1 << n; mask++) {
      if (remaining.some((r, i) => mask & (1 << i) && r === 'any')) continue;
      const reqs: CostSlot[] = [];
      const swapped: CostSlot[] = [];
      remaining.forEach((r, i) => {
        if (mask & (1 << i)) {
          reqs.push('any', 'any');
          swapped.push(r);
        } else reqs.push(r);
      });
      if (reqs.length > resources.length) continue;
      tryOne(reqs, ignored, swapped);
    }
  };

  // Chaque morceau gagné peut payer un emplacement du coût (ou ne pas servir).
  const recurse = (i: number, remaining: CostSlot[], ignored: CostSlot[]) => {
    if (i === rules.gains.length) return tryRemaining(remaining, ignored);
    recurse(i + 1, remaining, ignored);
    const ig = rules.gains[i];
    const tried = new Set<CostSlot>();
    remaining.forEach((r, idx) => {
      // Un morceau au choix paie n'importe quel emplacement ; un 💀 paie un 💀, ou un joker.
      if ((ig === '*' || ig === r || r === 'any') && !tried.has(r)) {
        tried.add(r);
        recurse(
          i + 1,
          remaining.filter((_, j) => j !== idx),
          [...ignored, r],
        );
      }
    });
  };

  recurse(0, [...cost], []);
  return best;
}

function match(
  reqs: Slot[],
  resources: Card[],
  rules: PayRules,
  weight: (c: Card) => number,
): { used: Card[]; weight: number } | null {
  const cands = reqs.map((r) => resources.map((_, i) => i).filter((i) => canCover(resources[i], r, rules)));
  if (cands.some((c) => c.length === 0)) return null;
  const order = reqs.map((_, i) => i).sort((a, b) => cands[a].length - cands[b].length);

  let bestWeight = Infinity;
  let bestSet: number[] | null = null;
  const used = new Set<number>();
  const pick: number[] = [];
  /** Les convertisseurs déjà utilisés pour cette création (chacun une fois). */
  const conv = rules.substitutes.map(() => false);

  // Borne : chaque emplacement restant coûtera au moins la carte la moins chère.
  const minW = Math.min(...resources.map(weight));
  const rec = (k: number, w: number, lastAny: number) => {
    if (w + (order.length - k) * minW >= bestWeight) return;
    if (k === order.length) {
      bestWeight = w;
      bestSet = [...pick];
      return;
    }
    // Les emplacements « n'importe lequel » sont interchangeables : on les remplit dans l'ordre des cartes.
    const any = reqs[order[k]] === 'any';
    const req = reqs[order[k]];
    for (const i of cands[order[k]]) {
      if (used.has(i) || (any && i <= lastAny)) continue;
      used.add(i);
      pick.push(i);
      if (direct(resources[i], req)) rec(k + 1, w + weight(resources[i]), any ? i : lastAny);
      else
        // Il faut un convertisseur libre (on essaie chacun : un précis peut en épargner un « n'importe lequel »).
        rules.substitutes.forEach((s, c) => {
          if (conv[c] || !converts(s, resources[i], req)) return;
          conv[c] = true;
          rec(k + 1, w + weight(resources[i]), lastAny);
          conv[c] = false;
        });
      pick.pop();
      used.delete(i);
    }
  };
  rec(0, 0, -1);

  if (!bestSet) return null;
  return { used: (bestSet as number[]).map((i) => resources[i]), weight: bestWeight };
}
