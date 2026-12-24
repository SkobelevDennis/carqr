interface QuickMessagesProps {
  messages: string[];
  selectedText: string;
  disabled?: boolean;
  onSelect: (text: string) => void;
}

/** T7.5: быстрые шаблоны из GET /api/qr/:slug с подсветкой выбранного. */
export function QuickMessages({
  messages,
  selectedText,
  disabled = false,
  onSelect,
}: QuickMessagesProps) {
  if (messages.length === 0) return null;

  return (
    <div>
      <div className="mb-2 text-xs font-medium text-slate-600">Быстрые сообщения</div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Быстрые шаблоны сообщений">
        {messages.map((preset) => {
          const selected = selectedText === preset;
          return (
            <button
              key={preset}
              type="button"
              aria-pressed={selected}
              disabled={disabled}
              onClick={() => onSelect(preset)}
              className={`rounded-full border px-3 py-2 text-left text-xs font-medium transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 ${
                selected
                  ? 'border-blue-600 bg-blue-600 text-white shadow-sm'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-blue-300 hover:bg-blue-50'
              }`}
            >
              {preset}
            </button>
          );
        })}
      </div>
    </div>
  );
}
