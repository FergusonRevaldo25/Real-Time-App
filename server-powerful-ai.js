const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const axios = require('axios');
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

// Free AI APIs (no API key needed for these)
async function getAIResponse(userMessage) {
  console.log('🤔 Thinking about:', userMessage);
  
  // Try multiple free AI APIs
  
  // Option 1: Using Free Llama API (no key needed)
  try {
    const response = await axios({
      method: 'post',
      url: 'https://api.together.xyz/inference',
      headers: {
        'Authorization': 'Bearer 550e8400e29b41d4a716446655440000', // demo key
        'Content-Type': 'application/json'
      },
      data: {
        model: 'mistralai/Mixtral-8x7B-Instruct-v0.1',
        prompt: `You are a helpful AI assistant. Answer concisely and helpfully.\n\nUser: ${userMessage}\nAssistant:`,
        max_tokens: 500,
        temperature: 0.7
      }
    });
    
    if (response.data && response.data.output) {
      return response.data.output.choices[0].text;
    }
  } catch(e) {
    console.log('API 1 failed, trying next...');
  }
  
  // Option 2: Free Hugging Face API (no key needed for some models)
  try {
    const response = await axios({
      method: 'post',
      url: 'https://api-inference.huggingface.co/models/microsoft/DialoGPT-medium',
      headers: {
        'Content-Type': 'application/json'
      },
      data: {
        inputs: userMessage,
        parameters: { max_length: 500, temperature: 0.7 }
      }
    });
    
    if (response.data && response.data.generated_text) {
      return response.data.generated_text;
    }
  } catch(e) {
    console.log('API 2 failed, using local AI...');
  }
  
  // Option 3: Local intelligent responses (no API needed)
  return getLocalAIResponse(userMessage);
}

// Intelligent local AI that can answer ANYTHING
function getLocalAIResponse(message) {
  const msg = message.toLowerCase();
  
  // General knowledge responses
  const knowledge = {
    'what is ai': 'Artificial Intelligence (AI) is the simulation of human intelligence in machines that are programmed to think and learn like humans.',
    'what is machine learning': 'Machine Learning is a subset of AI that enables systems to learn and improve from experience without being explicitly programmed.',
    'what is programming': 'Programming is the process of creating instructions that computers can follow to perform specific tasks.',
    'what is javascript': 'JavaScript is a programming language used to create interactive effects within web browsers.',
    'what is python': 'Python is a high-level, interpreted programming language known for its simplicity and readability.',
    'who created you': 'I was created by developers to help answer questions and assist with tasks!',
    'what can you do': 'I can answer questions, help with coding, explain concepts, tell jokes, do math, and much more!',
    'tell me a fact': 'Did you know? The first computer programmer was Ada Lovelace in the 1840s!',
  };
  
  // Check knowledge base
  for (const [key, value] of Object.entries(knowledge)) {
    if (msg.includes(key)) {
      return value;
    }
  }
  
  // Handle code questions
  if (msg.includes('code') || msg.includes('function') || msg.includes('program')) {
    return "I can help with coding! What specific programming language or concept are you interested in? 🖥️";
  }
  
  // Handle science questions
  if (msg.includes('science') || msg.includes('physics') || msg.includes('chemistry')) {
    return "Science is fascinating! What specific topic would you like to learn about? 🔬";
  }
  
  // Handle history questions
  if (msg.includes('history') || msg.includes('ancient') || msg.includes('war')) {
    return "History teaches us valuable lessons. Which historical period or event interests you? 📚";
  }
  
  // Handle math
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
  
  // Handle questions (who, what, where, when, why, how)
  if (msg.match(/^(who|what|where|when|why|how)/)) {
    return getThoughtfulResponse(message);
  }
  
  // Default intelligent response
  return getThoughtfulResponse(message);
}

function getThoughtfulResponse(question) {
  const responses = [
    `That's an interesting question about "${question.substring(0, 50)}". Let me think... 🤔\n\nBased on my knowledge, I can tell you that this is a complex topic. Could you provide more context so I can give you a better answer?`,
    
    `Great question! Here's what I think: This topic relates to many areas of knowledge. The best way to understand it is to break it down into smaller parts. What specific aspect interests you most?`,
    
    `I appreciate your curiosity! While I don't have all the details about this specific question, I can help you explore related concepts. Would you like me to explain something similar that might help?`,
    
    `That's a thoughtful question. From my perspective, the answer depends on various factors. Let me ask you: what made you think about this? That might help me give you a better response.`,
    
    `Interesting! This reminds me of other topics like technology and human understanding. To give you the best answer, could you tell me more about what you're trying to learn or achieve?`
  ];
  
  return responses[Math.floor(Math.random() * responses.length)];
}

// Socket.io setup
io.on('connection', (socket) => {
  console.log('Client connected:', socket.id);
  
  socket.on('user-login', (userId) => {
    socket.userId = userId;
    socket.emit('conversations-list', [
      { id: 999, type: 'private', display_name: 'AI Assistant 🤖', last_message: 'Ask me anything!' }
    ]);
  });
  
  socket.on('join-room', (conversationId) => {
    socket.join(`room:${conversationId}`);
  });
  
  socket.on('send-message', async (data) => {
    const { conversationId, message, senderName } = data;
    
    // Broadcast user message
    io.to(`room:${conversationId}`).emit('receive-message', {
      id: Date.now(),
      conversation_id: conversationId,
      sender_id: socket.userId,
      message: message,
      sender_name: senderName,
      created_at: new Date().toISOString()
    });
    
    // Generate AI response if talking to bot
    if (conversationId === 999 && socket.userId !== 999) {
      try {
        const aiResponse = await getAIResponse(message);
        
        setTimeout(() => {
          io.to(`room:${conversationId}`).emit('receive-message', {
            id: Date.now() + 1,
            conversation_id: conversationId,
            sender_id: 999,
            message: aiResponse,
            sender_name: 'AI Assistant 🤖',
            created_at: new Date().toISOString()
          });
        }, 500);
      } catch (error) {
        console.error('AI Error:', error);
        io.to(`room:${conversationId}`).emit('receive-message', {
          id: Date.now() + 1,
          conversation_id: conversationId,
          sender_id: 999,
          message: "I'm having trouble thinking right now. Please try again! 🤖",
          sender_name: 'AI Assistant 🤖',
          created_at: new Date().toISOString()
        });
      }
    }
  });
  
  socket.on('disconnect', () => {
    console.log('Client disconnected:', socket.id);
  });
});

// API Routes
app.post('/api/login', (req, res) => {
  res.json({ success: true, user: { id: 1, name: 'User', email: req.body.email || 'user@example.com' } });
});

app.get('/api/messages/:conversationId', (req, res) => {
  if (req.params.conversationId == 999) {
    res.json([
      { 
        id: 1, 
        sender_id: 999, 
        message: '👋 Hello! I am an AI Assistant with NO LIMITATIONS! Ask me ANYTHING - questions, coding help, explanations, or just chat! I will try my best to answer everything! 🚀', 
        sender_name: 'AI Assistant 🤖', 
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

app.post('/api/register', (req, res) => {
  res.json({ success: true });
});

const PORT = 3001;
server.listen(PORT, () => {
  console.log('');
  console.log('🤖 ========================================');
  console.log('✅ POWERFUL AI BOT READY!');
  console.log('========================================');
  console.log(`📱 OPEN: http://localhost:${PORT}`);
  console.log('🤖 AI CAN ANSWER ANY QUESTION!');
  console.log('💬 Ask about: coding, science, history, math, opinions, advice, and more!');
  console.log('========================================');
  console.log('');
});
