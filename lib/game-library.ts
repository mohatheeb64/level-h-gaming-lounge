/** Catalog transcribed from the supplied Level H promotional banner. Confirm installed titles before publishing. */
export type LoungeGame = {
  id: string;
  title: string;
  genre: string;
  mode?: string;
  cover?: string;
  specialHourlyRate?: number;
};

export const GAMES: readonly LoungeGame[] = [
  { id: 'fc27', title: 'EA Sports FC 27', genre: 'Football', cover: '/images/games/fc27-hd.jpg' },
  { id: 'gta-vi', title: 'Grand Theft Auto VI', genre: 'Open world', cover: '/images/games/gta-vi-hd.jpg', specialHourlyRate: 800 },
  { id: 'wwe-2k26', title: 'WWE 2K26', genre: 'Wrestling', cover: '/images/games/wwe-2k26-hd.jpg' },
  { id: 'mortal-kombat-1', title: 'Mortal Kombat 1', genre: 'Fighting', cover: '/images/games/mortal-kombat-1-hd.jpg' },
  { id: 'spider-man-2', title: 'Marvel’s Spider-Man 2', genre: 'Action adventure', cover: '/images/games/spider-man-2-hd.jpg' },
  { id: 'gran-turismo-7', title: 'Gran Turismo 7', genre: 'Racing', cover: '/images/games/gran-turismo-7-hd.jpg' },
];
