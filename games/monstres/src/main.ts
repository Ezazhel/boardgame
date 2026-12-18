import { botTurn, PERSONA_NAME, PERSONAS, type Persona } from './engine/bot.ts';
import './style.css';
import { apply, type Command } from './engine/commands.ts';
import { BASE, COLLECTION, Game, SETUP, familyCounts, setsOf, type Side } from './engine/game.ts';
import { CHILD_KINDS, FAMILIES, FAMILY_ACTION, type Card, type Child } from './engine/types.ts';
import { Net, newRoomCode, type Seat } from './net.ts';
import { childCard, deckBack, monsterCard } from './ui/cards.ts';
import { FAM_GLYPH, FAM_LABEL, MAT_LABEL } from './ui/effects.ts';
import { ACTION_NAME, KIND_ICON, KIND_NAME } from './ui/text.ts';

const app = document.getElementById('app')!;
const newSeed = () => Math.floor(Math.random() * 1_000_000);

// ------------------------------------------------------------------ état de l'écran

let game: Game | null = null;
/** Ma place à la table. */
let seat = 0;
let net: Net | null = null;
let lobby: Seat[] = [];
let status = '';
/** Carte à poser, monstres à activer, cartes sacrifiées (Créer), équipe (Effrayer), cartes à défausser ou à garder. */
let selected = new Set<number>();
/** Monstre choisi pendant Créer, en attente de ses sacrifices. */
let building: number | null = null;
let error = '';
let playerName = localStorage.getItem('monstres.name') ?? '';
/** Partie contre l'automate : son style de jeu (null = pas d'automate). */
let automate: Persona | null = null;
/** Le journal de l'automate : ses tours, du plus récent au plus ancien. */
let automateLog: { round: number; lines: string[] }[] = [];
/** Le journal complet de l'automate est déplié. */
let automateLogOpen = false;
let automateTimer = 0;
/** Délai avant le tour de l'automate, pour voir le plateau changer. */
const AUTOMATE_DELAY = 900;

const myTurn = () => !!game && !game.over && game.current === seat;

/** Tailles des cartes (px). */
const W = { kid: 200, river: 140, mine: 150, hand: 150, zoomMonster: 340, zoomKid: 420 };

// ------------------------------------------------------------------ zones (partie)

/** Une carte cliquable : `act` et `id` partent au clic ; `ring` l'entoure (or : on peut la prendre). */
function slot(inner: string, o: { act?: string; id?: number; data?: string; ring?: 'gold' | 'blue' | 'red' | ''; below?: string } = {}) {
  return `<div class="slot ${o.ring ? `ring-${o.ring}` : ''} ${o.act ? 'clickable' : ''}" ${o.act ? `data-act="${o.act}"` : ''}
    ${o.id === undefined ? '' : `data-id="${o.id}"`} ${o.data ?? ''}>${inner}${o.below ?? ''}</div>`;
}

function kidsLine(kids: Child[]): string {
  if (!kids.length) return '0';
  return CHILD_KINDS.map((k) => `${KIND_ICON[k]}${kids.filter((c) => c.kind === k).length}`).join(' ');
}

/** Le bandeau de l'action en cours : ce qu'il faut faire, et les boutons Valider / Annuler. */
function banner(g: Game): { text: string; buttons: string } {
  const p = g.pending;
  if (g.over) return { text: 'Partie terminée.', buttons: '' };
  const b = banner1(g, p);
  // Fin déclenchée : chacun finit le tour de table (rien si c'est le dernier joueur qui la déclenche).
  return g.endReason ? { ...b, text: `<b>Dernier tour</b> (${g.endReason}) · ${b.text}` } : b;
}

