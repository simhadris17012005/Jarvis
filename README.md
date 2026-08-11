# 🤖 Jarvis Control Center — AI Voice Assistant

Jarvis Control Center is a **local, voice-first AI assistant** that allows you to talk naturally with Jarvis and receive spoken AI responses.

The project uses **Next.js** for the application, **Ollama + Gemma 3** for local AI responses, **Web Speech API** for voice input/output, and **Convex** for storing messages, timeline events, and voice state.

## ✨ Features

* 🤖 AI-powered voice assistant
* 🆓 Runs locally using Ollama
* 🧠 Powered by Ollama + Gemma 3
* 🎙️ Voice input using browser Speech Recognition
* 🔊 Voice responses using Speech Synthesis
* 💬 Conversation history
* ⚡ Local AI processing
* 🧠 Convex-powered message and state synchronization
* 📊 Live Jarvis dashboard
* 🟢 Listening, thinking, speaking, and idle states
* 🔄 Automatic speech recognition restart
* 🌐 Next.js API route for Ollama communication
* 🛡️ No OpenAI API key required for local AI responses

## 🛠️ Technologies Used

* **Next.js 16**
* **React**
* **TypeScript**
* **Ollama**
* **Gemma 3**
* **Convex**
* **Web Speech API**
* **Speech Recognition API**
* **Speech Synthesis API**
* **Tailwind CSS**
* **Node.js**
* **npm**

## 📁 Project Structure

```text
Jarvis-main/
│
├── convex/
│
├── src/
│   ├── app/
│   │   └── api/
│   │       └── ollama/
│   │           └── chat/
│   │               └── route.ts
│   │
│   ├── components/
│   │   └── JarvisApp.tsx
│   │
│   └── hooks/
│       └── useOllamaSession.ts
│
├── public/
├── .env.local
├── package.json
├── next.config.ts
├── tsconfig.json
└── README.md
```

## ⚙️ Requirements

Before running the project, install:

* Node.js 18+
* npm
* Ollama
* Git
* Google Chrome or Microsoft Edge

A browser with **Web Speech API** support is required for voice input.

## 🚀 Installation

### 1. Clone the repository

```bash
git clone https://github.com/simhadris17012005/Jarvis.git
```

### 2. Open the project

```bash
cd Jarvis
```

### 3. Install dependencies

```bash
npm install
```

### 4. Install the Ollama model

Make sure Ollama is installed and running.

Pull the Gemma 3 model:

```bash
ollama pull gemma3
```

Check the installed models:

```bash
ollama list
```

### 5. Start Convex

Open a terminal and run:

```bash
npx convex dev
```

Keep this terminal running.

### 6. Start the Next.js application

Open another terminal:

```bash
npm run dev
```

### 7. Open Jarvis

Open your browser and visit:

```text
http://localhost:3000
```

Allow microphone permission when requested.

## 🎙️ Using Jarvis

Start Jarvis and speak naturally.

Example:

```text
You:
Hello Jarvis

Jarvis:
Greetings, I am JARVIS. How may I assist you?
```

Another example:

```text
You:
Explain artificial intelligence

Jarvis:
Artificial intelligence is...
```

Jarvis recognizes your speech, sends the text to the local Gemma 3 model through Ollama, and speaks the generated response back to you.

## 🔌 API

### Chat

```text
POST /api/ollama/chat
```

Request:

```json
{
  "messages": [
    {
      "role": "user",
      "content": "Say hello as Jarvis."
    }
  ]
}
```

The Next.js API route sends the request to the local Ollama server:

```text
http://127.0.0.1:11434/api/chat
```

using the:

```text
gemma3
```

model.

## 🧪 Test the API

You can test the Jarvis API directly from PowerShell.

```powershell
$body = @{
    messages = @(
        @{
            role = "user"
            content = "Say hello in 3 words."
        }
    )
} | ConvertTo-Json -Depth 5

Invoke-RestMethod `
    -Uri "http://localhost:3000/api/ollama/chat" `
    -Method Post `
    -ContentType "application/json" `
    -Body $body
```

