import { describe, it, expect } from "vite-plus/test";
import { accountChooser } from "@t3tools/shared/codexAuthHandoff";
import { guestArguments } from "./CodexGuest.ts";

const page = new URL("https://auth.openai.com/oauth/authorize");
page.search = new URLSearchParams({
  client_id: "app_EMoamEEZ73f0CkXaXp7hrann",
  code_challenge: "x".repeat(43),
  code_challenge_method: "S256",
  response_type: "code",
  state: "state_example_123456",
  redirect_uri: "http://localhost:1455/auth/callback",
}).toString();

describe("Chrome guest account choice", () => {
  it("preserves the official callback and PKCE without silently selecting an account", () => {
    const selected = new URL(accountChooser(page.href)!);
    expect(selected.searchParams.get("prompt")).toBe("select_account");
    selected.searchParams.delete("prompt");
    expect(selected.href).toBe(page.href);
  });
  it("refuses other clients, forwarded callbacks, duplicate keys and preselected identities", () => {
    for (const bad of [
      page.href.replace("auth.openai.com", "example.org"),
      page.href.replace("localhost", "example.org"),
      page.href.replace("app_EMo", "other"),
      page.href + "&state=other",
      page.href + "&login_hint=x",
      page.href + "#private",
      page.href.replace("S256", "plain"),
    ])
      expect(accountChooser(bad)).toBeUndefined();
  });
  it("launches a new Chrome guest with an independent directory and only a local address", () => {
    const args = guestArguments("/example/guest", "http://127.0.0.1:56000/fake");
    for (const flag of [
      "-n",
      "-W",
      "com.google.Chrome",
      "--guest",
      "--user-data-dir=/example/guest",
      "--disable-sync",
    ])
      expect(args).toContain(flag);
    expect(args.join(" ")).not.toContain("openai");
  });
});
