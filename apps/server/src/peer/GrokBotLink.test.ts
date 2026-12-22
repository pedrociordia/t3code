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
  const polled = yield* Queue.unbounded<Sent>();
  const creations = yield* Ref.make(0);
  const legacy = yield* Ref.make(false);
  const rejectNextAnswer = yield* Ref.make(false);
  const farewells = yield* Ref.make(0);
  const portal = HttpClient.make((request) =>
    Effect.gen(function* () {
      const body = bodyOf(request);
      const reply = (value: unknown, status = 200) =>
        HttpClientResponse.fromWeb(request, Response.json(value, { status }));
      if (request.url.endsWith("/enlace")) {
        if (request.headers["x-action"] === "crear") {
          yield* Ref.update(creations, (n) => n + 1);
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
        case "iniciar_envio":
          yield* Queue.offer(answers, body);
          return reply({ id: "c6f4a8ba-850b-4305-ba5c-d0f1653661b7", ready: false });
        case "bloque_envio":
        case "cerrar_envio":
          yield* Queue.offer(answers, body);
          return reply({ ok: true });
        case "recoger":
          yield* Queue.offer(polled, body);
          if (
            body.sin_espera === true &&
            !(yield* Ref.get(legacy)) &&
            (yield* Queue.size(requests)) === 0
          )
            return reply({ peticiones: [] });
          const next = yield* Queue.take(requests);
          return next.offline ? reply({}, 503) : reply({ peticiones: next.empty ? [] : [next] });
        case "responder":
          yield* Queue.offer(answers, body);
          if (yield* Ref.getAndSet(rejectNextAnswer, false)) return reply({}, 503);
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
    creations,
    legacy,
    requests,
    answers,
    polled,
    rejectNextAnswer,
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
      const first = yield* Queue.take(polled);
      if (first.sin_espera === true) yield* Queue.take(polled);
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

it.effect("uses only the approved office for a delivery and stops on disconnect", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const test = yield* setup;
      expect(yield* Effect.isFailure(test.link.deliveryChannel)).toBe(true);
      yield* test.approve;
      const channel = yield* test.link.deliveryChannel;
      const body = { op: "iniciar_envio" as const };
      expect(yield* channel(body)).toMatchObject({ ready: false });
      expect(yield* Queue.take(test.answers)).toEqual(body);
      yield* test.link.disconnect();
      expect(yield* Effect.isFailure(channel(body))).toBe(true);
      expect(yield* Effect.isFailure(test.link.deliveryChannel)).toBe(true);
    }),
  ).pipe(Effect.provide(NodeHttpServer.layerTest)),
);

it.effect("retries the same answer and keeps staging only until the approval ends", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const test = yield* setup;
      yield* test.approve;
      const [session] = yield* test.sessions;
      const owner = test.link.uploadOwner(session!.sessionId);
      expect(owner).toBeDefined();
      expect(test.link.uploadOwner("other")).toBeUndefined();
      yield* Ref.set(test.rejectNextAnswer, true);
      yield* Queue.offer(test.requests, {
        id: "1",
        metodo: "tools/call",
        params: { name: "greet", arguments: {} },
      });
      const reply = yield* Queue.take(test.answers);
      yield* TestClock.adjust("1 second");
      expect(yield* Queue.take(test.answers)).toEqual(reply);
      yield* Queue.offer(test.requests, { offline: true });
      yield* test.reaches((s) => s.status === "connected" && !s.reachable);
      yield* TestClock.adjust("3 seconds");
      expect(yield* Queue.take(test.polled)).toEqual({ op: "recoger" });
      expect(yield* Queue.take(test.polled)).toEqual({ op: "recoger", sin_espera: true });
      expect(yield* Queue.take(test.polled)).toEqual({ op: "recoger" });
      const [renewed] = yield* test.sessions;
      expect(renewed!.sessionId).not.toEqual(session!.sessionId);
      expect(test.link.uploadOwner(renewed!.sessionId)).toEqual(owner);
      expect(test.link.uploadOwner(session!.sessionId)).toBeUndefined();
      yield* test.link.disconnect();
      expect(test.link.uploadOwner(renewed!.sessionId)).toBeUndefined();
      yield* test.approve;
      const [other] = yield* test.sessions;
      expect(test.link.uploadOwner(other!.sessionId)).not.toEqual(owner);
    }),
  ).pipe(Effect.provide(NodeHttpServer.layerTest)),
);

