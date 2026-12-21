export class Lobby {
  constructor(state) {
    this.state = state;
    this.sessions = new Map();
    this.data = null;
  }
  async fetch(request) {
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    server.accept();
    let playerId = null;
    server.addEventListener("message", async event => {
      const msg = JSON.parse(event.data);
      if (msg.type === "create" || msg.type === "join") {
        playerId = msg.id;
        this.sessions.set(playerId, server);
        if (!this.data) {
          if (msg.type !== "create") {
            server.send(JSON.stringify({type:"error",message:"Lobby nicht gefunden"}));
            return;
          }
          this.data = {
            hostId: msg.id,
            phase: "lobby",
            rules: msg.rules,
            players: [],
            scores: {},
            rounds: msg.rules.rounds.value || 10,
            ended: false
          };
        }
        if (!this.data.players.some(p => p.id === msg.id)) {
          this.data.players.push({id:msg.id,name:msg.name,wins:0});
          this.data.scores[msg.id] = Array(this.data.rounds).fill(null);
        } else {
          const p = this.data.players.find(p => p.id === msg.id);
          p.name = msg.name;
        }
        await this.state.storage.put("data", this.data);
        this.broadcast();
      }
      if (msg.type === "state") {
        this.data = msg.state;
        await this.state.storage.put("data", this.data);
        this.broadcast();
      }
      if (msg.type === "leave") {
        if (this.data) {
          this.data.players = this.data.players.filter(p => p.id !== msg.id);
          delete this.data.scores[msg.id];
          if (this.data.hostId === msg.id && this.data.players[0])
            this.data.hostId = this.data.players[0].id;
          await this.state.storage.put("data", this.data);
          this.broadcast();
        }
      }
    });
    server.addEventListener("close", () => {
      if (playerId) this.sessions.delete(playerId);
    });
    if (!this.data) this.data = await this.state.storage.get("data") || null;
    return new Response(null, {status:101, webSocket:client});
  }
  broadcast() {
    const text = JSON.stringify({type:"state",state:this.data});
    for (const ws of this.sessions.values()) {
      try { ws.send(text); } catch {}
    }
  }
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const match = url.pathname.match(/^\/lobby\/([A-Z0-9]+)$/);
    if (!match) return new Response("Rommé Server läuft");
    if (request.headers.get("Upgrade") !== "websocket")
      return new Response("WebSocket nötig", {status:426});
    const id = env.LOBBY.idFromName(match[1]);
    return env.LOBBY.get(id).fetch(request);
  }
};
