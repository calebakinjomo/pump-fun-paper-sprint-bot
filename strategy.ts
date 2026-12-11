// Paper-trading bot for the pump.fun bonding-curve replay (agent-fun/replay/v2).
//
// What the dev-window data actually shows (measured on the kit's dataset, ~1,100 coins,
// and confirmed in the kit's own replay sim, not in trade-price oracles — those
// overstate exits badly because fills land 2 slots after decisions):
//  - Most coins spike in their first 2 slots and never come back: 38% already peak +15%
//    before a bot that fills 2 slots after deciding can buy. Sniping launches loses.
//  - Buying every coin whose real SOL reserve crosses 5 SOL also loses: the cross trade
//    itself is the spike, and the "instant completers" that make an oracle look
//    profitable complete before a buy can fill. Both were verified in the real sim.
//  - The edge that survives honest measurement is SELECTIVITY at launch: coins with at
//    least 10 distinct non-creator buyers within their first 20 slots. Those are the
//    launches real crowds pile into. The bot buys them small (0.1 SOL), then pyramids
//    (0.1 SOL adds on each +5% price step, up to 1.2 SOL) while they keep rising — so
//    losers stay small and runners get size — and exits on a 20% stop-loss, a trailing
//    stop that only arms at +200%, or a 300-slot age limit. No fixed take-profit: the
//    whole edge is the rare 3-10x runner, and a take-profit sells it.
//  - Reviser (2026-12-11): the builder's +4.50 SOL dev score rides on 2 lottery coins
//    (top +3.82, 2nd +2.57; ex-top-3 the bot loses -2.29 SOL) and stress copies lose
//    money 18/20 (median -2.93 SOL). Sweeps on the local sim showed: take-profit at
//    +30-100% DESTROYS value (the edge IS the rare runner); stricter entry (>=15
//    distinct buyers, 3 SOL stake) looks sturdier in the sim (+3.94, both halves
//    positive) BUT the real grade-local run gives only +1.57 SOL for it — the local
//    sim's fail-key model flatters it (without failed txs it drops to +1.63), so the
//    strict variant was REJECTED. The robust improvement that survives the real
//    grade is a shorter max hold: 300 -> 60 slots (held longer only while up >=50%),
//    which lifts wins 15 -> 29, cuts drawdown 0.178 -> 0.100, and halves the
//    ex-top-3 bleed (-2.29 -> -1.10 SOL). Everything else stays at the builder's
//    defaults. Dev grade (process driver) is the verdict — see the tracking file.
// One entry per coin per mode, ever. At most 5 positions. Fully deterministic: no clock,
// no randomness, iteration only over insertion-ordered maps fed by the batch stream.

import type { Batch, Bot, BotState, OrderInput, Pubkey } from './vendor/makefun-bot.ts';

export interface Params {
  /** Entry modes enabled. */
  earlyOn: boolean;
  dipOn: boolean;
  rqOn: boolean;
  /** Early entry: max age (slots since CreateEvent) at decision. */
  earlyMaxAge: number;
  /** Early entry: distinct non-creator buyers seen before entry, at least. */
  earlyMinBuyers: number;
  /** Early entry: total buy SOL seen before entry, at least. */
  earlyMinBuySol: number;
  /** Early entry: real SOL reserve window at decision. */
  earlyMinRqSol: number;
  earlyMaxRqSol: number;
  /** Early entry: price now at most this multiple of the create price. */
  earlyMaxMult: number;
  /** Dip entry: the early peak is measured over the first dipPeakSlots slots. */
  dipPeakSlots: number;
  /** Dip entry: price now at most this share of the early peak. */
  dipDrop: number;
  /** Dip entry: max age (slots) at decision. */
  dipMaxAge: number;
  /** Dip entry: real SOL reserve at decision, at least (so the order fits the cap). */
  dipMinRqSol: number;
  /** Dip entry: net buy SOL over the last dipFlowSlots slots, at least. */
  dipFlowSlots: number;
  dipMinFlowSol: number;
  /** Dip entry: distinct buyers seen before entry, at least. */
  dipMinBuyers: number;
  /** Reserve entry: buy the first time real SOL reaches rqEntrySol, provided the
   *  recent flow shows sustained buying (not a one-trade spike). */
  rqEntrySol: number;
  rqMinBuyers: number;
  rqFlowSlots: number;
  rqMinFlowSol: number;
  /** Reserve entry: only while the coin is this young (slots). 0 = no limit. */
  rqMaxAge: number;
  /** Reserve entry: price now at most this multiple of the create price. */
  rqMaxMult: number;
  /** Total SOL to put into one position. */
  stakeSol: number;
  /** First buy of a position (SOL). */
  initialSol: number;
  /** Each add-on buy (SOL). */
  addSol: number;
  /** Add only while the price is at least this far above the last buy's decision price. */
  addStep: number;
  /** Smallest single buy worth paying the tx fee for (SOL). */
  minBuySol: number;
  /** Slippage allowed on buys (bps); sells always go out at 10000. */
  buySlipBps: number;
  /** Exit when the position's sell value reaches this much over its cost (0 = off). */
  takeProfit: number;
  /** Exit when the position's sell value falls this far under its cost (fraction). */
  stopLoss: number;
  /** The trailing stop arms once value reached cost * (1 + trailArm). */
  trailArm: number;
  /** Exit on a fall of this fraction from the position's best value (once armed). */
  trail: number;
  /** Exit when the coin's real SOL falls this far under its peak (0 = off). Price
   *  pullbacks on a still-growing reserve are noise; a collapsing reserve is death. */
  rqTrail: number;
  /** Exit after holding this many slots (0 = no limit). */
  maxHold: number;
  /** The age limit does not apply while the position is up at least this much. */
  holdIfUp: number;
  /** Most positions open at once (<= caps.max_open_positions). */
  maxPositions: number;
}

