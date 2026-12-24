import type { ChangeEvent } from 'react';

import { ALLOWED_PHOTO_TYPES } from '../utils/image';

interface PhotoAttachmentProps {
  enabled: boolean;
  photo: File | null;
  previewUrl: string | null;
  compressing: boolean;
  disabled: boolean;
  onSelect: (file: File | undefined) => void;
  onRemove: () => void;
}

/** T7.6: загрузка фото с превью, удалением и блокировкой при can_attach_photo=false. */
export function PhotoAttachment({
  enabled,
  photo,
  previewUrl,
  compressing,
  disabled,
  onSelect,
  onRemove,
}: PhotoAttachmentProps) {
  if (!enabled) {
    return (
      <div className="flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs leading-5 text-slate-600">
        <span aria-hidden="true">🔒</span>
        <span>Прикрепление фото недоступно для этой таблички</span>
      </div>
    );
  }

  const inputDisabled = disabled || compressing;
  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    onSelect(file);
    // Позволяет повторно выбрать тот же файл после удаления или ошибки.
    event.target.value = '';
  };

  return (
    <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-3">
      <label
        className={`flex min-h-11 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 transition ${
          inputDisabled
            ? 'cursor-not-allowed opacity-60'
            : 'cursor-pointer hover:border-blue-400 hover:text-blue-700'
        }`}
      >
        <span aria-hidden="true">{compressing ? '⏳' : '📷'}</span>
        <span>
          {compressing ? 'Сжатие фото…' : photo ? 'Заменить фото' : 'Прикрепить фото с места'}
        </span>
        <input
          type="file"
          accept={ALLOWED_PHOTO_TYPES.join(',')}
          capture="environment"
          disabled={inputDisabled}
          onChange={handleChange}
          className="sr-only"
        />
      </label>

      <p className="mt-2 text-[11px] leading-4 text-slate-500">
        JPEG, PNG или WebP до 5 МБ. Фото уменьшится до 1280 px по большей стороне.
      </p>

      {previewUrl && photo && (
        <div className="mt-3 rounded-lg border border-slate-200 bg-white p-2">
          <img
            src={previewUrl}
            alt="Предпросмотр выбранного фото"
            className="max-h-48 w-full rounded-md object-contain bg-slate-100"
          />
          <div className="mt-2 flex items-center justify-between gap-2 text-xs text-slate-500">
            <span className="truncate">{photo.name}</span>
            <button
              type="button"
              onClick={onRemove}
              disabled={inputDisabled}
              className="shrink-0 rounded-md px-2 py-1 font-medium text-red-600 transition hover:bg-red-50 disabled:opacity-50"
            >
              Удалить фото
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
