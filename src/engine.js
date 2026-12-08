/* Pirate Tricks game engine (host-authoritative).
   70-card deck, 10 rounds, 2–8 players, 5-level Monte Carlo bot AI. */

export const SUITS = ['p', 'c', 'm', 'b']; // compass, flag, anchor, crescent(trump)
export const SUIT_IC = { p: '🧭', c: '🚩', m: '⚓', b: '☾' };
export const SUIT_NAME = { p: '나침반', c: '깃발', m: '닻', b: '초승달' };
export const SPECIAL_META = {
  esc: { icon: '🚣', name: '백기' },
  pir: { icon: '⚔', name: '해적' },
  tig: { icon: '🦜', name: '앵무새' },
  sk:  { icon: '👑', name: '해적왕' },
  mer: { icon: '🧜‍♀️', name: '머메이드' },
};

const ORDER = { p: 0, c: 1, m: 2, b: 3 };

export function makeDeck() {
  const d = [];
  for (const s of SUITS) {
    for (let n = 1; n <= 14; n++) d.push({ id: s + n, t: 's', suit: s, n });
  }
  for (let i = 1; i <= 5; i++) d.push({ id: 'esc' + i, t: 'esc' });
  for (let i = 1; i <= 5; i++) d.push({ id: 'pir' + i, t: 'pir' });
  d.push({ id: 'tig', t: 'tig' });
  d.push({ id: 'sk', t: 'sk' });
  d.push({ id: 'mer1', t: 'mer' });
  d.push({ id: 'mer2', t: 'mer' });
  return d;
}

export function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function handSize(round, n) {
  return Math.min(round, Math.floor(70 / n));
}

export function sortHand(h) {
  const k = (c) => (
    c.t === 's' ? ORDER[c.suit] * 100 + c.n
      : c.t === 'esc' ? -50
      : c.t === 'mer' ? 500
      : c.t === 'pir' ? 510
      : c.t === 'tig' ? 520
      : 530
  );
  h.sort((a, b) => k(a) - k(b));
}

export function newGame(players) {
  const n = players.length;
  return {
    players: players.map((p, i) => ({ name: p.name, bot: !!p.bot, seat: i })),
    n,
    round: 0,
    hs: 0,
    scores: Array(n).fill(0),
    hist: [],
    phase: 'lobby',
    hands: [],
    bids: [],
    won: [],
    bonus: [],
    trick: [],
    seenCards: [],
    lastTrick: null,
    leader: 0,
    turn: 0,
    trickWinner: null,
    trickBonus: 0,
    roundResults: null,
  };
}

export function startRound(G) {
  G.round++;
  const deck = shuffle(makeDeck());
  const hs = handSize(G.round, G.n);
  G.hs = hs;
  G.hands = [];
  for (let i = 0; i < G.n; i++) {
    const h = deck.splice(0, hs);
    sortHand(h);
    G.hands.push(h);
  }
  G.bids = Array(G.n).fill(null);
  G.won = Array(G.n).fill(0);
  G.bonus = Array(G.n).fill(0);
  G.trick = [];
  G.seenCards = [];
  G.lastTrick = null;
  G.trickWinner = null;
  G.trickBonus = 0;
  G.roundResults = null;
  G.leader = (G.round - 1) % G.n;
  G.turn = G.leader;
  G.phase = 'bid';
}

export function submitBid(G, seat, v) {
  if (G.phase !== 'bid' || G.bids[seat] !== null) return 'no';
  v = Math.floor(Number(v));
  if (!(v >= 0 && v <= G.hs)) return 'range';
  G.bids[seat] = v;
  if (G.bids.every((b) => b !== null)) {
    G.phase = 'play';
    G.turn = G.leader;
  }
  return 'ok';
}

export function effKind(p) {
  const c = p.card;
  if (c.t === 'tig') return p.tig === 'pir' ? 'pir' : 'esc';
  return c.t;
}

export function leadSuit(trick) {
  for (const play of trick) {
    if (play.card.t === 's') return play.card.suit;
    if (effKind(play) !== 'esc') return null;
  }
  return null;
}

export function playableIds(G, seat) {
  if (G.phase !== 'play' || G.turn !== seat) return [];
  const hand = G.hands[seat];
  const ls = leadSuit(G.trick);
  const hasLead = ls && hand.some((c) => c.t === 's' && c.suit === ls);
  return hand.filter((c) => c.t !== 's' || !hasLead || c.suit === ls).map((c) => c.id);
}

