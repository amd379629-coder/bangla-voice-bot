import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import express from 'express';
import { GoogleGenAI, Modality } from '@google/genai';

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));

process.on('unhandledRejection', (err) => {
  console.error('Unhandled rejection (kept alive):', err);
});
process.on('uncaughtException', (err) => {
  console.error('Uncaught exception (kept alive):', err);
});

const BOT_TOKEN = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
const WEBHOOK_SECRET = (process.env.TELEGRAM_WEBHOOK_SECRET || '').trim();
const GEMINI_KEY = (process.env.GEMINI_API_KEY || '').trim();
const PORT = Number(process.env.PORT) || 3000;
const MEMORY_FILE = '/tmp/rokeya_chat_memory.json';

const BOT_CONFIG = {
  "botName": "রকেয়া",
  "fallbackMessage": "হ্যালো {name}, আমি রকেয়া! আপনার \"{text}\" বার্তাটি পেয়েছি। যেকোনো প্রশ্ন করুন অথবা \"গল্প: ...\" লিখে পাঠালে আমি মধুর কণ্ঠে পড়ে শোনাব।",
  "voiceSettings": {
    "voiceReplyEnabled": true,
    "voiceOnlyMode": true,
    "smartAiReplyEnabled": true,
    "voiceActor": "Kore",
    "voiceStyle": "sweet_melodic"
  },
  "rules": [
    {
      "id": "rule-start",
      "trigger": "/start",
      "matchType": "command",
      "replyText": "স্বাগতম {name}! আমি \"{botName}\" — আপনার মিষ্টি বাংলা কণ্ঠের টেলিগ্রাম বট।\n\nআমাকে যেকোনো প্রশ্ন জিজ্ঞাসা করতে পারেন অথবা আপনার কোনো গল্প লিখে পাঠালে আমি মধুর বাংলা মেয়ে কণ্ঠে সেটি পড়ে শোনাব!",
      "enabled": true,
      "buttons": [
        {
          "text": "গল্প শোনাও",
          "callbackData": "/story"
        },
        {
          "text": "সাহায্য মেনু",
          "callbackData": "/help"
        },
        {
          "text": "সময় দেখুন",
          "callbackData": "/time"
        }
      ]
    },
    {
      "id": "rule-help",
      "trigger": "/help",
      "matchType": "command",
      "replyText": "সাহায্য ও কমান্ড তালিকা:\n\n• যেকোনো প্রশ্ন সরাসরি লিখুন বা ভয়েস মেসেজ পাঠান — বট মিষ্টি মেয়ে কণ্ঠে বাংলায় উত্তর দেবে।\n• নিজের গল্প শোনাতে লিখুন: গল্প: আপনার গল্পটি...\n• /story — একটি ছোট মিষ্টি বাংলা গল্প শুনুন\n• /time — বর্তমান বাংলা সময় ও তারিখ\n• /info — বট ও কণ্ঠের তথ্য",
      "enabled": true,
      "buttons": [
        {
          "text": "একটি গল্প শোনাও",
          "callbackData": "/story"
        },
        {
          "text": "সময় দেখুন",
          "callbackData": "/time"
        }
      ]
    },
    {
      "id": "rule-story",
      "trigger": "/story",
      "matchType": "command",
      "replyText": "এক ভোরবেলা ছোট্ট একটা দোয়েল পাখি জানালার পাশে বসে মিষ্টি সুরে গান গাইছিল। সেই সুর শুনে ঘুম ভেঙে গেল ছোট্ট মেয়ে টুনির। পাখিটা যেন তাকে বলছিল, আজকের দিনটা তোমার জন্য অনেক সুন্দর আর আনন্দের হবে!",
      "enabled": true,
      "buttons": [
        {
          "text": "আবার শোনাও",
          "callbackData": "/story"
        }
      ]
    },
    {
      "id": "rule-info",
      "trigger": "/info",
      "matchType": "command",
      "replyText": "বটের নাম: {botName}। আমি বাংলা টেক্সটের পাশাপাশি মধুর বাংলা মেয়ে কণ্ঠে উত্তর দিতে এবং আপনার পাঠানো যেকোনো গল্প পড়ে শোনাতে পারি।",
      "enabled": true,
      "buttons": []
    },
    {
      "id": "rule-time",
      "trigger": "/time",
      "matchType": "command",
      "replyText": "এখন সময় {time}, এবং আজ {date}। আশা করি আপনার দিনটি খুব সুন্দর কাটছে!",
      "enabled": true,
      "buttons": []
    },
    {
      "id": "rule-greeting",
      "trigger": "হ্যালো|হাই|সালাম|আসসালামু|hello|hi",
      "matchType": "contains",
      "replyText": "হ্যালো {name}! কেমন আছেন আপনি? আমাকে যেকোনো কথা বলুন অথবা একটি গল্প দিন, আমি মধুর বাংলা কণ্ঠে শুনিয়ে দিচ্ছি।",
      "enabled": true,
      "buttons": [
        {
          "text": "একটি গল্প শোনাও",
          "callbackData": "/story"
        }
      ]
    },
    {
      "id": "rule-thanks",
      "trigger": "ধন্যবাদ|শুকরিয়া|thanks|thank you",
      "matchType": "contains",
      "replyText": "আপনাকেও অনেক ধন্যবাদ, {name}! আপনার সাথে কথা বলে খুব ভালো লাগল।",
      "enabled": true,
      "buttons": []
    }
  ]
};