Ollama may return the response as multiple newline-delimited JSON chunks when streaming is enabled.

Example:

```text
{"message":{"content":"Hello"},"done":false}
{"message":{"content":" there"},"done":false}
{"message":{"content":" friend"},"done":false}
{"message":{"content":"!"},"done":false}
{"message":{"content":""},"done":true}
```

Jarvis processes these chunks and combines them into the final AI response.

## 🧠 How It Works

```text
User
  │
  ▼
Microphone
  │
  ▼
Browser Speech Recognition
  │
  ▼
Jarvis Control Center
  │
  ▼
Next.js API Route
  │
  ▼
Ollama
  │
  ▼
Gemma 3 Local LLM
  │
  ▼
AI Response
  │
  ├──────────────► Convex
  │                  │
  │                  ▼
  │            Message / Timeline
  │
  ▼
Browser Speech Synthesis
  │
  ▼
Jarvis Voice
```

## 🔊 Voice Pipeline

```text
Speech
  ↓
Speech Recognition
  ↓
Text
  ↓
Next.js API
  ↓
Ollama + Gemma 3
  ↓
AI Response
  ↓
Convex Message
  ↓
Speech Synthesis
  ↓
Jarvis speaks
```

## 🧩 Main Components

### `useOllamaSession.ts`

The main voice-session hook responsible for:

* Starting and stopping voice recognition
* Receiving speech input
* Sending requests to Ollama
* Processing streamed responses
* Saving messages to Convex
* Logging timeline events
* Updating Jarvis voice state
* Speaking AI responses
* Managing listening / thinking / speaking states

### `route.ts`

The server-side Ollama API route.

```text
Browser
   ↓
/api/ollama/chat
   ↓
Ollama
   ↓
Gemma 3
```

This keeps communication with the local Ollama service behind the Next.js application.

### `JarvisApp.tsx`

The main Jarvis Control Center interface containing the dashboard and voice interaction UI.

## 🔐 Privacy

Jarvis is designed to run the AI model locally using Ollama.

No OpenAI API key is required for the current Ollama/Gemma 3 implementation.

Your local AI requests are sent to your local Ollama instance.

Do not commit:

```text
.env
.env.local
API keys
passwords
private keys
node_modules/
local credentials
```

to GitHub.

## ⚠️ Troubleshooting

### Ollama is not responding

Check whether Ollama is running:

```bash
ollama list
```

If Gemma 3 is not installed:

```bash
ollama pull gemma3
```

### Voice input is not working

Use:

* Google Chrome
* Microsoft Edge

Make sure microphone permission is enabled for:

```text
http://localhost:3000
```

Also check that another application is not exclusively using your microphone.

### Ollama responses are slow

The first Gemma 3 request can take longer because the model may need to load into memory.

Subsequent requests may be faster depending on your CPU, GPU, RAM, and Ollama configuration.

## 🗺️ Future Improvements

* [ ] Natural interruption / barge-in
* [ ] Better conversation memory
* [ ] Long-term user memory
* [ ] Gmail integration
* [ ] Google Calendar integration
* [ ] Notion integration
* [ ] Voice-controlled tools
* [ ] Improved streaming UI
* [ ] Multilingual voice support
* [ ] Wake-word detection
* [ ] More natural Jarvis voice
* [ ] Improved response speed
* [ ] Multi-window synchronization

## 🎯 Project Goal

The goal of Jarvis Control Center is to build a **personal, local, voice-first AI assistant** that can understand spoken commands, respond naturally, remember useful context, and eventually interact with real-world services and applications.

## 👨‍💻 Author

**Simhadri**

GitHub:

https://github.com/simhadris17012005/Jarvis

## 📄 License

This project is licensed under the **MIT License**.

See the `LICENSE` file for details.
