import './style.css';
import { botCommand } from './engine/bot.ts';
import { apply, type Command } from './engine/commands.ts';
import { COLS, Game, LAYOUT, NIGHTS, signed } from './engine/game.ts';
import { EFFECTS, EFFECT_ICON, EFFECT_NAME, EFFECT_TEXT, FAMILIES, FAMILY_ICON, FAMILY_NAME, MOOD_MIN, MOOD_TOP, MOOD_VALUES, TRAIT_NAME, moodValue, client, clientImage, type Family, type Mood } from './engine/tiles.ts';

const app = document.getElementById('app')!;
const newSeed = () => Math.floor(Math.random() * 1_000_000);

// ------------------------------------------------------------------ état de l'écran

let game: Game | null = null;
/** Ma place à la table (les autres sont des automates). */
const seat = 0;
let playerName = localStorage.getItem('hotel.name') ?? localStorage.getItem('roi-taquin.name') ?? '';
let botCount = Number(localStorage.getItem('hotel.bots') ?? 2);
let adjacent = localStorage.getItem('hotel.adjacent') !== '0';
let botTimer = 0;
const BOT_DELAY = 800;
/** Tuile de la main choisie, en attente de sa chambre. */
let picked: number | null = null;
let rulesOpen = false;
let error = '';

const myTurn = () => !!game && !game.over && game.current === seat;

// ------------------------------------------------------------------ morceaux


const famIcon = (f: (typeof FAMILIES)[number], cls = '') => `<img class="fam ${cls}" src="familles/${FAMILY_ICON[f]}.png" alt="${FAMILY_NAME[f]}" title="${FAMILY_NAME[f]}" />`;

/** Une tuile Client, sur la face visible : recto (content) ou verso (mécontent). */
function tileHtml(id: number, mood: Mood = client(id).faces) {
  return `<div class="tile" title="${tileTitle(id, mood)}">
    <img src="${clientImage(id, mood)}" alt="" draggable="false" />
  </div>`;
}

function tileTitle(id: number, mood: Mood) {
  const t = client(id);
  const m = mood > 0 ? 'content' : 'mécontent';
  return `${FAMILY_NAME[t.family]} · sort la nuit ${t.night} · ${m} (${signed(mood)})` + (t.effect ? ` · ${EFFECT_NAME[t.effect]} : ${EFFECT_TEXT[t.effect]}` : '');
}

// ------------------------------------------------------------------ écrans

