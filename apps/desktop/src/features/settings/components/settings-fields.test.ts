// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/features/i18n";
import { NumberStepper } from "./settings-fields";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLDivElement;
const onChange = vi.fn();

function render(value: number, step = 1) {
  act(() =>
    root.render(
      createElement(
        I18nProvider,
        null,
        createElement(NumberStepper, {
          value,
          onChange,
          min: 8,
          max: 32,
          step,
          ariaLabel: "Font size",
        }),
      ),
    ),
  );
  return host.querySelector("input") as HTMLInputElement;
}

function type(input: HTMLInputElement, text: string) {
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  act(() => {
    setValue?.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

beforeEach(() => {
  onChange.mockReset();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("number stepper", () => {
  it("lets a value pass through the range bounds while typing and saves it on blur", () => {
    const input = render(14);
    type(input, "1");
    expect(input.value).toBe("1");
    type(input, "16");
    expect(onChange).not.toHaveBeenCalled();
    act(() => input.blur());
    act(() => input.dispatchEvent(new FocusEvent("focusout", { bubbles: true })));
    expect(onChange).toHaveBeenCalledWith(16);
  });

  it("clamps on Enter and discards an edit on Escape", () => {
    const input = render(14);
    type(input, "99");
    act(() => input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    expect(onChange).toHaveBeenLastCalledWith(32);
    onChange.mockReset();
    type(input, "20");
    const escapeKey = new KeyboardEvent("keydown", {
      key: "Escape",
      bubbles: true,
      cancelable: true,
    });
    act(() => input.dispatchEvent(escapeKey));
    expect(escapeKey.defaultPrevented).toBe(true);
    expect(input.value).toBe("14");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("disables the buttons at the bounds and snaps decimal steps", () => {
    render(8);
    const [decrease, increase] = host.querySelectorAll("button");
    expect(decrease?.disabled).toBe(true);
    expect(increase?.disabled).toBe(false);
    const input = render(1.6, 0.1);
    act(() => input.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true })));
    expect(onChange).toHaveBeenLastCalledWith(8);
    type(input, "12.34");
    act(() => input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    expect(onChange).toHaveBeenLastCalledWith(12.3);
  });
});
