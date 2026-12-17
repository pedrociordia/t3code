import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { TrimmedNonEmptyString } from "./baseSchemas.ts";

/** `lead` runs the whole office, `director` one department, `worker` does the work in one. */
export const OfficeRole = Schema.Literals(["lead", "director", "worker"]);
export type OfficeRole = typeof OfficeRole.Type;

export const OfficeDepartmentId = TrimmedNonEmptyString.check(
  Schema.isMaxLength(40),
  Schema.isPattern(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
);
export type OfficeDepartmentId = typeof OfficeDepartmentId.Type;

/** The lead belongs to no department. */
/** Replaces the skills of the department, or of the lead. Absent, the seat follows those. */
const seatSkills = Schema.optionalKey(Schema.Array(TrimmedNonEmptyString));

export const OfficeSeat = Schema.Union([
  Schema.Struct({ role: Schema.Literal("lead"), skills: seatSkills }),
  Schema.Struct({
    role: Schema.Literals(["director", "worker"]),
    departmentId: OfficeDepartmentId,
    skills: seatSkills,
  }),
]);
export type OfficeSeat = typeof OfficeSeat.Type;

const sameSkills = (
  left: ReadonlyArray<string> | undefined,
  right: ReadonlyArray<string> | undefined,
): boolean =>
  left === right ||
  (left !== undefined &&
    right !== undefined &&
    left.length === right.length &&
    left.every((skill, index) => skill === right[index]));

/** `null` is a plain thread by choice; `undefined` one whose title still decides. They differ. */
export const sameOfficeSeat = (
  left: OfficeSeat | null | undefined,
  right: OfficeSeat | null | undefined,
): boolean =>
  left === right ||
  (left != null &&
    right != null &&
    left.role === right.role &&
    (left.role === "lead" || right.role === "lead" || left.departmentId === right.departmentId) &&
    sameSkills(left.skills, right.skills));

/** What someone picks for a thread. Its title, number and superior are worked out from the office. */
export const OfficeSeatRequest = Schema.Struct({
  role: OfficeRole,
  departmentId: Schema.optional(Schema.String),
  species: Schema.optional(Schema.String),
  task: Schema.optional(Schema.String),
  customer: Schema.optional(Schema.NullOr(Schema.String)),
  /** `null` goes back to the skills of the department, or of the lead. */
  skills: Schema.optional(Schema.NullOr(Schema.Array(TrimmedNonEmptyString))),
});
export type OfficeSeatRequest = typeof OfficeSeatRequest.Type;

const OFFICE_DEPARTMENTS_MAX = 24;
export const OFFICE_INSTRUCTIONS_MAX_LENGTH = 2_000;

export const OfficeDepartment = Schema.Struct({
  id: OfficeDepartmentId,
  name: TrimmedNonEmptyString.check(Schema.isMaxLength(40)),
  emoji: Schema.String.check(Schema.isMaxLength(16)).pipe(
    Schema.withDecodingDefault(Effect.succeed("")),
  ),
  /** Species names as the portraits know them. Workers start as the next form of their director. */
  directorSpecies: TrimmedNonEmptyString,
  workerSpecies: TrimmedNonEmptyString,
  /** Skills a thread of this department loads before it works, by the provider's skill name. */
  skills: Schema.Array(TrimmedNonEmptyString).pipe(Schema.withDecodingDefault(Effect.succeed([]))),
  instructions: Schema.String.check(Schema.isMaxLength(OFFICE_INSTRUCTIONS_MAX_LENGTH)).pipe(
    Schema.withDecodingDefault(Effect.succeed("")),
  ),
});
export type OfficeDepartment = typeof OfficeDepartment.Type;

export const OfficeDepartments = Schema.Array(OfficeDepartment).check(
  Schema.isMaxLength(OFFICE_DEPARTMENTS_MAX),
);

const department = (
  id: string,
  emoji: string,
  name: string,
  directorSpecies: string,
  workerSpecies: string,
  skills: ReadonlyArray<string>,
  instructions: string,
): OfficeDepartment => ({
  id,
  name,
  emoji,
  directorSpecies,
  workerSpecies,
  skills,
  instructions,
});

/** Each text says what the department covers, how it works, when it is done and what needs a yes. */
export const DEFAULT_OFFICE_DEPARTMENTS: ReadonlyArray<OfficeDepartment> = [
  department(
    "desarrollo",
    "⚡️",
    "Desarrollo",
    "Pikachu",
    "Raichu",
    ["polargate-herramientas:departamento-desarrollo"],
    "Programa las apps y webs: React, Supabase, funciones, migraciones, apps nativas y sus actualizaciones. Primero busca si la pieza ya existe y la amplía; una pantalla nueva sale en móvil, escritorio, claro y oscuro, con sus estados de carga, vacío y error. Seguridad por defecto: RLS, entradas validadas y ningún secreto en el código. Terminado es con tipos y pruebas en verde, visto en el navegador, PR con su CI y, si se despliega, comprobado en vivo. Publicar en producción, borrar datos o tocar accesos espera el sí de quien manda.",
  ),
  department(
    "marketing",
    "🔥",
    "Marketing",
    "Charmander",
    "Charmeleon",
    ["polargate-herramientas:departamento-marketing"],
    "Lleva el contenido y los anuncios de cada marca: qué está funcionando en su sector, guion, vídeo, carrusel, fotos, calendario y medición. Parte de lo que ya es viral y lo adapta a la voz de la marca; primero el valor, el producto después. Revisa gancho, ortografía, zona segura, música y formato de cada red antes de enseñarlo. Terminado es la pieza final vista, programada en su red y con sus números apuntados a los siete días. Publicar y gastar en anuncios espera el sí de quien manda.",
  ),
  department(
    "comercial",
    "💗",
    "Comercial",
    "Mew",
    "Mewtwo",
    ["polargate-herramientas:departamento-comercial"],
    "Convierte contactos en clientes: lista de a quién vender, mensajes uno a uno, demos, llamadas, propuestas, presupuestos, precios y seguimiento. Antes de escribir lee el hilo entero y lo que ya se sabe del cliente. Cada propuesta dice el problema, la solución, el precio, el plazo y el siguiente paso con fecha. Terminado es que el cliente ha contestado o tiene su próximo contacto apuntado. Los correos se enseñan enteros y no salen sin el sí de quien manda.",
  ),
  department(
    "idi",
    "🍀",
    "I+D+i",
    "Bulbasaur",
    "Ivysaur",
    ["polargate-herramientas:departamento-idi"],
    "Busca lo nuevo que merece la pena: modelos, herramientas, técnicas y competidores. Contrasta cada hallazgo con su fuente oficial o con una prueba propia, hace un prototipo pequeño y dice si se adopta, se descarta o se espera, con el motivo y lo que cuesta. Lo que vale acaba en el departamento que lo va a usar, con instrucciones. Terminado es una recomendación clara y probada. No compra ni contrata nada sin el sí de quien manda.",
  ),
  department(
    "legal",
    "🔵",
    "Legal",
    "Squirtle",
    "Wartortle",
    ["polargate-herramientas:departamento-legal"],
    "Prepara y revisa contratos, pactos de socios, condiciones de servicio, cesiones, marcas, privacidad, cookies y reclamaciones. Cita siempre la norma o la sentencia oficial vigente y separa lo seguro de lo discutible. En cada contrato marca los riesgos, las fechas, las penalizaciones y el cambio de texto que propone. Terminado es el documento listo para firmar o la respuesta con su base legal. Nada se firma ni se envía sin el sí de quien manda.",
  ),
  department(
    "finanzas",
    "🦇",
    "Finanzas",
    "Zubat",
    "Golbat",
    ["polargate-herramientas:departamento-finanzas"],
    "Lleva facturas emitidas y recibidas, cobros, gastos, banco, IVA, impuestos y previsión de caja. Cada apunte tiene su justificante y los traspasos entre cuentas propias no cuentan como gasto. Persigue lo vencido y avisa de cada fecha de Hacienda con tiempo. Terminado es el mes cuadrado con el banco, sin facturas sueltas y con la cifra explicada. No paga, mueve ni cobra dinero sin el sí de quien manda.",
  ),
  department(
    "seo",
    "🔮",
    "SEO y GEO",
    "Abra",
    "Kadabra",
    ["polargate-herramientas:departamento-seo"],
    "Hace que encuentren cada web en Google y que las IAs la citen: auditoría técnica, Search Console, velocidad, datos estructurados, páginas por búsqueda, enlazado y fichas en directorios. Mide antes del cambio y después, con las mismas consultas. Comprueba en la fuente que la página está indexada o la ficha publicada antes de darlo por hecho. Terminado es el cambio en vivo, pedido a indexar y con fecha para medirlo. Pagar una ficha o publicar en un foro espera el sí de quien manda.",
  ),
  department(
    "diseno",
    "🎨",
    "Diseño",
    "Clefairy",
    "Clefable",
    ["polargate-herramientas:reglas-diseno", "polargate-herramientas:reglas-sin-ia"],
    "Cuida cómo se ve y se usa todo: pantallas, flujos, identidad de marca, logos, iconos, tipografía, color y movimiento. Parte del sistema de diseño que ya existe y lo mejora en su origen, sin copias sueltas. Cada pantalla tiene una acción principal, se entiende sin explicaciones y cumple contraste, foco y tamaño táctil. Lo que se puede hacer con código se hace con código. Terminado es el diseño visto en móvil y escritorio, en claro y oscuro, y entregado a Desarrollo con sus medidas.",
  ),
  department(
    "producto",
    "🧭",
    "Producto y calidad",
    "Dratini",
    "Dragonair",
    ["polargate-herramientas:reglas-ideas", "polargate-herramientas:reglas-saas"],
    "Decide qué se construye y comprueba que funciona. Ordena ideas y peticiones por lo que aportan, escribe el encargo con el problema, el alcance y cómo se sabrá que está bien. Antes de cada entrega recorre la app como un usuario real: alta, pago, errores, móvil e idiomas. Cada fallo va con sus pasos, una captura y su gravedad al departamento que lo arregla. Terminado es el recorrido completo sin fallos graves y cada fallo arreglado vuelto a probar.",
  ),
  department(
    "soporte",
    "🎧",
    "Soporte",
    "Machop",
    "Machoke",
    ["polargate-herramientas:reglas-comunicacion", "polargate-herramientas:reglas-retencion"],
    "Atiende a los clientes que ya están: tickets, correos, dudas, altas, bajas y quejas. Lee el historial completo, reproduce el problema y contesta en el idioma del cliente, claro y sin excusas. Si es un fallo lo pasa a Desarrollo con los pasos y sigue el caso hasta que está arreglado. Lo que se repite se convierte en guía o en mejora del producto. Terminado es el cliente contestado, con su problema resuelto y el ticket cerrado. Las respuestas se enseñan antes de enviarlas.",
  ),
  department(
    "sistemas",
    "🛡️",
    "Sistemas y seguridad",
    "Geodude",
    "Graveler",
    ["polargate-herramientas:reglas-operacion", "polargate-herramientas:security-audit"],
    "Mantiene todo encendido y protegido: servidores, dominios, copias de seguridad, vigilancia, accesos, secretos y coste de cada servicio. Revisa permisos, dependencias y fugas, y prueba que una copia se puede restaurar de verdad. En una caída primero recupera el servicio, después busca la causa y deja escrito cómo evitarla. Terminado es el riesgo cerrado y comprobado desde fuera. Rotar claves, borrar o cambiar accesos espera el sí de quien manda.",
  ),
  department(
    "datos",
    "📊",
    "Datos",
    "Diglett",
    "Dugtrio",
    ["aaa-omega-bi-architect"],
    "Saca la respuesta de los datos: ventas, uso, conversión, bajas, costes y campañas. Dice de dónde sale cada cifra, qué periodo cubre y qué falta; nunca rellena un hueco con una suposición. Cuadra los totales con la fuente antes de enseñar nada. Entrega paneles y análisis que empiezan por la conclusión y acaban en una decisión. Terminado es la cifra contrastada, el panel funcionando y la consulta guardada para repetirla.",
  ),
];

/**
 * The skills each default department works with. Its people are told about them and the editor
 * offers the ones the machine has.
 */
export const OFFICE_RECOMMENDED_SKILLS: Readonly<Record<string, ReadonlyArray<string>>> = {
  desarrollo: [
    "aaa-cto-world-class-product-engineering-design",
    "aaa-agentic-build-review-loop",
    "agent-skills:debugging-and-error-recovery",
    "agent-skills:test-driven-development",
    "agent-skills:performance-optimization",
    "polargate-herramientas:security-audit",
    "polargate-herramientas:graphify",
    "polargate-herramientas:artemis",
    "aaa-capacitor-store-final-boss",
    "web-ui-design",
    "polargate-herramientas:componentes-21st",
    "claude-api",
  ],
  marketing: [
    "contenidos-polargate",
    "polargate-herramientas:fabrica-video",
    "polargate-herramientas:reglas-videos",
    "polargate-herramientas:reglas-estrategia-viral",
    "polargate-herramientas:estilos-motion",
    "polargate-herramientas:efectos-video",
    "polargate-herramientas:avatares-reels",
    "polargate-herramientas:voicestudio",
    "hyperframes:hyperframes",
    "hyperframes:reverse-any-video",
    "motion-prompt:motion-prompt",
    "sr-cto-marketing-ads-final-boss",
    "linkedin-skills:linkedin-content-planner",
    "linkedin-skills:linkedin-post-writer",
  ],
  comercial: [
    "contract-and-proposal-writer",
    "polargate-herramientas:harvey",
    "polargate-herramientas:google-maps-scraper",
    "polargate-herramientas:consejo-asesores",
    "polargate-herramientas:reglas-ventas",
    "polargate-herramientas:reglas-llamada-de-venta",
    "polargate-herramientas:reglas-precios",
    "linkedin-skills:linkedin-reply-handler",
    "aaa-infosec-approval-architect",
    "anthropic-skills:pptx",
    "ceo-advisor",
  ],
  idi: [
    "anthropic-skills:deep-research",
    "polargate-herramientas:agent-reach",
    "polargate-herramientas:elegir-herramienta",
    "polargate-herramientas:reverse-engineer-anything",
    "polargate-herramientas:rea",
    "polargate-herramientas:reverse-api-engineer",
    "polargate-herramientas:apis-llm-gratis",
    "aaa-agent-systems-architect-claw",
    "replica-skill:replica-recon",
    "anthropic-skills:skill-creator",
  ],
  legal: [
    "contract-and-proposal-writer",
    "polargate-herramientas:reglas-legal",
    "polargate-herramientas:reglas-comunicacion",
    "anthropic-skills:docx",
    "anthropic-skills:pdf",
  ],
  finanzas: [
    "polargate-herramientas:reglas-finanzas",
    "polargate-herramientas:timesfm",
    "aaa-exit-architect",
    "ceo-advisor",
    "anthropic-skills:xlsx",
    "anthropic-skills:pdf",
    "dataviz",
  ],
  seo: [
    "aaa-seo-final-boss",
    "polargate-herramientas:openseo",
    "polargate-herramientas:agent-reach",
    "polargate-herramientas:reglas-proyectos-y-webs",
    "polargate-herramientas:reglas-sin-ia",
    "agent-skills:performance-optimization",
    "agent-skills:browser-testing-with-devtools",
    "agent-skills:accessibility-engineering",
  ],
  diseno: [
    "web-ui-design",
    "apple-design",
    "emil-design-eng",
    "hallmark:hallmark",
    "logo-a-vector",
    "improve-animations",
    "find-animation-opportunities",
    "scroll-world",
    "polargate-herramientas:componentes-21st",
    "polargate-herramientas:fabrica-video",
    "polargate-herramientas:estilos-motion",
    "polargate-herramientas:reglas-fotos",
    "motion-prompt:motion-prompt",
    "agent-skills:accessibility-engineering",
  ],
  producto: [
    "agent-skills:idea-refine",
    "agent-skills:interview-me",
    "agent-skills:spec-driven-development",
    "agent-skills:browser-testing-with-devtools",
    "aaa-agentic-build-review-loop",
    "polargate-herramientas:artemis",
    "polargate-herramientas:consejo-asesores",
    "polargate-herramientas:reglas-planes",
    "polargate-herramientas:reglas-retencion",
    "replica-skill:replica-recon",
  ],
  soporte: [
    "aaa-polargate-brain-read",
    "aaa-polargate-brain-capture",
    "polargate-herramientas:reglas-saas",
    "polargate-herramientas:reglas-sin-ia",
    "polargate-herramientas:artemis",
    "agent-skills:debugging-and-error-recovery",
  ],
  sistemas: [
    "polargate-herramientas:strix",
    "polargate-herramientas:reglas-desarrollo",
    "aaa-infosec-approval-architect",
    "agent-skills:security-and-hardening",
    "agent-skills:observability-and-instrumentation",
    "agent-skills:ci-cd-and-automation",
    "agent-skills:shipping-and-launch",
    "agent-skills:deprecation-and-migration",
  ],
  datos: [
    "dataviz",
    "polargate-herramientas:timesfm",
    "polargate-herramientas:reglas-finanzas",
    "polargate-herramientas:context-mode",
    "anthropic-skills:xlsx",
    "anthropic-skills:pdf",
  ],
};

export const OfficeSettings = Schema.Struct({
  departments: OfficeDepartments.pipe(
    Schema.withDecodingDefault(Effect.succeed(DEFAULT_OFFICE_DEPARTMENTS)),
  ),
  /** Skills the lead loads before it works. */
  leadSkills: Schema.Array(TrimmedNonEmptyString).pipe(
    Schema.withDecodingDefault(Effect.succeed(["polargate-herramientas:orquestador"])),
  ),
}).pipe(Schema.withDecodingDefault(Effect.succeed({})));
export type OfficeSettings = typeof OfficeSettings.Type;
