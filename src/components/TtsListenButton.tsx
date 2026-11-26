import { useEffect, useRef, useState } from 'react';
import { Loader2, Pause, Play, Square, Volume2 } from 'lucide-react';
import type { TtsVoiceName } from '../types/tipstars';

interface TtsListenButtonProps {
  text: string;
  label?: string;
  stylePrompt?: string;
  defaultVoice?: TtsVoiceName;
  compact?: boolean;
}

const VOICES: { value: TtsVoiceName; label: string }[] = [
  { value: 'Kore', label: 'Kore' },
  { value: 'Puck', label: 'Puck' },
  { value: 'Zephyr', label: 'Zephyr' },
  { value: 'Charon', label: 'Charon' },
  { value: 'Fenrir', label: 'Fenrir' },
];

export function TtsListenButton({
  text,
  label = 'Listen',
  stylePrompt,
  defaultVoice = 'Kore',
  compact = false,
}: TtsListenButtonProps) {
  const [voice, setVoice] = useState<TtsVoiceName>(defaultVoice);
  const [status, setStatus] = useState<'idle' | 'loading' | 'playing' | 'paused'>('idle');
  const [error, setError] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const cachedKeyRef = useRef<string | null>(null);
  const cachedUrlRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
      if (cachedUrlRef.current) {
        URL.revokeObjectURL(cachedUrlRef.current);
      }
    };
  }, []);

  const stopPlayback = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    setStatus('idle');
  };

  const handleTogglePlay = async () => {
    setError(null);
    if (status === 'playing' && audioRef.current) {
      audioRef.current.pause();
      setStatus('paused');
      return;
    }
    if (status === 'paused' && audioRef.current) {
      await audioRef.current.play();
      setStatus('playing');
      return;
    }

    const cacheKey = `${voice}::${text}`;
    if (cachedKeyRef.current === cacheKey && cachedUrlRef.current && audioRef.current) {
      audioRef.current.currentTime = 0;
      await audioRef.current.play();
      setStatus('playing');
      return;
    }

    setStatus('loading');
    try {
      const response = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text,
          voiceName: voice,
          style: stylePrompt,
        }),
      });

      const data = (await response.json()) as {
        audioBase64?: string;
        mimeType?: string;
        error?: string;
      };

      if (!response.ok || !data.audioBase64) {
        throw new Error(data.error || 'Could not generate audio narration.');
      }

      const binary = atob(data.audioBase64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
      }
      const blob = new Blob([bytes], { type: data.mimeType || 'audio/wav' });
      if (cachedUrlRef.current) {
        URL.revokeObjectURL(cachedUrlRef.current);
      }
      const objectUrl = URL.createObjectURL(blob);
      cachedUrlRef.current = objectUrl;
      cachedKeyRef.current = cacheKey;

      if (audioRef.current) {
        audioRef.current.pause();
      }
      const audio = new Audio(objectUrl);
      audioRef.current = audio;
      audio.onended = () => setStatus('idle');
      audio.onerror = () => {
        setError('Audio playback failed in this browser.');
        setStatus('idle');
      };

      await audio.play();
      setStatus('playing');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate audio right now.');
      setStatus('idle');
    }
  };

  return (
    <div className="inline-flex flex-col items-start gap-1.5">
      <div className="inline-flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 p-1">
        <button
          type="button"
          onClick={handleTogglePlay}
          disabled={status === 'loading' || !text.trim()}
          aria-label={label}
          className="inline-flex items-center gap-2 rounded-md bg-white px-3 py-1.5 text-sm font-medium text-[#0B1D33] shadow-xs transition-colors hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4CA60E] disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
        >
          {status === 'loading' ? (
            <Loader2 className="h-4 w-4 animate-spin text-[#4CA60E]" aria-hidden="true" />
          ) : status === 'playing' ? (
            <Pause className="h-4 w-4 text-[#4CA60E]" aria-hidden="true" />
          ) : status === 'paused' ? (
            <Play className="h-4 w-4 text-[#4CA60E]" aria-hidden="true" />
          ) : (
            <Volume2 className="h-4 w-4 text-[#4CA60E]" aria-hidden="true" />
          )}
          <span>
            {status === 'loading'
              ? 'Generating audio...'
              : status === 'playing'
                ? 'Pause audio'
                : status === 'paused'
                  ? 'Resume audio'
                  : label}
          </span>
        </button>

        {!compact && (
          <label className="inline-flex items-center gap-1.5 px-2 text-xs text-slate-600">
            <span className="sr-only">Voice</span>
            <select
              aria-label="Narration voice"
              value={voice}
              onChange={(e) => {
                stopPlayback();
                setVoice(e.target.value as TtsVoiceName);
              }}
              className="rounded bg-transparent py-1 text-xs font-medium text-[#0B1D33] focus:outline-none cursor-pointer"
            >
              {VOICES.map((v) => (
                <option key={v.value} value={v.value}>
                  Voice: {v.label}
                </option>
              ))}
            </select>
          </label>
        )}

        {(status === 'playing' || status === 'paused') && (
          <button
            type="button"
            onClick={stopPlayback}
            aria-label="Stop audio"
            className="inline-flex items-center justify-center rounded-md p-1.5 text-slate-600 hover:bg-slate-200/70 hover:text-[#0B1D33] cursor-pointer"
          >
            <Square className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>

      {error && (
        <p role="alert" className="text-xs text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
