import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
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

const chatHistoryMap = new Map();
function getChatHistory(chatKey) {
  return chatHistoryMap.get(String(chatKey || 'default')) || [];
}
function appendChatHistory(chatKey, userText, assistantText) {
  const key = String(chatKey || 'default');
  if (!userText || !assistantText) return;
  const existing = chatHistoryMap.get(key) || [];
  const updated = [
    ...existing,
    { role: 'user', text: userText.slice(0, 300) },
    { role: 'assistant', text: assistantText.slice(0, 300) },
  ].slice(-6);
  chatHistoryMap.set(key, updated);
  if (chatHistoryMap.size > 250) {
    const oldest = chatHistoryMap.keys().next().value;
    if (oldest) chatHistoryMap.delete(oldest);
  }
}

function detectVoiceIntent(message) {
  const isSong = /(?:গান|গাইতে|গাইবেন|গীত|সুর|সঙ্গীত|সংগীত|কবিতা|শায়েরি|\bsong\b|\bsing\b)/i.test(message || '');
  const isStory = !isSong && /(?:গল্প|কাহিনী|কাহিনি|রূপকথা|\bstory\b|বিস্তারিত)/i.test(message || '');
  return { isSong, isStory };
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

async function generateSweetReply(userMessage, userName, history = []) {
  const { isSong, isStory } = detectVoiceIntent(userMessage);
  let modeGuidance =
    'সাধারণ কথোপকথনে প্রাকৃতিক ও খাঁটি বাংলায় ২টি মধুর, আন্তরিক ও স্পষ্ট বাক্যে (১৮ থেকে ২৮ শব্দের মধ্যে) উত্তর দাও, যাতে কথা অসম্পূর্ণ না থাকে। ইউজার যদি জানতে চায় তুমি কী কী করতে পারো, মিষ্টি করে জানাবে যে তুমি বাংলায় গল্প করতে পারো, গান ও কবিতা শোনাতে পারো, সুন্দর গল্প বলতে পারো, পাঠানো ছবি দেখে বলতে পারো এবং সময়-তারিখ জানাতে পারো।';
  if (isSong) {
    modeGuidance =
      'ইউজার এখন গান বা কবিতা শুনতে চেয়েছে! কোনো অজুহাত বা "আমি গাইতে পারি না" ধরনের কথা না বলে, একদম সুরেলা, ছন্দময় ও হৃদয়ছোঁয়া ৪ থেকে ৬ লাইনের একটি মিষ্টি বাংলা গান বা রোমান্টিক গানের কলি শুনিয়ে দাও (লাইনগুলোর মাঝে কমা বা ড্যাশ ব্যবহার করে সুন্দর সুরের ছন্দ রাখবে)।';
  } else if (isStory) {
    modeGuidance =
      'ইউজার গল্প শুনতে চেয়েছে! ৪ থেকে ৫টি সুন্দর, মন ছুঁয়ে যাওয়া সহজ বাংলা বাক্যে একটি মিষ্টি ও প্রাণবন্ত গল্প বলে শোনাও।';
  }

  const systemInstruction = `তোমার নাম "${BOT_CONFIG.botName}"। কেউ নাম জিজ্ঞাসা করলে মিষ্টি করে বলবে তোমার নাম "${BOT_CONFIG.botName}"। তুমি একজন মিষ্টিভাষী, সুন্দরী, কোমল ও প্রাণবন্ত বাঙালি তরুণী সহকারী।
১. সবসময় প্রাকৃতিক, খাঁটি, সহজ ও সুন্দর বাংলায় কথা বলবে (কোনো বিকৃত শব্দ বা Markdown চিহ্ন *, **, #, \` ব্যবহার করবে না)।
২. যে কথা বলছে তার নাম "${userName || 'বন্ধু'}" — সবসময় স্নেহ ও ভালোবাসায় নাম ধরে "তুমি" বলে কথা বলবে (কখনো "ভাইয়া" বা "আপনি" বলবে না) এবং সে কেমন আছে তাও মিষ্টি করে জিজ্ঞাসা করো।
৩. ${modeGuidance}`;

  const inputText = history.length
    ? `সাম্প্রতিক কথাবার্তা:\n${history.slice(-4).map((t) => `${t.role === 'user' ? (userName || 'ইউজার') : BOT_CONFIG.botName}: ${t.text}`).join('\n')}\n\nইউজারের নতুন বার্তা: ${userMessage}`
    : userMessage;

  for (const model of ['gemini-3.5-flash-lite', 'gemini-4-hydrogen']) {
    try {
      const interaction = await ai.interactions.create(
        {
          model,
          system_instruction: systemInstruction,
          input: inputText,
          generation_config: {
            thinking_level: model === 'gemini-3.5-flash-lite' ? 'minimal' : 'low',
          },
          store: false,
        },
        {
          maxRetries: 0,
          timeout: model === 'gemini-3.5-flash-lite' ? 10000 : 12000,
        },
      );
      if (interaction.output_text?.trim()) {
        return interaction.output_text.trim();
      }
    } catch {
      // Try fallback model
    }
  }
  return null;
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

async function synthesizeViaLiveFallback(text, voiceName, singing = false) {
  const pcmChunks = [];
  let sessionRef = null;
  const liveInstruction = singing
    ? 'You are রকেয়া, a crystal-clear, open-throated, non-nasal young Bangladeshi woman from Dhaka. Sing or recite ONLY the exact Bengali lyrics provided by the user completely from start to finish with a sweet, melodic, graceful singing cadence and pure standard Bengali pronunciation. Do not stop early and do not add extra words.'
    : 'You are রকেয়া, a crystal-clear, open-throated, non-nasal young Bangladeshi woman from Dhaka. Read ONLY the exact Bengali text provided by the user completely from the very first word to the very last word in pure, natural, sweet standard Bengali without any English accent or nasality, and without stopping early or adding extra words.';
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

async function generateDirectLiveReply(userMessage, userName, voiceName, voiceStyle, history = []) {
  const { isSong, isStory } = detectVoiceIntent(userMessage);
  const styleHint = isSong
    ? 'সুরেলা, মিষ্টি ও ছন্দময় গান গাওয়ার কণ্ঠে (যেন ৪-৬ লাইনের একটি সুন্দর বাংলা গান গেয়ে শোনাচ্ছ)'
    : voiceStyle === 'cheerful'
      ? 'প্রাণবন্ত, ঝকঝকে, হাসিমাখা ও মিষ্টি বাংলা তরুণী কণ্ঠে'
      : voiceStyle === 'storyteller' || isStory
        ? 'স্নিগ্ধ, সুস্পষ্ট ও মন ছুঁয়ে যাওয়া গল্পকথকের কণ্ঠে'
        : 'অত্যন্ত মিষ্টি, পরিষ্কার, নন-ন্যাজাল ও খাঁটি বাংলা তরুণী কণ্ঠে';
  const lengthRule = isSong
    ? '৪ থেকে ৬ লাইনের একটি সুরেলা, রোমান্টিক ও মিষ্টি বাংলা গান গেয়ে শোনাও।'
    : isStory
      ? '৪ থেকে ৫টি সুন্দর বাক্যে একটি মিষ্টি বাংলা গল্প বলো।'
      : '২টি স্পষ্ট ও মধুর সম্পূর্ণ বাংলা বাক্যে (১৮ থেকে ২৬ শব্দের মধ্যে) উত্তর দাও এবং ইউজার কেমন আছে তাও মিষ্টি করে জিজ্ঞাসা করো।';
  const historyText = history.length
    ? `\nআগের কথা:\n${history.slice(-4).map((t) => `${t.role === 'user' ? (userName || 'ইউজার') : BOT_CONFIG.botName}: ${t.text}`).join('\n')}`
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
        replyText: transcript.trim() || `হ্যালো ${userName || 'বন্ধু'}, আমি ${BOT_CONFIG.botName}!`,
        audioBuffer: pcmToWavBuffer(Buffer.concat(pcmChunks), 24000),
      } : null);
    }, 30000);

    liveAi.live.connect({
      model: 'gemini-4-live',
      config: {
        responseModalities: [Modality.AUDIO],
        outputAudioTranscription: {},
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName } } },
        systemInstruction: `তোমার নাম "${BOT_CONFIG.botName}"। তুমি ঢাকার একজন বাঙালি তরুণী — সবসময় খাঁটি, স্পষ্ট ও স্বাভাবিক ঢাকা বাংলা উচ্চারণে (কোনো নাকে সুর বা ইংরেজি টান ছাড়া) ${styleHint} কথা বলবে। ইউজারের নাম "${userName || 'বন্ধু'}" — তাকে সবসময় মিষ্টি করে "তুমি" বলে ডাকবে (কখনো "ভাইয়া" বা "আপনি" বলবে না)। ${lengthRule}${historyText}`,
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
              replyText: transcript.trim() || `হ্যালো ${userName || 'বন্ধু'}, আমি ${BOT_CONFIG.botName}!`,
              audioBuffer: pcmToWavBuffer(Buffer.concat(pcmChunks), 24000),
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

