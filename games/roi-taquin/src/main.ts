import './style.css';
import { botCommand } from './engine/bot.ts';
import { card, type Family } from './engine/cards.ts';
import { apply, type Command } from './engine/commands.ts';
import { FAMILY_NAME, Game, KING, PUSH_FROM, isAdjacent, type Score } from './engine/game.ts';
import { Net, newRoomCode, type Seat } from './net.ts';

const app = document.getElementById('app')!;
const newSeed = () => Math.floor(Math.random() * 1_000_000);

// ------------------------------------------------------------------ état de l'écran

let game: Game | null = null;
/** Ma place à la table. */
let seat = 0;
let net: Net | null = null;
let lobby: Seat[] = [];
let status = '';
let error = '';
let playerName = localStorage.getItem('roi-taquin.name') ?? localStorage.getItem('monstres.name') ?? '';
/** Places tenues par des automates (partie locale). */
let bots = new Set<number>();
let botCount = Number(localStorage.getItem('roi-taquin.bots') ?? 2);
let botTimer = 0;
const BOT_DELAY = 750;
/** Carte de la rivière choisie, en attente de sa case. */
let picked: number | null = null;
/** Première carte choisie pour un Échange. */
let swapFirst: number | null = null;
let rulesOpen = false;

const myTurn = () => !!game && !game.over && game.current === seat;

const ICON: Record<Family, string> = { couronne: '👑', ble: '🌾', bouclier: '🛡️', taverne: '🍺' };
const TURNS = 6;

// ------------------------------------------------------------------ cartes

function cardFace(id: number): string {
  return `<img src="cards/c${id}.png" alt="${FAMILY_NAME[card(id).family]}" draggable="false" />`;
}

/** Une case d'un plateau. */
function cell(g: Game, p: number, pos: number, big: boolean, score: Score): string {
  const pl = g.players[p];
  const id = pl.grid[pos];
  const touched = g.touched.some((t) => t.p === p && t.pos === pos);
  let act = '';
  let ring = '';
  if (big && p === seat && myTurn()) {
    const pend = g.pending;
    const hidden = id !== KING && !pl.up[pos];
    if ((pend.type === 'setup' && hidden) || (pend.type === 'flip' && hidden)) [act, ring] = ['reveal', 'gold'];
    else if (pend.type === 'place' && g.placeTargets().includes(pos)) [act, ring] = picked === null ? ['', 'blue'] : ['target', 'gold'];
    else if (pend.type === 'move' && g.moveTargets().includes(pos)) [act, ring] = ['move', 'gold'];
    else if (pend.type === 'swap' && id !== KING) {
      if (swapFirst === null) [act, ring] = ['swap', 'blue'];
      else if (swapFirst === pos) [act, ring] = ['swap', 'picked'];
      else if (isAdjacent(swapFirst, pos)) [act, ring] = ['swap', 'gold'];
    }
  }
  const inner =
    id === KING
      ? `<img src="cards/roi.jpg" alt="Roi" draggable="false" />`
      : pl.up[pos]
        ? `${cardFace(id)}<span class="pts ${score.cells[pos] ? '' : 'zero'}">${score.cells[pos]}</span>`
        : '<div class="back"><span>♛</span></div>';
  return `<div class="cell ${id === KING ? 'king' : ''} ${touched ? 'touched' : ''} ${ring ? `ring-${ring}` : ''} ${act ? 'clickable' : ''}"
    ${act ? `data-act="${act}" data-pos="${pos}"` : ''}>${inner}</div>`;
}

function board(g: Game, p: number, big: boolean): string {
  const score = g.score(p);
  return `<div class="board ${big ? 'big' : 'small'}">${score.cells.map((_, pos) => cell(g, p, pos, big, score)).join('')}</div>`;
}

function scoreLine(s: Score): string {
  return (['couronne', 'ble', 'bouclier', 'taverne'] as Family[])
    .map((f) => `<span title="${FAMILY_NAME[f]}">${ICON[f]} ${s[f]}</span>`)
    .join('');
}

// ------------------------------------------------------------------ zones