function banner1(g: Game, p: Game['pending']): { text: string; buttons: string } {
  if (!myTurn()) return { text: `${g.me.name} joue…`, buttons: '' };
  const skip = (label = 'Passer') => `<button class="ghost" data-act="skip">${label}</button>`;
  const step = g.currentStep;
  const where = g.boost
    ? `<b>${g.boost.card.name}</b> — `
    : step
      ? `<b>Rangée ${g.step + 1}/${g.steps.length} · ${ACTION_NAME[step.action]}</b> — `
      : '';
  if (!p) return { text: '', buttons: '' };
  switch (p.type) {
    case 'jouer': {
      if (!g.hand.length) return { text: 'Main vide : repos simple.', buttons: `<button class="primary" data-act="pass">Repos simple</button>` };
      const chosen = [...selected].find((id) => g.hand.some((c) => c.id === id));
      const card = chosen === undefined ? undefined : g.hand.find((c) => c.id === chosen);
      return {
        text: card
          ? `Poser <b>${card.name}</b> (${ACTION_NAME[FAMILY_ACTION[card.family]]}) au début ou à la fin de la rivière ?`
          : 'À toi : clique une carte de ta main à poser dans la rivière. Ou <b>repos simple</b> : tous tes monstres redeviennent prêts, et tu pioches 1 carte.',
        buttons: card
          ? `<button class="primary" data-act="place" data-side="gauche">◀ Au début</button><button class="primary" data-act="place" data-side="droite">À la fin ▶</button>`
          : `<button data-act="pass">Repos simple (tout réactiver, pioche 1)</button>`,
      };
    }
    case 'monstres': {
      const fams = [...new Set(g.steps.map((s) => s.family))].map((f) => `${FAM_GLYPH[f]} ${FAM_LABEL[f]}`).join(', ');
      return {
        text: `Tes monstres : clique un monstre prêt en surbrillance pour l’activer (${fams} — chacun une fois par tour ; il sera épuisé), ou termine.`,
        buttons: `<button class="primary" data-act="skip">Terminer</button>`,
      };
    }
    case 'piocher': {
      const parts = [];
      if (p.left) parts.push(`encore ${p.left} carte(s) : clique la pioche ou le cimetière`);
      if (p.needs.length) parts.push(`${p.needs.length} carte(s) visible(s) qui donne(nt) ${p.needs.map((m) => MAT_LABEL[m]).join(', ')} : clique une carte en surbrillance`);
      return { text: `${where}Pioche : ${parts.join(' ; ')}.`, buttons: skip('Arrêter') };
    }
    case 'regard':
      return {
        text: `⚡ Regarde : garde ${p.keep} carte(s) parmi celles-ci (${selected.size}/${p.keep}). Les autres vont au cimetière.`,
        buttons: `<button class="primary" data-act="keep" ${selected.size === p.keep ? '' : 'disabled'}>Garder</button>`,
      };
    case 'reactive': {
      const slots = p.slots.map((f) => (f ? `un ${FAM_GLYPH[f]} ${FAM_LABEL[f]}` : 'n’importe lequel')).join(', ');
      return { text: `${where}Réactive : clique un monstre épuisé en surbrillance (${slots}).`, buttons: skip() };
    }
    case 'defausse':
      return {
        text: `Limite de main (${BASE.handLimit}) : clique ${p.count} carte(s) de ta main à défausser (${selected.size}/${p.count}).`,
        buttons: `<button class="primary" data-act="discard" ${selected.size === p.count ? '' : 'disabled'}>Défausser</button>`,
      };
    case 'envoyer': {
      const fear = g.teamFear([...selected]);
      return {
        text: `${where}clique tes monstres prêts (Frayeur <b>${fear}</b>), puis un enfant en surbrillance. Ils seront épuisés.`,
        buttons: skip(),
      };
    }
    case 'prendre':
      return { text: 'Fin de la rivière : reprends 1 carte de la rivière dans ta main (pas celle que tu viens de poser).', buttons: '' };
    case 'creer': {
      const target = building === null ? undefined : g.hand.find((c) => c.id === building);
      if (!target) {
        const n = g.buildOptions().length;
        return {
          text: `${where}${p.bonus ? '⚡ Bonus : ' : ''}Créer : ${n ? 'clique un monstre en surbrillance dans ta main.' : 'aucun monstre constructible avec ta main.'}`,
          buttons: skip(),
        };
      }
      const pay = g.payWith(target, [...selected]);
      const swap = pay?.swapped.length ? ` (${pay.swapped.length} morceau(x) payé(s) par 2 cartes)` : '';
      return {
        text: `Créer ${target.name} : clique les cartes de ta main à sacrifier — ${pay ? `le compte est bon${swap}` : 'ça ne paie pas exactement le coût'}.${
          target.kids ? ` Tu rends aussi <b>${g.kidsToSpend(target).map((k) => `${k.name.split(', ')[0]} (${k.points} pt)`).join(', ')}</b>.` : ''
        }`,
        buttons: `<button class="primary" data-act="confirm" ${pay ? '' : 'disabled'}>Créer ${target.name}</button><button class="ghost" data-act="unbuild">Autre monstre</button>${skip()}`,
      };
    }
  }
}

