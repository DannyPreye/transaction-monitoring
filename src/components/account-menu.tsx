"use client";
import Link from "next/link";
import { startTransition } from "react";
import { signOut } from "@/server/actions";
import { Icon } from "./icons";
import { Button } from "./ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";

export function AccountMenu({ name, email, place }: { name: string; email: string; place: string }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={`Your account, ${name}`}
          className="text-white hover:bg-white/10 hover:text-white aria-expanded:bg-white/10 aria-expanded:text-white"
        >
          <Icon name="person" size={20} />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64 p-1.5">
        <DropdownMenuLabel className="px-2.5 py-2">
          <div className="text-sm font-semibold text-foreground">{name}</div>
          <div className="font-normal [overflow-wrap:anywhere]">{email}</div>
          <div className="font-normal">{place}</div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild className="px-2.5 py-2.5">
          <Link href="/settings">
            <Icon name="sliders" />
            Settings
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem className="px-2.5 py-2.5" onSelect={() => startTransition(() => signOut())}>
          <Icon name="leave" />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
