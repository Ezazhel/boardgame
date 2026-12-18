import { botTurn, PERSONA_NAME, PERSONAS, type Persona } from './engine/bot.ts';
import './style.css';
import { apply, type Command } from './engine/commands.ts';
import { BASE, COLLECTION, Game, SETUP, familyCounts, setsOf } from './engine/game.ts';
import { CHILD_KINDS, FAMILIES, type Card, type Child } from './engine/types.ts';
import { Net, newRoomCode, type Seat } from './net.ts';
import { childCard, deckBack, monsterCard } from './ui/cards.ts';
import { FAM_GLYPH, FAM_LABEL } from './ui/effects.ts';
import { FAMILY_ACTION_NAME, KIND_ICON, KIND_NAME, effectText } from './ui/text.ts';

const app = document.getElementById('app')!;
const newSeed = () => Math.floor(Math.random() * 1_000_000);

// ------------------------------------------------------------------ état de l'écran

let game: Game | null = null;
/** Ma place à la table. */
let seat = 0;
let net: Net | null = null;
let lobby: Seat[] = [];
let status = '';
/** Cartes sacrifiées (Créer), monstres de l'équipe (Envoyer), cartes à défausser (Repos) ou à garder (Regarde). */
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
const W = { kid: 236, river: 140, mine: 150, hand: 150, zoomMonster: 340, zoomKid: 460 };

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
  const cancel = '<button class="ghost" data-act="cancel">Annuler</button>';
  if (!p) return { text: 'À toi : active un monstre prêt, envoie une mission ou repose-toi.', buttons: '' };
  switch (p.type) {
    case 'piocher':
      if (p.left === 0 && p.need)
        return { text: `Encore 1 carte visible qui donne ce morceau : clique une carte en surbrillance.`, buttons: '' };
      return {
        text: `${p.rest ? 'Repos — ' : ''}Pioche : encore ${p.left} carte(s). Clique la pioche, le cimetière ou une carte de la rivière.`,
        buttons: '',
      };
    case 'regard':
      return {
        text: `Regarde : garde ${p.keep} carte(s) parmi celles-ci (${selected.size}/${p.keep}). Les autres vont au cimetière.`,
        buttons: `<button class="primary" data-act="keep" ${selected.size === p.keep ? '' : 'disabled'}>Garder</button>`,
      };
    case 'reactive':
      return { text: '⚡ Bonus : clique un monstre grisé pour le réactiver.', buttons: '' };
    case 'defausse':
      return {
        text: `Limite de main (${BASE.handLimit}) : clique ${p.count} carte(s) de ta main à défausser (${selected.size}/${p.count}).`,
        buttons: `<button class="primary" data-act="discard" ${selected.size === p.count ? '' : 'disabled'}>Défausser</button>`,
      };
    case 'envoyer': {
      const fear = g.teamFear([...selected], p.monsterId);
      const goule = p.monsterId === undefined ? undefined : g.monster(p.monsterId)!.card;
      const bonus = goule ? ` (dont ${goule.name} : ${effectText(goule.effect).replace('Mission : ', '')})` : '';
      return {
        text: `Mission : clique tes monstres prêts (Frayeur <b>${fear}</b>${bonus}), puis un enfant en surbrillance. L’équipe restera sous lui.`,
        buttons: cancel,
      };
    }
    case 'creer': {
      const target = building === null ? undefined : g.hand.find((c) => c.id === building);
      const skip = p.bonus ? '<button class="ghost" data-act="cancel">Passer</button>' : cancel;
      if (!target) {
        const n = g.buildOptions(p.monsterId).length;
        return {
          text: `${p.bonus ? '⚡ Bonus : ' : ''}Créer : ${n ? 'clique un monstre en surbrillance dans ta main.' : 'aucun monstre constructible avec ta main.'}`,
          buttons: skip,
        };
      }
      const pay = g.payWith(target, [...selected], p.monsterId);
      const swap = pay?.swapped.length ? ` (${pay.swapped.length} morceau(x) payé(s) par 2 cartes)` : '';
      return {
        text: `Créer ${target.name} : clique les cartes de ta main à sacrifier — ${pay ? `le compte est bon${swap}` : 'ça ne paie pas exactement le coût'}.${
          target.kids ? ` Tu rends aussi <b>${g.kidsToSpend(target).map((k) => `${k.name.split(', ')[0]} (${k.points} pt)`).join(', ')}</b> : son équipe part en retraite.` : ''
        }`,
        buttons: `<button class="primary" data-act="confirm" ${pay ? '' : 'disabled'}>Créer ${target.name}</button>${skip}`,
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
        <span>Score ${g.scoreOf(i)}</span><span>🏆 ${p.trophies}</span><span>🧒 ${kidsLine(p.children)}</span>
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
      <tr><td>Monstres</td><td>${g.monstersOf(i).length} créé(s)</td><td><b>${g.monsterScoreOf(i)}</b></td></tr>
      <tr><td>🏆 Trophées</td><td></td><td><b>${p.trophies}</b></td></tr></table>`;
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
  <li>Tu commences avec deux monstres : un <b>● Charognard</b> (Pioche 2) et un <b>■ Golem</b> (Créer). Chaque monstre créé te donne une action de plus.</li>
  <li>À ton tour, fais <b>une</b> action : <b>active un monstre prêt</b> (il fait l’action de sa famille, puis sa carte est grisée jusqu’au repos), <b>envoie une mission</b> ou <b>repose-toi</b>.</li>
  <li><b>Main unique</b> (${BASE.handLimit} au plus après le repos) : chaque carte est un monstre à créer, ou le morceau ✂ qu’elle donne si tu la sacrifies. Le coût est la colonne de gauche, toujours dans l’ordre C · T · M · P · ?</li>
  <li><b>Pioche N</b> : N cartes, chacune du dessus de la pioche, de la rivière ou du dessus du cimetière. <b>Regarde N, garde K</b> : depuis la pioche, le reste au cimetière. Un jeton de morceau dans un effet = une carte visible qui donne ce morceau.</li>
  <li><b>Créer</b> : un monstre de ta main (jamais de la rivière : il faut d’abord le piocher), payé en sacrifiant d’autres cartes de ta main. <b>2 cartes quelconques</b> valent 1 morceau qui te manque. Un jeton enfant dans le coût : tu rends aussi l’enfant effrayé qui rapporte le moins (il quitte la partie, son équipe part en retraite et compte toujours).</li>
  <li><b>Envoyer</b> : choisis des monstres prêts ; leur Frayeur doit atteindre celle de l’enfant, avec un monstre de la famille dont il a peur. L’équipe <b>reste sous l’enfant</b> (perdue, mais ses points comptent). Une <b>▲ Goule</b> s’active d’abord : son bonus s’ajoute, puis l’équipe part sans elle. Les monstres de départ ne partent pas.</li>
  <li><b>⚡ Bonus immédiat</b> de certains enfants, quand tu les effraies : une 2e action dans le tour.</li>
  <li><b>Se reposer</b> : tes monstres redeviennent prêts, prends ${BASE.reposCards} carte, puis redescends à ${BASE.handLimit}. Un <b>✚ Dormeur</b> donne plus.</li>
  <li><b>Collection</b> de monstres (créés ou sous les enfants) : dans une famille, le ${COLLECTION.sameFrom}e et les suivants +${COLLECTION.same} ; chaque série ● ▲ ■ ✚ +${COLLECTION.set}.</li>
  <li>Fin : <b>${SETUP.sameKindToEnd} enfants d’une sorte</b> ou <b>un de chaque sorte</b> (${CHILD_KINDS.map((k) => `${KIND_ICON[k]} ${KIND_NAME[k]}`).join(', ')}), plus d’enfants, ou réserve de 🏆 vide. En multi, on finit le tour de table.</li>
  <li>Score = enfants + points des monstres + collection + 🏆.</li>
</ul>
<p class="muted">Icônes des morceaux : game-icons.net (CC BY 3.0) — Delapouite, Lorc.</p>`;

function renderGame(g: Game) {
  const p = myTurn() ? g.pending : null;
  const mine = g.players[seat];
  const drawing = p?.type === 'piocher';
  const special = drawing && p.left === 0 && p.need ? p.need : null;
  const creating = p?.type === 'creer' ? p : null;
  const options = creating ? new Set(g.buildOptions(creating.monsterId).map((o) => o.card.id)) : new Set<number>();
  const grave = g.graveyard[g.graveyard.length - 1];

  // ---- enfants
  const kids = g.kidRiver
    .map((k) => {
      const ok = p?.type === 'envoyer' && !g.whyNotSend(k.id, [...selected]);
      return slot(childCard(k, { w: W.kid }), ok ? { act: 'send', id: k.id, ring: 'gold' } : {});
    })
    .join('');

  // ---- pioche, cimetière, rivière
  const canTake = (c: Card) => drawing && (!special || c.back.includes(special));
  const deckSlot = g.deck.length
    ? slot(deckBack(g.deck.length, W.river), drawing && !special ? { act: 'draw', data: 'data-from="pioche"', ring: 'gold' } : {})
    : '<div class="empty-slot">vide</div>';
  const graveSlot = grave
    ? slot(monsterCard(grave, { w: W.river }), canTake(grave) ? { act: 'draw', data: 'data-from="cimetiere"', ring: 'gold' } : {})
    : '<div class="empty-slot">vide</div>';
  const river = g.river
    .map((c) => {
      if (canTake(c)) return slot(monsterCard(c, { w: W.river }), { act: 'draw', id: c.id, data: 'data-from="riviere"', ring: 'gold' });
      return slot(monsterCard(c, { w: W.river }));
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
  const monsters = mine.tableau
    .map((m) => {
      const card = monsterCard(m.card, { w: W.mine, tired: m.exhausted });
      if (!myTurn()) return slot(card);
      if (p?.type === 'envoyer') {
        if (m.card.id === p.monsterId) return slot(card, { below: '<div class="under">bonus de mission</div>' });
        if (m.exhausted || m.card.starter) return slot(card);
        const on = selected.has(m.card.id);
        return slot(card, { act: 'select', id: m.card.id, ring: on ? 'blue' : 'gold', below: `<div class="under">${on ? '✔ dans l’équipe' : 'ajouter à l’équipe'}</div>` });
      }
      if (p?.type === 'reactive') return slot(card, m.exhausted ? { act: 'reactivate', id: m.card.id, ring: 'gold' } : {});
      const action = g.actionOf(m);
      const ok = !p && g.canPlay(action, m.card.id);
      const btn = `<button class="act fam-${m.card.family}" data-act="action" data-action="${action}" data-monster="${m.card.id}" ${ok ? '' : 'disabled'}
        title="${g.whyNot(action, m.card.id) ?? effectText(m.card.effect)}">${m.exhausted ? 'Utilisé' : `Activer : ${FAMILY_ACTION_NAME[m.card.family]}`}</button>`;
      return slot(card, { below: btn });
    })
    .join('');

  // ---- main
  const hand = mine.hand
    .map((c) => {
      const card = monsterCard(c, { w: W.hand });
      if (!myTurn()) return slot(card);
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
    .map(
      (k) => `<div class="cap kind-${k.kind}"><span class="bar"></span><span><b>${k.name.split(', ')[0]}</b> · ${k.points} pt<br>
      <span class="muted">dessous : ${k.team.map((c) => c.name).join(', ') || '—'}</span></span></div>`,
    )
    .join('');

  const b = banner(g);
  const free = myTurn() && !p;
  const turnInfo = g.players.length > 1 ? `<span class="${myTurn() ? 'yourturn' : ''}">${myTurn() ? 'À toi de jouer !' : `Tour de ${g.me.name}`}</span>` : '';

  app.innerHTML = `
  <header>
    <h1>Monstres <small>${net ? `salle ${net.code}` : automate ? `contre l’automate (${PERSONA_NAME[automate]})` : 'solo'}</small></h1>
    <div class="stats">
      ${turnInfo}
      <span>Tour <b>${g.round}</b></span>
      <span>Score <b>${g.scoreOf(seat)}</b></span>
      <span title="Enfants effrayés par sorte">🧒 ${kidsLine(mine.children)}</span>
      <span title="Tes trophées / réserve">🏆 ${mine.trophies} · réserve ${g.trophyPool}</span>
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
    <div><div class="label">Pioche</div>${deckSlot}</div>
    <div><div class="label">Cimetière</div>${graveSlot}</div>
    <div class="grow"><div class="label">Rivière</div><div class="line">${river}</div></div>
  </section>

  <section class="bar">
    <button data-act="action" data-action="envoyer" ${free && g.canPlay('envoyer') ? '' : 'disabled'} title="${free ? (g.whyNot('envoyer') ?? '') : ''}">Envoyer en mission</button>
    <button data-act="action" data-action="repos" ${free && g.canPlay('repos') ? '' : 'disabled'}>Se reposer</button>
    <div class="banner">${b.text}</div>
    ${b.buttons}
  </section>
  ${looked}

  <section class="dock">
    <div class="label">Mes monstres — mes actions <small>· une carte grisée a déjà servi</small></div>
    <div class="scroll">${monsters}</div>
    <div class="label">Main <small>· ${mine.hand.length} / ${BASE.handLimit} · chaque carte est un monstre à créer, ou le morceau qu’elle donne si on la sacrifie</small></div>
    <div class="handrow">
      <div class="scroll">${hand || '<p class="muted">Vide — pioche !</p>'}</div>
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
      case 'action': {
        const monster = el.dataset.monster === undefined ? undefined : Number(el.dataset.monster);
        const action = el.dataset.action as 'piocher' | 'envoyer' | 'creer' | 'repos';
        dispatch({ t: 'play', action, monster });
        selected = new Set();
        break;
      }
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
        const p = game!.pending;
        const opt = p?.type === 'creer' ? game!.buildOptions(p.monsterId).find((o) => o.card.id === id) : undefined;
        selected = new Set(opt?.payment.used.map((c) => c.id) ?? []);
        break;
      }
      case 'confirm':
        dispatch({ t: 'build', id: building!, pay: [...selected] });
        building = null;
        selected = new Set();
        break;
      case 'cancel':
        building = null;
        selected = new Set();
        dispatch({ t: 'cancel' });
        break;
    }
  } catch (e) {
    error = (e as Error).message;
  }
  render();
});

render();