function playersZone(g: Game): string {
  if (g.players.length === 1) return '';
  return `<section class="players">${g.players
    .map((p, i) => {
      const ready = p.tableau.filter((m) => !m.exhausted).length;
      return `<div class="player ${i === g.current && !g.over ? 'turn' : ''} ${i === seat ? 'me' : ''}">
        <b>${i === g.current && !g.over ? '▶ ' : ''}${p.name}${i === seat ? ' (toi)' : ''}</b>
        <span>Score ${g.scoreOf(i)}</span><span>🧒 ${kidsLine(p.children)}</span>
        <span>${p.tableau.length} monstres (${ready} prêts)</span><span>${p.hand.length} en main</span>
        <span class="muted">${p.tableau.map((m) => FAM_GLYPH[m.card.family]).join(' ')}</span>
      </div>`;
    })
    .join('')}</section>`;
}

function endDialog(g: Game): string {
  const order = g.players.map((_, i) => i).sort((a, b) => g.scoreOf(b) - g.scoreOf(a));
  const detail = (i: number) => {
    const p = g.players[i];
    return `<table class="breakdown">${p.children
      .map((k) => `<tr><td>${KIND_ICON[k.kind]} ${k.name}</td><td>Frayeur ${k.fear}${k.phobia ? ` · peur des ${FAM_LABEL[k.phobia]}s` : ''}</td><td><b>${k.points}</b></td></tr>`)
      .join('')}<tr><td>Collection</td><td>${familyCounts(g.monstersOf(i)).map((n, f) => `${FAM_GLYPH[FAMILIES[f]]}${n}`).join(' ')} · ${setsOf(g.monstersOf(i))} série(s)</td><td><b>${g.collectionOf(i)}</b></td></tr>
</table>`;
  };
  return `<div class="overlay"><div class="dialog">
    <h2>Fin de partie</h2>
    <p>Fin : ${g.endReason}, en ${g.round} tour(s) de table.</p>
    ${
      g.players.length === 1
        ? `<p class="big">${g.scoreOf(0)} points</p>${detail(0)}`
        : order.map((i, rank) => `<h3>${rank + 1}. ${g.players[i].name} — ${g.scoreOf(i)} pts</h3>${i === seat ? detail(i) : ''}`).join('')
    }
    <button class="primary" data-act="home">Retour à l’accueil</button>
  </div></div>`;
}

