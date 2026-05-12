export type TileType = 'property' | 'go' | 'jail' | 'parking' | 'gotojail' | 'chance' | 'chest' | 'tax' | 'utility' | 'railroad';

export interface Property {
  id: string;
  name: string;
  type: TileType;
  group?: string; // e.g., 'brown', 'blue'
  price?: number;
  rent?: number[]; // [base, 1 house, 2, 3, 4, hotel]
  housePrice?: number;
  ownerId?: string;
  houses?: number; // 0-5 (5 = hotel)
  isMortgaged?: boolean;
  color?: string;
}

export interface Player {
  id: string;
  name: string;
  color: string;
  position: number;
  money: number;
  properties: string[]; // ids of properties owned
  isBankrupt: boolean;
  inJail: boolean;
  jailTurns: number;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  text: string;
  timestamp: any;
}

export interface TradeProposal {
  id: string;
  proposerId: string;
  receiverId: string;
  offeredMoney: number;
  offeredPropertyIds: string[];
  requestedMoney: number;
  requestedPropertyIds: string[];
  status: 'pending' | 'accepted' | 'declined';
}

export interface GameState {
  players: Player[];
  currentPlayerIndex: number;
  board: Property[];
  dice: [number, number];
  logs: string[];
  gameOver: boolean;
  winners: string[];
  status?: 'waiting' | 'playing' | 'finished';
  adminId?: string;
  updatedAt?: any;
  themeId: string;
  boardSide: number;
  messages?: ChatMessage[];
  activeTrade?: TradeProposal | null;
  isDiceRolling?: boolean;
}

export interface Theme {
  id: string;
  name: string;
  description: string;
  backgroundImage: string;
  tileNames: { [key: string]: string };
  colors: {
    board: string;
    text: string;
    accent: string;
  };
}
