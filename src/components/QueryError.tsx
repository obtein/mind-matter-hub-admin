import { AlertTriangle, RefreshCw } from 'lucide-react';

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (error && typeof error === 'object' && 'message' in error && typeof error.message === 'string') {
    return error.message;
  }
  return 'Bilinmeyen hata';
}

export default function QueryError({
  title,
  error,
  onRetry,
}: {
  title: string;
  error: unknown;
  onRetry: () => void;
}) {
  return (
    <div className="p-4 bg-red-950/40 border border-red-800 rounded-lg text-sm">
      <p className="flex items-center gap-2 text-red-300 font-medium">
        <AlertTriangle size={16} />
        {title}
      </p>
      <p className="mt-1 text-red-400 break-words">{errorMessage(error)}</p>
      <button
        onClick={onRetry}
        className="mt-3 flex items-center gap-2 px-3 py-1.5 text-sm bg-slate-700 hover:bg-slate-600 text-white rounded transition-colors"
      >
        <RefreshCw size={14} />
        Tekrar dene
      </button>
    </div>
  );
}
