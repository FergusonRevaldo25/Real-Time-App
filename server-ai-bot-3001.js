const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const sqlite3 = require('sqlite3').verbose();
const cors = require('cors');

const app = express();
const server = http.createServer(app);
const io = socketIo(server, {
  cors: {
    origin: "http://localhost:3001",
    methods: ["GET", "POST"]
  }
});

app.use(cors());
app.use(express.json());
app.use(express.static('public'));

const db = new sqlite3.Database('./chat.db');

const botUser = {
  id: 999,
  name: 'AI Assistant 🤖',
  email: 'bot@aiassistant.com'
};

db.serialize(() => {
  db.run(`INSERT OR IGNORE INTO users (id, email, password, name, status) 
          VALUES (999, 'bot@aiassistant.com', 'bot', 'AI Assistant 🤖', 'online')`);
  
  db.run(`INSERT OR IGNORE INTO conversations (id, type, name) VALUES (999, 'private', 'AI Assistant')`);
  db.run(`INSERT OR IGNORE INTO conversation_participants (conversation_id, user_id) VALUES (999, 999)`);
  db.run(`INSERT OR IGNORE INTO conversation_participants (conversation_id, user_id) VALUES (999, 1)`);
  db.run(`INSERT OR IGNORE INTO messages (conversation_id, sender_id, message) VALUES (999, 999, '👋 Hello! I am your AI Assistant. Ask me anything!')`);
});

function getAIResponse(message) {
  const msg = message.toLowerCase();
  
  if (msg.match(/hello|hi|hey/)) return 'Hello! How can I assist you today? 😊';
  if (msg.includes('how are you')) return 'I\'m doing great! Thanks for asking!';
  if (msg.includes('your name')) return 'I\'m your AI Assistant Bot! 🤖';
  if (msg.includes('help')) return 'I can help with: greetings, jokes, math, time, and general chat!';
  if (msg.includes('joke')) return 'Why do programmers prefer dark mode? Because light attracts bugs! 😄';
  if (msg.includes('thank')) return 'You\'re welcome! Happy to help! 🙏';
  if (msg.includes('bye')) return 'Goodbye! Come back anytime! 👋';
  if (msg.includes('time')) return `Current time: ${new Date().toLocaleTimeString()} ⏰`;
  if (msg.includes('date')) return `Today is: ${new Date().toDateString()} 📅`;
  
  const mathMatch = msg.match(/(\d+)\s*([+\-*\/])\s*(\d+)/);
  if (mathMatch) {
    const n1 = parseFloat(mathMatch[1]);
    const op = mathMatch[2];
    const n2 = parseFloat(mathMatch[3]);
    let result;
    if (op === '+') result = n1 + n2;
    else if (op === '-') result = n1 - n2;
    else if (op === '*') result = n1 * n2;
    else if (op === '/') result = n1 / n2;
    return `📊 ${n1} ${op} ${n2} = ${result}`;
  }
  
  const defaults = [
    "Interesting! Tell me more! 🤔",
    "How can I help you further?",
    "That's cool! Ask me anything else!",
    "I'm here to help! 💬"
  ];
  return defaults[Math.floor(Math.random() * defaults.length)];
}

io.on('connection', (socket) => {
  console.log('Client connected:', socket.id);
  
  socket.on('user-login', (userId) => {
    socket.userId = userId;
    socket.emit('conversations-list', [
      { id: 999, type: 'private', display_name: 'AI Assistant 🤖', last_message: 'Click to chat with AI!' }
    ]);
  });
  
  socket.on('join-room', (conversationId) => {
    socket.join(`room:${conversationId}`);
  });
  
  socket.on('send-message', (data) => {
    const { conversationId, message, senderName } = data;
    
    socket.to(`room:${conversationId}`).emit('receive-message', {
      id: Date.now(),
      conversation_id: conversationId,
      sender_id: socket.userId,
      message: message,
      sender_name: senderName,
      created_at: new Date().toISOString()
    });
    
    if (conversationId === 999 && socket.userId !== 999) {
      setTimeout(() => {
        const aiResponse = getAIResponse(message);
        io.to(`room:${conversationId}`).emit('receive-message', {
          id: Date.now() + 1,
          conversation_id: conversationId,
          sender_id: 999,
          message: aiResponse,
          sender_name: 'AI Assistant 🤖',
          created_at: new Date().toISOString()
        });
      }, 500);
    }
  });
});

app.post('/api/login', (req, res) => {
  res.json({ success: true, user: { id: 1, name: 'Demo User', email: 'demo@example.com' } });
});

app.get('/api/messages/:conversationId', (req, res) => {
  if (req.params.conversationId == 999) {
    res.json([
      { id: 1, sender_id: 999, message: '👋 Hello! I am your AI Assistant. Ask me anything!', sender_name: 'AI Assistant 🤖', created_at: new Date().toISOString() }
    ]);
  } else {
    res.json([]);
  }
});

app.get('/api/users/search', (req, res) => {
  res.json([]);
});

app.post('/api/register', (req, res) => {
  res.json({ success: true });
});

const PORT = 3001;
server.listen(PORT, () => {
  console.log('');
  console.log('🤖 ========================================');
  console.log('✅ AI BOT READY on port 3001!');
  console.log('========================================');
  console.log(`📱 OPEN THIS URL: http://localhost:${PORT}`);
  console.log('📝 Login with ANY email/password');
  console.log('🤖 Click on "AI Assistant 🤖" to chat');
  console.log('========================================');
  console.log('');
});