function render() {
  if (!game) return renderLobby();
  const g = game;
  const pend = g.pending;
  const targets = myTurn() ? g.targets() : [];
  const tonight = g.night;

  // Plan de l'hôtel
  const cells = [...LAYOUT]
    .map((c, pos) => {
      if (c === 'X') return `<div class="cell wall"></div>`;
      if (c === 'D') return `<div class="cell door"><img src="decor/porte.jpg" alt="Entrée" /></div>`;
      const guest = g.rooms[pos];
      const fl = g.flash;
      const cls = ['cell', 'room'];
      let act = '';
      if (myTurn()) {
        if (pend.type === 'place' && picked !== null && g.placeable().includes(pos)) act = 'place';
        else if (pend.type !== 'place' && targets.includes(pos)) act = 'target';
      }
      if (pend.type !== 'place' && pend.from === pos) cls.push('acting');
      if (!guest && g.isBlocked(pos)) cls.push('blocked');
      if (act) cls.push('clickable', act);
      if (fl.placed === pos) cls.push('just-placed');
      if (fl.flipped.includes(pos)) cls.push('just-flipped');
      if (fl.left.includes(pos) && !guest) cls.push('just-left');
      if (guest && client(guest.client).night === tonight) cls.push('leaving');
      return `<div class="${cls.join(' ')}" data-pos="${pos}">${guest ? tileHtml(guest.client, guest.mood) : g.isBlocked(pos) ? `<div class="block-mark" title="Bloquée cette nuit (Bombe)">${EFFECT_ICON.bombe}</div>` : ''}</div>`;
    })
    .join('');

  // Bandeau : ce qu'il faut faire
  let banner = '';
  const cur = g.player;
  if (g.over) banner = 'Partie terminée : le sac est vide.';
  else if (!myTurn()) banner = `${cur.name} réfléchit…`;
  else if (pend.type === 'place')
    banner = g.hotelFull()
      ? 'L’hôtel est complet : choisis un client à refuser.'
      : picked === null
        ? 'À toi : choisis un client dans ta main.'
        : 'Choisis une chambre libre.';
  else if (pend.type === 'rotation') banner = `${EFFECT_ICON.rotation} Rotation : choisis un client voisin à retourner.`;
  else banner = pend.first === null
      ? `${EFFECT_ICON.relations} Relations : choisis une famille dans le cercle.`
      : `${EFFECT_ICON.relations} Relations : avec quelle famille les ${TRAIT_NAME[pend.first]} échangent-ils leur place ?`;

  const hand = g.players[seat].hand
    .map((id, i) => {
      const can = myTurn() && pend.type === 'place';
      return `<button class="hand-tile ${picked === i ? 'picked' : ''}" data-hand="${i}" ${can ? '' : 'disabled'}>${tileHtml(id)}</button>`;
    })
    .join('');

  const scores = g.scores();
  const players = g.players
    .map(
      (p, i) =>
        `<li class="${i === g.current && !g.over ? 'active' : ''}">
          <div class="who">${i === g.first ? '<span class="star" title="Premier joueur">★</span>' : ''}${p.name}<span class="score" title="Score si la partie s’arrêtait maintenant">${signed(scores[i].total)} pt</span></div>
          <div class="infl">${FAMILIES.map((f) => `<span class="${g.leaders(f).includes(i) ? 'lead' : ''}" title="Influence chez les ${FAMILY_NAME[f]}${g.leaders(f).includes(i) ? ' (majoritaire)' : ''}">${famIcon(f, 'tiny')}${p.influence[f]}</span>`).join('')}</div>
        </li>`,
    )
    .join('');

  const nights = Array.from({ length: NIGHTS }, (_, i) => i + 1)
    .map((n) => `<div class="night ${n === tonight ? 'now' : ''}"><span>${n}</span></div>`)
    .join('');

  app.innerHTML = `
    <header>
      <h1>L’Hôtel</h1>
      <div class="stats">
        <span>Manche ${g.round}</span>
        <span title="Clients dans le sac">👜 ${g.bag.length}</span>
        <span title="Somme des humeurs des clients présents">🛎️ ${signed(g.satisfaction())}</span>
        <button class="ghost" data-act="rules">Règles</button>
        <button class="ghost" data-act="quit">Quitter</button>
      </div>
    </header>
    ${rulesOpen ? rulesHtml() : ''}
    ${error ? `<div class="error">${error}</div>` : ''}
    <div class="banner ${myTurn() ? 'mine-turn' : ''}">
      <span>${banner}</span>
      <span class="buttons">
        ${myTurn() && pend.type === 'place' && g.hotelFull() && picked !== null ? '<button class="primary" data-act="refuse">Refuser ce client</button>' : ''}
        ${g.over ? '<button class="primary" data-act="again">Rejouer</button>' : ''}
      </span>
    </div>
    <main class="table">
      <div class="left">
        <section class="hotel-wrap">
          <div class="hotel" style="--cols:${COLS};--room:url(decor/chambre.jpg)">${cells}</div>
        </section>
        <section class="hand-wrap">
          <div class="label">Ta main</div>
          <div class="hand">${hand || '<span class="muted">Plus de clients.</span>'}</div>
        </section>
      </div>
      <aside class="side">
        <div class="panel">
          <div class="label">Nuit</div>
          <div class="nights">${nights}</div>
          <p class="muted small">À la fin de la manche, les clients de la nuit ${tonight} partent (cadre doré).</p>
        </div>
        <div class="panel">
          <div class="label">Qui retourne qui</div>
          ${relationWheel(g)}
        </div>
        <div class="panel">
          <div class="label">Humeur des familles</div>
          ${moodTracks(g)}
        </div>
        <div class="panel">
          <div class="label">Joueurs</div>
          <ul class="players">${players}</ul>
        </div>
        <div class="panel log">
          <div class="label">Journal</div>
          <ol>${g.log.slice(-8).reverse().map((l) => `<li>${l}</li>`).join('')}</ol>
        </div>
      </aside>
    </main>
    ${g.over ? endHtml(g) : ''}
  `;
}

/** Le cercle des relations, comme sur le plateau : chaque famille retourne la suivante. Cliquable pendant l'effet Relations. */
function relationWheel(g: Game) {
  const pend = g.pending;
  const choosing = myTurn() && pend.type === 'relations';
  // haut, gauche, bas, droite (sens des flèches du plateau)
  const spots = ['top', 'left', 'bottom', 'right'];
  return `<div class="wheel ${choosing ? 'choosing' : ''}">
    ${g.circle
      .map((f, i) => {
        const chosen = pend.type === 'relations' && pend.first === f;
        return choosing
          ? `<button class="spot ${spots[i]} ${chosen ? 'chosen' : ''}" data-fam="${f}">${famIcon(f as Family)}</button>`
          : `<div class="spot ${spots[i]}">${famIcon(f as Family)}</div>`;
      })
      .join('')}
    <svg class="arrows" viewBox="0 0 100 100"><defs><marker id="ah" markerUnits="userSpaceOnUse" markerWidth="8" markerHeight="8" refX="4" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="currentColor"/></marker></defs>
      <path d="M38 20 Q24 24 21 36" marker-end="url(#ah)"/><path d="M21 64 Q24 76 38 80" marker-end="url(#ah)"/>
      <path d="M62 80 Q76 76 79 64" marker-end="url(#ah)"/><path d="M79 36 Q76 24 62 20" marker-end="url(#ah)"/></svg>
    <div class="heart">💔</div>
  </div>
  <p class="muted small">${g.circle.map((f) => TRAIT_NAME[f]).join(' → ')} → ${TRAIT_NAME[g.circle[0]]}</p>`;
}

