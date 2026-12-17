// oxlint-disable effecttsgo/node-builtin-import -- LaunchServices and the one-use loopback redirect are native desktop boundaries.
import { accountChooser } from "@t3tools/shared/codexAuthHandoff";
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodeHttp from "node:http";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeTimers from "node:timers";

export function guestArguments(directory: string, localPage: string) {
  return [
    "-W",
    "-n",
    "-b",
    "com.google.Chrome",
    "--args",
    "--guest",
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-sync",
    "--disable-background-networking",
    "--user-data-dir=" + directory,
    localPage,
  ];
}

// Send only an opaque local address to LaunchServices. The CLI keeps its own
// callback and PKCE verifier. This listener never handles an authorization code.
export async function openGuestAccount(raw: string) {
  const target = accountChooser(raw);
  if (!target) return false;
  const dir = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "polardex-guest-"));
  const ticket = "/" + NodeCrypto.randomUUID();
  let launched = false;
  try {
    return await new Promise<boolean>((resolve) => {
      let host = "";
      let finished = false;
      const finish = (ok: boolean) => {
        if (finished) return;
        finished = true;
        NodeTimers.clearTimeout(timeout);
        server.close();
        resolve(ok);
      };
      const server = NodeHttp.createServer((request, response) => {
        if (
          finished ||
          request.method !== "GET" ||
          !host ||
          request.headers.host !== host ||
          request.url !== ticket
        ) {
          response.writeHead(404).end();
          return;
        }
        response
          .writeHead(303, {
            "cache-control": "no-store",
            "referrer-policy": "no-referrer",
            connection: "close",
            location: target,
          })
          .end();
        finish(true);
      });
      // oxlint-disable-next-line effecttsgo/global-timers -- Bound the native loopback listener even if the initiating renderer is gone.
      const timeout = NodeTimers.setTimeout(() => finish(false), 30000);
      server.on("error", () => finish(false));
      server.listen(0, "127.0.0.1", () => {
        const address = server.address();
        if (finished || !address || typeof address === "string") {
          finish(false);
          return;
        }
        host = "127.0.0.1:" + address.port;
        const child = NodeChildProcess.spawn(
          "/usr/bin/open",
          guestArguments(dir, "http://" + host + ticket),
          { stdio: "ignore", shell: false },
        );
        launched = true;
        child.once("error", () => finish(false));
        child.once("close", () => {
          finish(false);
          void NodeFSP.rm(dir, { recursive: true, force: true }).catch(() => undefined);
        });
        child.unref();
      });
    });
  } finally {
    if (!launched) await NodeFSP.rm(dir, { recursive: true, force: true });
  }
}
