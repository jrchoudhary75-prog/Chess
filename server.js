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

// Storage for online users, rooms, and active challenges
const onlineUsers = {};       // socket.id -> { socketId, userId, name, username, country, countryFlag, avatar, rating, inGame, roomId }
const rooms = {};             // roomId -> { p1: socketId, p2: socketId, p1Info, p2Info }
const pendingChallenges = {}; // challengeId -> { challengeId, fromSocketId, toSocketId, fromInfo, toInfo, timer }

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

// Socket.io Connection Handler
io.on('connection', (socket) => {
    console.log('A user connected:', socket.id);

    // 1. User registration for search & challenge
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
        
        // Notify the user about their registered status
        socket.emit('registered-success', onlineUsers[socket.id]);
        // Broadcast new online list to all users
        broadcastOnlineUsers();
    });

    // 2. Fetch all online players
    socket.on('get-online-players', () => {
        socket.emit('online-users-updated', getPublicOnlineList());
    });

    // 3. Search online players by name, username, or country
    socket.on('search-players', (data) => {
        const query = (data && data.query ? data.query : '').trim().toLowerCase();
        const allList = Object.values(onlineUsers);
        
        const filtered = allList.filter(u => {
            if (u.socketId === socket.id) return false; // Don't include self
            if (!query) return true; // Empty query returns everyone online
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

    // 4. Send Challenge / Invite to another online player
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

        // Auto-expire challenge after 30 seconds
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
            timer
        };

        // Notify target player
        io.to(targetSocketId).emit('receive-challenge', {
            challengeId,
            fromSocketId: socket.id,
            fromName: challenger.username || challenger.name,
            fromAvatar: challenger.avatar,
            fromCountry: challenger.country || '',
            fromCountryFlag: challenger.countryFlag || '',
            fromRating: challenger.rating
        });

        // Notify sender that invite has been dispatched
        socket.emit('challenge-sent', {
            challengeId,
            toName: targetUser.username || targetUser.name,
            targetSocketId
        });
    });

    // 5. Respond to incoming challenge (Accept or Decline)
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

        // Check if both users are still connected
        if (!challengerSocket || !challengedSocket) {
            if (challengerSocket) challengerSocket.emit('challenge-error', 'Player disconnected.');
            if (challengedSocket) challengedSocket.emit('challenge-error', 'Challenger disconnected.');
            return;
        }

        // Create new Game Room
        const roomId = 'ROOM_' + Math.random().toString(36).substring(2, 8).toUpperCase();
        rooms[roomId] = {
            p1: challenge.fromSocketId,
            p2: challenge.toSocketId,
            p1Info: challenge.fromInfo,
            p2Info: challenge.toInfo
        };

        challengerSocket.join(roomId);
        challengedSocket.join(roomId);

        // Update player status to in-game
        if (onlineUsers[challenge.fromSocketId]) {
            onlineUsers[challenge.fromSocketId].inGame = true;
            onlineUsers[challenge.fromSocketId].roomId = roomId;
        }
        if (onlineUsers[challenge.toSocketId]) {
            onlineUsers[challenge.toSocketId].inGame = true;
            onlineUsers[challenge.toSocketId].roomId = roomId;
        }

        // Challenger is White, Challenged is Black
        challengerSocket.emit('game-start', {
            roomId,
            color: 'white',
            opponent: {
                name: challenge.toInfo.username || challenge.toInfo.name,
                avatar: challenge.toInfo.avatar,
                country: challenge.toInfo.country || '',
                countryFlag: challenge.toInfo.countryFlag || '',
                rating: challenge.toInfo.rating
            }
        });

        challengedSocket.emit('game-start', {
            roomId,
            color: 'black',
            opponent: {
                name: challenge.fromInfo.username || challenge.fromInfo.name,
                avatar: challenge.fromInfo.avatar,
                country: challenge.fromInfo.country || '',
                countryFlag: challenge.fromInfo.countryFlag || '',
                rating: challenge.fromInfo.rating
            }
        });

        broadcastOnlineUsers();
    });

    // 6. Cancel pending challenge by sender
    socket.on('cancel-challenge', (data) => {
        const { challengeId } = data;
        const challenge = pendingChallenges[challengeId];
        if (challenge) {
            clearTimeout(challenge.timer);
            io.to(challenge.toSocketId).emit('challenge-cancelled', { challengeId });
            delete pendingChallenges[challengeId];
        }
    });

    // 7. Create Room manually by Room Code
    socket.on('create-room', () => {
        const roomId = Math.random().toString(36).substring(2, 8).toUpperCase();
        rooms[roomId] = { p1: socket.id, p2: null, p1Info: onlineUsers[socket.id] || null, p2Info: null };
        socket.join(roomId);
        if (onlineUsers[socket.id]) {
            onlineUsers[socket.id].inGame = true;
            onlineUsers[socket.id].roomId = roomId;
            broadcastOnlineUsers();
        }
        socket.emit('room-created', { roomId, color: 'white' });
    });

    // 8. Join Room manually by Room Code
    socket.on('join-room', (roomId) => {
        roomId = (roomId || '').trim().toUpperCase();
        if (rooms[roomId] && !rooms[roomId].p2) {
            rooms[roomId].p2 = socket.id;
            rooms[roomId].p2Info = onlineUsers[socket.id] || null;
            socket.join(roomId);

            if (onlineUsers[socket.id]) {
                onlineUsers[socket.id].inGame = true;
                onlineUsers[socket.id].roomId = roomId;
                broadcastOnlineUsers();
            }

            const p1Info = rooms[roomId].p1Info || { name: 'Player 1', avatar: '', rating: 1200 };
            const p2Info = rooms[roomId].p2Info || { name: 'Player 2', avatar: '', rating: 1200 };

            io.to(rooms[roomId].p1).emit('game-start', {
                roomId,
                color: 'white',
                opponent: {
                    name: p2Info.username || p2Info.name,
                    avatar: p2Info.avatar,
                    country: p2Info.country || '',
                    countryFlag: p2Info.countryFlag || '',
                    rating: p2Info.rating
                }
            });
            socket.emit('game-start', {
                roomId,
                color: 'black',
                opponent: {
                    name: p1Info.username || p1Info.name,
                    avatar: p1Info.avatar,
                    country: p1Info.country || '',
                    countryFlag: p1Info.countryFlag || '',
                    rating: p1Info.rating
                }
            });
        } else {
            socket.emit('room-error', 'Room not found or already full!');
        }
    });

    // 9. Make Move in Room
    socket.on('make-move', (data) => {
        if (data && data.roomId && data.move) {
            socket.to(data.roomId).emit('opp-move', data.move);
        }
    });

    // 10. Resign Game
    socket.on('resign-game', (data) => {
        if (data && data.roomId) {
            socket.to(data.roomId).emit('opponent-resigned');
            if (rooms[data.roomId]) {
                const r = rooms[data.roomId];
                if (onlineUsers[r.p1]) onlineUsers[r.p1].inGame = false;
                if (onlineUsers[r.p2]) onlineUsers[r.p2].inGame = false;
                delete rooms[data.roomId];
                broadcastOnlineUsers();
            }
        }
    });

    // 11. Leave Game / Back to Lobby
    socket.on('leave-game', (data) => {
        if (data && data.roomId) {
            socket.leave(data.roomId);
            socket.to(data.roomId).emit('opponent-left');
            if (rooms[data.roomId]) {
                const r = rooms[data.roomId];
                if (onlineUsers[r.p1]) onlineUsers[r.p1].inGame = false;
                if (onlineUsers[r.p2]) onlineUsers[r.p2].inGame = false;
                delete rooms[data.roomId];
            }
        }
        if (onlineUsers[socket.id]) {
            onlineUsers[socket.id].inGame = false;
            onlineUsers[socket.id].roomId = null;
        }
        broadcastOnlineUsers();
    });

    // 12. Disconnect Handler
    socket.on('disconnect', () => {
        console.log('User disconnected:', socket.id);
        const user = onlineUsers[socket.id];
        
        // Clean up any pending challenges involving this user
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

        // Notify room opponent if currently in a match
        if (user && user.roomId) {
            socket.to(user.roomId).emit('opponent-disconnected');
            delete rooms[user.roomId];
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
        countryFlag: String,
        rating: { type: Number, default: 1200, min: 500, max: 2100 },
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

        // 1. Check in MongoDB if available
        if (User) {
            const existing = await User.findOne({ usernameLower: lower });
            if (existing && existing.googleId !== googleId) {
                return res.json({ available: false, message: "Username is already taken by another player." });
            }
        }

        // 2. Check in in-memory registry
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

        // Check MongoDB
        if (User) {
            const user = await User.findOne({ googleId });
            if (user && user.username) {
                return res.json({ exists: true, user });
            }
        }

        // Check In-Memory
        const memUser = inMemoryUsers.get(googleId);
        if (memUser && memUser.username) {
            return res.json({ exists: true, user: memUser });
        }

        return res.json({ exists: false });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// API 4: Complete / Save User Profile (with strict validation)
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

        // 1. Validate Username (Length: 3 to 15, valid chars, uniqueness)
        if (!isValidUsernameFormat(username)) {
            return res.status(400).json({
                error: "Invalid username! Must be 3 to 15 characters long and contain only letters, numbers, or underscores."
            });
        }

        const lowerUsername = username.toLowerCase();

        // Check uniqueness in DB
        if (User) {
            const existing = await User.findOne({ usernameLower: lowerUsername });
            if (existing && existing.googleId !== googleId) {
                return res.status(400).json({ error: "Username is already taken. Please choose another username." });
            }
        }

        // Check uniqueness in in-memory map
        const memExisting = takenUsernames.get(lowerUsername);
        if (memExisting && memExisting.googleId !== googleId) {
            return res.status(400).json({ error: "Username is already taken. Please choose another username." });
        }

        // 2. Validate Country (Must exist in authoritative world countries list)
        const countryObj = countryMap.get(country.toLowerCase());
        if (!countryObj) {
            return res.status(400).json({
                error: "Invalid country! Please select a recognized sovereign country from the list."
            });
        }

        // 3. Validate ELO Rating (500 to 2100)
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

        // Persist to MongoDB if connected
        if (User) {
            let user = await User.findOne({ googleId });
            if (user) {
                Object.assign(user, profileData);
                await user.save();
            } else {
                user = await User.create(profileData);
            }
        }

        // Persist in memory
        inMemoryUsers.set(googleId, profileData);
        takenUsernames.set(lowerUsername, { googleId, username });

        console.log(`Profile completed successfully for @${username} (${countryObj.name}, ELO: ${ratingNum})`);
        return res.json({ success: true, user: profileData });

    } catch (err) {
        console.error("Profile completion error:", err);
        res.status(500).json({ error: err.message });
    }
});

// Search User API (fallback / db support)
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
        // Fallback to online users list if no DB
        const results = Object.values(onlineUsers).filter(u => 
            (u.name && u.name.toLowerCase().includes(query.toLowerCase())) ||
            (u.username && u.username.toLowerCase().includes(query.toLowerCase()))
        );
        res.json(results);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// User Sync API Route (legacy fallback)
app.post('/api/user/sync', async (req, res) => {
    try {
        const { googleId, name, email, profilePic } = req.body;
        if (User) {
            let user = await User.findOne({ googleId });
            if (!user) {
                user = await User.create({ googleId, name, email, profilePic });
            }
            return res.json(user);
        }
        res.json({ googleId, name, email, profilePic, rating: 1200 });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});