/** Les pistes d'humeur des familles (à la Red Outpost) : cases de MOOD_MIN à MOOD_TOP, chacune avec sa valeur. */
function moodTracks(g: Game) {
  const steps = Array.from({ length: MOOD_TOP - MOOD_MIN + 1 }, (_, i) => i + MOOD_MIN);
  const show = (v: number) => (v < 0 ? `−${-v}` : `${v}`);
  return `<div class="tracks">${FAMILIES.map(
    (f) => `<div class="track" title="${FAMILY_NAME[f]} : case ${signed(g.moods[f])}, vaut ${show(moodValue(g.moods[f]))}">${famIcon(f, 'mini')}
      ${steps.map((st) => `<span class="step ${st < 0 ? 'neg' : st > 0 ? 'pos' : 'zero'} ${g.moods[f] === st ? 'here' : ''}">${show(moodValue(st))}</span>`).join('')}
      <span class="leader" title="Majoritaire(s) en influence">${g.leaders(f).map((i) => initial(g.players[i].name)).join(' ') || '—'}</span>
    </div>`,
  ).join('')}</div>
  <p class="muted small">Un client qui part fait avancer la piste de sa famille d’une case par visage (vers la joie s’il est content, vers la tristesse sinon). ${EFFECT_ICON.musique} fait pareil, tout de suite, pour les clients voisins.</p>`;
}

const initial = (name: string) => name.slice(0, 2);

function endHtml(g: Game) {
  const scores = g.scores();
  const winners = g.winners();
  const order = g.players.map((_, i) => i).sort((a, b) => scores[b].total - scores[a].total);
  const title = winners.length > 1 ? `Égalité : ${winners.map((i) => g.players[i].name).join(' et ')}` : `${g.players[winners[0]].name} l’emporte`;
  return `<div class="overlay"><div class="end">
    <h2>${title}</h2>
    <table class="ranking">
      <tr><th></th>${FAMILIES.map((f) => `<th>${famIcon(f, 'tiny')}</th>`).join('')}<th>Total</th></tr>
      ${order
        .map(
          (i) => `<tr class="${winners.includes(i) ? 'win' : ''}"><td>${g.players[i].name}</td>${FAMILIES.map(
            (f) => `<td title="Influence ${g.players[i].influence[f]}">${g.leaders(f).includes(i) ? signed(scores[i].byFamily[f]) : '<span class="muted">·</span>'}</td>`,
          ).join('')}<td><b>${signed(scores[i].total)}</b></td></tr>`,
        )
        .join('')}
    </table>
    ${moodTracks(g)}
    <button class="primary" data-act="again">Rejouer</button> <button class="ghost" data-act="close-end">Voir l’hôtel</button>
  </div></div>`;
}