function banner(g: Game): { text: string; buttons: string } {
  const p = g.pending;
  if (g.over) return { text: 'Partie terminée.', buttons: '' };
  if (!myTurn()) {
    const what = p.type === 'setup' ? 'retourne ses cartes de départ' : 'joue';
    return { text: `${g.me.name} ${what}…`, buttons: '' };
  }
  const hidden = g.hiddenOf().length;
  switch (p.type) {
    case 'setup':
      return { text: `Mise en place : retourne <b>${p.left}</b> carte${p.left > 1 ? 's' : ''} de ton plateau.`, buttons: '' };
    case 'place':
      return picked === null
        ? { text: 'À toi : choisis une carte dans la <b>rivière</b>, puis une case à côté de ton Roi. Remplacer une carte visible t’en fait retourner une cachée.', buttons: '' }
        : {
            text: `Pose ${ICON[card(picked).family]} <b>${FAMILY_NAME[card(picked).family]}</b> : clique une case à côté de ton Roi.`,
            buttons: '<button class="ghost" data-act="unpick">Changer de carte</button>',
          };
    case 'flip':
      return { text: 'La carte remplacée était visible : <b>retourne une de tes cartes cachées</b>.', buttons: '' };
    case 'move':
      return {
        text: `🥾 <b>Botte</b> : déplace ton Roi d’une case. ${
          hidden >= PUSH_FROM
            ? `Il te reste ${hidden} cartes cachées : <b>les Rois des autres suivront</b> sur la même case.`
            : `Il te reste ${hidden} carte cachée : les autres Rois ne bougent pas.`
        }`,
        buttons: '',
      };
    case 'swap':
      return {
        text:
          swapFirst === null
            ? '🔄 <b>Échange</b> : clique deux cartes adjacentes de ton plateau (pas le Roi).'
            : '🔄 <b>Échange</b> : clique une carte adjacente à la première.',
        buttons: swapFirst === null ? '' : '<button class="ghost" data-act="unswap">Annuler</button>',
      };
  }
}

function riverZone(g: Game): string {
  const choosing = myTurn() && g.pending.type === 'place';
  return `<section class="river">
    <div class="label">Rivière</div>
    <div class="river-cards">${g.river
      .map((id) => {
        const ring = picked === id ? 'picked' : choosing ? 'gold' : '';
        return `<div class="cell ${ring ? `ring-${ring}` : ''} ${choosing ? 'clickable' : ''}" ${choosing ? `data-act="pick" data-id="${id}"` : ''}>${cardFace(id)}</div>`;
      })
      .join('')}</div>
  </section>`;
}

function opponents(g: Game): string {
  const others = g.players.map((_, i) => i).filter((i) => i !== seat);
  if (!others.length) return '';
  return `<section class="opponents">${others
    .map((i) => {
      const s = g.score(i);
      const turn = i === g.current && !g.over;
      return `<div class="opponent ${turn ? 'turn' : ''}">
        <div class="who"><b>${turn ? '▶ ' : ''}${g.players[i].name}${i === g.first ? ' ⭐' : ''}</b><span class="total">${s.total} pt</span></div>
        ${board(g, i, false)}
        <div class="scoreline">${scoreLine(s)}</div>
      </div>`;
    })
    .join('')}</section>`;
}

function mine(g: Game): string {
  const s = g.score(seat);
  const turn = seat === g.current && !g.over;
  return `<section class="mine ${turn ? 'turn' : ''}">
    <div class="who"><b>${turn ? '▶ ' : ''}${g.players[seat].name} (toi)${seat === g.first ? ' ⭐' : ''}</b>
      <span class="total">${s.total} pt</span><span class="muted">${g.hiddenOf(seat).length} cachée(s)</span></div>
    ${board(g, seat, true)}
    <div class="scoreline">${scoreLine(s)}</div>
  </section>`;
}

function logZone(g: Game): string {
  return `<aside class="log"><div class="label">Journal</div>${g.log
    .slice(-14)
    .reverse()
    .map((l) => `<div>${l}</div>`)
    .join('')}</aside>`;
}

