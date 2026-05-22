const { OpenAI } = require("openai");

module.exports = function initBot(io, pool) {
  const OPENAI_KEY = process.env.OPENAI_API_KEY || null;
  const openaiClient = OPENAI_KEY ? new OpenAI({ apiKey: OPENAI_KEY }) : null;

  // Ensure bot user exists (by email) and return its id
  async function ensureBotUser() {
    try {
      const email = "bot@aiassistant.com";
      const name = "AI Assistant 🤖";
      const password = "botpassword";
      const res = await pool.query(
        `INSERT INTO users (email, password, name, status, created_at)
         VALUES ($1, $2, $3, $4, NOW())
         ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name
         RETURNING id`,
        [email, password, name, "online"],
      );
      return res.rows[0].id;
    } catch (err) {
      console.error("Error ensuring bot user:", err);
      // fallback: try to find bot by email
      try {
        const r = await pool.query(
          "SELECT id FROM users WHERE email = $1 LIMIT 1",
          ["bot@aiassistant.com"],
        );
        return r.rows[0]?.id || null;
      } catch (e) {
        return null;
      }
    }
  }

  async function getAIResponse(message) {
    const msg = (message || "").toString();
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
      }
    }

    // Fallback pattern matching
    const lower = msg.toLowerCase();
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
      if (new RegExp(pattern, "i").test(lower)) return response;
    }

    // Simple math
    if (/[+\-*/]/.test(lower)) {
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
      } catch (e) {}
    }

    const defaultResponses = [
      "Interesting! Tell me more about that. 🤔",
      "I see! How can I assist you further?",
      "That's cool! Is there anything specific you'd like to know?",
      "Thanks for sharing! What else can I help with?",
      "I'm here to help! Ask me anything. 💬",
    ];
    return defaultResponses[
      Math.floor(Math.random() * defaultResponses.length)
    ];
  }

  // Initialize
  (async () => {
    const botId = await ensureBotUser();
    if (!botId) {
      console.warn("Bot user could not be created or found. Bot disabled.");
      return;
    }

    io.on("connection", (socket) => {
      socket.on("send-message", async (data) => {
        try {
          const { conversationId } = data;
          // Check if conversation includes bot
          const r = await pool.query(
            "SELECT 1 FROM conversation_participants WHERE conversation_id = $1 AND user_id = $2 LIMIT 1",
            [conversationId, botId],
          );
          if (r.rowCount > 0 && socket.userId && socket.userId !== botId) {
            // generate AI response
            const aiText = await getAIResponse(data.message);
            const res = await pool.query(
              `INSERT INTO messages (conversation_id, sender_id, message, created_at)
               VALUES ($1, $2, $3, NOW()) RETURNING *`,
              [conversationId, botId, aiText],
            );
            const botMessage = res.rows[0];
            io.to(`room:${conversationId}`).emit("receive-message", {
              id: botMessage.id,
              conversation_id: botMessage.conversation_id,
              sender_id: botMessage.sender_id,
              message: botMessage.message,
              sender_name: "AI Assistant 🤖",
              created_at: botMessage.created_at,
            });
          }
        } catch (e) {
          console.error("Bot processing error:", e);
        }
      });
    });
  })();
};