function rulesHtml() {
  return `<div class="rules">
    <p><b>Vous êtes les gérants d’un hôtel commun.</b> Chacun a 3 clients en main, tirés du sac.</p>
    <ul>
      <li><b>À ton tour</b> : installe un client de ta main dans une chambre libre, côté content (recto), puis repioche. Les clients sont recto-verso : retourner un client le fait passer de content (recto) à mécontent (verso), et inversement.</li>
      <li><b>Relations</b> : le client posé retourne ses voisins (haut, bas, gauche, droite) de la famille qu’il n’aime pas (la suivante dans le cercle) — content ↔ pas content, avec le même nombre de visages.</li>
      <li><b>Effets</b> (cadre blanc) : ${EFFECTS.map((e) => `${EFFECT_ICON[e]} ${EFFECT_NAME[e]} — ${EFFECT_TEXT[e]}`).join(' ; ')}</li>
      <li><b>Humeur des familles</b> : chaque famille a une piste (cases ${MOOD_VALUES.map((v) => (v < 0 ? `−${-v}` : v)).join(' | ')}, départ à 0). Les clients qui partent la font bouger : une case par visage, vers la joie s’ils sont contents, vers la tristesse sinon. La Musique est le seul effet immédiat : ses voisins comptent comme s’ils partaient, mais restent.</li>
      <li><b>Cercle des relations</b> : tiré au hasard en début de partie.</li>
      <li><b>Influence de famille</b> : chaque client que tu poses te donne 1 influence dans sa famille. En fin de partie, dans chaque famille, le joueur qui a le plus d’influence gagne la valeur de la case où est la piste de la famille (ou la perd si elle est négative). En cas d’égalité, tous les ex aequo la marquent. Le plus haut total gagne.</li>
      <li><b>Fin de manche</b> : quand chacun a joué une fois, les clients dont le numéro est la nuit en cours partent. La nuit avance (1 → 2 → 3 → 1) et le premier joueur change.</li>
      <li><b>Hôtel complet</b> : tu dois refuser un client de ta main (défaussé).</li>
      <li><b>Fin</b> : à la fin de la manche où le sac se vide.</li>
      <li><b>Pose à côté</b> (décochable à l’accueil) : on installe un client à côté d’un client déjà là, ou à côté de la porte. Si aucune chambre libre ne s’y prête, on pose où l’on veut.</li>
    </ul>
  </div>`;
}

function renderLobby() {
  app.innerHTML = `
    <header><h1>L’Hôtel</h1></header>
    <div class="lobby panel">
      <p>Gérez ensemble un hôtel… dont les clients ne se supportent pas.</p>
      <label>Ton nom <input id="name" value="${playerName.replace(/"/g, '&quot;')}" placeholder="Toi" /></label>
      <label>Automates
        <select id="bots">${[1, 2, 3].map((n) => `<option ${n === botCount ? 'selected' : ''}>${n}</option>`).join('')}</select>
      </label>
      <label class="check"><input type="checkbox" id="adjacent" ${adjacent ? 'checked' : ''} /> Poser à côté d’un client ou de la porte (règle de base)</label>
      <button class="primary" data-act="start">Ouvrir l’hôtel</button>
    </div>
    ${rulesHtml()}`;
}

// ------------------------------------------------------------------ actions

function act(cmd: Command) {
  if (!game) return;
  try {
    apply(game, cmd);
    error = '';
  } catch (e) {
    error = (e as Error).message;
  }
  picked = null;
  render();
  schedule();
}

/** Fait jouer les automates, un coup à la fois. */
function schedule() {
  clearTimeout(botTimer);
  if (!game || game.over || game.current === seat) return;
  botTimer = window.setTimeout(() => act(botCommand(game!)), BOT_DELAY);
}

function start() {
  const names = [playerName.trim() || 'Toi', ...['Agathe', 'Basile', 'Céleste'].slice(0, botCount)];
  game = new Game(newSeed(), names, { poseAdjacente: adjacent });
  if (import.meta.env.DEV) Object.assign(window, { game });
  picked = null;
  render();
  schedule();
}

app.addEventListener('click', (e) => {
  const el = (e.target as HTMLElement).closest<HTMLElement>('[data-act],[data-hand],[data-pos],[data-fam]');
  if (!el) return;
  if (el.dataset.act) {
    switch (el.dataset.act) {
      case 'start':
        playerName = (document.getElementById('name') as HTMLInputElement).value;
        botCount = Number((document.getElementById('bots') as HTMLSelectElement).value);
        localStorage.setItem('hotel.name', playerName);
        localStorage.setItem('hotel.bots', String(botCount));
        adjacent = (document.getElementById('adjacent') as HTMLInputElement).checked;
        localStorage.setItem('hotel.adjacent', adjacent ? '1' : '0');
        return start();
      case 'again':
        return start();
      case 'quit':
        clearTimeout(botTimer);
        game = null;
        return render();
      case 'rules':
        rulesOpen = !rulesOpen;
        return render();
      case 'close-end':
        document.querySelector('.overlay')?.remove();
        return;
      case 'refuse':
        if (picked !== null) act({ t: 'refuse', hand: picked });
        return;
    }
  }
  if (!myTurn() || !game) return;
  if (el.dataset.fam) return act({ t: 'family', f: el.dataset.fam as Family });
  if (el.dataset.hand !== undefined) {
    const i = Number(el.dataset.hand);
    picked = picked === i ? null : i;
    return render();
  }
  if (el.dataset.pos !== undefined) {
    const pos = Number(el.dataset.pos);
    const pend = game.pending;
    if (pend.type === 'place' && picked !== null && game.placeable().includes(pos)) return act({ t: 'place', hand: picked, pos });
    if (pend.type === 'rotation' && game.targets().includes(pos)) return act({ t: 'rotate', pos });
  }
});

render();
