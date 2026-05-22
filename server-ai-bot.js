const express = require("express");
const http = require("http");
const socketIo = require("socket.io");
const sqlite3 = require("sqlite3").verbose();
const cors = require("cors");
const { OpenAI } = require("openai");

const app = express();
const server = http.createServer(app);
const io = socketIo(server, {
  cors: {
    origin: "http://localhost:3000",
    methods: ["GET", "POST"],
  },
});

app.use(cors());
app.use(express.json());
app.use(express.static("public"));

// Initialize database
const db = new sqlite3.Database("./chat.db");

// Optional OpenAI client (set OPENAI_API_KEY in environment to enable)
const openaiClient = process.env.OPENAI_API_KEY
  ? new OpenAI({ apiKey: process.env.OPENAI_API_KEY })
  : null;

// Create bot user if not exists
const botUser = {
  id: 999,
  name: "AI Assistant 🤖",
  email: "bot@aiassistant.com",
};

db.serialize(() => {
  // Create bot user
  db.run(
    `INSERT OR IGNORE INTO users (id, email, password, name, status) 
          VALUES (?, ?, ?, ?, ?)`,
    [999, "bot@aiassistant.com", "botpassword", "AI Assistant 🤖", "online"],
  );

  // Create bot conversation for each real user
  db.all(`SELECT id FROM users WHERE id != 999`, (err, users) => {
    if (err || !users) return;
    users.forEach((user) => {
      db.get(
        `SELECT c.id FROM conversations c
              JOIN conversation_participants cp ON cp.conversation_id = c.id
              WHERE c.type = 'private' AND cp.user_id = ? AND 
              EXISTS (SELECT 1 FROM conversation_participants WHERE conversation_id = c.id AND user_id = 999)`,
        [user.id],
        (err, existing) => {
          if (!existing) {
            db.run(
              `INSERT INTO conversations (type, name) VALUES ('private', 'AI Chat')`,
              function (err) {
                const convId = this.lastID;
                db.run(
                  `INSERT INTO conversation_participants (conversation_id, user_id) VALUES (?, ?)`,
                  [convId, user.id],
                );
                db.run(
                  `INSERT INTO conversation_participants (conversation_id, user_id) VALUES (?, ?)`,
                  [convId, 999],
                );

                // Add welcome message
                db.run(
                  `INSERT INTO messages (conversation_id, sender_id, message) VALUES (?, ?, ?)`,
                  [
                    convId,
                    999,
                    "👋 Hello! I'm your AI Assistant. How can I help you today?",
                  ],
                );
              },
            );
          }
        },
      );
    });
  });
});

// AI response helper — if OpenAI key provided, call OpenAI, otherwise use pattern matching
async function getAIResponse(message) {
  const msg = (message || "").toString();

  // If OpenAI is configured, use it
  if (openaiClient) {
    try {
      const completion = await openaiClient.chat.completions.create({
        model: "gpt-3.5-turbo",
        messages: [{ role: "user", content: msg }],
        max_tokens: 500,
      });
      const content = completion?.choices?.[0]?.message?.content;
      if (content) return content;
    } catch (e) {
      console.error("OpenAI request failed:", e);
      // fall through to pattern fallback
    }
  }

  const lower = msg.toLowerCase();

  // Pattern matching responses (fallback)
  const responses = {
    "hello|hi|hey": "Hello! How can I assist you today? 😊",
    "how are you": "I'm doing great! Thanks for asking. How can I help you?",
    "what is your name": "I'm your AI Assistant Bot! 🤖",
    help: "I can help you with:\n- General questions\n- Basic calculations\n- Jokes\n- Weather info\n- And more!",
    joke: "Why do programmers prefer dark mode? Because light attracts bugs! 😄",
    weather: "I wish I could check weather, but I need location access! ☀️",
    "thank|thanks": "You're welcome! Happy to help! 🙏",
    "bye|goodbye": "Goodbye! Come back anytime! 👋",
    "love|like": "I'm glad you like me! ❤️",
    "calculate|math|compute":
      'I can help with basic math! Try: "2 + 2" or "10 * 5"',
    time: `Current time: ${new Date().toLocaleTimeString()} ⏰`,
    date: `Today is: ${new Date().toDateString()} 📅`,
  };

  for (const [pattern, response] of Object.entries(responses)) {
    if (new RegExp(pattern, "i").test(lower)) {
      return response;
    }
  }

  // Handle math calculations
  if (
    lower.includes("+") ||
    lower.includes("-") ||
    lower.includes("*") ||
    lower.includes("/")
  ) {
    try {
      const match = lower.match(/(\d+)\s*([+\-*/])\s*(\d+)/);
      if (match) {
        const num1 = parseFloat(match[1]);
        const op = match[2];
        const num2 = parseFloat(match[3]);
        let result;
        switch (op) {
          case "+":
            result = num1 + num2;
            break;
          case "-":
            result = num1 - num2;
            break;
          case "*":
            result = num1 * num2;
            break;
          case "/":
            result = num1 / num2;
            break;
        }
        return `📊 ${num1} ${op} ${num2} = ${result}`;
      }
    } catch (e) {
      // ignore
    }
  }

  const defaultResponses = [
    "Interesting! Tell me more about that. 🤔",
    "I see! How can I assist you further?",
    "That's cool! Is there anything specific you'd like to know?",
    "Thanks for sharing! What else can I help with?",
    "I'm here to help! Ask me anything. 💬",
  ];
  return defaultResponses[Math.floor(Math.random() * defaultResponses.length)];
}

