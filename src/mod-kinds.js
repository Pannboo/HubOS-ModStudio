import { moreKinds } from './client-packages.js';
export const modKinds = {
  player: { label: 'Navi', untitled: 'Untitled Navi', folder: 'players', entry: 'player_init' },
  card: { label: 'Chip', untitled: 'Untitled chip', folder: 'cards', entry: 'card_init' },
  augment: { label: 'Augment', untitled: 'Untitled augment', folder: 'augments', entry: 'augment_init' },
  ...moreKinds,
};
