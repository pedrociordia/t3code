// Mock `codex app-server` for Codex CLI sign-in tests. It ignores its arguments, appends each
// request to $T3_CODEX_LOGIN_LOG, writes its PID to $T3_CODEX_LOGIN_LOG.pid, and follows
// $T3_CODEX_LOGIN_SCENARIO: "complete" (default), "hang", "deviceCodeDisabled", "rejectApiKey".
import * as NodeFS from "node:fs";
import * as NodeReadline from "node:readline";

const log = process.env.T3_CODEX_LOGIN_LOG;
const scenario = process.env.T3_CODEX_LOGIN_SCENARIO ?? "complete";
NodeFS.writeFileSync(`${log}.pid`, String(process.pid));

let signedIn = false;
const write = (message) => process.stdout.write(`${JSON.stringify(message)}\n`);
const complete = (loginId) => {
  // A completion for another login comes first; the client must ignore it.
  write({
    method: "account/login/completed",
    params: { loginId: "other-login", success: false, error: "x" },
  });
  if (process.env.T3_TEST_FRESH_LOGIN === "yes") {
    const home = process.env.CODEX_HOME;
    if (
      !home ||
      !home.includes("codex-signin-") ||
      !process.argv.includes('cli_auth_credentials_store="file"') ||
      process.env.OPENAI_API_KEY ||
      process.env.CODEX_API_KEY
    )
      throw new Error("unsafe sign-in");
    NodeFS.writeFileSync(home + "/auth.json", "inert-test-marker", { flag: "wx", mode: 0o600 });
    NodeFS.writeFileSync(home + "/history.sqlite", "private probe");
  }
  signedIn = true;
  write({ method: "account/login/completed", params: { loginId, success: true, error: null } });
};

NodeReadline.createInterface({ input: process.stdin }).on("line", (line) => {
  const { id, method, params } = JSON.parse(line);
  if (method === undefined) return;
  NodeFS.appendFileSync(log, `${JSON.stringify({ method, params })}\n`);
  if (id === undefined) return;
  switch (method) {
    case "initialize":
      return write({
        id,
        result: {
          userAgent: "mock-codex/0.174.0",
          codexHome: "/tmp",
          platformFamily: "unix",
          platformOs: "linux",
        },
      });
    case "account/read":
      return write({
        id,
        result: {
          account: signedIn ? { type: "chatgpt", email: "a@example.com", planType: "pro" } : null,
          requiresOpenaiAuth: true,
        },
      });
    case "account/login/start":
      if (params.type === "chatgpt") {
        write({
          id,
          result: {
            type: "chatgpt",
            loginId: "login-browser",
            authUrl:
              "https://auth.openai.com/oauth/authorize?state=s" +
              (params.codexStreamlinedLogin === false
                ? "ynthetic_example_state&client_id=app_EMoamEEZ73f0CkXaXp7hrann&response_type=code&code_challenge=xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx&code_challenge_method=S256&redirect_uri=http%3A%2F%2Flocalhost%3A1455%2Fauth%2Fcallback"
                : ""),
          },
        });
        if (scenario === "complete") complete("login-browser");
        return;
      }
      if (params.type === "chatgptDeviceCode") {
        if (scenario === "deviceCodeDisabled")
          return write({
            id,
            error: {
              code: -32603,
              message:
                "failed to request device code: device code login is not enabled for this Codex server. Use the browser login or verify the server URL.",
            },
          });
        write({
          id,
          result: {
            type: "chatgptDeviceCode",
            loginId: "login-device",
            verificationUrl: "https://auth.openai.com/codex/device",
            userCode: "ABCD-1234",
          },
        });
        if (scenario === "complete") complete("login-device");
        return;
      }
      if (params.type === "apiKey") {
        if (scenario === "rejectApiKey")
          return write({ id, error: { code: -32603, message: `bad key ${params.apiKey}` } });
        if (process.env.T3_TEST_FRESH_LOGIN === "yes") {
          const home = process.env.CODEX_HOME;
          if (
            !home ||
            !home.includes("codex-signin-") ||
            !process.argv.includes('cli_auth_credentials_store="file"') ||
            process.env.OPENAI_API_KEY ||
            process.env.CODEX_API_KEY
          )
            throw new Error("unsafe sign-in");
          NodeFS.writeFileSync(home + "/auth.json", "inert-test-marker", {
            flag: "wx",
            mode: 0o600,
          });
          NodeFS.writeFileSync(home + "/history.sqlite", "private probe");
        }
        signedIn = true;
        return write({ id, result: { type: "apiKey" } });
      }
      return write({ id, error: { code: -32602, message: "unsupported login type" } });
    case "account/login/cancel":
      return write({ id, result: { status: "canceled" } });
    case "account/logout":
      signedIn = false;
      return write({ id, result: {} });
    default:
      return write({ id, error: { code: -32601, message: `Method not found: ${method}` } });
  }
});
