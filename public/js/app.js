let socket;
let currentUser = null;
let currentConversation = null;
let typingTimeout;

// DOM Elements
const loginScreen = document.getElementById('login-screen');
const registerScreen = document.getElementById('register-screen');
const chatScreen = document.getElementById('chat-screen');
const conversationsList = document.getElementById('conversations-list');
const messagesContainer = document.getElementById('messages');
const chatName = document.getElementById('chat-name');
const messageInput = document.getElementById('message-input');
const sendButton = document.getElementById('send-message-btn');
const logoutBtn = document.getElementById('logout-btn');
const typingIndicator = document.getElementById('typing-indicator');

console.log('App.js loaded');

// Event Listeners
document.addEventListener('DOMContentLoaded', () => {
    console.log('DOM loaded');
    const loginForm = document.getElementById('login-form');
    const registerForm = document.getElementById('register-form');
    const showRegister = document.getElementById('show-register');
    const showLogin = document.getElementById('show-login');
    
    if (loginForm) loginForm.addEventListener('submit', handleLogin);
    if (registerForm) registerForm.addEventListener('submit', handleRegister);
    if (showRegister) showRegister.addEventListener('click', showRegisterScreen);
    if (showLogin) showLogin.addEventListener('click', showLoginScreen);
    if (logoutBtn) logoutBtn.addEventListener('click', handleLogout);
});

// Authentication Functions
async function handleLogin(e) {
    e.preventDefault();
    const email = document.getElementById('login-email').value;
    const password = document.getElementById('login-password').value;
    
    console.log('Logging in with:', email);
    
    try {
        const response = await fetch('/api/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, password })
        });
        
        const data = await response.json();
        console.log('Login response:', data);
        
        if (data.success) {
            currentUser = data.user;
            console.log('Current user:', currentUser);
            initializeChat();
            showChatScreen();
        } else {
            alert('Login failed: ' + (data.error || 'Invalid credentials'));
        }
    } catch (error) {
        console.error('Login error:', error);
        alert('Login failed. Make sure server is running on port 3001');
    }
}

async function handleRegister(e) {
    e.preventDefault();
    const name = document.getElementById('register-name').value;
    const email = document.getElementById('register-email').value;
    const password = document.getElementById('register-password').value;
    
    if (name.length < 2) {
        alert('Name must be at least 2 characters');
        return;
    }
    
    if (password.length < 6) {
        alert('Password must be at least 6 characters');
        return;
    }
    
    try {
        const response = await fetch('/api/register', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name, email, password })
        });
        
        const data = await response.json();
        
        if (data.success) {
            alert('Registration successful! Please login.');
            showLoginScreen();
            document.getElementById('register-form').reset();
        } else {
            alert('Registration failed: ' + (data.error || 'Unknown error'));
        }
    } catch (error) {
        console.error('Register error:', error);
        alert('Registration failed');
    }
}

// Chat Functions
function initializeChat() {
    console.log('Initializing chat...');
    socket = io();
    
    socket.on('connect', () => {
        console.log('Socket connected, id:', socket.id);
        socket.emit('user-login', currentUser.id);
    });
    
    socket.on('conversations-list', (conversations) => {
        console.log('Received conversations:', conversations);
        renderConversations(conversations);
    });
    
    socket.on('receive-message', (message) => {
        console.log('Received message:', message);
        handleNewMessage(message);
    });
    
    socket.on('user-typing', (data) => {
        console.log('User typing:', data);
        handleTypingIndicator(data);
    });
    
    socket.on('user-stop-typing', () => {
        hideTypingIndicator();
    });
    
    socket.on('user-online', (userId) => {
        console.log('User online:', userId);
        updateUserStatus(userId);
    });
    
    socket.on('user-offline', (userId) => {
        console.log('User offline:', userId);
        updateUserStatus(userId);
    });
    
    if (sendButton) {
        sendButton.addEventListener('click', sendMessage);
        console.log('Send button listener added');
    }
    
    if (messageInput) {
        messageInput.addEventListener('keypress', handleTyping);
        messageInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                sendMessage();
            }
        });
        console.log('Message input listeners added');
    }
}

function renderConversations(conversations) {
    if (!conversationsList) return;
    
    if (!conversations || conversations.length === 0) {
        conversationsList.innerHTML = '<div style="text-align: center; padding: 20px; color: #666;">No conversations yet</div>';
        return;
    }
    
    conversationsList.innerHTML = '';
    
    conversations.forEach(conv => {
        const convElement = document.createElement('div');
        convElement.className = 'conversation-item';
        convElement.dataset.id = conv.id;
        
        const isBot = conv.display_name && (conv.display_name.includes('AI') || conv.display_name.includes('Assistant'));
        
        convElement.innerHTML = `
            <div class="conversation-avatar" style="${isBot ? 'background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);' : 'background: linear-gradient(135deg, #0084ff 0%, #00a6ff 100%);'}">
                <i class="fas ${isBot ? 'fa-robot' : (conv.type === 'group' ? 'fa-users' : 'fa-user')}"></i>
            </div>
            <div class="conversation-info">
                <div class="conversation-name">${escapeHtml(conv.display_name || 'Unknown')} ${isBot ? '🤖' : ''}</div>
                <div class="conversation-preview">${escapeHtml(conv.last_message || 'No messages yet')}</div>
            </div>
        `;
        
        convElement.addEventListener('click', () => loadConversation(conv.id, conv.display_name));
        conversationsList.appendChild(convElement);
    });
}

