"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { addressFor, anyFilter, type Filters } from "@/lib/address";
import { CATEGORIES, categoryById } from "@/lib/category";
import { Icon } from "./icons";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "./ui/input-group";
import { NativeSelect } from "./ui/native-select";
import { Spinner } from "./ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "./ui/toggle-group";

type Company = { id: string; name: string; accounts: { id: string; label: string }[] };
const Named = ({
  label,
  children,
  className = "",
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
}) => (
  <label className={`grid gap-1.5 text-meta font-medium ${className}`}>
    {label}
    {children}
  </label>
);

/** Narrows the register down. Every change shows at once, and there is no button to press. */
export function FilterBar({ filters: f, companies }: { filters: Filters; companies: Company[] }) {
  const router = useRouter(),
    [pending, start] = useTransition(),
    [typed, setTyped] = useState(f.q),
    [before, setBefore] = useState(f.q),
    [open, setOpen] = useState(false),
    wait = useRef<ReturnType<typeof setTimeout>>(undefined),
    go = (change: Partial<Filters>) =>
      start(() => router.replace(addressFor({ ...f, q: typed, ...change, page: 1 }), { scroll: false }));
  // Keeps the box in step when the words change from outside, such as with Back or Clear.
  if (f.q !== before) {
    setBefore(f.q);
    setTyped(f.q);
  }
  useEffect(() => () => clearTimeout(wait.current), []);
  const several = companies.length > 1 || companies.some((c) => c.accounts.length > 1),
    on = [f.company || f.account, f.category || f.type, f.from || f.to].filter(Boolean).length,
    clear = (className: string) =>
      anyFilter(f) && (
        <Button
          variant="ghost"
          className={className}
          onClick={() => {
            clearTimeout(wait.current);
            setTyped("");
            start(() => router.replace("/transactions", { scroll: false }));
          }}
        >
          <Icon name="close" size={16} />
          Clear
        </Button>
      );
  return (
    <div className="flex flex-wrap items-end gap-x-3 gap-y-4" role="search">
      <Named label="Reference, name, words or amount" className="min-w-52 flex-1 max-sm:w-full">
        <InputGroup>
          <InputGroupAddon>{pending ? <Spinner /> : <Icon name="search" size={17} />}</InputGroupAddon>
          <InputGroupInput
            type="search"
            value={typed}
            autoComplete="off"
            onChange={(e) => {
              const q = e.target.value;
              setTyped(q);
              clearTimeout(wait.current);
              wait.current = setTimeout(() => go({ q }), 300);
            }}
          />
        </InputGroup>
      </Named>
      {/* A phone has no room for all of them at once. */}
      <div className="flex w-full items-center justify-between sm:hidden">
        <Button variant="outline" aria-expanded={open} aria-controls="filters" onClick={() => setOpen(!open)}>
          <Icon name="sliders" size={17} />
          Filters{on > 0 && <span className="num font-normal text-muted-foreground">{on} on</span>}
        </Button>
        {clear("")}
      </div>
      <div id="filters" className={`contents ${open ? "" : "max-sm:hidden"}`}>
        {several && (
          <Named label="Company or account" className="max-sm:w-full">
            <NativeSelect
              className="w-full sm:w-56"
              value={f.account ? `account:${f.account}` : f.company ? `company:${f.company}` : ""}
              onChange={(e) => {
                const [what, id] = e.target.value.split(":");
                go({ company: what === "company" ? id : null, account: what === "account" ? id : null });
              }}
            >
              <option value="">All companies</option>
              {companies.map((c) => (
                <optgroup key={c.id} label={c.name}>
                  <option value={`company:${c.id}`}>{c.name}, all accounts</option>
                  {c.accounts.map((a) => (
                    <option key={a.id} value={`account:${a.id}`}>
                      {a.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </NativeSelect>
          </Named>
        )}
        <Named label="Category" className="max-sm:w-full">
          <NativeSelect
            className="w-full sm:w-48"
            value={f.category ?? ""}
            onChange={(e) => go({ category: e.target.value || null, type: null })}
          >
            <option value="">All categories</option>
            {(["debit", "credit"] as const).map((kind) => (
              <optgroup key={kind} label={kind === "debit" ? "Money out" : "Money in"}>
                {CATEGORIES.filter((c) => c.kind === kind).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </NativeSelect>
        </Named>
        <div className="grid gap-1.5 text-meta font-medium max-sm:w-full">
          <span id="which-way">Which way</span>
          <ToggleGroup
            type="single"
            variant="outline"
            spacing={0}
            aria-labelledby="which-way"
            value={f.type ?? categoryById(f.category)?.kind ?? "all"}
            onValueChange={(x) => {
              const type = x === "credit" || x === "debit" ? x : null;
              // A category is for one direction only, so it goes when the other one, or both, are asked for.
              go({ type, category: type && categoryById(f.category)?.kind === type ? f.category : null });
            }}
            className="max-sm:w-full"
          >
            <ToggleGroupItem value="all" className="h-10 px-3.5! max-sm:flex-1">
              All
            </ToggleGroupItem>
            <ToggleGroupItem value="credit" className="h-10 px-3! max-sm:flex-1">
              <Icon name="in" size={16} className="text-water" />
              In
            </ToggleGroupItem>
            <ToggleGroupItem value="debit" className="h-10 px-3! max-sm:flex-1">
              <Icon name="out" size={16} className="text-buoy" />
              Out
            </ToggleGroupItem>
          </ToggleGroup>
        </div>
        <Named label="From" className="max-sm:flex-1">
          <Input
            type="date"
            key={`from-${f.from}`}
            defaultValue={f.from ?? ""}
            onChange={(e) => go({ from: e.target.value || null })}
          />
        </Named>
        <Named label="To" className="max-sm:flex-1">
          <Input
            type="date"
            key={`to-${f.to}`}
            defaultValue={f.to ?? ""}
            onChange={(e) => go({ to: e.target.value || null })}
          />
        </Named>
      </div>
      {clear("max-sm:hidden")}
    </div>
  );
}
