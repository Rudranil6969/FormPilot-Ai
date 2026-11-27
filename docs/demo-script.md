# FormPilot-AI 2-Minute Demo Script

## Setup Before Recording
1. Terminal 1: `ollama serve` (with `llama3.2:3b` pulled).
2. Terminal 2: `./scripts/start.sh` (starts `ai-server` on `:8000`/`:9092` and `backend` on `:3000`).
3. Chrome open with FormPilot-AI unpacked extension loaded, and a multi-field Google Form (or `http://127.0.0.1:8080/test-form.html`) open.
4. *(Optional)* SIP softphone registered to `1001` against Asterisk Docker container.

---

## Script (~2 minutes)

### 0:00 – 0:20 | Intro & Privacy-First Detection
- **Show**: Click the FormPilot-AI toolbar icon to show `Ready` status (Backend, AI Server, Ollama) and point out that `"Send active field value"` is **off by default**.
- **Say**: *"FormPilot-AI runs locally using Ollama. It inspects form metadata—never passwords, cards, OTPs, or government IDs—and never auto-fills or submits anything."*
- **Action**: Click the floating **FormPilot-AI** button in the bottom-right corner to open the Shadow DOM panel; point out detected non-sensitive fields vs excluded sensitive fields.

### 0:20 – 0:50 | Streaming Text Chat & Live Context Switching
- **Action**: Focus the **Contact Email** field and ask `"What do I write here?"`.
- **Show**: Tokens stream live into the panel explaining the field with a fictional example.
- **Action**: Click **Team Size** (or **Start Date**) mid-conversation and ask `"What about this field?"`.
- **Say**: *"Because context syncs on focus with monotonic sequence numbers, 'this field' always tracks where I am right now."*

### 0:50 – 1:15 | Browser Voice (Push-to-Talk)
- **Show**: Point out the visible Chrome speech privacy notice.
- **Action**: Click **Hold / Click to Speak**, ask `"Is this field required?"`, wait for the live transcript, streaming written answer, and spoken `speechSynthesis` reply; demonstrate **Stop Speaking**.

### 1:15 – 1:40 | Non-Intrusive Proactive Hints
- **Action**: Trigger a validation error (or wait on an empty required field / do repeated edits).
- **Show**: A small dismissible hint chip appears above the button without stealing cursor focus or auto-speaking. Click **Don't show again** (or **Explain more**).

### 1:40 – 2:00 | Phone Pairing & Call Wrap-Up
- **Action**: Click **Get Phone Code** in the panel to display the 6-digit single-use code (valid for 10 minutes).
- **Action** *(if Asterisk is running, or show `simulate_audiosocket.py --self-test`)*: Dial `700` from the softphone, enter the 6-digit code, ask about the open field, switch fields in Chrome, and ask again.
- **Close**: *"Everything—chat, context, and phone audio—stays local on your machine."*
