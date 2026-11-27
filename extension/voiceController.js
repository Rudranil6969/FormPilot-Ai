(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.FormPilotVoiceController = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const PRIVACY_NOTICE =
    'Note: Chrome speech recognition may send audio to an online Google service. Text chat stays local.';

  function createVoiceController({
    win = typeof window !== 'undefined' ? window : globalThis,
    onStateChange = () => {},
    onTranscript = () => {},
    onFinalTranscript = () => {},
    onStatusMessage = () => {}
  } = {}) {
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition || null;
    const synth = win.speechSynthesis || null;
    const Utterance = win.SpeechSynthesisUtterance || null;

    let recognition = null;
    let isListening = false;
    let isSpeaking = false;
    let permissionDenied = false;
    let lastTranscript = '';
    let submittedFinal = false;

    const recognitionSupported = typeof SpeechRec === 'function';
    const synthesisSupported = Boolean(synth && typeof Utterance === 'function');

    function emitState() {
      onStateChange({
        recognitionSupported,
        synthesisSupported,
        isListening,
        isSpeaking,
        permissionDenied
      });
    }

    function mapRecognitionError(errCode) {
      switch (errCode) {
        case 'not-allowed':
        case 'service-not-allowed':
          permissionDenied = true;
          return 'Microphone permission denied. Allow mic access in Chrome site settings or use text chat below.';
        case 'audio-capture':
          return 'No microphone was found. Check your audio input or type your question below.';
        case 'no-speech':
          return 'No speech was detected. Try speaking again or type your question.';
        case 'network':
          return 'Speech recognition network error. You can continue using local text chat below.';
        case 'aborted':
          return '';
        default:
          return `Voice input error (${errCode || 'unknown'}). Use text chat below.`;
      }
    }

    function startListening() {
      if (!recognitionSupported) {
        onStatusMessage('Voice input is not supported in this browser. Use text chat below.', true);
        emitState();
        return false;
      }

      if (isListening) {
        return true;
      }

      stopSpeaking();
      lastTranscript = '';
      submittedFinal = false;

      recognition = new SpeechRec();
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.lang = (win.navigator && win.navigator.language) || 'en-US';

      recognition.onstart = () => {
        isListening = true;
        permissionDenied = false;
        onStatusMessage('Listening... speak your question.', false);
        emitState();
      };

      recognition.onresult = (event) => {
        let interim = '';
        let finalText = '';

        for (let i = event.resultIndex || 0; i < event.results.length; i += 1) {
          const result = event.results[i];
          const text = result?.[0]?.transcript || '';
          if (result.isFinal) {
            finalText += text;
          } else {
            interim += text;
          }
        }

        const combined = (finalText || interim).trim();
        if (combined) {
          lastTranscript = combined;
          onTranscript(combined, Boolean(finalText));
        }

        if (finalText.trim() && !submittedFinal) {
          submittedFinal = true;
          onFinalTranscript(finalText.trim());
        }
      };

      recognition.onerror = (event) => {
        isListening = false;
        const msg = mapRecognitionError(event?.error);
        if (msg) {
          onStatusMessage(msg, true);
        }
        emitState();
      };

      recognition.onend = () => {
        isListening = false;
        if (lastTranscript && !submittedFinal) {
          submittedFinal = true;
          onFinalTranscript(lastTranscript);
        }
        onTranscript('', true);
        emitState();
      };

      try {
        recognition.start();
        return true;
      } catch (err) {
        isListening = false;
        onStatusMessage(err?.message || 'Unable to start microphone.', true);
        emitState();
        return false;
      }
    }

    function stopListening() {
      if (!recognition || !isListening) return;
      try {
        recognition.stop();
      } catch (_err) {
        isListening = false;
        emitState();
      }
    }

    function speak(text) {
      if (!synthesisSupported) return false;
      const clean = typeof text === 'string' ? text.trim() : '';
      if (!clean) return false;

      stopSpeaking();

      const utterance = new Utterance(clean);
      utterance.lang = (win.navigator && win.navigator.language) || 'en-US';
      utterance.onstart = () => {
        isSpeaking = true;
        emitState();
      };
      utterance.onend = () => {
        isSpeaking = false;
        emitState();
      };
      utterance.onerror = () => {
        isSpeaking = false;
        emitState();
      };

      synth.speak(utterance);
      isSpeaking = true;
      emitState();
      return true;
    }

    function stopSpeaking() {
      if (!synthesisSupported) return;
      try {
        synth.cancel();
      } catch (_err) {
        // Ignore cancel errors
      }
      if (isSpeaking) {
        isSpeaking = false;
        emitState();
      }
    }

    emitState();

    return {
      PRIVACY_NOTICE,
      recognitionSupported,
      synthesisSupported,
      startListening,
      stopListening,
      speak,
      stopSpeaking,
      getState: () => ({
        recognitionSupported,
        synthesisSupported,
        isListening,
        isSpeaking,
        permissionDenied
      })
    };
  }

  return {
    PRIVACY_NOTICE,
    createVoiceController
  };
});
