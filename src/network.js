/* Unified Solo (offline bots) + Online Multiplayer (PeerJS + Metered TURN) session controller.
   Host-authoritative engine compatible with pirate-tricks protocol. */

import { SK } from './engine.js';

const ACTIVE_ROOM = 'pirate3d_active_room';
const BOT_NAMES = ['선장 잭', '붉은수염', '앤 보니', '검은수염', '키드', '메리 리드', '바르바로사', '해골이'];

const TURN_CREDENTIALS_URL = '';
const TURN_SERVERS = [{
  urls: [
    'turn:global.relay.metered.ca:80',
    'turn:global.relay.metered.ca:80?transport=tcp',
    'turn:global.relay.metered.ca:443',
    'turns:global.relay.metered.ca:443?transport=tcp',
  ],
  username: 'ca48fe25100d69ff2c575841',
  credential: 'sJLMCiNfVzAgggie',
}];
const STUN_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: 'stun:stun.relay.metered.ca:80' },
];

let turnPromise = null;
function turnSource() {
  return new URLSearchParams(location.search).get('turn') || TURN_CREDENTIALS_URL;
}
function hasTurn() {
  return !!turnSource() || TURN_SERVERS.length > 0;
}
function loadTurnServers() {
  const url = turnSource();
  if (!url) return Promise.resolve(TURN_SERVERS);
  if (!turnPromise) {
    turnPromise = (async () => {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 5000);
      try {
        const res = await fetch(url, { signal: ctl.signal, cache: 'no-store' });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const list = await res.json();
        const servers = (Array.isArray(list) ? list : list.iceServers || [])
          .filter((s) => s && s.urls && String(s.urls).includes('turn'));
        if (!servers.length) throw new Error('empty');
        return servers;
      } finally {
        clearTimeout(t);
      }
    })().catch(() => {
      turnPromise = null;
      return TURN_SERVERS;
    });
  }
  return turnPromise;
}

async function peerOptions() {
  const turn = await loadTurnServers();
  const opts = { config: { iceServers: [...STUN_SERVERS, ...turn], sdpSemantics: 'unified-plan' } };
  const local = new URLSearchParams(location.search).get('peer');
  if (local) {
    const [host, port] = local.split(':');
    Object.assign(opts, { host, port: Number(port) || 9000, path: '/myapp', secure: false });
  }
  return opts;
}

function peerRoomId(code) {
  return (code.length === 4 ? 'skullking3d-' : 'pirate-tricks-3d-') + code;
}

function p2pFailText() {
  return '방장 기기까지 연결 통로를 만들지 못했습니다. 서로 다른 네트워크(LTE/와이파이)에서는 중계 서버가 필요한데'
    + (hasTurn() ? ' 중계 서버도 응답하지 않았습니다.' : ' 아직 중계 서버가 설정되지 않았습니다.')
    + ' 같은 와이파이에서 다시 시도해 보세요.';
}

function peerErrorText(e, role) {
  const type = e && e.type;
  if (type === 'peer-unavailable') return '해당 코드의 방을 찾을 수 없습니다. 코드와 방장 화면을 확인해 주세요.';
  if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(type)) {
    return '접속 서버에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요.';
  }
  if (type === 'browser-incompatible') return '이 브라우저는 온라인 대전을 지원하지 않습니다. 최신 크롬/사파리로 열어 주세요.';
  if (type === 'webrtc' || type === 'negotiation-failed') return p2pFailText();
  return (role === 'host' ? '방을 만들지 못했습니다' : '연결 오류') + ' (' + (type || '알 수 없음') + ')';
}

function rememberRoom(state) {
  try {
    if (state) sessionStorage.setItem(ACTIVE_ROOM, JSON.stringify(state));
    else sessionStorage.removeItem(ACTIVE_ROOM);
  } catch {}
}

export function loadSavedRoom() {
  try {
    return JSON.parse(sessionStorage.getItem(ACTIVE_ROOM) || 'null');
  } catch {
    return null;
  }
}

