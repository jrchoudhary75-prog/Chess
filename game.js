// Initialize Socket.io (WebSocket-first for low mobile latency)
const socket = typeof io !== 'undefined' ? io({
    transports: ['websocket', 'polling'],
    upgrade: true,
    rememberUpgrade: true,
    reconnectionDelay: 500,
    reconnectionDelayMax: 3000
}) : null;

const isMobileViewport = (typeof window !== 'undefined') && (/Mobi|Android|iPhone|iPad/i.test(navigator.userAgent) || window.innerWidth <= 768);

let stockfish = null;
let board = [];
let turn = 'white';
let selectedSquare = null;
let validMoves = [];
let gameActive = false;
let playerColor = 'white';
let chosenColorChoice = 'white';
let isAnimating = false;
let selectedBotRating = 2100;
let moveHistory = [];
let historyLog = [];
let castlingRights = { K: true, Q: true, k: true, q: true };
let enPassantSquare = null; 
let hintSquare = null;
let isHintActive = false;
let lastPlayerMoveTime = 0;

// Multiplayer Variables
let gameMode = 'bot'; // 'bot' or 'friend'
let myRoomId = null;

// Time Controls & Clocks State
let selectedOnlineTimeControl = 300; // 5 min default
let selectedBotTimeControl = 300;    // 5 min default
let gameTimeControl = 300;
let whiteTimeRemaining = 300;
let blackTimeRemaining = 300;
let gameClockInterval = null;
let isRankedMatch = false;

// Matchmaking State
let isMatchSearching = false;
let matchmakingSearchInterval = null;
let matchmakingSearchSeconds = 0;

// Challenge System State
let outgoingChallengeId = null;
let incomingChallengeData = null;
let challengeCountdownTimer = null;
let challengeSecondsLeft = 30;

// Stockfish Analysis & Move Coach State
let analysisWorker = null;
let currentEvalState = null;
let gameMovesRecord = [];
let currentLiveBlunderData = null;
let activeSquareBadges = {};
let analysisHighlights = { blunder: null, inaccuracy: null, punish: null, best: null };
let analysisArrows = [];
let postGameReviewIndex = 0;
let postGameAnalysisData = null;
let isReviewMode = false;
let preReviewBoardSnapshot = null;
let liveAnalysisSeq = 0;
let isSoundEnabled = true;
let sharedAudioCtx = null;
let latestOnlinePlayers = null;
let pingMonitorInterval = null;
const evalCache = new Map();

function escapeHtml(str) {
    if (!str) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function ensureBotEngine() {
    if (stockfish) return stockfish;
    try {
        stockfish = new Worker('stockfish.js');
        stockfish.onmessage = function(event) {
            let data = event.data;
            if (typeof data === 'string' && data.includes('bestmove')) {
                let match = data.match(/bestmove\s+(\S+)/);
                if (match) {
                    let bestMove = match[1];
                    if (isHintActive) {
                        showHintMove(bestMove);
                        isHintActive = false;
                    } else {
                        executeEngineMove(bestMove);
                    }
                }
            }
        };

        stockfish.onerror = function(err) {
            console.warn('Stockfish worker failed to load. Fallback AI active.', err);
            stockfish = null;
        };

        stockfish.postMessage('uci');
        stockfish.postMessage('setoption name Hash value 16');
    } catch(e) {
        console.warn('Stockfish Worker not supported or missing. Fallback active.');
        stockfish = null;
    }
    return stockfish;
}

function initStockfish() {
    // Lazy-loaded when entering Bot/Offline/Review modes to optimize mobile startup & online matches
}

function startPingMonitor() {
    if (pingMonitorInterval) clearInterval(pingMonitorInterval);
    const updatePingBadge = (ms) => {
        const el = document.getElementById('networkPingBadge');
        if (!el) return;
        if (ms === null) {
            el.className = 'ping-pill bad';
            el.innerText = '📶 Offline';
            return;
        }
        el.innerText = `📶 ${ms}ms`;
        if (ms < 80) el.className = 'ping-pill good';
        else if (ms < 180) el.className = 'ping-pill med';
        else el.className = 'ping-pill bad';
    };

    const measure = () => {
        if (!socket || !socket.connected) {
            updatePingBadge(null);
            return;
        }
        const t0 = Date.now();
        socket.emit('ping-check', t0, () => {
            const rtt = Math.max(1, Date.now() - t0);
            updatePingBadge(rtt);
        });
    };

    measure();
    pingMonitorInterval = setInterval(measure, 5000);
}

window.onload = function() {
    setupUI();
    startPingMonitor();

    // Check if user is already saved in localStorage
    const savedUser = localStorage.getItem('chessUser');
    if (savedUser) {
        try {
            const user = JSON.parse(savedUser);
            window.currentUser = user;
            if (window.showMainApp) {
                window.showMainApp(user);
            }
        } catch(e) {}
    }
};

function setupUI() {
    document.querySelectorAll('.rating-btn').forEach(btn => {
        btn.onclick = function() {
            document.querySelectorAll('.rating-btn').forEach(b => b.classList.remove('active'));
            this.classList.add('active');
            selectedBotRating = parseInt(this.getAttribute('data-rating')) || 1600;
        };
    });
}

window.selectOnlineTime = function(seconds) {
    selectedOnlineTimeControl = parseInt(seconds, 10) || 300;
    document.querySelectorAll('.time-chip').forEach(chip => {
        const t = parseInt(chip.getAttribute('data-time'), 10);
        chip.classList.toggle('active', t === selectedOnlineTimeControl);
    });
};

window.setBotTime = function(seconds) {
    selectedBotTimeControl = parseInt(seconds, 10);
    document.querySelectorAll('.bot-time-btn').forEach(btn => {
        const t = parseInt(btn.getAttribute('data-time'), 10);
        btn.classList.toggle('active', t === selectedBotTimeControl);
    });
};

window.toggleAudio = function() {
    isSoundEnabled = !isSoundEnabled;
    let btn = document.getElementById('btn-sound-toggle');
    if (btn) {
        btn.innerText = isSoundEnabled ? '🔊' : '🔇';
        btn.title = isSoundEnabled ? 'Sound Enabled' : 'Sound Muted';
    }
};

window.setQuickBotRating = function(rating, btn) {
    selectedBotRating = parseInt(rating, 10) || 1200;
    document.querySelectorAll('.bot-diff-chip').forEach(c => c.classList.remove('active'));
    if (btn) btn.classList.add('active');
    document.querySelectorAll('.rating-btn').forEach(b => {
        let r = parseInt(b.getAttribute('data-rating'), 10);
        b.classList.toggle('active', r === selectedBotRating);
    });
};

window.startOfflineGame = function() {
    gameMode = 'offline';
    isRankedMatch = false;
    myRoomId = null;
    playerColor = 'white';
    gameTimeControl = 0; // Unlimited time for local 2-player pass & play
    whiteTimeRemaining = 0;
    blackTimeRemaining = 0;

    let lobbyEl = document.getElementById('lobby-section');
    if (lobbyEl) lobbyEl.classList.add('hidden');

    let gameContainer = document.getElementById('game-container');
    if (gameContainer) gameContainer.classList.remove('hidden');

    let botBadge = document.getElementById('botRatingBadge');
    if (botBadge) botBadge.innerText = 'Offline 2P';

    let oppName = document.getElementById('opponentNameText');
    if (oppName) oppName.innerText = 'Player 2 (Black - Local)';

    let oppAvatar = document.getElementById('hud-opponent-avatar');
    if (oppAvatar) oppAvatar.src = 'https://api.dicebear.com/7.x/bottts/svg?seed=Player2';

    let hudName = document.getElementById('hud-player-name');
    if (hudName) {
        hudName.innerText = (window.currentUser ? `@${window.currentUser.username} (White)` : 'Player 1 (White)');
    }

    // Enable hint & undo
    const hintBtn = document.getElementById('btn-hint');
    const undoBtn = document.getElementById('btn-undo');
    if (hintBtn) { hintBtn.disabled = false; hintBtn.style.opacity = '1'; }
    if (undoBtn) { undoBtn.disabled = false; undoBtn.style.opacity = '1'; }

    ensureAnalysisEngine();
    startGame();
};

window.startOnlineMatchmaking = function() {
    if (!window.currentUser || !window.currentUser.username) {
        alert("Please complete your profile or log in first!");
        return;
    }
    if (!socket || !socket.connected) {
        alert("Connecting to game server... please check your internet connection.");
        return;
    }

    const tcMap = {
        60: '1 min Bullet • Ranked',
        180: '3 min Blitz • Ranked',
        300: '5 min Blitz • Ranked',
        600: '10 min Rapid • Ranked'
    };

    const badgeEl = document.getElementById('matchmakingTimeBadge');
    if (badgeEl) badgeEl.innerText = tcMap[selectedOnlineTimeControl] || `${Math.floor(selectedOnlineTimeControl/60)} min • Ranked`;

    const timerEl = document.getElementById('matchmakingSearchTimer');
    if (timerEl) timerEl.innerText = '00:00';

    matchmakingSearchSeconds = 0;
    if (matchmakingSearchInterval) clearInterval(matchmakingSearchInterval);
    matchmakingSearchInterval = setInterval(() => {
        matchmakingSearchSeconds++;
        const m = Math.floor(matchmakingSearchSeconds / 60);
        const s = matchmakingSearchSeconds % 60;
        if (timerEl) timerEl.innerText = `${m < 10 ? '0' : ''}${m}:${s < 10 ? '0' : ''}${s}`;
    }, 1000);

    const modal = document.getElementById('matchmakingModal');
    if (modal) modal.classList.remove('hidden');

    isMatchSearching = true;
    socket.emit('find-match', { 
        timeControl: selectedOnlineTimeControl,
        userData: window.currentUser 
    });
};

window.cancelMatchmaking = function() {
    isMatchSearching = false;
    if (matchmakingSearchInterval) {
        clearInterval(matchmakingSearchInterval);
        matchmakingSearchInterval = null;
    }
    const modal = document.getElementById('matchmakingModal');
    if (modal) modal.classList.add('hidden');

    if (socket) {
        socket.emit('cancel-matchmaking');
    }
};

window.setChosenColor = function(color) {
    chosenColorChoice = color;
    document.querySelectorAll('.color-choice-btn').forEach(btn => {
        btn.style.borderColor = (btn.getAttribute('data-color') === color) ? 'var(--green-primary)' : 'transparent';
    });
};

window.closeModal = function() {
    let modal = document.getElementById('ratingModal');
    if (modal) modal.classList.add('hidden');
};

window.playAgain = function() {
    let goModal = document.getElementById('gameOverModal');
    if (goModal) goModal.classList.add('hidden');
    if (gameMode === 'bot') {
        startSelectedBotGame();
    } else {
        goHome();
    }
};

window.goHome = function() {
    gameActive = false;
    isReviewMode = false;
    analysisArrows = [];
    stopClockTimer();
    if (gameMode === 'friend' && socket && myRoomId) {
        socket.emit('leave-game', { roomId: myRoomId });
        myRoomId = null;
    }

    let goModal = document.getElementById('gameOverModal');
    if (goModal) goModal.classList.add('hidden');

    let reviewPanel = document.getElementById('onBoardReviewPanel');
    if (reviewPanel) reviewPanel.classList.add('hidden');
    let evalBar = document.getElementById('evalBar');
    if (evalBar) evalBar.classList.add('hidden');
    
    let gameContainer = document.getElementById('game-container');
    if (gameContainer) gameContainer.classList.add('hidden');
    
    let lobbyEl = document.getElementById('lobby-section');
    if (lobbyEl) lobbyEl.classList.remove('hidden');

    // Re-enable hint and undo for future bot games
    const hintBtn = document.getElementById('btn-hint');
    const undoBtn = document.getElementById('btn-undo');
    const resignBtn = document.getElementById('btn-resign');
    if (hintBtn) { hintBtn.disabled = false; hintBtn.style.opacity = '1'; hintBtn.classList.remove('hidden'); }
    if (undoBtn) { undoBtn.disabled = false; undoBtn.style.opacity = '1'; undoBtn.classList.remove('hidden'); }
    if (resignBtn) { resignBtn.classList.remove('hidden'); }

    if (latestOnlinePlayers) {
        renderOnlinePlayers(latestOnlinePlayers);
    }
    if (socket) {
        socket.emit('get-online-players');
    }
};

window.startBotGame = function() {
    let modal = document.getElementById('ratingModal');
    if (modal) {
        modal.classList.remove('hidden');
    }
};

window.startSelectedBotGame = function() {
    let modal = document.getElementById('ratingModal');
    if (modal) modal.classList.add('hidden');

    gameMode = 'bot';
    isRankedMatch = false;
    myRoomId = null;
    gameTimeControl = selectedBotTimeControl;
    whiteTimeRemaining = gameTimeControl;
    blackTimeRemaining = gameTimeControl;

    if (chosenColorChoice === 'random') {
        playerColor = Math.random() < 0.5 ? 'white' : 'black';
    } else {
        playerColor = chosenColorChoice;
    }

    let lobbyEl = document.getElementById('lobby-section');
    if (lobbyEl) lobbyEl.classList.add('hidden');

    let gameContainer = document.getElementById('game-container');
    if (gameContainer) gameContainer.classList.remove('hidden');

    let botBadge = document.getElementById('botRatingBadge');
    if (botBadge) botBadge.innerText = `Elo ${selectedBotRating}`;

    let oppName = document.getElementById('opponentNameText');
    if (oppName) oppName.innerText = `Stockfish Bot (${selectedBotRating})`;

    let oppAvatar = document.getElementById('hud-opponent-avatar');
    if (oppAvatar) oppAvatar.src = "https://api.dicebear.com/7.x/bottts/svg?seed=Bot";

    let userRatingBadge = document.getElementById('userRatingBadge');
    if (userRatingBadge && window.currentUser) {
        userRatingBadge.innerText = `Elo ${window.currentUser.rating || 1200}`;
    }

    // Enable Hint & Undo in bot mode
    const hintBtn = document.getElementById('btn-hint');
    const undoBtn = document.getElementById('btn-undo');
    if (hintBtn) { hintBtn.disabled = false; hintBtn.style.opacity = '1'; }
    if (undoBtn) { undoBtn.disabled = false; undoBtn.style.opacity = '1'; }

    ensureBotEngine();
    ensureAnalysisEngine();
    startGame();
};

function formatClockTime(sec) {
    if (gameTimeControl === 0) return '∞';
    sec = Math.max(0, Math.floor(sec));
    const mins = Math.floor(sec / 60);
    const secs = sec % 60;
    return `${mins < 10 ? '0' : ''}${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

function updateClocksDisplay() {
    const oppClockEl = document.getElementById('opponent-clock');
    const userClockEl = document.getElementById('user-clock');
    if (!oppClockEl || !userClockEl) return;

    if (gameTimeControl === 0) {
        oppClockEl.innerText = '∞';
        userClockEl.innerText = '∞';
        oppClockEl.className = 'chess-clock';
        userClockEl.className = 'chess-clock';
        return;
    }

    const whiteStr = formatClockTime(whiteTimeRemaining);
    const blackStr = formatClockTime(blackTimeRemaining);

    if (playerColor === 'white') {
        userClockEl.innerText = whiteStr;
        oppClockEl.innerText = blackStr;

        userClockEl.classList.toggle('active', turn === 'white' && gameActive);
        oppClockEl.classList.toggle('active', turn === 'black' && gameActive);

        userClockEl.classList.toggle('low-time', whiteTimeRemaining < 20 && whiteTimeRemaining > 0);
        oppClockEl.classList.toggle('low-time', blackTimeRemaining < 20 && blackTimeRemaining > 0);
    } else {
        userClockEl.innerText = blackStr;
        oppClockEl.innerText = whiteStr;

        userClockEl.classList.toggle('active', turn === 'black' && gameActive);
        oppClockEl.classList.toggle('active', turn === 'white' && gameActive);

        userClockEl.classList.toggle('low-time', blackTimeRemaining < 20 && blackTimeRemaining > 0);
        oppClockEl.classList.toggle('low-time', whiteTimeRemaining < 20 && whiteTimeRemaining > 0);
    }
}

function startClockTimer() {
    stopClockTimer();
    if (gameTimeControl === 0) {
        updateClocksDisplay();
        return;
    }

    updateClocksDisplay();
    gameClockInterval = setInterval(() => {
        if (!gameActive) {
            stopClockTimer();
            return;
        }

        if (turn === 'white') {
            whiteTimeRemaining = Math.max(0, whiteTimeRemaining - 1);
        } else {
            blackTimeRemaining = Math.max(0, blackTimeRemaining - 1);
        }

        updateClocksDisplay();

        if (whiteTimeRemaining <= 0 || blackTimeRemaining <= 0) {
            stopClockTimer();
            handleTimeoutFlagFall(whiteTimeRemaining <= 0 ? 'white' : 'black');
        }
    }, 1000);
}

function stopClockTimer() {
    if (gameClockInterval) {
        clearInterval(gameClockInterval);
        gameClockInterval = null;
    }
}

function handleTimeoutFlagFall(timedOutColor) {
    if (!gameActive) return;
    gameActive = false;

    if (gameMode === 'friend' && socket && myRoomId) {
        socket.emit('claim-timeout', { roomId: myRoomId, timedOutColor });
    } else if (gameMode === 'bot') {
        if (timedOutColor === playerColor) {
            showGameOverModal("Time Out!", "You ran out of time! Stockfish Bot wins on time.");
        } else {
            showGameOverModal("Time Out!", "Stockfish Bot ran out of time! You win on time! 🏆");
        }
    }
}

window.backToLobby = function() {
    if (gameActive && gameMode === 'friend') {
        if (!confirm("Are you sure you want to leave this live match and return to the lobby?")) {
            return;
        }
    }
    goHome();
};

function startGame() {
    board = [
        ['r', 'n', 'b', 'q', 'k', 'b', 'n', 'r'],
        ['p', 'p', 'p', 'p', 'p', 'p', 'p', 'p'],
        ['', '', '', '', '', '', '', ''],
        ['', '', '', '', '', '', '', ''],
        ['', '', '', '', '', '', '', ''],
        ['', '', '', '', '', '', '', ''],
        ['P', 'P', 'P', 'P', 'P', 'P', 'P', 'P'],
        ['R', 'N', 'B', 'Q', 'K', 'B', 'N', 'R']
    ];
    turn = 'white';
    selectedSquare = null;
    validMoves = [];
    moveHistory = [];
    historyLog = [];
    castlingRights = { K: true, Q: true, k: true, q: true };
    enPassantSquare = null;
    hintSquare = null;
    gameActive = true;
    gameMovesRecord = [];
    activeSquareBadges = {};
    analysisHighlights = { blunder: null, inaccuracy: null, punish: null, best: null };
    analysisArrows = [];
    isReviewMode = false;
    preReviewBoardSnapshot = null;
    currentLiveBlunderData = null;
    liveAnalysisSeq++;

    let liveBox = document.getElementById('liveAnalysisBox');
    let reviewPanel = document.getElementById('onBoardReviewPanel');
    let evalBar = document.getElementById('evalBar');
    let arenaAnalyseBtn = document.getElementById('btn-arena-analyse');
    let sidebarTitle = document.getElementById('sidebarTitle');
    if (arenaAnalyseBtn) arenaAnalyseBtn.classList.add('hidden');
    if (reviewPanel) reviewPanel.classList.add('hidden');
    if (sidebarTitle) sidebarTitle.innerText = 'Game Arena';

    const hintBtn = document.getElementById('btn-hint');
    const undoBtn = document.getElementById('btn-undo');
    const resignBtn = document.getElementById('btn-resign');
    if (hintBtn) hintBtn.classList.remove('hidden');
    if (undoBtn) undoBtn.classList.remove('hidden');
    if (resignBtn) resignBtn.classList.remove('hidden');

    if (gameMode === 'bot' || gameMode === 'offline') {
        if (evalBar) evalBar.classList.remove('hidden');
        updateEvalBar(0, null);
        if (liveBox) {
            liveBox.classList.remove('hidden');
            let badge = document.getElementById('liveMoveBadge');
            let text = document.getElementById('liveFeedbackText');
            let evalB = document.getElementById('liveEvalBadge');
            let blunderAct = document.getElementById('liveBlunderAction');
            if (badge) { badge.className = 'classification-pill waiting'; badge.innerText = 'Waiting for move...'; }
            if (text) text.innerText = 'Play a move to see live Stockfish analysis.';
            if (evalB) evalB.innerText = '0.0';
            if (blunderAct) blunderAct.classList.add('hidden');
        }
    } else {
        // Online match: hide live coach & eval bar during match (fair play)
        if (liveBox) liveBox.classList.add('hidden');
        if (evalBar) evalBar.classList.add('hidden');
    }

    updateMoveHistoryDisplay();
    updateOpeningBanner();
    renderBoard();
    startClockTimer();

    if (gameMode === 'bot' && playerColor === 'black') {
        setTimeout(triggerBotMove, 400);
    }
}

function playSound(type) {
    if (!isSoundEnabled) return;
    try {
        if (!sharedAudioCtx) {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (!AudioCtx) return;
            sharedAudioCtx = new AudioCtx();
        }
        if (sharedAudioCtx.state === 'suspended') {
            sharedAudioCtx.resume().catch(() => {});
        }
        let osc = sharedAudioCtx.createOscillator();
        let gain = sharedAudioCtx.createGain();
        osc.connect(gain);
        gain.connect(sharedAudioCtx.destination);

        if (type === 'move') {
            osc.frequency.setValueAtTime(400, sharedAudioCtx.currentTime);
            gain.gain.setValueAtTime(0.1, sharedAudioCtx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, sharedAudioCtx.currentTime + 0.08);
            osc.start();
            osc.stop(sharedAudioCtx.currentTime + 0.08);
        } else if (type === 'capture') {
            osc.frequency.setValueAtTime(600, sharedAudioCtx.currentTime);
            gain.gain.setValueAtTime(0.15, sharedAudioCtx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, sharedAudioCtx.currentTime + 0.12);
            osc.start();
            osc.stop(sharedAudioCtx.currentTime + 0.12);
        }
    } catch(e) {}
}

function updateEvalBar(whiteCp, whiteMate) {
    let barBlack = document.getElementById('evalBarBlack');
    let labelEl = document.getElementById('evalBarLabel');
    if (!barBlack || !labelEl) return;

    let whitePct = 50;
    let labelStr = '0.0';

    if (whiteMate !== null && whiteMate !== undefined) {
        if (whiteMate > 0) {
            whitePct = 97;
            labelStr = `M${whiteMate}`;
        } else {
            whitePct = 3;
            labelStr = `-M${Math.abs(whiteMate)}`;
        }
    } else {
        let cp = Number(whiteCp) || 0;
        // Sigmoid mapping for balanced visual bar
        let prob = 1 / (1 + Math.exp(-0.004 * cp));
        whitePct = Math.max(4, Math.min(96, prob * 100));
        labelStr = (cp >= 0 ? '+' : '') + (cp / 100).toFixed(1);
    }

    barBlack.style.height = `${(100 - whitePct).toFixed(1)}%`;
    labelEl.innerText = labelStr;
}

function renderBoardArrows(boardEl) {
    if (!boardEl || !analysisArrows || analysisArrows.length === 0) return;

    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', '0 0 800 800');
    svg.setAttribute('class', 'board-arrow-overlay');

    const defs = document.createElementNS(svgNS, 'defs');
    analysisArrows.forEach((arr, idx) => {
        const marker = document.createElementNS(svgNS, 'marker');
        marker.setAttribute('id', `arrowhead-${idx}`);
        marker.setAttribute('markerWidth', '5');
        marker.setAttribute('markerHeight', '5');
        marker.setAttribute('refX', '3.5');
        marker.setAttribute('refY', '2.5');
        marker.setAttribute('orient', 'auto');
        const poly = document.createElementNS(svgNS, 'polygon');
        poly.setAttribute('points', '0 0, 5 2.5, 0 5');
        poly.setAttribute('fill', arr.color || 'rgba(67, 160, 71, 0.88)');
        marker.appendChild(poly);
        defs.appendChild(marker);
    });
    svg.appendChild(defs);

    analysisArrows.forEach((arr, idx) => {
        if (!arr || arr.sr < 0 || arr.tr < 0) return;
        const dispSr = playerColor === 'white' ? arr.sr : 7 - arr.sr;
        const dispSc = playerColor === 'white' ? arr.sc : 7 - arr.sc;
        const dispTr = playerColor === 'white' ? arr.tr : 7 - arr.tr;
        const dispTc = playerColor === 'white' ? arr.tc : 7 - arr.tc;

        const x1 = dispSc * 100 + 50;
        const y1 = dispSr * 100 + 50;
        const x2 = dispTc * 100 + 50;
        const y2 = dispTr * 100 + 50;

        // Shorten end slightly so arrowhead sits cleanly inside destination square
        const dx = x2 - x1;
        const dy = y2 - y1;
        const len = Math.hypot(dx, dy);
        if (len < 10) return;
        const ex = x2 - (dx / len) * 18;
        const ey = y2 - (dy / len) * 18;

        const line = document.createElementNS(svgNS, 'line');
        line.setAttribute('x1', x1);
        line.setAttribute('y1', y1);
        line.setAttribute('x2', ex);
        line.setAttribute('y2', ey);
        line.setAttribute('stroke', arr.color || 'rgba(67, 160, 71, 0.88)');
        line.setAttribute('stroke-width', '14');
        line.setAttribute('stroke-linecap', 'round');
        line.setAttribute('marker-end', `url(#arrowhead-${idx})`);
        svg.appendChild(line);
    });

    boardEl.appendChild(svg);
}

