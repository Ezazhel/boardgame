import { joinRoom } from 'trystero';
import type { Command } from './engine/commands.ts';

/**
 * Multijoueur pair-à-pair (WebRTC, signalisation via des relais Nostr publics).
 * L'hôte tient la liste des joueurs et lance la partie ; ensuite chaque joueur
 * diffuse ses commandes, que tout le monde rejoue dans le même ordre.
 */

export interface Seat {
  id: string;
  name: string;
}

type Msg =
  | { t: 'hello'; name: string }
  | { t: 'lobby'; players: Seat[] }
  | { t: 'start'; seed: number; players: Seat[] }
  | { t: 'cmd'; n: number; cmd: Command }
  | { t: 'sync'; seed: number; players: Seat[]; log: Command[] };

export interface NetEvents {
  onLobby(players: Seat[]): void;
  onStart(seed: number, players: Seat[], log: Command[]): void;
  onCommand(n: number, cmd: Command): void;
  onStatus(text: string): void;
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
  readonly isHost: boolean;
  private readonly ev: NetEvents;

  constructor(code: string, name: string, isHost: boolean, ev: NetEvents) {
    this.code = code;
    this.name = name;
    this.isHost = isHost;
    this.ev = ev;
    this.room = joinRoom({ appId: 'roi-taquin-prototype-v1' }, code);
    const action = this.room.makeAction<Msg>('msg');
    this.send = (data, target) => action.send(data, target ? { target } : undefined);
    action.onMessage((data, ctx) => this.receive(data, ctx.peerId));

    this.room.onPeerJoin(({ peerId }) => {
      ev.onStatus(`Connecté à un joueur (${Object.keys(this.room.getPeers()).length} pair(s)).`);
      void this.send({ t: 'hello', name }, peerId);
      // Un joueur arrive en cours de partie : l'hôte lui renvoie tout.
      if (this.isHost && this.started) void this.send({ t: 'sync', ...this.started }, peerId);
    });
    this.room.onPeerLeave(({ peerId }) => {
      ev.onStatus('Un joueur s’est déconnecté.');
      if (this.isHost && !this.started) {
        this.players = this.players.filter((p) => p.id !== peerId);
        this.broadcastLobby();
      }
    });

    void this.room.getSelf().then((self) => {
      this.selfId = self.peerId;
      if (isHost) {
        this.players = [{ id: self.peerId, name }];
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
          this.players.push({ id: from, name: msg.name });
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
      case 'sync':
        if (this.started) return;
        this.started = { seed: msg.seed, players: msg.players, log: msg.t === 'sync' ? [...msg.log] : [] };
        this.ev.onStart(msg.seed, msg.players, this.started.log);
        return;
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
    this.started = { seed, players: [...this.players], log: [] };
    void this.send({ t: 'start', seed, players: this.started.players });
    this.ev.onStart(seed, this.started.players, []);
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
