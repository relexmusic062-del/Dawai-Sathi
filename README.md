# Dawai Sathi 💊
**Two-Way Voice Medicine Assistant for Elderly & Low-Literacy Patients in India**

## Overview
Dawai Sathi is a zero-API-key, mobile-first, two-way voice web application (Voice-In & Voice-Out). It allows elderly and low-literacy patients to add, edit, and hear their daily medicine reminders purely by speaking in their own regional language—without typing or reading English prescriptions.

## Key Features
- **Zero-Key Multilingual Voice Engine:** Uses browser-native Web Speech API (SpeechRecognition + SpeechSynthesis) with dynamic online language packs & local caching for 10+ Indian languages (Hindi, English, Tamil, Malayalam, Marathi, Gujarati, Bengali, Telugu, Kannada, Punjabi).
- **Conversational Follow-Ups:** Never guesses medical timings; automatically asks for missing time, pill color, and shape (Round, Square, Capsule) to prevent same-color pill mix-ups.
- **Pill Strip Photo Attachment:** Built-in camera support to attach medicine strip photos to reminders.
- **Voice Editing & Schedule Check:** Users can ask for their pending schedule or update saved reminders by voice.
- **5-Minute Auto-Repeat Alarm & Hands-Free Mode:** Spoken reminders with auto-listen for "Taken / Done" confirmation and custom wake-word nickname support.

## Quick Start (Docker)
No API keys or `.env` file are required to run the app.

```bash
docker compose up --build
````

Open in browser: http://localhost:3000/
