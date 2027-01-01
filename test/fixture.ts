import assert from 'node:assert/strict'
import { standardDeck } from '#engine/cards'
import { testHand, type Hand } from '#engine/engine'
import { scope, type Setup, type Identity, type Action, type Command } from '#engine/model'

export const fixture = (overrides: Partial<Setup> = {}): Setup => ({
  saveId: 'test-1', mode: 'free', handId: 'hand-1', sessionId: 'session-1',
  humanSeat: 0, smallBlind: 50, bigBlind: 100,
  players: Array.from({ length: 9 }, (_, i) => ({ playerId: 'player-' + i, stack: 2000 })),
  ...overrides,
})

export function h01Deck() {
  const prefix = 'Ks Qs Js Ts 9s 8s 7s 6s As Kh Qh Jh Th 9h 8h 7h 6h Ah 2c 2d 4h 7c 3c 9d 4c Jc'.split(' ')
  return prefix.concat(standardDeck().filter(c => !prefix.includes(c)))
}

export function table(stacks: Record<number, number> = {}, humanSeat = 0) {
  const cfg = fixture({ humanSeat })
  for (const [seat, stack] of Object.entries(stacks)) cfg.players[+seat].stack = stack
  return testHand(cfg, 0, h01Deck())
}

export function identity(seat: number, cfg: Setup = fixture()): Identity {
  return { ...scope(cfg), seat, playerId: cfg.players[seat].playerId }
}

export function command(h: Hand, action: Action, cfg = fixture()): Command {
  const prompt = h.current
  assert.ok(prompt && h.actor !== null)
  return { ...scope(cfg), seat: h.actor, expectedRevision: prompt.expectedRevision,
    promptId: prompt.promptId, action, commandId: 'c-' + prompt.expectedRevision }
}

export function play(h: Hand, action: Action, seat = h.actor, cfg = fixture()) {
  assert.equal(h.actor, seat)
  const c = command(h, action, cfg)
  assert.deepEqual(h.submit(identity(c.seat,cfg), c), { ok: true, revision: c.expectedRevision + 1, duplicate: false })
  return c
}

export function fold(h: Hand, count: number) {
  for (let i = 0; i < count; i++) play(h, { type: 'fold', confirmed: true })
}

export function passive(h: Hand): Action {
  const q = h.current
  assert.ok(q)
  if (q.kind === 'showdown') return { type: 'show' }
  if (q.kind === 'uncontested') return { type: 'reveal', mask: 'none' }
  assert.equal(q.kind, 'betting')
  return q.owed ? { type: 'call' } : { type: 'check' }
}