const rules = () => `<ul>
  <li>Tu diriges une agence de monstres cousus main. But : <b>effrayer les enfants pas sages</b>.</li>
  <li>Mise en place : <b>${SETUP.hand} cartes</b> en main, aucun monstre. La <b>rivière</b> (${BASE.river} cartes) est une file d’actions commune : chaque carte donne l’action de sa famille — <b>● Pioche</b>, <b>■ Créer</b>, <b>▲ Effrayer</b>, <b>✚ Repos</b>.</li>
  <li>À ton tour, <b>pose une carte</b> de ta main au <b>début</b> ou à la <b>fin</b> de la rivière. Ou <b>repos simple</b> : tous tes monstres redeviennent prêts, et tu pioches 1 carte.</li>
  <li>1. <b>La rangée</b> : fais l’action de base de chaque carte, <b>de gauche à droite</b>. 2. <b>Tes monstres</b> : active, un par un, tes monstres prêts dont la famille a une action dans la rangée ; chacun fait l’action de sa famille avec son effet, puis il est <b>épuisé</b> (une fois par tour). Un monstre épuisé ne s’active plus et n’effraie plus. Un <b>passif ∞</b> ne s’active pas : son effet s’ajoute à chaque fois.</li>
  <li><b>Pioche</b> : ${BASE.drawCards} carte (dessus de la pioche ou du cimetière). ● Charognard : +1 carte, ou 1 carte visible de la rivière (ou du cimetière) qui donne le morceau en pastille.</li>
  <li><b>Créer</b> : un monstre de ta main, payé en sacrifiant d’autres cartes de ta main. <b>2 cartes quelconques</b> valent 1 morceau qui te manque. Un jeton enfant dans le coût : tu rends aussi l’enfant effrayé qui rapporte le moins.</li>
  <li><b>Effrayer</b> : choisis des monstres prêts ; leur Frayeur doit atteindre celle de l’enfant, avec un monstre de la famille dont il a peur. Ils sont épuisés. Une <b>▲ Goule</b> activée lance une autre attaque avec son bonus, mais ne part pas (elle est épuisée).</li>
  <li><b>Repos</b> : réactive 1 monstre ; un <b>✚ Dormeur</b> en réactive un autre, ou fait piocher.</li>
  <li><b>⚡ Bonus immédiat</b> de certains enfants, quand tu les effraies : tout de suite, avant la suite.</li>
  <li>Fin de la rivière : elle a 4 cartes ; <b>reprends-en 1</b> dans ta main (pas celle que tu viens de poser). S’il en manque, on décale vers la gauche et on complète par la droite. Puis redescends à ${BASE.handLimit} cartes en main.</li>
  <li><b>Collection</b> de monstres créés : dans une famille, le ${COLLECTION.sameFrom}e et les suivants +${COLLECTION.same} ; chaque série ● ▲ ■ ✚ +${COLLECTION.set}.</li>
  <li>Fin : <b>${SETUP.sameKindToEnd} enfants d’une sorte</b> ou <b>un de chaque sorte</b> (${CHILD_KINDS.map((k) => `${KIND_ICON[k]} ${KIND_NAME[k]}`).join(', ')}), ou plus d’enfants. On finit alors le tour de table.</li>
  <li>Score = enfants + collection de monstres.</li>
</ul>
<p class="muted">Icônes des morceaux : game-icons.net (CC BY 3.0) — Delapouite, Lorc.</p>`;

