"use client";
import Link from "./link";
import { usePathname } from "next/navigation";
import { startTransition, useState } from "react";
import { nairaShort, type Kobo } from "@/lib/money";
import { newWorkspace, openWorkspace, signOut } from "@/server/actions";
import type { Workspace } from "@/server/workspaces";
import { Brand } from "./brand";
import { ActionForm, TextField } from "./form";
import { Gauge } from "./gauge";
import { Icon } from "./icons";
import { Count, Loading, useCurrent, type Place } from "./nav";
import { usePalette } from "./palette";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import { Kbd } from "./ui/kbd";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "./ui/sidebar";

export type SideCompany = { id: string; name: string; total: Kobo; floor: Kobo };
type Props = {
  places: Place[];
  companies: SideCompany[];
  /** How many there are in all, when only some are shown. */ all: number;
  portfolios: Workspace[];
  open: { id: string; name: string };
  person: { name: string; email: string; role: string };
  /** Leads can make a portfolio of their own. */ lead: boolean;
};
const small = "block truncate text-xs text-deep-text";
const folds = "group-data-[collapsible=icon]:hidden";

/** The menu: which portfolio is open, every page, and each company with its level of cash. */
export function AppSidebar({ places, companies, all, portfolios, open, person, lead }: Props) {
  const now = useCurrent(places),
    path = usePathname(),
    find = usePalette(),
    { state, isMobile, setOpenMobile, toggleSidebar } = useSidebar(),
    // The portfolio that was open when somebody asked for another. Once that one opens, the window closes by itself.
    [making, setMaking] = useState<string | null>(null),
    folded = state === "collapsed" && !isMobile,
    close = () => setOpenMobile(false),
    menuAt = isMobile ? "bottom" : "right";
  return (
    <>
      <Sidebar collapsible="icon">
        <nav aria-label="Main" className="flex h-full min-h-0 w-full flex-col">
          <SidebarHeader className="gap-2.5 pt-3">
            <div className={`flex items-center justify-between ${folded ? "flex-col gap-1.5" : "pl-1.5"}`}>
              <Link href="/" aria-label="Waterline, dashboard" onClick={close} className="py-1 text-white">
                <Brand short={folded} />
              </Link>
              <button
                type="button"
                onClick={toggleSidebar}
                aria-label={isMobile ? "Close the menu" : folded ? "Unfold the menu" : "Fold the menu"}
                title={isMobile ? undefined : `${folded ? "Unfold" : "Fold"} the menu (Ctrl B)`}
                className="grid size-9 place-items-center rounded-lg text-deep-text hover:bg-sidebar-accent hover:text-white"
              >
                <Icon name={isMobile ? "close" : "fold"} size={19} />
              </button>
            </div>
            <SidebarMenu>
              <SidebarMenuItem>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <SidebarMenuButton
                      size="lg"
                      tooltip={`Portfolio: ${open.name}`}
                      className="border border-white/12 bg-white/6"
                      aria-label={folded ? `Portfolio ${open.name}` : undefined}
                    >
                      <Icon name="portfolio" />
                      <span className={`min-w-0 flex-1 leading-tight ${folds}`}>
                        <span className={small}>Portfolio</span>
                        <span className="block truncate font-semibold text-white">{open.name}</span>
                      </span>
                      <Icon name="switch" size={16} className={folds} />
                    </SidebarMenuButton>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent side={menuAt} align="start" className="w-70 p-1.5">
                    <DropdownMenuLabel className="px-2.5 py-1.5">Your portfolios</DropdownMenuLabel>
                    {portfolios.map((p) => (
                      <DropdownMenuItem
                        key={p.id}
                        className="min-h-10 gap-2.5 px-2.5"
                        onSelect={() => {
                          close();
                          if (p.id !== open.id) startTransition(async () => void (await openWorkspace(p.id)));
                        }}
                      >
                        <Icon name="portfolio" />
                        <span className="min-w-0 flex-1 truncate">{p.name}</span>
                        {p.id === open.id && (
                          <>
                            <Icon name="check" size={16} />
                            <span className="sr-only">(open now)</span>
                          </>
                        )}
                      </DropdownMenuItem>
                    ))}
                    {lead && (
                      <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem className="min-h-10 gap-2.5 px-2.5" onSelect={() => setMaking(open.id)}>
                          <Icon name="plus" />
                          New portfolio
                        </DropdownMenuItem>
                      </>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              </SidebarMenuItem>
              <SidebarMenuItem className="mt-1.5">
                <SidebarMenuButton
                  tooltip="Find or ask"
                  aria-keyshortcuts="/ Control+K"
                  onClick={() => {
                    close();
                    find();
                  }}
                >
                  <Icon name="search" />
                  <span className={`flex-1 ${folds}`}>Find or ask</span>
                  <Kbd className={`bg-white/12 text-deep-text max-lg:hidden ${folds}`}>/</Kbd>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarHeader>
          <SidebarContent className="border-t border-white/10">
            <div>
              <SidebarGroup>
                <SidebarMenu className="gap-0.5">
                  {places.map((p) => (
                    <SidebarMenuItem key={p.href}>
                      <SidebarMenuButton
                        asChild
                        isActive={now === p.href}
                        tooltip={p.count ? `${p.label} (${p.count} ${p.of})` : p.label}
                      >
                        <Link href={p.href} onClick={close} aria-current={now === p.href ? "page" : undefined}>
                          <Icon name={p.icon} />
                          <span className={`flex-1 truncate ${folds}`}>{p.label}</span>
                          <Count p={p} className={folds} />
                          {folded && !!p.count && (
                            <i
                              aria-hidden
                              className={`absolute top-1.5 right-1.5 size-2.5 rounded-full border-2 border-sidebar ${p.hot ? "bg-risk-night" : "bg-foam"}`}
                            />
                          )}
                          <Loading className="absolute inset-y-2 left-0 w-1 rounded-full" />
                        </Link>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              </SidebarGroup>
              {(companies.length > 0 || lead) && (
                <SidebarGroup className="border-t border-white/10">
                  <SidebarGroupLabel className="justify-between">
                    Company profiles
                    {lead && !folded && (
                      <Link
                        href="/companies/new"
                        onClick={close}
                        aria-label="Add a company"
                        aria-current={path === "/companies/new" ? "page" : undefined}
                        className="-mr-1 flex min-h-8 items-center gap-1 rounded-md px-2 text-meta font-semibold text-white hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring aria-[current]:bg-sidebar-accent pointer-coarse:min-h-11"
                      >
                        <Icon name="plus" size={15} />
                        Add
                      </Link>
                    )}
                  </SidebarGroupLabel>
                  <SidebarGroupContent>
                    <SidebarMenu className="gap-0.5">
                      {companies.map((c) => {
                        const here = path === `/companies/${c.id}`,
                          low = c.total < c.floor;
                        return (
                          <SidebarMenuItem key={c.id}>
                            <SidebarMenuButton
                              asChild
                              size="lg"
                              isActive={here}
                              tooltip={`${c.name}, ${nairaShort(c.total)}`}
                            >
                              <Link
                                href={`/companies/${c.id}`}
                                onClick={close}
                                aria-current={here ? "page" : undefined}
                              >
                                <Gauge total={c.total} floor={c.floor} size={28} night />
                                <span className={`min-w-0 flex-1 leading-tight ${folds}`}>
                                  <span className="block truncate font-medium text-white">{c.name}</span>
                                  <span className={`num ${small} ${low ? "text-risk-night" : ""}`}>
                                    {nairaShort(c.total)}
                                    {low ? ", below its minimum" : " estimated"}
                                  </span>
                                </span>
                              </Link>
                            </SidebarMenuButton>
                          </SidebarMenuItem>
                        );
                      })}
                      {lead && folded && (
                        <SidebarMenuItem>
                          <SidebarMenuButton asChild isActive={path === "/companies/new"} tooltip="Add a company">
                            <Link href="/companies/new" aria-label="Add a company">
                              <Icon name="plus" />
                            </Link>
                          </SidebarMenuButton>
                        </SidebarMenuItem>
                      )}
                      {all > companies.length && (
                        <SidebarMenuItem className={folds}>
                          <SidebarMenuButton asChild>
                            <Link href="/companies" onClick={close}>
                              All {all} companies
                            </Link>
                          </SidebarMenuButton>
                        </SidebarMenuItem>
                      )}
                    </SidebarMenu>
                  </SidebarGroupContent>
                </SidebarGroup>
              )}
            </div>
          </SidebarContent>
          <SidebarFooter className="border-t border-white/10">
            <SidebarMenu>
              <SidebarMenuItem>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <SidebarMenuButton
                      size="lg"
                      aria-label={folded ? `Your account, ${person.name}` : undefined}
                      tooltip={person.name}
                    >
                      <Icon name="person" />
                      <span className={`min-w-0 flex-1 leading-tight ${folds}`}>
                        <span className="sr-only">Your account, </span>
                        <span className="block truncate font-medium text-white">{person.name}</span>
                        <span className={small}>{person.role}</span>
                      </span>
                      <Icon name="switch" size={16} className={folds} />
                    </SidebarMenuButton>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent side={isMobile ? "top" : "right"} align="end" className="w-64 p-1.5">
                    <DropdownMenuLabel className="px-2.5 py-2">
                      <div className="text-sm font-semibold text-foreground">{person.name}</div>
                      <div className="font-normal [overflow-wrap:anywhere]">{person.email}</div>
                      <div className="font-normal">{person.role}</div>
                    </DropdownMenuLabel>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem asChild className="min-h-10 px-2.5">
                      <Link href="/settings" onClick={close}>
                        <Icon name="sliders" />
                        Settings
                      </Link>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild className="min-h-10 px-2.5">
                      <Link href="/password" onClick={close}>
                        <Icon name="shield" />
                        Change password
                      </Link>
                    </DropdownMenuItem>
                    <DropdownMenuItem className="min-h-10 px-2.5" onSelect={() => startTransition(() => signOut())}>
                      <Icon name="leave" />
                      Sign out
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarFooter>
        </nav>
      </Sidebar>
      <Dialog open={making === open.id} onOpenChange={(on) => setMaking(on ? open.id : null)}>
        <DialogContent className="max-w-md gap-5 p-6">
          <DialogHeader>
            <DialogTitle className="text-xl">New portfolio</DialogTitle>
            <DialogDescription>
              It starts empty, with its own companies, banks and thresholds. {open.name} is not touched.
            </DialogDescription>
          </DialogHeader>
          <ActionForm action={newWorkspace} submit="Create it" icon="plus" onDone={close}>
            <TextField label="Name of the portfolio" name="name" maxLength={60} autoComplete="off" />
          </ActionForm>
        </DialogContent>
      </Dialog>
    </>
  );
}