async function loadConversation(conversationId, displayName) {
    if (!conversationId) return;
    
    console.log('Loading conversation:', conversationId, displayName);
    currentConversation = { id: conversationId };
    chatName.textContent = displayName || 'Chat';
    
    socket.emit('join-room', conversationId);
    
    try {
        const response = await fetch(`/api/messages/${conversationId}?limit=50`);
        const messages = await response.json();
        console.log('Loaded messages:', messages);
        renderMessages(messages);
    } catch (error) {
        console.error('Error loading messages:', error);
        if (messagesContainer) {
            messagesContainer.innerHTML = '<div style="text-align: center; padding: 40px; color: #666;">Error loading messages</div>';
        }
    }
    
    document.querySelectorAll('.conversation-item').forEach(item => {
        item.classList.remove('active');
        if (item.dataset.id == conversationId) {
            item.classList.add('active');
        }
    });
}

function renderMessages(messages) {
    if (!messagesContainer) return;
    
    if (!messages || messages.length === 0) {
        messagesContainer.innerHTML = '<div style="text-align: center; padding: 40px; color: #666;">No messages yet. Start the conversation!</div>';
        return;
    }
    
    messagesContainer.innerHTML = '';
    
    messages.forEach(message => {
        addMessageToUI(message);
    });
    
    scrollToBottom();
}

function addMessageToUI(message) {
    if (!messagesContainer) return;
    
    console.log('Adding message to UI:', message);
    
    const messageDiv = document.createElement('div');
    const isSent = message.sender_id === currentUser?.id;
    messageDiv.className = `message ${isSent ? 'sent' : 'received'}`;
    
    const sender = isSent ? 'You' : (message.sender_name || 'User');
    const messageText = message.message || message.text || '';
    
    messageDiv.innerHTML = `
        <div class="message-content">
            <div class="message-text">
                ${!isSent ? `<strong>${escapeHtml(sender)}:</strong> ` : ''}${escapeHtml(messageText)}
            </div>
            <div class="message-time">${formatTime(message.created_at)}</div>
        </div>
    `;
    
    messagesContainer.appendChild(messageDiv);
    scrollToBottom();
}

function sendMessage() {
    console.log('sendMessage called');
    
    if (!currentConversation) {
        alert('Please select a conversation first');
        return;
    }
    
    const message = messageInput.value.trim();
    if (!message) return;
    
    console.log('Sending message:', message);
    
    // Add user message to UI immediately
    const tempMessage = {
        id: Date.now(),
        sender_id: currentUser.id,
        sender_name: currentUser.name,
        message: message,
        created_at: new Date().toISOString()
    };
    addMessageToUI(tempMessage);
    
    // Send to server
    socket.emit('send-message', {
        conversationId: currentConversation.id,
        message: message,
        senderName: currentUser.name
    });
    
    messageInput.value = '';
    socket.emit('typing-stop', { conversationId: currentConversation.id });
}

function handleNewMessage(message) {
    console.log('Handling new message:', message);
    
    if (message.conversation_id === currentConversation?.id) {
        addMessageToUI(message);
    } else {
        // Update conversation preview in sidebar
        updateConversationPreview(message);
    }
}

function updateConversationPreview(message) {
    const conversationItem = document.querySelector(`.conversation-item[data-id="${message.conversation_id}"]`);
    if (conversationItem) {
        const preview = conversationItem.querySelector('.conversation-preview');
        if (preview) {
            preview.textContent = (message.message || '').substring(0, 50);
        }
    }
}

function handleTyping() {
    if (!currentConversation) return;
    
    socket.emit('typing-start', {
        conversationId: currentConversation.id,
        userName: currentUser.name
    });
    
    clearTimeout(typingTimeout);
    typingTimeout = setTimeout(() => {
        socket.emit('typing-stop', { conversationId: currentConversation.id });
    }, 1000);
}

function handleTypingIndicator(data) {
    if (data.userId !== currentUser?.id && data.conversationId === currentConversation?.id) {
        if (typingIndicator) {
            typingIndicator.textContent = `${data.userName || 'Someone'} is typing...`;
            typingIndicator.style.display = 'block';
        }
    }
}

function hideTypingIndicator() {
    if (typingIndicator) {
        typingIndicator.style.display = 'none';
    }
}

function updateUserStatus(userId) {
    // Update status in UI if needed
    console.log('User status update:', userId);
}

function scrollToBottom() {
    const container = document.getElementById('messages-container');
    if (container) {
        container.scrollTop = container.scrollHeight;
    }
}

function showRegisterScreen() {
    if (loginScreen) loginScreen.classList.remove('active');
    if (registerScreen) registerScreen.classList.add('active');
}

function showLoginScreen() {
    if (registerScreen) registerScreen.classList.remove('active');
    if (loginScreen) loginScreen.classList.add('active');
}

function showChatScreen() {
    if (loginScreen) loginScreen.classList.remove('active');
    if (registerScreen) registerScreen.classList.remove('active');
    if (chatScreen) chatScreen.classList.add('active');
    console.log('Chat screen shown');
}

function handleLogout() {
    if (socket) {
        socket.disconnect();
    }
    currentUser = null;
    currentConversation = null;
    showLoginScreen();
}

// Helper Functions
function escapeHtml(text) {
    if (!text) return '';
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

function formatTime(timestamp) {
    if (!timestamp) return '';
    const date = new Date(timestamp);
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const msgDate = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    
    if (msgDate.getTime() === today.getTime()) {
        return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } else {
        return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
    }
}