export const DEFAULT_PARAMS: Params = {
  earlyOn: true,
  dipOn: false,
  rqOn: false,
  earlyMaxAge: 20,
  earlyMinBuyers: 10,
  earlyMinBuySol: 0.5,
  earlyMinRqSol: 0.5,
  earlyMaxRqSol: 40,
  earlyMaxMult: 1.6,
  dipPeakSlots: 20,
  dipDrop: 0.7,
  dipMaxAge: 600,
  dipMinRqSol: 3,
  dipFlowSlots: 30,
  dipMinFlowSol: 0.2,
  dipMinBuyers: 3,
  rqEntrySol: 5,
  rqMinBuyers: 5,
  rqFlowSlots: 30,
  rqMinFlowSol: 1,
  rqMaxAge: 0,
  rqMaxMult: 0,
  stakeSol: 1.2,
  initialSol: 0.1,
  addSol: 0.1,
  addStep: 0.05,
  minBuySol: 0.01,
  buySlipBps: 10000,
  takeProfit: 0,
  stopLoss: 0.2,
  trailArm: 2,
  trail: 0.3,
  rqTrail: 0,
  maxHold: 60,
  holdIfUp: 0.5,
  maxPositions: 5,
};

const LAMPORTS = 1e9;
const CURVE_FEE = 0.0125;

interface Tick {
  slot: number;
  buy: boolean;
  sol: number;
}

interface Coin {
  created: number | null;
  creator: string | null;
  createPrice: number;
  buyers: Set<string>;
  buySol: number;
  peak: number;
  peakSlot: number;
  earlyDone: boolean;
  dipDone: boolean;
  rqDone: boolean;
  ticks: Tick[];
}

interface Held {
  opened: number;
  peakValue: number;
  peakRq: number;
  invested: number;
  exiting: boolean;
  filled: boolean;
  lastAddPrice: number;
  tookTp: boolean;
}

