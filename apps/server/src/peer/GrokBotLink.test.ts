import { NodeHttpServer } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import type { GrokBotLinkState } from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { Tool, Toolkit } from "effect/ai";
import { HttpClient, type HttpClientRequest, HttpClientResponse } from "effect/http";
import * as TestClock from "effect/testing/TestClock";

import * as EnvironmentAuth from "../auth/EnvironmentAuth.ts";
import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import * as McpHttpServer from "../mcp/McpHttpServer.ts";
import * as McpToolAccess from "../mcp/McpToolAccess.ts";
import * as GrokBotLink from "./GrokBotLink.ts";
import { descriptorOf, layerLinkingEnvironment, servePeer } from "./PeerLinks.testkit.ts";

const laptop = descriptorOf("environment-laptop", "Laptop");
const CREDENTIAL = "a".repeat(64);
const APPROVAL_URL = "https://portal.polargate.ai/polardex/enlazar?c=CODE";

const toolkit = Toolkit.make(
  Tool.make("greet", {
    description: "Greets.",
    success: Schema.Struct({ greeting: Schema.String }),
  }),
);
const tools = McpHttpServer.toolkitRegistration(
  toolkit,
  McpToolAccess.toLayer(toolkit, {
    greet: McpToolAccess.reads(() => Effect.succeed({ greeting: "hello" })),
  }),
);

type Sent = Record<string, any>;

const bodyOf = (request: HttpClientRequest.HttpClientRequest): Sent =>
  request.body._tag === "Uint8Array" ? JSON.parse(new TextDecoder().decode(request.body.body)) : {};

/** PolarGate as this environment sees it, and the environment linking to it. */
const setup = Effect.gen(function* () {
  const approval = yield* Ref.make<Sent>({ estado: "esperando" });
  const requests = yield* Queue.unbounded<Sent>();
  const answers = yield* Queue.unbounded<Sent>();
  const polled = yield* Queue.unbounded<void>();
  const farewells = yield* Ref.make(0);
  const portal = HttpClient.make((request) =>
    Effect.gen(function* () {
      const body = bodyOf(request);
      const reply = (value: unknown, status = 200) =>
        HttpClientResponse.fromWeb(request, Response.json(value, { status }));
      if (request.url.endsWith("/enlace")) {
        if (request.headers["x-action"] === "crear") {
          return reply({
            codigo: "CODE",
            secreto: "b".repeat(64),
            url: APPROVAL_URL,
            caduca_s: 600,
            intervalo_s: 2,
          });
        }
        return reply(yield* Ref.get(approval));
      }
      if (request.headers.authorization !== `Bearer ${CREDENTIAL}`) return reply({}, 401);
      switch (body.op) {
        case "recoger":
          yield* Queue.offer(polled, undefined);
          return reply({ peticiones: [yield* Queue.take(requests)] });
        case "responder":
          yield* Queue.offer(answers, body);
          return reply({ ok: true });
        default:
          yield* Ref.update(farewells, (count) => count + 1);
          return reply({ ok: true });
      }
    }),
  );

  const server = yield* servePeer(laptop, tools);
  const here = yield* Layer.build(layerLinkingEnvironment(laptop));
  const secrets = Context.get(here, ServerSecretStore.ServerSecretStore);
  const layer = GrokBotLink.layer.pipe(
    Layer.provide(Layer.succeed(HttpClient.HttpClient, portal)),
    Layer.provide(Layer.succeed(ServerSecretStore.ServerSecretStore, secrets)),
    Layer.provide(Layer.succeed(EnvironmentAuth.EnvironmentAuth, server.auth)),
    Layer.provide(
      Layer.succeed(
        ServerEnvironment.ServerEnvironment,
        Context.get(here, ServerEnvironment.ServerEnvironment),
      ),
    ),
    Layer.fresh,
  );
  const link = Context.get(yield* Layer.build(layer), GrokBotLink.GrokBotLink);
  const reaches = (matches: (state: GrokBotLinkState) => boolean) =>
    link.changes.pipe(Stream.filter(matches), Stream.runHead, Effect.map(Option.getOrThrow));
  return {
    approval,
    requests,
    answers,
    polled,
    farewells,
    secrets,
    link,
    reaches,
    sessions: server.auth
      .listSessions()
      .pipe(Effect.map((all) => all.filter((session) => session.client.label === "Grok Bot"))),
    revoke: server.auth.revokeSession,
    /** Approves this environment on PolarGate, once it is already waiting for that. */
    approve: Effect.gen(function* () {
      expect(yield* link.connect()).toEqual({ approvalUrl: APPROVAL_URL });
      expect(yield* reaches(() => true)).toEqual({ status: "waiting", approvalUrl: APPROVAL_URL });
      yield* Ref.set(approval, { estado: "aprobado", credencial: CREDENTIAL });
      yield* TestClock.adjust("2 seconds");
      yield* Queue.take(polled);
    }),
  };
});

