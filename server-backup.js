const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = socketIo(server);

// Serve static files from public directory
app.use(express.static(path.join(__dirname, 'public')));

// Serve index.html for root route
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// API routes
app.post('/api/login', express.json(), (req, res) => {
    res.json({ 
        success: true, 
        user: { id: 1, name: 'User', email: req.body.email || 'user@example.com' } 
    });
});

app.post('/api/register', express.json(), (req, res) => {
    res.json({ success: true, user: { id: 1, name: req.body.name, email: req.body.email } });
});

app.get('/api/messages/:conversationId', (req, res) => {
    if (req.params.conversationId == '999') {
        res.json([
            {
                id: 1,
                sender_id: 999,
                sender_name: 'AI Assistant 🤖',
                message: '👋 Hello! I am your AI Assistant. Ask me anything! I can tell jokes, do math, answer questions, and more!',
                created_at: new Date().toISOString()
            }
        ]);
    } else {
        res.json([]);
    }
});

app.get('/api/users/search', (req, res) => {
    res.json([]);
});

// AI Response function
function getAIResponse(message) {
    const msg = message.toLowerCase();
    
    // Greetings
    if (msg.match(/hello|hi|hey/)) {
        return "Hello! 👋 How can I help you today?";
    }
    
    // How are you
    if (msg.includes('how are you')) {
        return "I'm doing great! Thanks for asking! 😊";
    }
    
    // Name
    if (msg.includes('your name')) {
        return "I'm your AI Assistant Bot! 🤖";
    }
    
    // Jokes
    if (msg.includes('joke')) {
        const jokes = [
            "Why do programmers prefer dark mode? Because light attracts bugs! 😄",
            "What do you call a fake noodle? An impasta! 🍝",
            "Why did the scarecrow win an award? He was outstanding in his field! 🌾"
        ];
        return jokes[Math.floor(Math.random() * jokes.length)];
    }
    
    // Time
    if (msg.includes('time')) {
        return `Current time is ${new Date().toLocaleTimeString()} ⏰`;
    }
    
    // Date
    if (msg.includes('date')) {
        return `Today is ${new Date().toDateString()} 📅`;
    }
    
    // Math
    const mathMatch = msg.match(/(\d+)\s*([+\-*/])\s*(\d+)/);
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
    
    // Help
    if (msg.includes('help')) {
        return "I can help with: Greetings, Jokes, Math, Time, Date, and General Chat! Just ask! 💬";
    }
    
    // Thanks
    if (msg.includes('thank')) {
        return "You're welcome! Happy to help! 🙏";
    }
    
    // Bye
    if (msg.includes('bye')) {
        return "Goodbye! Come back anytime! 👋";
    }
    
    // Default response
    return "That's interesting! Tell me more. 🤔";
}

// Socket.io connection
io.on('connection', (socket) => {
    console.log('✅ Client connected:', socket.id);
    
    socket.on('user-login', (userId) => {
        socket.userId = userId;
        console.log('User logged in:', userId);
        
        // Send conversation with AI bot
        socket.emit('conversations-list', [
            {
                id: 999,
                type: 'private',
                display_name: 'AI Assistant 🤖',
                last_message: 'Click here to chat with AI!'
            }
        ]);
    });
    
    socket.on('join-room', (roomId) => {
        socket.join(`room:${roomId}`);
        console.log(`User joined room: ${roomId}`);
    });
    
    socket.on('send-message', (data) => {
        const { conversationId, message, senderName } = data;
        console.log(`📨 Message from ${senderName}: ${message}`);
        
        // Send user message to room
        io.to(`room:${conversationId}`).emit('receive-message', {
            id: Date.now(),
            conversation_id: conversationId,
            sender_id: socket.userId,
            message: message,
            sender_name: senderName,
            created_at: new Date().toISOString()
        });
        
        // Send AI response if talking to bot
        if (conversationId === 999) {
            setTimeout(() => {
                const aiResponse = getAIResponse(message);
                console.log(`🤖 AI Response: ${aiResponse}`);
                
                io.to(`room:${conversationId}`).emit('receive-message', {
                    id: Date.now() + 1,
                    conversation_id: conversationId,
                    sender_id: 999,
                    message: aiResponse,
                    sender_name: 'AI Assistant 🤖',
                    created_at: new Date().toISOString()
                });
            }, 600);
        }
    });
    
    socket.on('disconnect', () => {
        console.log('❌ Client disconnected:', socket.id);
    });
});

// Start server
const PORT = 3000;
server.listen(PORT, () => {
    console.log('\n========================================');
    console.log('🤖 AI CHAT BOT IS RUNNING!');
    console.log('========================================');
    console.log(`📱 Open: http://localhost:${PORT}`);
    console.log('📝 Login with ANY email/password');
    console.log('💬 Click on "AI Assistant 🤖" and start chatting!');
    console.log('========================================\n');
});