function renderGame(g: Game) {
  const p = myTurn() ? g.pending : null;
  const mine = g.players[seat];
  const drawing = p?.type === 'piocher' ? p : null;
  const creating = p?.type === 'creer' ? p : null;
  const options = creating ? new Set(g.buildOptions().map((o) => o.card.id)) : new Set<number>();
  const grave = g.graveyard[g.graveyard.length - 1];
  const step = g.currentStep;

  // ---- enfants
  const kids = g.kidRiver
    .map((k) => {
      const ok = p?.type === 'envoyer' && !g.whyNotSend(k.id, [...selected]);
      return slot(childCard(k, { w: W.kid }), ok ? { act: 'send', id: k.id, ring: 'gold' } : {});
    })
    .join('');

  // ---- pioche, cimetière, rivière (la file d'actions)
  const precise = (c: Card) => !!drawing && c.id !== g.played && drawing.needs.some((m) => c.back.includes(m));
  const deckSlot = g.deck.length
    ? slot(deckBack(g.deck.length, W.river), drawing?.left ? { act: 'draw', data: 'data-from="pioche"', ring: 'gold' } : {})
    : '<div class="empty-slot">vide</div>';
  const graveSlot = grave
    ? slot(monsterCard(grave, { w: W.river }), drawing && (drawing.left || precise(grave)) ? { act: 'draw', data: 'data-from="cimetiere"', ring: 'gold' } : {})
    : '<div class="empty-slot">vide</div>';
  const doneIds = new Set(g.steps.slice(0, g.step).map((s) => s.cardId));
  const rowDone = g.steps.length > 0 && g.step >= g.steps.length;
  const river = g.river
    .map((c) => {
      const card = monsterCard(c, { w: W.river, tired: (rowDone || doneIds.has(c.id)) && p?.type !== 'prendre' });
      const now = step?.cardId === c.id && g.step < g.steps.length;
      const tag = c.id === g.played ? '<div class="under">posée ce tour</div>' : now ? `<div class="under">▶ ${ACTION_NAME[step!.action]}</div>` : '';
      if (precise(c)) return slot(card, { act: 'draw', id: c.id, data: 'data-from="riviere"', ring: 'gold', below: tag });
      if (p?.type === 'prendre' && c.id !== g.played) return slot(card, { act: 'take', id: c.id, ring: 'gold', below: tag });
      return slot(card, { ring: now ? 'blue' : '', below: tag });
    })
    .join('');

  // ---- regard : les cartes regardées
  const looked =
    p?.type === 'regard'
      ? `<div class="looked">${p.cards
          .map((c) => slot(monsterCard(c, { w: W.river }), { act: 'select', id: c.id, ring: selected.has(c.id) ? 'blue' : 'gold' }))
          .join('')}</div>`
      : '';

  // ---- mes monstres
  const activable = new Set(g.activable().map((m) => m.card.id));
  const senders = p?.type === 'envoyer' ? new Set(g.senders().map((m) => m.card.id)) : new Set<number>();
  const monsters = mine.tableau
    .map((m) => {
      const card = monsterCard(m.card, { w: W.mine, tired: m.exhausted });
      const state = `<div class="under">${m.card.effect.passive ? '∞ passif · ' : ''}${m.exhausted ? 'épuisé' : 'prêt'}</div>`;
      if (!myTurn()) return slot(card, { below: state });
      const on = selected.has(m.card.id);
      if (p?.type === 'monstres' && activable.has(m.card.id))
        return slot(card, { act: 'activate', id: m.card.id, ring: 'gold', below: '<div class="under">activer</div>' });
      if (g.boost?.card.id === m.card.id) return slot(card, { ring: 'blue', below: '<div class="under">activé</div>' });
      if (p?.type === 'envoyer' && senders.has(m.card.id))
        return slot(card, { act: 'select', id: m.card.id, ring: on ? 'blue' : 'gold', below: `<div class="under">${on ? '✔ dans l’équipe' : 'ajouter à l’équipe'}</div>` });
      if (p?.type === 'reactive' && g.canReactivate(m.card.id)) return slot(card, { act: 'reactivate', id: m.card.id, ring: 'gold', below: state });
      return slot(card, { below: state });
    })
    .join('');

  // ---- main
  const hand = mine.hand
    .map((c) => {
      const card = monsterCard(c, { w: W.hand });
      if (!myTurn()) return slot(card);
      if (p?.type === 'jouer') return slot(card, { act: 'pick', id: c.id, ring: selected.has(c.id) ? 'blue' : '' });
      if (p?.type === 'defausse') return slot(card, { act: 'select', id: c.id, ring: selected.has(c.id) ? 'red' : '' });
      if (creating) {
        if (building === null) return slot(card, options.has(c.id) ? { act: 'build', id: c.id, ring: 'gold' } : {});
        if (building === c.id) return slot(card, { ring: 'blue', below: '<div class="under">à créer</div>' });
        const on = selected.has(c.id);
        return slot(card, { act: 'select', id: c.id, ring: on ? 'red' : '', below: on ? '<div class="under red">✂ sacrifiée</div>' : '' });
      }
      return slot(card);
    })
    .join('');

  const captured = mine.children
    .map((k) => `<div class="cap kind-${k.kind}"><span class="bar"></span><span><b>${k.name.split(', ')[0]}</b> · ${k.points} pt</span></div>`)
    .join('');

  const b = banner(g);
  const turnInfo = g.players.length > 1 ? `<span class="${myTurn() ? 'yourturn' : ''}">${myTurn() ? 'À toi de jouer !' : `Tour de ${g.me.name}`}</span>` : '';

  app.innerHTML = `
  <header>
    <h1>Monstres <small>${net ? `salle ${net.code}` : automate ? `contre l’automate (${PERSONA_NAME[automate]})` : 'solo'}</small></h1>
    <div class="stats">
      ${turnInfo}
      <span>Tour <b>${g.round}</b></span>
      <span>Score <b>${g.scoreOf(seat)}</b></span>
      <span title="Enfants effrayés par sorte">🧒 ${kidsLine(mine.children)}</span>
      <details class="drop"><summary>Règles</summary><div class="panel">${rules()}</div></details>
      <details class="drop"><summary>Journal</summary><div class="panel log">${g.log.slice(0, 30).map((l) => `<div>${l}</div>`).join('')}</div></details>
      <button class="ghost" data-act="home">Accueil</button>
    </div>
  </header>
  ${error ? `<div class="error">${error}</div>` : ''}
  ${status && net ? `<div class="status">${status}</div>` : ''}
  ${automate ? automateZone() : ''}
  ${playersZone(g)}

  <section class="row-kids">
    <div class="label">Enfants pas sages <small>· en haut à droite : la famille dont il a peur, puis la Frayeur à atteindre</small></div>
    <div class="line">${kids}<div class="pile">${g.kids.length} enfants<br>dans la pile</div></div>
  </section>

  <section class="row-draw">
    <div><div class="label">Cimetière</div>${graveSlot}</div>
    <div><div class="label">Pioche</div>${deckSlot}</div>
    <div class="grow"><div class="label">Rivière <small>· la file d’actions, lue de gauche à droite</small></div><div class="line">${river}</div></div>
  </section>

  <section class="bar">
    <div class="banner">${b.text}</div>
    ${b.buttons}
  </section>
  ${looked}

  <section class="dock">
    <div class="label">Mes monstres <small>· activés quand la rivière donne l’action de leur famille ; grisé = épuisé</small></div>
    <div class="scroll">${monsters || '<p class="muted">Aucun monstre : crée-en avec l’action Créer.</p>'}</div>
    <div class="label">Main <small>· ${mine.hand.length} / ${BASE.handLimit} · chaque carte : une action à poser dans la rivière, un monstre à créer, ou le morceau qu’elle donne si on la sacrifie</small></div>
    <div class="handrow">
      <div class="scroll">${hand || '<p class="muted">Vide.</p>'}</div>
      <div class="captured"><div class="label">Mes enfants effrayés</div>${captured || '<p class="muted">Aucun pour l’instant.</p>'}</div>
    </div>
  </section>

  <div id="zoom" class="zoom"></div>
  ${g.over ? endDialog(g) : ''}`;
}

