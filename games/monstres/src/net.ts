import { joinRoom } from 'trystero';
import type { Command } from './engine/commands.ts';

/**
 * Multijoueur pair-à-pair (WebRTC, signalisation via des relais Nostr publics).
 * L'hôte tient la liste des joueurs et lance la partie ; ensuite chaque joueur
 * diffuse ses commandes, que tout le monde rejoue dans le même ordre.
 *
 * Chaque navigateur a un identifiant stable (`client`, gardé le temps de l'onglet, même après un rechargement) :
 * celui qui revient reprend sa place. Un nouveau venu peut prendre la place d'un joueur absent, ou regarder.
 */

export interface Seat {
  /** Le pair WebRTC qui tient cette place (change à chaque connexion). */
  id: string;
  name: string;
  /** L'identifiant stable du navigateur qui tient cette place. */
  client: string;
}

type Msg =
  | { t: 'hello'; name: string; client: string }
  | { t: 'lobby'; players: Seat[] }
  | { t: 'start'; seed: number; players: Seat[] }
  | { t: 'cmd'; n: number; cmd: Command }
  | { t: 'sync'; seed: number; players: Seat[]; log: Command[] }
  /** Ce pair prend cette place (il revient, ou remplace un absent). */
  | { t: 'claim'; seat: number; name: string; client: string };

export interface NetEvents {
  onLobby(players: Seat[]): void;
  /** `seat` : ma place, ou null si je n'en ai pas (je regarde, ou je peux reprendre celle d'un absent). */
  onStart(seed: number, players: Seat[], log: Command[], seat: number | null): void;
  onCommand(n: number, cmd: Command): void;
  onStatus(text: string): void;
  /** Un joueur arrive, part ou reprend une place : les places et leur présence ont changé. */
  onSeats(players: Seat[]): void;
}

/** L'identifiant stable de ce navigateur (le temps de l'onglet, rechargements compris). */
export function clientId(): string {
  let id = sessionStorage.getItem('monstres.client');
  if (!id) {
    id = Math.random().toString(36).slice(2, 10);
    sessionStorage.setItem('monstres.client', id);
  }
  return id;
}

export class Net {
  selfId = '';
  players: Seat[] = [];
  /** Partie lancée : graine et commandes jouées (l'hôte s'en sert pour resynchroniser). */
  started: { seed: number; players: Seat[]; log: Command[] } | null = null;
  private send!: (data: Msg, target?: string) => Promise<void>;
  private room: ReturnType<typeof joinRoom>;

  readonly code: string;
  readonly name: string;
  readonly client = clientId();
  readonly isHost: boolean;
  private readonly ev: NetEvents;

  constructor(code: string, name: string, isHost: boolean, ev: NetEvents) {
    this.code = code;
    this.name = name;
    this.isHost = isHost;
    this.ev = ev;
    this.room = joinRoom({ appId: 'monstres-prototype-v1' }, code);
    const action = this.room.makeAction<Msg>('msg');
    this.send = (data, target) => action.send(data, target ? { target } : undefined);
    action.onMessage((data, ctx) => this.receive(data, ctx.peerId));

    this.room.onPeerJoin(({ peerId }) => {
      ev.onStatus(`Connecté à un joueur (${Object.keys(this.room.getPeers()).length} pair(s)).`);
      void this.send({ t: 'hello', name, client: this.client }, peerId);
      // Un joueur arrive en cours de partie : chacun lui renvoie tout (il garde la première réponse).
      if (this.started) void this.send({ t: 'sync', ...this.started }, peerId);
      ev.onSeats(this.players);
    });
    this.room.onPeerLeave(({ peerId }) => {
      const seat = this.players.find((p) => p.id === peerId);
      ev.onStatus(seat && this.started ? `${seat.name} s’est déconnecté — sa place est gardée.` : 'Un joueur s’est déconnecté.');
      if (this.isHost && !this.started) {
        this.players = this.players.filter((p) => p.id !== peerId);
        this.broadcastLobby();
      }
      ev.onSeats(this.players);
    });

    void this.room.getSelf().then((self) => {
      this.selfId = self.peerId;
      if (isHost) {
        this.players = [{ id: self.peerId, name, client: this.client }];
        ev.onLobby(this.players);
      }
      ev.onStatus(isHost ? 'Salle ouverte : partage le code.' : 'Recherche de l’hôte…');
    });
  }

  private broadcastLobby() {
    this.ev.onLobby(this.players);
    void this.send({ t: 'lobby', players: this.players });
  }

  private receive(msg: Msg, from: string) {
    switch (msg.t) {
      case 'hello':
        if (this.isHost && !this.started && !this.players.some((p) => p.id === from)) {
          this.players.push({ id: from, name: msg.name, client: msg.client });
          this.broadcastLobby();
        }
        return;
      case 'lobby':
        if (!this.isHost) {
          this.players = msg.players;
          this.ev.onLobby(msg.players);
        }
        return;
      case 'start':
      case 'sync': {
        if (this.started) return;
        this.players = msg.players.map((p) => ({ ...p }));
        this.started = { seed: msg.seed, players: this.players, log: msg.t === 'sync' ? [...msg.log] : [] };
        // Je reviens : je reprends ma place (même navigateur), et je préviens les autres.
        const mine = this.players.findIndex((p) => p.client === this.client);
        if (mine >= 0 && this.players[mine].id !== this.selfId) this.claim(mine);
        this.ev.onStart(msg.seed, this.players, this.started.log, mine >= 0 ? mine : null);
        return;
      }
      case 'claim': {
        const seat = this.players[msg.seat];
        if (!seat) return;
        seat.id = from;
        seat.client = msg.client;
        this.ev.onStatus(msg.name === seat.name ? `${seat.name} est de retour.` : `${msg.name} reprend la place de ${seat.name}.`);
        this.ev.onSeats(this.players);
        return;
      }
      case 'cmd':
        if (!this.started || msg.n !== this.started.log.length) return; // doublon ou hors d'ordre
        this.started.log.push(msg.cmd);
        this.ev.onCommand(msg.n, msg.cmd);
        return;
    }
  }

  /** L'hôte lance la partie avec les joueurs présents. */
  start() {
    if (!this.isHost || this.started) return;
    const seed = Math.floor(Math.random() * 1_000_000);
    this.started = { seed, players: this.players, log: [] };
    void this.send({ t: 'start', seed, players: this.players });
    this.ev.onStart(seed, this.players, [], 0);
  }

  /** Ce joueur est-il connecté (moi, ou un pair présent) ? */
  present(seat: Seat): boolean {
    return seat.id === this.selfId || seat.id in this.room.getPeers();
  }

  /** Prends cette place (la mienne, ou celle d'un joueur absent). */
  claim(seat: number) {
    const s = this.players[seat];
    if (!s) return;
    s.id = this.selfId;
    s.client = this.client;
    void this.send({ t: 'claim', seat, name: this.name, client: this.client });
    this.ev.onSeats(this.players);
  }

  /** Diffuse une commande jouée localement (déjà appliquée chez soi). */
  command(cmd: Command) {
    if (!this.started) return;
    const n = this.started.log.length;
    this.started.log.push(cmd);
    void this.send({ t: 'cmd', n, cmd });
  }

  leave() {
    void this.room.leave();
  }
}

export function newRoomCode(): string {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  return Array.from({ length: 5 }, () => letters[Math.floor(Math.random() * letters.length)]).join('');
}
