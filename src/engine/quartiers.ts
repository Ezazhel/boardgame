import type { Card, Family, Material } from './types.ts';
import { FAMILIES } from './types.ts';

/** Ce qu'il faut posséder (monstres posés, ceux sur des quartiers compris) pour capturer un quartier. */
export type Condition =
  | { kind: 'family'; family: Family; count: number }
  | { kind: 'set'; count: number }
  | { kind: 'material'; material: Material; count: number }
  | { kind: 'big'; count: number }
  | { kind: 'monsters'; count: number };

export interface Quartier {
  id: string;
  name: string;
  condition: Condition;
  points: number;
}

/** Les quartiers de la ville. On en révèle quelques-uns en début de partie. */
export const QUARTIERS: Quartier[] = [
  { id: 'egouts', name: 'Égouts', condition: { kind: 'family', family: 'rond', count: 3 }, points: 6 },
  { id: 'cimetiere', name: 'Cimetière', condition: { kind: 'family', family: 'triangle', count: 3 }, points: 6 },
  { id: 'laboratoire', name: 'Laboratoire', condition: { kind: 'family', family: 'carre', count: 3 }, points: 6 },
  { id: 'crypte', name: 'Crypte', condition: { kind: 'family', family: 'croix', count: 3 }, points: 6 },
  { id: 'marche', name: 'Place du Marché', condition: { kind: 'set', count: 1 }, points: 7 },
  { id: 'abattoir', name: 'Abattoir', condition: { kind: 'material', material: 'corps', count: 6 }, points: 6 },
  { id: 'ossuaire', name: 'Ossuaire', condition: { kind: 'material', material: 'tete', count: 6 }, points: 6 },
  { id: 'pont', name: 'Pont des Boiteux', condition: { kind: 'material', material: 'pied', count: 6 }, points: 6 },
  { id: 'tailleur', name: 'Atelier du Tailleur', condition: { kind: 'material', material: 'main', count: 6 }, points: 6 },
  { id: 'clocher', name: 'Clocher', condition: { kind: 'big', count: 2 }, points: 7 },
  { id: 'hospice', name: 'Hospice', condition: { kind: 'monsters', count: 6 }, points: 8 },
];

/** Où en est-on de la condition : [actuel, requis]. */
export function progress(c: Condition, cards: Card[]): [number, number] {
  switch (c.kind) {
    case 'family':
      return [cards.filter((x) => x.family === c.family).length, c.count];
    case 'set':
      return [Math.min(...FAMILIES.map((f) => cards.filter((x) => x.family === f).length)), c.count];
    case 'material':
      return [cards.reduce((n, x) => n + x.cost.filter((m) => m === c.material).length, 0), c.count];
    case 'big':
      return [cards.filter((x) => x.cost.length >= 4).length, c.count];
    case 'monsters':
      return [cards.length, c.count];
  }
}

export function conditionMet(c: Condition, cards: Card[]): boolean {
  const [have, need] = progress(c, cards);
  return have >= need;
}
