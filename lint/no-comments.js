import { definePlugin, defineRule } from "vite-plus/lint/plugins";

const directive = /^(\/|@ts-|!|(?:oxlint|eslint)-disable)/;

const noComments = defineRule({
  meta: { messages: { noComment: "源码不含注释；决策写入 docs/adr/ 与提交说明。" } },
  create(context) {
    return {
      Program() {
        for (const comment of context.sourceCode.getAllComments()) {
          if (comment.type === "Shebang") continue;
          if (comment.type === "Line" && directive.test(comment.value.trimStart())) continue;
          context.report({ node: comment, messageId: "noComment" });
        }
      },
    };
  },
});

export default definePlugin({
  meta: { name: "boguan" },
  rules: { "no-comments": noComments },
});
