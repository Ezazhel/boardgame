import './style.css';
import { buildChildren, buildDeck } from './engine/cards.ts';
import { BASE, COLLECTION, SETUP } from './engine/game.ts';
import { CHILD_KINDS, FAMILIES, FAMILY_ACTION, effectAction, type ActionId, type Card } from './engine/types.ts';
import { CARD_SVG, FAM_SVG, MAT_SVG } from './ui/cardSvg.ts';
import { childCard, effectStrip, monsterCard } from './ui/cards.ts';
import { FAM_LABEL } from './ui/effects.ts';
import { ACTION_NAME, FAMILY_ACTION_NAME, KIND_ICON, KIND_NAME, bonusText } from './ui/text.ts';

/**
 * Les règles, à imprimer (A4) : `npm run pnp` les écrit dans docs/regles.pdf.
 * L'index des effets est calculé depuis le paquet : mêmes icônes que sur les cartes, mêmes textes, et les cartes qui les portent.
 */

const deck = buildDeck();
const kids = buildChildren();

/** Petites icônes dans le texte. */
const m = (k: keyof typeof MAT_SVG) => `<span class="ri">${MAT_SVG[k]}</span>`;
const f = (k: (typeof FAMILIES)[number]) => `<span class="ri fam-ri fam-${k}">${FAM_SVG[k]}</span>`;

// ------------------------------------------------------------------ index des effets

/** Le gabarit d'un effet (sans son paramètre : morceau ou famille), et ce qu'il fait, en une phrase. */
const TEMPLATES: Record<string, string> = {
  'pi-plus': 'Pioche 1 carte visible (rivière ou dessus du cimetière) qui donne ce morceau, jamais la carte posée ce tour.',
  'pi-1': 'Pioche 1 carte.',
  'g': 'À chaque Créer : 1 morceau de ce type gratuit (il paie aussi un ?).',
  'g-any': 'À chaque Créer : 1 morceau au choix gratuit.',
  'fe': 'Lance une attaque avec ce bonus de Frayeur. La Goule ne part pas.',
  'y': 'Lance une attaque : l’équipe compte un monstre de cette famille de plus (pour la peur de l’enfant). La Goule ne part pas.',
  'rest-plus': 'Pioche 1 carte visible qui donne ce morceau.',
  'rest-1': 'Pioche 1 carte.',
  'w': 'Réactive un monstre épuisé de cette famille.',
  'w-any': 'Réactive un monstre épuisé, au choix.',
  's': 'À chaque Créer : 1 carte qui donne ce morceau paie n’importe quel morceau. Une fois par création.',
  'each': 'Tes monstres de cette famille ont +1 Frayeur quand ils effraient (la Goule n’a pas besoin d’être dans l’équipe).',
  'bd': 'Après chaque création, pioche 1 carte.',
  'aucun': 'Pas d’effet, mais +1 Frayeur (déjà comptée dans le losange).',
};
function template(c: Card): string {
  const e = c.effect;
  switch (e.kind) {
    case 'piocher':
      return e.plus ? 'pi-plus' : 'pi-1';
    case 'rest':
      return e.plus ? 'rest-plus' : 'rest-1';
    case 'reactive':
      return e.family ? 'w' : 'w-any';
    case 'envoyer':
      return e.symbol ? 'y' : e.each ? 'each' : 'fe';
    case 'gain':
      return e.material === '*' ? 'g-any' : 'g';
    case 'substitute':
      return 's';
    case 'buildDraw':
      return 'bd';
    case 'aucun':
      return 'aucun';
  }
}
type Row = { key: string; sample: Card; cards: Card[] };
const rowsOf = (cards: Card[]): Row[] => {
  const byKey = new Map<string, Row>();
  for (const c of cards) {
    const key = template(c);
    const row = byKey.get(key);
    if (row) row.cards.push(c);
    else byKey.set(key, { key, sample: c, cards: [c] });
  }
  for (const r of byKey.values()) r.cards.sort((a, b) => costOf(a) - costOf(b) || a.name.localeCompare(b.name));
  return [...byKey.values()].sort((a, b) => costOf(a.cards[0]) - costOf(b.cards[0]));
};

const costOf = (c: Card) => c.cost.length + (c.famCost ? 1 : 0);
const row = (r: Row) => `<tr>
  <td class="ix-strip">${effectStrip(r.sample, 150)}</td>
  <td>${TEMPLATES[r.key]}</td>
</tr>`;
const table = (title: string, note: string, rows: Row[]) =>
  rows.length
    ? `<h3>${title}</h3>${note ? `<p class="note">${note}</p>` : ''}
       <table class="ix"><tbody>${rows.map(row).join('')}</tbody></table>`
    : '';

const actives = deck.filter((c) => !c.effect.passive && c.effect.kind !== 'aucun');
const ACTIONS: ActionId[] = ['piocher', 'creer', 'envoyer', 'repos'];
const ACTION_FAMILY = Object.fromEntries(FAMILIES.map((fa) => [FAMILY_ACTION[fa], fa])) as Record<ActionId, (typeof FAMILIES)[number]>;

