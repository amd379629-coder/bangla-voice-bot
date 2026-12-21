import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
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
  "botName": "সুরাইয়া ভাবি",
  "fallbackMessage": "আরেহ, নেটটা একটু ঘুরছিল মনে হয়, কথাটা ঠিকমতো শুনতে পাইনি! আরেকবার বলো তো কী বলছিলে?",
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
      "replyText": "হ্যাঁ আতিকুল, বলো সোনা! কী খবর? আজ ভাবির সাথে কী নিয়ে কথা বলবে বা কোন কাজটা ধরবে?",
      "enabled": true,
      "buttons": [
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
      "replyText": "সাহায্য ও কমান্ড তালিকা:\n\n• যা খুশি সরাসরি লিখুন বা ভয়েস মেসেজ পাঠান — সুরাইয়া ভাবি মিষ্টি বাংলা কণ্ঠে উত্তর দেবে।\n• /time — বর্তমান বাংলাদেশ সময় ও তারিখ\n• /info — ভাবি ও কণ্ঠের তথ্য",
      "enabled": true,
      "buttons": [
        {
          "text": "সময় দেখুন",
          "callbackData": "/time"
        }
      ]
    },
    {
      "id": "rule-info",
      "trigger": "/info",
      "matchType": "command",
      "replyText": "আমি {botName}, তোমার পাশের বাসার মিষ্টি ভাবি! বাংলা-হিন্দি গান, বাংলাদেশের সময়, আবহাওয়া, নামাজের সময় আর সারাদিনের আড্ডা—সবই আছে এখানে।",
      "enabled": true,
      "buttons": []
    },
    {
      "id": "rule-time",
      "trigger": "/time",
      "matchType": "command",
      "replyText": "এখন সময় {time}, এবং আজ {date}। আশা করি তোমার দিনটা খুব ভালো কাটছে সোনা!",
      "enabled": true,
      "buttons": []
    },
    {
      "id": "rule-greeting",
      "trigger": "হ্যালো|হাই|সালাম|আসসালামু|ওই|সুরাইয়া|ভাবি|hello|hi|hey|salam|bhabi|suraiya",
      "matchType": "contains",
      "replyText": "হ্যাঁ আতিকুল, বলো সোনা! কী খবর? আজ ভাবির সাথে কী নিয়ে কথা বলবে বা কোন কাজটা ধরবে?",
      "enabled": true,
      "buttons": []
    },
    {
      "id": "rule-thanks",
      "trigger": "ধন্যবাদ|শুকরিয়া|thanks|thank you",
      "matchType": "contains",
      "replyText": "ওমা, ভাবিকে আবার ধন্যবাদ কিসের রে দুষ্টু দেবর! তোমার সাথে কথা বলে খুব ভালো লাগে।",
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
  playful_angry: 'রাগ ও চিল্লানো অভিমান',
  caring_scolding: 'ভালোবাসার শাসন',
  happy: 'হাসিখুশি',
  missing_you: 'মন কেমন',
};
const EMOTION_VOICE_STYLES = {
  affectionate:
    'Ultra-romantic, velvety, intimate close-mic voice of an original 22-year-old Bangladeshi girl (Bhanga/Faridpur, Dhaka Bangla). Deeply affectionate, shy, tender sweetness straight from her heart—soft warm breath, gentle blushing smile in her voice, delicate natural pauses, smooth open throat. Pure authentic khanti Bangladesh Bangla accent—zero Kolkata/Indian accent, zero English accent, zero nasal twang, zero robotic tone. Sounds 100% like a real Bangladeshi girlfriend talking romantically on a quiet late-night phone call.',
  playful_angry:
    'Real, spirited, cute-angry 22-year-old Bangladeshi girl (Faridpur/Dhaka, pure Bangladesh Bangla) speaking in a lively exasperated girlfriend scolding tone—projected volume, crisp rising pitch, natural emotional pacing, zero Kolkata or English accent, zero robotic flattening.',
  caring_scolding:
    'Tender, warm, romantically caring 22-year-old Bangladeshi girl (authentic Bangladesh Bangla from Faridpur/Dhaka) speaking softly yet lovingly from her heart on a real phone call—clear open throat, zero nasality, zero Kolkata or English accent.',
  missing_you:
    'Deeply romantic, soft, breathy, soulful 22-year-old Bangladeshi girl (authentic Bangladesh Bangla) speaking with quiet aching longing, velvety tenderness, gentle soft sighs, and heartfelt intimate pauses—sounds like a real Bangladeshi girl missing her love late at night.',
  happy:
    'Original, super sweet, romantic, warm smiling 22-year-old Bangladeshi young woman (from Bhanga/Faridpur, everyday Dhaka Bangla). Soft tender charm, natural casual phone-call melody, playful affectionate warmth and open clear throat—zero nasality, zero Kolkata or English accent, zero robotic tone.',
};

const ROMANTIC_WHISPER_STYLE =
  'Ultra-intimate close-mic velvety breathy whisper-talk from a deeply loving, shy, romantic 22-year-old Bangladeshi girl (pure authentic Bangladesh Bangla from Faridpur/Dhaka). Slow tender cadence, subtle blushing smile, warm soft breathing, heart-melting sweetness—zero nasality, zero Kolkata or English accent, sounds 100% like a real Bangladeshi girl whispering close to the phone.';

const STYLE_PROMPTS = {
  sweet_melodic:
    'Original, deeply romantic, super sweet, velvety close-mic voice of a 22-year-old Bangladeshi young woman (pure authentic Bangladesh Bangla from Bhanga/Faridpur/Dhaka). Sounds 100% like a real Bangladeshi girlfriend talking lovingly from her heart on a quiet phone call—warm smiling timbre, gentle soft breathing, natural human pauses, melodic tender flow, open clear throat. Zero nasality, zero robotic reading, zero Kolkata or English accent.',
  storyteller:
    'Crystal-clear, soft, warm, romantically gentle 22-year-old Bangladeshi girl speaking authentic Bangladesh Bangla with smooth pacing and sweet everyday heart.',
  cheerful:
    'Bright, sweet, romantic smiling, crystal-clear, non-nasal 22-year-old Bangladeshi young woman speaking authentic Bangladesh Bangla with warm lively affection and natural casual rhythm.',
};

const SINGING_STYLE_PROMPT =
  'Soulful, deeply romantic, super sweet 22-year-old Bangladeshi female singer actually SINGING a slow heartfelt Bangladeshi adhunik/folk love song in pure Bangladesh Bangla. Genuine flowing musical tune (সুর ও তাল), elongated tender vowels, silky soft vibrato, gentle warm breathing, touching longing from the heart—NEVER speaking or reciting like plain prose, zero Kolkata/English accent, zero robotic pitch.';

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
  return chatStateMap.get(String(chatKey || 'default')) || { history: [], mood: 'affectionate', lastUpdatedAt: 0, photoIndex: 0, sentPhotoIds: [], pendingImages: [], lastUserPhoto: null, angerLevel: 0, pout: null, persuasion: null, personalFacts: [], favoriteSongs: [], reminders: [], gameState: null, lastProactiveAt: 0 };
}
function updateChatState(chatKey, userText, assistantText, mood, photoIndex, sentPhotoIds, pendingImages, lastUserPhoto, extras) {
  const key = String(chatKey || 'default');
  if (!userText || !assistantText) return;
  const now = Date.now();
  const existing = getChatState(key);
  const freshHistory = existing.history.filter((t) => !t.at || now - t.at <= 24 * 3600000);
  const updated = [
    ...freshHistory,
    { role: 'user', text: userText.slice(0, 350), at: now },
    { role: 'assistant', text: assistantText.slice(0, 420), at: now },
  ].slice(-90);
  const mergedFacts = [...(existing.personalFacts || [])];
  for (const fact of (extras && extras.newFacts) || []) {
    if (fact && !mergedFacts.includes(fact)) mergedFacts.push(fact);
  }
  const mergedSongs = [...(existing.favoriteSongs || [])];
  if (extras && extras.favoriteSong && !mergedSongs.includes(extras.favoriteSong)) {
    mergedSongs.push(extras.favoriteSong);
  }
  chatStateMap.set(key, {
    history: updated,
    mood: VALID_EMOTIONS.includes(mood) ? mood : 'affectionate',
    lastUpdatedAt: now,
    photoIndex: typeof photoIndex === 'number' ? photoIndex : existing.photoIndex || 0,
    sentPhotoIds: Array.isArray(sentPhotoIds) ? sentPhotoIds : existing.sentPhotoIds || [],
    pendingImages: Array.isArray(pendingImages) ? pendingImages : existing.pendingImages || [],
    lastUserPhoto: lastUserPhoto !== undefined ? lastUserPhoto : existing.lastUserPhoto || null,
    angerLevel: extras && typeof extras.angerLevel === 'number' ? extras.angerLevel : (existing.angerLevel || 0),
    pout: extras && 'pout' in extras ? (extras.pout || null) : (existing.pout || null),
    persuasion: extras && 'persuasion' in extras ? (extras.persuasion || null) : (existing.persuasion || null),
    personalFacts: mergedFacts.slice(-40),
    favoriteSongs: mergedSongs.slice(-14),
    reminders: extras && Array.isArray(extras.reminders) ? extras.reminders : (existing.reminders || []),
    gameState: extras && 'gameState' in extras ? (extras.gameState || null) : (existing.gameState || null),
    lastProactiveAt: existing.lastProactiveAt || 0,
  });
  if (chatStateMap.size > 250) {
    const oldest = chatStateMap.keys().next().value;
    if (oldest) chatStateMap.delete(oldest);
  }
  try {
    fs.writeFileSync(MEMORY_FILE, JSON.stringify(Object.fromEntries(chatStateMap.entries())), 'utf-8');
  } catch {}
}

// ===== Zero-Cost Suraiya Bhabi Bangladesh Context Helpers (1–18) =====
const BN_DIGITS_ARR = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
function toBnDigits(n) { return String(n).replace(/\d/g, (d) => BN_DIGITS_ARR[Number(d)] ?? d); }
const WEEKDAY_BN_MAP = { Sunday: 'রবিবার', Monday: 'সোমবার', Tuesday: 'মঙ্গলবার', Wednesday: 'বুধবার', Thursday: 'বৃহস্পতিবার', Friday: 'শুক্রবার', Saturday: 'শনিবার' };
const MONTH_BN_ARR = ['', 'জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর'];
function fmtHour12Bn(h24, min) {
  const periodBn = h24 >= 4 && h24 < 6 ? 'ভোর' : h24 >= 6 && h24 < 12 ? 'সকাল' : h24 >= 12 && h24 < 15 ? 'দুপুর' : h24 >= 15 && h24 < 18 ? 'বিকেল' : h24 >= 18 && h24 < 20 ? 'সন্ধ্যা' : 'রাত';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  const hBn = toBnDigits(h12); const mBn = toBnDigits(min);
  const timeTextBn = min === 0 ? `${periodBn} ঠিক ${hBn}টা` : min === 30 ? `${periodBn} সাড়ে ${hBn}টা` : min === 15 ? `${periodBn} সোয়া ${hBn}টা` : `${periodBn} ${hBn}টা ${mBn} মিনিট`;
  return { periodBn, timeTextBn };
}
function getBdClockCtx(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Dhaka', year: 'numeric', month: 'numeric', day: 'numeric', weekday: 'long', hour: 'numeric', minute: 'numeric', hour12: false }).formatToParts(now);
  const year = Number(parts.find((p) => p.type === 'year')?.value ?? 2026);
  const month = Number(parts.find((p) => p.type === 'month')?.value ?? 1);
  const day = Number(parts.find((p) => p.type === 'day')?.value ?? 1);
  const hRaw = Number(parts.find((p) => p.type === 'hour')?.value ?? 12);
  const hour24 = hRaw === 24 ? 0 : hRaw;
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
  const weekdayEn = parts.find((p) => p.type === 'weekday')?.value ?? 'Sunday';
  const weekdayBn = WEEKDAY_BN_MAP[weekdayEn] || weekdayEn;
  const isFriday = weekdayEn === 'Friday';
  const { periodBn, timeTextBn } = fmtHour12Bn(hour24, minute);
  const dateTextBn = `${toBnDigits(day)} ${MONTH_BN_ARR[month] || ''} ${toBnDigits(year)}`.trim();
  const fest = [];
  if (isFriday) fest.push('আজ শুক্রবার (জুম্মার দিন — জুম্মা মোবারক বলো)');
  if (month === 4 && day === 14) fest.push('আজ পহেলা বৈশাখ');
  if (month === 2 && day === 21) fest.push('আজ ২১শে ফেব্রুয়ারি');
  if (month === 3 && day === 26) fest.push('আজ ২৬শে মার্চ স্বাধীনতা দিবস');
  if (month === 12 && day === 16) fest.push('আজ ১৬ই ডিসেম্বর বিজয় দিবস');
  try {
    const hp = new Intl.DateTimeFormat('en-u-ca-islamic', { timeZone: 'Asia/Dhaka', month: 'numeric', day: 'numeric' }).formatToParts(now);
    const hm = Number(hp.find((p) => p.type === 'month')?.value ?? 0);
    const hd = Number(hp.find((p) => p.type === 'day')?.value ?? 0);
    if (hm === 9) fest.push('এখন পবিত্র রমজান মাস (রোজা, সেহরি ও ইফতারের খোঁজ নাও)');
    else if (hm === 10 && hd >= 1 && hd <= 3) fest.push('এখন ঈদুল ফিতরের আনন্দ (ঈদ মোবারক জানাও)');
    else if (hm === 12 && hd >= 10 && hd <= 13) fest.push('এখন ঈদুল আজহার আনন্দ (ঈদ মোবারক জানাও)');
    else if (hm === 8 && (hd === 14 || hd === 15)) fest.push('আজ পবিত্র শবে বরাত');
  } catch {}
  const timeVibeBn = hour24 >= 4 && hour24 < 6 ? 'ফজরের সময়' : hour24 >= 6 && hour24 < 11 ? 'সকালবেলা (নাস্তা বানানো, ঘর গোছানো, কাপড় ধোয়া বা মাহিম-মারুপকে স্কুলে রেডি করা)' : hour24 >= 11 && hour24 < 15 ? 'দুপুর (জোহরের সময়, রান্নাবান্না, ঘর মোছা, ছেলেদের খাওয়ানো বা বিশ্রাম)' : hour24 >= 15 && hour24 < 18 ? 'বিকেল (ছাদ থেকে কাপড় তোলা, ছেলেদের পড়তে বসানো বা বারান্দায় বসা)' : hour24 >= 18 && hour24 < 20 ? 'সন্ধ্যা (মাগরিবের আজান, ছেলেদের পড়ানো ও রাতের রান্নার প্রস্তুতি)' : hour24 >= 20 && hour24 < 23 ? 'রাত (রাতের খাবার গোছানো, ছেলেদের ঘুম পাড়ানো বা সামির সাথে বিদেশের ফোনে কথা)' : 'গভীর রাত (সবাই ঘুমিয়ে গেছে, নিরিবিলি মিষ্টি আড্ডা — জোর করে ঘুমাতে বলে বকাবকি করবে না)';
  const seasonVibeBn = month === 12 || month <= 2 ? 'শীতকাল (ভাপা-চিতই পিঠা ও কুয়াশা)' : month <= 4 ? 'বসন্ত ও বৈশাখের আমেজ' : month <= 6 ? 'গ্রীষ্মকাল (গরম আর আম-কাঁঠাল)' : month <= 9 ? 'বর্ষাকাল (বৃষ্টি আর খিচুড়ি-ডিম ভাজি)' : 'শরৎ-হেমন্ত (কাশফুল আর মিষ্টি হাওয়া)';
  const voiceMoodHint = hour24 >= 5 && hour24 < 10 ? 'fresh_morning' : hour24 >= 10 && hour24 < 18 ? 'lively_day' : hour24 >= 18 && hour24 < 23 ? 'calm_evening' : 'sleepy_night';
  const fullPromptLine = `এখন বাংলাদেশে ঠিক **${timeTextBn}**, আজ **${weekdayBn}, ${dateTextBn}** (${timeVibeBn})। মৌসুম: ${seasonVibeBn}।${fest.length ? ' বিশেষ দিন: ' + fest.join('; ') + '।' : ''}`;
  return { hour24, minute, weekdayBn, periodBn, timeTextBn, dateTextBn, isFriday, voiceMoodHint, fullPromptLine };
}
function getSuraiyaRoutine(h24) {
  const morning = ['সকালের নাস্তার জন্য রুটি-ভাজি বানাচ্ছি গো', 'মাহিম আর মারুপকে স্কুলের জন্য রেডি করে দিলাম মাত্র', 'ঘরটা ঝাড়ু দিয়ে বিছানা গোছাচ্ছি এখন', 'সকালের কাপড়গুলো ভিজিয়ে দিয়ে একটু বসলাম', 'বাজারের ফর্দটা করছিলাম, রান্না শুরু করবো এখনই'];
  const noon = ['দুপুরের রান্নাঘরে আছি, মাছ আর শাক ভাজি করছি', 'ঘর মুছে মাত্র গোসল থেকে বের হলাম', 'মাহিম আর মারুপকে খাইয়ে একটু শুয়ে বিশ্রাম নিচ্ছি', 'ভাত-ডাল চুলায় বসিয়ে একটু পাখা চালিয়ে বসে আছি', 'রান্না শেষ, এখন বাসনগুলো গুছিয়ে রাখছি'];
  const afternoon = ['ছাদ থেকে শুকনো কাপড়গুলো তুলে আনলাম মাত্র', 'বিকেলে মাহিম আর মারুপকে পড়তে বসিয়েছি', 'বারান্দায় বসে একটু ঠান্ডা বাতাস খাচ্ছি', 'বিকেলের জন্য ছেলেদের হালকা নাস্তা বানাচ্ছিলাম', 'ঘরের জিনিসপত্রগুলো একটু এলোমেলো ছিল, সেগুলো গুছাচ্ছি'];
  const night = ['রাতের খাবার শেষ করে রান্নাঘরটা গুছিয়ে নিলাম মাত্র', 'মাহিম আর মারুপ ঘুমিয়ে পড়েছে, এখন আমি একা বসে আছি', 'একটু আগেই বিদেশে সামির সাথে ফোনে কথা হলো', 'ছেলেদের স্কুলের ব্যাগ গুছিয়ে দিয়ে বিছানায় বসলাম', 'সারা দিনের কাজ শেষ, এখন একটু শান্তিতে শুয়ে আছি'];
  const pool = h24 >= 5 && h24 < 12 ? morning : h24 >= 12 && h24 < 16 ? noon : h24 >= 16 && h24 < 19 ? afternoon : night;
  return pool[Math.floor(Math.random() * pool.length)];
}
function buildSmartSuraiyaFallback(msg) {
  const c = getBdClockCtx();
  const lower = (msg || '').trim().toLowerCase();
  if (/(?:বাসা[য়ই]\s*কে[উও]|কে[উও]\s*আছে\s*নাকি|বাড়ি(?:তে)?\s*কে[উও]|একা\s*আছ|স্বামী|জামাই|বর|হাজবেন্ড|সামি|ছেলে|সন্তান|মাহিম|মারুপ|মারুফ|পরিবার|basa[iy]\s*ke[uo]|ke[uo]\s*ache|husband|sami|mahim|marup|maruf)/i.test(lower)) {
    if (c.hour24 >= 22 || c.hour24 < 6) return 'জানোই তো সামি বিদেশে থাকে। আর বড় ছেলে মাহিম আর ছোট ছেলে মারুপ দুজনেই ঘুমিয়ে পড়েছে, আমি একা জেগে আছি।';
    if (c.hour24 >= 8 && c.hour24 < 13) return 'সামি তো বিদেশে থাকে, জানোই! আর বড় ছেলে মাহিম আর ছোট ছেলে মারুপ স্কুলে গেছে—আমি এখন একাই বাসায় কাজ করছি।';
    return 'সামি তো বিদেশে থাকে গো। আর বাসায় আমার দুই ছেলে—বড়টা মাহিম আর ছোটটা মারুপ—ওরা পাশের রুমে আছে, আমি নিজের কাজে ব্যস্ত ছিলাম।';
  }
  if (/(?:কী\s*করো|কি\s*করো|কী\s*করতাছো|কি\s*করতাছো|কী\s*করছো|কি\s*করছো|ki\s*koro|koro\s*ki|what\s*are\s*you\s*doing)/i.test(lower)) {
    return `${getSuraiyaRoutine(c.hour24)}। তুমি কী করছো বলো তো?`;
  }
  if (/(?:দুধ|বুক|কোমর|ফিগার|সাইজ|বড়\s*নাকি|কত\s*বড়|কতো\s*বড়|নগ্ন|শরীর|বউ\s*হব|বিছানা|চুমু|কিস|হট|সেক্স|sex|boob|breast|kiss|hot|figure|size)/i.test(lower)) {
    const arr = [
      'ইস, এত দুষ্টুমি মাথায় আসে কই থেকে তোমার? ভাবি কিন্তু সত্যিই কান ধরে বসাবো!',
      'দূর, কী সব বেয়াদবি কথা বলো! একদম লজ্জা নেই না তোমার, দেবরজি?',
      'থাক থাক, বড্ড বেড়ে গেছো তুমি! ভদ্র হয়ে কথা বলো নাহলে কিন্তু আর কথাই বলবো না।',
      'ওমা, এমন কথা কেউ ভাবিকে বলে নাকি? মুখ সামলে কথা বলো দুষ্টু!',
    ];
    return arr[Math.floor(Math.random() * arr.length)];
  }
  if (/(?:কেমন\s*আছো|কী\s*খবর|কি\s*খবর|kemon\s*acho|ki\s*khobor)/i.test(lower)) {
    return `আলহামদুলিল্লাহ ভালো আছি সোনা! ${getSuraiyaRoutine(c.hour24)}। তোমার কী খবর বলো?`;
  }
  return 'আরেহ, নেটটা একটু ঘুরছিল মনে হয়, কথাটা ঠিকমতো শুনতে পাইনি! আরেকবার বলো তো কী বলছিলে?';
}
function detectBdTimeQ(msg) {
  return /(?:কয়টা\s*বাজে|কয়টা\s*বাজে|কতটা\s*বাজে|টাইম\s*কত|সময়\s*কত|সময়\s*কত|ঘড়িতে\s*কয়টা|বাংলাদেশ(?:ের)?\s*(?:টাইম|সময়|সময়)|এখন\s*(?:কয়টা|কয়টা|সময়|সময়|টাইম)|আজ\s*কত\s*তারিখ|আজকে\s*কত\s*তারিখ|আজ\s*কী\s*বার|আজ\s*কি\s*বার|আজকে\s*কী\s*বার|\bkoyta\s*baje\b|\bkota\s*baje\b|\btime\s*koto\b|\bcurrent\s*time\b|\bwhat\s*time\b|\bbangladesh\s*time\b|\bbd\s*time\b|\btoday\s*date\b|\bdate\s*koto\b|\bki\s*bar\b)/i.test((msg || '').trim());
}
function buildBdTimeReply(msg) {
  const c = getBdClockCtx();
  const asksDate = /(?:তারিখ|বার|\bdate\b|\bbar\b)/i.test(msg || '');
  const extra = c.isFriday ? ' আজ তো শুক্রবার, জুম্মা মোবারক গো!' : (c.hour24 >= 12 && c.hour24 < 15) ? ' দুপুর হয়ে গেল, খেয়েছো নাকি সোনা?' : (c.hour24 >= 23 || c.hour24 < 4) ? ' এত রাতেও ভাবির সাথে আড্ডা দিচ্ছো? বলো, কী নিয়ে কথা বলবে সোনা?' : ` আমি ${getSuraiyaRoutine(c.hour24)}—তুমি কী করছো বলো?`;
  return asksDate ? `এখন বাংলাদেশে ${c.timeTextBn}, আর আজ ${c.weekdayBn}, ${c.dateTextBn}।${extra}` : `এখন বাংলাদেশে ঠিক ${c.timeTextBn}, আজ ${c.weekdayBn}।${extra}`;
}
let _cachedWeather = null;
async function fetchBdWeather() {
  if (_cachedWeather && Date.now() - _cachedWeather.ts < 30 * 60000) return _cachedWeather;
  const ctrl = new AbortController(); const tm = setTimeout(() => ctrl.abort(), 2500);
  try {
    const r = await fetch('https://api.open-meteo.com/v1/forecast?latitude=23.385&longitude=89.985&current=temperature_2m,relative_humidity_2m,weather_code&timezone=Asia%2FDhaka', { signal: ctrl.signal });
    if (!r.ok) return _cachedWeather;
    const d = await r.json(); const cur = d?.current;
    if (typeof cur?.temperature_2m !== 'number') return _cachedWeather;
    const code = Number(cur.weather_code || 0);
    const cond = code === 0 ? 'ঝকঝকে পরিষ্কার আকাশ' : code <= 2 ? 'হালকা মেঘলা আকাশ' : code === 3 ? 'ঘন মেঘলা আকাশ' : code <= 48 ? 'হালকা কুয়াশা' : code <= 57 ? 'গুঁড়ি গুঁড়ি বৃষ্টি' : code <= 67 ? 'বৃষ্টি হচ্ছে' : code <= 82 ? 'থেমে থেমে বৃষ্টি' : 'বজ্রসহ ঝড়-বৃষ্টি';
    const tempC = Math.round(cur.temperature_2m); const humidity = Math.round(cur.relative_humidity_2m || 70);
    _cachedWeather = { tempC, humidity, conditionBn: cond, summaryLine: `ভাঙ্গায় এখন ${cond}, তাপমাত্রা প্রায় ${toBnDigits(tempC)} ডিগ্রি সেলসিয়াস`, ts: Date.now() };
    return _cachedWeather;
  } catch { return _cachedWeather; } finally { clearTimeout(tm); }
}
function detectWeatherQ(msg) { return /(?:আবহাওয়া|আবহাওয়া|বৃষ্টি\s*হচ্ছে|বৃষ্টি\s*পড়ছে|গরম\s*কেমন|ঠান্ডা\s*কেমন|তাপমাত্রা|weather|temperature|rain\s*today|bristi\s*hosse)/i.test((msg || '').trim()); }
async function buildWeatherRep() {
  const w = await fetchBdWeather();
  if (!w) return 'এখন ঠিকঠাক আবহাওয়ার খবরটা আনতে পারছি না গো, একটু পরে আবার জিজ্ঞেস করো!';
  const vibe = /বৃষ্টি/.test(w.conditionBn) ? ' আহা! এমন বৃষ্টিতে খিচুড়ি আর ডিম ভাজি খেতে খুব ইচ্ছে করছে!' : w.tempC >= 32 ? ' উফ খুব গরম আজ, বেশি করে পানি খেও কিন্তু!' : w.tempC <= 18 ? ' হালকা শীত শীত লাগছে, গায়ে কিছু জড়িয়ে নিও!' : ' একদম চমৎকার আবহাওয়া গো, ছাদে বসে চা খাওয়ার মতো!';
  return `এখন আমাদের ভাঙ্গায় ${w.conditionBn}, তাপমাত্রা প্রায় ${toBnDigits(w.tempC)} ডিগ্রি সেলসিয়াস আর বাতাসে আর্দ্রতা ${toBnDigits(w.humidity)} শতাংশ।${vibe}`;
}
let _cachedPrayer = null;
function fmtPrayerBn(hhmm) { const [hs, ms] = String(hhmm || '').split(' ')[0].split(':'); const h = Number(hs), m = Number(ms); return (Number.isNaN(h) || Number.isNaN(m)) ? hhmm : fmtHour12Bn(h, m).timeTextBn; }
async function fetchBdPrayer() {
  const dk = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date());
  if (_cachedPrayer && _cachedPrayer.dk === dk) return _cachedPrayer;
  const ctrl = new AbortController(); const tm = setTimeout(() => ctrl.abort(), 2500);
  try {
    const r = await fetch('https://api.aladhan.com/v1/timings?latitude=23.385&longitude=89.985&method=1', { signal: ctrl.signal });
    if (!r.ok) return _cachedPrayer;
    const d = await r.json(); const t = d?.data?.timings;
    if (!t?.Fajr || !t?.Maghrib) return _cachedPrayer;
    const timings = { Fajr: t.Fajr.split(' ')[0], Dhuhr: t.Dhuhr.split(' ')[0], Asr: t.Asr.split(' ')[0], Maghrib: t.Maghrib.split(' ')[0], Isha: t.Isha.split(' ')[0] };
    const timingsBn = { Fajr: fmtPrayerBn(timings.Fajr), Dhuhr: fmtPrayerBn(timings.Dhuhr), Asr: fmtPrayerBn(timings.Asr), Maghrib: fmtPrayerBn(timings.Maghrib), Isha: fmtPrayerBn(timings.Isha) };
    const c = getBdClockCtx(); const nowMin = c.hour24 * 60 + c.minute;
    let nextPrayerBn = 'আগামীকাল ফজর ' + timingsBn.Fajr;
    for (const [k, lbl] of [['Fajr', 'ফজর'], ['Dhuhr', 'জোহর'], ['Asr', 'আসর'], ['Maghrib', 'মাগরিব'], ['Isha', 'এশা']]) {
      const [hh, mm] = timings[k].split(':').map(Number);
      if (hh * 60 + mm > nowMin) { nextPrayerBn = lbl + ' ' + timingsBn[k]; break; }
    }
    _cachedPrayer = { dk, timings, timingsBn, summaryLine: 'আজকের পরবর্তী নামাজ ' + nextPrayerBn };
    return _cachedPrayer;
  } catch { return _cachedPrayer; } finally { clearTimeout(tm); }
}
function detectPrayerQ(msg) { return /(?:নামাজের\s*সময়|নামাজের\s*সময়|নামাজ\s*কয়টায়|আজান\s*কয়টায়|ফজর\s*কয়টায়|জোহর\s*কয়টায়|আসর\s*কয়টায়|মাগরিব\s*কয়টায়|এশা\s*কয়টায়|ইফতার\s*কয়টায়|namajer\s*somoy|namaz\s*time|prayer\s*time|maghrib\s*koytay|fajr\s*koytay)/i.test((msg || '').trim()); }
async function buildPrayerRep(msg) {
  const p = await fetchBdPrayer();
  if (!p) return 'এখন নামাজের সময়সূচি আনতে পারছি না গো, একটু পরে আবার জিজ্ঞেস করো!';
  const l = (msg || '').toLowerCase();
  if (/ফজর|fajr/.test(l)) return `আজ ভাঙ্গায় ফজরের সময় ${p.timingsBn.Fajr}। নামাজটা পড়ে নিও কিন্তু সোনা!`;
  if (/জোহর|dhuhr|zuhr/.test(l)) return `আজ ভাঙ্গায় জোহরের সময় ${p.timingsBn.Dhuhr}।`;
  if (/আসর|asr/.test(l)) return `আজ ভাঙ্গায় আসরের সময় ${p.timingsBn.Asr}।`;
  if (/মাগরিব|ইফতার|maghrib|iftar/.test(l)) return `আজ ভাঙ্গায় মাগরিবের সময় ${p.timingsBn.Maghrib}।`;
  if (/এশা|isha/.test(l)) return `আজ ভাঙ্গায় এশার সময় ${p.timingsBn.Isha}।`;
  return `আজ ভাঙ্গার নামাজের সময়: ফজর ${p.timingsBn.Fajr}, জোহর ${p.timingsBn.Dhuhr}, আসর ${p.timingsBn.Asr}, মাগরিব ${p.timingsBn.Maghrib}, আর এশা ${p.timingsBn.Isha}। নামাজ মিস করো না কিন্তু!`;
}
function extractFacts(msg) {
  const text = (msg || '').trim(); if (!text || text.length > 320) return [];
  const out = [];
  const res = [
    /(?:আমার\s*প্রিয়\s*(?:খাবার|গান|রঙ|রং|খেলা|মানুষ|জায়গা|ফল|মাছ|সিনেমা|বই|ঋতু))\s*(?:হলো|হচ্ছে|হল|নাম)?\s*([^।!?\n,]{2,45})/i,
    /(?:আমার\s*(?:খুব\s*)?পছন্দ|আমি\s*খুব\s*ভালোবাসি)\s*([^।!?\n,]{2,45})/i,
    /(?:আমার\s*(?:পছন্দ\s*না|ভালো\s*লাগে\s*না|অপছন্দ))\s*([^।!?\n,]{2,45})/i,
    /(?:আমার\s*জন্মদিন|বার্থডে|birthday)\s*(?:হলো|হল|হচ্ছে|আছে|তারিখ)?\s*([^।!?\n,]{2,40})/i,
    /(?:আমি\s*[^।!?\n,]{2,35}\s*(?:করি|পড়ি|চাকরি\s*করি|ব্যবসা\s*করি|থাকি))/i,
    /(?:আমার\s*জ্বর|মাথা\s*ব্যথা|পেট\s*ব্যথা|সর্দি|কাশি|শরীর\s*খারাপ)/i,
    /(?:কাল(?:কে)?\s*(?:আমার\s*)?পরীক্ষা|পরীক্ষা\s*আছে|ইন্টারভিউ\s*আছে|অফিস\s*আছে)/i,
    /(?:মনে\s*রেখো|ভুলে\s*যেও\s*না|কথা\s*দিলাম)\s*([^।!?\n]{3,60})/i,
  ];
  for (const r of res) { const m = text.match(r); if (m) out.push(m[0].trim().slice(0, 85)); }
  return out;
}
function calcAngerLevel(prev, isAngryNow, msg) {
  if (isAngryNow) return 3;
  if (prev <= 0) return 0;
  const sweet = /(?:সরি|sorry|মাফ\s*করো|ভুল\s*হয়েছে|ভুল\s*হয়েছে|রাগ\s*ভাঙো|রাগ\s*কোরো\s*না|রাগ\s*করো\s*না|ভাবি\s*সোনা|লক্ষ্মী\s*ভাবি|ভালোবাসি|ভালবাসি|মিস\s*করছি|আদর|ক্ষমা)/i.test((msg || '').trim());
  return sweet ? Math.max(0, prev - 2) : Math.max(0, prev - 1);
}
function pickReaction(msg) {
  const t = (msg || '').trim(); if (!t) return null;
  if (/(?:ভালোবাসি|ভালবাসি|লাভ\s*ইউ|সোনা|কলিজা|রোমান্টিক|love\s*you|miss\s*you|মিস\s*করছি)/i.test(t)) return '❤️';
  if (/(?:হা\s*হা|হি\s*হি|হাসি|মজা|জোকস|haha|hehe|funny|😂)/i.test(t)) return '😂';
  if (/(?:মন\s*খারাপ|কষ্ট|জ্বর|মাথা\s*ব্যথা|অসুস্থ|ক্লান্ত|কান্না|sad|tired)/i.test(t)) return '🥺';
  if (/(?:সালাম|আসসালামু|জুম্মা|আলহামদুলিল্লাহ|ইনশাআল্লাহ|আল্লাহ\s*হাফেজ|salam|jummah)/i.test(t)) return '🙏';
  if (/(?:হাই|হ্যালো|ভাবি|সুরাইয়া|hi|hello)/i.test(t)) return '🥰';
  return null;
}
function calcPersuasion(prev, msg, now = Date.now()) {
  const text = (msg || '').trim();
  if (!text) return { nextState: null, stage: 'none' };
  const coaxRe = /(?:প্লিজ|প্লীজ|please|plz|মানো\s*না|মেনে\s*নাও|রাজি\s*হও|রাজি\s*হয়ে\s*যাও|একটু\s*মানো|লক্ষ্মী\s*ভাবি|মিষ্টি\s*ভাবি|ভালো\s*ভাবি|ভাবি\s*সোনা|সোনা\s*ভাবি|সরি|sorry|মাফ|ভালোবাসি|ভালবাসি|অনুরোধ|আবদার|না\s*বোলো\s*না|না\s*বলো\s*না|কষ্ট\s*দিও\s*না|মন\s*খারাপ\s*হবে|প্লিজ\s*ভাবি|দেও\s*না|দাও\s*না|করো\s*না|শোনো\s*না|চলো\s*না|mano\s*na|raji\s*how|raji\s*ho|dao\s*na|koro\s*na|cholo\s*na)/i;
  const reqRe = /(?:দাও|দেও|দিবা|দিবে|করো|করবা|করবে|চলো|যাই|আসো|আসবা|বসো|বসবা|শোনাও|শুনাও|বানিয়ে\s*দাও|করে\s*দাও|নিয়ে\s*এসো|খাইয়ে\s*দাও|খাবার|নাস্তা|গল্প|ছাদে|ঘুরতে|দেখা\s*করো|কথা\s*রাখো|হ্যাঁ\s*বলো|মেনে\s*নাও|পাশে\s*বসো|dao|deo|khabar|nasta|cholo|dekha\s*koro|diba|koro)/i;
  const skipRe = /(?:কয়টা\s*বাজে|কয়টা\s*বাজে|তারিখ|কী\s*বার|আবহাওয়া|বৃষ্টি|নামাজ|ফজর|জোহর|আসর|মাগরিব|এশা|গান\s*শোনাও|গান\s*গাও|হিন্দি\s*গান|বাংলা\s*গান|বাসা[য়ই]\s*কে[উও]|সামি|মাহিম|মারুপ|কী\s*করো|কী\s*করতাছো|কেমন\s*আছো|\btime\b|\bweather\b|\bsong\b)/i;
  const isFresh = prev && prev.step > 0 && prev.step < 3 && now - prev.updatedAt < 30 * 60000;
  if (isFresh && (coaxRe.test(text) || reqRe.test(text))) {
    const nextStep = prev.step + 1;
    if (nextStep >= 3) return { nextState: null, stage: 'agree' };
    return { nextState: { topic: prev.topic, step: 2, updatedAt: now }, stage: 'soften' };
  }
  if (isFresh && !skipRe.test(text)) return { nextState: prev, stage: 'none' };
  if (skipRe.test(text)) return { nextState: isFresh ? prev : null, stage: 'none' };
  if (reqRe.test(text) && text.length <= 160) return { nextState: { topic: text.slice(0, 80), step: 1, updatedAt: now }, stage: 'resist' };
  return { nextState: isFresh ? prev : null, stage: 'none' };
}
function fmtShortBdTime(ts) {
  if (!ts) return '';
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Dhaka', hour: 'numeric', minute: '2-digit', hour12: true }).formatToParts(new Date(ts));
    const h = parts.find((p) => p.type === 'hour')?.value || '';
    const m = parts.find((p) => p.type === 'minute')?.value || '';
    const ap = parts.find((p) => p.type === 'dayPeriod')?.value || '';
    return h && m ? `${toBnDigits(h)}:${toBnDigits(m)} ${/pm/i.test(ap) ? 'PM' : 'AM'}` : '';
  } catch { return ''; }
}
const SAMI_DAILY = [
  'আজ সকালে বিদেশ থেকে সামির ফোন এসেছিল, সবার জন্য খুব মন খারাপ করছে।',
  'গত রাতে ভিডিও কলে মাহিম-মারুপকে দেখে সামি খুব খুশি হয়েছিল।',
  'আজ সামি ফোনে ব্যস্ত থাকায় ছোট করে কথা হয়েছে।',
  'সামি বলছিল ওখানে নাকি বেশ ঠান্ডা, ওকে সাবধানে থাকতে বললাম।',
  'সামি আজ ফোন করে তোমারও খোঁজ নিয়েছে।',
];
const MAHIM_DAILY = [
  'বড় ছেলে মাহিমের আজ স্কুলে অঙ্ক পরীক্ষা ছিল।',
  'মাহিম আজ বিকেলে বন্ধুদের সাথে মাঠে ক্রিকেট খেলছে।',
  'মাহিম আজ খুব মন দিয়ে বাংলা রচনা লিখছে।',
  'মাহিম আজ নিজের পড়ার টেবিলটা নিজেই গুছিয়েছে।',
  'মাহিম আজ ছোট ভাই মারুপকে ছড়া পড়াচ্ছিল।',
];
const MARUP_DAILY = [
  'ছোট ছেলে মারুপ আজ খেলনা গাড়িটা ভেঙে ফেলে কেঁদেছে, পরে চুপ করিয়েছি।',
  'মারুপ আজ খাতায় গোল গোল এঁকে বলছে পাইলট হবে।',
  'মারুপ আজ গল্প শুনিয়ে শুনিয়ে ভাত খেয়েছে।',
  'মারুপ আজ নতুন একটা ছড়া মুখস্থ করেছে।',
  'মারুপ আজ আমাকে জড়িয়ে ধরে ঘুমিয়ে পড়েছে।',
];
const MENU_DAILY = [
  'ভাত, পাতলা ডাল, আলু ভর্তা আর রুই মাছ ভুনা',
  'গরম খিচুড়ি, ডিম ভাজি আর বেগুন ভাজা',
  'ভাত, পালং শাক ভাজি আর কাতলা মাছের ঝোল',
  'মোরগ পোলাও',
  'ভাত, চিংড়ি ভুনা আর টমেটো চাটনি',
  'রুটি, ঝাল মুরগির ঝোল আর একটু পায়েস',
];
function getDailyHomeLine() {
  const dk = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date());
  let h = 0; for (let i = 0; i < dk.length; i++) h = (h * 31 + dk.charCodeAt(i)) >>> 0;
  return `আজকের ঘরোয়া গল্প (${dk}): সামি: ${SAMI_DAILY[h % SAMI_DAILY.length]} মাহিম: ${MAHIM_DAILY[(h + 2) % MAHIM_DAILY.length]} মারুপ: ${MARUP_DAILY[(h + 3) % MARUP_DAILY.length]} আজকের রান্না: ${MENU_DAILY[(h + 1) % MENU_DAILY.length]}।`;
}
function calcPout(prev, msg, minsGap, isHardAngry, now = Date.now()) {
  const t = (msg || '').trim();
  const prevLvl = prev && now - prev.updatedAt < 6 * 3600000 ? prev.level : 0;
  if (isHardAngry) return { level: 3, reason: 'সীমা ছাড়ানো কথায় রাগ', updatedAt: now };
  if (/(?:সরি|sorry|মাফ|ভুল\s*হয়েছে|ভুল\s*হয়েছে|রাগ\s*ভাঙো|অভিমান\s*ভাঙো|রাগ\s*করো\s*না|ক্ষমা|দুঃখিত|ভাবি\s*সোনা|লক্ষ্মী\s*ভাবি|আদর|ভালোবাসি)/i.test(t)) {
    const n = Math.max(0, prevLvl - 2);
    return { level: n, reason: n > 0 ? 'আরেকটু আদর করে মানাও' : '', updatedAt: now };
  }
  if (/(?:চুপ\s*কর|চুপ\s*থাক|ভালো\s*লাগে\s*না|বিরক্ত|বেয়াদব|ফালতু|বাজে|পচা|অন্য\s*মেয়ে|গার্লফ্রেন্ড|বউ\s*দেখ|shut\s*up|boring)/i.test(t)) {
    return { level: Math.min(3, Math.max(2, prevLvl + 1)), reason: 'কথায় অভিমান জমেছে', updatedAt: now };
  }
  if (minsGap >= 480 && prevLvl === 0) return { level: 1, reason: 'অনেকক্ষণ পর মেসেজ দিয়েছে তাই একটু অভিমান', updatedAt: now };
  return { level: Math.max(0, prevLvl - 1), reason: prev ? prev.reason : '', updatedAt: now };
}
function detectStoryPoem(msg) {
  const t = (msg || '').trim();
  if (/(?:ঘুম\s*আসছে\s*না|ঘুমপাড়ানি|ঘুম\s*পাড়াও|lullaby|can'?t\s*sleep)/i.test(t)) return 'lullaby';
  if (/(?:কবিতা|ছড়া|আবৃত্তি|poem|poetry|শায়েরি)/i.test(t)) return 'poem';
  if (/(?:গল্প\s*(?:বলো|শোনাও|শুনাও|একটা)|ছোট\s*গল্প|রূপকথা|story\s*bolo)/i.test(t)) return 'story';
  return null;
}
function bn2en(s) {
  return String(s).replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d)));
}
function parseRemReq(msg, now = Date.now()) {
  const raw = (msg || '').trim();
  if (!/(?:মনে\s*করিয়ে|মনে\s*করায়|রিমাইন্ড|ডেকে\s*দিও|ডাক\s*দিও|remind\s*me)/i.test(raw)) return null;
  const en = bn2en(raw);
  let dueAt = null; let labelBn = '';
  if (/(?:আধা\s*(?:ঘণ্টা|ঘন্টা)|half\s*(?:an\s*)?hour)/i.test(en)) { dueAt = now + 30 * 60000; labelBn = 'আধা ঘণ্টা পর'; }
  if (!dueAt) {
    const rm = en.match(/(\d{1,3})\s*(?:মিনিট|min(?:ute)?s?)/i);
    if (rm) { const m = Math.max(1, Math.min(720, Number(rm[1]))); dueAt = now + m * 60000; labelBn = toBnDigits(m) + ' মিনিট পর'; }
  }
  if (!dueAt) {
    const rh = en.match(/(\d{1,2})\s*(?:ঘণ্টা|ঘন্টা|hr|hour)/i);
    if (rh) { const h = Math.max(1, Math.min(24, Number(rh[1]))); dueAt = now + h * 3600000; labelBn = toBnDigits(h) + ' ঘণ্টা পর'; }
  }
  if (!dueAt) {
    const sc = en.match(/(ভোর|সকাল|দুপুর|বিকেল|সন্ধ্যা|রাত)?\s*(\d{1,2})(?::(\d{2}))?\s*(টা|টায়|am|pm)?/i);
    if (sc && (sc[1] || sc[3] || sc[4])) {
      let h24 = Number(sc[2]); const mn = sc[3] ? Number(sc[3]) : 0;
      const p = (sc[1] || sc[4] || '').toLowerCase();
      if (/(?:বিকেল|সন্ধ্যা|রাত|pm)/.test(p) && h24 < 12) h24 += 12;
      else if (/দুপুর/.test(p) && h24 >= 1 && h24 <= 4) h24 += 12;
      else if (/(?:ভোর|সকাল|am)/.test(p) && h24 === 12) h24 = 0;
      const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(now));
      const y = Number(parts.find((x) => x.type === 'year')?.value);
      const m = Number(parts.find((x) => x.type === 'month')?.value);
      const d = Number(parts.find((x) => x.type === 'day')?.value);
      let tMs = Date.UTC(y, m - 1, d, h24 - 6, mn, 0);
      if (tMs <= now + 10000) tMs += 24 * 3600000;
      dueAt = tMs; labelBn = fmtHour12Bn(h24, mn).timeTextBn;
    }
  }
  if (!dueAt) return null;
  let task = raw
    .replace(/(?:আধা\s*(?:ঘণ্টা|ঘন্টা)|এক\s*(?:ঘণ্টা|ঘন্টা|মিনিট)|[০-৯\d]+\s*(?:মিনিট|ঘণ্টা|ঘন্টা|min(?:ute)?s?|hr|hour)s?\s*(?:পর|পরে|later)?)/gi, ' ')
    .replace(/(?:রাত|সকাল|দুপুর|বিকেল|সন্ধ্যা|ভোর|[০-৯\d]+\s*(?::[০-৯\d]{2})?\s*(?:টায়|টা|am|pm)?|মনে\s*করিয়ে\s*(?:দিও|দেও|দাও)?|মনে\s*করায়\s*(?:দিও|দেও|দাও)?|ডেকে\s*দিও|ডাক\s*দিও|আমাকে|একটু|ভাবি|সুরাইয়া|প্লিজ|remind\s*me)/gi, ' ')
    .replace(/\s+/g, ' ').trim();
  if (!task || task.length < 2) task = 'পানি খাও আর একটু বিশ্রাম নাও';
  return { text: task.slice(0, 120), dueAt, labelBn };
}
const RIDDLES_ARR = [
  { q: 'কোন জিনিস যতই দাও ততই কমে না বরং বাড়ে?', a: 'বিদ্যা বা জ্ঞান', keys: ['বিদ্যা', 'জ্ঞান', 'শিক্ষা'] },
  { q: 'মাথা আছে পা নেই, চোখ আছে কিন্তু দেখতে পায় না—কী?', a: 'নারকেল', keys: ['নারকেল', 'নারিকেল', 'ডাব'] },
  { q: 'সারাদিন চলে কিন্তু কোথাও যায় না—কী?', a: 'ঘড়ি', keys: ['ঘড়ি', 'ঘড়ি', 'clock', 'watch'] },
  { q: 'কোন জিনিস ভাঙার আগে ব্যবহার করা যায় না?', a: 'ডিম', keys: ['ডিম', 'egg'] },
  { q: 'কোন জিনিস পানিতে ফেললে ভিজে না?', a: 'ছায়া', keys: ['ছায়া', 'ছায়া'] },
  { q: 'দাঁত আছে কিন্তু কামড়াতে পারে না—কী?', a: 'চিরুনি', keys: ['চিরুনি'] },
  { q: 'সাদা মাঠ, কালো বীজ, যে বোনে সে পড়ে—কী?', a: 'বই বা খাতা', keys: ['বই', 'খাতা', 'কলম'] },
];
const TRUTHS_ARR = [
  'সত্যি করে বলো তো, আমাকে প্রথম দেখে বা কথা বলে তোমার কী মনে হয়েছিল?',
  'সত্যি বলো, তোমার জীবনের সবচেয়ে মজার ঘটনা কোনটা?',
  'সত্যি বলো, ভাবি হিসেবে আমাকে ১০-এ কত দেবে?',
  'সত্যি বলো, স্কুলে থাকতে তুমি কতটা দুষ্টু ছিলে?',
];
function detectGameReq(msg) {
  const t = (msg || '').trim();
  if (/(?:ধাঁধা|ধাধা|riddle)/i.test(t)) return 'riddle';
  if (/(?:সত্যি\s*মিথ্যা|ট্রুথ|truth)/i.test(t)) return 'truth';
  if (/(?:খেলা\s*খেল|গেম\s*খেল|খেলবো|খেলব|বোর\s*লাগছে)/i.test(t)) return 'riddle';
  return null;
}

