// Dawai Sathi - Final Production Prototype (All Bugs Fixed)
const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

const BASE_UI = {
  title: "Dawai Sathi",
  subtitle: "Voice Medicine Helper",
  guideBtn: "Guide",
  nicknameLabel: "App Nickname:",
  setBtn: "Set",
  handsFreeOff: "Hands-Free: OFF",
  handsFreeOn: "Hands-Free: ON",
  readyBadge: "Ready",
  listeningBadge: "Listening...",
  micIdle: "Tap to Speak",
  micListening: "Listening...",
  photoBtn: "Pill Photo",
  askBtn: "Hear Schedule",
  photoAttached: "Photo attached",
  scheduleTitle: "Today's Schedule",
  demoBtn: "Test Alarm",
  takenBtn: "Done",
  snoozeBtn: "Remind in 5 min",
  markTaken: "Mark Done",
  doneTaken: "Completed",
  deleteBtn: "Delete",
  welcome: "Hello! Hands-free is ON. Speak your medicine, like: Remind me for yellow round BP pill at 7 PM.",
  helpTitle: "How Dawai Sathi Works",
  helpDesc: "A hands-free, two-way voice medicine assistant. No typing or reading needed.",
  helpStep1: "1. Add by Voice: Say medicine name and time. Missing time or shape is asked automatically.",
  helpStep2: "2. Edit by Voice: Say Change BP medicine time to 9 PM or Change color to yellow to update saved pills.",
  helpStep3: "3. Pill Photo: Tap Pill Photo to click a picture of the strip so same-color pills never get mixed up.",
  helpStep4: "4. Hear Schedule: Tap Hear Schedule or ask Which medicine today to listen to pending doses.",
  helpStep5: "5. Hands-Free and Smart Alarm: Set any easy Nickname. Say Test Alarm to test, or wait for exact time. Repeats every 5 mins until Done.",
  helpAudioBtn: "Play Audio Guide",
  helpCloseBtn: "Close",
  repeatNote: "Auto-listening... Say Done or Taken (repeats every 5 mins)"
};

let langUsage = JSON.parse(localStorage.getItem("dawai_lang_usage")) || { "hi-IN": 1 };
let currentLang = getMostUsedLanguage();
let translatedUI = { ...BASE_UI };
let wakeWord = (localStorage.getItem("dawai_nickname") || "sathi").toLowerCase();
let localizedWakeWord = (localStorage.getItem("dawai_nickname_local") || wakeWord).toLowerCase();

let isHandsFree = true;
let isListening = false;
let isSpeaking = false;
let speakFallbackTimer = null;
let pendingPhotoData = null;
let activeAlertId = null; // numeric ID for real medicine, or "TEST_ALARM" for basic test
let alertRepeatTimer = null;
let lastTriggeredKey = "";
let recognition = null;

let draftMed = null;
let awaitingField = null;

let medicines = JSON.parse(localStorage.getItem("dawai_medicines")) || [
  {
    id: 1,
    name: "Red BP Medicine",
    timeLabel: "Morning 8:00 AM",
    hour24: 8,
    minute: 0,
    slot: "morning",
    meal: "After meal",
    color: "Red",
    shape: "Round",
    taken: false,
    photo: null
  }
];

function getMostUsedLanguage() {
  const saved = localStorage.getItem("dawai_lang");
  let topLang = saved || "hi-IN";
  let maxCount = 0;
  for (const [lang, count] of Object.entries(langUsage)) {
    if (count > maxCount) {
      maxCount = count;
      topLang = lang;
    }
  }
  return topLang;
}

function recordLanguageUse(lang) {
  langUsage[lang] = (langUsage[lang] || 0) + 1;
  localStorage.setItem("dawai_lang_usage", JSON.stringify(langUsage));
  localStorage.setItem("dawai_lang", lang);
}

function cleanSpeechText(text) {
  return text
    .replace(/बजे\s+बजे/g, "बजे")
    .replace(/\b(\S+)\s+\1\b/gi, "$1")
    .trim();
}

