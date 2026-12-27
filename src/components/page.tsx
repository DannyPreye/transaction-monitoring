/** The width and margins every page shares. */
export const Page = ({ children, className = "" }: { children: React.ReactNode; className?: string }) => (
  <div className={`mx-auto max-w-[1360px] px-4 pt-6 sm:px-6 lg:pt-8 ${className}`}>{children}</div>
);
/** The dark band at the top of a page, which carries on from the menu above it. */
export const Deep = ({ children }: { children: React.ReactNode }) => (
  <div className="on-deep border-t border-white/10 bg-deep text-white">
    <div className="mx-auto max-w-[1360px] px-4 pt-6 pb-6 sm:px-6 lg:pt-8">{children}</div>
  </div>
);