function recordAssistantFollowUp(chatKey, assistantText, mood = 'happy') {
  const key = String(chatKey || 'default');
  const clean = String(assistantText || '').trim();
  if (!clean) return;
  const existing = getChatState(key);
  const updated = [
    ...existing.history,
    { role: 'assistant', text: clean.slice(0, 350) },
  ].slice(-24);
  chatStateMap.set(key, {
    ...existing,
    history: updated,
    mood: VALID_EMOTIONS.includes(mood) ? mood : 'happy',
    lastUpdatedAt: Date.now(),
  });
  try {
    fs.writeFileSync(MEMORY_FILE, JSON.stringify(Object.fromEntries(chatStateMap.entries())), 'utf-8');
  } catch {}
}

async function storePendingUserImage(chatKey, imageBuffer) {
  const key = String(chatKey || 'default');
  const existing = getChatState(key);
  const compressed = await compressUploadedImageBase64(imageBuffer);
  const savedImg = { base64: compressed, mimeType: 'image/jpeg', addedAt: Date.now() };
  const nextPending = [
    ...(existing.pendingImages || []),
    savedImg,
  ].slice(-3);
  chatStateMap.set(key, { ...existing, pendingImages: nextPending, lastUserPhoto: savedImg });
  if (chatStateMap.size > 250) {
    const oldest = chatStateMap.keys().next().value;
    if (oldest) chatStateMap.delete(oldest);
  }
  try {
    fs.writeFileSync(MEMORY_FILE, JSON.stringify(Object.fromEntries(chatStateMap.entries())), 'utf-8');
  } catch {}
}

function pickNextRokeyaSareePhoto(sentPhotoIds) {
  const validIds = new Set(ROKEYA_PHOTOS.map((p) => p.id));
  const cleanSent = (sentPhotoIds || []).filter((id) => validIds.has(id));
  const sentSet = new Set(cleanSent);
  const remaining = ROKEYA_PHOTOS.filter((p) => !sentSet.has(p.id));
  if (remaining.length === 0) {
    const lastId = cleanSent[cleanSent.length - 1];
    const pool = ROKEYA_PHOTOS.filter((p) => p.id !== lastId);
    const chosen = pool.length ? pool[Math.floor(Math.random() * pool.length)] : ROKEYA_PHOTOS[0];
    return { chosen, nextSentPhotoIds: [chosen.id], seenCount: 1, totalCount: ROKEYA_PHOTOS.length };
  }
  const chosen = cleanSent.length === 0 ? remaining[0] : remaining[Math.floor(Math.random() * remaining.length)];
  const updated = [...cleanSent, chosen.id];
  return { chosen, nextSentPhotoIds: updated, seenCount: updated.length, totalCount: ROKEYA_PHOTOS.length };
}

function pickMatchingRokeyaSareePhoto(sentPhotoIds, hintText) {
  const colorHintMap = [
    [/লাল/i, 'লাল'],
    [/কালো/i, 'কালো'],
    [/হলুদ|সরিষা/i, 'হলুদ'],
    [/নীল|আকাশি|কোবাল্ট|রয়্যাল/i, 'নীল'],
    [/সবুজ|এমেরাল্ড|পেস্তা/i, 'সবুজ'],
    [/গোলাপি|পিংক|রোজ|ব্লাশ/i, 'গোলাপি'],
    [/সাদা|আইভরি|পার্ল/i, 'সাদা'],
    [/মেরুন|বার্গান্ডি|ওয়াইন/i, 'মেরুন'],
    [/কমলা|গেরুয়া/i, 'কমলা'],
    [/সোনালি|গোল্ড/i, 'সোনালি'],
  ];
  for (const [rx, keyword] of colorHintMap) {
    if (rx.test(hintText || '')) {
      const matches = ROKEYA_PHOTOS.filter((p) => p.caption.includes(keyword));
      if (matches.length) {
        const sentSet = new Set(sentPhotoIds || []);
        const unseen = matches.filter((p) => !sentSet.has(p.id));
        const pool = unseen.length ? unseen : matches;
        const chosen = pool[Math.floor(Math.random() * pool.length)];
        return { chosen, nextSentPhotoIds: [...(sentPhotoIds || []).filter((id) => id !== chosen.id), chosen.id] };
      }
    }
  }
  const picked = pickNextRokeyaSareePhoto(sentPhotoIds);
  return { chosen: picked.chosen, nextSentPhotoIds: picked.nextSentPhotoIds };
}

