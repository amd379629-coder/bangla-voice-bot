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
  return chatStateMap.get(String(chatKey || 'default')) || { history: [], mood: 'affectionate', lastUpdatedAt: 0, photoIndex: 0, sentPhotoIds: [] };
}
function updateChatState(chatKey, userText, assistantText, mood, photoIndex, sentPhotoIds) {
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
    sentPhotoIds: Array.isArray(sentPhotoIds) ? sentPhotoIds : existing.sentPhotoIds || [],
  });
  if (chatStateMap.size > 250) {
    const oldest = chatStateMap.keys().next().value;
    if (oldest) chatStateMap.delete(oldest);
  }
  try {
    fs.writeFileSync(MEMORY_FILE, JSON.stringify(Object.fromEntries(chatStateMap.entries())), 'utf-8');
  } catch {}
}

const ROKEYA_PHOTOS = [{"id":"romantic-rose","caption":"গোলাপ হাতে রোদমাখা জানালায় তোমার জন্য তোলা আমার ছবি 🌹🥰","base64":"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"},{"id":"romantic-balcony","caption":"সন্ধ্যায় ব্যালকনিতে আলো-আঁধারির মাঝে শুধু তোমার কথা ভাবতে ভাবতে তোলা ছবি ✨💕","base64":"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"},{"id":"romantic-rain-tea","caption":"বৃষ্টির দিনে গরম চা হাতে জানালার পাশে বসে তোলা আমার আদুরে ছবি ☕🌧️💛","base64":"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"},{"id":"romantic-rooftop-saree","caption":"বিকেলের সোনালি রোদে ছাদের ফুলের পাশে শাড়ি পরে তোমার জন্য তোলা ছবি 🌸❤️","base64":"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"}];

function detectVoiceIntent(message) {
  const isSong = /(?:গান|গাইতে|গাইবেন|গীত|সুর|সঙ্গীত|সংগীত|কবিতা|শায়েরি|\bsong\b|\bsing\b)/i.test(message || '');
  const isStory = !isSong && /(?:গল্প|কাহিনী|কাহিনি|রূপকথা|\bstory\b|বিস্তারিত)/i.test(message || '');
  return { isSong, isStory };
}

function detectSelfieRequest(message) {
  const text = (message || '').trim();
  if (!text) return false;
  if (/(?:আমার\s*(?:ছবি|পিক|ফটো)|এডিট|এই\s*ছবি)/i.test(text)) return false;
  const hasExplicitSelfieRef =
    /(?:তোমার|তুমার|আপনার|নিজের|তোর|রকেয়ার?)\s*(?:আরো?\s*একটা\s*|আরেকটা\s*|একটা\s*|নতুন\s*|সুন্দর\s*|রোমান্টিক\s*)?(?:পিক|ছবি|ফটো|সেলফি|চেহারা|pic|photo|selfie|picture)/i.test(text) ||
    /(?:তুমি|তুই)\s*কেমন\s*দেখতে|তোমাকে\s*কেমন\s*দেখতে|তোমার\s*চেহারা/i.test(text) ||
    /সুন্দরী?\s*(?:মেয়ের|মেয়ে)\s*(?:পিক|ছবি|ফটো|pic|photo)/i.test(text);
  if (hasExplicitSelfieRef) return true;
  return /^(?:আমাকে\s*)?(?:একটা|আরো?\s*একটা|আরেকটা|কোনো)?\s*(?:পিক|ছবি|ফটো|সেলফি|pic|photo|selfie|picture)\s*(?:দেও|দাও|দিও|পাঠাও|দেখাও|দিতে\s*পারো)?[?.!।]*$/i.test(text);
}

