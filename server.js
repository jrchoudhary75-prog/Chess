const express = require('express');
const mongoose = require('mongoose');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
    cors: {
        origin: "*",
        methods: ["GET", "POST"]
    },
    pingTimeout: 60000,
    pingInterval: 25000
});

// Body Parser Middleware
app.use(express.json());

// Serve static files from root folder
app.use(express.static(__dirname));

// Load list of valid sovereign countries
let countriesList = [];
try {
    countriesList = require('./countries.json');
} catch (e) {
    console.error("Could not load countries.json:", e.message);
}

// Map for case-insensitive country validation
const countryMap = new Map();
countriesList.forEach(c => {
    countryMap.set(c.name.toLowerCase(), c);
    countryMap.set(c.code.toLowerCase(), c);
});

// Default Route
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

// Storage for online users, rooms, challenges, and matchmaking queues
const onlineUsers = {};       // socket.id -> { socketId, userId, name, username, country, countryFlag, avatar, rating, inGame, roomId }
const rooms = {};             // roomId -> game room state
const pendingChallenges = {}; // challengeId -> challenge state
const matchmakingQueues = {   // timeControlInSeconds -> array of waiting players
    60: [],
    180: [],
    300: [],
    600: []
};

// Fast in-memory user registry (works with or without MongoDB)
const inMemoryUsers = new Map();      // googleId or userId -> userProfile
const takenUsernames = new Map();     // lowercase username -> { googleId, username }

function getPublicOnlineList() {
    return Object.values(onlineUsers).map(u => ({
        socketId: u.socketId,
        userId: u.userId,
        name: u.name,
        username: u.username || u.name,
        country: u.country || '',
        countryFlag: u.countryFlag || '',
        avatar: u.avatar || '',
        rating: u.rating || 1200,
        inGame: !!u.inGame
    }));
}

function broadcastOnlineUsers() {
    const list = getPublicOnlineList();
    io.emit('online-users-updated', list);
}

// Clean up player from all matchmaking queues
function removePlayerFromQueues(socketId) {
    for (let tc in matchmakingQueues) {
        matchmakingQueues[tc] = matchmakingQueues[tc].filter(p => p.socketId !== socketId);
    }
}

// Start live 1-second room timer for online clocks
function startRoomTimer(roomId) {
    const room = rooms[roomId];
    if (!room || !room.timeControl || room.timeControl <= 0) return;
    if (room.timerInterval) clearInterval(room.timerInterval);

    room.timerInterval = setInterval(() => {
        const curRoom = rooms[roomId];
        if (!curRoom || curRoom.gameOver) {
            if (curRoom && curRoom.timerInterval) clearInterval(curRoom.timerInterval);
            return;
        }

        if (curRoom.activeColor === 'white') {
            curRoom.whiteTime = Math.max(0, curRoom.whiteTime - 1);
            if (curRoom.whiteTime <= 0) {
                clearInterval(curRoom.timerInterval);
                handleGameResult(roomId, 'black', 'timeout');
            }
        } else {
            curRoom.blackTime = Math.max(0, curRoom.blackTime - 1);
            if (curRoom.blackTime <= 0) {
                clearInterval(curRoom.timerInterval);
                handleGameResult(roomId, 'white', 'timeout');
            }
        }
    }, 1000);
}

// FIDE / Chess.com standard ELO calculation (K = 32)
function calculateElo(ratingA, ratingB, scoreA, K = 32) {
    const expectedA = 1 / (1 + Math.pow(10, (ratingB - ratingA) / 400));
    const deltaA = Math.round(K * (scoreA - expectedA));
    return deltaA;
}

