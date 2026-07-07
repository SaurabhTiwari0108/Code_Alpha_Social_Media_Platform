const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const path = require('path');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const db = require('./db');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });

const PORT = process.env.PORT || 3000;
const JWT_SECRET = 'your-super-secret-jwt-key';

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '../public')));

const connectedUsers = new Map();

io.use((socket, next) => {
    const token = socket.handshake.auth.token;
    if (!token) return next(new Error('Auth error'));
    jwt.verify(token, JWT_SECRET, (err, user) => {
        if (err) return next(new Error('Auth error'));
        socket.user = user;
        next();
    });
});

io.on('connection', (socket) => {
    connectedUsers.set(socket.user.id, socket.id);
    
    socket.on('send_message', (data) => {
        const { receiverId, content } = data;
        const stmt = db.prepare("INSERT INTO messages (sender_id, receiver_id, content) VALUES (?, ?, ?)");
        stmt.run([socket.user.id, receiverId, content], function(err) {
            if (err) return;
            const msgObj = { id: this.lastID, sender_id: socket.user.id, receiver_id: receiverId, content, created_at: new Date().toISOString() };
            const receiverSocketId = connectedUsers.get(Number(receiverId));
            if (receiverSocketId) io.to(receiverSocketId).emit('receive_message', msgObj);
            socket.emit('receive_message', msgObj);
        });
    });

    socket.on('disconnect', () => connectedUsers.delete(socket.user.id));
});

// Helper to notify a specific user
function notifyUser(userId, eventName, payload) {
    const sid = connectedUsers.get(Number(userId));
    if (sid) io.to(sid).emit(eventName, payload);
}