// Offline Devanagari-to-Latin Phonetic Converter (so "राहुल" ALWAYS matches "rahul")
function hindiToLatin(str) {
  const map = {
    'अ':'a','आ':'aa','इ':'i','ई':'ee','उ':'u','ऊ':'oo','ए':'e','ऐ':'ai','ओ':'o','औ':'au',
    'क':'k','ख':'kh','ग':'g','घ':'gh','च':'ch','छ':'chh','ज':'j','झ':'jh',
    'ट':'t','ठ':'th','ड':'d','ढ':'dh','ण':'n','त':'t','थ':'th','द':'d','ध':'dh','न':'n',
    'प':'p','फ':'ph','ब':'b','भ':'bh','म':'m','य':'y','र':'r','ल':'l','व':'v',
    'श':'sh','ष':'sh','स':'s','ह':'h',
    'ा':'a','ि':'i','ी':'i','ु':'u','ू':'u','े':'e','ै':'ai','ो':'o','ौ':'au','ं':'n','्':''
  };
  let out = "";
  for (const ch of str) out += map[ch] !== undefined ? map[ch] : ch;
  return out.toLowerCase();
}

async function translateText(text, targetLangCode, sourceLangCode = "en") {
  const target = targetLangCode.split("-")[0];
  const source = sourceLangCode.split("-")[0];
  if (target === source || !text) return text;

  const cacheKey = `tr_v3_${source}_${target}_${text}`;
  const cached = localStorage.getItem(cacheKey);
  if (cached) return cleanSpeechText(cached);

  try {
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${source}|${target}`;
    const res = await fetch(url);
    const data = await res.json();
    const result = data?.responseData?.translatedText?.trim();

    const isGarbage =
      !result ||
      result.includes("MYMEMORY") ||
      (text.length <= 15 && result.length > text.length * 3 + 12);

    if (!isGarbage) {
      const cleaned = cleanSpeechText(result);
      localStorage.setItem(cacheKey, cleaned);
      return cleaned;
    }
  } catch (e) {}
  return text;
}

async function syncLocalizedNickname() {
  localizedWakeWord = (await translateText(wakeWord, currentLang, "en")).toLowerCase();
  localStorage.setItem("dawai_nickname_local", localizedWakeWord);
}

async function loadLanguagePack(lang) {
  currentLang = lang;
  recordLanguageUse(lang);
  if (recognition) recognition.lang = lang;

  const langCode = lang.split("-")[0];
  if (langCode === "en") {
    translatedUI = { ...BASE_UI };
    localizedWakeWord = wakeWord;
    applyUI();
    return;
  }

  const packKey = `dawai_pack_v3_${langCode}`;
  const savedPack = localStorage.getItem(packKey);
  if (savedPack) {
    translatedUI = JSON.parse(savedPack);
    applyUI();
    await syncLocalizedNickname();
    return;
  }

  document.getElementById("statusBadge").textContent = "Downloading language pack...";
  const keys = Object.keys(BASE_UI);
  const newPack = { ...BASE_UI };

  await Promise.all(
    keys.map(async (k) => {
      newPack[k] = await translateText(BASE_UI[k], langCode, "en");
    })
  );

  localStorage.setItem(packKey, JSON.stringify(newPack));
  translatedUI = newPack;
  applyUI();
  await syncLocalizedNickname();
}

function applyUI() {
  const s = translatedUI;
  document.getElementById("uiTitle").textContent = s.title;
  document.getElementById("uiSubtitle").textContent = s.subtitle;
  document.getElementById("uiGuideBtn").textContent = `❓ ${s.guideBtn}`;
  document.getElementById("uiNicknameLabel").textContent = s.nicknameLabel;
  document.getElementById("saveNicknameBtn").textContent = s.setBtn;

  const hfBtn = document.getElementById("handsFreeBtn");
  hfBtn.classList.toggle("active", isHandsFree);
  hfBtn.textContent = isHandsFree ? `🎧 ${s.handsFreeOn}` : `🎧 ${s.handsFreeOff}`;

  document.getElementById("statusBadge").textContent = isListening ? s.listeningBadge : s.readyBadge;
  document.getElementById("micLabel").textContent = isListening ? s.micListening : s.micIdle;
  document.getElementById("uiPhotoBtn").textContent = `📷 ${s.photoBtn}`;
  document.getElementById("uiAskBtn").textContent = `🔊 ${s.askBtn}`;
  document.getElementById("uiPhotoAttached").textContent = s.photoAttached;
  document.getElementById("uiScheduleTitle").textContent = s.scheduleTitle;
  document.getElementById("uiDemoBtn").textContent = `▶ ${s.demoBtn}`;
  document.getElementById("uiBtnTaken").textContent = `✅ ${s.takenBtn}`;
  document.getElementById("uiBtnSnooze").textContent = `⏰ ${s.snoozeBtn}`;
  document.getElementById("uiHelpTitle").textContent = `💊 ${s.helpTitle}`;
  document.getElementById("uiHelpDesc").textContent = s.helpDesc;
  document.getElementById("uiHelpAudioBtn").textContent = `🔊 ${s.helpAudioBtn}`;
  document.getElementById("uiHelpCloseBtn").textContent = s.helpCloseBtn;
  document.getElementById("alertRepeatNote").textContent = `🎤 ${s.repeatNote}`;

  document.getElementById("uiHelpSteps").innerHTML = `
    <li>${s.helpStep1}</li>
    <li>${s.helpStep2}</li>
    <li>${s.helpStep3}</li>
    <li>${s.helpStep4}</li>
    <li>${s.helpStep5}</li>
  `;
  document.getElementById("assistantSpeech").textContent = `"${s.welcome}"`;
  renderMedicines();
}

document.addEventListener("DOMContentLoaded", async () => {
  document.getElementById("langSelect").value = currentLang;
  document.getElementById("nicknameInput").value =
    wakeWord.charAt(0).toUpperCase() + wakeWord.slice(1);

  setupRecognition();
  await loadLanguagePack(currentLang);
  startReminderClock();

  if (isHandsFree) {
    startListeningSafe();
    document.body.addEventListener(
      "click",
      () => {
        if (isHandsFree && !isListening && !isSpeaking) startListeningSafe();
      },
      { once: true }
    );
  }
});

// Real-Time Reminder Clock (Checks every 15 seconds)
function startReminderClock() {
  setInterval(() => {
    if (activeAlertId !== null) return;
    const now = new Date();
    const curHr = now.getHours();
    const curMin = now.getMinutes();
    const minuteKey = `${now.toDateString()}_${curHr}:${curMin}`;

    for (const med of medicines) {
      if (med.taken) continue;
      const medTime = getMed24HourTime(med);
      if (medTime.hour24 === curHr && medTime.minute === curMin) {
        const triggerId = `${med.id}_${minuteKey}`;
        if (lastTriggeredKey !== triggerId) {
          lastTriggeredKey = triggerId;
          triggerAlertForMedicine(med);
          break;
        }
      }
    }
  }, 15000);
}

function getMed24HourTime(med) {
  if (typeof med.hour24 === "number" && typeof med.minute === "number") {
    return { hour24: med.hour24, minute: med.minute };
  }
  const m = (med.timeLabel || "").match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
  if (!m) return { hour24: -1, minute: -1 };
  let h = parseInt(m[1], 10);
  const min = parseInt(m[2], 10);
  const ampm = m[3].toUpperCase();
  if (ampm === "PM" && h < 12) h += 12;
  if (ampm === "AM" && h === 12) h = 0;
  return { hour24: h, minute: min };
}

async function setLanguage(lang) {
  await loadLanguagePack(lang);
  await speakTranslated("Language updated. You can speak now.", false);
}

function setupRecognition() {
  if (!SpeechRecognition) {
    updateAssistantUI("Please use Google Chrome or Edge for voice support.", "Browser Error");
    return;
  }

  recognition = new SpeechRecognition();
  recognition.continuous = false;
  recognition.interimResults = false;
  recognition.lang = currentLang;

  recognition.onstart = () => {
    isListening = true;
    document.getElementById("micBtn").classList.add("listening");
    document.getElementById("micLabel").textContent = translatedUI.micListening;
    document.getElementById("statusBadge").textContent = translatedUI.listeningBadge;
  };

  recognition.onresult = async (event) => {
    if (isSpeaking) return;
    const rawTranscript = event.results[0][0].transcript.trim();
    if (!rawTranscript) return;

    document.getElementById("userTranscript").textContent = `"${rawTranscript}"`;
    recordLanguageUse(currentLang);

    const englishText = await translateText(rawTranscript, "en", currentLang);
    processVoiceCommand(englishText.toLowerCase(), rawTranscript.toLowerCase());
  };

  recognition.onerror = (event) => {
    isListening = false;
    resetMicUI();
    if (event.error === "no-speech" && isHandsFree && !isSpeaking) {
      setTimeout(() => startListeningSafe(), 800);
    }
  };

  recognition.onend = () => {
    isListening = false;
    resetMicUI();
    if (isHandsFree && !isSpeaking) {
      setTimeout(() => startListeningSafe(), 700);
    }
  };
}

function startListeningSafe() {
  if (!recognition || isListening || isSpeaking) return;
  try {
    recognition.lang = currentLang;
    recognition.start();
  } catch (e) {}
}

function stopListeningSafe() {
  if (recognition && isListening) {
    try { recognition.abort(); } catch (e) {}
  }
  isListening = false;
  resetMicUI();
}

function resetMicUI() {
  document.getElementById("micBtn").classList.remove("listening");
  document.getElementById("micLabel").textContent = translatedUI.micIdle;
  document.getElementById("statusBadge").textContent = translatedUI.readyBadge;
}

async function saveNickname() {
  const val = document.getElementById("nicknameInput").value.trim().toLowerCase();
  if (!val) return;
  wakeWord = val;
  localStorage.setItem("dawai_nickname", wakeWord);
  await syncLocalizedNickname();
  speakTranslated(`Got it. You can now call me ${val}.`, false);
}

function toggleHandsFree() {
  isHandsFree = !isHandsFree;
  const btn = document.getElementById("handsFreeBtn");
  btn.classList.toggle("active", isHandsFree);
  btn.textContent = isHandsFree ? `🎧 ${translatedUI.handsFreeOn}` : `🎧 ${translatedUI.handsFreeOff}`;

  if (isHandsFree) {
    speakTranslated(`Hands-free is on. Just say ${wakeWord}.`, true);
  } else {
    stopListeningSafe();
  }
}

function startVoiceInput() {
  if (!recognition) return;
  clearTimeout(speakFallbackTimer);
  window.speechSynthesis.cancel();
  isSpeaking = false;
  if (isListening) stopListeningSafe();
  else startListeningSafe();
}

function openHelpModal() { document.getElementById("helpModal").classList.remove("hidden"); }
function closeHelpModal() {
  document.getElementById("helpModal").classList.add("hidden");
  window.speechSynthesis.cancel();
  isSpeaking = false;
}

// Speaks the EXACT same text shown in the Guide modal
function speakHelpGuide() {
  const s = translatedUI;
  const fullGuideText = `${s.helpTitle}. ${s.helpDesc} ${s.helpStep1} ${s.helpStep2} ${s.helpStep3} ${s.helpStep4} ${s.helpStep5}`;
  speakRaw(fullGuideText, false);
}

function editDistance(a, b) {
  const dp = Array.from({ length: a.length + 1 }, () => Array(b.length + 1).fill(0));
  for (let i = 0; i <= a.length; i++) dp[i][0] = i;
  for (let j = 0; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
    }
  }
  return dp[a.length][b.length];
}

function isFuzzyNicknameMatch(spokenText, targetNick) {
  const words = spokenText.split(/\s+/).filter(Boolean);
  for (const w of words) {
    if (w.length < 2) continue;
    if (w === targetNick || editDistance(w, targetNick) <= 2) return true;
  }
  return false;
}

function processVoiceCommand(enText, rawText) {
  const phoneticRaw = hindiToLatin(rawText);
  const combined = `${enText} ${rawText} ${phoneticRaw}`;

  // 1. Active Alarm Response
  if (activeAlertId !== null) {
    if (/(taken|ate|done|had it|finished|kha li|le li|खा ली|ले ली|हो गया)/.test(combined)) {
      markAlertTaken();
      return;
    }
    if (/(taking|wait|hold on|le raha|ले रहा)/.test(combined)) {
      speakTranslated("Okay, take your time. I will remind you again in 5 minutes.", false);
      return;
    }
    if (/(later|snooze|after|baad|बाद)/.test(combined)) {
      snoozeAlert();
      return;
    }
    return;
  }

  // 2. Voice Command for Test Alarm (Works in Hindi & English!)
  if (/(test alarm|alarm test|demo alarm|अलार्म टेस्ट|टेस्ट अलार्म)/.test(combined)) {
    draftMed = null;
    awaitingField = null;
    triggerDemoAlert();
    return;
  }

  // 3. Ongoing Follow-Up Questions Flow
  if (awaitingField && draftMed) {
    if (/(cancel|stop|leave|no thanks|रद्द|छोड़ो)/.test(combined)) {
      draftMed = null;
      awaitingField = null;
      speakTranslated("Okay, cancelled.", false);
      return;
    }

    if (awaitingField === "time") {
      const timeInfo = extractTime(enText);
      if (!timeInfo.hasTime) {
        speakTranslated("Please say a clear time, like 8 AM morning or 9 PM night.", true);
        return;
      }
      draftMed.timeLabel = timeInfo.timeLabel;
      draftMed.hour24 = timeInfo.hour24;
      draftMed.minute = timeInfo.minute;
      draftMed.slot = timeInfo.slot;
      checkNextMissingField();
      return;
    }

    if (awaitingField === "color_shape") {
      draftMed.color = extractColor(enText) || "Normal";
      draftMed.shape = extractShape(enText) || "Tablet";
      draftMed.name = buildShortName(draftMed.purpose, draftMed.color);
      checkNextMissingField();
      return;
    }

    if (awaitingField === "confirm") {
      if (/(yes|yeah|ok|okay|save|correct|right|haan|theek|हाँ|हां|ठीक)/.test(combined)) {
        medicines.unshift({ ...draftMed, id: Date.now(), taken: false, photo: pendingPhotoData });
        saveMedicines();
        renderMedicines();
        clearPhoto();
        const saved = draftMed;
        draftMed = null;
        awaitingField = null;
        speakTranslated(`Saved! I will remind you for ${saved.name} at ${saved.timeLabel}.`, false);
      } else {
        draftMed = null;
        awaitingField = null;
        speakTranslated("Okay, not saved.", false);
      }
      return;
    }
  }

  // 4. Edit Existing Medicine by Voice
  const isEditIntent = /(change|edit|update|modify|replace|instead|make it|shift|move|badal|badlo|बदल|बदलो|कर दो|करना|जगह|बजाय)/.test(combined);
  if (isEditIntent && medicines.length > 0) {
    handleVoiceEdit(enText, rawText);
    return;
  }

  // 5. Exact Wake-Word Greeting (Checks English, Regional Script, AND Phonetic Latin!)
  const targetLatin = hindiToLatin(wakeWord);
  const isWakeExact =
    combined.includes(wakeWord) ||
    combined.includes(localizedWakeWord) ||
    phoneticRaw.includes(targetLatin) ||
    /(hello|namaste|hi|sathi|नमस्ते)/.test(combined);

  if (isWakeExact && rawText.split(" ").length <= 3) {
    speakTranslated("Yes, I am listening. Which medicine should I remind you about?", true);
    return;
  }

  // 6. Ask Schedule
  if (/(schedule|which medicine|what medicine|today's medicine|कौन सी दवाई)/.test(combined)) {
    speakSchedule();
    return;
  }

  // 7. Intent Filter + Fuzzy Nickname Catch
  const hasMedIntent = /(medicine|pill|tablet|capsule|bp|blood pressure|sugar|diabetes|fever|pain|gas|alarm|remind|dawai|goli|दवाई|गोली)/.test(combined);
  const timeInfo = extractTime(enText);

  if (!hasMedIntent && !timeInfo.hasTime) {
    if (
      rawText.split(" ").length <= 3 &&
      (isFuzzyNicknameMatch(enText, wakeWord) ||
        isFuzzyNicknameMatch(phoneticRaw, targetLatin) ||
        isFuzzyNicknameMatch(rawText, localizedWakeWord))
    ) {
      speakTranslated(`You said ${rawText}, maybe you were calling me! Yes, I am listening. Tell me your medicine.`, true);
      return;
    }
    speakTranslated("I did not catch a medicine name. Say something like BP pill at 8 AM, or call my nickname.", false);
    return;
  }

  // 8. Create New Medicine Draft
  const purpose = extractPurpose(enText);
  const color = extractColor(enText);
  const shape = extractShape(enText);
  const meal = /(before|empty stomach|पहले)/.test(combined) ? "Before meal" : "After meal";

  draftMed = {
    purpose,
    color,
    shape,
    meal,
    timeLabel: timeInfo.hasTime ? timeInfo.timeLabel : null,
    hour24: timeInfo.hour24,
    minute: timeInfo.minute,
    slot: timeInfo.slot,
    name: buildShortName(purpose, color)
  };

  checkNextMissingField();
}

function handleVoiceEdit(enText, rawText) {
  const combined = `${enText} ${rawText}`;
  const targetPurpose = extractPurpose(enText);
  const newTime = extractTime(enText);
  const newColor = extractColor(enText);
  const newShape = extractShape(enText);
  const newMeal = /(before|empty stomach|पहले)/.test(combined)
    ? "Before meal"
    : /(after|बाद)/.test(combined)
    ? "After meal"
    : null;

  let medIndex = medicines.findIndex(
    (m) => targetPurpose !== "Medicine" && m.name.toLowerCase().includes(targetPurpose.toLowerCase().split(" ")[0])
  );
  if (medIndex === -1) medIndex = 0;

  const med = medicines[medIndex];
  const changes = [];

  if (newTime.hasTime) {
    med.timeLabel = newTime.timeLabel;
    med.hour24 = newTime.hour24;
    med.minute = newTime.minute;
    med.slot = newTime.slot;
    changes.push(`time to ${newTime.timeLabel}`);
  }
  if (newColor) {
    med.color = newColor;
    const basePurpose = med.purpose || extractPurpose(med.name.toLowerCase());
    med.name = buildShortName(basePurpose, newColor);
    changes.push(`color to ${newColor}`);
  }
  if (newShape) {
    med.shape = newShape;
    changes.push(`shape to ${newShape}`);
  }
  if (newMeal) {
    med.meal = newMeal;
    changes.push(`meal to ${newMeal}`);
  }

  if (changes.length === 0) {
    speakTranslated(`What should I change for ${med.name}? Say the new time, color, or shape.`, true);
    return;
  }

  saveMedicines();
  renderMedicines();
  speakTranslated(`Updated ${med.name}: changed ${changes.join(" and ")}.`, false);
}

function checkNextMissingField() {
  if (!draftMed.timeLabel) {
    awaitingField = "time";
    speakTranslated(`What time should you take ${draftMed.name}? Morning, afternoon, or night?`, true);
    return;
  }
  if (!draftMed.color && !draftMed.shape) {
    awaitingField = "color_shape";
    speakTranslated(`What is the color and shape of ${draftMed.name}? Like red round or white capsule.`, true);
    return;
  }
  if (!draftMed.color) draftMed.color = "Normal";
  if (!draftMed.shape) draftMed.shape = "Tablet";
  draftMed.name = buildShortName(draftMed.purpose, draftMed.color);

  awaitingField = "confirm";
  speakTranslated(`Confirm: ${draftMed.timeLabel}, ${draftMed.meal}, ${draftMed.name}, ${draftMed.shape}. Should I save it? Say Yes or No.`, true);
}

function extractTime(text) {
  const clean = text.replace(/not\s+(morning|evening|night|afternoon)/gi, "");
  let slot = null;
  if (/(night|bedtime)/.test(clean)) slot = "night";
  else if (/(evening)/.test(clean)) slot = "evening";
  else if (/(afternoon|noon)/.test(clean)) slot = "afternoon";
  else if (/(morning)/.test(clean)) slot = "morning";

  const m = clean.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm|o'clock)?/i);
  if (!slot && !m) return { hasTime: false, slot: "morning", timeLabel: null, hour24: 8, minute: 0 };

  let hr12 = m ? parseInt(m[1], 10) : (slot === "night" ? 9 : slot === "evening" ? 7 : slot === "afternoon" ? 2 : 8);
  const minute = m && m[2] ? parseInt(m[2], 10) : 0;
  const minStr = minute < 10 ? `0${minute}` : `${minute}`;

  let isPM = false;
  if (m && m[3]?.toLowerCase() === "pm") isPM = true;
  else if (m && m[3]?.toLowerCase() === "am") isPM = false;
  else if (slot === "night" || slot === "evening" || slot === "afternoon") isPM = true;
  else if (hr12 >= 12) isPM = true;

  let hour24 = hr12;
  if (isPM && hr12 < 12) hour24 = hr12 + 12;
  if (!isPM && hr12 === 12) hour24 = 0;

  if (!slot) slot = isPM ? (hour24 >= 20 ? "night" : hour24 >= 16 ? "evening" : "afternoon") : "morning";
  const displayHr = hour24 % 12 === 0 ? 12 : hour24 % 12;
  const ampm = hour24 >= 12 ? "PM" : "AM";

  return {
    hasTime: true,
    slot,
    hour24,
    minute,
    timeLabel: `${slot.charAt(0).toUpperCase() + slot.slice(1)} ${displayHr}:${minStr} ${ampm}`
  };
}

function extractPurpose(text) {
  if (/(bp|blood pressure)/.test(text)) return "BP Medicine";
  if (/(sugar|diabetes)/.test(text)) return "Sugar Medicine";
  if (/(fever)/.test(text)) return "Fever Pill";
  if (/(pain)/.test(text)) return "Pain Pill";
  if (/(gas|acidity)/.test(text)) return "Gas Medicine";
  return "Medicine";
}

function extractColor(text) {
  const colors = ["red", "yellow", "white", "blue", "green", "pink", "orange"];
  for (const c of colors) if (text.includes(c)) return c.charAt(0).toUpperCase() + c.slice(1);
  return null;
}

function extractShape(text) {
  if (text.includes("round") || text.includes("circle")) return "Round";
  if (text.includes("square")) return "Square";
  if (text.includes("capsule") || text.includes("long")) return "Capsule";
  return null;
}

function buildShortName(purpose, color) {
  return color && color !== "Normal" ? `${color} ${purpose}` : purpose;
}

function speakSchedule() {
  const pending = medicines.filter((m) => !m.taken);
  if (pending.length === 0) {
    speakTranslated("Great job! You have taken all your medicines today.", false);
    return;
  }
  const summary = pending.map((m) => `${m.timeLabel}, ${m.name}`).join(". ");
  speakTranslated(`Your remaining medicines are: ${summary}.`, false);
}

function handlePhotoUpload(event) {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (e) => {
    pendingPhotoData = e.target.result;
    document.getElementById("photoPreviewImg").src = pendingPhotoData;
    document.getElementById("photoPreviewBox").classList.remove("hidden");
    speakTranslated("Photo attached. Now speak the medicine name and time.", true);
  };
  reader.readAsDataURL(file);
}

function clearPhoto() {
  pendingPhotoData = null;
  document.getElementById("photoPreviewBox").classList.add("hidden");
  document.getElementById("pillPhotoInput").value = "";
}

// Basic Test Alarm (Does NOT touch or mark any real saved medicine!)
function triggerDemoAlert() {
  activeAlertId = "TEST_ALARM";
  document.getElementById("alertTitle").textContent = "🔔 Test Alarm";
  document.getElementById("alertDetails").textContent = "Sample Medicine · Round · After meal (Demo Only)";
  document.getElementById("alertPhoto").classList.add("hidden");
  document.getElementById("alertModal").classList.remove("hidden");

  speakTranslated("This is a test alarm. Your voice reminder is working properly. Say Done to close.", true);
}

function triggerAlertForMedicine(med) {
  activeAlertId = med.id;
  document.getElementById("alertTitle").textContent = med.timeLabel;
  document.getElementById("alertDetails").textContent = `${med.name} · ${med.shape} · ${med.meal}`;

  const photoEl = document.getElementById("alertPhoto");
  if (med.photo) {
    photoEl.src = med.photo;
    photoEl.classList.remove("hidden");
  } else {
    photoEl.classList.add("hidden");
  }

  document.getElementById("alertModal").classList.remove("hidden");
  speakTranslated(`Hello! It is ${med.timeLabel}. Please take your ${med.name}, ${med.shape}, ${med.meal}. Say Taken after taking it.`, true);

  clearAlarmRepeat();
  alertRepeatTimer = setInterval(() => {
    if (activeAlertId !== null && activeAlertId !== "TEST_ALARM") {
      const m = medicines.find((x) => x.id === activeAlertId);
      if (m && !m.taken) {
        speakTranslated(`Reminder again: Please take your ${m.name}, ${m.shape}. Say Taken when done.`, true);
      } else {
        clearAlarmRepeat();
      }
    }
  }, 5 * 60 * 1000);
}

function clearAlarmRepeat() {
  if (alertRepeatTimer) {
    clearInterval(alertRepeatTimer);
    clearTimeout(alertRepeatTimer);
    alertRepeatTimer = null;
  }
}

function markAlertTaken() {
  clearAlarmRepeat();
  if (activeAlertId === "TEST_ALARM") {
    activeAlertId = null;
    document.getElementById("alertModal").classList.add("hidden");
    speakTranslated("Test alarm closed. Your saved medicines were not changed.", false);
    return;
  }
  if (activeAlertId !== null) {
    toggleTaken(activeAlertId, true);
    activeAlertId = null;
  }
  document.getElementById("alertModal").classList.add("hidden");
  speakTranslated("Great! Marked your medicine as taken.", false);
}

function snoozeAlert() {
  clearAlarmRepeat();
  if (activeAlertId === "TEST_ALARM") {
    activeAlertId = null;
    document.getElementById("alertModal").classList.add("hidden");
    speakTranslated("Test alarm closed.", false);
    return;
  }
  const snoozedId = activeAlertId;
  activeAlertId = null;
  document.getElementById("alertModal").classList.add("hidden");
  speakTranslated("Okay, I will remind you again in 5 minutes.", false);

  alertRepeatTimer = setTimeout(() => {
    const med = medicines.find((m) => m.id === snoozedId);
    if (med && !med.taken) triggerAlertForMedicine(med);
  }, 5 * 60 * 1000);
}

function toggleTaken(id, forceTrue = false) {
  medicines = medicines.map((m) => (m.id === id ? { ...m, taken: forceTrue ? true : !m.taken } : m));
  saveMedicines();
  renderMedicines();
}

function deleteMedicine(id) {
  medicines = medicines.filter((m) => m.id !== id);
  saveMedicines();
  renderMedicines();
}

function saveMedicines() { localStorage.setItem("dawai_medicines", JSON.stringify(medicines)); }

function renderMedicines() {
  const list = document.getElementById("medicineList");
  const s = translatedUI;
  list.innerHTML = "";
  medicines.forEach((med) => {
    const icon = med.slot === "night" ? "🌙" : med.slot === "evening" ? "🌆" : "☀️";
    const card = document.createElement("div");
    card.className = `med-card ${med.taken ? "taken" : ""}`;
    card.innerHTML = `
      ${med.photo ? `<img class="med-thumb" src="${med.photo}" alt="pill" />` : `<div class="med-thumb">${icon}</div>`}
      <div class="med-info">
        <div class="med-title">${med.name}</div>
        <div class="med-meta">${med.timeLabel} · ${med.meal} · ${med.shape}</div>
      </div>
      <div class="med-actions">
        <button class="check-btn" onclick="toggleTaken(${med.id})">${med.taken ? `✅ ${s.doneTaken}` : s.markTaken}</button>
        <button class="del-btn" onclick="deleteMedicine(${med.id})">${s.deleteBtn}</button>
      </div>
    `;
    list.appendChild(card);
  });
}

async function speakTranslated(englishMsg, autoListenAfter = false) {
  const localized = await translateText(englishMsg, currentLang, "en");
  speakRaw(cleanSpeechText(localized), autoListenAfter);
}

function speakRaw(message, autoListenAfter = false) {
  stopListeningSafe();
  clearTimeout(speakFallbackTimer);
  isSpeaking = true;
  const cleanedMsg = cleanSpeechText(message);
  updateAssistantUI(cleanedMsg);

  const finishSpeaking = () => {
    clearTimeout(speakFallbackTimer);
    if (!isSpeaking) return;
    isSpeaking = false;
    if (autoListenAfter || isHandsFree) {
      setTimeout(() => startListeningSafe(), 450);
    }
  };

  if ("speechSynthesis" in window) {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(cleanedMsg);
    utter.lang = currentLang;
    utter.rate = 0.92;
    utter.onend = finishSpeaking;
    utter.onerror = finishSpeaking;
    window.speechSynthesis.speak(utter);

    const maxWaitMs = Math.max(2500, cleanedMsg.length * 95);
    speakFallbackTimer = setTimeout(finishSpeaking, maxWaitMs);
  } else {
    finishSpeaking();
  }
}

function updateAssistantUI(message, badgeText) {
  document.getElementById("assistantSpeech").textContent = `"${message}"`;
  if (badgeText) document.getElementById("statusBadge").textContent = badgeText;
}