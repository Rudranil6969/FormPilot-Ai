'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');

const { createVoiceController, PRIVACY_NOTICE } = require('../voiceController.js');

test('voiceController handles unsupported browsers cleanly with text fallback message', () => {
  const statusMessages = [];
  const controller = createVoiceController({
    win: { navigator: { language: 'en-US' } },
    onStatusMessage: (msg, isError) => statusMessages.push({ msg, isError })
  });

  assert.equal(controller.recognitionSupported, false);
  assert.equal(controller.synthesisSupported, false);

  const started = controller.startListening();
  assert.equal(started, false);
  assert.equal(statusMessages.length, 1);
  assert.match(statusMessages[0].msg, /not supported/i);
  assert.equal(statusMessages[0].isError, true);
});

test('voiceController handles denied microphone permission gracefully', () => {
  let instance = null;
  class FakeRecognition {
    constructor() {
      instance = this;
    }
    start() {
      this.onstart?.();
      this.onerror?.({ error: 'not-allowed' });
      this.onend?.();
    }
    stop() {}
  }

  const statuses = [];
  const controller = createVoiceController({
    win: {
      SpeechRecognition: FakeRecognition,
      navigator: { language: 'en-US' }
    },
    onStatusMessage: (msg, isError) => statuses.push({ msg, isError })
  });

  assert.equal(controller.startListening(), true);
  assert.equal(controller.getState().permissionDenied, true);
  assert.equal(controller.getState().isListening, false);
  assert.ok(statuses.some((s) => s.isError && /permission denied/i.test(s.msg)));
  assert.ok(instance);
});

test('voiceController streams interim transcript, triggers final transcript, and speaks/cancels TTS', () => {
  let activeRec = null;
  class FakeRecognition {
    constructor() {
      activeRec = this;
    }
    start() {
      this.onstart?.();
    }
    stop() {
      this.onend?.();
    }
  }

  const spoken = [];
  let cancelled = 0;
  class FakeUtterance {
    constructor(text) {
      this.text = text;
    }
  }
  const fakeSynth = {
    speak(utt) {
      spoken.push(utt);
      utt.onstart?.();
    },
    cancel() {
      cancelled += 1;
    }
  };

  const transcripts = [];
  const finals = [];
  const controller = createVoiceController({
    win: {
      webkitSpeechRecognition: FakeRecognition,
      speechSynthesis: fakeSynth,
      SpeechSynthesisUtterance: FakeUtterance,
      navigator: { language: 'en-US' }
    },
    onTranscript: (text, isFinal) => transcripts.push({ text, isFinal }),
    onFinalTranscript: (text) => finals.push(text)
  });

  controller.startListening();
  assert.equal(controller.getState().isListening, true);

  activeRec.onresult({
    resultIndex: 0,
    results: [{ isFinal: false, 0: { transcript: 'what do I' } }]
  });
  activeRec.onresult({
    resultIndex: 0,
    results: [{ isFinal: true, 0: { transcript: 'what do I write here?' } }]
  });
  activeRec.onend();

  assert.deepEqual(finals, ['what do I write here?']);
  assert.ok(transcripts.some((t) => t.text === 'what do I' && !t.isFinal));

  assert.equal(controller.speak('Enter your full legal name.'), true);
  assert.equal(spoken.length, 1);
  assert.equal(controller.getState().isSpeaking, true);

  controller.stopSpeaking();
  assert.equal(cancelled >= 1, true);
  assert.equal(controller.getState().isSpeaking, false);
});

test('shadowPanel displays speech privacy notice and voice controls', () => {
  const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>');
  global.document = dom.window.document;

  let capturedShadow = null;
  const origAttach = dom.window.Element.prototype.attachShadow;
  dom.window.Element.prototype.attachShadow = function (init) {
    capturedShadow = origAttach.call(this, init);
    return capturedShadow;
  };

  try {
    delete require.cache[require.resolve('../shadowPanel.js')];
    require('../shadowPanel.js');
    const panel = global.FormPilotShadowPanel.createShadowPanel({
      privacyNotice: PRIVACY_NOTICE
    });

    assert.ok(capturedShadow.textContent.includes('online Google service'));
    panel.setVoiceState({ recognitionSupported: true, isListening: true, isSpeaking: true });
    panel.setLiveTranscript('what is this field');
    assert.ok(capturedShadow.textContent.includes('Listening...'));
    assert.ok(capturedShadow.textContent.includes('Stop Speaking'));
    assert.ok(capturedShadow.textContent.includes('Heard: "what is this field"'));
    panel.destroy();
  } finally {
    dom.window.Element.prototype.attachShadow = origAttach;
    delete global.document;
    delete global.FormPilotShadowPanel;
  }
});
