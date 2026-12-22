import { useEffect, useEffectEvent, type RefObject } from "react";
import { lineKey, unitKeys, type CartLine } from "../posCart";
import { bi } from "../preferences";
import type { SaleUnit } from "../types";

interface ShortcutOptions {
  showReturns: boolean;
  blocked: boolean;
  newLine: boolean;
  searching: boolean;
  selection: string | null;
  cart: CartLine[];
  scannerInput: RefObject<HTMLInputElement | null>;
  newLineInput: RefObject<HTMLInputElement | null>;
  setNewLine: (value: boolean) => void;
  setAlert: (value: string) => void;
  setSearch: (value: string) => void;
  setMessage: (value: string) => void;
  setSelection: (value: string | null) => void;
  problem: (message: string) => void;
  focusScanner: () => void;
  switchUnit: (line: CartLine, kind: SaleUnit) => void;
  changeQuantity: (line: CartLine, next: number) => void;
}

export function useSaleShortcuts({
  showReturns, blocked, newLine, searching, selection, cart, scannerInput, newLineInput,
  setNewLine, setAlert, setSearch, setMessage, setSelection, problem, focusScanner, switchUnit, changeQuantity,
}: ShortcutOptions) {
  const handleShortcut = useEffectEvent((event: KeyboardEvent) => {
    if (
      showReturns ||
      event.defaultPrevented ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      event.isComposing
    )
      return;
    const key = event.key;
    const unit = unitKeys[key];
    if (!unit && !["F1", "F12", "Escape", "ArrowUp", "ArrowDown", "+", "-", "Delete"].includes(key)) return;
    if (event.shiftKey && key !== "+") return;
    if (unit || key === "F1" || key === "F12") event.preventDefault();
    if (
      blocked ||
      document.querySelector("dialog[open],.modal-backdrop") ||
      event.repeat
    )
      return;
    if (key === "F1" || key === "F12") {
      const inline = key === "F12";
      setNewLine(inline);
      setAlert("");
      if (inline) {
        if (!newLine) setSearch("");
        setSelection(null);
        setMessage("");
      }
      requestAnimationFrame(() => {
        const field = inline ? newLineInput.current : scannerInput.current;
        field?.focus();
        field?.select();
      });
      return;
    }
    const index = cart.findIndex((line) => lineKey(line) === selection);
    const selected = cart[index];
    if (unit) {
      if (selected) switchUnit(selected, unit);
      else problem(bi("Select a product first.", "اختار صنف من الفاتورة الأول."));
      return;
    }
    const target = event.target;
    const scanner = target === scannerInput.current || target === newLineInput.current;
    if (
      !scanner &&
      target instanceof HTMLElement &&
      target.closest("input,textarea,select,[contenteditable=true]")
    )
      return;
    if (key === "Escape") {
      setNewLine(false);
      setSearch("");
      setSelection(null);
      setAlert("");
      focusScanner();
      return;
    }
    if (!cart.length || searching || newLine) return;
    if (key === "ArrowUp" || key === "ArrowDown") {
      event.preventDefault();
      const next =
        key === "ArrowUp"
          ? index < 0
            ? cart.length - 1
            : Math.max(0, index - 1)
          : Math.min(cart.length - 1, index + 1);
      setSelection(lineKey(cart[next]));
      setAlert("");
    } else if (selected && ["+", "-", "Delete"].includes(key)) {
      event.preventDefault();
      changeQuantity(
        selected,
        key === "Delete" ? 0 : Math.max(1, selected.quantity + (key === "+" ? 1 : -1)),
      );
    }
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => handleShortcut(event);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);
}