function renderBoard() {
    let boardEl = document.getElementById('chessboard') || document.getElementById('board');
    if (!boardEl) return;
    boardEl.innerHTML = '';

    let whiteInCheck = isKingPosAttacked(board, 'white', 'black');
    let blackInCheck = isKingPosAttacked(board, 'black', 'white');
    
    let statusText = document.getElementById('statusText') || document.getElementById('game-status');
    if (statusText) {
        let isMyTurn = (turn === playerColor);
        let turnStr = turn.charAt(0).toUpperCase() + turn.slice(1);
        if (gameMode === 'friend') {
            statusText.innerText = isMyTurn ? `Your Turn (${turnStr})` : `Opponent Turn (${turnStr})`;
        } else {
            statusText.innerText = `Turn: ${turnStr}`;
        }
    }

    let displayBoard = board;
    for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
            let actualR = playerColor === 'white' ? r : 7 - r;
            let actualC = playerColor === 'white' ? c : 7 - c;

            let square = document.createElement('div');
            let isLight = (actualR + actualC) % 2 === 0;
            square.className = 'square ' + (isLight ? 'light' : 'dark');
            square.dataset.row = actualR;
            square.dataset.col = actualC;

            let piece = displayBoard[actualR][actualC];

            if (piece === 'K' && whiteInCheck) square.classList.add('check');
            if (piece === 'k' && blackInCheck) square.classList.add('check');

            if (hintSquare && hintSquare.row === actualR && hintSquare.col === actualC) {
                square.classList.add('hint');
            }

            // Analysis Board Highlights
            if (analysisHighlights.blunder && analysisHighlights.blunder.row === actualR && analysisHighlights.blunder.col === actualC) {
                square.classList.add('highlight-blunder');
            }
            if (analysisHighlights.inaccuracy && analysisHighlights.inaccuracy.row === actualR && analysisHighlights.inaccuracy.col === actualC) {
                square.classList.add('highlight-inaccuracy');
            }
            if (analysisHighlights.punish && analysisHighlights.punish.row === actualR && analysisHighlights.punish.col === actualC) {
                square.classList.add('highlight-punish');
            }
            if (analysisHighlights.best && analysisHighlights.best.row === actualR && analysisHighlights.best.col === actualC) {
                square.classList.add('highlight-best');
            }

            if (piece) {
                let img = document.createElement('img');
                img.className = 'piece';
                img.src = getPieceImage(piece);
                square.appendChild(img);
            }

            // Square Evaluation Badge (Brilliant, Great, Best, Inaccuracy, Mistake, Blunder)
            let sqKey = `${actualR},${actualC}`;
            if (activeSquareBadges[sqKey]) {
                let bInfo = activeSquareBadges[sqKey];
                let badge = document.createElement('div');
                badge.className = `square-eval-badge ${bInfo.classification}`;
                badge.innerText = bInfo.symbol;
                square.appendChild(badge);
            }

            if (selectedSquare && selectedSquare.row === actualR && selectedSquare.col === actualC) {
                square.classList.add('selected');
            }

            for (let i = 0; i < validMoves.length; i++) {
                let vm = validMoves[i];
                if (vm.row === actualR && vm.col === actualC) {
                    let indicator = document.createElement('div');
                    indicator.className = (displayBoard[actualR][actualC] || (enPassantSquare && enPassantSquare.row === actualR && enPassantSquare.col === actualC)) ? 'capture-indicator' : 'move-indicator';
                    square.appendChild(indicator);
                }
            }

            square.onclick = () => handleSquareClick(actualR, actualC);
            boardEl.appendChild(square);
        }
    }
    renderBoardArrows(boardEl);
}

function getPieceImage(piece) {
    const basePath = '/public/';
    let map = {
        'P': 'wp.svg', 'N': 'wn.svg', 'B': 'wb.svg', 'R': 'wr.svg', 'Q': 'wq.svg', 'K': 'wk.svg',
        'p': 'bp.svg', 'n': 'bn.svg', 'b': 'bb.svg', 'r': 'br.svg', 'q': 'bq.svg', 'k': 'bk.svg'
    };
    return map[piece] ? basePath + map[piece] : '';
}

function handleSquareClick(r, c) {
    if (!gameActive || isAnimating) return;
    if (gameMode !== 'offline' && turn !== playerColor) return;

    let piece = board[r][c];
    let color = piece ? (piece === piece.toUpperCase() ? 'white' : 'black') : null;

    if (selectedSquare) {
        let isValid = false;
        for (let i = 0; i < validMoves.length; i++) {
            if (validMoves[i].row === r && validMoves[i].col === c) {
                isValid = true;
                break;
            }
        }
        if (isValid) {
            let sr = selectedSquare.row;
            let sc = selectedSquare.col;
            selectedSquare = null;
            validMoves = [];
            hintSquare = null;

            animateAndMakeMove(sr, sc, r, c, function() {
                checkGameEndConditions();
                if (gameActive && gameMode === 'bot' && turn !== playerColor) {
                    setTimeout(triggerBotMove, 200);
                }
            }, true);
            return;
        }
    }

    if (piece && (gameMode === 'offline' ? color === turn : color === playerColor)) {
        selectedSquare = { row: r, col: c };
        validMoves = getValidMoves(r, c);
        hintSquare = null;
        renderBoard();
    } else {
        selectedSquare = null;
        validMoves = [];
        renderBoard();
    }
}

