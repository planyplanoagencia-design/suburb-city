import './style.css';
import { GameEngine } from './engine/GameEngine';
import { MultiplayerClient } from './net/MultiplayerClient';
import { HudUI } from './ui/HudUI';
import { LobbyUI } from './ui/LobbyUI';
import { MatchSettings } from './types/game';

let lastSettings: MatchSettings | null = null;
let engine: GameEngine;
let lobby: LobbyUI;

const hud = new HudUI(
  () => {
    engine.stopMatch();
    lobby.show();
  },
  () => {
    if (lastSettings) {
      engine.startMatch(lastSettings);
    } else {
      engine.stopMatch();
      lobby.show();
    }
  },
  (slot) => {
    engine.selectWeaponSlot(slot);
  },
  () => {
    engine.triggerPlaneJump();
  },
);

const net = new MultiplayerClient({
  onStatusChange(connected, label) {
    lobby.setNetworkStatus(connected, label);
  },
  onOnlineAvailable(available) {
    lobby.setOnlineAvailable(available);
  },
  onPlayersChanged(players) {
    engine.syncRemotePlayers(players);
  },
  onRoomReply(reply) {
    lobby.onRoomReply(reply);
    // Entró a jugar y la sala ya no lo admite: la partida sigue con bots
    if (reply.type === 'room_error' && engine.isRunning) {
      if (!net.versus) hud.showToast('No se pudo entrar a la sala • Sigues con bots', 4);
      engine.onMatchLost();
    }
  },
  onMissionEvent(senderName, text) {
    hud.showToast(`${senderName} ${text}`, 2.6);
  },
  onMatchMessage(msg) {
    engine.onMatchMessage(msg);
  },
  onMatchLost() {
    engine.onMatchLost();
  },
});

engine = new GameEngine(hud, net);

lobby = new LobbyUI((settings) => {
  lastSettings = settings;
  lobby.hide();
  engine.startMatch(settings);
}, net);

net.connect();
