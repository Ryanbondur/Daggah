/**
 * Inline SVG glyphs. One stroke weight, cream and gold on dark stone,
 * drawn to stay readable inside a ~44px round button.
 *
 * Meanings:
 * - bag: inventory
 * - settings: options (cog)
 * - anvil: Arsenal forge (loadouts, craft, sets)
 * - swap: exchange two gear kits
 * - swords: fight (hilts and pommels, not scissors)
 * - hero: character sheet
 * - crown: rank or season
 * - shield: defense or a gear set
 * - quest: quest list
 * - retreat: tent, return to camp from a fight or dungeon
 * - skip: jump to the end of a watched fight
 */

const stroke = 'stroke="#14110f" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"';

export const ICON = {
  camp: `<svg viewBox="0 0 32 32"><path d="M16 4c1 5 7 8 7 15a7 7 0 0 1-14 0c0-3 2-5 3-7 1 2 2 3 3 3 0-4-1-7 1-11z" fill="#f08a24" ${stroke}/><path d="M16 15c1 3 4 4 4 8a4 4 0 0 1-8 0c0-2 1-3 2-4 1 1 1 1 2 1z" fill="#ffd36b" ${stroke}/><path d="M6 28l20-3M26 28L6 25" ${stroke} fill="none" stroke="#6b4a2c"/></svg>`,
  /** Crossed swords. translate(0 0.65) centers the rotated ink box (center y 15.35) in the viewBox. */
  swords: `<svg viewBox="0 0 32 32"><g transform="translate(0 0.65)"><g ${stroke}><g transform="rotate(-40 16 16)"><path d="M14.7 2.8h2.6L16.5 17.2h-1z" fill="#f4f0e6" stroke-width="1.6"/><rect x="11.3" y="16.6" width="9.4" height="2.5" rx="0.5" fill="#e2b15a" stroke-width="1.5"/><rect x="14.8" y="18.9" width="2.4" height="5.4" rx="0.4" fill="#6b4a2c" stroke-width="1.4"/><circle cx="16" cy="25.8" r="1.7" fill="#e2b15a" stroke-width="1.4"/></g><g transform="rotate(40 16 16)"><path d="M14.7 2.8h2.6L16.5 17.2h-1z" fill="#e4e0d4" stroke-width="1.6"/><rect x="11.3" y="16.6" width="9.4" height="2.5" rx="0.5" fill="#e2b15a" stroke-width="1.5"/><rect x="14.8" y="18.9" width="2.4" height="5.4" rx="0.4" fill="#6b4a2c" stroke-width="1.4"/><circle cx="16" cy="25.8" r="1.7" fill="#e2b15a" stroke-width="1.4"/></g></g></g></svg>`,
  skull: `<svg viewBox="0 0 32 32"><path d="M16 4c-6 0-10 4-10 10 0 3 1 5 3 6v5h4v-3h2v3h2v-3h2v3h4v-5c2-1 3-3 3-6 0-6-4-10-10-10z" fill="#d6d2c4" ${stroke}/><circle cx="11.5" cy="14" r="2.6" fill="#14110f"/><circle cx="20.5" cy="14" r="2.6" fill="#14110f"/><path d="M16 17l-1.5 3h3z" fill="#14110f"/></svg>`,
  boss: `<svg viewBox="0 0 32 32"><path d="M5 4c1 6 3 8 7 9M27 4c-1 6-3 8-7 9" fill="none" stroke="#14110f" stroke-width="5" stroke-linecap="round"/><path d="M5 4c1 6 3 8 7 9M27 4c-1 6-3 8-7 9" fill="none" stroke="#cbb88a" stroke-width="2.4" stroke-linecap="round"/><path d="M16 8c-5 0-8 3-8 8 0 2 1 4 2 5v5h3v-2h2v2h2v-2h2v2h3v-5c1-1 2-3 2-5 0-5-3-8-8-8z" fill="#d6d2c4" ${stroke}/><circle cx="12.5" cy="17" r="2.2" fill="#c8301f"/><circle cx="19.5" cy="17" r="2.2" fill="#c8301f"/></svg>`,
  portal: `<svg viewBox="0 0 32 32"><ellipse cx="16" cy="16" rx="9" ry="12" fill="#1b4fd1" stroke="#0a1c52" stroke-width="3"/><ellipse cx="16" cy="16" rx="5" ry="8" fill="#7fc3ff" opacity=".85"/></svg>`,
  chat: `<svg viewBox="0 0 32 32"><path d="M5 6.5h22v13.5H14.2L8.2 25.2v-5.2H5z" fill="#e8e0d0" ${stroke}/><circle cx="11" cy="13.2" r="1.45" fill="#14110f"/><circle cx="16" cy="13.2" r="1.45" fill="#14110f"/><circle cx="21" cy="13.2" r="1.45" fill="#14110f"/></svg>`,
  /** Inventory — rounded pack with a flap, not a box or a pair of arrows. */
  bag: `<svg viewBox="0 0 32 32"><path d="M11 14.2c-2 .8-3.2 2.6-3.2 5.2" fill="none" stroke="#f3ead8" stroke-width="2" stroke-linecap="round"/><path d="M21 14.2c2 .8 3.2 2.6 3.2 5.2" fill="none" stroke="#f3ead8" stroke-width="2" stroke-linecap="round"/><path d="M8.4 13.4c.5-4.6 3.4-7 7.6-7s7.1 2.4 7.6 7v2.4H8.4z" fill="#e6cc96" ${stroke}/><path d="M7.2 15.2h17.6c.2 1.6.2 3.2 0 4.6-1.8 6.4-15.8 6.4-17.6 0-.2-1.4-.2-3 0-4.6z" fill="#c9a36a" ${stroke}/><path d="M11.4 19.2h9.2v4.2c0 .9-1.4 1.6-2.6 1.6h-4c-1.2 0-2.6-.7-2.6-1.6z" fill="#e6cc96" stroke="#14110f" stroke-width="1.5" stroke-linejoin="round"/><rect x="14.1" y="14.8" width="3.8" height="2.5" rx="0.5" fill="#f3d78a" stroke="#14110f" stroke-width="1.2"/></svg>`,
  /** Rank or season marker. Not the hero sheet. */
  crown: `<svg viewBox="0 0 32 32"><path d="M5 24l-1-14 7 6 5-9 5 9 7-6-1 14z" fill="#e6d7a4" ${stroke}/><path d="M5 24h22v3H5z" fill="#8a8272" ${stroke}/><circle cx="11" cy="12.5" r="1.1" fill="#e2b15a"/><circle cx="16" cy="8.2" r="1.15" fill="#e2b15a"/><circle cx="21" cy="12.5" r="1.1" fill="#e2b15a"/></svg>`,
  /** Defense or a gear set. Plain boss, not a cross. */
  shield: `<svg viewBox="0 0 32 32"><path d="M16 3.5 27 8v8.2c0 6.2-4.6 10.4-11 12.3C9.6 26.6 5 22.4 5 16.2V8z" fill="#e4ddd0" ${stroke}/><path d="M16 7.2 23.2 10v6.4c0 4.2-3 7.2-7.2 8.6-4.2-1.4-7.2-4.4-7.2-8.6V10z" fill="#4a4658" ${stroke}/><circle cx="16" cy="15.2" r="2.3" fill="#e2b15a" stroke="#14110f" stroke-width="1.5"/></svg>`,
  /** Character sheet. translate(0 -0.7) centers the bust (ink center y 16.7). */
  hero: `<svg viewBox="0 0 32 32"><g transform="translate(0 -0.7)"><path d="M5.2 27.2c1.5-5.6 4.6-8.2 10.8-8.2s9.3 2.6 10.8 8.2v1.2H5.2z" fill="#e4ddd0" ${stroke}/><path d="M16 20.4v5.6" stroke="#e2b15a" stroke-width="1.8" stroke-linecap="round"/><circle cx="16" cy="11.4" r="5.5" fill="#f0d2b0" ${stroke}/><path d="M10.7 11.6c.3-4.2 2.5-6.6 5.3-6.6s5 2.4 5.3 6.6c-.7-2-2.4-3.2-5.3-3.2s-4.6 1.2-5.3 3.2z" fill="#2c2824" stroke="#14110f" stroke-width="1.5" stroke-linejoin="round"/></g></svg>`,
  /** Settings. */
  settings: `<svg viewBox="0 0 32 32"><path d="M14.72 6.99 L15.17 2.83 L16.83 2.83 L17.28 6.99 L21.46 8.72 L24.73 6.1 L25.9 7.27 L23.28 10.54 L25.01 14.72 L29.17 15.17 L29.17 16.83 L25.01 17.28 L23.28 21.46 L25.9 24.73 L24.73 25.9 L21.46 23.28 L17.28 25.01 L16.83 29.17 L15.17 29.17 L14.72 25.01 L10.54 23.28 L7.27 25.9 L6.1 24.73 L8.72 21.46 L6.99 17.28 L2.83 16.83 L2.83 15.17 L6.99 14.72 L8.72 10.54 L6.1 7.27 L7.27 6.1 L10.54 8.72 Z" fill="#e6e0d2" ${stroke}/><circle cx="16" cy="16" r="3.5" fill="#2a2632" stroke="#14110f" stroke-width="1.8"/></svg>`,
  /**
   * Arsenal — anvil. Ink box is y 9.2–28.7 (center 18.95); translate(0 -2.95)
   * puts that center on the viewBox center so the disc does not sit low.
   */
  anvil: `<svg viewBox="0 0 32 32"><g transform="translate(0 -2.95)"><path d="M2.6 17.2 7 13.2h6.2L15 9.2h9.2l2.6 4H29.4v4.6H22v3.6h-10v-3.6H6.2z" fill="#e4ddd0" ${stroke}/><path d="M15.4 10h8.2" stroke="#e2b15a" stroke-width="1.8" stroke-linecap="round"/><path d="M6.6 23.4h18.8v3.2c0 1.2-1.2 2.1-2.7 2.1H9.3c-1.5 0-2.7-.9-2.7-2.1z" fill="#cfc6b4" ${stroke}/></g></svg>`,
  /** Swap two saved kits. Two opposed arrows, not a refresh ring. */
  swap: `<svg viewBox="0 0 32 32"><path d="M3.6 8.4h12.6V5.8L25.6 10.4 16.2 15v-2.6H3.6z" fill="#f4eee2" stroke="#14110f" stroke-width="1.7" stroke-linejoin="round"/><path d="M28.4 20.6H15.8v-2.6L6.4 22.6 15.8 27.2v-2.6h12.6z" fill="#e2b15a" stroke="#14110f" stroke-width="1.7" stroke-linejoin="round"/></svg>`,
  lock: `<svg viewBox="0 0 32 32"><rect x="7" y="14" width="18" height="13" rx="2" fill="#8a8272" ${stroke}/><path d="M11 14v-3a5 5 0 0 1 10 0v3" fill="none" ${stroke}/></svg>`,
  check: `<svg viewBox="0 0 32 32"><path d="M6 17l7 7 13-15" fill="none" stroke="#2f9e44" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  star: `<svg viewBox="0 0 32 32"><path d="M16 3.2 19.6 11l8.2.8-6.2 5.4 1.8 8-7.4-4.2-7.4 4.2 1.8-8L4.2 11.8 12.4 11z" fill="currentColor" ${stroke}/></svg>`,
  droplet: `<svg viewBox="0 0 32 32"><path d="M16 3c5 7 9 11 9 16a9 9 0 0 1-18 0c0-5 4-9 9-16z" fill="#8a4bff" stroke="#2a0e63" stroke-width="2.4"/><path d="M12 18a4 4 0 0 0 3 4" stroke="#d9bfff" stroke-width="2" fill="none" stroke-linecap="round"/></svg>`,
  hex: `<svg viewBox="0 0 32 32"><path d="M16 2l12 7v14l-12 7L4 23V9z" fill="#4d4a56" stroke="#14110f" stroke-width="2.4"/><path d="M16 5.500l9 5.200v10.600l-9 5.200-9-5.200V10.700z" fill="#2c2a33"/></svg>`,
  wings: `<svg viewBox="0 0 120 40"><path d="M60 22c-8-12-26-16-50-12 8 3 12 8 14 12-6 0-12 2-18 6 14-2 26 0 36 6 4-6 10-9 18-12z" fill="#7d7766" opacity=".55"/><path d="M60 22c8-12 26-16 50-12-8 3-12 8-14 12 6 0 12 2 18 6-14-2-26 0-36 6-4-6-10-9-18-12z" fill="#7d7766" opacity=".55"/></svg>`,
  /** Ascended Seal — wax/obsidian stamp for Nightscar premium entry. */
  seal: `<svg viewBox="0 0 32 32"><circle cx="16" cy="16" r="12" fill="#3a1a28" stroke="#14110f" stroke-width="2.2"/><circle cx="16" cy="16" r="8.5" fill="#8b1e3d" stroke="#f0c27a" stroke-width="1.6"/><path d="M16 9.5l1.6 4.2 4.4.2-3.4 2.9 1.1 4.3L16 18.8l-3.7 2.3 1.1-4.3-3.4-2.9 4.4-.2z" fill="#f0c27a"/></svg>`,
  /**
   * Leave a fight or dungeon and return to camp. Wide A-frame, like the Camp
   * nav tent: cream canvas, gold right face, a large dark doorway, gold ground.
   * Ink box is x 3–29, y 5.6–26.4, so its center is the viewBox center.
   */
  retreat: `<svg viewBox="0 0 32 32"><path d="M16 5.6 3.8 23.4h24.4z" fill="#f4eee2"/><path d="M16 7 26.2 22.2H16z" fill="#e2b15a"/><path d="M10.6 23.4 12.2 12.2h7.6l1.6 11.2z" fill="#14110f"/><path d="M16 5.6 3.8 23.4h24.4z" fill="none" ${stroke}/><path d="M10.6 23.4 12.2 12.2h7.6l1.6 11.2z" fill="none" stroke="#14110f" stroke-width="2" stroke-linejoin="round"/><rect x="3" y="24" width="26" height="2.4" rx="1.1" fill="#e2b15a" stroke="#14110f" stroke-width="1.6"/></svg>`,
  /** Jump to the end of a watched fight. */
  skip: `<svg viewBox="0 0 32 32"><path d="M6 8l8 8-8 8" fill="none" stroke="#14110f" stroke-width="5.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M6 8l8 8-8 8" fill="none" stroke="#f3ead8" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M16 8l8 8-8 8" fill="none" stroke="#14110f" stroke-width="5.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M16 8l8 8-8 8" fill="none" stroke="#e2b15a" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  /**
   * Quest list. Paper ink is x 10–54, y 7.5–56.5, so its box center is the
   * viewBox center (32, 32). The old translate(3.2, -2.6) recentered the
   * previous seal and now only shoves this checklist up and right.
   * Shadow is a flat shape, not a CSS filter, so the strokes stay sharp.
   */
  quest: `<svg viewBox="0 0 64 64"><g fill="#000" opacity="0.2" transform="translate(0 1.1)"><rect x="10" y="16.5" width="44" height="40" rx="3.5"/><rect x="22" y="7.5" width="20" height="12" rx="2.2"/></g><rect x="10" y="16.5" width="44" height="40" rx="3.5" fill="#f4e6c8" stroke="#1a1612" stroke-width="3.2" stroke-linejoin="round"/><rect x="22" y="7.5" width="20" height="12" rx="2.2" fill="#d9c49a" stroke="#1a1612" stroke-width="3.2" stroke-linejoin="round"/><rect x="27.2" y="9.7" width="9.6" height="5.6" rx="1.4" fill="#6d5b3e" stroke="#1a1612" stroke-width="2"/><path d="M16.4 30.4l2.5 2.5 4.4-4.8" fill="none" stroke="#2c6b38" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M26.6 30.6h15" fill="none" stroke="#5c4e38" stroke-width="2.6" stroke-linecap="round"/><path d="M16.4 39.6l2.5 2.5 4.4-4.8" fill="none" stroke="#2c6b38" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M26.6 39.8h11" fill="none" stroke="#5c4e38" stroke-width="2.6" stroke-linecap="round"/><rect x="16.2" y="46" width="5.4" height="5.4" rx="0.8" fill="none" stroke="#5c4e38" stroke-width="2.2"/><path d="M26.6 48.6h9" fill="none" stroke="#5c4e38" stroke-width="2.6" stroke-linecap="round"/></svg>`,
  /** Camp idle chest (gold only). Centered lid + body for the round FAB. */
  chest: `<svg viewBox="0 0 32 32"><path d="M6.2 13.2h19.6v12.4c0 1.2-.9 2.1-2.1 2.1H8.3c-1.2 0-2.1-.9-2.1-2.1z" fill="#c9a36a" ${stroke}/><path d="M5.4 13.4 8.2 7.6c.4-.8 1.2-1.3 2.1-1.3h11.4c.9 0 1.7.5 2.1 1.3l2.8 5.8z" fill="#e2b15a" ${stroke}/><path d="M5.2 13.2h21.6v2.4H5.2z" fill="#8a6a3a" ${stroke}/><rect x="13.4" y="14.6" width="5.2" height="4.2" rx="0.8" fill="#f3d78a" stroke="#14110f" stroke-width="1.5"/><circle cx="16" cy="16.7" r="0.9" fill="#14110f"/></svg>`,
  /** Opens the next menu. currentColor so stone tiles and the back control can tint it. */
  chevron: `<svg viewBox="0 0 32 32"><path d="M12 6.5 22 16 12 25.5" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  chevronLeft: `<svg viewBox="0 0 32 32"><path d="M20 6.5 10 16 20 25.5" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
};