function animateAndMakeMove(sr, sc, tr, tc, callback, isLocal = true) {
    isAnimating = true;
    let boardEl = document.getElementById('chessboard') || document.getElementById('board');
    let piece = board[sr][sc];
    let targetPiece = board[tr][tc];

    playSound(targetPiece ? 'capture' : 'move');

    if (gameMode === 'friend' && isLocal && myRoomId && socket) {
        socket.emit('make-move', { roomId: myRoomId, move: { sr, sc, tr, tc } });
    }

    if (!boardEl) {
        executeMoveLogic(sr, sc, tr, tc);
        renderBoard();
        isAnimating = false;
        if (callback) callback();
        return;
    }

    let startSquareEl = boardEl.querySelector(`[data-row='${sr}'][data-col='${sc}']`);
    let targetSquareEl = boardEl.querySelector(`[data-row='${tr}'][data-col='${tc}']`);
    let pieceImg = startSquareEl ? startSquareEl.querySelector('img') : null;

    if (!pieceImg || !targetSquareEl) {
        executeMoveLogic(sr, sc, tr, tc);
        renderBoard();
        isAnimating = false;
        if (callback) callback();
        return;
    }

    let startRect = startSquareEl.getBoundingClientRect();
    let targetRect = targetSquareEl.getBoundingClientRect();
    let dx = targetRect.left - startRect.left;
    let dy = targetRect.top - startRect.top;

    pieceImg.style.position = 'absolute';
    pieceImg.style.zIndex = '100';
    pieceImg.style.transition = 'transform 0.18s ease-in-out';
    pieceImg.style.transform = `translate(${dx}px, ${dy}px)`;

    setTimeout(() => {
        executeMoveLogic(sr, sc, tr, tc);
        renderBoard();
        isAnimating = false;
        if (callback) callback();
    }, 180);
}

function saveState() {
    moveHistory.push({
        board: board.map(row => row.slice()),
        turn: turn,
        castlingRights: { ...castlingRights },
        enPassantSquare: enPassantSquare ? { ...enPassantSquare } : null,
        historyLogLength: historyLog.length
    });
}

function executeMoveLogic(sr, sc, tr, tc) {
    if (turn === playerColor) {
        lastPlayerMoveTime = Date.now();
    }
    let fenBefore = getFen();
    let boardBefore = board.map(row => row.slice());
    let moveTurn = turn;
    let isPlayerMove = (turn === playerColor);
    let piece = board[sr][sc];
    let targetPiece = board[tr][tc];
    let fileChars = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    let uci = `${fileChars[sc]}${8 - sr}${fileChars[tc]}${8 - tr}`;
    let promoChar = (piece && piece.toLowerCase() === 'p' && (tr === 0 || tr === 7)) ? 'Q' : '';
    if (promoChar) uci += 'q';

    // Build base FIDE SAN before mutating board
    let baseSan = buildSanForMove(boardBefore, sr, sc, tr, tc, castlingRights, enPassantSquare, promoChar);

    saveState();

    if (piece && piece.toLowerCase() === 'k' && Math.abs(tc - sc) === 2) {
        if (tc === 6) {
            board[tr][5] = board[tr][7];
            board[tr][7] = '';
        } else if (tc === 2) {
            board[tr][3] = board[tr][0];
            board[tr][0] = '';
        }
    }

    if (piece && piece.toLowerCase() === 'p' && enPassantSquare && tr === enPassantSquare.row && tc === enPassantSquare.col) {
        board[sr][tc] = '';
    }

    if (piece && piece.toLowerCase() === 'p' && Math.abs(tr - sr) === 2) {
        enPassantSquare = { row: (sr + tr) / 2, col: sc };
    } else {
        enPassantSquare = null;
    }

    if (piece === 'K') { castlingRights.K = false; castlingRights.Q = false; }
    if (piece === 'k') { castlingRights.k = false; castlingRights.q = false; }
    if (piece === 'R' && sr === 7 && sc === 0) castlingRights.Q = false;
    if (piece === 'R' && sr === 7 && sc === 7) castlingRights.K = false;
    if (piece === 'r' && sr === 0 && sc === 0) castlingRights.q = false;
    if (piece === 'r' && sr === 0 && sc === 7) castlingRights.k = false;

    board[tr][tc] = piece;
    board[sr][sc] = '';

    if (piece === 'P' && tr === 0) board[tr][tc] = 'Q';
    if (piece === 'p' && tr === 7) board[tr][tc] = 'q';

    turn = turn === 'white' ? 'black' : 'white';
    updateClocksDisplay();

    // Append '+' for check or '#' for checkmate
    let san = appendCheckOrMateSuffix(baseSan, board, turn, castlingRights, enPassantSquare);

    historyLog.push(san);
    updateMoveHistoryDisplay();

    let fenAfter = getFen();
    let boardAfter = board.map(row => row.slice());

    let record = {
        index: gameMovesRecord.length,
        moveNumber: Math.floor(gameMovesRecord.length / 2) + 1,
        turn: moveTurn,
        isPlayerMove: isPlayerMove,
        sr, sc, tr, tc,
        piece: piece,
        targetPiece: targetPiece,
        uci: uci,
        san: san,
        moveStr: san,
        fenBefore: fenBefore,
        fenAfter: fenAfter,
        boardBefore: boardBefore,
        boardAfter: boardAfter,
        analysis: null
    };
    gameMovesRecord.push(record);

    // Update Live Opening Banner in both Online and Offline modes
    updateOpeningBanner();

    // Reset temporary highlight indicators & arrows on new move
    analysisHighlights = { blunder: null, inaccuracy: null, punish: null, best: null };
    analysisArrows = [];

    // Live Move Analysis for Offline & Bot Match
    if ((gameMode === 'bot' && isPlayerMove) || gameMode === 'offline') {
        activeSquareBadges = {};
        currentLiveBlunderData = null;
        analyzePlayerMoveLive(record);
    }
}

window.onMoveHistoryClick = function(moveIdx) {
    if (!isReviewMode) return;
    if (moveIdx >= 0 && moveIdx < gameMovesRecord.length) {
        displayReviewStep(moveIdx);
    }
};

function updateMoveHistoryDisplay() {
    let listEl = document.getElementById('moveHistoryList') || document.getElementById('move-history');
    if (!listEl) return;
    listEl.innerHTML = '';
    for (let i = 0; i < historyLog.length; i += 2) {
        let moveNum = Math.floor(i / 2) + 1;
        let whiteMove = historyLog[i] || '';
        let blackMove = historyLog[i + 1] || '';

        let div = document.createElement('div');
        div.className = 'move-row-line';

        let numSpan = document.createElement('span');
        numSpan.className = 'move-num-lbl';
        numSpan.innerText = `${moveNum}.`;
        div.appendChild(numSpan);

        if (whiteMove) {
            let wSpan = document.createElement('span');
            wSpan.className = 'move-token' + (isReviewMode && postGameReviewIndex === i ? ' active-review-move' : '');
            wSpan.innerText = whiteMove;
            wSpan.onclick = () => onMoveHistoryClick(i);
            div.appendChild(wSpan);
        }

        if (blackMove) {
            let bSpan = document.createElement('span');
            bSpan.className = 'move-token' + (isReviewMode && postGameReviewIndex === (i + 1) ? ' active-review-move' : '');
            bSpan.innerText = blackMove;
            bSpan.onclick = () => onMoveHistoryClick(i + 1);
            div.appendChild(bSpan);
        }

        listEl.appendChild(div);
    }
    if (!isReviewMode) {
        listEl.scrollTop = listEl.scrollHeight;
    }
}

window.undoMove = function() {
    if (moveHistory.length === 0 || !gameActive) return;
    if (gameMode === 'friend') {
        alert('Undo is disabled in multiplayer mode.');
        return;
    }
    
    let stepsToUndo = (turn === playerColor && moveHistory.length >= 2) ? 2 : 1;
    if (stepsToUndo > moveHistory.length) stepsToUndo = moveHistory.length;

    for (let i = 0; i < stepsToUndo; i++) {
        let prevState = moveHistory.pop();
        if (prevState) {
            board = prevState.board;
            turn = prevState.turn;
            castlingRights = prevState.castlingRights;
            enPassantSquare = prevState.enPassantSquare;
            historyLog = historyLog.slice(0, prevState.historyLogLength);
            gameMovesRecord.pop();
        }
    }
    selectedSquare = null;
    validMoves = [];
    hintSquare = null;
    activeSquareBadges = {};
    analysisHighlights = { blunder: null, inaccuracy: null, punish: null, best: null };
    analysisArrows = [];
    currentLiveBlunderData = null;
    liveAnalysisSeq++;
    let liveBlunderAct = document.getElementById('liveBlunderAction');
    if (liveBlunderAct) liveBlunderAct.classList.add('hidden');
    let liveBadge = document.getElementById('liveMoveBadge');
    if (liveBadge) { liveBadge.className = 'classification-pill waiting'; liveBadge.innerText = 'Move undone'; }
    updateMoveHistoryDisplay();
    updateOpeningBanner();
    renderBoard();
};

window.resignGame = function() {
    if (!gameActive) return;
    if (confirm("Are you sure you want to resign this match?")) {
        gameActive = false;
        stopClockTimer();
        if (gameMode === 'friend' && socket && myRoomId) {
            socket.emit('resign-game', { roomId: myRoomId });
        } else {
            showGameOverModal("Resignation", `You resigned. Stockfish AI wins the match!`);
        }
    }
};

function showGameOverModal(title, message, eloData = null) {
    let titleEl = document.getElementById('gameOverTitle');
    let msgEl = document.getElementById('gameOverMessage');
    let modalEl = document.getElementById('gameOverModal');
    let eloBoxEl = document.getElementById('gameOverEloBox');
    let eloChangeEl = document.getElementById('gameOverEloChange');
    let eloNewEl = document.getElementById('gameOverEloNew');

    if (titleEl) titleEl.innerText = title;
    if (msgEl) msgEl.innerText = message;

    if (eloBoxEl) {
        if (eloData && eloData.eloChange !== undefined && isRankedMatch) {
            eloBoxEl.classList.remove('hidden');
            const change = eloData.eloChange;
            if (change > 0) {
                eloChangeEl.className = 'elo-change-pill positive';
                eloChangeEl.innerText = `+${change}`;
            } else if (change < 0) {
                eloChangeEl.className = 'elo-change-pill negative';
                eloChangeEl.innerText = `${change}`;
            } else {
                eloChangeEl.className = 'elo-change-pill neutral';
                eloChangeEl.innerText = `0`;
            }
            if (eloNewEl) eloNewEl.innerText = `Rating: ${eloData.newRating}`;
        } else {
            eloBoxEl.classList.add('hidden');
        }
    }

    if (modalEl) {
        modalEl.classList.remove('hidden');
    }

    // Show review button in arena sidebar once game ends
    let arenaAnalyseBtn = document.getElementById('btn-arena-analyse');
    if (arenaAnalyseBtn) arenaAnalyseBtn.classList.remove('hidden');
}

window.requestHint = function() {
    if (gameMode === 'friend') {
        alert("Hints are disabled in multiplayer matches.");
        return;
    }
    ensureBotEngine();
    if (!stockfish || !gameActive || turn !== playerColor) return;
    isHintActive = true;
    let fen = getFen();
    stockfish.postMessage('position fen ' + fen);
    stockfish.postMessage('go movetime 400');
};

function showHintMove(bestMoveStr) {
    let sc = bestMoveStr.charCodeAt(0) - 97;
    let sr = 8 - parseInt(bestMoveStr[1]);
    let tc = bestMoveStr.charCodeAt(2) - 97;
    let tr = 8 - parseInt(bestMoveStr[3]);
    hintSquare = { row: tr, col: tc };
    renderBoard();
}

function triggerFallbackBotMove() {
    if (!gameActive || gameMode !== 'bot') return;
    let allMoves = [];
    for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
            let piece = board[r][c];
            if (piece && ((turn === 'white' && piece === piece.toUpperCase()) || (turn === 'black' && piece === piece.toLowerCase()))) {
                let moves = getValidMoves(r, c);
                for (let i = 0; i < moves.length; i++) {
                    let m = moves[i];
                    allMoves.push({ sr: r, sc: c, tr: m.row, tc: m.col });
                }
            }
        }
    }
    if (allMoves.length > 0) {
        let randomMove = allMoves[Math.floor(Math.random() * allMoves.length)];
        animateAndMakeMove(randomMove.sr, randomMove.sc, randomMove.tr, randomMove.tc, function() {
            checkGameEndConditions();
        }, false);
    }
}

function triggerBotMove() {
    if (!gameActive || gameMode !== 'bot') return;
    ensureBotEngine();
    if (!stockfish) {
        setTimeout(triggerFallbackBotMove, 300);
        return;
    }

    let skillLevel = 20;
    let movetime = 1000;

    if (selectedBotRating <= 800) {
        skillLevel = 1;
        movetime = 300;
    } else if (selectedBotRating <= 1200) {
        skillLevel = 5;
        movetime = 500;
    } else if (selectedBotRating <= 1600) {
        skillLevel = 12;
        movetime = 800;
    } else {
        skillLevel = 20;
        movetime = 1200;
    }

    stockfish.postMessage('setoption name Skill Level value ' + skillLevel);
    let fen = getFen();
    stockfish.postMessage('position fen ' + fen);
    stockfish.postMessage('go movetime ' + movetime);
}

function executeEngineMove(bestMoveStr) {
    if (bestMoveStr === '(none)' || !gameActive || gameMode !== 'bot') return;

    let sc = bestMoveStr.charCodeAt(0) - 97;
    let sr = 8 - parseInt(bestMoveStr[1]);
    let tc = bestMoveStr.charCodeAt(2) - 97;
    let tr = 8 - parseInt(bestMoveStr[3]);

    animateAndMakeMove(sr, sc, tr, tc, function() {
        checkGameEndConditions();
    }, false);
}

function checkGameEndConditions() {
    if (!hasAnyLegalMoves(turn)) {
        gameActive = false;
        stopClockTimer();
        let inCheck = isKingPosAttacked(board, turn, turn === 'white' ? 'black' : 'white');
        setTimeout(() => {
            if (inCheck) {
                let winner = turn === 'white' ? 'black' : 'white';
                if (gameMode === 'friend' && socket && myRoomId) {
                    socket.emit('claim-checkmate', { roomId: myRoomId, winnerColor: winner });
                } else {
                    let winName = winner === 'white' ? 'White' : 'Black';
                    showGameOverModal("Checkmate!", `${winName} wins by checkmate.`);
                }
            } else {
                if (gameMode === 'friend' && socket && myRoomId) {
                    socket.emit('claim-draw', { roomId: myRoomId, reason: 'stalemate' });
                } else {
                    showGameOverModal("Stalemate!", `Game drawn by stalemate.`);
                }
            }
        }, 150);
    }
}

function getFen() {
    let fen = '';
    for (let r = 0; r < 8; r++) {
        let emptyCount = 0;
        for (let c = 0; c < 8; c++) {
            let p = board[r][c];
            if (!p) {
                emptyCount++;
            } else {
                if (emptyCount > 0) { fen += emptyCount; emptyCount = 0; }
                fen += p;
            }
        }
        if (emptyCount > 0) fen += emptyCount;
        if (r < 7) fen += '/';
    }
    let castlingStr = '';
    if (castlingRights.K) castlingStr += 'K';
    if (castlingRights.Q) castlingStr += 'Q';
    if (castlingRights.k) castlingStr += 'k';
    if (castlingRights.q) castlingStr += 'q';
    if (castlingStr === '') castlingStr = '-';

    let epStr = '-';
    if (enPassantSquare) {
        let fileChar = String.fromCharCode(97 + enPassantSquare.col);
        let rankNum = 8 - enPassantSquare.row;
        epStr = fileChar + rankNum;
    }

    fen += ` ${turn[0]} ${castlingStr} ${epStr} 0 1`;
    return fen;
}