export function trickWinner(trick) {
  const kinds = trick.map(effKind);
  const first = (k) => kinds.indexOf(k);
  const ls = leadSuit(trick);
  if (kinds.every((k) => k === 'esc')) return 0;
  if (kinds.includes('sk')) return kinds.includes('mer') ? first('mer') : first('sk');
  if (kinds.includes('pir')) return first('pir');
  if (kinds.includes('mer')) return first('mer');
  let best = -1;
  let bi = 0;
  trick.forEach((p, i) => {
    if (p.card.t !== 's') return;
    const v = (p.card.suit === 'b' ? 100 : p.card.suit === ls ? 0 : -1000) + p.card.n;
    if (v > best) {
      best = v;
      bi = i;
    }
  });
  return bi;
}

export function playCard(G, seat, cardId, tig) {
  if (G.phase !== 'play' || G.turn !== seat) return 'turn';
  if (!playableIds(G, seat).includes(cardId)) return 'illegal';
  const hand = G.hands[seat];
  const idx = hand.findIndex((c) => c.id === cardId);
  const card = hand.splice(idx, 1)[0];
  const entry = { seat, card };
  if (card.t === 'tig') entry.tig = tig === 'pir' ? 'pir' : 'esc';
  G.trick.push(entry);
  if (G.trick.length < G.n) {
    G.turn = (seat + 1) % G.n;
    return 'ok';
  }
  const wi = trickWinner(G.trick);
  const win = G.trick[wi];
  let b = 0;
  const kinds = G.trick.map(effKind);
  for (const p of G.trick) {
    if (p.card.t === 's' && p.card.n === 14) b += p.card.suit === 'b' ? 20 : 10;
  }
  const wk = effKind(win);
  if (wk === 'sk') b += 30 * kinds.filter((k) => k === 'pir').length;
  if (wk === 'mer' && kinds.includes('sk')) b += 50;
  G.won[win.seat]++;
  G.bonus[win.seat] += b;
  G.trickWinner = win.seat;
  G.trickBonus = b;
  G.phase = 'trickEnd';
  return 'ok';
}

export function finishTrick(G) {
  if (G.phase !== 'trickEnd') return;
  G.seenCards = (G.seenCards ?? G.lastTrick?.cards.map((p) => p.card.id) ?? []).concat(G.trick.map((p) => p.card.id));
  G.lastTrick = { cards: G.trick, winner: G.trickWinner, bonus: G.trickBonus };
  G.trick = [];
  if (G.hands[0].length === 0) {
    scoreRound(G);
    return;
  }
  G.leader = G.trickWinner;
  G.turn = G.trickWinner;
  G.phase = 'play';
}

export function scoreRound(G) {
  const res = [];
  for (let i = 0; i < G.n; i++) {
    const bid = G.bids[i];
    const won = G.won[i];
    let d;
    if (bid === won) d = bid === 0 ? 10 * G.round : 20 * bid + G.bonus[i];
    else d = bid === 0 ? -10 * G.round : -10 * Math.abs(bid - won);
    const bonusApplied = bid === won && bid !== 0 ? G.bonus[i] : 0;
    G.scores[i] += d;
    res.push({ bid, won, delta: d, bonus: bonusApplied, ok: bid === won });
  }
  G.roundResults = res;
  G.hist.push(res.map((r) => r.delta));
  G.phase = G.round >= 10 ? 'end' : 'roundEnd';
}

// ---------- Bot AI ----------
function power(c, ls) {
  if (c.t === 'esc') return 0;
  if (c.t === 'tig') return 55;
  if (c.t === 's') return (c.suit === 'b' ? 20 : c.suit === ls ? 0 : -5) + c.n;
  if (c.t === 'mer') return 40;
  if (c.t === 'pir') return 60;
  return 80;
}

export function botBid(G, seat, level = 3) {
  let s = 0;
  for (const c of G.hands[seat]) {
    if (c.t === 'sk') s += 1;
    else if (c.t === 'pir') s += 0.75;
    else if (c.t === 'tig') s += 0.5;
    else if (c.t === 'mer') s += 0.35;
    else if (c.t === 's') {
      if (c.suit === 'b') s += c.n >= 12 ? 0.8 : c.n >= 8 ? 0.4 : 0.15;
      else s += c.n >= 14 ? 0.55 : c.n >= 12 ? 0.25 : 0;
    }
  }
  s *= Math.max(0.55, 1 - (G.n - 3) * 0.07);
  const spread = [0, 2.4, 1.2, 0.6, 0.3, 0.12][level] ?? 0.6;
  const v = Math.round(s + (Math.random() - 0.5) * spread);
  return Math.max(0, Math.min(G.hs, v));
}