// Store user sessions for context
const userSessions = new Map();

// Socket.io with AI bot
io.on("connection", (socket) => {
  console.log("Client connected:", socket.id);

  socket.on("user-login", (userId) => {
    socket.userId = userId;
    socket.join(`user:${userId}`);

    // Initialize session
    if (!userSessions.has(userId)) {
      userSessions.set(userId, []);
    }

    // Load conversations including bot
    db.all(
      `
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
      ORDER BY c.created_at DESC
    `,
      [userId, userId],
      (err, conversations) => {
        socket.emit("conversations-list", conversations || []);
      },
    );
  });

  socket.on("join-room", (conversationId) => {
    socket.join(`room:${conversationId}`);
  });

  socket.on("send-message", (data) => {
    const { conversationId, message, senderName } = data;

    // Save user message
    db.run(
      `INSERT INTO messages (conversation_id, sender_id, message, created_at) 
       VALUES (?, ?, ?, CURRENT_TIMESTAMP)`,
      [conversationId, socket.userId, message],
      function (err) {
        if (!err) {
          // Broadcast user message
          io.to(`room:${conversationId}`).emit("receive-message", {
            id: this.lastID,
            conversation_id: conversationId,
            sender_id: socket.userId,
            message: message,
            sender_name: senderName,
            created_at: new Date().toISOString(),
          });

          // Check if this conversation is with the bot
          db.get(
            `SELECT user_id FROM conversation_participants 
                  WHERE conversation_id = ? AND user_id = 999`,
            [conversationId],
            (err, hasBot) => {
              if (hasBot && socket.userId !== 999) {
                // Get AI response (supports async OpenAI calls)
                setTimeout(() => {
                  Promise.resolve(getAIResponse(message))
                    .then((aiResponse) => {
                      // Save bot response
                      db.run(
                        `INSERT INTO messages (conversation_id, sender_id, message, created_at) 
                   VALUES (?, ?, ?, CURRENT_TIMESTAMP)`,
                        [conversationId, 999, aiResponse],
                        function (err) {
                          if (!err) {
                            io.to(`room:${conversationId}`).emit(
                              "receive-message",
                              {
                                id: this.lastID,
                                conversation_id: conversationId,
                                sender_id: 999,
                                message: aiResponse,
                                sender_name: "AI Assistant 🤖",
                                created_at: new Date().toISOString(),
                              },
                            );
                          }
                        },
                      );
                    })
                    .catch((e) => console.error("AI response error:", e));
                }, 500); // Simulate thinking delay
              }
            },
          );
        }
      },
    );
  });

  socket.on("disconnect", () => {
    console.log("Client disconnected:", socket.id);
  });
});

// API Routes
app.post("/api/login", (req, res) => {
  const { email, password } = req.body;

  // Check if it's bot login
  if (email === "bot@aiassistant.com") {
    return res.json({ success: true, user: botUser });
  }

  db.get("SELECT * FROM users WHERE email = ?", [email], (err, user) => {
    if (!user) {
      return res
        .status(401)
        .json({ success: false, error: "Invalid credentials" });
    }
    res.json({
      success: true,
      user: { id: user.id, email: user.email, name: user.name },
    });
  });
});

app.post("/api/register", (req, res) => {
  const { email, password, name } = req.body;

  db.run(
    "INSERT INTO users (email, password, name) VALUES (?, ?, ?)",
    [email, password, name],
    function (err) {
      if (err) {
        res.status(400).json({ success: false, error: "Email exists" });
      } else {
        res.json({ success: true, user: { id: this.lastID, email, name } });
      }
    },
  );
});

app.get("/api/messages/:conversationId", (req, res) => {
  const { conversationId } = req.params;

  db.all(
    `SELECT m.*, u.name as sender_name 
     FROM messages m
     JOIN users u ON u.id = m.sender_id
     WHERE m.conversation_id = ?
     ORDER BY m.created_at ASC`,
    [conversationId],
    (err, messages) => {
      res.json(messages || []);
    },
  );
});

app.get("/api/users/search", (req, res) => {
  const { q = "" } = req.query;

  db.all(
    `SELECT id, name, email, status 
     FROM users 
     WHERE (name LIKE ? OR email LIKE ?) AND id != 999
     LIMIT 20`,
    [`%${q}%`, `%${q}%`],
    (err, users) => {
      res.json(users || []);
    },
  );
});

const PORT = 3000;
server.listen(PORT, () => {
  console.log("");
  console.log("🤖 ========================================");
  console.log("✅ AI Chat Bot Server Running!");
  console.log("========================================");
  console.log(`📱 Open: http://localhost:${PORT}`);
  console.log("📝 Login with:");
  console.log("   Email: demo@example.com");
  console.log("   Password: password123");
  console.log("");
  console.log("🤖 You now have an AI Bot in your contacts!");
  console.log('💬 Chat with "AI Assistant 🤖" for automatic responses');
  console.log("========================================");
  console.log("");
});
