import type { BetAction, BetQuote, Bettor, Round } from './betting.js'
import type { Card } from './cards.js'
import type { Pot } from './pots.js'
import type { Lock, Policy, Quote } from './special.js'

export const LEGACY_RULES = 'gdd-1.3/ordinary-1'
export const RULES = 'gdd-1.3/ordinary-2'
export const SCHEMA = 1
const positions = {
  9: ['BTN', 'SB', 'BB', 'UTG', 'UTG+1', 'MP', 'LJ', 'HJ', 'CO'],
  12: ['BTN', 'SB', 'BB', 'UTG', 'UTG+1', 'UTG+2', 'MP', 'MP+1', 'MP+2', 'LJ', 'HJ', 'CO'],
} as const
export function positionsFor(count: number) {
  if (count !== 9 && count !== 12) throw new RangeError('TABLE_SIZE')
  return positions[count]
}
export type Scope = { saveId: string; mode: 'free' | 'career'; handId: string }
export type Identity = Scope & { seat: number; playerId: string }
export type Setup = Scope & {
  sessionId: string
  gameDay?: number
  humanSeat: number
  smallBlind: number
  bigBlind: number
  special?: boolean
  trackEV?: boolean
  players: { playerId: string; stack: number; reserve?: number }[]
}
export type Mask = 'none' | 'left' | 'right' | 'both'
export type Action = BetAction | { type: 'reveal'; mask: Mask } | { type: 'show' } | { type: 'muck'; confirmed?: boolean }
  | { type: 'straddle'; accept: boolean } | { type: 'rit'; accept: boolean } | { type: 'insurance'; cover: number } | { type: 'runout' }
export type Command = Scope & {
  commandId: string
  expectedRevision: number
  promptId: string
  seat: number
  action: Action
}
export type Receipt =
  | { ok: true; revision: number; duplicate: boolean }
  | { ok: false; error: string }

export type Legal = { promptId: string; expectedRevision: number } & (
  | ({ kind: 'betting' } & BetQuote)
  | { kind: 'showdown'; types: ['show', 'muck']; muckNeedsConfirmation: boolean }
  | { kind: 'uncontested'; types: ['reveal']; masks: Mask[] }
  | { kind: 'straddle'; types: ['straddle']; amount: number }
  | { kind: 'rit'; types: ['rit'] }
  | ({ kind: 'insurance'; types: ['insurance'] } & Quote)
  | { kind: 'runout'; types: ['runout'] }
)
export type Street = 'preflop' | 'flop' | 'turn' | 'river'
export type Phase = Legal['kind'] | 'completed'
export type Seat = Bettor & {
  returned: number
  hole: Card[]
  shown: [Card | null, Card | null]
  mucked: boolean
}
export type Result = {
  seats: { start: number; grossPaid: number; returned: number; won: number; net: number; end: number; allInEV?: number }[]
  pots: (Pot & { potId: number; runIndex: 0 | 1; awards: number[] })[]
  insurance?: Policy & { payout: number; net: number }
}
export type PublicEvent =
  | { type: 'Blind'; seat: number; paid: number }
  | { type: 'Straddle'; seat: number; paid: number }
  | { type: 'Runs'; count: 1 | 2 }
  | { type: 'Dealt' }
  | { type: 'Action'; seat: number; move: BetAction['type']; paid: number; to: number; street: Street }
  | { type: 'Board'; card: Card; street: Street; runIndex?: 1 }
  | { type: 'Refund'; seat: number; amount: number }
  | { type: 'Reveal'; seat: number; cards: Seat['shown']; forced: boolean }
  | { type: 'Muck'; seat: number }
  | { type: 'Award'; potId: number; seat: number; amount: number; runIndex?: 1 }
  | { type: 'HandCompleted' }
export type Event = PublicEvent & { eventSeq: number; revision: number }
export type State = {
  config: Setup
  deck: Card[]
  button: number
  cursor: number
  burns: Card[]
  board: Card[]
  board2?: Card[]
  shared?: number
  rit?: { revision: number; seats: number[]; answers: Record<number,boolean> }
  lock?: Lock
  offer?: Quote
  policy?: Policy
  seats: Seat[]
  round: Round
  street: Street
  phase: Phase
  actor: number | null
  queue: number[]
  pots: Pot[]
  result: Result | null
  revision: number
  events: Event[]
}
export type Snapshot = {
  rulesVersion: typeof RULES | typeof LEGACY_RULES
  schemaVersion: typeof SCHEMA
  opening: { config: Setup; button: number; deck: Card[] }
  state: State
  commands: Command[]
}
export function scope(c: Scope): Scope {
  return { saveId: c.saveId, mode: c.mode, handId: c.handId }
}
export function sameScope(a: Scope, b: Scope): boolean {
  return a.saveId === b.saveId && a.mode === b.mode && a.handId === b.handId
}
export function at(seat: number, delta: number, count: number): number {
  return (seat + delta + count) % count
}
export function assertSeat(n: number, count: number): void {
  if (!Number.isInteger(n) || n < 0 || n >= count) throw new RangeError('INVALID_SEAT')
}
export const id = (s: unknown): s is string => typeof s === 'string' && !!s.trim()
export function validate(c: Setup) {
  if (![c.saveId, c.handId, c.sessionId].every(id) || !['career','free'].includes(c.mode) ||
      (c.gameDay !== undefined && (!Number.isSafeInteger(c.gameDay) || c.gameDay < 0))) {
    throw new RangeError('INVALID_SCOPE')
  }
  if (!Array.isArray(c.players)) throw new RangeError('TABLE_SIZE')
  const seats = positionsFor(c.players.length)
  assertSeat(c.humanSeat, seats.length)
  if (c.special !== undefined && typeof c.special !== 'boolean') throw new RangeError('INVALID_SPECIAL')
  if (c.trackEV !== undefined && typeof c.trackEV !== 'boolean') throw new RangeError('INVALID_TRACK_EV')
  if (![c.smallBlind,c.bigBlind].every(n => Number.isSafeInteger(n) && n > 0) || c.smallBlind > c.bigBlind) {
    throw new RangeError('INVALID_BLINDS')
  }
  const players = new Set<string>()
  let total = 0
  for (const p of c.players) {
    if (!p || !id(p.playerId) || players.has(p.playerId)) throw new RangeError('INVALID_PLAYER')
    if (p.reserve !== undefined && (!Number.isSafeInteger(p.reserve) || p.reserve < 0)) throw new RangeError('INVALID_RESERVE')
    players.add(p.playerId)
    total += p.stack
    if (!Number.isSafeInteger(p.stack) || p.stack < 1 || !Number.isSafeInteger(total)) throw new RangeError('INVALID_STACK')
  }
}