function getValidMovesOnState(b, row, col, castlingState, epSquare) {
    let piece = b[row][col];
    if (!piece) return [];
    let color = piece === piece.toUpperCase() ? 'white' : 'black';
    let rawMoves = [];
    let p = piece.toLowerCase();
    let cr = castlingState || { K: false, Q: false, k: false, q: false };

    if (p === 'p') {
        let dir = color === 'white' ? -1 : 1;
        let startRow = color === 'white' ? 6 : 1;
        let r = row + dir;
        if (r >= 0 && r < 8 && !b[r][col]) {
            rawMoves.push({ row: r, col: col });
            if (row === startRow && !b[row + 2 * dir][col] && !b[r][col]) {
                rawMoves.push({ row: row + 2 * dir, col: col });
            }
        }
        for (let i = 0; i < 2; i++) {
            let dc = (i === 0 ? -1 : 1);
            let c = col + dc;
            if (c >= 0 && c < 8 && r >= 0 && r < 8) {
                let target = b[r][c];
                if (target && (target === target.toUpperCase() ? 'white' : 'black') !== color) {
                    rawMoves.push({ row: r, col: c });
                }
                if (epSquare && epSquare.row === r && epSquare.col === c) {
                    rawMoves.push({ row: r, col: c });
                }
            }
        }
    } else if (p === 'n') {
        let steps = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]];
        for (let i = 0; i < steps.length; i++) {
            let s = steps[i];
            let r = row + s[0], c = col + s[1];
            if (r >= 0 && r < 8 && c >= 0 && c < 8) {
                let target = b[r][c];
                if (!target || (target === target.toUpperCase() ? 'white' : 'black') !== color) {
                    rawMoves.push({ row: r, col: c });
                }
            }
        }
    } else if (p === 'b' || p === 'r' || p === 'q') {
        let dirs = [];
        if (p === 'b' || p === 'q') dirs.push([-1,-1], [-1,1], [1,-1], [1,1]);
        if (p === 'r' || p === 'q') dirs.push([-1,0], [1,0], [0,-1], [0,1]);
        for (let i = 0; i < dirs.length; i++) {
            let d = dirs[i];
            let r = row + d[0], c = col + d[1];
            while (r >= 0 && r < 8 && c >= 0 && c < 8) {
                let target = b[r][c];
                if (!target) {
                    rawMoves.push({ row: r, col: c });
                } else {
                    if ((target === target.toUpperCase() ? 'white' : 'black') !== color) {
                        rawMoves.push({ row: r, col: c });
                    }
                    break;
                }
                r += d[0]; c += d[1];
            }
        }
    } else if (p === 'k') {
        let dirs = [[-1,-1],[-1,0],[-1,1],[0,-1],[0,1],[1,-1],[1,0],[1,1]];
        for (let i = 0; i < dirs.length; i++) {
            let d = dirs[i];
            let r = row + d[0], c = col + d[1];
            if (r >= 0 && r < 8 && c >= 0 && c < 8) {
                let target = b[r][c];
                if (!target || (target === target.toUpperCase() ? 'white' : 'black') !== color) {
                    rawMoves.push({ row: r, col: c });
                }
            }
        }
        let oppColor = color === 'white' ? 'black' : 'white';
        if (color === 'white' && row === 7 && col === 4) {
            if (cr.K && !b[7][5] && !b[7][6] && !isSquareAttackedOnBoard(b, 7, 4, oppColor) && !isSquareAttackedOnBoard(b, 7, 5, oppColor) && !isSquareAttackedOnBoard(b, 7, 6, oppColor)) {
                rawMoves.push({ row: 7, col: 6 });
            }
            if (cr.Q && !b[7][1] && !b[7][2] && !b[7][3] && !isSquareAttackedOnBoard(b, 7, 4, oppColor) && !isSquareAttackedOnBoard(b, 7, 3, oppColor) && !isSquareAttackedOnBoard(b, 7, 2, oppColor)) {
                rawMoves.push({ row: 7, col: 2 });
            }
        } else if (color === 'black' && row === 0 && col === 4) {
            if (cr.k && !b[0][5] && !b[0][6] && !isSquareAttackedOnBoard(b, 0, 4, oppColor) && !isSquareAttackedOnBoard(b, 0, 5, oppColor) && !isSquareAttackedOnBoard(b, 0, 6, oppColor)) {
                rawMoves.push({ row: 0, col: 6 });
            }
            if (cr.q && !b[0][1] && !b[0][2] && !b[0][3] && !isSquareAttackedOnBoard(b, 0, 4, oppColor) && !isSquareAttackedOnBoard(b, 0, 3, oppColor) && !isSquareAttackedOnBoard(b, 0, 2, oppColor)) {
                rawMoves.push({ row: 0, col: 2 });
            }
        }
    }

    let legalMoves = [];
    for (let i = 0; i < rawMoves.length; i++) {
        let m = rawMoves[i];
        let tempBoard = b.map(r => r.slice());
        if (p === 'p' && epSquare && m.row === epSquare.row && m.col === epSquare.col) {
            tempBoard[row][m.col] = '';
        }
        tempBoard[m.row][m.col] = tempBoard[row][col];
        tempBoard[row][col] = '';

        if (!isKingPosAttacked(tempBoard, color, color === 'white' ? 'black' : 'white')) {
            legalMoves.push(m);
        }
    }
    return legalMoves;
}

function getValidMoves(row, col) {
    return getValidMovesOnState(board, row, col, castlingRights, enPassantSquare);
}

function hasAnyLegalMovesOnState(b, color, castlingState, epSquare) {
    for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
            let piece = b[r][c];
            if (piece && ((color === 'white' && piece === piece.toUpperCase()) || (color === 'black' && piece === piece.toLowerCase()))) {
                let moves = getValidMovesOnState(b, r, c, castlingState, epSquare);
                if (moves.length > 0) return true;
            }
        }
    }
    return false;
}

function buildSanForMove(boardState, sr, sc, tr, tc, castlingState, epSquare, promoChar = '') {
    if (!boardState || sr < 0 || sr > 7 || sc < 0 || sc > 7 || tr < 0 || tr > 7 || tc < 0 || tc > 7) {
        return '';
    }
    let piece = boardState[sr][sc];
    if (!piece) return '';
    let pUpper = piece.toUpperCase();
    let fileChars = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    let dest = fileChars[tc] + (8 - tr);

    // Castling
    if (pUpper === 'K' && Math.abs(tc - sc) === 2) {
        return tc === 6 ? 'O-O' : 'O-O-O';
    }

    let target = boardState[tr][tc];
    let isEnPassant = (pUpper === 'P' && sc !== tc && !target);
    let isCapture = !!target || isEnPassant;

    if (pUpper === 'P') {
        let promo = promoChar ? `=${promoChar.toUpperCase()}` : ((tr === 0 || tr === 7) ? '=Q' : '');
        return isCapture ? `${fileChars[sc]}x${dest}${promo}` : `${dest}${promo}`;
    }

    // Disambiguation for N, B, R, Q
    let disambig = '';
    if (pUpper !== 'K') {
        let samePieces = [];
        for (let r = 0; r < 8; r++) {
            for (let c = 0; c < 8; c++) {
                if ((r !== sr || c !== sc) && boardState[r][c] === piece) {
                    let legal = getValidMovesOnState(boardState, r, c, castlingState, epSquare);
                    if (legal.some(m => m.row === tr && m.col === tc)) {
                        samePieces.push({ row: r, col: c });
                    }
                }
            }
        }
        if (samePieces.length > 0) {
            let sameFile = samePieces.some(s => s.col === sc);
            let sameRank = samePieces.some(s => s.row === sr);
            if (!sameFile) {
                disambig = fileChars[sc];
            } else if (!sameRank) {
                disambig = String(8 - sr);
            } else {
                disambig = fileChars[sc] + (8 - sr);
            }
        }
    }

    return `${pUpper}${disambig}${isCapture ? 'x' : ''}${dest}`;
}

function appendCheckOrMateSuffix(baseSan, postBoard, oppColor, postCastling, postEp) {
    if (!baseSan) return baseSan;
    let attackerColor = oppColor === 'white' ? 'black' : 'white';
    let inCheck = isKingPosAttacked(postBoard, oppColor, attackerColor);
    if (!inCheck) return baseSan;
    let hasLegal = hasAnyLegalMovesOnState(postBoard, oppColor, postCastling, postEp);
    return baseSan + (hasLegal ? '+' : '#');
}

function getCurrentOpeningInfo() {
    if (typeof detectChessOpening !== 'function' || gameMovesRecord.length === 0) {
        return null;
    }
    let sanList = gameMovesRecord.map(r => r.san || r.moveStr);
    return detectChessOpening(sanList);
}

function updateOpeningBanner() {
    let ecoEl = document.getElementById('openingEcoBadge');
    let nameEl = document.getElementById('openingNameText');
    if (!nameEl) return null;

    if (gameMovesRecord.length === 0) {
        if (ecoEl) ecoEl.classList.add('hidden');
        nameEl.innerText = 'Starting Position';
        return null;
    }

    let opening = getCurrentOpeningInfo();
    if (opening) {
        if (ecoEl) {
            ecoEl.innerText = opening.eco;
            ecoEl.classList.remove('hidden');
        }
        nameEl.innerText = opening.name;
    } else {
        if (ecoEl) ecoEl.classList.add('hidden');
        nameEl.innerText = 'Custom Opening';
    }
    return opening;
}

function isSquareAttackedOnBoard(b, r, c, attackerColor) {
    for (let row = 0; row < 8; row++) {
        for (let col = 0; col < 8; col++) {
            let piece = b[row][col];
            if (!piece) continue;
            let pColor = piece === piece.toUpperCase() ? 'white' : 'black';
            if (pColor === attackerColor) {
                if (canPieceAttackSquare(b, row, col, r, c)) return true;
            }
        }
    }
    return false;
}

function canPieceAttackSquare(b, sr, sc, tr, tc) {
    let piece = b[sr][sc].toLowerCase();
    let color = b[sr][sc] === b[sr][sc].toUpperCase() ? 'white' : 'black';
    if (piece === 'p') {
        let dir = color === 'white' ? -1 : 1;
        return tr === sr + dir && Math.abs(tc - sc) === 1;
    }
    if (piece === 'n') {
        let dr = Math.abs(tr - sr), dc = Math.abs(tc - sc);
        return (dr === 2 && dc === 1) || (dr === 1 && dc === 2);
    }
    if (piece === 'k') {
        return Math.abs(tr - sr) <= 1 && Math.abs(tc - sc) <= 1;
    }
    if (piece === 'b' || piece === 'r' || piece === 'q') {
        let dr = tr - sr, dc = tc - sc;
        if (piece === 'b' && Math.abs(dr) !== Math.abs(dc)) return false;
        if (piece === 'r' && dr !== 0 && dc !== 0) return false;
        if (piece === 'q' && Math.abs(dr) !== Math.abs(dc) && dr !== 0 && dc !== 0) return false;
        
        let stepR = dr === 0 ? 0 : dr / Math.abs(dr);
        let stepC = dc === 0 ? 0 : dc / Math.abs(dc);
        let currR = sr + stepR, currC = sc + stepC;
        while (currR !== tr || currC !== tc) {
            let target = b[currR][currC];
            if (target && target !== '') return false;
            currR += stepR; currC += stepC;
        }
        return true;
    }
    return false;
}

function isKingPosAttacked(b, color, attackerColor) {
    let kingChar = color === 'white' ? 'K' : 'k';
    let kr = -1, kc = -1;
    for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
            if (b[r][c] === kingChar) { kr = r; kc = c; break; }
        }
    }
    if (kr === -1) return false;
    return isSquareAttackedOnBoard(b, kr, kc, attackerColor);
}

function hasAnyLegalMoves(color) {
    return hasAnyLegalMovesOnState(board, color, castlingRights, enPassantSquare);
}

// -------------------------------------------------------------
// MULTIPLAYER & ONLINE SEARCH/INVITE SYSTEM
// -------------------------------------------------------------

// Register user with backend
window.registerUserWithSocket = function(user) {
    if (socket && user) {
        socket.emit('register-user', {
            userId: user.googleId || user.userId,
            googleId: user.googleId || '',
            name: user.name,
            username: user.username || user.name,
            country: user.country || '',
            countryFlag: user.countryFlag || '',
            profilePic: user.profilePic || '',
            rating: user.rating || 1200
        });
        socket.emit('get-online-players');
    }
};

// Render online players list in UI (skipped while lobby is hidden to save mobile CPU)
function renderOnlinePlayers(players) {
    latestOnlinePlayers = players;
    const lobbyEl = document.getElementById('lobby-section');
    if (lobbyEl && lobbyEl.classList.contains('hidden')) {
        return;
    }

    const listEl = document.getElementById('onlinePlayersList');
    const countEl = document.getElementById('onlineCount');
    if (!listEl) return;
    
    const myId = window.currentUser ? (window.currentUser.googleId || window.currentUser.userId) : null;
    
    // Filter out yourself
    const others = (players || []).filter(p => {
        if (socket && p.socketId === socket.id) return false;
        if (myId && p.userId === myId) return false;
        return true;
    });

    if (countEl) countEl.innerText = others.length;

    if (others.length === 0) {
        listEl.innerHTML = `
            <div style="padding: 16px; text-align: center; color: var(--text-muted); font-size: 0.85rem;">
                No other players online right now.<br>
                <span style="font-size: 0.75rem; color: #888;">Open another tab or device to challenge friends!</span>
            </div>
        `;
        return;
    }

    listEl.innerHTML = others.map(p => {
        const displayName = p.username || p.name;
        const avatar = p.avatar || `https://api.dicebear.com/7.x/bottts/svg?seed=${encodeURIComponent(displayName)}`;
        const isBusy = p.inGame;
        const flag = p.countryFlag ? `${p.countryFlag} ` : '';
        return `
            <div class="player-item">
                <div class="player-meta">
                    <img src="${avatar}" class="player-avatar-small" alt="${escapeHtml(displayName)}">
                    <div>
                        <div class="player-name-text">
                            ${flag}<strong>@${escapeHtml(displayName)}</strong>
                        </div>
                        <div style="display:flex; align-items:center; gap:6px; margin-top:2px;">
                            <span class="player-status-badge ${isBusy ? 'badge-ingame' : 'badge-online'}">
                                ${isBusy ? 'In Match' : 'Online'}
                            </span>
                            <span style="font-size:0.75rem; color:#888;">Elo ${p.rating || 1200}</span>
                        </div>
                    </div>
                </div>
                <button class="btn-challenge" ${isBusy ? 'disabled' : ''} onclick="challengePlayer('${p.socketId}', '${escapeHtml(displayName)}')">
                    ${isBusy ? 'In Game' : '⚔️ Invite'}
                </button>
            </div>
        `;
    }).join('');
}

// Live Search & Filter
let searchDebounce = null;
window.onFriendSearchInput = function() {
    clearTimeout(searchDebounce);
    searchDebounce = setTimeout(() => {
        searchFriend();
    }, 250);
};

window.searchFriend = function() {
    const input = document.getElementById('friend-search-input');
    const query = input ? input.value.trim() : '';
    if (socket) {
        socket.emit('search-players', { query });
    }
};