// --- AUTH API ---
app.post('/api/register', async (req, res) => {
    const { username, password, name, bio, avatar } = req.body;
    try {
        const hashed = await bcrypt.hash(password, 10);
        db.run("INSERT INTO users (username, password, name, bio, avatar) VALUES (?, ?, ?, ?, ?)", 
        [username, hashed, name, bio, avatar || `https://ui-avatars.com/api/?name=${encodeURIComponent(name)}&background=random`], function(err) {
            if (err) return res.status(400).json({ error: 'Username exists' });
            res.json({ id: this.lastID, username, name });
        });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/login', (req, res) => {
    const { username, password } = req.body;
    db.get("SELECT * FROM users WHERE username = ?", [username], async (err, user) => {
        if (err || !user) return res.status(401).json({ error: 'Invalid creds' });
        if (!(await bcrypt.compare(password, user.password))) return res.status(401).json({ error: 'Invalid creds' });
        const token = jwt.sign({ id: user.id, username: user.username, name: user.name, avatar: user.avatar }, JWT_SECRET, { expiresIn: '24h' });
        res.json({ token, user: { id: user.id, username: user.username, name: user.name, avatar: user.avatar } });
    });
});

function authenticateToken(req, res, next) {
    const token = req.headers['authorization']?.split(' ')[1];
    if (!token) return res.status(401).json({ error: 'Token required' });
    jwt.verify(token, JWT_SECRET, (err, user) => {
        if (err) return res.status(403).json({ error: 'Invalid token' });
        req.user = user;
        next();
    });
}

// --- USERS API ---
app.get('/api/users/:id', authenticateToken, (req, res) => {
    const query = `
        SELECT u.id, u.username, u.name, u.bio, u.avatar, u.created_at,
            (SELECT COUNT(*) FROM follows WHERE following_id = u.id AND status = 'accepted') as followers_count,
            (SELECT COUNT(*) FROM follows WHERE follower_id = u.id AND status = 'accepted') as following_count
        FROM users u WHERE u.id = ?`;
    db.get(query, [req.params.id], (err, row) => {
        if (err || !row) return res.status(404).json({ error: 'User not found' });
        res.json(row);
    });
});

app.get('/api/users', authenticateToken, (req, res) => {
    db.all("SELECT id, username, name, avatar FROM users WHERE id != ?", [req.user.id], (err, rows) => res.json(rows));
});

app.get('/api/search', authenticateToken, (req, res) => {
    const q = req.query.q;
    if (!q) return res.json([]);
    const term = `%${q}%`;
    db.all("SELECT id, username, name, avatar FROM users WHERE id != ? AND (username LIKE ? OR name LIKE ?) LIMIT 20", [req.user.id, term, term], (err, rows) => res.json(rows));
});

// --- POSTS API ---
app.get('/api/posts', authenticateToken, (req, res) => {
    const uid = req.user.id;
    const query = `
        SELECT p.id, p.content, p.image_url, p.created_at, u.id as user_id, u.username, u.name, u.avatar,
            (SELECT COUNT(*) FROM likes WHERE post_id = p.id) as likes_count,
            (SELECT COUNT(*) FROM comments WHERE post_id = p.id) as comments_count,
            EXISTS(SELECT 1 FROM likes WHERE post_id = p.id AND user_id = ?) as is_liked
        FROM posts p
        JOIN users u ON p.user_id = u.id
        WHERE p.user_id = ? OR p.user_id IN (SELECT following_id FROM follows WHERE follower_id = ? AND status = 'accepted')
        ORDER BY p.created_at DESC`;
    db.all(query, [uid, uid, uid], (err, rows) => res.json(rows));
});

app.get('/api/users/:id/posts', authenticateToken, (req, res) => {
    const query = `
        SELECT p.id, p.content, p.image_url, p.created_at, u.id as user_id, u.username, u.name, u.avatar,
            (SELECT COUNT(*) FROM likes WHERE post_id = p.id) as likes_count,
            (SELECT COUNT(*) FROM comments WHERE post_id = p.id) as comments_count,
            EXISTS(SELECT 1 FROM likes WHERE post_id = p.id AND user_id = ?) as is_liked
        FROM posts p
        JOIN users u ON p.user_id = u.id
        WHERE p.user_id = ?
        ORDER BY p.created_at DESC`;
    db.all(query, [req.user.id, req.params.id], (err, rows) => res.json(rows));
});

app.post('/api/posts', authenticateToken, (req, res) => {
    const { content, image_url } = req.body;
    db.run("INSERT INTO posts (user_id, content, image_url) VALUES (?, ?, ?)", [req.user.id, content, image_url || null], function(err) {
        if (err) return res.status(500).json({ error: err.message });
        io.emit('new_post'); 
        res.json({ id: this.lastID });
    });
});

app.get('/api/posts/:postId/comments', authenticateToken, (req, res) => {
    db.all("SELECT c.id, c.content, c.created_at, u.id as user_id, u.username, u.name, u.avatar FROM comments c JOIN users u ON c.user_id = u.id WHERE c.post_id = ? ORDER BY c.created_at ASC", [req.params.postId], (err, rows) => res.json(rows));
});

app.post('/api/posts/:postId/comments', authenticateToken, (req, res) => {
    db.run("INSERT INTO comments (post_id, user_id, content) VALUES (?, ?, ?)", [req.params.postId, req.user.id, req.body.content], function(err) {
        res.json({ id: this.lastID });
    });
});

app.post('/api/posts/:postId/like', authenticateToken, (req, res) => {
    db.get("SELECT * FROM likes WHERE user_id = ? AND post_id = ?", [req.user.id, req.params.postId], (err, row) => {
        if (row) db.run("DELETE FROM likes WHERE user_id = ? AND post_id = ?", [req.user.id, req.params.postId], () => res.json({ status: 'unliked' }));
        else db.run("INSERT INTO likes (user_id, post_id) VALUES (?, ?)", [req.user.id, req.params.postId], () => res.json({ status: 'liked' }));
    });
});

// --- FOLLOW REQUESTS & NOTIFICATIONS ---

app.post('/api/users/:targetId/follow', authenticateToken, (req, res) => {
    const followerId = req.user.id;
    const targetId = req.params.targetId;
    
    db.get("SELECT * FROM follows WHERE follower_id = ? AND following_id = ?", [followerId, targetId], (err, row) => {
        if (row) {
            // Cancel request or unfollow
            db.run("DELETE FROM follows WHERE follower_id = ? AND following_id = ?", [followerId, targetId]);
            db.run("DELETE FROM notifications WHERE sender_id = ? AND user_id = ? AND type = 'follow_request'", [followerId, targetId]);
            res.json({ status: 'unfollowed' });
        } else {
            // Send request
            db.run("INSERT INTO follows (follower_id, following_id, status) VALUES (?, ?, 'pending')", [followerId, targetId], (err) => {
                db.run("INSERT INTO notifications (user_id, sender_id, type) VALUES (?, ?, 'follow_request')", [targetId, followerId]);
                notifyUser(targetId, 'new_notification', { type: 'follow_request', sender_id: followerId });
                res.json({ status: 'requested' });
            });
        }
    });
});

app.get('/api/users/:targetId/isfollowing', authenticateToken, (req, res) => {
    db.get("SELECT status FROM follows WHERE follower_id = ? AND following_id = ?", [req.user.id, req.params.targetId], (err, row) => {
        res.json({ status: row ? row.status : 'none' }); // 'none', 'pending', or 'accepted'
    });
});

app.get('/api/notifications', authenticateToken, (req, res) => {
    const query = `
        SELECT n.id, n.type, n.created_at, u.id as sender_id, u.username, u.name, u.avatar
        FROM notifications n
        JOIN users u ON n.sender_id = u.id
        WHERE n.user_id = ?
        ORDER BY n.created_at DESC
    `;
    db.all(query, [req.user.id], (err, rows) => res.json(rows));
});

app.post('/api/requests/:senderId/accept', authenticateToken, (req, res) => {
    const targetId = req.user.id; // person accepting
    const senderId = req.params.senderId;
    
    db.run("UPDATE follows SET status = 'accepted' WHERE follower_id = ? AND following_id = ?", [senderId, targetId], (err) => {
        db.run("DELETE FROM notifications WHERE sender_id = ? AND user_id = ? AND type = 'follow_request'", [senderId, targetId]);
        res.json({ status: 'accepted' });
    });
});

app.post('/api/requests/:senderId/decline', authenticateToken, (req, res) => {
    const targetId = req.user.id;
    const senderId = req.params.senderId;
    
    db.run("DELETE FROM follows WHERE follower_id = ? AND following_id = ?", [senderId, targetId], (err) => {
        db.run("DELETE FROM notifications WHERE sender_id = ? AND user_id = ? AND type = 'follow_request'", [senderId, targetId]);
        res.json({ status: 'declined' });
    });
});

// --- MESSAGES API ---
app.get('/api/messages/:targetId', authenticateToken, (req, res) => {
    const uid = req.user.id;
    const tid = req.params.targetId;
    db.all("SELECT * FROM messages WHERE (sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?) ORDER BY created_at ASC", 
        [uid, tid, tid, uid], (err, rows) => res.json(rows));
});

// Fallback
app.use((req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/socket.io')) return next();
    res.sendFile(path.join(__dirname, '../public/index.html'));
});

server.listen(PORT, () => console.log(`Server is running on http://localhost:${PORT}`));