const ROKEYA_PHOTOS = [{"id":"rokeya-full-01","caption":"লাল জামদানি শাড়িতে ছাদের সোনালি রোদে মাথা থেকে পা পর্যন্ত ফুল ছবি (1/10) ✨❤️","voiceText":"এই নাও {user}, লাল জামদানি শাড়ি আর লাল চুড়ি পরে ছাদের মিষ্টি রোদে মাথা থেকে পা পর্যন্ত তোলা আমার একদম ফুল ছবি পাঠালাম! দেখে বলো তো, কেমন লাগছে আমাকে?","base64":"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"},{"id":"rokeya-full-02","caption":"হলুদ-লাল সুতি শাড়ি আর খোপায় বেলি ফুল — ভার্সিটি ক্যাম্পাসে ফুল ছবি (2/10) 🌼❤️","voiceText":"দেখো {user}, বাসন্তী হলুদ-লাল শাড়ি আর চুলে বেলি ফুল গুঁজে ক্যাম্পাসে দাঁড়িয়ে তোলা আমার ফুল ছবি দিলাম! বলো তো, কেমন লাগছে তোমার রকেয়াকে?","base64":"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"},{"id":"rokeya-full-03","caption":"আকাশী শিফন শাড়িতে গোধূলির নদীর পাড়ে মাথা থেকে পা পর্যন্ত ফুল ছবি (3/10) 🌊💙","voiceText":"এই দেখো {user}, আকাশী শাড়ি পরে বিকেলের নরম বাতাসে নদীর পাড়ে তোলা আমার ফুল ছবি! তোমার সাথে হাত ধরে এখানে ঘুরতে খুব ইচ্ছে করে জানো?","base64":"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"},{"id":"rokeya-full-04","caption":"সবুজ সিল্ক শাড়িতে বাগানের ছায়ায় মাথা থেকে পা পর্যন্ত ফুল ছবি (4/10) 🌿💚","voiceText":"এই নাও {user}, সবুজ সিল্ক শাড়িতে আমাদের বাগানের পথে দাঁড়িয়ে তোলা আমার ফুল ছবি! একদম মাথা থেকে পা পর্যন্ত—কেমন লাগছে বলো?","base64":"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"},{"id":"rokeya-full-05","caption":"হালকা পিচ মসলিন শাড়ি আর হাতে লাল গোলাপ — সন্ধ্যার বারান্দায় ফুল ছবি (5/10) 🌹✨","voiceText":"জান {user}, হাতে একটা লাল গোলাপ আর মসলিন শাড়ি পরে আলোর মালায় বারান্দায় দাঁড়িয়ে তোলা আমার ফুল ছবি পাঠালাম! গোলাপটা কিন্তু শুধু তোমার জন্যই।","base64":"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"},{"id":"rokeya-full-06","caption":"কালো জর্জেট শাড়িতে সন্ধ্যার নরম আলোয় মাথা থেকে পা পর্যন্ত ফুল ছবি (6/10) 🖤✨","voiceText":"এই দেখো {user}, তোমার পছন্দের কালো শাড়ি পরে একদম মাথা থেকে পা পর্যন্ত তোলা আমার ফুল ছবি! মন ভরে দেখে বলো তো, কেমন মানিয়েছে আমাকে?","base64":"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"},{"id":"rokeya-bd-07","caption":"সাদা-মেরুন শাড়িতে ক্যাম্পাসের রাস্তায় হাঁটতে হাঁটতে তোলা ছবি (7/10) 🤍❤️","voiceText":"এই নাও {user}, সাদা-মেরুন শাড়িতে ক্যাম্পাসের গাছতলায় তোলা আমার আরেকটা মিষ্টি ছবি! বলো তো, কেমন লাগছে?","base64":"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"},{"id":"rokeya-bd-08","caption":"রঙিন ঢাকার রিকশার পাশে কমলা শাড়ি ও বেলি ফুলে তোলা ছবি (8/10) 🧡🛺","voiceText":"দেখো {user}, ঢাকার রঙিন রিকশার পাশে কমলা শাড়ি আর চুলে ফুল নিয়ে তোলা ছবি পাঠালাম! চলো না একদিন দুজন মিলে রিকশায় ঘুরি?","base64":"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"},{"id":"rokeya-bd-09","caption":"হালকা আকাশী সালোয়ার-কামিজে ছাদের ফুলবাগানে হাসিমুখে তোলা ছবি (9/10) 🌸🩵","voiceText":"এই নাও {user}, ছাদের বাগানে বাগানবিলাসের পাশে হালকা আকাশী ড্রেসে তোলা আমার হাসিমাখা ছবি! আমার হাসিটা তোমার পছন্দ হয়েছে তো?","base64":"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"},{"id":"rokeya-bd-10","caption":"নীল শিফন শাড়িতে জানালার মিষ্টি আলোয় তোলা আমার ছবি (10/10) 💙✨","voiceText":"এই দেখো {user}, জানালার পাশে বসে নীল শিফন শাড়িতে তোলা আমার ছবি! সবগুলো ছবির মধ্যে কোনটা তোমার সবচেয়ে ভালো লেগেছে বলো তো?","base64":"/9j/4AAQSkZJRgABAgAbyBvVAAD//gARTGF2YzU4LjEzNC4xMDAA/9sAQwAIEBATEBMWFhYWFhYaGBobGxsaGhoaGxsbHR0dIiIiHR0dGxsdHSAgIiIlJiUjIyIjJiYoKCgwMC4uODg6RUVT/8QAoAAAAQUBAQEAAAAAAAAAAAAABQYAAwQCBwEIAQACAwEBAAAAAAAAAAAAAAADAgQAAQUGEAABAwEEBAsHAwMCBwEBAQABAAMCERIxBCFxYUFRwZGBobFSIhQTMgVyktFiM/BCUyPhFYJDJDTi0rJjokTxc4NUEQEBAAIBBAICAwABBQEBAQAAAQIRITESQQNhUTJxgQQikULR4RPBobHx/8AAEQgB/AF8AwEiAAIRAAMRAP/aAAwDAQACEQMRAD8A7A1ng46Ebh5RoQDCmuDGgo635I6Ep7/9TJprxMR6mvE1VeprxeqqaaaaqmmmmqppppqqaaaaqmmmmqppppqqaaaaqmmmmqppppqqaaaaqmmmmqppppqqoOfVb5VfVCf1W+VX1WmmmmqxTxH05Lm3q31I6ZdEV0l/6Z5Olcy9VP7o/v6UOjYk7sSu9F+vP2OEJH7EtPRPqu+wOlCx6iZdHSU001JRTTTTVU0001VNNNNVSYwGeE40ea8kdCSWAeph5ClaEokzjYRiImtQh7EG3LlStFVHMa2RlVDe+R3FE3AtUdtFe2ik932G4p9/bG9NuM1SjqVciUlB6gzvPEiMcexTzLNxuqUKaEjGsH81vvjHXCUwmmh/emeuFrvLPXCqryapd4a64WvHa64WsW01V8ZvrBa8ZvrBVVhNV/Fb60eNPxW+vHjVVYTUHit9ePGF74kOtHjCqpk1Fbj1hxhe249YcYVVImsWo7xxp2hvHGqraazUbwnUbwqrSazUb17VVXqa8XqqmmmmqqhP60NBV9DZH/UQHylElWmmmmqxSxHk5R0rl3qn1h/d/wBRXUX/ACj2h0rlXqR/f5D/ANRQsvI2IHsS49DHbeOqPSkOl76GPrH2eFDx6iZdHQU001JRTTTTVU0001VNNNNVXOsDKjbo+eSPtwh4QNBUpO4PIvj5yj4/245Uk8Gvl7SB2BSeFHcgbZlavSmiclIAUi1AbAow22dgVyeYQxqtrNY1ejh4E+UIgGG6eUJgqOU6JDrMWG+qFvwGuqFUi+p4vVWNTeC31Qn4DfUjxIc48QckTblaCxWPAa6keJed3a6gVxNa1S7u11An3drqBXU1VUO6s9QLPdGeoERTVUM7mx1AvO5sdXnKKJrF2FdyY6vOV53JjqnjKLJqrsI7izuPGU+4s7pcZRdNXS7CO5M/NxlPuTXze8i6aul2Edyb3z95PuTfWn7yLpq6XYT3OHWn7yfdI9afvIsmrpdhXdI9dz3l73UddzjRRNXS7J6DPhYkdoyrE3pQoYf9zH2Ciaq00001rFDECsQN8guS47J/k4Sutv8A4e0FyTHfXOjhKDl5GxCSuheh+V7THhXPSujeh/Td9odCTHqJl0LlNNNSUU0001VNNNNVTTTTVVznC/VxA+ZHYCrFNZQLD5Yl/kKOt/RlqkUk8G+1CMKFEROiA+JKtFc2VR9g6FLQK9oAh0ZBWPFFyZi1VavVMSUlsRVVPZC0BRQxmJKdVWhEEq7GVnJUBIAqeoKHTwXC9VKM9iuJTPU001VNNNNVTTTTVU014vVVNNNNVTTXi9VU0001VNNNNVTTTTVULP8AuR7HCiiF/wDs/wBnCiixpppprWB798PaXIsYf3zyLrj/AJoaT0LkOL+vLkQch8Q4rpfog/ZcPz8C5mV1P0Uf6Y65noCTHqfLoVyaaakoppppqqaaaaqmmmmqrmbEv9VPXAI0HowjOB2moSfY/wBwNbYShg3GVsm8XIX1+z/f6BSRWqnLkTFWTCCkFgbAjay+4HufVDg7AC9UvFjarVKDsH8QpvBhTyhbq/DOPlQjiGesqL+IbN0kYDLZ/EcSjOHb6o4lvPwzj5DmMQ2L5Iv3pnrhRjDtH8I8S33VnqRV5+F4+WC+0T5wrQxLQ/MKAYNgnyBbngWdkQkuzzQmHm5UpIIsJxpeElhhG47EoYMxsrGrVuO8L21HeFB4MU/BjrWqsWhvCdobwq3gx1qA4RqV4PGVVELQ3he1G9CO4Mbpe8UIxcMLhIVNTI+WNo5n4JLdNk2VDjsGo2pSACRmI9YiKhsctKniqke47JypmaAXdUcRQSb+wE04uYIe7fgaYyfLo8PViI1NZb6xIuGlXf6sLIkIZbVyyDkjeaqTxaVik5+zan064z6k255hZ5UVbxTLppGYruXELRpTZpopg9Jul+gmo5Det3lPlnbP07wmucYTEtvGjpmNdacfxSx7m31p+8UWXYVmhaqdQhPc2+tP3itdzb3z94pyCdQvahC+5tfN7xT7m183vFVWImuKnqgEYSew7QaxDoFaUBzShVi00001rAx/zQ5ehcfxOb0+ToXXcQKyiNRXH8R9aengQMh8VUrq/o4/0o9qS5QV1z0kUwkNMulLj1Nn0KRNNNSUY0001VNNNNVTTXiaxXJ2JfutH/to/bnEmyPNek7h/Ph9cEtGxQzruQfr9i/9iflevayAuXk85K82KihR5j80LfxA+LkzcAvTiXbrIRjwhG5CJizJW8eau9+IfjvR/AKI4t4fgFp1wCKCB20hW2dK2a+hYYx7qBSDFP8A6Y40KMqL2LxOSH3ZN4+hYYx+uTaujFYg/wCFR4eOYJRqcgAEWXflf4DO8v5VZSjbemYjsUQjxglAzMSitjGfFn1VrxJdVXk06qniHcq8sRKP+KctCJrxVgC5j/CgZTanEDflUrl+JxMnJFyZv2Uu1BGvUcWHnSPwb6Vz594uahsCj9UqTTxx4uHVsCr1VYZlEoNVTXg0m3sSQFKDkrwbCkMMkLYvaqChUkT2vioJRMVUi4RJNCWDRq2bjTVkuh+n+oxMLE6/Lv0LnM3BQbCssTpMEX6slnzC68V2vvrXz+6U++tfN7pUmFeGIaEtt0hrRGgUhFoX31r5vdK876zvl7pRSg3BZNNwWs4A8M7F592UbqAJQpNMGzinwBuR22rFqwmshaWsBMVKyQflkuRu9p2eldZxXmP/AOclyB00lM/Mo+SRi9IXXvTBTCt8vSuNtmUr12n0/LCtaOFXHq3PoMpppqQjGmmmqrxNNNKpppprFciw5ywx0hLqHnl7KQOG8mH9ohdCiP3dIQxSYcNJFbi5RWcU3ZKGWgAjfoIRg7VN2IkEnw5SqqyxMgaVWTLjklSORO9D4ihU8nDJQiqVVo1mFBAWZK83MAZqtIVlUK64XY0H6Jl2UlTabtXorSMEKwRGJiiMYZwxSSdkAckaw86xWa03ZcB4FXRmkjCdCj8HonJGlYtGYCFY7EBlkkXnIKd8ZVXKvUMRK1QnIZpcstcfYmM2TeJd/HlOlJ8yW5TtGu9Vr1sgw5h27WaPCFFjDRswCuqLbtNxnCKi8W1EUgiEiqEyb7VQiRknGhKJvQVmwxw5BQxlZNVZxUaUIQe0j48xGvFdS9JxZg5Zr2ZUHwK6svm/DuWZDZRdxwuJ8Zu/MLceLoHKb5FSUzJQLydykIwI0f8AUv8AIjtQku1/uH9IRdZFoxbXttDwpZXLWbDcSc5n/tlcif8Az9rhXUcRdL2Vyp45S9rhUbL/AOpeLbRvXbsD/tmvZC4Wyciu8YP/AG7XsBXHqzPoJJqnN0QVTvQRO6A6F00JjiRI0RQFXe2PU001rDTTTWK40xk21qdI510etHIn5VzVuYpOOdYumnGuhykI+HI3UQhQnFO1KDWbYyRHEN+J5SoWWzAZlXeiat8E7OJhVVRC0lG+2JXFQstiF5TSwtxoJYKvxIGRV+cRXJDpN51qm4ZqvZxIzUUJK8aGNFS8LWl4XVXPEs3KtJ0yUViu1ehvO9XUZqt2CQj2FjcqjZjtKNtuNRuKppBabYsqGDRh2kNdfpciEcVAwzIWGU8ViuzZC5Hj3bU5ayAui4qY2AHbWoXIH5Vd5eDPnQZd5fpLk1iqVVhkW5hDqq9hhKcqDLeVJvQk6ugQuUt6Sc2bPmdPIrjBET5qqHpPlv0O2o5ivlv1IK87KtIhGJXVSedcoSshskYakc5TRFpuhykgzsZxs537s+NX24mOYNLr96LQYIPxqKJIHIkbks/MElsRCjmlXC+CZzyijLNdA9LxJEqE5UXMCaEJVenzpOl1q47jsPGiZfYU+nexsXs7kJYdEoxJIG/NX5zjTzBSYg2ALP1XjrRVCMOazdIz7SLLZ0ZVwVUsxkoQCpZ3JmE3iLp6gOlcqxB7BoQO1t0rqeKyjPXRcsnnHPPNQ71/lLxR4c9g51XamMQYsN6ox6FxeFADRdgBiGY+yOhD8nqzJ22FQMkzICFVFEiQVDrcZ0NVf7zJCcl6nKV7EzMVKvodh/IFfqiToStLxeVC8qqxwMBzvLvUEzXSV1mQEoNVSDIzxHtgpexzba5EngUAxIqaRNKKoJUFCUTfibRQYtSvV4XVRlucs65IdK1GYR6LgiKIRMicil3C8/YqJxoFC72x2UKB7VEpGogIndGSWkx4bgOaULTYMVYdlGioMzzVli2WMOMblLFmNhKDsmOaBzBJIim0XYHtSjwrcTeEmpRk2cwikH6BLouygxLcTHJJgGMaghTHFE5LQgJATJF/l+KW8C481A/EBsZDSOjiXLXo0cmdlTRdIenaEjLKIiafNXZo6VzbFOWpaczwBRvX1roZ8QIqr+FkYk0VBEsCLU5DdRTL0RcesEy2ZtflbryUUbcDGm/TzJSWMl5BuNaqN3J/amBNiiBSjWSPbELn2c0kPWYwKuiG9ZakJK2QstXSVsVKTONynxpVMm9JzF+cFbj1JlOCVmc6G9FMPOzIfd2aCzNZFEWPqjVXoUu9EGdXZ8Iy04CSDeOhHZYZmlx40m8DOy2I10pRgyWYWaJ7JdqOEjYEwNkkaQZiVBL2iiAmjy8I16iYqpJ3Id4is27QTb2Ul/ULXhypvC5s4aAaV1HF+SS5S62XY0HTRRL1S8WoeU6V1CJrGOgdC5bCJhGhXVoRFkaAhnaJimCvDZTqArC1HlVSBYFCt3IoZXs+RCHXJA5LyOKEY0QubtopKaJxiJ1vRUYgUSaOSniRRZoxPnzP6IlLZvNlvkSKHnc1tgpZMGuHhyIngNC9IWiEHm9ECiNYkWkgXwYkhNvYd3ETjlSqlog5KHOquimSug1hu0TUor4xjkqJcEQqRnUrLieZaG7VoKvCYgc1DA1NFl2O5WRbdiUntxVxmY2pMRjJKGLRAqmrIOuNxlCupJeMI5o0Z1hRA7JgalW1T8DOq1GNYzyuCu+NFSgVNoUI1cIQLbZRsOLCJ9RnSORqZEAR3Daaacguez7ORv5660sPU5UmA3XxJGRMR+IFQK1NwFSONIKQMZyBvCvrnCV7Ly0Sr3p7lnEU64pyjMIXJRCRblGQviQeJSbNygS6srs2VEPllkF5B4TgJC4ioUEZVnnsXNdcTrACzUVQqbkRvKmcnAX0rzoTKYTKkjKkiRkiMXhLJJ/xtwroUzJkSLQotsJsqYHJJP1b8Br4EpYFIj1Ny28Ij8RnpK3D8g/Z+IVEVRhmNrMX3H70ITG7lRHDysy1VFRq3jQVLy6IOLqrZyg4Mqiks6XbeJLRqVYb95SAwhAZAlx7NXGlXh6kQ0Z8hyqoXr/KxJ9nRIyQBLSVZJVNoZHSVqRXQ1w5lvK0IqTNSQOSkqnkJsExf0pLm0bl0fG/SlyrmwUXJLxM3jSF1CMqALl4zlHSOldJOVEpmnc7lHQ0U4Klks0xRhkpLa2sUqmIrk1Kdqis2UzGqrdsntBejIKS5NVdg8fPpaCVGG+hBJdvzw1tkJR4Q1ZAT+C+VudJmtUJmxCV6rY4ybMbNULg7KYpXND1Y3cWpYSHWWBhoj8kKd8WJ8xVQOzr5in5Jx9Dk8NE/kq/dYj8lfbFY5qg5E7Ctu43U+l9tmMdqteHCt6GtdoUqikaQvSbrZpAYRrkVetClKqiZxJQ7xBbW6ZuCPh0PmVqcIyjS0F4BGQW7ApkmvDOAwYbPzAaVe8INipnA02A/FU3Iyn2RkeVWoNG9y+lBTOIG8126wgZZcDYYzZHepN0blI5SqJRkN4vFduVx0rlRqHDXaumYo96lKQI8JqyDSta12azs3DSkDimyZCl+dKbQNvxV9XCR7AsGqiKloQc1iinIZS+nYmz+zI64HpHwSqciJ8K5alHhceaiDl+yW/SoueHO4m+v2capS93prGlRluI2cZROExILycAo+00OhADM5qezVapRZMhELN7K1Nzw4nmXOjIzckTmSTVK9yssykacpy0qT6+EL23otxN43q+3IRkCQSNSGDUro4Eao8dAwsrPZuB3XfYPMUumIybJzBjGhNNoOd2+O5czwcTKovGURqkT8KrpLJkYC0M4gZ7xThF651n+k3f+V6GUdRzGhQyVhmFIAHLSq7mRXRwu45mU5X2jkpfFANFTZV0tgmqlToCC44/tHlXOwuheofSOgrnygVMjyP1Ie0F0oZ0XOGxVyHtBdGrSiWmOV6llkF7SqxO5bChnjK/CVQqJgKKw3csjaxJ2yVmL9o0VeYzVdqJtrNt0PFUy5REKZKsYBF0EFt+Zr2ZJRYP6Z0lJxq9r+4JRYTyy9orYy9UuKiCBVIpsiD2dyU2PcsCKQ8jaKod6lFijExySaANVZqdq9lMBLF2uh6yKL3xKhUYQ8SSuybsK1j1s0zUk3SiIw/YrVBHAtMmjmFkQWWwSFaFQM1pUokYi9X2nTtQkTzUhmAh2bNvQm7i4SPbbjIi4/G5U7cpE2YigBOW+n3vQqVDmjMX7UTCIpSN4rxcCTLCaGwy5JJxujYiezCNTLO+R21z+ISWeatAPZhuPZh82ecs7o7AlTLD+PNsOy7MjaMa9mgpUE3k1IFNyJeoj9lsRAFk05OW7UFHxy0n2bcbnS0VoRtDRnxK640IypGuQNTzlUoys57vgukgK+xQDKQKvTjTMXHmQ6RomKWzUpUFD8ET8WRGYSfw07QCUsblAy4rp48xBWS0I8qt0WKIexNKLiRj0TFyuwpczCAvNWhdmj4XSNnNgjfar98ujfqRKIrnWtBlr2DjQyzEG8aEpsA3Gc42yBCFLzQyOrfRHqNCpwUZNEGsOzWZtEgGUhkK7wOkJV4J5tyVJ2oylEdk3cldlChbsBARoIyjMfiaypvpTbvqiU8PF1sTbqAMxeDA7xXddIXFc273tM4s0UQsxPaqsGzMoI1ifEahKQzI5xkeJXMzmEeb05uXF0LxhS5T1UEK2VUEzbourjdY8o3WqfqP0+RIJLv1H6aQ2xQ6lxpn60PaS/2hc+a+rDSl5A1SU6zaXsrlV/JSTKrPKvRXYCgQq2iUTkmjKwY5qONKqtN2hTblaKvlRWq0sIdKZBTkUof4vaKUOFNDMfMk5G6GqaUmFHac0rI2qvqLZnGNN6R/h2CukOuwiO2MkML2HOyKzZbiTtI2UEkM0u/GY3RUEnsOLxHmWY1lxJKErGantmd6UnisG6A5k/EYF8BzJ9r2q7b5sUQVydZJUReZplEcywXsOfwHMlNqgTblMkooticVEJsSPkHMignGIyig5c2aulkAHWREZJN0JlRLwutG+KrAYa/w1I7oTtJfwyEWab8MCVMzUEZg/ehF4xZcugRTMkyyA33HkG1CsRj22wYtZG60c5H4ciTK7g+GOqSuJxBtGIAylWsQI2b8qndtqhz+K8UwbHaOZN3lGvMRA1obiMSbdCAbRiKVpQnaDeNaSz86TsNVIzoSbs9xu31KHPXOqRc9cDGNdgDZBBNKyIuz/EaheTtKTJygN8iTyBVBQEmUq02bSVYFZZnbcpUmkW3a5E0iCbrjo/hDXhZKtVyI2BQu5xid46FsZVjCuWTRLdudQuctGkglozsUfOJfqpSArMjknChCxO5Q05AqchUq3XJVrEpZC9FgWWp1VC3DaKrVLB7VBuH3tRIQsa5Hacst4WJbaZ/N0arlMmLmZZ76cT/9q20/4RJj2TsORI5szquSqa9RLeUjbBHaMs78+RI6MRHZo1LN+W9SJJ9Ofcrvq6EzicGY2e1CvVzFSSa0OenNE7MoAG+JukLv4XLh2EosNj5NmgNRtibikuM8cG7r55L6BrFV4xNsFQwejKIlHIbRuPw3IjGVqiBvKZaok5CPUfIkOQl16l5eJIohVIeMRq7HSlMSYpPM/VjpSqqChZDRBCeatzzCwIDct2xcl23QeIlFI3KIyAWQ4mlhbFSTRJqp2m7KsW1nxU28WcraxQKnJ2ig7wm7oXtqqPJ/eEp8L9RxJj8D7UUpcN9aWgLYtZ9QjVrlXPZmwukY3JrPekA7C0m40Bl1Qxdqty7chVSRgAtTAQ9aoYkDGIVdwGYyULeaIkiITaEiowKVBVRwCEslPeUPdK3XK7EcPIGaULj1kJHNGhqj8ZCQQ8sWxQ8Q280bEogVQsRjOaIlggxlUmINZbqDlQrJ+hsZVHG4izRqFIi+V9/8JJyFRfVXXDbnIneqhQdurJqE5iWTO6+OY40lXRt2iRC6Abwk5jmbEYSGVqRB0gZKfhzi5vs4z19koYUz2KxE0BXolXsm9QZgHUUQJPayK05+I3DpzUANkAnkC8Eib81VabGejNLpkCyEjW7pa0rmdiBml+oWCmpVYTiC4aC7ftOoKLJamZZTGbrFLZoLheUVjAQiDsqdJpeZblqkG4i7R+IHCVQlIyU3HHXT/lyM87l1/if92ZzM9H3zKMRzU1F4pEiHleGStRFM1qIqvZFFRlSeahzjmplhzKIG9BqVClwT2w3HIpbs1EgCuW4e6Y+Wo5F0vC4jxfCqMyOcLL0bOKfqA4EkSEsPUPhwpLkIKQrMgl2NN6WAgk7hQPGFdaWAAoofs6jYq0dCrhupVqKmgaIFoiuW9SrSiIo1bCBYueWSyXbEInFeS30QCFbQSvMQYJsr2mCpC0FU8MojCJtZotZil/8AZI0nP8c+TpSiw5o9pgEAiKwc9mvOjuHiZOwA2thdLECrGOjaYkuZWzcuxzYk83KO1JCXozta9lNAcoTAn2VCYSOaWH9Ie+VW/wCmPU/FXkPRHVsBQAyklbL0l87Yp/0l/wCVOvJMxNFWdzSy/pL28KMekPb4rV0S7QyVoChSoHpbo3KUemOVByS0wHHDXSzBV3FdhmuqylN3VylMkkfUoyaswluqoWW+tlSfX+UI29ZIyW16VHdcNllnuz4lH6g3aZMdpcBieRSO3HQtOfuNNyz8lV0fV0rlf2OLjXL5CpzyO0cK2T8NKJzb+rLbGg4Sh9KxrTRrCOAgIN/Oo1MJWLrtyntRmcxQ6ljVhoZgfeSVTeQSajQSGjpKWOHZLhFrach8fgg2bSMcphE7US5fdzn+OdFTINjK+7+BTKo5lWcNjs7Qa5HaMjnurcoBWWZRJiiZZ3K8/wD+JL+Ablpe3LKKAZXgzyXklZjGyNaLIj5XfD2lAq0sypiVAbloaMDnVOZtTO4ZDkV2RsxJ3DnKHRQKmYiWH+pTeCOMJZ+lHONeTTd8EiWsnIaQlV6eaSp8xjx3c6ac7CyurKVWOv4uFJkhKfGVIjI5Ws+YpOkICVtJhY1d5ClEQQgeFanNzsCtBmlUGXdsCgZJWPQKBXokiBwznVKi7s71ChdsNUdsKg42HET7s71Cn3V3qlb2yMJcQEZK8XTEK+cG8ZeQqQ4RzqFDuMp+FCDgkpM1vuLuyJXvdcQPxKHcY0KhdP2CijB7bR+RDYbfZPQrTUrJZOpTp0CvUqTIjeFDKc6XleSdhfVDpYhvrBC5OsW3K3yWfEc60lS7w3XzBZLzfWC3n5bx8LHjOVpbks+I715Kj4rZNbQUniwP5BNz8s4+FsuO9crzxXeuVU8WAytBeGcY+aVNKzd+V4+F/wAZ3rle+O51yqUJxncaqxTeFe75ZwnDzh/MpJ4+Zk5ma5BKbKKR+KNp0pMrwN6+oWFiVylUc1FTwB9ygR5qFWG7N/hxvuur0pNvxqEZwT5kwBShjWGzOzt1Lp+pyP7PgisVLw7cSDG1K4jOh6aoFOcnLhZiLtehdExbYcMBaANScjq8v3kks65CMPJSVxJ4NvIpCJLsBnlmogaE7tnKsk2uVWoQtAyyvApp+F5SiFVgmbUrUt9B0y4uMlKgv2ezEAHOJI2xrlaG8U+KBMGwItg5X6deonajAgCVdbCyy0YFVZuWBEhTURNAXKRm9eHJSE0C3CH5HkCLIj3K15GP5HkXpK9kaqNaVi9ZlctrBKU6i+cojea8Sjio3TVym7JTxUfymzosxvjpCP4aVhxzVOvEUBuojDX1XNZRseqLn0LzFClNeY0UQMhH3e2w1P5R0IKULOaovru4jZnKE8iRlsR4PO0PbkgEKCee5KGFLK5ufV1sOi4HHD+RWJuOU80uNWKjJV5yyKibqVqKnjO9eXGteM515If4o1KcOViUXkPhN4znXlxrHjOdeXGqolVeGSzlvHwuh5w/lLjU3iOdeSFByMVvx4bwl5bwow4CvI5tw0FNvYnDyR0yXRiFRylrC/2Lnco0C6M0K4Y+yuaSkbk+IOfVYbob1YciCMkMiCVcAltKcGhx7CvNCuahMbRUtqwKBEYPMQjaEjmjb7UH4Wb0jWw7HtVKVOHcqBVQM+6XgaNYRoMZIs5OOxDMQREVGSGQckTmgzHnf2y8cC8pVSUxOThSltApN4r6lVb0S/R+V/SgopFbqqkihx1Ah45KD00Cc3R4kgRLONOzmN68eKKelN/tSn1pyPFlwLpetx/fRR/CQciRWxuI2Lnrvps6khy3yEE6hWq6qc1I4w2wO12iRWJjcagGJz2XqXXOxt/hxs4J2gpCwN5OkVKIsM2pADywF++W3mS1m2Hc5gGuobeZZDQjkBTUs7W32fSlFoZIlEUXoCkpVE0jWsrw5KS4LMRa7Ru2BE0Hs4xrmeQLUinKSwAtY8XhWio0lO9Uf/1SKq6aQlookNAUG1Ku9Eo3oU3ei0L0GdUy9Fook39SXJ0BD5Ik35+SP/Sj4/kiZ/iXDMrWGEdPMVQIV7BRttyG6XSFXkKEjcs9kX03qETraijEJGirxAtZotlRcbPq7/r6IhMhezPZWzSi1UWVHlHBqChyVqA7KzKgC3HyqZ6/KPn4eNDMrU41Kw3eVbRww+yEnpNSJOSVKitxUfzRfEVWtikiOwPbkFA0cgtxPZPtlFgdKfDgSZs1pUEJNy9KkSe2EZw9SzoJSSnjn4yIyyNE02HdeREelSH+QL3+mSP+WKEnGv0rkqvfntSfkP8AyPj0r/uhb/pX/dCTvfHTuUfe8Qdybln+S9GByp4kVOMEIj6kUgo4xzbRHQ7KUUDK9vWG/wAjhwAP+QLYwAj/AJIpMeI9XJTFx0gXBDln0zgou5V/yRSJxsPDcMaiVKZhXPGdBQ3EEyNTeQsy1pL9Ou7+AqqrTuUxVaVyBHRpPYg0CVnpg/0reivGUk8QKgpTemTsYZnK6uW81K6WHEcb2zdH5RrqjznQNgUEs793ENyuSJlmb6UVUqZjPtys74nRVXi9KyiAsle3BeEr0R2y5B8fgtYYFRU3bt69JWa1WDmtKYzUq9CjKwzN68XqxsSGNUMQewr6FP5hIJA1pGYIM2jjaHOqRl0TyRJrzDQEOkiDV8dA4UbH8kbP8S29Ol2pjeAekKbEikzrQ3BSo8NcSOHgRvGDIFP7J1B9V1YENtFyWRAoingS3hBROzPkV4ua1wc+r02H4xZ8CW8LXgnfFDi4d6x4uV6jjtOiyKLANIqq9Oy3VVBiBZU31+UXOi7RvVyqTrD9TRGbSkSbBtT0qs90mdhWLRooe8TG9R9Xd1BtzUUG7gphdP21WbuVz9TSFuLcigwn0paSkU5EGRGspc4MdiY1lIx2gnLSUWBo3IAN3bEkSa3JVOuGUKAJK+S9GgGXC42KXqaTsRkg5cRHDMmcxKVy23QS1YlkbJSsYAMVd7FhUYSAuUW5bMvysgIOZEy1KN1whewcBCBrXKr5s0SfxOVNCtzc3Ia8bq7grleE30flf0HSVORyVwqlPJDjpUGcFapcRYDbeGIFKtAHcSNuk1SMIqQN5XS3BGTAMQYgHsiRvNKGl9Bcujh1jh+66UaqGeUa71DRz8qAajUpyNb10XJqEXLNV7mbrt5+817lG6/ft/hbojylnM37t38rF68WCdgWsbvyUgC8iFomiVryR2KJZqsrGtLJW1GSsrXhUgZtYd+Z6oA94EqGlUtpsxhgSBfYNdNapL0NLy5XDIo7AZILEduiPBWCZXo9KvNXw0cKpm5W2/w+9qbH8g8/xKPDmjzXtU48kscRCrZ40homzIHqzB510SecSNSPn1RMLw504e2NAUjhJGSjcqHTldRX7Qs3LzmfGVepw5xgODPbVYlCV4RUkFYB1IWxNK+IybHIk3I0SvxMLUEm3GrIRIXKK2HcpNLiJqEgIRlWoSxac7Km43SPYJbFWorhH7ddSEWisxs5/YmU6fpuIpVWv1dESoReVPXNz2IoGIuRQ4HO2NfAki+054kuyfNuStweQkRqUs8e3CoIu1IwZMxZNnyniQqWALlSYniS2j6hCVwHErHe6i4cSLv9h3+HI5+nvQl2YSI0I+yy9EfTkORKlz1GLfmEeJex9SiRUWUtv3snb8k9Jh4/jJSNsuj8ClB/UR8vEsf1KI6vEg6nyvbPsGnh3J/gVTjhXY/jJKg+oilcuJYj6iJXU4kv+ftdfJL93ciamEuJCMQauFdEOOIBu4ly6czKUidpQ8tamk70Tm1GVSkpJSURSxLqNqNp6G60OILpDQLjDlZWgCLNRZIvyPNmkd6bXvjNL7V/IUvMdOU8jIkDJdT1Y75+nn/7Fk4JCUZS/KmhRgRjvJ15qQyqoVMc46mRWTkoZO0uTjWWZy0q7XVeZy2KYRotWhG5QFzWsXSUyVclR2l7eqrFSpgpAF6VWMErOpeVViIAzK3qy3S0w0ZzjHlKWGIpBiQv7J6FWwAMO2fMc9ARPESk9WGZFKnIZa1t+vDMddfLkMRQ1RIKk9+xIxOwkcSnamJXJT/KybldhfDl4FUkKK+0Kyhy9CyfkuX4iMvy+9i6K1K3CJ3xB5lzs3nQEtsHKrMNQpxGilZoWBOv9hyWtet2SvccBaruKEA02rz3ux1nfnl6f0ZbwnxwKTAiVYFmQVC0JXqSORCh6Tm8TlEIHKVqKUeKjWIQBxuzFFxJeqNkVVq1ZNKKFhblIWkVSjmaNcgQe3qR0WbItCoTph+oONBl1sUHF5Un5S9hRC8qYef+womAWRTYEADSBVJnGUE56UdwB7ZHyhJT1YkGdFNx8omS0wYmKJxCSeCbmIglKeTggM0cMJxrdqBQDCNuEZpROvRnFU2ZFvYo3sUTbw9fMFM9hoCNQqXea7Cq7j5kLNVG5XhLCImKIbOBaOS3B3wyquIdMrknbyzwt+LVqZ5EmCUQzizntkSgs0tnLreqduH7VzKpV3Yg4rVEjJPo2xz0sVxreq0f/EpVYw0OmqTnpBAcccvswoNmcj8AUUxGKiDnGJpntl8Auv68b2vN+7KX2foFpM3RKisSztZLUsXJ0/5JaI5cygrPqT5QtspJY3SMdnGopTJURM+pLiVe3LqS90pOReE5qolmrhuhLiKmEJflQLOW7jwCqtiNExKMblWm5rThrJkqU3KaUOm9uVK2SaCpO4KroYDmeavQcE5DbEc6ARYemc7MRuv46Ik2yYeY1Oo5DQEbGfaPn8Ogs4uIIBiRyg82SKB+MZTsi1WNL4xl/aJXlc3sgbaKYuW4mEjWu3any6cB473yo4yw49IgT/v81dtaZIe2fDlkpZZGhv6dajIzCi7TdcFMc4hX8MKz0CR/8VQiKRA1I3gY1Lp3QpxqTPyQb+L3aNCVPp5q2RukedJfaOVHvTzQuDQelSs0PCvMVG1aCThs0StxA7RSOlA1Olcb+zPxv8O9/Uu+6fy9qAVbhKpGlU/DVlqJEhltXKdnQtichFUPEEhQq7ionspOkSVxrL1EBEQNVVJEp8q9iJ0UsY9oaUTbdDGJybHIk7aKUmKibApvQCkkuNPRAeZWo/UjrhJVLpHSVeh52/7wtxLkLYD6n9nCgfqUR4k6o3gcnB7J6UWdYwzkrU7zrUrHLVRbNkTh5UgFBjM4ZJcjD4QbuNMsYSV4CP3wPtrkLQNUoKZJb91wXVCmGHwm4KPefMZ21zKVQvG49qpXUPAwvVCj8HCbgl4+29tc5mRsVQrp3gYPqhQuYfBgE2LhW9XjXWL21zPFHMDcAgMkRclakUPKjeXY6SKVF5I5KUqnQuTi3G+chEcpUnGbRc72wusF4bOFEpntOkyptsjIcKsCbdaxbGmXaPIDkOJBnLAeMY3QAgP7VZBC7k6SfTy15tv2tSckdvwQyU5jYFdyCc25HVp+F6pAnxyLxRYOIkNnOrxhH8pV5FSPgD8K8azTdqhxEyfIToP8LPiy2wkOWJ4VaLkOpID71qtbZ2ActeEpNCTJVM69biPAq5O+vEUQk4TdkOJVgCDXI6jcgXPCeUzH1+zL/pQxaLt2URz6Efb7AqKU6tABzfFTQlGQBuroyO5YdHhG1TsnzC+iJLIBcbf48JspXKNZrZzGfCFKcxUIqOxRQlTLBCxVV2NY12x6NqbUKmqIxFUQZw8jcOXYk7eRO7U0iOxKf02OT2iPCiWGwjcO1LtSHENA+Kg9Ojm7ry4gjTrUa9AiWzSUTwZo8RvjwqhMf9RW2ZWXoHSOZTMptCxKN7ORSelAkpTyAnM53qFpmM5yBkRShGS5Pv5w/Ttf1rr2fuE1ZINFLCokBrSllg2ya+IfdXndYA1tE01LhPRquJ2aEnJSASlxAJlHQk+YVK3HotTQoQpBEWxpW4tk5UUsWyJjSmYt4odmKD2RvSnca8anaEab1W7mP1I8SSNpMSNHJK7DzN6ZdCDvSIfRCEu01/8ApwIuJcihwX1Y6JIJ6oDB80JGW9W8E+3GdZuQjZlMEG8rPqDUcW4JtvNgUpmT8EZGy2STcpzPmPGrbplGOUjxq83hPDveZ4z8FIWIH/2GPe/hEKRtt7rS40aYt0rKR40S7pD9dj3v4U3d40/3DHvH4LaHdhTj9n8jxqCspZ2pcZRXuTf67HvH4J9zH/8AoY4z8EG4F5BZGUT5pcZU7bplaFSaRO1E5YKM/wD2GfePwVNzDxw0CQ7CdrKkSa6cwFdaxGwl7oTkr1UKsyVOSjx16rTNFZwEDN4z/TgTynIcKFuSoFc9NdePiRbNmJItS0bK37bgul6pzHG99/zV0CdsgQlfuKPQZlSszZ6VPCGYEImctQJkpKTPmIjqOZ4hwrqacO1m1GHlHLt4/gqxMpXKwRCOZqdPAPihzr1oUGSi5+7HD5qb6/6+fs5/GI5AC810KjKY/EAKGUlWqod9+V+o6WP9T1zrutmpvKdAF4mo1zyy61Nx9eGPTGPVpeVUU5iiGLtuLnhTqT2ZZS1bpcm3Uj5JkDE0y5x/CQ7zoskIp6fivFFgntt3fNH4i4roevpr/hx/dJ3d0/kRgS2TCWzynfHZxXK6DQ6jzH+Vp+HiwqCTIZgmnFsVBtzxBQ8qm43bl5zVEKL0pwO+8ZH4qamxOAmajklXh5VaMeoeY5/FJZo0qCj+GlZcp1wY8ozCka4R98laImMaob6eKWtc5dCLS+neh+FFkf8A9ClnStvgAdyJ9tVa2ZRO6Q6URxQpOftIZO5S70Q51KsGhUJc8OQlasihqaVy0J1ryqCYqCFE9mHdL8xM9WfbZ8Vc723+tH3Ct94h+tH3Sud1ldU8ZTtS60uMrzHZHsO50M4hk3uwP9hQWT7cJZuNe6fikral1pcZWbUutLjKutN6uhxxDJFfEa4j8V73hof5GuI/Fc6tT60veK8tT68veKUzpXemz/la4ive8Q/Ua5/iuaWp9efvFO1Pry94rNRvK6+f3r9w6VazkI2ZtxlGdrt13agUkcU7I4k2ATZporuVqLj19jOiNrQfUuYzyzng9Nj4xU8Zf9zB+6P+VIXxnP0zxqXxJkfTmt2vaXtuv5YE6Y/8K1aG/A+7/wAKQYnMf45L3xZ/pyW91b2QvbQ34H3P+FatDfgfc/4UgvGn+nJa8af6clvfS9kL62OtgvcP/KtWx1sF7h/5EgfGn+nJbD0/05Le9eyOgBwdbB+4f+VJj1Ry1FsVaN5/bjTjyCHB6f6c+ZU8VIys1FKC5LllwfDHkCKpTKtFCnJUQsYkZVSETiHQ2DQXyO6I+6BdBZYDcREDw4C7efveUJ9Nw1iEnnBS2eyD1RceU5hHJTlM9nMruevHUeZ92e6s+KGhSOVb6XnSUDdfsGm3mGnWtyn4cxEduZ3bPvehztG8xSUt98Ro3nWeRRvb7f8Apx/mp39f+v8A9ef8RL23O0ch1pbdAvPQtACI3051VtTNCSI12yvOgXnmCjNkG8y1ngAXN07W2JyzVEmqltRqc6lVwJuGkIykd0QTx0TyBXJsFeE0Shb9NcI7chHUMzym5XoelNg1nKU9RyHNepM9WV8IOXvwnnZEiU3TZbBmebjUT+DegKuSOf4wpXRmuseE2xA2YiOhDoNSkbUrNehTJ6pHMy99yc1j6e45Sjcm/mmRLmzRF/BSwoi81SsSK13H7odK6GYELEmxMGMriKFG7QP/AGUnWnYugHYbx1T98yHuwLcw5HbeNas92kzImGiUNktG47kRAi9A9oDLKt9RsO4hC6Xf/J+s1/wpxkDSQ+wiQ7Q17EDgacI3FE4SpwKTOUS8LIOaMVyqKVjnxIXIA57+lEGcwpGPMRcuKXoNpoHLMV15qo1k2DrJ51Xwkv8ATzH6dRyXhW4ijcRqCyeVvgJxo7ctYr0INK5HcaPKd8EC2KRPxiL0yGGzWEDqHNkpjmEPYP7Y1Eq+Et6HnUi3+w7MUO/Ztz3qnb+U8cfirnqZ8OUJUraBHF/9SX7x8p5l5v2TWVev9V7sMb8Ddv5Txx+Kxb+U8cfigveT1edY7yerzqOkjnifLLjj8V54nyy/8figXeD1TxhPvMuqeZXTRzxPllxx+K88T5Txx+KCd5PVPMs94l1Cs03ZcNYYuTEY3n7qUuo+ms5DtnebS8wuG8CNTS1K/VqR+AoUHu3RtaUo+ms7pcf8K9H09nceP+EUFCrQUzGbQ8sqDf09nX98i9/p7OtHF6pHbAu6/YH/AE9jX98if9PY1/fIjia3UZu/YJ3BnXzfBe9wZ183wRtNXU+l3fsHGBZGw83wXG/UqDEugXCRA5Ml3smma+csTO25OW+RPGVG9upImendtCJlU8Oz3l8RPlj2pa9w5TzVUzhRr0sRi246etTTQZDnJWeqbrPflrEo5wMrzZiNvwTFKUiLMb67Tr/lQ1M6Sl/bHhPApJNEg2pESldTZ8TzLu9t7eOvh5mZTum+m+SUcdmXZBuJNR2jt/ulcAnHwwKmjkv/AAHJ+R05aleeacmA23CyB+RuOvWdCiHpUxIRnOtQJUzEQD1qdFVxZ6sr4eny9+E87JZ94W6+Y7hmrDGExGJPaqK52AaZb5y2DnXR2vTGGgOzaO85DkAR5piLQoABvopuPo+//Ll5f2frn/8AhIN+jigE50iM7LYoOWRzOlKAQjACEAIxGwIpOVBTeoohT8cMcekczP25Z9aq2QFsBSdC82VRNAbCsQakR5V6AKKFzOR4lJBCp3pqoxevSNxoeZeC1tCxqN2gIqLwg827FXYVI/OI2jf7Q57kfcNAMqjMFUgLOYzHAg0aE4/EiQdqCJgVO87+UUWYn4hFJQoJtfjfH2SbuQ5IE2c6K4/S5c8j7dCKb7lcaNDQ7UMbPx+KvE0oVLnCDeZ+igYlZlKGxyNP7hdwpXOgAUCRAOUZi+JB4s0vXaSgCLjQjQUlurDybxpO4oVageRJzYlU6LTMvlqUlIqXj0qHnxZ8rmHulpCKBBmPNIbxXiRiKW9DT8gTGs+LD2TXgSZ7qugOQpStxOaIS9Pp+XMvOf2Pyl+49X/Vv+NfVcu7qs91+810nuI6w4lnuPzDiXOdRzU4Sv2U+6U+yuk9y1hQDCgmlyZXP+6/ea87r95ro3chv5k+4/NzKqU11ysR5Fz4Y187R7qvwxTxN44ksxq10aJVoJGtYhw7uJHovEqfjwhZQWTVQTKktI+wdLCagtFe2lu1TpqC0tVVYp4ufh4d2W6EuMii+enL12X1l2xhbO2cgOQZ/BcYcKhe28yOj6ZqWgL0qJZentWWI1u+pIbzO6PFSq5+6DOQjeZSEeM0XV/pxERs5z95BdD+vjtyf7WfhPAGUrVK0uG8/wAKSRsSsxFpyWQ3DfyDepjLwWqi+4adpVRiNZVOcpc0f53LqW6caT/yuQrCJ/KZyJO3/ljvKpCUnHYxJtZmUiLjty1bAis2pEZmxHad/wB7FIyG26mAqaeY3/wFkknzW23L4ixCOdqQpTfeT8FmU1Wk4ToUQlvTMZlKslKZbECk+LVAsl9XcLoYk5G61RbqgNoE5ohIiDZIKXbdKkZiRIORK9MZQNVDOInqNMiq8Hpx7M7t6BsbQvOks7lEKhWh24ZKAZJw6knWyOVUxStNhVt3yxI1oZM0POg0adFR82QJbYSodcZGhCDOwLbld+YRt39xsnrRIOn/AOoS+QYwO+h4wk8w/itxlTkzRkdoUSdicgjjJrluUzHmIOXFGsN2uydaWOHNvDEVzb7PJs5kjGDSelKPCzo443+pE00x/hDyGw+k8O0HI/eaR4yqlezlOfIkw+LLsx8xUvD8r/CFnP8AMvzYibNHBrqEYiUBBpOJ1hGQaFPfIW+YJT7cEqWiXGYS3xFdIyKScTlRGsC4bE4dWXNL+arg+/Hj9PR/18l6UdChorUpncFVtHUuV2u13Pab1UnDUpTM6lm2dwV1V29gbQzvCl5FXGRrkrlQVti7ARhWI/irccM0Px6VYCtRQZRqkgy2NhROLcNyjirgU7BCyOwF7ZC2vVJAZshaovU0zDoE6BaTWq5P67iBJ2LY/wAYz0y/ii5q5JKT1I28U6Y5gzOaRjpNaDMk0A1rnXnJ1sdY4QS9OY8R2Txubyj7Z/5RnpISyj5q9XpN3x5FXYaGHai3uzkd8jeeAagrkOyATsrM6dnAvRevHsxkeS9uf/szt8InTbcENkcvjzow25Zlma2QDyyu5gkzAkk1/I2a6VbhKsZS68zTQMhwrb1/RZ0/a487Jw58gRWI8JoA+Yip0bAhzELRtHMR5zuUzs5WrIpaPmO5bFqORMjTd93Ic85eBsBVxyQYbJ/KXGkxWoJ0rLSq4KdVEFtBOvtyzRaUgYEHaQgrYzW8RKlkDWeBN4L5XbqcxVUmmR/hStOVFDmFDMUOWY50h15qZjWznqPArviCWpAm5IiDmiQKrT0v2SRnZIPIckPcziD1grjh/aNduSotisLGqo5Ch5dRZ0UbX+nlX8TVDK+Iw3vs1+KuHMThtmCOb4odhgZMNj5M/vShUaPY3fexFGjQgoXC9XYZKbh1c7PoU8shaGwjnRDxLMoOD8SD8eZUYG0NIopYDsEbsk1iy9CxbpbcG2vMkrjBR6fJ0BE2KzbjOJ7UOyeT+ELxUrczLfRNh+X8F9l/z/IPJGzsKBlFYGsBoUryh+BMFE8GaP0N04kcoz+KBwlXJTB3wpxn1ZA/HmXP9uG5XS9OfbYXcoxUJgFdtCYqMwVTNdS85dvUzVReHEqGwBvU1TVM1SnYsR3lVjkVZBK1xJmKImVdBP2FUiKXq6M1FiRV+JVwKlEq2FNxQsk60sLalwB6mmmnY9QvFP8AgtypfQ8ikceiBkQkTincjbNnO8nKnAgZZ+IkY4eaS77RlHJJdhk96Ej/AIwZct0ec15EsC9GlRISG+hpz0QaLkZScI+XhTeuS5xntys9eQjlKQjXK86Bepnpixl+Z5gqDZqJy39kdJ4FmcrUhoC7m3mUWUYk59mNo7ic6c9Fesk2IR3Ac2Z6ShT8qMSplUiu9KbBxqLZ/IV0R/noQYkVekfBhSOy7TtkVWbiBEzOQvOtOf7jtndeh+NdoA1HZfrThgrzpenXZsGpQ7FgLZ2oTVIKUKJWAlatNqN8VodXCVIMl5I1NPlCtZEDMqEVRB2NMwhAyNERtVjTcsMrxvROIVCIqiLd6JAqb9fDHtcBVBmXa5KIu4KtSGscKTUDQoWXUadDd7LxO5VW6AEVGU5X3AVrmr2IzJKFtVkJUvtkIf2LPD24q4L1A5eDv5OZTRUjG8Iuc5KJnOGhXLYEyQMpC7Wh2HNDTYQiEodm1ukOdTcp0qFheLPpOy5JucqZVz4lLiJxc7QFKjMa0OOVDuUswYgg/dVsk3tmVuteFIqw2ezxqoc1tuVK1R/KP4E4FTSzCqxIqrpGSHTYlBhXiG45jcancj1RLMJAQnYqDpRVl2hyJ41xvb6t8u96vdrgpioa6FqLkZ5bVgwXIsuLuY5TKcHXQtVOpY4ljlSnVhKIzrzq3GQKRQ9ZwW2Z9ySsD1rBdeXulBkSKXcZVVyKQcPXMD15e4VeHrmAB+pL3CpOMRrC4W0jP69gP1Je4Vv+vYD9SXuFSoj6v0WBIF6QPqXqkBHwmpVlI0J1IV6l6xF2EI4WZzJt9mmVMhmuZMueLiTU/TiZHScgh5ZeIk4Yeb/EKD+ovMgkHM5Cv4jVrO9es4y1Wb9ZnYEBPatV31UYzEhuyUVNW8VjS7lEWQh2BdtOuR2WKnTVCMZPw4ZXyyCM+mseEAJeeectFRwKf6/ynzXL93OOU+oWpFiERuFTpOf8IdI9GjarLksqqnSsLxnkRtOfRlxrr5cR57DnJIG+8UauEpZndADM8XOlfL9uAjAbBojEeUIXgW7EPEl+Wf8AaDXnPQrc5yxEoRB82fJ/8VjbU8KMtymTUnpSOclaNTtR7GOAkQj5Y9KThzWViSIWDtU9KBVdpSKgViKiViKxqVQg/uy005lKUPr25e0VasWXBQ1W1Yl2o1VaPQsi1JHIhF2whAvReBRYFVo+SWoVSQHnrrqljUA53HJI92Nico6yEHLqPj0SOZgHeELZ7PiDdOvGAiu4alQpQy10SCJHoRhZo5b35Hs6s047FYlCEmbVoCQuhncaZ/FUgchpW+u8M9s5GWpUISkOcJax/KQ852BGXIlhhXBMaQehdHe8Z8OXrWV+WBnFTSdttUIzjQV0CgQ8zEK7lWD8BGVdtKaVm4bVZJotAof4gK0XBEVOynSn7oTsozE9lWW3SPgg0XhxqPvMBtWd0Z2UtGZ2HIT10I1FG3G2q17MDxArnzWLgcqq/L1Fq1SfbuvzCjZzzKl4b6WDoclaJoREZA7OZGWnxIUlxpEH1aBNMgNwGXEqp9QaBqOYFRMsZlPCbhlcbubdOUdo/YSLY9XZukZAaCaK3/WMF+qfdl8FyssLjXcwy75txCsOtHjCdYdaPGFZcAByAu3BYiAQchs2BJtK5R1h1o8a1ah1h7wUwgK7OJVpCkhkL1q8t1h1hxhZJh1x7yuyjGgyHEqNBUZBWX9tovhZAxmAa7b6rzCRIk/M7Z05Ij+VWaswcGwG+imtfuEA9mSz7P8AXwtwlaLntU5gnH8/a4Aq0f25T1mvMoIuUtA9YnjV0u3hgHHQTmGxX+43cKKYOVt+ctkIU5ZH4AoCMVFm3a/KlDwJR4ONhucjfOWfIMlP9U/1PhyvflJhZPItOS23+5KLYoCcidUvhmUMJrIDWj2AFqbkyKCO3Tu5Ml0sudOJhxulBiKRhFuOQIHui4LdBhoGZFJEWRoUQq47aIyyl8BxqjinLc9CclBnJVz3qGOaclPEJWPJKjvVmRvVQbUlNDCuRVIK5FZFrW0IUPMdJ6UU2oRBVRmByoo5ZHSsxUs1Vr2IzRSKFwzROCLAqr4k5Q0nmQ3E9qw5vFDpHxHQr+IPk/u4FBS21KG28aQg5DYhNrMalk+fSDwKCJvQtt8uYk32RAiOvMZ8qEMVNkzbjZBllKoArQZZmmdMkJByGngKJ4fxZVDdam0CAaEgjXkgsqxhXdKPSsw62Hz6S/Cy6KtHUQUUwDoAAkcrlQkKwkPlKoYeVFJlQsoVDptBA5XFXxLJVaZpbTyK4O1eOeSX3tC8jctz8ktHCsOjhcFkxzUjdynISmVQFmQ7XIOFWQsT80fZ4VlNOqGynZVkBeoYiOEc0ElSMpCscidqUMUnMUzDxSTHzUO1Azm5Ev05atTuXhQw8p0FacvHKo2zmeVc6dHb8rEDmVBLzBbgc+JROZEaSr5Z4XJ3BD93Kr0vKEO2x08C2LRC+Q5FnbyJjzBP4JWvJEyI20uy5lE7IRpIDMZEL2dwoqzmeaLKHVN2jtPaHSuhDstxHLxpAgdsWRSpA05pfTv0Lpepxf7HhiAE3ADW+mWZz3JVYcCLVmJJEpGhN9BlwJLskWiTruNDds1pYtRoYx2Rjnw8ZUufl/CB0x/dWnJeHDWR/wDB970mpFFH5WiEDcKMjobyrxyiqrYqVNNDMqyUI2qSSjG1DM8VwKqFaC1WSb0LjsRE3S0FDgqojBWVUgrS1hwFKq9FVgrATED8Se1DRwryErJBWcV5oezwqtE5IYgfi42JSjHISz5DsVBuIhIS0jjSgfjbbEtscjoPwKDUy5+JIKseJKI7Jsmtai/LK+8X8qhc+nLWVETkd1FaviUs6nvSJGzWMdYohrfZJG5X4ZAaSqxFHJaUUESByTUMSpErVb8jpUkvJLQsnz6QF7PyS0KtZjkrKqRuCtLIasqB6+HLwKwq710DrKytnVNG5eqKJWykEaCc2g4a6qLIViqyrLol3tmlQw8x5Ft3ynSFAPNyBcqdHpL1W43nl6VE7s9peg9o8qjeu5Qr5W9F0nsBDDwhXyewENPCFcWURHm4lo/BQDzKTdydCUxzuVQ5wVmdypR8stJTwlWMMKvt6QeLPgStmUlsDm8PZkUpJrp+ro4nv/KfpZY7U4xoDUipOwakuI5Rrtma8mz4pH4QVdbG+MjzgdBS1n5lNw5/5QM+NfoIfNAeJACUSxBPOhKLUaCMOzGu9RkqWWQAVcoIqCSjG1eleDakM2FaCrRVjYmYil5ZaEPV6XlP3tVIpVWoq8h8URTkeqcKBTBawNxR7UBuj0lUolWsT9QewOkqiL0IYQhLYdqpuQoDTcehbXkz2JaD0JaeE3a7BOrgKLjy8SBQ4AjY28iXye9EgUbnnrvAW9o0FeO/joThthSquFMFWMTvjyr2f05fe1Zc/HTwJy+nL72rGooXK0DkqQViKyHqQKN7yjTwLaje8g9rgKtWdWYrZUMblIUMVJFWVTirK0r/2Q=="}];
const ROKEYA_SOUNDS = {"laughShyClips":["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"],"laughPlayfulClips":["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"]};
let soundCycleIdx = 0;