function detectTopicPhotoRequest(message) {
  const text = (message || '').trim();
  if (!text || detectSelfieRequest(text)) return false;
  if (/(?:আমার\s*(?:ছবি|পিক|ফটো)|এডিট|এই\s*ছবি)/i.test(text)) return false;
  const mentionsPhoto = /(?:পিক|ছবি|ফটো|স্ন্যাপ|\bpic\b|\bphoto\b|\bpicture\b|\bimage\b)/i.test(text);
  const hasRequestVerb = /(?:দেও|দাও|দিও|পাঠাও|দেখাও|চাই|দিন|বানিয়ে|তৈরি\s*করে|রান্না\s*করে|দিতে|give|send|show|make)/i.test(text);
  return mentionsPhoto && hasRequestVerb;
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

async function normalizeImageToBase64Jpeg(buf) {
  if (!buf || buf.length < 3000) return null;
  return new Promise((resolve) => {
    try {
      const ff = spawn('ffmpeg', [
        '-y', '-i', 'pipe:0', '-frames:v', '1',
        '-vf', "scale='min(640,iw)':-1", '-q:v', '6', '-f', 'image2', 'pipe:1',
      ]);
      const chunks = [];
      ff.stdout.on('data', (c) => chunks.push(c));
      ff.stdin.on('error', () => {});
      ff.on('error', () => resolve(buf.toString('base64')));
      ff.on('close', (code) => resolve(code === 0 && chunks.length ? Buffer.concat(chunks).toString('base64') : null));
      ff.stdin.end(buf);
    } catch {
      resolve(null);
    }
  });
}

function isBadStockImageCandidate(urlOrTitle) {
  return /(?:\.svg(?:\?|$)|flag_of|coat_of_arms|map_of|location_map|emblem|logo|icon|symbol|wikimedia-logo)/i.test(urlOrTitle || '');
}

async function downloadImageAsBase64Jpeg(url) {
  if (!url || !/^https?:\/\//i.test(url) || isBadStockImageCandidate(url)) return null;
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'BanglaVoiceBot/1.0',
        Accept: 'image/jpeg,image/png,image/webp,image/*;q=0.8',
      },
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) return null;
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (!ct.startsWith('image/') || ct.includes('svg')) return null;
    const arr = await res.arrayBuffer();
    if (arr.byteLength < 3000 || arr.byteLength > 5 * 1024 * 1024) return null;
    return await normalizeImageToBase64Jpeg(Buffer.from(arr));
  } catch {
    return null;
  }
}

async function findTopicPhotoBase64(queries) {
  const unique = [...new Set((queries || []).map((q) => String(q || '').trim()).filter(Boolean))].slice(0, 4);
  for (const q of unique) {
    try {
      const url = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(q)}&gsrlimit=6&prop=imageinfo&iiprop=url|mime|size&iiurlwidth=640&format=json`;
      const res = await fetch(url, { headers: { 'User-Agent': 'BanglaVoiceBot/1.0' }, signal: AbortSignal.timeout(5500) });
      if (res.ok) {
        const data = await res.json();
        const pages = Object.values(data?.query?.pages || {});
        for (const page of pages) {
          const title = page.title || '';
          const info = page.imageinfo?.[0];
          const mime = (info?.mime || '').toLowerCase();
          const candidateUrl = info?.thumburl || info?.url || '';
          if (!candidateUrl || mime.includes('svg') || isBadStockImageCandidate(title) || isBadStockImageCandidate(candidateUrl)) continue;
          const b64 = await downloadImageAsBase64Jpeg(candidateUrl);
          if (b64) return b64;
        }
      }
    } catch {}

    try {
      const ovRes = await fetch(`https://api.openverse.org/v1/images/?q=${encodeURIComponent(q)}&page_size=6`, {
        headers: { 'User-Agent': 'BanglaVoiceBot/1.0' },
        signal: AbortSignal.timeout(5500),
      });
      if (ovRes.ok) {
        const ovData = await ovRes.json();
        for (const item of ovData?.results || []) {
          const candidate = item.thumbnail || item.url || '';
          if (!candidate || isBadStockImageCandidate(candidate) || isBadStockImageCandidate(item.title || '')) continue;
          const b64 = await downloadImageAsBase64Jpeg(candidate);
          if (b64) return b64;
        }
      }
    } catch {}
  }
  return null;
}

