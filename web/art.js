import { portrait } from './portraits.js'

export const names = ['Me', 'Felix', 'Lumi', 'Bandit', 'Pip', 'Nova', 'Moss', 'Bao', 'Yuki', 'Finn', 'Otis', 'Peach', 'Rex', 'Koko', 'Hazel', 'Archie']
const regulars = [
  'Aya','Kit','Onyx','Cole','Nina','Lyle','Mika','Fern','Theo','Juno',
  'Bruno','Alba','Beau','Wren','Niko','Maple','Rio','Echo','Jade','Tim',
  'Kai','Robin','Milo','Sky','June','Levi','Remy','Dale','Mina','Reed',
  'Ivy','Hugo','Flo','Tess','Leon','Yara','Max','Ren','Taro','Eli',
  'Atlas','Drew','Joy','Rain','Leo','Frost','Owen','Liv','Dawn','Paz',
]
export const name = id => id.startsWith('c') ? regulars[Number(id.slice(1))-1] : names[Number(id.slice(1))]
export const avatar = (id, mood) => `<span class="avatar">${portrait(id, mood)}</span>`

const paths = {
  bank: 'M3 8l9-5 9 5v1H3z M5 12v6m4-6v6m6-6v6m4-6v6M3 21h18',
  lobby: 'M4.7 3h4a1.6 1.6 0 0 1 1.6 1.6v4a1.6 1.6 0 0 1-1.6 1.6h-4A1.6 1.6 0 0 1 3 8.6v-4A1.6 1.6 0 0 1 4.7 3ZM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  tempo: 'M12 3a9 9 0 1 1-.01 0M12 7v5l3.5 2',
  step: 'm5 4 11 8-11 8ZM19 4v16',
  chart: 'M3 4v16h18M7 15l4-5 4 2 6-7',
  table: 'M8 5 5 4a2 2 0 0 0-2.5 1.5L.8 16a2 2 0 0 0 1.6 2.3l2.6.5 M9 5l10-2a2 2 0 0 1 2.3 1.6L23 17a2 2 0 0 1-1.6 2.2l-10 2a2 2 0 0 1-2.3-1.7L7.3 7.3A2 2 0 0 1 9 5Z M14.5 9l-2 3.5 3 2.5 2-3.5Z',
  log: 'M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2Z M8 8h8M8 12h8M8 16h5',
  history: 'M3 12a9 9 0 1 1 3 6.7M3 5v7h6m3-5v5l3 2',
  group: 'M13 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM2 20v-1a6 5 0 0 1 6-5h2a6 5 0 0 1 6 5v1M17 4a4 4 0 0 1 0 8m1 2a6 5 0 0 1 4 5v1',
  save: 'M3 6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z M3 10h18',
  settings: 'M3 6h4m4 0h10M3 12h10m4 0h4M3 18h4m4 0h10M7 6a2 2 0 1 0 4 0 2 2 0 0 0-4 0m6 6a2 2 0 1 0 4 0 2 2 0 0 0-4 0m-6 6a2 2 0 1 0 4 0 2 2 0 0 0-4 0',
  full: 'M3 9V4h5m8 0h5v5m0 6v5h-5m-8 0H3v-5',
  exit: 'M8 4v5H3m18 0h-5V4M3 15h5v5m8 0v-5h5',
  help: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM9 9a3 3 0 1 1 5.2 2c-1 1-2.2 1-2.2 3m0 3h.01',
  smile: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM8 14q4 5 8 0M9 9v1m6-1v1',
  chat: 'M21 11a9 8 0 0 1-9 8q-2 0-4-.8L3 20l1.4-4.6A9 8 0 1 1 21 11ZM8 11h.1m3.9 0h.1m3.9 0h.1',
  right: 'M5 12h14m-6-6 6 6-6 6', next: 'M6 6l7 6-7 6M17 6v12',
  chevron: 'm9 5 7 7-7 7', close: 'M6 6l12 12M6 18 18 6', check: 'M4 13l5 5L20 6',
  pen: 'M4 16 16 4l4 4-12 12H4zM14 6l4 4',
  chips: 'M19 6c0 4-15 4-15 0s15-4 15 0v5c0 4-15 4-15 0V6m0 5v5c0 4 15 4 15 0v-5',
  pause: 'M8 5v14m8-14v14', play:'M6 4l13 8L6 20z', plus:'M5 12h14M12 5v14', minus:'M5 12h14',
}
export const icon = type => `<svg class="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="${paths[type]}"/></svg>`
export const mark = `<svg viewBox="0 0 44 48" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M22 1C16 10 2 16 2 27c0 11 13 15 18 6-1 6-3 10-7 13h18c-4-3-6-7-7-13 5 9 18 5 18-6C42 16 28 10 22 1ZM22 13l-6 10 6 9 6-9Z"/></svg>`

const suits = {
  s: 'M12 1C9 6 1 9 1 15c0 6 7 8 10 3-.4 3-1.6 4-3 5h8c-1.4-1-2.6-2-3-5 3 5 10 3 10-3C23 9 15 6 12 1Z',
  h: 'M12 22C10 19 1 13 1 7.5 1 1 9 0 12 5c3-5 11-4 11 2.5C23 13 14 19 12 22Z',
  d: 'M12 .5 22 12 12 23.5 2 12Z',
  c: 'M12 1a5.8 5.8 0 0 0-4 10A5.4 5.4 0 1 0 11 18q-.5 3-3.5 5h9q-3-2-3.5-5a5.4 5.4 0 1 0 3-7A5.8 5.8 0 0 0 12 1Z',
}
export const face = c => c[0] === 'T' ? '10' : c[0]
export const suit = c => `<svg viewBox="0 0 24 24" fill="currentColor"><path d="${suits[c[1]]}"/></svg>`
export const plain = c => c ? face(c) + ({ s:'♠', c:'♣', h:'♥', d:'♦' })[c[1]] : '·'
export function card(c) {
  if (!c) return `<i class="card back">${mark}</i>`
  return `<i aria-label="${plain(c)}" class="card suit-${c[1]}"><b>${face(c)}</b>${suit(c)}</i>`
}
export const pip = c => c ? `<b class="pip suit-${c[1]}">${face(c)}${suit(c)}</b>` : ''
export const chip = '<i class="chip" aria-hidden="true"></i>'
