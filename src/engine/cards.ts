import type { Card, Effect, Family, Material, Score } from './types.ts';
import { MATERIALS } from './types.ts';

// Raccourcis pour écrire la liste des cartes.
// Pouvoirs
const R = (draw: number, keep: number): Effect => ({ kind: 'ramasser', draw, keep });
const F = (look: number, take: number): Effect => ({ kind: 'fouiller', look, take });
const S = (from: Material, to: Material | '*'): Effect => ({ kind: 'substitute', from, to });
const I = (material: Material | '*'): Effect => ({ kind: 'ignore', material });
const D = (draw: number): Effect => ({ kind: 'buildDraw', draw });
const Z = (draw: number): Effect => ({ kind: 'rest', draw });
const V = (points: number): Effect => ({ kind: 'trophy', points });
// Score
const P = (points: number): Score => ({ kind: 'fixed', points });
const PM = (material: Material, points = 1): Score => ({ kind: 'perMaterial', material, points });
const PF = (family: Family, points = 1): Score => ({ kind: 'perFamily', family, points });
const PD = (points = 1): Score => ({ kind: 'perDistinctFamily', points });

const LETTER: Record<string, Material> = { C: 'corps', T: 'tete', P: 'pied', M: 'main' };
const cost = (s: string): Material[] => [...s].map((c) => LETTER[c]);

/**
 * [nom, coût (C=Corps T=Tête P=Pied M=Main), score, passif, actif]
 *
 * Lien croisé : l'actif sert l'action de la famille, le passif sert
 * toujours une AUTRE action. Chaque famille répartit ses passifs sur les 3 autres.
 */
type Def = [string, string, Score, Effect, Effect];

/** ● Rond — Charognards. Actif sur Ramasser ; passifs sur Fouiller / Créer / Repos. */
const ROND: Def[] = [
  ['Rat-Glouton', 'CP', P(1), F(1, 0), R(2, 1)],
  ['Corbeau Recousu', 'TM', P(1), Z(1), R(1, 1)],
  ['Chiffonnier', 'MM', P(1), S('pied', 'main'), R(2, 1)],
  ['Pie Voleuse', 'TP', P(1), F(0, 1), R(1, 1)],
  ['Fouine Cousue', 'CTP', P(2), Z(1), R(2, 1)],
  ['Ramasse-Os', 'CCM', PM('corps'), I('corps'), R(3, 1)],
  ['Sac-à-Tripes', 'CPM', P(3), F(1, 0), R(1, 1)],
  ['Hyène de Crypte', 'TPM', PF('rond'), D(1), R(2, 1)],
  ['Glaneur', 'CTM', P(3), S('tete', 'main'), R(1, 1)],
  ['Mille-Poches', 'CTPM', PD(), F(1, 1), R(2, 2)],
  ['Vautrin', 'CCTP', P(5), Z(1), R(2, 1)],
  ['Grand Récupérateur', 'TTPM', PM('tete'), D(1), R(3, 2)],
];

/** ▲ Triangle — Goules. Actif sur Fouiller ; passifs sur Ramasser / Créer / Repos. */
const TRIANGLE: Def[] = [
  ['Goule Pâle', 'CT', P(1), R(1, 0), F(1, 1)],
  ['Fossoyeur', 'PM', P(1), Z(1), F(2, 1)],
  ['Taupe Nécrophage', 'PP', P(1), S('corps', 'pied'), F(1, 1)],
  ['Ver de Caveau', 'CM', P(1), D(1), F(2, 1)],
  ['Creuse-Tombe', 'CPM', PM('pied'), R(1, 0), F(2, 1)],
  ["Liseur d'Épitaphes", 'TTM', P(2), V(1), F(1, 1)],
  ['Exhumeur', 'CTP', P(3), Z(1), F(1, 1)],
  ['Veuve Grise', 'TPM', PF('triangle'), S('main', 'tete'), F(2, 1)],
  ['Chien de Crypte', 'CCP', P(2), R(0, 1), F(1, 1)],
  ['Archiviste Mort', 'CTTM', PD(), I('tete'), F(2, 2)],
  ['Spectre Curieux', 'TPPM', P(5), R(1, 0), F(1, 1)],
  ['Grande Goule', 'CCTM', PM('corps'), Z(2), F(3, 2)],
];

/** ■ Carré — Golems. Actif sur Créer ; passifs sur Ramasser / Fouiller / Repos. */
const CARRE: Def[] = [
  ["Golem d'Argile", 'CC', P(1), R(1, 0), I('*')],
  ['Couturier', 'MT', P(1), F(1, 0), S('main', '*')],
  ['Rapiéceur', 'PM', P(1), Z(1), I('*')],
  ['Greffeur', 'TC', P(1), F(0, 1), D(2)],
  ['Assembleur', 'CTM', P(2), R(0, 1), I('*')],
  ['Chimère Boulonnée', 'CPP', PM('pied'), Z(1), I('*')],
  ['Homme-Charpente', 'TPM', P(3), F(1, 0), D(2)],
  ['Forgeron Cousu', 'CMM', PM('main'), R(1, 0), I('*')],
  ['Mécanos', 'CTP', PF('carre'), V(1), I('*')],
  ['Patchwork', 'CTPM', PD(), F(1, 1), I('*')],
  ['Titan de Briques', 'CCPP', P(5), Z(1), I('*')],
  ['Colosse', 'CTTM', PM('tete'), R(1, 1), D(3)],
];

/** ✚ Croix — Dormeurs. Actif sur Se reposer ; passifs sur Ramasser / Fouiller / Créer. */
const CROIX: Def[] = [
  ['Somnambule', 'PT', P(1), R(1, 0), Z(2)],
  ['Momie Lasse', 'CM', P(1), F(1, 0), V(1)],
  ['Gisant', 'CC', P(1), S('tete', 'pied'), Z(2)],
  ['Veilleur', 'TT', P(1), D(1), Z(2)],
  ['Linceul', 'CPM', P(2), R(0, 1), V(1)],
  ['Berceuse', 'TMM', PM('main'), F(0, 1), Z(2)],
  ['Dormeur du Caveau', 'CTP', P(3), I('pied'), V(1)],
  ['Sœur Requiem', 'PPM', PF('croix'), S('corps', 'main'), Z(3)],
  ['Vampire Repu', 'CTM', P(2), R(1, 0), V(2)],
  ['Liche Endormie', 'CTPM', PD(), F(1, 1), V(2)],
  ['Sablier', 'TPMM', PM('pied'), R(1, 1), Z(2)],
  ['Grand Sommeil', 'CCTT', P(5), D(1), V(2)],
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
    for (const [name, c, score, passive, active] of defs) {
      const id = cards.length;
      cards.push({ id, name, family, cost: cost(c), score, passive, active, back: backFor(id) });
    }
  }
  return cards;
}