it.effect("probes once on startup and recovery, then waits for work on one session", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const test = yield* setup;
      yield* test.secrets.set("grok-bot-link", new TextEncoder().encode(CREDENTIAL));
      yield* test.link.start();
      const checkProbe = Effect.gen(function* () {
        expect(yield* Queue.take(test.polled)).toEqual({ op: "recoger", sin_espera: true });
        expect(yield* test.reaches((s) => s.status === "connected" && s.reachable)).toMatchObject({
          reachable: true,
        });
        expect(yield* Queue.take(test.polled)).toEqual({ op: "recoger" });
        expect(yield* test.sessions).toHaveLength(1);
      });
      yield* checkProbe;
      yield* Queue.offer(test.requests, { offline: true });
      yield* test.reaches((s) => s.status === "connected" && !s.reachable);
      yield* TestClock.adjust("2 seconds");
      yield* checkProbe;
      yield* test.link.start();
      yield* Queue.offer(test.requests, { id: "4", metodo: "tools/list", params: {} });
      expect((yield* Queue.take(test.answers)).id).toBe("4");
      expect(yield* Queue.take(test.polled)).toEqual({ op: "recoger" });
      expect(yield* Queue.size(test.polled)).toBe(0);
      expect(yield* Queue.size(test.answers)).toBe(0);
    }),
  ).pipe(Effect.provide(NodeHttpServer.layerTest)),
);

it.effect("double connect shares approval and handles work returned with the probe once", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const test = yield* setup;
      yield* Effect.all([test.link.connect(), test.link.connect()], { concurrency: 2 });
      expect(yield* Ref.get(test.creations)).toBe(1);
      yield* Queue.offer(test.requests, { id: "5", metodo: "tools/list", params: {} });
      yield* test.approve;
      expect((yield* Queue.take(test.answers)).id).toBe("5");
      expect(yield* Effect.flip(test.link.connect())).toMatchObject({ reason: "busy" });
      expect(yield* Ref.get(test.creations)).toBe(1);
      yield* Queue.offer(test.requests, { empty: true });
      yield* TestClock.adjust("249 millis");
      expect(yield* Queue.size(test.polled)).toBe(0);
      yield* TestClock.adjust("1 millis");
      expect(yield* Queue.take(test.polled)).toEqual({ op: "recoger" });
      expect(yield* Queue.size(test.answers)).toBe(0);
      expect(yield* test.sessions).toHaveLength(1);
    }),
  ).pipe(Effect.provide(NodeHttpServer.layerTest)),
);

it.effect("an older portal can ignore the hint and deliver work on the original long poll", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const test = yield* setup;
      yield* Ref.set(test.legacy, true);
      yield* test.secrets.set("grok-bot-link", new TextEncoder().encode(CREDENTIAL));
      yield* Effect.all([test.link.start(), test.link.start()], { concurrency: 2 });
      expect(yield* Queue.take(test.polled)).toEqual({ op: "recoger", sin_espera: true });
      yield* TestClock.adjust("19 seconds");
      expect(yield* Queue.size(test.polled)).toBe(0);
      expect(yield* test.reaches(() => true)).toMatchObject({ reachable: false });
      yield* Queue.offer(test.requests, { id: "6", metodo: "tools/list", params: {} });
      expect((yield* Queue.take(test.answers)).id).toBe("6");
      expect(yield* test.reaches(() => true)).toMatchObject({ reachable: true });
      expect(yield* Queue.take(test.polled)).toEqual({ op: "recoger" });
      expect(yield* Queue.size(test.answers)).toBe(0);
      expect(yield* test.sessions).toHaveLength(1);
    }),
  ).pipe(Effect.provide(NodeHttpServer.layerTest)),
);
