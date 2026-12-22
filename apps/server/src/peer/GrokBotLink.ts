/**
 * Lets Grok Bot work in this environment through the owner's PolarGate account.
 *
 * PolarGate never connects here. This environment asks it for the requests Grok
 * Bot left, runs each one against its own `/mcp` as an outside agent, and sends
 * the answer back. The owner approves the environment once, on PolarGate.
 */
import { GrokBotLinkError, type GrokBotLinkEnd, type GrokBotLinkState } from "@t3tools/contracts";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FiberHandle from "effect/FiberHandle";
import * as FiberSet from "effect/FiberSet";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import type * as Scope from "effect/Scope";
import type * as Stream from "effect/Stream";
import * as Semaphore from "effect/Semaphore";
import * as SubscriptionRef from "effect/SubscriptionRef";
import {
  FetchHttpClient,
  HttpClient,
  HttpClientRequest,
  HttpClientResponse,
  HttpServer,
} from "effect/http";

import * as EnvironmentAuth from "../auth/EnvironmentAuth.ts";
import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import * as AcpMcpStdioBridge from "../mcp/AcpMcpStdioBridge.ts";
import * as McpSessionRegistry from "../mcp/McpSessionRegistry.ts";

import { DeliveryRejected, type DeliveryChannel } from "./GrokBotDelivery.ts";

const PORTAL = "https://portal.polargate.ai/polardex";
const CREDENTIAL_SECRET = "grok-bot-link";
const CLIENT_LABEL = "Grok Bot";

/** PolarGate holds a request for work open for up to 20 s. */
const PORTAL_TIMEOUT = Duration.seconds(40);
/** PolarGate stops waiting for an answer after a minute. */
const ANSWER_TIMEOUT = Duration.seconds(55);
/** Below PolarGate's 1 MB body limit, with room for the envelope. */
const MAX_ANSWER_BYTES = 950_000;
/** Well inside an MCP client session's lifetime, so it never expires mid-request. */
const SESSION_RENEWAL = Duration.days(1);
const MAX_RETRY_SECONDS = 60;

const Credential = Schema.String.check(Schema.isPattern(/^[0-9a-f]{64}$/));

const CreatedLink = Schema.Struct({
  secreto: Schema.String,
  url: Schema.String,
  caduca_s: Schema.Number,
  intervalo_s: Schema.Number,
});

const LinkProgress = Schema.Struct({
  estado: Schema.String,
  credencial: Schema.optional(Credential),
});

const PendingRequest = Schema.Struct({
  id: Schema.String,
  metodo: Schema.Literals(["tools/list", "tools/call"]),
  params: Schema.Unknown,
});
type PendingRequest = typeof PendingRequest.Type;
const PendingRequests = Schema.Struct({ peticiones: Schema.Array(PendingRequest) });

const ToolPage = Schema.Struct({
  tools: Schema.Array(Schema.Unknown),
  nextCursor: Schema.optional(Schema.String),
});
const decodeToolPage = Schema.decodeUnknownEffect(ToolPage);
const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));
const decodeCredential = Schema.decodeUnknownOption(Credential);

type Answer =
  | { readonly result: unknown }
  | { readonly error: { readonly code: number; readonly message: string } };

const failure = (message: string, code = -32_000): Answer => ({ error: { code, message } });

/** PolarGate, or this environment's own `/mcp`, refused the credential: the link is over. */
class LinkRevoked extends Schema.TaggedError<LinkRevoked>()("GrokBotLinkRevoked", {}) {}

/** Something on the way failed and is worth trying again. */
class LinkInterrupted extends Schema.TaggedError<LinkInterrupted>()("GrokBotLinkInterrupted", {
  cause: Schema.optional(Schema.Defect()),
}) {}

const interrupted = (cause: unknown) => new LinkInterrupted({ cause });