// Handle end of game: calculate ELO, update DB/memory, notify players
function handleGameResult(roomId, winnerColor, reason = 'checkmate') {
    const room = rooms[roomId];
    if (!room || room.gameOver) return;
    room.gameOver = true;

    if (room.timerInterval) {
        clearInterval(room.timerInterval);
    }

    const p1Socket = io.sockets.sockets.get(room.p1);
    const p2Socket = io.sockets.sockets.get(room.p2);

    let eloChangeP1 = 0;
    let eloChangeP2 = 0;

    if (room.isRanked) {
        const p1Rating = room.p1Info.rating || 1200;
        const p2Rating = room.p2Info.rating || 1200;

        let scoreP1 = 0.5;
        if (winnerColor === room.p1Color) scoreP1 = 1;
        else if (winnerColor === room.p2Color) scoreP1 = 0;

        eloChangeP1 = calculateElo(p1Rating, p2Rating, scoreP1);
        eloChangeP2 = -eloChangeP1;

        const newRatingP1 = Math.max(500, Math.min(2800, p1Rating + eloChangeP1));
        const newRatingP2 = Math.max(500, Math.min(2800, p2Rating + eloChangeP2));

        room.p1Info.rating = newRatingP1;
        room.p2Info.rating = newRatingP2;

        if (onlineUsers[room.p1]) onlineUsers[room.p1].rating = newRatingP1;
        if (onlineUsers[room.p2]) onlineUsers[room.p2].rating = newRatingP2;

        if (inMemoryUsers.has(room.p1Info.userId)) inMemoryUsers.get(room.p1Info.userId).rating = newRatingP1;
        if (inMemoryUsers.has(room.p2Info.userId)) inMemoryUsers.get(room.p2Info.userId).rating = newRatingP2;

        if (User) {
            User.updateOne({ googleId: room.p1Info.userId }, { $set: { rating: newRatingP1 } }).catch(() => {});
            User.updateOne({ googleId: room.p2Info.userId }, { $set: { rating: newRatingP2 } }).catch(() => {});
        }

        broadcastOnlineUsers();
    }

    if (p1Socket) {
        p1Socket.emit('game-over-result', {
            winnerColor,
            reason,
            isWinner: winnerColor === room.p1Color,
            isDraw: winnerColor === 'draw',
            eloChange: eloChangeP1,
            newRating: room.p1Info.rating
        });
    }

    if (p2Socket) {
        p2Socket.emit('game-over-result', {
            winnerColor,
            reason,
            isWinner: winnerColor === room.p2Color,
            isDraw: winnerColor === 'draw',
            eloChange: eloChangeP2,
            newRating: room.p2Info.rating
        });
    }

    if (onlineUsers[room.p1]) {
        onlineUsers[room.p1].inGame = false;
        onlineUsers[room.p1].roomId = null;
    }
    if (onlineUsers[room.p2]) {
        onlineUsers[room.p2].inGame = false;
        onlineUsers[room.p2].roomId = null;
    }
    broadcastOnlineUsers();
}

