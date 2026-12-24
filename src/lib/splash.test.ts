import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dismissSplash } from "./splash";

describe("dismissSplash", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = '<div id="app-splash"></div>';
  });

  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = "";
  });

  it("oculta y elimina el splash cuando termina la transición", () => {
    dismissSplash();
    expect(
      document.getElementById("app-splash")?.classList.contains("is-hidden"),
    ).toBe(false);
    vi.runAllTimers();
    expect(document.getElementById("app-splash")).toBeNull();
  });

  it("no hace nada si el splash ya no existe", () => {
    document.body.innerHTML = "";
    dismissSplash();
    vi.runAllTimers();
    expect(document.getElementById("app-splash")).toBeNull();
  });
});