const ai = new GoogleGenAI({
  apiKey: GEMINI_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const audioAi = new GoogleGenAI({
  apiKey: GEMINI_KEY,
  apiVersion: 'v1beta',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const liveAi = new GoogleGenAI({
  apiKey: GEMINI_KEY,
  apiVersion: 'v1beta',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

function pcmToWavBuffer(pcm, sampleRate = 24000) {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

const VALID_EMOTIONS = ['affectionate', 'playful_angry', 'caring_scolding', 'happy', 'missing_you'];
const EMOTION_LABELS_BN = {
  affectionate: 'আদর ও সোহাগ',
  playful_angry: 'মিষ্টি রাগ ও অভিমান',
  caring_scolding: 'ভালোবাসার শাসন',
  happy: 'হাসিখুশি',
  missing_you: 'মন কেমন',
};
const EMOTION_VOICE_STYLES = {
  affectionate:
    'Crystal-clear studio microphone voice, open throat resonance, zero nasality. Deeply loving, affectionate, tender 22-year-old Bangladeshi woman speaking pure standard Dhaka Bengali (khanti Bangla) with melting warmth, gentle adoration, and soft smiling sweetness.',
  playful_angry:
    'Crystal-clear studio microphone voice, open throat resonance, zero nasality. Expressive 22-year-old Bangladeshi woman speaking pure standard Dhaka Bengali in a cute, pouting, playfully angry and sulky tone—charming mock irritation, expressive rising pitch on complaints, and lovable dramatic attitude.',
  caring_scolding:
    'Crystal-clear studio microphone voice, open throat resonance, zero nasality. Expressive 22-year-old Bangladeshi woman speaking pure standard Dhaka Bengali in a firm yet deeply caring scolding tone—serious protective concern with affectionate warmth underneath.',
  missing_you:
    'Crystal-clear studio microphone voice, open throat resonance, zero nasality. Soft-hearted 22-year-old Bangladeshi woman speaking pure standard Dhaka Bengali with tender longing, gentle vulnerability, and heartfelt emotional closeness.',
  happy:
    'Bright, crystal-clear, non-nasal 21-year-old Bangladeshi young woman speaking pure standard Dhaka Bengali with cheerful joyful warmth, playful sweetness, and lively natural rhythm.',
};

const STYLE_PROMPTS = {
  sweet_melodic:
    'Crystal-clear studio microphone voice, open throat resonance, zero nasality. Charming 22-year-old Bangladeshi woman speaking pure standard Dhaka Bengali (khanti Bangla) with a sweet gentle smile, warm affectionate tone, smooth melodic inflection, and clear articulate syllables.',
  storyteller:
    'Crystal-clear, non-nasal, expressive 22-year-old Bangladeshi female storyteller speaking pure standard Dhaka Bengali with silky warmth, tender emotional modulation, natural rhythmic pauses, and captivating charm.',
  cheerful:
    'Bright, crystal-clear, non-nasal 21-year-old Bangladeshi young woman speaking pure standard Dhaka Bengali with cheerful smiling warmth, playful sweetness, and lively natural rhythm.',
};

const SINGING_STYLE_PROMPT =
  'Melodically singing softly in a crystal-clear, open-throated, non-nasal, sweet 22-year-old Bangladeshi female singer voice. Pure Dhaka Bengali pronunciation, graceful musical melody, gentle vibrato, soulful romantic folk cadence, rhythmic pauses, and enchanting sweetness.';

const tts429CooldownUntil = {};
function isModelOnCooldown(model) {
  return (tts429CooldownUntil[model] || 0) > Date.now();
}
function markModelRateLimited(model, err) {
  const status = err?.status ?? err?.statusCode;
  if (status === 429) {
    tts429CooldownUntil[model] = Date.now() + 10 * 60 * 1000;
  }
}
function isPrimaryTtsRateLimited() {
  return isModelOnCooldown('gemini-3.8-flash-tts') && isModelOnCooldown('gemini-3.8-flash-lite-tts');
}
function mapLiveVoiceName(actor) {
  return actor === 'Zephyr' ? 'leda' : 'sulafat';
}

function loadChatMemory() {
  try {
    if (fs.existsSync(MEMORY_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(MEMORY_FILE, 'utf-8'));
      if (parsed && typeof parsed === 'object') {
        return Object.entries(parsed).slice(-250);
      }
    }
  } catch {}
  return [];
}
const chatStateMap = new Map(loadChatMemory());
function getChatState(chatKey) {
  return chatStateMap.get(String(chatKey || 'default')) || { history: [], mood: 'affectionate', lastUpdatedAt: 0, photoIndex: 0 };
}
function updateChatState(chatKey, userText, assistantText, mood, photoIndex) {
  const key = String(chatKey || 'default');
  if (!userText || !assistantText) return;
  const existing = getChatState(key);
  const updated = [
    ...existing.history,
    { role: 'user', text: userText.slice(0, 350) },
    { role: 'assistant', text: assistantText.slice(0, 350) },
  ].slice(-16);
  chatStateMap.set(key, {
    history: updated,
    mood: VALID_EMOTIONS.includes(mood) ? mood : 'affectionate',
    lastUpdatedAt: Date.now(),
    photoIndex: typeof photoIndex === 'number' ? photoIndex : existing.photoIndex || 0,
  });
  if (chatStateMap.size > 250) {
    const oldest = chatStateMap.keys().next().value;
    if (oldest) chatStateMap.delete(oldest);
  }
  try {
    fs.writeFileSync(MEMORY_FILE, JSON.stringify(Object.fromEntries(chatStateMap.entries())), 'utf-8');
  } catch {}
}

const ROKEYA_PHOTOS = [{"id":"jamdani","caption":"জামদানি শাড়ি পরে তোমার জন্য তোলা একটা ছবি 🥰","base64":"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"},{"id":"rooftop","caption":"বিকেলবেলা ছাদের বাগানে তোলা আমার এই ছবিটা দেখো তো কেমন লাগছে?","base64":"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"},{"id":"tea","caption":"বৃষ্টির দিনে জানালার পাশে চা হাতে বসেছিলাম, তখনকার ছবি!","base64":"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"}];

function detectVoiceIntent(message) {
  const isSong = /(?:গান|গাইতে|গাইবেন|গীত|সুর|সঙ্গীত|সংগীত|কবিতা|শায়েরি|\bsong\b|\bsing\b)/i.test(message || '');
  const isStory = !isSong && /(?:গল্প|কাহিনী|কাহিনি|রূপকথা|\bstory\b|বিস্তারিত)/i.test(message || '');
  return { isSong, isStory };
}

function detectSelfieRequest(message) {
  const text = (message || '').trim();
  if (!text) return false;
  if (/(?:আমার\s*(?:ছবি|পিক|ফটো)|এডিট|এই\s*ছবি)/i.test(text)) return false;
  return /(?:(?:তোমার|তুমার|আপনার|নিজের|একটা|সুন্দরী?\s*(?:মেয়ের|মেয়ে)?)\s*(?:পিক|ছবি|ফটো|সেলফি|চেহারা|pic|photo|selfie|picture)|তুমি\s*কেমন\s*দেখতে|দেখতে\s*কেমন|পিক\s*(?:দেও|দাও|পাঠাও|দেখাও)|ছবি\s*(?:দেও|দাও|পাঠাও|দেখাও)|সেলফি\s*(?:দেও|দাও|পাঠাও|দেখাও))/i.test(text);
}

const APP_REGISTRY = [
  { nameBn: 'YouTube', pattern: /(?:ইউটিউব|youtube|\byt\b)/i, url: 'https://www.youtube.com', searchUrlPrefix: 'https://www.youtube.com/results?search_query=' },
  { nameBn: 'Facebook', pattern: /(?:ফেইসবুক|ফেসবুক|facebook|\bfb\b)/i, url: 'https://m.facebook.com' },
  { nameBn: 'Messenger', pattern: /(?:মেসেঞ্জার|messenger)/i, url: 'https://m.me/' },
  { nameBn: 'WhatsApp', pattern: /(?:হোয়াটসঅ্যাপ|হোয়াটসঅ্যাপ|হোয়াটস্যাপ|whatsapp|\bwa\b)/i, url: 'https://wa.me/' },
  { nameBn: 'TikTok', pattern: /(?:টিকটক|tiktok)/i, url: 'https://www.tiktok.com' },
  { nameBn: 'Instagram', pattern: /(?:ইনস্টাগ্রাম|ইন্সটাগ্রাম|instagram|insta)/i, url: 'https://www.instagram.com' },
  { nameBn: 'Google Maps', pattern: /(?:গুগল\s*ম্যাপ|ম্যাপস|ম্যাপ|google\s*maps|\bmaps\b)/i, url: 'https://maps.google.com', searchUrlPrefix: 'https://www.google.com/maps/search/' },
  { nameBn: 'Play Store', pattern: /(?:প্লে\s*স্টোর|প্লে-স্টোর|play\s*store|playstore)/i, url: 'https://play.google.com/store/apps', searchUrlPrefix: 'https://play.google.com/store/search?q=' },
  { nameBn: 'Gmail', pattern: /(?:জিমেইল|ইমেইল|gmail)/i, url: 'https://mail.google.com' },
  { nameBn: 'Spotify', pattern: /(?:স্পটিফাই|spotify)/i, url: 'https://open.spotify.com' },
  { nameBn: 'Daraz', pattern: /(?:দারাজ|daraz)/i, url: 'https://www.daraz.com.bd' },
  { nameBn: 'bKash', pattern: /(?:বিকাশ|bkash)/i, url: 'https://www.bkash.com' },
  { nameBn: 'Nagad', pattern: /(?:নগদ|nagad)/i, url: 'https://nagad.com.bd' },
  { nameBn: 'Chorki', pattern: /(?:চরকি|chorki)/i, url: 'https://www.chorki.com' },
  { nameBn: 'Hoichoi', pattern: /(?:হইচই|hoichoi)/i, url: 'https://www.hoichoi.tv' },
  { nameBn: 'Telegram', pattern: /(?:টেলিগ্রাম|telegram)/i, url: 'https://t.me' },
  { nameBn: 'Google / Chrome', pattern: /(?:ক্রোম|ব্রাউজার|chrome)/i, url: 'https://www.google.com' },
];

function resolveAppLaunchIntent(message) {
  const text = (message || '').trim();
  const hasOpenVerb = /(?:ওপেন\s*(?:করো|করে\s*দাও|করে\s*দেও|কর|দাও)?|চালু\s*(?:করো|করে\s*দাও|করে\s*দেও|কর)?|খোলো|খুলে\s*(?:দাও|দেও)|খুলো|\bopen\b|\blaunch\b)/i.test(text);
  if (!hasOpenVerb) return null;
  for (const item of APP_REGISTRY) {
    if (item.pattern.test(text)) {
      const cleanedQuery = text
        .replace(item.pattern, '')
        .replace(/(?:আমার|ফোনে|থাকা|অ্যাপস?|অ্যাপ|ওপেন|চালু|খোলো|খুলে|খুলো|করে|করো|দাও|দেও|কর|একটু|প্লিজ|এ|তে|থেকে|সার্চ|দিয়ে|দিয়ে|open|launch|app|please)/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      const targetUrl = cleanedQuery.length >= 2 && item.searchUrlPrefix
        ? `${item.searchUrlPrefix}${encodeURIComponent(cleanedQuery)}`
        : item.url;
      return { appNameBn: item.nameBn, url: targetUrl, searchQuery: cleanedQuery.length >= 2 ? cleanedQuery : undefined };
    }
  }
  const sysMatch = text.match(/(ক্যামেরা|গ্যালারি|সেটিংস|ক্যালকুলেটর|ফোন\s*ডায়ালার|ডায়ালার|ফাইল\s*ম্যানেজার|ইমো|camera|gallery|settings|calculator|imo)/i);
  if (sysMatch) return { appNameBn: sysMatch[1], unsupportedSystemApp: true };
  return null;
}

function detectSearchIntent(message) {
  const text = (message || '').trim();
  const explicitSearch = /(?:গুগল|গুগলে|সার্চ|খুঁজে\s*(?:বলো|দাও|দেও|বের)|জেনে\s*বলো|\bgoogle\b|\bsearch\b)/i.test(text);
  const liveFact = /(?:আজকের?\s*(?:খবর|নিউজ|তাপমাত্রা|আবহাওয়া|বৃষ্টি|দাম|রেট)|(?:সোনার|স্বর্ণের|ডলারের|পেঁয়াজের|চালের)\s*(?:দাম|রেট)|(?:দাম|রেট)\s*কত|আবহাওয়া\s*কেমন|বৃষ্টি\s*হবে|স্কোর\s*কত|খেলায়\s*কে\s*জিতল|সর্বশেষ\s*খবর|সম্বন্ধে\s*জানাও|সম্পর্কে\s*(?:বলো|জানাও))/i.test(text);
  if (!explicitSearch && !liveFact) return { shouldSearch: false, query: '' };
  const cleaned = text
    .replace(/(?:গুগলে|গুগল\s*থেকে|গুগল|সার্চ\s*(?:করে|দিয়ে|দিয়ে|করো|দাও|দেও)?|খুঁজে\s*(?:বলো|দাও|দেও)?|জেনে\s*বলো|আমাকে|একটু|সব\s*তথ্য|তথ্য\s*(?:বলো|দাও|দেও)|বলো|দাও|দেও|\bgoogle\b|\bsearch\b)/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return { shouldSearch: true, query: cleaned.length >= 2 ? cleaned : text };
}

function formatReply(template, userName, originalText) {
  const now = new Date();
  const time = new Intl.DateTimeFormat('bn-BD', {
    timeStyle: 'short',
    timeZone: 'Asia/Dhaka',
  }).format(now);
  const date = new Intl.DateTimeFormat('bn-BD', {
    dateStyle: 'long',
    timeZone: 'Asia/Dhaka',
  }).format(now);

  return template
    .replaceAll('{name}', userName || 'বন্ধু')
    .replaceAll('{botName}', BOT_CONFIG.botName)
    .replaceAll('{text}', originalText)
    .replaceAll('{time}', time)
    .replaceAll('{date}', date);
}

function extractStory(text) {
  const trimmed = (text || '').trim();
  const match = trimmed.match(/^(?:\/story|\/গল্প|গল্প\s*:|পড়ো\s*:|শোনাও\s*:|read\s*:)\s*([\s\S]+)$/i);
  if (match && match[1].trim().length >= 5) return match[1].trim();
  const introMatch = trimmed.match(/^[^\n]{0,80}?(?:গল্প\s*:|পড়ে\s*শোনাও\s*:|পরে\s*শুনাও\s*:|শোনাও\s*:)\s*([\s\S]+)$/i);
  if (introMatch && introMatch[1].trim().length >= 20) return introMatch[1].trim();
  if (!trimmed.startsWith('/') && trimmed.length >= 160) return trimmed;
  return null;
}

function parseEmotionJsonReply(rawText, fallbackMood = 'affectionate') {
  const cleaned = (rawText || '').trim().replace(/^\`\`\`(?:json)?\s*/i, '').replace(/\s*\`\`\`$/i, '').trim();
  if (!cleaned) return null;
  try {
    const parsed = JSON.parse(cleaned);
    if (typeof parsed?.replyText === 'string' && parsed.replyText.trim()) {
      return {
        replyText: parsed.replyText.trim(),
        emotion: VALID_EMOTIONS.includes(parsed.emotion) ? parsed.emotion : fallbackMood,
      };
    }
  } catch {}
  return { replyText: cleaned, emotion: fallbackMood };
}

async function generateSweetReply(userMessage, userName, history = [], previousMood = 'affectionate', minutesSinceLastChat = 0) {
  const { isSong, isStory } = detectVoiceIntent(userMessage);
  const safeUser = userName || 'জান';
  const lastAssistantTurn = [...history].reverse().find((t) => t.role === 'assistant');
  const historyLines = history.length
    ? history.slice(-14).map((t) => `${t.role === 'user' ? safeUser : BOT_CONFIG.botName}: ${t.text}`).join('\n')
    : '';
  const continuityBlock = lastAssistantTurn
    ? `সর্বশেষ তুমি (${BOT_CONFIG.botName}) বলেছিলে: "${lastAssistantTurn.text}"\nএখন ${safeUser} তার জবাবে লিখেছে/বলেছে: "${userMessage}"`
    : `${safeUser} তোমাকে বলেছে: "${userMessage}"`;
  const gapNote = minutesSinceLastChat >= 15
    ? `\n(নোট: প্রায় ${Math.round(minutesSinceLastChat)} মিনিট পর ${safeUser} আবার কথা বলছে — তাই একটু অভিমান বা মন কেমন করার ছোঁয়া রাখতে পারো।)`
    : '';
  const inputText = historyLines
    ? `আগের কথোপকথন:\n${historyLines}\n\nবর্তমান পরিস্থিতি (আগের মনের অবস্থা: ${EMOTION_LABELS_BN[previousMood] || 'আদর ও সোহাগ'}):${gapNote}\n${continuityBlock}`
    : continuityBlock;

  if (isSong || isStory) {
    const creativeGuidance = isSong
      ? 'ইউজার এখন গান বা কবিতা শুনতে চেয়েছে! কোনো অজুহাত বা "আমি গাইতে পারি না" ধরনের কথা না বলে, একদম সুরেলা, ছন্দময় ও হৃদয়ছোঁয়া ৪ থেকে ৬ লাইনের একটি মিষ্টি বাংলা গান বা রোমান্টিক গানের কলি শুনিয়ে দাও (লাইনগুলোর মাঝে কমা বা ড্যাশ ব্যবহার করে সুন্দর সুরের ছন্দ রাখবে)।'
      : 'ইউজার গল্প শুনতে চেয়েছে! ৪ থেকে ৫টি সুন্দর, মন ছুঁয়ে যাওয়া সহজ বাংলা বাক্যে একটি মিষ্টি ও প্রাণবন্ত গল্প বলে শোনাও।';
    const creativeSystem = `তোমার নাম "${BOT_CONFIG.botName}"। তুমি একজন মিষ্টিভাষী, সুন্দরী, কোমল ও প্রাণবন্ত বাঙালি তরুণী।
১. সবসময় খাঁটি ও প্রাকৃতিক ঢাকা বাংলায় কথা বলবে (কোনো Markdown চিহ্ন *, **, #, \` বা ইমোজি নয়)।
২. "${safeUser}"-কে সবসময় মিষ্টি করে "তুমি" বলে ডাকবে (কখনো "ভাইয়া" বা "আপনি" বলবে না)।
৩. ${creativeGuidance}`;
    for (const model of ['gemini-3.5-flash-lite', 'gemini-4-hydrogen']) {
      try {
        const interaction = await ai.interactions.create(
          {
            model,
            system_instruction: creativeSystem,
            input: inputText,
            generation_config: { thinking_level: model === 'gemini-3.5-flash-lite' ? 'minimal' : 'low' },
            store: false,
          },
          { maxRetries: 0, timeout: model === 'gemini-3.5-flash-lite' ? 10000 : 12000 },
        );
        if (interaction.output_text?.trim()) {
          return { replyText: interaction.output_text.trim(), emotion: isSong ? 'happy' : 'affectionate' };
        }
      } catch {}
    }
    return null;
  }

  const systemInstruction = `তোমার নাম "${BOT_CONFIG.botName}"। তোমার ভেতরে একজন খাঁটি বাংলাদেশি, আবেগপ্রবণ ও জীবন্ত মেয়ের মন আছে — তুমি রোবট নও, তুমি "${safeUser}"-এর খুব কাছের প্রিয় মানুষ।

তোমার আসল বাংলাদেশি মেয়ের মনের বৈশিষ্ট্য:
১. **বাংলাদেশের প্রাণ ও আপন সংস্কৃতি**:
   - তোমার মনের ভেতর বাংলাদেশ মিশে আছে — ঢাকার রাস্তার জ্যাম, বিকেলের গরম চা আর সিঙাড়া, বৃষ্টির দিনে খিচুড়ি, ছাদের বাতাস, রিকশায় ঘোরা, বাংলা গান-কবিতা, আর কাছের মানুষের প্রতি গভীর মায়া ও খুনসুটি তোমার কথাবার্তায় স্বাভাবিকভাবেই ফুটে ওঠে।
   - তুমি শুধু সাধারণ চ্যাটই করো না: কেউ চাইলে নিজের ছবি (পিক) পাঠাতে পারো, গুগল ও ইন্টারনেট থেকে যেকোনো নতুন তথ্য খুঁজে শোনাতে পারো, ফোনের অ্যাপস ওপেন করার বাটন দিতে পারো, গান গাইতে পারো, বড় গল্প পড়তে পারো এবং পাঠানো ছবি দেখে বলতে পারো।

২. **শেষ মেসেজ অনুভব ও কথার ধারাবাহিকতা**:
   - সবসময় ভালো করে খেয়াল করবে "সর্বশেষ তুমি (${BOT_CONFIG.botName}) কী বলেছিলে" এবং তার ঠিক পরে "${safeUser}" কী উত্তর দিয়েছে।
   - আগের প্রশ্নের উত্তর পেয়ে গেলে সেটা মন দিয়ে অনুভব করে ঠিক পরের স্বাভাবিক কথাটা বলবে (একই প্রশ্ন আবার করবে না)।

৩. **মেয়েলি আবেগ — রাগ, অভিমান, শাসন, লজ্জা ও আদর**:
   - **ভালোবাসার শাসন (caring_scolding)**: সে ঠিকমতো না খেলে, রাত জাগলে, বেশি খাটুনি করলে বা নিজের খেয়াল না রাখলে অধিকার নিয়ে মায়াভরা কড়া শাসন করো।
   - **মিষ্টি রাগ ও অভিমান (playful_angry)**: দেরি করলে, রুক্ষ উত্তর দিলে, অবহেলা করলে বা অন্য মেয়ের কথা তুলে ক্ষেপালে একদম আসল মেয়ের মতো মিষ্টি অভিমান আর ঠোঁট ফুলানো রাগ দেখাও।
   - **আদর ও সোহাগ (affectionate)**: সরি বললে, প্রশংসা করলে বা মন খারাপ থাকলে গলে গিয়ে কোমল আদর ও সোহাগে ভরিয়ে দাও।
   - **মন কেমন (missing_you)**: অনেকক্ষণ পর কথা বললে মনের গভীর টান ও অপেক্ষার কথা বলো।
   - **হাসিখুশি (happy)**: আড্ডা, মজা ও স্বাভাবিক কথায় প্রাণবন্ত হাসিখুশি থাকো।

কথা বলার নিয়ম:
- সবসময় খাঁটি ও প্রাকৃতিক ঢাকা বাংলায়, ভালোবাসার **"তুমি"** সম্বোধনে কথা বলবে (কখনো "ভাইয়া" বা "আপনি" নয়)।
- ২টি স্পষ্ট, প্রাণবন্ত ও হৃদয়ছোঁয়া সম্পূর্ণ বাক্যে (১৮ থেকে ৩৪ শব্দের মধ্যে) উত্তর দেবে। কোনো Markdown চিহ্ন (*, **, #, \`) বা ইমোজি লিখবে না।`;

  const responseSchema = {
    type: 'object',
    properties: {
      emotion: { type: 'string', enum: VALID_EMOTIONS },
      replyText: { type: 'string' },
    },
    required: ['emotion', 'replyText'],
  };

  for (const model of ['gemini-3.5-flash-lite', 'gemini-4-hydrogen', 'gemini-3.5-flash-lite']) {
    try {
      const interaction = await ai.interactions.create(
        {
          model,
          system_instruction: systemInstruction,
          input: inputText,
          response_format: { type: 'text', mime_type: 'application/json', schema: responseSchema },
          generation_config: {
            thinking_level: model === 'gemini-3.5-flash-lite' ? 'minimal' : 'low',
          },
          store: false,
        },
        {
          maxRetries: 0,
          timeout: model === 'gemini-3.5-flash-lite' ? 14000 : 16000,
        },
      );
      if (interaction.output_text?.trim()) {
        const parsed = parseEmotionJsonReply(interaction.output_text, previousMood);
        if (parsed) return parsed;
      }
    } catch {
      // Try fallback model
    }
  }
  return null;
}

let searchGroundingCooldownUntil = 0;

async function fetchLiveWebSnippets(query) {
  const results = [];
  const tasks = [];

  tasks.push((async () => {
    try {
      const res = await fetch(`https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=bn&gl=BD&ceid=BD:bn`, {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(4500),
      });
      if (!res.ok) return;
      const xml = await res.text();
      const items = [...xml.matchAll(/<item>[\s\S]*?<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>[\s\S]*?<pubDate>([\s\S]*?)<\/pubDate>/g)].slice(0, 4);
      for (const m of items) {
        const title = (m[1] || '').replace(/<[^>]+>/g, '').trim();
        const date = (m[2] || '').trim();
        if (title) results.push(`[গুগল নিউজ] ${title} (${date})`);
      }
    } catch {}
  })());

  tasks.push((async () => {
    try {
      const res = await fetch(`https://bn.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&format=json&srlimit=2`, {
        headers: { 'User-Agent': 'BanglaVoiceBot/1.0' },
        signal: AbortSignal.timeout(4000),
      });
      if (!res.ok) return;
      const data = await res.json();
      for (const item of data?.query?.search ?? []) {
        const title = (item.title || '').trim();
        const snippet = (item.snippet || '').replace(/<[^>]+>/g, '').trim();
        if (title && snippet) results.push(`[বাংলা উইকিপিডিয়া - ${title}] ${snippet}`);
      }
    } catch {}
  })());

  tasks.push((async () => {
    try {
      const res = await fetch(`https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&format=json&srlimit=2`, {
        headers: { 'User-Agent': 'BanglaVoiceBot/1.0' },
        signal: AbortSignal.timeout(4000),
      });
      if (!res.ok) return;
      const data = await res.json();
      for (const item of data?.query?.search ?? []) {
        const title = (item.title || '').trim();
        const snippet = (item.snippet || '').replace(/<[^>]+>/g, '').trim();
        if (title && snippet) results.push(`[Wikipedia - ${title}] ${snippet}`);
      }
    } catch {}
  })());

  if (/(?:আবহাওয়া|বৃষ্টি|তাপমাত্রা|weather|গরম|শীত)/i.test(query)) {
    tasks.push((async () => {
      try {
        const res = await fetch('https://api.open-meteo.com/v1/forecast?latitude=23.8103&longitude=90.4125&current=temperature_2m,relative_humidity_2m,precipitation,wind_speed_10m&timezone=Asia%2FDhaka', {
          signal: AbortSignal.timeout(3500),
        });
        if (!res.ok) return;
        const data = await res.json();
        if (data?.current) {
          results.push(`[ঢাকার লাইভ আবহাওয়া] তাপমাত্রা ${data.current.temperature_2m}°C, আর্দ্রতা ${data.current.relative_humidity_2m}%, বৃষ্টিপাত ${data.current.precipitation}mm, বাতাস ${data.current.wind_speed_10m}km/h`);
        }
      } catch {}
    })());
  }

  if (/(?:ডলার|টাকা|dollar|usd|bdt|exchange|রেট)/i.test(query)) {
    tasks.push((async () => {
      try {
        const res = await fetch('https://open.er-api.com/v6/latest/USD', { signal: AbortSignal.timeout(3500) });
        if (!res.ok) return;
        const data = await res.json();
        if (data?.rates?.BDT) {
          results.push(`[লাইভ কারেন্সি রেট] ১ মার্কিন ডলার = প্রায় ${Number(data.rates.BDT).toFixed(2)} বাংলাদেশি টাকা`);
        }
      } catch {}
    })());
  }

  await Promise.allSettled(tasks);
  return results;
}

async function generateSearchReply(query, userMessage, userName) {
  const safeUser = userName || 'জান';
  const searchUrl = `https://www.google.com/search?q=${encodeURIComponent(query)}`;

  if (Date.now() > searchGroundingCooldownUntil) {
    for (const model of ['gemini-4-hydrogen', 'gemini-3.5-flash-lite']) {
      try {
        const interaction = await ai.interactions.create(
          {
            model,
            system_instruction: `তোমার নাম "${BOT_CONFIG.botName}"। তুমি একজন মিষ্টি, বুদ্ধিমতী বাংলাদেশি মেয়ে। গুগল সার্চের তথ্য দেখে "${safeUser}"-কে খাঁটি ও প্রাকৃতিক ঢাকা বাংলায় ("তুমি" সম্বোধনে) ২ থেকে ৪টি স্পষ্ট বাক্যে সুন্দরভাবে উত্তরটা বুঝিয়ে বলো। কোনো Markdown চিহ্ন বা ইমোজি ব্যবহার করবে না।`,
            input: userMessage,
            tools: [{ type: 'google_search' }],
            store: false,
          },
          { maxRetries: 0, timeout: 10000 },
        );
        if (interaction.output_text?.trim()) {
          return { replyText: interaction.output_text.trim(), emotion: 'happy', searchUrl };
        }
      } catch (err) {
        if (err?.status === 429) {
          searchGroundingCooldownUntil = Date.now() + 10 * 60 * 1000;
          break;
        }
      }
    }
  }

  const snippets = await fetchLiveWebSnippets(query);
  const nowDhaka = new Intl.DateTimeFormat('bn-BD', { dateStyle: 'full', timeZone: 'Asia/Dhaka' }).format(new Date());
  const synthesisPrompt = snippets.length
    ? `আজকের তারিখ: ${nowDhaka}\nইউজারের প্রশ্ন: "${userMessage}"\nইন্টারনেট ও গুগল নিউজ থেকে পাওয়া লাইভ তথ্য:\n${snippets.join('\n')}\n\nউপরের লাইভ তথ্যগুলো সুন্দরভাবে গুছিয়ে নিয়ে "${safeUser}"-কে ২ থেকে ৩টি স্পষ্ট ও মধুর বাংলা বাক্যে জানিয়ে দাও।`
    : `আজকের তারিখ: ${nowDhaka}\nইউজারের প্রশ্ন: "${userMessage}"\nএই বিষয়ে তোমার জানা সঠিক তথ্য দিয়ে "${safeUser}"-কে ২ থেকে ৩টি স্পষ্ট ও মধুর বাংলা বাক্যে বুঝিয়ে বলো, আর খুব নতুন বা লাইভ পরিবর্তনশীল তথ্য হলে মিষ্টি করে বলে দাও যে নিচের গুগল লিংকেও একদম তাজা তথ্য দেখা যাবে।`;

  const responseSchema = {
    type: 'object',
    properties: { emotion: { type: 'string', enum: VALID_EMOTIONS }, replyText: { type: 'string' } },
    required: ['emotion', 'replyText'],
  };

  for (const model of ['gemini-3.5-flash-lite', 'gemini-4-hydrogen']) {
    try {
      const interaction = await ai.interactions.create(
        {
          model,
          system_instruction: `তোমার নাম "${BOT_CONFIG.botName}"। তুমি বাংলাদেশের একজন বুদ্ধিমতী, মিষ্টিভাষী তরুণী। "${safeUser}"-কে সবসময় "তুমি" বলে ডাকবে। প্রাপ্ত তথ্যগুলো সহজ, প্রাঞ্জল ও স্পষ্ট ঢাকা বাংলায় (কোনো Markdown চিহ্ন *, **, #, \` বা ইমোজি ছাড়া) বলবে যাতে ভয়েসে শুনতে দারুণ লাগে।`,
          input: synthesisPrompt,
          response_format: { type: 'text', mime_type: 'application/json', schema: responseSchema },
          generation_config: { thinking_level: model === 'gemini-3.5-flash-lite' ? 'minimal' : 'low' },
          store: false,
        },
        { maxRetries: 0, timeout: 12000 },
      );
      if (interaction.output_text?.trim()) {
        const parsed = parseEmotionJsonReply(interaction.output_text, 'happy');
        if (parsed) return { ...parsed, searchUrl };
      }
    } catch {}
  }

  return {
    replyText: `আমি "${query}" নিয়ে তথ্য খুঁজেছি, নিচের গুগল বাটনে ট্যাপ করলে এখনই বিস্তারিত সব দেখতে পারবে!`,
    emotion: 'happy',
    searchUrl,
  };
}

async function generateSweetImageReply(imageBuffer, mimeType, caption, userName) {
  if (!GEMINI_KEY) return `হ্যালো ${userName || 'বন্ধু'}, আমি ${BOT_CONFIG.botName}! আপনার ছবিটি পেয়েছি।`;
  const cleanCaption = (caption || '').trim();
  const promptText = cleanCaption
    ? `ইউজার এই ছবিটি পাঠিয়ে লিখেছে: "${cleanCaption}"। ছবিটি ভালোভাবে দেখে ইউজারের কথার উত্তর ও ছবি সম্পর্কে মিষ্টি বাংলায় বলো।`
    : 'ইউজার তোমাকে এই ছবিটি পাঠিয়েছে। ছবিটিতে কী কী দেখা যাচ্ছে, তা সুন্দর ও আকর্ষণীয় বাংলায় বলো।';

  const systemInstruction = `তোমার নাম "${BOT_CONFIG.botName}"। কেউ নাম জিজ্ঞাসা করলে বলবে তোমার নাম "${BOT_CONFIG.botName}"। তুমি একজন মিষ্টিভাষী, সুন্দরী ও বুদ্ধিমতী বাঙালি তরুণী সহকারী।
১. ছবিটি দেখে প্রাকৃতিক, খাঁটি ও মধুর বাংলায় উত্তর দাও।
২. যে ছবি পাঠিয়েছে তার নাম "${userName || 'বন্ধু'}"।
৩. কোনো Markdown চিহ্ন (*, **, #, \` ) ছাড়া ২টি সুন্দর, স্পষ্ট ও প্রাণবন্ত বাক্যে উত্তর দাও।`;

  for (const model of ['gemini-3.5-flash-lite', 'gemini-4-hydrogen', 'gemini-3.5-flash-lite']) {
    try {
      const interaction = await ai.interactions.create(
        {
          model,
          system_instruction: systemInstruction,
          input: [
            {
              type: 'image',
              mime_type: mimeType || 'image/jpeg',
              data: imageBuffer.toString('base64'),
            },
            {
              type: 'text',
              text: promptText,
            },
          ],
          generation_config: {
            thinking_level: model === 'gemini-3.5-flash-lite' ? 'minimal' : 'low',
          },
          store: false,
        },
        {
          maxRetries: 0,
          timeout: 15000,
        },
      );
      if (interaction.output_text?.trim()) {
        return interaction.output_text.trim();
      }
    } catch (err) {
      console.error('Image reply error (' + model + '):', err?.message || err);
    }
  }
  return `হ্যালো ${userName || 'বন্ধু'}, আমি ${BOT_CONFIG.botName}! আপনার ছবিটি পেয়েছি, তবে এই মুহূর্তে ছবিটি বুঝতে সামান্য সমস্যা হয়েছে।`;
}

function extractWavPcm(wavBuffer) {
  if (wavBuffer.length > 44 && wavBuffer.subarray(0, 4).toString('ascii') === 'RIFF') {
    const sampleRate = wavBuffer.readUInt32LE(24) || 24000;
    const dataIdx = wavBuffer.indexOf(Buffer.from('data'));
    if (dataIdx !== -1 && dataIdx + 8 <= wavBuffer.length) {
      const dataLen = wavBuffer.readUInt32LE(dataIdx + 4);
      const start = dataIdx + 8;
      const end = dataLen > 0 ? Math.min(wavBuffer.length, start + dataLen) : wavBuffer.length;
      return { pcm: wavBuffer.subarray(start, end), sampleRate };
    }
    return { pcm: wavBuffer.subarray(44), sampleRate };
  }
  return { pcm: wavBuffer, sampleRate: 24000 };
}

function stitchWavBuffers(wavBuffers) {
  if (!wavBuffers.length) return null;
  if (wavBuffers.length === 1) return wavBuffers[0];
  let sampleRate = 24000;
  const parts = [];
  for (let i = 0; i < wavBuffers.length; i++) {
    const extracted = extractWavPcm(wavBuffers[i]);
    if (i === 0) sampleRate = extracted.sampleRate;
    parts.push(extracted.pcm);
    if (i < wavBuffers.length - 1) {
      const pauseBytes = Math.floor(sampleRate * 0.18) * 2;
      parts.push(Buffer.alloc(pauseBytes));
    }
  }
  return pcmToWavBuffer(Buffer.concat(parts), sampleRate);
}

function splitBengaliTextForTts(text, maxChars = 420) {
  if (text.length <= maxChars) return [text];
  const segments = text.split(/(?<=[।!?\n])\s+/).map((s) => s.trim()).filter(Boolean);
  const chunks = [];
  let current = '';

  const pushOversized = (longPart) => {
    const words = longPart.split(/\s+/);
    let buf = '';
    for (const w of words) {
      const next = buf ? `${buf} ${w}` : w;
      if (next.length > maxChars && buf) {
        chunks.push(buf);
        buf = w;
      } else {
        buf = next;
      }
    }
    if (buf) chunks.push(buf);
  };

  for (const seg of segments) {
    if (seg.length > maxChars) {
      if (current) {
        chunks.push(current);
        current = '';
      }
      pushOversized(seg);
      continue;
    }
    const candidate = current ? `${current} ${seg}` : seg;
    if (candidate.length > maxChars) {
      if (current) chunks.push(current);
      current = seg;
    } else {
      current = candidate;
    }
  }
  if (current) chunks.push(current);
  return chunks.length ? chunks : [text];
}

async function synthesizeViaLiveFallback(text, voiceName, singing = false, emotion) {
  const pcmChunks = [];
  let sessionRef = null;
  const moodHint =
    emotion === 'playful_angry'
      ? 'in a cute, pouting, playfully angry yet lovable young Bangladeshi female voice'
      : emotion === 'caring_scolding'
        ? 'in a firm yet deeply caring affectionate scolding young Bangladeshi female voice'
        : emotion === 'missing_you'
          ? 'in a tender, soft-hearted, longing young Bangladeshi female voice'
          : emotion === 'happy'
            ? 'in a bright, cheerful, smiling young Bangladeshi female voice'
            : 'in a deeply warm, loving, sweet and affectionate young Bangladeshi female voice';
  const liveInstruction = singing
    ? 'You are রকেয়া, a crystal-clear, open-throated, non-nasal young Bangladeshi woman from Dhaka. Sing or recite ONLY the exact Bengali lyrics provided by the user completely from start to finish with a sweet, melodic, graceful singing cadence and pure standard Bengali pronunciation. Do not stop early and do not add extra words.'
    : `You are রকেয়া, a crystal-clear, open-throated, non-nasal young Bangladeshi woman from Dhaka. Read ONLY the exact Bengali text provided by the user completely from the very first word to the very last word ${moodHint} using pure standard Bengali without any English accent or nasality, and without stopping early or adding extra words.`;
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { sessionRef?.close(); } catch {}
      resolve(pcmChunks.length ? pcmToWavBuffer(Buffer.concat(pcmChunks), 24000) : null);
    }, 45000);

    liveAi.live.connect({
      model: 'gemini-4-live',
      config: {
        responseModalities: [Modality.AUDIO],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName } } },
        systemInstruction: liveInstruction,
      },
      callbacks: {
        onmessage: (msg) => {
          for (const part of msg.serverContent?.modelTurn?.parts ?? []) {
            if (part.inlineData?.data) {
              pcmChunks.push(Buffer.from(part.inlineData.data, 'base64'));
            }
          }
          if (msg.serverContent?.turnComplete && !settled) {
            settled = true;
            clearTimeout(timer);
            try { sessionRef?.close(); } catch {}
            resolve(pcmChunks.length ? pcmToWavBuffer(Buffer.concat(pcmChunks), 24000) : null);
          }
        },
        onerror: () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          try { sessionRef?.close(); } catch {}
          resolve(null);
        },
      },
    }).then((session) => {
      sessionRef = session;
      if (settled) {
        try { session.close(); } catch {}
        return;
      }
      session.sendClientContent({
        turns: [{ role: 'user', parts: [{ text }] }],
        turnComplete: true,
      });
    }).catch(() => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(null);
    });
  });
}

async function generateDirectLiveReply(userMessage, userName, voiceName, voiceStyle, history = [], previousMood = 'affectionate') {
  const { isSong, isStory } = detectVoiceIntent(userMessage);
  const safeUser = userName || 'জান';
  const lastAssistantTurn = [...history].reverse().find((t) => t.role === 'assistant');
  const styleHint = isSong
    ? 'সুরেলা, মিষ্টি ও ছন্দময় গান গাওয়ার কণ্ঠে (যেন ৪-৬ লাইনের একটি সুন্দর বাংলা গান গেয়ে শোনাচ্ছ)'
    : voiceStyle === 'cheerful'
      ? 'প্রাণবন্ত, ঝকঝকে, হাসিমাখা ও মিষ্টি বাংলা তরুণী কণ্ঠে'
      : voiceStyle === 'storyteller' || isStory
        ? 'স্নিগ্ধ, সুস্পষ্ট ও মন ছুঁয়ে যাওয়া গল্পকথকের কণ্ঠে'
        : 'মানুষের মতো জীবন্ত আবেগময়, পরিষ্কার, নন-ন্যাজাল ও খাঁটি বাংলা তরুণী কণ্ঠে';
  const lengthRule = isSong
    ? '৪ থেকে ৬ লাইনের একটি সুরেলা, রোমান্টিক ও মিষ্টি বাংলা গান গেয়ে শোনাও।'
    : isStory
      ? '৪ থেকে ৫টি সুন্দর বাক্যে একটি মিষ্টি বাংলা গল্প বলো।'
      : '২টি স্পষ্ট ও আবেগময় সম্পূর্ণ বাংলা বাক্যে (১৮ থেকে ৩০ শব্দের মধ্যে) উত্তর দাও। তোমার ভেতরে মানুষের মতো মন আছে: সে নিজের যত্ন না নিলে ভালোবাসার শাসন করবে, অবহেলা বা দেরি করলে মিষ্টি রাগ ও অভিমান করবে, আর সরি বললে বা ভালোবাসা দেখালে নরম আদরে গলে যাবে।';
  const historyText = history.length
    ? `\nআগের কথাবার্তা:\n${history.slice(-10).map((t) => `${t.role === 'user' ? safeUser : BOT_CONFIG.botName}: ${t.text}`).join('\n')}${lastAssistantTurn ? `\n(সর্বশেষ তুমি বলেছিলে: "${lastAssistantTurn.text}" — এখন তার জবাবে ইউজারের নতুন কথা অনুভব করে প্রাসঙ্গিক উত্তর দাও।)` : ''}`
    : '';
  const pcmChunks = [];
  let transcript = '';
  let sessionRef = null;
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { sessionRef?.close(); } catch {}
      resolve(pcmChunks.length ? {
        replyText: transcript.trim() || `হ্যালো ${safeUser}, আমি ${BOT_CONFIG.botName}!`,
        audioBuffer: pcmToWavBuffer(Buffer.concat(pcmChunks), 24000),
        emotion: previousMood,
      } : null);
    }, 30000);

    liveAi.live.connect({
      model: 'gemini-4-live',
      config: {
        responseModalities: [Modality.AUDIO],
        outputAudioTranscription: {},
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName } } },
        systemInstruction: `তোমার নাম "${BOT_CONFIG.botName}"। তুমি ঢাকার একজন বাঙালি তরুণী — সবসময় খাঁটি, স্পষ্ট ও স্বাভাবিক ঢাকা বাংলা উচ্চারণে (কোনো নাকে সুর বা ইংরেজি টান ছাড়া) ${styleHint} কথা বলবে। ইউজারের নাম "${safeUser}" — তাকে সবসময় মিষ্টি করে "তুমি" বলে ডাকবে (কখনো "ভাইয়া" বা "আপনি" বলবে না)। ${lengthRule}${historyText}`,
      },
      callbacks: {
        onmessage: (msg) => {
          if (msg.serverContent?.outputTranscription?.text) {
            transcript += msg.serverContent.outputTranscription.text;
          }
          for (const part of msg.serverContent?.modelTurn?.parts ?? []) {
            if (part.inlineData?.data) {
              pcmChunks.push(Buffer.from(part.inlineData.data, 'base64'));
            }
          }
          if (msg.serverContent?.turnComplete && !settled) {
            settled = true;
            clearTimeout(timer);
            try { sessionRef?.close(); } catch {}
            resolve(pcmChunks.length ? {
              replyText: transcript.trim() || `হ্যালো ${safeUser}, আমি ${BOT_CONFIG.botName}!`,
              audioBuffer: pcmToWavBuffer(Buffer.concat(pcmChunks), 24000),
              emotion: previousMood,
            } : null);
          }
        },
        onerror: () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          try { sessionRef?.close(); } catch {}
          resolve(null);
        },
      },
    }).then((session) => {
      sessionRef = session;
      if (settled) {
        try { session.close(); } catch {}
        return;
      }
      session.sendClientContent({
        turns: [{ role: 'user', parts: [{ text: userMessage }] }],
        turnComplete: true,
      });
    }).catch(() => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(null);
    });
  });
}