// Socket.io Connection Handler
io.on('connection', (socket) => {
    console.log('A user connected:', socket.id);

    // 1. User registration
    socket.on('register-user', (userData) => {
        if (!userData || !userData.name) return;
        const userId = userData.googleId || userData.userId || ('user_' + socket.id.substring(0, 6));
        onlineUsers[socket.id] = {
            socketId: socket.id,
            userId: userId,
            name: userData.name,
            username: userData.username || userData.name,
            country: userData.country || '',
            countryFlag: userData.countryFlag || '',
            avatar: userData.profilePic || userData.avatar || '',
            rating: userData.rating || 1200,
            inGame: false,
            roomId: null
        };
        console.log(`Registered player: ${userData.username || userData.name} (${socket.id})`);
        
        socket.emit('registered-success', onlineUsers[socket.id]);
        broadcastOnlineUsers();
    });

    // 2. Fetch all online players
    socket.on('get-online-players', () => {
        socket.emit('online-users-updated', getPublicOnlineList());
    });

    // 3. Search online players by username or name
    socket.on('search-players', (data) => {
        const query = (data && data.query ? data.query : '').trim().toLowerCase();
        const allList = Object.values(onlineUsers);
        
        const filtered = allList.filter(u => {
            if (u.socketId === socket.id) return false;
            if (!query) return true;
            const matchesName = u.name && u.name.toLowerCase().includes(query);
            const matchesUsername = u.username && u.username.toLowerCase().includes(query);
            const matchesCountry = u.country && u.country.toLowerCase().includes(query);
            return matchesName || matchesUsername || matchesCountry;
        }).map(u => ({
            socketId: u.socketId,
            userId: u.userId,
            name: u.name,
            username: u.username || u.name,
            country: u.country || '',
            countryFlag: u.countryFlag || '',
            avatar: u.avatar,
            rating: u.rating,
            inGame: !!u.inGame
        }));

        socket.emit('search-results', filtered);
    });

    // 4. RANDOM MATCHMAKING ("Play Online" with Time Control & ELO)
    socket.on('find-match', (data) => {
        const timeControl = parseInt(data && data.timeControl ? data.timeControl : 300, 10) || 300;
        let player = onlineUsers[socket.id];

        // Auto-register fallback if socket was reconnected or register was delayed
        if (!player && data && data.userData && (data.userData.username || data.userData.name)) {
            const u = data.userData;
            player = {
                socketId: socket.id,
                userId: u.googleId || u.userId || ('user_' + socket.id.substring(0, 6)),
                name: u.name || u.username,
                username: u.username || u.name,
                country: u.country || '',
                countryFlag: u.countryFlag || '',
                avatar: u.profilePic || u.avatar || '',
                rating: u.rating || 1200,
                inGame: false,
                roomId: null
            };
            onlineUsers[socket.id] = player;
            broadcastOnlineUsers();
        }

        if (!player) {
            return socket.emit('match-error', 'Please complete your profile first.');
        }

        // Clear stale inGame flags so players are never blocked in lobby
        if (player.inGame) {
            const currentRoom = player.roomId ? rooms[player.roomId] : null;
            if (!currentRoom || currentRoom.gameOver) {
                player.inGame = false;
                player.roomId = null;
            } else {
                handleGameResult(player.roomId, 'draw', 'abandonment');
                player.inGame = false;
                player.roomId = null;
            }
        }

        if (!matchmakingQueues[timeControl]) {
            matchmakingQueues[timeControl] = [];
        }

        removePlayerFromQueues(socket.id);

        console.log(`[MATCHMAKING] Player ${player.username} (${socket.id}) searching for ${timeControl}s match.`);

        function tryFindOpponent(tc) {
            while (matchmakingQueues[tc] && matchmakingQueues[tc].length > 0) {
                const cand = matchmakingQueues[tc].shift();
                if (!cand) continue;
                const candSocket = io.sockets.sockets.get(cand.socketId);
                if (!candSocket || cand.socketId === socket.id) continue;

                if (cand.inGame) {
                    const candRoom = cand.roomId ? rooms[cand.roomId] : null;
                    if (!candRoom || candRoom.gameOver) {
                        cand.inGame = false;
                        cand.roomId = null;
                    } else {
                        continue;
                    }
                }
                return cand;
            }
            return null;
        }

        // 1. Try finding opponent in exact timeControl queue
        let matchedOpponent = tryFindOpponent(timeControl);
        let agreedTimeControl = timeControl;

        // 2. If no exact match, check ANY other queue so waiting players match immediately!
        if (!matchedOpponent) {
            const allTcs = [300, 180, 60, 600];
            for (let tc of allTcs) {
                if (tc !== timeControl) {
                    matchedOpponent = tryFindOpponent(tc);
                    if (matchedOpponent) {
                        agreedTimeControl = tc;
                        break;
                    }
                }
            }
        }

        if (matchedOpponent) {
            const potentialOpponent = matchedOpponent;
            const oppSocket = io.sockets.sockets.get(potentialOpponent.socketId);

            // Match Found!
            const roomId = 'RANKED_' + Math.random().toString(36).substring(2, 8).toUpperCase();
            const isWhite = Math.random() < 0.5;
            const p1Color = isWhite ? 'white' : 'black';
            const p2Color = isWhite ? 'black' : 'white';

            rooms[roomId] = {
                roomId,
                p1: socket.id,
                p2: potentialOpponent.socketId,
                p1Info: player,
                p2Info: potentialOpponent,
                p1Color,
                p2Color,
                timeControl: agreedTimeControl,
                whiteTime: agreedTimeControl,
                blackTime: agreedTimeControl,
                activeColor: 'white',
                lastMoveTime: Date.now(),
                isRanked: true,
                gameOver: false
            };

            socket.join(roomId);
            oppSocket.join(roomId);

            player.inGame = true;
            player.roomId = roomId;
            potentialOpponent.inGame = true;
            potentialOpponent.roomId = roomId;

            console.log(`[MATCHMAKING] MATCH CREATED: ${player.username} (${p1Color}) vs ${potentialOpponent.username} (${p2Color}) [Room: ${roomId}, Time: ${agreedTimeControl}s]`);

            // Send game-start to Player 1
            socket.emit('game-start', {
                roomId,
                color: p1Color,
                isRanked: true,
                timeControl: agreedTimeControl,
                whiteTime: agreedTimeControl,
                blackTime: agreedTimeControl,
                opponent: {
                    name: potentialOpponent.username || potentialOpponent.name,
                    username: potentialOpponent.username,
                    avatar: potentialOpponent.avatar,
                    country: potentialOpponent.country || '',
                    countryFlag: potentialOpponent.countryFlag || '',
                    rating: potentialOpponent.rating || 1200
                }
            });

            // Send game-start to Player 2 (Opponent)
            oppSocket.emit('game-start', {
                roomId,
                color: p2Color,
                isRanked: true,
                timeControl: agreedTimeControl,
                whiteTime: agreedTimeControl,
                blackTime: agreedTimeControl,
                opponent: {
                    name: player.username || player.name,
                    username: player.username,
                    avatar: player.avatar,
                    country: player.country || '',
                    countryFlag: player.countryFlag || '',
                    rating: player.rating || 1200
                }
            });

            broadcastOnlineUsers();
            startRoomTimer(roomId);
            return;
        }

        // No opponent available right now -> Add to queue and wait
        matchmakingQueues[timeControl].push(player);
        console.log(`[MATCHMAKING] Player ${player.username} added to queue (${timeControl}s). Queue count: ${matchmakingQueues[timeControl].length}`);
        socket.emit('match-searching', { timeControl });
    });

    // Cancel Matchmaking Search
    socket.on('cancel-matchmaking', () => {
        removePlayerFromQueues(socket.id);
        const player = onlineUsers[socket.id];
        if (player) {
            console.log(`[MATCHMAKING] Player ${player.username} cancelled search.`);
        }
        socket.emit('match-cancelled');
    });

    // 5. Send Direct Challenge to Friend
    socket.on('send-challenge', (data) => {
        const challenger = onlineUsers[socket.id];
        if (!challenger) {
            return socket.emit('challenge-error', 'Please log in or enter your nickname first!');
        }

        const targetSocketId = data.targetSocketId;
        const targetUser = onlineUsers[targetSocketId];

        if (!targetUser) {
            return socket.emit('challenge-error', 'The player is no longer online.');
        }

        if (targetUser.inGame) {
            return socket.emit('challenge-error', `${targetUser.username || targetUser.name} is currently in a match. Try again later!`);
        }

        const challengeId = 'chal_' + Math.random().toString(36).substring(2, 9);
        const timeControl = parseInt(data.timeControl, 10) || 300;

        const timer = setTimeout(() => {
            if (pendingChallenges[challengeId]) {
                const chal = pendingChallenges[challengeId];
                io.to(chal.fromSocketId).emit('challenge-timeout', { message: `${targetUser.username || targetUser.name} did not respond in time.` });
                io.to(chal.toSocketId).emit('challenge-expired', { challengeId });
                delete pendingChallenges[challengeId];
            }
        }, 30000);

        pendingChallenges[challengeId] = {
            challengeId,
            fromSocketId: socket.id,
            toSocketId: targetSocketId,
            fromInfo: challenger,
            toInfo: targetUser,
            timeControl,
            timer
        };

        io.to(targetSocketId).emit('receive-challenge', {
            challengeId,
            fromSocketId: socket.id,
            fromName: challenger.username || challenger.name,
            fromAvatar: challenger.avatar,
            fromCountry: challenger.country || '',
            fromCountryFlag: challenger.countryFlag || '',
            fromRating: challenger.rating,
            timeControl
        });

        socket.emit('challenge-sent', {
            challengeId,
            toName: targetUser.username || targetUser.name,
            targetSocketId
        });
    });

    // 6. Respond to incoming challenge (Accept or Decline)
    socket.on('respond-challenge', (data) => {
        const { challengeId, accept } = data;
        const challenge = pendingChallenges[challengeId];
        if (!challenge) {
            return socket.emit('challenge-error', 'This challenge has already expired.');
        }

        clearTimeout(challenge.timer);
        delete pendingChallenges[challengeId];

        const challengerSocket = io.sockets.sockets.get(challenge.fromSocketId);
        const challengedSocket = io.sockets.sockets.get(challenge.toSocketId);

        if (!accept) {
            if (challengerSocket) {
                challengerSocket.emit('challenge-declined', {
                    byName: challenge.toInfo.username || challenge.toInfo.name
                });
            }
            return;
        }

        if (!challengerSocket || !challengedSocket) {
            if (challengerSocket) challengerSocket.emit('challenge-error', 'Player disconnected.');
            if (challengedSocket) challengedSocket.emit('challenge-error', 'Challenger disconnected.');
            return;
        }

        const roomId = 'CHAL_' + Math.random().toString(36).substring(2, 8).toUpperCase();
        const timeControl = challenge.timeControl || 300;

        rooms[roomId] = {
            roomId,
            p1: challenge.fromSocketId,
            p2: challenge.toSocketId,
            p1Info: challenge.fromInfo,
            p2Info: challenge.toInfo,
            p1Color: 'white',
            p2Color: 'black',
            timeControl,
            whiteTime: timeControl,
            blackTime: timeControl,
            activeColor: 'white',
            lastMoveTime: Date.now(),
            isRanked: true,
            gameOver: false
        };

        challengerSocket.join(roomId);
        challengedSocket.join(roomId);

        if (onlineUsers[challenge.fromSocketId]) {
            onlineUsers[challenge.fromSocketId].inGame = true;
            onlineUsers[challenge.fromSocketId].roomId = roomId;
        }
        if (onlineUsers[challenge.toSocketId]) {
            onlineUsers[challenge.toSocketId].inGame = true;
            onlineUsers[challenge.toSocketId].roomId = roomId;
        }

        challengerSocket.emit('game-start', {
            roomId,
            color: 'white',
            isRanked: true,
            timeControl,
            whiteTime: timeControl,
            blackTime: timeControl,
            opponent: {
                name: challenge.toInfo.username || challenge.toInfo.name,
                username: challenge.toInfo.username,
                avatar: challenge.toInfo.avatar,
                country: challenge.toInfo.country || '',
                countryFlag: challenge.toInfo.countryFlag || '',
                rating: challenge.toInfo.rating
            }
        });

        challengedSocket.emit('game-start', {
            roomId,
            color: 'black',
            isRanked: true,
            timeControl,
            whiteTime: timeControl,
            blackTime: timeControl,
            opponent: {
                name: challenge.fromInfo.username || challenge.fromInfo.name,
                username: challenge.fromInfo.username,
                avatar: challenge.fromInfo.avatar,
                country: challenge.fromInfo.country || '',
                countryFlag: challenge.fromInfo.countryFlag || '',
                rating: challenge.fromInfo.rating
            }
        });

        broadcastOnlineUsers();
        startRoomTimer(roomId);
    });

    // Cancel direct challenge
    socket.on('cancel-challenge', (data) => {
        const { challengeId } = data;
        const challenge = pendingChallenges[challengeId];
        if (challenge) {
            clearTimeout(challenge.timer);
            io.to(challenge.toSocketId).emit('challenge-cancelled', { challengeId });
            delete pendingChallenges[challengeId];
        }
    });

    // 7. Make Move with Clock Synchronisation
    socket.on('make-move', (data) => {
        if (!data || !data.roomId || !data.move) return;
        const room = rooms[data.roomId];
        if (room && !room.gameOver) {
            const now = Date.now();
            const elapsed = Math.max(0, Math.floor((now - room.lastMoveTime) / 1000));
            room.lastMoveTime = now;

            if (room.activeColor === 'white') {
                room.whiteTime = Math.max(0, room.whiteTime - elapsed);
                room.activeColor = 'black';
            } else {
                room.blackTime = Math.max(0, room.blackTime - elapsed);
                room.activeColor = 'white';
            }

            socket.to(data.roomId).emit('opp-move', {
                move: data.move,
                whiteTime: room.whiteTime,
                blackTime: room.blackTime,
                activeColor: room.activeColor
            });

            socket.emit('clock-sync', {
                whiteTime: room.whiteTime,
                blackTime: room.blackTime,
                activeColor: room.activeColor
            });
        }
    });

    // 8. Resign Game (triggers ELO update)
    socket.on('resign-game', (data) => {
        if (data && data.roomId) {
            const room = rooms[data.roomId];
            if (room && !room.gameOver) {
                const resigningColor = (socket.id === room.p1) ? room.p1Color : room.p2Color;
                const winnerColor = (resigningColor === 'white') ? 'black' : 'white';
                handleGameResult(data.roomId, winnerColor, 'resignation');
            }
        }
    });

    // 9. Claim Checkmate Game End
    socket.on('claim-checkmate', (data) => {
        if (data && data.roomId && data.winnerColor) {
            handleGameResult(data.roomId, data.winnerColor, 'checkmate');
        }
    });

    // 10. Claim Timeout Flag Fall
    socket.on('claim-timeout', (data) => {
        if (data && data.roomId && data.timedOutColor) {
            const winnerColor = (data.timedOutColor === 'white') ? 'black' : 'white';
            handleGameResult(data.roomId, winnerColor, 'timeout');
        }
    });

    // 11. Claim Draw / Stalemate
    socket.on('claim-draw', (data) => {
        if (data && data.roomId) {
            handleGameResult(data.roomId, 'draw', data.reason || 'stalemate');
        }
    });

    // 12. Leave Game / Back to Lobby
    socket.on('leave-game', (data) => {
        if (data && data.roomId) {
            socket.leave(data.roomId);
            const room = rooms[data.roomId];
            if (room && !room.gameOver) {
                const quitterColor = (socket.id === room.p1) ? room.p1Color : room.p2Color;
                const winnerColor = (quitterColor === 'white') ? 'black' : 'white';
                handleGameResult(data.roomId, winnerColor, 'abandonment');
            }
        }
        if (onlineUsers[socket.id]) {
            onlineUsers[socket.id].inGame = false;
            onlineUsers[socket.id].roomId = null;
        }
        broadcastOnlineUsers();
    });

    // 13. Disconnect Handler
    socket.on('disconnect', () => {
        console.log('User disconnected:', socket.id);
        removePlayerFromQueues(socket.id);

        const user = onlineUsers[socket.id];
        if (user && user.roomId) {
            const room = rooms[user.roomId];
            if (room && !room.gameOver) {
                const quitterColor = (socket.id === room.p1) ? room.p1Color : room.p2Color;
                const winnerColor = (quitterColor === 'white') ? 'black' : 'white';
                handleGameResult(user.roomId, winnerColor, 'disconnect');
            }
        }

        for (let cid in pendingChallenges) {
            const chal = pendingChallenges[cid];
            if (chal.fromSocketId === socket.id) {
                clearTimeout(chal.timer);
                io.to(chal.toSocketId).emit('challenge-cancelled', { challengeId: cid });
                delete pendingChallenges[cid];
            } else if (chal.toSocketId === socket.id) {
                clearTimeout(chal.timer);
                io.to(chal.fromSocketId).emit('challenge-declined', { byName: user ? (user.username || user.name) : 'Opponent' });
                delete pendingChallenges[cid];
            }
        }

        delete onlineUsers[socket.id];
        broadcastOnlineUsers();
    });
});

