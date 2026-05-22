const express = require("express");
const http = require("http");
const socketIo = require("socket.io");
const { Pool } = require("pg");
const session = require("express-session");
const bcrypt = require("bcryptjs");
const cors = require("cors");
const path = require("path");
require("dotenv").config();

const app = express();
const server = http.createServer(app);
const io = socketIo(server, {
  cors: {
    origin: "http://localhost:3000",
    methods: ["GET", "POST"],
  },
});

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static("public"));
app.use(
  session({
    secret: process.env.SESSION_SECRET || "secret",
    resave: false,
    saveUninitialized: true,
    cookie: { secure: false },
  }),
);

// Database connection
const pool = new Pool({
  user: process.env.DB_USER || "postgres",
  host: process.env.DB_HOST || "localhost",
  database: process.env.DB_NAME || "chatapp",
  password: process.env.DB_PASSWORD || "postgres",
  port: process.env.DB_PORT || 5432,
});

// Store online users
const userSockets = new Map();

// Test database connection
pool.connect((err, client, release) => {
  if (err) {
    console.error("❌ Database connection error:", err.message);
  } else {
    console.log("✅ Database connected successfully");
    release();
  }
});

// Socket.io connection handling
io.on("connection", (socket) => {
  console.log("🔌 New client connected:", socket.id);

  socket.on("user-login", async (userId) => {
    socket.userId = userId;
    userSockets.set(userId, socket.id);

    // Update user status
    await pool.query(
      "UPDATE users SET status = $1, last_seen = NOW() WHERE id = $2",
      ["online", userId],
    );

    // Broadcast online status
    socket.broadcast.emit("user-online", userId);

    // Load user's conversations
    const conversations = await getUserConversations(userId);
    socket.emit("conversations-list", conversations);
  });

  socket.on("join-room", (conversationId) => {
    socket.join(`room:${conversationId}`);
    console.log(`User ${socket.userId} joined room ${conversationId}`);
  });

  socket.on("send-message", async (data) => {
    const { conversationId, message, senderName } = data;

    try {
      const result = await pool.query(
        `INSERT INTO messages (conversation_id, sender_id, message, created_at) 
         VALUES ($1, $2, $3, NOW()) RETURNING *`,
        [conversationId, socket.userId, message],
      );

      const newMessage = result.rows[0];

      io.to(`room:${conversationId}`).emit("receive-message", {
        id: newMessage.id,
        conversation_id: newMessage.conversation_id,
        sender_id: newMessage.sender_id,
        message: newMessage.message,
        sender_name: senderName,
        created_at: newMessage.created_at,
      });
    } catch (error) {
      console.error("Error sending message:", error);
    }
  });

  socket.on("typing-start", (data) => {
    const { conversationId, userName } = data;
    socket.to(`room:${conversationId}`).emit("user-typing", {
      userId: socket.userId,
      userName: userName,
    });
  });

  socket.on("typing-stop", (data) => {
    const { conversationId } = data;
    socket.to(`room:${conversationId}`).emit("user-stop-typing");
  });

  socket.on("disconnect", async () => {
    if (socket.userId) {
      userSockets.delete(socket.userId);
      await pool.query(
        "UPDATE users SET status = $1, last_seen = NOW() WHERE id = $2",
        ["offline", socket.userId],
      );
      socket.broadcast.emit("user-offline", socket.userId);
    }
    console.log("🔌 Client disconnected:", socket.id);
  });
});

// Helper function to get user conversations
async function getUserConversations(userId) {
  const query = `
    SELECT 
      c.id,
      c.type,
      c.name,
      CASE 
        WHEN c.type = 'private' THEN (
          SELECT u.name FROM users u 
          JOIN conversation_participants cp ON cp.user_id = u.id 
          WHERE cp.conversation_id = c.id AND u.id != $1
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
    WHERE cp.user_id = $1
    ORDER BY c.created_at DESC
  `;

  try {
    const result = await pool.query(query, [userId]);
    return result.rows;
  } catch (error) {
    console.error("Error getting conversations:", error);
    return [];
  }
}

// API Routes
app.post("/api/register", async (req, res) => {
  const { email, password, name } = req.body;

  try {
    const hashedPassword = await bcrypt.hash(password, 10);

    const result = await pool.query(
      `INSERT INTO users (email, password, name, status, created_at) 
       VALUES ($1, $2, $3, 'offline', NOW()) RETURNING id, email, name`,
      [email, hashedPassword, name],
    );

    res.json({ success: true, user: result.rows[0] });
  } catch (error) {
    console.error("Registration error:", error);
    res.status(400).json({ success: false, error: "Email already exists" });
  }
});

app.post("/api/login", async (req, res) => {
  const { email, password } = req.body;

  try {
    const result = await pool.query("SELECT * FROM users WHERE email = $1", [
      email,
    ]);
    if (result.rows.length === 0) {
      return res
        .status(401)
        .json({ success: false, error: "Invalid credentials" });
    }

    const user = result.rows[0];
    const validPassword = await bcrypt.compare(password, user.password);

    if (!validPassword) {
      return res
        .status(401)
        .json({ success: false, error: "Invalid credentials" });
    }

    req.session.userId = user.id;
    res.json({
      success: true,
      user: { id: user.id, email: user.email, name: user.name },
    });
  } catch (error) {
    console.error("Login error:", error);
    res.status(500).json({ success: false, error: "Server error" });
  }
});

app.get("/api/messages/:conversationId", async (req, res) => {
  const { conversationId } = req.params;
  const { limit = 50 } = req.query;

  try {
    const result = await pool.query(
      `SELECT m.*, u.name as sender_name 
       FROM messages m
       JOIN users u ON u.id = m.sender_id
       WHERE m.conversation_id = $1 AND m.is_deleted = FALSE
       ORDER BY m.created_at ASC
       LIMIT $2`,
      [conversationId, limit],
    );

    res.json(result.rows);
  } catch (error) {
    console.error("Error getting messages:", error);
    res.status(500).json({ error: "Server error" });
  }
});

app.get("/api/users/search", async (req, res) => {
  const { q = "" } = req.query;

  try {
    const result = await pool.query(
      `SELECT id, name, email, status 
       FROM users 
       WHERE name ILIKE $1 OR email ILIKE $1 
       LIMIT 20`,
      [`%${q}%`],
    );
    res.json(result.rows);
  } catch (error) {
    console.error("Error searching users:", error);
    res.status(500).json({ error: "Server error" });
  }
});

// Start server
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`🚀 Server running on http://localhost:${PORT}`);
  console.log(`📝 Note: Please set up database first with database/schema.sql`);
});

// Initialize AI bot integration
try {
  const initBot = require("./bot");
  initBot(io, pool);
} catch (e) {
  console.warn("AI bot module not loaded:", e.message);
}