window.refreshOnlinePlayers = function() {
    const input = document.getElementById('friend-search-input');
    if (input) input.value = '';
    if (socket) {
        socket.emit('get-online-players');
    }
};

// Challenge Action: Invite another player
window.challengePlayer = function(targetSocketId, targetName) {
    if (!socket) return alert("Not connected to game server! Make sure server is running.");
    outgoingChallengeId = null;
    socket.emit('send-challenge', { targetSocketId });
};

// Cancel sent challenge
window.cancelOutgoingChallenge = function() {
    if (socket && outgoingChallengeId) {
        socket.emit('cancel-challenge', { challengeId: outgoingChallengeId });
    }
    outgoingChallengeId = null;
    const modal = document.getElementById('waitingChallengeModal');
    if (modal) modal.classList.add('hidden');
};

// Challenge Modal: Accept Incoming
window.acceptIncomingChallenge = function() {
    if (challengeCountdownTimer) clearInterval(challengeCountdownTimer);
    if (incomingChallengeData && socket) {
        socket.emit('respond-challenge', {
            challengeId: incomingChallengeData.challengeId,
            accept: true
        });
    }
    const modal = document.getElementById('incomingChallengeModal');
    if (modal) modal.classList.add('hidden');
    incomingChallengeData = null;
};

// Challenge Modal: Decline Incoming
window.declineIncomingChallenge = function() {
    if (challengeCountdownTimer) clearInterval(challengeCountdownTimer);
    if (incomingChallengeData && socket) {
        socket.emit('respond-challenge', {
            challengeId: incomingChallengeData.challengeId,
            accept: false
        });
    }
    const modal = document.getElementById('incomingChallengeModal');
    if (modal) modal.classList.add('hidden');
    incomingChallengeData = null;
};

// Socket.io Event Listeners
if (socket) {
    socket.on('connect', () => {
        console.log('Connected to Chess Server:', socket.id);
        if (window.currentUser) {
            window.registerUserWithSocket(window.currentUser);
        }
    });

    // Update list of online players
    socket.on('online-users-updated', (players) => {
        renderOnlinePlayers(players);
    });

    socket.on('search-results', (players) => {
        renderOnlinePlayers(players);
    });

    // Matchmaking events
    socket.on('match-searching', () => {
        const modal = document.getElementById('matchmakingModal');
        if (modal) modal.classList.remove('hidden');
    });

    socket.on('match-cancelled', () => {
        window.cancelMatchmaking();
    });

    socket.on('match-error', (msg) => {
        window.cancelMatchmaking();
        alert(msg);
    });

    // Challenge sent confirmation
    socket.on('challenge-sent', (data) => {
        outgoingChallengeId = data.challengeId;
        const targetNameEl = document.getElementById('waitingTargetName');
        if (targetNameEl) targetNameEl.innerText = data.toName;
        const modal = document.getElementById('waitingChallengeModal');
        if (modal) modal.classList.remove('hidden');
    });

    // Incoming challenge
    socket.on('receive-challenge', (data) => {
        incomingChallengeData = data;
        const modal = document.getElementById('incomingChallengeModal');
        const nameEl = document.getElementById('challengerName');
        const avatarEl = document.getElementById('challengerAvatar');
        const secEl = document.getElementById('challengeSeconds');
        
        if (nameEl) nameEl.innerText = data.fromName;
        if (avatarEl) avatarEl.src = data.fromAvatar || `https://api.dicebear.com/7.x/bottts/svg?seed=${encodeURIComponent(data.fromName)}`;
        
        challengeSecondsLeft = 30;
        if (secEl) secEl.innerText = challengeSecondsLeft;
        
        if (challengeCountdownTimer) clearInterval(challengeCountdownTimer);
        challengeCountdownTimer = setInterval(() => {
            challengeSecondsLeft--;
            if (secEl) secEl.innerText = challengeSecondsLeft;
            if (challengeSecondsLeft <= 0) {
                clearInterval(challengeCountdownTimer);
                window.declineIncomingChallenge();
            }
        }, 1000);

        if (modal) modal.classList.remove('hidden');
    });

    // Challenge declined
    socket.on('challenge-declined', (data) => {
        outgoingChallengeId = null;
        const modal = document.getElementById('waitingChallengeModal');
        if (modal) modal.classList.add('hidden');
        alert(`${data.byName} declined your challenge.`);
    });

    // Challenge timeout
    socket.on('challenge-timeout', (data) => {
        outgoingChallengeId = null;
        const modal = document.getElementById('waitingChallengeModal');
        if (modal) modal.classList.add('hidden');
        alert(data.message || 'Challenge timed out.');
    });

    socket.on('challenge-expired', () => {
        if (challengeCountdownTimer) clearInterval(challengeCountdownTimer);
        const modal = document.getElementById('incomingChallengeModal');
        if (modal) modal.classList.add('hidden');
        incomingChallengeData = null;
    });

    socket.on('challenge-cancelled', () => {
        if (challengeCountdownTimer) clearInterval(challengeCountdownTimer);
        const modal = document.getElementById('incomingChallengeModal');
        if (modal) modal.classList.add('hidden');
        incomingChallengeData = null;
        alert("The match challenge was cancelled by the sender.");
    });

    socket.on('challenge-error', (msg) => {
        outgoingChallengeId = null;
        const modal = document.getElementById('waitingChallengeModal');
        if (modal) modal.classList.add('hidden');
        alert(msg);
    });

    // Game Start (Both from Matchmaking & Direct Challenge)
    socket.on('game-start', (data) => {
        window.cancelMatchmaking();
        if (challengeCountdownTimer) clearInterval(challengeCountdownTimer);
        const inModal = document.getElementById('incomingChallengeModal');
        if (inModal) inModal.classList.add('hidden');
        const outModal = document.getElementById('waitingChallengeModal');
        if (outModal) outModal.classList.add('hidden');

        myRoomId = data.roomId;
        gameMode = 'friend';
        playerColor = data.color;
        isRankedMatch = !!data.isRanked;
        gameTimeControl = data.timeControl || 300;
        whiteTimeRemaining = data.whiteTime !== undefined ? data.whiteTime : gameTimeControl;
        blackTimeRemaining = data.blackTime !== undefined ? data.blackTime : gameTimeControl;
        
        const opp = data.opponent || { name: 'Player (Online)', avatar: '', rating: 1200 };
        
        let oppName = document.getElementById('opponentNameText');
        if (oppName) {
            const oppFlag = opp.countryFlag ? `${opp.countryFlag} ` : '';
            const oppTitle = opp.username || opp.name;
            oppName.innerHTML = `${oppFlag}@${escapeHtml(oppTitle)}`;
        }

        let userHudName = document.getElementById('hud-player-name');
        if (userHudName && window.currentUser) {
            const userFlag = window.currentUser.countryFlag ? `${window.currentUser.countryFlag} ` : '';
            const userTitle = window.currentUser.username || window.currentUser.name;
            userHudName.innerHTML = `${userFlag}@${escapeHtml(userTitle)}`;
        }

        let oppAvatar = document.getElementById('hud-opponent-avatar');
        if (oppAvatar) {
            oppAvatar.src = opp.avatar || `https://api.dicebear.com/7.x/bottts/svg?seed=${encodeURIComponent(opp.username || opp.name)}`;
        }

        let oppBadge = document.getElementById('botRatingBadge');
        if (oppBadge) oppBadge.innerText = opp.rating ? `Elo ${opp.rating}` : 'Online';

        let userRatingBadge = document.getElementById('userRatingBadge');
        if (userRatingBadge && window.currentUser) {
            userRatingBadge.innerText = `Elo ${window.currentUser.rating || 1200}`;
        }

        // Disable Hint & Undo in multiplayer mode
        const hintBtn = document.getElementById('btn-hint');
        const undoBtn = document.getElementById('btn-undo');
        if (hintBtn) { hintBtn.disabled = true; hintBtn.style.opacity = '0.4'; }
        if (undoBtn) { undoBtn.disabled = true; undoBtn.style.opacity = '0.4'; }

        // Switch to Game Screen
        let lobbyEl = document.getElementById('lobby-section');
        if (lobbyEl) lobbyEl.classList.add('hidden');

        let gameContainer = document.getElementById('game-container');
        if (gameContainer) gameContainer.classList.remove('hidden');
        
        startGame();
    });

    // Opponent made a move
    socket.on('opp-move', (moveData) => {
        if (moveData.whiteTime !== undefined) whiteTimeRemaining = moveData.whiteTime;
        if (moveData.blackTime !== undefined) blackTimeRemaining = moveData.blackTime;
        updateClocksDisplay();

        const m = moveData.move || moveData;
        animateAndMakeMove(m.sr, m.sc, m.tr, m.tc, function() {
            checkGameEndConditions();
        }, false);
    });

    // Clock synchronization from server
    socket.on('clock-sync', (data) => {
        if (data.whiteTime !== undefined) whiteTimeRemaining = data.whiteTime;
        if (data.blackTime !== undefined) blackTimeRemaining = data.blackTime;
        updateClocksDisplay();
    });

    // Official game result with ELO updates
    socket.on('game-over-result', (data) => {
        gameActive = false;
        stopClockTimer();

        let title = "Game Over";
        let message = "";

        if (data.isWinner) {
            title = "Victory! 🏆";
            if (data.reason === 'checkmate') message = "You won by checkmate!";
            else if (data.reason === 'timeout') message = "Opponent ran out of time! You won on time!";
            else if (data.reason === 'resignation') message = "Opponent resigned! You won the match!";
            else if (data.reason === 'abandonment' || data.reason === 'disconnect') message = "Opponent disconnected. You won!";
            else message = "You won the match!";
        } else if (data.isDraw) {
            title = "Draw 🤝";
            message = `Game drawn by ${data.reason || 'agreement'}.`;
        } else {
            title = "Defeat";
            if (data.reason === 'checkmate') message = "You were checkmated.";
            else if (data.reason === 'timeout') message = "You ran out of time.";
            else if (data.reason === 'resignation') message = "You resigned.";
            else message = "Opponent won the match.";
        }

        // Update local rating if ranked
        if (data.newRating && window.currentUser) {
            window.currentUser.rating = data.newRating;
            localStorage.setItem('chessUser', JSON.stringify(window.currentUser));

            const nameEl = document.getElementById('user-display-name');
            if (nameEl) {
                const flag = window.currentUser.countryFlag ? `${window.currentUser.countryFlag} ` : '';
                nameEl.innerHTML = `${flag}@${window.currentUser.username || window.currentUser.name} <span style="font-size:0.75rem; color:#81b64c; background:rgba(129,182,76,0.15); padding:2px 6px; border-radius:4px; margin-left:4px;">${data.newRating}</span>`;
            }
            const userRatingBadge = document.getElementById('userRatingBadge');
            if (userRatingBadge) userRatingBadge.innerText = `Elo ${data.newRating}`;
        }

        showGameOverModal(title, message, data);
    });

    // Opponent resigned
    socket.on('opponent-resigned', () => {
        gameActive = false;
        stopClockTimer();
        showGameOverModal("Victory!", "Your opponent has resigned. You won the match! 🏆");
    });

    // Opponent disconnected or left
    socket.on('opponent-disconnected', () => {
        gameActive = false;
        stopClockTimer();
        showGameOverModal("Match Concluded", "Your opponent disconnected from the game.");
    });

    socket.on('opponent-left', () => {
        gameActive = false;
        stopClockTimer();
        showGameOverModal("Match Concluded", "Your opponent returned to the lobby.");
    });

    socket.on('room-error', (err) => {
        alert(err);
    });
}

/* ========================================================
   STOCKFISH MOVE ANALYSIS & COACH ENGINE
   ======================================================== */

function ensureAnalysisEngine() {
    if (analysisWorker) return analysisWorker;
    try {
        analysisWorker = new Worker('stockfish.js');
        analysisWorker.onmessage = function(event) {
            let data = event.data;
            if (typeof data === 'string') {
                handleAnalysisEngineMessage(data);
            }
        };
        analysisWorker.onerror = function(err) {
            console.warn('Analysis Worker error:', err);
        };
        analysisWorker.postMessage('uci');
        analysisWorker.postMessage('setoption name Skill Level value 20');
        analysisWorker.postMessage('setoption name Hash value 16');
        analysisWorker.postMessage('isready');
    } catch(e) {
        console.warn('Analysis Worker failed to init:', e);
        analysisWorker = null;
    }
    return analysisWorker;
}

function initAnalysisEngine() {
    return ensureAnalysisEngine();
}

function handleAnalysisEngineMessage(msg) {
    if (!currentEvalState) return;

    if (msg.includes('info') && (msg.includes('score cp') || msg.includes('score mate'))) {
        let cpMatch = msg.match(/score cp (-?\d+)/);
        if (cpMatch) {
            currentEvalState.scoreCp = parseInt(cpMatch[1], 10);
            currentEvalState.mate = null;
        }
        let mateMatch = msg.match(/score mate (-?\d+)/);
        if (mateMatch) {
            currentEvalState.mate = parseInt(mateMatch[1], 10);
        }
        let depthMatch = msg.match(/depth (\d+)/);
        if (depthMatch) {
            currentEvalState.depth = parseInt(depthMatch[1], 10);
        }
        let pvMatch = msg.match(/ pv (.+)/);
        if (pvMatch) {
            currentEvalState.pvMoves = pvMatch[1].trim().split(/\s+/);
        }
    }

    if (msg.includes('bestmove')) {
        let bmMatch = msg.match(/bestmove\s+(\S+)/);
        if (bmMatch) {
            currentEvalState.bestMove = bmMatch[1];
        }
        const res = { ...currentEvalState };
        const resolveFn = currentEvalState.resolve;
        currentEvalState = null;
        if (resolveFn) resolveFn(res);
    }
}

function evaluatePosition(fen, movetime = 300) {
    ensureAnalysisEngine();
    return new Promise((resolve) => {
        if (!analysisWorker) {
            return resolve({
                bestMove: null,
                scoreCp: 0,
                mate: null,
                pvMoves: [],
                depth: 0
            });
        }

        let isResolved = false;
        let timer = setTimeout(() => {
            if (!isResolved && currentEvalState && currentEvalState.resolve === safeResolve) {
                const res = { ...currentEvalState };
                currentEvalState = null;
                isResolved = true;
                resolve(res);
            }
        }, movetime + 600);

        function safeResolve(val) {
            if (isResolved) return;
            isResolved = true;
            clearTimeout(timer);
            resolve(val);
        }

        currentEvalState = {
            resolve: safeResolve,
            scoreCp: 0,
            mate: null,
            bestMove: null,
            pvMoves: [],
            depth: 0
        };

        analysisWorker.postMessage('stop');
        analysisWorker.postMessage('position fen ' + fen);
        analysisWorker.postMessage('go movetime ' + movetime);
    });
}

async function evaluatePositionCached(fen, movetime = 300) {
    if (!fen) return { bestMove: null, scoreCp: 0, mate: null, pvMoves: [], depth: 0 };
    let fenKey = fen.split(' ').slice(0, 4).join(' ');
    if (evalCache.has(fenKey)) {
        return evalCache.get(fenKey);
    }
    const res = await evaluatePosition(fen, movetime);
    evalCache.set(fenKey, res);
    return res;
}

function getPieceName(pieceChar) {
    if (!pieceChar) return 'Piece';
    const names = {
        'p': 'Pawn', 'n': 'Knight', 'b': 'Bishop', 'r': 'Rook', 'q': 'Queen', 'k': 'King',
        'P': 'Pawn', 'N': 'Knight', 'B': 'Bishop', 'R': 'Rook', 'Q': 'Queen', 'K': 'King'
    };
    return names[pieceChar] || 'Piece';
}

