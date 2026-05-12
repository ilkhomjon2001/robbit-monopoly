import React, { useState, useEffect, useMemo, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Dice5, 
  User, 
  Home, 
  Building2, 
  TrendingUp, 
  AlertCircle, 
  Info,
  ChevronRight,
  ChevronLeft,
  CheckCircle2,
  XCircle,
  Coins,
  History,
  LayoutGrid,
  Globe,
  Plus,
  Users,
  MessageSquare,
  ArrowLeftRight,
  Send,
  MessageCircle,
  Clock,
  Zap,
  Heart
} from 'lucide-react';
import { Player, Property, GameState, TileType, Theme, ChatMessage, TradeProposal } from './types';
import { BOARD_TILES, PLAYER_COLORS, INITIAL_MONEY, TOTAL_TILES, THEMES, BOARD_CONFIGS } from './constants';
import { db, auth, loginAnonymously, loginWithGoogle } from './lib/firebase';
import { doc, onSnapshot, setDoc, updateDoc, getDoc, serverTimestamp } from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';

const DICE_ANIMATION_DURATION = 1000;

export default function App() {
  const [isSetup, setIsSetup] = useState(true);
  const [onlineMode, setOnlineMode] = useState<boolean | null>(null);
  const [roomId, setRoomId] = useState('');
  const [playerCount, setPlayerCount] = useState(4);
  const [currentUser, setCurrentUser] = useState<any>(null);
  const [authError, setAuthError] = useState<boolean>(false);
  const [myPlayerId, setMyPlayerId] = useState<string | null>(null);
  const [selectedThemeId, setSelectedThemeId] = useState('uzbekistan');
  const [selectedBoardSizeId, setSelectedBoardSizeId] = useState('normal');
  
  const [gameState, setGameState] = useState<GameState>({
    players: [],
    currentPlayerIndex: 0,
    board: BOARD_TILES.slice(0, 40),
    dice: [1, 1],
    logs: ['O\'yin boshlandi!'],
    gameOver: false,
    winners: [],
    status: 'waiting',
    adminId: '',
    themeId: 'uzbekistan',
    boardSide: 11,
    messages: [],
    activeTrade: null,
    isDiceRolling: false
  });

  const [chatOpen, setChatOpen] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const chatScrollRef = useRef<HTMLDivElement>(null);

  const [tradeModalOpen, setTradeModalOpen] = useState(false);
  const [tradingWithPlayerId, setTradingWithPlayerId] = useState<string | null>(null);
  const [tradeOffer, setTradeOffer] = useState<{
    offeredMoney: number;
    offeredPropertyIds: string[];
    requestedMoney: number;
    requestedPropertyIds: string[];
  }>({
    offeredMoney: 0,
    offeredPropertyIds: [],
    requestedMoney: 0,
    requestedPropertyIds: []
  });

  useEffect(() => {
    if (chatOpen) {
      chatScrollRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [gameState.messages, chatOpen]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      if (user) {
        setCurrentUser(user);
        setAuthError(false);
        
        // Wait a bit for Firestore to be ready
        const params = new URLSearchParams(window.location.search);
        const roomFromUrl = params.get('room');
        if (roomFromUrl && !roomId) {
          setTimeout(() => joinRoom(roomFromUrl.toUpperCase(), user), 500);
        }
      }
    });
    return () => unsub();
  }, []);

  const copyInviteLink = () => {
    const url = new URL(window.location.href);
    url.searchParams.set('room', roomId);
    navigator.clipboard.writeText(url.toString());
    addLog("Taklif havolasi nusxalandi!");
  };

  const handleLogin = async () => {
    const user = await loginWithGoogle();
    if (user) {
      setCurrentUser(user);
    } else {
      // Fallback to anonymous if enabled
      try {
        const anon = await loginAnonymously();
        if (anon) setCurrentUser(anon);
      } catch (e) {
        setAuthError(true);
      }
    }
  };

  // Sync with Firestore if in online mode
  useEffect(() => {
    if (!onlineMode || !roomId) return;

    const unsub = onSnapshot(doc(db, 'games', roomId), (doc) => {
      if (doc.exists()) {
        const data = doc.data();
        setGameState(data as GameState);
      }
    });

    return () => unsub();
  }, [onlineMode, roomId]);

  const updateRemoteState = async (newState: GameState) => {
    if (!onlineMode || !roomId) return;
    try {
      const docRef = doc(db, 'games', roomId);
      // Use a timestamp to detect if we're working with stale data if necessary,
      // but for now, simple update is okay if we combine actions.
      await updateDoc(docRef, {
        ...newState,
        updatedAt: serverTimestamp()
      });
    } catch (err) {
      console.error("Update error:", err);
      // If we fail, the local state will be overwritten by the next snapshot anyway
    }
  };

  const createRoom = async () => {
    if (!currentUser) return;
    const config = BOARD_CONFIGS.find(c => c.id === selectedBoardSizeId) || BOARD_CONFIGS[1];
    const newRoomId = Math.random().toString(36).substring(2, 8).toUpperCase();
    const initialPlayers: Player[] = [{
      id: currentUser.uid,
      name: `Siz (1-o'yinchi)`,
      color: PLAYER_COLORS[0],
      position: 0,
      money: INITIAL_MONEY,
      properties: [],
      isBankrupt: false,
      inJail: false,
      jailTurns: 0,
    }];

    const initialState: any = {
      players: initialPlayers,
      currentPlayerIndex: 0,
      board: prepareBoard(selectedThemeId, selectedBoardSizeId),
      dice: [1, 1],
      logs: [`${newRoomId} xona yaratildi!`],
      gameOver: false,
      winners: [],
      status: 'waiting',
      adminId: currentUser.uid,
      themeId: selectedThemeId,
      boardSide: config.side,
      updatedAt: serverTimestamp(),
      messages: [],
      activeTrade: null
    };

    await setDoc(doc(db, 'games', newRoomId), initialState);
    setRoomId(newRoomId);
    setMyPlayerId(currentUser.uid);
    setOnlineMode(true);
  };

  const joinRoom = async (code: string, userToUse: any = currentUser) => {
    const authUser = userToUse || auth.currentUser;
    if (!authUser || !code) return;
    
    try {
      const docRef = doc(db, 'games', code);
      const snap = await getDoc(docRef);
      
      if (snap.exists()) {
        const data = snap.data();
        if (data.status !== 'waiting') {
          addLog("O'yin allaqachon boshlangan!");
          return;
        }
        if (data.players.length >= 12) {
          addLog("Xona to'la!");
          return;
        }

        const playerExists = data.players.find((p: any) => p.id === authUser.uid);
        if (!playerExists) {
          const newPlayer: Player = {
            id: authUser.uid,
            name: `${data.players.length + 1}-o'yinchi`,
            color: PLAYER_COLORS[data.players.length],
            position: 0,
            money: INITIAL_MONEY,
            properties: [],
            isBankrupt: false,
            inJail: false,
            jailTurns: 0,
          };
          await updateDoc(docRef, {
            players: [...data.players, newPlayer],
            updatedAt: serverTimestamp()
          });
        }
        
        setRoomId(code);
        setMyPlayerId(authUser.uid);
        setOnlineMode(true);
        setIsSetup(false); // Direct enter game screen if joining
      } else {
        addLog("Xona topilmadi!");
      }
    } catch (err) {
      console.error("Join error:", err);
      addLog("Xonaga kirishda xatolik! (Check Firestore Rules)");
    }
  };

  const startOnlineGame = async () => {
    if (!roomId) return;
    await updateDoc(doc(db, 'games', roomId), {
      status: 'playing',
      updatedAt: serverTimestamp(),
      logs: ['O\'yin boshlandi!']
    });
    setIsSetup(false);
  };

  const startGame = () => {
    const config = BOARD_CONFIGS.find(c => c.id === selectedBoardSizeId) || BOARD_CONFIGS[1];
    setGameState({
      players: Array.from({ length: playerCount }, (_, i) => ({
        id: i.toString(),
        name: `${i + 1}-o'yinchi`,
        color: PLAYER_COLORS[i],
        position: 0,
        money: INITIAL_MONEY,
        properties: [],
        isBankrupt: false,
        inJail: false,
        jailTurns: 0,
      })),
      currentPlayerIndex: 0,
      board: prepareBoard(selectedThemeId, selectedBoardSizeId),
      dice: [1, 1],
      logs: ['O\'yin boshlandi!'],
      gameOver: false,
      winners: [],
      themeId: selectedThemeId,
      boardSide: config.side,
    });
    setOnlineMode(false);
    setIsSetup(false);
  };

  const [isRolling, setIsRolling] = useState(false);
  const [internalIsRolling, setInternalIsRolling] = useState(false);

  // Sync internalIsRolling with Firestore state
  useEffect(() => {
    if (onlineMode && gameState.isDiceRolling !== undefined) {
      setIsRolling(gameState.isDiceRolling);
    }
  }, [gameState.isDiceRolling, onlineMode]);
  const [selectedTileIndex, setSelectedTileIndex] = useState<number | null>(null);
  const [modalType, setModalType] = useState<'buy' | 'rent' | 'info' | 'tax' | 'luck' | 'debt' | null>(null);
  const [currentLuckCard, setCurrentLuckCard] = useState<{ msg: string, amount: number, type: string } | null>(null);
  const logEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [gameState.logs]);

  const currentPlayer = gameState.players[gameState.currentPlayerIndex];

  const sendMessage = async (text: string) => {
    if (!text.trim() || !currentUser) return;
    const newMessage: ChatMessage = {
      id: Math.random().toString(36).substring(7),
      senderId: currentUser.uid,
      senderName: gameState.players.find(p => p.id === currentUser.uid)?.name || currentUser.displayName || 'O\'yinchi',
      text: text.trim(),
      timestamp: new Date().toISOString()
    };

    const newState = {
      ...gameState,
      messages: [...(gameState.messages || []), newMessage]
    };
    
    if (onlineMode) updateRemoteState(newState);
    else setGameState(newState);
    setChatInput('');
  };

  const ownsFullGroup = (playerId: string, group: string) => {
    if (!group) return false;
    const groupTiles = gameState.board.filter(t => t.group === group);
    return groupTiles.every(t => t.ownerId === playerId);
  };

  const buildHouse = (propertyId: string) => {
    const tile = gameState.board.find(t => t.id === propertyId);
    if (!tile || !tile.ownerId || tile.isMortgaged) return;
    
    // Auth check
    if (onlineMode && tile.ownerId !== currentUser?.uid) return;

    if (!ownsFullGroup(tile.ownerId, tile.group || '')) {
      alert("Hamma rangdosh yerlarni yig'ishingiz kerak!");
      return;
    }

    if ((tile.houses || 0) >= 5) {
      alert("Maksimal daraja!");
      return;
    }

    const housePrice = tile.housePrice || 100;
    const player = gameState.players.find(p => p.id === tile.ownerId);
    if (!player || player.money < housePrice) {
      alert("Mablag' yetarli emas!");
      return;
    }

    setGameState(prev => {
      const players = prev.players.map(p => 
        p.id === tile.ownerId ? { ...p, money: p.money - housePrice } : p
      );
      const board = prev.board.map(t => 
        t.id === propertyId ? { ...t, houses: (t.houses || 0) + 1 } : t
      );
      const logMsg = `${player.name} "${tile.name}" yerida ${(tile.houses || 0) === 4 ? 'mehmonxona' : 'uy'} qurdi.`;
      const newState = { ...prev, players, board, logs: [...prev.logs.slice(-100), logMsg] };
      if (onlineMode) updateRemoteState(newState);
      return newState;
    });
  };

  const proposeTrade = async () => {
    if (!currentUser || !tradingWithPlayerId) return;
    const proposerName = gameState.players.find(p => p.id === currentUser.uid)?.name || "O'yinchi";
    const receiverName = gameState.players.find(p => p.id === tradingWithPlayerId)?.name || "O'yinchi";

    const proposal: TradeProposal = {
      id: Math.random().toString(36).substring(7),
      proposerId: currentUser.uid,
      receiverId: tradingWithPlayerId,
      ...tradeOffer,
      status: 'pending'
    };

    const newState = { 
      ...gameState, 
      activeTrade: proposal,
      messages: [
        ...(gameState.messages || []),
        {
          id: `trade-msg-${proposal.id}`,
          senderId: 'system',
          senderName: 'TIZIM',
          text: `📢 ${proposerName} ${receiverName}ga savdo taklifi yubordi!`,
          timestamp: new Date().toISOString()
        }
      ]
    };
    
    if (onlineMode) updateRemoteState(newState);
    else setGameState(newState);
    setTradeModalOpen(false);
    addLog("Savdo taklifi yuborildi!");
  };

  const handleTradeResponse = async (action: 'accept' | 'decline' | 'counter') => {
    if (!gameState.activeTrade) return;
    
    const currentTrade = { ...gameState.activeTrade };

    if (action === 'accept') {
      const { proposerId, receiverId, offeredMoney, offeredPropertyIds, requestedMoney, requestedPropertyIds } = currentTrade;
      
      setGameState(prev => {
        let players = [...prev.players];
        let board = [...prev.board];
        
        const proposer = players.find(p => p.id === proposerId);
        const receiver = players.find(p => p.id === receiverId);
        
        if (!proposer || !receiver) return prev;
        if (proposer.money < offeredMoney || receiver.money < requestedMoney) {
          alert("Mablag' yetarli emas!");
          return prev;
        }

        // Swap money
        players = players.map(p => {
          if (p.id === proposerId) return { 
            ...p, 
            money: p.money - offeredMoney + requestedMoney,
            properties: [...p.properties.filter(id => !offeredPropertyIds.includes(id)), ...requestedPropertyIds]
          };
          if (p.id === receiverId) return { 
            ...p, 
            money: p.money - requestedMoney + offeredMoney,
            properties: [...p.properties.filter(id => !requestedPropertyIds.includes(id)), ...offeredPropertyIds]
          };
          return p;
        });

        // Swap properties
        board = board.map(t => {
          if (offeredPropertyIds.includes(t.id)) return { ...t, ownerId: receiverId };
          if (requestedPropertyIds.includes(t.id)) return { ...t, ownerId: proposerId };
          return t;
        });

        const logMsg = `${proposer.name} va ${receiver.name} o'rtasida savdo bitimi amalga oshirildi!`;
        const newState = { ...prev, players, board, activeTrade: null, logs: [...prev.logs.slice(-100), logMsg] };
        if (onlineMode) updateRemoteState(newState);
        return newState;
      });
    } else if (action === 'counter') {
      // Set values for the counter offer (flipped)
      setTradingWithPlayerId(currentTrade.proposerId);
      setTradeOffer({
        offeredMoney: currentTrade.requestedMoney,
        offeredPropertyIds: currentTrade.requestedPropertyIds,
        requestedMoney: currentTrade.offeredMoney,
        requestedPropertyIds: currentTrade.offeredPropertyIds
      });
      setTradeModalOpen(true);

      // Clear the active trade globally
      const newState = { ...gameState, activeTrade: null };
      if (onlineMode) updateRemoteState(newState);
      else setGameState(newState);
    } else {
      const newState = { ...gameState, activeTrade: null };
      if (onlineMode) updateRemoteState(newState);
      else setGameState(newState);
      addLog("Savdo taklifi rad etildi.");
    }
  };

  const addLog = (message: string, currentState?: GameState) => {
    const freshState = currentState || gameState;
    const newState = {
      ...freshState,
      logs: [...freshState.logs.slice(-100), message]
    };
    if (onlineMode) {
      updateRemoteState(newState);
    } else {
      setGameState(newState);
    }
    return newState;
  };

  const prepareBoard = (themeId: string, sizeId: string) => {
    const theme = THEMES.find(t => t.id === themeId) || THEMES[0];
    const config = BOARD_CONFIGS.find(c => c.id === sizeId) || BOARD_CONFIGS[1];
    const side = config.side;
    const total = config.total;
    
    return BOARD_TILES.slice(0, total).map((tile, idx) => {
      const newTile = { ...tile };
      if (idx === 0) { newTile.name = 'START'; newTile.type = 'go'; }
      else if (idx === side - 1) { newTile.name = 'QAMOQXONA'; newTile.type = 'jail'; }
      else if (idx === (side - 1) * 2) { newTile.name = 'TURARGOX'; newTile.type = 'parking'; }
      else if (idx === (side - 1) * 3) { newTile.name = 'QAMOQQA!'; newTile.type = 'gotojail'; }
      
      if (theme.tileNames[tile.name]) {
        newTile.name = theme.tileNames[tile.name];
      }
      return newTile;
    });
  };

  const rollDice = async () => {
    if (isRolling || internalIsRolling || gameState.gameOver) return;
    
    // Auth check for online
    if (onlineMode) {
      if (gameState.players[gameState.currentPlayerIndex]?.id !== currentUser?.uid) {
        alert("Hozir sizning navbatingiz emas!");
        return;
      }
      setInternalIsRolling(true);
      await updateRemoteState({ ...gameState, isDiceRolling: true });
    } else {
      setIsRolling(true);
    }

    setTimeout(async () => {
      const d1 = Math.floor(Math.random() * 6) + 1;
      const d2 = Math.floor(Math.random() * 6) + 1;
      const total = d1 + d2;
      
      setGameState(prev => {
        const currentPlayerName = prev.players[prev.currentPlayerIndex].name;
        const diceLog = `${currentPlayerName} ${total} tashladi (${d1}:${d2}).`;
        
        const newState = { 
          ...prev, 
          dice: [d1, d2],
          logs: [...prev.logs.slice(-100), diceLog],
          isDiceRolling: false
        };
        
        setIsRolling(false);
        setInternalIsRolling(false);
        
        // Execute move logic with the absolute freshest state
        movePlayer(total, newState);
        return newState;
      });
    }, DICE_ANIMATION_DURATION);
  };

  const movePlayer = (steps: number, currentState: GameState) => {
    const players = [...currentState.players];
    const pIdx = currentState.currentPlayerIndex;
    const player = { ...players[pIdx] };
    
    let newPos = player.position + steps;
    const boardLength = currentState.board.length;
    let crossedStart = false;

    if (newPos >= boardLength) {
      newPos %= boardLength;
      player.money += 200;
      crossedStart = true;
    }

    player.position = newPos;
    players[pIdx] = player;
    const landTile = currentState.board[newPos];

    let afterMoveState = { ...currentState, players };
    if (crossedStart) {
      afterMoveState.logs = [...afterMoveState.logs, `${player.name} START orqali o'tdi va 200 so'm oldi.`];
    }
    
    if (onlineMode) {
      updateRemoteState(afterMoveState);
    } else {
      setGameState(afterMoveState);
    }

    // Execute landing logic AFTER movement with the updated data
    setTimeout(() => {
      // SECURITY: Only the active player's client should handle their own landing logic
      if (onlineMode && player.id !== currentUser?.uid) return;
      
      const res = handleLanding(player, landTile, afterMoveState);
      if (res && res.immediateUpdate) {
        if (onlineMode) updateRemoteState(res.newState);
        else setGameState(res.newState);
      }
    }, 500); 
  };

  const handleLanding = (player: Player, tile: Property, currentState: GameState) => {
    let newState = { ...currentState };
    let needsImmediateUpdate = false;

    // Only close modal if we are actually processing an automatic event (tax, jail, luck)
    // or if we were in the debt modal.
    if (modalType === 'debt' || tile.type === 'tax' || tile.type === 'gotojail' || tile.type === 'chance' || tile.type === 'chest') {
      setModalType(null);
    }

    if (tile.type === 'property' || tile.type === 'railroad' || tile.type === 'utility') {
      if (!tile.ownerId) {
        setModalType('buy');
        setSelectedTileIndex(player.position);
      } else if (tile.ownerId !== player.id) {
        setModalType('rent');
        setSelectedTileIndex(player.position);
      } else {
        const logMsg = `${player.name} o'zining "${tile.name}" yerida.`;
        newState = { ...currentState, logs: [...currentState.logs.slice(-100), logMsg] };
        newState = nextTurn(newState, false);
        needsImmediateUpdate = true;
      }
    } else if (tile.type === 'tax') {
      const taxAmount = tile.price || 100;
      
      if (player.money < taxAmount) {
        if (player.properties.length > 0) {
          setSelectedTileIndex(player.position);
          setModalType('debt');
        } else {
          handleBankruptcy(player.id);
        }
        return { newState, immediateUpdate: false };
      }

      const players = currentState.players.map((p, idx) => 
        idx === currentState.currentPlayerIndex ? { ...p, money: p.money - taxAmount } : p
      );
      const logMsg = `${player.name} "${tile.name}" uchun ${taxAmount} so'm soliq to'ladi.`;
      
      newState = { 
        ...currentState, 
        players,
        logs: [...currentState.logs.slice(-100), logMsg]
      };
      
      newState = nextTurn(newState, false);
      setModalType(null);
      needsImmediateUpdate = true;
    } else if (tile.type === 'gotojail') {
      const players = currentState.players.map((p, idx) => 
        idx === currentState.currentPlayerIndex ? { ...p, position: 15, inJail: true } : p
      );
      const logMsg = `${player.name} Qamoqxonaga yuborildi!`;
      
      newState = { 
        ...currentState, 
        players,
        logs: [...currentState.logs.slice(-100), logMsg]
      };

      newState = nextTurn(newState, false);
      needsImmediateUpdate = true;
    } else if (tile.type === 'chance' || tile.type === 'chest') {
      handleLuck(player, tile.type, currentState);
    } else {
      newState = nextTurn(currentState, false);
      needsImmediateUpdate = true;
    }

    return { newState, immediateUpdate: needsImmediateUpdate };
  };

  const handleLuck = (player: Player, type: string, currentState: GameState) => {
    setModalType(null); // Ensure modal is closed
    const luckCards: Record<string, { msg: string, amount: number }[]> = {
      uzbekistan: [
        { msg: `🎰 "Omad Shousi" lotereyasida "YUTUQ" chiqdi! +500 so'm`, amount: 500 },
        { msg: `🚜 Davlat subsidiyasi! "Har bir oila - tadbirkor" dasturi bo'yicha: +300 so'm`, amount: 300 },
        { msg: `👮‍♂️ Yo'l harakati jarimasi: Radar (belgilangan tezlikdan ortiq): -150 so'm`, amount: -150 },
        { msg: `⚡️ Kommunal to'lovlar: Gaz va svet uchun qarzni to'lang: -250 so'm`, amount: -250 },
        { msg: `🇺🇿 Xalqaro olimpiadada g'olib bo'ldingiz! Mukofot: +400 so'm`, amount: 400 },
        { msg: `🕌 Samarqandga sayohat uchun chipta yutdingiz! Biznes klass: +200 so'm`, amount: 200 },
        { msg: `🍖 To'yga taklifnoma! Kutilmagan to'y xarajatlari: -200 so'm`, amount: -200 },
        { msg: `🏥 Tibbiy sug'urta va dorixona xarajatlari: -100 so'm`, amount: -100 },
      ],
      harrypotter: [
        { msg: '🧙‍♂️ Gringotts bankidan kutilmagan meros! +500 galleon', amount: 500 },
        { msg: '🧹 Kvidditch turnirida g\'alaba! Oltin snichni ushladingiz: +300 galleon', amount: 300 },
        { msg: '⚖️ Sehrgarlik Vazirligi jarimasi: Maktabdan tashqarida sehr ishlatish: -250 galleon', amount: -250 },
        { msg: `🍿 "Weasleys' Wizard Wheezes" do'koniga investitsiya qildingiz! +200 galleon`, amount: 200 },
        { msg: `🏰 Xogvarts stipendiyasi! A'lo o'qiganingiz uchun: +150 galleon`, amount: 150 },
        { msg: `🕷️ Taqiqlangan o'rmonda o'rgimchaklarga duch keldingiz... Tibbiy xarajatlar: -300 galleon`, amount: -300 },
        { msg: `🦉 Boyo'g'li pochtasi: Tug'ilgan kunga sovg'a yuborildi: +100 galleon`, amount: 100 },
        { msg: '🧪 Professor Sneypdan ball olib tashlandi: -100 galleon jarima', amount: -100 },
      ],
      default: [
        { msg: 'Lotereya yutug\'i! +500 so\'m', amount: 500 },
        { msg: 'Kutilmagan mukofot! +200 so\'m', amount: 200 },
        { msg: 'Jarima to\'lo\'vi: -150 so\'m', amount: -150 },
        { msg: 'Tibbiy sug\'urta to\'lovchi: -250 so\'m', amount: -250 },
        { msg: 'Bonus oldingiz! +100 so\'m', amount: 100 },
      ]
    };
    
    const themeMessages = luckCards[gameState.themeId as keyof typeof luckCards] || luckCards.default;
    const luck = { ...themeMessages[Math.floor(Math.random() * themeMessages.length)], type };
    
    setCurrentLuckCard(luck);
    setModalType('luck');
    
    const players = currentState.players.map((p, idx) => 
      idx === currentState.currentPlayerIndex ? { ...p, money: p.money + luck.amount } : p
    );
    const newState = { 
      ...currentState, 
      players,
      logs: [...currentState.logs.slice(-100), `${player.name}: ${luck.msg}`]
    };
    
    // Check for debt after luck card
    const updatedPlayer = newState.players[newState.currentPlayerIndex];
    if (updatedPlayer.money < 0) {
      if (updatedPlayer.properties.length > 0) {
        setSelectedTileIndex(updatedPlayer.position);
        setModalType('debt');
        if (onlineMode) updateRemoteState(newState);
        else setGameState(newState);
        return; // Don't call nextTurn yet
      } else {
        handleBankruptcy(updatedPlayer.id);
        return;
      }
    }

    const finalState = nextTurn(newState, false);
    if (onlineMode) updateRemoteState(finalState);
    else setGameState(finalState);
  };

  const buyProperty = () => {
    if (selectedTileIndex === null) return;

    const tile = gameState.board[selectedTileIndex!];
    const player = gameState.players[gameState.currentPlayerIndex];
    
    if (!tile.price || player.money < tile.price) return;

    const players = gameState.players.map((p, idx) => 
      idx === gameState.currentPlayerIndex 
        ? { ...p, money: p.money - tile.price!, properties: [...p.properties, tile.id] } 
        : p
    );
    
    const board = gameState.board.map((t, idx) => 
      idx === selectedTileIndex ? { ...t, ownerId: player.id } : t
    );
    
    const logMsg = `${player.name} "${tile.name}" yerini ${tile.price} so'mga sotib oldi.`;
    let newState = { 
      ...gameState, 
      players, 
      board, 
      logs: [...gameState.logs.slice(-100), logMsg] 
    };

    newState = nextTurn(newState, false);

    if (onlineMode) updateRemoteState(newState);
    else setGameState(newState);

    setModalType(null);
  };

  const payRent = () => {
    if (selectedTileIndex === null) return;
    
    const tile = gameState.board[selectedTileIndex!];
    const owner = gameState.players.find(p => p.id === tile.ownerId);
    const player = gameState.players[gameState.currentPlayerIndex];
    
    if (!owner || tile.isMortgaged) return;

    let rentAmount = tile.rent ? tile.rent[tile.houses || 0] : 20;
    
    if (player.money < rentAmount) {
      if (player.properties.length > 0) {
        setModalType('debt');
      } else {
        handleBankruptcy(player.id);
      }
      return;
    }

    const players = gameState.players.map(p => {
      if (p.id === player.id) return { ...p, money: p.money - rentAmount };
      if (p.id === owner.id) return { ...p, money: p.money + rentAmount };
      return p;
    });
    
    const logMsg = `${player.name} ${owner.name}ga ${rentAmount} so'm ijara haqi to'ladi.`;
    let newState = { 
      ...gameState, 
      players, 
      logs: [...gameState.logs.slice(-100), logMsg] 
    };

    newState = nextTurn(newState, false);

    if (onlineMode) updateRemoteState(newState);
    else setGameState(newState);
    
    setModalType(null);
  };

  const handleBankruptcy = (playerId: string) => {
    setGameState(prev => {
      const player = prev.players.find(p => p.id === playerId);
      if (!player) return prev;

      const players = prev.players.map(p => 
        p.id === playerId ? { ...p, isBankrupt: true, money: 0, properties: [] } : p
      );

      // Return player's properties to the bank (unowned)
      const board = prev.board.map(t => 
        t.ownerId === playerId ? { ...t, ownerId: undefined, houses: 0, isMortgaged: false } : t
      );

      const logMsg = `${player.name} bankrot bo'ldi va o'yinni tark etdi!`;
      const newState = { 
        ...prev, 
        players, 
        board, 
        logs: [...prev.logs.slice(-100), logMsg] 
      };

      // Check if game over
      const activePlayers = players.filter(p => !p.isBankrupt);
      if (activePlayers.length <= 1) {
        newState.gameOver = true;
        newState.status = 'finished';
        newState.winners = activePlayers.map(p => p.name);
      }

      if (onlineMode) updateRemoteState(newState);

      setModalType(null);
      if (!newState.gameOver) {
        nextTurn(newState);
      }

      return newState;
    });
  };

  const mortgageProperty = (propertyId: string) => {
    if (onlineMode && gameState.players[gameState.currentPlayerIndex]?.id !== currentUser?.uid) return;
    
    setGameState(prev => {
      const tile = prev.board.find(t => t.id === propertyId);
      if (!tile || tile.ownerId !== prev.players[prev.currentPlayerIndex].id || tile.isMortgaged) return prev;

      // Limit mortgage if in debt modal as per user request (only up to debt + 100)
      if (modalType === 'debt' && selectedTileIndex !== null) {
        const debtTile = prev.board[selectedTileIndex];
        const cost = debtTile.type === 'tax' 
          ? (debtTile.price || 100) 
          : (debtTile.rent ? debtTile.rent[debtTile.houses || 0] : 100);
        
        if (prev.players[prev.currentPlayerIndex].money >= (cost + 100)) return prev;
      }

      const mortgageValue = Math.floor((tile.price || 100) / 2);
      
      const board = prev.board.map(t => 
        t.id === propertyId ? { ...t, isMortgaged: true } : t
      );

      const players = prev.players.map((p, idx) => 
        idx === prev.currentPlayerIndex ? { ...p, money: p.money + mortgageValue } : p
      );

      const logMsg = `${prev.players[prev.currentPlayerIndex].name} "${tile.name}" yerini garrovga qo'ydi (+${mortgageValue} so'm).`;
      const newState = { ...prev, board, players, logs: [...prev.logs.slice(-100), logMsg] };
      
      if (onlineMode) updateRemoteState(newState);
      return newState;
    });
  };

  const unmortgageProperty = (propertyId: string) => {
    if (onlineMode && gameState.players[gameState.currentPlayerIndex]?.id !== currentUser?.uid) return;
    
    setGameState(prev => {
      const tile = prev.board.find(t => t.id === propertyId);
      if (!tile || tile.ownerId !== prev.players[prev.currentPlayerIndex].id || !tile.isMortgaged) return prev;

      const unmortgageCost = Math.floor((tile.price || 100) * 0.6); // 10% interest
      const player = prev.players[prev.currentPlayerIndex];

      if (player.money < unmortgageCost) return prev;
      
      const board = prev.board.map(t => 
        t.id === propertyId ? { ...t, isMortgaged: false } : t
      );

      const players = prev.players.map((p, idx) => 
        idx === prev.currentPlayerIndex ? { ...p, money: p.money - unmortgageCost } : p
      );

      const logMsg = `${player.name} "${tile.name}" yerini garrovdan qaytarib oldi (-${unmortgageCost} so'm).`;
      const newState = { ...prev, board, players, logs: [...prev.logs.slice(-100), logMsg] };
      
      if (onlineMode) updateRemoteState(newState);
      return newState;
    });
  };

  const nextTurn = (currentState?: GameState, shouldUpdate = true) => {
    const stateToUse = currentState || gameState;
    let nextIndex = (stateToUse.currentPlayerIndex + 1) % stateToUse.players.length;
    while (stateToUse.players[nextIndex].isBankrupt) {
      nextIndex = (nextIndex + 1) % stateToUse.players.length;
    }
    const newState = { ...stateToUse, currentPlayerIndex: nextIndex };
    
    if (shouldUpdate) {
      if (onlineMode) updateRemoteState(newState);
      else setGameState(newState);
    }
    return newState;
  };

  // Helper to get tile positions for the 15x15 board (60 total)
  const getTilePosition = (index: number) => {
    const side = gameState.boardSide || 16;
    if (index < side) return { x: index, y: 0 }; 
    if (index < side * 2 - 1) return { x: side - 1, y: index - (side - 1) };
    if (index < side * 3 - 2) return { x: (side - 1) - (index - (side * 2 - 2)), y: side - 1 };
    return { x: 0, y: (side - 1) - (index - (side * 3 - 3)) };
  };

  return (
    <div className="min-h-screen bg-neutral-900 text-white font-sans overflow-hidden flex flex-col md:flex-row">
      <AnimatePresence>
        {isSetup && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 0.95 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[100] flex items-center justify-center bg-zinc-950 backdrop-blur-md p-4"
          >
            <motion.div 
              initial={{ scale: 0.9, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              className="bg-zinc-900 border border-zinc-800 p-8 rounded-3xl shadow-2xl max-w-md w-full"
            >
              <div className="w-20 h-20 bg-emerald-500 rounded-2xl flex items-center justify-center mx-auto mb-6 shadow-[0_0_30px_rgba(16,185,129,0.3)]">
                <LayoutGrid size={40} className="text-black" />
              </div>
              <h1 className="text-3xl font-black mb-2 italic tracking-tighter uppercase text-center">Mega Monopoly</h1>
              
              {new URLSearchParams(window.location.search).get('room') && !currentUser && (
                <div className="bg-emerald-500/10 border border-emerald-500/30 p-4 rounded-xl mb-6 text-center animate-pulse">
                  <p className="text-emerald-500 text-xs font-bold">Xonaga qo'shilish uchun tizimga kiring...</p>
                </div>
              )}

              {!currentUser && (
                <div className="bg-zinc-800/50 p-6 rounded-2xl border border-zinc-800 mb-6">
                  <p className="text-zinc-400 text-sm mb-4 text-center">Online o'ynash uchun tizimga kirishingiz kerak</p>
                  <button 
                    onClick={handleLogin}
                    className="w-full bg-white text-black font-black py-3 rounded-xl flex items-center justify-center gap-2 hover:bg-gray-200 transition-all"
                  >
                    <img src="https://www.gstatic.com/firebasejs/ui/2.0.0/images/smartlock/google.svg" className="w-5 h-5" alt="Google" />
                    Google orqali kirish
                  </button>
                  {authError && (
                    <p className="text-red-500 text-[10px] mt-2 text-center font-bold">
                      Xatolik: Firebase-da Google Login yoqilganligini tekshiring.
                    </p>
                  )}
                </div>
              )}

              {onlineMode === null ? (
                <div className="space-y-4">
                  <p className="text-zinc-500 mb-8 text-sm text-center">O'yin turini tanlang</p>
                  <button
                    onClick={() => setOnlineMode(false)}
                    className="w-full bg-zinc-800 hover:bg-zinc-700 text-white font-bold py-4 rounded-2xl flex items-center justify-center gap-3 transition-all"
                  >
                    <Users size={20} /> Mahalliy (Local)
                  </button>
                  <button
                    onClick={() => {
                      if (!currentUser) handleLogin();
                      else setOnlineMode(true);
                    }}
                    className={`w-full font-bold py-4 rounded-2xl flex items-center justify-center gap-3 transition-all ${
                      currentUser 
                        ? 'bg-emerald-500 hover:bg-emerald-400 text-black' 
                        : 'bg-zinc-800 text-zinc-500 border border-zinc-700'
                    }`}
                  >
                    <Globe size={20} /> Online (Multiplayer)
                  </button>
                </div>
              ) : onlineMode === false ? (
                <div className="text-center">
                  <p className="text-zinc-500 mb-4 text-sm">O'yin sozlamalari</p>
                  
                  <div className="space-y-3 mb-6">
                    <p className="text-zinc-500 text-[10px] uppercase font-black tracking-widest text-left">Mavzu</p>
                    <div className="grid grid-cols-2 gap-2">
                      {THEMES.map(theme => (
                        <button 
                          key={theme.id}
                          onClick={() => setSelectedThemeId(theme.id)}
                          className={`p-3 rounded-xl border text-[10px] font-bold transition-all ${selectedThemeId === theme.id ? 'bg-emerald-500 border-emerald-500 text-black shadow-lg scale-105' : 'bg-zinc-800 border-zinc-700 text-zinc-400 hover:bg-zinc-700'}`}
                        >
                          {theme.name}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-3 mb-6">
                    <p className="text-zinc-500 text-[10px] uppercase font-black tracking-widest text-left">Maydon O'lchami</p>
                    <div className="grid grid-cols-2 gap-2">
                      {BOARD_CONFIGS.map(config => (
                        <button 
                          key={config.id}
                          onClick={() => setSelectedBoardSizeId(config.id)}
                          className={`p-3 rounded-xl border text-xs font-bold transition-all ${selectedBoardSizeId === config.id ? 'bg-emerald-500 border-emerald-500 text-black shadow-lg scale-105' : 'bg-zinc-800 border-zinc-700 text-zinc-400 hover:bg-zinc-700'}`}
                        >
                          {config.name}
                        </button>
                      ))}
                    </div>
                  </div>

                  <p className="text-zinc-500 mb-4 text-[10px] uppercase font-black tracking-widest text-left">O'yinchilar soni</p>
                  <div className="grid grid-cols-4 gap-2 mb-8">
                    {Array.from({ length: 11 }, (_, i) => i + 2).map(num => (
                      <button
                        key={num}
                        onClick={() => setPlayerCount(num)}
                        className={`py-3 rounded-xl font-bold transition-all border ${
                          playerCount === num 
                            ? 'bg-emerald-500 border-emerald-500 text-black shadow-lg scale-105' 
                            : 'bg-zinc-800 border-zinc-700 text-zinc-400 hover:bg-zinc-700'
                        }`}
                      >
                        {num}
                      </button>
                    ))}
                  </div>
                  <div className="flex gap-4">
                    <button onClick={() => setOnlineMode(null)} className="flex-1 bg-zinc-800 py-4 rounded-2xl font-bold">Orqaga</button>
                    <button onClick={startGame} className="flex-[2] bg-emerald-500 text-black py-4 rounded-2xl font-black uppercase">Boshlash</button>
                  </div>
                </div>
              ) : (
                <div className="space-y-6">
                  {!roomId ? (
                    <>
                      <div className="space-y-6">
                        <div className="space-y-3">
                          <p className="text-zinc-500 text-[10px] uppercase font-black tracking-widest text-left">Mavzu</p>
                          <div className="grid grid-cols-2 gap-2">
                            {THEMES.map(theme => (
                              <button 
                                key={theme.id}
                                onClick={() => setSelectedThemeId(theme.id)}
                                className={`p-3 rounded-xl border text-[10px] font-bold transition-all ${selectedThemeId === theme.id ? 'bg-emerald-500 border-emerald-500 text-black shadow-lg scale-105' : 'bg-zinc-800 border-zinc-700 text-zinc-400 hover:bg-zinc-700'}`}
                              >
                                {theme.name}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="space-y-3">
                          <p className="text-zinc-500 text-[10px] uppercase font-black tracking-widest text-left">Maydon O'lchami</p>
                          <div className="grid grid-cols-2 gap-2">
                            {BOARD_CONFIGS.map(config => (
                              <button 
                                key={config.id}
                                onClick={() => setSelectedBoardSizeId(config.id)}
                                className={`p-3 rounded-xl border text-xs font-bold transition-all ${selectedBoardSizeId === config.id ? 'bg-emerald-500 border-emerald-500 text-black shadow-lg scale-105' : 'bg-zinc-800 border-zinc-700 text-zinc-400 hover:bg-zinc-700'}`}
                              >
                                {config.name}
                              </button>
                            ))}
                          </div>
                        </div>

                        <button
                          onClick={createRoom}
                          className="w-full bg-emerald-500 hover:bg-emerald-400 text-black font-black py-4 rounded-2xl flex items-center justify-center gap-2 transition-all uppercase"
                        >
                          <Plus size={20} /> Xona Yaratish
                        </button>
                        <div className="relative">
                          <div className="absolute inset-0 flex items-center"><div className="w-full border-t border-zinc-800"></div></div>
                          <div className="relative flex justify-center text-xs uppercase"><span className="bg-zinc-900 px-2 text-zinc-600 font-bold">Yoki</span></div>
                        </div>
                        <div className="flex gap-2">
                          <input 
                            type="text" 
                            placeholder="Kodni kiriting..." 
                            value={roomId}
                            onChange={(e) => setRoomId(e.target.value.toUpperCase())}
                            className="flex-1 bg-zinc-800 border border-zinc-700 rounded-xl px-4 py-3 outline-none focus:border-emerald-500 transition-all font-mono uppercase"
                          />
                          <button 
                            onClick={() => joinRoom(roomId)}
                            className="bg-white text-black font-black px-6 rounded-xl hover:bg-gray-200"
                          >
                            Kirish
                          </button>
                        </div>
                      </div>
                      <button onClick={() => setOnlineMode(null)} className="w-full bg-zinc-800 py-3 rounded-xl text-sm font-bold mt-4">Orqaga</button>
                    </>
                  ) : (
                    <div className="text-center space-y-6">
                      <div>
                        <div className="text-xs text-zinc-500 uppercase font-black mb-1">Xona Kodi</div>
                        <div className="text-4xl font-mono font-black tracking-widest text-emerald-500 select-all">{roomId}</div>
                        <button 
                          onClick={copyInviteLink}
                          className="mt-2 text-[10px] text-zinc-500 hover:text-white flex items-center gap-1 mx-auto transition-colors"
                        >
                          <Plus size={10} className="rotate-45" /> Linkni nusxalash
                        </button>
                      </div>
                      
                      <div className="bg-zinc-800/50 p-4 rounded-2xl border border-zinc-800">
                        <div className="text-[10px] text-zinc-500 uppercase font-black mb-3">Ishtirokchilar ({gameState.players.length}/12)</div>
                        <div className="space-y-2">
                          {gameState.players.map(p => (
                            <div key={p.id} className="flex items-center gap-2 text-sm font-bold bg-zinc-900 p-2 rounded-lg border border-zinc-800">
                              <div className="w-3 h-3 rounded-full" style={{ backgroundColor: p.color }} />
                              {p.name} {p.id === currentUser?.uid && <span className="text-emerald-500 text-[10px] ml-auto">SIZ</span>}
                            </div>
                          ))}
                        </div>
                      </div>

                      {(gameState as any).adminId === currentUser?.uid ? (
                        <button
                          onClick={startOnlineGame}
                          className="w-full bg-emerald-500 hover:bg-emerald-400 text-black font-black py-5 rounded-2xl text-xl uppercase shadow-xl transition-all active:scale-95"
                        >
                          O'yinni Boshlash
                        </button>
                      ) : (
                        <div className="p-4 bg-emerald-500/10 border border-emerald-500/30 rounded-2xl text-emerald-500 font-bold animate-pulse">
                          Admin o'yinni boshlashini kuting...
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      
      {/* Left side: Board */}
      <div className="flex-1 p-4 flex items-center justify-center bg-zinc-950 overflow-auto relative">
        {/* Theme Background */}
        {gameState.themeId && (
          <div 
            className="absolute inset-0 opacity-40 bg-cover bg-center transition-all duration-1000"
            style={{ backgroundImage: `url(${THEMES.find(t => t.id === gameState.themeId)?.backgroundImage})` }}
          />
        )}
        <div 
          className="relative grid gap-1 border-4 border-zinc-800 rounded-xl shadow-[0_0_80px_rgba(0,0,0,0.6)] p-1.5 bg-zinc-900/95 backdrop-blur-xl" 
          style={{ 
            gridTemplateColumns: `repeat(${gameState.boardSide || 16}, 1fr)`,
            gridTemplateRows: `repeat(${gameState.boardSide || 16}, 1fr)`,
            width: 'min(98vw, 1400px)',
            aspectRatio: '1/1'
          }}
        >
          {gameState.board.map((tile, i) => {
            const pos = getTilePosition(i);
            const side = gameState.boardSide || 16;
            const owner = gameState.players.find(p => p.id === tile.ownerId);
            const playersOnTile = gameState.players.filter(p => !p.isBankrupt && p.position === i);
            
            return (
              <div 
                key={tile.id}
                id={`tile-${i}`}
                onClick={() => { setSelectedTileIndex(i); setModalType('info'); }}
                className={`relative flex flex-col items-center justify-between p-1.5 text-[10px] md:text-[11px] cursor-pointer transition-all hover:scale-[1.03] hover:z-20 hover:brightness-110 rounded-sm border border-zinc-700/30 shadow-2xl overflow-hidden ${tile.type === 'property' ? 'bg-zinc-800' : 'bg-zinc-800/40'}`}
                style={{ 
                  gridColumnStart: pos.x + 1, 
                  gridRowStart: side - pos.y, // Inverse y for grid
                }}
              >
                {/* Property Color Bar */}
                {tile.color && (
                  <div className="absolute top-0 left-0 right-0 h-2 md:h-3 shadow-inner opacity-90" style={{ backgroundColor: tile.color }} />
                )}
                
                <span className={`text-center font-black leading-tight break-words px-1 mt-auto mb-auto w-full overflow-hidden flex items-center justify-center min-h-0 py-2 uppercase tracking-tighter ${tile.isMortgaged ? 'opacity-30 line-through text-zinc-500' : 'text-zinc-100'}`}>
                  {tile.name}
                </span>

                {tile.isMortgaged && (
                  <div className="absolute inset-0 flex items-center justify-center bg-black/60 z-10 backdrop-blur-[1px]">
                    <div className="bg-red-600 text-white text-[8px] font-black uppercase px-2 py-0.5 rounded shadow-xl transform -rotate-12 border border-white/20">
                      GARROV
                    </div>
                  </div>
                )}

                {tile.price && !owner && (
                  <div className="flex items-center gap-0.5 text-emerald-400 font-mono text-[9px] md:text-[10px] mt-auto font-black bg-zinc-950/80 px-2 py-0.5 rounded-full border border-white/10 shadow-inner">
                    {tile.price}<span className="text-[7px] ml-0.5 opacity-60">S</span>
                  </div>
                )}

                {owner && (
                  <div className="absolute top-0 right-0 p-1">
                    <div 
                      className="w-3.5 h-3.5 rounded-full border-2 border-white shadow-sm flex items-center justify-center" 
                      style={{ backgroundColor: owner.color }}
                    >
                      <div className="w-1.5 h-1.5 bg-white/30 rounded-full" />
                    </div>
                  </div>
                )}

                {/* Players */}
                <div className="flex flex-wrap gap-0.5 justify-center py-0.5 absolute inset-0 items-center bg-black/0 pointer-events-none">
                  {playersOnTile.map(p => (
                    <motion.div
                      key={p.id}
                      layoutId={`player-${p.id}`}
                      className="w-3 h-3 rounded-full border border-white/50 shadow-sm"
                      style={{ backgroundColor: p.color }}
                      animate={{ scale: p.id === currentPlayer?.id ? 1.4 : 1 }}
                      transition={{ type: 'spring', stiffness: 300, damping: 20 }}
                    />
                  ))}
                </div>
              </div>
            );
          })}

          {/* Center Area */}
          <div 
            className="row-start-2 row-end-[-1] col-start-2 col-end-[-1] flex flex-col items-center justify-between p-4 py-8 text-center pointer-events-none"
            style={{ gridRowEnd: gameState.boardSide || 16, gridColumnEnd: gameState.boardSide || 16 }}
          >
            {/* Card Stacks */}
            <div className="w-full flex justify-around pointer-events-auto mt-4 px-12 scale-100">
              {/* Omad Card Stack */}
              <div className="flex flex-col items-center gap-3 group">
                <div className="relative w-28 h-40 cursor-pointer">
                  {[...Array(5)].map((_, i) => (
                    <div 
                      key={i} 
                      className="absolute inset-0 bg-orange-600 border border-orange-400 rounded-xl shadow-xl overflow-hidden"
                      style={{ transform: `translate(${i*2}px, ${i*2}px) rotate(${i*0.5}deg)`, zIndex: -i }}
                    >
                      <div className="absolute inset-0 opacity-10 flex items-center justify-center">
                        <Zap size={80} />
                      </div>
                    </div>
                  ))}
                  <div className="absolute inset-0 bg-gradient-to-br from-orange-400 to-orange-600 border-2 border-white rounded-xl shadow-2xl flex items-center justify-center flex-col p-4 transform group-hover:-translate-y-4 group-hover:rotate-2 transition-all duration-300">
                    <div className="w-full h-full border border-white/30 rounded-lg flex items-center justify-center text-white flex-col gap-2">
                      <Zap size={32} className="fill-white" />
                      <span className="text-xl font-black italic tracking-tighter">OMAD</span>
                    </div>
                  </div>
                </div>
                <div className="flex flex-col items-center">
                  <span className="text-[12px] font-black text-orange-500 uppercase tracking-widest animate-pulse">OLISH</span>
                </div>
              </div>

              {/* Xayriya Card Stack */}
              <div className="flex flex-col items-center gap-3 group">
                <div className="relative w-28 h-40 cursor-pointer">
                  {[...Array(5)].map((_, i) => (
                    <div 
                      key={i} 
                      className="absolute inset-0 bg-blue-600 border border-blue-400 rounded-xl shadow-xl overflow-hidden"
                      style={{ transform: `translate(${i*2}px, ${i*2}px) rotate(-${i*0.5}deg)`, zIndex: -i }}
                    >
                      <div className="absolute inset-0 opacity-10 flex items-center justify-center">
                        <Heart size={80} />
                      </div>
                    </div>
                  ))}
                  <div className="absolute inset-0 bg-gradient-to-br from-blue-400 to-blue-600 border-2 border-white rounded-xl shadow-2xl flex items-center justify-center flex-col p-4 transform group-hover:-translate-y-4 group-hover:-rotate-2 transition-all duration-300">
                    <div className="w-full h-full border border-white/30 rounded-lg flex items-center justify-center text-white flex-col gap-2">
                      <Heart size={32} className="fill-white" />
                      <span className="text-xl font-black italic tracking-tighter">XAYRIYA</span>
                    </div>
                  </div>
                </div>
                <div className="flex flex-col items-center">
                  <span className="text-[12px] font-black text-blue-500 uppercase tracking-widest animate-pulse">OLISH</span>
                </div>
              </div>
            </div>

            <div className="flex flex-col items-center">
              <h1 className="text-5xl md:text-8xl font-black italic tracking-tighter text-zinc-100/10 uppercase transform -rotate-12 leading-none select-none mb-8">
                {THEMES.find(t => t.id === gameState.themeId)?.name || 'MEGA MONOPOLY'}
              </h1>
            </div>
            
            <div className="bg-zinc-800/95 backdrop-blur-xl shadow-[0_0_50px_rgba(0,0,0,0.5)] border border-white/10 p-8 rounded-[40px] pointer-events-auto flex flex-col items-center gap-6">
              <div className="flex gap-6 mb-2">
                {[0, 1].map(i => (
                  <motion.div
                    key={i}
                    animate={isRolling ? { 
                      rotate: [0, 90, 180, 270, 360],
                      scale: [1, 1.3, 1],
                      x: [0, Math.random() * 30 - 15, 0],
                      y: [0, Math.random() * 30 - 15, 0]
                    } : {}}
                    transition={{ repeat: isRolling ? Infinity : 0, duration: 0.15 }}
                    className="w-20 h-20 bg-white rounded-2xl flex items-center justify-center shadow-2xl border-b-8 border-gray-300 relative overflow-hidden"
                  >
                    <div className="absolute inset-0 bg-gradient-to-tr from-gray-100 to-transparent opacity-50" />
                    <span className="text-black text-5xl font-black relative z-10">{gameState.dice[i]}</span>
                  </motion.div>
                ))}
              </div>
              
              <button
                onClick={rollDice}
                disabled={isRolling || modalType !== null || (onlineMode && gameState.players[gameState.currentPlayerIndex]?.id !== currentUser?.uid)}
                className={`px-12 py-4 rounded-2xl font-black text-2xl uppercase tracking-widest transition-all ${
                  isRolling || modalType !== null || (onlineMode && gameState.players[gameState.currentPlayerIndex]?.id !== currentUser?.uid)
                    ? 'bg-zinc-700 text-zinc-500 cursor-not-allowed opacity-50' 
                    : 'bg-emerald-500 hover:bg-emerald-400 text-black shadow-[0_10px_30px_rgba(16,185,129,0.4)] active:translate-y-1 active:shadow-none'
                }`}
              >
                {isRolling ? "Sashlama..." : "Sash Tasha"}
              </button>

              <div className="flex flex-col items-center gap-1">
                <span className="text-zinc-500 text-xs uppercase tracking-widest font-bold">Navbat:</span>
                <div className="flex items-center gap-2">
                  <div className="w-4 h-4 rounded-full" style={{ backgroundColor: currentPlayer?.color || '#ccc' }} />
                  <span className="text-lg font-bold">{currentPlayer?.name || '---'}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Right side: Player list and Logs */}
      <div className="w-full md:w-[400px] bg-zinc-900 border-l border-zinc-800 flex flex-col h-screen">
        
        {/* Players List */}
        <div className="flex-1 overflow-y-auto p-4 custom-scrollbar">
          <div className="flex items-center gap-2 mb-4 text-zinc-400 font-bold uppercase tracking-widest text-xs px-2">
            <LayoutGrid size={14} /> O'yinchilar
          </div>
          <div className="grid grid-cols-1 gap-2">
            {gameState.players.map((p, idx) => (
              <div 
                key={p.id}
                className={`p-3 rounded-xl border transition-all ${
                  idx === gameState.currentPlayerIndex 
                    ? 'bg-emerald-500/10 border-emerald-500/50 shadow-lg' 
                    : 'bg-zinc-800/40 border-zinc-800'
                } ${p.isBankrupt ? 'opacity-40 grayscale' : ''}`}
              >
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2">
                    <div className="relative">
                      <div className="w-10 h-10 rounded-full flex items-center justify-center bg-zinc-800 overflow-hidden border-2 border-zinc-700">
                        <User className="text-zinc-500" size={24} />
                      </div>
                      <div className="absolute -bottom-1 -right-1 w-4 h-4 rounded-full border-2 border-zinc-900" style={{ backgroundColor: p.color }} />
                    </div>
                    <div>
                      <div className="text-sm font-black leading-none mb-1">{p.name}</div>
                      <div className="text-[10px] text-zinc-500 uppercase tracking-tighter">
                        {idx === gameState.currentPlayerIndex ? 'Hozirgi navbat' : p.isBankrupt ? 'Bankrot' : 'Kutmoqda'}
                      </div>
                    </div>
                  </div>
                    <div className="text-right flex flex-col items-end gap-1 relative">
                      <div className="text-lg font-mono font-bold text-emerald-400">{p.money}<span className="text-[10px] ml-0.5">SO'M</span></div>
                      
                      {gameState.activeTrade && gameState.activeTrade.receiverId === p.id && (
                        <motion.div 
                          initial={{ scale: 0, x: 20 }}
                          animate={{ scale: 1, x: 0 }}
                          className="absolute -top-8 -left-20 z-10"
                        >
                          <div className="bg-red-600 text-white text-[10px] font-black px-3 py-1.5 rounded-lg shadow-[0_0_20px_rgba(220,38,38,0.5)] flex items-center gap-2 animate-bounce border-2 border-white/20">
                            <ArrowLeftRight size={12} className="animate-spin" /> TAKLIF KELDI!
                          </div>
                          <div className="w-3 h-3 bg-red-600 rotate-45 absolute -bottom-1 right-4 border-r-2 border-b-2 border-white/20" />
                        </motion.div>
                      )}

                      {gameState.activeTrade && gameState.activeTrade.proposerId === p.id && (
                        <div className="text-[8px] bg-blue-500/20 text-blue-400 px-2 py-0.5 rounded-full font-black uppercase tracking-widest border border-blue-500/20">
                          TAKIF YUBORDINGIZ
                        </div>
                      )}
                    {p.id !== currentUser?.uid && !p.isBankrupt && (
                      <button 
                        onClick={(e) => {
                          e.stopPropagation();
                          setTradingWithPlayerId(p.id);
                          setTradeModalOpen(true);
                          setTradeOffer({
                            offeredMoney: 0,
                            offeredPropertyIds: [],
                            requestedMoney: 0,
                            requestedPropertyIds: []
                          });
                        }}
                        className="text-[9px] bg-zinc-800 hover:bg-zinc-700 text-zinc-400 hover:text-white px-2 py-1 rounded-md border border-zinc-700 uppercase font-black flex items-center gap-1 transition-all"
                      >
                        <ArrowLeftRight size={10} /> Almashish
                      </button>
                    )}
                    <div className="text-[9px] text-zinc-500 flex items-center justify-end gap-1 font-bold">
                      <Home size={8} /> {p.properties.length} yer
                    </div>
                  </div>
                </div>
                        {p.properties.length > 0 && !p.isBankrupt && (
                          <div className="flex flex-wrap gap-1 mt-2">
                            {p.properties.map(id => {
                              const prop = gameState.board.find(t => t.id === id);
                              if (!prop) return null;
                              return (
                                <button 
                                  key={id} 
                                  onClick={() => {
                                    if (idx === gameState.currentPlayerIndex) {
                                      // Only the player themselves (or admin/local) can trigger mortgage
                                      if (onlineMode && p.id !== currentUser?.uid) return;
                                      
                                      if (prop.isMortgaged) unmortgageProperty(id);
                                      else mortgageProperty(id);
                                    }
                                  }}
                                  title={`${prop.name} (${prop.isMortgaged ? 'Garrovda' : 'Sizniki'})`}
                                  className={`w-4 h-4 rounded-sm border border-black/20 relative transition-transform active:scale-90 ${idx === gameState.currentPlayerIndex ? 'cursor-pointer hover:brightness-110' : 'cursor-help'}`} 
                                  style={{ backgroundColor: prop.color || '#fff' }} 
                                >
                                  {prop.isMortgaged && <div className="absolute inset-0 bg-black/60 flex items-center justify-center text-[6px] font-bold text-red-500">G</div>}
                                </button>
                              );
                            })}
                          </div>
                        )}
              </div>
            ))}
          </div>
        </div>

        {/* Console / Logs */}
        <div className="h-[200px] border-t border-zinc-800 bg-black/20 p-4 flex flex-col">
          <div className="flex items-center gap-2 mb-2 text-zinc-500 font-bold uppercase tracking-widest text-[10px]">
            <History size={12} /> O'yin Tarixi
          </div>
          <div className="flex-1 overflow-y-auto space-y-1 text-xs">
            {gameState.logs.map((log, i) => (
              <div key={i} className="text-zinc-400 border-l-2 border-zinc-800 pl-2 py-0.5">
                {log}
              </div>
            ))}
            <div ref={logEndRef} />
          </div>
        </div>

        {/* Global Controls */}
        <div className="p-4 border-t border-zinc-800 bg-zinc-950/50">
          <div className="text-[10px] text-zinc-600 font-black mb-2 flex items-center justify-between uppercase">
            <span>Server: OK</span>
            <span>Versiya: 1.1.0</span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button 
              onClick={() => {
                setIsSetup(true);
                setOnlineMode(null);
                setRoomId('');
                setMyPlayerId(null);
              }}
              className="flex items-center justify-center gap-2 bg-zinc-800 hover:bg-zinc-700 p-2 rounded-lg text-xs font-bold transition-all border border-zinc-700"
            >
              <History size={14} /> Yangi O'yin
            </button>
            <button className="flex items-center justify-center gap-2 bg-zinc-800 hover:bg-zinc-700 p-2 rounded-lg text-xs font-bold transition-all border border-zinc-700">
              <AlertCircle size={14} /> Qoidalar
            </button>
          </div>
        </div>
      </div>

      {/* Trade Modal */}
      <AnimatePresence>
        {tradeModalOpen && tradingWithPlayerId && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
          >
            <motion.div 
              initial={{ scale: 0.9, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              className="bg-zinc-900 border border-zinc-800 rounded-3xl shadow-2xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[90vh]"
            >
              <div className="p-6 border-b border-zinc-800 flex items-center justify-between bg-zinc-800/20">
                <div>
                  <h2 className="text-xl font-black uppercase italic italic tracking-tighter flex items-center gap-2">
                    <ArrowLeftRight size={24} className="text-emerald-500" /> KARTALARNI ALMASHTIRISH
                  </h2>
                  <p className="text-[9px] font-bold text-zinc-500 mt-1 uppercase tracking-widest">ALMASHISH + SUMMA QO'SHISH IMKONIYATI</p>
                </div>
                <div className="flex items-center gap-2">
                  <div className="text-xs font-bold text-zinc-500">BILAN:</div>
                  <div className="bg-emerald-500/10 text-emerald-500 text-xs font-black px-3 py-1 rounded-full border border-emerald-500/20">
                    {gameState.players.find(p => p.id === tradingWithPlayerId)?.name}
                  </div>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-6 grid grid-cols-1 md:grid-cols-2 gap-8 custom-scrollbar">
                {/* YOUR OFFER */}
                <div className="space-y-4">
                  <div className="text-xs font-black text-emerald-500 uppercase tracking-widest border-b border-emerald-500/20 pb-2">SIZDAN BERILADI</div>
                  
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-[10px] font-black text-zinc-500 uppercase tracking-widest">SUMMA QO'SHISH (SO'M)</label>
                      <span className="text-[10px] font-mono text-emerald-500 font-bold">{tradeOffer.offeredMoney} SO'M</span>
                    </div>
                    <div className="flex gap-2">
                      <input 
                        type="range"
                        min="0"
                        max={gameState.players.find(p => p.id === currentUser?.uid)?.money || 1000}
                        step="10"
                        value={tradeOffer.offeredMoney}
                        onChange={(e) => setTradeOffer(prev => ({ ...prev, offeredMoney: parseInt(e.target.value) || 0 }))}
                        className="flex-1 accent-emerald-500 h-1.5 bg-zinc-800 rounded-lg appearance-none cursor-pointer"
                      />
                      <input 
                        type="number"
                        value={tradeOffer.offeredMoney}
                        onChange={(e) => setTradeOffer(prev => ({ ...prev, offeredMoney: Math.max(0, parseInt(e.target.value) || 0) }))}
                        className="w-20 bg-zinc-800 border border-zinc-700 rounded-lg px-2 py-1 text-emerald-400 font-mono text-xs outline-none"
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="text-[10px] font-black text-zinc-500 uppercase tracking-widest">SIZNING KARTALARINGIZ</label>
                    <div className="grid grid-cols-2 gap-2 max-h-[220px] overflow-y-auto pr-1 custom-scrollbar">
                      {gameState.players.find(p => p.id === currentUser?.uid)?.properties.map(propId => {
                        const prop = gameState.board.find(t => t.id === propId);
                        if (!prop) return null;
                        const isSelected = tradeOffer.offeredPropertyIds.includes(propId);
                        return (
                          <button
                            key={propId}
                            onClick={() => {
                              setTradeOffer(prev => ({
                                ...prev,
                                offeredPropertyIds: isSelected 
                                  ? prev.offeredPropertyIds.filter(id => id !== propId)
                                  : [...prev.offeredPropertyIds, propId]
                              }));
                            }}
                            className={`flex flex-col p-2 rounded-xl border text-left transition-all relative ${isSelected ? 'bg-emerald-500/10 border-emerald-500 shadow-lg shadow-emerald-500/5' : 'bg-zinc-800/50 border-zinc-700 hover:border-zinc-500 opacity-60 hover:opacity-100'}`}
                          >
                            <div className="w-full h-3 rounded-sm mb-1.5" style={{ backgroundColor: prop.color }} />
                            <span className="text-[9px] font-black uppercase leading-tight line-clamp-2">{prop.name}</span>
                            <span className="text-[8px] font-mono text-zinc-500 mt-1">{prop.price} S.</span>
                            {isSelected && <div className="absolute top-1 right-1 bg-emerald-500 text-black rounded-full p-0.5"><Plus size={8} strokeWidth={4} /></div>}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* THEIR REQUEST */}
                <div className="space-y-4">
                  <div className="text-xs font-black text-orange-500 uppercase tracking-widest border-b border-orange-500/20 pb-2">ULARDAN SO'RALADI</div>
                  
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-[10px] font-black text-zinc-500 uppercase tracking-widest">SUMMA SO'RASH (SO'M)</label>
                      <span className="text-[10px] font-mono text-orange-500 font-bold">{tradeOffer.requestedMoney} SO'M</span>
                    </div>
                    <div className="flex gap-2">
                      <input 
                        type="range"
                        min="0"
                        max={gameState.players.find(p => p.id === tradingWithPlayerId)?.money || 1000}
                        step="10"
                        value={tradeOffer.requestedMoney}
                        onChange={(e) => setTradeOffer(prev => ({ ...prev, requestedMoney: parseInt(e.target.value) || 0 }))}
                        className="flex-1 accent-orange-500 h-1.5 bg-zinc-800 rounded-lg appearance-none cursor-pointer"
                      />
                      <input 
                        type="number"
                        value={tradeOffer.requestedMoney}
                        onChange={(e) => setTradeOffer(prev => ({ ...prev, requestedMoney: Math.max(0, parseInt(e.target.value) || 0) }))}
                        className="w-20 bg-zinc-800 border border-zinc-700 rounded-lg px-2 py-1 text-orange-400 font-mono text-xs outline-none"
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="text-[10px] font-black text-zinc-500 uppercase tracking-widest">ULURNING KARTALARI</label>
                    <div className="grid grid-cols-2 gap-2 max-h-[220px] overflow-y-auto pr-1 custom-scrollbar">
                      {gameState.players.find(p => p.id === tradingWithPlayerId)?.properties.map(propId => {
                        const prop = gameState.board.find(t => t.id === propId);
                        if (!prop) return null;
                        const isSelected = tradeOffer.requestedPropertyIds.includes(propId);
                        return (
                          <button
                            key={propId}
                            onClick={() => {
                              setTradeOffer(prev => ({
                                ...prev,
                                requestedPropertyIds: isSelected 
                                  ? prev.requestedPropertyIds.filter(id => id !== propId)
                                  : [...prev.requestedPropertyIds, propId]
                              }));
                            }}
                            className={`flex flex-col p-2 rounded-xl border text-left transition-all relative ${isSelected ? 'bg-orange-500/10 border-orange-500 shadow-lg shadow-orange-500/5' : 'bg-zinc-800/50 border-zinc-700 hover:border-zinc-500 opacity-60 hover:opacity-100'}`}
                          >
                            <div className="w-full h-3 rounded-sm mb-1.5" style={{ backgroundColor: prop.color }} />
                            <span className="text-[9px] font-black uppercase leading-tight line-clamp-2">{prop.name}</span>
                            <span className="text-[8px] font-mono text-zinc-500 mt-1">{prop.price} S.</span>
                            {isSelected && <div className="absolute top-1 right-1 bg-orange-500 text-black rounded-full p-0.5"><Plus size={8} strokeWidth={4} /></div>}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>

              <div className="p-6 border-t border-zinc-800 grid grid-cols-2 gap-4 bg-zinc-950/50">
                <button 
                  onClick={() => setTradeModalOpen(false)}
                  className="bg-zinc-800 hover:bg-zinc-700 text-white font-black py-4 rounded-xl transition-all uppercase tracking-widest text-xs"
                >
                  Bekor Qilish
                </button>
                <button 
                  onClick={proposeTrade}
                  className="bg-emerald-500 hover:bg-emerald-400 text-black font-black py-4 rounded-xl shadow-lg transition-all active:scale-95 uppercase tracking-widest text-xs flex items-center justify-center gap-2"
                >
                  <Send size={16} /> Taklifni Yuborish
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Trade Proposal Notification Overlay */}
      <AnimatePresence>
        {gameState.activeTrade && (
          (onlineMode && gameState.activeTrade.receiverId === currentUser?.uid) ||
          (!onlineMode && gameState.players.find(p => p.id === gameState.activeTrade?.receiverId)?.isBot === false)
        ) && (
          <motion.div 
            initial={{ y: -100, opacity: 0 }}
            animate={{ y: 20, opacity: 1 }}
            exit={{ y: -100, opacity: 0 }}
            className="fixed top-0 left-1/2 -translate-x-1/2 z-[150] w-full max-w-lg p-4"
          >
            <div className="bg-zinc-900 border-2 border-emerald-500 shadow-[0_0_50px_rgba(16,185,129,0.3)] rounded-2xl p-6 relative overflow-hidden backdrop-blur-xl">
              <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-emerald-500 to-blue-500" />
              <div className="flex items-start gap-4">
                <div className="p-3 bg-emerald-500 rounded-xl text-black shadow-lg">
                  <ArrowLeftRight size={24} className="animate-pulse" />
                </div>
                <div className="flex-1">
                  <div className="flex items-center justify-between mb-1">
                    <h3 className="text-xl font-black italic tracking-tighter uppercase text-white">Savdo Taklifi!</h3>
                    <div className="text-[8px] bg-emerald-500/20 text-emerald-500 px-2 py-0.5 rounded-full font-black uppercase tracking-widest">Yangi</div>
                  </div>
                  <p className="text-zinc-400 text-xs mb-4">
                    <span className="text-white font-bold">{gameState.players.find(p => p.id === gameState.activeTrade?.proposerId)?.name}</span> sizga almashish taklifini yubordi.
                  </p>
                  
                  <div className="grid grid-cols-1 gap-2 mb-6">
                    <div className="bg-white/5 p-3 rounded-xl border border-white/10 flex items-center justify-between">
                      <div>
                        <div className="text-[8px] text-zinc-500 uppercase font-black mb-0.5">SIZGA BERADI:</div>
                        <div className="text-emerald-400 font-mono text-sm font-bold">+{gameState.activeTrade.offeredMoney} SO'M</div>
                        <div className="text-[9px] text-zinc-400">{gameState.activeTrade.offeredPropertyIds.length} ta joy</div>
                      </div>
                      <div className="text-zinc-600"><ArrowLeftRight size={16} /></div>
                      <div className="text-right">
                        <div className="text-[8px] text-zinc-500 uppercase font-black mb-0.5">SIZIKINI SO'RADI:</div>
                        <div className="text-orange-400 font-mono text-sm font-bold">-{gameState.activeTrade.requestedMoney} SO'M</div>
                        <div className="text-[9px] text-zinc-400">{gameState.activeTrade.requestedPropertyIds.length} ta joy</div>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <button 
                      onClick={() => handleTradeResponse('accept')}
                      className="bg-emerald-500 hover:bg-emerald-400 text-black font-black py-3 rounded-xl text-[10px] uppercase shadow-lg shadow-emerald-500/20 transition-all hover:scale-[1.02] active:scale-95"
                    >
                      Qabul Qilish
                    </button>
                    <button 
                      onClick={() => handleTradeResponse('counter')}
                      className="bg-blue-500 hover:bg-blue-400 text-white font-black py-3 rounded-xl text-[10px] uppercase shadow-lg shadow-blue-500/20 transition-all hover:scale-[1.02] active:scale-95"
                    >
                      O'zgartirish
                    </button>
                    <button 
                      onClick={() => handleTradeResponse('decline')}
                      className="bg-zinc-800 hover:bg-zinc-700 text-white font-black py-3 rounded-xl text-[10px] uppercase transition-all hover:scale-[1.02] active:scale-95"
                    >
                      Rad Etish
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Chat UI */}
      <div className={`fixed bottom-6 right-6 z-[80] flex flex-col items-end transition-all duration-300 ${chatOpen ? 'w-80 md:w-96' : 'w-14'}`}>
        <AnimatePresence>
          {chatOpen && (
            <motion.div 
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 450, opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="w-full bg-zinc-900 border border-zinc-800 rounded-3xl shadow-2xl mb-4 overflow-hidden flex flex-col backdrop-blur-xl bg-zinc-900/90"
            >
              <div className="p-4 border-b border-zinc-800 bg-zinc-800/50 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <MessageSquare size={16} className="text-emerald-500" />
                  <span className="text-xs font-black uppercase tracking-widest italic tracking-tighter">O'yin Chat</span>
                </div>
                <div className="flex items-center gap-1">
                  <div className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  <span className="text-[10px] font-bold text-zinc-500">ONLINE</span>
                </div>
              </div>
              
              <div className="flex-1 overflow-y-auto p-4 space-y-4 custom-scrollbar">
                {gameState.messages && gameState.messages.length > 0 ? (
                  gameState.messages.map((msg, i) => {
                    const isMe = msg.senderId === currentUser?.uid;
                    return (
                      <div key={msg.id} className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}>
                        <div className="flex items-center gap-1.5 mb-1 px-1">
                          <span className={`text-[9px] font-black uppercase tracking-tighter ${isMe ? 'text-emerald-500' : 'text-zinc-500'}`}>
                            {msg.senderName}
                          </span>
                          <span className="text-[8px] text-zinc-700 flex items-center gap-0.5">
                            <Clock size={8} /> {new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </div>
                        <div className={`max-w-[85%] px-3 py-2 rounded-2xl text-xs break-words shadow-sm font-medium ${isMe ? 'bg-emerald-500 text-black rounded-tr-none' : 'bg-zinc-800 text-white rounded-tl-none border border-zinc-700/50'}`}>
                          {msg.text}
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <div className="text-center py-12 opacity-20 flex flex-col items-center gap-2 grayscale">
                    <MessageCircle size={32} />
                    <span className="text-[10px] font-black uppercase tracking-widest">Suhbatni boshlang...</span>
                  </div>
                )}
                <div ref={chatScrollRef} />
              </div>

              <form 
                onSubmit={(e) => { e.preventDefault(); sendMessage(chatInput); }}
                className="p-3 bg-zinc-950/50 border-t border-zinc-800 flex gap-2"
              >
                <input 
                  type="text" 
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder="Xabar yozing..."
                  className="flex-1 bg-zinc-800 border border-zinc-700 rounded-xl px-4 py-2 text-xs outline-none focus:border-emerald-500 transition-all font-medium"
                />
                <button 
                  type="submit"
                  disabled={!chatInput.trim()}
                  className="bg-emerald-500 hover:bg-emerald-400 text-black w-10 h-10 rounded-xl flex items-center justify-center transition-all active:scale-95 disabled:opacity-50 disabled:grayscale"
                >
                  <Send size={16} />
                </button>
              </form>
            </motion.div>
          )}
        </AnimatePresence>
        
        <button 
          onClick={() => setChatOpen(!chatOpen)}
          className={`w-14 h-14 rounded-full flex items-center justify-center shadow-2xl transition-all active:scale-90 relative ${chatOpen ? 'bg-zinc-800 text-white' : 'bg-emerald-500 text-black hover:bg-emerald-400 shadow-[0_0_20px_rgba(16,185,129,0.3)]'}`}
        >
          {chatOpen ? <XCircle size={28} /> : <MessageSquare size={28} />}
          {!chatOpen && gameState.messages && gameState.messages.length > 0 && (
            <div className="absolute -top-1 -right-1 w-5 h-5 bg-red-500 rounded-full border-2 border-zinc-900 flex items-center justify-center text-[10px] font-black text-white">
              {gameState.messages.length > 9 ? '9+' : gameState.messages.length}
            </div>
          )}
        </button>
      </div>
      <AnimatePresence>
        {modalType && (!onlineMode || currentPlayer?.id === currentUser?.uid) && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/30 md:justify-end md:pr-20"
          >
            <motion.div 
              initial={{ scale: 0.9, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.9, y: 20 }}
              className="bg-zinc-900 border border-zinc-800 rounded-3xl shadow-2xl w-full max-w-md overflow-hidden"
            >
              {selectedTileIndex !== null && (
                <>
                  <div className="h-4 bg-zinc-800" style={{ backgroundColor: gameState.board[selectedTileIndex].color }} />
                  <div className="p-8">
                    <h2 className="text-3xl font-black mb-1 italic tracking-tighter">{gameState.board[selectedTileIndex].name}</h2>
                    <p className="text-zinc-500 text-sm mb-6 uppercase tracking-widest font-black">
                      {gameState.board[selectedTileIndex].group || 'Maxsus joy'}
                    </p>

                    <div className="space-y-4 mb-8">
                      {gameState.board[selectedTileIndex].ownerId && (
                        <div className="bg-zinc-800 p-4 rounded-xl flex items-center gap-3 border border-zinc-700">
                          <div className="w-8 h-8 rounded-full flex items-center justify-center bg-zinc-900 border border-zinc-600">
                            <div className="w-4 h-4 rounded-full" style={{ backgroundColor: gameState.players.find(p => p.id === gameState.board[selectedTileIndex].ownerId)?.color }} />
                          </div>
                          <div>
                            <div className="text-zinc-500 text-[10px] uppercase font-bold">Egalik qiluvchi</div>
                            <div className="text-sm font-black">{gameState.players.find(p => p.id === gameState.board[selectedTileIndex].ownerId)?.name}</div>
                          </div>
                        </div>
                      )}
                      
                      {modalType === 'luck' && currentLuckCard && (
                        <motion.div 
                          initial={{ scale: 0, rotateY: 180 }}
                          animate={{ scale: 1, rotateY: 0 }}
                          className={`p-1 rounded-2xl shadow-2xl ${currentLuckCard.type === 'omad' ? 'bg-orange-600' : 'bg-blue-600'}`}
                        >
                          <div className="bg-zinc-900 rounded-xl p-8 flex flex-col items-center text-center gap-6 border-2 border-white/10">
                            <div className={`p-4 rounded-full ${currentLuckCard.type === 'omad' ? 'bg-orange-500 text-white' : 'bg-blue-500 text-white shadow-[0_0_30px_rgba(59,130,246,0.5)]'}`}>
                              {currentLuckCard.type === 'omad' ? <Zap size={64} className="animate-pulse" /> : <Heart size={64} className="animate-pulse" />}
                            </div>
                            <div>
                              <h2 className="text-3xl font-black italic tracking-tighter uppercase mb-2 text-white">
                                {currentLuckCard.type === 'omad' ? 'OMAD KARTASI' : 'XAYRIYA KARTASI'}
                              </h2>
                              <p className="text-zinc-300 font-bold leading-relaxed text-xl mb-4">
                                {currentLuckCard.msg}
                              </p>
                            </div>
                            <div className={`text-4xl font-mono font-black ${currentLuckCard.amount >= 0 ? 'text-emerald-500' : 'text-red-500'}`}>
                              {currentLuckCard.amount >= 0 ? '+' : ''}{currentLuckCard.amount} S.
                            </div>
                            <button 
                              onClick={() => {
                                setModalType(null);
                                nextTurn(gameState);
                              }}
                              className="w-full bg-white text-black font-black py-5 rounded-2xl transition-all uppercase tracking-widest text-lg shadow-xl hover:scale-[1.02] active:scale-95 mt-4"
                            >
                              DAVOM ETISH
                            </button>
                          </div>
                        </motion.div>
                      )}

                      {modalType === 'buy' && (
                        <div className="space-y-6">
                          <div className="bg-zinc-800/50 p-6 rounded-2xl border border-zinc-700/50 flex items-center justify-between shadow-inner">
                            <div>
                              <div className="text-zinc-500 text-xs font-black uppercase mb-1 tracking-widest">Sotib olish narxi</div>
                              <div className="text-3xl font-mono font-black text-yellow-500 flex items-baseline gap-1">
                                {gameState.board[selectedTileIndex].price}<span className="text-sm opacity-40">SO'M</span>
                              </div>
                            </div>
                            <div className="p-4 bg-yellow-500/10 rounded-xl border border-yellow-500/20 text-yellow-500">
                              <Building2 size={40} />
                            </div>
                          </div>
                          
                          {currentPlayer.money < (gameState.board[selectedTileIndex].price || 0) && (
                            <motion.div 
                              initial={{ opacity: 0, y: -10 }}
                              animate={{ opacity: 1, y: 0 }}
                              className="flex items-center gap-2 p-3 bg-red-500/10 border border-red-500/30 rounded-xl text-red-400 text-[10px] font-bold"
                            >
                              <AlertCircle size={14} className="shrink-0" />
                              Sizda bu joyni sotib olish uchun mablag' yetarli emas!
                            </motion.div>
                          )}
                        </div>
                      )}
                      
                      {modalType === 'rent' && (
                        <div className="bg-red-500/10 p-6 rounded-2xl border border-red-500/30 flex items-center justify-between">
                          <div>
                            <div className="text-red-400 text-xs font-bold uppercase mb-1">Ijara haqi</div>
                            <div className="text-3xl font-black text-red-500">
                              {gameState.board[selectedTileIndex].rent ? gameState.board[selectedTileIndex].rent![gameState.board[selectedTileIndex].houses || 0] : 100}
                            </div>
                          </div>
                          <AlertCircle size={48} className="text-red-500/30" />
                        </div>
                      )}

                      {modalType === 'debt' && (
                        <div className="space-y-4">
                          <div className="bg-orange-500/10 border border-orange-500/30 p-6 rounded-2xl">
                            <div className="flex items-center gap-3 mb-4">
                              <div className="p-3 bg-orange-500 rounded-xl text-black">
                                <AlertCircle size={24} />
                              </div>
                              <div>
                                <h3 className="text-xl font-bold">Mablag' yetishmovchiligi</h3>
                                <p className="text-zinc-500 text-[10px] uppercase font-black">
                                  Kerakli: <span className="text-white">
                                    {(() => {
                                      const tile = gameState.board[selectedTileIndex!];
                                      return tile.type === 'tax' 
                                        ? (tile.price || 100) 
                                        : (tile.rent ? tile.rent[tile.houses || 0] : 100);
                                    })()}
                                  </span> SO'M | 
                                  Hozirda: <span className="text-emerald-400">{currentPlayer.money}</span> SO'M
                                </p>
                              </div>
                            </div>
                            
                            <p className="text-zinc-400 text-xs mb-4">
                              To'lovni yopish uchun yerlaringizni garrovga qo'ying.
                            </p>
                            
                            <div className="space-y-2 max-h-[200px] overflow-y-auto pr-2 custom-scrollbar">
                              {gameState.players[gameState.currentPlayerIndex].properties.map(propId => {
                                const prop = gameState.board.find(t => t.id === propId);
                                if (!prop || prop.isMortgaged) return null;
                                
                                const cost = (prop.price || 100);
                                const rent = gameState.board[selectedTileIndex!].type === 'tax' 
                                  ? (gameState.board[selectedTileIndex!].price || 100) 
                                  : (gameState.board[selectedTileIndex!].rent ? gameState.board[selectedTileIndex!].rent![gameState.board[selectedTileIndex!].houses || 0] : 100);
                                
                                const canMortgage = currentPlayer.money < (rent + 100);

                                return (
                                  <div key={propId} className="bg-zinc-800 p-3 rounded-lg flex items-center justify-between border border-zinc-700">
                                    <div className="flex items-center gap-2">
                                      <div className="w-3 h-3 rounded-full" style={{ backgroundColor: prop.color }} />
                                      <div className="text-xs font-bold">{prop.name}</div>
                                    </div>
                                    <button 
                                      onClick={() => mortgageProperty(propId)}
                                      disabled={!canMortgage}
                                      className={`text-[10px] px-3 py-1.5 rounded-full font-black shadow-sm transition-all ${canMortgage ? 'bg-emerald-500 text-black hover:bg-emerald-400 active:scale-95' : 'bg-zinc-700 text-zinc-500 cursor-not-allowed'}`}
                                    >
                                      +{Math.floor(cost / 2)} SO'M
                                    </button>
                                  </div>
                                );
                              })}
                              {gameState.players[gameState.currentPlayerIndex].properties.filter(id => !gameState.board.find(t => t.id === id)?.isMortgaged).length === 0 && (
                                <div className="text-center py-8 text-zinc-500 italic text-xs">
                                  Garrovga qo'yishga yer qolmadi...
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      )}

                      {modalType === 'info' && (
                        <div className="space-y-4">
                          <div className="space-y-2 text-sm text-zinc-400 border-t border-zinc-800 pt-4">
                            <div className="flex justify-between"><span>Bazaviy ijara:</span> <span className="text-white font-bold">{gameState.board[selectedTileIndex].rent?.[0] || 'Noma\'lum'}</span></div>
                            <div className="flex justify-between"><span>1 ta uy b-n:</span> <span className="text-white font-bold">{gameState.board[selectedTileIndex].rent?.[1] || '-'}</span></div>
                            <div className="flex justify-between"><span>Mehmonxona:</span> <span className="text-white font-bold">{gameState.board[selectedTileIndex].rent?.[5] || '-'}</span></div>
                            <div className="flex justify-between"><span>Uy narxi:</span> <span className="text-white font-bold">{gameState.board[selectedTileIndex].housePrice || '-'}</span></div>
                          </div>
                          
                          {gameState.board[selectedTileIndex].ownerId === currentUser?.uid && gameState.board[selectedTileIndex].type === 'property' && !gameState.board[selectedTileIndex].isMortgaged && (
                            <button
                              onClick={() => buildHouse(gameState.board[selectedTileIndex!].id)}
                              className="w-full bg-blue-600 hover:bg-blue-500 text-white font-black py-3 rounded-xl flex items-center justify-center gap-2 transition-all shadow-lg active:scale-95"
                            >
                              <Home size={18} /> 
                              {(gameState.board[selectedTileIndex].houses || 0) < 4 ? "Uy qurish" : "Mehmonxona qurish"} 
                              ({gameState.board[selectedTileIndex].housePrice} SO'M)
                            </button>
                          )}

                          {gameState.board[selectedTileIndex].ownerId && gameState.board[selectedTileIndex].ownerId !== currentUser?.uid && (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setTradingWithPlayerId(gameState.board[selectedTileIndex].ownerId!);
                                setTradeModalOpen(true);
                                setTradeOffer({
                                  offeredMoney: 0,
                                  offeredPropertyIds: [],
                                  requestedMoney: 0,
                                  requestedPropertyIds: [gameState.board[selectedTileIndex].id]
                                });
                                setModalType(null);
                              }}
                              className="w-full bg-orange-600 hover:bg-orange-500 text-white font-black py-3 rounded-xl flex items-center justify-center gap-2 transition-all shadow-lg active:scale-95"
                            >
                              <ArrowLeftRight size={18} /> Almashish Taklifi
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {roomId && (
                      <div className="text-[10px] text-emerald-500/50 font-black mb-2 uppercase flex items-center gap-2">
                        <Globe size={10} /> Room: {roomId}
                      </div>
                    )}
                    <div className="grid grid-cols-2 gap-4">
                      {modalType === 'debt' && (
                        <>
                          <button 
                            onClick={() => {
                              const tile = gameState.board[selectedTileIndex];
                              if (tile.type === 'tax') {
                                handleLanding(currentPlayer, tile, gameState);
                              } else {
                                payRent();
                              }
                            }}
                            disabled={(() => {
                              const tile = gameState.board[selectedTileIndex];
                              const cost = tile.type === 'tax' 
                                ? (tile.price || 100) 
                                : (tile.rent ? tile.rent[tile.houses || 0] : 100);
                              return currentPlayer.money < cost;
                            })()}
                            className={`bg-emerald-500 hover:bg-emerald-400 text-black font-black py-4 rounded-xl transition-all shadow-lg active:scale-95 flex flex-col items-center justify-center gap-1 ${
                              (() => {
                                const tile = gameState.board[selectedTileIndex];
                                const cost = tile.type === 'tax' 
                                  ? (tile.price || 100) 
                                  : (tile.rent ? tile.rent[tile.houses || 0] : 100);
                                return currentPlayer.money < cost;
                              })() ? 'opacity-50 grayscale cursor-not-allowed' : ''
                            }`}
                          >
                            <CheckCircle2 size={24} /> To'lovni amalga oshirish
                          </button>
                          <button 
                            onClick={() => handleBankruptcy(currentPlayer.id)}
                            className="bg-red-500 hover:bg-red-400 text-white font-black py-4 rounded-xl transition-all shadow-lg active:scale-95 flex flex-col items-center justify-center gap-1"
                          >
                            <XCircle size={24} /> Bankrot Bo'lish
                          </button>
                        </>
                      )}
                      
                      {modalType === 'buy' && (
                        <>
                          <button 
                            onClick={buyProperty}
                            disabled={(onlineMode && gameState.players[gameState.currentPlayerIndex]?.id !== currentUser?.uid) || currentPlayer.money < (gameState.board[selectedTileIndex].price || 0)}
                            className={`bg-emerald-500 hover:bg-emerald-400 text-black font-black py-4 rounded-xl transition-all shadow-lg active:scale-95 flex flex-col items-center justify-center gap-1 ${(onlineMode && gameState.players[gameState.currentPlayerIndex]?.id !== currentUser?.uid) || currentPlayer.money < (gameState.board[selectedTileIndex].price || 0) ? 'opacity-50 cursor-not-allowed grayscale' : ''}`}
                          >
                            <CheckCircle2 size={24} /> Sotib olish
                          </button>
                          <button 
                            onClick={() => { nextTurn(); setModalType(null); }}
                            disabled={onlineMode && gameState.players[gameState.currentPlayerIndex]?.id !== currentUser?.uid}
                            className={`bg-zinc-800 hover:bg-zinc-700 text-white font-black py-4 rounded-xl transition-all border border-zinc-700 flex flex-col items-center justify-center gap-1 ${onlineMode && gameState.players[gameState.currentPlayerIndex]?.id !== currentUser?.uid ? 'opacity-50 cursor-not-allowed' : ''}`}
                          >
                            <XCircle size={24} /> Auktsion
                          </button>
                        </>
                      )}
                      
                      {modalType === 'rent' && (
                        <div className="grid grid-cols-2 gap-4">
                          <button 
                            onClick={payRent}
                            disabled={(onlineMode && gameState.players[gameState.currentPlayerIndex]?.id !== currentUser?.uid) || currentPlayer.money < (gameState.board[selectedTileIndex!].rent ? gameState.board[selectedTileIndex!].rent![gameState.board[selectedTileIndex!].houses || 0] : 100)}
                            className={`bg-emerald-500 hover:bg-emerald-400 text-black font-black py-4 rounded-xl transition-all shadow-lg active:scale-95 flex flex-col items-center justify-center gap-1 ${(onlineMode && gameState.players[gameState.currentPlayerIndex]?.id !== currentUser?.uid) || currentPlayer.money < (gameState.board[selectedTileIndex!].rent ? gameState.board[selectedTileIndex!].rent![gameState.board[selectedTileIndex!].houses || 0] : 100) ? 'opacity-50 cursor-not-allowed grayscale' : ''}`}
                          >
                            <Coins size={20} /> To'lash
                          </button>
                          <button 
                            onClick={() => setModalType('debt')}
                            disabled={onlineMode && gameState.players[gameState.currentPlayerIndex]?.id !== currentUser?.uid}
                            className={`bg-orange-500 hover:bg-orange-400 text-black font-black py-4 rounded-xl transition-all shadow-lg active:scale-95 flex flex-col items-center justify-center gap-1 ${onlineMode && gameState.players[gameState.currentPlayerIndex]?.id !== currentUser?.uid ? 'opacity-50 cursor-not-allowed' : ''}`}
                          >
                            <ArrowLeftRight size={20} /> Garrov
                          </button>
                        </div>
                      )}

                      {(modalType === 'info') && (
                        <button 
                          onClick={() => setModalType(null)}
                          className="col-span-2 bg-zinc-800 hover:bg-zinc-700 text-white font-black py-4 rounded-xl"
                        >
                          Yopish
                        </button>
                      )}
                    </div>
                  </div>
                </>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// Minimal CSS for custom scrollbar
const style = document.createElement('style');
style.textContent = `
  .custom-scrollbar::-webkit-scrollbar { width: 4px; }
  .custom-scrollbar::-webkit-scrollbar-track { background: transparent; }
  .custom-scrollbar::-webkit-scrollbar-thumb { background: #333; border-radius: 10px; }
  .custom-scrollbar::-webkit-scrollbar-thumb:hover { background: #555; }
`;
document.head.appendChild(style);