const activeTables = ACTIONS.map((a) =>
  table(
    `${f(ACTION_FAMILY[a])} Actifs · ${ACTION_NAME[a]}`,
'',
    rowsOf(actives.filter((c) => effectAction(c.effect) === a)),
  ),
).join('');

const passives = deck.filter((c) => c.effect.passive);
const passiveTables = table(
  '∞ Passifs',
  'Ils ne s’activent pas et servent à chaque fois, quelle que soit leur famille. Ceux de Créer (morceau gagné, convertisseur) servent chacun une fois par création.',
  rowsOf(passives),
);
const plainTable = `<h3>Sans effet</h3><p>Le bas de la carte est vide : le monstre ne s’active pas, mais il est costaud, avec +1 Frayeur déjà comptée dans son losange.</p>`;

const bonuses = new Map<string, number>();
for (const k of kids) if (k.bonus) bonuses.set(bonusText(k.bonus), 0);
const bonusTable = `<h3>⚡ Bonus des enfants</h3>
  <p>Quand tu effraies l’enfant, tout de suite : ${[...bonuses.keys()].map((t) => `<b>${t}</b>`).join(' · ')}.</p>`;

// ------------------------------------------------------------------ pages

const sample = deck.find((c) => c.famCost) ?? deck[0];
const sampleKid = kids.find((k) => k.phobia && k.bonus) ?? kids[0];