// Survol : la carte en grand, en haut à droite.
app.addEventListener('mouseover', (ev) => {
  const zoom = document.getElementById('zoom');
  if (!zoom) return;
  const el = (ev.target as HTMLElement).closest<HTMLElement>('[data-zoom]');
  if (!el || zoom.contains(el)) {
    if (!el) zoom.classList.remove('on');
    return;
  }
  const clone = el.cloneNode(true) as HTMLElement;
  clone.style.setProperty('--w', `${el.dataset.zoom === 'c' ? W.zoomKid : W.zoomMonster}px`);
  clone.classList.remove('tired');
  zoom.replaceChildren(clone);
  zoom.classList.add('on');
});
app.addEventListener('mouseleave', () => document.getElementById('zoom')?.classList.remove('on'));

// ------------------------------------------------------------------ accueil

function renderHome() {
  const params = new URLSearchParams(location.search);
  const code = params.get('salle') ?? '';
  const inLobby = net && !game;
  app.innerHTML = `
  <div class="home">
    <h1>Monstres</h1>
    <p class="muted">Prototype · engine-building où tes monstres sont tes ouvriers.</p>
    ${error ? `<div class="error">${error}</div>` : ''}
    ${
      inLobby
        ? `<section class="zone">
            <h2>Salle ${net!.code}</h2>
            <p>Lien à partager : <code>${location.origin}${location.pathname}?salle=${net!.code}</code></p>
            <ul class="lobby">${lobby.map((p, i) => `<li>${i === 0 ? '👑 ' : ''}${p.name}${p.id === net!.selfId ? ' (toi)' : ''}</li>`).join('') || '<li class="muted">…</li>'}</ul>
            <p class="muted">${status}</p>
            ${
              net!.isHost
                ? `<button class="primary" data-act="start" ${lobby.length >= 2 ? '' : 'disabled'}>Lancer la partie (${lobby.length} joueurs)</button>`
                : '<p>En attente du lancement par l’hôte…</p>'
            }
            <button data-act="home">Quitter</button>
          </section>`
        : `<section class="zone">
            <label>Ton nom <input id="name" value="${playerName}" placeholder="Pseudo" maxlength="16" /></label>
            <div class="row">
              <button class="primary" data-act="solo">Partie solo</button>
              <button data-act="host">Créer une salle</button>
            </div>
            <div class="row">
              <select id="persona" aria-label="Style de l’automate">
                <option value="">Automate au hasard</option>
                ${PERSONAS.map((p) => `<option value="${p}">${PERSONA_NAME[p]}</option>`).join('')}
              </select>
              <button data-act="automate">1 contre 1 : contre l’automate</button>
            </div>
            <div class="row">
              <input id="code" value="${code}" placeholder="CODE" maxlength="5" style="text-transform:uppercase" />
              <button data-act="join">Rejoindre</button>
            </div>
            <p class="muted">Multijoueur en pair-à-pair (WebRTC) : pas de serveur, les navigateurs se connectent directement.
              Sur certains réseaux d’entreprise, la connexion peut échouer.</p>
          </section>`
    }
  </div>`;
}