export function createSession(callbacks) {
  const {
    onHome,
    onLobby,
    onState,
    onStatusMsg,
    waitBeforeBotTurn,
    waitBeforeFinishTrick,
    getSpeed,
  } = callbacks;

  let mode = 'home'; // home | solo | host | client
  let myName = '';
  let roomCode = '';
  let botLevel = 3;
  let lobby = [];
  let G = null;
  let peer = null;
  let hostConn = null;
  let notice = '';
  let lastJoinCode = '';
  let retryTimer = null;
  let botTimer = null;
  let trickTimer = null;
  let flowToken = 0;
  // Trick-end animation acks from clients: the host waits for every connected
  // player's screen to finish its trick-end show before clearing the table.
  let ackKey = '';
  let acks = new Set();

  function speed() {
    return getSpeed ? getSpeed() : 1;
  }

  function clearTimers() {
    clearTimeout(retryTimer);
    clearTimeout(botTimer);
    clearTimeout(trickTimer);
    flowToken++;
  }

  function destroyPeer() {
    if (peer && !peer.destroyed) {
      try { peer.destroy(); } catch {}
    }
    peer = null;
    hostConn = null;
  }

  function leaveToHome(msg = '') {
    clearTimers();
    destroyPeer();
    rememberRoom(null);
    G = null;
    lobby = [];
    mode = 'home';
    notice = msg;
    onHome(notice, lastJoinCode);
  }

  // ---------- Solo Mode ----------
  function startSolo({ name, count = 4, level = 3 }) {
    clearTimers();
    destroyPeer();
    rememberRoom(null);
    myName = (name || '나').slice(0, 10);
    botLevel = Math.max(1, Math.min(5, Number(level) || 3));
    const n = Math.max(2, Math.min(8, Number(count) || 4));
    const myInit = [...myName][0];
    const pool = BOT_NAMES.slice().sort(() => Math.random() - 0.5);
    const distinct = pool.filter((nm) => [...nm][0] !== myInit);
    const names = [...distinct, ...pool.filter((nm) => [...nm][0] === myInit)].slice(0, n - 1);
    lobby = [{ name: myName, bot: false, host: true }, ...names.map((nm) => ({ name: nm, bot: true }))];
    mode = 'solo';
    notice = '';
    G = SK.newGame(lobby);
    SK.startRound(G);
    afterHostChange();
  }

  // ---------- Online Host ----------
  async function startHost(name, saved = null) {
    if (typeof window.Peer === 'undefined') {
      onStatusMsg('PeerJS 라이브러리를 불러오지 못했습니다.');
      return;
    }
    clearTimers();
    destroyPeer();
    myName = (saved?.name || name || '방장').slice(0, 10);
    onStatusMsg(saved ? '이전 방에 다시 연결하는 중...' : '온라인 방을 만드는 중...');
    roomCode = saved?.code || String(crypto.getRandomValues(new Uint32Array(1))[0] % 100000000).padStart(8, '0');
    const opts = await peerOptions();
    const current = new window.Peer(peerRoomId(roomCode), opts);
    peer = current;

    current.on('error', (e) => {
      if (peer !== current) return;
      if (e.type === 'unavailable-id') {
        current.destroy();
        if (!saved) { startHost(myName); return; }
        onStatusMsg('이전 방에 다시 연결하는 중...');
        retryTimer = setTimeout(() => startHost(myName, saved), 3000);
        return;
      }
      if (mode === 'host') return;
      leaveToHome(peerErrorText(e, 'host'));
    });

    current.on('open', () => {
      if (peer !== current) return;
      mode = 'host';
      botLevel = saved?.botLevel >= 1 && saved.botLevel <= 5 ? saved.botLevel : 3;
      G = saved?.game || null;
      lobby = saved?.lobby || [{ name: myName, bot: false, conn: null, host: true }];
      if (G) {
        lobby.forEach((p, seat) => {
          if (seat && (!p.bot || p.dropped)) {
            p.bot = true;
            p.dropped = true;
            G.players[seat].bot = true;
          }
        });
      } else {
        lobby = lobby.filter((p) => p.host || p.bot);
      }
      notice = '';
      afterHostChange();
    });

    current.on('disconnected', () => {
      if (peer === current && !current.destroyed && current.disconnected) current.reconnect();
    });

    current.on('connection', (conn) => {
      conn.on('data', (m) => hostRecv(conn, m));
      conn.on('close', () => hostDrop(conn));
      conn.on('error', () => hostDrop(conn));
    });
  }

  function hostRecv(conn, m) {
    if (!m || !m.type) return;
    if (m.type === 'join') {
      const name = String(m.name || '').slice(0, 10) || '손님';
      if (lobby.some((p) => p.conn === conn)) return;
      const resumeToken = typeof m.token === 'string' ? m.token : '';
      const seat = resumeToken ? lobby.findIndex((p) => p.token === resumeToken && !p.host) : -1;
      if (seat >= 0) {
        const player = lobby[seat];
        const prev = player.conn;
        player.conn = conn;
        player.bot = false;
        player.dropped = false;
        conn.seat = seat;
        if (prev) try { prev.close(); } catch {}
        if (G) G.players[seat].bot = false;
        conn.send({ type: 'hello', seat, name: player.name, token: player.token });
        afterHostChange();
        return;
      }
      if (G) {
        conn.send({ type: 'err', msg: '이미 게임이 시작된 방입니다. 기존 참가자는 입장했던 탭에서 다시 연결해 주세요.' });
        return;
      }
      if (lobby.length >= 8) {
        conn.send({ type: 'err', msg: '방이 가득 찼습니다 (최대 8명)' });
        return;
      }
      let nm = name;
      let k = 2;
      while (lobby.some((x) => x.name === nm)) nm = name.slice(0, 8) + k++;
      lobby.push({ name: nm, bot: false, conn, token: crypto.randomUUID() });
      conn.seat = lobby.length - 1;
      conn.send({ type: 'hello', seat: conn.seat, name: lobby[conn.seat].name, token: lobby[conn.seat].token });
      broadcast();
      return;
    }
    const seat = lobby.findIndex((p) => p.conn === conn);
    if (seat < 0 || !G) return;
    if (m.type === 'animDone') {
      if (m.key === ackKey) acks.add(seat);
      return;
    }
    if (m.type === 'bid') {
      if (SK.submitBid(G, seat, m.v) === 'ok') afterHostChange();
    } else if (m.type === 'play') {
      if (SK.playCard(G, seat, m.cardId, m.tig) === 'ok') afterHostChange();
    }
  }

  function hostDrop(conn) {
    const i = lobby.findIndex((p) => p.conn === conn);
    if (i < 0) return;
    if (!G) {
      lobby.splice(i, 1);
      lobby.forEach((p, k) => { if (p.conn) p.conn.seat = k; });
      broadcast();
      return;
    }
    lobby[i].conn = null;
    lobby[i].bot = true;
    lobby[i].dropped = true;
    G.players[i].bot = true;
    notice = `${lobby[i].name} 님 연결이 끊겨 봇이 대신합니다 (재접속 가능)`;
    afterHostChange();
  }

  function hostSend(p, msg) {
    if (p.conn && p.conn.open) p.conn.send(msg);
  }

  function broadcast() {
    if (mode === 'host') {
      rememberRoom({
        role: 'host',
        code: roomCode,
        name: myName,
        game: G,
        botLevel,
        lobby: lobby.map(({ conn, ...player }) => player),
      });
    }
    if (!G) {
      const lv = {
        type: 'lobby',
        code: roomCode,
        botLevel,
        players: lobby.map((p) => ({ name: p.name, bot: p.bot, host: !!p.host })),
      };
      if (mode === 'host') {
        lobby.forEach((p, i) => hostSend(p, Object.assign({ seat: i }, lv)));
      }
      onLobby(Object.assign({ seat: 0 }, lv), mode, notice);
    } else {
      if (mode === 'host') {
        lobby.forEach((p, i) => {
          if (p.conn) hostSend(p, { type: 'state', view: SK.viewFor(G, i) });
        });
      }
      onState(SK.viewFor(G, 0), mode, notice);
    }
  }

  function afterHostChange() {
    const token = ++flowToken;
    clearTimeout(botTimer);
    clearTimeout(trickTimer);
    broadcast();
    if (!G) return;

    if (G.phase === 'trickEnd') {
      const key = trickKey(G);
      if (ackKey !== key) { ackKey = key; acks = new Set(); }
      (async () => {
        const started = Date.now();
        let localDone = !waitBeforeFinishTrick;
        if (waitBeforeFinishTrick) waitBeforeFinishTrick().then(() => { localDone = true; });
        // Solo: only our own screen. Host: our screen + every connected player,
        // capped so a backgrounded or slow phone can't stall the table.
        const cap = (mode === 'solo' ? 11500 : 10500) * speed();
        const minWait = mode === 'solo' ? 0 : 1200 * speed();
        for (;;) {
          if (token !== flowToken || !G || G.phase !== 'trickEnd') return;
          const waited = Date.now() - started;
          const peersDone = mode !== 'host' || lobby.every((p, i) => !i || !p.conn || !p.conn.open || acks.has(i));
          if ((localDone && peersDone && waited >= minWait) || waited >= cap) break;
          await new Promise((r) => { trickTimer = setTimeout(r, 100); });
        }
        if (token !== flowToken || !G || G.phase !== 'trickEnd') return;
        SK.finishTrick(G);
        afterHostChange();
      })();
      return;
    }

    if (G.phase === 'bid') {
      // Stagger bot bids slightly for natural rhythm
      const nextBot = lobby.findIndex((p, s) => p.bot && G.bids[s] === null);
      if (nextBot >= 0) {
        botTimer = setTimeout(() => {
          if (token !== flowToken || !G || G.phase !== 'bid') return;
          if (G.bids[nextBot] === null) {
            SK.submitBid(G, nextBot, SK.botBid(G, nextBot, botLevel));
            afterHostChange();
          }
        }, (320 + Math.random() * 380) * speed());
      }
      return;
    }

    if (G.phase === 'play' && lobby[G.turn]?.bot) {
      (async () => {
        if (waitBeforeBotTurn) await waitBeforeBotTurn();
        if (token !== flowToken || !G || G.phase !== 'play' || !lobby[G.turn]?.bot) return;
        const delay = (mode === 'solo' ? 460 + Math.random() * 440 : 650 + Math.random() * 550) * speed();
        await new Promise((r) => { botTimer = setTimeout(r, delay); });
        if (token !== flowToken || !G || G.phase !== 'play' || !lobby[G.turn]?.bot) return;
        const a = SK.botPlay(G, G.turn, botLevel);
        SK.playCard(G, G.turn, a.cardId, a.tig);
        afterHostChange();
      })();
    }
  }

  function trickKey(game) {
    return `${game.round}:${game.trick.map((p) => p.card.id).join(',')}`;
  }

  // Called by the UI once its trick-end show is over (clients tell the host).
  function trickAnimDone(key) {
    if (mode === 'client' && hostConn && hostConn.open) hostConn.send({ type: 'animDone', key });
  }

  // ---------- Online Client ----------
  async function startClient(name, code, restoring = false, attempt = 0, token = null) {
    if (typeof window.Peer === 'undefined') {
      onStatusMsg('PeerJS 라이브러리를 불러오지 못했습니다.');
      return;
    }
    clearTimeout(retryTimer);
    myName = (name || '손님').slice(0, 10);
    roomCode = code;
    lastJoinCode = code;
    onStatusMsg(restoring ? '이전 방에 다시 연결하는 중...' : attempt ? '연결이 안 돼서 한 번 더 시도하는 중...' : '방에 접속하는 중...');
    const opts = await peerOptions();
    if (peer && !peer.destroyed && mode !== 'host') {
      try { peer.destroy(); } catch {}
    }
    const current = new window.Peer(opts);
    peer = current;
    let stopped = false;
    let stage = 'server';

    const fail = (message, retry = true) => {
      if (stopped || peer !== current) return;
      stopped = true;
      clearTimeout(timeout);
      try { current.destroy(); } catch {}
      hostConn = null;
      const joinedBefore = restoring || mode === 'client';
      const limit = joinedBefore ? 6 : 1;
      if (retry && attempt < limit) {
        notice = joinedBefore ? '방장에게 다시 연결하는 중...' : '연결이 안 돼서 한 번 더 시도하는 중...';
        onStatusMsg(notice);
        retryTimer = setTimeout(
          () => startClient(myName, code, joinedBefore, attempt + 1, token),
          Math.min(1500 * (attempt + 1), 7000)
        );
        return;
      }
      leaveToHome(message);
    };

    const stageFail = () => {
      if (stage === 'server') return '접속 서버에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요.';
      if (stage === 'host') return p2pFailText();
      return '방장에게 연결하지 못했습니다. 방 코드로 다시 입장해 주세요.';
    };

    const timeout = setTimeout(() => fail(stageFail()), 15000);

    current.on('error', (e) => {
      if (e.type === 'peer-unavailable') { fail(peerErrorText(e), restoring); return; }
      const isNet = ['network', 'server-error', 'socket-error', 'socket-closed'].includes(e.type);
      fail(stage === 'host' && !isNet ? p2pFailText() : peerErrorText(e));
    });

    current.on('open', () => {
      stage = 'host';
      const conn = current.connect(peerRoomId(code), { reliable: true });
      hostConn = conn;
      conn.on('open', () => {
        stage = 'joined';
        conn.send({ type: 'join', name: myName, token });
      });
      conn.on('data', (m) => {
        if (stopped) return;
        if (m.type === 'err') {
          fail(m.msg, restoring && m.msg.startsWith('이미 게임이'));
          return;
        }
        if (m.type === 'hello') {
          myName = m.name || myName;
          token = m.token || token;
          rememberRoom({ role: 'client', code, name: myName, token });
          return;
        }
        clearTimeout(timeout);
        mode = 'client';
        notice = '';
        if (m.type === 'lobby') onLobby(m, mode, notice);
        else if (m.type === 'state') onState(m.view, mode, notice);
      });
      const lost = () => fail(stage === 'joined' ? '방장과의 연결이 끊겼습니다' : p2pFailText());
      conn.on('close', lost);
      conn.on('error', lost);
    });
  }

  // ---------- Actions ----------
  function sendBid(v) {
    if (mode === 'solo' || mode === 'host') {
      if (G && SK.submitBid(G, 0, v) === 'ok') afterHostChange();
    } else if (hostConn && hostConn.open) {
      hostConn.send({ type: 'bid', v });
    }
  }

  function sendPlay(cardId, tig) {
    if (mode === 'solo' || mode === 'host') {
      if (G && SK.playCard(G, 0, cardId, tig) === 'ok') afterHostChange();
    } else if (hostConn && hostConn.open) {
      hostConn.send({ type: 'play', cardId, tig });
    }
  }

  function hostSetBotLevel(lv) {
    if (mode !== 'host') return;
    botLevel = Math.max(1, Math.min(5, Number(lv) || 3));
    broadcast();
  }

  function hostAddBot() {
    if (mode !== 'host' || lobby.length >= 8 || G) return;
    const nm = BOT_NAMES.find((n) => !lobby.some((p) => p.name === n)) || '봇' + lobby.length;
    lobby.push({ name: nm, bot: true, conn: null });
    broadcast();
  }

  function hostKick(i) {
    if (mode !== 'host' || G) return;
    const p = lobby[i];
    if (!p || p.host) return;
    if (p.conn) {
      try { p.conn.send({ type: 'err', msg: '방장이 내보냈습니다' }); p.conn.close(); } catch {}
    }
    lobby.splice(i, 1);
    lobby.forEach((q, k) => { if (q.conn) q.conn.seat = k; });
    broadcast();
  }

  function hostStartGame() {
    if (mode !== 'host' || lobby.length < 2) return;
    G = SK.newGame(lobby);
    SK.startRound(G);
    afterHostChange();
  }

  function nextRound() {
    if ((mode === 'solo' || mode === 'host') && G && G.phase === 'roundEnd') {
      SK.startRound(G);
      afterHostChange();
    }
  }

  function restartMatch() {
    if (mode === 'solo') {
      const n = lobby.length;
      startSolo({ name: myName, count: n, level: botLevel });
      return;
    }
    if (mode === 'host') {
      clearTimers();
      G = null;
      lobby = lobby.filter((p) => !p.dropped);
      lobby.forEach((p, k) => { if (p.conn) p.conn.seat = k; });
      broadcast();
    }
  }

  return {
    startSolo,
    startHost,
    startClient,
    leaveToHome,
    sendBid,
    sendPlay,
    hostSetBotLevel,
    hostAddBot,
    hostKick,
    hostStartGame,
    nextRound,
    restartMatch,
    trickAnimDone,
    getMode: () => mode,
    getGame: () => G,
  };
}
