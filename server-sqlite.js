const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const bcrypt = require('bcryptjs');
const cors = require('cors');
const sqlite3 = require('sqlite3').verbose();
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = socketIo(server, {
  cors: {
    origin: "http://localhost:3000",
    methods: ["GET", "POST"]
  }
});

app.use(cors());
app.use(express.json());
app.use(express.static('public'));

// Initialize SQLite database
const db = new sqlite3.Database('./chat.db');

// Create tables and seed data
db.serialize(() => {
  // Users table
  db.run(`CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT UNIQUE,
    password TEXT,
    name TEXT,
    status TEXT DEFAULT 'offline',
    last_seen DATETIME,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);

  // Conversations table
  db.run(`CREATE TABLE IF NOT EXISTS conversations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    type TEXT DEFAULT 'private',
    name TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);

  // Conversation participants table
  db.run(`CREATE TABLE IF NOT EXISTS conversation_participants (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    conversation_id INTEGER,
    user_id INTEGER,
    role TEXT DEFAULT 'member',
    joined_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(conversation_id, user_id)
  )`);

  // Messages table
  db.run(`CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    conversation_id INTEGER,
    sender_id INTEGER,
    message TEXT,
    file_url TEXT,
    file_type TEXT,
    is_read INTEGER DEFAULT 0,
    is_deleted INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);

  // Create demo users with hashed passwords
  const hashedPassword = bcrypt.hashSync('password123', 10);
  
  db.run(`INSERT OR IGNORE INTO users (email, password, name) VALUES (?, ?, ?)`, 
    ['demo@example.com', hashedPassword, 'Demo User']);
  db.run(`INSERT OR IGNORE INTO users (email, password, name) VALUES (?, ?, ?)`, 
    ['john@example.com', hashedPassword, 'John Doe']);
  db.run(`INSERT OR IGNORE INTO users (email, password, name) VALUES (?, ?, ?)`, 
    ['jane@example.com', hashedPassword, 'Jane Smith']);

  // Create a demo conversation
  db.get(`SELECT id FROM conversations LIMIT 1`, (err, conv) => {
    if (!conv) {
      db.run(`INSERT INTO conversations (type) VALUES ('private')`, function(err) {
        if (!err) {
          const convId = this.lastID;
          db.run(`INSERT INTO conversation_participants (conversation_id, user_id) VALUES (?, ?)`, [convId, 1]);
          db.run(`INSERT INTO conversation_participants (conversation_id, user_id) VALUES (?, ?)`, [convId, 2]);
          db.run(`INSERT INTO messages (conversation_id, sender_id, message) VALUES (?, ?, ?)`, 
            [convId, 1, 'Hello! Welcome to the chat!']);
        }
      });
    }
  });

  console.log('✅ SQLite database initialized');
  console.log('📝 Demo users created:');
  console.log('   - demo@example.com / password123');
  console.log('   - john@example.com / password123');
  console.log('   - jane@example.com / password123');
});

// Store online users
const userSockets = new Map();

// Socket.io events
io.on('connection', (socket) => {
  console.log('🔌 Client connected:', socket.id);

  socket.on('user-login', (userId) => {
    socket.userId = userId;
    userSockets.set(userId, socket.id);
    
    db.run("UPDATE users SET status = 'online', last_seen = CURRENT_TIMESTAMP WHERE id = ?", [userId]);
    
    // Get user's conversations
    db.all(`
      SELECT 
        c.id, c.type, c.name,
        CASE 
          WHEN c.type = 'private' THEN (
            SELECT u.name FROM users u 
            JOIN conversation_participants cp ON cp.user_id = u.id 
            WHERE cp.conversation_id = c.id AND u.id != ?
            LIMIT 1
          )
          ELSE c.name
        END as display_name,
        (
          SELECT message FROM messages 
          WHERE conversation_id = c.id 
          ORDER BY created_at DESC 
          LIMIT 1
        ) as last_message,
        (
          SELECT created_at FROM messages 
          WHERE conversation_id = c.id 
          ORDER BY created_at DESC 
          LIMIT 1
        ) as last_message_time
      FROM conversations c
      JOIN conversation_participants cp ON cp.conversation_id = c.id
      WHERE cp.user_id = ?
      ORDER BY last_message_time DESC
    `, [userId, userId], (err, conversations) => {
      socket.emit('conversations-list', conversations || []);
    });
  });

  socket.on('join-room', (conversationId) => {
    socket.join(`room:${conversationId}`);
    console.log(`User ${socket.userId} joined room ${conversationId}`);
  });

  socket.on('send-message', (data) => {
    const { conversationId, message, senderName } = data;
    
    db.run(
      `INSERT INTO messages (conversation_id, sender_id, message, created_at) 
       VALUES (?, ?, ?, CURRENT_TIMESTAMP)`,
      [conversationId, socket.userId, message],
      function(err) {
        if (!err && this.lastID) {
          const newMessage = {
            id: this.lastID,
            conversation_id: conversationId,
            sender_id: socket.userId,
            message: message,
            sender_name: senderName,
            created_at: new Date().toISOString()
          };
          
          io.to(`room:${conversationId}`).emit('receive-message', newMessage);
          
          // Update conversation list for all participants
          db.all(`SELECT user_id FROM conversation_participants WHERE conversation_id = ?`, 
            [conversationId], (err, participants) => {
              participants.forEach(p => {
                const userSocket = userSockets.get(p.user_id);
                if (userSocket && p.user_id !== socket.userId) {
                  db.all(`
                    SELECT 
                      c.id, c.type, c.name,
                      CASE 
                        WHEN c.type = 'private' THEN (
                          SELECT u.name FROM users u 
                          JOIN conversation_participants cp ON cp.user_id = u.id 
                          WHERE cp.conversation_id = c.id AND u.id != ?
                          LIMIT 1
                        )
                        ELSE c.name
                      END as display_name,
                      (
                        SELECT message FROM messages 
                        WHERE conversation_id = c.id 
                        ORDER BY created_at DESC 
                        LIMIT 1
                      ) as last_message
                    FROM conversations c
                    JOIN conversation_participants cp ON cp.conversation_id = c.id
                    WHERE cp.user_id = ?
                  `, [p.user_id, p.user_id], (err, conversations) => {
                    io.to(userSocket).emit('conversations-list', conversations || []);
                  });
                }
              });
            });
        }
      }
    );
  });

  socket.on('typing-start', (data) => {
    const { conversationId, userName } = data;
    socket.to(`room:${conversationId}`).emit('user-typing', { userName });
  });

  socket.on('typing-stop', (data) => {
    const { conversationId } = data;
    socket.to(`room:${conversationId}`).emit('user-stop-typing');
  });

  socket.on('disconnect', () => {
    if (socket.userId) {
      userSockets.delete(socket.userId);
      db.run("UPDATE users SET status = 'offline', last_seen = CURRENT_TIMESTAMP WHERE id = ?", [socket.userId]);
      console.log('🔌 Client disconnected:', socket.id);
    }
  });
});

// API Routes
app.post('/api/register', async (req, res) => {
  const { email, password, name } = req.body;
  
  db.get("SELECT * FROM users WHERE email = ?", [email], async (err, user) => {
    if (user) {
      return res.status(400).json({ success: false, error: 'Email already exists' });
    }
    
    const hashedPassword = await bcrypt.hash(password, 10);
    db.run("INSERT INTO users (email, password, name) VALUES (?, ?, ?)", 
      [email, hashedPassword, name], 
      function(err) {
        if (err) {
          res.status(500).json({ success: false, error: 'Database error' });
        } else {
          res.json({ success: true, user: { id: this.lastID, email, name } });
        }
      });
  });
});

app.post('/api/login', (req, res) => {
  const { email, password } = req.body;
  
  db.get("SELECT * FROM users WHERE email = ?", [email], async (err, user) => {
    if (!user) {
      return res.status(401).json({ success: false, error: 'Invalid credentials' });
    }
    
    const valid = await bcrypt.compare(password, user.password);
    if (!valid) {
      return res.status(401).json({ success: false, error: 'Invalid credentials' });
    }
    
    res.json({ success: true, user: { id: user.id, email: user.email, name: user.name } });
  });
});

app.get('/api/messages/:conversationId', (req, res) => {
  const { conversationId } = req.params;
  const { limit = 50 } = req.query;
  
  db.all(
    `SELECT m.*, u.name as sender_name 
     FROM messages m
     JOIN users u ON u.id = m.sender_id
     WHERE m.conversation_id = ? AND m.is_deleted = 0
     ORDER BY m.created_at ASC
     LIMIT ?`,
    [conversationId, limit],
    (err, messages) => {
      res.json(messages || []);
    }
  );
});

app.get('/api/users/search', (req, res) => {
  const { q = '' } = req.query;
  
  db.all(
    `SELECT id, name, email, status 
     FROM users 
     WHERE name LIKE ? OR email LIKE ?
     LIMIT 20`,
    [`%${q}%`, `%${q}%`],
    (err, users) => {
      res.json(users || []);
    }
  );
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log('');
  console.log('🚀 ========================================');
  console.log('✅ Chat Server Running Successfully!');
  console.log('========================================');
  console.log(`📱 Open your browser at: http://localhost:${PORT}`);
  console.log('📝 Login with:');
  console.log('   Email: demo@example.com');
  console.log('   Password: password123');
  console.log('========================================');
  console.log('');
});