function getHindiPieceName(pieceChar) {
    if (!pieceChar) return 'Mohra';
    const names = {
        'p': 'Pyada (Pawn)', 'n': 'Ghoda (Knight)', 'b': 'Oont (Bishop)', 
        'r': 'Haathi (Rook)', 'q': 'Wazir (Queen)', 'k': 'Raja (King)',
        'P': 'Pyada (Pawn)', 'N': 'Ghoda (Knight)', 'B': 'Oont (Bishop)', 
        'R': 'Haathi (Rook)', 'Q': 'Wazir (Queen)', 'K': 'Raja (King)'
    };
    return names[pieceChar] || 'Mohra';
}

function uciToSanReadable(uci, boardState) {
    if (!uci || uci.length < 4) return uci || '';
    let sc = uci.charCodeAt(0) - 97;
    let sr = 8 - parseInt(uci[1], 10);
    let tc = uci.charCodeAt(2) - 97;
    let tr = 8 - parseInt(uci[3], 10);
    let promo = uci.length > 4 ? uci[4].toUpperCase() : '';

    if (sr < 0 || sr > 7 || sc < 0 || sc > 7 || tr < 0 || tr > 7 || tc < 0 || tc > 7) {
        return uci;
    }
    if (!boardState || !boardState[sr]) return uci;
    let piece = boardState[sr][sc];
    if (!piece) return uci;

    let baseSan = buildSanForMove(boardState, sr, sc, tr, tc, null, null, promo);
    if (!baseSan) return uci;

    let postBoard = boardState.map(r => r.slice());
    let pUpper = piece.toUpperCase();
    let moveColor = piece === pUpper ? 'white' : 'black';
    let oppColor = moveColor === 'white' ? 'black' : 'white';

    if (pUpper === 'K' && Math.abs(tc - sc) === 2) {
        if (tc === 6) {
            postBoard[tr][5] = postBoard[tr][7];
            postBoard[tr][7] = '';
        } else if (tc === 2) {
            postBoard[tr][3] = postBoard[tr][0];
            postBoard[tr][0] = '';
        }
    }
    if (pUpper === 'P' && sc !== tc && !postBoard[tr][tc]) {
        postBoard[sr][tc] = '';
    }
    postBoard[tr][tc] = piece;
    postBoard[sr][sc] = '';
    if (pUpper === 'P' && (tr === 0 || tr === 7)) {
        let pChar = promo ? promo.toUpperCase() : 'Q';
        postBoard[tr][tc] = moveColor === 'white' ? pChar : pChar.toLowerCase();
    }

    return appendCheckOrMateSuffix(baseSan, postBoard, oppColor, null, null);
}

function isSacrificeMove(record, evalAfter) {
    if (!record.piece) return false;
    let p = record.piece.toUpperCase();
    if (p === 'P' || p === 'K') return false;
    const pieceVals = { 'Q': 9, 'R': 5, 'B': 3, 'N': 3 };
    let movedVal = pieceVals[p] || 0;
    let capturedVal = record.targetPiece ? (pieceVals[record.targetPiece.toUpperCase()] || 1) : 0;
    if (capturedVal < movedVal && evalAfter && evalAfter.bestMove) {
        let punishTo = evalAfter.bestMove.substring(2, 4);
        let moveDest = record.uci.substring(2, 4);
        return punishTo === moveDest;
    }
    return false;
}

function classifyMove(record, evalBefore, evalAfter, isBook = false) {
    let scoreBefore = 0;
    if (evalBefore.mate !== null) {
        scoreBefore = evalBefore.mate > 0 ? 10000 : -10000;
    } else {
        scoreBefore = evalBefore.scoreCp || 0;
    }

    let scoreAfter = 0;
    if (evalAfter.mate !== null) {
        // In fenAfter, it is opponent's turn. If opponent mate > 0, player is losing!
        scoreAfter = evalAfter.mate > 0 ? -10000 : 10000;
    } else {
        scoreAfter = -(evalAfter.scoreCp || 0);
    }

    let drop = scoreBefore - scoreAfter;
    let isBest = (record.uci === evalBefore.bestMove) || (drop <= 15);
    let isSacrifice = isSacrificeMove(record, evalAfter);

    let classification = 'good';

    if (isBook && drop <= 120) {
        classification = 'book';
    } else if (isBest) {
        if (isSacrifice && scoreAfter >= 150) {
            classification = 'brilliant';
        } else if (drop < -30 || (scoreBefore < -60 && scoreAfter > 40) || (evalAfter.mate !== null && evalAfter.mate < 0)) {
            classification = 'great';
        } else {
            classification = 'best';
        }
    } else if (drop <= 45) {
        classification = 'good';
    } else if (drop <= 135) {
        classification = 'inaccuracy';
    } else if (drop <= 275) {
        classification = 'mistake';
    } else {
        classification = 'blunder';
    }

    return {
        classification,
        drop,
        scoreBefore,
        scoreAfter,
        bestMove: evalBefore.bestMove || record.uci,
        punishMove: evalAfter.bestMove || '',
        pvAfter: evalAfter.pvMoves || [],
        mateAfter: evalAfter.mate
    };
}

function getClassificationSymbol(classification) {
    switch(classification) {
        case 'book': return '📖';
        case 'brilliant': return '!!';
        case 'great': return '!';
        case 'best': return '★';
        case 'good': return '✓';
        case 'inaccuracy': return '?!';
        case 'mistake': return '?';
        case 'blunder': return '??';
        default: return '';
    }
}

async function analyzePlayerMoveLive(record) {
    const requestSeq = ++liveAnalysisSeq;

    let box = document.getElementById('liveAnalysisBox');
    let badge = document.getElementById('liveMoveBadge');
    let textEl = document.getElementById('liveFeedbackText');
    let blunderAct = document.getElementById('liveBlunderAction');

    if (box) box.classList.remove('hidden');
    if (badge) {
        badge.className = 'classification-pill waiting';
        badge.innerText = 'Analyzing...';
    }
    if (textEl) textEl.innerText = 'Stockfish coach is analyzing your move...';
    if (blunderAct) blunderAct.classList.add('hidden');

    let sanHistory = gameMovesRecord.slice(0, record.index + 1).map(r => r.san || r.moveStr);
    let isBook = (typeof isBookMoveAtIndex === 'function') ? isBookMoveAtIndex(sanHistory, record.index) : false;

    const liveMoveTime = isMobileViewport ? 220 : 280;
    const evalBefore = await evaluatePositionCached(record.fenBefore, liveMoveTime);
    if (requestSeq !== liveAnalysisSeq) return;
    const evalAfter = await evaluatePositionCached(record.fenAfter, liveMoveTime);
    if (requestSeq !== liveAnalysisSeq) return;

    const analysis = classifyMove(record, evalBefore, evalAfter, isBook);
    record.analysis = analysis;

    updateLiveAnalysisUI(record, analysis);

    // Update Eval Bar from White's perspective
    let whiteCp = record.turn === 'white' ? analysis.scoreAfter : -analysis.scoreAfter;
    let whiteMate = (analysis.mateAfter !== null && analysis.mateAfter !== undefined)
        ? (record.turn === 'white' ? -analysis.mateAfter : analysis.mateAfter)
        : null;
    updateEvalBar(whiteCp, whiteMate);

    // Show only the latest move's badge on the board
    activeSquareBadges = {
        [`${record.tr},${record.tc}`]: {
            classification: analysis.classification,
            symbol: getClassificationSymbol(analysis.classification)
        }
    };
    renderBoard();
}

function updateLiveAnalysisUI(record, analysis) {
    let badge = document.getElementById('liveMoveBadge');
    let textEl = document.getElementById('liveFeedbackText');
    let blunderAct = document.getElementById('liveBlunderAction');
    let whyBtn = document.getElementById('btnLiveWhyMove') || (blunderAct ? blunderAct.querySelector('button') : null);
    let evalBadge = document.getElementById('liveEvalBadge');

    let evalScoreStr = (analysis.scoreAfter >= 0 ? '+' : '') + (analysis.scoreAfter / 100).toFixed(1);
    if (evalBadge) evalBadge.innerText = evalScoreStr;

    let bestSan = uciToSanReadable(analysis.bestMove, record.boardBefore);
    let c = analysis.classification;

    if (badge) {
        badge.className = `classification-pill ${c}`;
        badge.innerText = `${getClassificationSymbol(c)} ${c.toUpperCase()}`;
    }

    currentLiveBlunderData = {
        moveUci: record.uci,
        bestMoveUci: analysis.bestMove,
        punishMoveUci: analysis.punishMove,
        pvAfter: analysis.pvAfter || [],
        boardBefore: record.boardBefore,
        boardAfter: record.boardAfter,
        classification: c,
        drop: analysis.drop,
        scoreBefore: analysis.scoreBefore,
        scoreAfter: analysis.scoreAfter,
        mateAfter: analysis.mateAfter,
        turn: record.turn
    };

    if (c === 'book') {
        let op = getCurrentOpeningInfo();
        let opLabel = op ? ` (${op.name})` : '';
        if (textEl) textEl.innerHTML = `<strong>📖 Book Move:</strong> Standard opening theory move!${opLabel}`;
        if (whyBtn) {
            whyBtn.className = 'btn-why-blunder book';
            whyBtn.innerText = '🔍 Detail Analysis (Opening & Engine Line)';
        }
    } else if (c === 'blunder') {
        if (textEl) textEl.innerHTML = `<strong>💥 Blunder:</strong> Badi galti! Eval drop hua (${(Math.abs(analysis.drop) / 100).toFixed(1)} pawns). Behtar move tha: <strong>${bestSan}</strong>`;
        if (whyBtn) {
            whyBtn.className = 'btn-why-blunder blunder';
            whyBtn.innerText = '💥 Kyu Blunder hai? (Detail Analysis)';
        }
    } else if (c === 'inaccuracy') {
        if (textEl) textEl.innerHTML = `<strong>⚠️ Inaccuracy:</strong> Ye move thodi kamzor hai. Iski jagah better move tha: <strong>${bestSan}</strong>`;
        if (whyBtn) {
            whyBtn.className = 'btn-why-blunder inaccuracy';
            whyBtn.innerText = '⚠️ Kyu Inaccuracy hai? (Detail Analysis)';
        }
    } else if (c === 'mistake') {
        if (textEl) textEl.innerHTML = `<strong>❓ Mistake:</strong> Galti ho gayi! Behtar move tha: <strong>${bestSan}</strong>`;
        if (whyBtn) {
            whyBtn.className = 'btn-why-blunder mistake';
            whyBtn.innerText = '❓ Kyu Mistake hai? (Detail Analysis)';
        }
    } else if (c === 'great') {
        if (textEl) textEl.innerHTML = `<strong>🎯 Great Move:</strong> Bahut badiya chaal! Tough position me aapne sabse accurate move dhoondha.`;
        if (whyBtn) {
            whyBtn.className = 'btn-why-blunder great';
            whyBtn.innerText = '🔍 Detail Analysis (Move Breakdown)';
        }
    } else if (c === 'brilliant') {
        if (textEl) textEl.innerHTML = `<strong>💎 Brilliant (!!):</strong> Kamaal ka piece sacrifice aur zabardast tactical move!`;
        if (whyBtn) {
            whyBtn.className = 'btn-why-blunder brilliant';
            whyBtn.innerText = '🔍 Detail Analysis (Why Brilliant?)';
        }
    } else if (c === 'best') {
        if (textEl) textEl.innerHTML = `<strong>⭐ Best Move:</strong> Engine ki number 1 choice! Bilkul sahi chaal.`;
        if (whyBtn) {
            whyBtn.className = 'btn-why-blunder best';
            whyBtn.innerText = '🔍 Detail Analysis (Engine Line)';
        }
    } else {
        if (textEl) textEl.innerHTML = `<strong>✓ Good Move:</strong> Solid position banaye rakhi hai.`;
        if (whyBtn) {
            whyBtn.className = 'btn-why-blunder good';
            whyBtn.innerText = '🔍 Detail Analysis (Better Move?)';
        }
    }

    if (blunderAct) blunderAct.classList.remove('hidden');
}

