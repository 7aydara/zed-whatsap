require("dotenv").config();

const fs = require("node:fs/promises");
const path = require("node:path");
const qrcode = require("qrcode-terminal");
const { Client, LocalAuth } = require("whatsapp-web.js");

const OLLAMA_BASE_URL = process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434";
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || "minimax-m2.5:cloud";
const AUTO_REPLY_DELAY_MS = 20_000;
const RECENT_MESSAGES_LIMIT = 10;
const ZEDVAULT_PATH = process.env.ZEDVAULT_PATH || "";
const JOURNAL_DIR_NAME = process.env.JOURNAL_DIR_NAME || "Journal";

const pendingByChat = new Map();
const respondedToMessageIds = new Set();

const client = new Client({
  authStrategy: new LocalAuth(),
  puppeteer: {
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox"],
  },
});

function isTodayUnix(unixSeconds) {
  const messageDate = new Date(unixSeconds * 1000);
  const now = new Date();

  return (
    messageDate.getFullYear() === now.getFullYear() &&
    messageDate.getMonth() === now.getMonth() &&
    messageDate.getDate() === now.getDate()
  );
}

async function generateOllamaReply(incomingText) {
  const response = await fetch(`${OLLAMA_BASE_URL}/api/chat`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: OLLAMA_MODEL,
      stream: false,
      messages: [
        {
          role: "system",
          content:
            [
              "Tu es le majordome personnel de Monsieur Zayd.",
              "Ton style est poli, professionnel et chaleureux.",
              'Utilise souvent une formulation de ce type: "Bonjour, Monsieur Zayd est actuellement indisponible. De quoi souhaitez-vous lui parler ?"',
              "Reponds en francais en 1 a 3 phrases maximum.",
              "Contexte: tu es relie a son systeme de notes Obsidian appele ZedVault.",
            ].join(" "),
        },
        {
          role: "user",
          content: incomingText || "Message vide",
        },
      ],
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Ollama API error ${response.status}: ${errorText}`);
  }

  const data = await response.json();
  const text = data?.message?.content?.trim();
  return (
    text ||
    "Bonjour, Monsieur Zayd est actuellement indisponible. De quoi souhaitez-vous lui parler ?"
  );
}

function sanitizeFileName(name) {
  return name
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

async function writeJournalEntry(rawText) {
  if (!ZEDVAULT_PATH) {
    return "Ecriture Journal indisponible: configure ZEDVAULT_PATH dans .env.";
  }

  const journalRoot = path.resolve(ZEDVAULT_PATH, JOURNAL_DIR_NAME);
  const normalizedRoot = path.resolve(journalRoot);
  const now = new Date();
  const datePart = now.toISOString().slice(0, 10);
  const timePart = now.toTimeString().slice(0, 8).replace(/:/g, "-");
  const content = rawText.trim();
  const headingSource = content.split("\n")[0] || "entree";
  const safeHeading = sanitizeFileName(headingSource) || "entree";
  const fileName = `${datePart}_${timePart}_${safeHeading}.md`;
  const targetPath = path.resolve(journalRoot, fileName);

  if (!targetPath.startsWith(normalizedRoot + path.sep)) {
    return "Ecriture refusee: chemin hors dossier Journal.";
  }

  await fs.mkdir(journalRoot, { recursive: true });
  await fs.writeFile(targetPath, `${content}\n`, "utf8");
  return `Entree enregistree dans Journal: ${fileName}`;
}

client.on("qr", (qr) => {
  qrcode.generate(qr, { small: true });
  console.log("Scan the QR code to connect WhatsApp.");
});

client.on("ready", () => {
  console.log("WhatsApp bot is ready.");
});

client.on("message", async (message) => {
  try {
    // Ignore anything not received from other people.
    if (message.fromMe) {
      return;
    }

    // Ignore old messages (only today's messages are processed).
    if (!isTodayUnix(message.timestamp)) {
      return;
    }

    const chat = await message.getChat();
    const originalMessageId = message.id._serialized;
    const chatId = chat.id._serialized;
    const incomingText = (message.body || "").trim();

    // Allow explicit note writing only in ZedVault/Journal.
    if (incomingText.toLowerCase().startsWith("/journal ")) {
      const journalContent = incomingText.slice(9).trim();
      if (!journalContent) {
        await chat.sendMessage(
          "Commande Journal vide. Utilisez: /journal votre note"
        );
        return;
      }
      const journalResult = await writeJournalEntry(journalContent);
      await chat.sendMessage(journalResult);
      return;
    }

    // Prevent duplicate scheduled replies in the same chat.
    const existingTimer = pendingByChat.get(chatId);
    if (existingTimer) {
      clearTimeout(existingTimer);
    }

    const timer = setTimeout(async () => {
      try {
        if (respondedToMessageIds.has(originalMessageId)) {
          return;
        }

        const recentMessages = await chat.fetchMessages({
          limit: RECENT_MESSAGES_LIMIT,
        });

        // If the original message isn't in the latest history anymore, do nothing.
        const originalStillInRecent = recentMessages.some(
          (m) => m.id._serialized === originalMessageId
        );
        if (!originalStillInRecent) {
          return;
        }

        // Find if user replied after the incoming message.
        const userRepliedAfter = recentMessages.some(
          (m) =>
            m.fromMe &&
            m.timestamp > message.timestamp &&
            m.id._serialized !== originalMessageId
        );

        if (userRepliedAfter) {
          return;
        }

        const aiReply = await generateOllamaReply(incomingText);
        await chat.sendMessage(aiReply);
        respondedToMessageIds.add(originalMessageId);
        console.log(`Auto-replied in chat ${chat.id._serialized}`);
      } catch (timeoutError) {
        console.error("Failed during delayed auto-reply check:", timeoutError);
      } finally {
        const active = pendingByChat.get(chatId);
        if (active === timer) {
          pendingByChat.delete(chatId);
        }
      }
    }, AUTO_REPLY_DELAY_MS);

    pendingByChat.set(chatId, timer);
  } catch (error) {
    console.error("Message handler error:", error);
  }
});

client.initialize();
