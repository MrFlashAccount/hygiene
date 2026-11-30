import { noDestructuredProps } from "./rules/noDestructuredProps.mjs";
import { noInlineObjectParameterType } from "./rules/noInlineObjectParameterType.mjs";

import { getPropertyName, getReactExportName } from "./rules/reactBinding.mjs";

const ALLOWED_UNSAFE_DIRECTIVES = new Set([
  "eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion",
  "oxlint-disable-next-line typescript/no-unsafe-type-assertion",
]);
const PREVIOUS_COMMENT_INDEX = -2;
const EFFECT_HOOKS = new Set(["useEffect", "useInsertionEffect", "useLayoutEffect"]);
const AMBIENT_CAPABILITIES = new Map([
  ["EventSource", "Inject a transport capability instead of opening EventSource from UI code."],
  ["WebSocket", "Inject a transport capability instead of opening WebSocket from UI code."],
  ["fetch", "Inject an HTTP capability instead of calling fetch from UI code."],
  ["indexedDB", "Inject a storage capability instead of reading IndexedDB from UI code."],
  ["localStorage", "Inject a storage capability instead of reading localStorage from UI code."],
  ["sessionStorage", "Inject a storage capability instead of reading sessionStorage from UI code."],
]);
const GLOBAL_OBJECTS = new Set(["globalThis", "self", "window"]);
const STATEMENT_BOUNDARIES = new Set(["BlockStatement", "Program", "StaticBlock", "SwitchCase"]);

const isTypeAssertion = (node) => node.type === "TSAsExpression" || node.type === "TSTypeAssertion";

// Oxlint's built-in no-nested-ternary only checks the two result branches.
const noNestedTernary = {
  create(context) {
    return {
      "ConditionalExpression > ConditionalExpression"(node) {
        context.report({ messageId: "nestedTernary", node });
      },
    };
  },
  meta: {
    messages: { nestedTernary: "Use an if statement or extract the nested conditional." },
    schema: [],
    type: "suggestion",
  },
};

const isConstAssertion = (node) =>
  node.type === "TSAsExpression" &&
  node.typeAnnotation.type === "TSTypeReference" &&
  node.typeAnnotation.typeName.type === "Identifier" &&
  node.typeAnnotation.typeName.name === "const";

const isAnyType = (node) => node.type === "TSAnyKeyword";

const isWhitespaceOnly = (sourceCode, left, right) =>
  sourceCode.text.slice(left.range[1], right.range[0]).trim() === "";

const isImmediatelyBefore = (left, right) => left.loc.end.line + 1 === right.loc.start.line;

const getStatementAnchor = (node) => {
  let anchor = node;

  while (anchor.parent && !STATEMENT_BOUNDARIES.has(anchor.parent.type)) {
    anchor = anchor.parent;
  }

  return anchor;
};

const isJustification = (comment) =>
  /^WHY:\s*\S/u.test(comment.value.replaceAll(/^\s*\* ?/gmu, "").trim());

const hasDirectiveJustification = ({ anchor, comments, directiveComment, sourceCode }) => {
  const justificationComment = comments.at(PREVIOUS_COMMENT_INDEX);

  return (
    justificationComment !== undefined &&
    isWhitespaceOnly(sourceCode, justificationComment, directiveComment) &&
    isImmediatelyBefore(justificationComment, directiveComment) &&
    isWhitespaceOnly(sourceCode, directiveComment, anchor) &&
    isImmediatelyBefore(directiveComment, anchor) &&
    isJustification(justificationComment)
  );
};

const findJustification = (sourceCode, node) => {
  const anchor = getStatementAnchor(node);
  const comments = sourceCode
    .getAllComments()
    .filter((comment) => comment.range[1] <= anchor.range[0]);
  const nearestComment = comments.at(-1);

  if (!nearestComment) {
    return false;
  }

  if (ALLOWED_UNSAFE_DIRECTIVES.has(nearestComment.value.trim())) {
    return hasDirectiveJustification({
      anchor,
      comments,
      directiveComment: nearestComment,
      sourceCode,
    });
  }

  return (
    isJustification(nearestComment) &&
    isWhitespaceOnly(sourceCode, nearestComment, anchor) &&
    isImmediatelyBefore(nearestComment, anchor)
  );
};

const requireTypeAssertionJustification = {
  create(context) {
    const checkAssertion = (node) => {
      if (isTypeAssertion(node.parent) || isConstAssertion(node)) {
        return;
      }

      if (isAnyType(node.typeAnnotation)) {
        context.report({ messageId: "explicitAny", node });
        return;
      }

      if (isTypeAssertion(node.expression)) {
        context.report({ messageId: "nestedAssertion", node });
        return;
      }

      if (!findJustification(context.sourceCode, node)) {
        context.report({ messageId: "missingJustification", node });
      }
    };

    return {
      TSAsExpression: checkAssertion,
      TSTypeAssertion: checkAssertion,
    };
  },
  meta: {
    messages: {
      explicitAny: "Type assertions to any are forbidden.",
      missingJustification:
        "Type assertion requires an adjacent WHY: comment explaining why it is necessary and cannot be avoided.",
      nestedAssertion: "Nested type assertions are forbidden.",
    },
    schema: [],
    type: "problem",
  },
};

const noAmbientCapabilities = {
  create(context) {
    const reportCapability = (node, capability) => {
      context.report({
        data: { capability, replacement: AMBIENT_CAPABILITIES.get(capability) },
        messageId: "ambientCapability",
        node,
      });
    };

    return {
      Identifier(node) {
        if (AMBIENT_CAPABILITIES.has(node.name) && context.sourceCode.isGlobalReference(node)) {
          reportCapability(node, node.name);
        }
      },
      MemberExpression(node) {
        const capability = getPropertyName(node);

        if (
          capability &&
          AMBIENT_CAPABILITIES.has(capability) &&
          node.object.type === "Identifier" &&
          GLOBAL_OBJECTS.has(node.object.name) &&
          context.sourceCode.isGlobalReference(node.object)
        ) {
          reportCapability(node, capability);
        }
      },
    };
  },
  meta: {
    messages: {
      ambientCapability: "Direct {{capability}} access is forbidden in UI code. {{replacement}}",
    },
    schema: [],
    type: "problem",
  },
};

const noDirectEffects = {
  create(context) {
    return {
      CallExpression(node) {
        const hook = getReactExportName(context.sourceCode, node.callee);

        if (EFFECT_HOOKS.has(hook)) {
          context.report({ data: { hook }, messageId: "directEffect", node });
        }
      },
    };
  },
  meta: {
    messages: {
      directEffect:
        "Direct {{hook}} usage is forbidden. Put synchronization behind an explicitly named boundary hook.",
    },
    schema: [],
    type: "problem",
  },
};

export default {
  meta: {
    name: "hygiene",
  },
  rules: {
    "no-ambient-capabilities": noAmbientCapabilities,
    "no-destructured-props": noDestructuredProps,
    "no-direct-effects": noDirectEffects,
    "no-inline-object-parameter-type": noInlineObjectParameterType,
    "no-nested-ternary": noNestedTernary,
    "require-type-assertion-justification": requireTypeAssertionJustification,
  },
};