function botOptions(hand, trick, seat) {
  const ls = leadSuit(trick);
  const mustFollow = ls && hand.some((card) => card.t === 's' && card.suit === ls);
  return hand
    .filter((card) => card.t !== 's' || !mustFollow || card.suit === ls)
    .flatMap((card) => (
      card.t === 'tig'
        ? [{ seat, card, tig: 'esc' }, { seat, card, tig: 'pir' }]
        : [{ seat, card }]
    ));
}

export function botPlay(G, seat, level = 3) {
  const hand = G.hands[seat];
  const options = botOptions(hand, G.trick, seat);
  if (options.length === 1) return { cardId: options[0].card.id, tig: options[0].tig };
  if (level === 1) {
    const option = options[Math.floor(Math.random() * options.length)];
    return { cardId: option.card.id, tig: option.tig };
  }
  const need = G.bids[seat] - G.won[seat];
  const remainingSeats = G.n - G.trick.length - 1;
  const seen = new Set(G.seenCards ?? G.lastTrick?.cards.map((p) => p.card.id) ?? []);
  for (const card of hand) seen.add(card.id);
  for (const play of G.trick) seen.add(play.card.id);
  const unseen = makeDeck().filter((card) => !seen.has(card.id));
  const trials = remainingSeats === 0 ? 1 : ([0, 0, 10, 40, 64, 100][level] ?? 40);
  const wins = options.map(() => 0);

  for (let trial = 0; trial < trials; trial++) {
    const deck = remainingSeats ? shuffle(unseen.slice()) : [];
    const opponents = Array.from({ length: remainingSeats }, (_, i) => ({
      seat: (seat + i + 1) % G.n,
      hand: deck.slice(i * hand.length, (i + 1) * hand.length),
    }));
    options.forEach((option, index) => {
      const trick = [...G.trick, option];
      for (const opponent of opponents) {
        const choices = botOptions(opponent.hand, trick, opponent.seat);
        const wantsWin = G.won[opponent.seat] < G.bids[opponent.seat];
        const winning = choices.filter((play) => {
          const next = [...trick, play];
          return trickWinner(next) === trick.length;
        });
        const losing = choices.filter((play) => !winning.includes(play));
        const pool = (wantsWin && winning.length) || !losing.length ? winning : losing;
        const ls = leadSuit(trick);
        pool.sort((a, b) => (
          wantsWin
            ? power(a.card, ls) - power(b.card, ls)
            : power(b.card, ls) - power(a.card, ls)
        ));
        trick.push(pool[0]);
      }
      if (trick[trickWinner(trick)].seat === seat) wins[index]++;
    });
  }

  let best = 0;
  let bestScore = -Infinity;
  options.forEach((option, index) => {
    const chance = wins[index] / trials;
    const strength = power(option.card, option.card.suit);
    const reserve = option.card.t === 'tig' ? 0.5
      : need > 0 ? strength / 80 : (80 - strength) / 80;
    const value = need > 0 ? chance : 1 - chance;
    const reserveWeight = level >= 4 && need > 0 && need < hand.length
      ? (level === 5 ? 0.32 : 0.24) * (1 - need / hand.length)
      : 0.15;
    const score = value - (hand.length > 1 ? reserve * reserveWeight : 0);
    if (score > bestScore) {
      bestScore = score;
      best = index;
    }
  });
  return { cardId: options[best].card.id, tig: options[best].tig };
}

export function viewFor(G, seat, extra) {
  const reveal = G.phase !== 'bid';
  return Object.assign({
    n: G.n,
    you: seat,
    players: G.players,
    round: G.round,
    hs: G.hs,
    phase: G.phase,
    leader: G.leader,
    turn: G.turn,
    trick: G.trick.map((p) => ({ seat: p.seat, card: p.card, tig: p.tig })),
    lastTrick: G.lastTrick,
    trickWinner: G.trickWinner,
    trickBonus: G.trickBonus,
    bidsIn: G.bids.map((b) => b !== null),
    bids: reveal ? G.bids : G.bids.map((b, i) => (i === seat ? b : null)),
    won: G.won,
    scores: G.scores,
    hist: G.hist,
    roundResults: G.roundResults,
    counts: G.hands.map((h) => h.length),
    hand: seat >= 0 && G.hands[seat] ? G.hands[seat] : [],
    playable: seat >= 0 ? playableIds(G, seat) : [],
  }, extra || {});
}

export const SK = {
  leadSuit, makeDeck, newGame, startRound, submitBid, playCard, finishTrick,
  playableIds, botBid, botPlay, viewFor, handSize, trickWinner, effKind,
};
