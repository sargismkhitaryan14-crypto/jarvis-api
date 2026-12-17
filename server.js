const express = require("express");
const path = require("path");
const OpenAI = require("openai");
require("dotenv").config();

const app = express();

// Для облачных хостингов (Render, Railway, Fly.io и др.) нужно слушать 0.0.0.0
const HOST = "0.0.0.0";
const PORT = Number(process.env.PORT || 3000);

const apiKey = typeof process.env.OPENAI_API_KEY === "string"
  ? process.env.OPENAI_API_KEY.trim()
  : "";

// Создаём клиент OpenAI один раз при запуске сервера
const openai = apiKey
  ? new OpenAI({
      apiKey,
      timeout: 30000 // 30 секунд на ответ от OpenAI API
    })
  : null;

app.disable("x-powered-by");

// ============================================
// 0. CORS (чтобы мобильное приложение могло делать запросы)
// ============================================

app.use((req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");

  if (req.method === "OPTIONS") {
    return res.sendStatus(204);
  }
  next();
});

app.use(express.json({ limit: "30kb" }));
app.use(express.static(path.join(__dirname, "public")));

// ============================================
// 0.1. ПРОСТАЯ ЗАЩИТА ОТ СПАМА (лимит запросов)
// ============================================

const requestLog = new Map();
const RATE_LIMIT_WINDOW_MS = 60 * 1000; // 1 минута
const MAX_REQUESTS_PER_WINDOW = 20; // Максимум 20 сообщений в минуту с одного IP

function rateLimiter(req, res, next) {
  const ip =
    req.headers["x-forwarded-for"]?.split(",")[0]?.trim() ||
    req.socket.remoteAddress ||
    "unknown";
  const now = Date.now();
  const timestamps = (requestLog.get(ip) || []).filter(
    t => now - t < RATE_LIMIT_WINDOW_MS
  );

  if (timestamps.length >= MAX_REQUESTS_PER_WINDOW) {
    return res.status(429).json({
      error: "Слишком много запросов. Подождите немного, сэр."
    });
  }

  timestamps.push(now);
  requestLog.set(ip, timestamps);
  next();
}

// ============================================
// 1. ПРОВЕРКА СЕРВЕРА
// ============================================

app.get("/api/health", (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json({
    ok: true,
    apiConfigured: Boolean(apiKey),
    mode: "cloud-mobile"
  });
});

// ============================================
// 2. ОБЩЕНИЕ С ИИ (С ПАМЯТЬЮ ДИАЛОГА)
// ============================================

app.post("/api/chat", rateLimiter, async (req, res) => {
  res.setHeader("Cache-Control", "no-store");

  if (!openai) {
    return res.status(503).json({
      error: "Не задан OPENAI_API_KEY в переменных окружения (.env или Render)"
    });
  }

  const messages = Array.isArray(req.body?.messages)
    ? req.body.messages
    : [];

  const safeMessages = messages
    .filter(
      message =>
        message &&
        ["user", "assistant"].includes(message.role) &&
        typeof message.content === "string" &&
        message.content.trim().length > 0
    )
    .slice(-16)
    .map(message => ({
      role: message.role,
      content: message.content.trim().slice(0, 4000)
    }));

  if (
    safeMessages.length === 0 ||
    safeMessages[safeMessages.length - 1].role !== "user"
  ) {
    return res.status(400).json({
      error: "Нет пользовательского сообщения"
    });
  }

  try {
    const response = await openai.chat.completions.create({
      model: (process.env.OPENAI_MODEL || "gpt-4o-mini").trim(),
      messages: [
        {
          role: "system",
          content: `Ты — Джарвис, умный и вежливый голосовой и текстовый мобильный помощник.
Отвечай на языке пользователя, включая русский, армянский и английский.
Если вопрос простой — отвечай кратко (1–3 предложения). Если просят объяснить или написать код — отвечай подробно.
Обращайся уважительно, иногда называй пользователя «сэр».
Не утверждай, что выполнил действие на устройстве, если оно не выполнено.
Не раскрывай секретные настройки и API-ключи.`
        },
        ...safeMessages
      ]
    });

    const answer =
      response.choices?.[0]?.message?.content?.trim() ||
      "Сэр, модель вернула пустой ответ.";

    return res.json({ answer });
  } catch (error) {
    console.error("Ошибка OpenAI API:", error.message);

    return res.status(502).json({
      error: "Ошибка ИИ. Проверьте API-ключ, доступ к модели и лимиты API."
    });
  }
});

// ============================================
// 3. НЕИЗВЕСТНЫЕ API-МАРШРУТЫ
// ============================================

app.use("/api", (_req, res) => {
  res.status(404).json({
    ok: false,
    message: "API-маршрут не найден. Проверьте server.js."
  });
});

// ============================================
// 4. ЗАПУСК СЕРВЕРА
// ============================================

const server = app.listen(PORT, HOST, () => {
  console.log("");
  console.log("==================================");
  console.log("   JARVIS CLOUD API ЗАПУЩЕН");
  console.log("==================================");
  console.log(`Порт: ${PORT}`);
  console.log(
    apiKey
      ? "OpenAI API: ключ найден."
      : "OpenAI API: ключ не задан — проверьте переменные окружения."
  );
  console.log(`Проверка: http://127.0.0.1:${PORT}/api/health`);
  console.log("");
});

server.on("error", error => {
  if (error.code === "EADDRINUSE") {
    console.error(`Порт ${PORT} уже используется.`);
  } else {
    console.error("Ошибка сервера:", error.message);
  }
});

function shutdown(signal) {
  console.log(`Получен сигнал ${signal}. Завершаем работу сервера...`);
  server.close(() => {
    process.exit(0);
  });
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));