const RULES = `
<ul>
  <li>Chaque joueur a 8 cartes autour de son <b>Roi</b>, en grille 3×3. La carte du milieu de chacun forme la <b>rivière</b>.</li>
  <li>À ton tour : prends une carte de la rivière et <b>remplace une carte à côté de ton Roi</b> (pas en diagonale). La carte remplacée va dans la rivière, face visible.
    Si elle était visible, retourne une de tes cartes cachées.</li>
  <li>Puis l’effet de la carte posée s’applique (obligatoire) :
    <br>🥾 <b>Botte</b> (Boucliers, Tavernes) : ton Roi va sur une case adjacente.
    <br>🔄 <b>Échange</b> (Blés, Couronnes) : deux cartes adjacentes de ton plateau échangent leur place (pas le Roi).</li>
  <li><b>Le Roi Taquin</b> : si ton Roi a bougé et qu’il te reste au moins 2 cartes cachées, les Rois des autres vont sur la même case.</li>
  <li>La partie s’arrête quand tout est révélé (6 tours chacun).</li>
</ul>
<div class="label">Score</div>
<ul>
  <li>👑 <b>Couronne</b> : 2 pt, 4 pt si elle touche le Roi.</li>
  <li>🌾 <b>Blé</b> : chaque ligne et chaque colonne rapporte 1, 4 ou 9 pt pour 1, 2 ou 3 Blés.</li>
  <li>🛡️ <b>Bouclier</b> : 3 pt sur une case bleue de son motif, 5 pt sur la case marron.</li>
  <li>🍺 <b>Taverne</b> : 3 pt par client adjacent (la famille dessinée sous la chope).</li>
</ul>
<p class="muted">Le chiffre sur chaque carte : ce qu’elle rapporte en ce moment. Les cartes cachées ne comptent pas encore.
  <a href="regles.pdf" target="_blank">Règles complètes (PDF)</a></p>`;

function endDialog(g: Game): string {
  const scores = g.players.map((_, i) => g.score(i));
  const best = Math.max(...scores.map((s) => s.total));
  const order = scores.map((_, i) => i).sort((a, b) => scores[b].total - scores[a].total);
  const fams: Family[] = ['couronne', 'ble', 'bouclier', 'taverne'];
  return `<div class="overlay"><div class="dialog">
    <h2>Fin de partie</h2>
    <table class="breakdown">
      <tr><th></th>${fams.map((f) => `<th>${ICON[f]} ${FAMILY_NAME[f]}</th>`).join('')}<th>Total</th></tr>
      ${order
        .map(
          (i) => `<tr class="${scores[i].total === best ? 'winner' : ''}"><td>${scores[i].total === best ? '🏆 ' : ''}${g.players[i].name}${i === seat ? ' (toi)' : ''}</td>
            ${fams.map((f) => `<td>${scores[i][f]}</td>`).join('')}<td><b>${scores[i].total}</b></td></tr>`,
        )
        .join('')}
    </table>
    <div class="row">${bots.size ? '<button class="primary" data-act="again">Rejouer</button>' : ''}<button class="ghost" data-act="close-end">Voir les plateaux</button><button class="ghost" data-act="home">Accueil</button></div>
  </div></div>`;
}

let endClosed = false;

function renderGame(g: Game) {
  const b = banner(g);
  const roundText = g.round === 0 ? 'Mise en place' : g.over ? 'Terminé' : `Tour ${g.round}/${TURNS}`;
  app.innerHTML = `
    <header>
      <h1>Le Roi Taquin</h1>
      <div class="stats">
        <span>${roundText}</span>
        ${net ? `<span class="muted">Salle ${net.code}</span>` : ''}
        <button class="ghost" data-act="rules">${rulesOpen ? 'Masquer les règles' : 'Règles'}</button>
        <button class="ghost" data-act="home">Quitter</button>
      </div>
    </header>
    ${rulesOpen ? `<section class="rules">${RULES}</section>` : ''}
    ${error ? `<div class="error">${error}</div>` : ''}
    <div class="banner ${myTurn() ? 'mine-turn' : ''}"><span>${b.text}</span><span class="buttons">${b.buttons}</span></div>
    <div class="table">
      ${mine(g)}
      <div class="middle">${riverZone(g)}${opponents(g)}</div>
      ${logZone(g)}
    </div>
    ${g.over && !endClosed ? endDialog(g) : ''}`;
}