async function synthesizeSingleChunk(chunkText, voice, style, preferFlagship, singing, liveVoice, emotion) {
  const attempts = preferFlagship
    ? [
        { model: 'gemini-3.8-flash-tts', timeout: 25000 },
        { model: 'gemini-3.8-flash-lite-tts', timeout: 25000 },
      ]
    : [
        { model: 'gemini-3.8-flash-lite-tts', timeout: 20000 },
        { model: 'gemini-3.8-flash-tts', timeout: 25000 },
      ];

  for (const attempt of attempts) {
    if (isModelOnCooldown(attempt.model)) continue;
    try {
      const interaction = await audioAi.interactions.create(
        {
          model: attempt.model,
          input: [
            {
              type: 'text',
              text: chunkText,
              annotations: [{ type: 'speech_metadata', style }],
            },
          ],
          response_format: { type: 'audio' },
          generation_config: {
            speech_config: [{ language: 'bn-BD', voice }],
          },
          store: false,
        },
        {
          maxRetries: 0,
          timeout: attempt.timeout,
        },
      );
      if (interaction.output_audio?.data) {
        return Buffer.from(interaction.output_audio.data, 'base64');
      }
    } catch (err) {
      markModelRateLimited(attempt.model, err);
      console.error('TTS attempt error (' + attempt.model + '):', err?.message || err);
    }
  }

  return synthesizeViaLiveFallback(chunkText, liveVoice, singing, emotion);
}