/** Le bandeau de l'automate : son dernier tour, et son journal complet à déplier. */
function automateZone(): string {
  if (!automateLog.length) return '';
  const clean = (l: string) => l.replace(/^\[T\d+\] (Automate · )?/, '').replace(/\btes\b/g, 'ses');
  const turn = (t: { round: number; lines: string[] }) =>
    `<li><b>Tour ${t.round}</b><ul>${t.lines.map((l) => `<li>${clean(l)}</li>`).join('')}</ul></li>`;
  const [last] = automateLog;
  return `<div class="automate-did">
    <div class="automate-last"><span><b>L’automate a joué (tour ${last.round}) :</b> ${last.lines.map(clean).join(' · ')}</span>
      <button class="ghost small" data-act="automate-log">${automateLogOpen ? 'Masquer' : `Journal de l’automate (${automateLog.length} tours)`}</button></div>
    ${automateLogOpen ? `<ol class="automate-log">${automateLog.map(turn).join('')}</ol>` : ''}
  </div>`;
}

function render() {
  if (game) renderGame(game);
  else renderHome();
  scheduleAutomate();
}

/** Si c'est au tour de l'automate, il joue un tour complet après un court délai. */
function scheduleAutomate() {
  if (!automate || !game || game.over || game.current === seat || automateTimer) return;
  automateTimer = window.setTimeout(() => {
    automateTimer = 0;
    if (!automate || !game || game.over || game.current === seat) return;
    const before = game.log.length;
    const round = game.round;
    try {
      botTurn(game, automate);
    } catch (e) {
      error = `L’automate s’est trompé : ${(e as Error).message}`;
    }
    automateLog.unshift({ round, lines: game.log.slice(0, game.log.length - before).reverse() });
    render();
  }, AUTOMATE_DELAY);
}

// ------------------------------------------------------------------ réseau

function readName(): string | null {
  const input = document.getElementById('name') as HTMLInputElement | null;
  const name = (input?.value ?? playerName).trim();
  if (!name) {
    error = 'Choisis un nom.';
    return null;
  }
  playerName = name;
  localStorage.setItem('monstres.name', name);
  return name;
}

function openRoom(code: string, isHost: boolean) {
  const name = readName();
  if (!name) return;
  net?.leave();
  lobby = [];
  status = 'Connexion…';
  net = new Net(code, name, isHost, {
    onLobby(players) {
      lobby = players;
      render();
    },
    onStart(seed, players, log) {
      game = new Game(
        seed,
        players.map((p) => p.name),
      );
      seat = Math.max(
        0,
        players.findIndex((p) => p.id === net!.selfId),
      );
      for (const cmd of log) apply(game, cmd);
      selected = new Set();
      render();
    },
    onCommand(_n, cmd) {
      if (!game) return;
      try {
        apply(game, cmd);
      } catch (e) {
        error = `Désynchronisation : ${(e as Error).message}`;
      }
      render();
    },
    onStatus(text) {
      status = text;
      render();
    },
  });
  history.replaceState(null, '', `?salle=${code}`);
}