document.getElementById('app')!.innerHTML = `
<section class="page">
  <h1>Monstres</h1>
  <p class="sub">Règles du prototype · en solo ou à plusieurs</p>
  <p class="lead">Tu diriges une agence de monstres cousus main. Assemble des monstres à partir des morceaux de ta main, puis envoie-les
  <b>effrayer les enfants pas sages</b>. Le plus de points en fin de partie l’emporte.</p>

  <h2>Matériel et mise en place</h2>
  <ul>
    <li><b>${deck.length} cartes monstre</b>, ${deck.length / 4} par famille : ${FAMILIES.map((fa) => `${f(fa)} ${FAM_LABEL[fa]}s (${FAMILY_ACTION_NAME[fa]})`).join(', ')}.
      Mélange-les en une pioche ; retourne-en <b>${BASE.river}</b> en ligne : c’est la <b>rivière</b>. Le cimetière est vide.</li>
    <li><b>${kids.length} enfants</b> en une pile ; retournes-en <b>${BASE.children}</b>.</li>
    <li>Chaque joueur reçoit <b>${SETUP.hand} cartes</b> en main, et n’a aucun monstre devant lui.</li>
  </ul>

  <h2>Les cartes</h2>
  <div class="anatomy">
    ${monsterCard(sample, { w: 180 })}
    <ol>
      <li><b>Famille</b> (carré en haut à gauche) : l’action que la carte donne dans la rivière.</li>
      <li><b>Coût</b> (en colonne dessous) : les morceaux à payer pour le créer — ${m('corps')} Corps, ${m('tete')} Tête, ${m('main')} Main, ${m('pied')} Pied,
        ${m('any')} n’importe lequel. Un symbole de famille : une carte de cette famille à sacrifier en plus.</li>
      <li><b>Frayeur</b> (losange noir) : ce qu’il apporte quand il effraie.</li>
      <li><b>Points</b> (hexagone doré, dessous) : ce qu’il rapporte en fin de partie, une fois créé. 1 par morceau du coût, −1 avec un passif ∞, +1 sans effet, +2 s’il demande une carte de famille.</li>
      <li><b>Effet</b> (en bas) : bloc plein ${`<span class="ri tap">${CARD_SVG.tap}</span>`} = actif, on l’active ; tirets ∞ = passif, il sert tout seul ; vide = sans effet.</li>
      <li><b>Morceau</b> (coin en bas à droite) : ce que donne la carte quand on la sacrifie.</li>
    </ol>
    ${childCard(sampleKid, { w: 130 })}
    <ol>
      <li>Colonne de gauche, comme le coût d’un monstre : la <b>Frayeur à atteindre</b> (losange noir), puis la <b>famille dont il a peur</b> (l’équipe doit en compter un).</li>
      <li>Sa <b>sorte</b>, dans le bandeau du haut (${CHILD_KINDS.map((k) => `${KIND_ICON[k]} ${KIND_NAME[k]}`).join(', ')}) ; ses <b>points</b>, dans l’hexagone doré en bas ; et parfois un <b>bonus ⚡</b>.</li>
    </ol>
  </div>
</section>

<section class="page">
  <h2>Ton tour : un choix parmi trois</h2>
  <ol class="steps" type="A">
    <li><b>Poser une carte</b> de ta main <b>à droite</b> de la rivière (elle a alors 4 cartes), puis :
      <ol>
        <li><b>La rangée</b> : fais l’action de chaque carte de la rivière, <b>de gauche à droite</b>, avec tes passifs ∞.</li>
        <li><b>Tes monstres</b>, posés en ligne dans l’ordre où tu les as créés : de gauche à droite, <b>active</b> chacun (l’action de son effet) <b>ou passe</b>.
          Un monstre ne sert <b>qu’une fois par tour</b> : activé, ou dans une équipe qui effraie.</li>
      </ol></li>
    <li><b>Se reposer</b> : tous tes monstres redeviennent prêts, et tu pioches 2 cartes (chacune sur la pioche ou le dessus du cimetière).</li>
    <li><b>Effrayer</b> : une équipe de tes monstres prêts effraie un enfant (voir Effrayer, plus bas) ; elle s’épuise.
      Tu ne poses rien : la rivière ne change pas, et tu n’offres pas de Goule ${f('triangle')} aux autres.</li>
  </ol>
  <ol class="steps" start="4" style="list-style:none;padding-left:0">
    <li><b>Fin du tour</b> : la carte <b>la plus à gauche</b> de la rivière va au cimetière ; s’il en manque, complète à ${BASE.river} par la droite depuis la pioche.
      Si les ${BASE.river} cartes sont toutes de la même famille, ou donnent toutes le même morceau, elles partent toutes et on en retourne ${BASE.river} nouvelles.
      Redescends à <b>${BASE.handLimit} cartes</b> en main.</li>
  </ol>
  <p class="note">Poser une carte rapporte en général plus (toute la rangée, et tes monstres) ; une Goule ${f('triangle')} dans la rivière permet d’effrayer en profitant aussi des autres actions.</p>

  <h2>Les actions de la rivière</h2>
  <table class="actions">
    <tr><td>${f('rond')} <b>Pioche 2</b></td><td>Prends ${BASE.drawCards} cartes, sur la pioche ou le dessus du cimetière.</td></tr>
    <tr><td>${f('carre')} <b>Créer −1</b></td><td>Crée un monstre (ci-dessous) ; le morceau du coin de cette carte Golem est <b>offert</b> : un morceau de moins à sacrifier.</td></tr>
    <tr><td>${f('triangle')} <b>Créer + Effrayer</b></td><td>Crée un monstre, puis effraie un enfant (dans cet ordre ; tu peux renoncer à l’un ou l’autre).</td></tr>
    <tr><td>${f('croix')} <b>Pioche ou Repos</b></td><td>Pioche ${BASE.restDraw} carte, <b>ou</b> réactive 1 monstre épuisé.</td></tr>
  </table>
  <p><b>Créer</b> : pose devant toi un monstre de ta main, à droite de ta ligne. Paie son coût en <b>sacrifiant d’autres cartes de ta main</b> au cimetière :
      chacune paie le morceau de son coin. <b>2 cartes quelconques</b> paient 1 morceau qui te manque. ${m('any')} se paie avec n’importe quelle carte.</p>
  <p><b>Effrayer</b> : choisis une équipe de monstres prêts qui n’ont pas encore servi : la somme de leurs Frayeurs doit atteindre celle de l’enfant,
      et compter un monstre de la famille dont il a peur. Prends l’enfant ; l’équipe est <b>épuisée</b> (couchée) : elle ne sert plus tant qu’on ne la réactive pas.</p>
  <p>Activer un effet <b>n’épuise pas</b> le monstre : seuls ceux qui effraient sont épuisés. Une Goule activée lance une nouvelle attaque avec son symbole de famille, mais ne part pas elle-même.</p>

  <h2>Fin de partie et score</h2>
  <p>La fin est déclenchée quand un joueur a effrayé <b>${SETUP.sameKindToEnd} enfants d’une même sorte</b>, ou <b>un enfant de chaque sorte</b>, ou quand il n’y a plus d’enfants.
    On finit le tour de table, puis on compte :</p>
  <ul>
    <li>les <b>points des enfants</b> effrayés ;</li>
    <li>les <b>points des monstres</b> créés (hexagone) ;</li>
    <li>la <b>collection</b> de monstres créés : dans une famille, le ${COLLECTION.sameFrom}e et chacun des suivants +${COLLECTION.same} ;
      chaque série ${FAMILIES.map((fa) => f(fa)).join('')} complète +${COLLECTION.set}.</li>
  </ul>
  <p class="muted">Jouer en ligne, contre l’automate ou entre amis : ezazhel.github.io/boardgame/monstres</p>
</section>

<section class="page index">
  <h2>Index des effets</h2>
  <p class="note">Une ligne par effet. Le morceau ou la famille dessinés changent d’une carte à l’autre : l’effet reste le même.</p>
  ${activeTables}
  ${passiveTables}
  ${plainTable}
  ${bonusTable}
  <p class="muted credits">Icônes des morceaux : game-icons.net (CC BY 3.0) — Delapouite, Lorc.</p>
</section>`;
