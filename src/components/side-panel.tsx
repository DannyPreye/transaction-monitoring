"use client";
import { createContext, useContext, useState } from "react";
import { Icon, type IconName } from "./icons";
import { Button } from "./ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "./ui/sheet";

const Close = createContext<(() => void) | null>(null);
/** Lets a form inside a side panel close it once it has saved. */
export const useClosePanel = () => useContext(Close);

/** A button that opens a side panel: from the right on a computer, from the bottom on a phone. */
export function SidePanel({
  label,
  icon,
  title,
  intro,
  children,
  ...button
}: {
  label: React.ReactNode;
  icon?: IconName;
  title: string;
  intro?: React.ReactNode;
} & Omit<React.ComponentProps<typeof Button>, "title">) {
  const [open, setOpen] = useState(false);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button {...button}>
          {icon && <Icon name={icon} />}
          {label}
        </Button>
      </SheetTrigger>
      <SheetContent
        {...(intro ? {} : { "aria-describedby": undefined })}
        className="gap-0 overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-md max-sm:data-[side=right]:inset-x-0 max-sm:data-[side=right]:top-auto max-sm:data-[side=right]:bottom-0 max-sm:data-[side=right]:h-auto max-sm:data-[side=right]:max-h-[92dvh] max-sm:data-[side=right]:rounded-t-xl max-sm:data-[side=right]:border-l-0"
      >
        <SheetHeader className="px-6 pt-6 pb-4 pr-14">
          <SheetTitle className="text-xl tracking-[-0.018em]">{title}</SheetTitle>
          {intro && <SheetDescription>{intro}</SheetDescription>}
        </SheetHeader>
        <div className="px-6 pb-8">
          <Close value={() => setOpen(false)}>{children}</Close>
        </div>
      </SheetContent>
    </Sheet>
  );
}
