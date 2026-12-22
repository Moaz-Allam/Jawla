"use client";

import { useLocale, useTranslations } from "next-intl";
import { useId, useMemo, useRef, useState } from "react";
import { PinIcon, SearchIcon, TicketIcon, PeopleIcon } from "@/components/ui/icons";
import { useRouter } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { type Suggestion, type SuggestIndex, suggest } from "@/lib/discovery/suggestions";
import { formatNumber } from "@/lib/trips/format";

// Owner 2026-12-21: search suggestions under every trip search box (header, home hero, listings).
// A combobox (WAI-ARIA 1.2 pattern): the input keeps its GET form, so Enter without a highlighted
// suggestion and the search button still open the listing, and pages work without JavaScript. The
// names come from the cached `/api/search/suggestions`, loaded once on first focus.

let indexRequest: Promise<SuggestIndex | null> | null = null;

function loadIndex(): Promise<SuggestIndex | null> {
  indexRequest ??= fetch("/api/search/suggestions")
    .then((response) => (response.ok ? (response.json() as Promise<SuggestIndex>) : null))
    .catch(() => null)
    .then((index) => {
      // A failed load is tried again on the next focus.
      if (index === null) indexRequest = null;
      return index;
    });
  return indexRequest;
}

const ICON = { destination: PinIcon, trip: TicketIcon, agency: PeopleIcon } as const;

export function SearchSuggest({
  id,
  defaultValue = "",
  maxLength,
  placeholder,
  className,
}: {
  id: string;
  defaultValue?: string;
  maxLength: number;
  placeholder: string;
  /** The input's own classes, as before suggestions. */
  className: string;
}) {
  const t = useTranslations("discovery.suggestions");
  const locale = useLocale() as AppLocale;
  const router = useRouter();
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [index, setIndex] = useState<SuggestIndex | null>(null);
  const [value, setValue] = useState(defaultValue);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);

  const items = useMemo(() => (index ? suggest(index, value, locale) : []), [index, value, locale]);
  const query = value.trim();
  // The last row searches every trip for the text, as the search button does.
  const rows = items.length > 0 ? items.length + 1 : 0;
  const expanded = open && rows > 0;
  const optionId = (row: number) => `${listId}-${row}`;

  function ensureIndex() {
    if (index) return;
    void loadIndex().then((loaded) => {
      if (loaded) setIndex(loaded);
    });
  }

  function go(suggestion: Suggestion) {
    setOpen(false);
    router.push(suggestion.href);
  }

  function submitAll() {
    setOpen(false);
    inputRef.current?.form?.requestSubmit();
  }

  function detail(suggestion: Suggestion) {
    if (suggestion.detail === null) return t(suggestion.kind);
    if ("count" in suggestion.detail) {
      return t("destinationTrips", {
        count: suggestion.detail.count,
        number: formatNumber(suggestion.detail.count, locale),
      });
    }
    return (
      <>
        {t(suggestion.kind)}
        <span aria-hidden="true"> · </span>
        <span lang={suggestion.detail.lang} dir="auto">
          {suggestion.detail.text}
        </span>
      </>
    );
  }

  return (
    <>
      <input
        ref={inputRef}
        id={id}
        type="search"
        name="q"
        value={value}
        maxLength={maxLength}
        placeholder={placeholder}
        autoComplete="off"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={listId}
        aria-activedescendant={expanded && active >= 0 ? optionId(active) : undefined}
        className={className}
        onFocus={() => {
          ensureIndex();
          setOpen(true);
        }}
        onBlur={() => setOpen(false)}
        onChange={(event) => {
          setValue(event.target.value);
          setActive(-1);
          setOpen(true);
          ensureIndex();
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            if (expanded) {
              event.preventDefault();
              setOpen(false);
              setActive(-1);
            }
            return;
          }
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            if (rows === 0) return;
            event.preventDefault();
            setOpen(true);
            const step = event.key === "ArrowDown" ? 1 : -1;
            // -1 (the typed text) then each row, wrapping round both ways.
            setActive((current) => ((current + 1 + step + rows + 1) % (rows + 1)) - 1);
            return;
          }
          if (event.key === "Enter" && expanded && active >= 0) {
            event.preventDefault();
            const chosen = items[active];
            if (chosen) go(chosen);
            else submitAll();
          }
        }}
      />
      <ul
        id={listId}
        role="listbox"
        aria-label={t("label")}
        hidden={!expanded}
        className="absolute inset-x-0 top-full z-30 mt-2 flex max-h-[60vh] flex-col overflow-y-auto rounded-card bg-surface p-2 text-start text-ink shadow-card"
      >
        {items.map((suggestion, row) => {
          const Icon = ICON[suggestion.kind];
          return (
            <li
              key={`${suggestion.kind}:${suggestion.href}`}
              id={optionId(row)}
              role="option"
              aria-selected={row === active}
              // Keep the focus in the input; the click navigates.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => go(suggestion)}
              onMouseMove={() => setActive(row)}
              className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-field px-3 py-2 ${row === active ? "bg-muted" : ""}`}
            >
              <Icon className="size-5 shrink-0 text-primary" />
              <span className="flex min-w-0 flex-col">
                <span
                  lang={suggestion.lang}
                  dir="auto"
                  className="truncate text-body font-semibold"
                >
                  {suggestion.label}
                </span>
                <span className="truncate text-small text-ink-muted">{detail(suggestion)}</span>
              </span>
            </li>
          );
        })}
        {items.length > 0 && (
          <li
            id={optionId(items.length)}
            role="option"
            aria-selected={active === items.length}
            onMouseDown={(event) => event.preventDefault()}
            onClick={submitAll}
            onMouseMove={() => setActive(items.length)}
            className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-field px-3 py-2 text-small font-semibold text-primary ${active === items.length ? "bg-muted" : ""}`}
          >
            <SearchIcon className="size-5 shrink-0" />
            <span className="truncate">{t("all", { query })}</span>
          </li>
        )}
      </ul>
    </>
  );
}