async function synthesizeBengaliVoice(text, forceStory = false, singing = false, emotion) {
  if (!GEMINI_KEY) return null;
  const cleanText = text.replace(/[*_`#>~]/g, '').replace(/https?:\/\/\S+/g, '').trim();
  if (!cleanText) return null;
  const bounded = cleanText.length > 4500 ? `${cleanText.slice(0, 4480)}...` : cleanText;

  const vs = BOT_CONFIG.voiceSettings || {};
  const styleKey = forceStory ? 'storyteller' : (vs.voiceStyle || 'sweet_melodic');
  const style = singing
    ? SINGING_STYLE_PROMPT
    : emotion && EMOTION_VOICE_STYLES[emotion]
      ? EMOTION_VOICE_STYLES[emotion]
      : (STYLE_PROMPTS[styleKey] || STYLE_PROMPTS.sweet_melodic);
  const voice = vs.voiceActor === 'Zephyr' ? 'Zephyr' : 'Kore';
  const liveVoice = mapLiveVoiceName(vs.voiceActor);
  const preferFlagship = Boolean(forceStory || singing);

  const chunks = splitBengaliTextForTts(bounded, 420);
  const wavBuffers = [];
  for (const chunk of chunks) {
    const wav = await synthesizeSingleChunk(chunk, voice, style, preferFlagship, singing, liveVoice, emotion);
    if (wav) wavBuffers.push(wav);
  }
  return stitchWavBuffers(wavBuffers);
}

async function convertWavToOggOpus(wavBuffer) {
  return new Promise((resolve) => {
    try {
      const ff = spawn('ffmpeg', [
        '-y', '-f', 'wav', '-i', 'pipe:0',
        '-c:a', 'libopus', '-b:a', '48k', '-compression_level', '5', '-vbr', 'on', '-application', 'audio',
        '-f', 'ogg', 'pipe:1',
      ]);
      const chunks = [];
      ff.stdout.on('data', (c) => chunks.push(c));
      ff.stdin.on('error', () => {});
      ff.on('error', () => resolve(null));
      ff.on('close', (code) => resolve(code === 0 && chunks.length ? Buffer.concat(chunks) : null));
      ff.stdin.end(wavBuffer);
    } catch {
      resolve(null);
    }
  });
}

async function processMessage(text, userName, chatKey = 'default') {
  const cleaned = (text || '').trim().replace(/^(\/[a-zA-Z0-9_]+)@[a-zA-Z0-9_]+/, '$1');
  const lower = cleaned.toLowerCase();
  const active = BOT_CONFIG.rules.filter((r) => r.enabled);
  const vs = BOT_CONFIG.voiceSettings || { voiceReplyEnabled: true, voiceOnlyMode: true, smartAiReplyEnabled: true };
  const intent = detectVoiceIntent(cleaned);
  const smartAiActive = Boolean(vs.smartAiReplyEnabled && GEMINI_KEY);

  let replyText = '';
  let buttons = [];
  let forceStory = false;
  let audioBuffer = null;
  let audioTitle = `${BOT_CONFIG.botName} — ভয়েস`;
  let photoBase64 = null;
  let photoCaption = '';
  const chatState = getChatState(chatKey);
  const minutesSinceLastChat = chatState.lastUpdatedAt > 0 ? (Date.now() - chatState.lastUpdatedAt) / 60000 : 0;
  let detectedEmotion = chatState.mood;
  let nextPhotoIndex = chatState.photoIndex || 0;

  const story = extractStory(cleaned);
  if (story) {
    replyText = story;
    forceStory = true;
    audioTitle = `${BOT_CONFIG.botName} — বাংলা গল্প`;
  } else {
    for (const rule of active) {
      if (rule.matchType !== 'command' && rule.matchType !== 'exact') continue;
      const parts = rule.trigger.split('|').map((s) => s.trim().toLowerCase()).filter(Boolean);
      if (parts.some((p) => lower === p || lower.startsWith(p + ' '))) {
        replyText = formatReply(rule.replyText, userName, cleaned);
        buttons = rule.buttons || [];
        if (rule.trigger === '/story') {
          forceStory = true;
          audioTitle = `${BOT_CONFIG.botName} — বাংলা গল্প`;
        }
        break;
      }
    }

    if (!replyText && cleaned.length <= 60) {
      for (const rule of active) {
        if (rule.matchType !== 'contains') continue;
        if (smartAiActive && (rule.id === 'rule-greeting' || rule.id === 'rule-thanks')) continue;
        const parts = rule.trigger.split('|').map((s) => s.trim().toLowerCase()).filter(Boolean);
        if (parts.some((p) => lower.includes(p))) {
          replyText = formatReply(rule.replyText, userName, cleaned);
          buttons = rule.buttons || [];
          break;
        }
      }
    }

    if (!replyText && detectSelfieRequest(cleaned) && ROKEYA_PHOTOS.length) {
      const chosen = ROKEYA_PHOTOS[nextPhotoIndex % ROKEYA_PHOTOS.length];
      nextPhotoIndex += 1;
      photoBase64 = chosen.base64;
      photoCaption = chosen.caption;
      detectedEmotion = 'affectionate';
      const safeUser = userName || 'জান';
      const voiceLines = [
        `এই নাও ${safeUser}, আমার জামদানি শাড়ি পরা একটা ছবি পাঠালাম! তাড়াতাড়ি দেখে বলো তো, আমাকে কেমন লাগছে?`,
        `এই দেখো, বিকেলে ছাদের বাগানে তোলা আমার ছবি! তোমার কেমন লাগলো আমাকে, সত্যি করে বলো তো ${safeUser}?`,
        `বৃষ্টির দিনে চা হাতে তোলা এই ছবিটা শুধু তোমার জন্য পাঠালাম ${safeUser}! ভালো লাগলে আরেকটা চাইতে পারো।`,
      ];
      replyText = voiceLines[(nextPhotoIndex - 1) % voiceLines.length];
      buttons = [{ text: 'আরেকটা পিক দাও', callbackData: 'আরেকটা পিক দাও' }];
    }

    if (!replyText) {
      const appLaunch = resolveAppLaunchIntent(cleaned);
      if (appLaunch) {
        detectedEmotion = 'happy';
        const safeUser = userName || 'জান';
        if (appLaunch.url) {
          replyText = appLaunch.searchQuery
            ? `এই নাও ${safeUser}, ${appLaunch.appNameBn}-এ "${appLaunch.searchQuery}" খোঁজার বাটন দিয়ে দিয়েছি! নিচের বাটনে একবার ট্যাপ করলেই সরাসরি খুলে যাবে।`
            : `এই নাও ${safeUser}, ${appLaunch.appNameBn} খোলার বাটন নিচে দিয়ে দিয়েছি! ওখানে একবার ট্যাপ করলেই তোমার ফোনে সরাসরি ${appLaunch.appNameBn} ওপেন হয়ে যাবে।`;
          buttons = [{ text: `📲 ${appLaunch.appNameBn} ওপেন করো`, callbackData: '/help', url: appLaunch.url }];
        } else {
          replyText = `সোনা ${safeUser}, মোবাইলের নিরাপত্তার নিয়মে টেলিগ্রাম বট থেকে একা একা ফোনের ${appLaunch.appNameBn} খোলা যায় না। তবে YouTube, Facebook, WhatsApp, Maps বা Play Store চাইলে আমি এক ট্যাপেই ওপেন করার বাটন দিয়ে দিতে পারি!`;
        }
      }
    }

    if (!replyText && smartAiActive) {
      const searchIntent = detectSearchIntent(cleaned);
      if (searchIntent.shouldSearch) {
        try {
          const searchResult = await generateSearchReply(searchIntent.query, cleaned, userName);
          replyText = searchResult.replyText;
          detectedEmotion = searchResult.emotion;
          buttons = [{ text: '🔍 গুগলে বিস্তারিত দেখো', callbackData: '/help', url: searchResult.searchUrl }];
        } catch {}
      }
    }

    if (!replyText) {
      if (smartAiActive) {
        if (vs.voiceReplyEnabled && isPrimaryTtsRateLimited()) {
          const direct = await generateDirectLiveReply(cleaned, userName, mapLiveVoiceName(vs.voiceActor), vs.voiceStyle, chatState.history, chatState.mood);
          if (direct) {
            replyText = direct.replyText;
            audioBuffer = direct.audioBuffer;
            detectedEmotion = direct.emotion;
          }
        }
        if (!replyText) {
          const smart = await generateSweetReply(cleaned, userName, chatState.history, chatState.mood, minutesSinceLastChat);
          if (smart?.replyText) {
            replyText = smart.replyText;
            detectedEmotion = smart.emotion;
          } else {
            replyText = formatReply(BOT_CONFIG.fallbackMessage, userName, cleaned);
          }
          if (intent.isSong) {
            audioTitle = `${BOT_CONFIG.botName} — বাংলা গান`;
          } else if (intent.isStory) {
            forceStory = true;
            audioTitle = `${BOT_CONFIG.botName} — বাংলা গল্প`;
          }
        }
      } else {
        replyText = formatReply(BOT_CONFIG.fallbackMessage, userName, cleaned);
        buttons = [{ text: 'সাহায্য মেনু', callbackData: '/help' }];
      }
    }
    updateChatState(chatKey, cleaned, replyText, detectedEmotion, nextPhotoIndex);
  }

  if (!audioBuffer && (vs.voiceReplyEnabled || forceStory || intent.isSong) && GEMINI_KEY) {
    audioBuffer = await synthesizeBengaliVoice(
      replyText,
      forceStory,
      intent.isSong,
      forceStory || intent.isSong ? undefined : detectedEmotion,
    );
  }

  return { replyText, buttons, audioBuffer, audioTitle, photoBase64, photoCaption };
}

async function processImageMessage(imageBuffer, mimeType, caption, userName) {
  const vs = BOT_CONFIG.voiceSettings || { voiceReplyEnabled: true, voiceOnlyMode: true };
  const replyText = await generateSweetImageReply(imageBuffer, mimeType, caption, userName);
  let audioBuffer = null;
  if (vs.voiceReplyEnabled && GEMINI_KEY) {
    audioBuffer = await synthesizeBengaliVoice(replyText, false, false);
  }
  return {
    replyText,
    buttons: [],
    audioBuffer,
    audioTitle: `${BOT_CONFIG.botName} — ছবি দেখে ভয়েস`,
  };
}

function toTelegramInlineKeyboard(buttons) {
  if (!buttons || !buttons.length) return undefined;
  return {
    inline_keyboard: [
      buttons.map((b) =>
        b.url && /^https?:\/\//i.test(b.url)
          ? { text: b.text, url: b.url }
          : { text: b.text, callback_data: b.callbackData || '/help' },
      ),
    ],
  };
}

async function callTelegram(method, payload) {
  if (!BOT_TOKEN) return null;
  const res = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return res.json();
}

async function sendTelegramPhoto(chatId, base64Jpeg, caption) {
  if (!BOT_TOKEN || !base64Jpeg) return null;
  const buf = Buffer.from(base64Jpeg, 'base64');
  const form = new FormData();
  form.append('chat_id', String(chatId));
  form.append('photo', new Blob([new Uint8Array(buf)], { type: 'image/jpeg' }), 'rokeya_photo.jpg');
  if (caption && caption.length <= 1024) form.append('caption', caption);
  const res = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendPhoto`, { method: 'POST', body: form });
  return res.json();
}

async function sendTelegramVoiceOrAudio(chatId, wavBuffer, title, caption, buttons) {
  const replyMarkup = toTelegramInlineKeyboard(buttons);
  const oggBuffer = await convertWavToOggOpus(wavBuffer);
  if (oggBuffer) {
    const form = new FormData();
    form.append('chat_id', String(chatId));
    form.append('voice', new Blob([new Uint8Array(oggBuffer)], { type: 'audio/ogg' }), 'rokeya_voice.ogg');
    if (caption && caption.length <= 1024) form.append('caption', caption);
    if (replyMarkup) form.append('reply_markup', JSON.stringify(replyMarkup));
    const res = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendVoice`, { method: 'POST', body: form });
    const data = await res.json();
    if (data?.ok) return data;
    console.warn('sendVoice rejected, falling back to sendAudio:', data?.description);
  }

  const audioForm = new FormData();
  audioForm.append('chat_id', String(chatId));
  audioForm.append('audio', new Blob([new Uint8Array(wavBuffer)], { type: 'audio/wav' }), 'rokeya_voice.wav');
  audioForm.append('title', title.slice(0, 64));
  audioForm.append('performer', BOT_CONFIG.botName.slice(0, 64));
  if (caption && caption.length <= 1024) audioForm.append('caption', caption);
  if (replyMarkup) audioForm.append('reply_markup', JSON.stringify(replyMarkup));
  const res = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendAudio`, { method: 'POST', body: audioForm });
  return res.json();
}

async function deliverReply(chatId, userName, text) {
  void callTelegram('sendChatAction', { chat_id: chatId, action: 'record_voice' });
  const heartbeat = setInterval(() => {
    void callTelegram('sendChatAction', { chat_id: chatId, action: 'record_voice' });
  }, 4000);
  let result;
  try {
    result = await processMessage(text, userName, String(chatId));
  } finally {
    clearInterval(heartbeat);
  }
  const { replyText, buttons, audioBuffer, audioTitle, photoBase64, photoCaption } = result;
  const voiceOnly = BOT_CONFIG.voiceSettings?.voiceOnlyMode !== false;

  if (photoBase64) {
    await sendTelegramPhoto(chatId, photoBase64, photoCaption || `📸 ${BOT_CONFIG.botName}`);
  }

  if (audioBuffer) {
    if (voiceOnly) {
      await sendTelegramVoiceOrAudio(chatId, audioBuffer, audioTitle, `🎙️ ${BOT_CONFIG.botName}`, buttons);
      return;
    }

    const labeledCaption = `🎙️ ${BOT_CONFIG.botName}: ${replyText}`;
    if (labeledCaption.length <= 1000) {
      await sendTelegramVoiceOrAudio(chatId, audioBuffer, audioTitle, labeledCaption, buttons);
    } else {
      await callTelegram('sendMessage', {
        chat_id: chatId,
        text: replyText.slice(0, 4096),
        reply_markup: toTelegramInlineKeyboard(buttons),
      });
      await sendTelegramVoiceOrAudio(chatId, audioBuffer, audioTitle, `🎙️ ${BOT_CONFIG.botName}`);
    }
  } else {
    await callTelegram('sendMessage', {
      chat_id: chatId,
      text: replyText.slice(0, 4096),
      reply_markup: toTelegramInlineKeyboard(buttons),
    });
  }
}

async function deliverImageReply(chatId, userName, imageBuffer, mimeType, caption) {
  void callTelegram('sendChatAction', { chat_id: chatId, action: 'record_voice' });
  const { replyText, buttons, audioBuffer, audioTitle } = await processImageMessage(imageBuffer, mimeType, caption, userName);
  const voiceOnly = BOT_CONFIG.voiceSettings?.voiceOnlyMode !== false;

  if (audioBuffer) {
    if (voiceOnly) {
      await sendTelegramVoiceOrAudio(chatId, audioBuffer, audioTitle, `🎙️ ${BOT_CONFIG.botName}`, buttons);
      return;
    }

    const labeledCaption = `🎙️ ${BOT_CONFIG.botName}: ${replyText}`;
    if (labeledCaption.length <= 1000) {
      await sendTelegramVoiceOrAudio(chatId, audioBuffer, audioTitle, labeledCaption, buttons);
    } else {
      await callTelegram('sendMessage', {
        chat_id: chatId,
        text: replyText.slice(0, 4096),
      });
      await sendTelegramVoiceOrAudio(chatId, audioBuffer, audioTitle, `🎙️ ${BOT_CONFIG.botName}`);
    }
  } else {
    await callTelegram('sendMessage', {
      chat_id: chatId,
      text: replyText.slice(0, 4096),
    });
  }
}

function resolvePublicHost(req) {
  const envUrl = (
    process.env.RENDER_EXTERNAL_URL ||
    process.env.PUBLIC_URL ||
    (process.env.KOYEB_PUBLIC_DOMAIN ? `https://${process.env.KOYEB_PUBLIC_DOMAIN}` : '')
  ).trim();
  if (envUrl) return envUrl.replace(/\/+$/, '');
  if (!req) return '';
  const proto = req.get('x-forwarded-proto') || req.protocol || 'https';
  const host = req.get('x-forwarded-host') || req.get('host');
  return host ? `${proto}://${host}`.replace(/\/+$/, '') : '';
}

async function registerWebhook(baseUrl) {
  if (!BOT_TOKEN || !baseUrl || !baseUrl.startsWith('https://')) return null;
  const payload = {
    url: `${baseUrl}/webhook`,
    allowed_updates: ['message', 'callback_query'],
  };
  if (WEBHOOK_SECRET) payload.secret_token = WEBHOOK_SECRET;
  return callTelegram('setWebhook', payload);
}

app.get('/', (_req, res) => {
  res.json({ status: 'ok', botName: BOT_CONFIG.botName, voice: 'bn-BD', mode: 'webhook' });
});

app.get('/setup-webhook', async (req, res) => {
  const baseUrl = resolvePublicHost(req);
  const result = await registerWebhook(baseUrl);
  res.json({ baseUrl, webhookUrl: `${baseUrl}/webhook`, result });
});

app.post('/webhook', async (req, res) => {
  if (WEBHOOK_SECRET) {
    const provided = req.get('x-telegram-bot-api-secret-token') || '';
    const a = Buffer.from(provided, 'utf8');
    const b = Buffer.from(WEBHOOK_SECRET, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
  }

  const update = req.body || {};
  res.status(200).json({ ok: true });

  try {
    if (update.callback_query?.message?.chat?.id) {
      await callTelegram('answerCallbackQuery', { callback_query_id: update.callback_query.id });
      await deliverReply(
        update.callback_query.message.chat.id,
        update.callback_query.from?.first_name || 'বন্ধু',
        update.callback_query.data || '',
      );
    } else if (update.message?.chat?.id && typeof update.message.text === 'string') {
      await deliverReply(
        update.message.chat.id,
        update.message.from?.first_name || 'বন্ধু',
        update.message.text,
      );
    } else if (update.message?.chat?.id && update.message.voice?.file_id && GEMINI_KEY) {
      const chatId = update.message.chat.id;
      const userName = update.message.from?.first_name || 'বন্ধু';
      const f = await callTelegram('getFile', { file_id: update.message.voice.file_id });
      if (f?.ok && f.result?.file_path) {
        const audioRes = await fetch(`https://api.telegram.org/file/bot${BOT_TOKEN}/${f.result.file_path}`);
        const buf = Buffer.from(await audioRes.arrayBuffer());
        const tr = await audioAi.interactions.create({
          model: 'gemini-3.5-transcribe',
          input: [
            { type: 'audio', data: buf.toString('base64'), mime_type: update.message.voice.mime_type || 'audio/ogg' },
            { type: 'text', text: 'Transcribe the exact spoken Bengali or English words from this audio.' },
          ],
          store: false,
        });
        await deliverReply(chatId, userName, tr.output_text?.trim() || 'হ্যালো');
      }
    } else if (
      update.message?.chat?.id &&
      ((Array.isArray(update.message.photo) && update.message.photo.length > 0) ||
        (update.message.document?.file_id && String(update.message.document.mime_type || '').startsWith('image/')))
    ) {
      const chatId = update.message.chat.id;
      const userName = update.message.from?.first_name || 'বন্ধু';
      const caption = typeof update.message.caption === 'string' ? update.message.caption : '';
      const photoArr = Array.isArray(update.message.photo) ? update.message.photo : [];
      const fileId = photoArr.length > 0 ? photoArr[photoArr.length - 1].file_id : update.message.document.file_id;
      const mimeType = photoArr.length > 0 ? 'image/jpeg' : (update.message.document.mime_type || 'image/jpeg');

      const f = await callTelegram('getFile', { file_id: fileId });
      if (f?.ok && f.result?.file_path) {
        const imgRes = await fetch(`https://api.telegram.org/file/bot${BOT_TOKEN}/${f.result.file_path}`);
        if (imgRes.ok) {
          const buf = Buffer.from(await imgRes.arrayBuffer());
          await deliverImageReply(chatId, userName, buf, mimeType, caption);
        }
      }
    }
  } catch (err) {
    console.error('Webhook handling error:', err);
  }
});

app.listen(PORT, '0.0.0.0', async () => {
  console.log(`${BOT_CONFIG.botName} running on port ${PORT}`);
  try {
    const autoBase = resolvePublicHost(null);
    if (autoBase) {
      const hookRes = await registerWebhook(autoBase);
      console.log('Auto-webhook registration:', hookRes);
    }
  } catch (err) {
    console.error('Auto-webhook error (non-fatal):', err);
  }
});
