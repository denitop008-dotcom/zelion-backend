const express = require("express");
const cors = require("cors");
const fs = require("fs");
const path = require("path");
const TelegramBot = require("node-telegram-bot-api");

const BOT_TOKEN = process.env.BOT_TOKEN;
const WEBAPP_URL = process.env.WEBAPP_URL || "https://denitop008-dotcom.github.io/zelion-app/";
const PORT = process.env.PORT || 3000;

if (!BOT_TOKEN) {
  console.error("Ошибка: не задан BOT_TOKEN");
  process.exit(1);
}

const app = express();
app.use(cors());
app.use(express.json());

const DB_PATH = path.join(__dirname, "balances.json");
const PROCESSED_PATH = path.join(__dirname, "payments.json");

function readJson(file, fallback) {
  try {
    if (!fs.existsSync(file)) return fallback;
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}

function writeJson(file, data) {
  fs.writeFileSync(file, JSON.stringify(data, null, 2), "utf8");
}

function getBalance(userId) {
  const db = readJson(DB_PATH, {});
  if (typeof db[userId] !== "number") {
    db[userId] = 186;
    writeJson(DB_PATH, db);
  }
  return db[userId];
}

function setBalance(userId, amount) {
  const db = readJson(DB_PATH, {});
  db[userId] = Math.max(0, Math.round(amount * 100) / 100);
  writeJson(DB_PATH, db);
  return db[userId];
}

const bot = new TelegramBot(BOT_TOKEN, { polling: true });

bot.onText(/\/start/, (msg) => {
  bot.sendMessage(msg.chat.id, "Добро пожаловать в Zelion Games! Запускайте мини-приложение:", {
    reply_markup: {
      inline_keyboard: [[{ text: "Открыть Zelion Games", web_app: { url: WEBAPP_URL } }]]
    }
  });
});

bot.onText(/\/paysupport/, (msg) => {
  bot.sendMessage(
    msg.chat.id,
    "Поддержка по оплатам Telegram Stars в Zelion Games: напишите администратору бота или укажите ID транзакции."
  );
});

bot.on("pre_checkout_query", async (query) => {
  try {
    await bot.answerPreCheckoutQuery(query.id, true);
  } catch (e) {
    console.error("answerPreCheckoutQuery error:", e);
  }
});

bot.on("successful_payment", async (msg) => {
  const payment = msg.successful_payment;
  const userId = String(msg.from.id);
  const chargeId = payment.telegram_payment_charge_id;

  const processed = readJson(PROCESSED_PATH, {});
  if (processed[chargeId]) return;

  let starsToAdd = payment.total_amount;
  try {
    const parsed = JSON.parse(payment.invoice_payload);
    if (parsed && Number(parsed.stars) > 0) {
      starsToAdd = Number(parsed.stars);
    }
  } catch {}

  const current = getBalance(userId);
  const newBalance = setBalance(userId, current + starsToAdd);
  processed[chargeId] = { userId, starsToAdd, date: new Date().toISOString() };
  writeJson(PROCESSED_PATH, processed);

  await bot.sendMessage(
    msg.chat.id,
    `Оплата прошла! Начислено ${starsToAdd} ⭐. Текущий баланс: ${newBalance} ⭐.`
  );
});

app.get("/api/balance", (req, res) => {
  const userId = String(req.query.userId || "").trim();
  if (!userId) return res.status(400).json({ error: "userId is required" });
  return res.json({ balance: getBalance(userId) });
});

app.post("/api/create-invoice", async (req, res) => {
  try {
    const { userId, stars } = req.body || {};
    const amount = Number(stars);
    if (!userId || !Number.isInteger(amount) || amount < 1 || amount > 10000) {
      return res.status(400).json({ error: "Invalid userId or stars amount" });
    }

    const invoiceUrl = await bot.createInvoiceLink(
      `Пополнение баланса Zelion Games (${amount} ⭐)`,
      `Начисление ${amount} ⭐ на игровой баланс`,
      JSON.stringify({ userId: String(userId), stars: amount }),
      "",
      "XTR",
      [{ label: `${amount} ⭐`, amount }]
    );

    return res.json({ invoiceUrl });
  } catch (err) {
    console.error("createInvoiceLink error:", err);
    return res.status(500).json({ error: "Failed to create invoice" });
  }
});

app.get("/", (req, res) => {
  res.send("Zelion backend is running");
});

app.listen(PORT, () => {
  console.log(`Server listening on port ${PORT}`);
});
        
