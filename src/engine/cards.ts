import type { Card, Effect, Family, Material } from './types.ts';
import { MATERIALS } from './types.ts';

// Raccourcis pour écrire la liste des cartes.
const R = (draw: number, keep: number): Effect => ({ kind: 'ramasser', draw, keep });
const F = (look: number, take: number): Effect => ({ kind: 'fouiller', look, take });
const S = (from: Material, to: Material | '*'): Effect => ({ kind: 'substitute', from, to });
const I = (material: Material | '*'): Effect => ({ kind: 'ignore', material });
const Z = (draw: number): Effect => ({ kind: 'rest', draw });
const V = (points: number): Effect => ({ kind: 'trophy', points });

const LETTER: Record<string, Material> = { C: 'corps', T: 'tete', P: 'pied', M: 'main' };
const cost = (s: string): Material[] => [...s].map((c) => LETTER[c]);

/** [nom, coût (C=Corps T=Tête P=Pied M=Main), points, passif, actif] */
type Def = [string, string, number, Effect, Effect];

/** ● Rond — Charognards. Actif sur l'action Ramasser. */
const ROND: Def[] = [
  ['Rat-Glouton', 'CP', 1, R(1, 0), R(2, 1)],
  ['Corbeau Recousu', 'TM', 1, Z(1), R(1, 1)],
  ['Chiffonnier', 'MM', 1, S('pied', 'main'), R(2, 1)],
  ['Pie Voleuse', 'TP', 1, F(1, 0), R(1, 1)],
  ['Fouine Cousue', 'CTP', 2, R(0, 1), R(2, 1)],
  ['Ramasse-Os', 'CCM', 2, R(1, 0), R(3, 1)],
  ['Sac-à-Tripes', 'CPM', 3, Z(1), R(1, 1)],
  ['Hyène de Crypte', 'TPM', 2, F(0, 1), R(2, 1)],
  ['Glaneur', 'CTM', 3, R(1, 0), R(1, 1)],
  ['Mille-Poches', 'CTPM', 4, R(1, 1), R(2, 2)],
  ['Vautrin', 'CCTP', 5, Z(1), R(2, 1)],
  ['Grand Récupérateur', 'TTPM', 4, R(0, 1), R(3, 2)],
];

/** ▲ Triangle — Goules. Actif sur l'action Fouiller. */
const TRIANGLE: Def[] = [
  ['Goule Pâle', 'CT', 1, F(1, 0), F(1, 1)],
  ['Fossoyeur', 'PM', 1, R(1, 0), F(2, 1)],
  ['Taupe Nécrophage', 'PP', 1, Z(1), F(1, 1)],
  ['Ver de Caveau', 'CM', 1, S('corps', 'pied'), F(2, 1)],
  ['Creuse-Tombe', 'CPM', 2, F(1, 0), F(2, 1)],
  ["Liseur d'Épitaphes", 'TTM', 2, F(2, 0), F(1, 1)],
  ['Exhumeur', 'CTP', 3, Z(1), F(1, 1)],
  ['Veuve Grise', 'TPM', 2, S('main', 'tete'), F(2, 1)],
  ['Chien de Crypte', 'CCP', 2, F(0, 1), F(1, 1)],
  ['Archiviste Mort', 'CTTM', 4, F(1, 1), F(2, 2)],
  ['Spectre Curieux', 'TPPM', 5, R(1, 0), F(1, 1)],
  ['Grande Goule', 'CCTM', 4, F(0, 1), F(3, 2)],
];

/** ■ Carré — Golems. Actif sur l'action Créer. */
const CARRE: Def[] = [
  ["Golem d'Argile", 'CC', 1, S('corps', 'pied'), I('*')],
  ['Couturier', 'MT', 1, S('main', 'tete'), I('main')],
  ['Rapiéceur', 'PM', 1, S('pied', 'corps'), I('*')],
  ['Greffeur', 'TC', 1, S('tete', 'main'), I('tete')],
  ['Assembleur', 'CTM', 2, S('pied', 'tete'), I('*')],
  ['Chimère Boulonnée', 'CPP', 2, I('pied'), I('*')],
  ['Homme-Charpente', 'TPM', 3, S('main', 'corps'), I('corps')],
  ['Forgeron Cousu', 'CMM', 2, R(1, 0), I('*')],
  ['Mécanos', 'CTP', 3, Z(1), I('*')],
  ['Patchwork', 'CTPM', 4, S('main', '*'), I('*')],
  ['Titan de Briques', 'CCPP', 5, I('corps'), I('*')],
  ['Colosse', 'CTTM', 4, I('tete'), I('*')],
];

/** ✚ Croix — Dormeurs. Actif sur l'action Se reposer. */
const CROIX: Def[] = [
  ['Somnambule', 'PT', 1, Z(1), Z(2)],
  ['Momie Lasse', 'CM', 1, F(1, 0), V(1)],
  ['Gisant', 'CC', 1, R(0, 1), Z(1)],
  ['Veilleur', 'TT', 1, S('tete', 'pied'), Z(2)],
  ['Linceul', 'CPM', 2, Z(1), V(1)],
  ['Berceuse', 'TMM', 2, R(1, 0), Z(2)],
  ['Dormeur du Caveau', 'CTP', 3, F(0, 1), V(1)],
  ['Sœur Requiem', 'PPM', 2, S('corps', 'main'), Z(3)],
  ['Vampire Repu', 'CTM', 3, Z(1), V(2)],
  ['Liche Endormie', 'CTPM', 4, Z(2), V(2)],
  ['Sablier', 'TPMM', 4, R(1, 1), Z(2)],
  ['Grand Sommeil', 'CCTT', 5, Z(1), V(2)],
];

const BY_FAMILY: [Family, Def[]][] = [
  ['rond', ROND],
  ['triangle', TRIANGLE],
  ['carre', CARRE],
  ['croix', CROIX],
];

/**
 * Le dos d'une carte : chaque famille a 3 dos de chaque matériau,
 * et une carte sur 6 a un dos double (« X / Y »).
 */
function backFor(index: number): Material[] {
  const first = MATERIALS[index % 4];
  if (index % 6 === 5) return [first, MATERIALS[(index + 2) % 4]];
  return [first];
}

export function buildDeck(): Card[] {
  const cards: Card[] = [];
  for (const [family, defs] of BY_FAMILY) {
    for (const [name, c, points, passive, active] of defs) {
      const id = cards.length;
      cards.push({ id, name, family, cost: cost(c), points, passive, active, back: backFor(id) });
    }
  }
  return cards;
}
