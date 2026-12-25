import { X, ExternalLink } from 'lucide-react';

export function ImageLightbox({
  url,
  title,
  mime,
  onClose,
}: {
  url: string | null;
  title?: string;
  mime?: string;
  onClose: () => void;
}) {
  if (!url) return null;
  const isPdf = mime === 'application/pdf';
  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4" onClick={onClose}>
      <div className="relative bg-white rounded-3xl max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200">
          <span className="text-sm font-extrabold text-slate-900 truncate">{title || 'پیش‌نمایش فایل'}</span>
          <div className="flex items-center gap-2">
            <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50">
              <ExternalLink className="h-3.5 w-3.5" /> تب جدید
            </a>
            <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"><X className="h-5 w-5" /></button>
          </div>
        </div>
        <div className="flex-1 bg-slate-900/5 p-4 flex items-center justify-center overflow-auto">
          {isPdf ? (
            <iframe src={url} title={title} className="w-full h-[70vh] rounded-xl border border-slate-200 bg-white" />
          ) : (
            <img src={url} alt={title || ''} className="max-h-[75vh] max-w-full rounded-xl object-contain shadow-md bg-white" />
          )}
        </div>
      </div>
    </div>
  );
}
