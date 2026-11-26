import React, { useId, useState } from 'react';
import { ImagePlus, Loader2, Trash2 } from 'lucide-react';
import { useAuth } from '../lib/authContext';

interface ImageUploadFieldProps {
  label: string;
  value: string;
  onChange: (url: string) => void;
  helperText?: string;
  aspectClass?: string;
}

export function ImageUploadField({
  label,
  value,
  onChange,
  helperText,
  aspectClass = 'h-32 w-full',
}: ImageUploadFieldProps) {
  const inputId = useId();
  const { authFetch } = useAuth();
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState(false);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);

    if (file.size > 5 * 1024 * 1024) {
      setError('Image must be 5 MB or smaller.');
      return;
    }

    setUploading(true);
    try {
      const dataBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Could not read selected file.'));
        reader.readAsDataURL(file);
      });

      const res = await authFetch('/api/media/upload', {
        method: 'POST',
        body: JSON.stringify({ dataBase64, filename: file.name }),
      });
      const json = (await res.json()) as { url?: string; error?: string };
      if (!res.ok || !json.url) {
        setError(json.error || 'Unable to upload image.');
      } else {
        setPreviewError(false);
        onChange(json.url);
      }
    } catch {
      setError('Upload failed. Please try another PNG, JPEG, or WEBP file.');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={inputId} className="block text-xs font-semibold text-[#0B1D33]">
          {label}
        </label>
        {value && (
          <button
            type="button"
            onClick={() => {
              onChange('');
              setPreviewError(false);
            }}
            className="inline-flex items-center gap-1 text-xs font-medium text-red-700 hover:underline cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            Remove
          </button>
        )}
      </div>

      {value && !previewError && (
        <div className={`overflow-hidden rounded-lg border border-slate-200 bg-slate-50 ${aspectClass}`}>
          <img
            src={value}
            alt={label}
            referrerPolicy="no-referrer"
            onError={() => setPreviewError(true)}
            className="h-full w-full object-cover"
          />
        </div>
      )}

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <label
          htmlFor={`${inputId}-file`}
          className="inline-flex min-h-10 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#0B1D33] hover:bg-slate-50"
        >
          {uploading ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              Uploading...
            </>
          ) : (
            <>
              <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
              Upload Image
            </>
          )}
          <input
            id={`${inputId}-file`}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            disabled={uploading}
            onChange={(e) => void handleFileChange(e)}
            className="sr-only"
          />
        </label>

        <input
          id={inputId}
          type="text"
          value={value}
          onChange={(e) => {
            setPreviewError(false);
            onChange(e.target.value);
          }}
          placeholder="Or paste https://... image URL"
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-[#0B1D33] focus:border-[#4CA60E] focus:outline-none"
        />
      </div>

      {helperText && <p className="text-xs text-slate-500">{helperText}</p>}
      {error && (
        <p role="alert" className="text-xs text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