export class GrokBotLink extends Context.Service<
  GrokBotLink,
  {
    readonly uploadOwner: (sessionId: string) => string | undefined;
    readonly deliveryChannel: Effect.Effect<DeliveryChannel, GrokBotLinkError>;
    readonly changes: Stream.Stream<GrokBotLinkState>;
    /** Asks PolarGate for a page to approve this environment on, then waits for the answer. */
    readonly connect: () => Effect.Effect<{ readonly approvalUrl: string }, GrokBotLinkError>;
    readonly disconnect: () => Effect.Effect<void, GrokBotLinkError>;
    /** Serves a link approved before this server started. */
    readonly start: () => Effect.Effect<void>;
  }
>()("t3/peer/GrokBotLink") {}

const make = Effect.gen(function* () {
  const http = yield* HttpClient.HttpClient;
  const secrets = yield* ServerSecretStore.ServerSecretStore;
  const auth = yield* EnvironmentAuth.EnvironmentAuth;
  const environment = yield* ServerEnvironment.ServerEnvironment;
  const httpServer = yield* HttpServer.HttpServer;
  const state = yield* SubscriptionRef.make<GrokBotLinkState>({ status: "disconnected" });
  const work = yield* FiberHandle.make();
  let active: Redacted.Redacted | undefined;
  let attachmentSession: { sessionId: string; owner: string } | undefined;
  const controls = yield* Semaphore.make(1);

  const post = (request: HttpClientRequest.HttpClientRequest) =>
    http
      .execute(request)
      .pipe(
        Effect.provideService(FetchHttpClient.RequestInit, { redirect: "error" }),
        Effect.provideService(HttpClient.TracerPropagationEnabled, false),
        Effect.timeout(PORTAL_TIMEOUT),
        Effect.mapError(interrupted),
      );

  const linkRequest = (action: string, body: unknown) =>
    post(
      HttpClientRequest.post(`${PORTAL}/enlace`).pipe(
        HttpClientRequest.setHeader("x-action", action),
        HttpClientRequest.bodyJsonUnsafe(body),
      ),
    );

  const officeRequest = Effect.fn("GrokBotLink.officeRequest")(function* (
    credential: Redacted.Redacted,
    body: unknown,
  ) {
    const response = yield* post(
      HttpClientRequest.post(`${PORTAL}/oficina`).pipe(
        HttpClientRequest.bearerToken(credential),
        HttpClientRequest.bodyJsonUnsafe(body),
      ),
    );
    if (response.status === 401) return yield* new LinkRevoked({});
    return response;
  });

  const end = (ended?: GrokBotLinkEnd) =>
    SubscriptionRef.set(state, {
      status: "disconnected",
      ...(ended === undefined ? {} : { ended }),
    });

  const listTools = Effect.fn("GrokBotLink.listTools")(function* (
    session: AcpMcpStdioBridge.McpToolSession,
  ) {
    const tools: Array<unknown> = [];
    let cursor: string | undefined;
    do {
      const page = yield* session
        .request("tools/list", cursor === undefined ? {} : { cursor })
        .pipe(Effect.flatMap(decodeToolPage));
      tools.push(...page.tools);
      cursor = page.nextCursor;
    } while (cursor !== undefined);
    return { tools };
  });

  const answer = Effect.fn("GrokBotLink.answer")(function* (
    credential: Redacted.Redacted,
    session: AcpMcpStdioBridge.McpToolSession,
    pending: PendingRequest,
  ) {
    const outcome: Effect.Effect<
      unknown,
      AcpMcpStdioBridge.AcpMcpBridgeError | Schema.SchemaError
    > =
      pending.metodo === "tools/list"
        ? listTools(session)
        : session.request("tools/call", pending.params);
    const reply = yield* outcome.pipe(
      Effect.map((result): Answer => ({ result })),
      Effect.catchTags({
        AcpMcpBridgeError: (error) =>
          Effect.succeed(
            error.rpcError === undefined
              ? failure(error.message)
              : failure(error.rpcError.message, error.rpcError.code),
          ),
        SchemaError: () => Effect.succeed(failure("PolarDex answered in a form it cannot send.")),
      }),
      Effect.timeoutOrElse({
        duration: ANSWER_TIMEOUT,
        orElse: () =>
          Effect.succeed(
            failure("PolarDex is still working on this. Read the thread again in a moment."),
          ),
      }),
    );
    const size = yield* encodeJson(reply).pipe(
      Effect.map((json) => new TextEncoder().encode(json).byteLength),
      Effect.orElseSucceed(() => Number.POSITIVE_INFINITY),
    );
    yield* officeRequest(credential, {
      op: "responder",
      id: pending.id,
      respuesta:
        size <= MAX_ANSWER_BYTES
          ? reply
          : failure("The answer is too large to send. Ask for a smaller part of it."),
    }).pipe(
      Effect.flatMap((response) =>
        HttpClientResponse.filterStatusOk(response).pipe(
          Effect.flatMap(
            HttpClientResponse.schemaBodyJson(Schema.Struct({ ok: Schema.Literal(true) })),
          ),
          Effect.timeout(PORTAL_TIMEOUT),
          Effect.mapError(interrupted),
        ),
      ),
      // Repeat only the previously computed answer. The operation must run exactly once.
      Effect.retry({
        times: 2,
        schedule: Schedule.exponential("300 millis"),
        while: (e) => e._tag === "GrokBotLinkInterrupted",
      }),
    );
  });

  /** One sign-in to this environment's `/mcp`, listed under authorized clients while it lasts. */
  const openSession = Effect.fn("GrokBotLink.openSession")(function* (approval: {
    owner?: string;
  }) {
    const issued = yield* Effect.acquireRelease(
      auth.issueMcpClientSession({
        label: CLIENT_LABEL,
        access: "full-access",
        peerLink: false,
        client: { deviceType: "bot" },
      }),
      ({ sessionId }) => auth.revokeSession(sessionId).pipe(Effect.ignore),
    );
    // A reconnect replaces the local client session, but keeps this approval's upload owner.
    // Never derive ownership from a display label or expose the approval credential.
    approval.owner ??= "office:" + issued.sessionId;
    attachmentSession = { sessionId: issued.sessionId, owner: approval.owner };
    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        if (attachmentSession?.sessionId === issued.sessionId) attachmentSession = undefined;
      }),
    );
    return yield* AcpMcpStdioBridge.mcpToolSession({
      endpoint: McpSessionRegistry.localMcpEndpoint(httpServer.address),
      authorization: `Bearer ${issued.token}`,
      clientName: CLIENT_LABEL,
    });
  }, Effect.mapError(interrupted));

  const serveSession = Effect.fn("GrokBotLink.serveSession")(function* (
    credential: Redacted.Redacted,
    approval: { owner?: string },
  ): Effect.fn.Return<void, LinkRevoked | LinkInterrupted, Scope.Scope> {
    const session = yield* openSession(approval);
    const answers = yield* FiberSet.make<void, never>();
    const renewAt = (yield* Clock.currentTimeMillis) + Duration.toMillis(SESSION_RENEWAL);
    let first = true;
    while ((yield* Clock.currentTimeMillis) < renewAt) {
      // Revoking "Grok Bot" under authorized clients ends the link, rather than leaving
      // it to sign in again on the next renewal or restart.
      yield* session
        .request("ping", {})
        .pipe(
          Effect.mapError((error) =>
            error.httpStatus === 401 ? new LinkRevoked({}) : interrupted(error),
          ),
        );
      // An empty queue would otherwise delay the first proof of reachability by 20 seconds.
      const response = yield* officeRequest(
        credential,
        first ? { op: "recoger", sin_espera: true } : { op: "recoger" },
      );
      if (response.status !== 200) return yield* new LinkInterrupted({});
      const { peticiones } = yield* HttpClientResponse.schemaBodyJson(PendingRequests)(
        response,
      ).pipe(Effect.mapError(interrupted));
      yield* SubscriptionRef.set(state, { status: "connected", reachable: true });
      for (const pending of peticiones) {
        yield* FiberSet.run(
          answers,
          answer(credential, session, pending).pipe(
            Effect.catch((error) =>
              Effect.logWarning("An answer did not reach Grok Bot", { error: error._tag }),
            ),
          ),
        );
      }
      if (!first && peticiones.length === 0) yield* Effect.sleep(Duration.millis(250));
      first = false;
    }
    yield* FiberSet.awaitEmpty(answers);
  });

  const serve = Effect.fn("GrokBotLink.serve")(function* (credential: Redacted.Redacted) {
    active = credential;
    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        if (active === credential) active = undefined;
      }),
    );
    const approval = {};
    let failures = 0;
    while (true) {
      const outcome = yield* Effect.scoped(serveSession(credential, approval)).pipe(
        Effect.as("renew" as const),
        Effect.catchTags({
          GrokBotLinkRevoked: () => Effect.succeed("revoked" as const),
          GrokBotLinkInterrupted: (error) =>
            Effect.logDebug("Waiting to reach PolarGate again", { cause: error.cause }).pipe(
              Effect.as("retry" as const),
            ),
        }),
      );
      if (outcome === "revoked") {
        yield* officeRequest(credential, { op: "desconectar" }).pipe(Effect.ignore);
        yield* secrets.remove(CREDENTIAL_SECRET).pipe(Effect.ignore);
        return yield* end("revoked");
      }
      if (outcome === "renew") {
        failures = 0;
        continue;
      }
      const wasReachable = yield* SubscriptionRef.get(state).pipe(
        Effect.map((current) => current.status === "connected" && current.reachable),
      );
      failures = wasReachable ? 1 : failures + 1;
      yield* SubscriptionRef.set(state, { status: "connected", reachable: false });
      yield* Effect.sleep(Duration.seconds(Math.min(MAX_RETRY_SECONDS, 2 ** failures)));
    }
  }, Effect.scoped);

  const awaitApproval = Effect.fn("GrokBotLink.awaitApproval")(function* (
    link: typeof CreatedLink.Type,
  ) {
    const secret = Redacted.make(link.secreto);
    const expiresAt = (yield* Clock.currentTimeMillis) + link.caduca_s * 1000;
    while ((yield* Clock.currentTimeMillis) < expiresAt) {
      yield* Effect.sleep(Duration.seconds(Math.max(1, link.intervalo_s)));
      const progress = yield* linkRequest("estado", { secreto: Redacted.value(secret) }).pipe(
        Effect.flatMap(HttpClientResponse.filterStatusOk),
        Effect.flatMap(HttpClientResponse.schemaBodyJson(LinkProgress)),
        Effect.option,
      );
      // A poll that fails is asked again until the link expires.
      if (Option.isNone(progress)) continue;
      const { estado, credencial } = progress.value;
      if (estado === "rechazado") return yield* end("declined");
      if (estado === "caducado") return yield* end("expired");
      if (estado !== "aprobado" || credencial === undefined) continue;
      const saved = yield* secrets
        .set(CREDENTIAL_SECRET, new TextEncoder().encode(credencial))
        .pipe(Effect.option);
      const credential = Redacted.make(credencial);
      if (Option.isNone(saved)) {
        yield* officeRequest(credential, { op: "desconectar" }).pipe(Effect.ignore);
        return yield* end("unavailable");
      }
      yield* SubscriptionRef.set(state, { status: "connected", reachable: true });
      return yield* serve(credential);
    }
    yield* end("expired");
  });

  const savedCredential = secrets.get(CREDENTIAL_SECRET).pipe(
    Effect.map(Option.flatMap((bytes) => decodeCredential(new TextDecoder().decode(bytes)))),
    Effect.map(Option.map((credential) => Redacted.make(credential))),
    Effect.mapError((cause) => new GrokBotLinkError({ reason: "storage", cause })),
  );

  const connect = Effect.fn("GrokBotLink.connect")(function* () {
    const current = yield* SubscriptionRef.get(state);
    if (current.status === "waiting") return { approvalUrl: current.approvalUrl };
    if (current.status === "connected") return yield* new GrokBotLinkError({ reason: "busy" });
    const { label } = yield* environment.getDescriptor;
    const response = yield* linkRequest("crear", { aparato: "oficina", nombre: label }).pipe(
      Effect.mapError((cause) => new GrokBotLinkError({ reason: "unavailable", cause })),
    );
    if (response.status === 429) return yield* new GrokBotLinkError({ reason: "busy" });
    const link = yield* HttpClientResponse.filterStatusOk(response).pipe(
      Effect.flatMap(HttpClientResponse.schemaBodyJson(CreatedLink)),
      Effect.mapError((cause) => new GrokBotLinkError({ reason: "unavailable", cause })),
    );
    yield* SubscriptionRef.set(state, { status: "waiting", approvalUrl: link.url });
    yield* FiberHandle.run(work, awaitApproval(link));
    return { approvalUrl: link.url };
  }, controls.withPermits(1));

  const disconnect = Effect.fn("GrokBotLink.disconnect")(function* () {
    const credential = yield* savedCredential;
    yield* FiberHandle.clear(work);
    yield* secrets
      .remove(CREDENTIAL_SECRET)
      .pipe(Effect.mapError((cause) => new GrokBotLinkError({ reason: "storage", cause })));
    yield* end();
    // Without a credential here nothing answers Grok Bot, so PolarGate may be told later.
    if (Option.isSome(credential))
      yield* officeRequest(credential.value, { op: "desconectar" }).pipe(Effect.ignore);
  }, controls.withPermits(1));

  const start = Effect.fn("GrokBotLink.start")(function* () {
    if (Option.isSome(yield* FiberHandle.get(work))) return;
    const credential = yield* savedCredential.pipe(
      Effect.catch((error) =>
        Effect.logWarning("Could not read the Grok Bot link", { error }).pipe(
          Effect.as(Option.none<Redacted.Redacted>()),
        ),
      ),
    );
    if (Option.isNone(credential)) return;
    yield* SubscriptionRef.set(state, { status: "connected", reachable: false });
    yield* FiberHandle.run(work, serve(credential.value));
  }, controls.withPermits(1));

  return GrokBotLink.of({
    uploadOwner: (sessionId) =>
      attachmentSession?.sessionId === sessionId ? attachmentSession.owner : undefined,
    deliveryChannel: Effect.gen(function* () {
      const credential = active;
      const unavailable = () => new GrokBotLinkError({ reason: "unavailable" });
      if (!credential) return yield* unavailable();
      // The entire delivery stays bound to one approval, even across a switch of account.
      const channel: DeliveryChannel = Effect.fn("GrokBotLink.delivery")(function* (
        body: Parameters<DeliveryChannel>[0],
      ) {
        if (active !== credential) return yield* unavailable();
        const response = yield* officeRequest(credential, body).pipe(Effect.mapError(unavailable));
        if (response.status === 413) return yield* new DeliveryRejected({ reason: "limit" });
        if (response.status === 400) return yield* new DeliveryRejected({ reason: "invalid" });
        const result = yield* response.json.pipe(
          Effect.timeout(PORTAL_TIMEOUT),
          Effect.mapError(unavailable),
        );
        if (
          response.status === 409 &&
          typeof result === "object" &&
          result !== null &&
          "error" in result &&
          result.error === "conflict"
        )
          return yield* new DeliveryRejected({ reason: "conflict" });
        if (response.status !== 200 || active !== credential) return yield* unavailable();
        return result;
      });
      return channel;
    }),
    changes: SubscriptionRef.changes(state),
    connect,
    disconnect,
    start,
  });
});

export const layer = Layer.effect(GrokBotLink, make);