it.effect("an approved Grok Bot uses this environment's tools until it is disconnected", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const test = yield* setup;
      yield* test.approve;

      yield* Queue.offer(test.requests, {
        id: "1",
        metodo: "tools/call",
        params: { name: "greet", arguments: {} },
      });
      expect(yield* Queue.take(test.answers)).toMatchObject({
        id: "1",
        respuesta: { result: { structuredContent: { greeting: "hello" } } },
      });
      yield* Queue.offer(test.requests, { id: "2", metodo: "tools/list", params: {} });
      expect(yield* Queue.take(test.answers)).toMatchObject({
        id: "2",
        respuesta: { result: { tools: [{ name: "greet" }] } },
      });
      yield* Queue.offer(test.requests, {
        id: "3",
        metodo: "tools/call",
        params: { name: "no_such_tool", arguments: {} },
      });
      const refused = yield* Queue.take(test.answers);
      expect(refused.id).toBe("3");
      expect(refused.respuesta.error ?? refused.respuesta.result.isError).toBeTruthy();
      expect(yield* test.sessions).toHaveLength(1);

      yield* test.link.disconnect();
      expect(yield* test.reaches(() => true)).toEqual({ status: "disconnected" });
      expect(yield* test.sessions).toEqual([]);
      expect(yield* Ref.get(test.farewells)).toBe(1);
      yield* test.link.start();
      expect(yield* test.reaches(() => true)).toEqual({ status: "disconnected" });
    }),
  ).pipe(Effect.provide(NodeHttpServer.layerTest)),
);

it.effect("revoking Grok Bot under authorized clients ends the link for good", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const test = yield* setup;
      yield* test.approve;

      const [session] = yield* test.sessions;
      yield* test.revoke(session!.sessionId);
      // The next round finds out, after the request PolarGate already handed over.
      yield* Queue.offer(test.requests, { id: "1", metodo: "tools/list", params: {} });

      expect(yield* test.reaches((state) => state.status === "disconnected")).toEqual({
        status: "disconnected",
        ended: "revoked",
      });
      expect(yield* test.sessions).toEqual([]);
      expect(yield* Ref.get(test.farewells)).toBe(1);
      yield* test.link.start();
      expect(yield* test.reaches(() => true)).toMatchObject({ status: "disconnected" });
    }),
  ).pipe(Effect.provide(NodeHttpServer.layerTest)),
);

it.effect("a declined approval leaves nothing connected", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const test = yield* setup;
      yield* test.link.connect();
      yield* Ref.set(test.approval, { estado: "rechazado" });
      yield* TestClock.adjust("2 seconds");
      expect(yield* test.reaches((state) => state.status === "disconnected")).toEqual({
        status: "disconnected",
        ended: "declined",
      });
      expect(yield* test.sessions).toEqual([]);
    }),
  ).pipe(Effect.provide(NodeHttpServer.layerTest)),
);
