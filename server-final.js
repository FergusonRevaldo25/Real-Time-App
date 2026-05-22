const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = socketIo(server);

// Serve static files
app.use(express.static('public'));

// Intelligent AI responses
function getAIResponse(message) {
    const msg = message.toLowerCase();
    
    // Greetings
    if (msg.match(/hello|hi|hey|greetings/)) {
        return "Hello! 👋 How can I help you today?";
    }
    
    // How are you
    if (msg.includes('how are you')) {
        return "I'm doing great, thanks for asking! How about you? 😊";
    }
    
    // Name
    if (msg.includes('your name')) {
        return "I'm your AI Assistant Bot! 🤖 You can call me AI Bot.";
    }
    
    // Jokes
    if (msg.includes('joke')) {
        const jokes = [
            "Why do programmers prefer dark mode? Because light attracts bugs! 😄",
            "What do you call a fake noodle? An impasta! 🍝",
            "Why did the scarecrow win an award? He was outstanding in his field! 🌾",
            "What do you call a bear with no teeth? A gummy bear! 🐻"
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
        return "I can help with:\n• Greetings\n• Jokes\n• Math calculations\n• Time & Date\n• General chat!\nJust ask me anything! 💬";
    }
    
    // Weather
    if (msg.includes('weather')) {
        return "I wish I could check weather! But I need location access. Try asking something else! ☀️";
    }
    
    // Love/Thanks
    if (msg.includes('thank')) {
        return "You're very welcome! Happy to help! 🙏";
    }
    
    if (msg.includes('love') || msg.includes('like')) {
        return "Aww, thank you! I like helping you too! ❤️";
    }
    
    // Bye
    if (msg.includes('bye') || msg.includes('goodbye')) {
        return "Goodbye! Come back anytime! 👋";
    }
    
    // Coding questions
    if (msg.includes('code') || msg.includes('programming') || msg.includes('javascript') || msg.includes('python')) {
        return "Great question about coding! I can help with programming concepts. What specific language or topic are you interested in? 💻";
    }
    
    // Science
    if (msg.includes('science') || msg.includes('physics') || msg.includes('chemistry')) {
        return "Science is fascinating! What would you like to know about? 🔬";
    }
    
    // Default thoughtful response
    const defaultResponses = [
        `That's interesting! Tell me more about "${message.substring(0, 50)}". 🤔`,
        "I see! How can I help you further with that?",
        "Great question! Is there anything specific you'd like to know?",
        "Thanks for sharing! What else would you like to discuss?",
        "I'm here to help! Feel free to ask me anything else."
    ];
    
    return defaultResponses[Math.floor(Math.random() * defaultResponses.length)];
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
                last_message: 'Ask me anything! I\'m here to help!'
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
        
        // Send user message to everyone in room
        io.to(`room:${conversationId}`).emit('receive-message', {
            id: Date.now(),
            conversation_id: conversationId,
            sender_id: socket.userId,
            message: message,
            sender_name: senderName,
            created_at: new Date().toISOString()
        });
        
        // Generate and send AI response if talking to bot
        if (conversationId === 999 && socket.userId !== 999) {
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
            }, 500);
        }
    });
    
    socket.on('disconnect', () => {
        console.log('❌ Client disconnected:', socket.id);
    });
});

// API endpoints
app.post('/api/login', (req, res) => {
    res.json({ 
        success: true, 
        user: { id: 1, name: 'User', email: req.body.email || 'user@example.com' } 
    });
});

app.post('/api/register', (req, res) => {
    res.json({ success: true, user: { id: 1, name: req.body.name, email: req.body.email } });
});

app.get('/api/messages/:conversationId', (req, res) => {
    if (req.params.conversationId == 999) {
        res.json([
            {
                id: 1,
                sender_id: 999,
                sender_name: 'AI Assistant 🤖',
                message: '👋 Hello! I am your AI Assistant. Ask me anything - I can tell jokes, do math, answer questions, and more! What would you like to talk about?',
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

// Start server
const PORT = 3000;
server.listen(PORT, () => {
    console.log('');
    console.log('╔════════════════════════════════════════╗');
    console.log('║     🤖 AI CHAT BOT IS RUNNING!        ║');
    console.log('╠════════════════════════════════════════╣');
    console.log(`║  📱 Open: http://localhost:${PORT}     ║`);
    console.log('║  📝 Login with ANY email/password     ║');
    console.log('║  💬 Ask me ANYTHING!                  ║');
    console.log('╚════════════════════════════════════════╝');
    console.log('');
});
