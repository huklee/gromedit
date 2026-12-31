// The icons of the editor: a path in a box of 24.
const PATH = {
  back: 'M15 5l-7 7 7 7', more: 'M5 12h.01M12 12h.01M19 12h.01', x: 'M6 6l12 12M18 6L6 18', play: '<path class="f" d="M8 5v14l11-7z"/>', pause: '<path class="f" d="M7 5h3v14H7zM14 5h3v14h-3z"/>',
  hist: 'M12 8v4l3 2M12 4a8 8 0 100 16 8 8 0 000-16z', undo: 'M8 5L4 9l4 4M4 9h10a5 5 0 010 10h-4', redo: 'M16 5l4 4-4 4M20 9H10a5 5 0 000 10h4', full: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5', plus: 'M12 6v12M6 12h12', minus: 'M6 12h12',
  add: 'M4 5h16v14H4zM12 9v6M9 12h6', text: 'M5 7V5h14v2M12 5v14M9 19h6', music: 'M9 18V6l10-2v12M9 18a2.5 2.5 0 11-5 0 2.5 2.5 0 015 0zM19 16a2.5 2.5 0 11-5 0 2.5 2.5 0 015 0z', bell: 'M4 10v4h4l5 4V6L8 10zM16 9a4 4 0 010 6M18.5 6.5a8 8 0 010 11',
  split: 'M12 3v18M8 7H4v10h4M16 7h4v10h-4', speed: 'M4 17a8.5 8.5 0 1116 0M12 15l4-5', volume: 'M4 10v4h4l5 4V6L8 10zM17 9.5v5', trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13', copy: 'M9 9h11v11H9zM15 9V4H4v11h5', swap: 'M4 8h14l-3-3M20 16H6l3 3',
  zoom: 'M11 4a7 7 0 100 14 7 7 0 000-14zM16 16l4 4M11 8v6M8 11h6', sun: 'M12 8a4 4 0 100 8 4 4 0 000-8zM12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6L7 7M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4', label: 'M4 6h16v8H4zM4 18h9', ice: 'M4 4h16v16H4zM9 9v6M15 9v6', chat: 'M4 5h16v11H10l-5 4v-4H4z', clock: 'M12 4a8 8 0 100 16 8 8 0 000-16zM12 8v4l3 2', board: 'M4 5h7v6H4zM13 5h7v6h-7zM4 13h7v6H4zM13 13h7v6h-7z', script: 'M4 6h16M4 10h16M4 14h10M4 18h13',
};
export const icon = n => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${PATH[n][0] === '<' ? PATH[n] : `<path d="${PATH[n]}"/>`}</svg>`;