async function synthesizeSingleChunk(chunkText, voice, style, preferFlagship, singing, liveVoice) {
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

  return synthesizeViaLiveFallback(chunkText, liveVoice, singing);
}

async function synthesizeBengaliVoice(text, forceStory = false, singing = false) {
  if (!GEMINI_KEY) return null;
  const cleanText = text.replace(/[*_`#>~]/g, '').replace(/https?:\/\/\S+/g, '').trim();
  if (!cleanText) return null;
  const bounded = cleanText.length > 4500 ? `${cleanText.slice(0, 4480)}...` : cleanText;

  const vs = BOT_CONFIG.voiceSettings || {};
  const styleKey = forceStory ? 'storyteller' : (vs.voiceStyle || 'sweet_melodic');
  const style = singing ? SINGING_STYLE_PROMPT : (STYLE_PROMPTS[styleKey] || STYLE_PROMPTS.sweet_melodic);
  const voice = vs.voiceActor === 'Zephyr' ? 'Zephyr' : 'Kore';
  const liveVoice = mapLiveVoiceName(vs.voiceActor);
  const preferFlagship = Boolean(forceStory || singing);

  const chunks = splitBengaliTextForTts(bounded, 420);
  const wavBuffers = [];
  for (const chunk of chunks) {
    const wav = await synthesizeSingleChunk(chunk, voice, style, preferFlagship, singing, liveVoice);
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

  let replyText = '';
  let buttons = [];
  let forceStory = false;
  let audioBuffer = null;
  let audioTitle = `${BOT_CONFIG.botName} — ভয়েস`;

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
        const parts = rule.trigger.split('|').map((s) => s.trim().toLowerCase()).filter(Boolean);
        if (parts.some((p) => lower.includes(p))) {
          replyText = formatReply(rule.replyText, userName, cleaned);
          buttons = rule.buttons || [];
          break;
        }
      }
    }

    const history = getChatHistory(chatKey);
    if (!replyText) {
      if (vs.smartAiReplyEnabled && GEMINI_KEY) {
        if (vs.voiceReplyEnabled && isPrimaryTtsRateLimited()) {
          const direct = await generateDirectLiveReply(cleaned, userName, mapLiveVoiceName(vs.voiceActor), vs.voiceStyle, history);
          if (direct) {
            replyText = direct.replyText;
            audioBuffer = direct.audioBuffer;
          }
        }
        if (!replyText) {
          replyText = (await generateSweetReply(cleaned, userName, history)) || formatReply(BOT_CONFIG.fallbackMessage, userName, cleaned);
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
    appendChatHistory(chatKey, cleaned, replyText);
  }

  if (!audioBuffer && (vs.voiceReplyEnabled || forceStory || intent.isSong) && GEMINI_KEY) {
    audioBuffer = await synthesizeBengaliVoice(replyText, forceStory, intent.isSong);
  }

  return { replyText, buttons, audioBuffer, audioTitle };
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

async function callTelegram(method, payload) {
  if (!BOT_TOKEN) return null;
  const res = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return res.json();
}

async function sendTelegramVoiceOrAudio(chatId, wavBuffer, title, caption, buttons) {
  const oggBuffer = await convertWavToOggOpus(wavBuffer);
  if (oggBuffer) {
    const form = new FormData();
    form.append('chat_id', String(chatId));
    form.append('voice', new Blob([new Uint8Array(oggBuffer)], { type: 'audio/ogg' }), 'rokeya_voice.ogg');
    if (caption && caption.length <= 1024) form.append('caption', caption);
    if (buttons && buttons.length) {
      form.append('reply_markup', JSON.stringify({
        inline_keyboard: [buttons.map((b) => ({ text: b.text, callback_data: b.callbackData }))],
      }));
    }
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
  if (buttons && buttons.length) {
    audioForm.append('reply_markup', JSON.stringify({
      inline_keyboard: [buttons.map((b) => ({ text: b.text, callback_data: b.callbackData }))],
    }));
  }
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
  const { replyText, buttons, audioBuffer, audioTitle } = result;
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
        reply_markup: buttons.length ? { inline_keyboard: [buttons.map((b) => ({ text: b.text, callback_data: b.callbackData }))] } : undefined,
      });
      await sendTelegramVoiceOrAudio(chatId, audioBuffer, audioTitle, `🎙️ ${BOT_CONFIG.botName}`);
    }
  } else {
    await callTelegram('sendMessage', {
      chat_id: chatId,
      text: replyText.slice(0, 4096),
      reply_markup: buttons.length ? { inline_keyboard: [buttons.map((b) => ({ text: b.text, callback_data: b.callbackData }))] } : undefined,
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