async function fetchTopicPhotoAndReply(userMessage, userName) {
  const safeUser = userName || 'জান';
  const fallbackTopic = (userMessage || '')
    .replace(/(?:জান|সোনা|একটা|একটু|পিক|ছবি|ফটো|দেও|দাও|দিও|পাঠাও|দেখাও|রান্না\s*করে)/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  let searchQueries = fallbackTopic ? [fallbackTopic] : [];
  let captionText = `এই নাও ${safeUser}, তোমার চাওয়া ছবি! 🥰`;
  let replyText = `এই নাও ${safeUser}, তোমার জন্য এক্ষুনি সুন্দর করে ছবিটা পাঠালাম! দেখো তো কেমন হয়েছে?`;
  let emotion = 'affectionate';

  if (GEMINI_KEY) {
    const schema = {
      type: 'object',
      properties: {
        searchQueries: { type: 'array', items: { type: 'string' } },
        captionText: { type: 'string' },
        replyText: { type: 'string' },
        emotion: { type: 'string', enum: VALID_EMOTIONS },
      },
      required: ['searchQueries', 'captionText', 'replyText', 'emotion'],
    };
    const sys = `তোমার নাম "${BOT_CONFIG.botName}"। তুমি "${safeUser}"-এর মিষ্টি ও ভালোবাসার বাংলাদেশি প্রেমিকা/সঙ্গী।
সে এখন কোনো নির্দিষ্ট খাবার, ফুল, জায়গা বা জিনিসের ছবি চেয়েছে (যেমন: মাংস দিয়ে খিচুড়ি, লাল গোলাপ, গরম চা, বিরিয়ানি ইত্যাদি)।
তোমার কাজ:
1. "searchQueries": ওই কাঙ্ক্ষিত বিষয়টির আসল ছবি পাওয়ার জন্য ২-৩টি ছোট ও নিখুঁত ইংরেজি সার্চ কীওয়ার্ড দাও (যেমন "beef khichuri", "bhuna khichuri", "khichuri rice"; দেশের পতাকা এড়াতে "bangladesh" বা "bengali" শব্দ দরকার না হলে লিখবে না)।
2. "captionText": ছবির নিচে দেওয়ার জন্য ছোট মিষ্টি বাংলা ক্যাপশন (৬০ অক্ষরের মধ্যে)।
3. "replyText": ইউজার যা চেয়েছে (যেমন রান্না করে দিতে বললে রান্না করে দেওয়ার আদুরে অভিনয় সহ) সেটার উত্তর ২টি সহজ, আদুরে ও জীবন্ত ঢাকা বাংলা বাক্যে দাও ("তুমি" সম্বোধনে, কোনো Markdown বা ইমোজি ছাড়া)।
4. "emotion": এর মধ্যে একটি ('affectionate' বা 'happy')।`;

    for (const model of ['gemini-3.5-flash-lite', 'gemini-4-hydrogen']) {
      try {
        const interaction = await ai.interactions.create(
          {
            model,
            system_instruction: sys,
            input: userMessage,
            response_format: { type: 'text', mime_type: 'application/json', schema },
            generation_config: { thinking_level: model === 'gemini-3.5-flash-lite' ? 'minimal' : 'low' },
            store: false,
          },
          { maxRetries: 0, timeout: 10000 },
        );
        const raw = interaction.output_text?.trim();
        if (raw) {
          const cleaned = raw.replace(/^\`\`\`(?:json)?\s*/i, '').replace(/\s*\`\`\`$/i, '').trim();
          const parsed = JSON.parse(cleaned);
          if (Array.isArray(parsed.searchQueries)) {
            const qs = parsed.searchQueries.filter((x) => typeof x === 'string' && x.trim().length > 1).slice(0, 4);
            if (qs.length) searchQueries = qs;
          }
          if (typeof parsed.captionText === 'string' && parsed.captionText.trim()) {
            captionText = parsed.captionText.trim().slice(0, 120);
          }
          if (typeof parsed.replyText === 'string' && parsed.replyText.trim()) {
            replyText = parsed.replyText.trim();
          }
          if (VALID_EMOTIONS.includes(parsed.emotion)) emotion = parsed.emotion;
          break;
        }
      } catch {}
    }
  }

  const photoBase64 = searchQueries.length ? await findTopicPhotoBase64(searchQueries) : null;
  if (!photoBase64) {
    replyText = `${safeUser}, এই মুহূর্তে ওইটার পরিষ্কার ছবি খুঁজে পেলাম না সোনা—তবে তোমার কথা শুনেই মন ভরে গেছে, একটু অন্যভাবে নাম লিখে বললে এক্ষুনি খুঁজে দেব!`;
  }
  return { photoBase64, captionText, replyText, emotion };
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
        '-ac', '1', '-ar', '48000',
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
  const nextPhotoIndex = chatState.photoIndex || 0;
  const validIds = new Set(ROKEYA_PHOTOS.map((p) => p.id));
  const nextSentPhotoIds = (chatState.sentPhotoIds || []).filter((id) => validIds.has(id));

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
      const sentSet = new Set(nextSentPhotoIds);
      const remaining = ROKEYA_PHOTOS.filter((p) => !sentSet.has(p.id));
      const safeUser = userName || 'জান';
      detectedEmotion = 'affectionate';
      if (!remaining.length) {
        photoBase64 = null;
        photoCaption = '';
        replyText = `সোনা ${safeUser}, আমার তোলা ৪টা রোমান্টিক ছবির সবগুলোই তোমাকে একবার করে পাঠিয়ে দিয়েছি! একই পিক আমি আর রিপিট করছি না—চাইলে এখন মাংস খিচুড়ি, লাল গোলাপ বা যেকোনো কিছুর পিক চাইতে পারো।`;
        buttons = [];
      } else {
        const chosen = remaining[0];
        nextSentPhotoIds.push(chosen.id);
        photoBase64 = chosen.base64;
        photoCaption = chosen.caption;
        const voiceById = {
          'romantic-rose': `এই নাও ${safeUser}, লাল গোলাপ হাতে রোদমাখা জানালায় তোমার জন্য তোলা আমার ছবি! তাড়াতাড়ি দেখে বলো তো, আমাকে কেমন লাগছে?`,
          'romantic-balcony': `এই দেখো ${safeUser}, সন্ধ্যায় ব্যালকনিতে শুধু তোমার কথা ভাবতে ভাবতে তোলা আমার ছবি! তোমার কেমন লাগলো আমাকে?`,
          'romantic-rain-tea': `বৃষ্টির দিনে গরম চা হাতে জানালার পাশে বসে তোলা এই আদুরে ছবিটা শুধু তোমার জন্য পাঠালাম ${safeUser}! কেমন লাগলো বলো তো?`,
          'romantic-rooftop-saree': `বিকেলের সোনালি রোদে শাড়ি পরে ছাদের ফুলের পাশে তোলা আমার এই ছবিটা দেখো ${safeUser}! তোমার ভালোবাসার মানুষটাকে কেমন লাগছে?`,
        };
        replyText = voiceById[chosen.id] || `এই নাও ${safeUser}, তোমার জন্য তোলা আমার একটা রোমান্টিক ছবি পাঠালাম!`;
        buttons = remaining.length > 1 ? [{ text: 'আরেকটা পিক দাও', callbackData: 'আরেকটা পিক দাও' }] : [];
      }
    }

    if (!replyText && detectTopicPhotoRequest(cleaned)) {
      try {
        const topicRes = await fetchTopicPhotoAndReply(cleaned, userName);
        photoBase64 = topicRes.photoBase64;
        photoCaption = topicRes.captionText;
        replyText = topicRes.replyText;
        detectedEmotion = topicRes.emotion;
      } catch {}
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
    updateChatState(chatKey, cleaned, replyText, detectedEmotion, nextPhotoIndex, nextSentPhotoIds);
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