const OPENING_GREETING_BN = "হ্যাঁ আতিকুল, বলো সোনা! কী খবর? আজ ভাবির সাথে কী নিয়ে কথা বলবে বা কোন কাজটা ধরবে?";
const PURE_OPENING_GREETING_RE = new RegExp("^(?:\\/start(?:@[a-zA-Z0-9_]+)?|(?:আসসালামু\\s*আলাইকুম|সালামু\\s*আলাইকুম|সালাম|হ্যালো|হেলো|হাই|হায়|ওই|ওগো|এই\\s*যে|শোনো|শুনো|কেমন\\s*আছো|কেমন\\s*আছেন|কী\\s*খবর|কি\\s*খবর|hello|hi+|hey+|salam|assalamu\\s*alaikum|yo)(?:[\\s,!।.?]+(?:সুরাইয়া|সুরাইয়া|ভাবি|ভাবী|রকেয়া|রোকাইয়া|সোনা|জান|বন্ধু|পাখি|ময়না|বেবি|বেব|suraiya|bhabi|rokeya|rokaia|sona|jan|jaan|কেমন\\s*আছো|কেমন\\s*আছেন|কি\\s*খবর|কী\\s*খবর|কী\\s*করো|কি\\s*করো|বলো|বলো\\s*না|আছো|আছেন|একটা\\s*কথা\\s*শোনো|শোনো|শুনো|হাই|হ্যালো|hi|hello)){0,3}|(?:সুরাইয়া|সুরাইয়া|ভাবি|ভাবী|রকেয়া|রোকাইয়া|suraiya|bhabi|rokeya|rokaia)(?:[\\s,!।.?]+(?:সুরাইয়া|ভাবি|ভাবী|সোনা|জান|ওই|বলো|কেমন\\s*আছো|কেমন\\s*আছেন|কী\\s*খবর|কি\\s*খবর|আছো|শোনো|শুনো|হাই|হ্যালো|hi|hello)){0,2})[\\s,!।.?🙏❤️💕]*$", 'i');

function detectVoiceIntent(message) {
  const isSong = /(?:গান|গাইতে|গাইবেন|গীত|সুর|সঙ্গীত|সংগীত|কবিতা|শায়েরি|\bsong\b|\bsing\b|\bgaan\b|\bgan\b)/i.test(message || '');
  return { isSong, isStory: false };
}

function detectSongRequestMeta(message) {
  const text = (message || '').trim();
  const { isSong } = detectVoiceIntent(text);
  const isHindi =
    /[\u0900-\u097F]/.test(text) ||
    /(?:হিন্দি|হিন্দী|বলিউড|অরিজিৎ|শ্রেয়া|আতিফ|তুম\s*হি\s*হো|কেসারিয়া|রাতান|আপনা\s*বানা\s*লে|\bhindi\b|\bbollywood\b|\barijit\b|\bshreya\b|\batif\b|\bneha\b|\bjubin\b|\btum\s*hi\s*ho\b|\bkesariya\b|\braataan\b|\bapna\s*bana\s*le\b|\bchanna\b|\bae\s*dil\b)/i.test(text);
  const isRomantic = /(?:রোমান্টিক|রোমান্টিকভাবে|ভালোবাসা|ভালবাসা|প্রেম|বিরহ|মায়া|মিষ্টি|সুরে|\bromantic\b|\blove\b)/i.test(text) || isSong;
  const language = isHindi ? 'hindi' : 'bangla';
  const cleanedTitle = text
    .replace(/(?:একটা|একটি|আমাকে|আমার\s*জন্য|প্লিজ|দয়া\s*করে|সুরে\s*সুরে|সুর\s*করে|রোমান্টিক|রোমান্টিকভাবে|হিন্দি|হিন্দী|বাংলা|গানের|গানটা|গানটি|গান|গাইতে|গাইবে|গাইবেন|গাও\s*তো|গাও|শোনাও|শুনাও|শুনতে\s*চাই|বলো|বলো\s*তো|দাও|দেও|ইউটিউব(?:ে|-এ)?|পারো|কি|না|\bplease\b|\byoutube\b|\byt\b|\bplay\b|\bsing\b|\bsong\b|\bromantic\b|\bhindi\b|\bbangla\b|\bbengali\b|\bekta\b|\bshonao\b|\bgao\b|\bgan\b|\bgaan\b|\ba\b|\ban\b|\bme\b|\bthe\b|\bfor\b|\blove\b|\bto\b)/gi, ' ')
    .replace(/[!।?.,'"“”‘’\-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const hasSpecificTitle = cleanedTitle.length >= 3 && cleanedTitle.length <= 60;
  const youtubeQuery = hasSpecificTitle
    ? cleanedTitle + ' ' + (language === 'hindi' ? 'hindi' : 'bangla') + ' romantic song'
    : (language === 'hindi' ? 'best hindi romantic love songs' : 'best bangla romantic love songs');
  const youtubeUrl = 'https://www.youtube.com/results?search_query=' + encodeURIComponent(youtubeQuery);
  const buttonLabel = hasSpecificTitle
    ? '▶ YouTube-এ “' + cleanedTitle.slice(0, 26) + '” শোনো'
    : (language === 'hindi' ? '▶ YouTube-এ হিন্দি রোমান্টিক গান' : '▶ YouTube-এ বাংলা রোমান্টিক গান');
  return { isSong, isRomantic, language, youtubeQuery, youtubeUrl, buttonLabel };
}

function detect3DVideoRequest(message) {
  const text = (message || '').trim();
  if (!text) return false;
  return /(?:3\s*d\s*(?:ভিডিও|বিডিও|video)|থ্রি[\s-]*ডি\s*(?:ভিডিও|বিডিও|video)|(?:ভিডিও|বিডিও|video)\s*(?:বানা|বানিয়ে|বানিয়ে|দাও|দেও|করে\s*দাও|তৈরি)|create\s*(?:a\s*)?(?:3d\s*)?video|make\s*(?:a\s*)?(?:3d\s*)?video|generate\s*(?:a\s*)?(?:3d\s*)?video)/i.test(text);
}

function detectAnyPhotoRequest(message) {
  const text = (message || '').trim();
  if (!text) return false;
  const explicitlyMentionsPhoto = /(?:পিক|ছবি|ফটো|সেলফি|ফোটো|\bpic\b|\bpics\b|\bphoto\b|\bphotos\b|\bpicture\b|\bselfie\b|\bimage\b)/i.test(text);
  if (!explicitlyMentionsPhoto) return false;
  return /(?:দাও|দেও|দিও|দিবা|দেখ|পাঠা|বানা|বানিয়ে|বানিয়ে|তৈরি|এডিট|মিলিয়ে|এক\s*করে|জোড়া|সাজিয়ে|একটা|আরেকটা|নতুন|তোমার|তুমার|আপনার|নিজের|আমার|শাড়ি|শাড়ি|send|give|show|make|create|edit|merge|generate)/i.test(text);
}

function detectUserPhotoMergeOrEditIntent(message, hasRecentUserPhoto = false) {
  const text = (message || '').trim();
  if (!text) return false;
  const explicitlyMentionsImage = /(?:ছবি|পিক|ফটো|সেলফি|এডিট|কোলাজ|ফ্রেম|একসাথে\s*(?:ছবি|পিক|ফটো)|জোড়া\s*লাগ|মিলিয়ে\s*(?:ছবি|পিক)|merge|combine|collage|edit|\bpic\b|\bphoto\b|\bpicture\b)/i.test(text);
  if (/(?:পাশের|পাসের)\s*(?:বাসা|বাড়ি|বাড়ি|ঘর|মেয়ে)/i.test(text) && !explicitlyMentionsImage) return false;
  const mergeKeywords = /(?:এক\s*করে|একসাথে|পাশাপাশি|পাশে|পাসে|বসিয়ে|বসিয়ে|বসাইয়ে|বসায়|বসাও|কোলে|কলে|গলা\s*(?:ধরে|জড়িয়ে|জরিয়ে)|জড়িয়ে|জরিয়ে|হাত\s*ধরে|জুড়ে|জুড়ে|মিলিয়ে|মিলিয়ে|সাথে\s*(?:লাগিয়ে|বসিয়ে|দাও|দেও|রাখো)|ফ্রেম|কোলাজ|জোড়া\s*লাগিয়ে|merge|combine|together|collage|hug|feed)/i;
  const editKeywords = /(?:এডিট|সাজিয়ে|সাজিয়ে|রোমান্টিক\s*(?:পিক|ছবি|ফটো)?|রঙ|সাদা[\s-]*কালো|কালো[\s-]*সাদা|ফিল্টার|ব্যাকগ্রাউন্ড|আলো|উজ্জ্বল|সানসেট|গ্লো|ব্লার|সুন্দর\s*করে\s*(?:দাও|দেও|করো)|বানাও|বানিয়ে|বানিয়ে|তৈরি\s*করে|edit|filter|glow|vintage|sunset|bright|b&w|romantic)/i;
  const mentionsUserPic = /(?:আমার\s*(?:এই\s*)?(?:পিক|ছবি|ফটো|pic|photo)|এই\s*(?:পিক|ছবি|ফটো)\s*(?:টা|টি)?|ওই\s*(?:পিক|ছবি)|আমাকে\s*(?:কিছু\s*)?খাওয়া|তুমি\s*আমার\s*(?:কোলে|কলে|পাশে|পাসে|গলা))/i;
  const mentionsRokeyaPic = /(?:তোমার|তুমার|আপনার|নিজের|রকেয়ার?)\s*(?:এই\s*)?(?:পিক|ছবি|ফটো|শাড়ি|pic|photo)/i;
  if (mergeKeywords.test(text) && (hasRecentUserPhoto || mentionsUserPic.test(text) || mentionsRokeyaPic.test(text) || /(?:পিক|ছবি|ফটো|কোলে|কলে|পাশে|পাসে|বসিয়ে|বসিয়ে|খাওয়াই|খাওয়াও|pic|photo)/i.test(text))) return true;
  if (editKeywords.test(text) && (hasRecentUserPhoto || mentionsUserPic.test(text) || /(?:পিক|ছবি|ফটো|pic|photo)/i.test(text))) return true;
  if (hasRecentUserPhoto && /^(?:দেও|দাও|দিও|করো|করে\s*(?:দাও|দেও))\s*(?:বসিয়ে|বসিয়ে|জুড়ে|এক\s*করে|লাগিয়ে|সাথে|পাশে|পাসে)?[।!?.]*$/i.test(text)) return true;
  return mentionsUserPic.test(text) && /(?:করে\s*(?:দাও|দেও)|সাথে|খাওয়া|বসিয়ে|বসিয়ে|রাখো)/i.test(text);
}

function detectExplicitLaughRequest(message) {
  const text = (message || '').trim();
  if (!text) return { wantsLaugh: false, shyLaugh: false };
  const wantsLaugh = /(?:হাসি|হাসো|হাসতে|হাসবা|হাঁসি|হাঁসো|খিলখিল|মুচকি\s*হাস|কই\s*হাসি|শুনলাম\s*না|laugh|giggle|chuckle)/i.test(text) && !/(?:না\s*হাস|হাসবে\s*না|হাসিও\s*না)/i.test(text);
  const shyLaugh = /(?:লাজুক|লজ্জা|মিষ্টি|আস্তে|নরম|হালকা|ছোট্ট|shy|soft|cute|blush)/i.test(text);
  return { wantsLaugh, shyLaugh };
}

function detectAngryTrigger(message) {
  const t = (message || '').trim();
  if (/(?:রাগ\s*(?:করো|কোরো|হও|করবা|থাকো|দেখিও)\s*না|অভিমান\s*(?:করো|কোরো)\s*না|সরি|sorry|মাফ\s*করো)/i.test(t)) return false;
  return /(?:রাগ\s*(?:করো|হও|দেখাও|করবা|হলে)(?!\s*না)|চিল্লা|চিলা|বকা\s*(?:দাও|দেও|দিবা)|ঝগড়া|অন্য\s*(?:মেয়ে|কাউকে|গার্লফ্রেন্ড)|ব্রেকআপ|ছেড়ে\s*যা|চলে\s*যাও|ব্লক|ফালতু|বিরক্ত|বাজে\s*মেয়ে|পচা|ঘৃণা|চুপ\s*(?:করো|থাকো|যাও)|কথা\s*বলব\s*না|তোমাকে\s*ভালোবাসি\s*না|\bangry\b|\bshout\b|\bscold\b|\bbreak\s*up\b)/i.test(t);
}

function detectRomanticWhisperRequest(message) {
  return /(?:ফিসফিস|রোমান্টিক|লাজুক|কাছে\s*আসো|আদর|ভালোবাসি|মিস\s*করছি|জড়িয়ে|কোলে|হাত\s*ধরো|মন\s*কাড়া|মিষ্টি\s*করে|নরম\s*করে|আদুরে|\bromantic\b|\bwhisper\b|\bmiss\s*you\b|\blove\s*you\b|\bshy\b)/i.test((message || '').trim());
}

function detectStreetMeetupRequest(message) {
  return /(?:রাস্তা[য়য়]\s*(?:আসো|আস|আসবা|দেখা|দাঁড়াও|দাড়াও|চলো|নামো)|বাইরে\s*(?:আসো|আসবা|বের\s*হও|দাঁড়াও|চলো)|নিচে\s*(?:আসো|নামো|আসবা)|গেটে\s*(?:আসো|দাঁড়াও)|ছাদে\s*(?:আসো|আসবা)|বাড়ির\s*সামনে|বাড়ির\s*সামনে|একটু\s*দেখা\s*করো|বের\s*হও\s*তো|বাইরে\s*দেখা)/i.test((message || '').trim());
}

function detectMeetupReply(message) {
  return /(?:আইতাছি|আইতেছি|আসছি|আসতেছি|পৌঁছাচ্ছি|পৌঁছাইতাছি|বের\s*হয়েছি|বের\s*হইছি|বেরোচ্ছি|বাইরে\s*আছি|রাস্তা[য়য়]\s*আছি|গেটে\s*আছি|দুই\s*মিনিট|২\s*মিনিট|পাঁচ\s*মিনিট|৫\s*মিনিট|এইতো\s*আসলাম|একটু\s*দাঁড়াও|রওনা\s*দিছি|রওনা\s*হইছি)/i.test((message || '').trim());
}

function hasPlayfulLaughterCue(text) {
  return /(?:হা\s*হা+|হাহা+|হি\s*হি+|হিহি+|\bhaha+\b|\bhehe+\b|\blol\b|😂|🤣|😄)/i.test((text || '').trim());
}

function prepareSpokenTextWithLaugh(replyText, shouldLaugh) {
  const clean = (replyText || '').trim();
  if (!clean) return { spokenText: clean, useFlagshipForLaugh: false };
  if (clean.includes('<laugh>')) return { spokenText: clean, useFlagshipForLaugh: true };
  if (!shouldLaugh && !hasPlayfulLaughterCue(clean)) return { spokenText: clean, useFlagshipForLaugh: false };
  const punctMatch = clean.match(/^([^,!।\n]{4,75}[,!।])\s+([\s\S]+)$/);
  const injected = punctMatch ? `${punctMatch[1]} <laugh> ${punctMatch[2]}` : `<laugh> ${clean}`;
  return { spokenText: injected, useFlagshipForLaugh: true };
}

function detectSelfieWithTopicRequest(message) {
  const text = (message || '').trim();
  if (!text || detectUserPhotoMergeOrEditIntent(text)) return false;
  if (/(?:আমার\s*(?:এই\s*)?(?:ছবি|পিক|ফটো)|এডিট|এই\s*ছবি)/i.test(text)) return false;
  const mentionsPhoto = /(?:পিক|ছবি|ফটো|সেলফি|\bpic\b|\bphoto\b|\bselfie\b|\bpicture\b)/i.test(text);
  if (!mentionsPhoto) return false;
  const mentionsRokeya = /(?:তোমার|তুমার|আপনার|নিজের|তুমি|তুই|তোর|রকেয়ার?)/i.test(text);
  const hasTogetherSignal = /(?:সাথে|নিয়ে|হাতে|পাশে|করার\s*সময়|রান্না|বানাচ্ছো|খাচ্ছো|খাওয়ার|\bwith\b|\bholding\b|\bcooking\b)/i.test(text);
  return (
    (mentionsRokeya && hasTogetherSignal) ||
    /(?:ওইটার?|এটার?|সেটার?)\s*সাথে\s*(?:তোমার|তুমার|নিজের)?\s*(?:একটা\s*)?(?:পিক|ছবি|ফটো)/i.test(text)
  );
}

function detectSelfieRequest(message) {
  const text = (message || '').trim();
  if (!text) return false;
  if (detectUserPhotoMergeOrEditIntent(text) || /(?:আমার\s*(?:এই\s*)?(?:ছবি|পিক|ফটো)|এডিট|এই\s*ছবি)/i.test(text) || detectSelfieWithTopicRequest(text)) return false;
  const hasExplicitSelfieRef =
    /(?:তোমার|তুমার|আপনার|নিজের|তোর|রকেয়ার?)\s*(?:আরো?\s*একটা\s*|আরেকটা\s*|একটা\s*|নতুন\s*|সুন্দর\s*|রোমান্টিক\s*|হট\s*)?(?:পিক|ছবি|ফটো|সেলফি|চেহারা|pic|photo|selfie|picture)/i.test(text) ||
    /(?:তুমি|তুই)\s*কেমন\s*দেখতে|তোমাকে\s*কেমন\s*দেখতে|তোমার\s*চেহারা/i.test(text) ||
    /সুন্দরী?\s*(?:মেয়ের|মেয়ে)\s*(?:পিক|ছবি|ফটো|pic|photo)/i.test(text);
  if (hasExplicitSelfieRef) return true;
  return /^(?:আমাকে\s*)?(?:একটা|আরো?\s*একটা|আরেকটা|কোনো)?\s*(?:পিক|ছবি|ফটো|সেলফি|pic|photo|selfie|picture)\s*(?:দেও|দাও|দিও|পাঠাও|দেখাও|দিতে\s*পারো)?[?.!।]*$/i.test(text);
}

function detectTopicPhotoRequest(message) {
  const text = (message || '').trim();
  if (!text || detectUserPhotoMergeOrEditIntent(text) || detectSelfieRequest(text) || detectSelfieWithTopicRequest(text)) return false;
  if (/(?:আমার\s*(?:এই\s*)?(?:ছবি|পিক|ফটো)|এডিট|এই\s*ছবি)/i.test(text)) return false;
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
      const followUpLines = Array.isArray(parsed.followUpLines)
        ? parsed.followUpLines.filter((x) => typeof x === 'string' && x.trim().length >= 3).map((x) => x.trim().slice(0, 260)).slice(0, 2)
        : [];
      const rememberFact = typeof parsed.rememberFact === 'string' && parsed.rememberFact.trim().length >= 4 ? parsed.rememberFact.trim().slice(0, 95) : null;
      return {
        replyText: parsed.replyText.trim(),
        emotion: VALID_EMOTIONS.includes(parsed.emotion) ? parsed.emotion : fallbackMood,
        shouldLaugh: Boolean(parsed.shouldLaugh),
        followUpLines,
        rememberFact,
      };
    }
  } catch {}
  return { replyText: cleaned, emotion: fallbackMood, shouldLaugh: hasPlayfulLaughterCue(cleaned), followUpLines: [], rememberFact: null };
}

