/* Situational moods for special-card animations.
   Pure functions over public information only (trick cards, bids, tricks won),
   so every screen in an online game picks the same mood for the same play.

   Entry moods (when a special card lands):
     proud   – still needs tricks and this card takes the lead
     steal   – last card of the trick and it snatches the lead from someone
     hunt    – mermaid takes the lead while the Pirate King is already on the table
     sweat   – bid already met, but this card takes the lead anyway
     scared  – Pirate King played into a mermaid already on the table
     dumped  – can't win from the moment it is played (thrown away late)
     calm    – an escape (or dual-mode card played as escape) that simply bows out

   Trick-end events (after the winner is known):
     mermaidCatchesKing, kingCatchesPirates, overtaken,
     allEscape (everyone escaped, so the leader takes it by accident),
     exact (bid met by this trick), bust (went over the bid with this trick),
     zeroBust (a 0 bid broken by this trick). */

import { trickWinner, effKind } from './engine.js';

const STRONG = new Set(['pir', 'sk', 'mer']);

function isSpecial(play) {
  return play.card.t !== 's';
}

export function entryMood(before, play, ctx) {
  const after = [...before, play];
  const idx = after.length - 1;
  const kind = effKind(play);
  const winsNow = trickWinner(after) === idx;
  const isLast = after.length === ctx.n;
  const bid = ctx.bids?.[play.seat];
  const won = ctx.won?.[play.seat] ?? 0;
  const bidMet = bid != null && won >= bid;
  const kindsBefore = before.map(effKind);

  if (kind === 'esc') return 'calm';
  if (!winsNow) {
    if (kind === 'sk' && kindsBefore.includes('mer')) return 'scared';
    return 'dumped';
  }
  if (bidMet) return 'sweat';
  if (kind === 'mer' && kindsBefore.includes('sk')) return 'hunt';
  if (isLast && before.some((p) => effKind(p) !== 'esc')) return 'steal';
  return 'proud';
}

// Index of the card that was leading right after each play.
function leadHistory(trick) {
  return trick.map((_, i) => trickWinner(trick.slice(0, i + 1)));
}

export function trickEvents(trick, ctx, winnerSeat) {
  const events = [];
  if (!trick.length) return events;
  const kinds = trick.map(effKind);
  const wi = trickWinner(trick);
  const winKind = kinds[wi];

  if (kinds.every((k) => k === 'esc')) events.push({ type: 'allEscape', idx: wi });

  if (winKind === 'mer' && kinds.includes('sk')) {
    events.push({ type: 'mermaidCatchesKing', winIdx: wi, skIdx: kinds.indexOf('sk') });
  }
  if (winKind === 'sk') {
    const pirIdxs = kinds.map((k, i) => (k === 'pir' ? i : -1)).filter((i) => i >= 0);
    if (pirIdxs.length) events.push({ type: 'kingCatchesPirates', winIdx: wi, pirIdxs });
  }

  // Strong specials that led at some point and were beaten later.
  const hist = leadHistory(trick);
  const caught = new Set(events.flatMap((e) => (e.skIdx != null ? [e.skIdx] : e.pirIdxs || [])));
  const overtaken = trick
    .map((p, i) => i)
    .filter((i) => i !== wi && isSpecial(trick[i]) && STRONG.has(kinds[i]) && hist[i] === i && !caught.has(i));
  if (overtaken.length) events.push({ type: 'overtaken', idxs: overtaken });

  // Bid status of the winner, using tricks won AFTER this trick.
  const bid = ctx.bids?.[winnerSeat];
  const won = ctx.won?.[winnerSeat];
  if (bid != null && won != null) {
    if (won === bid) events.push({ type: 'exact', seat: winnerSeat });
    else if (bid === 0 && won === 1) events.push({ type: 'zeroBust', seat: winnerSeat });
    else if (won === bid + 1) events.push({ type: 'bust', seat: winnerSeat });
  }
  return events;
}