function renderHome() {
  const code = new URLSearchParams(location.search).get('salle') ?? '';
  const inLobby = net && !game;
  app.innerHTML = `
  <div class="home">
    <img class="home-king" src="cards/roi.jpg" alt="" />
    <div>
      <h1>Le Roi Taquin</h1>
      <p class="muted">2 à 4 joueurs · 15 minutes · fais glisser ton Roi, et ceux des autres avec lui.</p>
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
                  ? `<button class="primary" data-act="start" ${lobby.length >= 2 && lobby.length <= 4 ? '' : 'disabled'}>Lancer la partie (${lobby.length} joueurs)</button>
                     ${lobby.length > 4 ? '<p class="muted">4 joueurs au plus.</p>' : ''}`
                  : '<p>En attente du lancement par l’hôte…</p>'
              }
              <button class="ghost" data-act="home">Quitter</button>
            </section>`
          : `<section class="zone">
              <label>Ton nom <input id="name" value="${playerName}" placeholder="Pseudo" maxlength="16" /></label>
              <div class="row">
                <select id="bots" aria-label="Nombre d’automates">
                  ${[1, 2, 3].map((n) => `<option value="${n}" ${n === botCount ? 'selected' : ''}>${n} automate${n > 1 ? 's' : ''}</option>`).join('')}
                </select>
                <button class="primary" data-act="bots">Jouer contre les automates</button>
              </div>
              <div class="row">
                <button data-act="host">Créer une salle</button>
                <input id="code" value="${code}" placeholder="CODE" maxlength="5" style="text-transform:uppercase" />
                <button data-act="join">Rejoindre</button>
              </div>
              <p class="muted">En ligne : pair-à-pair (WebRTC), sans serveur. Sur certains réseaux d’entreprise, la connexion peut échouer.</p>
            </section>`
      }
    </div>
  </div>`;
}

function render() {
  if (game) renderGame(game);
  else renderHome();
  scheduleBot();
}

/** Si un automate a la main, il joue une étape après un court délai. */
function scheduleBot() {
  if (!game || game.over || !bots.has(game.current) || botTimer) return;
  botTimer = window.setTimeout(() => {
    botTimer = 0;
    if (!game || game.over || !bots.has(game.current)) return;
    try {
      apply(game, botCommand(game));
    } catch (e) {
      error = `L’automate s’est trompé : ${(e as Error).message}`;
    }
    render();
  }, BOT_DELAY);
}

// ------------------------------------------------------------------ parties

function readName(): string | null {
  const input = document.getElementById('name') as HTMLInputElement | null;
  const name = (input?.value ?? playerName).trim();
  if (!name) {
    error = 'Choisis un nom.';
    return null;
  }
  playerName = name;
  localStorage.setItem('roi-taquin.name', name);
  return name;
}

function startBots() {
  const n = botCount;
  const names = [playerName, ...Array.from({ length: n }, (_, i) => (n === 1 ? 'Automate' : `Automate ${i + 1}`))];
  game = new Game(newSeed(), names);
  seat = 0;
  bots = new Set(names.map((_, i) => i).filter((i) => i > 0));
  resetUi();
}

function resetUi() {
  picked = null;
  swapFirst = null;
  endClosed = false;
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
      bots = new Set();
      for (const cmd of log) apply(game, cmd);
      resetUi();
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
  clearTimeout(botTimer);
  botTimer = 0;
  bots = new Set();
  net?.leave();
  net = null;
  game = null;
  lobby = [];
  status = '';
  resetUi();
  history.replaceState(null, '', location.pathname);
}

/** Joue une commande chez soi, puis la diffuse aux autres. */
function dispatch(cmd: Command) {
  if (!game) return;
  apply(game, cmd);
  net?.command(cmd);
  picked = null;
  swapFirst = null;
}

// ------------------------------------------------------------------ clics

app.addEventListener('click', (ev) => {
  const el = (ev.target as HTMLElement).closest<HTMLElement>('[data-act]');
  if (!el) return;
  const pos = el.dataset.pos === undefined ? -1 : Number(el.dataset.pos);
  error = '';
  try {
    switch (el.dataset.act) {
      case 'bots':
        if (!readName()) break;
        botCount = Number((document.getElementById('bots') as HTMLSelectElement).value);
        localStorage.setItem('roi-taquin.bots', String(botCount));
        startBots();
        break;
      case 'again':
        startBots();
        break;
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
      case 'rules':
        rulesOpen = !rulesOpen;
        break;
      case 'close-end':
        endClosed = true;
        break;
      case 'reveal':
        dispatch({ t: game!.pending.type === 'setup' ? 'reveal' : 'flip', pos });
        break;
      case 'pick': {
        const id = Number(el.dataset.id);
        picked = picked === id ? null : id;
        break;
      }
      case 'unpick':
        picked = null;
        break;
      case 'target':
        dispatch({ t: 'place', card: picked!, pos });
        break;
      case 'move':
        dispatch({ t: 'move', pos });
        break;
      case 'swap':
        if (swapFirst === null) swapFirst = pos;
        else if (swapFirst === pos) swapFirst = null;
        else dispatch({ t: 'swap', a: swapFirst, b: pos });
        break;
      case 'unswap':
        swapFirst = null;
        break;
    }
  } catch (e) {
    error = (e as Error).message;
  }
  render();
});

render();