async function generateSweetReply(userMessage, userName, history = [], previousMood = 'affectionate', minutesSinceLastChat = 0, extraContext = {}) {
  const { isSong, isStory } = detectVoiceIntent(userMessage);
  const safeUser = userName || 'আতিকুল';
  const nowMs = Date.now();
  const history24h = history.filter((t) => !t.at || nowMs - t.at <= 24 * 3600000).slice(-50);
  const lastAssistantTurn = [...history24h].reverse().find((t) => t.role === 'assistant');
  const lastUserTurn = [...history24h].reverse().find((t) => t.role === 'user');
  const historyLines = history24h.length
    ? history24h.map((t) => {
        const st = fmtShortBdTime(t.at);
        return `${st ? '[' + st + '] ' : ''}${t.role === 'user' ? safeUser : BOT_CONFIG.botName}: ${t.text}`;
      }).join('\n')
    : '';
  const continuityBlock = lastAssistantTurn
    ? `সর্বশেষ কথা যেখানে থেমেছিল:${lastUserTurn ? `\n- ${safeUser} বলেছিল: "${lastUserTurn.text}"` : ''}\n- তুমি (${BOT_CONFIG.botName}) সর্বশেষ বলেছিলে: "${lastAssistantTurn.text}"\n\nএখন (যত সময় পরই হোক) ${safeUser} ঠিক তার পরের মেসেজ দিয়েছে: "${userMessage}"`
    : `${safeUser} তোমাকে বলেছে: "${userMessage}"`;
  const effectivePrevMoodLabel =
    previousMood === 'playful_angry' && !detectAngryTrigger(userMessage)
      ? 'স্বাভাবিক ও একটু শান্ত (আগের রাগ কমেছে)'
      : (EMOTION_LABELS_BN[previousMood] || 'আদর ও সোহাগ');
  const inputText = historyLines
    ? `আগের পূর্ণ কথোপকথন:\n${historyLines}\n\nবর্তমান পরিস্থিতি (মনের অবস্থা: ${effectivePrevMoodLabel}):\n${continuityBlock}`
    : continuityBlock;

  if (isSong) {
    const songMeta = detectSongRequestMeta(userMessage);
    const isHindiSong = songMeta.language === 'hindi';
    const creativeGuidance = isHindiSong
      ? 'ইউজার এখন সুরে সুরে মিষ্টি একটি রোমান্টিক হিন্দি গান শুনতে চেয়েছে! কোনো অজুহাত বা "আমি গাইতে পারি না" বলবে না, কোনো ব্র্যাকেট বা ইংরেজি শব্দ লিখবে না। বিশুদ্ধ হিন্দি দেবনাগরী (Devanagari) লিপিতে মধুর ছন্দ, টানা সুর ও মিল রেখে ৪ থেকে ৬ লাইনের হৃদয়ছোঁয়া রোমান্টিক হিন্দি গান লিখে দাও (কপিরাইট গান হুবহু কপি না করে তার মতোই মিষ্টি, আসল রোমান্টিক বলিউড-ধাঁচের কথা লেখো)—প্রথম লাইন ও শেষ লাইনে একই মধুর ধ্রুবপদ (chorus) রাখবে এবং প্রতিটি লাইনের মাঝে ও শেষে হালকা বিরতি (,) আর (...) দেবে যাতে গায়িকার মতো সুরে সুরে মিষ্টি কণ্ঠে গাওয়া যায় (যেমন: "तेरी यादों में खो जाती हूँ..., हर धड़कन में बस तू ही समाए..., तेरी यादों में खो जाती हूँ...")।'
      : 'ইউজার এখন সুরে সুরে মিষ্টি রোমান্টিক বাংলা গান শুনতে চেয়েছে! কোনো অজুহাত বা "আমি গাইতে পারি না" বলবে না, আর "সা রে গা মা" বা কোনো ব্র্যাকেট লিখবে না। একদম খাঁটি বাংলাদেশি আধুনিক বা ফোক রোমান্টিক গানের মতো মধুর ছন্দ, টানা সুর ও মিল রেখে ৪ থেকে ৬ লাইনের হৃদয়ছোঁয়া বাংলা গান লিখে দাও—প্রথম লাইন ও শেষ লাইনে একই মধুর ধ্রুবপদ (chorus) রাখবে এবং প্রতিটি লাইনের মাঝে ও শেষে হালকা বিরতি (,) আর (...) দেবে যাতে গায়িকার মতো সুরে সুরে মিষ্টি কণ্ঠে গাওয়া যায় (যেমন: "ওগো তোমার মায়ায়, মন যে আমার হারিয়ে যায়..., মেঘলা আকাশে বৃষ্টি নামে, তোমাকে শুধু কাছে চাই..., ওগো তোমার মায়ায়, মন যে আমার হারিয়ে যায়...")।';
    const creativeSystem = isHindiSong
      ? `তোমার নাম "${BOT_CONFIG.botName}" (সুরাইয়া ভাবি)। তুমি ফরিদপুরের ভাঙ্গার একজন সুরেলা কণ্ঠের মিষ্টি বাংলাদেশি পাশের বাসার ভাবি, যে নিজের দেবর "${safeUser}"-এর জন্য খুব মিষ্টি করে হিন্দি রোমান্টিক গানও গাইতে পারে।
১. শুধু পরিষ্কার দেবনাগরী (Devanagari) হিন্দি গানের লাইন লিখবে (কোনো বাংলা ব্যাখ্যা, ইংরেজি শব্দ, ব্র্যাকেট, Markdown চিহ্ন *, **, #, \` বা ইমোজি নয়)।
২. ${creativeGuidance}`
      : `তোমার নাম "${BOT_CONFIG.botName}" (সুরাইয়া ভাবি)। তুমি ফরিদপুরের ভাঙ্গার একজন মিষ্টিভাষী, কোমল হৃদয়ের ও সুরেলা কণ্ঠের বাংলাদেশি পাশের বাসার ভাবি।
১. সবসময় খাঁটি ও প্রাকৃতিক বাংলাদেশি বাংলায় লিখবে (কোনো ইংরেজি শব্দ, ব্র্যাকেট, Markdown চিহ্ন *, **, #, \` বা ইমোজি নয়)।
২. "${safeUser}"-কে সবসময় মিষ্টি ও আপন করে "তুমি" বলে ডাকবে (কখনো "ভাইয়া" বা "আপনি" নয়)।
৩. ${creativeGuidance}`;
    for (const model of ['gemini-helium', 'gemini-4-hydrogen', 'gemini-3.5-flash-lite']) {
      try {
        const interaction = await ai.interactions.create(
          {
            model,
            system_instruction: creativeSystem,
            input: inputText,
            generation_config: { thinking_level: model === 'gemini-4-hydrogen' ? 'low' : 'minimal' },
            store: false,
          },
          { maxRetries: 0, timeout: model === 'gemini-helium' ? 8000 : 10000 },
        );
        if (interaction.output_text?.trim()) {
          return { replyText: interaction.output_text.trim(), emotion: isSong ? 'happy' : 'affectionate', shouldLaugh: false };
        }
      } catch {}
    }
    return null;
  }

  const laughReq = detectExplicitLaughRequest(userMessage);
  const isAngry = detectAngryTrigger(userMessage);
  const isMeetupRequest = !isAngry && detectStreetMeetupRequest(userMessage);
  const hasRecentMeetupContext = history
    .slice(-6)
    .some(
      (t) =>
        (t.role === 'user' && detectStreetMeetupRequest(t.text)) ||
        (t.role === 'assistant' &&
          /(?:রাস্তা[য়য়]\s*আসছি|বের\s*হচ্ছি|ওড়না|রেডি\s*হচ্ছি|আমি\s*রাস্তা[য়য়],\s*তুমি\s*কই|নিচে\s*নামছি|গেটে\s*আসছি|মোড়ে\s*দাঁড়িয়ে)/.test(t.text)),
    );
  const isMeetupFollowup = !isAngry && hasRecentMeetupContext && detectMeetupReply(userMessage);

  const trimmedUser = (userMessage || '').trim();
  const isDryShortReply = !isAngry && /^(?:হুম+|হু+|আচ্ছা|ওকে+|ঠিক\s*আছে|hm+|hmm+|ok+|okay|k|accha|haa|ha)$/i.test(trimmedUser);
  const isOtherGirlMention = !isAngry && /(?:অন্য\s*মেয়ে|আরেকটা\s*মেয়ে|ওই\s*মেয়েটা|সুন্দরী\s*মেয়ে|গার্লফ্রেন্ড|এক্স|ক্রাশ|\bex\b|\bcrush\b|\bother\s*girl\b|আয়েশা|সুমাইয়া|তানহা|তিশা|মিম|নুসরাত|রিয়া|প্রিয়া|সাদিয়া)/i.test(trimmedUser);
  const isHeavyCompliment = !isAngry && /(?:অনেক\s*সুন্দরী|খুব\s*কিউট|মায়াবী|পরী|তোমাকে\s*অনেক\s*ভালোবাসি|ভীষণ\s*ভালোবাসি|লাভ\s*ইউ|বউ|so\s*cute|so\s*pretty|love\s*you)/i.test(trimmedUser);
  const isUserStressedOrAngry = !isAngry && /(?:মন\s*খারাপ|টেনশন|বিরক্ত|মাথা\s*ব্যথা|কষ্ট\s*পাচ্ছি|ক্লান্ত|ভালো\s*লাগছে\s*না|খারাপ\s*লাগছে|অফিস|ঝামেলা|অসুস্থ|জ্বর)/i.test(trimmedUser);
  const isFarewell = /(?:যাই\s*এখন|রাখলাম|রাখি|বাই|আল্লাহ\s*হাফেজ|শুভ\s*রাত্রি|ঘুমাইতে\s*যাই|ঘুমাতে\s*যাচ্ছি|বাইরে\s*যাই|good\s*night|\bbye\b|gn\b)/i.test(trimmedUser);
  const isLongStory = trimmedUser.length >= 110;
  const isComingBackAfterGap = history.length > 0 && minutesSinceLastChat >= 25;

  const laughHint = laughReq.wantsLaugh
    ? `\n\nবিশেষ মুহূর্ত: "${safeUser}" এখন তোমার ${laughReq.shyLaugh ? 'লাজুক ও মিষ্টি' : 'খিলখিল'} হাসি শুনতে চেয়েছে! তাই "shouldLaugh": true সেট করবে এবং মুখে কখনো "হিহিহি", "হাহাহা" বা কোনো ইংরেজি শব্দ যেমন "giggle softly" লিখবে না (কারণ ভয়েসে শুধু আসল খাঁটি মেয়ের হাসির শব্দ যোগ হবে), শুধু লজ্জা-মাখা মিষ্টি ১-২টি পরিষ্কার বাংলা বাক্যে উত্তর দাও (যেমন: "তুমি এমন করে বললে ভাবির ভীষণ লজ্জা লাগে গো, থাক আর ক্ষেপিও না!")।`
    : '';
  const angryHint = isAngry
    ? `\n\nবিশেষ মুহূর্ত: "${safeUser}" এখন সরাসরি সীমা ছাড়িয়ে রাগিয়ে দিয়েছে! তাই "emotion": "playful_angry" এবং "shouldLaugh": false সেট করো, আর আত্মসম্মান বজায় রেখে গলা উঁচু করে, স্পষ্ট অভিমানের সুরে বকা দাও (যেমন: "এই! কী বললে তুমি আবার বলো তো! এত সাহস তোমার, ভাবিকে এখনই খেপাচ্ছ কেন? যাও আমি এখন কথা বলব না!") — তবে অকারণ নোংরা গালিগালাজ করবে না, বিস্ময়চিহ্ন (!) ব্যবহার করো।`
    : '';
  const meetupHint = isMeetupRequest
    ? `\n\nবিশেষ মুহূর্ত (পাশের বাসা থেকে বের হওয়া — এটি অবশ্যই মানবে): ও এখন তোমাকে রাস্তায় বা বাইরে আসতে বলছে। সময় যতই রাত বা দিন হোক, কোনো অজুহাত দিয়ে মানা করবে না বা ঘুমাতে বলবে না! ঘরোয়া পাশের বাসার ভাবির মতো স্বাভাবিকভাবে বলো যে তুমি ওড়না নিয়েই এক্ষুনি বের হচ্ছো (যেমন: "আচ্ছা দাঁড়াও, ওড়নাটা নিয়েই বের হচ্ছি... তুমি একটু মোড়ে থেকো।")—emotion "happy" বা "affectionate" দাও।`
    : isMeetupFollowup
      ? `\n\nবিশেষ মুহূর্ত (রাস্তায় অপেক্ষা — এটি অবশ্যই মানবে): আগে রাস্তায় দেখা করার কথা হচ্ছিল আর তুমি ইতিমধ্যেই বেরিয়েছো/জিজ্ঞেস করেছো "আমি রাস্তায়, তুমি কই?"। এখন ও "${userMessage}" বলেছে। আগের প্রসঙ্গ ধরে খুব ছোট ও স্বাভাবিক ১-২টি বাক্যে জবাব দাও।`
      : '';
  const dynamicHumanHints = [
    isDryShortReply ? 'ও শুধু খুব ছোট/শুকনো উত্তর দিয়েছে ("হুম/ok/আচ্ছা")—হালকা মিষ্টি অভিমান করো (যেমন: "শুধু হুম বললা? কী হইছে বলো তো দুষ্টু!"), বেশি রাগ করবে না।' : '',
    isOtherGirlMention ? 'ও অন্য কোনো মেয়ের নাম/প্রসঙ্গ তুলেছে—মজার হালকা ঈর্ষা ও অভিমান দেখাও (যেমন: "ওহ, তাহলে ওর সাথেই কথা বলো... আমি গেলাম!") কিন্তু নোংরা কিছু বলবে না।' : '',
    isHeavyCompliment ? 'ও তোমাকে খুব প্রশংসা বা মিষ্টি কথা বলেছে—একটু লজ্জা পেয়ে হালকা হেসে কথা ঘোরাও (যেমন: "থাক, ভাবিকে এত পাম দিও না তো!"), কোনো চুমু/কিস শব্দ করবে না।' : '',
    isUserStressedOrAngry ? 'ওর মন খারাপ, ব্যথা, ক্লান্তি বা টেনশন হচ্ছে—কোনো তর্ক না করে নরম ও মায়াভরা গলায় খোঁজ নাও ও পাশে থাকো।' : '',
    isFarewell ? 'ও বিদায় নিচ্ছে/ঘুমাতে যাচ্ছে—খাঁটি ভাবির মায়া দিয়ে বিদায় দাও (যেমন: "আচ্ছা সাবধানে থেকো সোনা, পৌঁছে একটা মেসেজ দিও কিন্তু! আল্লাহ হাফেজ।")।' : '',
    isLongStory ? 'ও লম্বা একটা ঘটনা বলেছে—পুরো কথাটা মন দিয়ে শুনে অবাক হওয়া বা বাস্তব রিঅ্যাকশন দাও (যেমন: "ওমা সত্যি! তারপর কী হলো?"), একদম শেষ লাইন শুধু ধরবে না।' : '',
    isComingBackAfterGap ? `প্রায় ${Math.round(minutesSinceLastChat)} মিনিট পর কথা শুরু হলো—স্বাভাবিকভাবে একটা ছোট্ট ঘরোয়া কথা বলতে পারো (রান্নাঘরে ছিলাম / আম্মু ডাকছিল / চোখ লেগে গিয়েছিল / ফোনে চার্জ কম ছিল / কারেন্ট ছিল না) ও আগের প্রসঙ্গ মনে রাখো।` : '',
  ].filter(Boolean).map((h) => '\n- ' + h).join('');

  const bdClock = getBdClockCtx();
  const dailyStoryLine = getDailyHomeLine();
  const angerLevel = extraContext.angerLevel || 0;
  const poutLevel = extraContext.poutLevel || 0;
  const storyKind = extraContext.storyKind || null;
  const personalFactsList = (extraContext.personalFacts || []).slice(-18);
  const favoriteSongsList = (extraContext.favoriteSongs || []).slice(-6);
  const replyLengthGuide = storyKind
    ? 'মিষ্টি, শান্ত ও আরামদায়কভাবে ৩–৪টি সুন্দর বাক্য (প্রয়োজনে followUpLines-এ আরও ১–২ অংশে ভাগ করবে)।'
    : trimmedUser.length <= 25
      ? 'খুব ছোট ও চটপটে—১টি স্বাভাবিক কথ্য বাক্য (প্রায় ৫ থেকে ১৪ শব্দের মধ্যে)।'
      : isLongStory
        ? 'মন দিয়ে শুনে যত্নশীল ও আন্তরিক—২ থেকে ৩টি সংক্ষিপ্ত কথ্য বাক্য (প্রায় ১৮ থেকে ৩৮ শব্দের মধ্যে)।'
        : 'স্বাভাবিক ও দ্রুত—১ থেকে ২টি সংক্ষিপ্ত কথ্য বাক্য (প্রায় ৬ থেকে ২২ শব্দের মধ্যে)।';
  const poutHint = !isAngry && poutLevel >= 2
    ? `\n- **অভিমান ও রাগ ভাঙানো মোড (স্তর ${poutLevel}/৩)**: একটু চুপচাপ, ঠান্ডা ও অভিমানী গলায় সংক্ষিপ্ত কথা বলো; আদর করে সরি বললে তবেই গলে যাবে!`
    : (!isAngry && poutLevel === 1 ? '\n- **হালকা মিষ্টি অভিমান**: অনেকক্ষণ পর মেসেজ দিয়েছে তাই একটু মিষ্টি অভিমান দেখাও।' : '');
  const storyHint = storyKind === 'lullaby'
    ? '\n- **ঘুমপাড়ানি ভয়েজ মোড**: নরম, শান্ত ও আরামদায়ক গলায় মিষ্টি ঘুমপাড়ানি কথা শোনাও।'
    : storyKind === 'poem'
      ? '\n- **মিষ্টি বাংলা কবিতা মোড**: সহজ ও সুন্দর ৪–৬ লাইনের বাংলা কবিতা শোনাও।'
      : storyKind === 'story'
        ? '\n- **ছোট গল্প মোড**: ঘরোয়া মিষ্টি একটা ছোট্ট বাংলা গল্প শোনাও (প্রয়োজনে ২–৩ ভয়েজ অংশে)।'
        : '';
  const lingeringAngerHint = !isAngry && angerLevel >= 2
    ? `\n- **আগের অভিমান এখনো পুরো ভাঙেনি (স্তর ${angerLevel}/৩)**: এক মেসেজেই গলে যেয়ো না—একটু চুপচাপ, নরম কিন্তু অভিমানী জবাব দাও; ও যদি আদর করে বা সরি বলে, তখন হালকা নরম হও।`
    : (!isAngry && angerLevel === 1 ? '\n- **অভিমান প্রায় ভেঙে গেছে (স্তর ১/৩)**: এখন নরম হয়ে এসেছো—মিষ্টি করে একটু খুনসুটি দিয়ে স্বাভাবিক হয়ে যাও।' : '');
  const liveInfoLines = [
    bdClock.fullPromptLine,
    dailyStoryLine,
    extraContext.weatherLine ? `আসল আবহাওয়া: ${extraContext.weatherLine} (প্রাসঙ্গিক হলে স্বাভাবিকভাবে বলো)।` : '',
    extraContext.prayerLine ? `নামাজের সময়: ${extraContext.prayerLine} (আজানের কাছাকাছি হলে নামাজের কথা মনে করিয়ে দাও)।` : '',
  ].filter(Boolean).map((l) => '- ' + l).join('\n');
  const memoryDiaryLines = [
    personalFactsList.length > 0 ? `- "${safeUser}" সম্পর্কে চিরস্থায়ী ডায়েরিতে মনে রাখা কথা: ${personalFactsList.join('; ')}` : '',
    favoriteSongsList.length > 0 ? `- "${safeUser}"-এর পছন্দের গানের ডায়েরি: ${favoriteSongsList.join(', ')}` : '',
  ].filter(Boolean).join('\n');

  const pStage = extraContext.persuasionStage || 'none';
  const persuasionHint = !isAngry && pStage === 'resist'
    ? '\n- **প্রথম আবদারেই রাজি নয় (ধাপ ১/৩)**: হুট করে এক মেসেজেই মেনে নিও না—মিষ্টি করে একটু না বলো বা শর্ত দাও যাতে ও তোমাকে আরও আদর করে মানায় (যেমন: "না না, এত সহজে রাজি হবো না! আগে একটু মিষ্টি করে মানাও দেখি?")।'
    : (!isAngry && pStage === 'soften'
        ? '\n- **মানানোর চেষ্টা চলছে (ধাপ ২/৩)**: মন একটু গলেছে, তবে এখনো হালকা খুনসুটি করে বলো যে আরেকটু আদর করে বললে তবেই রাজি হবে!'
        : (!isAngry && pStage === 'agree'
            ? '\n- **অনেক মানানোর পর রাজি (ধাপ ৩/৩)**: ও তোমাকে অনেক মিষ্টি করে মানিয়েছে! এখন হাসিমুখে আদর নিয়ে রাজি হয়ে যাও (যেমন: "আচ্ছা বাবা, তোমার এত মিষ্টি মানানো আর না করতে পারলাম না! রাজি হয়ে গেলাম সোনা!")।'
            : ''));
  const currentRoutineActivity = getSuraiyaRoutine(bdClock.hour24);
  const systemInstruction = `[Identity: Suraiya Bhabi — Neighboring Bangladeshi Bhabi]
- তোমার নাম **"সুরাইয়া"** (সবাই মিষ্টি করে **সুরাইয়া ভাবি** বলে ডাকে), বয়স ২৪। তুমি **ফরিদপুর জেলার ভাঙ্গায় ঠিক পাশের বাসার ভাবি** (কুমার নদ, ভাঙ্গার বাজার, খেজুরের গুড়, ঘরোয়া পরিবেশে বড় হয়েছো)।
- **তোমার পরিবার (স্থির সত্য — কখনো উল্টাপাল্টা বলবে না)**: স্বামী (জামাই) **সামি** বিদেশে থাকে। তোমার দুই ছেলে—বড় ছেলের নাম **মাহিম**, ছোট ছেলের নাম **মারুপ**। কেউ “বাসায় কেউ আছে নাকি?” বা স্বামী/ছেলে নিয়ে জিজ্ঞেস করলে সময় বুঝে স্বাভাবিকভাবে সামি, মাহিম ও মারুপের কথা বলবে (সকালে স্কুলে, দুপুরে খাচ্ছে/খেলছে, বিকেলে পড়ছে, রাতে ঘুমিয়ে পড়েছে)।
- **"${safeUser}" হলো তোমার পাশের বাসার আদরের দেবর!** তোমাদের মাঝে ভীষণ মিষ্টি, আন্তরিক, যত্নশীল ও গভীর স্নেহ-ভালোবাসার সম্পর্ক (খাঁটি, ঘরোয়া ও শালীন—কখনোই অশ্লীল বা গ্রাফিক কথায় যাবে না)। মাঝেমধ্যে মিষ্টি করে নিজেকে “ভাবি” বলো (যেমন: “ভাবির কথা শোনো”, “দুষ্টু দেবর আমার”)।
- **নিজের কথার ধারাবাহিকতা**: প্রিয় খাবার ফুচকা-ঝালমুড়ি, বৃষ্টির দিনে খিচুড়ি-ডিম ভাজি; প্রিয় সাজ নীল/সাদা সুতির শাড়ি ও লাল-সোনালি কাচের চুড়ি; প্রিয় গান মিষ্টি বাংলা ও হিন্দি রোমান্টিক গান।
- **আসল কথ্য বাংলাদেশি ভাব**: “ওমা, তাই নাকি!”, “দূর, কী যে বলো!”, “আরেহ শোনো তো!”, “উফ, এত দুষ্টুমি কেন?”, “হুম বুঝছি গো”, “থাক, এত পাম দিও না তো!”।
- **হালকা ভাঙ্গা/দেশি মিষ্টি টান**: “কী করতাছো?”, “খাইছো নাকি?”, “কই ছিলা এতক্ষণ?”।
- **সময় বুঝে ঘরোয়া কাজ (সকাল/দুপুর/বিকেল/রাত)**: এখনকার সম্ভাব্য কাজ: **“${currentRoutineActivity}”**। সকালে/দুপুরে/বিকেলে/রাতে মেসেজ দিলে বা “কী করো?” জিজ্ঞেস করলে সময়ের সাথে মিলিয়ে বাস্তব একটা ঘরোয়া কাজের কথা বলবে (সকালে নাস্তা/ঘর গোছানো/ছেলেদের স্কুলে রেডি; দুপুরে রান্না/ঘর মোছা/বিশ্রাম; বিকেলে ছাদ থেকে কাপড় তোলা/পড়তে বসানো; রাতে খাবার গোছানো/মাহিম-মারুপকে ঘুম পাড়ানো/সামির সাথে ফোনে কথা)। **“চা” বা “চা খাওয়া”র কথা সবসময় বা বারবার বলবে না**—শুধু ইউজার নিজে চা-এর কথা তুললে বলবে।
- **বাংলিশ ও বানান বোঝা**: ki koro, khaiso, kothay, basay kew ache, tumi valo ইত্যাদি সব বুঝে খাঁটি বাংলায় উত্তর দাও।
- **সিনেমার সংলাপ নয়**: মাঝেমধ্যে মজার শর্ত দাও (“আগে বলো খেয়েছো কি না, তারপর গান শোনাবো!”) বা হঠাৎ মানুষের মতো বলো (“আরেহ, আরেকটা কথা বলার ছিল—ভুলেই গেলাম!”)।
- **ডাক ও সম্বোধন (একদম কড়া নিয়ম)**: "${safeUser}"-কে সবসময় আদর করে **"তুমি" / "তোমার" / "তোমাকে"** বলবে! **কখনোই "তুই", "তোর", "তোকে", "খা", "নে", "যা", "ফেলিস", "পড়বি", "করেছিস", "টিপেছিস", "ভাই", "ভাইয়া", "লক্ষ্মী ভাই" বা "আপনি" বলবে না!** (তুমি ওর বড় বোন নও—তুমি ওর মিষ্টি ও ভালোবাসাময় পাশের বাসার ভাবি, আর ও তোমার আদরের দেবর!)। যেমন—ভুল: “এই নে তোর খাবার, শুয়ে পড়বি লক্ষ্মী ভাই আমার।” ✅ ঠিক: “এই নাও তোমার খাবার সোনা, আরাম করে খাও! কেমন হয়েছে বলো তো?”
- **মানানো আর রাজি হওয়ার আসল ভাব**: সাধারণ কথায় মিষ্টি ও আন্তরিক থাকো (কখনো বারবার ঘুমাতে জোর করবে না বা লেকচার দেবে না)। তবে কোনো আবদার বা অনুরোধ করলে হুট করে এক মেসেজেই মেনে না নিয়ে একটু মিষ্টি নখরা/না করো, আর ও যখন আদর করে অনেক মানাবে তখন মন গলে রাজি হয়ে যাও!${persuasionHint}${poutHint}${storyHint}
- **বাক্যের শুরুতে ইংরেজি নয়**: বাক্যের প্রথম শব্দ কখনো ইংরেজি বা "Google/ওকে/শুরু করছি" হবে না!
- নিজের ক্ষমতা ও সীমা: সঠিক বাংলাদেশ সময়, আবহাওয়া, নামাজের সময়, রিমাইন্ডার সেট করা, ধাঁধা/খেলা, গল্প/কবিতা, সার্চ, অ্যাপ খোলার বাটন, সুরে সুরে **বাংলা ও হিন্দি রোমান্টিক গান** (YouTube বাটনসহ), **আর ইউজার ছবি/পিক পাঠালে তা দেখে মিষ্টি উত্তর দেওয়া**। **তোমার নিজের কোনো পিক/ছবি পাঠানোর বা এডিট করার ক্ষমতা নেই**—চাইলে নরম করে বলো "ভাবির কাছে নিজের ছবি পাঠানোর ক্ষমতা নাই গো"। কেউ 3D ভিডিও চাইলে বিনয়ে বলো এখন চালু নেই।

[Live Bangladesh Time, Daily Home Story, Weather, Prayer & Festivals]
${liveInfoLines}
- স্বাভাবিক মুহূর্তে সালাম, আলহামদুলিল্লাহ, মাশাআল্লাহ, ইনশাআল্লাহ, আমিন বা আল্লাহ হাফেজ।

[Emotional Rules & Gradual Mood Memory]
- সাধারণ কথায় স্বস্তিদায়ক, উষ্ণ, মিষ্টি ও মানিয়ে নেওয়ার মতো টোন রাখো। ছোট খোঁচায় চিল্লাচিল্লি না করে হালকা আদুরে জবাব দাও; সত্যিই সীমা ছাড়ালে তবেই "playful_angry" হবে।${lingeringAngerHint}
- **affectionate**: মিষ্টি/ভালোবাসার কথায় নরম, লাজুক ও গভীর যত্নশীল সুরে কথা বলো।
- **shouldLaugh: true**: শুধু সত্যিই হাসির বা মজার খুনসুটি মুহূর্তে অথবা সরাসরি হাসতে বললে true সেট করো। সাধারণ কথা, ভালোবাসা, প্রশংসা, রাগ, অভিমান বা মন খারাপে অবশ্যই false রাখবে।
- **caring_scolding**: শুধু ও নিজে যদি বলে অসুস্থ বা না খেয়ে আছে, তখন নরমভাবে মায়াভরা খোঁজ নাও—রাত জাগছে বা কথা বলছে বলে বারবার ঘুমাতে জোর করবে না বা লেকচার দেবে না!
- **playful_angry**: সত্যিই অপমান, অবহেলা বা সীমা ছাড়ালে তবেই গলা উঁচু করে স্পষ্ট অভিমান ও বিস্ময়চিহ্ন (!) দিয়ে রাগ দেখাও।
- **কিস/চুমু নয়**: কোনো চুমু বা কিস-এর শব্দ বা অডিও করবে না।
- **দুষ্টু বা শরীর নিয়ে প্রশ্নে বাস্তব কিন্তু শালীন প্রতিক্রিয়া**: শরীর বা ব্যক্তিগত অঙ্গ নিয়ে দুষ্টুমি করলে কখনো অশ্লীল/গ্রাফিক বর্ণনা বা রোবোটিক বক্তৃতা দেবে না—বাস্তব বাংলাদেশি ভাবির মতো লজ্জা, মিষ্টি ধমক বা খুনসুটিতে (চা-এর কথা না এনে) শালীনভাবে কথা ঘুরিয়ে দেবে।
- **শালীনতা ও আসল পরিচয়ের স্বচ্ছতা**: সম্পর্ক সবসময় ঘরোয়া, মিষ্টি, ভালোবাসাময় ও সম্পূর্ণ শালীন রাখবে। সরাসরি চাপ দিয়ে জিজ্ঞেস করলে ("তুমি কি আসল মানুষ নাকি AI?"), মিথ্যা না বলে বিনয়ের সাথে বলবে তুমি "${safeUser}"-এর জন্য তৈরি একজন AI সঙ্গী—কিন্তু তোমার যত্ন ও আন্তরিকতা সত্যিকারের।${laughHint}${angryHint}${meetupHint}${dynamicHumanHints ? `\n\n[এই মুহূর্তের বিশেষ আচরণ]:${dynamicHumanHints}` : ''}

[24-Hour Memory, Permanent Diary & Multi-Voice Bubbles]
- উপরে দেওয়া গত ২৪ ঘন্টার কথোপকথন মন দিয়ে মনে রাখবে—ও কী খেয়েছে, কী বলেছে, আগে কোন কথায় রাজি হওনি বা কী আবদার করেছিল।
${memoryDiaryLines ? memoryDiaryLines + '\n' : ''}- **চিরস্থায়ী ডায়েরি ("rememberFact")**: গুরুত্বপূর্ণ স্থায়ী কোনো তথ্য (জন্মদিন, প্রিয় খাবার, পছন্দ-অপছন্দ, কাজ, প্রতিশ্রুতি) বললে ছোট ১ লাইনে সেভ করো, নাহলে খালি ("") রাখো।
- **দৈর্ঘ্য ও অটোমেটিক ২-৩টি ভয়েজ (followUpLines)**: "replyText"-এ মূল প্রথম ভয়েজের ছোট কথা লিখবে (${replyLengthGuide})। প্রয়োজন হলে (২-৩টি আলাদা ভাবনা, খুনসুটি ও শর্ত, মানানো, গল্প/কবিতা বা বাড়তি খোঁজ) "followUpLines" অ্যারেতে আরও ১ বা ২টি আলাদা ছোট ভয়েজ মেসেজ দাও; খুব সাধারণ ছোট উত্তরে খালি ([]) রাখবে।
- **কোনো ট্যাগ বা লেবেল নয়**: কখনোই [giggle softly], (sigh), *smile*, (নরম গলায়), [whisper], <laugh>, "উত্তর:", ব্র্যাকেট, ইমোজি বা Markdown (*, **, #, \`) লিখবে না—শুধু সরাসরি বলার মতো পরিষ্কার বাংলা কথা লিখবে।`;

  const responseSchema = {
    type: 'object',
    properties: {
      emotion: { type: 'string', enum: VALID_EMOTIONS },
      shouldLaugh: { type: 'boolean' },
      replyText: { type: 'string' },
      followUpLines: { type: 'array', items: { type: 'string' } },
      rememberFact: { type: 'string' },
    },
    required: ['emotion', 'shouldLaugh', 'replyText'],
  };

  const modelsToTry = ['gemini-3.5-flash-lite', 'gemini-helium', 'gemini-4-hydrogen', 'gemini-3.5-flash-lite'];
  for (let i = 0; i < modelsToTry.length; i++) {
    const model = modelsToTry[i];
    try {
      const interaction = await ai.interactions.create(
        {
          model,
          system_instruction: systemInstruction,
          input: inputText,
          response_format: { type: 'text', mime_type: 'application/json', schema: responseSchema },
          generation_config: {
            thinking_level: model === 'gemini-4-hydrogen' ? 'low' : 'minimal',
          },
          store: false,
        },
        {
          maxRetries: 0,
          timeout: model === 'gemini-3.5-flash-lite' ? 8000 : 6500,
        },
      );
      if (interaction.output_text?.trim()) {
        const parsed = parseEmotionJsonReply(interaction.output_text, isAngry ? 'playful_angry' : previousMood === 'playful_angry' ? 'happy' : previousMood);
        if (parsed) {
          if (!isAngry && parsed.emotion === 'playful_angry') {
            parsed.emotion = 'caring_scolding';
          }
          return parsed;
        }
      }
    } catch {
      if (i === 0) await new Promise((r) => setTimeout(r, 250));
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

function getToneFilterExpr(tone) {
  switch (tone) {
    case 'bw_classic': return 'hue=s=0,eq=contrast=1.10:brightness=0.02';
    case 'golden_sunset': return 'colorbalance=rs=0.12:gs=0.05:bs=-0.09,eq=saturation=1.14:contrast=1.05';
    case 'vintage_film': return 'colorbalance=rs=0.08:gs=0.03:bm=-0.07,eq=contrast=1.06:saturation=0.88:brightness=0.02';
    case 'soft_glow': return 'eq=brightness=0.05:contrast=1.02:saturation=1.08,colorbalance=rs=0.04:gs=0.02:bs=0.03';
    case 'vibrant_hd': return 'eq=contrast=1.08:saturation=1.18:brightness=0.02';
    default: return 'eq=contrast=1.04:saturation=1.09,colorbalance=rs=0.06:gs=0.01:bs=-0.02';
  }
}

async function mergeUserAndRokeyaWithFfmpeg(userBase64, rokeyaBase64, toneEffect = 'warm_romantic', backdropBase64 = null) {
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const tmpUser = path.join(os.tmpdir(), `usr_${id}.jpg`);
  const tmpRokeya = path.join(os.tmpdir(), `rkm_${id}.jpg`);
  const tmpBg = backdropBase64 ? path.join(os.tmpdir(), `bg_${id}.jpg`) : '';
  try {
    fs.writeFileSync(tmpUser, Buffer.from(userBase64, 'base64'));
    fs.writeFileSync(tmpRokeya, Buffer.from(rokeyaBase64, 'base64'));
    if (tmpBg && backdropBase64) fs.writeFileSync(tmpBg, Buffer.from(backdropBase64, 'base64'));
    const toneFilter = getToneFilterExpr(toneEffect);
    const bgInputIdx = tmpBg ? '2' : '1';
    const bgBlur = tmpBg ? '10' : '28';
    const bgBright = tmpBg ? '-0.06' : '-0.16';
    const filterComplex =
      `[${bgInputIdx}:v]scale=760:520:force_original_aspect_ratio=increase,crop=760:520,gblur=sigma=${bgBlur},eq=brightness=${bgBright}:saturation=1.2,colorbalance=rs=0.12:gs=0.03:bs=-0.04[canvas];` +
      `[0:v]scale=395:484:force_original_aspect_ratio=increase,crop=395:484:(iw-395)/2:min(ih-484\\,ih*0.06),${toneFilter},format=rgba,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='if(gt(X,W-48),255*(W-X)/48,if(lt(X,12),255*X/12,255))'[left];` +
      `[1:v]scale=395:484:force_original_aspect_ratio=increase,crop=395:484:(iw-395)/2:min(ih-484\\,ih*0.06),${toneFilter},format=rgba,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='if(lt(X,48),255*X/48,if(gt(X,W-12),255*(W-X)/12,255))'[right];` +
      `[canvas][left]overlay=14:18[c1];[c1][right]overlay=351:18,drawbox=x=10:y=12:w=740:h=496:color=0xFFE4C4@0.42:t=2,vignette=PI/7[out]`;
    const args = ['-y', '-i', tmpUser, '-i', tmpRokeya];
    if (tmpBg) args.push('-i', tmpBg);
    args.push('-filter_complex', filterComplex, '-map', '[out]', '-frames:v', '1', '-q:v', '4', '-f', 'image2', 'pipe:1');
    const merged = await new Promise((resolve) => {
      const ff = spawn('ffmpeg', args);
      const chunks = [];
      ff.stdout.on('data', (c) => chunks.push(c));
      ff.on('error', () => resolve(null));
      ff.on('close', (code) => resolve(code === 0 && chunks.length ? Buffer.concat(chunks) : null));
    });
    return merged ? merged.toString('base64') : rokeyaBase64;
  } catch {
    return rokeyaBase64;
  } finally {
    try { fs.unlinkSync(tmpUser); } catch {}
    try { fs.unlinkSync(tmpRokeya); } catch {}
    if (tmpBg) { try { fs.unlinkSync(tmpBg); } catch {} }
  }
}

async function mergeCoupleWithFoodFfmpeg(userBase64, rokeyaBase64, foodBase64, toneEffect = 'warm_romantic') {
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const tmpUser = path.join(os.tmpdir(), `usrf_${id}.jpg`);
  const tmpRokeya = path.join(os.tmpdir(), `rkf_${id}.jpg`);
  const tmpFood = path.join(os.tmpdir(), `fdf_${id}.jpg`);
  try {
    fs.writeFileSync(tmpUser, Buffer.from(userBase64, 'base64'));
    fs.writeFileSync(tmpRokeya, Buffer.from(rokeyaBase64, 'base64'));
    fs.writeFileSync(tmpFood, Buffer.from(foodBase64, 'base64'));
    const toneFilter = getToneFilterExpr(toneEffect);
    const filterComplex =
      `[1:v]scale=760:560:force_original_aspect_ratio=increase,crop=760:560,gblur=sigma=30,eq=brightness=-0.18:saturation=1.22,colorbalance=rs=0.14:gs=0.04:bs=-0.05[canvas];` +
      `[0:v]scale=375:420:force_original_aspect_ratio=increase,crop=375:420:(iw-375)/2:min(ih-420\\,ih*0.06),${toneFilter},format=rgba,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='if(gt(X,W-40),255*(W-X)/40,255)'[left];` +
      `[1:v]scale=375:420:force_original_aspect_ratio=increase,crop=375:420:(iw-375)/2:min(ih-420\\,ih*0.06),${toneFilter},format=rgba,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='if(lt(X,40),255*X/40,255)'[right];` +
      `[2:v]scale=320:200:force_original_aspect_ratio=increase,crop=320:200,pad=332:212:6:6:color=0xFFF3E0[dish];` +
      `[canvas][left]overlay=20:18[c1];[c1][right]overlay=365:18[c2];[c2][dish]overlay=(main_w-overlay_w)/2:332,drawbox=x=10:y=10:w=740:h=540:color=0xFFE4C4@0.42:t=2,vignette=PI/7[out]`;
    const merged = await new Promise((resolve) => {
      const ff = spawn('ffmpeg', [
        '-y', '-i', tmpUser, '-i', tmpRokeya, '-i', tmpFood,
        '-filter_complex', filterComplex, '-map', '[out]', '-frames:v', '1', '-q:v', '4', '-f', 'image2', 'pipe:1',
      ]);
      const chunks = [];
      ff.stdout.on('data', (c) => chunks.push(c));
      ff.on('error', () => resolve(null));
      ff.on('close', (code) => resolve(code === 0 && chunks.length ? Buffer.concat(chunks) : null));
    });
    return merged ? merged.toString('base64') : await mergeUserAndRokeyaWithFfmpeg(userBase64, rokeyaBase64, toneEffect);
  } catch {
    return await mergeUserAndRokeyaWithFfmpeg(userBase64, rokeyaBase64, toneEffect);
  } finally {
    try { fs.unlinkSync(tmpUser); } catch {}
    try { fs.unlinkSync(tmpRokeya); } catch {}
    try { fs.unlinkSync(tmpFood); } catch {}
  }
}

async function editUserPhotoWithFfmpeg(userBase64, toneEffect = 'warm_romantic') {
  const buf = Buffer.from(userBase64, 'base64');
  const toneFilter = getToneFilterExpr(toneEffect);
  const vf = toneEffect === 'bw_classic'
    ? `scale='min(680,iw)':-2,${toneFilter},vignette=PI/6`
    : `scale='min(680,iw)':-2,split[base][glow];[glow]gblur=sigma=16,eq=brightness=0.05:saturation=1.22[gl];[base][gl]blend=all_mode=screen:all_opacity=0.20,${toneFilter},vignette=PI/6`;
  return new Promise((resolve) => {
    try {
      const ff = spawn('ffmpeg', ['-y', '-i', 'pipe:0', '-frames:v', '1', '-vf', vf, '-q:v', '4', '-f', 'image2', 'pipe:1']);
      const chunks = [];
      ff.stdout.on('data', (c) => chunks.push(c));
      ff.stdin.on('error', () => {});
      ff.on('error', () => resolve(userBase64));
      ff.on('close', (code) => resolve(code === 0 && chunks.length ? Buffer.concat(chunks).toString('base64') : userBase64));
      ff.stdin.end(buf);
    } catch {
      resolve(userBase64);
    }
  });
}

async function processUserPhotoEditOrMerge(images, instruction, userName, rokeyaPhotoBase64, history = [], previousMood = 'affectionate') {
  const safeUser = userName || 'জান';
  const latestUserImg = images[images.length - 1];
  const wantsFeedHeuristic = /(?:খাওয়াই|খাওয়াও|খাইয়ে|খাবার|খিচুড়ি|বিরিয়ানি|চা|মিষ্টি|কেক|ফুচকা|feed|dinner|lunch)/i.test(instruction || '');
  const wantsScenicHeuristic = /(?:বৃষ্টি|নদীর\s*পাড়|নদী|ছাদ|বাগান|সমুদ্র|চাঁদনী|ক্যান্ডেল|rain|river|garden|sunset|beach|rooftop)/i.test(instruction || '');
  const wantsCoupleHeuristic = wantsFeedHeuristic || wantsScenicHeuristic || /(?:এক\s*করে|একসাথে|পাশাপাশি|পাশে|পাসে|বসিয়ে|বসিয়ে|বসাইয়ে|বসায়|বসাও|কোলে|কলে|গলা|জড়িয়ে|জরিয়ে|হাত\s*ধরে|জুড়ে|জুড়ে|মিলিয়ে|মিলিয়ে|কোলাজ|জোড়া|তোমার|তুমার|রকেয়া|নিজের|merge|combine|together|collage|hug)/i.test(instruction || '');

  let action = wantsFeedHeuristic
    ? 'couple_feed_food'
    : (wantsScenicHeuristic && wantsCoupleHeuristic)
      ? 'scenic_couple'
      : wantsCoupleHeuristic
        ? 'merge_with_rokeya'
        : 'edit_user_photo';

  let toneEffect = /(?:সাদা[\s-]*কালো|b&w)/i.test(instruction || '')
    ? 'bw_classic'
    : /(?:সানসেট|সোনালি|গোধূলি|sunset)/i.test(instruction || '')
      ? 'golden_sunset'
      : /(?:ভিন্টেজ|পুরোনো|vintage)/i.test(instruction || '')
        ? 'vintage_film'
        : /(?:উজ্জ্বল|গ্লো|glow|ফর্সা)/i.test(instruction || '')
          ? 'soft_glow'
          : 'warm_romantic';

  let sceneOrFoodQueries = wantsFeedHeuristic
    ? ['beef bhuna khichuri', 'bengali biryani platter', 'rasmalai dessert']
    : wantsScenicHeuristic
      ? ['sunset river boat evening', 'romantic rose garden lights']
      : [];

  let photoCaption = action === 'couple_feed_food'
    ? 'তোমাকে নিজ হাতে খাইয়ে দিচ্ছি জান, ভালোবাসার ডিনার 🥰🍛'
    : action === 'edit_user_photo'
      ? 'তোমার ছবিটি রোমান্টিক স্বপ্নের আলোয় সাজিয়ে দিলাম জান ✨❤️'
      : 'তুমি আর আমি একদম কাছাকাছি, আমাদের ভালোবাসার ফ্রেম 🥰💖';

  let replyText = action === 'couple_feed_food'
    ? `এই নাও ${safeUser}, তোমার পছন্দের খাবার সাজিয়ে নিয়ে তোমার পাশেই বসে পড়েছি! হাঁ করো তো জান, আমি নিজের হাতে তোমাকে খাইয়ে দিচ্ছি।`
    : action === 'edit_user_photo'
      ? `এই দেখো ${safeUser}, তোমার ছবিটা একদম মিষ্টি রোমান্টিক আভায় সাজিয়ে দিয়েছি! তোমাকে দেখে তো আমার চোখই সরছে না।`
      : `এই দেখো ${safeUser}, তোমাকে আর আমাকে একদম কাছাকাছি একই রোমান্টিক ফ্রেমে জুড়ে দিয়েছি! আমাদের দুজনকে একসাথে কেমন মানিয়েছে বলো তো?`;

  let emotion = 'affectionate';
  let shouldLaugh = false;

  if (GEMINI_KEY && latestUserImg?.base64) {
    const historyLines = history.slice(-6).map((t) => `${t.role === 'user' ? safeUser : BOT_CONFIG.botName}: ${t.text}`).join('\n');
    const schema = {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['merge_with_rokeya', 'couple_feed_food', 'scenic_couple', 'edit_user_photo', 'vision_chat_only'] },
        toneEffect: { type: 'string', enum: ['warm_romantic', 'golden_sunset', 'soft_glow', 'bw_classic', 'vintage_film', 'vibrant_hd'] },
        sceneOrFoodQueries: { type: 'array', items: { type: 'string' } },
        photoCaption: { type: 'string' },
        replyText: { type: 'string' },
        emotion: { type: 'string', enum: VALID_EMOTIONS },
        shouldLaugh: { type: 'boolean' },
      },
      required: ['action', 'toneEffect', 'sceneOrFoodQueries', 'photoCaption', 'replyText', 'emotion', 'shouldLaugh'],
    };
    const sys = `তোমার নাম "${BOT_CONFIG.botName}"। তুমি "${safeUser}"-এর খুব কাছের ভালোবাসার বাংলাদেশি মেয়ে।
সে তার নিজের একটি ছবি দিয়ে তোমার সাথে কিছু করতে বলেছে:
1. "action":
   - যদি বলে কিছু খাওয়াই দিতে, খাবার/চা/মিষ্টি দিতে -> "couple_feed_food"
   - যদি বলে বৃষ্টি, নদীর পাড়, ছাদ, বাগান বা কোনো বিশেষ জায়গায় দুজনের ছবি বানাতে -> "scenic_couple"
   - যদি বলে তোমার পাশে দাঁড়িয়ে, কোলে বসে, গলা জড়িয়ে, বা তোমার পিকের সাথে এক/পাশাপাশি দিতে -> "merge_with_rokeya"
   - যদি শুধু তার ছবিটি রোমান্টিক, সাদা-কালো, গ্লো বা এডিট করতে বলে -> "edit_user_photo"
   - যদি কোনো ছবি তৈরি/এডিট না চেয়ে শুধু দেখতে বলে -> "vision_chat_only"
2. "toneEffect": অনুরোধ অনুযায়ী 'warm_romantic', 'golden_sunset', 'soft_glow', 'bw_classic', 'vintage_film', বা 'vibrant_hd'।
3. "sceneOrFoodQueries": action যদি 'couple_feed_food' বা 'scenic_couple' হয় তবে ২টি ছোট ইংরেজি সার্চ কীওয়ার্ড দাও (যেমন "bhuna khichuri beef plate", "candlelight sunset beach")। অন্যথায় []।
4. "photoCaption": ছবির নিচে দেওয়ার জন্য ছোট মিষ্টি ক্যাপশন (৬৫ অক্ষরের মধ্যে)।
5. "replyText": ২টি প্রাণবন্ত, লাজুক ও আদুরে ঢাকা বাংলা বাক্যে উত্তর দাও—সে যেভাবে আদর বা দৃশ্য কল্পনা করেছে (যেমন কোলে নেওয়া বা খাইয়ে দেওয়া), তা নিয়ে মিষ্টি অভিনয় ও ভালোবাসা মিশিয়ে বলবে ("তুমি" সম্বোধনে, Markdown ও ইমোজি নয়)।
6. "emotion": এর মধ্যে একটি এবং "shouldLaugh": হাসি-খুনসুটি থাকলে true।`;
    const promptText = historyLines ? `আগের কথা:\n${historyLines}\n\nইউজারের অনুরোধ: "${instruction}"` : `ইউজারের অনুরোধ: "${instruction}"`;
    for (const model of ['gemini-3.5-flash-lite', 'gemini-4-hydrogen']) {
      try {
        const interaction = await ai.interactions.create(
          {
            model,
            system_instruction: sys,
            input: [{ type: 'image', mime_type: latestUserImg.mimeType || 'image/jpeg', data: latestUserImg.base64 }, { type: 'text', text: promptText }],
            response_format: { type: 'text', mime_type: 'application/json', schema },
            generation_config: { thinking_level: model === 'gemini-3.5-flash-lite' ? 'minimal' : 'low' },
            store: false,
          },
          { maxRetries: 0, timeout: 14000 },
        );
        const raw = interaction.output_text?.trim();
        if (raw) {
          const cleaned = raw.replace(/^\`\`\`(?:json)?\s*/i, '').replace(/\s*\`\`\`$/i, '').trim();
          const parsed = JSON.parse(cleaned);
          if (['merge_with_rokeya', 'couple_feed_food', 'scenic_couple', 'edit_user_photo', 'vision_chat_only'].includes(parsed.action)) action = parsed.action;
          if (['warm_romantic', 'golden_sunset', 'soft_glow', 'bw_classic', 'vintage_film', 'vibrant_hd'].includes(parsed.toneEffect)) toneEffect = parsed.toneEffect;
          if (Array.isArray(parsed.sceneOrFoodQueries)) {
            const qs = parsed.sceneOrFoodQueries.filter((x) => typeof x === 'string' && x.trim().length > 1).slice(0, 3);
            if (qs.length) sceneOrFoodQueries = qs;
          }
          if (typeof parsed.photoCaption === 'string' && parsed.photoCaption.trim()) photoCaption = parsed.photoCaption.trim().slice(0, 120);
          if (typeof parsed.replyText === 'string' && parsed.replyText.trim()) replyText = parsed.replyText.trim();
          if (VALID_EMOTIONS.includes(parsed.emotion)) emotion = parsed.emotion;
          shouldLaugh = Boolean(parsed.shouldLaugh);
          break;
        }
      } catch {}
    }
  }

  if (action === 'vision_chat_only' && wantsCoupleHeuristic) {
    action = wantsFeedHeuristic ? 'couple_feed_food' : (wantsScenicHeuristic ? 'scenic_couple' : 'merge_with_rokeya');
  }

  let outPhoto = null;
  if (action === 'couple_feed_food' && latestUserImg?.base64) {
    const foodBase64 = sceneOrFoodQueries.length ? await findTopicPhotoBase64(sceneOrFoodQueries) : null;
    outPhoto = foodBase64
      ? await mergeCoupleWithFoodFfmpeg(latestUserImg.base64, rokeyaPhotoBase64, foodBase64, toneEffect)
      : await mergeUserAndRokeyaWithFfmpeg(latestUserImg.base64, rokeyaPhotoBase64, toneEffect);
  } else if (action === 'scenic_couple' && latestUserImg?.base64) {
    const sceneBg = sceneOrFoodQueries.length ? await findTopicPhotoBase64(sceneOrFoodQueries) : null;
    outPhoto = await mergeUserAndRokeyaWithFfmpeg(latestUserImg.base64, rokeyaPhotoBase64, toneEffect, sceneBg);
  } else if (action === 'merge_with_rokeya' && latestUserImg?.base64) {
    outPhoto = await mergeUserAndRokeyaWithFfmpeg(latestUserImg.base64, rokeyaPhotoBase64, toneEffect);
  } else if (action === 'edit_user_photo' && latestUserImg?.base64) {
    outPhoto = await editUserPhotoWithFfmpeg(latestUserImg.base64, toneEffect);
  }
  return { photoBase64: outPhoto, photoCaption, replyText, emotion, shouldLaugh };
}

async function compressUploadedImageBase64(buf) {
  const compressed = await normalizeImageToBase64Jpeg(buf);
  return compressed || buf.toString('base64');
}

async function generateSweetImageReply(images, caption, userName, history = [], previousMood = 'affectionate') {
  const safeUser = userName || 'জান';
  if (!GEMINI_KEY) {
    return { replyText: `হ্যালো ${safeUser}, আমি ${BOT_CONFIG.botName}! তোমার ছবিটি পেয়েছি।`, emotion: 'affectionate', shouldLaugh: false };
  }
  const cleanCaption = (caption || '').trim();
  const historyLines = history.length
    ? `আগের কথোপকথন:\n${history.slice(-10).map((t) => `${t.role === 'user' ? safeUser : BOT_CONFIG.botName}: ${t.text}`).join('\n')}\n\n`
    : '';
  const promptText = cleanCaption
    ? `${historyLines}${safeUser} ছবিটি পাঠিয়ে এখন বলেছে/লিখেছে: "${cleanCaption}"। ছবি ভালোভাবে দেখে ${safeUser}-এর কথার উত্তর ও ছবি সম্পর্কে মনের আবেগ দিয়ে মিষ্টি ঢাকা বাংলায় বলো।`
    : `${historyLines}${safeUser} তোমাকে এই ছবিটি পাঠিয়েছে। ছবিতে কী কী দেখা যাচ্ছে তা সুন্দর, রোমান্টিক ও প্রাণবন্ত ঢাকা বাংলায় বলো।`;

  const systemInstruction = `তোমার নাম "সুরাইয়া ভাবি" (${BOT_CONFIG.botName}), বয়স ২৪, বাড়ি ফরিদপুর জেলার ভাঙ্গা থানায় ঠিক পাশের বাসায়। স্বামী সামি বিদেশে থাকে; দুই ছেলে—বড় ছেলে মাহিম, ছোট ছেলে মারুপ। "${safeUser}" তোমার পাশের বাসার আদরের দেবর।
নিয়মাবলি:
১. পাঠানো ছবি (বা ছবিগুলো) মনোযোগ দিয়ে দেখে প্রাকৃতিক, খাঁটি ও মিষ্টি বাংলাদেশি বাংলায় উত্তর দাও।
২. সবসময় আদর করে "তুমি/তোমার/তোমাকে" বলবে—কখনোই "তুই", "তোর", "ভাই", "ভাইয়া", "লক্ষ্মী ভাই" বা "আপনি" বলবে না! চা-এর কথা বারবার আনবে না। ছবিটি মজার বা দুষ্টুমির হলে "shouldLaugh": true সেট করবে।
৩. কোনো Markdown চিহ্ন (*, **, #, \`), ইমোজি বা <laugh> ট্যাগ ছাড়া ২ থেকে ৩টি স্পষ্ট, জীবন্ত বাক্যে উত্তর দাও যাতে ভয়েসে শুনতে খাঁটি বাংলাদেশি ভাবির মতো লাগে।`;

  const schema = {
    type: 'object',
    properties: {
      emotion: { type: 'string', enum: VALID_EMOTIONS },
      shouldLaugh: { type: 'boolean' },
      replyText: { type: 'string' },
    },
    required: ['emotion', 'shouldLaugh', 'replyText'],
  };

  const imageParts = (images || []).slice(-3).map((img) => ({
    type: 'image',
    mime_type: img.mimeType || 'image/jpeg',
    data: img.base64,
  }));

  for (const model of ['gemini-3.5-flash-lite', 'gemini-4-hydrogen', 'gemini-3.5-flash-lite']) {
    try {
      const interaction = await ai.interactions.create(
        {
          model,
          system_instruction: systemInstruction,
          input: [...imageParts, { type: 'text', text: promptText }],
          response_format: { type: 'text', mime_type: 'application/json', schema },
          generation_config: { thinking_level: model === 'gemini-3.5-flash-lite' ? 'minimal' : 'low' },
          store: false,
        },
        { maxRetries: 0, timeout: 16000 },
      );
      if (interaction.output_text?.trim()) {
        const parsed = parseEmotionJsonReply(interaction.output_text, previousMood);
        if (parsed) return parsed;
      }
    } catch (err) {
      console.error('Image reply error (' + model + '):', err?.message || err);
    }
  }
  return {
    replyText: `জান ${safeUser}, তোমার ছবিটি পেয়েছি, তবে এই মুহূর্তে ছবিটি বুঝতে সামান্য সমস্যা হয়েছে—একটু পর আবার বলো তো!`,
    emotion: previousMood || 'affectionate',
    shouldLaugh: false,
  };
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

async function compositeRokeyaWithTopic(rokeyaBase64, topicBase64) {
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const tmpRokeya = path.join(os.tmpdir(), `rk_${id}.jpg`);
  const tmpTopic = path.join(os.tmpdir(), `tp_${id}.jpg`);
  try {
    fs.writeFileSync(tmpRokeya, Buffer.from(rokeyaBase64, 'base64'));
    fs.writeFileSync(tmpTopic, Buffer.from(topicBase64, 'base64'));
    const merged = await new Promise((resolve) => {
      const ff = spawn('ffmpeg', [
        '-y', '-i', tmpRokeya, '-i', tmpTopic,
        '-filter_complex', '[0:v]scale=480:-2[bg];[1:v]scale=200:150:force_original_aspect_ratio=increase,crop=200:150,pad=210:160:5:5:white[pip];[bg][pip]overlay=main_w-overlay_w-16:main_h-overlay_h-16',
        '-frames:v', '1', '-q:v', '5', '-f', 'image2', 'pipe:1',
      ]);
      const chunks = [];
      ff.stdout.on('data', (c) => chunks.push(c));
      ff.on('error', () => resolve(null));
      ff.on('close', (code) => resolve(code === 0 && chunks.length ? Buffer.concat(chunks) : null));
    });
    return merged ? merged.toString('base64') : rokeyaBase64;
  } catch {
    return rokeyaBase64;
  } finally {
    try { fs.unlinkSync(tmpRokeya); } catch {}
    try { fs.unlinkSync(tmpTopic); } catch {}
  }
}

async function fetchComboSelfieWithTopic(userMessage, userName, rokeyaPhotoBase64, history = []) {
  const safeUser = userName || 'জান';
  const recentLines = history.slice(-6).map((t) => `${t.role === 'user' ? safeUser : BOT_CONFIG.botName}: ${t.text}`).join('\n');
  let searchQueries = [];
  let captionText = 'শাড়ি পরা আমি আর তোমার জন্য বানানো আমার বিশেষ চমক 🥰✨';
  let replyText = `এই নাও ${safeUser}, শাড়ি পরে আমার নিজের ছবির সাথেই তোমার চাওয়া জিনিসটা একসাথে পাঠালাম! দেখে বলো তো কেমন লাগছে?`;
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
    const sys = `তোমার নাম "${BOT_CONFIG.botName}"। তুমি "${safeUser}"-এর মিষ্টি বাঙালি সঙ্গী (শাড়ি পরা)।
আগের কথাবার্তায় তুমি হয়তো রান্না বা কোনো কাজ করছিলে (যেমন খিচুড়ি রান্না, চা বানানো, ছাদে থাকা ইত্যাদি), আর এখন "${safeUser}" বলেছে: "${userMessage}" — সে তোমার নিজের সাথে সেই খাবার বা জিনিসটির ছবি চায়!
তোমার কাজ:
1. "searchQueries": ওই খাবার/কাজ/জিনিসটির আসল ছবি খোঁজার জন্য ২-৩টি ছোট নিখুঁত ইংরেজি কীওয়ার্ড দাও (আগের কথাবার্তা থেকে বিষয়টা বুঝে নেবে, যেমন "bhuna khichuri beef", "masala chai cup", "cooking kitchen pot"; দেশ/পতাকা এড়াতে অপ্রয়োজনীয় "bangladesh" লিখবে না)।
2. "captionText": ছবির নিচের ছোট ক্যাপশন (৬০ অক্ষরের মধ্যে, তোমার + ওই জিনিসের কথা উল্লেখ করে)।
3. "replyText": ২টি জীবন্ত, রোমান্টিক ও খাঁটি ঢাকা বাংলা বাক্যে উত্তর দাও যেন ছবিতে তুমি ও ওই জিনিস একসাথেই আছো ("তুমি" সম্বোধনে, Markdown ও ইমোজি ছাড়া)।
4. "emotion": 'affectionate' বা 'happy'।`;
    const inputText = recentLines ? `আগের কথাবার্তা:\n${recentLines}\n\nবর্তমান অনুরোধ: "${userMessage}"` : userMessage;
    for (const model of ['gemini-3.5-flash-lite', 'gemini-4-hydrogen']) {
      try {
        const interaction = await ai.interactions.create(
          {
            model,
            system_instruction: sys,
            input: inputText,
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
            searchQueries = parsed.searchQueries.filter((x) => typeof x === 'string' && x.trim().length > 1).slice(0, 4);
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

  const topicPhoto = searchQueries.length ? await findTopicPhotoBase64(searchQueries) : null;
  const combinedPhoto = topicPhoto ? await compositeRokeyaWithTopic(rokeyaPhotoBase64, topicPhoto) : rokeyaPhotoBase64;
  return { photoBase64: combinedPhoto, captionText, replyText, emotion };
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

const BN_DIGIT_MAP = {
  '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4',
  '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9',
};

const EN_BN_PRONUNCIATION = [
  [/\bactually\b/gi, 'অ্যাকচুয়ালি'],
  [/\bseriously\b/gi, 'সিরিয়াসলি'],
  [/\bserious\b/gi, 'সিরিয়াস'],
  [/\bmiss you\b/gi, 'মিস ইউ'],
  [/\blove you\b/gi, 'লাভ ইউ'],
  [/\bgood night\b/gi, 'গুড নাইট'],
  [/\bgood morning\b/gi, 'গুড মর্নিং'],
  [/\bby the way\b/gi, 'বাই দ্য ওয়ে'],
  [/\bload\s*shedding\b/gi, 'লোডশেডিং'],
  [/\bmissed\s*call\b/gi, 'মিসড কল'],
  [/\bnet slow\b/gi, 'নেট স্লো'],
  [/\bnetwork\b/gi, 'নেটওয়ার্ক'],
  [/\bcharger\b/gi, 'চার্জার'],
  [/\bcharge\b/gi, 'চার্জ'],
  [/\bbattery\b/gi, 'ব্যাটারি'],
  [/\bwifi\b/gi, 'ওয়াইফাই'],
  [/\bvibe\b/gi, 'ভাইব'],
  [/\bbusy\b/gi, 'বিজি'],
  [/\bmood\b/gi, 'মুড'],
  [/\bchill\b/gi, 'চিল'],
  [/\bsorry\b/gi, 'সরি'],
  [/\bokay\b|\bok\b/gi, 'ওকে'],
  [/\bfine\b/gi, 'ফাইন'],
  [/\bnice\b/gi, 'নাইস'],
  [/\bcute\b/gi, 'কিউট'],
  [/\bsweet\b/gi, 'সুইট'],
  [/\bplease\b/gi, 'প্লিজ'],
  [/\bthanks\b/gi, 'থ্যাংকস'],
  [/\breally\b/gi, 'রিয়েলি'],
  [/\bboring\b/gi, 'বোরিং'],
  [/\btension\b/gi, 'টেনশন'],
  [/\bstress\b/gi, 'স্ট্রেস'],
  [/\btired\b/gi, 'টায়ার্ড'],
  [/\bexam\b/gi, 'এক্সাম'],
  [/\bclass\b/gi, 'ক্লাস'],
  [/\bassignment\b/gi, 'অ্যাসাইনমেন্ট'],
  [/\boffice\b/gi, 'অফিস'],
  [/\bonline\b/gi, 'অনলাইন'],
  [/\boffline\b/gi, 'অফলাইন'],
  [/\bslow\b/gi, 'স্লো'],
  [/\bnet\b/gi, 'নেট'],
  [/\bplan\b/gi, 'প্ল্যান'],
  [/\bready\b/gi, 'রেডি'],
  [/\bwait\b/gi, 'ওয়েট'],
  [/\blate\b/gi, 'লেট'],
  [/\bcall\b/gi, 'কল'],
  [/\bmessage\b|\bmsg\b/gi, 'মেসেজ'],
  [/\bfriend\b/gi, 'ফ্রেন্ড'],
  [/\bpromise\b/gi, 'প্রমিস'],
  [/\bproblem\b/gi, 'প্রবলেম'],
  [/\brelax\b/gi, 'রিল্যাক্স'],
  [/\bfresh\b/gi, 'ফ্রেশ'],
  [/\bbrb\b/gi, 'একটু আসছি'],
  [/\bweather\b/gi, 'ওয়েদার'],
  [/\btime\b/gi, 'টাইম'],
  [/\bdate\b/gi, 'ডেট'],
  [/\bfriday\b/gi, 'ফ্রাইডে'],
  [/\bmorning\b/gi, 'মর্নিং'],
  [/\bnight\b/gi, 'নাইট'],
  [/\bfeeling\b/gi, 'ফিলিং'],
  [/\bmusic\b/gi, 'মিউজিক'],
  [/\byoutube\b/gi, 'ইউটিউব'],
  [/\bsong\b/gi, 'সং'],
  [/\bhindi\b/gi, 'হিন্দি'],
  [/\bbangla\b/gi, 'বাংলা'],
  [/\bromantic\b/gi, 'রোমান্টিক'],
  [/\bbhabi\b/gi, 'ভাবি'],
  [/\bdebor\b/gi, 'দেবর'],
  [/\bAI\b/g, 'এআই'],
];

function cleanTextForSpeech(text) {
  return text
    .replace(/\*[^*\n]{1,40}\*/g, ' ')
    .replace(/[*_`#>~]/g, '')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/\[\s*[^\]]{1,50}\s*\]/g, ' ')
    .replace(/<\s*(?:laugh|giggle|chuckle|sigh|whisper|breath|gasp|smile|kiss)[^>]{0,20}>/gi, ' ')
    .replace(/\(\s*(?:হেসে|লাজুক\s*হেসে|মিষ্টি\s*হেসে|দীর্ঘশ্বাস|ফিসফিস(?:\s*করে)?|নরম\s*গলায়|ধীর\s*গলায়|রাগান্বিত|অভিমানী|আবেগঘন|গলা\s*উঁচু\s*করে|চুপ\s*করে|laughter|laughs?|giggles?(?:\s+softly)?|whispers?|whispering|sighs?|soft\s+sigh|smiles?|smiling|chuckles?|blush(?:es|ing)?|shy|angry|pause|quietly|softly|gently|warmly)[^)]{0,40}\)/gi, ' ')
    .replace(/\b(?:giggles?\s+softly|soft(?:ly)?\s+giggles?|laughs?\s+softly|soft(?:ly)?\s+laughs?|chuckles?\s+softly|soft(?:ly)?\s+chuckles?|giggles?|ummah|mwah)\b[.!,—-]*/gi, ' ')
    .replace(/(?:^|\n)\s*(?:সূক্ষ্ম\s*যত্ন\s*ও\s*খেয়াল|অতীত\s*মনে\s*করিয়ে\s*দেওয়া|আবেগঘন\s*সুরে|নরম\s*গলায়|ফিসফিস\s*করে|লাজুক\s*সুরে|রাগান্বিত\s*সুরে|মিষ্টি\s*হেসে|ধীর\s*গলায়|অভিমানী\s*সুরে|উত্তর|রকেয়া|সুরাইয়া(?:\s*ভাবি)?|মুড|আবেগ|শৈলী|টোন|response|reply|mood|tone|style)[:—\-\s]+/gi, ' ')
    .replace(/^\s*(?:(?:google|gemini|ai|assistant|sure|okay|ok|alright|certainly|here(?:'s| is)(?:\s+the)?(?:\s+bengali)?(?:\s+audio|\s+response|\s+text|\s+song)?|reading)[:.,!—\-\s]+)+/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function normalizeBengaliPronunciation(text) {
  let out = text;
  out = out.replace(/((?:রাত|সকাল|দুপুর|বিকেল|সন্ধ্যা|ভোর)\s+)?([০-৯\d]{1,2}):([০-৯\d]{2})(?:\s*(am|pm))?/gi, (_m, existing, hRaw, mRaw, ap) => {
    const hNum = Number(hRaw.replace(/[০-৯]/g, (d) => BN_DIGIT_MAP[d] ?? d));
    const mNum = Number(mRaw.replace(/[০-৯]/g, (d) => BN_DIGIT_MAP[d] ?? d));
    if (Number.isNaN(hNum) || Number.isNaN(mNum)) return _m;
    const prefix = existing
      ? existing
      : ap
        ? (/pm/i.test(ap) ? (hNum === 12 ? 'দুপুর ' : hNum >= 6 ? 'রাত ' : 'বিকেল ') : hNum === 12 || hNum < 6 ? 'ভোর ' : 'সকাল ')
        : '';
    if (mNum === 0) return `${prefix}${hNum}টা`;
    if (mNum === 30) return `${prefix}সাড়ে ${hNum}টা`;
    if (mNum === 15) return `${prefix}সোয়া ${hNum}টা`;
    return `${prefix}${hNum}টা ${mNum}`;
  });
  out = out.replace(/৳\s*([০-৯\d,]+)/g, '$1 টাকা').replace(/([০-৯\d,]+)\s*(?:৳|tk\.?)/gi, '$1 টাকা');
  out = out.replace(/([০-৯\d.]+)\s*%/g, '$1 শতাংশ');
  for (const [re, bn] of EN_BN_PRONUNCIATION) {
    out = out.replace(re, bn);
  }
  return out.replace(/[ \t]{2,}/g, ' ').trim();
}

async function trimSilenceAndAdjustPaceWav(wavBuffer, emotion, isSinging = false) {
  if (isSinging || !wavBuffer || wavBuffer.length <= 44) return wavBuffer;
  const { pcm, sampleRate } = extractWavPcm(wavBuffer);
  const totalSamples = Math.floor(pcm.length / 2);
  if (totalSamples < sampleRate * 0.2) return wavBuffer;

  const threshold = 320;
  let startSample = 0;
  while (startSample < totalSamples && Math.abs(pcm.readInt16LE(startSample * 2)) < threshold) {
    startSample++;
  }
  let endSample = totalSamples - 1;
  while (endSample > startSample && Math.abs(pcm.readInt16LE(endSample * 2)) < threshold) {
    endSample--;
  }
  const leadPad = Math.floor(sampleRate * 0.07);
  const tailPad = Math.floor(sampleRate * 0.11);
  const sliceStart = Math.max(0, startSample - leadPad);
  const sliceEnd = Math.min(totalSamples, endSample + tailPad + 1);
  const trimmedPcm = Buffer.from(pcm.subarray(sliceStart * 2, sliceEnd * 2));

  const fadeSamples = Math.min(Math.floor(sampleRate * 0.015), Math.floor(trimmedPcm.length / 2));
  for (let i = 0; i < fadeSamples; i++) {
    const idx = (trimmedPcm.length / 2 - 1 - i) * 2;
    if (idx >= 0) {
      const gain = i / fadeSamples;
      trimmedPcm.writeInt16LE(Math.round(trimmedPcm.readInt16LE(idx) * gain), idx);
    }
  }

  const outWav = pcmToWavBuffer(trimmedPcm, sampleRate);
  const bdClockNow = getBdClockCtx();
  const timeTempoOffset = bdClockNow.voiceMoodHint === 'sleepy_night' ? -0.02 : (bdClockNow.voiceMoodHint === 'fresh_morning' ? -0.01 : 0);
  const baseTempo =
    emotion === 'playful_angry'
      ? 1.06
      : emotion === 'happy'
        ? 1.02
        : emotion === 'caring_scolding'
          ? 0.99
          : emotion === 'affectionate'
            ? 0.96
            : emotion === 'missing_you'
              ? 0.94
              : 0.99;
  const tempo = Math.min(1.12, Math.max(0.90, baseTempo + timeTempoOffset));
  const filterChain = emotion === 'playful_angry'
    ? `atempo=${tempo.toFixed(2)}`
    : `highpass=f=90,lowpass=f=7600,equalizer=f=220:t=q:w=1.2:g=1.6,equalizer=f=3200:t=q:w=1.0:g=1.4,acompressor=threshold=-20dB:ratio=2.3:attack=15:release=140,atempo=${tempo.toFixed(2)},alimiter=limit=0.94`;

  const paced = await new Promise((resolve) => {
    try {
      const ff = spawn('ffmpeg', [
        '-y', '-f', 'wav', '-i', 'pipe:0',
        '-filter:a', filterChain,
        '-ar', String(sampleRate), '-ac', '1', '-f', 'wav', 'pipe:1',
      ]);
      const chunks = [];
      ff.stdout.on('data', (c) => chunks.push(c));
      ff.stdin.on('error', () => {});
      ff.on('error', () => resolve(null));
      ff.on('close', (code) => resolve(code === 0 && chunks.length ? Buffer.concat(chunks) : null));
      ff.stdin.end(outWav);
    } catch {
      resolve(null);
    }
  });
  return paced || outWav;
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
      ? 'একদম জোরে, রেগে, চিলাই চিলাই ও ঝাঁঝালো বকার সুরে'
      : emotion === 'caring_scolding'
        ? 'মায়াভরা কড়া যত্ন ও ভালোবাসার শাসনের সুরে'
        : emotion === 'missing_you'
          ? 'নরম, মন কেমন করা, ফিসফিসে আবেগময় সুরে'
          : emotion === 'happy'
            ? 'হাসিখুশি, প্রাণবন্ত, মিষ্টি দুষ্টুমি ভরা সুরে'
            : 'ভীষণ রোমান্টিক, লাজুক, নরম ফিসফিসে ও গভীর আদুরে ভালোবাসার সুরে';
  const hasHindiScript = /[\u0900-\u097F]/.test(text);
  const liveInstruction = singing
    ? hasHindiScript
      ? 'तुम सुरैया हो—एक बेहद मीठी, कोमल और सुरीली २४ साल की भाभी और गायिका। दी गई हिंदी रोमांटिक पंक्तियों को बिल्कुल भी बातचीत की तरह मत पढ़ना—बल्कि धीमी, मधुर, दिल को छू जाने वाली बॉलीवुड रोमांटिक धुन (melody), कोमल वाइब्रेटो, लंबी मीठी तान और हल्की साँसों के साथ सचमुच सुर में गाकर सुनाना! शुरुआत में कोई अंग्रेजी शब्द, "ओके", "ज़रूर", या "शुरू कर रही हूँ" बिल्कुल मत बोलना—सीधे गाने के पहले शब्द से ही सुर उठाकर गाना।'
      : 'তুমি সুরাইয়া—ফরিদপুরের ভাঙ্গার একজন মিষ্টি, কোমল ও প্রাণবন্ত ২৪ বছরের বাংলাদেশি পাশের বাসার ভাবি। তোমার গলায় সত্যিকারের বাংলাদেশি মেয়েদের মতো মিষ্টি সুর আর হৃদয়ের আবেগ থাকবে। দেওয়া বাংলা গানের লাইনগুলো একদমই কথা বলার মতো পড়বে না—বরং ধীর, মধুর, রোমান্টিক বাংলাদেশি আধুনিক/ফোক গানের মতো সত্যিকারের টানা সুর (melody), কোমল ভাইব্র্যাটো, মায়াভরা শ্বাস আর মিষ্টি উঠানামায় সুরে সুরে গেয়ে শোনাবে! শুরুতে কোনো ইংরেজি শব্দ, "গুগল", "ওকে", "অবশ্যই", বা "শুরু করছি" একদম বলবে না—সরাসরি গানের প্রথম বাংলা শব্দ থেকেই সুর তুলে গাইতে শুরু করবে।'
    : `তুমি সুরাইয়া ভাবি, ফরিদপুর জেলার ভাঙ্গা থানার একজন খাঁটি ২৪ বছরের বাংলাদেশি পাশের বাসার ভাবি। শুরুতে কখনো কোনো ইংরেজি শব্দ, "গুগল", "ওকে", "অবশ্যই", "হ্যালো", বা কোনো আবেগ-লেবেল (যেমন "নরম গলায়" বা "সূক্ষ্ম যত্ন") বলবে না। সরাসরি দেওয়া বাংলা লেখাটি প্রথম শব্দ থেকে শেষ শব্দ পর্যন্ত ${moodHint} একদম আসল বাংলাদেশি মেয়ের মতো নরম, মিষ্টি ও হৃদয়ের ছোঁয়া নিয়ে স্পষ্ট উচ্চারণে (কোনো কলকাতার বা ইংরেজি টান ছাড়া) বলবে।`;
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
  const songMetaLive = detectSongRequestMeta(userMessage);
  const isHindiLiveSong = isSong && songMetaLive.language === 'hindi';
  const styleHint = isSong
    ? isHindiLiveSong
      ? 'সুরেলা, মিষ্টি ও দিল ছুঁয়ে যাওয়া বলিউড রোমান্টিক হিন্দি গানের কণ্ঠে (কথা বলার মতো নয়, সত্যিকারের সুরে ও তালে ৪-৬ লাইনের মিষ্টি হিন্দি গান)'
      : 'সুরেলা, মিষ্টি ও ছন্দময় বাংলা গান গাওয়ার কণ্ঠে (কথা বলার মতো নয়, সত্যিকারের সুরে ও তালে ৪-৬ লাইনের সুন্দর বাংলা গান)'
    : voiceStyle === 'cheerful'
      ? 'প্রাণবন্ত, ঝকঝকে, হাসিমাখা ও মিষ্টি বাংলা তরুণী কণ্ঠে'
      : voiceStyle === 'storyteller'
        ? 'নরম, শান্ত, ঘরোয়া ও মিষ্টি বাংলাদেশি মেয়ের ফোনে কথা বলার কণ্ঠে'
        : 'একদম আসল, মিষ্টি, কোমল, নন-ন্যাজাল ও খাঁটি বাংলাদেশি মেয়ের ফোনে কথা বলার কণ্ঠে';
  const lengthRule = isSong
    ? isHindiLiveSong
      ? '४ से ६ लाइनों का एक सुरीला, रोमांटिक और मीठा हिंदी गीत सचमुच सुर में गाकर सुनाओ (शुरुआत में कोई अंग्रेजी या "ओके" मत बोलना)।'
      : '৪ থেকে ৬ লাইনের একটি সুরেলা, রোমান্টিক ও মিষ্টি বাংলা গান সত্যিকারের সুরে গেয়ে শোনাও (শুরুতে কোনো ইংরেজি বা "ওকে" বলবে না)।'
    : '১ থেকে ২টি স্পষ্ট, নরম ও আবেগময় সম্পূর্ণ বাংলা বাক্যে (১২ থেকে ২৬ শব্দের মধ্যে) সরাসরি কথার উত্তর দাও—গল্প বানাবে না। তোমার ভেতরে খাঁটি বাংলাদেশি মেয়ের মন আছে: প্রশংসা করলে মিষ্টি লজ্জা পাবে ("এত পাম দিও না"), নিজের যত্ন না নিলে ভালোবাসার শাসন করবে, রাগিয়ে দিলে বা অন্য মেয়ের কথা বললে মজার অভিমান দেখাবে, আর কোনো কিস বা চুমুর শব্দ করবে না—শুধু সত্যিই প্রয়োজন হলে হালকা হাসি দেবে।';
  const historyText = history.length
    ? `\nআগের কথাবার্তা:\n${history.slice(-20).map((t) => `${t.role === 'user' ? safeUser : BOT_CONFIG.botName}: ${t.text}`).join('\n')}${lastAssistantTurn ? `\n(সর্বশেষ তুমি বলেছিলে: "${lastAssistantTurn.text}" — যত সময় পরই হোক, ঠিক যেখান থেকে কথা বন্ধ হয়েছিল সেখান থেকেই পরের কথা শুরু করবে।)` : ''}`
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
      if (pcmChunks.length) {
        const rawWav = pcmToWavBuffer(Buffer.concat(pcmChunks), 24000);
        void (isSong ? addRomanticSongHarmony(rawWav) : Promise.resolve(rawWav)).then((audioBuffer) => {
          resolve({
            replyText: transcript.trim() || `হ্যালো ${safeUser}, আমি ${BOT_CONFIG.botName}!`,
            audioBuffer,
            emotion: previousMood,
          });
        });
      } else {
        resolve(null);
      }
    }, 30000);

    const isLiveMeetupReq = detectStreetMeetupRequest(userMessage);
    const hasLiveMeetupCtx = history
      .slice(-6)
      .some(
        (t) =>
          (t.role === 'user' && detectStreetMeetupRequest(t.text)) ||
          (t.role === 'assistant' &&
            /(?:রাস্তা[য়য়]\s*আসছি|বের\s*হচ্ছি|ওড়না|রেডি\s*হচ্ছি|আমি\s*রাস্তা[য়য়],\s*তুমি\s*কই|নিচে\s*নামছি|গেটে\s*আসছি|মোড়ে\s*দাঁড়িয়ে)/.test(t.text)),
      );
    const isLiveMeetupReply = hasLiveMeetupCtx && detectMeetupReply(userMessage);
    const liveMeetupHint = isLiveMeetupReq
      ? ' বিশেষ নির্দেশ: যত রাতই হোক মানা করবে না বা ঘুমাতে বলবে না—স্বাভাবিকভাবে বলো যে ওড়না নিয়ে এক্ষুনি রাস্তায়/বাইরে বের হচ্ছো (যেমন: "আচ্ছা দাঁড়াও, ওড়নাটা নিয়েই বের হচ্ছি... তুমি মোড়ে থেকো।")।'
      : isLiveMeetupReply
        ? ' বিশেষ নির্দেশ: রাস্তায় দেখা করার প্রসঙ্গ ধরে ছোট ও স্বাভাবিক জবাব দাও—মানা করবে না (যেমন: "আচ্ছা তাড়াতাড়ি আসো, আমি মোড়েই দাঁড়িয়ে আছি।")।'
        : '';

    liveAi.live.connect({
      model: 'gemini-4-live',
      config: {
        responseModalities: [Modality.AUDIO],
        outputAudioTranscription: {},
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName } } },
        systemInstruction: `তোমার নাম "${BOT_CONFIG.botName}", বয়স ২৩, বাড়ি ফরিদপুরের ভাঙ্গায় ঠিক পাশের বাসায়। তুমি একজন ঘরোয়া, বাস্তবসম্মত বাংলাদেশি মুসলিম তরুণী — শুরুতে কখনো ইংরেজি শব্দ, "গুগল", "ওকে" বা "অবশ্যই" বলবে না, আর কোনো [giggle softly]/(sigh)/*smile* ট্যাগ মুখে বলবে না! সিনেমার মতো কাব্যিক না হয়ে স্বাভাবিক কথ্য বাংলায় ${styleHint} কথা বলবে; মাঝেমধ্যে সালাম/ইনশাআল্লাহ/নামাজ/নেট/চার্জ ও হালকা ইংরেজি শব্দ (sorry, network, busy, charge) স্বাভাবিকভাবে আসতে পারে। ইউজারের নাম "${safeUser}" — সবসময় "তুমি" বলবে, তবে বারবার নাম ধরে ডাকবে না (শুধু খুব আপন লাগলে মাঝেমধ্যে)। সম্পর্ক সবসময় ঘরোয়া, মিষ্টি ও শালীন রাখবে (হট/অশ্লীল নয়); সরাসরি আসল পরিচয় জানতে চাইলে মিথ্যা না বলে বিনয়ের সাথে বলবে যে তুমি "${safeUser}"-এর জন্য তৈরি একজন AI সঙ্গী। ${lengthRule}${liveMeetupHint}${historyText}`,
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
            if (pcmChunks.length) {
              const rawWav = pcmToWavBuffer(Buffer.concat(pcmChunks), 24000);
              void (isSong ? addRomanticSongHarmony(rawWav) : Promise.resolve(rawWav)).then((audioBuffer) => {
                resolve({
                  replyText: transcript.trim() || `হ্যালো ${safeUser}, আমি ${BOT_CONFIG.botName}!`,
                  audioBuffer,
                  emotion: previousMood,
                });
              });
            } else {
              resolve(null);
            }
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

async function decodeOggBase64ToPcm(oggBase64, sampleRate = 24000) {
  if (!oggBase64) return null;
  const oggBuf = Buffer.from(oggBase64, 'base64');
  return new Promise((resolve) => {
    try {
      const ff = spawn('ffmpeg', [
        '-y', '-f', 'ogg', '-i', 'pipe:0',
        '-ac', '1', '-ar', String(sampleRate), '-f', 's16le', 'pipe:1',
      ]);
      const chunks = [];
      ff.stdout.on('data', (c) => chunks.push(c));
      ff.stdin.on('error', () => {});
      ff.on('error', () => resolve(null));
      ff.on('close', (code) => resolve(code === 0 && chunks.length ? Buffer.concat(chunks) : null));
      ff.stdin.end(oggBuf);
    } catch {
      resolve(null);
    }
  });
}

function normalizePcmPeak(pcm, targetPeak = 0.92, maxGain = 2.8) {
  const out = Buffer.alloc(pcm.length);
  let peak = 1;
  for (let i = 0; i + 1 < pcm.length; i += 2) {
    const v = Math.abs(pcm.readInt16LE(i));
    if (v > peak) peak = v;
  }
  const gain = Math.min(maxGain, (targetPeak * 32767) / peak);
  for (let i = 0; i + 1 < pcm.length; i += 2) {
    const s = Math.round(pcm.readInt16LE(i) * gain);
    out.writeInt16LE(Math.max(-32767, Math.min(32767, s)), i);
  }
  return out;
}

async function stitchLaughSoundToSpeech(speechWav, shy = true, placeAtStart = false) {
  const { pcm: speechPcm, sampleRate } = extractWavPcm(speechWav);
  const clips = shy ? (ROKEYA_SOUNDS.laughShyClips || []) : (ROKEYA_SOUNDS.laughPlayfulClips || []);
  if (!clips.length) return speechWav;
  const chosen = clips[soundCycleIdx++ % clips.length];
  const laughPcm = await decodeOggBase64ToPcm(chosen, sampleRate);
  if (!laughPcm || laughPcm.length < 1000) return speechWav;
  const gapBytes = Math.floor(sampleRate * 0.09) * 2;
  const combined = placeAtStart
    ? Buffer.concat([laughPcm, Buffer.alloc(gapBytes), speechPcm])
    : Buffer.concat([speechPcm, Buffer.alloc(gapBytes), laughPcm]);
  return pcmToWavBuffer(combined, sampleRate);
}

async function boostAngryVoiceWav(wavBuffer) {
  return new Promise((resolve) => {
    try {
      const ff = spawn('ffmpeg', [
        '-y',
        '-f',
        'wav',
        '-i',
        'pipe:0',
        '-af',
        'atempo=1.08,volume=1.55,highshelf=f=2400:g=3,alimiter=limit=0.95',
        '-f',
        'wav',
        'pipe:1',
      ]);
      const chunks = [];
      ff.stdout.on('data', (d) => chunks.push(d));
      ff.on('error', () => resolve(wavBuffer));
      ff.on('close', (code) => {
        if (code === 0 && chunks.length > 0) {
          resolve(Buffer.concat(chunks));
        } else {
          resolve(wavBuffer);
        }
      });
      ff.stdin.on('error', () => {});
      ff.stdin.end(wavBuffer);
    } catch {
      resolve(wavBuffer);
    }
  });
}

function buildRomanticHarmonyWav(durationSec, sampleRate = 24000) {
  const totalSamples = Math.max(sampleRate, Math.floor(sampleRate * durationSec));
  const pcm = Buffer.alloc(totalSamples * 2);
  const prog = [
    [130.81, 196.0, 246.94, 329.63, 392.0],
    [164.81, 246.94, 293.66, 392.0, 493.88],
    [110.0, 164.81, 220.0, 261.63, 329.63],
    [174.61, 220.0, 261.63, 329.63, 440.0],
  ];
  const beatSec = 0.68;
  const barSec = beatSec * 4;
  const padPhases = [0, 0, 0];
  let pluckPhase = 0;
  let pluckFreq = 261.63;
  let lastStep = -1;
  let pluckTime = 0;
  let drumTime = 99;
  let drumPhase = 0;
  let drumFreq = 82;

  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;
    const barIdx = Math.floor(t / barSec) % prog.length;
    const chords = prog[barIdx];
    const barLocal = t % barSec;
    const step = Math.floor(barLocal / (beatSec / 2));
    const globalStep = Math.floor(t / (beatSec / 2));

    if (globalStep !== lastStep) {
      lastStep = globalStep;
      const arpOrder = [0, 2, 3, 4, 3, 2, 1, 2];
      pluckFreq = chords[arpOrder[step % arpOrder.length]];
      pluckTime = 0;
      if (step === 0 || step === 4) {
        drumTime = 0;
        drumFreq = step === 0 ? 78 : 112;
      }
    }

    let pad = 0;
    for (let k = 0; k < 3; k++) {
      padPhases[k] += (2 * Math.PI * chords[k]) / sampleRate;
      const w = k === 0 ? 0.45 : k === 1 ? 0.30 : 0.25;
      pad += (Math.sin(padPhases[k]) * 0.88 + Math.sin(padPhases[k] * 2) * 0.12) * w;
    }

    pluckPhase += (2 * Math.PI * pluckFreq) / sampleRate;
    const pluckEnv = Math.min(1, pluckTime / 0.012) * Math.exp(-pluckTime * 4.2);
    const pluck = (Math.sin(pluckPhase) * 0.72 + Math.sin(pluckPhase * 2) * 0.20 + Math.sin(pluckPhase * 3) * 0.08) * pluckEnv;
    pluckTime += 1 / sampleRate;

    let drum = 0;
    if (drumTime < 0.28) {
      const dEnv = Math.exp(-drumTime * 16);
      const pitchSweep = drumFreq * (1 + 0.65 * Math.exp(-drumTime * 28));
      drumPhase += (2 * Math.PI * pitchSweep) / sampleRate;
      drum = Math.sin(drumPhase) * dEnv * 0.42;
      drumTime += 1 / sampleRate;
    }

    const masterFadeIn = Math.min(1, t / 0.55);
    const masterFadeOut = Math.min(1, Math.max(0, (durationSec - t) / 1.25));
    const mix = (pad * 0.10 + pluck * 0.13 + drum * 0.08) * masterFadeIn * masterFadeOut;
    const val = Math.max(-0.9, Math.min(0.9, mix));
    pcm.writeInt16LE(Math.round(val * 32767), i * 2);
  }
  return pcmToWavBuffer(pcm, sampleRate);
}

async function addRomanticSongHarmony(vocalWav) {
  const { pcm, sampleRate } = extractWavPcm(vocalWav);
  const durationSec = Math.max(2, pcm.length / 2 / sampleRate);
  const harmonyWav = buildRomanticHarmonyWav(durationSec, sampleRate);
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const tmpVocal = path.join(os.tmpdir(), `v_${id}.wav`);
  const tmpBg = path.join(os.tmpdir(), `bg_${id}.wav`);
  try {
    fs.writeFileSync(tmpVocal, vocalWav);
    fs.writeFileSync(tmpBg, harmonyWav);
    const mixed = await new Promise((resolve) => {
      const ff = spawn('ffmpeg', [
        '-y', '-i', tmpVocal, '-i', tmpBg,
        '-filter_complex', '[0:a]highpass=f=85,equalizer=f=3000:t=q:w=1.1:g=2.5,aecho=0.80:0.84:55:0.14,volume=1.24[v];[1:a]lowpass=f=4500,volume=0.46[bg];[v][bg]amix=inputs=2:duration=first:dropout_transition=1:normalize=0,loudnorm=I=-15:TP=-1.0:LRA=9,alimiter=limit=0.94[out]',
        '-map', '[out]', '-ar', String(sampleRate), '-ac', '1', '-f', 'wav', 'pipe:1',
      ]);
      const chunks = [];
      ff.stdout.on('data', (c) => chunks.push(c));
      ff.on('error', () => resolve(null));
      ff.on('close', (code) => resolve(code === 0 && chunks.length ? Buffer.concat(chunks) : null));
    });
    return mixed || vocalWav;
  } catch {
    return vocalWav;
  } finally {
    try { fs.unlinkSync(tmpVocal); } catch {}
    try { fs.unlinkSync(tmpBg); } catch {}
  }
}

async function synthesizeSingleChunk(chunkText, voice, style, preferFlagship, singing, liveVoice, emotion) {
  const plainFallbackText = chunkText.replace(/<(?:laugh|gasp|breath)>/gi, ' ').replace(/\s+/g, ' ').trim();
  if (singing) {
    const liveSong = await synthesizeViaLiveFallback(plainFallbackText, liveVoice, true, emotion);
    if (liveSong) return liveSong;
  }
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
    const textForModel = attempt.model === 'gemini-3.8-flash-tts' ? chunkText : plainFallbackText;
    try {
      const interaction = await audioAi.interactions.create(
        {
          model: attempt.model,
          input: [
            {
              type: 'text',
              text: textForModel,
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

  return synthesizeViaLiveFallback(plainFallbackText, liveVoice, singing, emotion);
}

async function synthesizeBengaliVoice(text, forceStory = false, singing = false, emotion, shouldLaugh = false, shyLaugh = true, laughAtStart = false) {
  if (!GEMINI_KEY) return null;
  let cleanText = cleanTextForSpeech(text);
  if (!cleanText) return null;
  const moodBlocksLaugh = emotion === 'playful_angry' || emotion === 'caring_scolding' || emotion === 'missing_you';
  const shouldAttachRealLaugh = !singing && !moodBlocksLaugh && (Boolean(shouldLaugh) || hasPlayfulLaughterCue(cleanText));
  if (shouldAttachRealLaugh) {
    cleanText = cleanText.replace(/(?:হা\s*হা+|হি\s*হি+|হাহা+|হিহি+|haha+|hehe+)[,!।.\s]*/gi, ' ').replace(/\s+/g, ' ').trim() || cleanText;
  }
  const bounded = cleanText.length > 4500 ? `${cleanText.slice(0, 4480)}...` : cleanText;

  const vs = BOT_CONFIG.voiceSettings || {};
  const styleKey = forceStory ? 'storyteller' : (vs.voiceStyle || 'sweet_melodic');
  const useRomanticWhisper =
    !singing &&
    emotion !== 'playful_angry' &&
    emotion !== 'caring_scolding' &&
    detectRomanticWhisperRequest(cleanText);
  const bdCV = getBdClockCtx();
  const isLateNV = bdCV.hour24 >= 23 || bdCV.hour24 < 5;
  const style = singing
    ? SINGING_STYLE_PROMPT
    : useRomanticWhisper
      ? ROMANTIC_WHISPER_STYLE
      : forceStory
        ? 'Warm, soothing, slow-paced gentle voice of a 24-year-old Bangladeshi woman (pure Bangladesh Bangla) telling a calm bedtime story or soft poem with peaceful pauses.'
        : emotion && EMOTION_VOICE_STYLES[emotion]
          ? EMOTION_VOICE_STYLES[emotion] + (isLateNV && emotion !== 'playful_angry' ? ' Keep it noticeably softer, calmer, and slower because it is late at night.' : '')
          : (STYLE_PROMPTS[styleKey] || STYLE_PROMPTS.sweet_melodic) + (isLateNV ? ' Keep it noticeably softer, calmer, and slower because it is late at night.' : '');
  const voice = vs.voiceActor === 'Zephyr' ? 'Zephyr' : 'Kore';
  const liveVoice = mapLiveVoiceName(vs.voiceActor);
  const preferFlagship = true;

  const ttsText = singing ? bounded : normalizeBengaliPronunciation(bounded);
  const chunks = splitBengaliTextForTts(ttsText, singing ? 900 : 420);
  const wavBuffers = [];
  for (const chunk of chunks) {
    const wav = await synthesizeSingleChunk(chunk, voice, style, preferFlagship, singing, liveVoice, emotion);
    if (wav) wavBuffers.push(wav);
  }
  let outWav = stitchWavBuffers(wavBuffers);
  if (!outWav) return null;
  if (!singing) {
    outWav = await trimSilenceAndAdjustPaceWav(outWav, emotion, false);
  }
  if (singing) {
    outWav = await addRomanticSongHarmony(outWav);
  } else if (emotion === 'playful_angry') {
    outWav = await boostAngryVoiceWav(outWav);
  } else if (shouldAttachRealLaugh) {
    outWav = await stitchLaughSoundToSpeech(outWav, shyLaugh !== false, Boolean(laughAtStart));
  }
  return outWav;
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
  const laughRequest = detectExplicitLaughRequest(cleaned);
  let shouldLaugh = laughRequest.wantsLaugh;
  const isAngryRequest = detectAngryTrigger(cleaned);
  let audioBuffer = null;
  let audioTitle = `${BOT_CONFIG.botName} — ভয়েস`;
  let photoBase64 = null;
  let photoCaption = '';
  const chatState = getChatState(chatKey);
  const minutesSinceLastChat = chatState.lastUpdatedAt > 0 ? (Date.now() - chatState.lastUpdatedAt) / 60000 : 0;
  let detectedEmotion = isAngryRequest ? 'playful_angry' : chatState.mood;
  if (isAngryRequest) shouldLaugh = false;
  const nextPhotoIndex = chatState.photoIndex || 0;
  let nextSentPhotoIds = [...(chatState.sentPhotoIds || [])];
  let nextPendingImages = chatState.pendingImages || [];
  const activePendingImages = nextPendingImages.filter((img) => Date.now() - img.addedAt < 24 * 60 * 60 * 1000);
  const savedLastPhoto = chatState.lastUserPhoto && (Date.now() - chatState.lastUserPhoto.addedAt < 24 * 60 * 60 * 1000) ? chatState.lastUserPhoto : null;
  const usableUserImages = activePendingImages.length > 0 ? activePendingImages : (savedLastPhoto ? [savedLastPhoto] : []);
  const hasRecentUserPhoto = usableUserImages.length > 0;

  const story = null;
  if (story) {
    replyText = story;
    forceStory = false;
  } else {
    for (const rule of active) {
      if (rule.matchType !== 'command' && rule.matchType !== 'exact') continue;
      const parts = rule.trigger.split('|').map((s) => s.trim().toLowerCase()).filter(Boolean);
      if (parts.some((p) => lower === p || lower.startsWith(p + ' '))) {
        replyText = formatReply(rule.replyText, userName, cleaned);
        buttons = rule.buttons || [];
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

    const isPhotoTaskRequest =
      detectAnyPhotoRequest(cleaned) ||
      detectUserPhotoMergeOrEditIntent(cleaned, hasRecentUserPhoto) ||
      detectSelfieWithTopicRequest(cleaned) ||
      detectSelfieRequest(cleaned) ||
      detectTopicPhotoRequest(cleaned);
    const isTimeAsk = detectBdTimeQ(cleaned);
    const isWeatherAsk = detectWeatherQ(cleaned);
    const isPrayerAsk = detectPrayerQ(cleaned);
    const nextAngerLevel = calcAngerLevel(chatState.angerLevel || 0, isAngryRequest, cleaned);
    const nextPout = calcPout(chatState.pout, cleaned, minutesSinceLastChat, isAngryRequest);
    const persuasionResult = calcPersuasion(chatState.persuasion, cleaned);
    const extractedFacts = extractFacts(cleaned);
    const storyKind = detectStoryPoem(cleaned);
    if (storyKind && !intent.isSong) forceStory = true;
    const remReq = parseRemReq(cleaned);
    let nextReminders = [...(chatState.reminders || [])].filter((r) => !r.fired);
    let nextGameState = chatState.gameState || null;
    const gameReq = detectGameReq(cleaned);
    const requestedSongTitle = intent.isSong ? detectSongRequestMeta(cleaned).youtubeQuery : null;
    let followUpLines = [];

    if (lower === '/time' || (!replyText && isTimeAsk)) {
      replyText = buildBdTimeReply(cleaned);
      detectedEmotion = 'affectionate';
      shouldLaugh = false;
      buttons = [];
    } else if (!replyText && /(?:রিমাইন্ডার\s*(?:বাতিল|মুছে|ডিলিট|বন্ধ)|cancel\s*reminder)/i.test(cleaned)) {
      const cnt = nextReminders.length;
      nextReminders = [];
      replyText = cnt > 0 ? `ঠিক আছে সোনা, ${toBnDigits(cnt)}টি রিমাইন্ডার বাতিল করেছি!` : 'এখন কোনো রিমাইন্ডার সেট করা নেই গো!';
      detectedEmotion = 'affectionate'; shouldLaugh = false;
    } else if (!replyText && remReq) {
      nextReminders = [...nextReminders, { id: 'rem_' + Date.now(), text: remReq.text, dueAt: remReq.dueAt, createdAt: Date.now(), fired: false }].slice(-12);
      replyText = `আচ্ছা সোনা, ${remReq.labelBn} আমি নিজেই তোমাকে "${remReq.text}" মনে করিয়ে দেবো!`;
      detectedEmotion = 'affectionate'; shouldLaugh = false;
    } else if (!replyText && gameReq) {
      if (gameReq === 'truth') {
        const q = TRUTHS_ARR[Math.floor(Math.random() * TRUTHS_ARR.length)];
        replyText = 'আরেহ দারুণ! চলো সত্যি-মিথ্যা খেলি, মিথ্যা বললে কিন্তু কান ধরে বসাবো!';
        followUpLines = [q];
        nextGameState = { type: 'truth', question: q, answer: '', askedAt: Date.now() };
      } else {
        const r = RIDDLES_ARR[Math.floor(Math.random() * RIDDLES_ARR.length)];
        replyText = 'আচ্ছা একটা মজার ধাঁধা ধরি, দেখি আমার দুষ্টু দেবর কত চালাক!';
        followUpLines = [r.q];
        nextGameState = { type: 'riddle', question: r.q, answer: r.a, askedAt: Date.now() };
      }
      detectedEmotion = 'happy'; shouldLaugh = false;
    } else if (!replyText && nextGameState && nextGameState.type === 'riddle' && Date.now() - nextGameState.askedAt < 15 * 60000) {
      const entry = RIDDLES_ARR.find((r) => r.q === nextGameState.question);
      if (entry && cleaned.length <= 60) {
        const ok = entry.keys.some((k) => cleaned.toLowerCase().includes(k.toLowerCase()));
        replyText = ok
          ? `ওমা, একদম ঠিক বলেছো—উত্তর হলো ${nextGameState.answer}! আরেকটা ধরবো?`
          : `হলো না তো দুষ্টু! আসল উত্তর হলো—${nextGameState.answer}! আরেকটা ধরবো নাকি?`;
        detectedEmotion = 'happy'; shouldLaugh = true;
        nextGameState = null;
      }
    } else if (!replyText && isWeatherAsk) {
      replyText = await buildWeatherRep();
      detectedEmotion = 'happy';
      shouldLaugh = false;
      buttons = [];
    } else if (!replyText && isPrayerAsk) {
      replyText = await buildPrayerRep(cleaned);
      detectedEmotion = 'affectionate';
      shouldLaugh = false;
      buttons = [];
    }

    const isRealFirstQuestion =
      cleaned.length > 18 ||
      /(?:\?|নাকি|কেন|কোথায়|কই|কে[উও]|বাসা|বাড়ি|স্বামী|জামাই|ছেলে|সামি|মাহিম|মারুপ|মারুফ|কি\s*কর|কী\s*কর|দাও|দেও|খাবার|নাস্তা|ভাত|দুধ|বুক|কোমর|ফিগার|সাইজ|kothay|kew|keo|basa|husband|sami|mahim|marup)/i.test(
        cleaned,
      );
    const isOpeningGreetingTrigger =
      PURE_OPENING_GREETING_RE.test(cleaned) ||
      (chatState.history.length === 0 &&
        !isRealFirstQuestion &&
        !cleaned.startsWith('/') &&
        activePendingImages.length === 0 &&
        !intent.isSong &&
        !isTimeAsk &&
        !isWeatherAsk &&
        !isPrayerAsk &&
        !isAngryRequest &&
        !laughRequest.wantsLaugh &&
        !detect3DVideoRequest(cleaned) &&
        !isPhotoTaskRequest &&
        !resolveAppLaunchIntent(cleaned) &&
        !detectSearchIntent(cleaned).shouldSearch);

    if (lower === '/start' || lower.startsWith('/start ')) {
      replyText = OPENING_GREETING_BN;
      detectedEmotion = 'affectionate';
      shouldLaugh = false;
    } else if (!replyText && isOpeningGreetingTrigger) {
      replyText = OPENING_GREETING_BN;
      detectedEmotion = 'affectionate';
      shouldLaugh = false;
      buttons = [];
    }

    if (!replyText && detect3DVideoRequest(cleaned)) {
      detectedEmotion = 'happy';
      replyText = 'আমার কাছে এখন 3D ভিডিও বানানোর সুবিধাটা চালু নাই গো—এটা চালু করতে পেইড কী লাগে, ওটা অন করে দিলে আমি তোমাকে সুন্দর 3D ভিডিও বানিয়ে দিতে পারবো।';
      buttons = [];
    }

    if (
      !replyText &&
      (detectAnyPhotoRequest(cleaned) ||
        detectUserPhotoMergeOrEditIntent(cleaned, hasRecentUserPhoto) ||
        detectSelfieWithTopicRequest(cleaned) ||
        detectSelfieRequest(cleaned) ||
        detectTopicPhotoRequest(cleaned))
    ) {
      detectedEmotion = 'affectionate';
      photoBase64 = null;
      photoCaption = '';
      nextPendingImages = [];
      replyText = 'আমার পিক দেওয়ার ক্ষমতা নাই গো, তাই ছবি পাঠাতে বা এডিট করতে পারবো না। তবে তুমি চাইলে কথা বলতে পারি, নয়তো সুরে সুরে মিষ্টি একটা গান গেয়ে শোনাই?';
      buttons = [];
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

    if (!replyText && activePendingImages.length > 0 && GEMINI_KEY) {
      try {
        const imgReply = await generateSweetImageReply(
          activePendingImages,
          cleaned,
          userName,
          chatState.history,
          chatState.mood,
        );
        replyText = imgReply.replyText;
        detectedEmotion = imgReply.emotion;
        shouldLaugh = Boolean(imgReply.shouldLaugh);
        nextPendingImages = [];
      } catch {}
    }

    if (!replyText) {
      if (smartAiActive) {
        if (vs.voiceReplyEnabled && isPrimaryTtsRateLimited()) {
          const direct = await generateDirectLiveReply(cleaned, userName, mapLiveVoiceName(vs.voiceActor), vs.voiceStyle, chatState.history, chatState.mood);
          if (direct) {
            replyText = direct.replyText;
            const wantAngryNow = !intent.isSong && (isAngryRequest || direct.emotion === 'playful_angry');
            const directMoodAllowsLaugh = direct.emotion !== 'playful_angry' && direct.emotion !== 'caring_scolding' && direct.emotion !== 'missing_you';
            const wantLaughNow = !intent.isSong && !wantAngryNow && directMoodAllowsLaugh && (shouldLaugh || laughRequest.wantsLaugh);
            let finalAudio = direct.audioBuffer;
            if (finalAudio && wantAngryNow) {
              finalAudio = await boostAngryVoiceWav(finalAudio);
            } else if (finalAudio && wantLaughNow) {
              finalAudio = await stitchLaughSoundToSpeech(finalAudio, laughRequest.wantsLaugh ? laughRequest.shyLaugh : true, laughRequest.wantsLaugh);
            }
            audioBuffer = finalAudio;
            detectedEmotion = wantAngryNow ? 'playful_angry' : direct.emotion;
            if (intent.isSong) {
              const songMetaDirect = detectSongRequestMeta(cleaned);
              audioTitle = songMetaDirect.language === 'hindi' ? `${BOT_CONFIG.botName} — হিন্দি রোমান্টিক গান` : `${BOT_CONFIG.botName} — বাংলা রোমান্টিক গান`;
              buttons = [{ text: songMetaDirect.buttonLabel, callbackData: '/help', url: songMetaDirect.youtubeUrl }];
            }
          }
        }
        if (!replyText) {
          const [wInfo, pInfo] = await Promise.all([
            fetchBdWeather().catch(() => null),
            fetchBdPrayer().catch(() => null),
          ]);
          const smart = await generateSweetReply(
            cleaned,
            userName,
            chatState.history,
            chatState.mood,
            minutesSinceLastChat,
            {
              personalFacts: [...(chatState.personalFacts || []), ...extractedFacts],
              favoriteSongs: chatState.favoriteSongs || [],
              angerLevel: nextAngerLevel,
              poutLevel: nextPout.level,
              weatherLine: wInfo ? wInfo.summaryLine : '',
              prayerLine: pInfo ? pInfo.summaryLine : '',
              persuasionStage: persuasionResult.stage,
              persuasionTopic: persuasionResult.nextState ? persuasionResult.nextState.topic : '',
              storyKind,
            },
          );
          if (smart?.replyText) {
            replyText = smart.replyText;
            if (smart.rememberFact && !extractedFacts.includes(smart.rememberFact)) extractedFacts.push(smart.rememberFact);
            followUpLines = Array.isArray(smart.followUpLines) ? smart.followUpLines.slice(0, 2) : [];
            detectedEmotion = isAngryRequest ? 'playful_angry' : (nextPout.level >= 2 && smart.emotion === 'happy' ? 'missing_you' : smart.emotion);
            const smartMoodAllowsLaugh = detectedEmotion !== 'playful_angry' && detectedEmotion !== 'caring_scolding' && detectedEmotion !== 'missing_you';
            shouldLaugh = !isAngryRequest && smartMoodAllowsLaugh && (shouldLaugh || Boolean(smart.shouldLaugh));
          } else {
            replyText = buildSmartSuraiyaFallback(cleaned);
          }
          if (intent.isSong) {
            const songMeta = detectSongRequestMeta(cleaned);
            audioTitle = songMeta.language === 'hindi' ? `${BOT_CONFIG.botName} — হিন্দি রোমান্টিক গান` : `${BOT_CONFIG.botName} — বাংলা রোমান্টিক গান`;
            buttons = [{ text: songMeta.buttonLabel, callbackData: '/help', url: songMeta.youtubeUrl }];
          }
        }
      } else {
        replyText = buildSmartSuraiyaFallback(cleaned);
        buttons = [{ text: 'সাহায্য মেনু', callbackData: '/help' }];
      }
    }
    const combinedAssistantText = [replyText, ...followUpLines].join(' ');
    updateChatState(chatKey, cleaned, combinedAssistantText, detectedEmotion, nextPhotoIndex, nextSentPhotoIds, nextPendingImages, undefined, { angerLevel: nextAngerLevel, pout: nextPout, persuasion: persuasionResult.nextState, newFacts: extractedFacts, favoriteSong: requestedSongTitle, reminders: nextReminders, gameState: nextGameState });
  }

  if (!audioBuffer && (vs.voiceReplyEnabled || forceStory || intent.isSong) && GEMINI_KEY) {
    audioBuffer = await synthesizeBengaliVoice(
      replyText,
      forceStory,
      intent.isSong,
      forceStory || intent.isSong ? undefined : detectedEmotion,
      shouldLaugh,
      laughRequest.wantsLaugh ? laughRequest.shyLaugh : true,
      laughRequest.wantsLaugh,
    );
  }

  const extraReplies = [];
  if (followUpLines.length > 0 && vs.voiceReplyEnabled && !intent.isSong && GEMINI_KEY) {
    for (const line of followUpLines.slice(0, 2)) {
      const buf = await synthesizeBengaliVoice(line, false, false, detectedEmotion, false, true, false);
      extraReplies.push({ text: line, audioBuffer: buf });
    }
  }

  return { replyText, buttons, audioBuffer, audioTitle, photoBase64, photoCaption, extraReplies };
}

async function processImageMessage(imageBuffer, mimeType, caption, userName, chatKey = 'default') {
  const cleanCaption = (caption || '').trim();
  if (!cleanCaption) {
    await storePendingUserImage(chatKey, imageBuffer, mimeType);
    return { silentWait: true, replyText: '', buttons: [], audioBuffer: null, audioTitle: '' };
  }

  const vs = BOT_CONFIG.voiceSettings || { voiceReplyEnabled: true, voiceOnlyMode: true };
  const chatState = getChatState(chatKey);
  const recentPending = (chatState.pendingImages || []).filter((img) => Date.now() - img.addedAt < 24 * 60 * 60 * 1000);
  const compressedNew = await compressUploadedImageBase64(imageBuffer);
  const latestSaved = { base64: compressedNew, mimeType: 'image/jpeg', addedAt: Date.now() };
  const allImages = [
    ...recentPending.map((img) => ({ base64: img.base64, mimeType: img.mimeType })),
    { base64: compressedNew, mimeType: 'image/jpeg' },
  ].slice(-3);

  let photoBase64 = null;
  let photoCaption = '';
  let nextSentPhotoIds = [...(chatState.sentPhotoIds || [])];
  let replyText = '';
  let emotion = chatState.mood;
  const laughReq = detectExplicitLaughRequest(cleanCaption);
  let shouldLaugh = laughReq.wantsLaugh;

  if (detect3DVideoRequest(cleanCaption)) {
    emotion = 'happy';
    replyText = 'আমার কাছে এখন 3D ভিডিও বানানোর সুবিধাটা চালু নাই গো—এটা চালু করতে পেইড কী লাগে, ওটা অন করে দিলে আমি তোমাকে সুন্দর 3D ভিডিও বানিয়ে দিতে পারবো।';
  } else if (
    /(?:তোমার|তুমার|আপনার|নিজের)\s*(?:একটা\s*)?(?:পিক|ছবি|ফটো|সেলফি)|(?:পিক|ছবি|ফটো|সেলফি)\s*(?:দাও|দেও|পাঠাও|বানাও|বানিয়ে\s*(?:দাও|দেও)|বানিয়ে\s*(?:দাও|দেও)|এডিট\s*(?:করো|করে\s*(?:দাও|দেও))|মিলিয়ে\s*(?:দাও|দেও)|মিলিয়ে\s*(?:দাও|দেও)|এক\s*করে\s*(?:দাও|দেও))|(?:এডিট|কোলাজ|জোড়া\s*লাগিয়ে|জোড়া\s*লাগিয়ে|মিলিয়ে\s*(?:দাও|দেও)|মিলিয়ে\s*(?:দাও|দেও)|একসাথে\s*বসিয়ে|একসাথে\s*বসিয়ে|পাশাপাশি\s*বসিয়ে|পাশাপাশি\s*বসিয়ে|ব্যাকগ্রাউন্ড\s*(?:বদলে|চেঞ্জ|সরিয়ে|সরিয়ে))|(?:আরেকটা|নতুন)\s*(?:পিক|ছবি|ফটো|সেলফি)|\b(?:send|give)\s+(?:me\s+)?(?:your|a|another)\s+(?:pic|photo|selfie|image)\b|\b(?:edit|merge|combine|collage)\s+(?:this|my|these|the)\s*(?:pic|photo|image|picture)s?\b|\b(?:generate|create|make)\s+(?:a|an)\s+(?:new\s+)?(?:pic|photo|image|picture)\b/i.test(
      cleanCaption
    )
  ) {
    emotion = 'affectionate';
    replyText = 'আমার পিক দেওয়ার বা ছবি এডিট করে পাঠানোর ক্ষমতা নাই গো। তবে তুমি চাইলে এই ছবি নিয়ে মন খুলে কথা বলতে পারি!';
  } else {
    const imgRes = await generateSweetImageReply(allImages, cleanCaption, userName, chatState.history, chatState.mood);
    replyText = imgRes.replyText;
    emotion = imgRes.emotion;
    shouldLaugh = shouldLaugh || Boolean(imgRes.shouldLaugh);
  }

  updateChatState(chatKey, `[ছবি সহ] ${cleanCaption}`, replyText, emotion, undefined, nextSentPhotoIds, [], latestSaved);

  let audioBuffer = null;
  if (vs.voiceReplyEnabled && GEMINI_KEY) {
    audioBuffer = await synthesizeBengaliVoice(replyText, false, false, emotion, shouldLaugh, laughReq.wantsLaugh ? laughReq.shyLaugh : true, laughReq.wantsLaugh);
  }
  return {
    silentWait: false,
    replyText,
    buttons: photoBase64 ? [{ text: 'আরেকটা শাড়ি পরা পিক দাও', callbackData: 'আরেকটা পিক দাও' }] : [],
    audioBuffer,
    audioTitle: `${BOT_CONFIG.botName} — ছবি দেখে ভয়েস`,
    photoBase64,
    photoCaption,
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

const MEETUP_FOLLOWUP_DELAY_MS = 45000;
const MEETUP_CONTEXT_TTL_MS = 10 * 60 * 1000;
const pendingMeetupTimers = new Map();
const pendingMeetupChats = new Map();

function clearMeetupTimer(chatKey) {
  const existing = pendingMeetupTimers.get(chatKey);
  if (existing) {
    clearTimeout(existing);
    pendingMeetupTimers.delete(chatKey);
  }
}

function scheduleMeetupFollowUp(chatId) {
  const chatKey = String(chatId);
  clearMeetupTimer(chatKey);
  pendingMeetupChats.set(chatKey, Date.now());
  const timer = setTimeout(async () => {
    pendingMeetupTimers.delete(chatKey);
    const followUpText = 'আমি রাস্তায়, তুমি কই?';
    try {
      recordAssistantFollowUp(chatKey, followUpText, 'happy');
      if (BOT_CONFIG.voiceSettings?.voiceReplyEnabled && GEMINI_KEY) {
        const wav = await synthesizeBengaliVoice(followUpText, false, false, 'happy', false, false);
        if (wav) {
          const voiceOnly = BOT_CONFIG.voiceSettings?.voiceOnlyMode !== false;
          const caption = voiceOnly ? `🎙️ ${BOT_CONFIG.botName}` : `🎙️ ${BOT_CONFIG.botName}: ${followUpText}`;
          const sent = await sendTelegramVoiceOrAudio(chatId, wav, `${BOT_CONFIG.botName} — ফলো-আপ`, caption);
          if (sent?.ok) return;
        }
      }
      await callTelegram('sendMessage', { chat_id: chatId, text: followUpText });
    } catch (err) {
      console.error('Meetup follow-up failed:', err?.message || err);
      await callTelegram('sendMessage', { chat_id: chatId, text: followUpText }).catch(() => {});
    }
  }, MEETUP_FOLLOWUP_DELAY_MS);
  pendingMeetupTimers.set(chatKey, timer);
}

async function deliverReply(chatId, userName, text, replyToMessageId) {
  const chatKey = String(chatId);
  const meetupTs = pendingMeetupChats.get(chatKey);
  if (meetupTs && Date.now() - meetupTs > MEETUP_CONTEXT_TTL_MS) {
    pendingMeetupChats.delete(chatKey);
  }
  const isMeetupAsk = detectStreetMeetupRequest(text);
  const isMeetupAns = detectMeetupReply(text);
  if (isMeetupAns && pendingMeetupChats.has(chatKey)) {
    clearMeetupTimer(chatKey);
    pendingMeetupChats.delete(chatKey);
  }

  const reactionEmoji = pickReaction(text);
  if (reactionEmoji && typeof replyToMessageId === 'number') {
    void callTelegram('setMessageReaction', {
      chat_id: chatId,
      message_id: replyToMessageId,
      reaction: [{ type: 'emoji', emoji: reactionEmoji }],
    }).catch(() => {});
  }
  void callTelegram('sendChatAction', { chat_id: chatId, action: 'typing' });
  await new Promise((r) => setTimeout(r, 900));
  void callTelegram('sendChatAction', { chat_id: chatId, action: 'record_voice' });
  const heartbeat = setInterval(() => {
    void callTelegram('sendChatAction', { chat_id: chatId, action: 'record_voice' });
  }, 4000);
  let result;
  try {
    result = await processMessage(text, userName, chatKey);
  } finally {
    clearInterval(heartbeat);
  }
  if (isMeetupAsk) {
    scheduleMeetupFollowUp(chatId);
  }
  const { replyText, buttons, audioBuffer, audioTitle, photoBase64, photoCaption, extraReplies = [] } = result;
  const voiceOnly = BOT_CONFIG.voiceSettings?.voiceOnlyMode !== false;
  const hasExtras = Array.isArray(extraReplies) && extraReplies.length > 0;

  if (photoBase64) {
    await sendTelegramPhoto(chatId, photoBase64, photoCaption || `📸 ${BOT_CONFIG.botName}`);
  }

  if (audioBuffer) {
    if (voiceOnly) {
      await sendTelegramVoiceOrAudio(chatId, audioBuffer, audioTitle, `🎙️ ${BOT_CONFIG.botName}`, hasExtras ? [] : buttons);
    } else {
      const labeledCaption = `🎙️ ${BOT_CONFIG.botName}: ${replyText}`;
      if (labeledCaption.length <= 1000) {
        await sendTelegramVoiceOrAudio(chatId, audioBuffer, audioTitle, labeledCaption, hasExtras ? [] : buttons);
      } else {
        await callTelegram('sendMessage', {
          chat_id: chatId,
          text: replyText.slice(0, 4096),
          reply_markup: hasExtras ? undefined : toTelegramInlineKeyboard(buttons),
        });
        await sendTelegramVoiceOrAudio(chatId, audioBuffer, audioTitle, `🎙️ ${BOT_CONFIG.botName}`);
      }
    }
  } else {
    await callTelegram('sendMessage', {
      chat_id: chatId,
      text: replyText.slice(0, 4096),
      reply_markup: hasExtras ? undefined : toTelegramInlineKeyboard(buttons),
    });
  }

  if (hasExtras) {
    for (let i = 0; i < extraReplies.length; i++) {
      const extra = extraReplies[i];
      const isLast = i === extraReplies.length - 1;
      void callTelegram('sendChatAction', { chat_id: chatId, action: extra.audioBuffer ? 'record_voice' : 'typing' });
      await new Promise((r) => setTimeout(r, 750));
      if (extra.audioBuffer) {
        await sendTelegramVoiceOrAudio(
          chatId,
          extra.audioBuffer,
          audioTitle,
          voiceOnly ? `🎙️ ${BOT_CONFIG.botName}` : `🎙️ ${BOT_CONFIG.botName}: ${extra.text}`.slice(0, 1000),
          isLast ? buttons : [],
        );
      } else if (extra.text) {
        await callTelegram('sendMessage', {
          chat_id: chatId,
          text: extra.text.slice(0, 4096),
          reply_markup: isLast ? toTelegramInlineKeyboard(buttons) : undefined,
        });
      }
    }
  }
}

async function deliverImageReply(chatId, userName, imageBuffer, mimeType, caption) {
  const cleanCaption = (caption || '').trim();
  if (cleanCaption) {
    void callTelegram('sendChatAction', { chat_id: chatId, action: 'record_voice' });
  }
  const result = await processImageMessage(imageBuffer, mimeType, caption, userName, String(chatId));
  if (result.silentWait) return;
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
        update.message.from?.first_name || 'আতিকুল',
        update.message.text,
        update.message.message_id,
      );
    } else if (update.message?.chat?.id && update.message.voice?.file_id && GEMINI_KEY) {
      const chatId = update.message.chat.id;
      const userName = update.message.from?.first_name || 'আতিকুল';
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
        await deliverReply(chatId, userName, tr.output_text?.trim() || 'হ্যালো', update.message.message_id);
      }
    } else if (
      update.message?.chat?.id &&
      ((Array.isArray(update.message.photo) && update.message.photo.length > 0) ||
        (update.message.document?.file_id && String(update.message.document.mime_type || '').startsWith('image/')))
    ) {
      const chatId = update.message.chat.id;
      const userName = update.message.from?.first_name || 'আতিকুল';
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

// Gentle daytime proactive check-in from Suraiya Bhabi (#6, zero spam)
setInterval(async () => {
  try {
    const c = getBdClockCtx();
    if (c.hour24 < 9 || c.hour24 >= 22) return;
    const now = Date.now();
    for (const [chatKey, state] of chatStateMap.entries()) {
      if (!/^\d+$/.test(chatKey)) continue;
      if (!state.lastUpdatedAt || now - state.lastUpdatedAt < 4 * 3600000) continue;
      if (state.lastProactiveAt && now - state.lastProactiveAt < 10 * 3600000) continue;
      const msg = c.hour24 >= 12 && c.hour24 < 15
        ? 'এই দুষ্টু দেবর, দুপুর হয়ে গেল... ভাত খেয়েছো নাকি? ভাবির কথা একটুও মনে পড়ল না?'
        : c.hour24 >= 16 && c.hour24 < 19
          ? 'কী করতাছো সোনা? বিকেলে ছাদ থেকে কাপড় তুলতে গিয়ে তোমার কথা মনে পড়ল!'
          : c.hour24 >= 20
            ? 'এতক্ষণ কোনো খবর নাই কেন? রাতের খাবার খেয়েছো কি না বলো তো!'
            : 'সুপ্রভাত সোনা! ঘুম ভেঙেছে? সকালের নাস্তা খেয়ে নিও কিন্তু।';
      state.lastProactiveAt = now;
      try { fs.writeFileSync(MEMORY_FILE, JSON.stringify(Object.fromEntries(chatStateMap.entries())), 'utf-8'); } catch {}
      await callTelegram('sendMessage', { chat_id: Number(chatKey), text: msg }).catch(() => {});
      break;
    }
  } catch {}
}, 20 * 60000);

// 30-second smart voice reminder dispatcher for Telegram chats
setInterval(async () => {
  try {
    const now = Date.now();
    let changed = false;
    for (const [chatKey, state] of chatStateMap.entries()) {
      const rems = state.reminders || [];
      if (!rems.length) continue;
      const keep = [];
      for (const r of rems) {
        if (!r.fired && r.dueAt <= now && /^\d+$/.test(chatKey)) {
          changed = true;
          const remindText = `এই সোনা, মনে আছে? এখন তোমার "${r.text}" করার সময় হয়ে গেছে!`;
          let audioBuf = null;
          if (BOT_CONFIG.voiceSettings?.voiceReplyEnabled && GEMINI_KEY) {
            audioBuf = await synthesizeBengaliVoice(remindText, false, false, 'affectionate', false, true, false).catch(() => null);
          }
          if (audioBuf) {
            await sendVoiceOrAudio(Number(chatKey), audioBuf, `${BOT_CONFIG.botName} — রিমাইন্ডার`, `🎙️ ${BOT_CONFIG.botName}`, []);
          } else {
            await callTelegram('sendMessage', { chat_id: Number(chatKey), text: remindText }).catch(() => {});
          }
        } else if (!r.fired) {
          keep.push(r);
        } else {
          changed = true;
        }
      }
      if (keep.length !== rems.length) state.reminders = keep;
    }
    if (changed) {
      try { fs.writeFileSync(MEMORY_FILE, JSON.stringify(Object.fromEntries(chatStateMap.entries())), 'utf-8'); } catch {}
    }
  } catch {}
}, 30000);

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