function explainMoveDetails(moveData) {
    if (!moveData) return null;
    const { moveUci, bestMoveUci, punishMoveUci, boardBefore, boardAfter, drop, mateAfter, classification } = moveData;

    let playedSan = uciToSanReadable(moveUci, boardBefore);
    let bestSan = uciToSanReadable(bestMoveUci, boardBefore);
    let punishSan = uciToSanReadable(punishMoveUci, boardAfter);

    let moveSr = 8 - parseInt(moveUci[1], 10);
    let moveSc = moveUci.charCodeAt(0) - 97;
    let moveTr = 8 - parseInt(moveUci[3], 10);
    let moveTc = moveUci.charCodeAt(2) - 97;
    let playedPiece = boardBefore ? boardBefore[moveSr][moveSc] : '';
    let capturedByPlayed = boardBefore ? boardBefore[moveTr][moveTc] : '';

    let bestSr = bestMoveUci ? 8 - parseInt(bestMoveUci[1], 10) : -1;
    let bestSc = bestMoveUci ? bestMoveUci.charCodeAt(0) - 97 : -1;
    let bestTr = bestMoveUci ? 8 - parseInt(bestMoveUci[3], 10) : -1;
    let bestTc = bestMoveUci ? bestMoveUci.charCodeAt(2) - 97 : -1;
    let bestPiece = (bestSr >= 0 && bestSc >= 0 && boardBefore) ? boardBefore[bestSr][bestSc] : '';

    let punishSr = punishMoveUci ? 8 - parseInt(punishMoveUci[1], 10) : -1;
    let punishSc = punishMoveUci ? punishMoveUci.charCodeAt(0) - 97 : -1;
    let punishTr = punishMoveUci ? 8 - parseInt(punishMoveUci[3], 10) : -1;
    let punishTc = punishMoveUci ? punishMoveUci.charCodeAt(2) - 97 : -1;
    let capturedByPunish = (punishTr >= 0 && punishTc >= 0 && boardAfter) ? boardAfter[punishTr][punishTc] : '';

    let dropPawns = (Math.abs(drop || 0) / 100).toFixed(1);
    let destSquare = moveUci.substring(2, 4);
    let bestDestSquare = bestMoveUci ? bestMoveUci.substring(2, 4) : '';
    let punishDestSquare = punishMoveUci ? punishMoveUci.substring(2, 4) : '';

    let hindiPiece = getHindiPieceName(playedPiece);
    let hindiBestPiece = getHindiPieceName(bestPiece);

    let reasonHindi = '';
    let betterReasonHindi = '';

    // Generate Better Move Reason
    if (bestSan === 'O-O' || bestSan === 'O-O-O') {
        betterReasonHindi = `Behtar chaal <strong>${bestSan} (Castling)</strong> thi, jo Raja (King) ko safe square par le jaati hai aur Haathi (Rook) ko center attack ke liye activate karti hai.`;
    } else if (bestPiece && bestPiece.toUpperCase() === 'N') {
        betterReasonHindi = `Behtar chaal <strong>${bestSan}</strong> thi, jo Ghoda (Knight) ko center square (${bestDestSquare}) par active karta hai aur opponent ke defense par pressure banata hai.`;
    } else if (bestPiece && bestPiece.toUpperCase() === 'B') {
        betterReasonHindi = `Behtar chaal <strong>${bestSan}</strong> thi, jo Oont (Bishop) ke liye lambi diagonal kholta hai aur powerful attack/pin create karta hai.`;
    } else if (bestPiece && bestPiece.toUpperCase() === 'P') {
        betterReasonHindi = `Behtar chaal <strong>${bestSan}</strong> thi, jo center me space banata hai aur baaki pieces ke development ko easy karta hai.`;
    } else if (bestPiece && bestPiece.toUpperCase() === 'Q') {
        betterReasonHindi = `Behtar chaal <strong>${bestSan}</strong> thi, jo Wazir (Queen) ko active tactical position me laata hai aur opponent par instant threat create karta hai.`;
    } else if (bestPiece && bestPiece.toUpperCase() === 'R') {
        betterReasonHindi = `Behtar chaal <strong>${bestSan}</strong> thi, jo Haathi (Rook) ko open file par activate karta hai.`;
    } else {
        betterReasonHindi = `Engine ke mutabiq sabse solid move <strong>${bestSan}</strong> tha, jo position ko mazboot rakhta hai aur advantage barqarar rakhta hai.`;
    }

    if (classification === 'blunder') {
        if (mateAfter && mateAfter > 0) {
            reasonHindi = `Is move ki wajah se opponent ko seedha <strong>Checkmate (Mate in ${mateAfter})</strong> mil raha hai! Opponent <strong>${punishSan}</strong> se shuru karke game jeet lega.`;
            betterReasonHindi = `Behtar move <strong>${bestSan}</strong> tha, jo opponent ke checkmate threat ko block karta hai aur King ko escape route deta hai.`;
        } else if (punishTr === moveTr && punishTc === moveTc) {
            reasonHindi = `Aapka ${hindiPiece} destination square (<strong>${destSquare}</strong>) par bina kisi defense ke undefended (hanging) chhut gaya! Opponent isko <strong>${punishSan}</strong> se seedha free capture kar lega.`;
        } else if (capturedByPunish) {
            let hindiLost = getHindiPieceName(capturedByPunish);
            reasonHindi = `Is chaal se aapka dusra mohra <strong>${hindiLost}</strong> (${punishDestSquare} par) ka protection hat gaya, jise opponent <strong>${punishSan}</strong> khel kar win kar lega!`;
        } else {
            reasonHindi = `Is move se aapki strong position collapse ho gayi aur lagbhag <strong>${dropPawns} pawns</strong> ka bhari nuksaan hua. Opponent ki reply <strong>${punishSan}</strong> game ka rukh badal degi.`;
        }
    } else if (classification === 'inaccuracy') {
        // INACCURACY REASON
        if (bestPiece && bestPiece.toUpperCase() !== 'P' && playedPiece && playedPiece.toUpperCase() === 'P') {
            reasonHindi = `Aapne active piece develop karne ke bajaye thoda passive pawn move chala. Isse match ki <strong>initiative aur speed</strong> kam ho gayi (-${dropPawns} pawns drop).`;
        } else if (['e4','d4','e5','d5','c4','c5'].includes(bestDestSquare) && !['e4','d4','e5','d5','c4','c5'].includes(destSquare)) {
            reasonHindi = `Is move se center control par dabav kam ho gaya. Board par center hold karne ka behtar mouka tha. Opponent <strong>${punishSan}</strong> khel kar counterplay pa sakta hai.`;
        } else if (capturedByPlayed) {
            reasonHindi = `Ye capture thoda jaldbazi me kiya gaya, jisse opponent ke pieces ko better square mil gaya aur aapki advantage (-${dropPawns} pawns) slip ho gayi.`;
        } else {
            reasonHindi = `Ye koi direct piece-loss blunder to nahi hai, lekin isse position thodi weak ho gayi (-${dropPawns} pawns). Opponent ko <strong>${punishSan}</strong> khel kar counter-attack ka chance mil sakta hai.`;
        }
    } else if (classification === 'mistake') {
        // MISTAKE REASON
        if (capturedByPunish) {
            let hindiLost = getHindiPieceName(capturedByPunish);
            reasonHindi = `Is move se aapne opponent ko <strong>${hindiLost}</strong> par attack karne ka clear advantage de diya. Opponent <strong>${punishSan}</strong> khel kar faayda uthayega.`;
        } else {
            reasonHindi = `Ye move ek clear mistake hai! Position me <strong>${dropPawns} pawns</strong> ki evaluation drop hui. Opponent <strong>${punishSan}</strong> se lead le sakta hai.`;
        }
    } else if (classification === 'brilliant') {
        reasonHindi = `💎 <strong>Brilliant Move (!!):</strong> Kamaal ka piece sacrifice! Aapne short-term material dekar game-winning attack aur decisive advantage secure ki.`;
        betterReasonHindi = `Aapne board par sabse aggressive aur winning path find kiya. Zabardast vision!`;
    } else if (classification === 'great') {
        reasonHindi = `🎯 <strong>Great Move (!):</strong> Mushkil position me sabse accurate defensive ya attacking move dhoondha jo game ka balance aapke haq me le aaya.`;
        betterReasonHindi = `Engine ke hisab se ye critical situation ki best move thi.`;
    } else if (classification === 'best') {
        reasonHindi = `⭐ <strong>Best Move (★):</strong> Engine ki absolute #1 choice! Position bilkul solid aur mathematically best hai.`;
        betterReasonHindi = `Yehi sabse optimal play tha.`;
    } else if (classification === 'book') {
        reasonHindi = `📖 <strong>Book Move:</strong> Ye standard Grandmaster opening theory ka move hai jo opening principles (center control & development) follow karta hai.`;
        betterReasonHindi = `Opening book theory me ye ek established main-line continuation hai.`;
    } else {
        reasonHindi = `✓ <strong>Good Move:</strong> Solid position banaye rakhi hai.`;
    }

    return {
        playedSan,
        bestSan,
        punishSan: punishSan || punishMoveUci,
        classification,
        reasonHindi,
        betterReasonHindi,
        dropPawns,
        moveUci,
        bestMoveUci,
        punishMoveUci,
        pvAfter: moveData.pvAfter || [],
        scoreBefore: moveData.scoreBefore,
        scoreAfter: moveData.scoreAfter,
        boardAfter,
        moveSr, moveSc,
        moveTr, moveTc,
        bestSr, bestSc,
        bestTr, bestTc,
        punishSr, punishSc,
        punishTr, punishTc
    };
}

function pvMovesToReadableSan(pvMoves, startBoard, maxPlies = 5) {
    if (!Array.isArray(pvMoves) || pvMoves.length === 0 || !startBoard) return '';
    let tempBoard = startBoard.map(r => r.slice());
    let out = [];
    let count = Math.min(maxPlies, pvMoves.length);
    for (let i = 0; i < count; i++) {
        let uci = pvMoves[i];
        if (!uci || uci.length < 4) break;
        let san = uciToSanReadable(uci, tempBoard);
        if (!san) break;
        out.push(san);

        let sc = uci.charCodeAt(0) - 97;
        let sr = 8 - parseInt(uci[1], 10);
        let tc = uci.charCodeAt(2) - 97;
        let tr = 8 - parseInt(uci[3], 10);
        if (sr < 0 || sr > 7 || sc < 0 || sc > 7 || tr < 0 || tr > 7 || tc < 0 || tc > 7) break;

        let p = tempBoard[sr][sc];
        if (!p) break;
        let pUpper = p.toUpperCase();
        if (pUpper === 'K' && Math.abs(tc - sc) === 2) {
            if (tc === 6) { tempBoard[tr][5] = tempBoard[tr][7]; tempBoard[tr][7] = ''; }
            else if (tc === 2) { tempBoard[tr][3] = tempBoard[tr][0]; tempBoard[tr][0] = ''; }
        }
        if (pUpper === 'P' && sc !== tc && !tempBoard[tr][tc]) {
            tempBoard[sr][tc] = '';
        }
        tempBoard[tr][tc] = p;
        tempBoard[sr][sc] = '';
        if (pUpper === 'P' && (tr === 0 || tr === 7)) {
            let pr = uci.length > 4 ? uci[4].toUpperCase() : 'Q';
            tempBoard[tr][tc] = (p === pUpper) ? pr : pr.toLowerCase();
        }
    }
    return out.join(' → ');
}

function explainBlunderDetails(blunderData) {
    return explainMoveDetails(blunderData);
}

window.openWhyBlunderModal = function(customBlunderData) {
    let data = customBlunderData || currentLiveBlunderData;
    if (!data) return;

    let expl = explainMoveDetails(data);
    if (!expl) return;

    let modal = document.getElementById('blunderExplModal');
    let modalBox = document.getElementById('blunderModalBox');
    let iconEl = document.getElementById('moveExplIcon');
    let titleEl = document.getElementById('moveExplTitle');
    let subTitleEl = document.getElementById('blunderSubTitle');
    let evalChangeEl = document.getElementById('explEvalChange');

    let playedEl = document.getElementById('blunderPlayedMove');
    let playedCard = document.getElementById('explPlayedCard');
    let playedBadge = document.getElementById('explPlayedBadge');
    let bestEl = document.getElementById('blunderBestMove');
    let bestBadge = document.getElementById('explBetterBadge');

    let whyTitleEl = document.getElementById('explWhyTitle');
    let reasonEl = document.getElementById('blunderReasonText');
    let betterReasonEl = document.getElementById('explBetterReasonText');
    let punishEl = document.getElementById('blunderPunishMove');
    let punishLabel = document.getElementById('punishBoxLabel');
    let pvBox = document.getElementById('explPvBox');
    let pvLineEl = document.getElementById('explPvLine');

    if (modalBox) {
        modalBox.className = `modal-box blunder-modal-box ${expl.classification}`;
    }
    if (playedCard) {
        playedCard.className = `comparison-card played ${expl.classification}`;
    }

    if (evalChangeEl) {
        let sb = expl.scoreBefore !== undefined ? ((expl.scoreBefore >= 0 ? '+' : '') + (expl.scoreBefore / 100).toFixed(1)) : '0.0';
        let sa = expl.scoreAfter !== undefined ? ((expl.scoreAfter >= 0 ? '+' : '') + (expl.scoreAfter / 100).toFixed(1)) : '0.0';
        evalChangeEl.innerText = `${sb} ➔ ${sa}`;
    }

    let c = expl.classification;
    if (c === 'blunder') {
        if (iconEl) iconEl.innerText = '💥';
        if (titleEl) titleEl.innerText = 'Blunder Explanation';
        if (subTitleEl) subTitleEl.innerText = 'Why is this move a blunder? (Kyu blunder hai?)';
        if (whyTitleEl) whyTitleEl.innerText = '💥 Kyu Blunder Hai? (Blunder Reason):';
        if (punishLabel) punishLabel.innerText = "Opponent's Winning Reply (Fayda):";
        if (playedBadge) { playedBadge.className = 'card-badge blunder'; playedBadge.innerText = '?? Blunder'; }
    } else if (c === 'inaccuracy') {
        if (iconEl) iconEl.innerText = '⚠️';
        if (titleEl) titleEl.innerText = 'Inaccuracy Explanation';
        if (subTitleEl) subTitleEl.innerText = 'Why is this move an inaccuracy? (Kyu inaccuracy hai?)';
        if (whyTitleEl) whyTitleEl.innerText = '⚠️ Kyu Inaccuracy Hai? (Inaccuracy Reason):';
        if (punishLabel) punishLabel.innerText = "Opponent's Counterplay Reply:";
        if (playedBadge) { playedBadge.className = 'card-badge inaccuracy'; playedBadge.innerText = '?! Inaccuracy'; }
    } else if (c === 'mistake') {
        if (iconEl) iconEl.innerText = '❓';
        if (titleEl) titleEl.innerText = 'Mistake Explanation';
        if (subTitleEl) subTitleEl.innerText = 'Why is this move a mistake? (Kyu mistake hai?)';
        if (whyTitleEl) whyTitleEl.innerText = '❓ Kyu Mistake Hai? (Mistake Reason):';
        if (punishLabel) punishLabel.innerText = "Opponent's Punishment:";
        if (playedBadge) { playedBadge.className = 'card-badge mistake'; playedBadge.innerText = '? Mistake'; }
    } else if (c === 'book') {
        if (iconEl) iconEl.innerText = '📖';
        if (titleEl) titleEl.innerText = 'Book Move Analysis';
        if (subTitleEl) subTitleEl.innerText = 'Standard Opening Theory';
        if (whyTitleEl) whyTitleEl.innerText = '📖 Opening Theory Note:';
        if (punishLabel) punishLabel.innerText = "Expected Reply:";
        if (playedBadge) { playedBadge.className = 'card-badge book'; playedBadge.innerText = '📖 Book'; }
    } else if (c === 'brilliant') {
        if (iconEl) iconEl.innerText = '💎';
        if (titleEl) titleEl.innerText = 'Brilliant Move Analysis';
        if (subTitleEl) subTitleEl.innerText = 'Tactical Sacrifice Breakdown';
        if (whyTitleEl) whyTitleEl.innerText = '💎 Why Brilliant:';
        if (punishLabel) punishLabel.innerText = "Opponent's Best Reply:";
        if (playedBadge) { playedBadge.className = 'card-badge brilliant'; playedBadge.innerText = '!! Brilliant'; }
    } else if (c === 'great') {
        if (iconEl) iconEl.innerText = '🎯';
        if (titleEl) titleEl.innerText = 'Great Move Analysis';
        if (subTitleEl) subTitleEl.innerText = 'Critical Decision Breakdown';
        if (whyTitleEl) whyTitleEl.innerText = '🎯 Why Great:';
        if (punishLabel) punishLabel.innerText = "Opponent's Reply:";
        if (playedBadge) { playedBadge.className = 'card-badge great'; playedBadge.innerText = '! Great'; }
    } else if (c === 'best') {
        if (iconEl) iconEl.innerText = '⭐';
        if (titleEl) titleEl.innerText = 'Best Move Analysis';
        if (subTitleEl) subTitleEl.innerText = 'Engine #1 Choice';
        if (whyTitleEl) whyTitleEl.innerText = '⭐ Engine Insight:';
        if (punishLabel) punishLabel.innerText = "Opponent's Best Reply:";
        if (playedBadge) { playedBadge.className = 'card-badge best'; playedBadge.innerText = '★ Best'; }
    } else {
        if (iconEl) iconEl.innerText = '✓';
        if (titleEl) titleEl.innerText = 'Move Analysis & Insight';
        if (subTitleEl) subTitleEl.innerText = 'Engine Tactical Evaluation';
        if (whyTitleEl) whyTitleEl.innerText = 'Move Insight:';
        if (punishLabel) punishLabel.innerText = "Opponent's Reply:";
        if (playedBadge) { playedBadge.className = `card-badge ${c}`; playedBadge.innerText = c.toUpperCase(); }
    }

    if (playedEl) playedEl.innerText = `${expl.playedSan} (${expl.moveUci.substring(0,2)} → ${expl.moveUci.substring(2,4)})`;
    if (bestEl) bestEl.innerText = `${expl.bestSan} (${expl.bestMoveUci ? expl.bestMoveUci.substring(0,2) + ' → ' + expl.bestMoveUci.substring(2,4) : ''})`;
    if (bestBadge) bestBadge.innerText = '★ Best Move';

    if (reasonEl) reasonEl.innerHTML = expl.reasonHindi;
    if (betterReasonEl) betterReasonEl.innerHTML = expl.betterReasonHindi || 'Engine choice continuation.';
    if (punishEl) punishEl.innerText = expl.punishSan || 'Positional Advantage';

    let pvSanStr = pvMovesToReadableSan(expl.pvAfter, expl.boardAfter, 5);
    if (pvBox && pvLineEl) {
        if (pvSanStr) {
            pvLineEl.innerText = pvSanStr;
            pvBox.classList.remove('hidden');
        } else {
            pvBox.classList.add('hidden');
        }
    }

    if (modal) modal.classList.remove('hidden');
};

