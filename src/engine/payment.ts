import type { Card, Effect, Material } from './types.ts';

export interface PayRules {
  substitutes: { from: Material; to: Material | '*' }[];
  ignores: (Material | '*')[];
}

export interface Payment {
  /** Cartes ressources dépensées. */
  used: Card[];
  /** Matériaux du coût qui ont été ignorés. */
  ignored: Material[];
}

export function rulesFrom(effects: Effect[]): PayRules {
  const rules: PayRules = { substitutes: [], ignores: [] };
  for (const e of effects) {
    if (e.kind === 'substitute') rules.substitutes.push({ from: e.from, to: e.to });
    if (e.kind === 'ignore') rules.ignores.push(e.material);
  }
  return rules;
}

/** Cette ressource peut-elle payer ce matériau (directement ou par substitution) ? */
export function canCover(res: Card, req: Material, rules: PayRules): boolean {
  if (res.back.includes(req)) return true;
  return rules.substitutes.some((s) => res.back.includes(s.from) && (s.to === req || s.to === '*'));
}

/**
 * Cherche le paiement le moins cher : le moins de cartes possible,
 * en gardant de préférence les dos doubles (plus flexibles).
 */
export function findPayment(cost: Material[], resources: Card[], rules: PayRules): Payment | null {
  let best: Payment | null = null;
  let bestWeight = Infinity;
  const seen = new Set<string>();

  const tryRemaining = (remaining: Material[], ignored: Material[]) => {
    const key = [...remaining].sort().join(',');
    if (seen.has(key)) return;
    seen.add(key);
    const m = match(remaining, resources, rules);
    if (m && m.weight < bestWeight) {
      bestWeight = m.weight;
      best = { used: m.used, ignored };
    }
  };

  // Chaque effet « ignorer » peut retirer un matériau du coût (ou ne pas servir).
  const recurse = (i: number, remaining: Material[], ignored: Material[]) => {
    if (i === rules.ignores.length) return tryRemaining(remaining, ignored);
    recurse(i + 1, remaining, ignored);
    const ig = rules.ignores[i];
    const tried = new Set<Material>();
    remaining.forEach((r, idx) => {
      if ((ig === '*' || ig === r) && !tried.has(r)) {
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

function match(reqs: Material[], resources: Card[], rules: PayRules): { used: Card[]; weight: number } | null {
  const cands = reqs.map((r) => resources.map((_, i) => i).filter((i) => canCover(resources[i], r, rules)));
  if (cands.some((c) => c.length === 0)) return null;
  const order = reqs.map((_, i) => i).sort((a, b) => cands[a].length - cands[b].length);

  let bestWeight = Infinity;
  let bestSet: number[] | null = null;
  const used = new Set<number>();
  const pick: number[] = [];

  const rec = (k: number, w: number) => {
    if (w >= bestWeight) return;
    if (k === order.length) {
      bestWeight = w;
      bestSet = [...pick];
      return;
    }
    for (const i of cands[order[k]]) {
      if (used.has(i)) continue;
      used.add(i);
      pick.push(i);
      rec(k + 1, w + resources[i].back.length);
      pick.pop();
      used.delete(i);
    }
  };
  rec(0, 0);

  if (!bestSet) return null;
  return { used: (bestSet as number[]).map((i) => resources[i]), weight: bestWeight };
}