// Port Binding
const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on port ${PORT}`);
});

// Optional Non-blocking MongoDB Connection
const MONGO_URI = process.env.MONGODB_URI;
let User = null;
if (MONGO_URI) {
    mongoose.connect(MONGO_URI)
      .then(() => console.log("MongoDB Connected"))
      .catch(err => console.error("MongoDB Connection Error:", err.message));

    const userSchema = new mongoose.Schema({
        googleId: { type: String, unique: true, index: true },
        name: String,
        username: { type: String, unique: true, sparse: true },
        usernameLower: { type: String, unique: true, sparse: true },
        email: String,
        profilePic: String,
        country: String,
        countryCode: String,
        countryFlag: String,
        rating: { type: Number, default: 1200, min: 500, max: 2800 },
        isOnline: { type: Boolean, default: false },
        createdAt: { type: Date, default: Date.now }
    });
    User = mongoose.model('User', userSchema);
} else {
    console.log("Info: Running in fast in-memory mode without MongoDB.");
}

// -------------------------------------------------------------
// PROFILE VALIDATION & ONBOARDING REST API
// -------------------------------------------------------------

// API 1: List all valid countries
app.get('/api/countries', (req, res) => {
    res.json(countriesList);
});

// Helper for validating username format: 3-15 chars, alphanumeric or underscore
function isValidUsernameFormat(username) {
    if (!username || typeof username !== 'string') return false;
    const trimmed = username.trim();
    if (trimmed.length < 3 || trimmed.length > 15) return false;
    return /^[a-zA-Z0-9_]{3,15}$/.test(trimmed);
}

// API 2: Check username availability
app.get('/api/user/check-username', async (req, res) => {
    try {
        const rawUsername = (req.query.username || '').trim();
        const googleId = (req.query.googleId || '').trim();

        if (!rawUsername) {
            return res.json({ available: false, message: "Username cannot be empty." });
        }

        if (rawUsername.length < 3) {
            return res.json({ available: false, message: "Username must be at least 3 characters." });
        }

        if (rawUsername.length > 15) {
            return res.json({ available: false, message: "Username cannot exceed 15 characters." });
        }

        if (!/^[a-zA-Z0-9_]+$/.test(rawUsername)) {
            return res.json({ available: false, message: "Only letters, numbers, and underscores (_) are allowed." });
        }

        const lower = rawUsername.toLowerCase();

        if (User) {
            const existing = await User.findOne({ usernameLower: lower });
            if (existing && existing.googleId !== googleId) {
                return res.json({ available: false, message: "Username is already taken by another player." });
            }
        }

        const memExisting = takenUsernames.get(lower);
        if (memExisting && memExisting.googleId !== googleId) {
            return res.json({ available: false, message: "Username is already taken by another player." });
        }

        return res.json({ available: true, message: "Username is available!" });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// API 3: Get user profile by Google ID
app.get('/api/user/profile', async (req, res) => {
    try {
        const googleId = (req.query.googleId || '').trim();
        if (!googleId) {
            return res.status(400).json({ error: "googleId parameter required" });
        }

        if (User) {
            const user = await User.findOne({ googleId });
            if (user && user.username) {
                return res.json({ exists: true, user });
            }
        }

        const memUser = inMemoryUsers.get(googleId);
        if (memUser && memUser.username) {
            return res.json({ exists: true, user: memUser });
        }

        return res.json({ exists: false });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// API 4: Complete / Save User Profile
app.post('/api/user/complete-profile', async (req, res) => {
    try {
        let { googleId, name, email, profilePic, username, country, rating } = req.body;

        if (!googleId) {
            return res.status(400).json({ error: "Missing user identification (googleId)." });
        }

        name = (name || 'Player').trim();
        username = (username || '').trim();
        country = (country || '').trim();
        const ratingNum = parseInt(rating, 10);

        if (!isValidUsernameFormat(username)) {
            return res.status(400).json({
                error: "Invalid username! Must be 3 to 15 characters long and contain only letters, numbers, or underscores."
            });
        }

        const lowerUsername = username.toLowerCase();

        if (User) {
            const existing = await User.findOne({ usernameLower: lowerUsername });
            if (existing && existing.googleId !== googleId) {
                return res.status(400).json({ error: "Username is already taken. Please choose another username." });
            }
        }

        const memExisting = takenUsernames.get(lowerUsername);
        if (memExisting && memExisting.googleId !== googleId) {
            return res.status(400).json({ error: "Username is already taken. Please choose another username." });
        }

        const countryObj = countryMap.get(country.toLowerCase());
        if (!countryObj) {
            return res.status(400).json({
                error: "Invalid country! Please select a recognized sovereign country from the list."
            });
        }

        if (isNaN(ratingNum) || ratingNum < 500 || ratingNum > 2100) {
            return res.status(400).json({
                error: "Invalid ELO rating! Starting rating must be between 500 and 2100."
            });
        }

        const profileData = {
            googleId,
            name,
            username,
            usernameLower: lowerUsername,
            email: email || '',
            profilePic: profilePic || `https://api.dicebear.com/7.x/bottts/svg?seed=${encodeURIComponent(username)}`,
            country: countryObj.name,
            countryCode: countryObj.code,
            countryFlag: countryObj.flag,
            rating: ratingNum
        };

        if (User) {
            let user = await User.findOne({ googleId });
            if (user) {
                Object.assign(user, profileData);
                await user.save();
            } else {
                user = await User.create(profileData);
            }
        }

        inMemoryUsers.set(googleId, profileData);
        takenUsernames.set(lowerUsername, { googleId, username });

        console.log(`Profile completed successfully for @${username} (${countryObj.name}, ELO: ${ratingNum})`);
        return res.json({ success: true, user: profileData });

    } catch (err) {
        console.error("Profile completion error:", err);
        res.status(500).json({ error: err.message });
    }
});

// Search User API
app.get('/api/users/search', async (req, res) => {
    try {
        const query = req.query.q || '';
        if (User) {
            const users = await User.find({
                $or: [
                    { name: { $regex: query, $options: 'i' } },
                    { username: { $regex: query, $options: 'i' } }
                ]
            }).limit(10);
            return res.json(users);
        }
        const results = Object.values(onlineUsers).filter(u => 
            (u.name && u.name.toLowerCase().includes(query.toLowerCase())) ||
            (u.username && u.username.toLowerCase().includes(query.toLowerCase()))
        );
        res.json(results);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});