window.closeBlunderModal = function() {
    let modal = document.getElementById('blunderExplModal');
    if (modal) modal.classList.add('hidden');
};

window.highlightBlunderOnBoard = function() {
    let data = currentLiveBlunderData;
    if (!data) return;

    let expl = explainMoveDetails(data);
    if (!expl) return;

    analysisHighlights = {
        blunder: expl.classification === 'blunder' ? { row: expl.moveTr, col: expl.moveTc } : null,
        inaccuracy: (expl.classification === 'inaccuracy' || expl.classification === 'mistake') ? { row: expl.moveTr, col: expl.moveTc } : null,
        punish: expl.punishTr >= 0 ? { row: expl.punishTr, col: expl.punishTc } : null,
        best: expl.bestTr >= 0 ? { row: expl.bestTr, col: expl.bestTc } : null
    };

    analysisArrows = [];
    if (expl.bestSr >= 0 && expl.bestTr >= 0) {
        analysisArrows.push({
            sr: expl.bestSr, sc: expl.bestSc,
            tr: expl.bestTr, tc: expl.bestTc,
            color: 'rgba(67, 160, 71, 0.88)'
        });
    }
    if (expl.punishSr >= 0 && expl.punishTr >= 0) {
        analysisArrows.push({
            sr: expl.punishSr, sc: expl.punishSc,
            tr: expl.punishTr, tc: expl.punishTc,
            color: 'rgba(255, 152, 0, 0.85)'
        });
    }

    closeBlunderModal();
    renderBoard();
};

window.startPostGameReview = async function() {
    let goModal = document.getElementById('gameOverModal');
    if (goModal) goModal.classList.add('hidden');

    if (gameMovesRecord.length === 0) {
        alert("Is match me abhi koi move nahi khela gaya hai jisko review kiya ja sake.");
        return;
    }

    isReviewMode = true;
    if (!preReviewBoardSnapshot) {
        preReviewBoardSnapshot = board.map(r => r.slice());
    }

    let reviewPanel = document.getElementById('onBoardReviewPanel');
    let liveBox = document.getElementById('liveAnalysisBox');
    let evalBar = document.getElementById('evalBar');
    let arenaAnalyseBtn = document.getElementById('btn-arena-analyse');
    let sidebarTitle = document.getElementById('sidebarTitle');
    let loadingState = document.getElementById('analysisLoadingState');
    let resultsState = document.getElementById('analysisResultsState');

    if (liveBox) liveBox.classList.add('hidden');
    if (arenaAnalyseBtn) arenaAnalyseBtn.classList.add('hidden');
    if (evalBar) evalBar.classList.remove('hidden');
    if (sidebarTitle) sidebarTitle.innerText = 'On-Board Analysis';

    // Hide match action buttons during review so sidebar focuses on analysis
    const hintBtn = document.getElementById('btn-hint');
    const undoBtn = document.getElementById('btn-undo');
    const resignBtn = document.getElementById('btn-resign');
    if (hintBtn) hintBtn.classList.add('hidden');
    if (undoBtn) undoBtn.classList.add('hidden');
    if (resignBtn) resignBtn.classList.add('hidden');

    if (reviewPanel) reviewPanel.classList.remove('hidden');
    if (loadingState) loadingState.classList.remove('hidden');
    if (resultsState) resultsState.classList.add('hidden');

    ensureAnalysisEngine();
    await runFullGameReview();
};

window.closeGameAnalysisModal = function() {
    isReviewMode = false;
    analysisArrows = [];
    analysisHighlights = { blunder: null, inaccuracy: null, punish: null, best: null };

    let reviewPanel = document.getElementById('onBoardReviewPanel');
    if (reviewPanel) reviewPanel.classList.add('hidden');

    let sidebarTitle = document.getElementById('sidebarTitle');
    if (sidebarTitle) sidebarTitle.innerText = 'Game Arena';

    const hintBtn = document.getElementById('btn-hint');
    const undoBtn = document.getElementById('btn-undo');
    const resignBtn = document.getElementById('btn-resign');
    if (hintBtn) hintBtn.classList.remove('hidden');
    if (undoBtn) undoBtn.classList.remove('hidden');
    if (resignBtn) resignBtn.classList.remove('hidden');

    let arenaAnalyseBtn = document.getElementById('btn-arena-analyse');
    if (arenaAnalyseBtn && gameMovesRecord.length > 0) {
        arenaAnalyseBtn.classList.remove('hidden');
    }

    if (gameMode === 'friend') {
        let evalBar = document.getElementById('evalBar');
        if (evalBar) evalBar.classList.add('hidden');
    } else {
        let liveBox = document.getElementById('liveAnalysisBox');
        if (liveBox) liveBox.classList.remove('hidden');
    }

    if (preReviewBoardSnapshot) {
        board = preReviewBoardSnapshot.map(r => r.slice());
        preReviewBoardSnapshot = null;
    } else if (gameMovesRecord.length > 0) {
        board = gameMovesRecord[gameMovesRecord.length - 1].boardAfter.map(r => r.slice());
    }

    activeSquareBadges = {};
    updateMoveHistoryDisplay();
    renderBoard();
};

async function runFullGameReview() {
    let progressText = document.getElementById('analysisProgressText');
    let progressBar = document.getElementById('analysisProgressBar');

    let totalMoves = gameMovesRecord.length;
    let sanHistory = gameMovesRecord.map(r => r.san || r.moveStr);
    let counts = { book: 0, brilliant: 0, great: 0, best: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0 };
    let whiteAccSum = 0, whiteCount = 0;
    let blackAccSum = 0, blackCount = 0;
    const reviewMoveTime = isMobileViewport ? 140 : 180;

    for (let i = 0; i < totalMoves; i++) {
        if (!isReviewMode) return;
        let rec = gameMovesRecord[i];
        let isBook = (typeof isBookMoveAtIndex === 'function') ? isBookMoveAtIndex(sanHistory, i) : false;

        if (progressText) progressText.innerText = `Reviewing move ${i + 1} / ${totalMoves}...`;
        if (progressBar) progressBar.style.width = `${Math.round(((i + 1) / totalMoves) * 100)}%`;

        if (!rec.analysis) {
            const evalBefore = await evaluatePositionCached(rec.fenBefore, reviewMoveTime);
            const evalAfter = await evaluatePositionCached(rec.fenAfter, reviewMoveTime);
            rec.analysis = classifyMove(rec, evalBefore, evalAfter, isBook);
        } else if (isBook && rec.analysis.drop <= 120) {
            rec.analysis.classification = 'book';
        }

        let c = rec.analysis.classification;
        counts[c] = (counts[c] || 0) + 1;

        let moveAcc = c === 'book' ? 100 : Math.max(0, Math.min(100, 100 - (Math.max(0, rec.analysis.drop) * 0.25)));
        if (rec.turn === 'white') {
            whiteAccSum += moveAcc;
            whiteCount++;
        } else {
            blackAccSum += moveAcc;
            blackCount++;
        }
    }

    if (!isReviewMode) return;

    let whiteAcc = whiteCount > 0 ? (whiteAccSum / whiteCount).toFixed(1) : '100.0';
    let blackAcc = blackCount > 0 ? (blackAccSum / blackCount).toFixed(1) : '100.0';

    postGameAnalysisData = {
        whiteAcc,
        blackAcc,
        counts
    };

    let whiteAccEl = document.getElementById('reviewWhiteAcc');
    let blackAccEl = document.getElementById('reviewBlackAcc');
    if (whiteAccEl) whiteAccEl.innerText = `${whiteAcc}%`;
    if (blackAccEl) blackAccEl.innerText = `${blackAcc}%`;

    let elBook = document.getElementById('sumBookCount'); if (elBook) elBook.innerText = counts.book || 0;
    let elB = document.getElementById('sumBrilliantCount'); if (elB) elB.innerText = counts.brilliant || 0;
    let elG = document.getElementById('sumGreatCount'); if (elG) elG.innerText = counts.great || 0;
    let elBest = document.getElementById('sumBestCount'); if (elBest) elBest.innerText = counts.best || 0;
    let elI = document.getElementById('sumInaccuracyCount'); if (elI) elI.innerText = counts.inaccuracy || 0;
    let elM = document.getElementById('sumMistakeCount'); if (elM) elM.innerText = counts.mistake || 0;
    let elBl = document.getElementById('sumBlunderCount'); if (elBl) elBl.innerText = counts.blunder || 0;

    let loadingState = document.getElementById('analysisLoadingState');
    let resultsState = document.getElementById('analysisResultsState');
    if (loadingState) loadingState.classList.add('hidden');
    if (resultsState) resultsState.classList.remove('hidden');

    postGameReviewIndex = 0;
    displayReviewStep(0);
}

function displayReviewStep(index) {
    if (index < 0 || index >= gameMovesRecord.length) return;
    postGameReviewIndex = index;
    let rec = gameMovesRecord[index];

    let titleEl = document.getElementById('reviewStepMoveTitle');
    let badgeEl = document.getElementById('reviewStepBadge');
    let evalEl = document.getElementById('reviewStepEval');
    let commentEl = document.getElementById('reviewStepComment');
    let blunderActEl = document.getElementById('reviewStepBlunderAction');
    let indexTextEl = document.getElementById('reviewStepIndexText');

    let playedSan = rec.san || uciToSanReadable(rec.uci, rec.boardBefore);
    let bestSan = rec.analysis ? uciToSanReadable(rec.analysis.bestMove, rec.boardBefore) : '';

    if (titleEl) titleEl.innerText = `${rec.moveNumber}. ${rec.turn === 'black' ? '...' : ''}${playedSan}`;
    if (indexTextEl) indexTextEl.innerText = `${index + 1} / ${gameMovesRecord.length}`;

    analysisArrows = [];
    analysisHighlights = { blunder: null, inaccuracy: null, punish: null, best: null };

    if (rec.analysis) {
        let c = rec.analysis.classification;
        if (badgeEl) {
            badgeEl.className = `classification-pill ${c}`;
            badgeEl.innerText = `${getClassificationSymbol(c)} ${c.toUpperCase()}`;
        }
        if (evalEl) {
            let evalScoreStr = (rec.analysis.scoreAfter >= 0 ? '+' : '') + (rec.analysis.scoreAfter / 100).toFixed(1);
            evalEl.innerText = evalScoreStr;
        }

        // Update vertical Eval Bar from White's perspective
        let whiteCp = rec.turn === 'white' ? rec.analysis.scoreAfter : -rec.analysis.scoreAfter;
        let whiteMate = (rec.analysis.mateAfter !== null && rec.analysis.mateAfter !== undefined)
            ? (rec.turn === 'white' ? -rec.analysis.mateAfter : rec.analysis.mateAfter)
            : null;
        updateEvalBar(whiteCp, whiteMate);

        if (c === 'book') {
            if (commentEl) commentEl.innerHTML = `<strong>📖 Book Move:</strong> Standard opening theory move!`;
        } else if (c === 'blunder') {
            if (commentEl) commentEl.innerHTML = `<strong>💥 Blunder:</strong> Badi galti! Best move tha: <strong>${bestSan}</strong>`;
        } else if (c === 'inaccuracy') {
            if (commentEl) commentEl.innerHTML = `<strong>⚠️ Inaccuracy:</strong> Kamzor move. Behtar tha: <strong>${bestSan}</strong>`;
        } else if (c === 'mistake') {
            if (commentEl) commentEl.innerHTML = `<strong>❓ Mistake:</strong> Galti! Behtar move tha: <strong>${bestSan}</strong>`;
        } else if (c === 'brilliant') {
            if (commentEl) commentEl.innerHTML = `<strong>💎 Brilliant:</strong> Zabardast tactical move!`;
        } else if (c === 'great') {
            if (commentEl) commentEl.innerHTML = `<strong>🎯 Great Move:</strong> Bahut acchi chaal!`;
        } else if (c === 'best') {
            if (commentEl) commentEl.innerHTML = `<strong>⭐ Best Move:</strong> Top engine move!`;
        } else {
            if (commentEl) commentEl.innerHTML = `<strong>✓ Good Move:</strong> Solid play.`;
        }

        // Show Best Move arrow directly on board if a better move existed
        if (rec.analysis.bestMove && rec.analysis.bestMove !== rec.uci && (c === 'blunder' || c === 'mistake' || c === 'inaccuracy' || c === 'good')) {
            let bUci = rec.analysis.bestMove;
            if (bUci.length >= 4) {
                let bSr = 8 - parseInt(bUci[1], 10);
                let bSc = bUci.charCodeAt(0) - 97;
                let bTr = 8 - parseInt(bUci[3], 10);
                let bTc = bUci.charCodeAt(2) - 97;
                analysisArrows.push({
                    sr: bSr, sc: bSc, tr: bTr, tc: bTc,
                    color: 'rgba(67, 160, 71, 0.85)'
                });
            }
        }

        // Always provide Detail Analysis button for the move currently viewed on board
        if (blunderActEl) {
            blunderActEl.classList.remove('hidden');
            let btn = document.getElementById('btnReviewWhyMove') || blunderActEl.querySelector('button');
            if (btn) {
                btn.className = `btn-why-blunder small ${c}`;
                if (c === 'blunder') btn.innerText = '💥 Kyu Blunder hai? (Detail Analysis)';
                else if (c === 'inaccuracy') btn.innerText = '⚠️ Kyu Inaccuracy hai? (Detail Analysis)';
                else if (c === 'mistake') btn.innerText = '❓ Kyu Mistake hai? (Detail Analysis)';
                else btn.innerText = '🔍 Is Move ko Detail me Analyse Karein';
            }
        }
    }

    // Update board to this step
    board = rec.boardAfter.map(r => r.slice());
    activeSquareBadges = {};
    if (rec.analysis) {
        activeSquareBadges[`${rec.tr},${rec.tc}`] = {
            classification: rec.analysis.classification,
            symbol: getClassificationSymbol(rec.analysis.classification)
        };
    }
    updateMoveHistoryDisplay();
    renderBoard();
}

window.reviewStepPrev = function() {
    if (postGameReviewIndex > 0) {
        displayReviewStep(postGameReviewIndex - 1);
    }
};

window.reviewStepNext = function() {
    if (postGameReviewIndex < gameMovesRecord.length - 1) {
        displayReviewStep(postGameReviewIndex + 1);
    }
};

window.reviewStepFirst = function() {
    displayReviewStep(0);
};

window.reviewStepLast = function() {
    displayReviewStep(gameMovesRecord.length - 1);
};

window.reviewStepWhyBlunder = function() {
    let rec = gameMovesRecord[postGameReviewIndex];
    if (rec && rec.analysis) {
        let bData = {
            moveUci: rec.uci,
            bestMoveUci: rec.analysis.bestMove,
            punishMoveUci: rec.analysis.punishMove,
            pvAfter: rec.analysis.pvAfter || [],
            boardBefore: rec.boardBefore,
            boardAfter: rec.boardAfter,
            classification: rec.analysis.classification,
            drop: rec.analysis.drop,
            scoreBefore: rec.analysis.scoreBefore,
            scoreAfter: rec.analysis.scoreAfter,
            mateAfter: rec.analysis.mateAfter,
            turn: rec.turn
        };
        currentLiveBlunderData = bData;
        openWhyBlunderModal(bData);
    }
};