function goHome() {
  clearTimeout(automateTimer);
  automateTimer = 0;
  automate = null;
  automateLog = [];
  automateLogOpen = false;
  net?.leave();
  net = null;
  game = null;
  lobby = [];
  status = '';
  history.replaceState(null, '', location.pathname);
}

/** Joue une commande chez soi, puis la diffuse aux autres. */
function dispatch(cmd: Command) {
  if (!game) return;
  apply(game, cmd);
  net?.command(cmd);
}

// ------------------------------------------------------------------ clics

app.addEventListener('click', (ev) => {
  const el = (ev.target as HTMLElement).closest<HTMLElement>('[data-act]');
  if (!el) return;
  const id = el.dataset.id === undefined ? undefined : Number(el.dataset.id);
  error = '';
  try {
    switch (el.dataset.act) {
      case 'solo':
        if (!readName()) break;
        game = new Game(newSeed(), [playerName]);
        seat = 0;
        break;
      case 'automate': {
        if (!readName()) break;
        const chosen = (document.getElementById('persona') as HTMLSelectElement).value as Persona | '';
        automate = chosen || PERSONAS[Math.floor(Math.random() * PERSONAS.length)];
        automateLog = [];
        automateLogOpen = false;
        game = new Game(newSeed(), [playerName, 'Automate']);
        seat = 0;
        break;
      }
      case 'host':
        openRoom(newRoomCode(), true);
        break;
      case 'join': {
        const code = (document.getElementById('code') as HTMLInputElement).value.trim().toUpperCase();
        if (code.length !== 5) error = 'Le code fait 5 lettres.';
        else openRoom(code, false);
        break;
      }
      case 'start':
        net?.start();
        break;
      case 'home':
        goHome();
        break;
      case 'automate-log':
        automateLogOpen = !automateLogOpen;
        break;
      case 'pick':
        selected = selected.has(id!) ? new Set() : new Set([id!]);
        break;
      case 'place':
        dispatch({ t: 'play', id: [...selected][0], side: el.dataset.side as Side });
        selected = new Set();
        break;
      case 'pass':
        dispatch({ t: 'pass' });
        selected = new Set();
        break;
      case 'activate':
        dispatch({ t: 'activate', id: id! });
        selected = new Set();
        break;
      case 'take':
        dispatch({ t: 'take', id: id! });
        break;
      case 'unbuild':
        building = null;
        selected = new Set();
        break;
      case 'select':
        if (selected.has(id!)) selected.delete(id!);
        else selected.add(id!);
        break;
      case 'draw':
        dispatch({ t: 'draw', from: el.dataset.from as 'pioche' | 'riviere' | 'cimetiere', id });
        break;
      case 'send':
        dispatch({ t: 'send', child: id!, ids: [...selected] });
        selected = new Set();
        break;
      case 'keep':
        dispatch({ t: 'keep', ids: [...selected] });
        selected = new Set();
        break;
      case 'reactivate':
        dispatch({ t: 'reactivate', id: id! });
        break;
      case 'discard':
        dispatch({ t: 'discard', ids: [...selected] });
        selected = new Set();
        break;
      case 'build': {
        building = id!;
        // Proposition par défaut : le paiement le plus simple ; le joueur peut la changer.
        const opt = game!.buildOptions().find((o) => o.card.id === id);
        selected = new Set(opt?.payment.used.map((c) => c.id) ?? []);
        break;
      }
      case 'confirm':
        dispatch({ t: 'build', id: building!, pay: [...selected] });
        building = null;
        selected = new Set();
        break;
      case 'skip':
        building = null;
        selected = new Set();
        dispatch({ t: 'skip' });
        break;
    }
  } catch (e) {
    error = (e as Error).message;
  }
  render();
});

render();