export function createStrategy(p: Params = DEFAULT_PARAMS): Bot {
  const coins = new Map<Pubkey, Coin>();
  const held = new Map<Pubkey, Held>();

  const coinOf = (mint: Pubkey): Coin => {
    let c = coins.get(mint);
    if (c === undefined) {
      c = { created: null, creator: null, createPrice: 0, buyers: new Set(), buySol: 0, peak: 0, peakSlot: 0, earlyDone: false, dipDone: false, rqDone: false, ticks: [] };
      coins.set(mint, c);
    }
    return c;
  };

  /** Net recorded SOL (buys minus sells) over the last `w` slots. */
  const flow = (c: Coin, now: number, w: number): number => {
    let net = 0;
    for (let i = c.ticks.length - 1; i >= 0; i--) {
      const t = c.ticks[i]!;
      if (t.slot <= now - w) break;
      net += t.buy ? t.sol : -t.sol;
    }
    return net;
  };

  return {
    onBatch(state: BotState, batch: Batch): OrderInput[] {
      const now = batch.slot;
      const traded = new Set<Pubkey>();
      for (const e of batch.events) {
        if (e.event === 'CreateEvent') {
          const c = coinOf(e.mint);
          c.created = e.slot;
          c.creator = e.creator;
          c.createPrice = Number(e.virtual_quote_reserves) / Number(e.virtual_token_reserves);
          c.peak = c.createPrice;
          c.peakSlot = e.slot;
        } else if (e.event === 'TradeEvent') {
          const c = coinOf(e.mint);
          const sol = Number(e.sol_amount) / LAMPORTS;
          const price = Number(e.virtual_quote_reserves) / Number(e.virtual_token_reserves);
          if (e.is_buy) {
            c.buySol += sol;
            if (e.user !== c.creator) c.buyers.add(e.user);
          }
          c.ticks.push({ slot: e.slot, buy: e.is_buy, sol });
          if (c.created !== null && e.slot - c.created <= p.dipPeakSlots && price > c.peak) {
            c.peak = price;
            c.peakSlot = e.slot;
          }
          traded.add(e.mint);
        } else {
          coinOf(e.mint);
        }
      }
      // Prune old ticks (keep only what the dip flow window needs).
      const keep = Math.max(p.dipFlowSlots, p.rqFlowSlots, 5) + 5;
      for (const mint of traded) {
        const c = coins.get(mint)!;
        let cut = 0;
        while (cut < c.ticks.length && c.ticks[cut]!.slot <= now - keep) cut++;
        if (cut > 0) c.ticks.splice(0, cut);
      }
      const marks = new Map(batch.marks.map((m) => [m.mint, m] as const));
      const pendingByMint = new Map<Pubkey, number>();
      for (const po of state.pending.values()) pendingByMint.set(po.order.mint, (pendingByMint.get(po.order.mint) ?? 0) + 1);

      const orders: OrderInput[] = [];
      const cap = state.hello.caps.max_orders_per_batch;
      const tx = Number(state.txFeeLamports()) / LAMPORTS;

      // Sell value of a position in SOL, after curve fees and one tx fee.
      const sellValue = (mint: Pubkey, tokens: bigint): number => {
        const curve = state.curves.get(mint);
        if (curve === undefined) return 0;
        const mk = marks.get(mint);
        const vq = mk ? Number(mk.virtual_quote_reserves) : Number(curve.virtual_quote_reserves);
        const vt = mk ? Number(mk.virtual_token_reserves) : Number(curve.virtual_token_reserves);
        const t = Number(tokens);
        return ((t * vq) / (vt + t) / LAMPORTS) * (1 - CURVE_FEE) - tx;
      };

      // Exits first: take-profit, stop-loss, trailing stop, age limit.
      for (const [mint, h] of held) {
        const pos = state.positions.get(mint);
        const curve = state.curves.get(mint);
        if (pos === undefined) {
          if (!pendingByMint.has(mint)) {
            held.delete(mint);
            if (!h.filled) {
              const c = coinOf(mint);
              c.earlyDone = false;
              c.dipDone = false;
              c.rqDone = false;
            }
          }
          continue;
        }
        h.filled = true;
        if (curve === undefined || curve.complete) continue;
        const value = sellValue(mint, pos.token_amount);
        const cost = Number(pos.cost_lamports) / LAMPORTS;
        if (value > h.peakValue) h.peakValue = value;
        const rqSol = Number(curve.real_quote_reserves) / LAMPORTS;
        if (rqSol > h.peakRq) h.peakRq = rqSol;
        let exit = h.exiting;
        if (!exit && cost > 0 && p.takeProfit > 0 && !h.tookTp && value >= cost * (1 + p.takeProfit)) {
          // Take profit on the whole position: the pops that pay are the fast ones.
          exit = true;
          h.tookTp = true;
        }
        if (!exit && cost > 0 && value < cost * (1 - p.stopLoss)) exit = true;
        if (!exit && cost > 0 && h.peakValue >= cost * (1 + p.trailArm) && value < h.peakValue * (1 - p.trail)) exit = true;
        if (!exit && p.rqTrail > 0 && h.peakRq > 0 && rqSol < h.peakRq * (1 - p.rqTrail)) exit = true;
        if (!exit && p.maxHold > 0 && now - h.opened > p.maxHold && value < cost * (1 + p.holdIfUp)) exit = true;
        if (!exit) continue;
        h.exiting = true;
        let sellPending = false;
        for (const po of state.pending.values()) if (po.order.mint === mint && po.order.side === 'sell') sellPending = true;
        if (sellPending) continue;
        if (orders.length >= cap) break;
        orders.push({ side: 'sell', mint, token_amount: pos.token_amount, max_slippage_bps: 10_000 });
      }

      // Entries and add-ons.
      let free = Number(state.freeCashLamports()) / LAMPORTS;
      let slotsLeft = Math.min(p.maxPositions, state.hello.caps.max_open_positions) - state.committedPositionCount();
      for (const mint of traded) {
        if (orders.length >= cap) break;
        const curve = state.curves.get(mint);
        if (curve === undefined || curve.complete) continue;
        if (pendingByMint.has(mint)) continue;
        const c = coins.get(mint)!;
        const h = held.get(mint);
        const price = Number(curve.virtual_quote_reserves) / Number(curve.virtual_token_reserves);
        const rqSol = Number(curve.real_quote_reserves) / LAMPORTS;
        let want: number;
        let isNew = false;
        if (h === undefined) {
          if (slotsLeft <= 0) continue;
          const age = c.created === null ? 1e9 : now - c.created;
          let ok = false;
          let mode: 'early' | 'dip' | 'rq' | null = null;
          if (p.earlyOn && !c.earlyDone && age <= p.earlyMaxAge) {
            if (
              c.buyers.size >= p.earlyMinBuyers &&
              c.buySol >= p.earlyMinBuySol &&
              rqSol >= p.earlyMinRqSol &&
              rqSol <= p.earlyMaxRqSol &&
              (c.createPrice <= 0 || price <= c.createPrice * p.earlyMaxMult)
            ) {
              ok = true;
              mode = 'early';
            }
          }
          if (!ok && p.rqOn && !c.rqDone) {
            if (
              rqSol >= p.rqEntrySol &&
              c.buyers.size >= p.rqMinBuyers &&
              flow(c, now, p.rqFlowSlots) >= p.rqMinFlowSol &&
              (p.rqMaxAge <= 0 || age <= p.rqMaxAge) &&
              (p.rqMaxMult <= 0 || c.createPrice <= 0 || price <= c.createPrice * p.rqMaxMult)
            ) {
              ok = true;
              mode = 'rq';
            }
          }
          if (!ok && p.dipOn && !c.dipDone && age <= p.dipMaxAge && age > p.dipPeakSlots) {
            if (
              c.peak > 0 &&
              price <= c.peak * p.dipDrop &&
              rqSol >= p.dipMinRqSol &&
              c.buyers.size >= p.dipMinBuyers &&
              flow(c, now, p.dipFlowSlots) >= p.dipMinFlowSol
            ) {
              ok = true;
              mode = 'dip';
            }
          }
          if (!ok || mode === null) continue;
          if (mode === 'early') c.earlyDone = true;
          else if (mode === 'dip') c.dipDone = true;
          else c.rqDone = true;
          want = Math.min(p.initialSol, p.stakeSol);
          isNew = true;
        } else {
          // Pyramid only while the price stepped up from the last add.
          if (h.exiting || !h.filled || h.invested >= p.stakeSol - p.minBuySol) continue;
          const pos = state.positions.get(mint);
          if (pos === undefined) continue;
          if (price < h.lastAddPrice * (1 + p.addStep)) continue;
          want = Math.min(p.addSol, p.stakeSol - h.invested);
        }
        const capSol = Math.floor(Number(state.maxBuyLamports(mint))) / LAMPORTS;
        let amount = Math.min(capSol, want);
        if (amount > free - tx) amount = free - tx;
        if (amount < p.minBuySol) continue;
        orders.push({ side: 'buy', mint, quote_lamports: BigInt(Math.floor(amount * LAMPORTS)), max_slippage_bps: p.buySlipBps });
        free -= amount + tx;
        if (isNew) {
          held.set(mint, { opened: now, peakValue: 0, peakRq: 0, invested: amount, exiting: false, filled: false, lastAddPrice: price, tookTp: false });
          slotsLeft--;
        } else {
          h.invested += amount;
          h.lastAddPrice = price;
        }
      }
      return orders;
    },
  };
}
