// Initialize Socket.io
const socket = typeof io !== 'undefined' ? io() : null;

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

function escapeHtml(str) {
    if (!str) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function initStockfish() {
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
    } catch(e) {
        console.warn('Stockfish Worker not supported or missing. Fallback active.');
        stockfish = null;
    }
}

window.onload = function() {
    initStockfish();
    setupUI();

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
    socket.emit('find-match', { timeControl: selectedOnlineTimeControl });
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
    stopClockTimer();
    if (gameMode === 'friend' && socket && myRoomId) {
        socket.emit('leave-game', { roomId: myRoomId });
        myRoomId = null;
    }

    let goModal = document.getElementById('gameOverModal');
    if (goModal) goModal.classList.add('hidden');
    
    let gameContainer = document.getElementById('game-container');
    if (gameContainer) gameContainer.classList.add('hidden');
    
    let lobbyEl = document.getElementById('lobby-section');
    if (lobbyEl) lobbyEl.classList.remove('hidden');

    // Re-enable hint and undo for future bot games
    const hintBtn = document.getElementById('btn-hint');
    const undoBtn = document.getElementById('btn-undo');
    if (hintBtn) { hintBtn.disabled = false; hintBtn.style.opacity = '1'; }
    if (undoBtn) { undoBtn.disabled = false; undoBtn.style.opacity = '1'; }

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
    updateMoveHistoryDisplay();
    renderBoard();
    startClockTimer();

    if (gameMode === 'bot' && playerColor === 'black') {
        setTimeout(triggerBotMove, 400);
    }
}

function playSound(type) {
    try {
        let ctx = new (window.AudioContext || window.webkitAudioContext)();
        let osc = ctx.createOscillator();
        let gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);

        if (type === 'move') {
            osc.frequency.setValueAtTime(400, ctx.currentTime);
            gain.gain.setValueAtTime(0.1, ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.08);
            osc.start();
            osc.stop(ctx.currentTime + 0.08);
        } else if (type === 'capture') {
            osc.frequency.setValueAtTime(600, ctx.currentTime);
            gain.gain.setValueAtTime(0.15, ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.12);
            osc.start();
            osc.stop(ctx.currentTime + 0.12);
        }
    } catch(e) {}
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

            if (piece) {
                let img = document.createElement('img');
                img.className = 'piece';
                img.src = getPieceImage(piece);
                square.appendChild(img);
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
    if (!gameActive || isAnimating || turn !== playerColor) return;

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

    if (piece && color === playerColor) {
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

    let fileChars = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    let moveStr = `${fileChars[sc]}${8 - sr} → ${fileChars[tc]}${8 - tr}`;
    historyLog.push(moveStr);
    updateMoveHistoryDisplay();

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
    saveState();
    let piece = board[sr][sc];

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
}

function updateMoveHistoryDisplay() {
    let listEl = document.getElementById('moveHistoryList') || document.getElementById('move-history');
    if (!listEl) return;
    listEl.innerHTML = '';
    for (let i = 0; i < historyLog.length; i += 2) {
        let moveNum = Math.floor(i / 2) + 1;
        let whiteMove = historyLog[i] || '';
        let blackMove = historyLog[i + 1] || '';
        let div = document.createElement('div');
        div.style.padding = '3px 0';
        div.innerText = `${moveNum}. ${whiteMove}   ${blackMove}`;
        listEl.appendChild(div);
    }
    listEl.scrollTop = listEl.scrollHeight;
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
        }
    }
    selectedSquare = null;
    validMoves = [];
    hintSquare = null;
    updateMoveHistoryDisplay();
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
}

window.requestHint = function() {
    if (gameMode === 'friend') {
        alert("Hints are disabled in multiplayer matches.");
        return;
    }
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

function getValidMoves(row, col) {
    let piece = board[row][col];
    if (!piece) return [];
    let color = piece === piece.toUpperCase() ? 'white' : 'black';
    let rawMoves = [];
    let p = piece.toLowerCase();

    if (p === 'p') {
        let dir = color === 'white' ? -1 : 1;
        let startRow = color === 'white' ? 6 : 1;
        let r = row + dir;
        if (r >= 0 && r < 8 && !board[r][col]) {
            rawMoves.push({ row: r, col: col });
            if (row === startRow && !board[row + 2 * dir][col] && !board[r][col]) {
                rawMoves.push({ row: row + 2 * dir, col: col });
            }
        }
        for (let i = 0; i < 2; i++) {
            let dc = (i === 0 ? -1 : 1);
            let c = col + dc;
            if (c >= 0 && c < 8 && r >= 0 && r < 8) {
                let target = board[r][c];
                if (target && (target === target.toUpperCase() ? 'white' : 'black') !== color) {
                    rawMoves.push({ row: r, col: c });
                }
                if (enPassantSquare && enPassantSquare.row === r && enPassantSquare.col === c) {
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
                let target = board[r][c];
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
                let target = board[r][c];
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
                let target = board[r][c];
                if (!target || (target === target.toUpperCase() ? 'white' : 'black') !== color) {
                    rawMoves.push({ row: r, col: c });
                }
            }
        }
        let oppColor = color === 'white' ? 'black' : 'white';
        if (color === 'white' && row === 7 && col === 4) {
            if (castlingRights.K && !board[7][5] && !board[7][6] && !isSquareAttackedOnBoard(board, 7, 4, oppColor) && !isSquareAttackedOnBoard(board, 7, 5, oppColor) && !isSquareAttackedOnBoard(board, 7, 6, oppColor)) {
                rawMoves.push({ row: 7, col: 6 });
            }
            if (castlingRights.Q && !board[7][1] && !board[7][2] && !board[7][3] && !isSquareAttackedOnBoard(board, 7, 4, oppColor) && !isSquareAttackedOnBoard(board, 7, 3, oppColor) && !isSquareAttackedOnBoard(board, 7, 2, oppColor)) {
                rawMoves.push({ row: 7, col: 2 });
            }
        } else if (color === 'black' && row === 0 && col === 4) {
            if (castlingRights.k && !board[0][5] && !board[0][6] && !isSquareAttackedOnBoard(board, 0, 4, oppColor) && !isSquareAttackedOnBoard(board, 0, 5, oppColor) && !isSquareAttackedOnBoard(board, 0, 6, oppColor)) {
                rawMoves.push({ row: 0, col: 6 });
            }
            if (castlingRights.q && !board[0][1] && !board[0][2] && !board[0][3] && !isSquareAttackedOnBoard(board, 0, 4, oppColor) && !isSquareAttackedOnBoard(board, 0, 3, oppColor) && !isSquareAttackedOnBoard(board, 0, 2, oppColor)) {
                rawMoves.push({ row: 0, col: 2 });
            }
        }
    }

    let legalMoves = [];
    for (let i = 0; i < rawMoves.length; i++) {
        let m = rawMoves[i];
        let tempBoard = board.map(r => r.slice());
        tempBoard[m.row][m.col] = tempBoard[row][col];
        tempBoard[row][col] = '';

        if (!isKingPosAttacked(tempBoard, color, color === 'white' ? 'black' : 'white')) {
            legalMoves.push(m);
        }
    }
    return legalMoves;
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
    for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
            let piece = board[r][c];
            if (piece && ((color === 'white' && piece === piece.toUpperCase()) || (color === 'black' && piece === piece.toLowerCase()))) {
                let moves = getValidMoves(r, c);
                if (moves.length > 0) return true;
            }
        }
    }
    return false;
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

// Render online players list in UI
function renderOnlinePlayers(players) {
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