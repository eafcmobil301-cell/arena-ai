export function BrandLogo({
  dark = false,
  compact = false,
  brandName = 'ابرین',
}: {
  dark?: boolean;
  compact?: boolean;
  brandName?: string;
}) {
  return (
    <span className="inline-flex items-center gap-2.5 select-none">
      <img
        src="/logo-abrin.svg"
        alt={`لوگوی ${brandName}`}
        className={compact ? 'h-9 w-9 shrink-0' : 'h-10 w-10 shrink-0'}
        width={40}
        height={40}
      />
      {!compact && (
        <span className="flex flex-col leading-none">
          <span className={`text-[18px] font-black tracking-tight ${dark ? 'text-white' : 'text-slate-900'}`}>
            {brandName}
          </span>
          <span className={`text-[10px] font-semibold tracking-[0.18em] uppercase mt-1 ltr ${dark ? 'text-emerald-400/90' : 'text-emerald-700'}`}>
            ABRIN CLOUD
          </span>
        </span>
      )}
    </span>
  );
}
