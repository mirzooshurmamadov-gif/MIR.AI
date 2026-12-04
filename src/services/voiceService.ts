import type { UILanguage } from '../types/mirai';

export interface SpeechRecognitionHandle {
  stop: () => void;
}

interface BrowserSpeechRecognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export function isSpeechRecognitionSupported(): boolean {
  const win = window as unknown as {
    SpeechRecognition?: unknown;
    webkitSpeechRecognition?: unknown;
  };
  return Boolean(win.SpeechRecognition || win.webkitSpeechRecognition);
}

export function isSpeechSynthesisSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function listAvailableVoices(): SpeechSynthesisVoice[] {
  if (!isSpeechSynthesisSupported()) return [];
  const voices = window.speechSynthesis.getVoices();
  return [...voices].sort((a, b) => a.lang.localeCompare(b.lang) || a.name.localeCompare(b.name));
}

export function startVoiceRecognition(params: {
  language: UILanguage;
  onTranscript: (text: string) => void;
  onError: (message: string) => void;
  onEnd: () => void;
}): SpeechRecognitionHandle | null {
  const win = window as unknown as {
    SpeechRecognition?: new () => BrowserSpeechRecognition;
    webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
  };
  const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;

  if (!SpeechRec) {
    params.onError('Voice input is not supported in this browser. Try Chrome, Edge, or Safari.');
    return null;
  }

  try {
    const recognition = new SpeechRec();
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.lang =
      params.language === 'ru' ? 'ru-RU' : params.language === 'tg' ? 'tg-TJ' : 'en-US';

    recognition.onresult = (event) => {
      let transcript = '';
      for (let i = 0; i < event.results.length; i += 1) {
        transcript += event.results[i][0]?.transcript ?? '';
      }
      if (transcript.trim()) {
        params.onTranscript(transcript.trim());
      }
    };

    recognition.onerror = () => {
      params.onError('Unable to capture voice input. Please check microphone permissions.');
    };

    recognition.onend = () => {
      params.onEnd();
    };

    recognition.start();
    return {
      stop: () => recognition.stop(),
    };
  } catch {
    params.onError('Unable to start voice recognition.');
    return null;
  }
}

export function stripMarkdownForSpeech(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, ' Code block omitted. ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[.*?\]\(.*?\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[#>*_~|-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function speakText(params: {
  text: string;
  rate: number;
  language: UILanguage;
  voiceName?: string;
  onEnd: () => void;
  onError: (msg: string) => void;
}): boolean {
  if (!isSpeechSynthesisSupported()) {
    params.onError('Text-to-speech is not supported in this browser.');
    return false;
  }

  window.speechSynthesis.cancel();
  const plainText = stripMarkdownForSpeech(params.text);
  if (!plainText) return false;

  const utterance = new SpeechSynthesisUtterance(plainText);
  utterance.rate = params.rate;
  if (params.language === 'ru') utterance.lang = 'ru-RU';
  else if (params.language === 'tg') utterance.lang = 'tg-TJ';
  else if (params.language === 'en') utterance.lang = 'en-US';

  if (params.voiceName) {
    const matched = window.speechSynthesis
      .getVoices()
      .find((v) => v.name === params.voiceName);
    if (matched) {
      utterance.voice = matched;
    }
  }

  utterance.onend = params.onEnd;
  utterance.onerror = params.onEnd;

  window.speechSynthesis.speak(utterance);
  return true;
}

export function stopSpeakingAudio(): void {
  if (isSpeechSynthesisSupported()) {
    window.speechSynthesis.cancel();
  }
}
